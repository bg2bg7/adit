import {
  asRelationId,
  NO_SQUAD,
  NO_UNIT,
  type RelationId,
  type SquadId,
  type TileIndex,
  type UnitId,
  type ZoneId,
} from "@adit/raws";

export type RelationKind =
  "ESCORT" | "WATCH_AND_ALERT" | "SUPPLY_FEED" | "BUDDY_PAIR" | "CLEAR_BEHIND" | "RELIEVE_SHIFT";

export type AlertAction = "RALLY_TO_ACTOR" | "HOLD_NEAREST_CHOKE" | "SOUND_BURROW_ALARM";

export type RelationTarget =
  | {
      readonly kind: "UNIT";
      readonly unitId: UnitId;
    }
  | {
      readonly kind: "ROLE_IN_ZONE";
      readonly laborBit: number;
      readonly zMin: number;
      readonly zMax: number;
      readonly zoneId?: ZoneId;
    };

export interface RelationEntry {
  readonly id: RelationId;
  alive: boolean;
  readonly kind: RelationKind;
  readonly actorUnitId: UnitId;
  readonly target: RelationTarget;
  leashTiles: number;
  alertSquadId: SquadId;
  alertAction: AlertAction;
  requireWarhornCrossZ: boolean;
  supplyItemCode: string;
  watchTile: TileIndex | null;
  lastTriggeredTick: number;
  activeShiftOwner: UnitId;
}

export interface AddRelationSpec {
  readonly kind: RelationKind;
  readonly actorUnitId: UnitId;
  readonly target: RelationTarget;
  readonly leashTiles?: number;
  readonly alertSquadId?: SquadId;
  readonly alertAction?: AlertAction;
  readonly requireWarhornCrossZ?: boolean;
  readonly supplyItemCode?: string;
  readonly watchTile?: TileIndex | null;
  readonly activeShiftOwner?: UnitId;
}

export interface RelationTable {
  nextId: number;
  readonly entries: Map<RelationId, RelationEntry>;
  readonly byActor: Map<UnitId, RelationId[]>;
  readonly byTargetUnit: Map<UnitId, RelationId[]>;
}

export function createRelationTable(): RelationTable {
  return {
    nextId: 1,
    entries: new Map<RelationId, RelationEntry>(),
    byActor: new Map<UnitId, RelationId[]>(),
    byTargetUnit: new Map<UnitId, RelationId[]>(),
  };
}

function pushUniqueSorted(list: RelationId[], id: RelationId): void {
  if (!list.includes(id)) {
    list.push(id);
    list.sort((a, b) => a - b);
  }
}

function removeFromIndex(map: Map<UnitId, RelationId[]>, unitId: UnitId, relId: RelationId): void {
  const list = map.get(unitId);
  if (list === undefined) return;
  const idx = list.indexOf(relId);
  if (idx !== -1) list.splice(idx, 1);
  if (list.length === 0) map.delete(unitId);
}

export function insertRelationEntry(table: RelationTable, entry: RelationEntry): void {
  table.entries.set(entry.id, entry);
  let actorList = table.byActor.get(entry.actorUnitId);
  if (actorList === undefined) {
    actorList = [];
    table.byActor.set(entry.actorUnitId, actorList);
  }
  pushUniqueSorted(actorList, entry.id);

  if (entry.target.kind === "UNIT") {
    let targetList = table.byTargetUnit.get(entry.target.unitId);
    if (targetList === undefined) {
      targetList = [];
      table.byTargetUnit.set(entry.target.unitId, targetList);
    }
    pushUniqueSorted(targetList, entry.id);
  }
}

export function addRelation(table: RelationTable, spec: AddRelationSpec): RelationId {
  const id = asRelationId(table.nextId++);
  const entry: RelationEntry = {
    id,
    alive: true,
    kind: spec.kind,
    actorUnitId: spec.actorUnitId,
    target: spec.target,
    leashTiles: Math.max(1, spec.leashTiles ?? 3),
    alertSquadId: spec.alertSquadId ?? NO_SQUAD,
    alertAction: spec.alertAction ?? "RALLY_TO_ACTOR",
    requireWarhornCrossZ: spec.requireWarhornCrossZ ?? false,
    supplyItemCode: spec.supplyItemCode ?? "",
    watchTile: spec.watchTile ?? null,
    lastTriggeredTick: -100,
    activeShiftOwner: spec.activeShiftOwner ?? spec.actorUnitId,
  };
  insertRelationEntry(table, entry);
  return id;
}

export function removeRelation(table: RelationTable, relationId: RelationId): boolean {
  const entry = table.entries.get(relationId);
  if (entry === undefined) return false;
  entry.alive = false;
  table.entries.delete(relationId);
  removeFromIndex(table.byActor, entry.actorUnitId, relationId);
  if (entry.target.kind === "UNIT") {
    removeFromIndex(table.byTargetUnit, entry.target.unitId, relationId);
  }
  return true;
}

export function cleanupRelationsForUnit(table: RelationTable, unitId: UnitId): number {
  const toRemove = new Set<RelationId>();
  const asActor = table.byActor.get(unitId);
  if (asActor !== undefined) {
    for (const rid of asActor) toRemove.add(rid);
  }
  const asTarget = table.byTargetUnit.get(unitId);
  if (asTarget !== undefined) {
    for (const rid of asTarget) toRemove.add(rid);
  }
  let removed = 0;
  for (const rid of toRemove) {
    if (removeRelation(table, rid)) removed++;
  }
  return removed;
}

export function cleanupRelationsForSquad(table: RelationTable, squadId: SquadId): number {
  if (squadId === NO_SQUAD) return 0;
  const toRemove: RelationId[] = [];
  for (const entry of table.entries.values()) {
    if (entry.alertSquadId !== squadId) continue;
    if (entry.kind === "WATCH_AND_ALERT") {
      toRemove.push(entry.id);
    } else {
      entry.alertSquadId = NO_SQUAD;
    }
  }
  let removed = 0;
  for (const rid of toRemove) {
    if (removeRelation(table, rid)) removed++;
  }
  return removed;
}

export function getRelationsForActor(
  table: RelationTable,
  unitId: UnitId,
): readonly RelationEntry[] {
  const ids = table.byActor.get(unitId);
  if (ids === undefined || ids.length === 0) return [];
  const out: RelationEntry[] = [];
  for (const rid of ids) {
    const entry = table.entries.get(rid);
    if (entry?.alive) out.push(entry);
  }
  return out;
}

export function getBuddyUnitId(table: RelationTable, unitId: UnitId): UnitId {
  const asActor = table.byActor.get(unitId);
  if (asActor !== undefined) {
    for (const rid of asActor) {
      const e = table.entries.get(rid);
      if (e?.alive && e.kind === "BUDDY_PAIR" && e.target.kind === "UNIT") {
        return e.target.unitId;
      }
    }
  }
  const asTarget = table.byTargetUnit.get(unitId);
  if (asTarget !== undefined) {
    for (const rid of asTarget) {
      const e = table.entries.get(rid);
      if (e?.alive && e.kind === "BUDDY_PAIR") {
        return e.actorUnitId;
      }
    }
  }
  return NO_UNIT;
}
