import { describe, expect, test } from "bun:test";
import {
  asCreatureTypeId,
  createStarterRawRegistry,
  getCreatureTypeDef,
  getItemTypeDef,
  getMaterialDef,
  NO_JOB,
  requireCreatureTypeId,
  requireItemTypeId,
  requireMaterialId,
  type TileIndex,
} from "@adit/raws";
import {
  AquiferKind,
  auditWorldInvariants,
  CHUNK_SIZE,
  coordsToIndex,
  createWorld,
  deserializeWorld,
  generateEmbarkWorld,
  getItemLocationKind,
  getTileAquifer,
  getTileFlags,
  getTileLiquid,
  getTileLiquidKind,
  getTileMaterial,
  getTileRegion,
  getTileShape,
  getTileStratumLayer,
  getU8,
  getU16,
  getU32,
  hashWorld,
  indexToX,
  indexToY,
  indexToZ,
  isTileRevealed,
  isTileWalkable,
  LiquidKind,
  LocationKind,
  rebuildAllRegions,
  StratumLayer,
  serializeWorld,
  setTileAquifer,
  setTileFlagsAt,
  setTileGeometry,
  setTileRevealed,
  setTileStratumLayer,
  spawnUnit,
  stepWorld,
  TEMP_MAGMA,
  TileFlag,
  TileShape,
  UnitFaction,
  wakeAdjacentAquifers,
  wakeFluidAt,
} from "@adit/sim-core";

function chunkTouchesHell(chunkIdx: number, chunksX: number, chunksY: number): boolean {
  const cz = Math.floor(chunkIdx / (chunksX * chunksY));
  const z0 = cz * CHUNK_SIZE;
  return z0 <= 15;
}

describe("Phase 7 Slice 7.3 — 96-Z vertical stack worldgen & zero-tick Hell dormancy", () => {
  test("generates all 7 exact Z-bands with expected strata, features, creatures, and reveal flags", () => {
    const raws = createStarterRawRegistry();
    const stalkerType = requireCreatureTypeId(raws, "CAVE_STALKER");
    const megabeastType = requireCreatureTypeId(raws, "CAVERN_MEGABEAST");
    const demonType = requireCreatureTypeId(raws, "HELL_DEMON");
    const logType = requireItemTypeId(raws, "LOG");
    const plantType = requireItemTypeId(raws, "PLANT");
    const obsidianMat = requireMaterialId(raws, "OBSIDIAN");
    const silverMat = requireMaterialId(raws, "SILVER");
    const goldMat = requireMaterialId(raws, "GOLD");
    const emeraldMat = requireMaterialId(raws, "EMERALD");

    const world = generateEmbarkWorld({
      width: 64,
      height: 64,
      depth: 96,
      seed: 0x7096beef,
      raws,
      aquifer: true,
      dwarfCount: 7,
    });
    auditWorldInvariants(world);

    const { grid } = world;
    expect(grid.width).toBe(64);
    expect(grid.height).toBe(64);
    expect(grid.depth).toBe(96);

    // Verify exact StratumLayer and REVEALED flags for every Z-level.
    let surfaceWater = 0;
    let aquiferLight = 0;
    let aquiferHeavy = 0;
    let upperOpenNearAquifer = 0;
    let upperOpenTotal = 0;
    let upperOreWalls = 0;
    let cavern1Open = 0;
    let cavern1Water = 0;
    let cavern2Open = 0;
    let cavern2ChasmOpen = 0;
    let cavern2RareOres = 0;
    let magmaTiles = 0;
    let magmaObsidianSpires = 0;
    let magmaOreSpires = 0;
    let hellCrustSolid = 0;
    let hellOpen = 0;
    let hellFloor = 0;
    const magmaZLevels = new Set<number>();

    for (let z = 0; z < grid.depth; z++) {
      const expectedLayer =
        z >= 80
          ? StratumLayer.SURFACE
          : z >= 76
            ? StratumLayer.AQUIFER
            : z >= 48
              ? StratumLayer.UPPER_CAVES
              : z >= 36
                ? StratumLayer.CAVERN_1
                : z >= 24
                  ? StratumLayer.CAVERN_2
                  : z >= 16
                    ? StratumLayer.MAGMA_SEA
                    : StratumLayer.HELL;
      const expectedRevealed = z >= 80;

      for (let y = 0; y < grid.height; y++) {
        for (let x = 0; x < grid.width; x++) {
          expect(getTileStratumLayer(grid, x, y, z)).toBe(expectedLayer);
          expect(isTileRevealed(grid, x, y, z)).toBe(expectedRevealed);

          const shape = getTileShape(grid, x, y, z);
          const mat = getTileMaterial(grid, x, y, z);
          const liq = getTileLiquid(grid, x, y, z);
          const liqKind = getTileLiquidKind(grid, x, y, z);

          if (z >= 80) {
            if (liq > 0 && liqKind === LiquidKind.WATER) surfaceWater++;
          } else if (z >= 76) {
            expect(shape).toBe(TileShape.SOLID_WALL);
            const aq = getTileAquifer(grid, x, y, z);
            if (aq === AquiferKind.LIGHT) aquiferLight++;
            else if (aq === AquiferKind.HEAVY) aquiferHeavy++;
          } else if (z >= 48) {
            if (shape !== TileShape.SOLID_WALL) {
              upperOpenTotal++;
              if (z >= 74) upperOpenNearAquifer++;
            } else {
              const mc = getMaterialDef(raws, mat).materialClass;
              if (mc === "IRON_ORE" || mc === "COAL" || mc === "CLAY") upperOreWalls++;
            }
          } else if (z >= 36) {
            if (shape !== TileShape.SOLID_WALL) cavern1Open++;
            if (liq > 0 && liqKind === LiquidKind.WATER) cavern1Water++;
          } else if (z >= 24) {
            if (shape !== TileShape.SOLID_WALL) cavern2Open++;
            if (z === 27 && shape === TileShape.OPEN_SPACE) cavern2ChasmOpen++;
            if (
              shape === TileShape.SOLID_WALL &&
              (mat === silverMat || mat === goldMat || mat === emeraldMat)
            ) {
              cavern2RareOres++;
            }
          } else if (z >= 16) {
            if (liq > 0 && liqKind === LiquidKind.MAGMA) {
              magmaTiles++;
              magmaZLevels.add(z);
              expect(liq).toBe(7);
            }
            if (
              z >= 17 &&
              z <= 21 &&
              shape === TileShape.SOLID_WALL &&
              x >= 3 &&
              x < 61 &&
              y >= 3 &&
              y < 61
            ) {
              if (mat === obsidianMat) magmaObsidianSpires++;
              if (
                mat === silverMat ||
                mat === goldMat ||
                mat === emeraldMat ||
                getMaterialDef(raws, mat).materialClass === "IRON_ORE"
              ) {
                magmaOreSpires++;
              }
            }
            // Bottom crust at Z=16 must seal Hell below.
            if (z === 16) {
              expect(shape).toBe(TileShape.SOLID_WALL);
            }
          } else {
            // HELL: Z 15..0
            if (z === 15) {
              if (shape === TileShape.SOLID_WALL) hellCrustSolid++;
            } else if (z === 0) {
              expect(shape).toBe(TileShape.SOLID_WALL);
            } else if (shape === TileShape.OPEN_SPACE) {
              hellOpen++;
            } else if (shape === TileShape.FLOOR) {
              hellFloor++;
            }
          }
        }
      }
    }

    // Surface & Aquifer assertions
    expect(surfaceWater).toBeGreaterThan(100);
    expect(aquiferLight).toBeGreaterThan(50);
    expect(aquiferHeavy).toBeGreaterThan(20);

    // Upper Caves assertions: >= 2 Z buffer below aquifer bottom (Z 76), ore veins, no tiny isolated regions (< 12 tiles)
    expect(upperOpenTotal).toBeGreaterThan(80);
    expect(upperOpenNearAquifer).toBe(0);
    expect(upperOreWalls).toBeGreaterThan(50);

    const upperRegionIds = new Set<ReturnType<typeof getTileRegion>>();
    for (let z = 48; z <= 75; z++) {
      for (let y = 0; y < grid.height; y++) {
        for (let x = 0; x < grid.width; x++) {
          if (isTileWalkable(grid, x, y, z)) {
            upperRegionIds.add(getTileRegion(world.regions, coordsToIndex(grid, x, y, z)));
          }
        }
      }
    }
    expect(upperRegionIds.size).toBeGreaterThan(0);
    for (const rid of upperRegionIds) {
      expect(world.regions.regionSizes.get(rid) ?? 0).toBeGreaterThanOrEqual(12);
    }

    // Cavern 1 assertions
    expect(cavern1Open).toBeGreaterThan(500);
    expect(cavern1Water).toBeGreaterThan(10);

    // Cavern 2 assertions
    expect(cavern2Open).toBeGreaterThan(500);
    expect(cavern2ChasmOpen).toBeGreaterThan(20);
    expect(cavern2RareOres).toBeGreaterThan(20);

    // Magma Sea assertions: 4-6 Z magma basin pierced by obsidian/ore spires
    expect(magmaZLevels.size).toBeGreaterThanOrEqual(4);
    expect(magmaZLevels.size).toBeLessThanOrEqual(6);
    expect(magmaTiles).toBeGreaterThan(1000);
    expect(magmaObsidianSpires + magmaOreSpires).toBeGreaterThan(20);
    expect(magmaOreSpires).toBeGreaterThan(5);

    // Hell assertions: sealed beneath magma crust, vaulted expanse
    expect(hellCrustSolid).toBe(grid.width * grid.height);
    expect(hellOpen).toBeGreaterThan(2000);
    expect(hellFloor).toBeGreaterThan(500);

    // Verify dormant zero active sets at tick 0.
    expect(world.activeAquiferTiles.size).toBe(0);
    expect(world.activeFluidChunks.size).toBe(0);
    expect(world.activeTempTiles.size).toBe(0);

    // Verify spawned creatures in proper bands and walkable tiles.
    let dwarfCount = 0;
    let stalkerCount = 0;
    let megabeastCount = 0;
    let demonCount = 0;
    const uc = world.units.columns;
    for (let rawId = 1; rawId < world.units.nextId; rawId++) {
      expect(getU8(uc.alive, rawId)).toBe(1);
      const t = uc.tileIndex[rawId] as TileIndex;
      const z = indexToZ(grid, t);
      expect(isTileWalkable(grid, indexToX(grid, t), indexToY(grid, t), z)).toBe(true);
      const ct = getU16(uc.creatureTypeId, rawId);
      if (ct === world.dwarfCreatureTypeId) {
        dwarfCount++;
        expect(z).toBeGreaterThanOrEqual(80);
      } else if (ct === stalkerType) {
        stalkerCount++;
        expect(z).toBeGreaterThanOrEqual(48);
        expect(z).toBeLessThanOrEqual(73);
        expect(getU8(uc.faction, rawId)).toBe(UnitFaction.HOSTILE);
        expect(getCreatureTypeDef(raws, asCreatureTypeId(ct)).tags.includes("HOSTILE")).toBe(true);
      } else if (ct === megabeastType) {
        megabeastCount++;
        expect(z).toBeGreaterThanOrEqual(24);
        expect(z).toBeLessThanOrEqual(35);
        expect(getU8(uc.faction, rawId)).toBe(UnitFaction.HOSTILE);
      } else if (ct === demonType) {
        demonCount++;
        expect(z).toBeGreaterThanOrEqual(0);
        expect(z).toBeLessThanOrEqual(14);
        expect(getU8(uc.faction, rawId)).toBe(UnitFaction.HOSTILE);
      }
    }
    expect(dwarfCount).toBe(7);
    expect(stalkerCount).toBeGreaterThanOrEqual(2);
    expect(megabeastCount).toBeGreaterThanOrEqual(1);
    expect(demonCount).toBeGreaterThanOrEqual(2);

    // Verify surface logs, cavern 1 logs & plump helmets exist.
    let surfaceLogs = 0;
    let cavern1Logs = 0;
    let cavern1Plants = 0;
    const ic = world.items.columns;
    for (let rawId = 1; rawId < world.items.nextId; rawId++) {
      if (getU8(ic.alive, rawId) === 0) continue;
      if (getItemLocationKind(world.placement, rawId as never) !== LocationKind.ON_TILE) continue;
      const t = (world.placement.locationTarget[rawId] ?? 0) as TileIndex;
      const z = indexToZ(grid, t);
      const it = getU16(ic.itemTypeId, rawId);
      if (it === logType) {
        if (z >= 80) surfaceLogs++;
        else if (z >= 36 && z <= 47) cavern1Logs++;
      } else if (it === plantType && z >= 36 && z <= 47) {
        cavern1Plants++;
      }
      expect(getItemTypeDef(raws, it as never).maxStack).toBeGreaterThanOrEqual(
        getU32(ic.count, rawId),
      );
    }
    expect(surfaceLogs).toBeGreaterThan(5);
    expect(cavern1Logs).toBeGreaterThan(3);
    expect(cavern1Plants).toBeGreaterThan(3);

    // Aquifer toggle off leaves Z 79..76 free of aquifer flags.
    const dryWorld = generateEmbarkWorld({
      width: 64,
      height: 64,
      depth: 96,
      seed: 0x7096beef,
      raws,
      aquifer: false,
      dwarfCount: 7,
    });
    auditWorldInvariants(dryWorld);
    let dryAqCount = 0;
    for (let z = 76; z <= 79; z++) {
      for (let y = 0; y < 64; y++) {
        for (let x = 0; x < 64; x++) {
          if (getTileAquifer(dryWorld.grid, x, y, z) !== AquiferKind.NONE) dryAqCount++;
        }
      }
    }
    expect(dryAqCount).toBe(0);
  });

  test("Tick-1 aquifer safety keeps activeAquiferTiles empty and upper caves dry across ticks 1-20", () => {
    const raws = createStarterRawRegistry();
    const world = generateEmbarkWorld({
      width: 64,
      height: 64,
      depth: 96,
      seed: 0x123496aa,
      raws,
      aquifer: true,
      dwarfCount: 7,
    });

    for (let t = 0; t < 20; t++) {
      stepWorld(world, []);
      expect(world.activeAquiferTiles.size).toBe(0);
      expect(world.activeFluidChunks.size).toBe(0);
      expect(world.activeTempTiles.size).toBe(0);
      auditWorldInvariants(world);
    }

    let upperWaterTiles = 0;
    for (let z = 48; z <= 75; z++) {
      for (let y = 0; y < world.grid.height; y++) {
        for (let x = 0; x < world.grid.width; x++) {
          if (getTileLiquid(world.grid, x, y, z) > 0) upperWaterTiles++;
        }
      }
    }
    expect(upperWaterTiles).toBe(0);
  });

  test("Exit Gate 3: 220 ticks on 64x64x96 with 45 dwarves keeps Hell dormant, deterministic, save-parity, and under budget", () => {
    const raws = createStarterRawRegistry();
    const seed = 0x5eed9696;
    const opts = {
      width: 64,
      height: 64,
      depth: 96,
      seed,
      raws,
      aquifer: true,
      dwarfCount: 45,
    };

    const run1 = generateEmbarkWorld(opts);
    const demonType = requireCreatureTypeId(raws, "HELL_DEMON");
    const initialHellPositions = new Map<number, number>();
    for (let rawId = 1; rawId < run1.units.nextId; rawId++) {
      const z = indexToZ(run1.grid, run1.units.columns.tileIndex[rawId] as TileIndex);
      if (z <= 15) {
        expect(getU16(run1.units.columns.creatureTypeId, rawId)).toBe(demonType);
        initialHellPositions.set(rawId, run1.units.columns.tileIndex[rawId] ?? -1);
      }
    }
    expect(initialHellPositions.size).toBeGreaterThanOrEqual(2);

    const tickTimesMs: number[] = [];
    let savedBytes: Uint8Array | null = null;
    let hashAt100 = "";

    const TOTAL_TICKS = 220;
    for (let t = 0; t < TOTAL_TICKS; t++) {
      const t0 = performance.now();
      stepWorld(run1, []);
      tickTimesMs.push(performance.now() - t0);

      // Zero Hell/unrevealed activity on every tick.
      expect(run1.activeAquiferTiles.size).toBe(0);
      for (const cIdx of run1.activeFluidChunks) {
        expect(chunkTouchesHell(cIdx, run1.grid.chunksX, run1.grid.chunksY)).toBe(false);
      }
      for (const tIdx of run1.activeTempTiles) {
        expect(indexToZ(run1.grid, tIdx)).toBeGreaterThan(15);
      }
      for (const cIdx of run1.tactical.hostileThreatChunks.keys()) {
        expect(chunkTouchesHell(cIdx, run1.grid.chunksX, run1.grid.chunksY)).toBe(false);
      }
      expect(run1.tickDiagnostics?.hellAiTicks).toBe(0);
      expect(run1.tickDiagnostics?.hellFluidTicks).toBe(0);
      expect(run1.tickDiagnostics?.hellTempTicks).toBe(0);

      if (t === 99) {
        hashAt100 = hashWorld(run1);
        savedBytes = serializeWorld(run1);
      }
    }

    auditWorldInvariants(run1);

    // Every Hell unit stayed idle, unmoved, pathless.
    for (const [rawId, origTile] of initialHellPositions) {
      expect(run1.units.columns.tileIndex[rawId]).toBe(origTile);
      expect(getU32(run1.units.columns.activeJobId, rawId)).toBe(NO_JOB);
      expect(run1.units.paths.has(rawId as never)).toBe(false);
    }

    // Determinism across independent runs.
    const run2 = generateEmbarkWorld(opts);
    for (let t = 0; t < TOTAL_TICKS; t++) {
      stepWorld(run2, []);
    }
    expect(hashWorld(run1)).toBe(hashWorld(run2));

    // Mid-run V6 save/reload hash parity.
    expect(savedBytes).not.toBeNull();
    if (savedBytes !== null) {
      const reloaded = deserializeWorld(savedBytes, raws);
      expect(hashWorld(reloaded)).toBe(hashAt100);
      for (let t = 100; t < TOTAL_TICKS; t++) {
        stepWorld(reloaded, []);
      }
      auditWorldInvariants(reloaded);
      expect(hashWorld(reloaded)).toBe(hashWorld(run1));
    }

    // Budget gate (< 4.5 ms/tick average).
    const sorted = [...tickTimesMs].sort((a, b) => a - b);
    const avgMs = sorted.reduce((acc, v) => acc + v, 0) / sorted.length;
    const p95Ms = sorted[Math.floor(sorted.length * 0.95)] ?? 0;
    console.log(
      JSON.stringify({
        bench: "vertical-stack-64x64x96",
        ticks: TOTAL_TICKS,
        dwarves: 45,
        avgMsPerTick: Number(avgMs.toFixed(3)),
        p95MsPerTick: Number(p95Ms.toFixed(3)),
      }),
    );
    expect(avgMs).toBeLessThan(4.5);
  });

  test("unrevealed Hell tiles/units execute zero fluid, temp, or AI ticks even if woken manually", () => {
    const raws = createStarterRawRegistry();
    const world = createWorld({
      width: 16,
      height: 16,
      depth: 16,
      seed: 42,
      raws,
      fillShape: TileShape.SOLID_WALL,
    });
    const obsidian = requireMaterialId(raws, "OBSIDIAN");
    const demonType = requireCreatureTypeId(raws, "HELL_DEMON");
    const dwarfType = requireCreatureTypeId(raws, "DWARF");

    // Build an unrevealed Hell room at z=2 with a demon and magma, plus a revealed dwarf room at z=10.
    for (let y = 2; y <= 6; y++) {
      for (let x = 2; x <= 6; x++) {
        setTileGeometry(world.grid, x, y, 2, TileShape.FLOOR, obsidian, true);
        setTileStratumLayer(world.grid, x, y, 2, StratumLayer.HELL);
        setTileRevealed(world.grid, x, y, 2, false);
        setTileGeometry(world.grid, x, y, 10, TileShape.FLOOR, obsidian, true);
        setTileStratumLayer(world.grid, x, y, 10, StratumLayer.SURFACE);
        setTileRevealed(world.grid, x, y, 10, true);
      }
    }
    rebuildAllRegions(world.grid, world.regions);

    const demon = spawnUnit(world, demonType, 3, 3, 2);
    spawnUnit(world, dwarfType, 3, 3, 10);
    const demonStart = coordsToIndex(world.grid, 3, 3, 2);

    // Manually place magma and wake fluid + temp in unrevealed Hell tile.
    world.grid.chunks[0]?.liquidDepth.fill(0);
    const magmaIdx = coordsToIndex(world.grid, 5, 5, 2);
    const chunk0 = world.grid.chunks[0];
    expect(chunk0).toBeDefined();
    if (chunk0 !== undefined) {
      const off = (5 & 15) + ((5 & 15) << 4) + ((2 & 15) << 8);
      chunk0.liquidDepth[off] = 7;
      chunk0.liquidKind[off] = LiquidKind.MAGMA;
      chunk0.temperature[off] = TEMP_MAGMA;
    }
    wakeFluidAt(world, 5, 5, 2);
    world.activeTempTiles.add(magmaIdx);
    world.activeTempTiles.add(coordsToIndex(world.grid, 4, 5, 2));
    world.activeTempTiles.add(coordsToIndex(world.grid, 6, 5, 2));
    world.activeTempTiles.add(coordsToIndex(world.grid, 5, 4, 2));
    world.activeTempTiles.add(coordsToIndex(world.grid, 5, 6, 2));
    world.activeTempTiles.add(coordsToIndex(world.grid, 5, 5, 1));
    world.activeTempTiles.add(coordsToIndex(world.grid, 5, 5, 3));

    for (let t = 0; t < 25; t++) {
      stepWorld(world, []);
      expect(world.tickDiagnostics?.hellAiTicks).toBe(0);
      expect(world.tickDiagnostics?.hellFluidTicks).toBe(0);
      expect(world.tickDiagnostics?.hellTempTicks).toBe(0);
    }

    // Demon never moved or picked a job; magma never spread to adjacent unrevealed tile (4,5,2).
    expect(world.units.columns.tileIndex[demon]).toBe(demonStart);
    expect(getU32(world.units.columns.activeJobId, demon)).toBe(NO_JOB);
    expect(getTileLiquid(world.grid, 4, 5, 2)).toBe(0);
    expect(world.tactical.hostileThreatChunks.size).toBe(0);
    expect(
      getTileLiquid(world.grid, indexToX(world.grid, magmaIdx), indexToY(world.grid, magmaIdx), 2),
    ).toBe(7);
    auditWorldInvariants(world);
  });

  test("SMOOTHED sleeps LIGHT aquifer walls but does NOT sleep HEAVY aquifer walls", () => {
    const raws = createStarterRawRegistry();
    const world = createWorld({
      width: 12,
      height: 8,
      depth: 4,
      seed: 77,
      raws,
      fillShape: TileShape.SOLID_WALL,
    });
    const sandstone = requireMaterialId(raws, "SANDSTONE");

    // Two adjacent exposed floor pockets beside a LIGHT wall and a HEAVY wall.
    setTileGeometry(world.grid, 2, 2, 1, TileShape.FLOOR, sandstone, true);
    setTileGeometry(world.grid, 3, 2, 1, TileShape.SOLID_WALL, sandstone, true);
    setTileAquifer(world.grid, 3, 2, 1, AquiferKind.LIGHT);

    setTileGeometry(world.grid, 7, 2, 1, TileShape.FLOOR, sandstone, true);
    setTileGeometry(world.grid, 8, 2, 1, TileShape.SOLID_WALL, sandstone, true);
    setTileAquifer(world.grid, 8, 2, 1, AquiferKind.HEAVY);

    rebuildAllRegions(world.grid, world.regions);

    const lightIdx = coordsToIndex(world.grid, 3, 2, 1);
    const heavyIdx = coordsToIndex(world.grid, 8, 2, 1);

    setTileFlagsAt(world.grid, lightIdx, getTileFlags(world.grid, 3, 2, 1) | TileFlag.SMOOTHED);
    setTileFlagsAt(world.grid, heavyIdx, getTileFlags(world.grid, 8, 2, 1) | TileFlag.SMOOTHED);

    wakeAdjacentAquifers(world, 2, 2, 1);
    wakeAdjacentAquifers(world, 7, 2, 1);

    expect(world.activeAquiferTiles.has(lightIdx)).toBe(false);
    expect(world.activeAquiferTiles.has(heavyIdx)).toBe(true);

    for (let t = 0; t < 60; t++) {
      stepWorld(world, []);
    }
    expect(getTileLiquid(world.grid, 2, 2, 1)).toBe(0);
    expect(getTileLiquid(world.grid, 7, 2, 1)).toBe(7);
    auditWorldInvariants(world);
  });

  test("preserves back-compat for depth < 96 (depth: 64 -> baseSurfaceZ = 46)", () => {
    const raws = createStarterRawRegistry();
    const world = generateEmbarkWorld({
      width: 64,
      height: 64,
      depth: 64,
      seed: 0x0045d00f,
      raws,
      aquifer: false,
      dwarfCount: 7,
    });
    auditWorldInvariants(world);

    const firstUnitTile = world.units.columns.tileIndex[1] as TileIndex;
    expect(indexToZ(world.grid, firstUnitTile)).toBe(46);
    expect(isTileRevealed(world.grid, 0, 0, 0)).toBe(true);
    expect(isTileRevealed(world.grid, 32, 32, 46)).toBe(true);
  });
});
