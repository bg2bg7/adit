import {
  asBuildingId,
  asItemId,
  asMaterialId,
  asTileIndex,
  asUnitId,
  asWorkshopTypeId,
  getMaterialDef,
  getWorkshopTypeDef,
  type ItemId,
  type MaterialId,
  NO_BUILDING,
  type TileIndex,
  type UnitId,
} from "@adit/raws";
import {
  AquiferKind,
  CHUNK_SIZE,
  coordsToIndex,
  getChunkAtCoords,
  getTileAquiferAt,
  getTileFlags,
  getTileFlagsAt,
  getTileLiquid,
  getTileLiquidAt,
  getTileLiquidKind,
  getTileLiquidKindAt,
  getTileShape,
  getTileShapeAt,
  getTileStratumLayerAt,
  getTileTemperature,
  getTileTemperatureAt,
  inBounds,
  indexToX,
  indexToY,
  indexToZ,
  isTileRevealed,
  isTileRevealedAt,
  LiquidKind,
  StratumLayer,
  setTileLiquid,
  setTileTemperatureAt,
  TEMP_AMBIENT,
  TEMP_BOIL,
  TEMP_FIRE,
  TEMP_FREEZE,
  TEMP_IGNITE,
  TEMP_MAGMA,
  TILE_META_STRATUM_MASK,
  TILE_META_STRATUM_SHIFT,
  TileFlag,
  TileMetaFlag,
  TileShape,
  type VoxelGrid,
} from "./grid";
import {
  addTileGas,
  emitAcousticPulse,
  evaluateHydrostaticPressureAt,
  GasType,
  getTileGasDensity,
  getTileGasType,
  purifyWaterTile,
  setTileGas,
} from "./hazards";
import type { SimEvent, WorldState } from "./sim";
import { getU8, getU16 } from "./soa/access";
import { BuildingStatus, getBuildingAtTile } from "./stores/buildings";
import { getItemLocationKind, getItemsOnTile, LocationKind } from "./tables/placement";

export interface FluidEndpoint {
  readonly kind: Exclude<LiquidKind, typeof LiquidKind.NONE>;
  readonly mode: "SOURCE" | "DRAIN";
}

export interface FluidCallbacks {
  readonly applyGeometry: (
    world: WorldState,
    changes: ReadonlyArray<{
      readonly x: number;
      readonly y: number;
      readonly z: number;
      readonly shape: TileShape;
      readonly materialId: MaterialId;
      readonly naturalFlag?: boolean;
    }>,
  ) => TileIndex[];
  readonly consumeItem: (world: WorldState, itemId: ItemId, amount: number) => void;
  readonly killUnit: (world: WorldState, unitId: UnitId, events: SimEvent[]) => void;
  readonly damageUnitFromHeat: (
    world: WorldState,
    unitId: UnitId,
    amount: number,
    events: SimEvent[],
  ) => void;
}

const CARDINAL_DIRS = [
  [0, -1],
  [1, 0],
  [0, 1],
  [-1, 0],
] as const;

const DIRS_6 = [
  [0, -1, 0],
  [1, 0, 0],
  [0, 1, 0],
  [-1, 0, 0],
  [0, 0, 1],
  [0, 0, -1],
] as const;

export function chunkIndexForCoords(grid: VoxelGrid, x: number, y: number, z: number): number {
  const cx = x >> 4;
  const cy = y >> 4;
  const cz = z >> 4;
  return cx + cy * grid.chunksX + cz * grid.chunksX * grid.chunksY;
}

export function wakeFluidAt(world: WorldState, x: number, y: number, z: number): void {
  const { grid, activeFluidChunks } = world;
  if (!inBounds(grid, x, y, z)) return;
  activeFluidChunks.add(chunkIndexForCoords(grid, x, y, z));
  const lx = x & 15;
  const ly = y & 15;
  const lz = z & 15;
  if (lx === 0 && x > 0) activeFluidChunks.add(chunkIndexForCoords(grid, x - 1, y, z));
  if (lx === 15 && x + 1 < grid.width) {
    activeFluidChunks.add(chunkIndexForCoords(grid, x + 1, y, z));
  }
  if (ly === 0 && y > 0) activeFluidChunks.add(chunkIndexForCoords(grid, x, y - 1, z));
  if (ly === 15 && y + 1 < grid.height) {
    activeFluidChunks.add(chunkIndexForCoords(grid, x, y + 1, z));
  }
  if (lz === 0 && z > 0) activeFluidChunks.add(chunkIndexForCoords(grid, x, y, z - 1));
  if (lz === 15 && z + 1 < grid.depth) {
    activeFluidChunks.add(chunkIndexForCoords(grid, x, y, z + 1));
  }
}

export function wakeTempAround(world: WorldState, x: number, y: number, z: number): void {
  const { grid, activeTempTiles } = world;
  if (inBounds(grid, x, y, z) && isTileRevealed(grid, x, y, z)) {
    activeTempTiles.add(coordsToIndex(grid, x, y, z));
  }
  for (const [dx, dy, dz] of DIRS_6) {
    const nx = x + dx;
    const ny = y + dy;
    const nz = z + dz;
    if (inBounds(grid, nx, ny, nz) && isTileRevealed(grid, nx, ny, nz)) {
      activeTempTiles.add(coordsToIndex(grid, nx, ny, nz));
    }
  }
}

const AQUIFER_LIGHT_INTERVAL = 50;
const AQUIFER_HEAVY_INTERVAL = 4;

interface AquiferReceiver {
  readonly idx: TileIndex;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly depth: number;
  readonly kind: LiquidKind;
}

function isAquiferWallEligible(world: WorldState, tileIdx: TileIndex): boolean {
  const { grid } = world;
  if (!isTileRevealedAt(grid, tileIdx)) return false;
  if (getTileShapeAt(grid, tileIdx) !== TileShape.SOLID_WALL) return false;
  const flags = getTileFlagsAt(grid, tileIdx);
  if ((flags & TileFlag.NATURAL) === 0) return false;
  const aquifer = getTileAquiferAt(grid, tileIdx);
  if (aquifer === AquiferKind.NONE) return false;
  if (aquifer === AquiferKind.LIGHT && (flags & TileFlag.SMOOTHED) !== 0) return false;
  return true;
}

function collectAquiferReceivers(
  world: WorldState,
  ax: number,
  ay: number,
  az: number,
): AquiferReceiver[] {
  const { grid } = world;
  const receivers: AquiferReceiver[] = [];
  const tryAdd = (nx: number, ny: number, nz: number): void => {
    if (!inBounds(grid, nx, ny, nz)) return;
    const nIdx = coordsToIndex(grid, nx, ny, nz);
    if (!isTileRevealedAt(grid, nIdx)) return;
    const nShape = getTileShapeAt(grid, nIdx);
    if (nShape !== TileShape.FLOOR && nShape !== TileShape.OPEN_SPACE) return;
    if (!canTileHoldFluid(world, nx, ny, nz)) return;
    const nKind = getTileLiquidKindAt(grid, nIdx);
    const nDepth = getTileLiquidAt(grid, nIdx);
    if (nKind === LiquidKind.MAGMA && nDepth > 0) return;
    receivers.push({ idx: nIdx, x: nx, y: ny, z: nz, depth: nDepth, kind: nKind });
  };
  for (const [dx, dy] of CARDINAL_DIRS) {
    tryAdd(ax + dx, ay + dy, az);
  }
  if (az > 0) {
    tryAdd(ax, ay, az - 1);
  }
  return receivers;
}

function isAdjacentToActiveAquifer(world: WorldState, x: number, y: number, z: number): boolean {
  if (world.activeAquiferTiles.size === 0) return false;
  const { grid, activeAquiferTiles } = world;
  for (const [dx, dy] of CARDINAL_DIRS) {
    const nx = x + dx;
    const ny = y + dy;
    if (inBounds(grid, nx, ny, z) && activeAquiferTiles.has(coordsToIndex(grid, nx, ny, z))) {
      return true;
    }
  }
  if (z + 1 < grid.depth && activeAquiferTiles.has(coordsToIndex(grid, x, y, z + 1))) {
    return true;
  }
  return false;
}

export function wakeAdjacentAquifers(world: WorldState, x: number, y: number, z: number): void {
  const { grid, activeAquiferTiles } = world;
  const tryWake = (tx: number, ty: number, tz: number): void => {
    if (!inBounds(grid, tx, ty, tz)) return;
    const tileIdx = coordsToIndex(grid, tx, ty, tz);
    if (!isAquiferWallEligible(world, tileIdx)) return;
    const receivers = collectAquiferReceivers(world, tx, ty, tz);
    if (receivers.some((r) => r.depth < 7)) {
      activeAquiferTiles.add(tileIdx);
    }
  };

  tryWake(x, y, z);
  for (const [dx, dy, dz] of DIRS_6) {
    tryWake(x + dx, y + dy, z + dz);
  }
}

export function stepAquifers(world: WorldState): void {
  if (world.activeAquiferTiles.size === 0) return;

  const { grid, activeAquiferTiles } = world;
  const activeBatch = [...activeAquiferTiles].sort((a, b) => a - b);

  for (const tileIdx of activeBatch) {
    if (!isAquiferWallEligible(world, tileIdx)) {
      activeAquiferTiles.delete(tileIdx);
      continue;
    }

    const ax = indexToX(grid, tileIdx);
    const ay = indexToY(grid, tileIdx);
    const az = indexToZ(grid, tileIdx);
    const receivers = collectAquiferReceivers(world, ax, ay, az);

    let best: AquiferReceiver | null = null;
    for (const r of receivers) {
      if (r.kind === LiquidKind.WATER && r.depth >= 7) continue;
      if (best === null || r.depth < best.depth || (r.depth === best.depth && r.idx < best.idx)) {
        best = r;
      }
    }

    if (best === null) {
      activeAquiferTiles.delete(tileIdx);
      continue;
    }

    const aquifer = getTileAquiferAt(grid, tileIdx);
    if (aquifer === AquiferKind.LIGHT) {
      if ((world.tick + tileIdx) % AQUIFER_LIGHT_INTERVAL === 0) {
        setWorldLiquid(
          world,
          best.x,
          best.y,
          best.z,
          Math.min(7, best.depth + 1),
          LiquidKind.WATER,
        );
      }
    } else if (aquifer === AquiferKind.HEAVY) {
      if ((world.tick + tileIdx) % AQUIFER_HEAVY_INTERVAL === 0) {
        setWorldLiquid(
          world,
          best.x,
          best.y,
          best.z,
          Math.min(7, best.depth + 2),
          LiquidKind.WATER,
        );
      }
    }
  }
}

export function setWorldLiquid(
  world: WorldState,
  x: number,
  y: number,
  z: number,
  depth: number,
  kind: LiquidKind = LiquidKind.WATER,
): void {
  const grid = world.grid;
  if (!inBounds(grid, x, y, z)) return;
  const chunk = getChunkAtCoords(grid, x, y, z);
  const off = (x & 15) + ((y & 15) << 4) + ((z & 15) << 8);
  const prevDepth = chunk.liquidDepth[off] ?? 0;
  const prevKind = (chunk.liquidKind[off] ?? 0) as LiquidKind;

  const shape = (chunk.tileShape[off] ?? 0) as TileShape;
  const flags = chunk.tileFlags[off] ?? 0;
  const clamped = Math.max(0, Math.min(7, depth | 0));
  let nextDepth: number;
  let nextKind: LiquidKind;
  if (
    shape === TileShape.SOLID_WALL ||
    (flags & TileFlag.BARRIER_BLOCKS_FLUID) !== 0 ||
    clamped === 0
  ) {
    nextDepth = 0;
    nextKind = LiquidKind.NONE;
  } else {
    nextDepth = clamped;
    nextKind = kind === LiquidKind.NONE ? LiquidKind.WATER : kind;
  }
  chunk.liquidDepth[off] = nextDepth;
  chunk.liquidKind[off] = nextKind;

  if (prevDepth !== nextDepth || prevKind !== nextKind) {
    const idx = coordsToIndex(grid, x, y, z);
    if (nextDepth === 0 || nextKind !== LiquidKind.WATER) {
      world.hazards.foulWaterTiles.delete(idx);
    }
    wakeFluidAt(world, x, y, z);
    if (nextKind === LiquidKind.MAGMA || prevKind === LiquidKind.MAGMA) {
      if (nextKind === LiquidKind.MAGMA && nextDepth > 0) {
        chunk.temperature[off] = TEMP_MAGMA;
      }
      wakeTempAround(world, x, y, z);
    }
    if (prevKind === LiquidKind.WATER && (nextKind !== LiquidKind.WATER || nextDepth < prevDepth)) {
      wakeAdjacentAquifers(world, x, y, z);
    }
  }
}

export function canTileHoldFluid(world: WorldState, x: number, y: number, z: number): boolean {
  const grid = world.grid;
  if (!inBounds(grid, x, y, z)) return false;
  const chunk = getChunkAtCoords(grid, x, y, z);
  const off = (x & 15) + ((y & 15) << 4) + ((z & 15) << 8);
  if ((chunk.tileShape[off] ?? 0) === TileShape.SOLID_WALL) return false;
  return ((chunk.tileFlags[off] ?? 0) & TileFlag.BARRIER_BLOCKS_FLUID) === 0;
}

function isClosedFloorHatchAt(world: WorldState, x: number, y: number, z: number): boolean {
  const bId = getBuildingAtTile(world.buildings, coordsToIndex(world.grid, x, y, z));
  if (bId === NO_BUILDING) return false;
  if (getU8(world.buildings.columns.status, bId) !== BuildingStatus.COMPLETE) return false;
  const wsId = asWorkshopTypeId(getU16(world.buildings.columns.workshopTypeId, bId));
  if (wsId !== world.floorHatchWorkshopTypeId) return false;
  return getU8(world.buildings.columns.activeState, bId) === 0;
}

export function canDrainDown(world: WorldState, x: number, y: number, z: number): boolean {
  if (z <= 0) return false;
  const grid = world.grid;
  if (x < 0 || x >= grid.width || y < 0 || y >= grid.height || z >= grid.depth) return false;
  const belowChunk = getChunkAtCoords(grid, x, y, z - 1);
  const belowOff = (x & 15) + ((y & 15) << 4) + (((z - 1) & 15) << 8);
  const belowShape = (belowChunk.tileShape[belowOff] ?? 0) as TileShape;
  if (belowShape === TileShape.SOLID_WALL) return false;
  if (((belowChunk.tileFlags[belowOff] ?? 0) & TileFlag.BARRIER_BLOCKS_FLUID) !== 0) return false;

  const shape = getTileShape(grid, x, y, z);
  const canPassThrough =
    shape === TileShape.OPEN_SPACE ||
    shape === TileShape.STAIR_DOWN ||
    shape === TileShape.STAIR_UP_DOWN ||
    belowShape === TileShape.STAIR_UP ||
    belowShape === TileShape.STAIR_UP_DOWN;
  if (!canPassThrough) return false;
  return !isClosedFloorHatchAt(world, x, y, z);
}

function castObsidian(
  world: WorldState,
  mx: number,
  my: number,
  mz: number,
  wx: number,
  wy: number,
  wz: number,
  events: SimEvent[],
  callbacks: FluidCallbacks,
): void {
  const magmaIdx = coordsToIndex(world.grid, mx, my, mz);
  // Zero liquid on magma tile before turning it into SOLID_WALL.
  setTileLiquid(world.grid, mx, my, mz, 0, LiquidKind.NONE);
  // Reduce contacting water depth by up to 2.
  const wd = getTileLiquid(world.grid, wx, wy, wz);
  setWorldLiquid(world, wx, wy, wz, Math.max(0, wd - 2), LiquidKind.WATER);

  // Destroy/clear loose items on solidifying tile.
  const itemsOnTile = [...getItemsOnTile(world.placement, magmaIdx)];
  for (const itemId of itemsOnTile) {
    callbacks.consumeItem(world, itemId, 999999);
  }
  // Turn magma tile into obsidian solid wall and update WalkableRegion.
  callbacks.applyGeometry(world, [
    {
      x: mx,
      y: my,
      z: mz,
      shape: TileShape.SOLID_WALL,
      materialId: world.obsidianMaterialId,
      naturalFlag: true,
    },
  ]);

  // Kill any unit trapped inside newly cast solid obsidian.
  const uc = world.units.columns;
  for (let rawId = 1; rawId < world.units.nextId; rawId++) {
    if (getU8(uc.alive, rawId) === 0) continue;
    if (uc.tileIndex[rawId] === magmaIdx) {
      callbacks.killUnit(world, asUnitId(rawId), events);
    }
  }

  wakeFluidAt(world, mx, my, mz);
  wakeTempAround(world, mx, my, mz);
  events.push({
    kind: "ObsidianCast",
    tick: world.tick,
    tileIndex: magmaIdx,
    x: mx,
    y: my,
    z: mz,
  });
}

const U_BEND_QUEUE = new Int32Array(128);
const U_BEND_VIS_MASK = 255;
const U_BEND_VIS_KEY = new Int32Array(256);
const U_BEND_VIS_GEN = new Uint32Array(256);
let uBendGen = 0;

function uBendVisitedHas(idx: number, gen: number): boolean {
  let slot = (Math.imul(idx, 0x9e3779b1) >>> 24) & U_BEND_VIS_MASK;
  while (U_BEND_VIS_GEN[slot] === gen) {
    if (U_BEND_VIS_KEY[slot] === idx) return true;
    slot = (slot + 1) & U_BEND_VIS_MASK;
  }
  return false;
}

function uBendVisitedAdd(idx: number, gen: number): boolean {
  let slot = (Math.imul(idx, 0x9e3779b1) >>> 24) & U_BEND_VIS_MASK;
  while (U_BEND_VIS_GEN[slot] === gen) {
    if (U_BEND_VIS_KEY[slot] === idx) return false;
    slot = (slot + 1) & U_BEND_VIS_MASK;
  }
  U_BEND_VIS_GEN[slot] = gen;
  U_BEND_VIS_KEY[slot] = idx;
  return true;
}

const ACTIVE_FLUID_BATCH: number[] = [];

function tryObsidianContact(
  world: WorldState,
  x: number,
  y: number,
  z: number,
  kind: LiquidKind,
  events: SimEvent[],
  callbacks: FluidCallbacks,
): boolean {
  const grid = world.grid;
  const opposite = kind === LiquidKind.WATER ? LiquidKind.MAGMA : LiquidKind.WATER;
  for (let i = 0; i < DIRS_6.length; i++) {
    const dir = DIRS_6[i];
    if (dir === undefined) continue;
    const nx = x + dir[0];
    const ny = y + dir[1];
    const nz = z + dir[2];
    if (nx < 0 || nx >= grid.width || ny < 0 || ny >= grid.height || nz < 0 || nz >= grid.depth) {
      continue;
    }
    const chunk = getChunkAtCoords(grid, nx, ny, nz);
    const off = (nx & 15) + ((ny & 15) << 4) + ((nz & 15) << 8);
    if ((chunk.liquidDepth[off] ?? 0) === 0) continue;
    if ((chunk.liquidKind[off] ?? 0) !== opposite) continue;
    if (((chunk.tileMeta[off] ?? 0) & TileMetaFlag.REVEALED) === 0) continue;
    if (kind === LiquidKind.MAGMA) {
      castObsidian(world, x, y, z, nx, ny, nz, events, callbacks);
    } else {
      castObsidian(world, nx, ny, nz, x, y, z, events, callbacks);
    }
    return true;
  }
  return false;
}

function tryUBendPressureTransfer(
  world: WorldState,
  sx: number,
  sy: number,
  sz: number,
  srcDepth: number,
): boolean {
  const grid = world.grid;
  uBendGen = (uBendGen + 1) >>> 0;
  if (uBendGen === 0) {
    U_BEND_VIS_GEN.fill(0);
    uBendGen = 1;
  }
  const gen = uBendGen;
  let qLen = 0;
  let visitedCount = 0;

  const trySeed = (nx: number, ny: number, nz: number): void => {
    if (nx < 0 || nx >= grid.width || ny < 0 || ny >= grid.height || nz < 0 || nz >= grid.depth) {
      return;
    }
    const chunk = getChunkAtCoords(grid, nx, ny, nz);
    const off = (nx & 15) + ((ny & 15) << 4) + ((nz & 15) << 8);
    if ((chunk.liquidDepth[off] ?? 0) !== 7) return;
    if ((chunk.liquidKind[off] ?? 0) !== LiquidKind.WATER) return;
    if (((chunk.tileMeta[off] ?? 0) & TileMetaFlag.REVEALED) === 0) return;
    const idx = coordsToIndex(grid, nx, ny, nz);
    if (uBendVisitedAdd(idx, gen)) {
      U_BEND_QUEUE[qLen] = idx;
      qLen += 1;
      visitedCount += 1;
    }
  };

  if (sz > 0 && canDrainDown(world, sx, sy, sz)) {
    trySeed(sx, sy, sz - 1);
  }
  trySeed(sx, sy - 1, sz);
  trySeed(sx + 1, sy, sz);
  trySeed(sx, sy + 1, sz);
  trySeed(sx - 1, sy, sz);
  if (qLen === 0) return false;

  const srcIdx = coordsToIndex(grid, sx, sy, sz);
  let hasBest = false;
  let bestIdx = 0;
  let bestX = 0;
  let bestY = 0;
  let bestZ = 0;
  let bestDepth = 0;

  const visitNeighbor = (nx: number, ny: number, nz: number): void => {
    if (nx < 0 || nx >= grid.width || ny < 0 || ny >= grid.height || nz < 0 || nz >= grid.depth) {
      return;
    }
    const chunk = getChunkAtCoords(grid, nx, ny, nz);
    const off = (nx & 15) + ((ny & 15) << 4) + ((nz & 15) << 8);
    if (((chunk.tileMeta[off] ?? 0) & TileMetaFlag.REVEALED) === 0) return;
    if ((chunk.tileShape[off] ?? 0) === TileShape.SOLID_WALL) return;
    if (((chunk.tileFlags[off] ?? 0) & TileFlag.BARRIER_BLOCKS_FLUID) !== 0) return;
    const nIdx = coordsToIndex(grid, nx, ny, nz);
    if (nIdx === srcIdx) return;
    const nDepth = chunk.liquidDepth[off] ?? 0;
    const nKind = (chunk.liquidKind[off] ?? 0) as LiquidKind;
    if (nKind !== LiquidKind.NONE && nKind !== LiquidKind.WATER) return;

    if (nDepth === 7 && nKind === LiquidKind.WATER) {
      if (visitedCount < 64 && !uBendVisitedHas(nIdx, gen)) {
        uBendVisitedAdd(nIdx, gen);
        U_BEND_QUEUE[qLen] = nIdx;
        qLen += 1;
        visitedCount += 1;
      }
      return;
    }

    // Valid outlet: strictly below source elevation, or same elevation with >= 2 depth head difference.
    if (!(nz < sz || (nz === sz && srcDepth - nDepth >= 2))) return;

    if (
      !hasBest ||
      nz < bestZ ||
      (nz === bestZ && nDepth < bestDepth) ||
      (nz === bestZ && nDepth === bestDepth && nIdx < bestIdx)
    ) {
      hasBest = true;
      bestIdx = nIdx;
      bestX = nx;
      bestY = ny;
      bestZ = nz;
      bestDepth = nDepth;
    }
  };

  let head = 0;
  while (head < qLen && visitedCount <= 64) {
    const cur = asTileIndex(U_BEND_QUEUE[head] ?? 0);
    head += 1;
    const cx = indexToX(grid, cur);
    const cy = indexToY(grid, cur);
    const cz = indexToZ(grid, cur);

    visitNeighbor(cx + 1, cy, cz);
    visitNeighbor(cx - 1, cy, cz);
    visitNeighbor(cx, cy + 1, cz);
    visitNeighbor(cx, cy - 1, cz);
    if (cz > 0 && canDrainDown(world, cx, cy, cz)) {
      visitNeighbor(cx, cy, cz - 1);
    }
    if (cz + 1 < grid.depth && canDrainDown(world, cx, cy, cz + 1)) {
      visitNeighbor(cx, cy, cz + 1);
    }
  }

  if (!hasBest) return false;
  setWorldLiquid(world, sx, sy, sz, srcDepth - 1, LiquidKind.WATER);
  setWorldLiquid(world, bestX, bestY, bestZ, bestDepth + 1, LiquidKind.WATER);
  return true;
}

function stepFluidEndpoints(world: WorldState): void {
  if (world.fluidEndpoints.size === 0) return;
  for (const [tileIdx, ep] of world.fluidEndpoints) {
    if (!isTileRevealedAt(world.grid, tileIdx)) continue;
    const x = indexToX(world.grid, tileIdx);
    const y = indexToY(world.grid, tileIdx);
    const z = indexToZ(world.grid, tileIdx);
    if (!canTileHoldFluid(world, x, y, z)) continue;
    const curDepth = getTileLiquid(world.grid, x, y, z);
    const curKind = getTileLiquidKind(world.grid, x, y, z);
    if (ep.mode === "SOURCE") {
      if (curDepth < 7 || curKind !== ep.kind) {
        setWorldLiquid(world, x, y, z, 7, ep.kind);
      }
    } else if (curDepth > 0) {
      const next = Math.max(0, curDepth - 2);
      setWorldLiquid(world, x, y, z, next, next === 0 ? LiquidKind.NONE : curKind);
    }
  }
}

function stepScrewPumps(world: WorldState, events: SimEvent[], callbacks: FluidCallbacks): void {
  const bc = world.buildings.columns;
  for (let rawId = 1; rawId < world.buildings.nextId; rawId++) {
    const bId = asBuildingId(rawId);
    if (getU8(bc.alive, bId) === 0) continue;
    if (getU8(bc.status, bId) !== BuildingStatus.COMPLETE) continue;
    const wsId = asWorkshopTypeId(getU16(bc.workshopTypeId, bId));
    if (wsId !== world.screwPumpWorkshopTypeId) continue;
    if (getU8(bc.activeState, bId) !== 1) continue;

    const ox = getU16(bc.originX, bId);
    const oy = getU16(bc.originY, bId);
    const oz = getU16(bc.originZ, bId);
    if (oz <= 0) continue;
    if (!isTileRevealed(world.grid, ox, oy, oz)) continue;
    const dir = getU8(bc.direction, bId) & 3;
    const dVec = CARDINAL_DIRS[dir] ?? CARDINAL_DIRS[0];
    const outX = ox + dVec[0];
    const outY = oy + dVec[1];
    const outZ = oz;
    if (!canTileHoldFluid(world, outX, outY, outZ)) continue;

    // Phase 10 (#25): active screw pumps emit periodic acoustic pulses.
    if (world.tick % 20 === 0) {
      emitAcousticPulse(world, ox, oy, oz, 14, "PUMP", events);
    }

    // Phase 10 (#23): screw pump acts as a ventilation blower, pushing gas from intake/origin to output.
    const blowGasFrom = (sx: number, sy: number, sz: number): void => {
      const gType = getTileGasType(world, sx, sy, sz);
      const gDensity = getTileGasDensity(world, sx, sy, sz);
      if (gType === GasType.NONE || gDensity <= 0) return;
      const push = Math.min(gDensity, 24);
      setTileGas(world, sx, sy, sz, gType, gDensity - push);
      if ((getTileFlags(world.grid, outX, outY, outZ) & TileFlag.OUTSIDE) === 0) {
        addTileGas(world, outX, outY, outZ, gType, push);
      }
    };
    blowGasFrom(ox, oy, oz - 1);
    blowGasFrom(ox, oy, oz);

    const inDepth = getTileLiquid(world.grid, ox, oy, oz - 1);
    const inKind = getTileLiquidKind(world.grid, ox, oy, oz - 1);
    if (inDepth <= 0 || inKind === LiquidKind.NONE) continue;

    const outDepth = getTileLiquid(world.grid, outX, outY, outZ);
    const outKind = getTileLiquidKind(world.grid, outX, outY, outZ);
    if (outDepth > 0 && outKind !== inKind) {
      if (inKind === LiquidKind.MAGMA) {
        setWorldLiquid(world, ox, oy, oz - 1, Math.max(0, inDepth - 1), LiquidKind.MAGMA);
        castObsidian(world, ox, oy, oz - 1, outX, outY, outZ, events, callbacks);
      } else {
        castObsidian(world, outX, outY, outZ, ox, oy, oz - 1, events, callbacks);
      }
      continue;
    }

    if (outDepth >= 7) continue;
    const inTileIdx = coordsToIndex(world.grid, ox, oy, oz - 1);
    const outTileIdx = coordsToIndex(world.grid, outX, outY, outZ);
    const intakeWasFoul = world.hazards.foulWaterTiles.has(inTileIdx);
    const transfer = Math.min(2, inDepth, 7 - outDepth);
    setWorldLiquid(world, ox, oy, oz - 1, inDepth - transfer, inKind);
    setWorldLiquid(world, outX, outY, outZ, outDepth + transfer, inKind);
    // Phase 10 (#27): screw pump filters foul water into clean output.
    if (
      inKind === LiquidKind.WATER &&
      (intakeWasFoul || world.hazards.foulWaterTiles.has(outTileIdx))
    ) {
      world.hazards.foulWaterTiles.delete(outTileIdx);
      if (intakeWasFoul) {
        events.push({
          kind: "PoolPurified",
          tick: world.tick,
          tileIndex: outTileIdx,
          x: outX,
          y: outY,
          z: outZ,
          method: "PUMPED",
        });
      }
    }
  }
}

export function stepFluids(world: WorldState, events: SimEvent[], callbacks: FluidCallbacks): void {
  stepFluidEndpoints(world);
  stepScrewPumps(world, events, callbacks);

  if (world.activeFluidChunks.size === 0) return;

  const { grid } = world;
  ACTIVE_FLUID_BATCH.length = 0;
  for (const chunkIdx of world.activeFluidChunks) {
    ACTIVE_FLUID_BATCH.push(chunkIdx);
  }
  if (ACTIVE_FLUID_BATCH.length > 1) {
    ACTIVE_FLUID_BATCH.sort((a, b) => a - b);
  }
  world.activeFluidChunks.clear();

  const magmaSpreadTick = world.tick % 2 === 0;
  const strideXY = grid.chunksXY;

  for (let bi = 0; bi < ACTIVE_FLUID_BATCH.length; bi++) {
    const chunkIdx = ACTIVE_FLUID_BATCH[bi];
    if (chunkIdx === undefined) continue;
    const chunk = grid.chunks[chunkIdx];
    if (chunk === undefined) continue;
    const cLiquidDepth = chunk.liquidDepth;
    const cLiquidKind = chunk.liquidKind;
    const cTileMeta = chunk.tileMeta;

    const cz = (chunkIdx / strideXY) | 0;
    const rem = chunkIdx % strideXY;
    const cy = (rem / grid.chunksX) | 0;
    const cx = rem % grid.chunksX;

    const x0 = cx * CHUNK_SIZE;
    const y0 = cy * CHUNK_SIZE;
    const z0 = cz * CHUNK_SIZE;
    const x1 = Math.min(grid.width, x0 + CHUNK_SIZE);
    const y1 = Math.min(grid.height, y0 + CHUNK_SIZE);
    const z1 = Math.min(grid.depth, z0 + CHUNK_SIZE);

    for (let z = z0; z < z1; z++) {
      const lzOff = (z & 15) << 8;
      for (let y = y0; y < y1; y++) {
        const lyzOff = lzOff + ((y & 15) << 4);
        for (let x = x0; x < x1; x++) {
          const off = lyzOff + (x & 15);
          let depth = cLiquidDepth[off] ?? 0;
          if (depth === 0) continue;
          const meta = cTileMeta[off] ?? 0;
          if ((meta & TileMetaFlag.REVEALED) === 0) continue;
          const kind = (cLiquidKind[off] ?? 0) as LiquidKind;
          if (kind === LiquidKind.NONE) continue;
          if (
            world.tickDiagnostics !== undefined &&
            (meta & TILE_META_STRATUM_MASK) >>> TILE_META_STRATUM_SHIFT === StratumLayer.HELL
          ) {
            world.tickDiagnostics.hellFluidTicks++;
          }

          // 1. Water/Magma contact -> obsidian wall casting.
          if (tryObsidianContact(world, x, y, z, kind, events, callbacks)) {
            continue;
          }

          // 2. Vertical gravity drop.
          if (canDrainDown(world, x, y, z) && isTileRevealed(grid, x, y, z - 1)) {
            const belowDepth = getTileLiquid(grid, x, y, z - 1);
            const belowKind = getTileLiquidKind(grid, x, y, z - 1);
            if (belowDepth > 0 && belowKind !== kind) {
              if (kind === LiquidKind.MAGMA) {
                castObsidian(world, x, y, z, x, y, z - 1, events, callbacks);
              } else {
                castObsidian(world, x, y, z - 1, x, y, z, events, callbacks);
              }
              continue;
            }
            if (belowDepth < 7) {
              const drop = Math.min(depth, 7 - belowDepth);
              setWorldLiquid(world, x, y, z, depth - drop, kind);
              setWorldLiquid(world, x, y, z - 1, belowDepth + drop, kind);
              depth -= drop;
              if (depth === 0) continue;
            }
          }

          // 2.5 Phase 10 (#26): Hydrostatic head pressure check on full vertical columns (head >= 3)
          // before horizontal equalization transiently lowers depth during bottom-up z sweeps.
          if (
            depth === 7 &&
            z + 2 < grid.depth &&
            getTileLiquid(grid, x, y, z + 1) === 7 &&
            getTileLiquid(grid, x, y, z + 2) === 7
          ) {
            evaluateHydrostaticPressureAt(world, x, y, z, kind, events);
          }

          // 3. Magma viscosity: horizontal/pressure flow only on even ticks.
          if (kind === LiquidKind.MAGMA && !magmaSpreadTick) {
            let canSpreadLater = false;
            for (const [dx, dy] of CARDINAL_DIRS) {
              const nx = x + dx;
              const ny = y + dy;
              if (!canTileHoldFluid(world, nx, ny, z) || !isTileRevealed(grid, nx, ny, z)) continue;
              const nd = getTileLiquid(grid, nx, ny, z);
              if (depth - nd >= 2 || (depth === 1 && nd === 0 && canDrainDown(world, nx, ny, z))) {
                canSpreadLater = true;
                break;
              }
            }
            if (canSpreadLater) {
              world.activeFluidChunks.add(chunkIdx);
            }
            continue;
          }

          // 4. Horizontal equalization across 4 cardinal neighbors.
          while (depth >= 1) {
            let bestNx = -1;
            let bestNy = -1;
            let bestDepth = 8;
            for (const [dx, dy] of CARDINAL_DIRS) {
              const nx = x + dx;
              const ny = y + dy;
              if (!canTileHoldFluid(world, nx, ny, z) || !isTileRevealed(grid, nx, ny, z)) continue;
              const nKind = getTileLiquidKind(grid, nx, ny, z);
              const nDepth = getTileLiquid(grid, nx, ny, z);
              if (nDepth > 0 && nKind !== kind) {
                if (kind === LiquidKind.MAGMA) {
                  castObsidian(world, x, y, z, nx, ny, z, events, callbacks);
                } else {
                  castObsidian(world, nx, ny, z, x, y, z, events, callbacks);
                }
                depth = 0;
                break;
              }
              const eligible =
                depth - nDepth >= 2 ||
                (depth === 1 && nDepth === 0 && canDrainDown(world, nx, ny, z));
              if (eligible && nDepth < bestDepth) {
                bestDepth = nDepth;
                bestNx = nx;
                bestNy = ny;
              }
            }
            if (depth === 0 || bestNx === -1) break;
            setWorldLiquid(world, x, y, z, depth - 1, kind);
            setWorldLiquid(world, bestNx, bestNy, z, bestDepth + 1, kind);
            depth -= 1;
          }
          if (depth === 0) continue;

          // 5. U-bend hydrostatic pressure propagation for water.
          if (kind === LiquidKind.WATER && tryUBendPressureTransfer(world, x, y, z, depth)) {
            depth -= 1;
            if (depth === 0) continue;
          }

          // 6. Depth-1 water evaporation (stays awake until evaporated; skipped beside active aquifers).
          if (kind === LiquidKind.WATER && depth === 1) {
            if (!isAdjacentToActiveAquifer(world, x, y, z)) {
              const tileIdx = coordsToIndex(grid, x, y, z);
              if ((world.tick + tileIdx) % 8 === 0) {
                setWorldLiquid(world, x, y, z, 0, LiquidKind.NONE);
              } else {
                world.activeFluidChunks.add(chunkIdx);
              }
            }
          }
        }
      }
    }
  }
}

function isFlammableMaterialClass(matClass: string): boolean {
  return matClass === "WOOD" || matClass === "PLANT" || matClass === "CLOTH" || matClass === "COAL";
}

export function stepTemperatures(
  world: WorldState,
  events: SimEvent[],
  callbacks: FluidCallbacks,
): void {
  if (world.activeTempTiles.size === 0) return;

  const { grid } = world;
  const tiles = [...world.activeTempTiles].sort((a, b) => a - b);

  for (const tileIdx of tiles) {
    if (!isTileRevealedAt(grid, tileIdx)) {
      world.activeTempTiles.delete(tileIdx);
      continue;
    }
    if (
      getTileStratumLayerAt(grid, tileIdx) === StratumLayer.HELL &&
      world.tickDiagnostics !== undefined
    ) {
      world.tickDiagnostics.hellTempTicks++;
    }
    const x = indexToX(grid, tileIdx);
    const y = indexToY(grid, tileIdx);
    const z = indexToZ(grid, tileIdx);
    const flags = getTileFlags(grid, x, y, z);
    const liquid = getTileLiquidAt(grid, tileIdx);
    const lKind = getTileLiquidKindAt(grid, tileIdx);

    const CONDUCTION_DROP_WALL = 450;
    const CONDUCTION_DROP_OPEN = 550;
    const selfIsWall = getTileShapeAt(grid, tileIdx) === TileShape.SOLID_WALL;
    const hasActiveFire = world.hazards.activeFires.has(tileIdx);

    let target = TEMP_AMBIENT;
    if (lKind === LiquidKind.MAGMA && liquid > 0) {
      target = TEMP_MAGMA;
    } else if (hasActiveFire) {
      target = TEMP_FIRE;
    } else {
      if (world.surfaceFreezeActive && (flags & TileFlag.OUTSIDE) !== 0) {
        target = TEMP_FREEZE;
      }
      // Phase 10 (#28): 1-3 tile solid-wall conductive thermal gradient.
      // From TEMP_MAGMA (2500): dist 1 -> 2050, dist 2 -> 1600, dist 3 -> 1150, dist 4 -> 700 <= 1000 (stops).
      for (const [dx, dy, dz] of DIRS_6) {
        const nx = x + dx;
        const ny = y + dy;
        const nz = z + dz;
        if (!inBounds(grid, nx, ny, nz)) continue;
        if (!isTileRevealed(grid, nx, ny, nz)) continue;
        if (
          getTileLiquid(grid, nx, ny, nz) > 0 &&
          getTileLiquidKind(grid, nx, ny, nz) === LiquidKind.MAGMA
        ) {
          const magmaConduct = selfIsWall ? TEMP_MAGMA - CONDUCTION_DROP_WALL : TEMP_IGNITE;
          if (magmaConduct > target) {
            target = magmaConduct;
          }
          continue;
        }
        const nTemp = getTileTemperature(grid, nx, ny, nz);
        if (nTemp > TEMP_AMBIENT) {
          const drop =
            selfIsWall || getTileShape(grid, nx, ny, nz) === TileShape.SOLID_WALL
              ? CONDUCTION_DROP_WALL
              : CONDUCTION_DROP_OPEN;
          const cand = nTemp - drop;
          if (cand > target) {
            target = cand;
          }
        }
      }
    }

    const cur = getTileTemperatureAt(grid, tileIdx);
    let next = cur;
    if (cur < target) {
      next = Math.min(target, cur + 100);
      setTileTemperatureAt(grid, tileIdx, next);
    } else if (cur > target) {
      next = Math.max(target, cur - 100);
      setTileTemperatureAt(grid, tileIdx, next);
    }

    if (next !== cur) {
      if (world.tickDiagnostics !== undefined) {
        world.tickDiagnostics.thermalConductionUpdates++;
      }
      for (const [dx, dy, dz] of DIRS_6) {
        const nx = x + dx;
        const ny = y + dy;
        const nz = z + dz;
        if (!inBounds(grid, nx, ny, nz)) continue;
        if (!isTileRevealed(grid, nx, ny, nz)) continue;
        const nTemp = getTileTemperature(grid, nx, ny, nz);
        const drop =
          selfIsWall || getTileShape(grid, nx, ny, nz) === TileShape.SOLID_WALL
            ? CONDUCTION_DROP_WALL
            : CONDUCTION_DROP_OPEN;
        if (next - drop > nTemp || (cur > next && nTemp > TEMP_AMBIENT)) {
          world.activeTempTiles.add(coordsToIndex(grid, nx, ny, nz));
        }
      }
    }

    // Phase 10 (#27): Boiling purifies foul water.
    if (next >= TEMP_BOIL && world.hazards.foulWaterTiles.has(tileIdx)) {
      purifyWaterTile(world, tileIdx, "BOILED", events);
    }

    let burningItemRemains = false;
    if (next >= TEMP_IGNITE) {
      const itemsOnTile = [...getItemsOnTile(world.placement, tileIdx)];
      for (const itemId of itemsOnTile) {
        if (getU8(world.items.columns.alive, itemId) === 0) continue;
        const matId = asMaterialId(getU16(world.items.columns.materialId, itemId));
        const matClass = getMaterialDef(world.raws, matId).materialClass;
        if (isFlammableMaterialClass(matClass)) {
          callbacks.consumeItem(world, itemId, 1);
          if (getU8(world.items.columns.alive, itemId) === 1) {
            burningItemRemains = true;
          }
        }
      }
      if (lKind === LiquidKind.MAGMA && liquid > 0) {
        const uc = world.units.columns;
        for (let rawId = 1; rawId < world.units.nextId; rawId++) {
          if (getU8(uc.alive, rawId) === 0) continue;
          if (uc.tileIndex[rawId] === tileIdx) {
            callbacks.damageUnitFromHeat(world, asUnitId(rawId), 10, events);
          }
        }
      } else if (world.tick % 10 === 0) {
        // Non-magma thermal-bleed heat hazard.
        const uc = world.units.columns;
        for (let rawId = 1; rawId < world.units.nextId; rawId++) {
          if (getU8(uc.alive, rawId) === 0) continue;
          if (uc.tileIndex[rawId] === tileIdx) {
            callbacks.damageUnitFromHeat(world, asUnitId(rawId), 3, events);
          }
        }
      }
    }

    if (next === target && !burningItemRemains && !hasActiveFire) {
      world.activeTempTiles.delete(tileIdx);
    }
  }
}

export function getEffectiveItemTemperature(world: WorldState, itemId: ItemId): number {
  const kind = getItemLocationKind(world.placement, itemId);
  if (kind === LocationKind.ON_TILE) {
    const tileIdx = asTileIndex(world.placement.locationTarget[itemId] ?? 0);
    return getTileTemperatureAt(world.grid, tileIdx);
  }
  if (kind === LocationKind.HELD_BY_UNIT || kind === LocationKind.EQUIPPED_BY_UNIT) {
    const unitId = world.placement.locationTarget[itemId] ?? 0;
    const tileIdx = asTileIndex(world.units.columns.tileIndex[unitId] ?? 0);
    return getTileTemperatureAt(world.grid, tileIdx);
  }
  if (kind === LocationKind.IN_CONTAINER) {
    const containerId = asItemId(world.placement.locationTarget[itemId] ?? 0);
    if (containerId !== itemId) {
      return getEffectiveItemTemperature(world, containerId);
    }
  }
  return TEMP_AMBIENT;
}

export function isBarrierWorkshopKind(world: WorldState, buildingId: number): boolean {
  const wsId = asWorkshopTypeId(getU16(world.buildings.columns.workshopTypeId, buildingId));
  const def = getWorkshopTypeDef(world.raws, wsId);
  return def.kind === "BARRIER" || def.isDoor;
}
