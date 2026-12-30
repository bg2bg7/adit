import { asMaterialId, asTileIndex, MAT_AIR, type MaterialId, type TileIndex } from "@adit/raws";
import { getU8, getU16 } from "./soa/access";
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
const TILE_META_STRATUM_SHIFT = 4;
const TILE_META_STRATUM_MASK = 0x07 << TILE_META_STRATUM_SHIFT;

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
  const totalChunks = chunksX * chunksY * chunksZ;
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
    tileCount: width * height * depth,
    chunksX,
    chunksY,
    chunksZ,
    chunks,
  };
}

export function inBounds(grid: VoxelGrid, x: number, y: number, z: number): boolean {
  return x >= 0 && x < grid.width && y >= 0 && y < grid.height && z >= 0 && z < grid.depth;
}

export function coordsToIndex(grid: VoxelGrid, x: number, y: number, z: number): TileIndex {
  return asTileIndex(x + y * grid.width + z * grid.width * grid.height);
}

export function indexToX(grid: VoxelGrid, idx: TileIndex): number {
  return idx % grid.width;
}

export function indexToY(grid: VoxelGrid, idx: TileIndex): number {
  return Math.floor(idx / grid.width) % grid.height;
}

export function indexToZ(grid: VoxelGrid, idx: TileIndex): number {
  return Math.floor(idx / (grid.width * grid.height));
}

function resolveChunkAndOffset(
  grid: VoxelGrid,
  x: number,
  y: number,
  z: number,
): { readonly chunk: ChunkColumns; readonly offset: number } {
  if (!inBounds(grid, x, y, z)) {
    throw new RangeError(
      `Tile coordinate out of bounds: (${x}, ${y}, ${z}) in ${grid.width}x${grid.height}x${grid.depth}`,
    );
  }
  const cx = x >> 4;
  const cy = y >> 4;
  const cz = z >> 4;
  const lx = x & 15;
  const ly = y & 15;
  const lz = z & 15;
  const chunkIndex = cx + cy * grid.chunksX + cz * grid.chunksX * grid.chunksY;
  const chunk = grid.chunks[chunkIndex];
  if (chunk === undefined) {
    throw new RangeError(`Missing chunk index ${chunkIndex}`);
  }
  const offset = lx + (ly << 4) + (lz << 8);
  return { chunk, offset };
}

function resolveByIndex(
  grid: VoxelGrid,
  idx: TileIndex,
): {
  readonly chunk: ChunkColumns;
  readonly offset: number;
  readonly x: number;
  readonly y: number;
  readonly z: number;
} {
  const x = indexToX(grid, idx);
  const y = indexToY(grid, idx);
  const z = indexToZ(grid, idx);
  const { chunk, offset } = resolveChunkAndOffset(grid, x, y, z);
  return { chunk, offset, x, y, z };
}

export function getTileShape(grid: VoxelGrid, x: number, y: number, z: number): TileShape {
  const { chunk, offset } = resolveChunkAndOffset(grid, x, y, z);
  return getU8(chunk.tileShape, offset) as TileShape;
}

export function getTileShapeAt(grid: VoxelGrid, idx: TileIndex): TileShape {
  const { chunk, offset } = resolveByIndex(grid, idx);
  return getU8(chunk.tileShape, offset) as TileShape;
}

export function getTileMaterial(grid: VoxelGrid, x: number, y: number, z: number): MaterialId {
  const { chunk, offset } = resolveChunkAndOffset(grid, x, y, z);
  return asMaterialId(getU16(chunk.materialId, offset));
}

export function getTileMaterialAt(grid: VoxelGrid, idx: TileIndex): MaterialId {
  const { chunk, offset } = resolveByIndex(grid, idx);
  return asMaterialId(getU16(chunk.materialId, offset));
}

export function getTileLiquid(grid: VoxelGrid, x: number, y: number, z: number): number {
  const { chunk, offset } = resolveChunkAndOffset(grid, x, y, z);
  return getU8(chunk.liquidDepth, offset);
}

export function getTileDesignation(
  grid: VoxelGrid,
  x: number,
  y: number,
  z: number,
): DesignationFlag {
  const { chunk, offset } = resolveChunkAndOffset(grid, x, y, z);
  return getU8(chunk.designationFlags, offset) as DesignationFlag;
}

export function getTileDesignationAt(grid: VoxelGrid, idx: TileIndex): DesignationFlag {
  const { chunk, offset } = resolveByIndex(grid, idx);
  return getU8(chunk.designationFlags, offset) as DesignationFlag;
}

export function setTileDesignationAt(grid: VoxelGrid, idx: TileIndex, flag: DesignationFlag): void {
  const { chunk, offset } = resolveByIndex(grid, idx);
  chunk.designationFlags[offset] = flag;
}

export function getTileFlags(grid: VoxelGrid, x: number, y: number, z: number): number {
  const { chunk, offset } = resolveChunkAndOffset(grid, x, y, z);
  return getU8(chunk.tileFlags, offset);
}

export function getTileFlagsAt(grid: VoxelGrid, idx: TileIndex): number {
  const { chunk, offset } = resolveByIndex(grid, idx);
  return getU8(chunk.tileFlags, offset);
}

export function setTileFlagsAt(grid: VoxelGrid, idx: TileIndex, flags: number): void {
  const { chunk, offset } = resolveByIndex(grid, idx);
  chunk.tileFlags[offset] = flags & 0xff;
}

export function getTileMeta(grid: VoxelGrid, x: number, y: number, z: number): number {
  const { chunk, offset } = resolveChunkAndOffset(grid, x, y, z);
  return getU8(chunk.tileMeta, offset);
}

export function getTileMetaAt(grid: VoxelGrid, idx: TileIndex): number {
  const { chunk, offset } = resolveByIndex(grid, idx);
  return getU8(chunk.tileMeta, offset);
}

export function setTileMetaAt(grid: VoxelGrid, idx: TileIndex, meta: number): void {
  const { chunk, offset } = resolveByIndex(grid, idx);
  chunk.tileMeta[offset] = meta & 0xff;
}

export function isTileRevealed(grid: VoxelGrid, x: number, y: number, z: number): boolean {
  const { chunk, offset } = resolveChunkAndOffset(grid, x, y, z);
  return (getU8(chunk.tileMeta, offset) & TileMetaFlag.REVEALED) !== 0;
}

export function isTileRevealedAt(grid: VoxelGrid, idx: TileIndex): boolean {
  const { chunk, offset } = resolveByIndex(grid, idx);
  return (getU8(chunk.tileMeta, offset) & TileMetaFlag.REVEALED) !== 0;
}

export function setTileRevealed(
  grid: VoxelGrid,
  x: number,
  y: number,
  z: number,
  revealed: boolean,
): void {
  const { chunk, offset } = resolveChunkAndOffset(grid, x, y, z);
  const cur = getU8(chunk.tileMeta, offset);
  chunk.tileMeta[offset] = revealed ? cur | TileMetaFlag.REVEALED : cur & ~TileMetaFlag.REVEALED;
}

export function setTileRevealedAt(grid: VoxelGrid, idx: TileIndex, revealed: boolean): void {
  const { chunk, offset } = resolveByIndex(grid, idx);
  const cur = getU8(chunk.tileMeta, offset);
  chunk.tileMeta[offset] = revealed ? cur | TileMetaFlag.REVEALED : cur & ~TileMetaFlag.REVEALED;
}

export function getTileAquifer(grid: VoxelGrid, x: number, y: number, z: number): AquiferKind {
  const { chunk, offset } = resolveChunkAndOffset(grid, x, y, z);
  return ((getU8(chunk.tileMeta, offset) & TILE_META_AQUIFER_MASK) >>>
    TILE_META_AQUIFER_SHIFT) as AquiferKind;
}

export function getTileAquiferAt(grid: VoxelGrid, idx: TileIndex): AquiferKind {
  const { chunk, offset } = resolveByIndex(grid, idx);
  return ((getU8(chunk.tileMeta, offset) & TILE_META_AQUIFER_MASK) >>>
    TILE_META_AQUIFER_SHIFT) as AquiferKind;
}

export function setTileAquifer(
  grid: VoxelGrid,
  x: number,
  y: number,
  z: number,
  kind: AquiferKind,
): void {
  const { chunk, offset } = resolveChunkAndOffset(grid, x, y, z);
  const cur = getU8(chunk.tileMeta, offset);
  chunk.tileMeta[offset] =
    (cur & ~TILE_META_AQUIFER_MASK) | ((kind & 0x03) << TILE_META_AQUIFER_SHIFT);
}

export function setTileAquiferAt(grid: VoxelGrid, idx: TileIndex, kind: AquiferKind): void {
  const { chunk, offset } = resolveByIndex(grid, idx);
  const cur = getU8(chunk.tileMeta, offset);
  chunk.tileMeta[offset] =
    (cur & ~TILE_META_AQUIFER_MASK) | ((kind & 0x03) << TILE_META_AQUIFER_SHIFT);
}

export function isTilePrioritySeal(grid: VoxelGrid, x: number, y: number, z: number): boolean {
  const { chunk, offset } = resolveChunkAndOffset(grid, x, y, z);
  return (getU8(chunk.tileMeta, offset) & TileMetaFlag.PRIORITY_SEAL) !== 0;
}

export function isTilePrioritySealAt(grid: VoxelGrid, idx: TileIndex): boolean {
  const { chunk, offset } = resolveByIndex(grid, idx);
  return (getU8(chunk.tileMeta, offset) & TileMetaFlag.PRIORITY_SEAL) !== 0;
}

export function setTilePrioritySeal(
  grid: VoxelGrid,
  x: number,
  y: number,
  z: number,
  priority: boolean,
): void {
  const { chunk, offset } = resolveChunkAndOffset(grid, x, y, z);
  const cur = getU8(chunk.tileMeta, offset);
  chunk.tileMeta[offset] = priority
    ? cur | TileMetaFlag.PRIORITY_SEAL
    : cur & ~TileMetaFlag.PRIORITY_SEAL;
}

export function setTilePrioritySealAt(grid: VoxelGrid, idx: TileIndex, priority: boolean): void {
  const { chunk, offset } = resolveByIndex(grid, idx);
  const cur = getU8(chunk.tileMeta, offset);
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
  const { chunk, offset } = resolveChunkAndOffset(grid, x, y, z);
  return ((getU8(chunk.tileMeta, offset) & TILE_META_STRATUM_MASK) >>>
    TILE_META_STRATUM_SHIFT) as StratumLayer;
}

export function getTileStratumLayerAt(grid: VoxelGrid, idx: TileIndex): StratumLayer {
  const { chunk, offset } = resolveByIndex(grid, idx);
  return ((getU8(chunk.tileMeta, offset) & TILE_META_STRATUM_MASK) >>>
    TILE_META_STRATUM_SHIFT) as StratumLayer;
}

export function setTileStratumLayer(
  grid: VoxelGrid,
  x: number,
  y: number,
  z: number,
  layer: StratumLayer,
): void {
  const { chunk, offset } = resolveChunkAndOffset(grid, x, y, z);
  const cur = getU8(chunk.tileMeta, offset);
  chunk.tileMeta[offset] =
    (cur & ~TILE_META_STRATUM_MASK) | ((layer & 0x07) << TILE_META_STRATUM_SHIFT);
}

export function setTileStratumLayerAt(grid: VoxelGrid, idx: TileIndex, layer: StratumLayer): void {
  const { chunk, offset } = resolveByIndex(grid, idx);
  const cur = getU8(chunk.tileMeta, offset);
  chunk.tileMeta[offset] =
    (cur & ~TILE_META_STRATUM_MASK) | ((layer & 0x07) << TILE_META_STRATUM_SHIFT);
}

export function isTileFortOwned(grid: VoxelGrid, x: number, y: number, z: number): boolean {
  const { chunk, offset } = resolveChunkAndOffset(grid, x, y, z);
  return (getU8(chunk.tileMeta, offset) & TileMetaFlag.FORT_OWNED) !== 0;
}

export function isTileFortOwnedAt(grid: VoxelGrid, idx: TileIndex): boolean {
  const { chunk, offset } = resolveByIndex(grid, idx);
  return (getU8(chunk.tileMeta, offset) & TileMetaFlag.FORT_OWNED) !== 0;
}

export function setTileFortOwned(
  grid: VoxelGrid,
  x: number,
  y: number,
  z: number,
  owned: boolean,
): void {
  const { chunk, offset } = resolveChunkAndOffset(grid, x, y, z);
  const cur = getU8(chunk.tileMeta, offset);
  chunk.tileMeta[offset] = owned ? cur | TileMetaFlag.FORT_OWNED : cur & ~TileMetaFlag.FORT_OWNED;
}

export function setTileFortOwnedAt(grid: VoxelGrid, idx: TileIndex, owned: boolean): void {
  const { chunk, offset } = resolveByIndex(grid, idx);
  const cur = getU8(chunk.tileMeta, offset);
  chunk.tileMeta[offset] = owned ? cur | TileMetaFlag.FORT_OWNED : cur & ~TileMetaFlag.FORT_OWNED;
}

export function getTileSpatter(grid: VoxelGrid, x: number, y: number, z: number): SpatterFlag {
  const { chunk, offset } = resolveChunkAndOffset(grid, x, y, z);
  return getU8(chunk.spatterFlag, offset) as SpatterFlag;
}

export function getTileSpatterAt(grid: VoxelGrid, idx: TileIndex): SpatterFlag {
  const { chunk, offset } = resolveByIndex(grid, idx);
  return getU8(chunk.spatterFlag, offset) as SpatterFlag;
}

export function setTileSpatter(
  grid: VoxelGrid,
  x: number,
  y: number,
  z: number,
  spatter: SpatterFlag,
): void {
  const { chunk, offset } = resolveChunkAndOffset(grid, x, y, z);
  chunk.spatterFlag[offset] = spatter;
}

export function getTileLiquidKind(grid: VoxelGrid, x: number, y: number, z: number): LiquidKind {
  const { chunk, offset } = resolveChunkAndOffset(grid, x, y, z);
  return getU8(chunk.liquidKind, offset) as LiquidKind;
}

export function getTileLiquidKindAt(grid: VoxelGrid, idx: TileIndex): LiquidKind {
  const { chunk, offset } = resolveByIndex(grid, idx);
  return getU8(chunk.liquidKind, offset) as LiquidKind;
}

export function getTileTemperature(grid: VoxelGrid, x: number, y: number, z: number): number {
  const { chunk, offset } = resolveChunkAndOffset(grid, x, y, z);
  return getU16(chunk.temperature, offset);
}

export function getTileTemperatureAt(grid: VoxelGrid, idx: TileIndex): number {
  const { chunk, offset } = resolveByIndex(grid, idx);
  return getU16(chunk.temperature, offset);
}

export function setTileTemperatureAt(grid: VoxelGrid, idx: TileIndex, temp: number): void {
  const { chunk, offset } = resolveByIndex(grid, idx);
  chunk.temperature[offset] = Math.max(0, Math.min(65535, temp | 0));
}

export function setTileLiquid(
  grid: VoxelGrid,
  x: number,
  y: number,
  z: number,
  depth: number,
  kind: LiquidKind = LiquidKind.WATER,
): void {
  const { chunk, offset } = resolveChunkAndOffset(grid, x, y, z);
  const shape = getU8(chunk.tileShape, offset) as TileShape;
  const flags = getU8(chunk.tileFlags, offset);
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
  const { chunk, offset } = resolveByIndex(grid, idx);
  return getU8(chunk.liquidDepth, offset);
}

export function isWalkableShape(shape: TileShape): boolean {
  return (
    shape === TileShape.FLOOR ||
    shape === TileShape.RAMP_UP ||
    shape === TileShape.STAIR_UP ||
    shape === TileShape.STAIR_DOWN ||
    shape === TileShape.STAIR_UP_DOWN
  );
}

export function isTileWalkable(grid: VoxelGrid, x: number, y: number, z: number): boolean {
  if (!inBounds(grid, x, y, z)) return false;
  const { chunk, offset } = resolveChunkAndOffset(grid, x, y, z);
  const flags = getU8(chunk.tileFlags, offset);
  if ((flags & TileFlag.BARRIER_BLOCKS_MOVE) !== 0) return false;
  const shape = getU8(chunk.tileShape, offset) as TileShape;
  return (
    isWalkableShape(shape) ||
    (shape === TileShape.OPEN_SPACE && (flags & TileFlag.BRIDGE_FLOOR) !== 0)
  );
}

export function isTileWalkableAt(grid: VoxelGrid, idx: TileIndex): boolean {
  const { chunk, offset } = resolveByIndex(grid, idx);
  const flags = getU8(chunk.tileFlags, offset);
  if ((flags & TileFlag.BARRIER_BLOCKS_MOVE) !== 0) return false;
  const shape = getU8(chunk.tileShape, offset) as TileShape;
  return (
    isWalkableShape(shape) ||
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
  const { chunk, offset } = resolveChunkAndOffset(grid, x, y, z);
  chunk.tileShape[offset] = shape;

  if (shape === TileShape.OPEN_SPACE) {
    chunk.materialId[offset] = MAT_AIR;
  } else {
    chunk.materialId[offset] = materialId;
  }

  let flags = getU8(chunk.tileFlags, offset);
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
  if (inBounds(grid, x, y, z + 1)) {
    const above = resolveChunkAndOffset(grid, x, y, z + 1);
    let aboveFlags = getU8(above.chunk.tileFlags, above.offset);
    if (shape === TileShape.RAMP_UP) {
      aboveFlags |= TileFlag.HAS_RAMP_BELOW;
    } else {
      aboveFlags &= ~TileFlag.HAS_RAMP_BELOW;
    }
    above.chunk.tileFlags[above.offset] = aboveFlags;
  }
}

export function hasStairUp(shape: TileShape): boolean {
  return shape === TileShape.STAIR_UP || shape === TileShape.STAIR_UP_DOWN;
}

export function hasStairDown(shape: TileShape): boolean {
  return shape === TileShape.STAIR_DOWN || shape === TileShape.STAIR_UP_DOWN;
}
