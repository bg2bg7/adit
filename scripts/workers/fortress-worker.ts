import { prospectWorld, runPluginTickHooks, STD_PLUGINS } from "@adit/plugins-std";
import {
  attachCommandRingBuffer,
  attachDoubleBufferedSnapshot,
  type CivCommand,
  type CivUiSnapshot,
  type Command,
  type CommandRingBuffer,
  createReadonlyWorldView,
  type DoubleBufferedSnapshot,
  drainCommands,
  isCivCommand,
  isSimCommand,
  publishSnapshot,
  type SimCommand,
  translateSimEventsToCivCommands,
  type ZWatchConfig,
} from "@adit/protocol";
import { asTileIndex, asUnitId, createStarterRawRegistry } from "@adit/raws";
import {
  deserializeWorld,
  generateEmbarkWorld,
  hashWorld,
  indexToX,
  indexToY,
  indexToZ,
  serializeWorld,
  stepWorld,
  TICKS_PER_DAY,
  type WorldState,
} from "@adit/sim-core";
import {
  appendNeedWarningAnnouncements,
  appendSimEventAnnouncements,
  computeCenteredCameraForWorld,
  createAnnouncementRing,
  createTimePolicyState,
  DEFAULT_COMBAT_SLOWDOWN_TICKS,
  evaluateTimePolicyForEvents,
  resetAnnouncementRing,
  SPEED_MULTIPLIERS,
  type SpeedMultiplier,
  type TimePolicyConfig,
} from "./fortress-helpers";

export interface FortressWorkerInitMsg {
  readonly type: "INIT";
  readonly seed: number;
  readonly width: number;
  readonly height: number;
  readonly depth: number;
  readonly aquifer: boolean;
  readonly dwarfCount: number;
  readonly commandRingSab: SharedArrayBuffer;
  readonly snapshotSab: SharedArrayBuffer;
  readonly camX?: number;
  readonly camY?: number;
  readonly camZ?: number;
  readonly tickIntervalMs?: number;
}

export type FortressWorkerInboundMsg =
  | FortressWorkerInitMsg
  | { readonly type: "STEP_ONCE"; readonly count?: number }
  | { readonly type: "SET_PAUSED"; readonly paused: boolean }
  | { readonly type: "SET_SPEED"; readonly speedMultiplier: SpeedMultiplier }
  | {
      readonly type: "SET_TIME_POLICY";
      readonly autoPauseOnHostileBreach?: boolean;
      readonly combatSlowdownEnabled?: boolean;
    }
  | {
      readonly type: "SET_CAMERA";
      readonly camX?: number;
      readonly camY?: number;
      readonly camZ?: number;
      readonly zWatches?: readonly ZWatchConfig[];
      readonly cursorWorldX?: number;
      readonly cursorWorldY?: number;
      readonly cursorWorldZ?: number;
    }
  | {
      readonly type: "IPC_COMMANDS";
      readonly requestId: number;
      readonly commands: readonly Command[];
    }
  | { readonly type: "IPC_QUERY"; readonly requestId: number; readonly kind: string }
  | { readonly type: "UPDATE_CIV_SNAPSHOT"; readonly civSnapshot?: CivUiSnapshot }
  | { readonly type: "APPLY_BOUNDARY_SIM_COMMANDS"; readonly commands: readonly SimCommand[] }
  | { readonly type: "REQUEST_SAVE"; readonly requestId: number; readonly filePath: string }
  | { readonly type: "LOAD_BYTES"; readonly requestId: number; readonly bytes: Uint8Array }
  | { readonly type: "STOP" };

declare const self: Worker;

const raws = createStarterRawRegistry();
let world: WorldState | null = null;
let commandRing: CommandRingBuffer | null = null;
let snapshotBuf: DoubleBufferedSnapshot | null = null;
let paused = false;
let camX = 0;
let camY = 0;
let camZ = 0;
let cursorTile: { readonly x: number; readonly y: number; readonly z: number } | undefined;
let zWatches: readonly ZWatchConfig[] = [];
let latestCivSnapshot: CivUiSnapshot | undefined;
let timer: ReturnType<typeof setInterval> | null = null;
const announcementRing = createAnnouncementRing();
const timePolicyState = createTimePolicyState(1);
let timePolicyConfig: TimePolicyConfig = {
  autoPauseOnHostileBreach: true,
  combatSlowdownEnabled: true,
  combatSlowdownDurationTicks: DEFAULT_COMBAT_SLOWDOWN_TICKS,
};
let tickAccumulator = 0;
let lastTimerMs = 0;
/** Dwarf Fortress pace: 100 sim ticks/sec at 1x => one 1200-tick day per ~12s wall clock. */
const BASE_TICKS_PER_SECOND = 100;
const MAX_STEPS_PER_TIMER = 64;
const pendingIpcCommands: Command[] = [];
const pendingBoundarySimCommands: SimCommand[] = [];
const pendingDailyCivCommands: CivCommand[] = [];

/**
 * Lay down a starter "ALL" stockpile a few tiles east of the embark wagon so the crew
 * immediately hauls the loose embark supplies instead of idling until the player acts.
 */
function seedStarterStockpile(w: WorldState): void {
  const uc = w.units.columns;
  let maxX = -1;
  let minY = Number.POSITIVE_INFINITY;
  let z = 0;
  for (let rawId = 1; rawId < w.units.nextId; rawId++) {
    const id = asUnitId(rawId);
    if (uc.alive[id] === 0 || uc.creatureTypeId[id] !== w.dwarfCreatureTypeId) continue;
    const ti = asTileIndex(uc.tileIndex[id] ?? 0);
    maxX = Math.max(maxX, indexToX(w.grid, ti));
    minY = Math.min(minY, indexToY(w.grid, ti));
    z = indexToZ(w.grid, ti);
  }
  if (maxX < 0) return;
  pendingBoundarySimCommands.push({
    kind: "CreateStockpile",
    x0: maxX + 3,
    y0: minY,
    z0: z,
    x1: maxX + 5,
    y1: minY + 2,
    z1: z,
    presetCode: "ALL",
  });
}

function publish(): void {
  if (world === null || snapshotBuf === null) return;
  const effectiveSpeed =
    timePolicyState.combatSlowdownRemainingTicks > 0
      ? Math.min(timePolicyState.userSpeed, 0.25)
      : timePolicyState.userSpeed;
  publishSnapshot(snapshotBuf, createReadonlyWorldView(world), {
    camX,
    camY,
    camZ,
    paused,
    zWatches,
    announcements: announcementRing.entries,
    speedMultiplier: effectiveSpeed,
    combatSlowdownActive: timePolicyState.combatSlowdownRemainingTicks > 0,
    ...(timePolicyState.autoPausedReason !== null
      ? { autoPausedReason: timePolicyState.autoPausedReason }
      : {}),
    ...(cursorTile !== undefined ? { cursorTile } : {}),
    ...(latestCivSnapshot !== undefined ? { civ: latestCivSnapshot } : {}),
  });
}

function advanceOneTick(): void {
  if (world === null || commandRing === null) return;
  const ringCmds = drainCommands(commandRing);
  const ipcCmds = pendingIpcCommands.splice(0, pendingIpcCommands.length);
  const boundaryCmds = pendingBoundarySimCommands.splice(0, pendingBoundarySimCommands.length);
  const incoming = [...ringCmds, ...ipcCmds];

  const immediateCivCmds = incoming.filter(isCivCommand);
  const simCmds: SimCommand[] = [...incoming.filter(isSimCommand), ...boundaryCmds];

  const events = stepWorld(world, simCmds);
  const view = createReadonlyWorldView(world);
  const pluginCmds = runPluginTickHooks(STD_PLUGINS, view, events);
  const pluginSimCmds = pluginCmds.filter(isSimCommand);
  const pluginCivCmds = pluginCmds.filter(isCivCommand);

  const allEvents =
    pluginSimCmds.length > 0 ? [...events, ...stepWorld(world, pluginSimCmds)] : events;

  appendSimEventAnnouncements(announcementRing, world, allEvents);
  appendNeedWarningAnnouncements(announcementRing, world);
  const policyRes = evaluateTimePolicyForEvents(timePolicyState, allEvents, timePolicyConfig);
  if (policyRes.shouldPause) {
    paused = true;
    tickAccumulator = 0;
  }

  const isDayBoundary = world.tick > 0 && world.tick % TICKS_PER_DAY === 0;
  const translatedCiv = translateSimEventsToCivCommands(allEvents, view, isDayBoundary);
  pendingDailyCivCommands.push(...pluginCivCmds, ...translatedCiv);

  if (immediateCivCmds.length > 0) {
    self.postMessage({ type: "CIV_COMMANDS_EMITTED", commands: immediateCivCmds });
  }

  if (isDayBoundary) {
    const batch = pendingDailyCivCommands.splice(0, pendingDailyCivCommands.length);
    self.postMessage({
      type: "FORT_DAY_BOUNDARY",
      dayIndex: Math.floor(world.tick / TICKS_PER_DAY),
      tick: world.tick,
      civCommands: batch,
    });
  }
}

self.onmessage = (event: MessageEvent<FortressWorkerInboundMsg>) => {
  const msg = event.data;
  if (msg.type === "INIT") {
    if (timer !== null) {
      clearInterval(timer);
      timer = null;
    }
    paused = false;
    timePolicyState.combatSlowdownRemainingTicks = 0;
    timePolicyState.autoPausedReason = null;
    tickAccumulator = 0;
    pendingIpcCommands.length = 0;
    pendingBoundarySimCommands.length = 0;
    pendingDailyCivCommands.length = 0;
    resetAnnouncementRing(announcementRing);
    world = generateEmbarkWorld({
      width: msg.width,
      height: msg.height,
      depth: msg.depth,
      seed: msg.seed,
      raws,
      aquifer: msg.aquifer,
      dwarfCount: msg.dwarfCount,
    });
    seedStarterStockpile(world);
    commandRing = attachCommandRingBuffer(msg.commandRingSab);
    snapshotBuf = attachDoubleBufferedSnapshot(msg.snapshotSab);
    const centered = computeCenteredCameraForWorld(
      world,
      snapshotBuf.viewCols,
      snapshotBuf.viewRows,
    );
    camX = msg.camX ?? centered.camX;
    camY = msg.camY ?? centered.camY;
    camZ = msg.camZ ?? centered.camZ;
    cursorTile = { x: centered.focusX, y: centered.focusY, z: camZ };
    publish();
    const intervalMs = msg.tickIntervalMs ?? 20;
    if (intervalMs > 0) {
      timer = setInterval(() => {
        const nowMs = performance.now();
        const elapsedMs = Math.min(lastTimerMs === 0 ? intervalMs : nowMs - lastTimerMs, 250);
        lastTimerMs = nowMs;
        if (!paused) {
          const eff =
            timePolicyState.combatSlowdownRemainingTicks > 0
              ? Math.min(timePolicyState.userSpeed, 0.25)
              : timePolicyState.userSpeed;
          tickAccumulator += eff * BASE_TICKS_PER_SECOND * (elapsedMs / 1000);
          const steps = Math.min(Math.floor(tickAccumulator), MAX_STEPS_PER_TIMER);
          tickAccumulator = Math.min(tickAccumulator - steps, MAX_STEPS_PER_TIMER);
          for (let i = 0; i < steps; i++) {
            advanceOneTick();
            if (paused) break;
          }
        }
        publish();
      }, intervalMs);
    }
    self.postMessage({
      type: "READY",
      tick: world.tick,
      hash: hashWorld(world),
      camX,
      camY,
      camZ,
      cursorWorldX: cursorTile.x,
      cursorWorldY: cursorTile.y,
      cursorWorldZ: cursorTile.z,
    });
    return;
  }

  if (msg.type === "STEP_ONCE" && world !== null) {
    const n = Math.max(1, msg.count ?? 1);
    for (let i = 0; i < n; i++) advanceOneTick();
    publish();
    self.postMessage({ type: "STEPPED", tick: world.tick, hash: hashWorld(world) });
    return;
  }

  if (msg.type === "SET_PAUSED") {
    paused = msg.paused;
    if (!paused) {
      timePolicyState.autoPausedReason = null;
    }
    publish();
    return;
  }

  if (msg.type === "SET_SPEED") {
    const valid = SPEED_MULTIPLIERS.includes(msg.speedMultiplier) ? msg.speedMultiplier : 1;
    timePolicyState.userSpeed = valid;
    tickAccumulator = 0;
    publish();
    return;
  }

  if (msg.type === "SET_TIME_POLICY") {
    timePolicyConfig = {
      autoPauseOnHostileBreach:
        msg.autoPauseOnHostileBreach ?? timePolicyConfig.autoPauseOnHostileBreach,
      combatSlowdownEnabled: msg.combatSlowdownEnabled ?? timePolicyConfig.combatSlowdownEnabled,
      combatSlowdownDurationTicks: timePolicyConfig.combatSlowdownDurationTicks,
    };
    return;
  }

  if (msg.type === "SET_CAMERA") {
    if (msg.camX !== undefined) camX = msg.camX;
    if (msg.camY !== undefined) camY = msg.camY;
    if (msg.camZ !== undefined) camZ = msg.camZ;
    if (msg.zWatches !== undefined) zWatches = msg.zWatches;
    if (
      msg.cursorWorldX !== undefined &&
      msg.cursorWorldY !== undefined &&
      msg.cursorWorldZ !== undefined
    ) {
      cursorTile = { x: msg.cursorWorldX, y: msg.cursorWorldY, z: msg.cursorWorldZ };
    }
    publish();
    return;
  }

  if (msg.type === "UPDATE_CIV_SNAPSHOT") {
    latestCivSnapshot = msg.civSnapshot;
    publish();
    return;
  }

  if (msg.type === "APPLY_BOUNDARY_SIM_COMMANDS" && world !== null) {
    pendingBoundarySimCommands.push(...msg.commands);
    return;
  }

  if (msg.type === "IPC_COMMANDS" && world !== null) {
    pendingIpcCommands.push(...msg.commands);
    advanceOneTick();
    publish();
    self.postMessage({
      type: "IPC_COMMANDS_DONE",
      requestId: msg.requestId,
      applied: msg.commands.length,
      tick: world.tick,
    });
    return;
  }

  if (msg.type === "IPC_QUERY" && world !== null) {
    const view = createReadonlyWorldView(world);
    let result: unknown;
    if (msg.kind === "status") {
      result = {
        tick: view.tick,
        units: view.listUnits().length,
        idleUnits: view.listIdleUnits().length,
        designated: view.getDesignatedCount(),
      };
    } else if (msg.kind === "stocks") {
      result = view.getItemStockCounts();
    } else if (msg.kind === "units") {
      result = view.listUnits();
    } else if (msg.kind === "buildings") {
      result = view.listBuildings();
    } else if (msg.kind === "zones") {
      result = view.listZones();
    } else if (msg.kind === "stockpiles") {
      result = view.listStockpiles();
    } else if (msg.kind === "workOrders") {
      result = view.listWorkOrders();
    } else if (msg.kind === "listIdleUnits") {
      result = view.listIdleUnits();
    } else if (msg.kind === "prospect") {
      result = prospectWorld(view, raws);
    } else if (msg.kind === "economy") {
      result = view.getEconomySummary();
    } else if (msg.kind === "artifacts") {
      result = view.listArtifacts();
    } else if (msg.kind === "minecartRoutes") {
      result = view.listMinecartRoutes();
    } else {
      result = { error: `Unknown query kind: ${msg.kind}` };
    }
    self.postMessage({ type: "IPC_QUERY_RESULT", requestId: msg.requestId, result });
    return;
  }

  if (msg.type === "REQUEST_SAVE" && world !== null) {
    const bytes = serializeWorld(world);
    const hash = hashWorld(world);
    const tick = world.tick;
    self.postMessage({
      type: "SAVE_PAYLOAD",
      requestId: msg.requestId,
      filePath: msg.filePath,
      bytes,
      hash,
      tick,
    });
    return;
  }

  if (msg.type === "LOAD_BYTES") {
    resetAnnouncementRing(announcementRing);
    world = deserializeWorld(msg.bytes, raws);
    const centered = computeCenteredCameraForWorld(
      world,
      snapshotBuf?.viewCols ?? 48,
      snapshotBuf?.viewRows ?? 30,
    );
    camX = centered.camX;
    camY = centered.camY;
    camZ = centered.camZ;
    cursorTile = { x: centered.focusX, y: centered.focusY, z: camZ };
    publish();
    self.postMessage({
      type: "LOAD_DONE",
      requestId: msg.requestId,
      tick: world.tick,
      hash: hashWorld(world),
      camX,
      camY,
      camZ,
      cursorWorldX: cursorTile.x,
      cursorWorldY: cursorTile.y,
      cursorWorldZ: cursorTile.z,
    });
    return;
  }

  if (msg.type === "STOP") {
    if (timer !== null) {
      clearInterval(timer);
      timer = null;
    }
    self.postMessage({ type: "STOPPED" });
  }
};
