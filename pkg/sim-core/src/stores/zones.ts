import { asZoneId, NO_UNIT, NO_ZONE, type TileIndex, type UnitId, type ZoneId } from "@adit/raws";
import { coordsToIndex, inBounds, isTileWalkable, type VoxelGrid } from "../grid";
import { getU8 } from "../soa/access";
import {
  allocateColumnsFromSpecs,
  type ColumnSpec,
  type ColumnsFromSpecs,
  growColumnsFromSpecs,
} from "../soa/schema";

export const ZoneRole = {
  NONE: 0,
  BEDROOM: 1,
  DINING: 2,
  MEETING: 3,
  HOSPITAL: 4,
  BARRACKS: 5,
  TREASURY: 6,
  MARKET: 7,
  TAVERN: 8,
  TEMPLE: 9,
  GUILDHALL: 10,
  PASTURE: 11,
  TRADE_ZONE: 12,
} as const;
export type ZoneRole = (typeof ZoneRole)[keyof typeof ZoneRole];

export const ZONE_COLUMN_SPECS = [
  { name: "alive", dtype: "u8" },
  { name: "role", dtype: "u8" },
  { name: "ownerUnitId", dtype: "u32" },
  { name: "rent", dtype: "i32" },
] as const satisfies readonly ColumnSpec[];

export interface ZoneStore {
  capacity: number;
  nextId: number;
  columns: ColumnsFromSpecs<typeof ZONE_COLUMN_SPECS>;
  readonly tilesByZone: Map<ZoneId, Set<TileIndex>>;
  /** Overlapping zones supported: tile -> Set<ZoneId>. */
  readonly zonesByTile: Map<TileIndex, Set<ZoneId>>;
}

export function createZoneStore(initialCapacity = 32): ZoneStore {
  return {
    capacity: initialCapacity,
    nextId: 1,
    columns: allocateColumnsFromSpecs(ZONE_COLUMN_SPECS, initialCapacity),
    tilesByZone: new Map<ZoneId, Set<TileIndex>>(),
    zonesByTile: new Map<TileIndex, Set<ZoneId>>(),
  };
}

export function ensureZoneCapacity(store: ZoneStore, minCap: number): void {
  if (minCap <= store.capacity) return;
  let nextCap = store.capacity;
  while (nextCap < minCap) nextCap *= 2;
  store.columns = growColumnsFromSpecs(ZONE_COLUMN_SPECS, store.columns, nextCap);
  store.capacity = nextCap;
}

export function isZoneAlive(store: ZoneStore, zoneId: ZoneId): boolean {
  return zoneId > NO_ZONE && zoneId < store.nextId && getU8(store.columns.alive, zoneId) === 1;
}

function attachTileToZone(store: ZoneStore, zoneId: ZoneId, tileIdx: TileIndex): void {
  let zoneTiles = store.tilesByZone.get(zoneId);
  if (zoneTiles === undefined) {
    zoneTiles = new Set<TileIndex>();
    store.tilesByZone.set(zoneId, zoneTiles);
  }
  zoneTiles.add(tileIdx);

  let tileZones = store.zonesByTile.get(tileIdx);
  if (tileZones === undefined) {
    tileZones = new Set<ZoneId>();
    store.zonesByTile.set(tileIdx, tileZones);
  }
  tileZones.add(zoneId);
}

function detachTileFromZone(store: ZoneStore, zoneId: ZoneId, tileIdx: TileIndex): void {
  const zoneTiles = store.tilesByZone.get(zoneId);
  if (zoneTiles !== undefined) {
    zoneTiles.delete(tileIdx);
    if (zoneTiles.size === 0) store.tilesByZone.delete(zoneId);
  }
  const tileZones = store.zonesByTile.get(tileIdx);
  if (tileZones !== undefined) {
    tileZones.delete(zoneId);
    if (tileZones.size === 0) store.zonesByTile.delete(tileIdx);
  }
}

export function addTilesToZone(
  store: ZoneStore,
  zoneId: ZoneId,
  tiles: readonly TileIndex[],
): void {
  if (!isZoneAlive(store, zoneId)) return;
  for (const tileIdx of tiles) {
    attachTileToZone(store, zoneId, tileIdx);
  }
}

export function addBoxToZone(
  store: ZoneStore,
  grid: VoxelGrid,
  zoneId: ZoneId,
  x0: number,
  y0: number,
  z0: number,
  x1: number,
  y1: number,
  z1: number,
): void {
  if (!isZoneAlive(store, zoneId)) return;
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
        attachTileToZone(store, zoneId, coordsToIndex(grid, x, y, z));
      }
    }
  }
}

export function removeBoxFromZone(
  store: ZoneStore,
  grid: VoxelGrid,
  zoneId: ZoneId,
  x0: number,
  y0: number,
  z0: number,
  x1: number,
  y1: number,
  z1: number,
): void {
  if (!isZoneAlive(store, zoneId)) return;
  const minX = Math.max(0, Math.min(x0, x1));
  const maxX = Math.min(grid.width - 1, Math.max(x0, x1));
  const minY = Math.max(0, Math.min(y0, y1));
  const maxY = Math.min(grid.height - 1, Math.max(y0, y1));
  const minZ = Math.max(0, Math.min(z0, z1));
  const maxZ = Math.min(grid.depth - 1, Math.max(z0, z1));

  for (let z = minZ; z <= maxZ; z++) {
    for (let y = minY; y <= maxY; y++) {
      for (let x = minX; x <= maxX; x++) {
        detachTileFromZone(store, zoneId, coordsToIndex(grid, x, y, z));
      }
    }
  }
}

export function createZone(
  store: ZoneStore,
  role: Exclude<ZoneRole, typeof ZoneRole.NONE>,
  ownerUnitId: UnitId = NO_UNIT,
  initialRent = 0,
): ZoneId {
  const id = asZoneId(store.nextId++);
  ensureZoneCapacity(store, id + 1);
  store.columns.alive[id] = 1;
  store.columns.role[id] = role;
  store.columns.ownerUnitId[id] = ownerUnitId;
  store.columns.rent[id] = Math.max(0, initialRent | 0);
  return id;
}

export function deleteZone(store: ZoneStore, zoneId: ZoneId): void {
  if (!isZoneAlive(store, zoneId)) return;
  const tiles = store.tilesByZone.get(zoneId);
  if (tiles !== undefined) {
    for (const tileIdx of [...tiles]) {
      detachTileFromZone(store, zoneId, tileIdx);
    }
  }
  store.columns.alive[zoneId] = 0;
  store.columns.role[zoneId] = ZoneRole.NONE;
  store.columns.ownerUnitId[zoneId] = NO_UNIT;
  store.columns.rent[zoneId] = 0;
}

const CARDINAL_DIRS = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
] as const;

/**
 * Deterministic bounded 4-connected room flood-fill on a single z-level.
 * Stops at non-walkable tiles (SOLID_WALL, OPEN_SPACE) and any tile flagged by isDoorTile.
 */
export function floodFillRoom(
  grid: VoxelGrid,
  isDoorTile: (tileIdx: TileIndex) => boolean,
  startX: number,
  startY: number,
  startZ: number,
  maxTiles = 256,
): TileIndex[] {
  if (!inBounds(grid, startX, startY, startZ)) return [];
  if (!isTileWalkable(grid, startX, startY, startZ)) return [];
  const startIdx = coordsToIndex(grid, startX, startY, startZ);
  if (isDoorTile(startIdx)) return [];

  const visited = new Set<TileIndex>([startIdx]);
  const queue: number[] = [startX, startY];
  let head = 0;

  while (head < queue.length && visited.size < maxTiles) {
    const cx = queue[head] ?? 0;
    const cy = queue[head + 1] ?? 0;
    head += 2;

    for (const [dx, dy] of CARDINAL_DIRS) {
      if (visited.size >= maxTiles) break;
      const nx = cx + dx;
      const ny = cy + dy;
      if (!inBounds(grid, nx, ny, startZ)) continue;
      if (!isTileWalkable(grid, nx, ny, startZ)) continue;
      const nIdx = coordsToIndex(grid, nx, ny, startZ);
      if (visited.has(nIdx) || isDoorTile(nIdx)) continue;
      visited.add(nIdx);
      queue.push(nx, ny);
    }
  }

  return [...visited].sort((a, b) => a - b);
}

/**
 * Brute-force fixed-point reference oracle for differential testing of room flood-fill
 * when the room fits inside maxTiles (unbounded component vs bounded floodFillRoom).
 */
export function computeReferenceFloodFillRoom(
  grid: VoxelGrid,
  isDoorTile: (tileIdx: TileIndex) => boolean,
  startX: number,
  startY: number,
  startZ: number,
): TileIndex[] {
  if (!inBounds(grid, startX, startY, startZ)) return [];
  if (!isTileWalkable(grid, startX, startY, startZ)) return [];
  const startIdx = coordsToIndex(grid, startX, startY, startZ);
  if (isDoorTile(startIdx)) return [];

  const included = new Uint8Array(grid.width * grid.height);
  included[startX + startY * grid.width] = 1;
  let changed = true;
  while (changed) {
    changed = false;
    for (let y = 0; y < grid.height; y++) {
      for (let x = 0; x < grid.width; x++) {
        if (included[x + y * grid.width] === 1) continue;
        if (!isTileWalkable(grid, x, y, startZ)) continue;
        const idx = coordsToIndex(grid, x, y, startZ);
        if (isDoorTile(idx)) continue;
        let touches = false;
        for (const [dx, dy] of CARDINAL_DIRS) {
          const nx = x + dx;
          const ny = y + dy;
          if (nx >= 0 && nx < grid.width && ny >= 0 && ny < grid.height) {
            if (included[nx + ny * grid.width] === 1) {
              touches = true;
              break;
            }
          }
        }
        if (touches) {
          included[x + y * grid.width] = 1;
          changed = true;
        }
      }
    }
  }

  const out: TileIndex[] = [];
  for (let y = 0; y < grid.height; y++) {
    for (let x = 0; x < grid.width; x++) {
      if (included[x + y * grid.width] === 1) {
        out.push(coordsToIndex(grid, x, y, startZ));
      }
    }
  }
  return out.sort((a, b) => a - b);
}
