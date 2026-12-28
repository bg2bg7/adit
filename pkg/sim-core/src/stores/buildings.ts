import {
  asBuildingId,
  asWorkshopTypeId,
  type BuildingId,
  getWorkshopTypeDef,
  NO_BUILDING,
  NO_UNIT,
  type RawRegistry,
  type ReactionId,
  type TileIndex,
  type WorkOrderId,
  type WorkshopTypeId,
} from "@adit/raws";
import { coordsToIndex, inBounds, isTileWalkable, type VoxelGrid } from "../grid";
import { getU8, getU16 } from "../soa/access";
import {
  allocateColumnsFromSpecs,
  type ColumnSpec,
  type ColumnsFromSpecs,
  growColumnsFromSpecs,
} from "../soa/schema";

export const BuildingStatus = {
  NONE: 0,
  PLANNED_SUSPENDED: 1,
  PLANNED_READY: 2,
  UNDER_CONSTRUCTION: 3,
  COMPLETE: 4,
} as const;
export type BuildingStatus = (typeof BuildingStatus)[keyof typeof BuildingStatus];

export const BUILDING_COLUMN_SPECS = [
  { name: "alive", dtype: "u8" },
  { name: "workshopTypeId", dtype: "u16" },
  { name: "status", dtype: "u8" },
  { name: "originX", dtype: "u16" },
  { name: "originY", dtype: "u16" },
  { name: "originZ", dtype: "u16" },
  { name: "width", dtype: "u8" },
  { name: "height", dtype: "u8" },
  { name: "materialId", dtype: "u16" },
  { name: "requiresSmoothedFloor", dtype: "u8" },
  { name: "userSuspended", dtype: "u8" },
  { name: "buildTicksRemaining", dtype: "i32" },
  { name: "cropTicksRemaining", dtype: "i32" },
  { name: "cropReady", dtype: "u8" },
  { name: "ownerUnitId", dtype: "u32" },
] as const satisfies readonly ColumnSpec[];

export interface WorkshopReactionTask {
  readonly reactionId: ReactionId;
  readonly repeat: boolean;
  readonly workOrderId: WorkOrderId;
}

export interface BuildingStore {
  capacity: number;
  nextId: number;
  columns: ColumnsFromSpecs<typeof BUILDING_COLUMN_SPECS>;
  readonly buildingByTile: Map<TileIndex, BuildingId>;
  readonly reactionQueues: Map<BuildingId, WorkshopReactionTask[]>;
}

export function createBuildingStore(initialCapacity = 64): BuildingStore {
  return {
    capacity: initialCapacity,
    nextId: 1,
    columns: allocateColumnsFromSpecs(BUILDING_COLUMN_SPECS, initialCapacity),
    buildingByTile: new Map<TileIndex, BuildingId>(),
    reactionQueues: new Map<BuildingId, WorkshopReactionTask[]>(),
  };
}

export function ensureBuildingCapacity(store: BuildingStore, minCap: number): void {
  if (minCap <= store.capacity) return;
  let nextCap = store.capacity;
  while (nextCap < minCap) nextCap *= 2;
  store.columns = growColumnsFromSpecs(BUILDING_COLUMN_SPECS, store.columns, nextCap);
  store.capacity = nextCap;
}

export function isBuildingAlive(store: BuildingStore, id: BuildingId): boolean {
  return id > NO_BUILDING && id < store.nextId && getU8(store.columns.alive, id) === 1;
}

export function getBuildingAtTile(store: BuildingStore, tileIdx: TileIndex): BuildingId {
  return store.buildingByTile.get(tileIdx) ?? NO_BUILDING;
}

export function isDoorBuildingTile(
  store: BuildingStore,
  raws: RawRegistry,
  tileIdx: TileIndex,
): boolean {
  const bId = store.buildingByTile.get(tileIdx);
  if (bId === undefined || !isBuildingAlive(store, bId)) return false;
  const wsId = asWorkshopTypeId(getU16(store.columns.workshopTypeId, bId));
  return getWorkshopTypeDef(raws, wsId).isDoor;
}

export function canPlaceBuildingFootprint(
  store: BuildingStore,
  grid: VoxelGrid,
  originX: number,
  originY: number,
  originZ: number,
  width: number,
  height: number,
): boolean {
  for (let dy = 0; dy < height; dy++) {
    for (let dx = 0; dx < width; dx++) {
      const x = originX + dx;
      const y = originY + dy;
      if (!inBounds(grid, x, y, originZ)) return false;
      if (!isTileWalkable(grid, x, y, originZ)) return false;
      const tileIdx = coordsToIndex(grid, x, y, originZ);
      if (store.buildingByTile.has(tileIdx)) return false;
    }
  }
  return true;
}

export function createBuildingRecord(
  store: BuildingStore,
  grid: VoxelGrid,
  workshopTypeId: WorkshopTypeId,
  originX: number,
  originY: number,
  originZ: number,
  width: number,
  height: number,
  buildTicks: number,
  requiresSmoothedFloor: boolean,
): BuildingId | null {
  if (!canPlaceBuildingFootprint(store, grid, originX, originY, originZ, width, height)) {
    return null;
  }
  const id = asBuildingId(store.nextId++);
  ensureBuildingCapacity(store, id + 1);
  const c = store.columns;
  c.alive[id] = 1;
  c.workshopTypeId[id] = workshopTypeId;
  c.status[id] = BuildingStatus.PLANNED_SUSPENDED;
  c.originX[id] = originX;
  c.originY[id] = originY;
  c.originZ[id] = originZ;
  c.width[id] = width;
  c.height[id] = height;
  c.materialId[id] = 0;
  c.requiresSmoothedFloor[id] = requiresSmoothedFloor ? 1 : 0;
  c.userSuspended[id] = 0;
  c.buildTicksRemaining[id] = buildTicks;
  c.cropTicksRemaining[id] = 0;
  c.cropReady[id] = 0;
  c.ownerUnitId[id] = NO_UNIT;

  for (let dy = 0; dy < height; dy++) {
    for (let dx = 0; dx < width; dx++) {
      store.buildingByTile.set(coordsToIndex(grid, originX + dx, originY + dy, originZ), id);
    }
  }
  return id;
}

export function removeBuildingRecord(
  store: BuildingStore,
  grid: VoxelGrid,
  buildingId: BuildingId,
): void {
  if (!isBuildingAlive(store, buildingId)) return;
  const c = store.columns;
  const ox = getU16(c.originX, buildingId);
  const oy = getU16(c.originY, buildingId);
  const oz = getU16(c.originZ, buildingId);
  const w = getU8(c.width, buildingId);
  const h = getU8(c.height, buildingId);
  for (let dy = 0; dy < h; dy++) {
    for (let dx = 0; dx < w; dx++) {
      const idx = coordsToIndex(grid, ox + dx, oy + dy, oz);
      if (store.buildingByTile.get(idx) === buildingId) {
        store.buildingByTile.delete(idx);
      }
    }
  }
  store.reactionQueues.delete(buildingId);
  c.alive[buildingId] = 0;
  c.status[buildingId] = BuildingStatus.NONE;
}

export function getBuildingCenterTile(
  store: BuildingStore,
  grid: VoxelGrid,
  buildingId: BuildingId,
): TileIndex {
  const c = store.columns;
  const ox = getU16(c.originX, buildingId);
  const oy = getU16(c.originY, buildingId);
  const oz = getU16(c.originZ, buildingId);
  const w = getU8(c.width, buildingId);
  const h = getU8(c.height, buildingId);
  return coordsToIndex(grid, ox + (w >> 1), oy + (h >> 1), oz);
}

export function enqueueBuildingReaction(
  store: BuildingStore,
  buildingId: BuildingId,
  task: WorkshopReactionTask,
): void {
  let queue = store.reactionQueues.get(buildingId);
  if (queue === undefined) {
    queue = [];
    store.reactionQueues.set(buildingId, queue);
  }
  queue.push(task);
}

export function countQueuedTasksForWorkOrder(
  store: BuildingStore,
  workOrderId: WorkOrderId,
): number {
  let count = 0;
  for (const queue of store.reactionQueues.values()) {
    for (const task of queue) {
      if (task.workOrderId === workOrderId) count += 1;
    }
  }
  return count;
}
