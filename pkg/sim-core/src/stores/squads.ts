import {
  asSquadId,
  type ItemTypeId,
  type MaterialId,
  NO_SQUAD,
  NO_UNIT,
  type SquadId,
  type TileIndex,
  type UnitId,
} from "@adit/raws";

export type SquadSchedule = "OFF_DUTY" | "TRAIN" | "STATION" | "KILL";
export type EngagementLeash = "HOLD_LINE" | "DEFEND_ZONE" | "SKIRMISH" | "PURSUE";
export type FormationKind = "LINE" | "WEDGE" | "SHIELD_WALL";
export type SquadRole = "FRONT_MELEE" | "REAR_RANGED" | "POLEARM" | "RESERVE" | "EXTRACTOR";

export interface SquadReservePolicy {
  rotateFatigueThreshold: number;
  rotateWoundedRatioPct: number;
  reserveSquadId: SquadId;
}

export interface UniformSlotSpec {
  readonly itemTypeId: ItemTypeId;
  readonly materialId?: MaterialId;
}

export interface SquadEntry {
  readonly id: SquadId;
  alive: boolean;
  name: string;
  schedule: SquadSchedule;
  stationTile: TileIndex | null;
  readonly memberIds: UnitId[];
  uniform: UniformSlotSpec[];
  leaderUnitId: UnitId;
  leash: EngagementLeash;
  leashRadius: number;
  formation: FormationKind;
  facingDx: number;
  facingDy: number;
  nextThinkTick: number;
  focusTargetId: UnitId;
  readonly slotAssignments: Map<UnitId, TileIndex>;
  readonly roleAssignments: Map<UnitId, SquadRole>;
  reservePolicy: SquadReservePolicy;
  alerted: boolean;
}

export interface SquadStore {
  nextId: number;
  readonly entries: Map<SquadId, SquadEntry>;
}

export function createSquadStore(): SquadStore {
  return {
    nextId: 1,
    entries: new Map<SquadId, SquadEntry>(),
  };
}

export function createSquad(store: SquadStore, name: string): SquadId {
  const id = asSquadId(store.nextId++);
  store.entries.set(id, {
    id,
    alive: true,
    name,
    schedule: "OFF_DUTY",
    stationTile: null,
    memberIds: [],
    uniform: [],
    leaderUnitId: NO_UNIT,
    leash: "PURSUE",
    leashRadius: 4,
    formation: "SHIELD_WALL",
    facingDx: 1,
    facingDy: 0,
    nextThinkTick: 0,
    focusTargetId: NO_UNIT,
    slotAssignments: new Map<UnitId, TileIndex>(),
    roleAssignments: new Map<UnitId, SquadRole>(),
    reservePolicy: {
      rotateFatigueThreshold: 360,
      rotateWoundedRatioPct: 40,
      reserveSquadId: NO_SQUAD,
    },
    alerted: false,
  });
  return id;
}

export function isSquadAlive(store: SquadStore, squadId: SquadId): boolean {
  if (squadId === NO_SQUAD) return false;
  return store.entries.get(squadId)?.alive === true;
}

export function removeMemberFromSquad(store: SquadStore, squadId: SquadId, unitId: UnitId): void {
  const entry = store.entries.get(squadId);
  if (entry === undefined) return;
  const idx = entry.memberIds.indexOf(unitId);
  if (idx !== -1) {
    entry.memberIds.splice(idx, 1);
  }
  entry.slotAssignments.delete(unitId);
  entry.roleAssignments.delete(unitId);
  if (entry.leaderUnitId === unitId) {
    entry.leaderUnitId = NO_UNIT;
  }
  if (entry.focusTargetId === unitId) {
    entry.focusTargetId = NO_UNIT;
  }
}

export function addMemberToSquad(store: SquadStore, squadId: SquadId, unitId: UnitId): boolean {
  const entry = store.entries.get(squadId);
  if (entry === undefined || !entry.alive) return false;
  if (!entry.memberIds.includes(unitId)) {
    entry.memberIds.push(unitId);
    entry.memberIds.sort((a, b) => a - b);
  }
  return true;
}
