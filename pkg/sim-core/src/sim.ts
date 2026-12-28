import {
  asBuildingId,
  asItemId,
  asItemTypeId,
  asJobId,
  asMaterialId,
  asReactionId,
  assertNever,
  asTileIndex,
  asUnitId,
  asWorkshopTypeId,
  type BuildingId,
  type CreatureTypeId,
  getCreatureTypeDef,
  getItemTypeDef,
  getMaterialDef,
  getReactionDef,
  getWorkshopTypeDef,
  type ItemId,
  type ItemTypeId,
  type JobId,
  LABOR_BIT_BREWING,
  LABOR_BIT_CARPENTRY,
  LABOR_BIT_COMBAT,
  LABOR_BIT_CONSTRUCTION,
  LABOR_BIT_COOKING,
  LABOR_BIT_FARMING,
  LABOR_BIT_HAULING,
  LABOR_BIT_MASONRY,
  LABOR_BIT_MINING,
  MAT_AIR,
  type MaterialId,
  NO_BUILDING,
  NO_ITEM,
  NO_ITEM_TYPE,
  NO_JOB,
  NO_REACTION,
  NO_REGION,
  NO_STOCKPILE,
  NO_UNIT,
  NO_WORK_ORDER,
  type RawRegistry,
  type ReactionId,
  type RegionId,
  requireCreatureTypeId,
  requireItemTypeId,
  requireMaterialId,
  requireReactionId,
  type StockpileId,
  type TileIndex,
  type UnitId,
  type WorkOrderId,
  type WorkshopTypeId,
  type ZoneId,
} from "@adit/raws";
import {
  coordsToIndex,
  createVoxelGrid,
  DesignationFlag,
  getTileDesignationAt,
  getTileFlagsAt,
  getTileLiquidAt,
  getTileMaterial,
  getTileMaterialAt,
  getTileShape,
  getTileShapeAt,
  getTileSpatterAt,
  inBounds,
  indexToX,
  indexToY,
  indexToZ,
  isTileWalkable,
  isTileWalkableAt,
  SpatterFlag,
  setTileDesignationAt,
  setTileFlagsAt,
  setTileGeometry,
  TileFlag,
  TileShape,
  type VoxelGrid,
} from "./grid";
import {
  createPathScratch,
  findMiningWorkTiles,
  findPath3D,
  type PathScratch,
} from "./pathfinding";
import { createPrng, nextInt, type PrngState } from "./prng";
import {
  createRegionIndex,
  forEachWalkableNeighbor,
  getTileRegion,
  type RegionIndex,
  rebuildAllRegions,
  updateRegionsForChangedTiles,
} from "./regions";
import { getI32, getU8, getU16, getU32 } from "./soa/access";
import {
  allocateColumnsFromSpecs,
  type ColumnSpec,
  type ColumnsFromSpecs,
  growColumnsFromSpecs,
} from "./soa/schema";
import {
  BuildingStatus,
  type BuildingStore,
  countQueuedTasksForWorkOrder,
  createBuildingRecord,
  createBuildingStore,
  enqueueBuildingReaction,
  getBuildingAtTile,
  getBuildingCenterTile,
  isBuildingAlive,
  isDoorBuildingTile,
  removeBuildingRecord,
} from "./stores/buildings";
import {
  addBoxToStockpile,
  buildStockpileFilterPreset,
  copyStockpileSettings,
  createStockpile,
  createStockpileStore,
  deleteStockpile,
  getStockpileAtTile,
  isStockpileAlive,
  itemMatchesStockpile,
  removeBoxFromStockpile,
  type StockpilePresetCode,
  type StockpileStore,
} from "./stores/stockpiles";
import {
  addWorkOrder,
  checkWorkOrderConditions,
  createWorkOrderStore,
  removeWorkOrder,
  setWorkOrderEnabled,
  type WorkOrderConditionOp,
  type WorkOrderStore,
} from "./stores/workorders";
import {
  addBoxToZone,
  addTilesToZone,
  createZone,
  createZoneStore,
  deleteZone,
  floodFillRoom,
  isZoneAlive,
  removeBoxFromZone,
  ZoneRole,
  type ZoneStore,
} from "./stores/zones";
import {
  addFreeItemToIndex,
  createPlacementTable,
  ensurePlacementCapacity,
  getFreeItemsInRegion,
  getItemLocationKind,
  getItemLocationTarget,
  getItemsOnTile,
  getUnitEquippedItems,
  LocationKind,
  moveIndexEntryOnRegionChange,
  type PlacementTable,
  placeItemEquippedByUnit,
  placeItemHeldByUnit,
  placeItemOnTile,
  removeFreeItemFromIndex,
  removeItemPlacement,
} from "./tables/placement";
import {
  createReservationTable,
  getReservingJob,
  isResourceReserved,
  type ReservationTable,
  ResourceKind,
  releaseAllForJob,
  releaseResource,
  reserveResource,
} from "./tables/reservation";

export const SIM_SCHEMA_VERSION = 2;
export const HAUL_BATCH_SIZE = 10;
export const WORK_ORDER_EVAL_INTERVAL = 20;
export const THIRST_THRESHOLD = 400;
export const HUNGER_THRESHOLD = 500;
export const FATIGUE_THRESHOLD = 600;

export const UnitStatus = {
  DEAD: 0,
  IDLE: 1,
  WORKING: 2,
} as const;
export type UnitStatus = (typeof UnitStatus)[keyof typeof UnitStatus];

export const UnitFaction = {
  CITIZEN: 0,
  HOSTILE: 1,
} as const;
export type UnitFaction = (typeof UnitFaction)[keyof typeof UnitFaction];

export const JobKind = {
  NONE: 0,
  MINE: 1,
  SMOOTH: 2,
  HAUL: 3,
  CONSTRUCT: 4,
  REACTION: 5,
  FARM_PLANT: 6,
  FARM_HARVEST: 7,
  DRINK: 8,
  EAT: 9,
  SLEEP: 10,
  ATTACK: 11,
} as const;
export type JobKind = (typeof JobKind)[keyof typeof JobKind];

export const JobStep = {
  NONE: 0,
  FETCH_TOOL: 1,
  MOVE_TO_WORK: 2,
  WORK: 3,
  FETCH_ITEM: 4,
  HAUL_DROP: 5,
} as const;
export type JobStep = (typeof JobStep)[keyof typeof JobStep];

export const JobStatus = {
  NONE: 0,
  ACTIVE: 1,
  COMPLETED: 2,
  CANCELLED: 3,
} as const;
export type JobStatus = (typeof JobStatus)[keyof typeof JobStatus];

export const UNIT_COLUMN_SPECS = [
  { name: "alive", dtype: "u8" },
  { name: "creatureTypeId", dtype: "u16" },
  { name: "tileIndex", dtype: "u32" },
  { name: "status", dtype: "u8" },
  { name: "laborMask", dtype: "u32" },
  { name: "activeJobId", dtype: "u32" },
  { name: "moveCooldown", dtype: "u16" },
  { name: "moveTicks", dtype: "u16" },
  { name: "onlyAssignedLabors", dtype: "u8" },
  { name: "faction", dtype: "u8" },
  { name: "hp", dtype: "u16" },
  { name: "maxHp", dtype: "u16" },
  { name: "attackCooldown", dtype: "u16" },
  { name: "thirst", dtype: "u16" },
  { name: "hunger", dtype: "u16" },
  { name: "fatigue", dtype: "u16" },
  { name: "skillMining", dtype: "u8" },
  { name: "skillHauling", dtype: "u8" },
  { name: "skillCarpentry", dtype: "u8" },
  { name: "skillMasonry", dtype: "u8" },
  { name: "skillBrewing", dtype: "u8" },
  { name: "skillFarming", dtype: "u8" },
  { name: "skillCooking", dtype: "u8" },
  { name: "skillConstruction", dtype: "u8" },
  { name: "skillCombat", dtype: "u8" },
] as const satisfies readonly ColumnSpec[];

export const ITEM_COLUMN_SPECS = [
  { name: "alive", dtype: "u8" },
  { name: "itemTypeId", dtype: "u16" },
  { name: "materialId", dtype: "u16" },
  { name: "count", dtype: "u32" },
] as const satisfies readonly ColumnSpec[];

export const JOB_COLUMN_SPECS = [
  { name: "status", dtype: "u8" },
  { name: "step", dtype: "u8" },
  { name: "unitId", dtype: "u32" },
  { name: "targetTile", dtype: "u32" },
  { name: "workTile", dtype: "u32" },
  { name: "toolItemId", dtype: "u32" },
  { name: "designation", dtype: "u8" },
  { name: "ticksRemaining", dtype: "i32" },
  { name: "kind", dtype: "u8" },
  { name: "buildingId", dtype: "u32" },
  { name: "reactionId", dtype: "u16" },
  { name: "itemId", dtype: "u32" },
  { name: "itemCount", dtype: "u32" },
  { name: "destTile", dtype: "u32" },
  { name: "laborBit", dtype: "u32" },
  { name: "workOrderId", dtype: "u32" },
] as const satisfies readonly ColumnSpec[];

export interface UnitStore {
  capacity: number;
  nextId: number;
  columns: ColumnsFromSpecs<typeof UNIT_COLUMN_SPECS>;
  /** Remaining tile steps along the unit's current A* path (head is index 0). */
  readonly paths: Map<UnitId, TileIndex[]>;
}

export interface ItemStore {
  capacity: number;
  nextId: number;
  columns: ColumnsFromSpecs<typeof ITEM_COLUMN_SPECS>;
}

export interface JobStore {
  capacity: number;
  nextId: number;
  columns: ColumnsFromSpecs<typeof JOB_COLUMN_SPECS>;
}

export interface WorldState {
  readonly schemaVersion: number;
  tick: number;
  readonly raws: RawRegistry;
  readonly prng: PrngState;
  readonly grid: VoxelGrid;
  readonly regions: RegionIndex;
  readonly units: UnitStore;
  readonly items: ItemStore;
  readonly jobs: JobStore;
  readonly placement: PlacementTable;
  readonly reservations: ReservationTable;
  readonly stockpiles: StockpileStore;
  readonly zones: ZoneStore;
  readonly buildings: BuildingStore;
  readonly workOrders: WorkOrderStore;
  /** Deterministic sorted set of designated tile indices awaiting or undergoing mining/smoothing. */
  readonly designatedTiles: Set<TileIndex>;
  /** Transient reusable A* scratch buffer (not serialized or hashed). */
  readonly pathScratch: PathScratch;
  /** Convenience cached raw IDs. */
  readonly pickItemTypeId: ItemTypeId;
  readonly dwarfCreatureTypeId: CreatureTypeId;
  readonly raiderCreatureTypeId: CreatureTypeId;
  readonly drinkItemTypeId: ItemTypeId;
  readonly mealItemTypeId: ItemTypeId;
  readonly plantItemTypeId: ItemTypeId;
  readonly seedItemTypeId: ItemTypeId;
}

export type ReadonlyWorldState = {
  readonly schemaVersion: number;
  readonly tick: number;
  readonly raws: RawRegistry;
  readonly grid: VoxelGrid;
  readonly regions: RegionIndex;
  readonly units: UnitStore;
  readonly items: ItemStore;
  readonly jobs: JobStore;
  readonly placement: PlacementTable;
  readonly reservations: ReservationTable;
  readonly stockpiles: StockpileStore;
  readonly zones: ZoneStore;
  readonly buildings: BuildingStore;
  readonly workOrders: WorkOrderStore;
  readonly designatedTiles: ReadonlySet<TileIndex>;
};

export type DebugEntityKind =
  | "DWARF"
  | "PICK"
  | "BOULDER"
  | "LOG"
  | "PLANT"
  | "SEED"
  | "DRINK"
  | "MEAL"
  | "BED"
  | "TABLE"
  | "CHAIR"
  | "DOOR"
  | "RAIDER";

export type SimCommand =
  | {
      readonly kind: "DesignateBox";
      readonly x0: number;
      readonly y0: number;
      readonly z0: number;
      readonly x1: number;
      readonly y1: number;
      readonly z1: number;
      readonly designation: Exclude<DesignationFlag, typeof DesignationFlag.NONE>;
    }
  | {
      readonly kind: "CancelDesignation";
      readonly x0: number;
      readonly y0: number;
      readonly z0: number;
      readonly x1: number;
      readonly y1: number;
      readonly z1: number;
    }
  | {
      readonly kind: "SpawnDebugEntity";
      readonly entityKind: DebugEntityKind;
      readonly x: number;
      readonly y: number;
      readonly z: number;
      readonly materialCode?: string;
      readonly count?: number;
      readonly laborMask?: number;
      readonly onlyAssignedLabors?: boolean;
    }
  | {
      readonly kind: "CreateStockpile";
      readonly x0: number;
      readonly y0: number;
      readonly z0: number;
      readonly x1: number;
      readonly y1: number;
      readonly z1: number;
      readonly presetCode: StockpilePresetCode;
      readonly maxStacksPerTile?: number;
    }
  | {
      readonly kind: "ResizeStockpile";
      readonly stockpileId: StockpileId;
      readonly mode: "ADD" | "REMOVE";
      readonly x0: number;
      readonly y0: number;
      readonly z0: number;
      readonly x1: number;
      readonly y1: number;
      readonly z1: number;
    }
  | {
      readonly kind: "SetStockpileFilter";
      readonly stockpileId: StockpileId;
      readonly presetCode: StockpilePresetCode;
      readonly customItemCodes?: readonly string[];
    }
  | {
      readonly kind: "CopyStockpileSettings";
      readonly sourceId: StockpileId;
      readonly targetId: StockpileId;
    }
  | {
      readonly kind: "DeleteStockpile";
      readonly stockpileId: StockpileId;
    }
  | {
      readonly kind: "CreateZone";
      readonly role: Exclude<ZoneRole, typeof ZoneRole.NONE>;
      readonly x0: number;
      readonly y0: number;
      readonly z0: number;
      readonly x1: number;
      readonly y1: number;
      readonly z1: number;
      readonly ownerUnitId?: UnitId;
    }
  | {
      readonly kind: "ResizeZone";
      readonly zoneId: ZoneId;
      readonly mode: "ADD" | "REMOVE";
      readonly x0: number;
      readonly y0: number;
      readonly z0: number;
      readonly x1: number;
      readonly y1: number;
      readonly z1: number;
    }
  | {
      readonly kind: "FloodFillZone";
      readonly role: Exclude<ZoneRole, typeof ZoneRole.NONE>;
      readonly x: number;
      readonly y: number;
      readonly z: number;
      readonly maxTiles?: number;
      readonly ownerUnitId?: UnitId;
    }
  | {
      readonly kind: "AssignZoneOwner";
      readonly zoneId: ZoneId;
      readonly ownerUnitId: UnitId;
    }
  | {
      readonly kind: "DeleteZone";
      readonly zoneId: ZoneId;
    }
  | {
      readonly kind: "PlaceBuilding";
      readonly workshopCode: string;
      readonly x: number;
      readonly y: number;
      readonly z: number;
      readonly width?: number;
      readonly height?: number;
      readonly requiresSmoothedFloor?: boolean;
    }
  | {
      readonly kind: "CancelBuilding";
      readonly buildingId: BuildingId;
    }
  | {
      readonly kind: "ToggleBuildingSuspend";
      readonly buildingId: BuildingId;
      readonly suspended: boolean;
    }
  | {
      readonly kind: "QueueWorkshopReaction";
      readonly buildingId: BuildingId;
      readonly reactionCode: string;
      readonly repeat?: boolean;
    }
  | {
      readonly kind: "AddWorkOrder";
      readonly reactionCode: string;
      readonly batchSize: number;
      readonly conditions: readonly {
        readonly itemCode: string;
        readonly op: WorkOrderConditionOp;
        readonly threshold: number;
      }[];
    }
  | {
      readonly kind: "RemoveWorkOrder";
      readonly workOrderId: WorkOrderId;
    }
  | {
      readonly kind: "ToggleWorkOrder";
      readonly workOrderId: WorkOrderId;
      readonly enabled: boolean;
    }
  | {
      readonly kind: "SetUnitLabor";
      readonly updates: readonly {
        readonly unitId: UnitId;
        readonly laborMask: number;
        readonly onlyAssignedLabors?: boolean;
      }[];
    }
  | {
      readonly kind: "SpawnRaid";
      readonly count: number;
      readonly edge?: "NORTH" | "SOUTH" | "EAST" | "WEST";
      readonly z?: number;
    };

export type SimEvent =
  | {
      readonly kind: "TileMined";
      readonly tick: number;
      readonly tileIndex: TileIndex;
      readonly x: number;
      readonly y: number;
      readonly z: number;
      readonly designation: DesignationFlag;
      readonly droppedItemId: ItemId;
    }
  | {
      readonly kind: "TileSmoothed";
      readonly tick: number;
      readonly tileIndex: TileIndex;
      readonly x: number;
      readonly y: number;
      readonly z: number;
    }
  | {
      readonly kind: "JobCompleted";
      readonly tick: number;
      readonly jobId: JobId;
      readonly unitId: UnitId;
      readonly targetTile: TileIndex;
    }
  | {
      readonly kind: "JobCancelled";
      readonly tick: number;
      readonly jobId: JobId;
      readonly unitId: UnitId;
      readonly targetTile: TileIndex;
      readonly reason: "DESIGNATION_CANCELLED" | "NO_PATH" | "INVALID_TARGET";
    }
  | {
      readonly kind: "BuildingPlanStatusChanged";
      readonly tick: number;
      readonly buildingId: BuildingId;
      readonly status: BuildingStatus;
    }
  | {
      readonly kind: "BuildingCompleted";
      readonly tick: number;
      readonly buildingId: BuildingId;
      readonly workshopTypeId: WorkshopTypeId;
    }
  | {
      readonly kind: "ReactionCompleted";
      readonly tick: number;
      readonly buildingId: BuildingId;
      readonly reactionId: ReactionId;
    }
  | {
      readonly kind: "UnitDied";
      readonly tick: number;
      readonly unitId: UnitId;
      readonly faction: UnitFaction;
    };

export function createWorld(options: {
  readonly width: number;
  readonly height: number;
  readonly depth: number;
  readonly seed: number | bigint;
  readonly raws: RawRegistry;
  readonly fillShape?: TileShape;
  readonly fillMaterialCode?: string;
}): WorldState {
  const { width, height, depth, seed, raws } = options;
  const grid = createVoxelGrid(width, height, depth);
  const regions = createRegionIndex(grid.tileCount);
  const fillShape = options.fillShape ?? TileShape.SOLID_WALL;
  const fillMat =
    options.fillMaterialCode !== undefined
      ? requireMaterialId(raws, options.fillMaterialCode)
      : requireMaterialId(raws, "GRANITE");

  for (let z = 0; z < depth; z++) {
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        setTileGeometry(
          grid,
          x,
          y,
          z,
          fillShape,
          fillShape === TileShape.OPEN_SPACE ? MAT_AIR : fillMat,
          true,
        );
      }
    }
  }
  rebuildAllRegions(grid, regions);

  const initialUnitCap = 64;
  const initialItemCap = 256;
  const initialJobCap = 256;

  return {
    schemaVersion: SIM_SCHEMA_VERSION,
    tick: 0,
    raws,
    prng: createPrng(seed),
    grid,
    regions,
    units: {
      capacity: initialUnitCap,
      nextId: 1,
      columns: allocateColumnsFromSpecs(UNIT_COLUMN_SPECS, initialUnitCap),
      paths: new Map<UnitId, TileIndex[]>(),
    },
    items: {
      capacity: initialItemCap,
      nextId: 1,
      columns: allocateColumnsFromSpecs(ITEM_COLUMN_SPECS, initialItemCap),
    },
    jobs: {
      capacity: initialJobCap,
      nextId: 1,
      columns: allocateColumnsFromSpecs(JOB_COLUMN_SPECS, initialJobCap),
    },
    placement: createPlacementTable(initialItemCap),
    reservations: createReservationTable(),
    stockpiles: createStockpileStore(),
    zones: createZoneStore(),
    buildings: createBuildingStore(),
    workOrders: createWorkOrderStore(),
    designatedTiles: new Set<TileIndex>(),
    pathScratch: createPathScratch(grid.tileCount),
    pickItemTypeId: requireItemTypeId(raws, "PICK"),
    dwarfCreatureTypeId: requireCreatureTypeId(raws, "DWARF"),
    raiderCreatureTypeId: requireCreatureTypeId(raws, "GOBLIN_RAIDER"),
    drinkItemTypeId: requireItemTypeId(raws, "DRINK"),
    mealItemTypeId: requireItemTypeId(raws, "MEAL"),
    plantItemTypeId: requireItemTypeId(raws, "PLANT"),
    seedItemTypeId: requireItemTypeId(raws, "SEED"),
  };
}

function ensureUnitCapacity(world: WorldState, minCap: number): void {
  if (minCap <= world.units.capacity) return;
  let nextCap = world.units.capacity;
  while (nextCap < minCap) nextCap *= 2;
  world.units.columns = growColumnsFromSpecs(UNIT_COLUMN_SPECS, world.units.columns, nextCap);
  world.units.capacity = nextCap;
}

function ensureItemCapacity(world: WorldState, minCap: number): void {
  if (minCap <= world.items.capacity) return;
  let nextCap = world.items.capacity;
  while (nextCap < minCap) nextCap *= 2;
  world.items.columns = growColumnsFromSpecs(ITEM_COLUMN_SPECS, world.items.columns, nextCap);
  world.items.capacity = nextCap;
  ensurePlacementCapacity(world.placement, nextCap);
}

function ensureJobCapacity(world: WorldState, minCap: number): void {
  if (minCap <= world.jobs.capacity) return;
  let nextCap = world.jobs.capacity;
  while (nextCap < minCap) nextCap *= 2;
  world.jobs.columns = growColumnsFromSpecs(JOB_COLUMN_SPECS, world.jobs.columns, nextCap);
  world.jobs.capacity = nextCap;
}

function makeRegionChangeListener(world: WorldState) {
  return (tileIdx: TileIndex, oldRegion: RegionId, newRegion: RegionId): void => {
    const items = getItemsOnTile(world.placement, tileIdx);
    for (const itemId of items) {
      if (getU8(world.items.columns.alive, itemId) === 0) continue;
      const itemTypeId = asItemTypeId(getU16(world.items.columns.itemTypeId, itemId));
      const reserved = isResourceReserved(world.reservations, ResourceKind.ITEM, itemId);
      moveIndexEntryOnRegionChange(
        world.placement,
        itemId,
        itemTypeId,
        oldRegion,
        newRegion,
        reserved,
      );
    }
  };
}

export function applyTileGeometryAndUpdateRegions(
  world: WorldState,
  changes: ReadonlyArray<{
    readonly x: number;
    readonly y: number;
    readonly z: number;
    readonly shape: TileShape;
    readonly materialId: MaterialId;
    readonly naturalFlag?: boolean;
  }>,
): TileIndex[] {
  const changedTiles: TileIndex[] = [];
  for (const ch of changes) {
    setTileGeometry(world.grid, ch.x, ch.y, ch.z, ch.shape, ch.materialId, ch.naturalFlag);
    changedTiles.push(coordsToIndex(world.grid, ch.x, ch.y, ch.z));
  }
  updateRegionsForChangedTiles(
    world.grid,
    world.regions,
    changedTiles,
    makeRegionChangeListener(world),
  );
  return changedTiles;
}

export function spawnUnit(
  world: WorldState,
  creatureTypeId: CreatureTypeId,
  x: number,
  y: number,
  z: number,
  laborMaskOverride?: number,
  options?: {
    readonly faction?: UnitFaction;
    readonly onlyAssignedLabors?: boolean;
    readonly hp?: number;
  },
): UnitId {
  const def = getCreatureTypeDef(world.raws, creatureTypeId);
  const tileIdx = coordsToIndex(world.grid, x, y, z);
  const id = asUnitId(world.units.nextId++);
  ensureUnitCapacity(world, id + 1);
  const isHostile = def.tags.includes("HOSTILE");
  const maxHp = options?.hp ?? (isHostile ? 40 : 100);
  const c = world.units.columns;
  c.alive[id] = 1;
  c.creatureTypeId[id] = creatureTypeId;
  c.tileIndex[id] = tileIdx;
  c.status[id] = UnitStatus.IDLE;
  c.laborMask[id] = laborMaskOverride ?? def.defaultLaborMask;
  c.activeJobId[id] = NO_JOB;
  c.moveCooldown[id] = 0;
  c.moveTicks[id] = def.moveTicks;
  c.onlyAssignedLabors[id] = options?.onlyAssignedLabors ? 1 : 0;
  c.faction[id] = options?.faction ?? (isHostile ? UnitFaction.HOSTILE : UnitFaction.CITIZEN);
  c.hp[id] = maxHp;
  c.maxHp[id] = maxHp;
  c.attackCooldown[id] = 0;
  c.thirst[id] = 0;
  c.hunger[id] = 0;
  c.fatigue[id] = 0;
  c.skillMining[id] = 0;
  c.skillHauling[id] = 0;
  c.skillCarpentry[id] = 0;
  c.skillMasonry[id] = 0;
  c.skillBrewing[id] = 0;
  c.skillFarming[id] = 0;
  c.skillCooking[id] = 0;
  c.skillConstruction[id] = 0;
  c.skillCombat[id] = 0;
  return id;
}

function findLowestSupportingFloor(
  world: WorldState,
  x: number,
  y: number,
  startZ: number,
): TileIndex {
  let z = startZ;
  while (z > 0 && getTileShape(world.grid, x, y, z) === TileShape.OPEN_SPACE) {
    z--;
  }
  return coordsToIndex(world.grid, x, y, z);
}

/**
 * Spawns or merges a fungible stack item onto a tile. Returns the resulting ItemId.
 */
export function spawnOrMergeItemOnTile(
  world: WorldState,
  itemTypeId: ItemTypeId,
  materialId: MaterialId,
  count: number,
  x: number,
  y: number,
  z: number,
): ItemId {
  if (!Number.isInteger(count) || count <= 0) {
    throw new RangeError(`Item stack count must be a positive integer, got ${count}`);
  }
  const typeDef = getItemTypeDef(world.raws, itemTypeId);
  const tileIdx = findLowestSupportingFloor(world, x, y, z);
  const tileRegion = getTileRegion(world.regions, tileIdx);

  if (typeDef.stackable) {
    const existingItems = getItemsOnTile(world.placement, tileIdx);
    for (const existingId of existingItems) {
      if (getU8(world.items.columns.alive, existingId) === 0) continue;
      if (asItemTypeId(getU16(world.items.columns.itemTypeId, existingId)) !== itemTypeId) continue;
      if (asMaterialId(getU16(world.items.columns.materialId, existingId)) !== materialId) continue;
      if (isResourceReserved(world.reservations, ResourceKind.ITEM, existingId)) continue;
      const curCount = getU32(world.items.columns.count, existingId);
      if (curCount + count <= typeDef.maxStack) {
        world.items.columns.count[existingId] = curCount + count;
        return existingId;
      }
    }
  }

  const itemId = asItemId(world.items.nextId++);
  ensureItemCapacity(world, itemId + 1);
  const c = world.items.columns;
  c.alive[itemId] = 1;
  c.itemTypeId[itemId] = itemTypeId;
  c.materialId[itemId] = materialId;
  c.count[itemId] = Math.min(count, typeDef.maxStack);
  placeItemOnTile(world.placement, itemId, itemTypeId, tileIdx, NO_REGION, tileRegion, false);
  return itemId;
}

/**
 * Splits `takeCount` units off an ON_TILE unreserved stackable item.
 * Returns the original ItemId if taking the whole stack, or a new ItemId with `takeCount`.
 */
export function splitItemStack(world: WorldState, itemId: ItemId, takeCount: number): ItemId {
  const curCount = getU32(world.items.columns.count, itemId);
  if (takeCount >= curCount) return itemId;
  if (takeCount <= 0) {
    throw new RangeError(`splitItemStack takeCount must be positive, got ${takeCount}`);
  }
  const itemTypeId = asItemTypeId(getU16(world.items.columns.itemTypeId, itemId));
  const materialId = asMaterialId(getU16(world.items.columns.materialId, itemId));
  const tileIdx = asTileIndex(getItemLocationTarget(world.placement, itemId));
  const regionId = getTileRegion(world.regions, tileIdx);

  world.items.columns.count[itemId] = curCount - takeCount;

  const newItemId = asItemId(world.items.nextId++);
  ensureItemCapacity(world, newItemId + 1);
  const c = world.items.columns;
  c.alive[newItemId] = 1;
  c.itemTypeId[newItemId] = itemTypeId;
  c.materialId[newItemId] = materialId;
  c.count[newItemId] = takeCount;
  placeItemOnTile(world.placement, newItemId, itemTypeId, tileIdx, NO_REGION, regionId, false);
  return newItemId;
}

/**
 * Places an item onto `targetIdx`, merging into matching unreserved stacks if unreserved.
 * Returns the surviving ItemId (either `itemId` or the merged target stack).
 */
export function mergeOrPlaceItemOnTile(
  world: WorldState,
  itemId: ItemId,
  targetIdx: TileIndex,
  oldRegion: RegionId,
  isReserved: boolean,
): ItemId {
  const itemTypeId = asItemTypeId(getU16(world.items.columns.itemTypeId, itemId));
  const materialId = asMaterialId(getU16(world.items.columns.materialId, itemId));
  let count = getU32(world.items.columns.count, itemId);
  const typeDef = getItemTypeDef(world.raws, itemTypeId);
  const newRegion = getTileRegion(world.regions, targetIdx);

  if (!isReserved && typeDef.stackable) {
    for (const otherId of getItemsOnTile(world.placement, targetIdx)) {
      if (otherId === itemId) continue;
      if (getU8(world.items.columns.alive, otherId) === 0) continue;
      if (asItemTypeId(getU16(world.items.columns.itemTypeId, otherId)) !== itemTypeId) continue;
      if (asMaterialId(getU16(world.items.columns.materialId, otherId)) !== materialId) continue;
      if (isResourceReserved(world.reservations, ResourceKind.ITEM, otherId)) continue;
      const otherCount = getU32(world.items.columns.count, otherId);
      const space = typeDef.maxStack - otherCount;
      if (space <= 0) continue;
      if (count <= space) {
        world.items.columns.count[otherId] = otherCount + count;
        removeItemPlacement(world.placement, itemId, itemTypeId, oldRegion);
        world.items.columns.alive[itemId] = 0;
        world.items.columns.count[itemId] = 0;
        return otherId;
      }
      world.items.columns.count[otherId] = typeDef.maxStack;
      count -= space;
      world.items.columns.count[itemId] = count;
    }
  }

  placeItemOnTile(world.placement, itemId, itemTypeId, targetIdx, oldRegion, newRegion, isReserved);
  return itemId;
}

export function consumeItem(world: WorldState, itemId: ItemId, amount: number): void {
  if (getU8(world.items.columns.alive, itemId) === 0) return;
  const curCount = getU32(world.items.columns.count, itemId);
  const itemTypeId = asItemTypeId(getU16(world.items.columns.itemTypeId, itemId));
  if (amount >= curCount) {
    let regionId: RegionId = NO_REGION;
    if (getItemLocationKind(world.placement, itemId) === LocationKind.ON_TILE) {
      regionId = getTileRegion(
        world.regions,
        asTileIndex(getItemLocationTarget(world.placement, itemId)),
      );
    }
    removeItemPlacement(world.placement, itemId, itemTypeId, regionId);
    world.items.columns.alive[itemId] = 0;
    world.items.columns.count[itemId] = 0;
  } else {
    world.items.columns.count[itemId] = curCount - amount;
  }
}

function dropLooseItemsFromOpenSpace(world: WorldState, x: number, y: number, z: number): void {
  const fromIdx = coordsToIndex(world.grid, x, y, z);
  const items = [...getItemsOnTile(world.placement, fromIdx)];
  if (items.length === 0) return;

  const targetIdx = findLowestSupportingFloor(world, x, y, z);
  if (targetIdx === fromIdx) return;
  const oldRegion = getTileRegion(world.regions, fromIdx);

  for (const itemId of items) {
    if (getU8(world.items.columns.alive, itemId) === 0) continue;
    const reserved = isResourceReserved(world.reservations, ResourceKind.ITEM, itemId);
    mergeOrPlaceItemOnTile(world, itemId, targetIdx, oldRegion, reserved);
  }
}

function unitHasMiningTool(world: WorldState, unitId: UnitId): boolean {
  const equipped = getUnitEquippedItems(world.placement, unitId);
  for (const itemId of equipped) {
    if (getU8(world.items.columns.alive, itemId) === 0) continue;
    const typeId = asItemTypeId(getU16(world.items.columns.itemTypeId, itemId));
    if (getItemTypeDef(world.raws, typeId).isMiningTool) {
      return true;
    }
  }
  return false;
}

function canDesignateTile(
  world: WorldState,
  x: number,
  y: number,
  z: number,
  designation: Exclude<DesignationFlag, typeof DesignationFlag.NONE>,
): boolean {
  if (!inBounds(world.grid, x, y, z)) return false;
  const shape = getTileShape(world.grid, x, y, z);
  switch (designation) {
    case DesignationFlag.MINE:
      return shape === TileShape.SOLID_WALL;
    case DesignationFlag.CHANNEL:
      return z > 0 && (shape === TileShape.FLOOR || shape === TileShape.SOLID_WALL);
    case DesignationFlag.STAIR_UP:
    case DesignationFlag.STAIR_DOWN:
    case DesignationFlag.STAIR_UP_DOWN:
    case DesignationFlag.RAMP:
      return shape === TileShape.SOLID_WALL || shape === TileShape.FLOOR;
    case DesignationFlag.SMOOTH: {
      if (shape !== TileShape.FLOOR) return false;
      const flags = getTileFlagsAt(world.grid, coordsToIndex(world.grid, x, y, z));
      return (flags & TileFlag.SMOOTHED) === 0;
    }
    default:
      return assertNever(designation);
  }
}

function releaseJobAndReindexItems(world: WorldState, jobId: JobId): void {
  const released = releaseAllForJob(world.reservations, jobId);
  for (const ref of released) {
    if (ref.kind === ResourceKind.ITEM) {
      const itemId = asItemId(ref.id);
      if (itemId < world.items.nextId && getU8(world.items.columns.alive, itemId) === 1) {
        if (getItemLocationKind(world.placement, itemId) === LocationKind.ON_TILE) {
          const itemTypeId = asItemTypeId(getU16(world.items.columns.itemTypeId, itemId));
          const tileIdx = asTileIndex(getI32(world.placement.locationTarget, itemId));
          const regionId = getTileRegion(world.regions, tileIdx);
          addFreeItemToIndex(world.placement, itemId, itemTypeId, regionId);
        }
      }
    }
  }
}

function dropUnitHeldItems(world: WorldState, unitId: UnitId): void {
  const unitTile = asTileIndex(getU32(world.units.columns.tileIndex, unitId));
  const held = [...(world.placement.itemsHeldByUnit.get(unitId) ?? [])];
  for (const itemId of held) {
    if (getU8(world.items.columns.alive, itemId) === 0) continue;
    const reserved = isResourceReserved(world.reservations, ResourceKind.ITEM, itemId);
    mergeOrPlaceItemOnTile(world, itemId, unitTile, NO_REGION, reserved);
  }
}

function cancelJob(
  world: WorldState,
  jobId: JobId,
  reason: "DESIGNATION_CANCELLED" | "NO_PATH" | "INVALID_TARGET",
  events: SimEvent[],
): void {
  const jc = world.jobs.columns;
  const uc = world.units.columns;
  const unitId = asUnitId(getU32(jc.unitId, jobId));
  const targetTile = asTileIndex(getU32(jc.targetTile, jobId));
  const carriedItem = asItemId(getU32(jc.itemId, jobId));

  // If unit was carrying a job item, drop it on the unit's tile before releasing reservation.
  if (
    unitId !== NO_UNIT &&
    carriedItem !== NO_ITEM &&
    carriedItem < world.items.nextId &&
    getU8(world.items.columns.alive, carriedItem) === 1 &&
    getItemLocationKind(world.placement, carriedItem) === LocationKind.HELD_BY_UNIT
  ) {
    const unitTile = asTileIndex(getU32(uc.tileIndex, unitId));
    placeItemOnTile(
      world.placement,
      carriedItem,
      asItemTypeId(getU16(world.items.columns.itemTypeId, carriedItem)),
      unitTile,
      NO_REGION,
      getTileRegion(world.regions, unitTile),
      true,
    );
  }

  releaseJobAndReindexItems(world, jobId);
  jc.status[jobId] = JobStatus.CANCELLED;
  jc.step[jobId] = JobStep.NONE;
  jc.unitId[jobId] = NO_UNIT;
  jc.toolItemId[jobId] = NO_ITEM;
  jc.itemId[jobId] = NO_ITEM;

  if (unitId !== NO_UNIT && getU8(uc.alive, unitId) === 1) {
    if (asJobId(getU32(uc.activeJobId, unitId)) === jobId) {
      uc.activeJobId[unitId] = NO_JOB;
      uc.status[unitId] = UnitStatus.IDLE;
      world.units.paths.delete(unitId);
    }
  }

  events.push({
    kind: "JobCancelled",
    tick: world.tick,
    jobId,
    unitId,
    targetTile,
    reason,
  });
}

function killUnit(world: WorldState, unitId: UnitId, events: SimEvent[]): void {
  const uc = world.units.columns;
  if (getU8(uc.alive, unitId) === 0) return;

  const activeJob = asJobId(getU32(uc.activeJobId, unitId));
  if (activeJob !== NO_JOB) {
    cancelJob(world, activeJob, "INVALID_TARGET", events);
  }

  const unitTile = asTileIndex(getU32(uc.tileIndex, unitId));
  dropUnitHeldItems(world, unitId);
  const equipped = [...(world.placement.itemsEquippedByUnit.get(unitId) ?? [])];
  for (const itemId of equipped) {
    if (getU8(world.items.columns.alive, itemId) === 0) continue;
    mergeOrPlaceItemOnTile(world, itemId, unitTile, NO_REGION, false);
  }

  const faction = getU8(uc.faction, unitId) as UnitFaction;
  uc.alive[unitId] = 0;
  uc.status[unitId] = UnitStatus.DEAD;
  uc.activeJobId[unitId] = NO_JOB;
  uc.hp[unitId] = 0;
  world.units.paths.delete(unitId);

  events.push({
    kind: "UnitDied",
    tick: world.tick,
    unitId,
    faction,
  });
}

function getUnitSkillForLabor(world: WorldState, unitId: UnitId, laborBit: number): number {
  const uc = world.units.columns;
  switch (laborBit) {
    case LABOR_BIT_MINING:
      return getU8(uc.skillMining, unitId);
    case LABOR_BIT_HAULING:
      return getU8(uc.skillHauling, unitId);
    case LABOR_BIT_CARPENTRY:
      return getU8(uc.skillCarpentry, unitId);
    case LABOR_BIT_MASONRY:
      return getU8(uc.skillMasonry, unitId);
    case LABOR_BIT_BREWING:
      return getU8(uc.skillBrewing, unitId);
    case LABOR_BIT_FARMING:
      return getU8(uc.skillFarming, unitId);
    case LABOR_BIT_COOKING:
      return getU8(uc.skillCooking, unitId);
    case LABOR_BIT_CONSTRUCTION:
      return getU8(uc.skillConstruction, unitId);
    case LABOR_BIT_COMBAT:
      return getU8(uc.skillCombat, unitId);
    default:
      return 0;
  }
}

function incrementUnitSkill(world: WorldState, unitId: UnitId, laborBit: number): void {
  const uc = world.units.columns;
  const bump = (col: Uint8Array): void => {
    const v = getU8(col, unitId);
    if (v < 100) col[unitId] = v + 1;
  };
  switch (laborBit) {
    case LABOR_BIT_MINING:
      bump(uc.skillMining);
      break;
    case LABOR_BIT_HAULING:
      bump(uc.skillHauling);
      break;
    case LABOR_BIT_CARPENTRY:
      bump(uc.skillCarpentry);
      break;
    case LABOR_BIT_MASONRY:
      bump(uc.skillMasonry);
      break;
    case LABOR_BIT_BREWING:
      bump(uc.skillBrewing);
      break;
    case LABOR_BIT_FARMING:
      bump(uc.skillFarming);
      break;
    case LABOR_BIT_COOKING:
      bump(uc.skillCooking);
      break;
    case LABOR_BIT_CONSTRUCTION:
      bump(uc.skillConstruction);
      break;
    case LABOR_BIT_COMBAT:
      bump(uc.skillCombat);
      break;
    default:
      break;
  }
}

function canUnitTakeLabor(world: WorldState, unitId: UnitId, laborBit: number): number {
  const uc = world.units.columns;
  const assigned = (getU32(uc.laborMask, unitId) & laborBit) !== 0;
  if (getU8(uc.onlyAssignedLabors, unitId) === 1 && !assigned) {
    return -1;
  }
  const skill = getUnitSkillForLabor(world, unitId, laborBit);
  return (assigned ? 1000 : 0) + skill * 10;
}

function applySkillSpeedup(baseTicks: number, skill: number): number {
  const reduction = Math.floor((baseTicks * Math.min(skill, 60)) / 100);
  return Math.max(1, baseTicks - reduction);
}

function manhattan3D(grid: VoxelGrid, a: TileIndex, b: TileIndex): number {
  return (
    Math.abs(indexToX(grid, a) - indexToX(grid, b)) +
    Math.abs(indexToY(grid, a) - indexToY(grid, b)) +
    Math.abs(indexToZ(grid, a) - indexToZ(grid, b)) * 2
  );
}

function spawnRaidOnEdge(
  world: WorldState,
  count: number,
  edge: "NORTH" | "SOUTH" | "EAST" | "WEST",
  targetZ?: number,
): void {
  const { width, height, depth } = world.grid;
  const candidates: { x: number; y: number; z: number }[] = [];
  const zMin = targetZ !== undefined ? Math.max(0, Math.min(depth - 1, targetZ)) : depth - 1;
  const zMax = targetZ !== undefined ? zMin : 0;
  const stepZ = zMin >= zMax ? -1 : 1;

  for (let z = zMin; stepZ < 0 ? z >= zMax : z <= zMax; z += stepZ) {
    if (edge === "NORTH" || edge === "SOUTH") {
      const y = edge === "NORTH" ? 0 : height - 1;
      for (let x = 0; x < width; x++) {
        if (isTileWalkable(world.grid, x, y, z)) candidates.push({ x, y, z });
      }
    } else {
      const x = edge === "WEST" ? 0 : width - 1;
      for (let y = 0; y < height; y++) {
        if (isTileWalkable(world.grid, x, y, z)) candidates.push({ x, y, z });
      }
    }
    if (candidates.length > 0 && targetZ === undefined) break;
  }

  if (candidates.length === 0) return;
  for (let i = 0; i < count; i++) {
    const idx = nextInt(world.prng, candidates.length);
    const pos = candidates[idx];
    if (pos !== undefined) {
      spawnUnit(world, world.raiderCreatureTypeId, pos.x, pos.y, pos.z, LABOR_BIT_COMBAT, {
        faction: UnitFaction.HOSTILE,
      });
    }
  }
}

function applyCommand(world: WorldState, cmd: SimCommand, events: SimEvent[]): void {
  switch (cmd.kind) {
    case "DesignateBox": {
      const minX = Math.max(0, Math.min(cmd.x0, cmd.x1));
      const maxX = Math.min(world.grid.width - 1, Math.max(cmd.x0, cmd.x1));
      const minY = Math.max(0, Math.min(cmd.y0, cmd.y1));
      const maxY = Math.min(world.grid.height - 1, Math.max(cmd.y0, cmd.y1));
      const minZ = Math.max(0, Math.min(cmd.z0, cmd.z1));
      const maxZ = Math.min(world.grid.depth - 1, Math.max(cmd.z0, cmd.z1));

      for (let z = minZ; z <= maxZ; z++) {
        for (let y = minY; y <= maxY; y++) {
          for (let x = minX; x <= maxX; x++) {
            if (!canDesignateTile(world, x, y, z, cmd.designation)) continue;
            const tileIdx = coordsToIndex(world.grid, x, y, z);
            setTileDesignationAt(world.grid, tileIdx, cmd.designation);
            world.designatedTiles.add(tileIdx);
          }
        }
      }
      break;
    }

    case "CancelDesignation": {
      const minX = Math.max(0, Math.min(cmd.x0, cmd.x1));
      const maxX = Math.min(world.grid.width - 1, Math.max(cmd.x0, cmd.x1));
      const minY = Math.max(0, Math.min(cmd.y0, cmd.y1));
      const maxY = Math.min(world.grid.height - 1, Math.max(cmd.y0, cmd.y1));
      const minZ = Math.max(0, Math.min(cmd.z0, cmd.z1));
      const maxZ = Math.min(world.grid.depth - 1, Math.max(cmd.z0, cmd.z1));

      for (let z = minZ; z <= maxZ; z++) {
        for (let y = minY; y <= maxY; y++) {
          for (let x = minX; x <= maxX; x++) {
            const tileIdx = coordsToIndex(world.grid, x, y, z);
            setTileDesignationAt(world.grid, tileIdx, DesignationFlag.NONE);
            world.designatedTiles.delete(tileIdx);
            const jobId = getReservingJob(world.reservations, ResourceKind.TILE, tileIdx);
            if (jobId !== NO_JOB) {
              cancelJob(world, jobId, "DESIGNATION_CANCELLED", events);
            }
          }
        }
      }
      break;
    }

    case "SpawnDebugEntity": {
      if (!inBounds(world.grid, cmd.x, cmd.y, cmd.z)) return;
      if (cmd.entityKind === "DWARF") {
        if (!isTileWalkable(world.grid, cmd.x, cmd.y, cmd.z)) return;
        spawnUnit(world, world.dwarfCreatureTypeId, cmd.x, cmd.y, cmd.z, cmd.laborMask, {
          ...(cmd.onlyAssignedLabors !== undefined
            ? { onlyAssignedLabors: cmd.onlyAssignedLabors }
            : {}),
        });
      } else if (cmd.entityKind === "RAIDER") {
        if (!isTileWalkable(world.grid, cmd.x, cmd.y, cmd.z)) return;
        spawnUnit(world, world.raiderCreatureTypeId, cmd.x, cmd.y, cmd.z, LABOR_BIT_COMBAT, {
          faction: UnitFaction.HOSTILE,
        });
      } else {
        const defaultMat: Record<Exclude<DebugEntityKind, "DWARF" | "RAIDER">, string> = {
          PICK: "IRON",
          BOULDER: "GRANITE",
          LOG: "OAK_WOOD",
          PLANT: "PLUMP_HELMET",
          SEED: "PLUMP_HELMET",
          DRINK: "DWARVEN_WINE",
          MEAL: "MUSHROOM_STEW",
          BED: "OAK_WOOD",
          TABLE: "OAK_WOOD",
          CHAIR: "OAK_WOOD",
          DOOR: "OAK_WOOD",
        };
        const mat = requireMaterialId(world.raws, cmd.materialCode ?? defaultMat[cmd.entityKind]);
        const itemType = requireItemTypeId(world.raws, cmd.entityKind);
        const typeDef = getItemTypeDef(world.raws, itemType);
        spawnOrMergeItemOnTile(
          world,
          itemType,
          mat,
          typeDef.stackable ? (cmd.count ?? 1) : 1,
          cmd.x,
          cmd.y,
          cmd.z,
        );
      }
      break;
    }

    case "CreateStockpile": {
      createStockpile(
        world.stockpiles,
        world.grid,
        world.raws,
        cmd.x0,
        cmd.y0,
        cmd.z0,
        cmd.x1,
        cmd.y1,
        cmd.z1,
        cmd.presetCode,
        cmd.maxStacksPerTile ?? 1,
      );
      break;
    }

    case "ResizeStockpile": {
      if (cmd.mode === "ADD") {
        addBoxToStockpile(
          world.stockpiles,
          world.grid,
          cmd.stockpileId,
          cmd.x0,
          cmd.y0,
          cmd.z0,
          cmd.x1,
          cmd.y1,
          cmd.z1,
        );
      } else {
        removeBoxFromStockpile(
          world.stockpiles,
          world.grid,
          cmd.stockpileId,
          cmd.x0,
          cmd.y0,
          cmd.z0,
          cmd.x1,
          cmd.y1,
          cmd.z1,
        );
      }
      break;
    }

    case "SetStockpileFilter": {
      if (isStockpileAlive(world.stockpiles, cmd.stockpileId)) {
        world.stockpiles.filtersByStockpile.set(
          cmd.stockpileId,
          buildStockpileFilterPreset(world.raws, cmd.presetCode, cmd.customItemCodes),
        );
      }
      break;
    }

    case "CopyStockpileSettings": {
      copyStockpileSettings(world.stockpiles, cmd.sourceId, cmd.targetId);
      break;
    }

    case "DeleteStockpile": {
      deleteStockpile(world.stockpiles, cmd.stockpileId);
      break;
    }

    case "CreateZone": {
      const zoneId = createZone(world.zones, cmd.role, cmd.ownerUnitId ?? NO_UNIT);
      addBoxToZone(world.zones, world.grid, zoneId, cmd.x0, cmd.y0, cmd.z0, cmd.x1, cmd.y1, cmd.z1);
      break;
    }

    case "ResizeZone": {
      if (cmd.mode === "ADD") {
        addBoxToZone(
          world.zones,
          world.grid,
          cmd.zoneId,
          cmd.x0,
          cmd.y0,
          cmd.z0,
          cmd.x1,
          cmd.y1,
          cmd.z1,
        );
      } else {
        removeBoxFromZone(
          world.zones,
          world.grid,
          cmd.zoneId,
          cmd.x0,
          cmd.y0,
          cmd.z0,
          cmd.x1,
          cmd.y1,
          cmd.z1,
        );
      }
      break;
    }

    case "FloodFillZone": {
      const tiles = floodFillRoom(
        world.grid,
        (tileIdx) => isDoorBuildingTile(world.buildings, world.raws, tileIdx),
        cmd.x,
        cmd.y,
        cmd.z,
        cmd.maxTiles ?? 256,
      );
      if (tiles.length > 0) {
        const zoneId = createZone(world.zones, cmd.role, cmd.ownerUnitId ?? NO_UNIT);
        addTilesToZone(world.zones, zoneId, tiles);
      }
      break;
    }

    case "AssignZoneOwner": {
      if (isZoneAlive(world.zones, cmd.zoneId)) {
        world.zones.columns.ownerUnitId[cmd.zoneId] = cmd.ownerUnitId;
      }
      break;
    }

    case "DeleteZone": {
      deleteZone(world.zones, cmd.zoneId);
      break;
    }

    case "PlaceBuilding": {
      const wsId = world.raws.workshopTypeIdByCode[cmd.workshopCode];
      if (wsId === undefined) return;
      const wsDef = getWorkshopTypeDef(world.raws, wsId);
      const width =
        wsDef.kind === "FARM_PLOT" ? Math.max(1, cmd.width ?? wsDef.width) : wsDef.width;
      const height =
        wsDef.kind === "FARM_PLOT" ? Math.max(1, cmd.height ?? wsDef.height) : wsDef.height;
      const reqSmooth = cmd.requiresSmoothedFloor ?? wsDef.requiresSmoothedFloor;
      createBuildingRecord(
        world.buildings,
        world.grid,
        wsId,
        cmd.x,
        cmd.y,
        cmd.z,
        width,
        height,
        wsDef.buildTicks,
        reqSmooth,
      );
      break;
    }

    case "CancelBuilding": {
      const jobId = getReservingJob(world.reservations, ResourceKind.BUILDING, cmd.buildingId);
      if (jobId !== NO_JOB) {
        cancelJob(world, jobId, "INVALID_TARGET", events);
      }
      removeBuildingRecord(world.buildings, world.grid, cmd.buildingId);
      break;
    }

    case "ToggleBuildingSuspend": {
      if (isBuildingAlive(world.buildings, cmd.buildingId)) {
        world.buildings.columns.userSuspended[cmd.buildingId] = cmd.suspended ? 1 : 0;
        const curStatus = getU8(world.buildings.columns.status, cmd.buildingId) as BuildingStatus;
        if (cmd.suspended && curStatus === BuildingStatus.PLANNED_READY) {
          world.buildings.columns.status[cmd.buildingId] = BuildingStatus.PLANNED_SUSPENDED;
          events.push({
            kind: "BuildingPlanStatusChanged",
            tick: world.tick,
            buildingId: cmd.buildingId,
            status: BuildingStatus.PLANNED_SUSPENDED,
          });
        }
      }
      break;
    }

    case "QueueWorkshopReaction": {
      if (!isBuildingAlive(world.buildings, cmd.buildingId)) return;
      const reactionId = world.raws.reactionIdByCode[cmd.reactionCode];
      if (reactionId === undefined) return;
      const wsTypeId = asWorkshopTypeId(
        getU16(world.buildings.columns.workshopTypeId, cmd.buildingId),
      );
      const rDef = getReactionDef(world.raws, reactionId);
      if (rDef.workshopTypeId !== wsTypeId) return;
      enqueueBuildingReaction(world.buildings, cmd.buildingId, {
        reactionId,
        repeat: cmd.repeat ?? false,
        workOrderId: NO_WORK_ORDER,
      });
      break;
    }

    case "AddWorkOrder": {
      const reactionId = world.raws.reactionIdByCode[cmd.reactionCode];
      if (reactionId === undefined) return;
      const conds = [];
      for (const c of cmd.conditions) {
        const itemTypeId = world.raws.itemTypeIdByCode[c.itemCode];
        if (itemTypeId === undefined) return;
        conds.push({ itemTypeId, op: c.op, threshold: c.threshold });
      }
      addWorkOrder(world.workOrders, reactionId, cmd.batchSize, conds);
      break;
    }

    case "RemoveWorkOrder": {
      removeWorkOrder(world.workOrders, cmd.workOrderId);
      break;
    }

    case "ToggleWorkOrder": {
      setWorkOrderEnabled(world.workOrders, cmd.workOrderId, cmd.enabled);
      break;
    }

    case "SetUnitLabor": {
      const uc = world.units.columns;
      for (const upd of cmd.updates) {
        if (upd.unitId <= NO_UNIT || upd.unitId >= world.units.nextId) continue;
        if (getU8(uc.alive, upd.unitId) === 0) continue;
        uc.laborMask[upd.unitId] = upd.laborMask >>> 0;
        if (upd.onlyAssignedLabors !== undefined) {
          uc.onlyAssignedLabors[upd.unitId] = upd.onlyAssignedLabors ? 1 : 0;
        }
      }
      break;
    }

    case "SpawnRaid": {
      spawnRaidOnEdge(world, Math.max(1, cmd.count | 0), cmd.edge ?? "NORTH", cmd.z);
      break;
    }

    default:
      assertNever(cmd);
  }
}

function evaluateBuildingPlans(world: WorldState, events: SimEvent[]): void {
  const bc = world.buildings.columns;
  for (let rawId = 1; rawId < world.buildings.nextId; rawId++) {
    const bId = asBuildingId(rawId);
    if (getU8(bc.alive, bId) === 0) continue;
    const status = getU8(bc.status, bId) as BuildingStatus;
    if (status !== BuildingStatus.PLANNED_SUSPENDED && status !== BuildingStatus.PLANNED_READY) {
      continue;
    }
    if (getU8(bc.userSuspended, bId) === 1) {
      if (status !== BuildingStatus.PLANNED_SUSPENDED) {
        bc.status[bId] = BuildingStatus.PLANNED_SUSPENDED;
        events.push({
          kind: "BuildingPlanStatusChanged",
          tick: world.tick,
          buildingId: bId,
          status: BuildingStatus.PLANNED_SUSPENDED,
        });
      }
      continue;
    }

    const wsTypeId = asWorkshopTypeId(getU16(bc.workshopTypeId, bId));
    const wsDef = getWorkshopTypeDef(world.raws, wsTypeId);
    const ox = getU16(bc.originX, bId);
    const oy = getU16(bc.originY, bId);
    const oz = getU16(bc.originZ, bId);
    const w = getU8(bc.width, bId);
    const h = getU8(bc.height, bId);
    const reqSmooth = getU8(bc.requiresSmoothedFloor, bId) === 1;

    let tilesOk = true;
    for (let dy = 0; dy < h && tilesOk; dy++) {
      for (let dx = 0; dx < w && tilesOk; dx++) {
        const x = ox + dx;
        const y = oy + dy;
        if (!inBounds(world.grid, x, y, oz) || !isTileWalkable(world.grid, x, y, oz)) {
          tilesOk = false;
          break;
        }
        const idx = coordsToIndex(world.grid, x, y, oz);
        if (reqSmooth && (getTileFlagsAt(world.grid, idx) & TileFlag.SMOOTHED) === 0) {
          tilesOk = false;
          break;
        }
        if (wsDef.requiresSoilOrMud) {
          const mat = getTileMaterialAt(world.grid, idx);
          const matDef = getMaterialDef(world.raws, mat);
          const spatter = getTileSpatterAt(world.grid, idx);
          if (matDef.materialClass !== "SOIL" && spatter !== SpatterFlag.MUD) {
            tilesOk = false;
            break;
          }
        }
      }
    }

    let matsOk = true;
    if (tilesOk && wsDef.buildItemCount > 0) {
      const center = getBuildingCenterTile(world.buildings, world.grid, bId);
      const regionId = getTileRegion(world.regions, center);
      if (regionId === NO_REGION) {
        matsOk = false;
      } else {
        matsOk = false;
        for (const itemTypeId of wsDef.buildItemTypeIds) {
          const freeIds = getFreeItemsInRegion(world.placement, itemTypeId, regionId);
          let avail = 0;
          for (const id of freeIds) {
            avail += getU32(world.items.columns.count, id);
            if (avail >= wsDef.buildItemCount) {
              matsOk = true;
              break;
            }
          }
          if (matsOk) break;
        }
      }
    }

    const nextStatus =
      tilesOk && matsOk ? BuildingStatus.PLANNED_READY : BuildingStatus.PLANNED_SUSPENDED;
    if (nextStatus !== status) {
      bc.status[bId] = nextStatus;
      events.push({
        kind: "BuildingPlanStatusChanged",
        tick: world.tick,
        buildingId: bId,
        status: nextStatus,
      });
    }
  }
}

function stepFarmCropGrowth(world: WorldState): void {
  const bc = world.buildings.columns;
  for (let rawId = 1; rawId < world.buildings.nextId; rawId++) {
    const bId = asBuildingId(rawId);
    if (getU8(bc.alive, bId) === 0) continue;
    if (getU8(bc.status, bId) !== BuildingStatus.COMPLETE) continue;
    const rem = getI32(bc.cropTicksRemaining, bId);
    if (rem > 0) {
      const next = rem - 1;
      bc.cropTicksRemaining[bId] = next;
      if (next === 0) {
        bc.cropReady[bId] = 1;
      }
    }
  }
}

function evaluateWorkOrders(world: WorldState): void {
  if (world.workOrders.entries.size === 0) return;

  // One linear pass to count total alive unreserved items by ItemTypeId.
  const stockCounts = new Map<ItemTypeId, number>();
  for (let rawId = 1; rawId < world.items.nextId; rawId++) {
    const itemId = asItemId(rawId);
    if (getU8(world.items.columns.alive, itemId) === 0) continue;
    if (isResourceReserved(world.reservations, ResourceKind.ITEM, itemId)) continue;
    const typeId = asItemTypeId(getU16(world.items.columns.itemTypeId, itemId));
    const count = getU32(world.items.columns.count, itemId);
    stockCounts.set(typeId, (stockCounts.get(typeId) ?? 0) + count);
  }

  // Group complete workshops by workshopTypeId.
  const workshopsByType = new Map<WorkshopTypeId, BuildingId[]>();
  const bc = world.buildings.columns;
  for (let rawId = 1; rawId < world.buildings.nextId; rawId++) {
    const bId = asBuildingId(rawId);
    if (getU8(bc.alive, bId) === 0) continue;
    if (getU8(bc.status, bId) !== BuildingStatus.COMPLETE) continue;
    const wsId = asWorkshopTypeId(getU16(bc.workshopTypeId, bId));
    let list = workshopsByType.get(wsId);
    if (list === undefined) {
      list = [];
      workshopsByType.set(wsId, list);
    }
    list.push(bId);
  }

  const orderIds = [...world.workOrders.entries.keys()].sort((a, b) => a - b);
  for (const orderId of orderIds) {
    const entry = world.workOrders.entries.get(orderId);
    if (entry === undefined || !entry.alive || !entry.enabled) continue;
    if (!checkWorkOrderConditions(entry, stockCounts)) continue;

    const rDef = getReactionDef(world.raws, entry.reactionId);
    const matchingWs = workshopsByType.get(rDef.workshopTypeId);
    if (matchingWs === undefined || matchingWs.length === 0) continue;

    const existing = countQueuedTasksForWorkOrder(world.buildings, entry.id);
    const toQueue = entry.batchSize - existing;
    for (let i = 0; i < toQueue; i++) {
      const targetWs = matchingWs[i % matchingWs.length];
      if (targetWs !== undefined) {
        enqueueBuildingReaction(world.buildings, targetWs, {
          reactionId: entry.reactionId,
          repeat: false,
          workOrderId: entry.id,
        });
      }
    }
  }
}

function chooseReachableWorkTile(
  world: WorldState,
  fromTile: TileIndex,
  targetTile: TileIndex,
): { readonly workTile: TileIndex; readonly path: TileIndex[] } | null {
  const fromRegion = getTileRegion(world.regions, fromTile);
  if (fromRegion === NO_REGION) return null;

  const candidates = findMiningWorkTiles(world.grid, targetTile);
  const reachable: { tile: TileIndex; dist: number }[] = [];
  for (const wt of candidates) {
    if (getTileRegion(world.regions, wt) === fromRegion) {
      reachable.push({ tile: wt, dist: manhattan3D(world.grid, fromTile, wt) });
    }
  }
  reachable.sort((a, b) => a.dist - b.dist || a.tile - b.tile);
  const limit = Math.min(3, reachable.length);
  let best: { readonly workTile: TileIndex; readonly path: TileIndex[] } | null = null;
  for (let i = 0; i < limit; i++) {
    const cand = reachable[i];
    if (cand === undefined) continue;
    const path = findPath3D(world.grid, world.regions, fromTile, cand.tile, world.pathScratch);
    if (path === null) continue;
    if (best === null || path.length < best.path.length) {
      best = { workTile: cand.tile, path };
    }
  }
  return best;
}

function allocateJob(world: WorldState): JobId {
  const jobId = asJobId(world.jobs.nextId++);
  ensureJobCapacity(world, jobId + 1);
  const jc = world.jobs.columns;
  jc.status[jobId] = JobStatus.ACTIVE;
  jc.step[jobId] = JobStep.NONE;
  jc.unitId[jobId] = NO_UNIT;
  jc.targetTile[jobId] = 0;
  jc.workTile[jobId] = 0;
  jc.toolItemId[jobId] = NO_ITEM;
  jc.designation[jobId] = DesignationFlag.NONE;
  jc.ticksRemaining[jobId] = 1;
  jc.kind[jobId] = JobKind.NONE;
  jc.buildingId[jobId] = NO_BUILDING;
  jc.reactionId[jobId] = NO_REACTION;
  jc.itemId[jobId] = NO_ITEM;
  jc.itemCount[jobId] = 0;
  jc.destTile[jobId] = 0;
  jc.laborBit[jobId] = 0;
  jc.workOrderId[jobId] = NO_WORK_ORDER;
  return jobId;
}

function findClosestFreeItemOfTypeInRegion(
  world: WorldState,
  itemTypeId: ItemTypeId,
  regionId: RegionId,
  fromTile: TileIndex,
  minCount = 1,
): ItemId {
  const bucket = world.placement.freeItemsByTypeAndRegion.get(itemTypeId)?.get(regionId);
  if (bucket === undefined || bucket.size === 0) return NO_ITEM;
  let bestId: ItemId = NO_ITEM;
  let bestDist = 0x7fffffff;
  for (const itemId of bucket) {
    if (getU8(world.items.columns.alive, itemId) === 0) continue;
    if (getU32(world.items.columns.count, itemId) < minCount) continue;
    const itemTile = asTileIndex(getItemLocationTarget(world.placement, itemId));
    const d = manhattan3D(world.grid, fromTile, itemTile);
    if (d < bestDist || (d === bestDist && itemId < bestId)) {
      bestDist = d;
      bestId = itemId;
    }
  }
  return bestId;
}

function findStockpileDestinationForItem(
  world: WorldState,
  itemId: ItemId,
  regionId: RegionId,
  fromTile: TileIndex,
): TileIndex | null {
  const itemTypeId = asItemTypeId(getU16(world.items.columns.itemTypeId, itemId));
  const matId = asMaterialId(getU16(world.items.columns.materialId, itemId));
  const matClass = getMaterialDef(world.raws, matId).materialClass;
  const typeDef = getItemTypeDef(world.raws, itemTypeId);
  const itemTile = asTileIndex(getItemLocationTarget(world.placement, itemId));

  // If item is already resting in a matching stockpile, no haul needed.
  const curSp = getStockpileAtTile(world.stockpiles, itemTile);
  if (
    curSp !== NO_STOCKPILE &&
    itemMatchesStockpile(world.stockpiles, curSp, itemTypeId, matClass)
  ) {
    return null;
  }

  let bestMergeTile: TileIndex | null = null;
  let bestMergeDist = 0x7fffffff;
  let bestEmptyTile: TileIndex | null = null;
  let bestEmptyDist = 0x7fffffff;

  for (const [spId, tiles] of world.stockpiles.tilesByStockpile) {
    if (!itemMatchesStockpile(world.stockpiles, spId, itemTypeId, matClass)) continue;
    const maxStacks = getU8(world.stockpiles.columns.maxStacksPerTile, spId);
    for (const tileIdx of tiles) {
      if (getTileRegion(world.regions, tileIdx) !== regionId) continue;
      if (isResourceReserved(world.reservations, ResourceKind.TILE, tileIdx)) continue;
      const existing = getItemsOnTile(world.placement, tileIdx);
      if (typeDef.stackable && existing.length > 0) {
        let canMerge = false;
        for (const oid of existing) {
          if (getU8(world.items.columns.alive, oid) === 0) continue;
          if (isResourceReserved(world.reservations, ResourceKind.ITEM, oid)) continue;
          if (
            asItemTypeId(getU16(world.items.columns.itemTypeId, oid)) === itemTypeId &&
            asMaterialId(getU16(world.items.columns.materialId, oid)) === matId &&
            getU32(world.items.columns.count, oid) < typeDef.maxStack
          ) {
            canMerge = true;
            break;
          }
        }
        if (canMerge) {
          const d = manhattan3D(world.grid, fromTile, tileIdx);
          if (
            d < bestMergeDist ||
            (d === bestMergeDist && (bestMergeTile === null || tileIdx < bestMergeTile))
          ) {
            bestMergeDist = d;
            bestMergeTile = tileIdx;
          }
          continue;
        }
      }
      if (existing.length < maxStacks) {
        const d = manhattan3D(world.grid, fromTile, tileIdx);
        if (
          d < bestEmptyDist ||
          (d === bestEmptyDist && (bestEmptyTile === null || tileIdx < bestEmptyTile))
        ) {
          bestEmptyDist = d;
          bestEmptyTile = tileIdx;
        }
      }
    }
  }

  return bestMergeTile ?? bestEmptyTile;
}

function tryAssignNeedJob(
  world: WorldState,
  unitId: UnitId,
  unitTile: TileIndex,
  unitRegion: RegionId,
): boolean {
  const uc = world.units.columns;
  const thirst = getU16(uc.thirst, unitId);
  const hunger = getU16(uc.hunger, unitId);
  const fatigue = getU16(uc.fatigue, unitId);

  if (thirst >= THIRST_THRESHOLD) {
    const drinkId = findClosestFreeItemOfTypeInRegion(
      world,
      world.drinkItemTypeId,
      unitRegion,
      unitTile,
    );
    if (drinkId !== NO_ITEM) {
      const targetTile = asTileIndex(getItemLocationTarget(world.placement, drinkId));
      const path = findPath3D(world.grid, world.regions, unitTile, targetTile, world.pathScratch);
      if (path !== null) {
        const jobId = allocateJob(world);
        if (reserveResource(world.reservations, jobId, ResourceKind.ITEM, drinkId)) {
          removeFreeItemFromIndex(world.placement, drinkId, world.drinkItemTypeId, unitRegion);
          const jc = world.jobs.columns;
          jc.kind[jobId] = JobKind.DRINK;
          jc.step[jobId] = JobStep.MOVE_TO_WORK;
          jc.unitId[jobId] = unitId;
          jc.itemId[jobId] = drinkId;
          jc.itemCount[jobId] = 1;
          jc.targetTile[jobId] = targetTile;
          jc.workTile[jobId] = targetTile;
          jc.ticksRemaining[jobId] = 4;
          uc.status[unitId] = UnitStatus.WORKING;
          uc.activeJobId[unitId] = jobId;
          world.units.paths.set(unitId, path);
          return true;
        }
        world.jobs.columns.status[jobId] = JobStatus.CANCELLED;
      }
    }
  }

  if (hunger >= HUNGER_THRESHOLD) {
    const foodTypes: ItemTypeId[] = [world.mealItemTypeId, world.plantItemTypeId];
    for (const ft of foodTypes) {
      const foodId = findClosestFreeItemOfTypeInRegion(world, ft, unitRegion, unitTile);
      if (foodId === NO_ITEM) continue;
      const targetTile = asTileIndex(getItemLocationTarget(world.placement, foodId));
      const path = findPath3D(world.grid, world.regions, unitTile, targetTile, world.pathScratch);
      if (path === null) continue;
      const jobId = allocateJob(world);
      if (!reserveResource(world.reservations, jobId, ResourceKind.ITEM, foodId)) {
        world.jobs.columns.status[jobId] = JobStatus.CANCELLED;
        continue;
      }
      removeFreeItemFromIndex(world.placement, foodId, ft, unitRegion);
      const jc = world.jobs.columns;
      jc.kind[jobId] = JobKind.EAT;
      jc.step[jobId] = JobStep.MOVE_TO_WORK;
      jc.unitId[jobId] = unitId;
      jc.itemId[jobId] = foodId;
      jc.itemCount[jobId] = 1;
      jc.targetTile[jobId] = targetTile;
      jc.workTile[jobId] = targetTile;
      jc.ticksRemaining[jobId] = 5;
      uc.status[unitId] = UnitStatus.WORKING;
      uc.activeJobId[unitId] = jobId;
      world.units.paths.set(unitId, path);
      return true;
    }
  }

  if (fatigue >= FATIGUE_THRESHOLD) {
    // Prefer a completed bed or bedroom zone tile; otherwise sleep on current tile.
    let sleepTile: TileIndex = unitTile;
    let bestDist = 0x7fffffff;
    for (const [zId, tiles] of world.zones.tilesByZone) {
      if (!isZoneAlive(world.zones, zId)) continue;
      if (getU8(world.zones.columns.role, zId) !== ZoneRole.BEDROOM) continue;
      for (const t of tiles) {
        if (getTileRegion(world.regions, t) !== unitRegion) continue;
        const d = manhattan3D(world.grid, unitTile, t);
        if (d < bestDist) {
          bestDist = d;
          sleepTile = t;
        }
      }
    }
    const path = findPath3D(world.grid, world.regions, unitTile, sleepTile, world.pathScratch);
    if (path !== null) {
      const jobId = allocateJob(world);
      const jc = world.jobs.columns;
      jc.kind[jobId] = JobKind.SLEEP;
      jc.step[jobId] = path.length === 0 ? JobStep.WORK : JobStep.MOVE_TO_WORK;
      jc.unitId[jobId] = unitId;
      jc.targetTile[jobId] = sleepTile;
      jc.workTile[jobId] = sleepTile;
      jc.ticksRemaining[jobId] = 12;
      uc.status[unitId] = UnitStatus.WORKING;
      uc.activeJobId[unitId] = jobId;
      world.units.paths.set(unitId, path);
      return true;
    }
  }

  return false;
}

function tryAssignCombatForUnit(
  world: WorldState,
  unitId: UnitId,
  unitTile: TileIndex,
  unitRegion: RegionId,
  hostiles: readonly UnitId[],
): boolean {
  if (hostiles.length === 0) return false;
  const score = canUnitTakeLabor(world, unitId, LABOR_BIT_COMBAT);
  if (score < 0) return false;

  let targetHostile: UnitId = NO_UNIT;
  let bestDist = 0x7fffffff;
  for (const hId of hostiles) {
    const hTile = asTileIndex(getU32(world.units.columns.tileIndex, hId));
    if (getTileRegion(world.regions, hTile) !== unitRegion) continue;
    const d = manhattan3D(world.grid, unitTile, hTile);
    if (d < bestDist) {
      bestDist = d;
      targetHostile = hId;
    }
  }
  if (targetHostile === NO_UNIT) return false;
  // Citizens engage if assigned combat labor or hostile is within 8 tiles.
  if (score < 1000 && bestDist > 8) return false;

  const hTile = asTileIndex(getU32(world.units.columns.tileIndex, targetHostile));
  const path = findPath3D(world.grid, world.regions, unitTile, hTile, world.pathScratch);
  if (path === null) return false;
  const jobId = allocateJob(world);
  const jc = world.jobs.columns;
  jc.kind[jobId] = JobKind.ATTACK;
  jc.step[jobId] = JobStep.WORK;
  jc.unitId[jobId] = unitId;
  jc.targetTile[jobId] = hTile;
  jc.destTile[jobId] = targetHostile;
  jc.laborBit[jobId] = LABOR_BIT_COMBAT;
  world.units.columns.status[unitId] = UnitStatus.WORKING;
  world.units.columns.activeJobId[unitId] = jobId;
  world.units.paths.set(unitId, path);
  return true;
}

function assignJobs(world: WorldState): void {
  const uc = world.units.columns;
  const citizens: UnitId[] = [];
  const hostiles: UnitId[] = [];
  const idleCitizens: UnitId[] = [];

  for (let rawId = 1; rawId < world.units.nextId; rawId++) {
    const uId = asUnitId(rawId);
    if (getU8(uc.alive, uId) === 0) continue;
    if (getU8(uc.faction, uId) === UnitFaction.HOSTILE) {
      hostiles.push(uId);
    } else {
      citizens.push(uId);
      if (getU8(uc.status, uId) === UnitStatus.IDLE) {
        idleCitizens.push(uId);
      }
    }
  }

  // Hostile raiders pursue nearest reachable citizen.
  for (const hId of hostiles) {
    if (getU8(uc.status, hId) !== UnitStatus.IDLE) continue;
    const hTile = asTileIndex(getU32(uc.tileIndex, hId));
    const hRegion = getTileRegion(world.regions, hTile);
    if (hRegion === NO_REGION) continue;
    let bestTarget: UnitId = NO_UNIT;
    let bestDist = 0x7fffffff;
    for (const cId of citizens) {
      const cTile = asTileIndex(getU32(uc.tileIndex, cId));
      if (getTileRegion(world.regions, cTile) !== hRegion) continue;
      const d = manhattan3D(world.grid, hTile, cTile);
      if (d < bestDist) {
        bestDist = d;
        bestTarget = cId;
      }
    }
    if (bestTarget === NO_UNIT) continue;
    const cTile = asTileIndex(getU32(uc.tileIndex, bestTarget));
    const path = findPath3D(world.grid, world.regions, hTile, cTile, world.pathScratch);
    if (path === null) continue;
    const jobId = allocateJob(world);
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
  }

  if (idleCitizens.length === 0) return;

  // Build per-tick candidate lists once (O(N), not O(Units * N)).
  const miningTargets: TileIndex[] = [];
  const smoothTargets: TileIndex[] = [];
  if (world.designatedTiles.size > 0) {
    for (const tileIdx of world.designatedTiles) {
      if (isResourceReserved(world.reservations, ResourceKind.TILE, tileIdx)) continue;
      const desig = getTileDesignationAt(world.grid, tileIdx);
      if (desig === DesignationFlag.NONE) {
        world.designatedTiles.delete(tileIdx);
        continue;
      }
      if (desig === DesignationFlag.SMOOTH) {
        smoothTargets.push(tileIdx);
      } else {
        miningTargets.push(tileIdx);
      }
    }
  }
  miningTargets.sort((a, b) => a - b);
  smoothTargets.sort((a, b) => a - b);

  const readyBuildings: BuildingId[] = [];
  const harvestFarms: BuildingId[] = [];
  const queuedWorkshops: BuildingId[] = [];
  const bc = world.buildings.columns;
  for (let rawId = 1; rawId < world.buildings.nextId; rawId++) {
    const bId = asBuildingId(rawId);
    if (getU8(bc.alive, bId) === 0) continue;
    if (isResourceReserved(world.reservations, ResourceKind.BUILDING, bId)) continue;
    const status = getU8(bc.status, bId) as BuildingStatus;
    if (status === BuildingStatus.PLANNED_READY) {
      readyBuildings.push(bId);
    } else if (status === BuildingStatus.COMPLETE) {
      if (getU8(bc.cropReady, bId) === 1) {
        harvestFarms.push(bId);
      } else if (getI32(bc.cropTicksRemaining, bId) === 0) {
        const q = world.buildings.reactionQueues.get(bId);
        if (q !== undefined && q.length > 0) {
          queuedWorkshops.push(bId);
        }
      }
    }
  }

  const hasStockpiles = world.stockpiles.tilesByStockpile.size > 0;
  // Cap per-tick hauling scan list to keep tick time low.
  const haulCandidates: ItemId[] = [];
  if (hasStockpiles) {
    for (const byRegion of world.placement.freeItemsByTypeAndRegion.values()) {
      for (const bucket of byRegion.values()) {
        for (const itemId of bucket) {
          if (getU8(world.items.columns.alive, itemId) === 1) {
            haulCandidates.push(itemId);
          }
        }
      }
    }
    haulCandidates.sort((a, b) => a - b);
  }

  for (const unitId of idleCitizens) {
    const unitTile = asTileIndex(getU32(uc.tileIndex, unitId));
    const unitRegion = getTileRegion(world.regions, unitTile);
    if (unitRegion === NO_REGION) continue;

    // 1. Needs preemption
    if (tryAssignNeedJob(world, unitId, unitTile, unitRegion)) continue;

    // 2. Combat response
    if (tryAssignCombatForUnit(world, unitId, unitTile, unitRegion, hostiles)) continue;

    // 3. Score available work categories via hybrid labor matching
    const candidates: {
      category: "MINE" | "SMOOTH" | "CONSTRUCT" | "HARVEST" | "REACTION" | "HAUL";
      score: number;
    }[] = [];
    const mineScore =
      miningTargets.length > 0 ? canUnitTakeLabor(world, unitId, LABOR_BIT_MINING) : -1;
    if (mineScore >= 0) candidates.push({ category: "MINE", score: mineScore + 2 });
    const smoothScore =
      smoothTargets.length > 0 ? canUnitTakeLabor(world, unitId, LABOR_BIT_MASONRY) : -1;
    if (smoothScore >= 0) candidates.push({ category: "SMOOTH", score: smoothScore });
    const buildScore =
      readyBuildings.length > 0 ? canUnitTakeLabor(world, unitId, LABOR_BIT_CONSTRUCTION) : -1;
    if (buildScore >= 0) candidates.push({ category: "CONSTRUCT", score: buildScore + 3 });
    const harvestScore =
      harvestFarms.length > 0 ? canUnitTakeLabor(world, unitId, LABOR_BIT_FARMING) : -1;
    if (harvestScore >= 0) candidates.push({ category: "HARVEST", score: harvestScore + 4 });
    if (queuedWorkshops.length > 0) {
      let bestWsScore = -1;
      for (const bId of queuedWorkshops) {
        const q = world.buildings.reactionQueues.get(bId);
        const task = q?.[0];
        if (task === undefined) continue;
        const rDef = getReactionDef(world.raws, task.reactionId);
        const s = canUnitTakeLabor(world, unitId, rDef.laborBit);
        if (s > bestWsScore) bestWsScore = s;
      }
      if (bestWsScore >= 0) candidates.push({ category: "REACTION", score: bestWsScore + 3 });
    }
    const haulScore =
      haulCandidates.length > 0 ? canUnitTakeLabor(world, unitId, LABOR_BIT_HAULING) : -1;
    if (haulScore >= 0) candidates.push({ category: "HAUL", score: haulScore - 1 });

    candidates.sort((a, b) => b.score - a.score);

    let assigned = false;
    for (const cand of candidates) {
      if (assigned) break;

      if (cand.category === "MINE") {
        assigned = tryAssignMining(world, unitId, unitTile, unitRegion, miningTargets);
      } else if (cand.category === "SMOOTH") {
        assigned = tryAssignSmoothing(world, unitId, unitTile, unitRegion, smoothTargets);
      } else if (cand.category === "CONSTRUCT") {
        assigned = tryAssignConstruction(world, unitId, unitTile, unitRegion, readyBuildings);
      } else if (cand.category === "HARVEST") {
        assigned = tryAssignFarmHarvest(world, unitId, unitTile, unitRegion, harvestFarms);
      } else if (cand.category === "REACTION") {
        assigned = tryAssignWorkshopReaction(world, unitId, unitTile, unitRegion, queuedWorkshops);
      } else if (cand.category === "HAUL") {
        assigned = tryAssignHaul(world, unitId, unitTile, unitRegion, haulCandidates);
      }
    }
  }
}

function tryAssignMining(
  world: WorldState,
  unitId: UnitId,
  unitTile: TileIndex,
  unitRegion: RegionId,
  miningTargets: TileIndex[],
): boolean {
  const hasTool = unitHasMiningTool(world, unitId);
  let pickItemId: ItemId = NO_ITEM;
  let pickPath: TileIndex[] | null = null;
  let pickTile: TileIndex | undefined;

  if (!hasTool) {
    pickItemId = findClosestFreeItemOfTypeInRegion(
      world,
      world.pickItemTypeId,
      unitRegion,
      unitTile,
    );
    if (pickItemId === NO_ITEM) return false;
    pickTile = asTileIndex(getItemLocationTarget(world.placement, pickItemId));
    pickPath = findPath3D(world.grid, world.regions, unitTile, pickTile, world.pathScratch);
    if (pickPath === null) return false;
  }

  const origin = pickTile ?? unitTile;
  // Sort by Manhattan distance from origin so miners take nearby tiles first.
  const ordered = miningTargets
    .filter((t) => !isResourceReserved(world.reservations, ResourceKind.TILE, t))
    .map((t) => ({ tile: t, dist: manhattan3D(world.grid, origin, t) }))
    .sort((a, b) => a.dist - b.dist || a.tile - b.tile);

  const attempts = Math.min(4, ordered.length);
  for (let i = 0; i < attempts; i++) {
    const entry = ordered[i];
    if (entry === undefined) continue;
    const targetTile = entry.tile;
    const desig = getTileDesignationAt(world.grid, targetTile);
    if (desig === DesignationFlag.NONE || desig === DesignationFlag.SMOOTH) continue;
    const workChoice = chooseReachableWorkTile(world, origin, targetTile);
    if (workChoice === null) continue;

    const jobId = allocateJob(world);
    if (!reserveResource(world.reservations, jobId, ResourceKind.TILE, targetTile)) {
      world.jobs.columns.status[jobId] = JobStatus.CANCELLED;
      continue;
    }

    let step: JobStep;
    if (!hasTool && pickItemId !== NO_ITEM) {
      if (!reserveResource(world.reservations, jobId, ResourceKind.ITEM, pickItemId)) {
        releaseResource(world.reservations, jobId, ResourceKind.TILE, targetTile);
        world.jobs.columns.status[jobId] = JobStatus.CANCELLED;
        return false;
      }
      removeFreeItemFromIndex(world.placement, pickItemId, world.pickItemTypeId, unitRegion);
      step = JobStep.FETCH_TOOL;
      world.units.paths.set(unitId, pickPath ?? []);
    } else {
      step = JobStep.MOVE_TO_WORK;
      world.units.paths.set(unitId, workChoice.path);
    }

    const matId = getTileMaterialAt(world.grid, targetTile);
    const baseTicks = matId === MAT_AIR ? 4 : getMaterialDef(world.raws, matId).digTicks;
    const jitter = nextInt(world.prng, 2);
    const skill = getU8(world.units.columns.skillMining, unitId);
    const jc = world.jobs.columns;
    jc.kind[jobId] = JobKind.MINE;
    jc.step[jobId] = step;
    jc.unitId[jobId] = unitId;
    jc.targetTile[jobId] = targetTile;
    jc.workTile[jobId] = workChoice.workTile;
    jc.toolItemId[jobId] = pickItemId;
    jc.designation[jobId] = desig;
    jc.laborBit[jobId] = LABOR_BIT_MINING;
    jc.ticksRemaining[jobId] = applySkillSpeedup(baseTicks + jitter, skill);

    world.units.columns.status[unitId] = UnitStatus.WORKING;
    world.units.columns.activeJobId[unitId] = jobId;
    world.units.columns.moveCooldown[unitId] = 0;
    return true;
  }
  return false;
}

function tryAssignSmoothing(
  world: WorldState,
  unitId: UnitId,
  unitTile: TileIndex,
  unitRegion: RegionId,
  smoothTargets: TileIndex[],
): boolean {
  const ordered = smoothTargets
    .filter(
      (t) =>
        getTileRegion(world.regions, t) === unitRegion &&
        !isResourceReserved(world.reservations, ResourceKind.TILE, t),
    )
    .map((t) => ({ tile: t, dist: manhattan3D(world.grid, unitTile, t) }))
    .sort((a, b) => a.dist - b.dist || a.tile - b.tile);

  const attempts = Math.min(3, ordered.length);
  for (let i = 0; i < attempts; i++) {
    const entry = ordered[i];
    if (entry === undefined) continue;
    const targetTile = entry.tile;
    const path = findPath3D(world.grid, world.regions, unitTile, targetTile, world.pathScratch);
    if (path === null) continue;
    const jobId = allocateJob(world);
    if (!reserveResource(world.reservations, jobId, ResourceKind.TILE, targetTile)) {
      world.jobs.columns.status[jobId] = JobStatus.CANCELLED;
      continue;
    }
    const jc = world.jobs.columns;
    jc.kind[jobId] = JobKind.SMOOTH;
    jc.step[jobId] = path.length === 0 ? JobStep.WORK : JobStep.MOVE_TO_WORK;
    jc.unitId[jobId] = unitId;
    jc.targetTile[jobId] = targetTile;
    jc.workTile[jobId] = targetTile;
    jc.designation[jobId] = DesignationFlag.SMOOTH;
    jc.laborBit[jobId] = LABOR_BIT_MASONRY;
    jc.ticksRemaining[jobId] = applySkillSpeedup(
      6,
      getU8(world.units.columns.skillMasonry, unitId),
    );
    world.units.columns.status[unitId] = UnitStatus.WORKING;
    world.units.columns.activeJobId[unitId] = jobId;
    world.units.paths.set(unitId, path);
    return true;
  }
  return false;
}

function tryAssignConstruction(
  world: WorldState,
  unitId: UnitId,
  unitTile: TileIndex,
  unitRegion: RegionId,
  readyBuildings: BuildingId[],
): boolean {
  for (const bId of readyBuildings) {
    if (isResourceReserved(world.reservations, ResourceKind.BUILDING, bId)) continue;
    const wsTypeId = asWorkshopTypeId(getU16(world.buildings.columns.workshopTypeId, bId));
    const wsDef = getWorkshopTypeDef(world.raws, wsTypeId);
    const center = getBuildingCenterTile(world.buildings, world.grid, bId);
    if (getTileRegion(world.regions, center) !== unitRegion) continue;

    let itemId: ItemId = NO_ITEM;
    let itemTypeId: ItemTypeId = NO_ITEM_TYPE;
    let path: TileIndex[] | null = null;
    if (wsDef.buildItemCount > 0) {
      for (const candidateType of wsDef.buildItemTypeIds) {
        const found = findClosestFreeItemOfTypeInRegion(
          world,
          candidateType,
          unitRegion,
          center,
          wsDef.buildItemCount,
        );
        if (found !== NO_ITEM) {
          const itemTile = asTileIndex(getItemLocationTarget(world.placement, found));
          const p = findPath3D(world.grid, world.regions, unitTile, itemTile, world.pathScratch);
          if (p !== null) {
            itemId = found;
            itemTypeId = candidateType;
            path = p;
            break;
          }
        }
      }
      if (itemId === NO_ITEM || path === null) continue;
    } else {
      path = findPath3D(world.grid, world.regions, unitTile, center, world.pathScratch);
      if (path === null) continue;
    }

    const jobId = allocateJob(world);
    if (!reserveResource(world.reservations, jobId, ResourceKind.BUILDING, bId)) {
      world.jobs.columns.status[jobId] = JobStatus.CANCELLED;
      continue;
    }

    let step: JobStep = JobStep.MOVE_TO_WORK;
    if (itemId !== NO_ITEM) {
      const splitId = splitItemStack(world, itemId, wsDef.buildItemCount);
      if (!reserveResource(world.reservations, jobId, ResourceKind.ITEM, splitId)) {
        releaseResource(world.reservations, jobId, ResourceKind.BUILDING, bId);
        world.jobs.columns.status[jobId] = JobStatus.CANCELLED;
        continue;
      }
      removeFreeItemFromIndex(world.placement, splitId, itemTypeId, unitRegion);
      itemId = splitId;
      step = JobStep.FETCH_ITEM;
    } else if (path.length === 0) {
      step = JobStep.WORK;
    }

    const jc = world.jobs.columns;
    jc.kind[jobId] = JobKind.CONSTRUCT;
    jc.step[jobId] = step;
    jc.unitId[jobId] = unitId;
    jc.buildingId[jobId] = bId;
    jc.itemId[jobId] = itemId;
    jc.itemCount[jobId] = wsDef.buildItemCount;
    jc.targetTile[jobId] = center;
    jc.workTile[jobId] = center;
    jc.laborBit[jobId] = LABOR_BIT_CONSTRUCTION;
    jc.ticksRemaining[jobId] = applySkillSpeedup(
      wsDef.buildTicks,
      getU8(world.units.columns.skillConstruction, unitId),
    );
    world.buildings.columns.status[bId] = BuildingStatus.UNDER_CONSTRUCTION;
    world.units.columns.status[unitId] = UnitStatus.WORKING;
    world.units.columns.activeJobId[unitId] = jobId;
    world.units.paths.set(unitId, path);
    return true;
  }
  return false;
}

function tryAssignFarmHarvest(
  world: WorldState,
  unitId: UnitId,
  unitTile: TileIndex,
  unitRegion: RegionId,
  harvestFarms: BuildingId[],
): boolean {
  for (const bId of harvestFarms) {
    if (isResourceReserved(world.reservations, ResourceKind.BUILDING, bId)) continue;
    const center = getBuildingCenterTile(world.buildings, world.grid, bId);
    if (getTileRegion(world.regions, center) !== unitRegion) continue;
    const path = findPath3D(world.grid, world.regions, unitTile, center, world.pathScratch);
    if (path === null) continue;
    const jobId = allocateJob(world);
    if (!reserveResource(world.reservations, jobId, ResourceKind.BUILDING, bId)) {
      world.jobs.columns.status[jobId] = JobStatus.CANCELLED;
      continue;
    }
    const jc = world.jobs.columns;
    jc.kind[jobId] = JobKind.FARM_HARVEST;
    jc.step[jobId] = path.length === 0 ? JobStep.WORK : JobStep.MOVE_TO_WORK;
    jc.unitId[jobId] = unitId;
    jc.buildingId[jobId] = bId;
    jc.reactionId[jobId] = requireReactionId(world.raws, "PLANT_CROPS");
    jc.targetTile[jobId] = center;
    jc.workTile[jobId] = center;
    jc.laborBit[jobId] = LABOR_BIT_FARMING;
    jc.ticksRemaining[jobId] = applySkillSpeedup(
      6,
      getU8(world.units.columns.skillFarming, unitId),
    );
    world.units.columns.status[unitId] = UnitStatus.WORKING;
    world.units.columns.activeJobId[unitId] = jobId;
    world.units.paths.set(unitId, path);
    return true;
  }
  return false;
}

function tryAssignWorkshopReaction(
  world: WorldState,
  unitId: UnitId,
  unitTile: TileIndex,
  unitRegion: RegionId,
  queuedWorkshops: BuildingId[],
): boolean {
  for (const bId of queuedWorkshops) {
    if (isResourceReserved(world.reservations, ResourceKind.BUILDING, bId)) continue;
    const queue = world.buildings.reactionQueues.get(bId);
    const task = queue?.[0];
    if (task === undefined) continue;
    const rDef = getReactionDef(world.raws, task.reactionId);
    const laborScore = canUnitTakeLabor(world, unitId, rDef.laborBit);
    if (laborScore < 0) continue;

    const center = getBuildingCenterTile(world.buildings, world.grid, bId);
    if (getTileRegion(world.regions, center) !== unitRegion) continue;

    let itemId: ItemId = NO_ITEM;
    let itemTypeId: ItemTypeId = NO_ITEM_TYPE;
    let needCount = 0;
    let path: TileIndex[] | null = null;
    if (rDef.inputItemTypeIds.length > 0) {
      itemTypeId = rDef.inputItemTypeIds[0] ?? NO_ITEM_TYPE;
      needCount = rDef.inputCounts[0] ?? 1;
      const found = findClosestFreeItemOfTypeInRegion(
        world,
        itemTypeId,
        unitRegion,
        center,
        needCount,
      );
      if (found === NO_ITEM) continue;
      const itemTile = asTileIndex(getItemLocationTarget(world.placement, found));
      path = findPath3D(world.grid, world.regions, unitTile, itemTile, world.pathScratch);
      if (path === null) continue;
      itemId = found;
    } else {
      path = findPath3D(world.grid, world.regions, unitTile, center, world.pathScratch);
      if (path === null) continue;
    }

    const jobId = allocateJob(world);
    if (!reserveResource(world.reservations, jobId, ResourceKind.BUILDING, bId)) {
      world.jobs.columns.status[jobId] = JobStatus.CANCELLED;
      continue;
    }

    let step: JobStep = JobStep.MOVE_TO_WORK;
    if (itemId !== NO_ITEM) {
      const splitId = splitItemStack(world, itemId, needCount);
      if (!reserveResource(world.reservations, jobId, ResourceKind.ITEM, splitId)) {
        releaseResource(world.reservations, jobId, ResourceKind.BUILDING, bId);
        world.jobs.columns.status[jobId] = JobStatus.CANCELLED;
        continue;
      }
      removeFreeItemFromIndex(world.placement, splitId, itemTypeId, unitRegion);
      itemId = splitId;
      step = JobStep.FETCH_ITEM;
    } else if (path.length === 0) {
      step = JobStep.WORK;
    }

    const jc = world.jobs.columns;
    jc.kind[jobId] = rDef.growTicks > 0 ? JobKind.FARM_PLANT : JobKind.REACTION;
    jc.step[jobId] = step;
    jc.unitId[jobId] = unitId;
    jc.buildingId[jobId] = bId;
    jc.reactionId[jobId] = rDef.id;
    jc.itemId[jobId] = itemId;
    jc.itemCount[jobId] = needCount;
    jc.targetTile[jobId] = center;
    jc.workTile[jobId] = center;
    jc.laborBit[jobId] = rDef.laborBit;
    jc.workOrderId[jobId] = task.workOrderId;
    jc.ticksRemaining[jobId] = applySkillSpeedup(
      rDef.workTicks,
      getUnitSkillForLabor(world, unitId, rDef.laborBit),
    );
    world.units.columns.status[unitId] = UnitStatus.WORKING;
    world.units.columns.activeJobId[unitId] = jobId;
    world.units.paths.set(unitId, path);
    return true;
  }
  return false;
}

function tryAssignHaul(
  world: WorldState,
  unitId: UnitId,
  unitTile: TileIndex,
  unitRegion: RegionId,
  haulCandidates: ItemId[],
): boolean {
  let checked = 0;
  for (const itemId of haulCandidates) {
    if (checked >= 8) break;
    if (getU8(world.items.columns.alive, itemId) === 0) continue;
    if (isResourceReserved(world.reservations, ResourceKind.ITEM, itemId)) continue;
    if (getItemLocationKind(world.placement, itemId) !== LocationKind.ON_TILE) continue;
    const itemTile = asTileIndex(getItemLocationTarget(world.placement, itemId));
    if (getTileRegion(world.regions, itemTile) !== unitRegion) continue;
    checked += 1;

    const destTile = findStockpileDestinationForItem(world, itemId, unitRegion, itemTile);
    if (destTile === null) continue;
    const path = findPath3D(world.grid, world.regions, unitTile, itemTile, world.pathScratch);
    if (path === null) continue;

    const curCount = getU32(world.items.columns.count, itemId);
    const takeCount = Math.min(curCount, HAUL_BATCH_SIZE);
    const haulItemId = splitItemStack(world, itemId, takeCount);
    const itemTypeId = asItemTypeId(getU16(world.items.columns.itemTypeId, haulItemId));

    const jobId = allocateJob(world);
    if (!reserveResource(world.reservations, jobId, ResourceKind.ITEM, haulItemId)) {
      world.jobs.columns.status[jobId] = JobStatus.CANCELLED;
      continue;
    }
    if (!reserveResource(world.reservations, jobId, ResourceKind.TILE, destTile)) {
      releaseResource(world.reservations, jobId, ResourceKind.ITEM, haulItemId);
      world.jobs.columns.status[jobId] = JobStatus.CANCELLED;
      continue;
    }
    removeFreeItemFromIndex(world.placement, haulItemId, itemTypeId, unitRegion);

    const jc = world.jobs.columns;
    jc.kind[jobId] = JobKind.HAUL;
    jc.step[jobId] = JobStep.FETCH_ITEM;
    jc.unitId[jobId] = unitId;
    jc.itemId[jobId] = haulItemId;
    jc.itemCount[jobId] = takeCount;
    jc.targetTile[jobId] = itemTile;
    jc.workTile[jobId] = destTile;
    jc.destTile[jobId] = destTile;
    jc.laborBit[jobId] = LABOR_BIT_HAULING;
    jc.ticksRemaining[jobId] = 1;
    world.units.columns.status[unitId] = UnitStatus.WORKING;
    world.units.columns.activeJobId[unitId] = jobId;
    world.units.paths.set(unitId, path);
    return true;
  }
  return false;
}

function advanceUnitAlongPath(world: WorldState, unitId: UnitId): "ARRIVED" | "MOVING" | "BLOCKED" {
  const path = world.units.paths.get(unitId);
  if (path === undefined || path.length === 0) {
    return "ARRIVED";
  }
  const uc = world.units.columns;
  const cd = getU16(uc.moveCooldown, unitId);
  if (cd > 0) {
    uc.moveCooldown[unitId] = cd - 1;
    return "MOVING";
  }

  const nextTile = path[0];
  if (nextTile === undefined) return "ARRIVED";
  if (!isTileWalkableAt(world.grid, nextTile)) {
    return "BLOCKED";
  }

  const curTile = asTileIndex(getU32(uc.tileIndex, unitId));
  let reachable = false;
  forEachWalkableNeighbor(world.grid, curTile, (neighbor) => {
    if (neighbor === nextTile) {
      reachable = true;
    }
  });
  if (!reachable) {
    return "BLOCKED";
  }

  path.shift();
  uc.tileIndex[unitId] = nextTile;
  uc.moveCooldown[unitId] = Math.max(0, getU16(uc.moveTicks, unitId) - 1);
  return path.length === 0 ? "ARRIVED" : "MOVING";
}

function dropStandingUnitsFromOpenSpace(
  world: WorldState,
  x: number,
  y: number,
  z: number,
  events: SimEvent[],
): void {
  const fromIdx = coordsToIndex(world.grid, x, y, z);
  const targetIdx = findLowestSupportingFloor(world, x, y, z);
  if (targetIdx === fromIdx) return;

  const uc = world.units.columns;
  for (let rawId = 1; rawId < world.units.nextId; rawId++) {
    const unitId = asUnitId(rawId);
    if (getU8(uc.alive, unitId) === 0) continue;
    if (asTileIndex(getU32(uc.tileIndex, unitId)) !== fromIdx) continue;

    uc.tileIndex[unitId] = targetIdx;
    world.units.paths.delete(unitId);
    const activeJob = asJobId(getU32(uc.activeJobId, unitId));
    if (activeJob !== NO_JOB) {
      cancelJob(world, activeJob, "NO_PATH", events);
    }
  }
}

function executeMiningCompletion(
  world: WorldState,
  targetTile: TileIndex,
  designation: DesignationFlag,
  events: SimEvent[],
): ItemId {
  const tx = indexToX(world.grid, targetTile);
  const ty = indexToY(world.grid, targetTile);
  const tz = indexToZ(world.grid, targetTile);
  const oldMat = getTileMaterial(world.grid, tx, ty, tz);

  setTileDesignationAt(world.grid, targetTile, DesignationFlag.NONE);
  world.designatedTiles.delete(targetTile);

  const changes: {
    x: number;
    y: number;
    z: number;
    shape: TileShape;
    materialId: MaterialId;
    naturalFlag?: boolean;
  }[] = [];

  let dropMat: MaterialId = oldMat;

  switch (designation) {
    case DesignationFlag.NONE:
    case DesignationFlag.SMOOTH:
      return NO_ITEM;
    case DesignationFlag.MINE:
      changes.push({ x: tx, y: ty, z: tz, shape: TileShape.FLOOR, materialId: oldMat });
      break;
    case DesignationFlag.STAIR_UP:
      changes.push({ x: tx, y: ty, z: tz, shape: TileShape.STAIR_UP, materialId: oldMat });
      break;
    case DesignationFlag.STAIR_DOWN:
      changes.push({ x: tx, y: ty, z: tz, shape: TileShape.STAIR_DOWN, materialId: oldMat });
      break;
    case DesignationFlag.STAIR_UP_DOWN:
      changes.push({ x: tx, y: ty, z: tz, shape: TileShape.STAIR_UP_DOWN, materialId: oldMat });
      break;
    case DesignationFlag.RAMP:
      changes.push({ x: tx, y: ty, z: tz, shape: TileShape.RAMP_UP, materialId: oldMat });
      break;
    case DesignationFlag.CHANNEL: {
      changes.push({ x: tx, y: ty, z: tz, shape: TileShape.OPEN_SPACE, materialId: MAT_AIR });
      if (inBounds(world.grid, tx, ty, tz - 1)) {
        const belowShape = getTileShape(world.grid, tx, ty, tz - 1);
        const belowMat = getTileMaterial(world.grid, tx, ty, tz - 1);
        if (belowShape === TileShape.SOLID_WALL) {
          changes.push({
            x: tx,
            y: ty,
            z: tz - 1,
            shape: TileShape.RAMP_UP,
            materialId: belowMat,
          });
          dropMat = belowMat;
        }
      }
      break;
    }
    default:
      assertNever(designation);
  }

  applyTileGeometryAndUpdateRegions(world, changes);

  if (designation === DesignationFlag.CHANNEL) {
    dropLooseItemsFromOpenSpace(world, tx, ty, tz);
    dropStandingUnitsFromOpenSpace(world, tx, ty, tz, events);
  }

  let droppedItemId: ItemId = NO_ITEM;
  if (dropMat !== MAT_AIR) {
    const matDef = getMaterialDef(world.raws, dropMat);
    if (matDef.mineDropItemTypeId !== NO_ITEM_TYPE) {
      droppedItemId = spawnOrMergeItemOnTile(
        world,
        matDef.mineDropItemTypeId,
        dropMat,
        1,
        tx,
        ty,
        tz,
      );
    }
  }

  return droppedItemId;
}

function completeReactionOutputs(
  world: WorldState,
  reactionId: ReactionId,
  inputMaterialId: MaterialId,
  tx: number,
  ty: number,
  tz: number,
): void {
  const rDef = getReactionDef(world.raws, reactionId);
  for (let i = 0; i < rDef.outputItemTypeIds.length; i++) {
    const outTypeId = rDef.outputItemTypeIds[i];
    const outCount = rDef.outputCounts[i];
    const outMatCode = rDef.outputMaterialCodes[i];
    if (outTypeId === undefined || outCount === undefined || outMatCode === undefined) continue;
    const outMatId =
      outMatCode === "INHERIT"
        ? inputMaterialId !== MAT_AIR
          ? inputMaterialId
          : requireMaterialId(world.raws, "GRANITE")
        : requireMaterialId(world.raws, outMatCode);
    const outDef = getItemTypeDef(world.raws, outTypeId);
    if (outDef.stackable) {
      spawnOrMergeItemOnTile(world, outTypeId, outMatId, outCount, tx, ty, tz);
    } else {
      for (let k = 0; k < outCount; k++) {
        spawnOrMergeItemOnTile(world, outTypeId, outMatId, 1, tx, ty, tz);
      }
    }
  }
}

function completeJobCleanup(world: WorldState, jobId: JobId, unitId: UnitId): void {
  const jc = world.jobs.columns;
  const uc = world.units.columns;
  const laborBit = getU32(jc.laborBit, jobId);
  if (laborBit !== 0) {
    incrementUnitSkill(world, unitId, laborBit);
  }
  releaseJobAndReindexItems(world, jobId);
  jc.status[jobId] = JobStatus.COMPLETED;
  jc.step[jobId] = JobStep.NONE;
  jc.itemId[jobId] = NO_ITEM;
  uc.status[unitId] = UnitStatus.IDLE;
  uc.activeJobId[unitId] = NO_JOB;
  world.units.paths.delete(unitId);
}

function stepNeeds(world: WorldState): void {
  if (world.tick % 4 !== 0) return;
  const uc = world.units.columns;
  for (let rawId = 1; rawId < world.units.nextId; rawId++) {
    const uId = asUnitId(rawId);
    if (getU8(uc.alive, uId) === 0) continue;
    if (getU8(uc.faction, uId) === UnitFaction.HOSTILE) continue;
    uc.thirst[uId] = Math.min(1000, getU16(uc.thirst, uId) + 1);
    uc.hunger[uId] = Math.min(1000, getU16(uc.hunger, uId) + 1);
    uc.fatigue[uId] = Math.min(1000, getU16(uc.fatigue, uId) + 1);
  }
}

function stepActiveUnits(world: WorldState, events: SimEvent[]): void {
  const uc = world.units.columns;
  const jc = world.jobs.columns;

  for (let rawUnitId = 1; rawUnitId < world.units.nextId; rawUnitId++) {
    const unitId = asUnitId(rawUnitId);
    if (getU8(uc.alive, unitId) === 0) continue;
    const acd = getU16(uc.attackCooldown, unitId);
    if (acd > 0) uc.attackCooldown[unitId] = acd - 1;

    if (getU8(uc.status, unitId) !== UnitStatus.WORKING) continue;

    const jobId = asJobId(getU32(uc.activeJobId, unitId));
    if (jobId === NO_JOB || getU8(jc.status, jobId) !== JobStatus.ACTIVE) {
      uc.activeJobId[unitId] = NO_JOB;
      uc.status[unitId] = UnitStatus.IDLE;
      world.units.paths.delete(unitId);
      continue;
    }

    const kind = getU8(jc.kind, jobId) as JobKind;
    const step = getU8(jc.step, jobId) as JobStep;
    const targetTile = asTileIndex(getU32(jc.targetTile, jobId));

    // Combat job: chase and melee attack.
    if (kind === JobKind.ATTACK) {
      const targetUnitId = asUnitId(getU32(jc.destTile, jobId));
      if (
        targetUnitId <= NO_UNIT ||
        targetUnitId >= world.units.nextId ||
        getU8(uc.alive, targetUnitId) === 0
      ) {
        completeJobCleanup(world, jobId, unitId);
        continue;
      }
      const myTile = asTileIndex(getU32(uc.tileIndex, unitId));
      const tTile = asTileIndex(getU32(uc.tileIndex, targetUnitId));
      const dx = Math.abs(indexToX(world.grid, myTile) - indexToX(world.grid, tTile));
      const dy = Math.abs(indexToY(world.grid, myTile) - indexToY(world.grid, tTile));
      const dz = Math.abs(indexToZ(world.grid, myTile) - indexToZ(world.grid, tTile));
      if (dx <= 1 && dy <= 1 && dz === 0) {
        if (getU16(uc.attackCooldown, unitId) === 0) {
          const isHostile = getU8(uc.faction, unitId) === UnitFaction.HOSTILE;
          const skill = getU8(uc.skillCombat, unitId);
          const dmg = isHostile ? 8 + nextInt(world.prng, 5) : 10 + Math.floor(skill / 5);
          const hp = getU16(uc.hp, targetUnitId);
          uc.attackCooldown[unitId] = 5;
          if (dmg >= hp) {
            killUnit(world, targetUnitId, events);
            completeJobCleanup(world, jobId, unitId);
          } else {
            uc.hp[targetUnitId] = hp - dmg;
          }
        }
      } else {
        const res = advanceUnitAlongPath(world, unitId);
        if (res === "BLOCKED" || res === "ARRIVED") {
          const repath = findPath3D(world.grid, world.regions, myTile, tTile, world.pathScratch);
          if (repath === null) {
            cancelJob(world, jobId, "NO_PATH", events);
          } else {
            world.units.paths.set(unitId, repath);
          }
        }
      }
      continue;
    }

    if (kind === JobKind.MINE || kind === JobKind.SMOOTH) {
      const designation = getTileDesignationAt(world.grid, targetTile);
      if (designation === DesignationFlag.NONE) {
        cancelJob(world, jobId, "DESIGNATION_CANCELLED", events);
        continue;
      }
    }

    if (
      (kind === JobKind.CONSTRUCT ||
        kind === JobKind.REACTION ||
        kind === JobKind.FARM_PLANT ||
        kind === JobKind.FARM_HARVEST) &&
      !isBuildingAlive(world.buildings, asBuildingId(getU32(jc.buildingId, jobId)))
    ) {
      cancelJob(world, jobId, "INVALID_TARGET", events);
      continue;
    }

    switch (step) {
      case JobStep.NONE:
        cancelJob(world, jobId, "INVALID_TARGET", events);
        break;

      case JobStep.FETCH_TOOL: {
        const moveResult = advanceUnitAlongPath(world, unitId);
        if (moveResult === "BLOCKED") {
          cancelJob(world, jobId, "NO_PATH", events);
          break;
        }
        if (moveResult === "ARRIVED") {
          const toolId = asItemId(getU32(jc.toolItemId, jobId));
          const unitTile = asTileIndex(getU32(uc.tileIndex, unitId));
          const regionId = getTileRegion(world.regions, unitTile);
          const itemTypeId = asItemTypeId(getU16(world.items.columns.itemTypeId, toolId));
          placeItemEquippedByUnit(world.placement, toolId, itemTypeId, unitId, regionId);
          releaseResource(world.reservations, jobId, ResourceKind.ITEM, toolId);
          jc.toolItemId[jobId] = NO_ITEM;

          const workTile = asTileIndex(getU32(jc.workTile, jobId));
          const pathToWork = findPath3D(
            world.grid,
            world.regions,
            unitTile,
            workTile,
            world.pathScratch,
          );
          if (pathToWork === null) {
            cancelJob(world, jobId, "NO_PATH", events);
            break;
          }
          jc.step[jobId] = JobStep.MOVE_TO_WORK;
          world.units.paths.set(unitId, pathToWork);
        }
        break;
      }

      case JobStep.FETCH_ITEM: {
        const moveResult = advanceUnitAlongPath(world, unitId);
        if (moveResult === "BLOCKED") {
          cancelJob(world, jobId, "NO_PATH", events);
          break;
        }
        if (moveResult === "ARRIVED") {
          const itemId = asItemId(getU32(jc.itemId, jobId));
          if (itemId === NO_ITEM || getU8(world.items.columns.alive, itemId) === 0) {
            cancelJob(world, jobId, "INVALID_TARGET", events);
            break;
          }
          const unitTile = asTileIndex(getU32(uc.tileIndex, unitId));
          const regionId = getTileRegion(world.regions, unitTile);
          const itemTypeId = asItemTypeId(getU16(world.items.columns.itemTypeId, itemId));
          placeItemHeldByUnit(world.placement, itemId, itemTypeId, unitId, regionId);

          const workTile = asTileIndex(getU32(jc.workTile, jobId));
          const pathToWork = findPath3D(
            world.grid,
            world.regions,
            unitTile,
            workTile,
            world.pathScratch,
          );
          if (pathToWork === null) {
            cancelJob(world, jobId, "NO_PATH", events);
            break;
          }
          jc.step[jobId] = kind === JobKind.HAUL ? JobStep.HAUL_DROP : JobStep.MOVE_TO_WORK;
          world.units.paths.set(unitId, pathToWork);
        }
        break;
      }

      case JobStep.HAUL_DROP: {
        const moveResult = advanceUnitAlongPath(world, unitId);
        if (moveResult === "BLOCKED") {
          cancelJob(world, jobId, "NO_PATH", events);
          break;
        }
        if (moveResult === "ARRIVED") {
          const itemId = asItemId(getU32(jc.itemId, jobId));
          const destTile = asTileIndex(getU32(jc.destTile, jobId));
          releaseResource(world.reservations, jobId, ResourceKind.ITEM, itemId);
          releaseResource(world.reservations, jobId, ResourceKind.TILE, destTile);
          if (itemId !== NO_ITEM && getU8(world.items.columns.alive, itemId) === 1) {
            mergeOrPlaceItemOnTile(world, itemId, destTile, NO_REGION, false);
          }
          completeJobCleanup(world, jobId, unitId);
          events.push({
            kind: "JobCompleted",
            tick: world.tick,
            jobId,
            unitId,
            targetTile: destTile,
          });
        }
        break;
      }

      case JobStep.MOVE_TO_WORK: {
        const moveResult = advanceUnitAlongPath(world, unitId);
        if (moveResult === "BLOCKED") {
          cancelJob(world, jobId, "NO_PATH", events);
          break;
        }
        if (moveResult === "ARRIVED") {
          world.units.paths.delete(unitId);
          jc.step[jobId] = JobStep.WORK;
        }
        break;
      }

      case JobStep.WORK: {
        const remaining = getI32(jc.ticksRemaining, jobId) - 1;
        jc.ticksRemaining[jobId] = remaining;
        if (remaining > 0) break;

        if (kind === JobKind.MINE) {
          const designation = getTileDesignationAt(world.grid, targetTile);
          const droppedItemId = executeMiningCompletion(world, targetTile, designation, events);
          completeJobCleanup(world, jobId, unitId);
          const tx = indexToX(world.grid, targetTile);
          const ty = indexToY(world.grid, targetTile);
          const tz = indexToZ(world.grid, targetTile);
          events.push({
            kind: "TileMined",
            tick: world.tick,
            tileIndex: targetTile,
            x: tx,
            y: ty,
            z: tz,
            designation,
            droppedItemId,
          });
          events.push({ kind: "JobCompleted", tick: world.tick, jobId, unitId, targetTile });
        } else if (kind === JobKind.SMOOTH) {
          setTileDesignationAt(world.grid, targetTile, DesignationFlag.NONE);
          world.designatedTiles.delete(targetTile);
          const flags = getTileFlagsAt(world.grid, targetTile);
          setTileFlagsAt(world.grid, targetTile, flags | TileFlag.SMOOTHED);
          completeJobCleanup(world, jobId, unitId);
          events.push({
            kind: "TileSmoothed",
            tick: world.tick,
            tileIndex: targetTile,
            x: indexToX(world.grid, targetTile),
            y: indexToY(world.grid, targetTile),
            z: indexToZ(world.grid, targetTile),
          });
          events.push({ kind: "JobCompleted", tick: world.tick, jobId, unitId, targetTile });
        } else if (kind === JobKind.CONSTRUCT) {
          const bId = asBuildingId(getU32(jc.buildingId, jobId));
          const itemId = asItemId(getU32(jc.itemId, jobId));
          const count = getU32(jc.itemCount, jobId);
          let matId: MaterialId = MAT_AIR;
          if (itemId !== NO_ITEM && getU8(world.items.columns.alive, itemId) === 1) {
            matId = asMaterialId(getU16(world.items.columns.materialId, itemId));
            consumeItem(world, itemId, count);
          }
          world.buildings.columns.status[bId] = BuildingStatus.COMPLETE;
          world.buildings.columns.materialId[bId] = matId;
          world.buildings.columns.buildTicksRemaining[bId] = 0;
          const wsTypeId = asWorkshopTypeId(getU16(world.buildings.columns.workshopTypeId, bId));
          completeJobCleanup(world, jobId, unitId);
          events.push({
            kind: "BuildingCompleted",
            tick: world.tick,
            buildingId: bId,
            workshopTypeId: wsTypeId,
          });
          events.push({ kind: "JobCompleted", tick: world.tick, jobId, unitId, targetTile });
        } else if (kind === JobKind.REACTION || kind === JobKind.FARM_PLANT) {
          const bId = asBuildingId(getU32(jc.buildingId, jobId));
          const reactionId = asReactionId(getU16(jc.reactionId, jobId));
          const rDef = getReactionDef(world.raws, reactionId);
          const itemId = asItemId(getU32(jc.itemId, jobId));
          const count = getU32(jc.itemCount, jobId);
          let inputMat: MaterialId = MAT_AIR;
          if (itemId !== NO_ITEM && getU8(world.items.columns.alive, itemId) === 1) {
            inputMat = asMaterialId(getU16(world.items.columns.materialId, itemId));
            consumeItem(world, itemId, count);
          }
          const queue = world.buildings.reactionQueues.get(bId);
          const completedTask = queue?.shift();
          if (completedTask?.repeat && queue !== undefined) {
            queue.push(completedTask);
          }
          if (queue !== undefined && queue.length === 0) {
            world.buildings.reactionQueues.delete(bId);
          }
          if (kind === JobKind.FARM_PLANT) {
            world.buildings.columns.cropTicksRemaining[bId] = rDef.growTicks;
            world.buildings.columns.cropReady[bId] = 0;
          } else {
            completeReactionOutputs(
              world,
              reactionId,
              inputMat,
              indexToX(world.grid, targetTile),
              indexToY(world.grid, targetTile),
              indexToZ(world.grid, targetTile),
            );
          }
          completeJobCleanup(world, jobId, unitId);
          events.push({
            kind: "ReactionCompleted",
            tick: world.tick,
            buildingId: bId,
            reactionId,
          });
          events.push({ kind: "JobCompleted", tick: world.tick, jobId, unitId, targetTile });
        } else if (kind === JobKind.FARM_HARVEST) {
          const bId = asBuildingId(getU32(jc.buildingId, jobId));
          const reactionId = asReactionId(getU16(jc.reactionId, jobId));
          world.buildings.columns.cropReady[bId] = 0;
          completeReactionOutputs(
            world,
            reactionId,
            MAT_AIR,
            indexToX(world.grid, targetTile),
            indexToY(world.grid, targetTile),
            indexToZ(world.grid, targetTile),
          );
          completeJobCleanup(world, jobId, unitId);
          events.push({
            kind: "ReactionCompleted",
            tick: world.tick,
            buildingId: bId,
            reactionId,
          });
          events.push({ kind: "JobCompleted", tick: world.tick, jobId, unitId, targetTile });
        } else if (kind === JobKind.DRINK) {
          const itemId = asItemId(getU32(jc.itemId, jobId));
          consumeItem(world, itemId, 1);
          uc.thirst[unitId] = 0;
          completeJobCleanup(world, jobId, unitId);
          events.push({ kind: "JobCompleted", tick: world.tick, jobId, unitId, targetTile });
        } else if (kind === JobKind.EAT) {
          const itemId = asItemId(getU32(jc.itemId, jobId));
          consumeItem(world, itemId, 1);
          uc.hunger[unitId] = 0;
          completeJobCleanup(world, jobId, unitId);
          events.push({ kind: "JobCompleted", tick: world.tick, jobId, unitId, targetTile });
        } else if (kind === JobKind.SLEEP) {
          uc.fatigue[unitId] = 0;
          completeJobCleanup(world, jobId, unitId);
          events.push({ kind: "JobCompleted", tick: world.tick, jobId, unitId, targetTile });
        } else {
          cancelJob(world, jobId, "INVALID_TARGET", events);
        }
        break;
      }

      default:
        assertNever(step);
    }
  }
}

export function stepWorld(world: WorldState, commands: readonly SimCommand[]): SimEvent[] {
  const events: SimEvent[] = [];
  for (const cmd of commands) {
    applyCommand(world, cmd, events);
  }
  stepFarmCropGrowth(world);
  if (world.tick % 5 === 0 || commands.length > 0) {
    evaluateBuildingPlans(world, events);
  }
  if (world.tick % WORK_ORDER_EVAL_INTERVAL === 0) {
    evaluateWorkOrders(world);
  }
  stepNeeds(world);
  assignJobs(world);
  stepActiveUnits(world, events);
  world.tick++;
  return events;
}

/**
 * Post-tick invariant auditor verifying:
 *  - Voxel consistency (SOLID_WALL: 0 liquid + BLOCKS_SIGHT; OPEN_SPACE: MAT_AIR + region 0; HAS_RAMP_BELOW)
 *  - PlacementTable bijection & loose-item region index accuracy
 *  - ReservationTable reciprocity & zero dead/idle unit reservations
 *  - Fungible stack bounds (1 <= count <= maxStack)
 *  - StockpileStore, ZoneStore, and BuildingStore spatial reciprocity
 */
export function auditWorldInvariants(world: WorldState): void {
  const { grid, regions, placement, reservations, items, units, jobs, raws } = world;

  // 1. Voxel & region consistency.
  for (let z = 0; z < grid.depth; z++) {
    for (let y = 0; y < grid.height; y++) {
      for (let x = 0; x < grid.width; x++) {
        const idx = coordsToIndex(grid, x, y, z);
        const shape = getTileShape(grid, x, y, z);
        const mat = getTileMaterial(grid, x, y, z);
        const flags = getTileFlagsAt(grid, idx);
        const liquid = getTileLiquidAt(grid, idx);
        const rid = getTileRegion(regions, idx);

        if (shape === TileShape.SOLID_WALL) {
          if ((flags & TileFlag.BLOCKS_SIGHT) === 0) {
            throw new Error(`Invariant failed: SOLID_WALL at (${x},${y},${z}) lacks BLOCKS_SIGHT`);
          }
          if (liquid !== 0) {
            throw new Error(
              `Invariant failed: SOLID_WALL at (${x},${y},${z}) has liquid=${liquid}`,
            );
          }
          if (rid !== NO_REGION) {
            throw new Error(`Invariant failed: SOLID_WALL at (${x},${y},${z}) has regionId=${rid}`);
          }
        } else {
          if ((flags & TileFlag.BLOCKS_SIGHT) !== 0) {
            throw new Error(`Invariant failed: non-wall at (${x},${y},${z}) has BLOCKS_SIGHT`);
          }
        }

        if (shape === TileShape.OPEN_SPACE) {
          if (mat !== MAT_AIR) {
            throw new Error(`Invariant failed: OPEN_SPACE at (${x},${y},${z}) has material=${mat}`);
          }
          if (rid !== NO_REGION) {
            throw new Error(`Invariant failed: OPEN_SPACE at (${x},${y},${z}) has regionId=${rid}`);
          }
        } else if (shape !== TileShape.SOLID_WALL && rid === NO_REGION) {
          throw new Error(`Invariant failed: walkable tile at (${x},${y},${z}) has regionId=0`);
        }

        const expectedRampBelow = z > 0 && getTileShape(grid, x, y, z - 1) === TileShape.RAMP_UP;
        const hasRampBelow = (flags & TileFlag.HAS_RAMP_BELOW) !== 0;
        if (hasRampBelow !== expectedRampBelow) {
          throw new Error(
            `Invariant failed: HAS_RAMP_BELOW mismatch at (${x},${y},${z}): flag=${hasRampBelow} expected=${expectedRampBelow}`,
          );
        }
      }
    }
  }

  // Verify regionSizes matches regionIdByTile counts.
  const countedSizes = new Map<RegionId, number>();
  for (let i = 0; i < grid.tileCount; i++) {
    const rid = getTileRegion(regions, asTileIndex(i));
    if (rid !== NO_REGION) {
      countedSizes.set(rid, (countedSizes.get(rid) ?? 0) + 1);
    }
  }
  if (countedSizes.size !== regions.regionSizes.size) {
    throw new Error("Invariant failed: regionSizes key count mismatch");
  }
  for (const [rid, size] of countedSizes) {
    if (regions.regionSizes.get(rid) !== size) {
      throw new Error(`Invariant failed: regionSizes[${rid}] mismatch`);
    }
  }

  // 2. PlacementTable bijection & stack count bounds.
  const expectedFreeItems = new Set<string>();
  let totalForwardItems = 0;

  for (const [tileIdx, list] of placement.itemsOnTile) {
    if (
      !inBounds(grid, indexToX(grid, tileIdx), indexToY(grid, tileIdx), indexToZ(grid, tileIdx))
    ) {
      throw new Error(`Invariant failed: itemsOnTile has out-of-bounds tile ${tileIdx}`);
    }
    const shape = getTileShapeAt(grid, tileIdx);
    if (shape === TileShape.SOLID_WALL || shape === TileShape.OPEN_SPACE) {
      throw new Error(
        `Invariant failed: items resting on non-supporting tile ${tileIdx} (shape=${shape})`,
      );
    }
    for (const itemId of list) {
      totalForwardItems++;
      if (getItemLocationKind(placement, itemId) !== LocationKind.ON_TILE) {
        throw new Error(`Invariant failed: item ${itemId} in itemsOnTile has wrong locationKind`);
      }
      if (getI32(placement.locationTarget, itemId) !== tileIdx) {
        throw new Error(
          `Invariant failed: item ${itemId} in itemsOnTile has mismatched locationTarget`,
        );
      }
    }
  }
  for (const [containerId, list] of placement.itemsInContainer) {
    for (const itemId of list) {
      totalForwardItems++;
      if (
        getItemLocationKind(placement, itemId) !== LocationKind.IN_CONTAINER ||
        getI32(placement.locationTarget, itemId) !== containerId
      ) {
        throw new Error(`Invariant failed: container placement mismatch for item ${itemId}`);
      }
    }
  }
  for (const [unitId, list] of placement.itemsHeldByUnit) {
    for (const itemId of list) {
      totalForwardItems++;
      if (
        getItemLocationKind(placement, itemId) !== LocationKind.HELD_BY_UNIT ||
        getI32(placement.locationTarget, itemId) !== unitId
      ) {
        throw new Error(`Invariant failed: held placement mismatch for item ${itemId}`);
      }
    }
  }
  for (const [unitId, list] of placement.itemsEquippedByUnit) {
    for (const itemId of list) {
      totalForwardItems++;
      if (
        getItemLocationKind(placement, itemId) !== LocationKind.EQUIPPED_BY_UNIT ||
        getI32(placement.locationTarget, itemId) !== unitId
      ) {
        throw new Error(`Invariant failed: equipped placement mismatch for item ${itemId}`);
      }
    }
  }

  let totalPlacedAlive = 0;
  for (let rawId = 1; rawId < items.nextId; rawId++) {
    const itemId = asItemId(rawId);
    const alive = getU8(items.columns.alive, itemId);
    const kind = getItemLocationKind(placement, itemId);
    if (alive === 0) {
      if (kind !== LocationKind.NONE) {
        throw new Error(`Invariant failed: dead item ${itemId} still placed (kind=${kind})`);
      }
      continue;
    }
    const count = getU32(items.columns.count, itemId);
    const typeId = asItemTypeId(getU16(items.columns.itemTypeId, itemId));
    const typeDef = getItemTypeDef(raws, typeId);
    if (count <= 0 || count > typeDef.maxStack) {
      throw new Error(`Invariant failed: item ${itemId} has invalid stack count ${count}`);
    }
    if (kind === LocationKind.NONE) {
      throw new Error(`Invariant failed: alive item ${itemId} has LocationKind.NONE`);
    }
    totalPlacedAlive++;

    if (kind === LocationKind.ON_TILE) {
      const tileIdx = asTileIndex(getI32(placement.locationTarget, itemId));
      const rid = getTileRegion(regions, tileIdx);
      const reserved = isResourceReserved(reservations, ResourceKind.ITEM, itemId);
      if (!reserved && rid !== NO_REGION) {
        expectedFreeItems.add(`${typeId}:${rid}:${itemId}`);
      }
    }
  }
  if (totalForwardItems !== totalPlacedAlive) {
    throw new Error(
      `Invariant failed: PlacementTable bijection broken (forward=${totalForwardItems}, alive=${totalPlacedAlive})`,
    );
  }

  const actualFreeItems = new Set<string>();
  for (const [typeId, byRegion] of placement.freeItemsByTypeAndRegion) {
    for (const [rid, bucket] of byRegion) {
      for (const itemId of bucket) {
        actualFreeItems.add(`${typeId}:${rid}:${itemId}`);
      }
    }
  }
  if (actualFreeItems.size !== expectedFreeItems.size) {
    throw new Error(
      `Invariant failed: freeItemsByTypeAndRegion size mismatch (actual=${actualFreeItems.size}, expected=${expectedFreeItems.size})`,
    );
  }
  for (const key of expectedFreeItems) {
    if (!actualFreeItems.has(key)) {
      throw new Error(`Invariant failed: freeItemsByTypeAndRegion missing ${key}`);
    }
  }

  // 3. ReservationTable reciprocity & unit/job validity.
  for (const [key, jobId] of reservations.jobByResource) {
    const set = reservations.resourcesByJob.get(jobId);
    if (set === undefined || !set.has(key)) {
      throw new Error(`Invariant failed: reservation ${key} -> job ${jobId} lacks reverse link`);
    }
    if (
      jobId <= NO_JOB ||
      jobId >= jobs.nextId ||
      getU8(jobs.columns.status, jobId) !== JobStatus.ACTIVE
    ) {
      throw new Error(`Invariant failed: reservation ${key} owned by non-active job ${jobId}`);
    }
  }
  for (const [jobId, set] of reservations.resourcesByJob) {
    if (getU8(jobs.columns.status, jobId) !== JobStatus.ACTIVE) {
      throw new Error(`Invariant failed: non-active job ${jobId} holds reservations`);
    }
    const unitId = asUnitId(getU32(jobs.columns.unitId, jobId));
    if (
      unitId === NO_UNIT ||
      getU8(units.columns.alive, unitId) === 0 ||
      getU8(units.columns.status, unitId) !== UnitStatus.WORKING ||
      asJobId(getU32(units.columns.activeJobId, unitId)) !== jobId
    ) {
      throw new Error(
        `Invariant failed: job ${jobId} reservations belong to dead/idle/mismatched unit ${unitId}`,
      );
    }
    for (const key of set) {
      if (reservations.jobByResource.get(key) !== jobId) {
        throw new Error(`Invariant failed: reverse reservation job ${jobId} -> ${key} mismatch`);
      }
    }
  }

  // Zero dead/idle units hold activeJobId or held items.
  for (let rawUnitId = 1; rawUnitId < units.nextId; rawUnitId++) {
    const unitId = asUnitId(rawUnitId);
    const alive = getU8(units.columns.alive, unitId);
    const status = getU8(units.columns.status, unitId);
    const activeJob = asJobId(getU32(units.columns.activeJobId, unitId));
    if ((alive === 0 || status === UnitStatus.IDLE) && activeJob !== NO_JOB) {
      throw new Error(
        `Invariant failed: dead/idle unit ${unitId} still points to job ${activeJob}`,
      );
    }
    if (alive === 0) {
      if ((placement.itemsHeldByUnit.get(unitId)?.length ?? 0) > 0) {
        throw new Error(`Invariant failed: dead unit ${unitId} still holds items`);
      }
      if ((placement.itemsEquippedByUnit.get(unitId)?.length ?? 0) > 0) {
        throw new Error(`Invariant failed: dead unit ${unitId} still equips items`);
      }
    } else {
      const unitTile = asTileIndex(getU32(units.columns.tileIndex, unitId));
      if (!isTileWalkableAt(grid, unitTile)) {
        throw new Error(
          `Invariant failed: alive unit ${unitId} stands on non-walkable tile ${unitTile}`,
        );
      }
    }
  }

  // 4. StockpileStore reciprocity.
  for (const [tileIdx, spId] of world.stockpiles.stockpileByTile) {
    if (!isStockpileAlive(world.stockpiles, spId)) {
      throw new Error(`Invariant failed: tile ${tileIdx} points to dead stockpile ${spId}`);
    }
    if (!world.stockpiles.tilesByStockpile.get(spId)?.has(tileIdx)) {
      throw new Error(`Invariant failed: stockpile ${spId} missing reverse tile ${tileIdx}`);
    }
  }
  for (const [spId, tiles] of world.stockpiles.tilesByStockpile) {
    if (!isStockpileAlive(world.stockpiles, spId)) {
      throw new Error(`Invariant failed: dead stockpile ${spId} still in tilesByStockpile`);
    }
    for (const tileIdx of tiles) {
      if (world.stockpiles.stockpileByTile.get(tileIdx) !== spId) {
        throw new Error(`Invariant failed: tile ${tileIdx} reverse stockpile mismatch`);
      }
    }
  }

  // 5. ZoneStore reciprocity.
  for (const [tileIdx, zSet] of world.zones.zonesByTile) {
    for (const zId of zSet) {
      if (!isZoneAlive(world.zones, zId)) {
        throw new Error(`Invariant failed: tile ${tileIdx} points to dead zone ${zId}`);
      }
      if (!world.zones.tilesByZone.get(zId)?.has(tileIdx)) {
        throw new Error(`Invariant failed: zone ${zId} missing reverse tile ${tileIdx}`);
      }
    }
  }
  for (const [zId, tiles] of world.zones.tilesByZone) {
    if (!isZoneAlive(world.zones, zId)) {
      throw new Error(`Invariant failed: dead zone ${zId} still in tilesByZone`);
    }
    for (const tileIdx of tiles) {
      if (!world.zones.zonesByTile.get(tileIdx)?.has(zId)) {
        throw new Error(`Invariant failed: tile ${tileIdx} missing reverse zone ${zId}`);
      }
    }
  }

  // 6. BuildingStore footprint reciprocity.
  let expectedBuildingTiles = 0;
  for (let rawId = 1; rawId < world.buildings.nextId; rawId++) {
    const bId = asBuildingId(rawId);
    if (getU8(world.buildings.columns.alive, bId) === 0) continue;
    const ox = getU16(world.buildings.columns.originX, bId);
    const oy = getU16(world.buildings.columns.originY, bId);
    const oz = getU16(world.buildings.columns.originZ, bId);
    const w = getU8(world.buildings.columns.width, bId);
    const h = getU8(world.buildings.columns.height, bId);
    for (let dy = 0; dy < h; dy++) {
      for (let dx = 0; dx < w; dx++) {
        if (!inBounds(grid, ox + dx, oy + dy, oz)) {
          throw new Error(`Invariant failed: building ${bId} footprint out of bounds`);
        }
        const idx = coordsToIndex(grid, ox + dx, oy + dy, oz);
        if (getBuildingAtTile(world.buildings, idx) !== bId) {
          throw new Error(`Invariant failed: building ${bId} tile ${idx} mismatch`);
        }
        expectedBuildingTiles++;
      }
    }
  }
  if (expectedBuildingTiles !== world.buildings.buildingByTile.size) {
    throw new Error(
      `Invariant failed: buildingByTile count mismatch (actual=${world.buildings.buildingByTile.size}, expected=${expectedBuildingTiles})`,
    );
  }
}

export function getUnitTile(world: ReadonlyWorldState, unitId: UnitId): TileIndex {
  return asTileIndex(getU32(world.units.columns.tileIndex, unitId));
}

export function isUnitAlive(world: ReadonlyWorldState, unitId: UnitId): boolean {
  return (
    unitId > NO_UNIT &&
    unitId < world.units.nextId &&
    getU8(world.units.columns.alive, unitId) === 1
  );
}

export function isItemAlive(world: ReadonlyWorldState, itemId: ItemId): boolean {
  return (
    itemId > NO_ITEM &&
    itemId < world.items.nextId &&
    getU8(world.items.columns.alive, itemId) === 1
  );
}
