import { asMaterialId, asTileIndex, MAT_AIR, type MaterialId, type TileIndex } from "@adit/raws";
import { allocateColumnsFromSpecs, type ColumnSpec, type ColumnsFromSpecs } from "./soa/schema";

export const CHUNK_SIZE = 16;
export const CHUNK_VOLUME = CHUNK_SIZE * CHUNK_SIZE * CHUNK_SIZE;

export const TileShape = {
  OPEN_SPACE: 0,
  SOLID_WALL: 1,
  FLOOR: 2,
  RAMP_UP: 3,
  STAIR_UP: 4,
  STAIR_DOWN: 5,
  STAIR_UP_DOWN: 6,
} as const;
export type TileShape = (typeof TileShape)[keyof typeof TileShape];

export const DesignationFlag = {
  NONE: 0,
  MINE: 1,
  CHANNEL: 2,
  STAIR_UP: 3,
  STAIR_DOWN: 4,
  STAIR_UP_DOWN: 5,
  RAMP: 6,
  SMOOTH: 7,
  CHOP_TREE: 8,
  GATHER_PLANT: 9,
} as const;
export type DesignationFlag = (typeof DesignationFlag)[keyof typeof DesignationFlag];

export const TileFlag = {
  BLOCKS_SIGHT: 1 << 0,
  NATURAL: 1 << 1,
  SMOOTHED: 1 << 2,
  OUTSIDE: 1 << 3,
  HAS_RAMP_BELOW: 1 << 4,
  BARRIER_BLOCKS_MOVE: 1 << 5,
  BARRIER_BLOCKS_FLUID: 1 << 6,
  BRIDGE_FLOOR: 1 << 7,
} as const;

/** Bit layout for dedicated `tileMeta: u8` chunk column (bits 0..7). */
export const TileMetaFlag = {
  REVEALED: 1 << 0,
  PRIORITY_SEAL: 1 << 3,
  FORT_OWNED: 1 << 7,
} as const;

/** 2-bit aquifer kind stored in `tileMeta` bits 1..2. */
export const AquiferKind = {
  NONE: 0,
  LIGHT: 1,
  HEAVY: 2,
} as const;
export type AquiferKind = (typeof AquiferKind)[keyof typeof AquiferKind];

/** 3-bit stratum layer stored in `tileMeta` bits 4..6. */
export const StratumLayer = {
  SURFACE: 0,
  AQUIFER: 1,
  UPPER_CAVES: 2,
  CAVERN_1: 3,
  CAVERN_2: 4,
  MAGMA_SEA: 5,
  HELL: 6,
} as const;
export type StratumLayer = (typeof StratumLayer)[keyof typeof StratumLayer];

const TILE_META_AQUIFER_SHIFT = 1;
const TILE_META_AQUIFER_MASK = 0x03 << TILE_META_AQUIFER_SHIFT;
export const TILE_META_STRATUM_SHIFT = 4;
export const TILE_META_STRATUM_MASK = 0x07 << TILE_META_STRATUM_SHIFT;

export const LiquidKind = {
  NONE: 0,
  WATER: 1,
  MAGMA: 2,
} as const;
export type LiquidKind = (typeof LiquidKind)[keyof typeof LiquidKind];

export const TEMP_FREEZE = 900;
export const TEMP_AMBIENT = 1000;
export const TEMP_BOIL = 1200;
export const TEMP_IGNITE = 1600;
export const TEMP_FIRE = 1800;
export const TEMP_MAGMA = 2500;

export const SpatterFlag = {
  NONE: 0,
  MUD: 1,
  BLOOD: 2,
  VOMIT: 3,
} as const;
export type SpatterFlag = (typeof SpatterFlag)[keyof typeof SpatterFlag];

export const CHUNK_COLUMN_SPECS = [
  { name: "materialId", dtype: "u16" },
  { name: "tileShape", dtype: "u8" },
  { name: "liquidDepth", dtype: "u8" },
  { name: "liquidKind", dtype: "u8" },
  { name: "temperature", dtype: "u16" },
  { name: "designationFlags", dtype: "u8" },
  { name: "tileFlags", dtype: "u8" },
  { name: "spatterFlag", dtype: "u8" },
  { name: "tileMeta", dtype: "u8" },
] as const satisfies readonly ColumnSpec[];

export type ChunkColumns = ColumnsFromSpecs<typeof CHUNK_COLUMN_SPECS>;

export interface VoxelGrid {
  readonly width: number;
  readonly height: number;
  readonly depth: number;
  readonly tileCount: number;
  readonly chunksX: number;
  readonly chunksY: number;
  readonly chunksZ: number;
  readonly chunksXY: number;
  readonly sliceArea: number;
  readonly widthMask: number;
  readonly widthShift: number;
  readonly heightMask: number;
  readonly heightShift: number;
  readonly xyShift: number;
  readonly chunks: ChunkColumns[];
}

export function createVoxelGrid(width: number, height: number, depth: number): VoxelGrid {
  if (
    !Number.isInteger(width) ||
    width <= 0 ||
    !Number.isInteger(height) ||
    height <= 0 ||
    !Number.isInteger(depth) ||
    depth <= 0
  ) {
    throw new RangeError(
      `Grid dimensions must be positive integers, got ${width}x${height}x${depth}`,
    );
  }
  const chunksX = Math.ceil(width / CHUNK_SIZE);
  const chunksY = Math.ceil(height / CHUNK_SIZE);
  const chunksZ = Math.ceil(depth / CHUNK_SIZE);
  const chunksXY = chunksX * chunksY;
  const sliceArea = width * height;
  const isPow2W = (width & (width - 1)) === 0;
  const isPow2H = (height & (height - 1)) === 0;
  const widthMask = isPow2W ? width - 1 : -1;
  const widthShift = isPow2W ? 31 - Math.clz32(width) : 0;
  const heightMask = isPow2H ? height - 1 : -1;
  const heightShift = isPow2H ? 31 - Math.clz32(height) : 0;
  const xyShift = isPow2W && isPow2H ? widthShift + heightShift : 0;
  const totalChunks = chunksXY * chunksZ;
  const chunks: ChunkColumns[] = [];
  for (let i = 0; i < totalChunks; i++) {
    const chunk = allocateColumnsFromSpecs(CHUNK_COLUMN_SPECS, CHUNK_VOLUME);
    chunk.temperature.fill(TEMP_AMBIENT);
    chunks.push(chunk);
  }
  return {
    width,
    height,
    depth,
    tileCount: sliceArea * depth,
    chunksX,
    chunksY,
    chunksZ,
    chunksXY,
    sliceArea,
    widthMask,
    widthShift,
    heightMask,
    heightShift,
    xyShift,
    chunks,
  };
}

export function inBounds(grid: VoxelGrid, x: number, y: number, z: number): boolean {
  return x >= 0 && x < grid.width && y >= 0 && y < grid.height && z >= 0 && z < grid.depth;
}

export function coordsToIndex(grid: VoxelGrid, x: number, y: number, z: number): TileIndex {
  return asTileIndex(x + y * grid.width + z * grid.sliceArea);
}

export function indexToX(grid: VoxelGrid, idx: TileIndex): number {
  return grid.widthMask >= 0 ? idx & grid.widthMask : idx % grid.width;
}

export function indexToY(grid: VoxelGrid, idx: TileIndex): number {
  if (grid.widthMask >= 0 && grid.heightMask >= 0) {
    return (idx >>> grid.widthShift) & grid.heightMask;
  }
  return ((idx / grid.width) | 0) % grid.height;
}

export function indexToZ(grid: VoxelGrid, idx: TileIndex): number {
  if (grid.widthMask >= 0 && grid.heightMask >= 0) {
    return idx >>> grid.xyShift;
  }
  return (idx / grid.sliceArea) | 0;
}

export function chunkOffsetForCoords(x: number, y: number, z: number): number {
  return (x & 15) + ((y & 15) << 4) + ((z & 15) << 8);
}

export function getChunkAtCoords(grid: VoxelGrid, x: number, y: number, z: number): ChunkColumns {
  if (x < 0 || x >= grid.width || y < 0 || y >= grid.height || z < 0 || z >= grid.depth) {
    throw new RangeError(
      `Tile coordinate out of bounds: (${x}, ${y}, ${z}) in ${grid.width}x${grid.height}x${grid.depth}`,
    );
  }
  const chunkIndex = (x >> 4) + (y >> 4) * grid.chunksX + (z >> 4) * grid.chunksXY;
  const chunk = grid.chunks[chunkIndex];
  if (chunk === undefined) {
    throw new RangeError(`Missing chunk index ${chunkIndex}`);
  }
  return chunk;
}

export function getTileShape(grid: VoxelGrid, x: number, y: number, z: number): TileShape {
  const chunk = getChunkAtCoords(grid, x, y, z);
  return (chunk.tileShape[(x & 15) + ((y & 15) << 4) + ((z & 15) << 8)] ?? 0) as TileShape;
}

export function getTileShapeAt(grid: VoxelGrid, idx: TileIndex): TileShape {
  const x = indexToX(grid, idx);
  const y = indexToY(grid, idx);
  const z = indexToZ(grid, idx);
  const chunk = getChunkAtCoords(grid, x, y, z);
  return (chunk.tileShape[(x & 15) + ((y & 15) << 4) + ((z & 15) << 8)] ?? 0) as TileShape;
}

export function getTileMaterial(grid: VoxelGrid, x: number, y: number, z: number): MaterialId {
  const chunk = getChunkAtCoords(grid, x, y, z);
  return asMaterialId(chunk.materialId[(x & 15) + ((y & 15) << 4) + ((z & 15) << 8)] ?? 0);
}

export function getTileMaterialAt(grid: VoxelGrid, idx: TileIndex): MaterialId {
  const x = indexToX(grid, idx);
  const y = indexToY(grid, idx);
  const z = indexToZ(grid, idx);
  const chunk = getChunkAtCoords(grid, x, y, z);
  return asMaterialId(chunk.materialId[(x & 15) + ((y & 15) << 4) + ((z & 15) << 8)] ?? 0);
}

export function getTileLiquid(grid: VoxelGrid, x: number, y: number, z: number): number {
  const chunk = getChunkAtCoords(grid, x, y, z);
  return chunk.liquidDepth[(x & 15) + ((y & 15) << 4) + ((z & 15) << 8)] ?? 0;
}

export function getTileDesignation(
  grid: VoxelGrid,
  x: number,
  y: number,
  z: number,
): DesignationFlag {
  const chunk = getChunkAtCoords(grid, x, y, z);
  return (chunk.designationFlags[(x & 15) + ((y & 15) << 4) + ((z & 15) << 8)] ??
    0) as DesignationFlag;
}

export function getTileDesignationAt(grid: VoxelGrid, idx: TileIndex): DesignationFlag {
  const x = indexToX(grid, idx);
  const y = indexToY(grid, idx);
  const z = indexToZ(grid, idx);
  const chunk = getChunkAtCoords(grid, x, y, z);
  return (chunk.designationFlags[(x & 15) + ((y & 15) << 4) + ((z & 15) << 8)] ??
    0) as DesignationFlag;
}

export function setTileDesignationAt(grid: VoxelGrid, idx: TileIndex, flag: DesignationFlag): void {
  const x = indexToX(grid, idx);
  const y = indexToY(grid, idx);
  const z = indexToZ(grid, idx);
  const chunk = getChunkAtCoords(grid, x, y, z);
  chunk.designationFlags[(x & 15) + ((y & 15) << 4) + ((z & 15) << 8)] = flag;
}

export function getTileFlags(grid: VoxelGrid, x: number, y: number, z: number): number {
  const chunk = getChunkAtCoords(grid, x, y, z);
  return chunk.tileFlags[(x & 15) + ((y & 15) << 4) + ((z & 15) << 8)] ?? 0;
}

export function getTileFlagsAt(grid: VoxelGrid, idx: TileIndex): number {
  const x = indexToX(grid, idx);
  const y = indexToY(grid, idx);
  const z = indexToZ(grid, idx);
  const chunk = getChunkAtCoords(grid, x, y, z);
  return chunk.tileFlags[(x & 15) + ((y & 15) << 4) + ((z & 15) << 8)] ?? 0;
}

export function setTileFlagsAt(grid: VoxelGrid, idx: TileIndex, flags: number): void {
  const x = indexToX(grid, idx);
  const y = indexToY(grid, idx);
  const z = indexToZ(grid, idx);
  const chunk = getChunkAtCoords(grid, x, y, z);
  chunk.tileFlags[(x & 15) + ((y & 15) << 4) + ((z & 15) << 8)] = flags & 0xff;
}

export function getTileMeta(grid: VoxelGrid, x: number, y: number, z: number): number {
  const chunk = getChunkAtCoords(grid, x, y, z);
  return chunk.tileMeta[(x & 15) + ((y & 15) << 4) + ((z & 15) << 8)] ?? 0;
}

export function getTileMetaAt(grid: VoxelGrid, idx: TileIndex): number {
  const x = indexToX(grid, idx);
  const y = indexToY(grid, idx);
  const z = indexToZ(grid, idx);
  const chunk = getChunkAtCoords(grid, x, y, z);
  return chunk.tileMeta[(x & 15) + ((y & 15) << 4) + ((z & 15) << 8)] ?? 0;
}

export function setTileMetaAt(grid: VoxelGrid, idx: TileIndex, meta: number): void {
  const x = indexToX(grid, idx);
  const y = indexToY(grid, idx);
  const z = indexToZ(grid, idx);
  const chunk = getChunkAtCoords(grid, x, y, z);
  chunk.tileMeta[(x & 15) + ((y & 15) << 4) + ((z & 15) << 8)] = meta & 0xff;
}

export function isTileRevealed(grid: VoxelGrid, x: number, y: number, z: number): boolean {
  const chunk = getChunkAtCoords(grid, x, y, z);
  return (
    ((chunk.tileMeta[(x & 15) + ((y & 15) << 4) + ((z & 15) << 8)] ?? 0) &
      TileMetaFlag.REVEALED) !==
    0
  );
}

export function isTileRevealedAt(grid: VoxelGrid, idx: TileIndex): boolean {
  const x = indexToX(grid, idx);
  const y = indexToY(grid, idx);
  const z = indexToZ(grid, idx);
  const chunk = getChunkAtCoords(grid, x, y, z);
  return (
    ((chunk.tileMeta[(x & 15) + ((y & 15) << 4) + ((z & 15) << 8)] ?? 0) &
      TileMetaFlag.REVEALED) !==
    0
  );
}

export function setTileRevealed(
  grid: VoxelGrid,
  x: number,
  y: number,
  z: number,
  revealed: boolean,
): void {
  const chunk = getChunkAtCoords(grid, x, y, z);
  const offset = (x & 15) + ((y & 15) << 4) + ((z & 15) << 8);
  const cur = chunk.tileMeta[offset] ?? 0;
  chunk.tileMeta[offset] = revealed ? cur | TileMetaFlag.REVEALED : cur & ~TileMetaFlag.REVEALED;
}

export function setTileRevealedAt(grid: VoxelGrid, idx: TileIndex, revealed: boolean): void {
  const x = indexToX(grid, idx);
  const y = indexToY(grid, idx);
  const z = indexToZ(grid, idx);
  const chunk = getChunkAtCoords(grid, x, y, z);
  const offset = (x & 15) + ((y & 15) << 4) + ((z & 15) << 8);
  const cur = chunk.tileMeta[offset] ?? 0;
  chunk.tileMeta[offset] = revealed ? cur | TileMetaFlag.REVEALED : cur & ~TileMetaFlag.REVEALED;
}

export function getTileAquifer(grid: VoxelGrid, x: number, y: number, z: number): AquiferKind {
  const chunk = getChunkAtCoords(grid, x, y, z);
  const offset = (x & 15) + ((y & 15) << 4) + ((z & 15) << 8);
  return (((chunk.tileMeta[offset] ?? 0) & TILE_META_AQUIFER_MASK) >>>
    TILE_META_AQUIFER_SHIFT) as AquiferKind;
}

export function getTileAquiferAt(grid: VoxelGrid, idx: TileIndex): AquiferKind {
  const x = indexToX(grid, idx);
  const y = indexToY(grid, idx);
  const z = indexToZ(grid, idx);
  const chunk = getChunkAtCoords(grid, x, y, z);
  const offset = (x & 15) + ((y & 15) << 4) + ((z & 15) << 8);
  return (((chunk.tileMeta[offset] ?? 0) & TILE_META_AQUIFER_MASK) >>>
    TILE_META_AQUIFER_SHIFT) as AquiferKind;
}

export function setTileAquifer(
  grid: VoxelGrid,
  x: number,
  y: number,
  z: number,
  kind: AquiferKind,
): void {
  const chunk = getChunkAtCoords(grid, x, y, z);
  const offset = (x & 15) + ((y & 15) << 4) + ((z & 15) << 8);
  const cur = chunk.tileMeta[offset] ?? 0;
  chunk.tileMeta[offset] =
    (cur & ~TILE_META_AQUIFER_MASK) | ((kind & 0x03) << TILE_META_AQUIFER_SHIFT);
}

export function setTileAquiferAt(grid: VoxelGrid, idx: TileIndex, kind: AquiferKind): void {
  const x = indexToX(grid, idx);
  const y = indexToY(grid, idx);
  const z = indexToZ(grid, idx);
  const chunk = getChunkAtCoords(grid, x, y, z);
  const offset = (x & 15) + ((y & 15) << 4) + ((z & 15) << 8);
  const cur = chunk.tileMeta[offset] ?? 0;
  chunk.tileMeta[offset] =
    (cur & ~TILE_META_AQUIFER_MASK) | ((kind & 0x03) << TILE_META_AQUIFER_SHIFT);
}

export function isTilePrioritySeal(grid: VoxelGrid, x: number, y: number, z: number): boolean {
  const chunk = getChunkAtCoords(grid, x, y, z);
  return (
    ((chunk.tileMeta[(x & 15) + ((y & 15) << 4) + ((z & 15) << 8)] ?? 0) &
      TileMetaFlag.PRIORITY_SEAL) !==
    0
  );
}

export function isTilePrioritySealAt(grid: VoxelGrid, idx: TileIndex): boolean {
  const x = indexToX(grid, idx);
  const y = indexToY(grid, idx);
  const z = indexToZ(grid, idx);
  const chunk = getChunkAtCoords(grid, x, y, z);
  return (
    ((chunk.tileMeta[(x & 15) + ((y & 15) << 4) + ((z & 15) << 8)] ?? 0) &
      TileMetaFlag.PRIORITY_SEAL) !==
    0
  );
}

export function setTilePrioritySeal(
  grid: VoxelGrid,
  x: number,
  y: number,
  z: number,
  priority: boolean,
): void {
  const chunk = getChunkAtCoords(grid, x, y, z);
  const offset = (x & 15) + ((y & 15) << 4) + ((z & 15) << 8);
  const cur = chunk.tileMeta[offset] ?? 0;
  chunk.tileMeta[offset] = priority
    ? cur | TileMetaFlag.PRIORITY_SEAL
    : cur & ~TileMetaFlag.PRIORITY_SEAL;
}

export function setTilePrioritySealAt(grid: VoxelGrid, idx: TileIndex, priority: boolean): void {
  const x = indexToX(grid, idx);
  const y = indexToY(grid, idx);
  const z = indexToZ(grid, idx);
  const chunk = getChunkAtCoords(grid, x, y, z);
  const offset = (x & 15) + ((y & 15) << 4) + ((z & 15) << 8);
  const cur = chunk.tileMeta[offset] ?? 0;
  chunk.tileMeta[offset] = priority
    ? cur | TileMetaFlag.PRIORITY_SEAL
    : cur & ~TileMetaFlag.PRIORITY_SEAL;
}

export function getTileStratumLayer(
  grid: VoxelGrid,
  x: number,
  y: number,
  z: number,
): StratumLayer {
  const chunk = getChunkAtCoords(grid, x, y, z);
  const offset = (x & 15) + ((y & 15) << 4) + ((z & 15) << 8);
  return (((chunk.tileMeta[offset] ?? 0) & TILE_META_STRATUM_MASK) >>>
    TILE_META_STRATUM_SHIFT) as StratumLayer;
}

export function getTileStratumLayerAt(grid: VoxelGrid, idx: TileIndex): StratumLayer {
  const x = indexToX(grid, idx);
  const y = indexToY(grid, idx);
  const z = indexToZ(grid, idx);
  const chunk = getChunkAtCoords(grid, x, y, z);
  const offset = (x & 15) + ((y & 15) << 4) + ((z & 15) << 8);
  return (((chunk.tileMeta[offset] ?? 0) & TILE_META_STRATUM_MASK) >>>
    TILE_META_STRATUM_SHIFT) as StratumLayer;
}

export function setTileStratumLayer(
  grid: VoxelGrid,
  x: number,
  y: number,
  z: number,
  layer: StratumLayer,
): void {
  const chunk = getChunkAtCoords(grid, x, y, z);
  const offset = (x & 15) + ((y & 15) << 4) + ((z & 15) << 8);
  const cur = chunk.tileMeta[offset] ?? 0;
  chunk.tileMeta[offset] =
    (cur & ~TILE_META_STRATUM_MASK) | ((layer & 0x07) << TILE_META_STRATUM_SHIFT);
}

export function setTileStratumLayerAt(grid: VoxelGrid, idx: TileIndex, layer: StratumLayer): void {
  const x = indexToX(grid, idx);
  const y = indexToY(grid, idx);
  const z = indexToZ(grid, idx);
  const chunk = getChunkAtCoords(grid, x, y, z);
  const offset = (x & 15) + ((y & 15) << 4) + ((z & 15) << 8);
  const cur = chunk.tileMeta[offset] ?? 0;
  chunk.tileMeta[offset] =
    (cur & ~TILE_META_STRATUM_MASK) | ((layer & 0x07) << TILE_META_STRATUM_SHIFT);
}

export function isTileFortOwned(grid: VoxelGrid, x: number, y: number, z: number): boolean {
  const chunk = getChunkAtCoords(grid, x, y, z);
  return (
    ((chunk.tileMeta[(x & 15) + ((y & 15) << 4) + ((z & 15) << 8)] ?? 0) &
      TileMetaFlag.FORT_OWNED) !==
    0
  );
}

export function isTileFortOwnedAt(grid: VoxelGrid, idx: TileIndex): boolean {
  const x = indexToX(grid, idx);
  const y = indexToY(grid, idx);
  const z = indexToZ(grid, idx);
  const chunk = getChunkAtCoords(grid, x, y, z);
  return (
    ((chunk.tileMeta[(x & 15) + ((y & 15) << 4) + ((z & 15) << 8)] ?? 0) &
      TileMetaFlag.FORT_OWNED) !==
    0
  );
}

export function setTileFortOwned(
  grid: VoxelGrid,
  x: number,
  y: number,
  z: number,
  owned: boolean,
): void {
  const chunk = getChunkAtCoords(grid, x, y, z);
  const offset = (x & 15) + ((y & 15) << 4) + ((z & 15) << 8);
  const cur = chunk.tileMeta[offset] ?? 0;
  chunk.tileMeta[offset] = owned ? cur | TileMetaFlag.FORT_OWNED : cur & ~TileMetaFlag.FORT_OWNED;
}

export function setTileFortOwnedAt(grid: VoxelGrid, idx: TileIndex, owned: boolean): void {
  const x = indexToX(grid, idx);
  const y = indexToY(grid, idx);
  const z = indexToZ(grid, idx);
  const chunk = getChunkAtCoords(grid, x, y, z);
  const offset = (x & 15) + ((y & 15) << 4) + ((z & 15) << 8);
  const cur = chunk.tileMeta[offset] ?? 0;
  chunk.tileMeta[offset] = owned ? cur | TileMetaFlag.FORT_OWNED : cur & ~TileMetaFlag.FORT_OWNED;
}

export function getTileSpatter(grid: VoxelGrid, x: number, y: number, z: number): SpatterFlag {
  const chunk = getChunkAtCoords(grid, x, y, z);
  return (chunk.spatterFlag[(x & 15) + ((y & 15) << 4) + ((z & 15) << 8)] ?? 0) as SpatterFlag;
}

export function getTileSpatterAt(grid: VoxelGrid, idx: TileIndex): SpatterFlag {
  const x = indexToX(grid, idx);
  const y = indexToY(grid, idx);
  const z = indexToZ(grid, idx);
  const chunk = getChunkAtCoords(grid, x, y, z);
  return (chunk.spatterFlag[(x & 15) + ((y & 15) << 4) + ((z & 15) << 8)] ?? 0) as SpatterFlag;
}

export function setTileSpatter(
  grid: VoxelGrid,
  x: number,
  y: number,
  z: number,
  spatter: SpatterFlag,
): void {
  const chunk = getChunkAtCoords(grid, x, y, z);
  chunk.spatterFlag[(x & 15) + ((y & 15) << 4) + ((z & 15) << 8)] = spatter;
}

export function getTileLiquidKind(grid: VoxelGrid, x: number, y: number, z: number): LiquidKind {
  const chunk = getChunkAtCoords(grid, x, y, z);
  return (chunk.liquidKind[(x & 15) + ((y & 15) << 4) + ((z & 15) << 8)] ?? 0) as LiquidKind;
}

export function getTileLiquidKindAt(grid: VoxelGrid, idx: TileIndex): LiquidKind {
  const x = indexToX(grid, idx);
  const y = indexToY(grid, idx);
  const z = indexToZ(grid, idx);
  const chunk = getChunkAtCoords(grid, x, y, z);
  return (chunk.liquidKind[(x & 15) + ((y & 15) << 4) + ((z & 15) << 8)] ?? 0) as LiquidKind;
}

export function getTileTemperature(grid: VoxelGrid, x: number, y: number, z: number): number {
  const chunk = getChunkAtCoords(grid, x, y, z);
  return chunk.temperature[(x & 15) + ((y & 15) << 4) + ((z & 15) << 8)] ?? 0;
}

export function getTileTemperatureAt(grid: VoxelGrid, idx: TileIndex): number {
  const x = indexToX(grid, idx);
  const y = indexToY(grid, idx);
  const z = indexToZ(grid, idx);
  const chunk = getChunkAtCoords(grid, x, y, z);
  return chunk.temperature[(x & 15) + ((y & 15) << 4) + ((z & 15) << 8)] ?? 0;
}

export function setTileTemperatureAt(grid: VoxelGrid, idx: TileIndex, temp: number): void {
  const x = indexToX(grid, idx);
  const y = indexToY(grid, idx);
  const z = indexToZ(grid, idx);
  const chunk = getChunkAtCoords(grid, x, y, z);
  chunk.temperature[(x & 15) + ((y & 15) << 4) + ((z & 15) << 8)] = Math.max(
    0,
    Math.min(65535, temp | 0),
  );
}

export function setTileLiquid(
  grid: VoxelGrid,
  x: number,
  y: number,
  z: number,
  depth: number,
  kind: LiquidKind = LiquidKind.WATER,
): void {
  const chunk = getChunkAtCoords(grid, x, y, z);
  const offset = (x & 15) + ((y & 15) << 4) + ((z & 15) << 8);
  const shape = (chunk.tileShape[offset] ?? 0) as TileShape;
  const flags = chunk.tileFlags[offset] ?? 0;
  const clamped = Math.max(0, Math.min(7, depth | 0));
  if (
    shape === TileShape.SOLID_WALL ||
    (flags & TileFlag.BARRIER_BLOCKS_FLUID) !== 0 ||
    clamped === 0
  ) {
    chunk.liquidDepth[offset] = 0;
    chunk.liquidKind[offset] = LiquidKind.NONE;
    return;
  }
  chunk.liquidDepth[offset] = clamped;
  chunk.liquidKind[offset] = kind === LiquidKind.NONE ? LiquidKind.WATER : kind;
}

export function getTileLiquidAt(grid: VoxelGrid, idx: TileIndex): number {
  const x = indexToX(grid, idx);
  const y = indexToY(grid, idx);
  const z = indexToZ(grid, idx);
  const chunk = getChunkAtCoords(grid, x, y, z);
  return chunk.liquidDepth[(x & 15) + ((y & 15) << 4) + ((z & 15) << 8)] ?? 0;
}

export function isWalkableShape(shape: TileShape): boolean {
  return shape >= TileShape.FLOOR;
}

export function isTileWalkable(grid: VoxelGrid, x: number, y: number, z: number): boolean {
  if (x < 0 || x >= grid.width || y < 0 || y >= grid.height || z < 0 || z >= grid.depth) {
    return false;
  }
  const chunk = grid.chunks[(x >> 4) + (y >> 4) * grid.chunksX + (z >> 4) * grid.chunksXY];
  if (chunk === undefined) return false;
  const offset = (x & 15) + ((y & 15) << 4) + ((z & 15) << 8);
  const flags = chunk.tileFlags[offset] ?? 0;
  if ((flags & TileFlag.BARRIER_BLOCKS_MOVE) !== 0) return false;
  const shape = (chunk.tileShape[offset] ?? 0) as TileShape;
  return (
    shape >= TileShape.FLOOR ||
    (shape === TileShape.OPEN_SPACE && (flags & TileFlag.BRIDGE_FLOOR) !== 0)
  );
}

export function isTileWalkableAt(grid: VoxelGrid, idx: TileIndex): boolean {
  const x = indexToX(grid, idx);
  const y = indexToY(grid, idx);
  const z = indexToZ(grid, idx);
  const chunk = getChunkAtCoords(grid, x, y, z);
  const offset = (x & 15) + ((y & 15) << 4) + ((z & 15) << 8);
  const flags = chunk.tileFlags[offset] ?? 0;
  if ((flags & TileFlag.BARRIER_BLOCKS_MOVE) !== 0) return false;
  const shape = (chunk.tileShape[offset] ?? 0) as TileShape;
  return (
    shape >= TileShape.FLOOR ||
    (shape === TileShape.OPEN_SPACE && (flags & TileFlag.BRIDGE_FLOOR) !== 0)
  );
}

export function setTileGeometry(
  grid: VoxelGrid,
  x: number,
  y: number,
  z: number,
  shape: TileShape,
  materialId: MaterialId,
  naturalFlag?: boolean,
): void {
  const chunk = getChunkAtCoords(grid, x, y, z);
  const offset = (x & 15) + ((y & 15) << 4) + ((z & 15) << 8);
  chunk.tileShape[offset] = shape;

  if (shape === TileShape.OPEN_SPACE) {
    chunk.materialId[offset] = MAT_AIR;
  } else {
    chunk.materialId[offset] = materialId;
  }

  let flags = chunk.tileFlags[offset] ?? 0;
  if (shape === TileShape.SOLID_WALL) {
    flags |= TileFlag.BLOCKS_SIGHT;
    chunk.liquidDepth[offset] = 0;
    chunk.liquidKind[offset] = LiquidKind.NONE;
  } else if ((flags & TileFlag.BARRIER_BLOCKS_FLUID) === 0) {
    flags &= ~TileFlag.BLOCKS_SIGHT;
  }
  if (naturalFlag === true) {
    flags |= TileFlag.NATURAL;
  } else if (naturalFlag === false) {
    flags &= ~TileFlag.NATURAL;
  }
  chunk.tileFlags[offset] = flags;

  // Keep HAS_RAMP_BELOW synchronized on the tile directly above (x, y, z + 1)
  if (z + 1 < grid.depth) {
    const aboveChunk = getChunkAtCoords(grid, x, y, z + 1);
    const aboveOffset = (x & 15) + ((y & 15) << 4) + (((z + 1) & 15) << 8);
    let aboveFlags = aboveChunk.tileFlags[aboveOffset] ?? 0;
    if (shape === TileShape.RAMP_UP) {
      aboveFlags |= TileFlag.HAS_RAMP_BELOW;
    } else {
      aboveFlags &= ~TileFlag.HAS_RAMP_BELOW;
    }
    aboveChunk.tileFlags[aboveOffset] = aboveFlags;
  }
}

export function hasStairUp(shape: TileShape): boolean {
  return shape === TileShape.STAIR_UP || shape === TileShape.STAIR_UP_DOWN;
}

export function hasStairDown(shape: TileShape): boolean {
  return shape === TileShape.STAIR_DOWN || shape === TileShape.STAIR_UP_DOWN;
}
