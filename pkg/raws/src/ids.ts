declare const brand: unique symbol;

export type Brand<T extends number, Name extends string> = T & {
  readonly [brand]: Name;
};

export type MaterialId = Brand<number, "MaterialId">;
export type ItemTypeId = Brand<number, "ItemTypeId">;
export type CreatureTypeId = Brand<number, "CreatureTypeId">;
export type UnitId = Brand<number, "UnitId">;
export type ItemId = Brand<number, "ItemId">;
export type JobId = Brand<number, "JobId">;
export type ZoneId = Brand<number, "ZoneId">;
export type TileIndex = Brand<number, "TileIndex">;
export type NodeId = Brand<number, "NodeId">;
export type RegionId = Brand<number, "RegionId">;
export type WorkshopTypeId = Brand<number, "WorkshopTypeId">;
export type ReactionId = Brand<number, "ReactionId">;
export type BuildingId = Brand<number, "BuildingId">;
export type StockpileId = Brand<number, "StockpileId">;
export type WorkOrderId = Brand<number, "WorkOrderId">;
export type SquadId = Brand<number, "SquadId">;
export type RelationId = Brand<number, "RelationId">;

export const MAT_AIR: MaterialId = 0 as MaterialId;
export const NO_ITEM_TYPE: ItemTypeId = 0 as ItemTypeId;
export const NO_CREATURE_TYPE: CreatureTypeId = 0 as CreatureTypeId;
export const NO_UNIT: UnitId = 0 as UnitId;
export const NO_ITEM: ItemId = 0 as ItemId;
export const NO_JOB: JobId = 0 as JobId;
export const NO_ZONE: ZoneId = 0 as ZoneId;
export const NO_NODE: NodeId = 0 as NodeId;
export const NO_REGION: RegionId = 0 as RegionId;
export const NO_WORKSHOP_TYPE: WorkshopTypeId = 0 as WorkshopTypeId;
export const NO_REACTION: ReactionId = 0 as ReactionId;
export const NO_BUILDING: BuildingId = 0 as BuildingId;
export const NO_STOCKPILE: StockpileId = 0 as StockpileId;
export const NO_WORK_ORDER: WorkOrderId = 0 as WorkOrderId;
export const NO_SQUAD: SquadId = 0 as SquadId;
export const NO_RELATION: RelationId = 0 as RelationId;

function assertNonNegativeInt(value: number, label: string): number {
  if (!Number.isInteger(value) || value < 0) {
    throw new RangeError(`${label} must be a non-negative integer, got ${value}`);
  }
  return value;
}

export function asMaterialId(value: number): MaterialId {
  return assertNonNegativeInt(value, "MaterialId") as MaterialId;
}

export function asItemTypeId(value: number): ItemTypeId {
  return assertNonNegativeInt(value, "ItemTypeId") as ItemTypeId;
}

export function asCreatureTypeId(value: number): CreatureTypeId {
  return assertNonNegativeInt(value, "CreatureTypeId") as CreatureTypeId;
}

export function asUnitId(value: number): UnitId {
  return assertNonNegativeInt(value, "UnitId") as UnitId;
}

export function asItemId(value: number): ItemId {
  return assertNonNegativeInt(value, "ItemId") as ItemId;
}

export function asJobId(value: number): JobId {
  return assertNonNegativeInt(value, "JobId") as JobId;
}

export function asZoneId(value: number): ZoneId {
  return assertNonNegativeInt(value, "ZoneId") as ZoneId;
}

export function asTileIndex(value: number): TileIndex {
  return assertNonNegativeInt(value, "TileIndex") as TileIndex;
}

export function asNodeId(value: number): NodeId {
  return assertNonNegativeInt(value, "NodeId") as NodeId;
}

export function asRegionId(value: number): RegionId {
  return assertNonNegativeInt(value, "RegionId") as RegionId;
}

export function asWorkshopTypeId(value: number): WorkshopTypeId {
  return assertNonNegativeInt(value, "WorkshopTypeId") as WorkshopTypeId;
}

export function asReactionId(value: number): ReactionId {
  return assertNonNegativeInt(value, "ReactionId") as ReactionId;
}

export function asBuildingId(value: number): BuildingId {
  return assertNonNegativeInt(value, "BuildingId") as BuildingId;
}

export function asStockpileId(value: number): StockpileId {
  return assertNonNegativeInt(value, "StockpileId") as StockpileId;
}

export function asWorkOrderId(value: number): WorkOrderId {
  return assertNonNegativeInt(value, "WorkOrderId") as WorkOrderId;
}

export function asSquadId(value: number): SquadId {
  return assertNonNegativeInt(value, "SquadId") as SquadId;
}

export function asRelationId(value: number): RelationId {
  return assertNonNegativeInt(value, "RelationId") as RelationId;
}

export function assertNever(x: never, message?: string): never {
  throw new Error(message ?? `Unhandled discriminated union variant: ${String(x)}`);
}
