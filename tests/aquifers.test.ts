import { describe, expect, test } from "bun:test";
import {
  asBuildingId,
  asUnitId,
  createStarterRawRegistry,
  LABOR_BIT_CONSTRUCTION,
  LABOR_BIT_MASONRY,
  LABOR_BIT_MECHANICS,
  LABOR_BIT_MINING,
  NO_JOB,
  requireMaterialId,
} from "@adit/raws";
import {
  AquiferKind,
  applyTileGeometryAndUpdateRegions,
  auditWorldInvariants,
  coordsToIndex,
  DesignationFlag,
  deserializeWorld,
  getItemsOnTile,
  getTileAquifer,
  getTileFlags,
  getTileLiquid,
  getTileLiquidKind,
  getTileRegion,
  getTileShape,
  getU8,
  getU32,
  hashWorld,
  JobKind,
  LiquidKind,
  loadDiorama,
  mergeOrPlaceItemOnTile,
  serializeWorld,
  setTileAquifer,
  setTileRevealed,
  setWorldLiquid,
  spawnUnit,
  stepWorld,
  TileFlag,
  TileShape,
  wakeAdjacentAquifers,
} from "@adit/sim-core";

describe("Phase 7 Slice 7.2: First-Class Light & Heavy Aquifers", () => {
  test("unbreached LIGHT and HEAVY aquifer walls stay dormant with 0 active tiles and 0 fluid chunks", () => {
    const raws = createStarterRawRegistry();
    const h = loadDiorama({
      raws,
      seed: 201,
      layers: [
        ["#######", "#.....#", "#..#..#", "#.....#", "#######"],
        ["#######", "#######", "#######", "#######", "#######"],
        ["#######", "#######", "#######", "#######", "#######"],
      ],
    });

    // Encase both a LIGHT and a HEAVY aquifer inside solid rock walls on z=1.
    setTileAquifer(h.world.grid, 2, 2, 1, AquiferKind.LIGHT);
    setTileAquifer(h.world.grid, 4, 2, 1, AquiferKind.HEAVY);

    // Also place an unrevealed LIGHT aquifer next to an unrevealed floor pocket on z=1.
    setTileRevealed(h.world.grid, 1, 1, 1, false);
    setTileRevealed(h.world.grid, 1, 2, 1, false);
    setTileAquifer(h.world.grid, 1, 2, 1, AquiferKind.LIGHT);

    expect(h.world.activeAquiferTiles.size).toBe(0);
    expect(h.world.activeFluidChunks.size).toBe(0);

    for (let i = 0; i < 120; i++) {
      h.runTicks(1);
      expect(h.world.activeAquiferTiles.size).toBe(0);
      expect(h.world.activeFluidChunks.size).toBe(0);
    }

    // No water leaked onto the open cavern below either.
    for (let y = 1; y <= 3; y++) {
      for (let x = 1; x <= 5; x++) {
        expect(getTileLiquid(h.world.grid, x, y, 0)).toBe(0);
      }
    }
  });

  test("Exit Gate 1: Light Aquifer shaft seeps slowly, PRIORITY_SEAL preempts higher-skill miner, seals and auto-sleeps", () => {
    const raws = createStarterRawRegistry();
    const h = loadDiorama({
      raws,
      seed: 202,
      layers: [["#########", "#....##.#", "#...###.#", "#....##.#", "#########"]],
    });

    // Aquifer rock sits at (5,2,0); (4,2,0) is the rock plug between shaft (3,2,0) and aquifer (5,2,0).
    // (6,2,0) is a backing rock wall so aquifer at (5,2,0) only faces (4,2,0) once breached.
    const aqIdx = coordsToIndex(h.world.grid, 5, 2, 0);
    setTileAquifer(h.world.grid, 5, 2, 0, AquiferKind.LIGHT);

    // Spawn a dwarf with much higher MINING skill than MASONRY skill to verify PRIORITY_SEAL hard preemption.
    h.dispatch({
      kind: "SpawnDebugEntity",
      entityKind: "DWARF",
      x: 2,
      y: 2,
      z: 0,
      laborMask: LABOR_BIT_MINING | LABOR_BIT_MASONRY,
    });
    h.dispatch({
      kind: "SpawnDebugEntity",
      entityKind: "PICK",
      x: 2,
      y: 2,
      z: 0,
      count: 1,
    });
    h.dispatch({
      kind: "SpawnDebugEntity",
      entityKind: "BLOCK",
      x: 2,
      y: 1,
      z: 0,
      materialCode: "LIMESTONE",
      count: 4,
    });
    h.runTicks(1);

    const dwarfId = asUnitId(1);
    h.world.units.columns.skillMining[dwarfId] = 20;
    h.world.units.columns.skillMasonry[dwarfId] = 0;

    // Mine out the rock plug at (4,2,0), exposing the LIGHT aquifer wall at (5,2,0).
    h.dispatch({
      kind: "DesignateBox",
      x0: 4,
      y0: 2,
      z0: 0,
      x1: 4,
      y1: 2,
      z1: 0,
      designation: DesignationFlag.MINE,
    });

    let exposed = false;
    for (let i = 0; i < 60; i++) {
      h.runTicks(1);
      if (getTileShape(h.world.grid, 4, 2, 0) === TileShape.FLOOR) {
        exposed = true;
        break;
      }
    }
    expect(exposed).toBe(true);
    // Mining next to the aquifer must wake it into activeAquiferTiles.
    expect(h.world.activeAquiferTiles.has(aqIdx)).toBe(true);

    // Observe slow seepage over 110 ticks: depth must rise slowly (+1 per 40-80 ticks),
    // stay non-zero (not instantly evaporated away), and NOT hit 7!
    let firstWetTick = -1;
    let secondWetTick = -1;
    let maxDepthObserved = 0;
    for (let i = 0; i < 110; i++) {
      h.runTicks(1);
      const d = getTileLiquid(h.world.grid, 4, 2, 0);
      const totalNear =
        d +
        getTileLiquid(h.world.grid, 3, 2, 0) +
        getTileLiquid(h.world.grid, 4, 1, 0) +
        getTileLiquid(h.world.grid, 4, 3, 0);
      if (totalNear > maxDepthObserved) maxDepthObserved = totalNear;
      if (firstWetTick === -1 && totalNear >= 1) firstWetTick = h.world.tick;
      if (secondWetTick === -1 && totalNear >= 2) secondWetTick = h.world.tick;
      expect(d).toBeLessThan(7);
      expect(totalNear).toBeLessThan(7);
    }
    expect(firstWetTick).toBeGreaterThan(-1);
    expect(secondWetTick).toBeGreaterThan(firstWetTick);
    const interval = secondWetTick - firstWetTick;
    expect(interval).toBeGreaterThanOrEqual(40);
    expect(interval).toBeLessThanOrEqual(80);
    expect(maxDepthObserved).toBeGreaterThanOrEqual(2);
    expect(maxDepthObserved).toBeLessThan(7);

    // Queue a normal MINE job at (4,0,0) and a PRIORITY_SEAL wall construction at (4,2,0).
    h.dispatch({
      kind: "DesignateBox",
      x0: 4,
      y0: 0,
      z0: 0,
      x1: 4,
      y1: 0,
      z1: 0,
      designation: DesignationFlag.MINE,
    });
    h.dispatch({
      kind: "DesignateConstruct",
      x: 4,
      y: 2,
      z: 0,
      constructKind: "WALL",
      prioritySeal: true,
    });

    // Next tick: even with skillMining=20 vs skillMasonry=0, dwarf MUST pick CONSTRUCT_TERRAIN (PRIORITY_SEAL)!
    h.runTicks(1);
    const activeJob = getU32(h.world.units.columns.activeJobId, dwarfId);
    expect(activeJob).not.toBe(NO_JOB);
    expect(getU8(h.world.jobs.columns.kind, activeJob)).toBe(JobKind.CONSTRUCT_TERRAIN);

    let sealed = false;
    for (let i = 0; i < 60; i++) {
      h.runTicks(1);
      if (getTileShape(h.world.grid, 4, 2, 0) === TileShape.SOLID_WALL) {
        sealed = true;
        break;
      }
    }
    expect(sealed).toBe(true);
    expect(getTileShape(h.world.grid, 4, 2, 0)).toBe(TileShape.SOLID_WALL);
    expect((getTileFlags(h.world.grid, 4, 2, 0) & TileFlag.NATURAL) === 0).toBe(true);
    expect(getTileLiquid(h.world.grid, 4, 2, 0)).toBe(0);

    // Run extra ticks so stepAquifers sees the aquifer is completely sealed and auto-sleeps.
    h.runTicks(5);
    expect(h.world.activeAquiferTiles.has(aqIdx)).toBe(false);
    // And the rest of the shaft did NOT flood!
    expect(getTileLiquid(h.world.grid, 3, 2, 0)).toBe(0);
    expect(getTileLiquid(h.world.grid, 4, 1, 0)).toBe(0);
    expect(getTileLiquid(h.world.grid, 4, 3, 0)).toBe(0);
  });

  test("Heavy Aquifer rapidly refills to depth 7, auto-sleeps when saturated, and re-wakes when drained or pumped", () => {
    const raws = createStarterRawRegistry();
    // z=0: dry lower drainage cave beneath (3,2,1).
    // z=1: tiny 2-tile pocket (2,2,1) + mined (3,2,1) next to HEAVY aquifer wall at (4,2,1).
    // z=2: screw pump site at (3,2,2) pumping EAST onto (4,2,2) floor.
    const h = loadDiorama({
      raws,
      seed: 204,
      layers: [
        ["#######", "#.....#", "#...###", "#.....#", "#######"],
        ["#######", "#######", "##.####", "#######", "#######"],
        ["#######", "#.....#", "#.....#", "#.....#", "#######"],
      ],
    });
    const heavyIdx = coordsToIndex(h.world.grid, 4, 2, 1);
    setTileAquifer(h.world.grid, 4, 2, 1, AquiferKind.HEAVY);

    // Dwarf mines (3,2,1), exposing HEAVY aquifer at (4,2,1).
    h.dispatch({
      kind: "SpawnDebugEntity",
      entityKind: "DWARF",
      x: 2,
      y: 2,
      z: 1,
      laborMask: LABOR_BIT_MINING | LABOR_BIT_MASONRY,
    });
    h.dispatch({ kind: "SpawnDebugEntity", entityKind: "PICK", x: 2, y: 2, z: 1, count: 1 });
    h.dispatch({
      kind: "DesignateBox",
      x0: 3,
      y0: 2,
      z0: 1,
      x1: 3,
      y1: 2,
      z1: 1,
      designation: DesignationFlag.MINE,
    });

    let breachedTick = -1;
    for (let i = 0; i < 40; i++) {
      h.runTicks(1);
      if (getTileShape(h.world.grid, 3, 2, 1) === TileShape.FLOOR) {
        breachedTick = h.world.tick;
        break;
      }
    }
    expect(breachedTick).toBeGreaterThan(-1);
    expect(h.world.activeAquiferTiles.has(heavyIdx)).toBe(true);

    // Part (a): Heavy aquifer refills adjacent receiver (3,2,1) rapidly to 7 (equalizing (2,2,1) to >=6)
    // and auto-sleeps (far faster than Light).
    let tickToSaturatedSleep = -1;
    for (let i = 0; i < 60; i++) {
      h.runTicks(1);
      if (
        getTileLiquid(h.world.grid, 3, 2, 1) === 7 &&
        getTileLiquid(h.world.grid, 2, 2, 1) >= 6 &&
        !h.world.activeAquiferTiles.has(heavyIdx)
      ) {
        tickToSaturatedSleep = h.world.tick;
        break;
      }
    }
    expect(tickToSaturatedSleep).toBeGreaterThan(-1);
    expect(tickToSaturatedSleep - breachedTick).toBeLessThanOrEqual(45);
    expect(h.world.activeAquiferTiles.has(heavyIdx)).toBe(false);

    // Part (b): Draining (3,2,1) re-wakes the sleeping aquifer immediately.
    setWorldLiquid(h.world, 3, 2, 1, 2, LiquidKind.WATER);
    expect(h.world.activeAquiferTiles.has(heavyIdx)).toBe(true);

    // Part (c): Build a SCREW_PUMP on z=2 directly above (3,2,1) pumping EAST to (4,2,2),
    // verifying active screw-pump dewatering reduces the flooded basin and keeps the aquifer awake.
    h.dispatch({
      kind: "SpawnDebugEntity",
      entityKind: "DWARF",
      x: 1,
      y: 2,
      z: 2,
      laborMask: LABOR_BIT_CONSTRUCTION | LABOR_BIT_MECHANICS,
      onlyAssignedLabors: true,
    });
    h.dispatch({ kind: "SpawnDebugEntity", entityKind: "LOG", x: 1, y: 2, z: 2, count: 2 });
    h.dispatch({ kind: "SpawnDebugEntity", entityKind: "BOULDER", x: 2, y: 2, z: 2, count: 2 });
    h.dispatch({
      kind: "PlaceBuilding",
      workshopCode: "SCREW_PUMP",
      x: 3,
      y: 2,
      z: 2,
      direction: 1, // EAST -> (4,2,2)
    });

    let pumpedOut = false;
    let sawLoweredBasin = false;
    for (let i = 0; i < 80; i++) {
      h.runTicks(1);
      const outWater = getTileLiquid(h.world.grid, 4, 2, 2);
      const inWater = getTileLiquid(h.world.grid, 3, 2, 1);
      if (outWater > 0) pumpedOut = true;
      if (inWater < 7 && pumpedOut) {
        sawLoweredBasin = true;
        expect(h.world.activeAquiferTiles.has(heavyIdx)).toBe(true);
        break;
      }
    }
    expect(getU8(h.world.buildings.columns.status, asBuildingId(1))).toBe(4);
    expect(pumpedOut).toBe(true);
    expect(sawLoweredBasin).toBe(true);

    // Part (d): Stop the pump, saturate again, verify auto-sleep, then drain into the lower dry cave z=0
    // and verify the sleeping aquifer re-wakes and refills back toward 7.
    h.world.buildings.columns.activeState[asBuildingId(1)] = 0;
    setWorldLiquid(h.world, 3, 2, 1, 7, LiquidKind.WATER);
    setWorldLiquid(h.world, 2, 2, 1, 7, LiquidKind.WATER);
    h.runTicks(2);
    expect(h.world.activeAquiferTiles.has(heavyIdx)).toBe(false);

    // Drain water from (3,2,1) manually and verify the sleeping aquifer re-wakes, refills to 7, and sleeps again.
    setWorldLiquid(h.world, 3, 2, 1, 3, LiquidKind.WATER);
    expect(h.world.activeAquiferTiles.has(heavyIdx)).toBe(true);
    h.runTicks(20);
    expect(getTileLiquid(h.world.grid, 3, 2, 1)).toBe(7);
    expect(h.world.activeAquiferTiles.has(heavyIdx)).toBe(false);

    // Open a real drain shaft at (3,2,1) into the dry lower cave z=0 via OPEN_SPACE (moving loose boulder down like CHANNEL).
    setWorldLiquid(h.world, 3, 2, 1, 0, LiquidKind.NONE);
    const drainTile = coordsToIndex(h.world.grid, 3, 2, 1);
    const belowTile = coordsToIndex(h.world.grid, 3, 2, 0);
    const looseItems = [...getItemsOnTile(h.world.placement, drainTile)];
    applyTileGeometryAndUpdateRegions(h.world, [
      {
        x: 3,
        y: 2,
        z: 1,
        shape: TileShape.OPEN_SPACE,
        materialId: requireMaterialId(raws, "GRANITE"),
      },
    ]);
    const belowRegion = getTileRegion(h.world.regions, belowTile);
    for (const itemId of looseItems) {
      mergeOrPlaceItemOnTile(h.world, itemId, belowTile, belowRegion, false);
    }
    wakeAdjacentAquifers(h.world, 3, 2, 1);
    h.runTicks(25);
    let lowerCaveWater = 0;
    for (let y = 1; y <= 3; y++) {
      for (let x = 1; x <= 5; x++) {
        lowerCaveWater += getTileLiquid(h.world.grid, x, y, 0);
      }
    }
    expect(lowerCaveWater).toBeGreaterThan(0);
    expect(getTileLiquidKind(h.world.grid, 3, 2, 0)).toBe(LiquidKind.WATER);
    expect(h.world.activeAquiferTiles.has(heavyIdx)).toBe(true);
  });

  test("smoothing a natural Light Aquifer SOLID_WALL seals it permanently from an adjacent walkable tile (and FLOOR smoothing still works)", () => {
    const raws = createStarterRawRegistry();
    const h = loadDiorama({
      raws,
      seed: 205,
      layers: [["#######", "#..####", "#.#####", "#..####", "#######"]],
    });

    const wallX = 3;
    const wallY = 2;
    const aqIdx = coordsToIndex(h.world.grid, wallX, wallY, 0);
    setTileAquifer(h.world.grid, wallX, wallY, 0, AquiferKind.LIGHT);

    h.dispatch({
      kind: "SpawnDebugEntity",
      entityKind: "DWARF",
      x: 1,
      y: 2,
      z: 0,
      laborMask: LABOR_BIT_MINING | LABOR_BIT_MASONRY,
    });
    h.dispatch({ kind: "SpawnDebugEntity", entityKind: "PICK", x: 1, y: 2, z: 0, count: 1 });
    h.dispatch({
      kind: "DesignateBox",
      x0: 2,
      y0: 2,
      z0: 0,
      x1: 2,
      y1: 2,
      z1: 0,
      designation: DesignationFlag.MINE,
    });

    let exposed = false;
    for (let i = 0; i < 40; i++) {
      h.runTicks(1);
      if (getTileShape(h.world.grid, 2, 2, 0) === TileShape.FLOOR) {
        exposed = true;
        break;
      }
    }
    expect(exposed).toBe(true);
    expect(h.world.activeAquiferTiles.has(aqIdx)).toBe(true);

    // Designate SMOOTH on the natural LIGHT aquifer SOLID_WALL at (3,2,0) and on FLOOR at (1,1,0).
    h.dispatch({
      kind: "DesignateBox",
      x0: wallX,
      y0: wallY,
      z0: 0,
      x1: wallX,
      y1: wallY,
      z1: 0,
      designation: DesignationFlag.SMOOTH,
    });
    h.dispatch({
      kind: "DesignateBox",
      x0: 1,
      y0: 1,
      z0: 0,
      x1: 1,
      y1: 1,
      z1: 0,
      designation: DesignationFlag.SMOOTH,
    });

    let wallSmoothed = false;
    let floorSmoothed = false;
    for (let i = 0; i < 60; i++) {
      h.runTicks(1);
      if ((getTileFlags(h.world.grid, wallX, wallY, 0) & TileFlag.SMOOTHED) !== 0) {
        wallSmoothed = true;
      }
      if ((getTileFlags(h.world.grid, 1, 1, 0) & TileFlag.SMOOTHED) !== 0) {
        floorSmoothed = true;
      }
      if (wallSmoothed && floorSmoothed) break;
    }
    expect(wallSmoothed).toBe(true);
    expect(floorSmoothed).toBe(true);
    expect(getTileShape(h.world.grid, wallX, wallY, 0)).toBe(TileShape.SOLID_WALL);
    expect(getTileAquifer(h.world.grid, wallX, wallY, 0)).toBe(AquiferKind.NONE);
    expect(h.world.activeAquiferTiles.has(aqIdx)).toBe(false);

    // Over 120 more ticks, no water ever seeps out of the smoothed wall.
    const wetBefore = getTileLiquid(h.world.grid, 2, 2, 0);
    for (let i = 0; i < 120; i++) {
      h.runTicks(1);
    }
    expect(getTileLiquid(h.world.grid, 2, 2, 0)).toBeLessThanOrEqual(wetBefore);
    expect(h.world.activeAquiferTiles.has(aqIdx)).toBe(false);
  });

  test("V6 save/reload preserves activeAquiferTiles hash parity and deterministic continued seepage", () => {
    const raws = createStarterRawRegistry();
    const h = loadDiorama({
      raws,
      seed: 206,
      layers: [["#######", "#..####", "#.#####", "#..####", "#######"]],
    });

    const aqIdx = coordsToIndex(h.world.grid, 3, 2, 0);
    setTileAquifer(h.world.grid, 3, 2, 0, AquiferKind.HEAVY);

    h.dispatch({
      kind: "SpawnDebugEntity",
      entityKind: "DWARF",
      x: 1,
      y: 2,
      z: 0,
      laborMask: LABOR_BIT_MINING,
    });
    h.dispatch({ kind: "SpawnDebugEntity", entityKind: "PICK", x: 1, y: 2, z: 0, count: 1 });
    h.dispatch({
      kind: "DesignateBox",
      x0: 2,
      y0: 2,
      z0: 0,
      x1: 2,
      y1: 2,
      z1: 0,
      designation: DesignationFlag.MINE,
    });

    // Wait until exposed and actively seeping (but not yet saturated to 7).
    for (let i = 0; i < 40; i++) {
      h.runTicks(1);
      if (h.world.activeAquiferTiles.has(aqIdx) && getTileLiquid(h.world.grid, 2, 2, 0) > 0) {
        break;
      }
    }
    expect(h.world.activeAquiferTiles.has(aqIdx)).toBe(true);
    expect(getTileLiquid(h.world.grid, 2, 2, 0)).toBeGreaterThan(0);

    const hashBefore = hashWorld(h.world);
    const saved = serializeWorld(h.world);
    const reloaded = deserializeWorld(saved, raws);
    expect(hashWorld(reloaded)).toBe(hashBefore);
    expect(reloaded.activeAquiferTiles.has(aqIdx)).toBe(true);

    // Step both worlds forward identically and verify deterministic parity.
    for (let i = 0; i < 30; i++) {
      stepWorld(h.world, []);
      auditWorldInvariants(h.world);
      stepWorld(reloaded, []);
      auditWorldInvariants(reloaded);
      expect(hashWorld(reloaded)).toBe(hashWorld(h.world));
    }
  });

  test("CHANNEL directly above LIGHT and HEAVY aquifer walls clears AquiferKind and activeAquiferTiles immediately", () => {
    const raws = createStarterRawRegistry();
    for (const aqKind of [AquiferKind.LIGHT, AquiferKind.HEAVY] as const) {
      const h = loadDiorama({
        raws,
        seed: 290 + aqKind,
        layers: [
          ["#####", "#####", "#####", "#####", "#####"],
          ["#####", "#####", "#####", "#####", "#####"],
          ["#####", "#...#", "#...#", "#...#", "#####"],
          ["#####", "#...#", "#...#", "#...#", "#####"],
        ],
      });
      const g = h.world.grid;
      // Set (2,2,1) below the floor at (2,2,2) to be a natural aquifer wall exposed laterally at (3,2,1).
      setTileAquifer(g, 2, 2, 1, aqKind);
      applyTileGeometryAndUpdateRegions(h.world, [
        {
          x: 3,
          y: 2,
          z: 1,
          shape: TileShape.FLOOR,
          materialId: requireMaterialId(raws, "GRANITE"),
          naturalFlag: true,
        },
      ]);
      wakeAdjacentAquifers(h.world, 3, 2, 1);
      const aqIdx = coordsToIndex(g, 2, 2, 1);
      expect(h.world.activeAquiferTiles.has(aqIdx)).toBe(true);

      const miner = spawnUnit(h.world, h.world.dwarfCreatureTypeId, 1, 2, 2, LABOR_BIT_MINING, {
        onlyAssignedLabors: true,
      });
      h.world.units.columns.skillMining[miner] = 20;
      stepWorld(h.world, [
        { kind: "SpawnDebugEntity", entityKind: "PICK", x: 1, y: 2, z: 2, count: 1 },
      ]);
      const channelCmd = {
        kind: "DesignateBox" as const,
        x0: 2,
        y0: 2,
        z0: 2,
        x1: 2,
        y1: 2,
        z1: 2,
        designation: DesignationFlag.CHANNEL,
      };

      let mined = false;
      for (let t = 0; t < 80; t++) {
        const evs = stepWorld(h.world, t === 0 ? [channelCmd] : []);
        auditWorldInvariants(h.world);
        if (evs.some((e) => e.kind === "TileMined" && e.x === 2 && e.y === 2 && e.z === 2)) {
          mined = true;
          expect(getTileShape(g, 2, 2, 1)).toBe(TileShape.RAMP_UP);
          expect(getTileAquifer(g, 2, 2, 1)).toBe(AquiferKind.NONE);
          expect(h.world.activeAquiferTiles.has(aqIdx)).toBe(false);
          break;
        }
      }
      expect(mined).toBe(true);
    }
  });
});
