import type { RawRegistry } from "@adit/raws";
import {
  getWorkshopTypeDef,
  type MaterialId,
  NO_ITEM_TYPE,
  requireCreatureTypeId,
  requireItemTypeId,
  requireMaterialId,
  type UnitId,
} from "@adit/raws";
import {
  AquiferKind,
  coordsToIndex,
  isTileWalkable,
  LiquidKind,
  SpatterFlag,
  StratumLayer,
  setTileAquifer,
  setTileFortOwned,
  setTileGeometry,
  setTileLiquid,
  setTileRevealed,
  setTileSpatter,
  setTileStratumLayer,
  TileShape,
} from "./grid";
import { SurfacePlantKind, setSurfacePlant } from "./plants";
import { nextInt } from "./prng";
import { rebuildAllRegions } from "./regions";
import {
  applyTileGeometryAndUpdateRegions,
  createWorld,
  pushWorldAnnouncement,
  spawnOrMergeItemOnTile,
  spawnUnit,
  type WorldState,
} from "./sim";
import { seedEmbarkSocialBonds } from "./social";
import { BuildingStatus, createBuildingRecord, getBuildingAtTile } from "./stores/buildings";

export interface EmbarkOptions {
  readonly width: number;
  readonly height: number;
  readonly depth: number;
  readonly seed: number | bigint;
  readonly raws: RawRegistry;
  readonly aquifer?: boolean;
  readonly dwarfCount?: number;
  readonly includeWildlife?: boolean;
}

function hashCoord2D(x: number, y: number, seedLow: number): number {
  let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seedLow, 2246822519)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177) | 0;
  return (h ^ (h >>> 16)) >>> 0;
}

function hashCoord3D(x: number, y: number, z: number, seedLow: number): number {
  let h =
    (Math.imul(x, 374761393) +
      Math.imul(y, 668265263) +
      Math.imul(z, 1274126177) +
      Math.imul(seedLow, 2246822519)) |
    0;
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

function smoothNoise3D(x: number, y: number, z: number, scale: number, seedLow: number): number {
  const sx = Math.floor(x / scale);
  const sy = Math.floor(y / scale);
  const sz = Math.floor(z / scale);
  const fx = (x - sx * scale) / scale;
  const fy = (y - sy * scale) / scale;
  const fz = (z - sz * scale) / scale;
  const n000 = (hashCoord3D(sx, sy, sz, seedLow) & 0xffff) / 65536;
  const n100 = (hashCoord3D(sx + 1, sy, sz, seedLow) & 0xffff) / 65536;
  const n010 = (hashCoord3D(sx, sy + 1, sz, seedLow) & 0xffff) / 65536;
  const n110 = (hashCoord3D(sx + 1, sy + 1, sz, seedLow) & 0xffff) / 65536;
  const n001 = (hashCoord3D(sx, sy, sz + 1, seedLow) & 0xffff) / 65536;
  const n101 = (hashCoord3D(sx + 1, sy, sz + 1, seedLow) & 0xffff) / 65536;
  const n011 = (hashCoord3D(sx, sy + 1, sz + 1, seedLow) & 0xffff) / 65536;
  const n111 = (hashCoord3D(sx + 1, sy + 1, sz + 1, seedLow) & 0xffff) / 65536;
  const x00 = n000 + (n100 - n000) * fx;
  const x10 = n010 + (n110 - n010) * fx;
  const x01 = n001 + (n101 - n001) * fx;
  const x11 = n011 + (n111 - n011) * fx;
  const y0 = x00 + (x10 - x00) * fy;
  const y1 = x01 + (x11 - x01) * fy;
  return y0 + (y1 - y0) * fz;
}

function generateVerticalStackWorld(options: EmbarkOptions): WorldState {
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
  const { grid } = world;
  const seedLow = Number(BigInt.asUintN(32, BigInt(seed)));
  const useAquifer = options.aquifer !== false;

  const loam = requireMaterialId(raws, "LOAM");
  const sandstone = requireMaterialId(raws, "SANDSTONE");
  const limestone = requireMaterialId(raws, "LIMESTONE");
  const granite = requireMaterialId(raws, "GRANITE");
  const obsidian = requireMaterialId(raws, "OBSIDIAN");
  const hematite = requireMaterialId(raws, "HEMATITE");
  const coal = requireMaterialId(raws, "BITUMINOUS_COAL");
  const clay = requireMaterialId(raws, "FIRE_CLAY");
  const silver = requireMaterialId(raws, "SILVER");
  const gold = requireMaterialId(raws, "GOLD");
  const emerald = requireMaterialId(raws, "EMERALD");
  const oakWood = requireMaterialId(raws, "OAK_WOOD");
  const iron = requireMaterialId(raws, "IRON");
  const plumpHelmet = requireMaterialId(raws, "PLUMP_HELMET");
  const wine = requireMaterialId(raws, "DWARVEN_WINE");

  const logType = requireItemTypeId(raws, "LOG");
  const plantType = requireItemTypeId(raws, "PLANT");
  const seedType = requireItemTypeId(raws, "SEED");
  const drinkType = requireItemTypeId(raws, "DRINK");

  const stalkerType = requireCreatureTypeId(raws, "CAVE_STALKER");
  const megabeastType = requireCreatureTypeId(raws, "CAVERN_MEGABEAST");
  const demonType = requireCreatureTypeId(raws, "HELL_DEMON");

  // Exact 7-band Z layout (anchored for depth === 96: 95..80, 79..76, 75..48, 47..36, 35..24, 23..16, 15..0).
  const surfaceBottomZ = depth - 16; // 80
  const aquiferTopZ = surfaceBottomZ - 1; // 79
  const aquiferBottomZ = surfaceBottomZ - 4; // 76
  const upperBottomZ = depth - 48; // 48
  const upperCaveMaxZ = aquiferBottomZ - 3; // 73 (>= 2 Z solid rock buffer below aquifer bottom Z 76)
  const cavern1TopZ = upperBottomZ - 1; // 47
  const cavern1BottomZ = Math.max(24, upperBottomZ - 12); // 36
  const cavern2TopZ = cavern1BottomZ - 1; // 35
  const cavern2BottomZ = 24;
  const magmaTopZ = 23;
  const magmaBottomZ = 16;
  const hellTopZ = 15;

  const baseSurfaceZ = Math.max(surfaceBottomZ + 4, Math.min(depth - 4, surfaceBottomZ + 6)); // 86
  const brookBaseY = Math.max(4, Math.min(height - 5, Math.floor(height * 0.35)));
  const centerX = Math.floor(width / 2);
  const centerY = Math.floor(height * 0.62);

  const brookYAtX = new Int16Array(width);
  for (let x = 0; x < width; x++) {
    const wave = Math.round(Math.sin(x * 0.14 + (seedLow % 7)) * 2.5);
    brookYAtX[x] = Math.max(2, Math.min(height - 3, brookBaseY + wave));
  }

  // Precompute 3D spaghetti + cheese mask for UPPER_CAVES (z in [upperBottomZ + 1 .. upperCaveMaxZ]).
  const upperOpenMinZ = upperBottomZ + 1; // 49
  const upperOpenH = upperCaveMaxZ - upperOpenMinZ + 1; // 25
  const sliceSize = width * height;
  const upperOpen = new Uint8Array(sliceSize * upperOpenH);
  const uIdx = (x: number, y: number, z: number): number =>
    x + y * width + (z - upperOpenMinZ) * sliceSize;

  const carveUpperBall = (cx: number, cy: number, cz: number, rad: number): void => {
    const x0 = Math.max(3, Math.floor(cx - rad));
    const x1 = Math.min(width - 4, Math.ceil(cx + rad));
    const y0 = Math.max(3, Math.floor(cy - rad));
    const y1 = Math.min(height - 4, Math.ceil(cy + rad));
    const z0 = Math.max(upperOpenMinZ, Math.floor(cz - rad));
    const z1 = Math.min(upperCaveMaxZ, Math.ceil(cz + rad));
    for (let z = z0; z <= z1; z++) {
      for (let y = y0; y <= y1; y++) {
        for (let x = x0; x <= x1; x++) {
          if (Math.hypot(x - cx, y - cy, (z - cz) * 1.15) <= rad) {
            upperOpen[uIdx(x, y, z)] = 1;
          }
        }
      }
    }
  };

  const wormCount = Math.max(6, Math.floor((width * height) / 512));
  for (let w = 0; w < wormCount; w++) {
    let wx = 6 + nextInt(world.prng, Math.max(1, width - 12));
    let wy = 6 + nextInt(world.prng, Math.max(1, height - 12));
    let wz = upperOpenMinZ + 2 + nextInt(world.prng, Math.max(1, upperOpenH - 4));
    let dx = (nextInt(world.prng, 200) - 100) / 100;
    let dy = (nextInt(world.prng, 200) - 100) / 100;
    let dz = (nextInt(world.prng, 80) - 40) / 100;
    if (Math.hypot(dx, dy) < 0.25) dx = 1;
    const steps = 32;
    for (let s = 0; s < steps; s++) {
      carveUpperBall(wx, wy, wz, s % 7 === 0 ? 2.1 : 1.6);
      dx += (nextInt(world.prng, 100) - 50) / 160;
      dy += (nextInt(world.prng, 100) - 50) / 160;
      dz += (nextInt(world.prng, 100) - 50) / 280;
      const len = Math.max(0.01, Math.hypot(dx, dy, dz));
      dx /= len;
      dy /= len;
      dz = Math.max(-0.45, Math.min(0.45, dz / len));
      wx = Math.max(5, Math.min(width - 6, wx + dx * 1.8));
      wy = Math.max(5, Math.min(height - 6, wy + dy * 1.8));
      wz = Math.max(upperOpenMinZ + 1, Math.min(upperCaveMaxZ - 1, wz + dz * 1.1));
    }
  }

  for (let z = upperOpenMinZ + 1; z <= upperCaveMaxZ - 1; z++) {
    for (let y = 4; y < height - 4; y++) {
      for (let x = 4; x < width - 4; x++) {
        if (smoothNoise3D(x, y, z, 8, seedLow + 401) > 0.72) {
          upperOpen[uIdx(x, y, z)] = 1;
        }
      }
    }
  }

  // Filter out isolated walkable FLOOR components with < 12 tiles (per Z level, 8-neighbor).
  // Removing a floor also clears OPEN_SPACE directly above it so no orphan pocket remains.
  const visited = new Uint8Array(sliceSize);
  const comp: number[] = [];
  let removedAny = true;
  while (removedAny) {
    removedAny = false;
    for (let z = upperOpenMinZ; z <= upperCaveMaxZ; z++) {
      visited.fill(0);
      for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
          const p = x + y * width;
          if (visited[p] !== 0) continue;
          if (upperOpen[uIdx(x, y, z)] === 0) continue;
          if (z > upperOpenMinZ && upperOpen[uIdx(x, y, z - 1)] !== 0) continue;

          comp.length = 0;
          const q: number[] = [p];
          visited[p] = 1;
          let head = 0;
          while (head < q.length) {
            const cur = q[head];
            head++;
            if (cur === undefined) break;
            comp.push(cur);
            const cx = cur % width;
            const cy = Math.floor(cur / width);
            for (let dy = -1; dy <= 1; dy++) {
              for (let dx = -1; dx <= 1; dx++) {
                if (dx === 0 && dy === 0) continue;
                const nx = cx + dx;
                const ny = cy + dy;
                if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
                if (
                  dx !== 0 &&
                  dy !== 0 &&
                  upperOpen[uIdx(cx + dx, cy, z)] === 0 &&
                  upperOpen[uIdx(cx, cy + dy, z)] === 0
                ) {
                  continue;
                }
                const np = nx + ny * width;
                if (visited[np] !== 0) continue;
                if (upperOpen[uIdx(nx, ny, z)] === 0) continue;
                if (z > upperOpenMinZ && upperOpen[uIdx(nx, ny, z - 1)] !== 0) continue;
                visited[np] = 1;
                q.push(np);
              }
            }
          }

          if (comp.length < 12) {
            removedAny = true;
            for (const cp of comp) {
              const cx = cp % width;
              const cy = Math.floor(cp / width);
              for (let uz = z; uz <= upperCaveMaxZ; uz++) {
                const ui = uIdx(cx, cy, uz);
                if (upperOpen[ui] === 0) break;
                upperOpen[ui] = 0;
              }
            }
          }
        }
      }
    }
  }

  // Precompute Magma Sea spires (high-value ore + obsidian pillars piercing Z 16..23).
  const spireMask = new Uint8Array(sliceSize);
  const spireCount = 8;
  for (let i = 0; i < spireCount; i++) {
    const sx = 6 + nextInt(world.prng, Math.max(1, width - 12));
    const sy = 6 + nextInt(world.prng, Math.max(1, height - 12));
    const rad = i % 3 === 0 ? 2 : 1;
    for (let dy = -rad; dy <= rad; dy++) {
      for (let dx = -rad; dx <= rad; dx++) {
        if (Math.hypot(dx, dy) <= rad + 0.15) {
          const px = sx + dx;
          const py = sy + dy;
          if (px >= 3 && px < width - 3 && py >= 3 && py < height - 3) {
            spireMask[px + py * width] = 1;
          }
        }
      }
    }
  }

  const surfaceWater: { x: number; y: number; z: number }[] = [];
  const surfaceMud: { x: number; y: number; z: number }[] = [];
  const upperFloors: { x: number; y: number; z: number }[] = [];
  const cavern1DryFloors: { x: number; y: number; z: number }[] = [];
  const cavern1Water: { x: number; y: number; z: number }[] = [];
  const cavern2Floors: { x: number; y: number; z: number }[] = [];
  const magmaTiles: { x: number; y: number; z: number }[] = [];
  const hellFloors: { x: number; y: number; z: number }[] = [];

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const col = x + y * width;
      const distCenter = Math.hypot(x - centerX, y - centerY);
      const hillOffset =
        distCenter < 9 ? 0 : Math.round((smoothNoise2D(x, y, 16, seedLow + 17) - 0.5) * 3);
      const surfaceZ = Math.max(surfaceBottomZ + 2, Math.min(depth - 2, baseSurfaceZ + hillOffset));
      const by = brookYAtX[x] ?? brookBaseY;
      const inBrook = Math.abs(y - by) <= 1;
      const margin = x < 3 || y < 3 || x >= width - 3 || y >= height - 3;
      const innerMargin = x < 5 || y < 5 || x >= width - 5 || y >= height - 5;
      const cav1Noise = smoothNoise2D(x, y, 14, seedLow + 91);
      const cav1Fungal = smoothNoise2D(x, y, 6, seedLow + 193);
      const cav2Noise = smoothNoise2D(x, y, 9, seedLow + 617);
      const isSpire = spireMask[col] === 1;
      const hellPillar = !margin && x % 12 === 0 && y % 12 === 0;

      for (let z = 0; z < depth; z++) {
        let shape: TileShape = TileShape.SOLID_WALL;
        let mat: MaterialId = granite;
        let layer: StratumLayer = StratumLayer.HELL;
        let revealed = false;
        let aqKind: AquiferKind = AquiferKind.NONE;

        if (z >= surfaceBottomZ) {
          layer = StratumLayer.SURFACE;
          revealed = true;
          if (z > surfaceZ) {
            shape = TileShape.OPEN_SPACE;
            mat = granite;
          } else if (z === surfaceZ) {
            shape = TileShape.FLOOR;
            mat = loam;
            if (inBrook) {
              surfaceWater.push({ x, y, z });
              surfaceMud.push({ x, y, z });
            }
          } else {
            shape = TileShape.SOLID_WALL;
            const dbs = surfaceZ - z;
            mat = dbs <= 2 ? loam : dbs <= 5 ? sandstone : limestone;
          }
        } else if (z >= aquiferBottomZ) {
          layer = StratumLayer.AQUIFER;
          revealed = false;
          shape = TileShape.SOLID_WALL;
          mat = z === aquiferTopZ ? loam : z === aquiferBottomZ ? limestone : sandstone;
          if (useAquifer) {
            const aqNoise = smoothNoise3D(x, y, z, 9, seedLow + 313);
            if (aqNoise > 0.66 || (z <= aquiferBottomZ + 1 && aqNoise > 0.6)) {
              aqKind = AquiferKind.HEAVY;
            } else if (aqNoise > 0.46) {
              aqKind = AquiferKind.LIGHT;
            }
          }
        } else if (z >= upperBottomZ) {
          layer = StratumLayer.UPPER_CAVES;
          revealed = false;
          const isOpen = z >= upperOpenMinZ && z <= upperCaveMaxZ && upperOpen[uIdx(x, y, z)] !== 0;
          if (isOpen) {
            const belowOpen = z > upperOpenMinZ && upperOpen[uIdx(x, y, z - 1)] !== 0;
            if (belowOpen) {
              shape = TileShape.OPEN_SPACE;
              mat = limestone;
            } else {
              shape = TileShape.FLOOR;
              mat = z >= 62 ? limestone : granite;
              upperFloors.push({ x, y, z });
            }
          } else {
            shape = TileShape.SOLID_WALL;
            mat = z >= 62 ? limestone : granite;
            const vh = hashCoord3D(x, y, z, seedLow + 503) & 0xff;
            if (vh < 12) mat = hematite;
            else if (vh < 20) mat = coal;
            else if (vh < 26) mat = clay;
          }
        } else if (z >= cavern1BottomZ) {
          layer = StratumLayer.CAVERN_1;
          revealed = false;
          const cap = z === cavern1TopZ || z === cavern1BottomZ;
          if (!cap && !margin && cav1Noise > 0.34) {
            if (z === cavern1BottomZ + 2) {
              shape = TileShape.FLOOR;
              mat = cav1Fungal > 0.5 ? loam : limestone;
              if (cav1Noise > 0.68) {
                cavern1Water.push({ x, y, z });
              } else {
                cavern1DryFloors.push({ x, y, z });
              }
            } else if (
              z > cavern1BottomZ + 2 &&
              z <= cavern1BottomZ + 7 + Math.floor(cav1Noise * 2)
            ) {
              shape = TileShape.OPEN_SPACE;
              mat = limestone;
            } else if (z === cavern1BottomZ + 1) {
              shape = TileShape.SOLID_WALL;
              mat = limestone;
            } else {
              shape = TileShape.SOLID_WALL;
              mat = limestone;
            }
          } else {
            shape = TileShape.SOLID_WALL;
            mat = z >= cavern1BottomZ + 6 ? limestone : granite;
            const vh = hashCoord3D(x, y, z, seedLow + 557) & 0xff;
            if (vh < 6) mat = hematite;
          }
        } else if (z >= cavern2BottomZ) {
          layer = StratumLayer.CAVERN_2;
          revealed = false;
          const cap = z === cavern2TopZ || z === cavern2BottomZ;
          if (!cap && !margin && cav2Noise > 0.36) {
            const isChasm = !innerMargin && cav2Noise > 0.68;
            if (z === 25) {
              shape = TileShape.FLOOR;
              mat = granite;
            } else if (z === 26) {
              shape = isChasm ? TileShape.OPEN_SPACE : TileShape.SOLID_WALL;
              mat = granite;
            } else if (z === 27) {
              if (isChasm) {
                shape = TileShape.OPEN_SPACE;
                mat = granite;
              } else {
                shape = TileShape.FLOOR;
                mat = limestone;
                cavern2Floors.push({ x, y, z });
              }
            } else if (z >= 28 && z <= 32) {
              shape = TileShape.OPEN_SPACE;
              mat = granite;
            } else {
              shape = TileShape.SOLID_WALL;
              mat = granite;
            }
          } else {
            shape = TileShape.SOLID_WALL;
            mat = z === cavern2BottomZ ? obsidian : granite;
            const vh = hashCoord3D(x, y, z, seedLow + 709) & 0xff;
            if (vh < 8) mat = silver;
            else if (vh < 15) mat = gold;
            else if (vh < 20) mat = emerald;
            else if (vh < 28) mat = hematite;
          }
        } else if (z >= magmaBottomZ) {
          layer = StratumLayer.MAGMA_SEA;
          revealed = false;
          if (z === magmaTopZ || z === magmaBottomZ || margin || isSpire) {
            shape = TileShape.SOLID_WALL;
            if (isSpire && z > magmaBottomZ && z < magmaTopZ) {
              const vh = hashCoord3D(x, y, z, seedLow + 881) & 0xff;
              mat =
                vh < 28
                  ? gold
                  : vh < 56
                    ? silver
                    : vh < 76
                      ? emerald
                      : vh < 104
                        ? hematite
                        : obsidian;
            } else {
              mat = obsidian;
            }
          } else if (z === magmaBottomZ + 1) {
            // 5-Z magma basin: Z 17 (FLOOR) .. Z 21 (OPEN_SPACE)
            shape = TileShape.FLOOR;
            mat = obsidian;
            magmaTiles.push({ x, y, z });
          } else if (z >= magmaBottomZ + 2 && z <= magmaBottomZ + 5) {
            shape = TileShape.OPEN_SPACE;
            mat = obsidian;
            magmaTiles.push({ x, y, z });
          } else {
            shape = TileShape.SOLID_WALL;
            mat = obsidian;
          }
        } else {
          layer = StratumLayer.HELL;
          revealed = false;
          if (z === hellTopZ || z === 0 || margin || hellPillar) {
            shape = TileShape.SOLID_WALL;
            mat = obsidian;
          } else if (z === 1) {
            shape = TileShape.FLOOR;
            mat = obsidian;
            hellFloors.push({ x, y, z });
          } else {
            shape = TileShape.OPEN_SPACE;
            mat = obsidian;
          }
        }

        setTileGeometry(grid, x, y, z, shape, mat, true);
        setTileStratumLayer(grid, x, y, z, layer);
        setTileRevealed(grid, x, y, z, revealed);
        if (z === surfaceZ && distCenter < 9) {
          setTileFortOwned(grid, x, y, z, true);
        }
        if (aqKind !== AquiferKind.NONE) {
          setTileAquifer(grid, x, y, z, aqKind);
        }
      }
    }
  }

  // Single O(V) region rebuild after writing full 96-Z geometry directly.
  rebuildAllRegions(grid, world.regions);

  // Raw setTileLiquid keeps all fluid chunks and temp tiles dormant at tick 0.
  for (const w of surfaceWater) {
    setTileLiquid(grid, w.x, w.y, w.z, 7, LiquidKind.WATER);
  }
  for (const m of surfaceMud) {
    setTileSpatter(grid, m.x, m.y, m.z, SpatterFlag.MUD);
  }
  for (const w of cavern1Water) {
    setTileLiquid(grid, w.x, w.y, w.z, 4, LiquidKind.WATER);
    setTileSpatter(grid, w.x, w.y, w.z, SpatterFlag.MUD);
  }
  for (const mg of magmaTiles) {
    setTileLiquid(grid, mg.x, mg.y, mg.z, 7, LiquidKind.MAGMA);
  }

  // Scatter standing surface trees & wild edible shrubs in sparse surfacePlants store.
  let treesPlaced = 0;
  for (let i = 0; i < 60 && treesPlaced < 18; i++) {
    const tx = 2 + nextInt(world.prng, Math.max(1, width - 4));
    const ty = 2 + nextInt(world.prng, Math.max(1, height - 4));
    const by = brookYAtX[tx] ?? brookBaseY;
    if (Math.abs(ty - by) <= 1) continue;
    const distCenter = Math.hypot(tx - centerX, ty - centerY);
    if (distCenter < 6) continue;
    const hillOffset =
      distCenter < 9 ? 0 : Math.round((smoothNoise2D(tx, ty, 16, seedLow + 17) - 0.5) * 3);
    const tz = Math.max(surfaceBottomZ + 2, Math.min(depth - 2, baseSurfaceZ + hillOffset));
    if (!isTileWalkable(grid, tx, ty, tz)) continue;
    const ti = coordsToIndex(grid, tx, ty, tz);
    if (world.surfacePlants.has(ti)) continue;
    setSurfacePlant(
      world.surfacePlants,
      ti,
      SurfacePlantKind.TREE,
      oakWood,
      3 + nextInt(world.prng, 2),
    );
    treesPlaced++;
  }

  let shrubsPlaced = 0;
  for (let i = 0; i < 60 && shrubsPlaced < 14; i++) {
    const sx = 2 + nextInt(world.prng, Math.max(1, width - 4));
    const sy = 2 + nextInt(world.prng, Math.max(1, height - 4));
    const by = brookYAtX[sx] ?? brookBaseY;
    if (Math.abs(sy - by) <= 1) continue;
    const distCenter = Math.hypot(sx - centerX, sy - centerY);
    if (distCenter < 5) continue;
    const hillOffset =
      distCenter < 9 ? 0 : Math.round((smoothNoise2D(sx, sy, 16, seedLow + 17) - 0.5) * 3);
    const sz = Math.max(surfaceBottomZ + 2, Math.min(depth - 2, baseSurfaceZ + hillOffset));
    if (!isTileWalkable(grid, sx, sy, sz)) continue;
    const ti = coordsToIndex(grid, sx, sy, sz);
    if (world.surfacePlants.has(ti)) continue;
    setSurfacePlant(world.surfacePlants, ti, SurfacePlantKind.SHRUB, plumpHelmet, 2);
    shrubsPlaced++;
  }

  // Scatter Cavern 1 plump helmets, seeds, and subterranean logs.
  if (cavern1DryFloors.length > 0 && plantType !== NO_ITEM_TYPE) {
    const maxFlora = Math.min(12, cavern1DryFloors.length);
    for (let i = 0; i < maxFlora; i++) {
      const cf = cavern1DryFloors[nextInt(world.prng, cavern1DryFloors.length)];
      if (cf !== undefined && isTileWalkable(grid, cf.x, cf.y, cf.z)) {
        spawnOrMergeItemOnTile(world, plantType, plumpHelmet, 2, cf.x, cf.y, cf.z);
        if (i % 2 === 0) {
          spawnOrMergeItemOnTile(world, seedType, plumpHelmet, 2, cf.x, cf.y, cf.z);
        }
      }
    }
    const maxLogs = Math.min(10, cavern1DryFloors.length);
    for (let i = 0; i < maxLogs; i++) {
      const cf = cavern1DryFloors[nextInt(world.prng, cavern1DryFloors.length)];
      if (cf !== undefined && isTileWalkable(grid, cf.x, cf.y, cf.z)) {
        spawnOrMergeItemOnTile(world, logType, oakWood, 2, cf.x, cf.y, cf.z);
      }
    }
  }

  // Spawn pre-completed wooden Embark Wagon on the flat surface clearing.
  const wagonDef = getWorkshopTypeDef(raws, world.embarkWagonWorkshopTypeId);
  const wagonId = createBuildingRecord(
    world.buildings,
    world.grid,
    world.embarkWagonWorkshopTypeId,
    centerX - 1,
    centerY,
    baseSurfaceZ,
    wagonDef.width,
    wagonDef.height,
    0,
    false,
    false,
    0,
  );
  if (wagonId !== null) {
    world.buildings.columns.status[wagonId] = BuildingStatus.COMPLETE;
    world.buildings.columns.materialId[wagonId] = oakWood;
    world.buildings.columns.buildTicksRemaining[wagonId] = 0;
  }

  // Spawn starter crew & embark supplies on the flat surface clearing.
  const dwarfCount = Math.max(1, options.dwarfCount ?? 7);
  const citizenIds: UnitId[] = [];
  for (let i = 0; i < dwarfCount; i++) {
    const dx = (i % 7) - 3;
    const dy = Math.floor(i / 7) - 3;
    const sx = Math.max(1, Math.min(width - 2, centerX + dx));
    const sy = Math.max(1, Math.min(height - 2, centerY + dy));
    const dc = Math.hypot(sx - centerX, sy - centerY);
    const ho = dc < 9 ? 0 : Math.round((smoothNoise2D(sx, sy, 16, seedLow + 17) - 0.5) * 3);
    const sz = Math.max(surfaceBottomZ + 2, Math.min(depth - 2, baseSurfaceZ + ho));
    citizenIds.push(spawnUnit(world, world.dwarfCreatureTypeId, sx, sy, sz));
  }
  seedEmbarkSocialBonds(world, citizenIds);
  const sheepType = requireCreatureTypeId(raws, "SHEEP");
  const poultryType = requireCreatureTypeId(raws, "POULTRY");
  spawnUnit(world, sheepType, centerX - 2, centerY + 2, baseSurfaceZ);
  spawnUnit(world, sheepType, centerX - 1, centerY + 2, baseSurfaceZ);
  spawnUnit(world, poultryType, centerX + 1, centerY + 2, baseSurfaceZ);
  spawnUnit(world, poultryType, centerX + 2, centerY + 2, baseSurfaceZ);

  spawnOrMergeItemOnTile(world, world.axeItemTypeId, iron, 1, centerX - 1, centerY, baseSurfaceZ);
  spawnOrMergeItemOnTile(world, world.pickItemTypeId, iron, 1, centerX, centerY, baseSurfaceZ);
  spawnOrMergeItemOnTile(world, world.pickItemTypeId, iron, 1, centerX + 1, centerY, baseSurfaceZ);
  spawnOrMergeItemOnTile(world, drinkType, wine, 20, centerX - 1, centerY + 1, baseSurfaceZ);
  spawnOrMergeItemOnTile(world, plantType, plumpHelmet, 20, centerX, centerY + 1, baseSurfaceZ);
  spawnOrMergeItemOnTile(world, seedType, plumpHelmet, 15, centerX + 1, centerY + 1, baseSurfaceZ);
  spawnOrMergeItemOnTile(world, logType, oakWood, 25, centerX + 2, centerY, baseSurfaceZ);

  // Spawn unrevealed Upper Caves CAVE_STALKER ambush pack(s).
  if (upperFloors.length > 0) {
    const stalkerCount = Math.min(3, upperFloors.length);
    for (let i = 0; i < stalkerCount; i++) {
      const uf = upperFloors[nextInt(world.prng, upperFloors.length)];
      if (uf !== undefined && isTileWalkable(grid, uf.x, uf.y, uf.z)) {
        spawnUnit(world, stalkerType, uf.x, uf.y, uf.z);
      }
    }
  }

  // Spawn unrevealed Cavern 2 CAVERN_MEGABEAST.
  if (cavern2Floors.length > 0) {
    const mf = cavern2Floors[nextInt(world.prng, cavern2Floors.length)];
    if (mf !== undefined && isTileWalkable(grid, mf.x, mf.y, mf.z)) {
      spawnUnit(world, megabeastType, mf.x, mf.y, mf.z);
    }
  }

  // Spawn unrevealed Hell HELL_DEMON units.
  if (hellFloors.length > 0) {
    const demonCount = Math.min(4, hellFloors.length);
    for (let i = 0; i < demonCount; i++) {
      const hf = hellFloors[nextInt(world.prng, hellFloors.length)];
      if (hf !== undefined && isTileWalkable(grid, hf.x, hf.y, hf.z)) {
        spawnUnit(world, demonType, hf.x, hf.y, hf.z);
      }
    }
  }

  // Spawn neutral wandering surface wildlife at perimeter offsets.
  if (options.includeWildlife !== false) {
    const wildlifeTypes = [
      requireCreatureTypeId(raws, "DEER"),
      requireCreatureTypeId(raws, "RABBIT"),
      requireCreatureTypeId(raws, "FOX"),
      requireCreatureTypeId(raws, "DEER"),
    ];
    let spawned = 0;
    for (let attempt = 0; attempt < 48 && spawned < wildlifeTypes.length; attempt++) {
      const h = hashCoord2D(attempt + 11, seedLow ^ 0x51a7, seedLow);
      const wx = 2 + (h % Math.max(1, width - 4));
      const wy = 2 + ((h >>> 8) % Math.max(1, height - 4));
      const by = brookYAtX[wx] ?? brookBaseY;
      if (Math.abs(wy - by) <= 1) continue;
      const distCenter = Math.hypot(wx - centerX, wy - centerY);
      if (distCenter < 10) continue;
      const hillOffset =
        distCenter < 9 ? 0 : Math.round((smoothNoise2D(wx, wy, 16, seedLow + 17) - 0.5) * 3);
      const wz = Math.max(surfaceBottomZ + 2, Math.min(depth - 2, baseSurfaceZ + hillOffset));
      if (!isTileWalkable(grid, wx, wy, wz)) continue;
      const ti = coordsToIndex(grid, wx, wy, wz);
      if (getBuildingAtTile(world.buildings, ti) !== 0) continue;
      const wType = wildlifeTypes[spawned];
      if (wType !== undefined) {
        spawnUnit(world, wType, wx, wy, wz);
        spawned++;
      }
    }
  }

  world.embarkCenter = { x: centerX, y: centerY, z: baseSurfaceZ };
  pushWorldAnnouncement(world, {
    severity: "INFO",
    category: "EMBARK",
    text: `Expedition arrived at (${centerX},${centerY},${baseSurfaceZ})`,
    x: centerX,
    y: centerY,
    z: baseSurfaceZ,
  });

  return world;
}

/**
 * Per-column surface Z for the single-cavern embark generator. Raw noise hills are relaxed
 * (low columns are raised) until all 8-neighbour columns differ by at most 1 Z.
 */
function buildSurfaceHeights(
  width: number,
  height: number,
  centerX: number,
  centerY: number,
  baseSurfaceZ: number,
  minZ: number,
  maxZ: number,
  seedLow: number,
): Int16Array {
  const out = new Int16Array(width * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const distCenter = Math.hypot(x - centerX, y - centerY);
      const hillOffset =
        distCenter < 9 ? 0 : Math.round((smoothNoise2D(x, y, 16, seedLow + 17) - 0.5) * 2);
      out[y * width + x] = Math.max(minZ, Math.min(maxZ, baseSurfaceZ + hillOffset));
    }
  }
  let changed = true;
  while (changed) {
    changed = false;
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const h = out[y * width + x] ?? minZ;
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            const nx = x + dx;
            const ny = y + dy;
            if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
            if ((out[ny * width + nx] ?? h) < h - 1) {
              out[ny * width + nx] = h - 1;
              changed = true;
            }
          }
        }
      }
    }
  }
  return out;
}

/**
 * Deterministic seeded local embark generator producing layered rock strata,
 * ore/coal/clay veins, surface soil/trees, a surface brook, one subterranean
 * cavern layer (or the full 7-band 96-Z vertical stack when `depth >= 96`),
 * an optional aquifer toggle, and starter embark crew/supplies.
 */
export function generateEmbarkWorld(options: EmbarkOptions): WorldState {
  if (options.depth >= 96) {
    return generateVerticalStackWorld(options);
  }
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

  // Surface heightmap: gentle rolling hills, flat around the embark clearing, relaxed so
  // 8-neighbour columns never differ by more than 1 Z (every step is climbable by a ramp).
  const surfaceHeights = buildSurfaceHeights(
    width,
    height,
    centerX,
    centerY,
    baseSurfaceZ,
    cavernZ + 6,
    depth - 2,
    seedLow,
  );

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      // Gentle rolling hills around baseSurfaceZ, flat around embark clearing.
      const surfaceZ = surfaceHeights[y * width + x] ?? baseSurfaceZ;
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

  // Carve RAMP_UP tiles wherever a neighbouring surface column is exactly one Z higher so
  // dwarves, livestock, and wildlife can walk between surface levels.
  const rampChanges: typeof changes = [];
  const rampTiles = new Set<number>();
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const h = surfaceHeights[y * width + x] ?? baseSurfaceZ;
      let needsRamp = false;
      for (let dy = -1; dy <= 1 && !needsRamp; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (dx === 0 && dy === 0) continue;
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
          if ((surfaceHeights[ny * width + nx] ?? h) === h + 1) {
            needsRamp = true;
            break;
          }
        }
      }
      if (!needsRamp) continue;
      rampTiles.add(y * width + x);
      rampChanges.push({
        x,
        y,
        z: h,
        shape: TileShape.RAMP_UP,
        materialId: loam,
        naturalFlag: true,
      });
    }
  }
  if (rampChanges.length > 0) {
    applyTileGeometryAndUpdateRegions(world, rampChanges);
  }
  const notRamp = (t: { x: number; y: number }): boolean => !rampTiles.has(t.y * width + t.x);

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const distCenter = Math.hypot(x - centerX, y - centerY);
      const surfaceZ = surfaceHeights[y * width + x] ?? baseSurfaceZ;
      for (let z = 0; z < surfaceZ; z++) {
        setTileStratumLayer(
          world.grid,
          x,
          y,
          z,
          z <= cavernZ + 2 ? StratumLayer.CAVERN_1 : StratumLayer.UPPER_CAVES,
        );
      }
      if (distCenter < 9) {
        setTileFortOwned(world.grid, x, y, baseSurfaceZ, true);
      }
    }
  }

  for (const w of waterTiles.filter(
    (t) => notRamp(t) || t.z !== (surfaceHeights[t.y * width + t.x] ?? -1),
  )) {
    setTileLiquid(world.grid, w.x, w.y, w.z, 7);
  }
  for (const m of mudTiles.filter(
    (t) => notRamp(t) || t.z !== (surfaceHeights[t.y * width + t.x] ?? -1),
  )) {
    setTileSpatter(world.grid, m.x, m.y, m.z, SpatterFlag.MUD);
  }

  // Scatter standing surface trees & wild edible shrubs in sparse surfacePlants store.
  let treesPlaced = 0;
  for (let i = 0; i < 60 && treesPlaced < 18; i++) {
    const tx = 2 + nextInt(world.prng, Math.max(1, width - 4));
    const ty = 2 + nextInt(world.prng, Math.max(1, height - 4));
    const by = brookYAtX[tx] ?? brookBaseY;
    if (Math.abs(ty - by) <= 1) continue;
    const distCenter = Math.hypot(tx - centerX, ty - centerY);
    if (distCenter < 6) continue;
    const tz = surfaceHeights[ty * width + tx] ?? baseSurfaceZ;
    if (!isTileWalkable(world.grid, tx, ty, tz) || rampTiles.has(ty * width + tx)) continue;
    const ti = coordsToIndex(world.grid, tx, ty, tz);
    if (world.surfacePlants.has(ti)) continue;
    setSurfacePlant(
      world.surfacePlants,
      ti,
      SurfacePlantKind.TREE,
      oakWood,
      3 + nextInt(world.prng, 2),
    );
    treesPlaced++;
  }

  let shrubsPlaced = 0;
  for (let i = 0; i < 60 && shrubsPlaced < 14; i++) {
    const sx = 2 + nextInt(world.prng, Math.max(1, width - 4));
    const sy = 2 + nextInt(world.prng, Math.max(1, height - 4));
    const by = brookYAtX[sx] ?? brookBaseY;
    if (Math.abs(sy - by) <= 1) continue;
    const distCenter = Math.hypot(sx - centerX, sy - centerY);
    if (distCenter < 5) continue;
    const sz = surfaceHeights[sy * width + sx] ?? baseSurfaceZ;
    if (!isTileWalkable(world.grid, sx, sy, sz) || rampTiles.has(sy * width + sx)) continue;
    const ti = coordsToIndex(world.grid, sx, sy, sz);
    if (world.surfacePlants.has(ti)) continue;
    setSurfacePlant(world.surfacePlants, ti, SurfacePlantKind.SHRUB, plumpHelmet, 2);
    shrubsPlaced++;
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

  // Spawn pre-completed wooden Embark Wagon at the flat center clearing.
  const wagonDef = getWorkshopTypeDef(raws, world.embarkWagonWorkshopTypeId);
  const wagonId = createBuildingRecord(
    world.buildings,
    world.grid,
    world.embarkWagonWorkshopTypeId,
    centerX - 1,
    centerY,
    baseSurfaceZ,
    wagonDef.width,
    wagonDef.height,
    0,
    false,
    false,
    0,
  );
  if (wagonId !== null) {
    world.buildings.columns.status[wagonId] = BuildingStatus.COMPLETE;
    world.buildings.columns.materialId[wagonId] = oakWood;
    world.buildings.columns.buildTicksRemaining[wagonId] = 0;
  }

  // Spawn starter crew & embark supplies at the flat center clearing.
  const dwarfCount = Math.max(1, options.dwarfCount ?? 7);
  const citizenIds: UnitId[] = [];
  for (let i = 0; i < dwarfCount; i++) {
    const dx = (i % 4) - 1;
    const dy = Math.floor(i / 4) - 1;
    citizenIds.push(
      spawnUnit(world, world.dwarfCreatureTypeId, centerX + dx, centerY + dy, baseSurfaceZ),
    );
  }
  seedEmbarkSocialBonds(world, citizenIds);
  const sheepType = requireCreatureTypeId(raws, "SHEEP");
  const poultryType = requireCreatureTypeId(raws, "POULTRY");
  spawnUnit(world, sheepType, centerX - 2, centerY + 2, baseSurfaceZ);
  spawnUnit(world, sheepType, centerX - 1, centerY + 2, baseSurfaceZ);
  spawnUnit(world, poultryType, centerX + 1, centerY + 2, baseSurfaceZ);
  spawnUnit(world, poultryType, centerX + 2, centerY + 2, baseSurfaceZ);

  spawnOrMergeItemOnTile(world, world.axeItemTypeId, iron, 1, centerX - 1, centerY, baseSurfaceZ);
  spawnOrMergeItemOnTile(world, world.pickItemTypeId, iron, 1, centerX, centerY, baseSurfaceZ);
  spawnOrMergeItemOnTile(world, world.pickItemTypeId, iron, 1, centerX + 1, centerY, baseSurfaceZ);
  spawnOrMergeItemOnTile(world, drinkType, wine, 20, centerX - 1, centerY + 1, baseSurfaceZ);
  spawnOrMergeItemOnTile(world, plantType, plumpHelmet, 20, centerX, centerY + 1, baseSurfaceZ);
  spawnOrMergeItemOnTile(world, seedType, plumpHelmet, 15, centerX + 1, centerY + 1, baseSurfaceZ);
  spawnOrMergeItemOnTile(world, logType, oakWood, 25, centerX + 2, centerY, baseSurfaceZ);

  // Spawn neutral wandering surface wildlife at perimeter offsets.
  if (options.includeWildlife !== false) {
    const wildlifeTypes = [
      requireCreatureTypeId(raws, "DEER"),
      requireCreatureTypeId(raws, "RABBIT"),
      requireCreatureTypeId(raws, "FOX"),
      requireCreatureTypeId(raws, "DEER"),
    ];
    let spawned = 0;
    for (let attempt = 0; attempt < 48 && spawned < wildlifeTypes.length; attempt++) {
      const h = hashCoord2D(attempt + 11, seedLow ^ 0x51a7, seedLow);
      const wx = 2 + (h % Math.max(1, width - 4));
      const wy = 2 + ((h >>> 8) % Math.max(1, height - 4));
      const by = brookYAtX[wx] ?? brookBaseY;
      if (Math.abs(wy - by) <= 1) continue;
      const distCenter = Math.hypot(wx - centerX, wy - centerY);
      if (distCenter < 10) continue;
      const wz = surfaceHeights[wy * width + wx] ?? baseSurfaceZ;
      if (!isTileWalkable(world.grid, wx, wy, wz)) continue;
      const ti = coordsToIndex(world.grid, wx, wy, wz);
      if (getBuildingAtTile(world.buildings, ti) !== 0) continue;
      const wType = wildlifeTypes[spawned];
      if (wType !== undefined) {
        spawnUnit(world, wType, wx, wy, wz);
        spawned++;
      }
    }
  }

  world.embarkCenter = { x: centerX, y: centerY, z: baseSurfaceZ };
  pushWorldAnnouncement(world, {
    severity: "INFO",
    category: "EMBARK",
    text: `Expedition arrived at (${centerX},${centerY},${baseSurfaceZ})`,
    x: centerX,
    y: centerY,
    z: baseSurfaceZ,
  });

  return world;
}
