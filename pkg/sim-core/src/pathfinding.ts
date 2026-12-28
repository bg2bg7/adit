import { NO_REGION, type TileIndex } from "@adit/raws";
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

interface HeapNode {
  readonly tile: TileIndex;
  readonly g: number;
  readonly h: number;
  readonly f: number;
}

function compareNodes(a: HeapNode, b: HeapNode): number {
  if (a.f !== b.f) return a.f - b.f;
  if (a.h !== b.h) return a.h - b.h;
  return a.tile - b.tile;
}

function heapPush(heap: HeapNode[], node: HeapNode): void {
  heap.push(node);
  let i = heap.length - 1;
  while (i > 0) {
    const parentIdx = (i - 1) >> 1;
    const cur = heap[i];
    const parent = heap[parentIdx];
    if (cur === undefined || parent === undefined || compareNodes(cur, parent) >= 0) break;
    heap[i] = parent;
    heap[parentIdx] = cur;
    i = parentIdx;
  }
}

function heapPop(heap: HeapNode[]): HeapNode | undefined {
  if (heap.length === 0) return undefined;
  const top = heap[0];
  const last = heap.pop();
  if (heap.length > 0 && last !== undefined) {
    heap[0] = last;
    let i = 0;
    const len = heap.length;
    while (true) {
      const left = (i << 1) + 1;
      const right = left + 1;
      let smallest = i;
      const sNode = heap[smallest];
      const lNode = left < len ? heap[left] : undefined;
      const rNode = right < len ? heap[right] : undefined;
      if (lNode !== undefined && sNode !== undefined && compareNodes(lNode, sNode) < 0) {
        smallest = left;
      }
      const smNode = heap[smallest];
      if (rNode !== undefined && smNode !== undefined && compareNodes(rNode, smNode) < 0) {
        smallest = right;
      }
      if (smallest === i) break;
      const cur = heap[i];
      const swap = heap[smallest];
      if (cur === undefined || swap === undefined) break;
      heap[i] = swap;
      heap[smallest] = cur;
      i = smallest;
    }
  }
  return top;
}

function heuristic3D(grid: VoxelGrid, a: TileIndex, b: TileIndex): number {
  const dx = Math.abs(indexToX(grid, a) - indexToX(grid, b));
  const dy = Math.abs(indexToY(grid, a) - indexToY(grid, b));
  const dz = Math.abs(indexToZ(grid, a) - indexToZ(grid, b));
  const diag = Math.min(dx, dy);
  const ortho = Math.max(dx, dy) - diag;
  return diag * 1414 + ortho * 1000 + dz * 1000;
}

/**
 * Deterministic 3D A* with O(1) WalkableRegion pre-filter and strict tie-breaking
 * on (f, h, tileIndex). Returns the path EXCLUDING startTile and INCLUDING goalTile,
 * or null if unreachable. Returns [] if startTile === goalTile.
 */
export function findPath3D(
  grid: VoxelGrid,
  regions: RegionIndex,
  startTile: TileIndex,
  goalTile: TileIndex,
): TileIndex[] | null {
  if (startTile === goalTile) return [];

  const startRegion = getTileRegion(regions, startTile);
  const goalRegion = getTileRegion(regions, goalTile);
  if (startRegion === NO_REGION || startRegion !== goalRegion) {
    return null;
  }

  const open: HeapNode[] = [];
  const gScore = new Map<TileIndex, number>();
  const cameFrom = new Map<TileIndex, TileIndex>();
  const closed = new Set<TileIndex>();

  const h0 = heuristic3D(grid, startTile, goalTile);
  gScore.set(startTile, 0);
  heapPush(open, { tile: startTile, g: 0, h: h0, f: h0 });

  while (open.length > 0) {
    const cur = heapPop(open);
    if (cur === undefined) break;
    if (closed.has(cur.tile)) continue;
    if (cur.tile === goalTile) {
      const path: TileIndex[] = [];
      let trace: TileIndex | undefined = goalTile;
      while (trace !== undefined && trace !== startTile) {
        path.push(trace);
        trace = cameFrom.get(trace);
      }
      path.reverse();
      return path;
    }
    closed.add(cur.tile);

    forEachWalkableNeighbor(grid, cur.tile, (neighbor, stepCost) => {
      if (closed.has(neighbor)) return;
      const tentativeG = cur.g + stepCost;
      const prevG = gScore.get(neighbor);
      if (prevG === undefined || tentativeG < prevG) {
        gScore.set(neighbor, tentativeG);
        cameFrom.set(neighbor, cur.tile);
        const h = heuristic3D(grid, neighbor, goalTile);
        heapPush(open, { tile: neighbor, g: tentativeG, h, f: tentativeG + h });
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
