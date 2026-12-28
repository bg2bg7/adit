import type { RawRegistry } from "@adit/raws";
import { type MaterialId, NO_ITEM_TYPE, requireItemTypeId, requireMaterialId } from "@adit/raws";
import { SpatterFlag, setTileLiquid, setTileSpatter, TileShape } from "./grid";
import { nextInt } from "./prng";
import {
  applyTileGeometryAndUpdateRegions,
  createWorld,
  spawnOrMergeItemOnTile,
  spawnUnit,
  type WorldState,
} from "./sim";

export interface EmbarkOptions {
  readonly width: number;
  readonly height: number;
  readonly depth: number;
  readonly seed: number | bigint;
  readonly raws: RawRegistry;
  readonly aquifer?: boolean;
  readonly dwarfCount?: number;
}

function hashCoord2D(x: number, y: number, seedLow: number): number {
  let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seedLow, 2246822519)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177) | 0;
  return (h ^ (h >>> 16)) >>> 0;
}

function smoothNoise2D(x: number, y: number, scale: number, seedLow: number): number {
  const sx = Math.floor(x / scale);
  const sy = Math.floor(y / scale);
  const fx = (x - sx * scale) / scale;
  const fy = (y - sy * scale) / scale;
  const a = (hashCoord2D(sx, sy, seedLow) & 0xffff) / 65536;
  const b = (hashCoord2D(sx + 1, sy, seedLow) & 0xffff) / 65536;
  const c = (hashCoord2D(sx, sy + 1, seedLow) & 0xffff) / 65536;
  const d = (hashCoord2D(sx + 1, sy + 1, seedLow) & 0xffff) / 65536;
  const top = a + (b - a) * fx;
  const bot = c + (d - c) * fx;
  return top + (bot - top) * fy;
}

/**
 * Deterministic seeded local embark generator producing layered rock strata,
 * ore/coal/clay veins, surface soil/trees, a surface brook, one subterranean
 * cavern layer, an optional aquifer toggle, and starter embark crew/supplies.
 */
export function generateEmbarkWorld(options: EmbarkOptions): WorldState {
  const { width, height, depth, seed, raws } = options;
  const world = createWorld({
    width,
    height,
    depth,
    seed,
    raws,
    fillShape: TileShape.SOLID_WALL,
    fillMaterialCode: "GRANITE",
  });

  const seedLow = Number(BigInt.asUintN(32, BigInt(seed)));
  const loam = requireMaterialId(raws, "LOAM");
  const sandstone = requireMaterialId(raws, "SANDSTONE");
  const limestone = requireMaterialId(raws, "LIMESTONE");
  const granite = requireMaterialId(raws, "GRANITE");
  const obsidian = requireMaterialId(raws, "OBSIDIAN");
  const hematite = requireMaterialId(raws, "HEMATITE");
  const coal = requireMaterialId(raws, "BITUMINOUS_COAL");
  const clay = requireMaterialId(raws, "FIRE_CLAY");
  const oakWood = requireMaterialId(raws, "OAK_WOOD");
  const iron = requireMaterialId(raws, "IRON");
  const plumpHelmet = requireMaterialId(raws, "PLUMP_HELMET");
  const wine = requireMaterialId(raws, "DWARVEN_WINE");

  const logType = requireItemTypeId(raws, "LOG");
  const plantType = requireItemTypeId(raws, "PLANT");
  const seedType = requireItemTypeId(raws, "SEED");
  const drinkType = requireItemTypeId(raws, "DRINK");

  const baseSurfaceZ = Math.max(8, Math.min(depth - 4, Math.floor(depth * 0.72)));
  const cavernZ = Math.max(3, Math.floor(depth * 0.28));
  const aquiferZ = Math.min(baseSurfaceZ - 6, cavernZ + 8);
  const brookBaseY = Math.max(4, Math.min(height - 5, Math.floor(height * 0.35)));
  const centerX = Math.floor(width / 2);
  const centerY = Math.floor(height * 0.62);

  const changes: {
    x: number;
    y: number;
    z: number;
    shape: TileShape;
    materialId: MaterialId;
    naturalFlag: boolean;
  }[] = [];

  const waterTiles: { x: number; y: number; z: number }[] = [];
  const mudTiles: { x: number; y: number; z: number }[] = [];
  const cavernFloors: { x: number; y: number; z: number }[] = [];

  // Track brook centerline per x.
  const brookYAtX = new Int16Array(width);
  for (let x = 0; x < width; x++) {
    const wave = Math.round(Math.sin(x * 0.14 + (seedLow % 7)) * 2.5);
    brookYAtX[x] = Math.max(2, Math.min(height - 3, brookBaseY + wave));
  }

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      // Gentle rolling hills around baseSurfaceZ, flat around embark clearing.
      const distCenter = Math.hypot(x - centerX, y - centerY);
      const hillOffset =
        distCenter < 9 ? 0 : Math.round((smoothNoise2D(x, y, 16, seedLow + 17) - 0.5) * 2);
      const surfaceZ = Math.max(cavernZ + 6, Math.min(depth - 2, baseSurfaceZ + hillOffset));
      const by = brookYAtX[x] ?? brookBaseY;
      const inBrook = Math.abs(y - by) <= 1;

      for (let z = 0; z < depth; z++) {
        if (z > surfaceZ) {
          changes.push({
            x,
            y,
            z,
            shape: TileShape.OPEN_SPACE,
            materialId: granite,
            naturalFlag: true,
          });
          continue;
        }

        if (z === surfaceZ) {
          if (inBrook) {
            changes.push({
              x,
              y,
              z,
              shape: TileShape.FLOOR,
              materialId: loam,
              naturalFlag: true,
            });
            waterTiles.push({ x, y, z });
            mudTiles.push({ x, y, z });
          } else {
            changes.push({
              x,
              y,
              z,
              shape: TileShape.FLOOR,
              materialId: loam,
              naturalFlag: true,
            });
          }
          continue;
        }

        // Subterranean single cavern layer (3 tiles high open pocket with floor).
        if (z >= cavernZ && z <= cavernZ + 2) {
          const cavNoise = smoothNoise2D(x, y, 12, seedLow + 91);
          const margin = x < 3 || y < 3 || x >= width - 3 || y >= height - 3;
          if (!margin && cavNoise > 0.36) {
            if (z === cavernZ) {
              changes.push({
                x,
                y,
                z,
                shape: TileShape.FLOOR,
                materialId: limestone,
                naturalFlag: true,
              });
              cavernFloors.push({ x, y, z });
              if (cavNoise > 0.72) {
                waterTiles.push({ x, y, z });
              }
            } else {
              changes.push({
                x,
                y,
                z,
                shape: TileShape.OPEN_SPACE,
                materialId: limestone,
                naturalFlag: true,
              });
            }
            continue;
          }
        }

        // Optional aquifer wet pockets layer above cavern.
        if (
          options.aquifer === true &&
          z === aquiferZ &&
          x >= 4 &&
          x < width - 4 &&
          y >= 4 &&
          y < height - 4
        ) {
          const aqNoise = smoothNoise2D(x, y, 10, seedLow + 313);
          if (aqNoise > 0.56) {
            changes.push({
              x,
              y,
              z,
              shape: TileShape.FLOOR,
              materialId: sandstone,
              naturalFlag: true,
            });
            waterTiles.push({ x, y, z });
            mudTiles.push({ x, y, z });
            continue;
          }
        }

        // Stratified bedrock with ore/coal/clay veins (scaled to surfaceZ so all bands appear).
        let mat = granite;
        const depthBelowSurface = surfaceZ - z;
        const sedEnd = Math.max(4, Math.floor(surfaceZ * 0.25));
        const fluxEnd = Math.max(sedEnd + 3, Math.floor(surfaceZ * 0.5));
        const obsidianTop = Math.max(2, Math.floor(surfaceZ * 0.14));
        if (depthBelowSurface <= 2) {
          mat = loam;
        } else if (depthBelowSurface <= sedEnd) {
          mat = sandstone;
        } else if (depthBelowSurface <= fluxEnd) {
          mat = limestone;
        } else if (z <= obsidianTop) {
          mat = obsidian;
        } else {
          mat = granite;
        }

        if (depthBelowSurface > 3 && z > 2) {
          const veinHash = hashCoord2D(x + z * 3, y - z * 5, seedLow + 503) & 0xff;
          if (veinHash < 10) {
            mat = hematite;
          } else if (veinHash >= 10 && veinHash < 18 && depthBelowSurface <= 18) {
            mat = coal;
          } else if (veinHash >= 18 && veinHash < 24 && depthBelowSurface <= 12) {
            mat = clay;
          }
        }

        changes.push({
          x,
          y,
          z,
          shape: TileShape.SOLID_WALL,
          materialId: mat,
          naturalFlag: true,
        });
      }
    }
  }

  // Ensure a flat starter ramp/clearing connecting surface to edge for raids & dwarves.
  applyTileGeometryAndUpdateRegions(world, changes);

  for (const w of waterTiles) {
    setTileLiquid(world.grid, w.x, w.y, w.z, 7);
  }
  for (const m of mudTiles) {
    setTileSpatter(world.grid, m.x, m.y, m.z, SpatterFlag.MUD);
  }

  // Scatter surface timber logs as harvestable wood supply.
  let treesPlaced = 0;
  for (let i = 0; i < 60 && treesPlaced < 18; i++) {
    const tx = 2 + nextInt(world.prng, Math.max(1, width - 4));
    const ty = 2 + nextInt(world.prng, Math.max(1, height - 4));
    const by = brookYAtX[tx] ?? brookBaseY;
    if (Math.abs(ty - by) <= 1) continue;
    if (Math.hypot(tx - centerX, ty - centerY) < 6) continue;
    const distCenter = Math.hypot(tx - centerX, ty - centerY);
    const hillOffset =
      distCenter < 9 ? 0 : Math.round((smoothNoise2D(tx, ty, 16, seedLow + 17) - 0.5) * 2);
    const tz = Math.max(cavernZ + 6, Math.min(depth - 2, baseSurfaceZ + hillOffset));
    spawnOrMergeItemOnTile(world, logType, oakWood, 2, tx, ty, tz);
    treesPlaced++;
  }

  // Scatter cavern plump helmets and seeds.
  if (cavernFloors.length > 0 && plantType !== NO_ITEM_TYPE) {
    const maxFlora = Math.min(12, cavernFloors.length);
    for (let i = 0; i < maxFlora; i++) {
      const idx = nextInt(world.prng, cavernFloors.length);
      const cf = cavernFloors[idx];
      if (cf !== undefined) {
        spawnOrMergeItemOnTile(world, plantType, plumpHelmet, 2, cf.x, cf.y, cf.z);
        if (i % 2 === 0) {
          spawnOrMergeItemOnTile(world, seedType, plumpHelmet, 2, cf.x, cf.y, cf.z);
        }
      }
    }
  }

  // Spawn starter crew & embark supplies at the flat center clearing.
  const dwarfCount = Math.max(1, options.dwarfCount ?? 7);
  for (let i = 0; i < dwarfCount; i++) {
    const dx = (i % 4) - 1;
    const dy = Math.floor(i / 4) - 1;
    spawnUnit(world, world.dwarfCreatureTypeId, centerX + dx, centerY + dy, baseSurfaceZ);
  }
  spawnOrMergeItemOnTile(world, world.pickItemTypeId, iron, 1, centerX, centerY, baseSurfaceZ);
  spawnOrMergeItemOnTile(world, world.pickItemTypeId, iron, 1, centerX + 1, centerY, baseSurfaceZ);
  spawnOrMergeItemOnTile(world, drinkType, wine, 20, centerX - 1, centerY + 1, baseSurfaceZ);
  spawnOrMergeItemOnTile(world, plantType, plumpHelmet, 20, centerX, centerY + 1, baseSurfaceZ);
  spawnOrMergeItemOnTile(world, seedType, plumpHelmet, 15, centerX + 1, centerY + 1, baseSurfaceZ);
  spawnOrMergeItemOnTile(world, logType, oakWood, 15, centerX + 2, centerY, baseSurfaceZ);

  return world;
}
