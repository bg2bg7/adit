import { asItemTypeId, getItemTypeDef, type TileIndex, type UnitId } from "@adit/raws";
import {
  CHUNK_VOLUME,
  coordsToIndex,
  getTileFlags,
  inBounds,
  indexToX,
  indexToY,
  indexToZ,
  isTileRevealedAt,
  TileFlag,
  type VoxelGrid,
} from "./grid";
import { JobKind, UnitFaction, type WorldState } from "./sim";
import { getU8, getU16, getU32 } from "./soa/access";
import { getUnitEquippedItems } from "./tables/placement";

export interface InfluenceGridState {
  lastInfluenceTick: number;
  readonly citizenThreatChunks: Map<number, Uint16Array>;
  readonly hostileThreatChunks: Map<number, Uint16Array>;
  readonly hazardMemoryByFaction: Map<number, Map<TileIndex, number>>;
}

function getChunkIndexAndOffset(
  grid: VoxelGrid,
  x: number,
  y: number,
  z: number,
): { readonly chunkIndex: number; readonly offset: number } {
  const cx = x >> 4;
  const cy = y >> 4;
  const cz = z >> 4;
  const lx = x & 15;
  const ly = y & 15;
  const lz = z & 15;
  return {
    chunkIndex: cx + cy * grid.chunksX + cz * grid.chunksX * grid.chunksY,
    offset: lx + (ly << 4) + (lz << 8),
  };
}

function addThreatAt(
  chunks: Map<number, Uint16Array>,
  grid: VoxelGrid,
  x: number,
  y: number,
  z: number,
  amount: number,
): void {
  if (!inBounds(grid, x, y, z)) return;
  const { chunkIndex, offset } = getChunkIndexAndOffset(grid, x, y, z);
  let buf = chunks.get(chunkIndex);
  if (buf === undefined) {
    buf = new Uint16Array(CHUNK_VOLUME);
    chunks.set(chunkIndex, buf);
  }
  const next = (buf[offset] ?? 0) + amount;
  buf[offset] = Math.min(next, 65535);
}

/**
 * Pure integer 3D Bresenham line-of-sight check respecting TileFlag.BLOCKS_SIGHT.
 * Start and end tiles are excluded so units standing in/behind open fortifications can shoot out.
 */
export function hasLineOfSight(
  grid: VoxelGrid,
  x0: number,
  y0: number,
  z0: number,
  x1: number,
  y1: number,
  z1: number,
): boolean {
  if (!inBounds(grid, x0, y0, z0) || !inBounds(grid, x1, y1, z1)) return false;
  if (x0 === x1 && y0 === y1 && z0 === z1) return true;

  let x = x0;
  let y = y0;
  let z = z0;
  const dx = Math.abs(x1 - x0);
  const dy = Math.abs(y1 - y0);
  const dz = Math.abs(z1 - z0);
  const sx = x1 >= x0 ? 1 : -1;
  const sy = y1 >= y0 ? 1 : -1;
  const sz = z1 >= z0 ? 1 : -1;

  if (dx >= dy && dx >= dz) {
    let p1 = 2 * dy - dx;
    let p2 = 2 * dz - dx;
    while (x !== x1) {
      x += sx;
      if (p1 >= 0) {
        y += sy;
        p1 -= 2 * dx;
      }
      if (p2 >= 0) {
        z += sz;
        p2 -= 2 * dx;
      }
      p1 += 2 * dy;
      p2 += 2 * dz;
      if (x === x1 && y === y1 && z === z1) break;
      if ((getTileFlags(grid, x, y, z) & TileFlag.BLOCKS_SIGHT) !== 0) return false;
    }
  } else if (dy >= dx && dy >= dz) {
    let p1 = 2 * dx - dy;
    let p2 = 2 * dz - dy;
    while (y !== y1) {
      y += sy;
      if (p1 >= 0) {
        x += sx;
        p1 -= 2 * dy;
      }
      if (p2 >= 0) {
        z += sz;
        p2 -= 2 * dy;
      }
      p1 += 2 * dx;
      p2 += 2 * dz;
      if (x === x1 && y === y1 && z === z1) break;
      if ((getTileFlags(grid, x, y, z) & TileFlag.BLOCKS_SIGHT) !== 0) return false;
    }
  } else {
    let p1 = 2 * dy - dz;
    let p2 = 2 * dx - dz;
    while (z !== z1) {
      z += sz;
      if (p1 >= 0) {
        y += sy;
        p1 -= 2 * dz;
      }
      if (p2 >= 0) {
        x += sx;
        p2 -= 2 * dz;
      }
      p1 += 2 * dy;
      p2 += 2 * dx;
      if (x === x1 && y === y1 && z === z1) break;
      if ((getTileFlags(grid, x, y, z) & TileFlag.BLOCKS_SIGHT) !== 0) return false;
    }
  }
  return true;
}

export function getCitizenThreatAt(
  state: InfluenceGridState,
  grid: VoxelGrid,
  tileIdx: TileIndex,
): number {
  const x = indexToX(grid, tileIdx);
  const y = indexToY(grid, tileIdx);
  const z = indexToZ(grid, tileIdx);
  const { chunkIndex, offset } = getChunkIndexAndOffset(grid, x, y, z);
  const buf = state.citizenThreatChunks.get(chunkIndex);
  return buf === undefined ? 0 : (buf[offset] ?? 0);
}

export function getHostileThreatAt(
  state: InfluenceGridState,
  grid: VoxelGrid,
  tileIdx: TileIndex,
): number {
  const x = indexToX(grid, tileIdx);
  const y = indexToY(grid, tileIdx);
  const z = indexToZ(grid, tileIdx);
  const { chunkIndex, offset } = getChunkIndexAndOffset(grid, x, y, z);
  const buf = state.hostileThreatChunks.get(chunkIndex);
  return buf === undefined ? 0 : (buf[offset] ?? 0);
}

export function getFactionHazardAt(
  state: InfluenceGridState,
  factionId: number,
  tileIdx: TileIndex,
): number {
  return state.hazardMemoryByFaction.get(factionId)?.get(tileIdx) ?? 0;
}

export function addHazardMemoryEntry(
  state: InfluenceGridState,
  factionId: number,
  tileIdx: TileIndex,
  weight: number,
): void {
  let mem = state.hazardMemoryByFaction.get(factionId);
  if (mem === undefined) {
    mem = new Map<TileIndex, number>();
    state.hazardMemoryByFaction.set(factionId, mem);
  }
  const prev = mem.get(tileIdx) ?? 0;
  mem.set(tileIdx, Math.min(200, prev + weight));
}

/**
 * Fog-fair Hazard Memory recorder:
 * Records tileIndex into the faction's hazard memory ONLY if forceRecord is true
 * (e.g., surviving victim or scout lost-contact point) OR an alive same-faction unit
 * within Manhattan distance 10 has unobstructed LOS to tileIndex.
 */
export function recordWitnessedHazard(
  world: WorldState,
  factionId: number,
  tileIdx: TileIndex,
  weight: number,
  victimUnitId: UnitId,
  forceRecord = false,
): boolean {
  const uc = world.units.columns;
  const tx = indexToX(world.grid, tileIdx);
  const ty = indexToY(world.grid, tileIdx);
  const tz = indexToZ(world.grid, tileIdx);

  let witnessed = forceRecord;
  if (!witnessed) {
    for (let rawU = 1; rawU < world.units.nextId; rawU++) {
      const uId = rawU as UnitId;
      if (getU8(uc.alive, uId) === 0) continue;
      if (getU8(uc.faction, uId) !== factionId) continue;
      if (uId === victimUnitId) {
        witnessed = true;
        break;
      }
      const uTile = getU32(uc.tileIndex, uId) as TileIndex;
      const ux = indexToX(world.grid, uTile);
      const uy = indexToY(world.grid, uTile);
      const uz = indexToZ(world.grid, uTile);
      if (uz !== tz) continue;
      if (Math.abs(ux - tx) + Math.abs(uy - ty) > 10) continue;
      if (hasLineOfSight(world.grid, ux, uy, uz, tx, ty, tz)) {
        witnessed = true;
        break;
      }
    }
  }
  if (!witnessed) return false;
  addHazardMemoryEntry(world.tactical, factionId, tileIdx, weight);
  return true;
}

function unitHasEquippedRanged(world: WorldState, unitId: UnitId): boolean {
  const eq = getUnitEquippedItems(world.placement, unitId);
  for (const itemId of eq) {
    if (getU8(world.items.columns.alive, itemId) === 0) continue;
    const itDef = getItemTypeDef(
      world.raws,
      asItemTypeId(getU16(world.items.columns.itemTypeId, itemId)),
    );
    if (itDef.tags.includes("RANGED")) return true;
  }
  return false;
}

const RANGED_DIRS: readonly (readonly [number, number])[] = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
  [1, 1],
  [1, -1],
  [-1, 1],
  [-1, -1],
];

/**
 * Recomputes sparse 16x16x16 combat influence maps strictly for chunks touched
 * by active fighters. Zero allocations when no hostiles are alive.
 */
export function recomputeSparseInfluenceMaps(world: WorldState): void {
  const tactical = world.tactical;
  tactical.citizenThreatChunks.clear();
  tactical.hostileThreatChunks.clear();
  tactical.lastInfluenceTick = world.tick;

  const uc = world.units.columns;
  const hostiles: {
    readonly uId: UnitId;
    readonly x: number;
    readonly y: number;
    readonly z: number;
  }[] = [];
  for (let rawU = 1; rawU < world.units.nextId; rawU++) {
    const uId = rawU as UnitId;
    if (getU8(uc.alive, uId) === 0) continue;
    if (getU8(uc.faction, uId) !== UnitFaction.HOSTILE) continue;
    const t = getU32(uc.tileIndex, uId) as TileIndex;
    if (!isTileRevealedAt(world.grid, t)) continue;
    hostiles.push({
      uId,
      x: indexToX(world.grid, t),
      y: indexToY(world.grid, t),
      z: indexToZ(world.grid, t),
    });
  }
  if (hostiles.length === 0) return;

  const stampFighter = (
    chunks: Map<number, Uint16Array>,
    uId: UnitId,
    ux: number,
    uy: number,
    uz: number,
  ): void => {
    const ranged = unitHasEquippedRanged(world, uId);
    const meleeWeight = ranged ? 12 : 20;
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        addThreatAt(chunks, world.grid, ux + dx, uy + dy, uz, meleeWeight);
      }
    }
    if (ranged) {
      for (const dir of RANGED_DIRS) {
        const ddx = dir[0];
        const ddy = dir[1];
        for (let dist = 1; dist <= 8; dist++) {
          const rx = ux + ddx * dist;
          const ry = uy + ddy * dist;
          if (!inBounds(world.grid, rx, ry, uz)) break;
          addThreatAt(chunks, world.grid, rx, ry, uz, 14);
          if ((getTileFlags(world.grid, rx, ry, uz) & TileFlag.BLOCKS_SIGHT) !== 0) break;
        }
      }
    }
  };

  for (const h of hostiles) {
    stampFighter(tactical.hostileThreatChunks, h.uId, h.x, h.y, h.z);
  }

  for (let rawU = 1; rawU < world.units.nextId; rawU++) {
    const uId = rawU as UnitId;
    if (getU8(uc.alive, uId) === 0) continue;
    if (getU8(uc.faction, uId) !== UnitFaction.CITIZEN) continue;
    const t = getU32(uc.tileIndex, uId) as TileIndex;
    if (!isTileRevealedAt(world.grid, t)) continue;
    const ux = indexToX(world.grid, t);
    const uy = indexToY(world.grid, t);
    const uz = indexToZ(world.grid, t);
    const inSquad = getU16(uc.squadId, uId) !== 0;
    const jobId = getU32(uc.activeJobId, uId);
    const jobKind = jobId !== 0 ? getU8(world.jobs.columns.kind, jobId) : JobKind.NONE;
    let active = inSquad || jobKind === JobKind.ATTACK || jobKind === JobKind.SQUAD_STATION;
    if (!active) {
      for (const h of hostiles) {
        if (Math.abs(h.x - ux) + Math.abs(h.y - uy) + Math.abs(h.z - uz) * 2 <= 12) {
          active = true;
          break;
        }
      }
    }
    if (!active) continue;
    stampFighter(tactical.citizenThreatChunks, uId, ux, uy, uz);
  }
}

export function isTileInHazardMemory(
  state: InfluenceGridState,
  factionId: number,
  x: number,
  y: number,
  z: number,
  grid: VoxelGrid,
): boolean {
  if (!inBounds(grid, x, y, z)) return false;
  return getFactionHazardAt(state, factionId, coordsToIndex(grid, x, y, z)) > 0;
}
