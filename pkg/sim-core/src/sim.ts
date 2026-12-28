import {
  asItemId,
  asItemTypeId,
  asJobId,
  asMaterialId,
  assertNever,
  asTileIndex,
  asUnitId,
  type CreatureTypeId,
  getCreatureTypeDef,
  getItemTypeDef,
  getMaterialDef,
  type ItemId,
  type ItemTypeId,
  type JobId,
  LABOR_BIT_MINING,
  MAT_AIR,
  type MaterialId,
  NO_ITEM,
  NO_ITEM_TYPE,
  NO_JOB,
  NO_REGION,
  NO_UNIT,
  type RawRegistry,
  type RegionId,
  requireCreatureTypeId,
  requireItemTypeId,
  requireMaterialId,
  type TileIndex,
  type UnitId,
} from "@adit/raws";
import {
  coordsToIndex,
  createVoxelGrid,
  DesignationFlag,
  getTileDesignationAt,
  getTileFlagsAt,
  getTileMaterial,
  getTileMaterialAt,
  getTileShape,
  getTileShapeAt,
  inBounds,
  indexToX,
  indexToY,
  indexToZ,
  isTileWalkable,
  isTileWalkableAt,
  setTileDesignationAt,
  setTileGeometry,
  TileFlag,
  TileShape,
  type VoxelGrid,
} from "./grid";
import { findMiningWorkTiles, findPath3D } from "./pathfinding";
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
  addFreeItemToIndex,
  createPlacementTable,
  ensurePlacementCapacity,
  findFirstFreeItemInRegion,
  getItemLocationKind,
  getItemsOnTile,
  getUnitEquippedItems,
  LocationKind,
  moveIndexEntryOnRegionChange,
  type PlacementTable,
  placeItemEquippedByUnit,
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

export const SIM_SCHEMA_VERSION = 1;

export const UnitStatus = {
  DEAD: 0,
  IDLE: 1,
  WORKING: 2,
} as const;
export type UnitStatus = (typeof UnitStatus)[keyof typeof UnitStatus];

export const JobStep = {
  NONE: 0,
  FETCH_TOOL: 1,
  MOVE_TO_WORK: 2,
  WORK: 3,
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
  /** Deterministic sorted set of designated tile indices awaiting or undergoing mining. */
  readonly designatedTiles: Set<TileIndex>;
  /** Convenience cached raw IDs. */
  readonly pickItemTypeId: ItemTypeId;
  readonly dwarfCreatureTypeId: CreatureTypeId;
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
  readonly designatedTiles: ReadonlySet<TileIndex>;
};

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
      readonly entityKind: "DWARF" | "PICK" | "BOULDER";
      readonly x: number;
      readonly y: number;
      readonly z: number;
      readonly materialCode?: string;
      readonly count?: number;
      readonly laborMask?: number;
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
  const initialItemCap = 128;
  const initialJobCap = 128;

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
    designatedTiles: new Set<TileIndex>(),
    pickItemTypeId: requireItemTypeId(raws, "PICK"),
    dwarfCreatureTypeId: requireCreatureTypeId(raws, "DWARF"),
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
): UnitId {
  const def = getCreatureTypeDef(world.raws, creatureTypeId);
  const tileIdx = coordsToIndex(world.grid, x, y, z);
  const id = asUnitId(world.units.nextId++);
  ensureUnitCapacity(world, id + 1);
  const c = world.units.columns;
  c.alive[id] = 1;
  c.creatureTypeId[id] = creatureTypeId;
  c.tileIndex[id] = tileIdx;
  c.status[id] = UnitStatus.IDLE;
  c.laborMask[id] = laborMaskOverride ?? def.defaultLaborMask;
  c.activeJobId[id] = NO_JOB;
  c.moveCooldown[id] = 0;
  c.moveTicks[id] = def.moveTicks;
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

function dropLooseItemsFromOpenSpace(world: WorldState, x: number, y: number, z: number): void {
  const fromIdx = coordsToIndex(world.grid, x, y, z);
  const items = [...getItemsOnTile(world.placement, fromIdx)];
  if (items.length === 0) return;

  const targetIdx = findLowestSupportingFloor(world, x, y, z);
  if (targetIdx === fromIdx) return;
  const oldRegion = getTileRegion(world.regions, fromIdx);
  const newRegion = getTileRegion(world.regions, targetIdx);

  for (const itemId of items) {
    if (getU8(world.items.columns.alive, itemId) === 0) continue;
    const itemTypeId = asItemTypeId(getU16(world.items.columns.itemTypeId, itemId));
    const materialId = asMaterialId(getU16(world.items.columns.materialId, itemId));
    const count = getU32(world.items.columns.count, itemId);
    const typeDef = getItemTypeDef(world.raws, itemTypeId);
    const reserved = isResourceReserved(world.reservations, ResourceKind.ITEM, itemId);

    // Attempt fungible merge on landing tile if unreserved.
    let merged = false;
    if (!reserved && typeDef.stackable) {
      for (const otherId of getItemsOnTile(world.placement, targetIdx)) {
        if (otherId === itemId) continue;
        if (getU8(world.items.columns.alive, otherId) === 0) continue;
        if (asItemTypeId(getU16(world.items.columns.itemTypeId, otherId)) !== itemTypeId) continue;
        if (asMaterialId(getU16(world.items.columns.materialId, otherId)) !== materialId) continue;
        if (isResourceReserved(world.reservations, ResourceKind.ITEM, otherId)) continue;
        const otherCount = getU32(world.items.columns.count, otherId);
        if (otherCount + count <= typeDef.maxStack) {
          world.items.columns.count[otherId] = otherCount + count;
          removeItemPlacement(world.placement, itemId, itemTypeId, oldRegion);
          world.items.columns.alive[itemId] = 0;
          world.items.columns.count[itemId] = 0;
          merged = true;
          break;
        }
      }
    }
    if (!merged) {
      placeItemOnTile(
        world.placement,
        itemId,
        itemTypeId,
        targetIdx,
        oldRegion,
        newRegion,
        reserved,
      );
    }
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

  releaseJobAndReindexItems(world, jobId);
  jc.status[jobId] = JobStatus.CANCELLED;
  jc.step[jobId] = JobStep.NONE;
  jc.unitId[jobId] = NO_UNIT;
  jc.toolItemId[jobId] = NO_ITEM;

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
        spawnUnit(world, world.dwarfCreatureTypeId, cmd.x, cmd.y, cmd.z, cmd.laborMask);
      } else if (cmd.entityKind === "PICK") {
        const mat = requireMaterialId(world.raws, cmd.materialCode ?? "IRON");
        spawnOrMergeItemOnTile(world, world.pickItemTypeId, mat, 1, cmd.x, cmd.y, cmd.z);
      } else if (cmd.entityKind === "BOULDER") {
        const mat = requireMaterialId(world.raws, cmd.materialCode ?? "GRANITE");
        const boulderType = requireItemTypeId(world.raws, "BOULDER");
        spawnOrMergeItemOnTile(world, boulderType, mat, cmd.count ?? 1, cmd.x, cmd.y, cmd.z);
      } else {
        assertNever(cmd.entityKind);
      }
      break;
    }

    default:
      assertNever(cmd);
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
  let best: { readonly workTile: TileIndex; readonly path: TileIndex[] } | null = null;
  for (const workTile of candidates) {
    if (getTileRegion(world.regions, workTile) !== fromRegion) continue;
    const path = findPath3D(world.grid, world.regions, fromTile, workTile);
    if (path === null) continue;
    if (best === null || path.length < best.path.length) {
      best = { workTile, path };
    }
  }
  return best;
}

function assignMiningJobs(world: WorldState): void {
  if (world.designatedTiles.size === 0) return;

  const sortedTargets = [...world.designatedTiles].sort((a, b) => a - b);
  const uc = world.units.columns;

  for (let rawId = 1; rawId < world.units.nextId; rawId++) {
    const unitId = asUnitId(rawId);
    if (getU8(uc.alive, unitId) === 0) continue;
    if (getU8(uc.status, unitId) !== UnitStatus.IDLE) continue;
    if ((getU32(uc.laborMask, unitId) & LABOR_BIT_MINING) === 0) continue;

    const unitTile = asTileIndex(getU32(uc.tileIndex, unitId));
    const unitRegion = getTileRegion(world.regions, unitTile);
    if (unitRegion === NO_REGION) continue;

    const hasTool = unitHasMiningTool(world, unitId);
    let pickItemId: ItemId = NO_ITEM;
    let pickPath: TileIndex[] | null = null;
    let pickTile: TileIndex | undefined;

    if (!hasTool) {
      pickItemId = findFirstFreeItemInRegion(world.placement, world.pickItemTypeId, unitRegion);
      if (pickItemId === NO_ITEM) continue; // O(1) skip: no reachable unreserved pick in region.
      const locTarget = getI32(world.placement.locationTarget, pickItemId);
      pickTile = asTileIndex(locTarget);
      pickPath = findPath3D(world.grid, world.regions, unitTile, pickTile);
      if (pickPath === null) continue;
    }

    for (const targetTile of sortedTargets) {
      if (isResourceReserved(world.reservations, ResourceKind.TILE, targetTile)) continue;
      const desig = getTileDesignationAt(world.grid, targetTile);
      if (desig === DesignationFlag.NONE) {
        world.designatedTiles.delete(targetTile);
        continue;
      }

      const workOrigin = pickTile ?? unitTile;
      const workChoice = chooseReachableWorkTile(world, workOrigin, targetTile);
      if (workChoice === null) continue;

      const jobId = asJobId(world.jobs.nextId++);
      ensureJobCapacity(world, jobId + 1);
      const jc = world.jobs.columns;

      const reservedTile = reserveResource(
        world.reservations,
        jobId,
        ResourceKind.TILE,
        targetTile,
      );
      if (!reservedTile) continue;

      let step: JobStep;
      if (!hasTool && pickItemId !== NO_ITEM) {
        const reservedPick = reserveResource(
          world.reservations,
          jobId,
          ResourceKind.ITEM,
          pickItemId,
        );
        if (!reservedPick) {
          releaseResource(world.reservations, jobId, ResourceKind.TILE, targetTile);
          break;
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

      jc.status[jobId] = JobStatus.ACTIVE;
      jc.step[jobId] = step;
      jc.unitId[jobId] = unitId;
      jc.targetTile[jobId] = targetTile;
      jc.workTile[jobId] = workChoice.workTile;
      jc.toolItemId[jobId] = pickItemId;
      jc.designation[jobId] = desig;
      jc.ticksRemaining[jobId] = baseTicks + jitter;

      uc.status[unitId] = UnitStatus.WORKING;
      uc.activeJobId[unitId] = jobId;
      uc.moveCooldown[unitId] = 0;
      break;
    }
  }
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

function stepActiveUnits(world: WorldState, events: SimEvent[]): void {
  const uc = world.units.columns;
  const jc = world.jobs.columns;

  for (let rawUnitId = 1; rawUnitId < world.units.nextId; rawUnitId++) {
    const unitId = asUnitId(rawUnitId);
    if (getU8(uc.alive, unitId) === 0) continue;
    if (getU8(uc.status, unitId) !== UnitStatus.WORKING) continue;

    const jobId = asJobId(getU32(uc.activeJobId, unitId));
    if (jobId === NO_JOB || getU8(jc.status, jobId) !== JobStatus.ACTIVE) {
      uc.activeJobId[unitId] = NO_JOB;
      uc.status[unitId] = UnitStatus.IDLE;
      world.units.paths.delete(unitId);
      continue;
    }

    const step = getU8(jc.step, jobId) as JobStep;
    const targetTile = asTileIndex(getU32(jc.targetTile, jobId));
    const designation = getTileDesignationAt(world.grid, targetTile);
    if (designation === DesignationFlag.NONE) {
      cancelJob(world, jobId, "DESIGNATION_CANCELLED", events);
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
          const pathToWork = findPath3D(world.grid, world.regions, unitTile, workTile);
          if (pathToWork === null) {
            cancelJob(world, jobId, "NO_PATH", events);
            break;
          }
          jc.step[jobId] = JobStep.MOVE_TO_WORK;
          world.units.paths.set(unitId, pathToWork);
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
        if (remaining <= 0) {
          const droppedItemId = executeMiningCompletion(world, targetTile, designation, events);
          releaseJobAndReindexItems(world, jobId);
          jc.status[jobId] = JobStatus.COMPLETED;
          jc.step[jobId] = JobStep.NONE;
          uc.status[unitId] = UnitStatus.IDLE;
          uc.activeJobId[unitId] = NO_JOB;
          world.units.paths.delete(unitId);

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
          events.push({
            kind: "JobCompleted",
            tick: world.tick,
            jobId,
            unitId,
            targetTile,
          });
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
  assignMiningJobs(world);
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
        const rid = getTileRegion(regions, idx);

        if (shape === TileShape.SOLID_WALL) {
          if ((flags & TileFlag.BLOCKS_SIGHT) === 0) {
            throw new Error(`Invariant failed: SOLID_WALL at (${x},${y},${z}) lacks BLOCKS_SIGHT`);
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
        } else {
          if (shape !== TileShape.SOLID_WALL && rid === NO_REGION) {
            throw new Error(`Invariant failed: walkable tile at (${x},${y},${z}) has regionId=0`);
          }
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

  // Verify freeItemsByTypeAndRegion matches expectedFreeItems exactly.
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

  // Zero dead/idle units hold activeJobId or paths.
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
    if (alive === 1) {
      const unitTile = asTileIndex(getU32(units.columns.tileIndex, unitId));
      if (!isTileWalkableAt(grid, unitTile)) {
        throw new Error(
          `Invariant failed: alive unit ${unitId} stands on non-walkable tile ${unitTile}`,
        );
      }
    }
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
