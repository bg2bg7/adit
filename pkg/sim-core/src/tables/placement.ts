import {
  asItemId,
  asItemTypeId,
  asRegionId,
  asTileIndex,
  asUnitId,
  type ItemId,
  type ItemTypeId,
  NO_ITEM,
  NO_REGION,
  NO_UNIT,
  type RegionId,
  type TileIndex,
  type UnitId,
} from "@adit/raws";
import { getI32, getU8, getU32 } from "../soa/access";
import { growColumnArray } from "../soa/schema";

export const LocationKind = {
  NONE: 0,
  ON_TILE: 1,
  IN_CONTAINER: 2,
  HELD_BY_UNIT: 3,
  EQUIPPED_BY_UNIT: 4,
} as const;
export type LocationKind = (typeof LocationKind)[keyof typeof LocationKind];

export interface PlacementTable {
  capacity: number;
  locationKind: Uint8Array;
  locationTarget: Int32Array;
  /** Forward: tileIndex -> sorted-ish list of ItemIds resting on that tile. */
  readonly itemsOnTile: Map<TileIndex, ItemId[]>;
  /** Forward: container ItemId -> contained ItemIds. */
  readonly itemsInContainer: Map<ItemId, ItemId[]>;
  /** Forward: unitId -> held ItemIds. */
  readonly itemsHeldByUnit: Map<UnitId, ItemId[]>;
  /** Forward: unitId -> equipped ItemIds. */
  readonly itemsEquippedByUnit: Map<UnitId, ItemId[]>;
  /** O(1) reachability index: itemTypeId -> (regionId -> Set<ItemId>) for unreserved ON_TILE items. */
  readonly freeItemsByTypeAndRegion: Map<ItemTypeId, Map<RegionId, Set<ItemId>>>;
}

export function createPlacementTable(initialCapacity = 64): PlacementTable {
  return {
    capacity: initialCapacity,
    locationKind: growColumnArray(new Uint8Array(0), "u8", initialCapacity),
    locationTarget: growColumnArray(new Int32Array(0), "i32", initialCapacity),
    itemsOnTile: new Map<TileIndex, ItemId[]>(),
    itemsInContainer: new Map<ItemId, ItemId[]>(),
    itemsHeldByUnit: new Map<UnitId, ItemId[]>(),
    itemsEquippedByUnit: new Map<UnitId, ItemId[]>(),
    freeItemsByTypeAndRegion: new Map<ItemTypeId, Map<RegionId, Set<ItemId>>>(),
  };
}

export function ensurePlacementCapacity(table: PlacementTable, minCapacity: number): void {
  if (minCapacity <= table.capacity) return;
  let nextCap = table.capacity;
  while (nextCap < minCapacity) nextCap *= 2;
  table.locationKind = growColumnArray(table.locationKind, "u8", nextCap);
  table.locationTarget = growColumnArray(table.locationTarget, "i32", nextCap);
  table.capacity = nextCap;
}

export function getItemLocationKind(table: PlacementTable, itemId: ItemId): LocationKind {
  if (itemId <= NO_ITEM || itemId >= table.capacity) return LocationKind.NONE;
  return getU8(table.locationKind, itemId) as LocationKind;
}

export function getItemLocationTarget(table: PlacementTable, itemId: ItemId): number {
  if (itemId <= NO_ITEM || itemId >= table.capacity) return 0;
  return getI32(table.locationTarget, itemId);
}

function pushUnique<T extends number>(list: T[], value: T): void {
  if (!list.includes(value)) {
    list.push(value);
  }
}

function removeFromMapList<K, V extends number>(map: Map<K, V[]>, key: K, value: V): void {
  const list = map.get(key);
  if (list === undefined) return;
  const idx = list.indexOf(value);
  if (idx !== -1) {
    list.splice(idx, 1);
  }
  if (list.length === 0) {
    map.delete(key);
  }
}

export function addFreeItemToIndex(
  table: PlacementTable,
  itemId: ItemId,
  itemTypeId: ItemTypeId,
  regionId: RegionId,
): void {
  if (regionId === NO_REGION) return;
  let byRegion = table.freeItemsByTypeAndRegion.get(itemTypeId);
  if (byRegion === undefined) {
    byRegion = new Map<RegionId, Set<ItemId>>();
    table.freeItemsByTypeAndRegion.set(itemTypeId, byRegion);
  }
  let bucket = byRegion.get(regionId);
  if (bucket === undefined) {
    bucket = new Set<ItemId>();
    byRegion.set(regionId, bucket);
  }
  bucket.add(itemId);
}

export function removeFreeItemFromIndex(
  table: PlacementTable,
  itemId: ItemId,
  itemTypeId: ItemTypeId,
  regionId: RegionId,
): void {
  const byRegion = table.freeItemsByTypeAndRegion.get(itemTypeId);
  if (byRegion === undefined) return;
  const bucket = byRegion.get(regionId);
  if (bucket === undefined) return;
  bucket.delete(itemId);
  if (bucket.size === 0) {
    byRegion.delete(regionId);
  }
  if (byRegion.size === 0) {
    table.freeItemsByTypeAndRegion.delete(itemTypeId);
  }
}

export function removeItemPlacement(
  table: PlacementTable,
  itemId: ItemId,
  itemTypeId: ItemTypeId,
  currentRegionId: RegionId,
): void {
  const kind = getItemLocationKind(table, itemId);
  const target = getItemLocationTarget(table, itemId);

  if (kind === LocationKind.ON_TILE) {
    removeFromMapList(table.itemsOnTile, asTileIndex(target), itemId);
    removeFreeItemFromIndex(table, itemId, itemTypeId, currentRegionId);
  } else if (kind === LocationKind.IN_CONTAINER) {
    removeFromMapList(table.itemsInContainer, asItemId(target), itemId);
  } else if (kind === LocationKind.HELD_BY_UNIT) {
    removeFromMapList(table.itemsHeldByUnit, asUnitId(target), itemId);
  } else if (kind === LocationKind.EQUIPPED_BY_UNIT) {
    removeFromMapList(table.itemsEquippedByUnit, asUnitId(target), itemId);
  }

  table.locationKind[itemId] = LocationKind.NONE;
  table.locationTarget[itemId] = 0;
}

export function placeItemOnTile(
  table: PlacementTable,
  itemId: ItemId,
  itemTypeId: ItemTypeId,
  tileIdx: TileIndex,
  oldRegionId: RegionId,
  newRegionId: RegionId,
  isReserved: boolean,
): void {
  ensurePlacementCapacity(table, itemId + 1);
  removeItemPlacement(table, itemId, itemTypeId, oldRegionId);
  table.locationKind[itemId] = LocationKind.ON_TILE;
  table.locationTarget[itemId] = tileIdx;
  let list = table.itemsOnTile.get(tileIdx);
  if (list === undefined) {
    list = [];
    table.itemsOnTile.set(tileIdx, list);
  }
  pushUnique(list, itemId);
  if (!isReserved) {
    addFreeItemToIndex(table, itemId, itemTypeId, newRegionId);
  }
}

export function placeItemInContainer(
  table: PlacementTable,
  itemId: ItemId,
  itemTypeId: ItemTypeId,
  containerId: ItemId,
  oldRegionId: RegionId,
): void {
  if (containerId === itemId) {
    throw new Error(`Cannot place item ${itemId} inside itself`);
  }
  ensurePlacementCapacity(table, itemId + 1);
  removeItemPlacement(table, itemId, itemTypeId, oldRegionId);
  table.locationKind[itemId] = LocationKind.IN_CONTAINER;
  table.locationTarget[itemId] = containerId;
  let list = table.itemsInContainer.get(containerId);
  if (list === undefined) {
    list = [];
    table.itemsInContainer.set(containerId, list);
  }
  pushUnique(list, itemId);
}

export function placeItemHeldByUnit(
  table: PlacementTable,
  itemId: ItemId,
  itemTypeId: ItemTypeId,
  unitId: UnitId,
  oldRegionId: RegionId,
): void {
  ensurePlacementCapacity(table, itemId + 1);
  removeItemPlacement(table, itemId, itemTypeId, oldRegionId);
  table.locationKind[itemId] = LocationKind.HELD_BY_UNIT;
  table.locationTarget[itemId] = unitId;
  let list = table.itemsHeldByUnit.get(unitId);
  if (list === undefined) {
    list = [];
    table.itemsHeldByUnit.set(unitId, list);
  }
  pushUnique(list, itemId);
}

export function placeItemEquippedByUnit(
  table: PlacementTable,
  itemId: ItemId,
  itemTypeId: ItemTypeId,
  unitId: UnitId,
  oldRegionId: RegionId,
): void {
  ensurePlacementCapacity(table, itemId + 1);
  removeItemPlacement(table, itemId, itemTypeId, oldRegionId);
  table.locationKind[itemId] = LocationKind.EQUIPPED_BY_UNIT;
  table.locationTarget[itemId] = unitId;
  let list = table.itemsEquippedByUnit.get(unitId);
  if (list === undefined) {
    list = [];
    table.itemsEquippedByUnit.set(unitId, list);
  }
  pushUnique(list, itemId);
}

export function getFreeItemsInRegion(
  table: PlacementTable,
  itemTypeId: ItemTypeId,
  regionId: RegionId,
): ItemId[] {
  const byRegion = table.freeItemsByTypeAndRegion.get(itemTypeId);
  if (byRegion === undefined) return [];
  const bucket = byRegion.get(regionId);
  if (bucket === undefined) return [];
  return [...bucket].sort((a, b) => a - b);
}

export function findFirstFreeItemInRegion(
  table: PlacementTable,
  itemTypeId: ItemTypeId,
  regionId: RegionId,
): ItemId {
  const items = getFreeItemsInRegion(table, itemTypeId, regionId);
  return items[0] ?? NO_ITEM;
}

export function getUnitEquippedItems(table: PlacementTable, unitId: UnitId): readonly ItemId[] {
  if (unitId === NO_UNIT) return [];
  return table.itemsEquippedByUnit.get(unitId) ?? [];
}

export function serializePlacementFreeRegionEntries(table: PlacementTable): readonly {
  readonly itemTypeId: ItemTypeId;
  readonly regionId: RegionId;
  readonly itemId: ItemId;
}[] {
  const entries: { itemTypeId: ItemTypeId; regionId: RegionId; itemId: ItemId }[] = [];
  const typeKeys = [...table.freeItemsByTypeAndRegion.keys()].sort((a, b) => a - b);
  for (const t of typeKeys) {
    const byRegion = table.freeItemsByTypeAndRegion.get(t);
    if (byRegion === undefined) continue;
    const regionKeys = [...byRegion.keys()].sort((a, b) => a - b);
    for (const r of regionKeys) {
      const bucket = byRegion.get(r);
      if (bucket === undefined) continue;
      const itemIds = [...bucket].sort((a, b) => a - b);
      for (const itemId of itemIds) {
        entries.push({
          itemTypeId: asItemTypeId(t),
          regionId: asRegionId(r),
          itemId: asItemId(itemId),
        });
      }
    }
  }
  return entries;
}

export function getItemTileIndex(table: PlacementTable, itemId: ItemId): TileIndex | undefined {
  if (getItemLocationKind(table, itemId) !== LocationKind.ON_TILE) return undefined;
  return asTileIndex(getItemLocationTarget(table, itemId));
}

export function snapshotPlacementLocations(
  table: PlacementTable,
  itemCount: number,
): { readonly kind: Uint8Array; readonly target: Int32Array } {
  const kind = new Uint8Array(itemCount);
  const target = new Int32Array(itemCount);
  for (let i = 0; i < itemCount; i++) {
    kind[i] = getU8(table.locationKind, i);
    target[i] = getI32(table.locationTarget, i);
  }
  return { kind, target };
}

export function getTileItemCount(table: PlacementTable, tileIdx: TileIndex): number {
  return table.itemsOnTile.get(tileIdx)?.length ?? 0;
}

export function getItemsOnTile(table: PlacementTable, tileIdx: TileIndex): readonly ItemId[] {
  return table.itemsOnTile.get(tileIdx) ?? [];
}

export function moveIndexEntryOnRegionChange(
  table: PlacementTable,
  itemId: ItemId,
  itemTypeId: ItemTypeId,
  oldRegion: RegionId,
  newRegion: RegionId,
  isReserved: boolean,
): void {
  if (isReserved) return;
  if (getItemLocationKind(table, itemId) !== LocationKind.ON_TILE) return;
  removeFreeItemFromIndex(table, itemId, itemTypeId, oldRegion);
  addFreeItemToIndex(table, itemId, itemTypeId, newRegion);
}

export function validateLocationTarget(kind: number, target: number): boolean {
  if (kind === LocationKind.NONE) return target === 0;
  return target >= 0 && getU32(new Uint32Array([target >>> 0]), 0) === target;
}
