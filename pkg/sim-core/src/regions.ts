import { asRegionId, NO_REGION, type RegionId, type TileIndex } from "@adit/raws";
import {
  coordsToIndex,
  getTileFlags,
  getTileShape,
  hasStairDown,
  hasStairUp,
  inBounds,
  indexToX,
  indexToY,
  indexToZ,
  isTileWalkable,
  TileFlag,
  TileShape,
  type VoxelGrid,
} from "./grid";
import { getU32 } from "./soa/access";

export interface RegionIndex {
  /** SharedArrayBuffer-backed Uint32Array(tileCount). 0 = non-walkable. */
  readonly regionIdByTile: Uint32Array;
  readonly regionSizes: Map<RegionId, number>;
  nextRegionId: number;
}

export type RegionChangeListener = (
  tileIdx: TileIndex,
  oldRegion: RegionId,
  newRegion: RegionId,
) => void;

export function createRegionIndex(tileCount: number): RegionIndex {
  const sab = new SharedArrayBuffer(tileCount * 4);
  return {
    regionIdByTile: new Uint32Array(sab),
    regionSizes: new Map<RegionId, number>(),
    nextRegionId: 1,
  };
}

export function getTileRegion(regions: RegionIndex, tileIdx: TileIndex): RegionId {
  return asRegionId(getU32(regions.regionIdByTile, tileIdx));
}

function setTileRegionRaw(
  regions: RegionIndex,
  tileIdx: TileIndex,
  newRegion: RegionId,
  onChange?: RegionChangeListener,
): RegionId {
  const oldRegion = asRegionId(getU32(regions.regionIdByTile, tileIdx));
  if (oldRegion === newRegion) return oldRegion;

  regions.regionIdByTile[tileIdx] = newRegion;
  if (oldRegion !== NO_REGION) {
    const oldSize = (regions.regionSizes.get(oldRegion) ?? 0) - 1;
    if (oldSize <= 0) {
      regions.regionSizes.delete(oldRegion);
    } else {
      regions.regionSizes.set(oldRegion, oldSize);
    }
  }
  if (newRegion !== NO_REGION) {
    regions.regionSizes.set(newRegion, (regions.regionSizes.get(newRegion) ?? 0) + 1);
  }
  if (onChange !== undefined) {
    onChange(tileIdx, oldRegion, newRegion);
  }
  return oldRegion;
}

/**
 * Single symmetric 3D walkability neighbor generator shared by WalkableRegion,
 * the brute-force 3D BFS oracle, and deterministic 3D A* pathfinding.
 */
export function forEachWalkableNeighbor(
  grid: VoxelGrid,
  tileIdx: TileIndex,
  visit: (neighborIdx: TileIndex, stepCost: number) => void,
): void {
  const x = indexToX(grid, tileIdx);
  const y = indexToY(grid, tileIdx);
  const z = indexToZ(grid, tileIdx);
  const shape = getTileShape(grid, x, y, z);
  if (!isTileWalkable(grid, x, y, z)) return;

  const isBarrierPinchWall = (bx: number, by: number, bz: number): boolean => {
    const bShape = getTileShape(grid, bx, by, bz);
    if (bShape === TileShape.SOLID_WALL) return true;
    return (getTileFlags(grid, bx, by, bz) & TileFlag.BARRIER_BLOCKS_MOVE) !== 0;
  };

  // 1. Same-Z 8-way movement (symmetric diagonal corner-pinch prevention).
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      if (dx === 0 && dy === 0) continue;
      const nx = x + dx;
      const ny = y + dy;
      if (!inBounds(grid, nx, ny, z)) continue;
      if (!isTileWalkable(grid, nx, ny, z)) continue;
      if (dx !== 0 && dy !== 0) {
        if (isBarrierPinchWall(x + dx, y, z) && isBarrierPinchWall(x, y + dy, z)) {
          continue;
        }
        visit(coordsToIndex(grid, nx, ny, z), 1414);
      } else {
        visit(coordsToIndex(grid, nx, ny, z), 1000);
      }
    }
  }

  // 2. Vertical stair transitions.
  if (hasStairUp(shape) && inBounds(grid, x, y, z + 1)) {
    const upShape = getTileShape(grid, x, y, z + 1);
    if (hasStairDown(upShape) && isTileWalkable(grid, x, y, z + 1)) {
      visit(coordsToIndex(grid, x, y, z + 1), 1000);
    }
  }
  if (hasStairDown(shape) && inBounds(grid, x, y, z - 1)) {
    const downShape = getTileShape(grid, x, y, z - 1);
    if (hasStairUp(downShape) && isTileWalkable(grid, x, y, z - 1)) {
      visit(coordsToIndex(grid, x, y, z - 1), 1000);
    }
  }

  // 3. Symmetric 3D ramp-up transitions: (x, y, z) is RAMP_UP with OPEN_SPACE (and no bridge/barrier) directly above.
  const isClearRampHeadroom = (hx: number, hy: number, hz: number): boolean => {
    if (getTileShape(grid, hx, hy, hz) !== TileShape.OPEN_SPACE) return false;
    const hf = getTileFlags(grid, hx, hy, hz);
    return (hf & (TileFlag.BRIDGE_FLOOR | TileFlag.BARRIER_BLOCKS_MOVE)) === 0;
  };

  if (shape === TileShape.RAMP_UP && inBounds(grid, x, y, z + 1)) {
    if (isClearRampHeadroom(x, y, z + 1)) {
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (dx === 0 && dy === 0) continue;
          const nx = x + dx;
          const ny = y + dy;
          if (!inBounds(grid, nx, ny, z + 1)) continue;
          if (isTileWalkable(grid, nx, ny, z + 1)) {
            visit(coordsToIndex(grid, nx, ny, z + 1), 1000);
          }
        }
      }
    }
  }

  // 4. Reverse ramp-down transitions: adjacent (x + dx, y + dy, z - 1) is walkable RAMP_UP with clear headroom above.
  if (inBounds(grid, x, y, z - 1)) {
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (dx === 0 && dy === 0) continue;
        const nx = x + dx;
        const ny = y + dy;
        if (!inBounds(grid, nx, ny, z)) continue;
        if (!isClearRampHeadroom(nx, ny, z)) continue;
        if (
          getTileShape(grid, nx, ny, z - 1) === TileShape.RAMP_UP &&
          isTileWalkable(grid, nx, ny, z - 1)
        ) {
          visit(coordsToIndex(grid, nx, ny, z - 1), 1000);
        }
      }
    }
  }
}

/**
 * Full-grid brute-force 3D BFS reference oracle returning a fresh regionIdByTile buffer.
 */
export function computeReferenceRegionsBfs(grid: VoxelGrid): Uint32Array {
  const out = new Uint32Array(grid.tileCount);
  const queue: TileIndex[] = [];
  let nextId = 1;

  for (let i = 0; i < grid.tileCount; i++) {
    const startIdx = i as TileIndex;
    if (getU32(out, startIdx) !== 0) continue;
    const x = indexToX(grid, startIdx);
    const y = indexToY(grid, startIdx);
    const z = indexToZ(grid, startIdx);
    if (!isTileWalkable(grid, x, y, z)) continue;

    const rid = nextId++;
    out[startIdx] = rid;
    queue.length = 0;
    queue.push(startIdx);
    let head = 0;
    while (head < queue.length) {
      const cur = queue[head];
      head++;
      if (cur === undefined) break;
      forEachWalkableNeighbor(grid, cur, (neighbor) => {
        if (getU32(out, neighbor) === 0) {
          out[neighbor] = rid;
          queue.push(neighbor);
        }
      });
    }
  }
  return out;
}

/**
 * Rebuild regionIndex from scratch using full 3D BFS.
 */
export function rebuildAllRegions(
  grid: VoxelGrid,
  regions: RegionIndex,
  onChange?: RegionChangeListener,
): void {
  const prev = new Uint32Array(regions.regionIdByTile);
  regions.regionIdByTile.fill(0);
  regions.regionSizes.clear();
  regions.nextRegionId = 1;

  const ref = computeReferenceRegionsBfs(grid);
  let maxId = 0;
  for (let i = 0; i < grid.tileCount; i++) {
    const rid = asRegionId(getU32(ref, i));
    regions.regionIdByTile[i] = rid;
    if (rid !== NO_REGION) {
      regions.regionSizes.set(rid, (regions.regionSizes.get(rid) ?? 0) + 1);
      if (rid > maxId) maxId = rid;
    }
    if (onChange !== undefined) {
      const oldRid = asRegionId(getU32(prev, i));
      if (oldRid !== rid) {
        onChange(i as TileIndex, oldRid, rid);
      }
    }
  }
  regions.nextRegionId = maxId + 1;
}

function collectPotentialAffectedNeighbors(
  grid: VoxelGrid,
  tileIdx: TileIndex,
  out: Set<TileIndex>,
): void {
  const x = indexToX(grid, tileIdx);
  const y = indexToY(grid, tileIdx);
  const z = indexToZ(grid, tileIdx);

  // Same-Z 8 neighbors (includes diagonal corner-pinch partners)
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      if (dx === 0 && dy === 0) continue;
      if (inBounds(grid, x + dx, y + dy, z)) {
        out.add(coordsToIndex(grid, x + dx, y + dy, z));
      }
    }
  }
  // Vertical stair neighbors
  if (inBounds(grid, x, y, z + 1)) {
    out.add(coordsToIndex(grid, x, y, z + 1));
  }
  if (inBounds(grid, x, y, z - 1)) {
    out.add(coordsToIndex(grid, x, y, z - 1));
  }
  // Ramp headroom changes at (x, y, z) affect (x, y, z - 1) and (x+dx, y+dy, z)
  if (inBounds(grid, x, y, z - 1)) {
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (inBounds(grid, x + dx, y + dy, z - 1)) {
          out.add(coordsToIndex(grid, x + dx, y + dy, z - 1));
        }
      }
    }
  }
  // Ramp below changes affect (x+dx, y+dy, z+1)
  if (inBounds(grid, x, y, z + 1)) {
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (inBounds(grid, x + dx, y + dy, z + 1)) {
          out.add(coordsToIndex(grid, x + dx, y + dy, z + 1));
        }
      }
    }
  }
}

interface Frontier {
  readonly id: number;
  readonly queue: TileIndex[];
  head: number;
  readonly visited: Set<TileIndex>;
  done: boolean;
}

function findRoot(parents: number[], id: number): number {
  let root = id;
  while ((parents[root] ?? root) !== root) {
    root = parents[root] ?? root;
  }
  let cur = id;
  while ((parents[cur] ?? cur) !== root) {
    const next = parents[cur] ?? cur;
    parents[cur] = root;
    cur = next;
  }
  return root;
}

function relabelComponent(
  grid: VoxelGrid,
  regions: RegionIndex,
  startTile: TileIndex,
  targetRegion: RegionId,
  onChange?: RegionChangeListener,
): void {
  const queue: TileIndex[] = [startTile];
  setTileRegionRaw(regions, startTile, targetRegion, onChange);
  let head = 0;
  while (head < queue.length) {
    const cur = queue[head];
    head++;
    if (cur === undefined) break;
    forEachWalkableNeighbor(grid, cur, (neighbor) => {
      if (getTileRegion(regions, neighbor) !== targetRegion) {
        setTileRegionRaw(regions, neighbor, targetRegion, onChange);
        queue.push(neighbor);
      }
    });
  }
}

/**
 * Incrementally updates WalkableRegion connected components after one or more
 * voxel geometry mutations. Handles:
 *  - New isolated walkable tiles (O(1) new regionId)
 *  - Extending an existing region (O(1))
 *  - Merging 2+ regions (relabels smaller components into largest)
 *  - Splitting a region (interleaved multi-frontier local BFS stopping when <= 1 active frontier)
 *  - Headroom/corner-pinch indirect edge removals and additions
 */
export function updateRegionsForChangedTiles(
  grid: VoxelGrid,
  regions: RegionIndex,
  changedTiles: readonly TileIndex[],
  onChange?: RegionChangeListener,
): void {
  if (changedTiles.length === 0) return;

  const affectedSet = new Set<TileIndex>();
  for (const idx of changedTiles) {
    affectedSet.add(idx);
    collectPotentialAffectedNeighbors(grid, idx, affectedSet);
  }

  // Group all currently-walkable affected tiles and clear any non-walkable changed tiles.
  const seedRegionCandidates = new Map<RegionId, Set<TileIndex>>();
  const walkableNewOrChanged: TileIndex[] = [];

  for (const idx of changedTiles) {
    const x = indexToX(grid, idx);
    const y = indexToY(grid, idx);
    const z = indexToZ(grid, idx);
    const walkable = isTileWalkable(grid, x, y, z);
    if (!walkable) {
      setTileRegionRaw(regions, idx, NO_REGION, onChange);
    } else {
      walkableNewOrChanged.push(idx);
    }
  }

  for (const idx of affectedSet) {
    const rid = getTileRegion(regions, idx);
    if (rid === NO_REGION) continue;
    const x = indexToX(grid, idx);
    const y = indexToY(grid, idx);
    const z = indexToZ(grid, idx);
    if (!isTileWalkable(grid, x, y, z)) {
      setTileRegionRaw(regions, idx, NO_REGION, onChange);
      continue;
    }
    let set = seedRegionCandidates.get(rid);
    if (set === undefined) {
      set = new Set<TileIndex>();
      seedRegionCandidates.set(rid, set);
    }
    set.add(idx);
  }

  // Step 1: Detect splits within each previously existing region using interleaved BFS frontiers.
  // Because edges may have been removed (e.g., digging out a tile, building a wall for corner-pinch,
  // or blocking ramp headroom), check each old region's affected tiles.
  for (const [oldRegion, seedsSet] of seedRegionCandidates) {
    const seeds = [...seedsSet].sort((a, b) => a - b);
    if (seeds.length <= 1) continue;

    // Fast path: assign all seeds to frontiers and run interleaved local BFS strictly within oldRegion.
    const frontiers: Frontier[] = [];
    const ownerByTile = new Map<TileIndex, number>();
    const parents: number[] = [];

    for (let i = 0; i < seeds.length; i++) {
      const seed = seeds[i];
      if (seed === undefined) continue;
      if (getTileRegion(regions, seed) !== oldRegion) continue;
      const fid = frontiers.length;
      const visited = new Set<TileIndex>([seed]);
      frontiers.push({ id: fid, queue: [seed], head: 0, visited, done: false });
      ownerByTile.set(seed, fid);
      parents.push(fid);
    }

    if (frontiers.length <= 1) continue;

    const countActiveRoots = (): number => {
      const roots = new Set<number>();
      for (const f of frontiers) {
        if (!f.done) {
          roots.add(findRoot(parents, f.id));
        }
      }
      return roots.size;
    };

    const countAllDistinctRoots = (): number => {
      const roots = new Set<number>();
      for (const f of frontiers) {
        roots.add(findRoot(parents, f.id));
      }
      return roots.size;
    };

    // Keep expanding while at least one frontier is still unfinished and more than 1 root exists.
    let progressed = true;
    while (progressed && countAllDistinctRoots() > 1 && countActiveRoots() > 0) {
      progressed = false;
      for (const f of frontiers) {
        if (f.done) continue;
        // Stop early if only one root still has unfinished work AND no other root was exhausted separately.
        let otherRootExhausted = false;
        const myRoot = findRoot(parents, f.id);
        let otherRootActive = false;
        for (const other of frontiers) {
          const oRoot = findRoot(parents, other.id);
          if (oRoot === myRoot) continue;
          if (other.done) otherRootExhausted = true;
          else otherRootActive = true;
        }
        if (!otherRootActive && !otherRootExhausted) {
          // Single remaining root; done!
          progressed = false;
          break;
        }
        if (otherRootExhausted && !otherRootActive) {
          // All other distinct roots finished without meeting us; we are the main remaining body!
          progressed = false;
          break;
        }

        // Expand one node from this frontier.
        const cur = f.queue[f.head];
        if (cur === undefined) {
          f.done = true;
          continue;
        }
        f.head++;
        progressed = true;

        forEachWalkableNeighbor(grid, cur, (neighbor) => {
          if (getTileRegion(regions, neighbor) !== oldRegion) return;
          const existingOwner = ownerByTile.get(neighbor);
          if (existingOwner === undefined) {
            ownerByTile.set(neighbor, f.id);
            f.visited.add(neighbor);
            f.queue.push(neighbor);
          } else {
            const rA = findRoot(parents, f.id);
            const rB = findRoot(parents, existingOwner);
            if (rA !== rB) {
              if (rA < rB) parents[rB] = rA;
              else parents[rA] = rB;
            }
          }
        });

        if (f.head >= f.queue.length) {
          f.done = true;
        }
      }
    }

    // Group visited tiles by final root. Keep the largest root (or the unfinished root) on oldRegion.
    const groups = new Map<number, { tiles: Set<TileIndex>; hasActive: boolean }>();
    for (const f of frontiers) {
      const root = findRoot(parents, f.id);
      let grp = groups.get(root);
      if (grp === undefined) {
        grp = { tiles: new Set<TileIndex>(), hasActive: false };
        groups.set(root, grp);
      }
      if (!f.done) grp.hasActive = true;
      for (const t of f.visited) {
        grp.tiles.add(t);
      }
    }

    if (groups.size > 1) {
      let keeperRoot = -1;
      let keeperSize = -1;
      for (const [root, grp] of groups) {
        if (grp.hasActive) {
          keeperRoot = root;
          break;
        }
        if (grp.tiles.size > keeperSize || (grp.tiles.size === keeperSize && root < keeperRoot)) {
          keeperSize = grp.tiles.size;
          keeperRoot = root;
        }
      }

      const sortedRoots = [...groups.keys()].sort((a, b) => a - b);
      for (const root of sortedRoots) {
        if (root === keeperRoot) continue;
        const grp = groups.get(root);
        if (grp === undefined) continue;
        const newRid = asRegionId(regions.nextRegionId++);
        for (const t of grp.tiles) {
          setTileRegionRaw(regions, t, newRid, onChange);
        }
      }
    }
  }

  // Step 2: Assign newly walkable tiles (and merge any distinct regions now bridged across edges).
  const sortedWalkable = [...walkableNewOrChanged].sort((a, b) => a - b);
  for (const idx of sortedWalkable) {
    if (getTileRegion(regions, idx) !== NO_REGION) continue;
    const neighborRegions = new Set<RegionId>();
    forEachWalkableNeighbor(grid, idx, (neighbor) => {
      const nr = getTileRegion(regions, neighbor);
      if (nr !== NO_REGION) neighborRegions.add(nr);
    });
    if (neighborRegions.size === 0) {
      const fresh = asRegionId(regions.nextRegionId++);
      setTileRegionRaw(regions, idx, fresh, onChange);
    } else {
      // Pick the largest existing neighbor region (tie-break: lowest RegionId).
      let bestRegion = NO_REGION;
      let bestSize = -1;
      for (const nr of neighborRegions) {
        const sz = regions.regionSizes.get(nr) ?? 0;
        if (sz > bestSize || (sz === bestSize && nr < bestRegion)) {
          bestSize = sz;
          bestRegion = nr;
        }
      }
      setTileRegionRaw(regions, idx, bestRegion, onChange);
    }
  }

  // Step 3: Check every affected walkable tile for any cross-region edge created by the mutation
  // (e.g., removing a wall unblocks a diagonal, digging headroom enables a ramp, or carving stairs).
  for (const idx of affectedSet) {
    const myRegion = getTileRegion(regions, idx);
    if (myRegion === NO_REGION) continue;

    let mergeTarget = myRegion;
    let mergeSize = regions.regionSizes.get(myRegion) ?? 0;
    const toMerge: TileIndex[] = [];

    forEachWalkableNeighbor(grid, idx, (neighbor) => {
      const nr = getTileRegion(regions, neighbor);
      if (nr === NO_REGION || nr === myRegion) return;
      const nSize = regions.regionSizes.get(nr) ?? 0;
      if (nSize > mergeSize || (nSize === mergeSize && nr < mergeTarget)) {
        mergeTarget = nr;
        mergeSize = nSize;
      }
      toMerge.push(neighbor);
    });

    if (toMerge.length > 0) {
      if (myRegion !== mergeTarget) {
        relabelComponent(grid, regions, idx, mergeTarget, onChange);
      }
      for (const neighbor of toMerge) {
        if (getTileRegion(regions, neighbor) !== mergeTarget) {
          relabelComponent(grid, regions, neighbor, mergeTarget, onChange);
        }
      }
    }
  }
}
