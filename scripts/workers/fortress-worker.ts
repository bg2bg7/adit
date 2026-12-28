import { prospectWorld, runPluginTickHooks, STD_PLUGINS } from "@adit/plugins-std";
import {
  attachCommandRingBuffer,
  attachDoubleBufferedSnapshot,
  type Command,
  type CommandRingBuffer,
  createReadonlyWorldView,
  type DoubleBufferedSnapshot,
  drainCommands,
  publishSnapshot,
  type ZWatchConfig,
} from "@adit/protocol";
import { createStarterRawRegistry } from "@adit/raws";
import {
  deserializeWorld,
  generateEmbarkWorld,
  hashWorld,
  serializeWorld,
  stepWorld,
  type WorldState,
} from "@adit/sim-core";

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
  | {
      readonly type: "SET_CAMERA";
      readonly camX?: number;
      readonly camY?: number;
      readonly camZ?: number;
      readonly zWatches?: readonly ZWatchConfig[];
    }
  | {
      readonly type: "IPC_COMMANDS";
      readonly requestId: number;
      readonly commands: readonly Command[];
    }
  | { readonly type: "IPC_QUERY"; readonly requestId: number; readonly kind: string }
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
let zWatches: readonly ZWatchConfig[] = [];
let timer: ReturnType<typeof setInterval> | null = null;
const pendingIpcCommands: Command[] = [];

function publish(): void {
  if (world === null || snapshotBuf === null) return;
  publishSnapshot(snapshotBuf, createReadonlyWorldView(world), {
    camX,
    camY,
    camZ,
    paused,
    zWatches,
  });
}

function advanceOneTick(): void {
  if (world === null || commandRing === null) return;
  const ringCmds = drainCommands(commandRing);
  const ipcCmds = pendingIpcCommands.splice(0, pendingIpcCommands.length);
  const allCmds = [...ringCmds, ...ipcCmds].filter((c) => c.kind !== "AdvanceCivDay");
  const events = stepWorld(world, allCmds);
  const view = createReadonlyWorldView(world);
  const pluginCmds = runPluginTickHooks(STD_PLUGINS, view, events).filter(
    (c) => c.kind !== "AdvanceCivDay",
  );
  if (pluginCmds.length > 0) {
    stepWorld(world, pluginCmds);
  }
}

self.onmessage = (event: MessageEvent<FortressWorkerInboundMsg>) => {
  const msg = event.data;
  if (msg.type === "INIT") {
    world = generateEmbarkWorld({
      width: msg.width,
      height: msg.height,
      depth: msg.depth,
      seed: msg.seed,
      raws,
      aquifer: msg.aquifer,
      dwarfCount: msg.dwarfCount,
    });
    commandRing = attachCommandRingBuffer(msg.commandRingSab);
    snapshotBuf = attachDoubleBufferedSnapshot(msg.snapshotSab);
    camX = msg.camX ?? 0;
    camY = msg.camY ?? 0;
    camZ = msg.camZ ?? Math.max(0, Math.min(msg.depth - 4, Math.floor(msg.depth * 0.72)));
    publish();
    const intervalMs = msg.tickIntervalMs ?? 20;
    if (intervalMs > 0) {
      timer = setInterval(() => {
        if (!paused) {
          advanceOneTick();
        }
        publish();
      }, intervalMs);
    }
    self.postMessage({ type: "READY", tick: world.tick, hash: hashWorld(world), camZ });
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
    publish();
    return;
  }

  if (msg.type === "SET_CAMERA") {
    if (msg.camX !== undefined) camX = msg.camX;
    if (msg.camY !== undefined) camY = msg.camY;
    if (msg.camZ !== undefined) camZ = msg.camZ;
    if (msg.zWatches !== undefined) zWatches = msg.zWatches;
    publish();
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
    world = deserializeWorld(msg.bytes, raws);
    publish();
    self.postMessage({
      type: "LOAD_DONE",
      requestId: msg.requestId,
      tick: world.tick,
      hash: hashWorld(world),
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
