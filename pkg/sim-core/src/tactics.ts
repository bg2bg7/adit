import {
  asBuildingId,
  asItemId,
  asItemTypeId,
  asJobId,
  asMaterialId,
  asTileIndex,
  asUnitId,
  asWorkshopTypeId,
  getItemTypeDef,
  getMaterialDef,
  getWorkshopTypeDef,
  LABOR_BIT_COMBAT,
  LABOR_BIT_HAULING,
  LABOR_BIT_MEDICAL,
  NO_BUILDING,
  NO_ITEM,
  NO_JOB,
  NO_REGION,
  NO_SQUAD,
  NO_UNIT,
  type RegionId,
  type SquadId,
  type TileIndex,
  type UnitId,
} from "@adit/raws";
import { WoundFlag } from "./combat";
import {
  coordsToIndex,
  getTileFlags,
  getTileLiquidAt,
  getTileMaterial,
  getTileMetaAt,
  getTileShape,
  getTileShapeAt,
  inBounds,
  indexToX,
  indexToY,
  indexToZ,
  isTileRevealedAt,
  isTileWalkable,
  isTileWalkableAt,
  type StratumLayer,
  TileFlag,
  TileShape,
} from "./grid";
import {
  addHazardMemoryEntry,
  getCitizenThreatAt,
  getFactionHazardAt,
  getHostileThreatAt,
  hasLineOfSight,
  type InfluenceGridState,
} from "./influence";
import { findPath3D } from "./pathfinding";
import { getTileRegion } from "./regions";
import {
  JobKind,
  JobStatus,
  JobStep,
  type SimEvent,
  UnitFaction,
  UnitStatus,
  type WorldState,
} from "./sim";
import { getU8, getU16, getU32 } from "./soa/access";
import { BuildingStatus, getBuildingAtTile } from "./stores/buildings";
import type { SquadEntry, SquadRole } from "./stores/squads";
import { isStockpileAlive, itemMatchesStockpile } from "./stores/stockpiles";
import { isZoneAlive, ZoneRole } from "./stores/zones";
import {
  getItemLocationKind,
  getItemLocationTarget,
  LocationKind,
  removeFreeItemFromIndex,
} from "./tables/placement";
import { getBuddyUnitId, getRelationsForActor, type RelationEntry } from "./tables/relations";
import {
  hasAnyItemReservation,
  isResourceReserved,
  ResourceKind,
  reserveResource,
} from "./tables/reservation";

export type SiegePhase =
  "SCOUT_PROBE" | "ASSAULT_COUNTERPLAY" | "OBJECTIVE_RAID" | "COHESIVE_RETREAT";

export type SiegeObjectiveKind =
  "BREACH_FORT" | "RAID_PASTURE" | "RAID_MARKET" | "HUNT_VIP" | "BLOCKADE_CARAVAN";

export interface SiegeGroup {
  readonly id: number;
  readonly armyId: number;
  readonly factionId: number;
  phase: SiegePhase;
  objective: SiegeObjectiveKind;
  weaponTier: "CRUDE" | "IRON" | "STEEL";
  armorCoveragePct: number;
  supplyIntegrityPct: number;
  generalUnitId: UnitId;
  initialStrength: number;
  casualties: number;
  morale: number;
  phaseEnteredTick: number;
  nextThinkTick: number;
  retreatTile: TileIndex;
  targetVipUnitId: UnitId;
  readonly memberIds: UnitId[];
  readonly scoutIds: UnitId[];
  readonly sapperIds: UnitId[];
  readonly lostContactTiles: TileIndex[];
}

export interface BreachObjective {
  readonly id: number;
  readonly tile: TileIndex;
  readonly layer: StratumLayer;
  readonly fortRegionId: RegionId;
  readonly fortSeedTile?: TileIndex;
  readonly wildSeedTile: TileIndex;
  squadId: SquadId | null;
  active: boolean;
}

export interface TacticalState extends InfluenceGridState {
  nextSiegeId: number;
  readonly sieges: Map<number, SiegeGroup>;
  nextBreachId: number;
  readonly breachObjectives: Map<number, BreachObjective>;
  cautiousExcavation: boolean;
  /** Transient alert cooldowns by relationId (not required for core parity, reset deterministically). */
}

export function createTacticalState(): TacticalState {
  return {
    lastInfluenceTick: -1,
    citizenThreatChunks: new Map<number, Uint16Array>(),
    hostileThreatChunks: new Map<number, Uint16Array>(),
    hazardMemoryByFaction: new Map<number, Map<TileIndex, number>>(),
    nextSiegeId: 1,
    sieges: new Map<number, SiegeGroup>(),
    nextBreachId: 1,
    breachObjectives: new Map<number, BreachObjective>(),
    cautiousExcavation: true,
  };
}

function manhattan3DLocal(world: WorldState, a: TileIndex, b: TileIndex): number {
  return (
    Math.abs(indexToX(world.grid, a) - indexToX(world.grid, b)) +
    Math.abs(indexToY(world.grid, a) - indexToY(world.grid, b)) +
    Math.abs(indexToZ(world.grid, a) - indexToZ(world.grid, b)) * 2
  );
}

export function unitHasTagEquipped(world: WorldState, unitId: UnitId, tag: string): boolean {
  const eq = world.placement.itemsEquippedByUnit.get(unitId);
  if (eq === undefined || eq.length === 0) return false;
  for (const itemId of eq) {
    if (getU8(world.items.columns.alive, itemId) === 0) continue;
    const itDef = getItemTypeDef(
      world.raws,
      asItemTypeId(getU16(world.items.columns.itemTypeId, itemId)),
    );
    if (itDef.tags.includes(tag)) return true;
  }
  return false;
}

export function unitHasRangedWeapon(world: WorldState, unitId: UnitId): boolean {
  return unitHasTagEquipped(world, unitId, "RANGED");
}

export function unitHasReachWeapon(world: WorldState, unitId: UnitId): boolean {
  return unitHasTagEquipped(world, unitId, "REACH");
}

export function unitHasShield(world: WorldState, unitId: UnitId): boolean {
  return unitHasTagEquipped(world, unitId, "SHIELD");
}

export function unitHasWarhorn(world: WorldState, unitId: UnitId): boolean {
  return unitHasTagEquipped(world, unitId, "WARHORN");
}

export function unitHasPickEquipped(world: WorldState, unitId: UnitId): boolean {
  return unitHasTagEquipped(world, unitId, "MINING_TOOL");
}

export interface TacticalCallbacks {
  readonly allocateJob: (world: WorldState) => ReturnType<typeof asJobId>;
  readonly cancelJob: (
    world: WorldState,
    jobId: ReturnType<typeof asJobId>,
    reason: "DESIGNATION_CANCELLED" | "NO_PATH" | "INVALID_TARGET",
    events: SimEvent[],
  ) => void;
  readonly exileUnit: (world: WorldState, unitId: UnitId, events: SimEvent[]) => void;
}

function isHostileAlive(world: WorldState, uId: UnitId): boolean {
  return (
    uId > NO_UNIT &&
    uId < world.units.nextId &&
    getU8(world.units.columns.alive, uId) === 1 &&
    getU8(world.units.columns.faction, uId) === UnitFaction.HOSTILE
  );
}

function isTileAdjacentToWallOrFortification(
  world: WorldState,
  x: number,
  y: number,
  z: number,
): boolean {
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      if (dx === 0 && dy === 0) continue;
      if (Math.abs(dx) + Math.abs(dy) !== 1) continue;
      const nx = x + dx;
      const ny = y + dy;
      if (!inBounds(world.grid, nx, ny, z)) return true;
      if (getTileShape(world.grid, nx, ny, z) === TileShape.SOLID_WALL) return true;
      const bId = getBuildingAtTile(world.buildings, coordsToIndex(world.grid, nx, ny, z));
      if (bId !== NO_BUILDING) {
        const ws = getWorkshopTypeDef(
          world.raws,
          asWorkshopTypeId(getU16(world.buildings.columns.workshopTypeId, bId)),
        );
        if (ws.code === "FORTIFICATION") return true;
      }
    }
  }
  return false;
}

function isTileAdjacentToFortification(
  world: WorldState,
  x: number,
  y: number,
  z: number,
): boolean {
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      if (dx === 0 && dy === 0) continue;
      const nx = x + dx;
      const ny = y + dy;
      if (!inBounds(world.grid, nx, ny, z)) continue;
      const bId = getBuildingAtTile(world.buildings, coordsToIndex(world.grid, nx, ny, z));
      if (bId === NO_BUILDING) continue;
      const ws = getWorkshopTypeDef(
        world.raws,
        asWorkshopTypeId(getU16(world.buildings.columns.workshopTypeId, bId)),
      );
      if (ws.code === "FORTIFICATION") return true;
    }
  }
  return false;
}

function selectSquadLeader(world: WorldState, squad: SquadEntry): UnitId {
  const uc = world.units.columns;
  let bestId: UnitId = NO_UNIT;
  let bestScore = -1;
  for (const mId of squad.memberIds) {
    if (getU8(uc.alive, mId) === 0) continue;
    const score = getU8(uc.skillTactics, mId) * 2 + getU8(uc.skillCombat, mId);
    if (score > bestScore || (score === bestScore && (bestId === NO_UNIT || mId < bestId))) {
      bestScore = score;
      bestId = mId;
    }
  }
  squad.leaderUnitId = bestId;
  return bestId;
}

function assignFormationSlots(world: WorldState, squad: SquadEntry): void {
  const uc = world.units.columns;
  squad.slotAssignments.clear();
  squad.roleAssignments.clear();
  const aliveMembers = squad.memberIds.filter((m) => getU8(uc.alive, m) === 1);
  if (aliveMembers.length === 0) return;

  const leaderId =
    squad.leaderUnitId !== NO_UNIT ? squad.leaderUnitId : (aliveMembers[0] ?? NO_UNIT);
  if (leaderId === NO_UNIT) return;
  const anchor = squad.stationTile ?? asTileIndex(getU32(uc.tileIndex, leaderId));
  const ax = indexToX(world.grid, anchor);
  const ay = indexToY(world.grid, anchor);
  const az = indexToZ(world.grid, anchor);
  const anchorRegion = getTileRegion(world.regions, anchor);
  if (anchorRegion === NO_REGION) return;

  // Determine facing toward nearest hostile.
  let bestH: TileIndex | null = null;
  let bestHDist = 0x7fffffff;
  for (let rawU = 1; rawU < world.units.nextId; rawU++) {
    const hId = asUnitId(rawU);
    if (getU8(uc.alive, hId) === 0 || getU8(uc.faction, hId) !== UnitFaction.HOSTILE) continue;
    const ht = asTileIndex(getU32(uc.tileIndex, hId));
    if (!isTileRevealedAt(world.grid, ht)) continue;
    const d = manhattan3DLocal(world, anchor, ht);
    if (d < bestHDist) {
      bestHDist = d;
      bestH = ht;
    }
  }
  let fx = squad.facingDx;
  let fy = squad.facingDy;
  if (bestH !== null) {
    const dx = indexToX(world.grid, bestH) - ax;
    const dy = indexToY(world.grid, bestH) - ay;
    if (dx !== 0 || dy !== 0) {
      if (Math.abs(dx) >= Math.abs(dy)) {
        fx = dx > 0 ? 1 : -1;
        fy = 0;
      } else {
        fx = 0;
        fy = dy > 0 ? 1 : -1;
      }
      squad.facingDx = fx;
      squad.facingDy = fy;
    }
  }
  if (fx === 0 && fy === 0) {
    fx = 1;
    fy = 0;
  }

  // Gather candidate walkable tiles around anchor.
  const candidates: {
    readonly tile: TileIndex;
    readonly x: number;
    readonly y: number;
    readonly z: number;
    readonly dot: number;
    readonly perp: number;
    readonly wallAdj: boolean;
    readonly fortAdj: boolean;
    readonly danger: number;
    readonly support: number;
  }[] = [];

  for (let dz = 0; dz <= 1; dz++) {
    const z = az + dz;
    if (z >= world.grid.depth) continue;
    for (let dy = -4; dy <= 4; dy++) {
      for (let dx = -4; dx <= 4; dx++) {
        const x = ax + dx;
        const y = ay + dy;
        if (!inBounds(world.grid, x, y, z)) continue;
        if (!isTileWalkable(world.grid, x, y, z)) continue;
        const t = coordsToIndex(world.grid, x, y, z);
        if (getTileRegion(world.regions, t) !== anchorRegion) continue;
        const dot = dx * fx + dy * fy;
        const perp = Math.abs(-dx * fy + dy * fx);
        candidates.push({
          tile: t,
          x,
          y,
          z,
          dot,
          perp,
          wallAdj: isTileAdjacentToWallOrFortification(world, x, y, z),
          fortAdj: isTileAdjacentToFortification(world, x, y, z),
          danger: getHostileThreatAt(world.tactical, world.grid, t),
          support: getCitizenThreatAt(world.tactical, world.grid, t),
        });
      }
    }
  }
  if (candidates.length === 0) return;

  // Classify roles deterministically.
  const frontIds: UnitId[] = [];
  const poleIds: UnitId[] = [];
  const rangedIds: UnitId[] = [];
  const reserveIds: UnitId[] = [];
  for (const mId of aliveMembers) {
    const wounds = getU8(uc.woundFlags, mId);
    const hp = getU16(uc.hp, mId);
    const maxHp = getU16(uc.maxHp, mId);
    if ((wounds & (WoundFlag.BLEEDING | WoundFlag.FRACTURED)) !== 0 || hp * 2 < maxHp) {
      squad.roleAssignments.set(mId, "RESERVE");
      reserveIds.push(mId);
    } else if (unitHasRangedWeapon(world, mId)) {
      squad.roleAssignments.set(mId, "REAR_RANGED");
      rangedIds.push(mId);
    } else if (unitHasReachWeapon(world, mId)) {
      squad.roleAssignments.set(mId, "POLEARM");
      poleIds.push(mId);
    } else {
      squad.roleAssignments.set(mId, "FRONT_MELEE");
      frontIds.push(mId);
    }
  }

  const used = new Set<TileIndex>();
  const pickSlot = (
    unitId: UnitId,
    role: SquadRole,
    scorer: (c: (typeof candidates)[number]) => number,
  ): void => {
    let bestTile: TileIndex | null = null;
    let bestScore = -0x7fffffff;
    for (const c of candidates) {
      if (used.has(c.tile)) continue;
      if (role !== "REAR_RANGED" && c.z !== az) continue;
      const sc = scorer(c);
      if (sc > bestScore || (sc === bestScore && (bestTile === null || c.tile < bestTile))) {
        bestScore = sc;
        bestTile = c.tile;
      }
    }
    if (bestTile !== null) {
      used.add(bestTile);
      squad.slotAssignments.set(unitId, bestTile);
    }
  };

  // Heavy melee front line (shield-bearers first).
  frontIds.sort(
    (a, b) => (unitHasShield(world, b) ? 1 : 0) - (unitHasShield(world, a) ? 1 : 0) || a - b,
  );
  for (const mId of frontIds) {
    pickSlot(mId, "FRONT_MELEE", (c) => {
      let s = 1000 - Math.abs(c.dot) * 40 - c.perp * 10;
      if (squad.formation === "SHIELD_WALL" && c.wallAdj) s += 15;
      if (c.dot > 0) s -= 25;
      if (c.dot === 0 && c.perp <= 1) s += 25;
      return s;
    });
  }
  for (const mId of poleIds) {
    pickSlot(mId, "POLEARM", (c) => {
      return 1000 - Math.abs(c.dot + 1) * 35 - c.perp * 10 + (c.dot > 0 ? -40 : 0);
    });
  }
  for (const mId of rangedIds) {
    pickSlot(mId, "REAR_RANGED", (c) => {
      let s = 1000 - Math.abs(c.dot + 2) * 28 - c.perp * 10;
      if (c.fortAdj) s += 35;
      if (c.z > az) s += 45;
      if (c.dot >= 0) s -= 60;
      s += Math.min(40, Math.floor((c.support - c.danger) / 5));
      return s;
    });
  }
  for (const mId of reserveIds) {
    pickSlot(mId, "RESERVE", (c) => {
      return 1000 - Math.abs(c.dot + 3) * 20 - c.perp * 8 - c.danger * 2 + (c.dot < -1 ? 40 : 0);
    });
  }
}

function selectSquadFocusTarget(world: WorldState, squad: SquadEntry): void {
  const uc = world.units.columns;
  const leaderId = squad.leaderUnitId;
  if (leaderId === NO_UNIT || getU8(uc.alive, leaderId) === 0) {
    squad.focusTargetId = NO_UNIT;
    return;
  }
  const anchor = squad.stationTile ?? asTileIndex(getU32(uc.tileIndex, leaderId));
  const anchorRegion = getTileRegion(world.regions, anchor);
  const maxRange =
    squad.leash === "HOLD_LINE"
      ? 9
      : squad.leash === "DEFEND_ZONE"
        ? Math.max(squad.leashRadius, 8)
        : 24;

  let bestTarget: UnitId = NO_UNIT;
  let bestPriority = -1;
  for (let rawU = 1; rawU < world.units.nextId; rawU++) {
    const hId = asUnitId(rawU);
    if (getU8(uc.alive, hId) === 0 || getU8(uc.faction, hId) !== UnitFaction.HOSTILE) continue;
    const hTile = asTileIndex(getU32(uc.tileIndex, hId));
    if (!isTileRevealedAt(world.grid, hTile)) continue;
    if (getTileRegion(world.regions, hTile) !== anchorRegion) continue;
    const d = manhattan3DLocal(world, anchor, hTile);
    if (d > maxRange) continue;
    const hp = Math.max(1, getU16(uc.hp, hId));
    const threat = 10 + getU8(uc.skillCombat, hId) + (unitHasRangedWeapon(world, hId) ? 6 : 0);
    const priority = Math.round((threat * 100) / hp) - d * 2;
    if (priority > bestPriority || (priority === bestPriority && hId < bestTarget)) {
      bestPriority = priority;
      bestTarget = hId;
    }
  }
  squad.focusTargetId = bestTarget;
}

/**
 * Coarse-cadence two-tier Squad Brain (10-50 ticks scaled by leader Military Tactics skill).
 */
export function stepSquadBrains(world: WorldState, events: SimEvent[]): void {
  const uc = world.units.columns;
  const sqIds = [...world.squads.entries.keys()].sort((a, b) => a - b);
  for (const sqId of sqIds) {
    const squad = world.squads.entries.get(sqId);
    if (squad === undefined || !squad.alive) continue;
    if (world.tick < squad.nextThinkTick && !squad.alerted) continue;

    const leaderId = selectSquadLeader(world, squad);
    const tactics = leaderId !== NO_UNIT ? getU8(uc.skillTactics, leaderId) : 0;
    const interval = Math.max(10, Math.min(50, 50 - tactics * 2));
    squad.nextThinkTick = world.tick + interval;
    squad.alerted = false;

    // Reserve rotation policy check.
    const aliveMembers = squad.memberIds.filter((m) => getU8(uc.alive, m) === 1);
    if (
      aliveMembers.length > 0 &&
      squad.schedule !== "OFF_DUTY" &&
      squad.reservePolicy.reserveSquadId !== NO_SQUAD
    ) {
      const reserve = world.squads.entries.get(squad.reservePolicy.reserveSquadId);
      if (
        reserve?.alive &&
        (reserve.schedule === "OFF_DUTY" || reserve.schedule === "TRAIN") &&
        reserve.memberIds.some((m) => getU8(uc.alive, m) === 1)
      ) {
        let fatigued = 0;
        let wounded = 0;
        for (const mId of aliveMembers) {
          if (getU16(uc.fatigue, mId) >= squad.reservePolicy.rotateFatigueThreshold) fatigued++;
          if (
            (getU8(uc.woundFlags, mId) & (WoundFlag.BLEEDING | WoundFlag.FRACTURED)) !== 0 ||
            getU16(uc.hp, mId) * 2 < getU16(uc.maxHp, mId)
          ) {
            wounded++;
          }
        }
        const woundedPct = Math.round((wounded * 100) / aliveMembers.length);
        const shouldRotate =
          fatigued * 2 >= aliveMembers.length ||
          woundedPct >= squad.reservePolicy.rotateWoundedRatioPct;
        if (shouldRotate) {
          reserve.schedule = squad.schedule;
          reserve.stationTile = squad.stationTile;
          reserve.leash = squad.leash;
          reserve.leashRadius = squad.leashRadius;
          reserve.formation = squad.formation;
          reserve.alerted = true;
          reserve.nextThinkTick = world.tick;
          squad.schedule = "OFF_DUTY";
          events.push({
            kind: "SquadRotated",
            tick: world.tick,
            outgoingSquadId: squad.id,
            incomingSquadId: reserve.id,
          });
          continue;
        }
      }
    }

    if (squad.schedule === "STATION" || squad.schedule === "KILL") {
      assignFormationSlots(world, squad);
      selectSquadFocusTarget(world, squad);
    } else {
      squad.focusTargetId = NO_UNIT;
    }
  }
}

export function resolveRelationPrincipal(world: WorldState, rel: RelationEntry): UnitId {
  const uc = world.units.columns;
  if (rel.target.kind === "UNIT") {
    const t = rel.target.unitId;
    if (t > NO_UNIT && t < world.units.nextId && getU8(uc.alive, t) === 1) {
      return t;
    }
    return NO_UNIT;
  }
  // ROLE_IN_ZONE: pick closest alive citizen matching labor bit and z range (and optional zoneId).
  const actorTile = asTileIndex(getU32(uc.tileIndex, rel.actorUnitId));
  const actorRegion = getTileRegion(world.regions, actorTile);
  let bestId: UnitId = NO_UNIT;
  let bestDist = 0x7fffffff;
  const targetZoneTiles =
    rel.target.zoneId !== undefined ? world.zones.tilesByZone.get(rel.target.zoneId) : undefined;
  for (let rawU = 1; rawU < world.units.nextId; rawU++) {
    const uId = asUnitId(rawU);
    if (uId === rel.actorUnitId) continue;
    if (getU8(uc.alive, uId) === 0) continue;
    if (getU8(uc.faction, uId) !== UnitFaction.CITIZEN) continue;
    if ((getU32(uc.laborMask, uId) & rel.target.laborBit) === 0) continue;
    const t = asTileIndex(getU32(uc.tileIndex, uId));
    const z = indexToZ(world.grid, t);
    if (z < rel.target.zMin || z > rel.target.zMax) continue;
    if (targetZoneTiles !== undefined && !targetZoneTiles.has(t)) continue;
    if (actorRegion !== NO_REGION && getTileRegion(world.regions, t) !== actorRegion) continue;
    const d = manhattan3DLocal(world, actorTile, t);
    if (d < bestDist || (d === bestDist && uId < bestId)) {
      bestDist = d;
      bestId = uId;
    }
  }
  return bestId;
}

export function findNearestSafeTileForUnit(
  world: WorldState,
  unitTile: TileIndex,
  threatTile: TileIndex,
  minDist = 4,
): TileIndex | null {
  const ux = indexToX(world.grid, unitTile);
  const uy = indexToY(world.grid, unitTile);
  const uz = indexToZ(world.grid, unitTile);
  const region = getTileRegion(world.regions, unitTile);
  if (region === NO_REGION) return null;

  let bestTile: TileIndex | null = null;
  let bestScore = -0x7fffffff;
  for (let dy = -6; dy <= 6; dy++) {
    for (let dx = -6; dx <= 6; dx++) {
      const x = ux + dx;
      const y = uy + dy;
      if (!inBounds(world.grid, x, y, uz)) continue;
      if (!isTileWalkable(world.grid, x, y, uz)) continue;
      const t = coordsToIndex(world.grid, x, y, uz);
      if (getTileRegion(world.regions, t) !== region) continue;
      const dThreat = manhattan3DLocal(world, t, threatTile);
      if (dThreat < minDist) continue;
      const dMe = Math.abs(dx) + Math.abs(dy);
      const danger = getHostileThreatAt(world.tactical, world.grid, t);
      const score = dThreat * 12 - dMe * 3 - danger * 2;
      if (score > bestScore || (score === bestScore && (bestTile === null || t < bestTile))) {
        bestScore = score;
        bestTile = t;
      }
    }
  }
  return bestTile;
}

function findDragToSafetyTile(world: WorldState, woundedId: UnitId): TileIndex | null {
  const uc = world.units.columns;
  const wTile = asTileIndex(getU32(uc.tileIndex, woundedId));
  const wRegion = getTileRegion(world.regions, wTile);
  if (wRegion === NO_REGION) return null;

  // Prefer a reachable safe Hospital tile if one exists.
  let bestHospital: TileIndex | null = null;
  let bestHospDist = 0x7fffffff;
  for (const [zId, tiles] of world.zones.tilesByZone) {
    if (!isZoneAlive(world.zones, zId)) continue;
    if (getU8(world.zones.columns.role, zId) !== ZoneRole.HOSPITAL) continue;
    for (const t of tiles) {
      if (getTileRegion(world.regions, t) !== wRegion) continue;
      if (getHostileThreatAt(world.tactical, world.grid, t) > 0) continue;
      const d = manhattan3DLocal(world, wTile, t);
      if (d >= 2 && d < bestHospDist) {
        bestHospDist = d;
        bestHospital = t;
      }
    }
  }
  if (bestHospital !== null && bestHospDist <= 14) return bestHospital;

  const sqId = getU16(uc.squadId, woundedId) as SquadId;
  const squad = sqId !== NO_SQUAD ? world.squads.entries.get(sqId) : undefined;
  const fx = squad?.facingDx ?? 1;
  const fy = squad?.facingDy ?? 0;
  const anchor = squad?.stationTile ?? wTile;
  const ax = indexToX(world.grid, anchor);
  const ay = indexToY(world.grid, anchor);
  const az = indexToZ(world.grid, anchor);

  let bestTile: TileIndex | null = null;
  let bestScore = -0x7fffffff;
  for (let dy = -6; dy <= 6; dy++) {
    for (let dx = -6; dx <= 6; dx++) {
      const x = ax + dx;
      const y = ay + dy;
      if (!inBounds(world.grid, x, y, az)) continue;
      if (!isTileWalkable(world.grid, x, y, az)) continue;
      const t = coordsToIndex(world.grid, x, y, az);
      if (t === wTile) continue;
      if (getTileRegion(world.regions, t) !== wRegion) continue;
      const rearDot = -(dx * fx + dy * fy);
      if (rearDot < 2) continue;
      const danger = getHostileThreatAt(world.tactical, world.grid, t);
      const score = rearDot * 15 - danger * 10 - manhattan3DLocal(world, wTile, t) * 2;
      if (score > bestScore || (score === bestScore && (bestTile === null || t < bestTile))) {
        bestScore = score;
        bestTile = t;
      }
    }
  }
  return bestTile;
}

export function tryAssignDragToSafety(
  world: WorldState,
  rescuerId: UnitId,
  unitTile: TileIndex,
  unitRegion: RegionId,
  cb: TacticalCallbacks,
): boolean {
  const uc = world.units.columns;
  const rescuerWounds = getU8(uc.woundFlags, rescuerId);
  if ((rescuerWounds & (WoundFlag.BLEEDING | WoundFlag.FRACTURED)) !== 0) return false;

  const buddyId = getBuddyUnitId(world.relations, rescuerId);
  const mySquadId = getU16(uc.squadId, rescuerId) as SquadId;

  const candidates: UnitId[] = [];
  if (buddyId !== NO_UNIT) {
    candidates.push(buddyId);
  }
  if (mySquadId !== NO_SQUAD) {
    const squad = world.squads.entries.get(mySquadId);
    if (squad?.alive) {
      for (const mId of squad.memberIds) {
        if (mId !== rescuerId && mId !== buddyId) candidates.push(mId);
      }
    }
  }
  if (candidates.length === 0) return false;

  for (const woundedId of candidates) {
    if (getU8(uc.alive, woundedId) === 0) continue;
    if (getU8(uc.faction, woundedId) !== UnitFaction.CITIZEN) continue;
    const wFlags = getU8(uc.woundFlags, woundedId);
    if ((wFlags & (WoundFlag.BLEEDING | WoundFlag.FRACTURED)) === 0) continue;
    if (isResourceReserved(world.reservations, ResourceKind.UNIT, woundedId)) continue;
    const wTile = asTileIndex(getU32(uc.tileIndex, woundedId));
    if (getTileRegion(world.regions, wTile) !== unitRegion) continue;

    // Only extract if exposed near front line / threat (skip if already behind line in safe tile).
    const safeTile = findDragToSafetyTile(world, woundedId);
    if (safeTile === null || safeTile === wTile) continue;

    const squad = mySquadId !== NO_SQUAD ? world.squads.entries.get(mySquadId) : undefined;
    let exposed = getHostileThreatAt(world.tactical, world.grid, wTile) > 0;
    if (!exposed && squad !== undefined && squad.stationTile !== null) {
      const dx = indexToX(world.grid, wTile) - indexToX(world.grid, squad.stationTile);
      const dy = indexToY(world.grid, wTile) - indexToY(world.grid, squad.stationTile);
      const rearDot = -(dx * squad.facingDx + dy * squad.facingDy);
      if (rearDot < 2) exposed = true;
    }
    if (!exposed) continue;

    const pathToWounded = findPath3D(world.grid, world.regions, unitTile, wTile, world.pathScratch);
    if (pathToWounded === null) continue;

    const jobId = cb.allocateJob(world);
    if (!reserveResource(world.reservations, jobId, ResourceKind.UNIT, woundedId)) {
      world.jobs.columns.status[jobId] = JobStatus.CANCELLED;
      return false;
    }
    const jc = world.jobs.columns;
    jc.kind[jobId] = JobKind.DRAG_TO_SAFETY;
    jc.step[jobId] = pathToWounded.length === 0 ? JobStep.FETCH_ITEM : JobStep.FETCH_ITEM;
    jc.unitId[jobId] = rescuerId;
    jc.targetTile[jobId] = wTile;
    jc.destTile[jobId] = safeTile;
    jc.itemCount[jobId] = woundedId;
    jc.laborBit[jobId] = LABOR_BIT_MEDICAL;
    uc.status[rescuerId] = UnitStatus.WORKING;
    uc.activeJobId[rescuerId] = jobId;
    world.units.paths.set(rescuerId, pathToWounded);
    return true;
  }
  return false;
}

function tryWakeAlertSquad(
  world: WorldState,
  rel: RelationEntry,
  threatTile: TileIndex,
  events: SimEvent[],
): boolean {
  if (rel.alertSquadId === NO_SQUAD) return false;
  const squad = world.squads.entries.get(rel.alertSquadId);
  if (squad === undefined || !squad.alive) return false;
  if (world.tick - rel.lastTriggeredTick < 20) return false;

  const uc = world.units.columns;
  const actorTile = asTileIndex(getU32(uc.tileIndex, rel.actorUnitId));
  const actorZ = indexToZ(world.grid, actorTile);
  let squadZ = actorZ;
  if (squad.stationTile !== null) {
    squadZ = indexToZ(world.grid, squad.stationTile);
  } else {
    for (const mId of squad.memberIds) {
      if (getU8(uc.alive, mId) === 1) {
        squadZ = indexToZ(world.grid, asTileIndex(getU32(uc.tileIndex, mId)));
        break;
      }
    }
  }
  if (squadZ !== actorZ && rel.requireWarhornCrossZ && !unitHasWarhorn(world, rel.actorUnitId)) {
    return false;
  }

  rel.lastTriggeredTick = world.tick;
  squad.alerted = true;
  squad.nextThinkTick = world.tick;
  if (rel.alertAction === "RALLY_TO_ACTOR") {
    squad.stationTile = threatTile;
    squad.schedule = "KILL";
    squad.leash = "PURSUE";
  } else if (rel.alertAction === "HOLD_NEAREST_CHOKE") {
    squad.stationTile = actorTile;
    squad.schedule = "STATION";
    squad.leash = "HOLD_LINE";
  } else {
    // SOUND_BURROW_ALARM: wake squad to intercept immediately.
    squad.stationTile = actorTile;
    squad.schedule = "KILL";
    squad.leash = "DEFEND_ZONE";
  }
  events.push({
    kind: "SquadAlerted",
    tick: world.tick,
    relationId: rel.id,
    actorUnitId: rel.actorUnitId,
    squadId: squad.id,
    alertAction: rel.alertAction,
    threatTile,
  });
  return true;
}

function findSpottedHostileNear(world: WorldState, originTile: TileIndex, maxDist: number): UnitId {
  const uc = world.units.columns;
  const ox = indexToX(world.grid, originTile);
  const oy = indexToY(world.grid, originTile);
  const oz = indexToZ(world.grid, originTile);
  const originRegion = getTileRegion(world.regions, originTile);
  let bestId: UnitId = NO_UNIT;
  let bestDist = 0x7fffffff;
  for (let rawU = 1; rawU < world.units.nextId; rawU++) {
    const hId = asUnitId(rawU);
    if (getU8(uc.alive, hId) === 0 || getU8(uc.faction, hId) !== UnitFaction.HOSTILE) continue;
    const hTile = asTileIndex(getU32(uc.tileIndex, hId));
    if (!isTileRevealedAt(world.grid, hTile)) continue;
    const hx = indexToX(world.grid, hTile);
    const hy = indexToY(world.grid, hTile);
    const hz = indexToZ(world.grid, hTile);
    const d = Math.abs(hx - ox) + Math.abs(hy - oy) + Math.abs(hz - oz) * 2;
    if (d > maxDist) continue;
    const sameReg =
      originRegion !== NO_REGION && getTileRegion(world.regions, hTile) === originRegion;
    if (!sameReg && !hasLineOfSight(world.grid, ox, oy, oz, hx, hy, hz)) continue;
    if (d <= 6 || hasLineOfSight(world.grid, ox, oy, oz, hx, hy, hz)) {
      if (d < bestDist || (d === bestDist && hId < bestId)) {
        bestDist = d;
        bestId = hId;
      }
    }
  }
  return bestId;
}

/**
 * Tick-level tactical relation monitor for ESCORT alerts, principal flee,
 * WATCH_AND_ALERT sentries, and RELIEVE_SHIFT fatigue handoffs.
 */
export function stepTacticalRelations(
  world: WorldState,
  events: SimEvent[],
  cb: TacticalCallbacks,
): void {
  const uc = world.units.columns;
  const relIds = [...world.relations.entries.keys()].sort((a, b) => a - b);
  for (const rid of relIds) {
    const rel = world.relations.entries.get(rid);
    if (rel === undefined || !rel.alive) continue;
    const actorId = rel.actorUnitId;
    if (actorId <= NO_UNIT || actorId >= world.units.nextId || getU8(uc.alive, actorId) === 0) {
      continue;
    }
    const actorTile = asTileIndex(getU32(uc.tileIndex, actorId));

    if (rel.kind === "ESCORT") {
      const principalId = resolveRelationPrincipal(world, rel);
      const nearActor = findSpottedHostileNear(world, actorTile, 10);
      const nearPrincipal =
        principalId !== NO_UNIT
          ? findSpottedHostileNear(world, asTileIndex(getU32(uc.tileIndex, principalId)), 10)
          : NO_UNIT;
      const threatId = nearActor !== NO_UNIT ? nearActor : nearPrincipal;
      if (threatId === NO_UNIT) continue;

      const threatTile = asTileIndex(getU32(uc.tileIndex, threatId));
      tryWakeAlertSquad(world, rel, threatTile, events);

      // Shield fleeing civilian principal if non-combatant and exposed.
      if (
        principalId !== NO_UNIT &&
        getU16(uc.squadId, principalId) === NO_SQUAD &&
        (getU32(uc.laborMask, principalId) & LABOR_BIT_COMBAT) === 0
      ) {
        const pTile = asTileIndex(getU32(uc.tileIndex, principalId));
        if (manhattan3DLocal(world, pTile, threatTile) <= 7) {
          const safe = findNearestSafeTileForUnit(world, pTile, threatTile, 5);
          if (safe !== null && safe !== pTile) {
            const pJob = asJobId(getU32(uc.activeJobId, principalId));
            const curKind =
              pJob !== NO_JOB ? (getU8(world.jobs.columns.kind, pJob) as JobKind) : JobKind.NONE;
            if (curKind !== JobKind.RETREAT_EDGE && curKind !== JobKind.SQUAD_STATION) {
              if (pJob !== NO_JOB) cb.cancelJob(world, pJob, "INVALID_TARGET", events);
              const fleePath = findPath3D(
                world.grid,
                world.regions,
                pTile,
                safe,
                world.pathScratch,
              );
              if (fleePath !== null && fleePath.length > 0) {
                const fJob = cb.allocateJob(world);
                const jc = world.jobs.columns;
                jc.kind[fJob] = JobKind.SQUAD_STATION;
                jc.step[fJob] = JobStep.MOVE_TO_WORK;
                jc.unitId[fJob] = principalId;
                jc.targetTile[fJob] = safe;
                jc.workTile[fJob] = safe;
                jc.ticksRemaining[fJob] = 10;
                uc.status[principalId] = UnitStatus.WORKING;
                uc.activeJobId[principalId] = fJob;
                world.units.paths.set(principalId, fleePath);
              }
            }
          }
        }
      }
    } else if (rel.kind === "WATCH_AND_ALERT") {
      const threatId = findSpottedHostileNear(world, actorTile, 10);
      if (threatId !== NO_UNIT) {
        tryWakeAlertSquad(world, rel, asTileIndex(getU32(uc.tileIndex, threatId)), events);
        continue;
      }
      // Also alert on nearby wounded ally.
      for (let rawU = 1; rawU < world.units.nextId; rawU++) {
        const uId = asUnitId(rawU);
        if (uId === actorId || getU8(uc.alive, uId) === 0) continue;
        if (getU8(uc.faction, uId) !== UnitFaction.CITIZEN) continue;
        if ((getU8(uc.woundFlags, uId) & (WoundFlag.BLEEDING | WoundFlag.FRACTURED)) === 0)
          continue;
        const uTile = asTileIndex(getU32(uc.tileIndex, uId));
        if (manhattan3DLocal(world, actorTile, uTile) <= 8) {
          tryWakeAlertSquad(world, rel, uTile, events);
          break;
        }
      }
    } else if (rel.kind === "RELIEVE_SHIFT" && rel.target.kind === "UNIT") {
      const partnerId = rel.target.unitId;
      if (
        partnerId <= NO_UNIT ||
        partnerId >= world.units.nextId ||
        getU8(uc.alive, partnerId) === 0
      ) {
        continue;
      }
      const owner = rel.activeShiftOwner === partnerId ? partnerId : actorId;
      const other = owner === actorId ? partnerId : actorId;
      if (
        getU16(uc.fatigue, owner) >= 240 &&
        getU16(uc.fatigue, other) < getU16(uc.fatigue, owner)
      ) {
        rel.activeShiftOwner = other;
      }
    }
  }
}

export function tryAssignRelationJob(
  world: WorldState,
  unitId: UnitId,
  unitTile: TileIndex,
  unitRegion: RegionId,
  hostiles: readonly UnitId[],
  cb: TacticalCallbacks,
): boolean {
  const uc = world.units.columns;
  const rels = getRelationsForActor(world.relations, unitId);
  if (rels.length === 0) return false;

  for (const rel of rels) {
    if (rel.kind === "ESCORT") {
      const principalId = resolveRelationPrincipal(world, rel);
      const pTile =
        principalId !== NO_UNIT ? asTileIndex(getU32(uc.tileIndex, principalId)) : unitTile;

      // Engage threats near escort or principal.
      let bestH: UnitId = NO_UNIT;
      let bestD = 0x7fffffff;
      for (const hId of hostiles) {
        const hTile = asTileIndex(getU32(uc.tileIndex, hId));
        if (getTileRegion(world.regions, hTile) !== unitRegion) continue;
        const dP = manhattan3DLocal(world, pTile, hTile);
        const dA = manhattan3DLocal(world, unitTile, hTile);
        if (dP <= 10 || dA <= 10) {
          const score = Math.min(dP, dA);
          if (score < bestD) {
            bestD = score;
            bestH = hId;
          }
        }
      }
      if (bestH !== NO_UNIT) {
        const hTile = asTileIndex(getU32(uc.tileIndex, bestH));
        const path = findPath3D(world.grid, world.regions, unitTile, hTile, world.pathScratch);
        if (path !== null) {
          const jobId = cb.allocateJob(world);
          const jc = world.jobs.columns;
          jc.kind[jobId] = JobKind.ATTACK;
          jc.step[jobId] = JobStep.WORK;
          jc.unitId[jobId] = unitId;
          jc.targetTile[jobId] = hTile;
          jc.destTile[jobId] = bestH;
          jc.laborBit[jobId] = LABOR_BIT_COMBAT;
          uc.status[unitId] = UnitStatus.WORKING;
          uc.activeJobId[unitId] = jobId;
          world.units.paths.set(unitId, path);
          return true;
        }
      }

      // Tethered follow within leashTiles of principal.
      if (
        principalId !== NO_UNIT &&
        getTileRegion(world.regions, pTile) === unitRegion &&
        manhattan3DLocal(world, unitTile, pTile) > rel.leashTiles
      ) {
        const path = findPath3D(world.grid, world.regions, unitTile, pTile, world.pathScratch);
        if (path !== null && path.length > 0) {
          const jobId = cb.allocateJob(world);
          const jc = world.jobs.columns;
          jc.kind[jobId] = JobKind.SQUAD_STATION;
          jc.step[jobId] = JobStep.MOVE_TO_WORK;
          jc.unitId[jobId] = unitId;
          jc.targetTile[jobId] = pTile;
          jc.workTile[jobId] = pTile;
          jc.ticksRemaining[jobId] = 2;
          uc.status[unitId] = UnitStatus.WORKING;
          uc.activeJobId[unitId] = jobId;
          world.units.paths.set(unitId, path);
          return true;
        }
      }
    } else if (rel.kind === "WATCH_AND_ALERT" && rel.watchTile !== null) {
      if (
        unitTile !== rel.watchTile &&
        getTileRegion(world.regions, rel.watchTile) === unitRegion
      ) {
        const path = findPath3D(
          world.grid,
          world.regions,
          unitTile,
          rel.watchTile,
          world.pathScratch,
        );
        if (path !== null && path.length > 0) {
          const jobId = cb.allocateJob(world);
          const jc = world.jobs.columns;
          jc.kind[jobId] = JobKind.SQUAD_STATION;
          jc.step[jobId] = JobStep.MOVE_TO_WORK;
          jc.unitId[jobId] = unitId;
          jc.targetTile[jobId] = rel.watchTile;
          jc.workTile[jobId] = rel.watchTile;
          jc.ticksRemaining[jobId] = 6;
          uc.status[unitId] = UnitStatus.WORKING;
          uc.activeJobId[unitId] = jobId;
          world.units.paths.set(unitId, path);
          return true;
        }
      }
    } else if (rel.kind === "SUPPLY_FEED" && rel.supplyItemCode.length > 0) {
      const principalId = resolveRelationPrincipal(world, rel);
      if (principalId === NO_UNIT) continue;
      const pTile = asTileIndex(getU32(uc.tileIndex, principalId));
      if (getTileRegion(world.regions, pTile) !== unitRegion) continue;
      const typeId = world.raws.itemTypeIdByCode[rel.supplyItemCode];
      if (typeId === undefined) continue;

      let nearCount = 0;
      for (let rawItem = 1; rawItem < world.items.nextId; rawItem++) {
        const itId = asItemId(rawItem);
        if (getU8(world.items.columns.alive, itId) === 0) continue;
        if (getU16(world.items.columns.itemTypeId, itId) !== typeId) continue;
        if (getItemLocationKind(world.placement, itId) !== LocationKind.ON_TILE) continue;
        const itTile = asTileIndex(getItemLocationTarget(world.placement, itId));
        if (manhattan3DLocal(world, pTile, itTile) <= 2) {
          nearCount += getU32(world.items.columns.count, itId);
        }
      }
      if (nearCount >= 2) continue;

      let bestItem: ReturnType<typeof asItemId> = NO_ITEM;
      let bestDist = 0x7fffffff;
      for (let rawItem = 1; rawItem < world.items.nextId; rawItem++) {
        const itId = asItemId(rawItem);
        if (getU8(world.items.columns.alive, itId) === 0) continue;
        if (getU16(world.items.columns.itemTypeId, itId) !== typeId) continue;
        if (getItemLocationKind(world.placement, itId) !== LocationKind.ON_TILE) continue;
        if (hasAnyItemReservation(world.reservations, itId)) continue;
        const itTile = asTileIndex(getItemLocationTarget(world.placement, itId));
        if (getTileRegion(world.regions, itTile) !== unitRegion) continue;
        if (manhattan3DLocal(world, pTile, itTile) <= 2) continue;
        const d = manhattan3DLocal(world, unitTile, itTile);
        if (d < bestDist) {
          bestDist = d;
          bestItem = itId;
        }
      }
      if (bestItem === NO_ITEM) continue;
      const itTile = asTileIndex(getItemLocationTarget(world.placement, bestItem));
      const path = findPath3D(world.grid, world.regions, unitTile, itTile, world.pathScratch);
      if (path === null) continue;
      const jobId = cb.allocateJob(world);
      if (!reserveResource(world.reservations, jobId, ResourceKind.ITEM, bestItem)) {
        world.jobs.columns.status[jobId] = JobStatus.CANCELLED;
        continue;
      }
      const jc = world.jobs.columns;
      jc.kind[jobId] = JobKind.SUPPLY_FEED;
      jc.step[jobId] = JobStep.FETCH_ITEM;
      jc.unitId[jobId] = unitId;
      jc.targetTile[jobId] = itTile;
      jc.workTile[jobId] = pTile;
      jc.destTile[jobId] = pTile;
      jc.itemId[jobId] = bestItem;
      jc.itemCount[jobId] = getU32(world.items.columns.count, bestItem);
      jc.laborBit[jobId] = LABOR_BIT_HAULING;
      uc.status[unitId] = UnitStatus.WORKING;
      uc.activeJobId[unitId] = jobId;
      world.units.paths.set(unitId, path);
      return true;
    } else if (rel.kind === "CLEAR_BEHIND") {
      const principalId = resolveRelationPrincipal(world, rel);
      if (principalId === NO_UNIT) continue;
      const pTile = asTileIndex(getU32(uc.tileIndex, principalId));
      if (getTileRegion(world.regions, pTile) !== unitRegion) continue;
      const boulderType = world.raws.itemTypeIdByCode["BOULDER"];
      const logType = world.raws.itemTypeIdByCode["LOG"];
      let debris: ReturnType<typeof asItemId> = NO_ITEM;
      let dTile: TileIndex | null = null;
      for (let rawItem = 1; rawItem < world.items.nextId; rawItem++) {
        const itId = asItemId(rawItem);
        if (getU8(world.items.columns.alive, itId) === 0) continue;
        const itType = getU16(world.items.columns.itemTypeId, itId);
        if (itType !== boulderType && itType !== logType) continue;
        if (getItemLocationKind(world.placement, itId) !== LocationKind.ON_TILE) continue;
        if (hasAnyItemReservation(world.reservations, itId)) continue;
        const t = asTileIndex(getItemLocationTarget(world.placement, itId));
        if (getTileRegion(world.regions, t) !== unitRegion) continue;
        if (manhattan3DLocal(world, pTile, t) > rel.leashTiles) continue;
        debris = itId;
        dTile = t;
        break;
      }
      if (debris === NO_ITEM || dTile === null) continue;
      // Find matching stockpile tile or clear 4 tiles away from principal.
      let destTile: TileIndex | null = null;
      for (const [spId, tiles] of world.stockpiles.tilesByStockpile) {
        if (!isStockpileAlive(world.stockpiles, spId)) continue;
        const dTypeId = asItemTypeId(getU16(world.items.columns.itemTypeId, debris));
        const dMatDef = getMaterialDef(
          world.raws,
          asMaterialId(getU16(world.items.columns.materialId, debris)),
        );
        if (!itemMatchesStockpile(world.stockpiles, spId, dTypeId, dMatDef.materialClass)) {
          continue;
        }
        for (const t of tiles) {
          if (getTileRegion(world.regions, t) === unitRegion && t !== dTile) {
            destTile = t;
            break;
          }
        }
        if (destTile !== null) break;
      }
      if (destTile === null) {
        destTile = findNearestSafeTileForUnit(world, pTile, pTile, 4);
      }
      if (destTile === null || destTile === dTile) continue;
      const path = findPath3D(world.grid, world.regions, unitTile, dTile, world.pathScratch);
      if (path === null) continue;
      const jobId = cb.allocateJob(world);
      if (!reserveResource(world.reservations, jobId, ResourceKind.ITEM, debris)) {
        world.jobs.columns.status[jobId] = JobStatus.CANCELLED;
        continue;
      }
      const debrisTypeId = asItemTypeId(getU16(world.items.columns.itemTypeId, debris));
      removeFreeItemFromIndex(world.placement, debris, debrisTypeId, unitRegion);
      const jc = world.jobs.columns;
      jc.kind[jobId] = JobKind.SUPPLY_FEED;
      jc.step[jobId] = JobStep.FETCH_ITEM;
      jc.unitId[jobId] = unitId;
      jc.targetTile[jobId] = dTile;
      jc.workTile[jobId] = destTile;
      jc.destTile[jobId] = destTile;
      jc.itemId[jobId] = debris;
      jc.itemCount[jobId] = getU32(world.items.columns.count, debris);
      jc.laborBit[jobId] = LABOR_BIT_HAULING;
      uc.status[unitId] = UnitStatus.WORKING;
      uc.activeJobId[unitId] = jobId;
      world.units.paths.set(unitId, path);
      return true;
    } else if (
      rel.kind === "RELIEVE_SHIFT" &&
      rel.activeShiftOwner === unitId &&
      rel.watchTile !== null
    ) {
      if (
        unitTile !== rel.watchTile &&
        getTileRegion(world.regions, rel.watchTile) === unitRegion
      ) {
        const path = findPath3D(
          world.grid,
          world.regions,
          unitTile,
          rel.watchTile,
          world.pathScratch,
        );
        if (path !== null && path.length > 0) {
          const jobId = cb.allocateJob(world);
          const jc = world.jobs.columns;
          jc.kind[jobId] = JobKind.SQUAD_STATION;
          jc.step[jobId] = JobStep.MOVE_TO_WORK;
          jc.unitId[jobId] = unitId;
          jc.targetTile[jobId] = rel.watchTile;
          jc.workTile[jobId] = rel.watchTile;
          jc.ticksRemaining[jobId] = 6;
          uc.status[unitId] = UnitStatus.WORKING;
          uc.activeJobId[unitId] = jobId;
          world.units.paths.set(unitId, path);
          return true;
        }
      }
    }
  }
  return false;
}

export function findSiegeForUnit(world: WorldState, unitId: UnitId): SiegeGroup | undefined {
  for (const siege of world.tactical.sieges.values()) {
    if (siege.memberIds.includes(unitId)) return siege;
  }
  return undefined;
}

export function registerLostScoutContact(
  world: WorldState,
  unitId: UnitId,
  tileIdx: TileIndex,
): void {
  const siege = findSiegeForUnit(world, unitId);
  if (siege === undefined) return;
  if (siege.scoutIds.includes(unitId)) {
    siege.lostContactTiles.push(tileIdx);
  }
}

export function removeUnitFromSieges(world: WorldState, unitId: UnitId, died: boolean): void {
  for (const [sid, siege] of world.tactical.sieges) {
    const idx = siege.memberIds.indexOf(unitId);
    if (idx === -1) continue;
    siege.memberIds.splice(idx, 1);
    const sIdx = siege.scoutIds.indexOf(unitId);
    if (sIdx !== -1) siege.scoutIds.splice(sIdx, 1);
    const spIdx = siege.sapperIds.indexOf(unitId);
    if (spIdx !== -1) siege.sapperIds.splice(spIdx, 1);
    if (siege.generalUnitId === unitId) siege.generalUnitId = NO_UNIT;
    if (died) siege.casualties += 1;
    if (siege.memberIds.length === 0) {
      world.tactical.sieges.delete(sid);
    }
  }
}

export function stepSiegeControllers(
  world: WorldState,
  events: SimEvent[],
  cb: TacticalCallbacks,
): void {
  const uc = world.units.columns;
  const sIds = [...world.tactical.sieges.keys()].sort((a, b) => a - b);
  for (const sid of sIds) {
    const siege = world.tactical.sieges.get(sid);
    if (siege === undefined) continue;
    if (world.tick < siege.nextThinkTick) continue;
    siege.nextThinkTick = world.tick + 10;

    // Filter alive members.
    let woundedSurvivors = 0;
    let aliveCount = 0;
    for (let i = siege.memberIds.length - 1; i >= 0; i--) {
      const mId = siege.memberIds[i];
      if (mId === undefined || getU8(uc.alive, mId) === 0) {
        siege.memberIds.splice(i, 1);
        continue;
      }
      aliveCount++;
      if (
        (getU8(uc.woundFlags, mId) & (WoundFlag.BLEEDING | WoundFlag.FRACTURED)) !== 0 ||
        getU16(uc.hp, mId) * 2 < getU16(uc.maxHp, mId)
      ) {
        woundedSurvivors++;
      }
    }
    if (aliveCount === 0) {
      world.tactical.sieges.delete(sid);
      continue;
    }

    const genDead = siege.generalUnitId === NO_UNIT || getU8(uc.alive, siege.generalUnitId) === 0;
    const casRatio = siege.initialStrength > 0 ? siege.casualties / siege.initialStrength : 0;
    siege.morale = Math.max(
      0,
      Math.min(
        100,
        100 -
          (genDead && siege.initialStrength >= 6 ? 25 : 0) -
          Math.round(casRatio * 110) -
          woundedSurvivors * 4,
      ),
    );

    if (siege.morale <= 35 && siege.phase !== "COHESIVE_RETREAT") {
      siege.phase = "COHESIVE_RETREAT";
      siege.phaseEnteredTick = world.tick;
      events.push({
        kind: "SiegePhaseChanged",
        tick: world.tick,
        siegeId: siege.id,
        phase: siege.phase,
        morale: siege.morale,
      });
      for (const mId of siege.memberIds) {
        const aj = asJobId(getU32(uc.activeJobId, mId));
        if (aj !== NO_JOB) cb.cancelJob(world, aj, "INVALID_TARGET", events);
      }
      continue;
    }

    if (siege.phase === "SCOUT_PROBE") {
      const elapsed = world.tick - siege.phaseEnteredTick;
      const allScoutsLost = siege.scoutIds.length === 0;
      if (elapsed >= 25 || allScoutsLost || siege.lostContactTiles.length > 0) {
        // Fog-fair promotion: lost contact tiles enter faction Hazard Memory.
        for (const t of siege.lostContactTiles) {
          addHazardMemoryEntry(world.tactical, UnitFaction.HOSTILE, t, 80);
        }
        siege.lostContactTiles.length = 0;
        const nextPhase: SiegePhase =
          siege.objective === "BREACH_FORT" ? "ASSAULT_COUNTERPLAY" : "OBJECTIVE_RAID";
        siege.phase = nextPhase;
        siege.phaseEnteredTick = world.tick;
        events.push({
          kind: "SiegePhaseChanged",
          tick: world.tick,
          siegeId: siege.id,
          phase: nextPhase,
          morale: siege.morale,
        });
      }
    } else if (siege.phase === "OBJECTIVE_RAID") {
      // Check if objective target no longer exists -> cohesive retreat.
      if (siege.objective === "RAID_PASTURE") {
        let aliveStock = 0;
        for (let rawU = 1; rawU < world.units.nextId; rawU++) {
          if (getU8(uc.alive, rawU) === 1 && getU8(uc.faction, rawU) === UnitFaction.LIVESTOCK) {
            aliveStock++;
          }
        }
        if (aliveStock === 0) {
          siege.phase = "COHESIVE_RETREAT";
          siege.phaseEnteredTick = world.tick;
          events.push({
            kind: "SiegePhaseChanged",
            tick: world.tick,
            siegeId: siege.id,
            phase: siege.phase,
            morale: siege.morale,
          });
        }
      }
    }
  }
}

function findSapperBreachTarget(
  world: WorldState,
  siege: SiegeGroup,
  hTile: TileIndex,
  hRegion: RegionId,
): {
  readonly wallTile: TileIndex;
  readonly standTile: TileIndex;
  readonly tool: "DIG" | "RAM";
} | null {
  const hx = indexToX(world.grid, hTile);
  const hy = indexToY(world.grid, hTile);
  const hz = indexToZ(world.grid, hTile);
  const canRam = siege.weaponTier !== "CRUDE";

  // 1. Check nearby destructible barriers (DOOR/FLOODGATE/FORTIFICATION/DRAWBRIDGE).
  if (canRam) {
    let bestB: { wallTile: TileIndex; standTile: TileIndex; dist: number } | null = null;
    for (let rawB = 1; rawB < world.buildings.nextId; rawB++) {
      const bId = asBuildingId(rawB);
      if (getU8(world.buildings.columns.alive, bId) === 0) continue;
      if (getU8(world.buildings.columns.status, bId) !== BuildingStatus.COMPLETE) continue;
      const ws = getWorkshopTypeDef(
        world.raws,
        asWorkshopTypeId(getU16(world.buildings.columns.workshopTypeId, bId)),
      );
      const isSupportProp = ws.code === "TIMBER_PROP" || ws.code === "MASONRY_PILLAR";
      if (ws.kind !== "BARRIER" && !ws.isDoor && !isSupportProp) continue;
      const bx = getU16(world.buildings.columns.originX, bId);
      const by = getU16(world.buildings.columns.originY, bId);
      const bz = getU16(world.buildings.columns.originZ, bId);
      if (bz !== hz) continue;
      const bt = coordsToIndex(world.grid, bx, by, bz);
      if (
        !isSupportProp &&
        (getTileFlags(world.grid, bx, by, bz) & TileFlag.BARRIER_BLOCKS_MOVE) === 0
      )
        continue;
      const d = Math.abs(bx - hx) + Math.abs(by - hy);
      if (d > 24) continue;
      for (const [dx, dy] of [
        [-1, 0],
        [1, 0],
        [0, -1],
        [0, 1],
      ] as const) {
        const sx = bx + dx;
        const sy = by + dy;
        if (!inBounds(world.grid, sx, sy, bz)) continue;
        if (!isTileWalkable(world.grid, sx, sy, bz)) continue;
        const st = coordsToIndex(world.grid, sx, sy, bz);
        if (getTileRegion(world.regions, st) !== hRegion) continue;
        if (bestB === null || d < bestB.dist) {
          bestB = { wallTile: bt, standTile: st, dist: d };
        }
        break;
      }
    }
    if (bestB !== null) {
      return { wallTile: bestB.wallTile, standTile: bestB.standTile, tool: "RAM" };
    }
  }

  // 2. Find soft natural wall (SOIL/CLAY/SEDIMENTARY preferred, else any non-obsidian wall) bordering another walkable tile.
  let bestWall: { wallTile: TileIndex; standTile: TileIndex; score: number } | null = null;
  for (let dy = -20; dy <= 20; dy++) {
    for (let dx = -20; dx <= 20; dx++) {
      const wx = hx + dx;
      const wy = hy + dy;
      if (wx <= 0 || wy <= 0 || wx >= world.grid.width - 1 || wy >= world.grid.height - 1) continue;
      if (!inBounds(world.grid, wx, wy, hz)) continue;
      if (getTileShape(world.grid, wx, wy, hz) !== TileShape.SOLID_WALL) continue;
      const mat = getMaterialDef(world.raws, getTileMaterial(world.grid, wx, wy, hz));
      if (mat.materialClass === "OBSIDIAN") continue;
      const wt = coordsToIndex(world.grid, wx, wy, hz);
      if (isResourceReserved(world.reservations, ResourceKind.TILE, wt)) continue;

      let standTile: TileIndex | null = null;
      let touchesOtherSide = false;
      for (const [ox, oy] of [
        [-1, 0],
        [1, 0],
        [0, -1],
        [0, 1],
      ] as const) {
        const nx = wx + ox;
        const ny = wy + oy;
        if (!inBounds(world.grid, nx, ny, hz)) continue;
        if (!isTileWalkable(world.grid, nx, ny, hz)) continue;
        const nt = coordsToIndex(world.grid, nx, ny, hz);
        const nr = getTileRegion(world.regions, nt);
        if (nr === hRegion && standTile === null) {
          standTile = nt;
        } else if (nr !== NO_REGION && nr !== hRegion) {
          touchesOtherSide = true;
        }
      }
      // Also allow sapping thin 1-tile flank walls separating two walkable corridors on same Z.
      if (standTile !== null && !touchesOtherSide) {
        const horiz =
          isTileWalkable(world.grid, wx - 1, wy, hz) && isTileWalkable(world.grid, wx + 1, wy, hz);
        const vert =
          isTileWalkable(world.grid, wx, wy - 1, hz) && isTileWalkable(world.grid, wx, wy + 1, hz);
        if (horiz || vert) touchesOtherSide = true;
      }
      if (standTile === null || !touchesOtherSide) continue;
      const softness =
        mat.materialClass === "SOIL" || mat.materialClass === "CLAY"
          ? 60
          : mat.materialClass === "SEDIMENTARY"
            ? 35
            : 10;
      const score = softness - (Math.abs(dx) + Math.abs(dy));
      if (bestWall === null || score > bestWall.score) {
        bestWall = { wallTile: wt, standTile, score };
      }
    }
  }
  if (bestWall === null) return null;
  return { wallTile: bestWall.wallTile, standTile: bestWall.standTile, tool: "DIG" };
}

export function tryAssignHostileTacticalJob(
  world: WorldState,
  hId: UnitId,
  citizens: readonly UnitId[],
  cb: TacticalCallbacks,
): boolean {
  const uc = world.units.columns;
  const hTile = asTileIndex(getU32(uc.tileIndex, hId));
  const hRegion = getTileRegion(world.regions, hTile);
  if (hRegion === NO_REGION) return false;

  const siege = findSiegeForUnit(world, hId);
  const hazardCost = (t: TileIndex): number => {
    const hz = getFactionHazardAt(world.tactical, UnitFaction.HOSTILE, t);
    return hz > 0 ? hz * 1000 : 0;
  };

  if (siege !== undefined) {
    // Phase 4: Cohesive Retreat to map edge.
    if (siege.phase === "COHESIVE_RETREAT") {
      const retreatPath = findPath3D(
        world.grid,
        world.regions,
        hTile,
        siege.retreatTile,
        world.pathScratch,
        4096,
        (t) => getCitizenThreatAt(world.tactical, world.grid, t) * 400 + hazardCost(t),
      );
      if (retreatPath !== null) {
        const jobId = cb.allocateJob(world);
        const jc = world.jobs.columns;
        jc.kind[jobId] = JobKind.RETREAT_EDGE;
        jc.step[jobId] = JobStep.MOVE_TO_WORK;
        jc.unitId[jobId] = hId;
        jc.targetTile[jobId] = siege.retreatTile;
        jc.workTile[jobId] = siege.retreatTile;
        jc.laborBit[jobId] = LABOR_BIT_COMBAT;
        uc.status[hId] = UnitStatus.WORKING;
        uc.activeJobId[hId] = jobId;
        world.units.paths.set(hId, retreatPath);
        return true;
      }
      return false;
    }

    // Phase 1: Only scouts advance aggressively; main host waits briefly unless engaged.
    if (siege.phase === "SCOUT_PROBE" && !siege.scoutIds.includes(hId)) {
      const near = findSpottedHostileNearCitizen(world, hTile, citizens, 5);
      if (near === NO_UNIT) return true; // Hold staging position
    }

    // Phase 2: Sappers dig/ram flanks or sealed barriers.
    if (siege.phase === "ASSAULT_COUNTERPLAY" && siege.sapperIds.includes(hId)) {
      const breach = findSapperBreachTarget(world, siege, hTile, hRegion);
      if (breach !== null) {
        const path = findPath3D(
          world.grid,
          world.regions,
          hTile,
          breach.standTile,
          world.pathScratch,
          4096,
          hazardCost,
        );
        if (path !== null) {
          const jobId = cb.allocateJob(world);
          reserveResource(world.reservations, jobId, ResourceKind.TILE, breach.wallTile);
          const jc = world.jobs.columns;
          jc.kind[jobId] = JobKind.SAPPER_BREACH;
          jc.step[jobId] = path.length === 0 ? JobStep.WORK : JobStep.MOVE_TO_WORK;
          jc.unitId[jobId] = hId;
          jc.targetTile[jobId] = breach.wallTile;
          jc.workTile[jobId] = breach.standTile;
          jc.designation[jobId] = breach.tool === "RAM" ? 2 : 1;
          jc.ticksRemaining[jobId] = breach.tool === "RAM" ? 10 : 6;
          jc.laborBit[jobId] = LABOR_BIT_COMBAT;
          uc.status[hId] = UnitStatus.WORKING;
          uc.activeJobId[hId] = jobId;
          world.units.paths.set(hId, path);
          return true;
        }
      }
    }

    // Phase 3: Non-binary objectives (RAID_PASTURE, RAID_MARKET, HUNT_VIP).
    if (siege.phase === "OBJECTIVE_RAID") {
      if (siege.objective === "RAID_PASTURE") {
        let bestStock: UnitId = NO_UNIT;
        let bestDist = 0x7fffffff;
        for (let rawU = 1; rawU < world.units.nextId; rawU++) {
          const uId = asUnitId(rawU);
          if (getU8(uc.alive, uId) === 0 || getU8(uc.faction, uId) !== UnitFaction.LIVESTOCK) {
            continue;
          }
          const st = asTileIndex(getU32(uc.tileIndex, uId));
          if (getTileRegion(world.regions, st) !== hRegion) continue;
          const d = manhattan3DLocal(world, hTile, st);
          if (d < bestDist) {
            bestDist = d;
            bestStock = uId;
          }
        }
        if (bestStock !== NO_UNIT) {
          const sTile = asTileIndex(getU32(uc.tileIndex, bestStock));
          const path = findPath3D(
            world.grid,
            world.regions,
            hTile,
            sTile,
            world.pathScratch,
            4096,
            hazardCost,
          );
          if (path !== null) {
            const jobId = cb.allocateJob(world);
            const jc = world.jobs.columns;
            jc.kind[jobId] = JobKind.ATTACK;
            jc.step[jobId] = JobStep.WORK;
            jc.unitId[jobId] = hId;
            jc.targetTile[jobId] = sTile;
            jc.destTile[jobId] = bestStock;
            jc.laborBit[jobId] = LABOR_BIT_COMBAT;
            uc.status[hId] = UnitStatus.WORKING;
            uc.activeJobId[hId] = jobId;
            world.units.paths.set(hId, path);
            return true;
          }
        }
      } else if (siege.objective === "HUNT_VIP" && siege.targetVipUnitId !== NO_UNIT) {
        if (getU8(uc.alive, siege.targetVipUnitId) === 1) {
          const vTile = asTileIndex(getU32(uc.tileIndex, siege.targetVipUnitId));
          if (getTileRegion(world.regions, vTile) === hRegion) {
            const path = findPath3D(
              world.grid,
              world.regions,
              hTile,
              vTile,
              world.pathScratch,
              4096,
              hazardCost,
            );
            if (path !== null) {
              const jobId = cb.allocateJob(world);
              const jc = world.jobs.columns;
              jc.kind[jobId] = JobKind.ATTACK;
              jc.step[jobId] = JobStep.WORK;
              jc.unitId[jobId] = hId;
              jc.targetTile[jobId] = vTile;
              jc.destTile[jobId] = siege.targetVipUnitId;
              jc.laborBit[jobId] = LABOR_BIT_COMBAT;
              uc.status[hId] = UnitStatus.WORKING;
              uc.activeJobId[hId] = jobId;
              world.units.paths.set(hId, path);
              return true;
            }
          }
        }
      }
    }
  }

  // Standard hazard-aware target selection against citizens.
  let bestTarget: UnitId = NO_UNIT;
  let bestDist = 0x7fffffff;
  for (const cId of citizens) {
    const cTile = asTileIndex(getU32(uc.tileIndex, cId));
    if (getTileRegion(world.regions, cTile) !== hRegion) continue;
    const d = manhattan3DLocal(world, hTile, cTile);
    if (d < bestDist) {
      bestDist = d;
      bestTarget = cId;
    }
  }
  if (bestTarget === NO_UNIT) return false;
  const cTile = asTileIndex(getU32(uc.tileIndex, bestTarget));
  const hasHazard = (world.tactical.hazardMemoryByFaction.get(UnitFaction.HOSTILE)?.size ?? 0) > 0;
  const path = findPath3D(
    world.grid,
    world.regions,
    hTile,
    cTile,
    world.pathScratch,
    4096,
    hasHazard ? hazardCost : undefined,
  );
  if (path === null) return false;
  const jobId = cb.allocateJob(world);
  const jc = world.jobs.columns;
  jc.kind[jobId] = JobKind.ATTACK;
  jc.step[jobId] = JobStep.WORK;
  jc.unitId[jobId] = hId;
  jc.targetTile[jobId] = cTile;
  jc.destTile[jobId] = bestTarget;
  jc.laborBit[jobId] = LABOR_BIT_COMBAT;
  uc.status[hId] = UnitStatus.WORKING;
  uc.activeJobId[hId] = jobId;
  world.units.paths.set(hId, path);
  return true;
}

function findSpottedHostileNearCitizen(
  world: WorldState,
  hTile: TileIndex,
  citizens: readonly UnitId[],
  maxDist: number,
): UnitId {
  const uc = world.units.columns;
  for (const cId of citizens) {
    const cTile = asTileIndex(getU32(uc.tileIndex, cId));
    if (manhattan3DLocal(world, hTile, cTile) <= maxDist) return cId;
  }
  return NO_UNIT;
}

export function isHostileValid(world: WorldState, uId: UnitId): boolean {
  return isHostileAlive(world, uId);
}

/**
 * Selects the nearest available non-empty alive squad for a BREACH_GUARD HOLD_LINE objective.
 * Prefers OFF_DUTY / TRAIN squads not already guarding another active breach.
 */
export function deploySquadForBreach(world: WorldState, breachTile: TileIndex): SquadId | null {
  const uc = world.units.columns;
  const assignedToActive = new Set<SquadId>();
  for (const obj of world.tactical.breachObjectives.values()) {
    if (obj.active && obj.squadId !== null) assignedToActive.add(obj.squadId);
  }

  let bestSquad: SquadEntry | null = null;
  let bestTier = 99;
  let bestDist = 0x7fffffff;

  const sqIds = [...world.squads.entries.keys()].sort((a, b) => a - b);
  for (const sqId of sqIds) {
    const squad = world.squads.entries.get(sqId);
    if (squad === undefined || !squad.alive) continue;
    const aliveMembers = squad.memberIds.filter((m) => getU8(uc.alive, m) === 1);
    if (aliveMembers.length === 0) continue;

    let minDist = 0x7fffffff;
    for (const mId of aliveMembers) {
      const mTile = asTileIndex(getU32(uc.tileIndex, mId));
      const d = manhattan3DLocal(world, mTile, breachTile);
      if (d < minDist) minDist = d;
    }

    const busy = assignedToActive.has(squad.id);
    const tier =
      !busy && (squad.schedule === "OFF_DUTY" || squad.schedule === "TRAIN") ? 0 : !busy ? 1 : 2;

    if (
      tier < bestTier ||
      (tier === bestTier && minDist < bestDist) ||
      (tier === bestTier && minDist === bestDist && bestSquad !== null && squad.id < bestSquad.id)
    ) {
      bestTier = tier;
      bestDist = minDist;
      bestSquad = squad;
    }
  }

  if (bestSquad === null) return null;
  bestSquad.schedule = "KILL";
  bestSquad.leash = "HOLD_LINE";
  bestSquad.stationTile = breachTile;
  bestSquad.alerted = true;
  bestSquad.nextThinkTick = world.tick;
  bestSquad.focusTargetId = NO_UNIT;
  return bestSquad.id;
}

/**
 * When a mason executing a PRIORITY_SEAL terrain construction arrives at or works near a
 * BREACH_GUARD soldier occupying the workTile or targetTile, step the soldier 1 walkable tile
 * back toward the fortress side so the mason can finish sealing without blocking or crushing.
 */
export function yieldBreachGuardForMason(
  world: WorldState,
  targetTile: TileIndex,
  workTile: TileIndex,
  masonId: UnitId,
  cancelJobFn: (world: WorldState, jobId: ReturnType<typeof asJobId>) => void,
): void {
  const breachSquads = new Map<SquadId, TileIndex>();
  for (const obj of world.tactical.breachObjectives.values()) {
    if (!obj.active || obj.squadId === null) continue;
    const anchor = obj.fortSeedTile ?? obj.tile;
    if (!breachSquads.has(obj.squadId)) {
      breachSquads.set(obj.squadId, anchor);
    }
  }
  if (breachSquads.size === 0) return;

  const uc = world.units.columns;
  const g = world.grid;
  const targetX = indexToX(g, targetTile);
  const targetY = indexToY(g, targetTile);
  const targetZ = indexToZ(g, targetTile);

  for (let rawId = 1; rawId < world.units.nextId; rawId++) {
    const sId = asUnitId(rawId);
    if (sId === masonId || getU8(uc.alive, sId) === 0) continue;
    if (getU8(uc.faction, sId) !== UnitFaction.CITIZEN) continue;
    const sqId = getU16(uc.squadId, sId) as SquadId;
    const fortAnchor = breachSquads.get(sqId);
    if (fortAnchor === undefined) continue;

    const sTile = asTileIndex(getU32(uc.tileIndex, sId));
    if (sTile !== targetTile && sTile !== workTile) continue;

    const sRegion = getTileRegion(world.regions, sTile);
    const sx = indexToX(g, sTile);
    const sy = indexToY(g, sTile);
    const sz = indexToZ(g, sTile);

    let bestTile: TileIndex | null = null;
    let bestScore = -0x7fffffff;
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (dx === 0 && dy === 0) continue;
        const nx = sx + dx;
        const ny = sy + dy;
        if (!inBounds(g, nx, ny, sz)) continue;
        const nIdx = coordsToIndex(g, nx, ny, sz);
        if (nIdx === targetTile || nIdx === workTile) continue;
        if (!isTileWalkableAt(g, nIdx) || !isTileRevealedAt(g, nIdx)) continue;
        if (getTileRegion(world.regions, nIdx) !== sRegion) continue;
        if (getTileLiquidAt(g, nIdx) >= 4) continue;
        const plan = world.constructions.get(nIdx);
        if (plan?.prioritySeal === true) continue;
        const distFromTarget =
          Math.abs(nx - targetX) + Math.abs(ny - targetY) + Math.abs(sz - targetZ) * 2;
        const distToFort = manhattan3DLocal(world, nIdx, fortAnchor);
        const score = distFromTarget * 10 - distToFort * 4;
        if (score > bestScore || (score === bestScore && (bestTile === null || nIdx < bestTile))) {
          bestScore = score;
          bestTile = nIdx;
        }
      }
    }

    if (bestTile !== null) {
      uc.tileIndex[sId] = bestTile;
      world.units.paths.delete(sId);
      const squad = world.squads.entries.get(sqId);
      if (squad !== undefined) {
        squad.slotAssignments.set(sId, bestTile);
      }
      const sJob = asJobId(getU32(uc.activeJobId, sId));
      if (sJob !== NO_JOB && getU8(world.jobs.columns.kind, sJob) === JobKind.SQUAD_STATION) {
        cancelJobFn(world, sJob);
      }
    }
  }
}

/**
 * Checks all active BreachObjectives; once the fortress side and wildSeedTile no longer share
 * a WalkableRegion (or wildSeedTile is walled off), emits BreachSealed and stands down the
 * assigned squad if no other active breach relies on it.
 */
export function stepTacticalBreaches(
  world: WorldState,
  events: SimEvent[],
  cancelJobFn?: (world: WorldState, jobId: ReturnType<typeof asJobId>) => void,
): void {
  const breachIds = [...world.tactical.breachObjectives.keys()].sort((a, b) => a - b);
  const uc = world.units.columns;

  for (const bid of breachIds) {
    const obj = world.tactical.breachObjectives.get(bid);
    if (obj === undefined || !obj.active) continue;

    const g = world.grid;
    let fortRegion =
      obj.fortSeedTile !== undefined
        ? getTileRegion(world.regions, obj.fortSeedTile)
        : obj.fortRegionId;

    // Fallback: if fortSeedTile was forced to breachTile and breachTile itself is now walled over,
    // seal cleanly instead of leaving the BreachObjective permanently unsealable.
    if (
      fortRegion === NO_REGION &&
      obj.fortSeedTile !== undefined &&
      obj.fortSeedTile === obj.tile &&
      getTileShapeAt(g, obj.tile) === TileShape.SOLID_WALL
    ) {
      obj.active = false;
      events.push({
        kind: "BreachSealed",
        tick: world.tick,
        breachId: obj.id,
        tile: obj.tile,
        layer: obj.layer,
      });
      if (obj.squadId !== null) {
        let stillNeeded = false;
        for (const other of world.tactical.breachObjectives.values()) {
          if (other.active && other.squadId === obj.squadId) {
            stillNeeded = true;
            break;
          }
        }
        if (!stillNeeded) {
          const squad = world.squads.entries.get(obj.squadId);
          if (squad?.alive) {
            squad.schedule = "OFF_DUTY";
            squad.alerted = false;
            squad.focusTargetId = NO_UNIT;
            squad.slotAssignments.clear();
            for (const mId of squad.memberIds) {
              if (getU8(uc.alive, mId) === 0) continue;
              const aj = asJobId(getU32(uc.activeJobId, mId));
              if (
                aj !== NO_JOB &&
                getU8(world.jobs.columns.kind, aj) === JobKind.SQUAD_STATION &&
                cancelJobFn !== undefined
              ) {
                cancelJobFn(world, aj);
              }
            }
          }
        }
      }
      continue;
    }

    if (fortRegion === NO_REGION && obj.fortRegionId !== NO_REGION) {
      fortRegion = obj.fortRegionId;
    }

    let wildRegion = getTileRegion(world.regions, obj.wildSeedTile);
    if (wildRegion === NO_REGION && fortRegion !== NO_REGION) {
      // If wildSeedTile was walled over (e.g. hostile stood in a multi-tile doorway), check whether
      // an adjacent revealed non-fort-owned walkable tile is still connected to fortRegion.
      const wx = indexToX(g, obj.wildSeedTile);
      const wy = indexToY(g, obj.wildSeedTile);
      const wz = indexToZ(g, obj.wildSeedTile);
      let reanchored: TileIndex | null = null;
      for (let dy = -1; dy <= 1 && reanchored === null; dy++) {
        for (let dx = -1; dx <= 1 && reanchored === null; dx++) {
          if (dx === 0 && dy === 0) continue;
          const nx = wx + dx;
          const ny = wy + dy;
          if (!inBounds(g, nx, ny, wz)) continue;
          const nIdx = coordsToIndex(g, nx, ny, wz);
          if (!isTileWalkableAt(g, nIdx) || !isTileRevealedAt(g, nIdx)) continue;
          if ((getTileMetaAt(g, nIdx) & 0x80) !== 0) continue; // skip FORT_OWNED
          const nReg = getTileRegion(world.regions, nIdx);
          if (nReg === fortRegion) {
            reanchored = nIdx;
          }
        }
      }
      if (reanchored !== null) {
        world.tactical.breachObjectives.set(bid, { ...obj, wildSeedTile: reanchored });
        wildRegion = fortRegion;
      }
    }

    const isSealed =
      wildRegion === NO_REGION || (fortRegion !== NO_REGION && fortRegion !== wildRegion);
    if (!isSealed) continue;

    obj.active = false;
    events.push({
      kind: "BreachSealed",
      tick: world.tick,
      breachId: obj.id,
      tile: obj.tile,
      layer: obj.layer,
    });

    if (obj.squadId !== null) {
      let stillNeeded = false;
      for (const other of world.tactical.breachObjectives.values()) {
        if (other.active && other.squadId === obj.squadId) {
          stillNeeded = true;
          break;
        }
      }
      if (!stillNeeded) {
        const squad = world.squads.entries.get(obj.squadId);
        if (squad?.alive) {
          squad.schedule = "OFF_DUTY";
          squad.alerted = false;
          squad.focusTargetId = NO_UNIT;
          squad.slotAssignments.clear();
          for (const mId of squad.memberIds) {
            if (getU8(uc.alive, mId) === 0) continue;
            const aj = asJobId(getU32(uc.activeJobId, mId));
            if (
              aj !== NO_JOB &&
              getU8(world.jobs.columns.kind, aj) === JobKind.SQUAD_STATION &&
              cancelJobFn !== undefined
            ) {
              cancelJobFn(world, aj);
            }
          }
        }
      }
    }
  }
}
