import type { AnnouncementEntry } from "@adit/protocol";
import { assertNever, asUnitId, type BuildingId, type TileIndex, type UnitId } from "@adit/raws";
import {
  getUnitName,
  HUNGER_THRESHOLD,
  indexToX,
  indexToY,
  indexToZ,
  type SimEvent,
  THIRST_THRESHOLD,
  UnitFaction,
  UnitStatus,
  type WorldState,
} from "@adit/sim-core";

export const MAX_ANNOUNCEMENTS = 128;
const NEED_WARN_COOLDOWN_TICKS = 200;

export interface CenteredCameraResult {
  readonly camX: number;
  readonly camY: number;
  readonly camZ: number;
  readonly focusX: number;
  readonly focusY: number;
  readonly focusZ: number;
}

/**
 * Computes a viewport-centered camera origin and focus tile centered on the
 * live citizen centroid (or the embark clearing fallback when no live citizens exist).
 */
export function computeCenteredCameraForWorld(
  world: WorldState,
  viewCols: number,
  viewRows: number,
): CenteredCameraResult {
  const { width, height, depth } = world.grid;
  const uc = world.units.columns;
  let sumX = 0;
  let sumY = 0;
  let sumZ = 0;
  let count = 0;

  for (let id = 1; id < world.units.nextId; id++) {
    if ((uc.alive[id] ?? 0) !== 1) continue;
    if ((uc.faction[id] ?? 0) !== UnitFaction.CITIZEN) continue;
    if ((uc.status[id] ?? 0) === UnitStatus.DEAD) continue;
    const ti = (uc.tileIndex[id] ?? 0) as TileIndex;
    sumX += indexToX(world.grid, ti);
    sumY += indexToY(world.grid, ti);
    sumZ += indexToZ(world.grid, ti);
    count += 1;
  }

  const focusX = count > 0 ? Math.floor(sumX / count) : Math.floor(width / 2);
  const focusY = count > 0 ? Math.floor(sumY / count) : Math.floor(height * 0.62);
  const focusZ =
    count > 0
      ? Math.round(sumZ / count)
      : Math.max(0, Math.min(depth - 1, Math.floor(depth * 0.72)));

  const safeCols = Math.max(1, viewCols);
  const safeRows = Math.max(1, viewRows);
  const maxCamX = Math.max(0, width - safeCols);
  const maxCamY = Math.max(0, height - safeRows);
  const camX = Math.max(0, Math.min(maxCamX, focusX - Math.floor(safeCols / 2)));
  const camY = Math.max(0, Math.min(maxCamY, focusY - Math.floor(safeRows / 2)));
  const camZ = Math.max(0, Math.min(depth - 1, focusZ));

  return { camX, camY, camZ, focusX, focusY, focusZ };
}

export interface AnnouncementRingState {
  nextId: number;
  readonly entries: AnnouncementEntry[];
  readonly lastNeedWarnTick: Map<string, number>;
}

export function createAnnouncementRing(): AnnouncementRingState {
  return {
    nextId: 1,
    entries: [],
    lastNeedWarnTick: new Map(),
  };
}

export function resetAnnouncementRing(state: AnnouncementRingState): void {
  state.nextId = 1;
  state.entries.length = 0;
  state.lastNeedWarnTick.clear();
}

export function pushAnnouncement(
  state: AnnouncementRingState,
  entry: Omit<AnnouncementEntry, "id">,
): AnnouncementEntry {
  const full: AnnouncementEntry = {
    id: state.nextId++,
    tick: entry.tick,
    severity: entry.severity,
    category: entry.category,
    text: entry.text,
    ...(entry.x !== undefined ? { x: entry.x } : {}),
    ...(entry.y !== undefined ? { y: entry.y } : {}),
    ...(entry.z !== undefined ? { z: entry.z } : {}),
    ...(entry.entityId !== undefined ? { entityId: entry.entityId } : {}),
  };
  state.entries.push(full);
  if (state.entries.length > MAX_ANNOUNCEMENTS) {
    state.entries.shift();
  }
  return full;
}

function tileCoords(
  world: WorldState,
  tileIndex: TileIndex,
): { readonly x: number; readonly y: number; readonly z: number } {
  return {
    x: indexToX(world.grid, tileIndex),
    y: indexToY(world.grid, tileIndex),
    z: indexToZ(world.grid, tileIndex),
  };
}

function unitCoords(
  world: WorldState,
  unitId: UnitId,
): { readonly x: number; readonly y: number; readonly z: number } | undefined {
  if (unitId <= 0 || unitId >= world.units.nextId) return undefined;
  const ti = (world.units.columns.tileIndex[unitId] ?? 0) as TileIndex;
  return tileCoords(world, ti);
}

function buildingCoords(
  world: WorldState,
  buildingId: BuildingId,
): { readonly x: number; readonly y: number; readonly z: number } | undefined {
  if (buildingId <= 0 || buildingId >= world.buildings.nextId) return undefined;
  const bc = world.buildings.columns;
  if ((bc.alive[buildingId] ?? 0) !== 1) return undefined;
  return {
    x: bc.originX[buildingId] ?? 0,
    y: bc.originY[buildingId] ?? 0,
    z: bc.originZ[buildingId] ?? 0,
  };
}

/**
 * Translates high-signal `SimEvent` items into structured `AnnouncementEntry` records.
 */
export function appendSimEventAnnouncements(
  state: AnnouncementRingState,
  world: WorldState,
  events: readonly SimEvent[],
): void {
  for (const ev of events) {
    switch (ev.kind) {
      case "CombatStrike": {
        const atk = getUnitName(world, ev.attackerId);
        const def = getUnitName(world, ev.defenderId);
        const pos = unitCoords(world, ev.defenderId);
        pushAnnouncement(state, {
          tick: ev.tick,
          severity: "ALERT",
          category: "COMBAT",
          text: ev.blocked
            ? `${def} blocked strike from ${atk}`
            : `${atk} struck ${def} (${ev.zone}, ${ev.damage} dmg)`,
          ...(pos !== undefined ? pos : {}),
          entityId: ev.defenderId,
        });
        break;
      }
      case "UnitDied": {
        const name = getUnitName(world, ev.unitId);
        const pos = unitCoords(world, ev.unitId);
        pushAnnouncement(state, {
          tick: ev.tick,
          severity: ev.faction === UnitFaction.CITIZEN ? "ALERT" : "INFO",
          category: "DEATH",
          text: `${name} has died!`,
          ...(pos !== undefined ? pos : {}),
          entityId: ev.unitId,
        });
        break;
      }
      case "ArtifactCreated": {
        const creator = getUnitName(world, ev.creatorUnitId);
        const pos = unitCoords(world, ev.creatorUnitId);
        pushAnnouncement(state, {
          tick: ev.tick,
          severity: "ALERT",
          category: "ARTIFACT",
          text: `${creator} created artifact ${ev.name}!`,
          ...(pos !== undefined ? pos : {}),
          entityId: ev.creatorUnitId,
        });
        break;
      }
      case "SiegeMaterialized": {
        const pos = unitCoords(world, ev.generalUnitId);
        pushAnnouncement(state, {
          tick: ev.tick,
          severity: "ALERT",
          category: "SIEGE",
          text: `Siege arrived (${ev.troopCount} ${ev.weaponTier.toLowerCase()} troops)!`,
          ...(pos !== undefined ? pos : {}),
          entityId: ev.generalUnitId,
        });
        break;
      }
      case "SapperBreached": {
        pushAnnouncement(state, {
          tick: ev.tick,
          severity: "ALERT",
          category: "SIEGE",
          text: `Enemy sapper breached defenses (${ev.tool})!`,
          x: ev.x,
          y: ev.y,
          z: ev.z,
          entityId: ev.sapperUnitId,
        });
        break;
      }
      case "CavernBreached": {
        const pos = tileCoords(world, ev.tile);
        pushAnnouncement(state, {
          tick: ev.tick,
          severity: "ALERT",
          category: "CAVERN",
          text: `Cavern breached! ${ev.exposedTiles} tiles exposed (${ev.hostilesSpotted} hostiles)`,
          ...pos,
        });
        break;
      }
      case "SquadAlerted": {
        const pos = tileCoords(world, ev.threatTile);
        pushAnnouncement(state, {
          tick: ev.tick,
          severity: "ALERT",
          category: "MILITARY",
          text: `Squad #${ev.squadId} alerted (${ev.alertAction})`,
          ...pos,
          entityId: ev.actorUnitId,
        });
        break;
      }
      case "JobCancelled": {
        const name = getUnitName(world, ev.unitId);
        const pos = tileCoords(world, ev.targetTile);
        pushAnnouncement(state, {
          tick: ev.tick,
          severity: "WARN",
          category: "JOB",
          text: `${name} cancelled job: ${ev.reason}`,
          ...pos,
          entityId: ev.unitId,
        });
        break;
      }
      case "TrapTriggered": {
        const victim = getUnitName(world, ev.victimUnitId);
        const pos = buildingCoords(world, ev.buildingId);
        pushAnnouncement(state, {
          tick: ev.tick,
          severity: "WARN",
          category: "TRAP",
          text: `${ev.trapKind} trap triggered by ${victim}`,
          ...(pos !== undefined ? pos : {}),
          entityId: ev.buildingId,
        });
        break;
      }
      case "PatientAdmitted": {
        const name = getUnitName(world, ev.unitId);
        const pos = unitCoords(world, ev.unitId);
        pushAnnouncement(state, {
          tick: ev.tick,
          severity: "WARN",
          category: "MEDICAL",
          text: `${name} admitted to hospital`,
          ...(pos !== undefined ? pos : {}),
          entityId: ev.unitId,
        });
        break;
      }
      case "SiegePhaseChanged": {
        pushAnnouncement(state, {
          tick: ev.tick,
          severity: "WARN",
          category: "SIEGE",
          text: `Siege #${ev.siegeId} phase: ${ev.phase} (morale ${ev.morale})`,
        });
        break;
      }
      case "BuildingCompleted": {
        const wsName = world.raws.workshopTypesById[ev.workshopTypeId]?.name ?? "Building";
        const pos = buildingCoords(world, ev.buildingId);
        pushAnnouncement(state, {
          tick: ev.tick,
          severity: "INFO",
          category: "BUILD",
          text: `Completed ${wsName}`,
          ...(pos !== undefined ? pos : {}),
          entityId: ev.buildingId,
        });
        break;
      }
      case "ReactionCompleted": {
        const rxName = world.raws.reactionsById[ev.reactionId]?.name ?? "Reaction";
        const pos = buildingCoords(world, ev.buildingId);
        pushAnnouncement(state, {
          tick: ev.tick,
          severity: "INFO",
          category: "CRAFT",
          text: `Finished ${rxName}`,
          ...(pos !== undefined ? pos : {}),
          entityId: ev.buildingId,
        });
        break;
      }
      case "MigrantsArrived": {
        pushAnnouncement(state, {
          tick: ev.tick,
          severity: "INFO",
          category: "MIGRANTS",
          text: `${ev.count} migrants arrived from node #${ev.originNodeId}`,
        });
        break;
      }
      case "VisitorArrived": {
        pushAnnouncement(state, {
          tick: ev.tick,
          severity: "INFO",
          category: "VISITOR",
          text: `Visitor ${ev.visitorName} arrived`,
        });
        break;
      }
      case "FortCaravanSettled": {
        pushAnnouncement(state, {
          tick: ev.tick,
          severity: "INFO",
          category: "TRADE",
          text: `Caravan settled (exp ${ev.exportedValue}, imp ${ev.importedValue})`,
        });
        break;
      }
      case "BreachSealed": {
        const pos = tileCoords(world, ev.tile);
        pushAnnouncement(state, {
          tick: ev.tick,
          severity: "INFO",
          category: "CAVERN",
          text: `Breach #${ev.breachId} sealed`,
          ...pos,
        });
        break;
      }
      case "PatientRecovered": {
        const name = getUnitName(world, ev.unitId);
        const pos = unitCoords(world, ev.unitId);
        pushAnnouncement(state, {
          tick: ev.tick,
          severity: "INFO",
          category: "MEDICAL",
          text: `${name} recovered from injuries`,
          ...(pos !== undefined ? pos : {}),
          entityId: ev.unitId,
        });
        break;
      }
      case "WoundedExtracted": {
        const wounded = getUnitName(world, ev.woundedUnitId);
        const rescuer = getUnitName(world, ev.rescuerUnitId);
        const pos = tileCoords(world, ev.safeTile);
        pushAnnouncement(state, {
          tick: ev.tick,
          severity: "INFO",
          category: "MEDICAL",
          text: `${rescuer} rescued ${wounded}`,
          ...pos,
          entityId: ev.woundedUnitId,
        });
        break;
      }
      case "EconomyActivated": {
        pushAnnouncement(state, {
          tick: ev.tick,
          severity: "INFO",
          category: "ECONOMY",
          text: `Fortress economy activated (${ev.citizenCount} citizens)`,
        });
        break;
      }
      case "ObsidianCast": {
        pushAnnouncement(state, {
          tick: ev.tick,
          severity: "INFO",
          category: "FLUID",
          text: `Obsidian cast at (${ev.x},${ev.y},${ev.z})`,
          x: ev.x,
          y: ev.y,
          z: ev.z,
        });
        break;
      }
      case "FortExpeditionLaunched": {
        pushAnnouncement(state, {
          tick: ev.tick,
          severity: "INFO",
          category: "EXPEDITION",
          text: `Expedition launched: ${ev.mission} to node #${ev.targetNodeId}`,
        });
        break;
      }
      case "ExpeditionLootReceived": {
        pushAnnouncement(state, {
          tick: ev.tick,
          severity: "INFO",
          category: "EXPEDITION",
          text: `Expedition #${ev.expeditionId} returned with loot`,
        });
        break;
      }
      case "TileMined":
      case "TileSmoothed":
      case "TerrainConstructed":
      case "JobCompleted":
      case "BuildingPlanStatusChanged":
      case "LeverPulled":
      case "MechanismToggled":
      case "EconomyWeeklyCleared":
      case "SquadRotated":
        // High-frequency routine events omitted from the announcement log.
        break;
      default:
        assertNever(ev);
    }
  }
}

/**
 * Emits throttled citizen thirst/hunger warnings into the announcement ring.
 */
export function appendNeedWarningAnnouncements(
  state: AnnouncementRingState,
  world: WorldState,
): void {
  const uc = world.units.columns;
  const thirstWarn = Math.floor(THIRST_THRESHOLD * 1.5);
  const hungerWarn = Math.floor(HUNGER_THRESHOLD * 1.5);

  for (let id = 1; id < world.units.nextId; id++) {
    if ((uc.alive[id] ?? 0) !== 1) continue;
    if ((uc.faction[id] ?? 0) !== UnitFaction.CITIZEN) continue;
    if ((uc.status[id] ?? 0) === UnitStatus.DEAD) continue;
    const unitId = asUnitId(id);

    const thirst = uc.thirst[id] ?? 0;
    if (thirst >= thirstWarn) {
      const key = `${id}:THIRST`;
      const last = state.lastNeedWarnTick.get(key);
      if (last === undefined || world.tick - last >= NEED_WARN_COOLDOWN_TICKS) {
        state.lastNeedWarnTick.set(key, world.tick);
        const pos = unitCoords(world, unitId);
        pushAnnouncement(state, {
          tick: world.tick,
          severity: "WARN",
          category: "NEEDS",
          text: `${getUnitName(world, unitId)} is dehydrated!`,
          ...(pos !== undefined ? pos : {}),
          entityId: unitId,
        });
      }
    }

    const hunger = uc.hunger[id] ?? 0;
    if (hunger >= hungerWarn) {
      const key = `${id}:HUNGER`;
      const last = state.lastNeedWarnTick.get(key);
      if (last === undefined || world.tick - last >= NEED_WARN_COOLDOWN_TICKS) {
        state.lastNeedWarnTick.set(key, world.tick);
        const pos = unitCoords(world, unitId);
        pushAnnouncement(state, {
          tick: world.tick,
          severity: "WARN",
          category: "NEEDS",
          text: `${getUnitName(world, unitId)} is starving!`,
          ...(pos !== undefined ? pos : {}),
          entityId: unitId,
        });
      }
    }
  }
}
