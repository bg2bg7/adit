import { asTileIndex, NO_REGION, type TileIndex } from "@adit/raws";
import {
  coordsToIndex,
  getTileShape,
  hasStairDown,
  hasStairUp,
  inBounds,
  indexToX,
  indexToY,
  indexToZ,
  isTileWalkable,
  type VoxelGrid,
} from "./grid";
import { forEachWalkableNeighbor, getTileRegion, type RegionIndex } from "./regions";

/**
 * Reusable flat typed-array scratch buffer for allocation-free deterministic 3D A*.
 * Generation stamping avoids clearing entire arrays between path queries.
 */
export interface PathScratch {
  generation: number;
  readonly capacity: number;
  readonly gGen: Uint32Array;
  readonly cGen: Uint32Array;
  readonly gScore: Int32Array;
  readonly cameFrom: Int32Array;
  readonly heapTile: Int32Array;
  readonly heapG: Int32Array;
  readonly heapH: Int32Array;
  readonly heapF: Int32Array;
}

export function createPathScratch(tileCount: number): PathScratch {
  return {
    generation: 1,
    capacity: tileCount,
    gGen: new Uint32Array(tileCount),
    cGen: new Uint32Array(tileCount),
    gScore: new Int32Array(tileCount),
    cameFrom: new Int32Array(tileCount),
    heapTile: new Int32Array(Math.max(1024, Math.min(tileCount, 65536))),
    heapG: new Int32Array(Math.max(1024, Math.min(tileCount, 65536))),
    heapH: new Int32Array(Math.max(1024, Math.min(tileCount, 65536))),
    heapF: new Int32Array(Math.max(1024, Math.min(tileCount, 65536))),
  };
}

function nextGeneration(scratch: PathScratch): number {
  scratch.generation += 1;
  if (scratch.generation >= 0xfffffffe) {
    scratch.gGen.fill(0);
    scratch.cGen.fill(0);
    scratch.generation = 1;
  }
  return scratch.generation;
}

function compareHeapEntries(scratch: PathScratch, a: number, b: number): number {
  const af = scratch.heapF[a] ?? 0;
  const bf = scratch.heapF[b] ?? 0;
  if (af !== bf) return af - bf;
  const ah = scratch.heapH[a] ?? 0;
  const bh = scratch.heapH[b] ?? 0;
  if (ah !== bh) return ah - bh;
  return (scratch.heapTile[a] ?? 0) - (scratch.heapTile[b] ?? 0);
}

function swapHeapEntries(scratch: PathScratch, a: number, b: number): void {
  const t = scratch.heapTile[a] ?? 0;
  const g = scratch.heapG[a] ?? 0;
  const h = scratch.heapH[a] ?? 0;
  const f = scratch.heapF[a] ?? 0;
  scratch.heapTile[a] = scratch.heapTile[b] ?? 0;
  scratch.heapG[a] = scratch.heapG[b] ?? 0;
  scratch.heapH[a] = scratch.heapH[b] ?? 0;
  scratch.heapF[a] = scratch.heapF[b] ?? 0;
  scratch.heapTile[b] = t;
  scratch.heapG[b] = g;
  scratch.heapH[b] = h;
  scratch.heapF[b] = f;
}

function heuristic3DCoords(
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number,
): number {
  const dx = Math.abs(ax - bx);
  const dy = Math.abs(ay - by);
  const dz = Math.abs(az - bz);
  const diag = Math.min(dx, dy);
  const ortho = Math.max(dx, dy) - diag;
  return diag * 1414 + ortho * 1000 + dz * 1000;
}

/**
 * Deterministic 3D A* with O(1) WalkableRegion pre-filter, generation-stamped flat
 * TypedArrays, and strict tie-breaking on (f, h, tileIndex).
 * Returns path EXCLUDING startTile and INCLUDING goalTile, or null if unreachable.
 */
export function findPath3D(
  grid: VoxelGrid,
  regions: RegionIndex,
  startTile: TileIndex,
  goalTile: TileIndex,
  scratchArg?: PathScratch,
  maxExpanded = 16384,
  extraTileCost?: (tileIdx: TileIndex) => number,
): TileIndex[] | null {
  if (startTile === goalTile) return [];

  const startRegion = getTileRegion(regions, startTile);
  const goalRegion = getTileRegion(regions, goalTile);
  if (startRegion === NO_REGION || startRegion !== goalRegion) {
    return null;
  }

  const scratch =
    scratchArg !== undefined && scratchArg.capacity >= grid.tileCount
      ? scratchArg
      : createPathScratch(grid.tileCount);

  const gen = nextGeneration(scratch);
  const gx = indexToX(grid, goalTile);
  const gy = indexToY(grid, goalTile);
  const gz = indexToZ(grid, goalTile);
  const sx = indexToX(grid, startTile);
  const sy = indexToY(grid, startTile);
  const sz = indexToZ(grid, startTile);

  const heapCap = scratch.heapTile.length;
  let heapLen = 0;

  const push = (tile: number, g: number, h: number, f: number): void => {
    if (heapLen >= heapCap) return;
    let i = heapLen;
    heapLen += 1;
    scratch.heapTile[i] = tile;
    scratch.heapG[i] = g;
    scratch.heapH[i] = h;
    scratch.heapF[i] = f;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (compareHeapEntries(scratch, i, parent) >= 0) break;
      swapHeapEntries(scratch, i, parent);
      i = parent;
    }
  };

  const pop = (): number => {
    const topTile = scratch.heapTile[0] ?? 0;
    heapLen -= 1;
    if (heapLen > 0) {
      scratch.heapTile[0] = scratch.heapTile[heapLen] ?? 0;
      scratch.heapG[0] = scratch.heapG[heapLen] ?? 0;
      scratch.heapH[0] = scratch.heapH[heapLen] ?? 0;
      scratch.heapF[0] = scratch.heapF[heapLen] ?? 0;
      let i = 0;
      while (true) {
        const left = (i << 1) + 1;
        const right = left + 1;
        let smallest = i;
        if (left < heapLen && compareHeapEntries(scratch, left, smallest) < 0) {
          smallest = left;
        }
        if (right < heapLen && compareHeapEntries(scratch, right, smallest) < 0) {
          smallest = right;
        }
        if (smallest === i) break;
        swapHeapEntries(scratch, i, smallest);
        i = smallest;
      }
    }
    return topTile;
  };

  const h0 = heuristic3DCoords(sx, sy, sz, gx, gy, gz);
  scratch.gGen[startTile] = gen;
  scratch.gScore[startTile] = 0;
  scratch.cameFrom[startTile] = -1;
  push(startTile, 0, h0, h0);

  let expanded = 0;
  while (heapLen > 0 && expanded < maxExpanded) {
    const curTile = pop();
    if (scratch.cGen[curTile] === gen) continue;
    if (curTile === goalTile) {
      const path: TileIndex[] = [];
      let trace: number = goalTile;
      while (trace !== -1 && trace !== startTile) {
        path.push(asTileIndex(trace));
        trace = scratch.cameFrom[trace] ?? -1;
      }
      path.reverse();
      return path;
    }
    scratch.cGen[curTile] = gen;
    expanded += 1;
    const curG = scratch.gScore[curTile] ?? 0;

    forEachWalkableNeighbor(grid, asTileIndex(curTile), (neighbor, stepCost) => {
      if (scratch.cGen[neighbor] === gen) return;
      const extra = extraTileCost !== undefined ? extraTileCost(neighbor) : 0;
      const tentativeG = curG + stepCost + extra;
      const visitedG = scratch.gGen[neighbor] === gen;
      const prevG = visitedG ? (scratch.gScore[neighbor] ?? 0) : 0x7fffffff;
      if (!visitedG || tentativeG < prevG) {
        scratch.gGen[neighbor] = gen;
        scratch.gScore[neighbor] = tentativeG;
        scratch.cameFrom[neighbor] = curTile;
        const nx = indexToX(grid, neighbor);
        const ny = indexToY(grid, neighbor);
        const nz = indexToZ(grid, neighbor);
        const h = heuristic3DCoords(nx, ny, nz, gx, gy, gz);
        push(neighbor, tentativeG, h, tentativeG + h);
      }
    });
  }

  return null;
}

/**
 * Returns deterministic sorted candidate walkable tiles from which a miner can work targetTile:
 *  1. Same-Z 8-neighbors
 *  2. Directly below (z - 1) if that tile has upward stair access
 *  3. Directly above (z + 1) if that tile has downward stair access
 */
export function findMiningWorkTiles(grid: VoxelGrid, targetTile: TileIndex): TileIndex[] {
  const tx = indexToX(grid, targetTile);
  const ty = indexToY(grid, targetTile);
  const tz = indexToZ(grid, targetTile);
  const candidates: TileIndex[] = [];

  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      if (dx === 0 && dy === 0) continue;
      const nx = tx + dx;
      const ny = ty + dy;
      if (isTileWalkable(grid, nx, ny, tz)) {
        candidates.push(coordsToIndex(grid, nx, ny, tz));
      }
    }
  }

  if (inBounds(grid, tx, ty, tz - 1)) {
    const belowShape = getTileShape(grid, tx, ty, tz - 1);
    if (hasStairUp(belowShape)) {
      candidates.push(coordsToIndex(grid, tx, ty, tz - 1));
    }
  }

  if (inBounds(grid, tx, ty, tz + 1)) {
    const aboveShape = getTileShape(grid, tx, ty, tz + 1);
    if (hasStairDown(aboveShape)) {
      candidates.push(coordsToIndex(grid, tx, ty, tz + 1));
    }
  }

  candidates.sort((a, b) => a - b);
  return candidates;
}
