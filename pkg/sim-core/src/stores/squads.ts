import {
  asSquadId,
  type ItemTypeId,
  type MaterialId,
  NO_SQUAD,
  type SquadId,
  type TileIndex,
  type UnitId,
} from "@adit/raws";

export type SquadSchedule = "OFF_DUTY" | "TRAIN" | "STATION" | "KILL";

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
