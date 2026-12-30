import {
  asItemTypeId,
  asStockpileId,
  type ItemTypeId,
  type MaterialClass,
  NO_STOCKPILE,
  type RawRegistry,
  type StockpileId,
  type TileIndex,
} from "@adit/raws";
import { coordsToIndex, inBounds, isTileWalkable, type VoxelGrid } from "../grid";
import { getU8, getU32 } from "../soa/access";
import {
  allocateColumnsFromSpecs,
  type ColumnSpec,
  type ColumnsFromSpecs,
  growColumnsFromSpecs,
} from "../soa/schema";

export type StockpilePresetCode =
  "ALL" | "STONE" | "WOOD" | "FOOD" | "DRINK" | "FURNITURE" | "TOOLS" | "BLOCKS" | "CUSTOM";

export const MAX_STOCKPILE_DESIRED_COUNT = 100_000;

export const StockpileFlag = {
  NONE: 0,
  FOR_EXPORT: 1 << 0,
} as const;
export type StockpileFlag = (typeof StockpileFlag)[keyof typeof StockpileFlag];

export const STOCKPILE_COLUMN_SPECS = [
  { name: "alive", dtype: "u8" },
  { name: "maxStacksPerTile", dtype: "u8" },
  { name: "flags", dtype: "u8" },
  { name: "desiredCount", dtype: "u32" },
] as const satisfies readonly ColumnSpec[];

export interface StockpileFilter {
  presetCode: StockpilePresetCode;
  readonly allowedItemTypes: Set<ItemTypeId>;
  readonly allowedMaterialClasses: Set<MaterialClass>;
}

export interface StockpileStore {
  capacity: number;
  nextId: number;
  columns: ColumnsFromSpecs<typeof STOCKPILE_COLUMN_SPECS>;
  readonly tilesByStockpile: Map<StockpileId, Set<TileIndex>>;
  readonly stockpileByTile: Map<TileIndex, StockpileId>;
  readonly filtersByStockpile: Map<StockpileId, StockpileFilter>;
}

export function createStockpileStore(initialCapacity = 32): StockpileStore {
  return {
    capacity: initialCapacity,
    nextId: 1,
    columns: allocateColumnsFromSpecs(STOCKPILE_COLUMN_SPECS, initialCapacity),
    tilesByStockpile: new Map<StockpileId, Set<TileIndex>>(),
    stockpileByTile: new Map<TileIndex, StockpileId>(),
    filtersByStockpile: new Map<StockpileId, StockpileFilter>(),
  };
}

export function ensureStockpileCapacity(store: StockpileStore, minCap: number): void {
  if (minCap <= store.capacity) return;
  let nextCap = store.capacity;
  while (nextCap < minCap) nextCap *= 2;
  store.columns = growColumnsFromSpecs(STOCKPILE_COLUMN_SPECS, store.columns, nextCap);
  store.capacity = nextCap;
}

export function buildStockpileFilterPreset(
  raws: RawRegistry,
  presetCode: StockpilePresetCode,
  customItemCodes?: readonly string[],
  customMaterialClasses?: readonly MaterialClass[],
): StockpileFilter {
  const allowedItemTypes = new Set<ItemTypeId>();
  const allowedMaterialClasses = new Set<MaterialClass>();

  const addItem = (code: string): void => {
    const id = raws.itemTypeIdByCode[code];
    if (id !== undefined) allowedItemTypes.add(id);
  };

  switch (presetCode) {
    case "ALL":
      // Empty allowedItemTypes & allowedMaterialClasses means accept everything.
      break;
    case "STONE":
      addItem("BOULDER");
      break;
    case "WOOD":
      addItem("LOG");
      break;
    case "FOOD":
      addItem("PLANT");
      addItem("MEAL");
      addItem("SEED");
      addItem("MILK_BUCKET");
      addItem("EGG");
      addItem("ROAST");
      break;
    case "DRINK":
      addItem("DRINK");
      break;
    case "FURNITURE":
      addItem("BED");
      addItem("TABLE");
      addItem("CHAIR");
      addItem("DOOR");
      addItem("BARREL");
      addItem("STATUE");
      break;
    case "TOOLS":
      addItem("PICK");
      addItem("AXE");
      break;
    case "BLOCKS":
      addItem("BLOCK");
      addItem("BAR");
      break;
    case "CUSTOM":
      if (customItemCodes !== undefined) {
        for (const c of customItemCodes) addItem(c);
      }
      if (customMaterialClasses !== undefined) {
        for (const mc of customMaterialClasses) allowedMaterialClasses.add(mc);
      }
      break;
  }

  return { presetCode, allowedItemTypes, allowedMaterialClasses };
}

export function isStockpileAlive(store: StockpileStore, id: StockpileId): boolean {
  return id > NO_STOCKPILE && id < store.nextId && getU8(store.columns.alive, id) === 1;
}

export function getStockpileAtTile(store: StockpileStore, tileIdx: TileIndex): StockpileId {
  return store.stockpileByTile.get(tileIdx) ?? NO_STOCKPILE;
}

export function addBoxToStockpile(
  store: StockpileStore,
  grid: VoxelGrid,
  stockpileId: StockpileId,
  x0: number,
  y0: number,
  z0: number,
  x1: number,
  y1: number,
  z1: number,
): void {
  if (!isStockpileAlive(store, stockpileId)) return;
  let tiles = store.tilesByStockpile.get(stockpileId);
  if (tiles === undefined) {
    tiles = new Set<TileIndex>();
    store.tilesByStockpile.set(stockpileId, tiles);
  }
  const minX = Math.max(0, Math.min(x0, x1));
  const maxX = Math.min(grid.width - 1, Math.max(x0, x1));
  const minY = Math.max(0, Math.min(y0, y1));
  const maxY = Math.min(grid.height - 1, Math.max(y0, y1));
  const minZ = Math.max(0, Math.min(z0, z1));
  const maxZ = Math.min(grid.depth - 1, Math.max(z0, z1));

  for (let z = minZ; z <= maxZ; z++) {
    for (let y = minY; y <= maxY; y++) {
      for (let x = minX; x <= maxX; x++) {
        if (!inBounds(grid, x, y, z) || !isTileWalkable(grid, x, y, z)) continue;
        const tileIdx = coordsToIndex(grid, x, y, z);
        const prev = store.stockpileByTile.get(tileIdx);
        if (prev !== undefined && prev !== stockpileId) {
          const prevSet = store.tilesByStockpile.get(prev);
          if (prevSet !== undefined) {
            prevSet.delete(tileIdx);
            if (prevSet.size === 0) store.tilesByStockpile.delete(prev);
          }
        }
        store.stockpileByTile.set(tileIdx, stockpileId);
        tiles.add(tileIdx);
      }
    }
  }
}

export function removeBoxFromStockpile(
  store: StockpileStore,
  grid: VoxelGrid,
  stockpileId: StockpileId,
  x0: number,
  y0: number,
  z0: number,
  x1: number,
  y1: number,
  z1: number,
): void {
  const tiles = store.tilesByStockpile.get(stockpileId);
  if (tiles === undefined) return;
  const minX = Math.max(0, Math.min(x0, x1));
  const maxX = Math.min(grid.width - 1, Math.max(x0, x1));
  const minY = Math.max(0, Math.min(y0, y1));
  const maxY = Math.min(grid.height - 1, Math.max(y0, y1));
  const minZ = Math.max(0, Math.min(z0, z1));
  const maxZ = Math.min(grid.depth - 1, Math.max(z0, z1));

  for (let z = minZ; z <= maxZ; z++) {
    for (let y = minY; y <= maxY; y++) {
      for (let x = minX; x <= maxX; x++) {
        const tileIdx = coordsToIndex(grid, x, y, z);
        if (tiles.delete(tileIdx) && store.stockpileByTile.get(tileIdx) === stockpileId) {
          store.stockpileByTile.delete(tileIdx);
        }
      }
    }
  }
  if (tiles.size === 0) {
    store.tilesByStockpile.delete(stockpileId);
  }
}

export function createStockpile(
  store: StockpileStore,
  grid: VoxelGrid,
  raws: RawRegistry,
  x0: number,
  y0: number,
  z0: number,
  x1: number,
  y1: number,
  z1: number,
  presetCode: StockpilePresetCode,
  maxStacksPerTile = 1,
): StockpileId {
  const id = asStockpileId(store.nextId++);
  ensureStockpileCapacity(store, id + 1);
  store.columns.alive[id] = 1;
  store.columns.maxStacksPerTile[id] = Math.max(1, Math.min(255, maxStacksPerTile));
  store.columns.flags[id] = 0;
  store.columns.desiredCount[id] = 0;
  store.filtersByStockpile.set(id, buildStockpileFilterPreset(raws, presetCode));
  addBoxToStockpile(store, grid, id, x0, y0, z0, x1, y1, z1);
  return id;
}

export function deleteStockpile(store: StockpileStore, stockpileId: StockpileId): void {
  if (!isStockpileAlive(store, stockpileId)) return;
  const tiles = store.tilesByStockpile.get(stockpileId);
  if (tiles !== undefined) {
    for (const tileIdx of tiles) {
      if (store.stockpileByTile.get(tileIdx) === stockpileId) {
        store.stockpileByTile.delete(tileIdx);
      }
    }
    store.tilesByStockpile.delete(stockpileId);
  }
  store.filtersByStockpile.delete(stockpileId);
  store.columns.alive[stockpileId] = 0;
}

export function copyStockpileSettings(
  store: StockpileStore,
  sourceId: StockpileId,
  targetId: StockpileId,
): void {
  if (!isStockpileAlive(store, sourceId) || !isStockpileAlive(store, targetId)) return;
  const srcFilter = store.filtersByStockpile.get(sourceId);
  if (srcFilter === undefined) return;
  store.filtersByStockpile.set(targetId, {
    presetCode: srcFilter.presetCode,
    allowedItemTypes: new Set<ItemTypeId>(srcFilter.allowedItemTypes),
    allowedMaterialClasses: new Set<MaterialClass>(srcFilter.allowedMaterialClasses),
  });
  store.columns.maxStacksPerTile[targetId] = getU8(store.columns.maxStacksPerTile, sourceId);
  store.columns.flags[targetId] = getU8(store.columns.flags, sourceId);
  store.columns.desiredCount[targetId] = getU32(store.columns.desiredCount, sourceId);
}

export function setStockpileFlags(
  store: StockpileStore,
  stockpileId: StockpileId,
  flags: number,
  mode: "SET" | "ADD" | "REMOVE" = "SET",
): boolean {
  if (!isStockpileAlive(store, stockpileId)) return false;
  const mask = flags & 0xff;
  const cur = getU8(store.columns.flags, stockpileId);
  if (mode === "SET") {
    store.columns.flags[stockpileId] = mask;
  } else if (mode === "ADD") {
    store.columns.flags[stockpileId] = (cur | mask) & 0xff;
  } else {
    store.columns.flags[stockpileId] = cur & ~mask & 0xff;
  }
  return true;
}

export function getStockpileFlags(store: StockpileStore, stockpileId: StockpileId): number {
  if (!isStockpileAlive(store, stockpileId)) return StockpileFlag.NONE;
  return getU8(store.columns.flags, stockpileId);
}

export function isStockpileForExport(store: StockpileStore, stockpileId: StockpileId): boolean {
  return (getStockpileFlags(store, stockpileId) & StockpileFlag.FOR_EXPORT) !== 0;
}

export function setStockpileDesiredCount(
  store: StockpileStore,
  stockpileId: StockpileId,
  desiredCount: number,
): boolean {
  if (!isStockpileAlive(store, stockpileId)) return false;
  const clamped = Math.max(0, Math.min(MAX_STOCKPILE_DESIRED_COUNT, desiredCount | 0));
  store.columns.desiredCount[stockpileId] = clamped;
  return true;
}

export function getStockpileDesiredCount(store: StockpileStore, stockpileId: StockpileId): number {
  if (!isStockpileAlive(store, stockpileId)) return 0;
  return getU32(store.columns.desiredCount, stockpileId);
}

export function itemMatchesStockpile(
  store: StockpileStore,
  stockpileId: StockpileId,
  itemTypeId: ItemTypeId,
  materialClass: MaterialClass,
): boolean {
  if (!isStockpileAlive(store, stockpileId)) return false;
  const filter = store.filtersByStockpile.get(stockpileId);
  if (filter === undefined) return false;
  if (filter.allowedItemTypes.size > 0 && !filter.allowedItemTypes.has(itemTypeId)) {
    return false;
  }
  if (filter.allowedMaterialClasses.size > 0 && !filter.allowedMaterialClasses.has(materialClass)) {
    return false;
  }
  return true;
}

export function serializeStockpileFilter(filter: StockpileFilter): {
  readonly presetCode: StockpilePresetCode;
  readonly allowedItemTypes: readonly ItemTypeId[];
  readonly allowedMaterialClasses: readonly MaterialClass[];
} {
  return {
    presetCode: filter.presetCode,
    allowedItemTypes: [...filter.allowedItemTypes].sort((a, b) => a - b).map(asItemTypeId),
    allowedMaterialClasses: [...filter.allowedMaterialClasses].sort(),
  };
}
