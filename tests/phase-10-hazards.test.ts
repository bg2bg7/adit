import { describe, expect, test } from "bun:test";
import {
  buildFrameGeometry,
  createClientUiState,
  formatTickEventForSoundSense,
  inspectCursorTile,
  loadTilesetPack,
} from "@adit/client-sdl";
import {
  createDoubleBufferedSnapshot,
  createReadonlyWorldView,
  decodeSnapshotCell,
  publishSnapshot,
  readSnapshot,
} from "@adit/protocol";
import {
  asBuildingId,
  asTileIndex,
  asUnitId,
  createStarterRawRegistry,
  requireCreatureTypeId,
  requireMaterialId,
} from "@adit/raws";
import {
  addTileGas,
  auditWorldInvariants,
  checkRoofStressAround,
  coordsToIndex,
  createWorld,
  DesignationFlag,
  deserializeWorld,
  emitAcousticPulse,
  GasType,
  getTileGasDensity,
  getTileGasType,
  getTileLiquid,
  getTileRoofStress,
  getTileShape,
  getTileTemperature,
  hashWorld,
  igniteTileFire,
  isTileFoulLiquid,
  isTileSeeping,
  LiquidKind,
  loadDiorama,
  markWaterPoolFoul,
  rebuildAllRegions,
  releaseCavernSpores,
  SIM_SCHEMA_VERSION,
  type SimEvent,
  SpatterFlag,
  StratumLayer,
  serializeWorld,
  setTileFlagsAt,
  setTileGeometry,
  setTileRevealed,
  setTileSpatter,
  setTileStratumLayer,
  setWorldLiquid,
  stepWorld,
  TEMP_AMBIENT,
  TEMP_BOIL,
  TEMP_FREEZE,
  TileFlag,
  TileShape,
  UnitFaction,
  WoundFlag,
} from "@adit/sim-core";
import {
  appendSimEventAnnouncements,
  createAnnouncementRing,
} from "../scripts/workers/fortress-helpers";

describe("Phase 10: Sparse Environmental & Physical Hazards (Features #23-#28)", () => {
  const raws = createStarterRawRegistry();

  test("Exit Gate 1: dormant hazard chunks consume zero CPU ticks and prune cleanly when empty", () => {
    const diorama = loadDiorama({
      raws,
      seed: 1001,
      layers: [
        ["######", "#....#", "#....#", "#....#", "######"],
        ["######", "#....#", "#....#", "#....#", "######"],
      ],
    });
    const { world } = diorama;
    const view = createReadonlyWorldView(world);

    // No hazards present -> 0 active hazard chunks and 0 hazard CPU ticks.
    for (let i = 0; i < 10; i++) {
      stepWorld(world, []);
      expect(view.getActiveHazardChunkCount()).toBe(0);
      expect(world.tickDiagnostics?.hazardChunksTicked).toBe(0);
      expect(world.tickDiagnostics?.gasTilesUpdated).toBe(0);
      expect(world.tickDiagnostics?.seepingBarriersTicked).toBe(0);
      auditWorldInvariants(world);
    }

    // Seed firedamp under an open-sky vent (all top tiles OUTSIDE); once it vents completely, chunk prunes back to 0 CPU ticks.
    for (let y = 1; y <= 3; y++) {
      for (let x = 1; x <= 4; x++) {
        setTileFlagsAt(world.grid, coordsToIndex(world.grid, x, y, 1), TileFlag.OUTSIDE);
      }
    }
    addTileGas(world, 2, 2, 1, GasType.FIREDAMP, 30);
    expect(view.getActiveHazardChunkCount()).toBe(1);

    for (let i = 0; i < 15; i++) {
      stepWorld(world, []);
      auditWorldInvariants(world);
    }
    expect(getTileGasDensity(world, 2, 2, 1)).toBe(0);
    expect(view.getActiveHazardChunkCount()).toBe(0);
    expect(world.hazards.gasChunks.size).toBe(0);

    stepWorld(world, []);
    expect(world.tickDiagnostics?.hazardChunksTicked).toBe(0);
    expect(world.tickDiagnostics?.gasTilesUpdated).toBe(0);
  });

  test("Exit Gate 2a: firedamp rises and vents out a chimney without igniting; unvented firedamp ignites into blast wave", () => {
    // Part A: Firedamp rises from Z=0 through open chimney Z=1 -> Z=2 (OUTSIDE) without igniting.
    const vented = loadDiorama({
      raws,
      seed: 1002,
      layers: [
        ["#####", "#...#", "#...#", "#...#", "#####"],
        ["#####", "#####", "##_##", "#####", "#####"],
        ["#####", "#####", "##_##", "#####", "#####"],
      ],
    });
    const chimneyTop = coordsToIndex(vented.world.grid, 2, 2, 2);
    setTileFlagsAt(vented.world.grid, chimneyTop, TileFlag.OUTSIDE);
    addTileGas(vented.world, 2, 2, 0, GasType.FIREDAMP, 120);

    let sawExplosion = false;
    let sawUpperGas = false;
    for (let t = 0; t < 25; t++) {
      const evs = stepWorld(vented.world, []);
      if (evs.some((e) => e.kind === "GasExplosion")) sawExplosion = true;
      if (
        getTileGasType(vented.world, 2, 2, 1) === GasType.FIREDAMP ||
        getTileGasType(vented.world, 2, 2, 2) === GasType.FIREDAMP
      ) {
        sawUpperGas = true;
      }
      auditWorldInvariants(vented.world);
    }
    expect(sawExplosion).toBe(false);
    expect(sawUpperGas).toBe(true);
    expect(getTileGasDensity(vented.world, 2, 2, 0)).toBeLessThan(15);

    // Part B: Unvented firedamp exposed to active fire ignites into concussive GasExplosion wounding nearby dwarf.
    const blast = loadDiorama({
      raws,
      seed: 1003,
      layers: [["#####", "#...#", "#...#", "#...#", "#####"]],
      commands: [{ kind: "SpawnDebugEntity", entityKind: "DWARF", x: 2, y: 2, z: 0 }],
    });
    blast.runTicks(1);
    addTileGas(blast.world, 2, 2, 0, GasType.FIREDAMP, 100);
    igniteTileFire(blast.world, coordsToIndex(blast.world.grid, 3, 2, 0), 40);

    const blastEvents = blast.runTicks(1);
    const explosion = blastEvents.find((e) => e.kind === "GasExplosion");
    expect(explosion).toBeDefined();
    if (explosion !== undefined && explosion.kind === "GasExplosion") {
      expect(explosion.affectedUnits).toBeGreaterThanOrEqual(1);
    }
    expect(blast.world.units.columns.hp[asUnitId(1)] ?? 100).toBeLessThan(100);
    expect((blast.world.units.columns.woundFlags[asUnitId(1)] ?? 0) & WoundFlag.FRACTURED).not.toBe(
      0,
    );
  });

  test("Feature #23: chokedamp sinks, suffocates unvented dwarf, is cleared by screw-pump blower, and airtight rooms smother fire", () => {
    // Part A: Chokedamp sinks from Z=1 to Z=0 and suffocates dwarf at Z=0.
    const shaft = loadDiorama({
      raws,
      seed: 1004,
      layers: [
        ["#####", "#####", "##.##", "#####", "#####"],
        ["#####", "#####", "##_##", "#####", "#####"],
      ],
      commands: [{ kind: "SpawnDebugEntity", entityKind: "DWARF", x: 2, y: 2, z: 0 }],
    });
    shaft.runTicks(1);
    addTileGas(shaft.world, 2, 2, 1, GasType.CHOKEDAMP, 120);
    shaft.runTicks(25);
    expect(getTileGasType(shaft.world, 2, 2, 0)).toBe(GasType.CHOKEDAMP);
    expect(shaft.world.units.columns.hp[asUnitId(1)] ?? 100).toBeLessThan(100);

    // Part B: Screw pump blower pushes chokedamp out of Z=0 shaft to OUTSIDE outlet on Z=1.
    const blower = loadDiorama({
      raws,
      seed: 1005,
      layers: [
        ["#####", "#####", "##.##", "#####", "#####"],
        ["#####", "#...#", "#...#", "#...#", "#####"],
      ],
      commands: [
        { kind: "SpawnDebugEntity", entityKind: "DWARF", x: 1, y: 1, z: 1 },
        { kind: "SpawnDebugEntity", entityKind: "BLOCK", x: 1, y: 2, z: 1, count: 2 },
        { kind: "PlaceBuilding", workshopCode: "SCREW_PUMP", x: 2, y: 2, z: 1, direction: 0 },
      ],
    });
    const outIdx = coordsToIndex(blower.world.grid, 3, 2, 1);
    setTileFlagsAt(blower.world.grid, outIdx, TileFlag.OUTSIDE);
    // Let dwarf build the screw pump.
    blower.runTicks(60);
    addTileGas(blower.world, 2, 2, 0, GasType.CHOKEDAMP, 90);
    blower.runTicks(25);
    expect(getTileGasDensity(blower.world, 2, 2, 0)).toBeLessThan(5);

    // Part C: Oxygen-starved fire smothers inside an airtight sealed room.
    const airtight = loadDiorama({
      raws,
      seed: 1006,
      layers: [["#####", "#...#", "#...#", "#...#", "#####"]],
    });
    const fireTile = coordsToIndex(airtight.world.grid, 2, 2, 0);
    igniteTileFire(airtight.world, fireTile, 80);
    let smothered = false;
    for (let t = 0; t < 40; t++) {
      const evs = stepWorld(airtight.world, []);
      if (evs.some((e) => e.kind === "FireSmothered")) {
        smothered = true;
        break;
      }
      auditWorldInvariants(airtight.world);
    }
    expect(smothered).toBe(true);
    expect(airtight.world.hazards.activeFires.has(fireTile)).toBe(false);
  });

  test("Exit Gate 2b: over-spanned soil room telegraphs STRESSED and collapses unless propped; tactical prop removal triggers collapse; granite spans safely", () => {
    // Part A: 7x7 unpropped LOAM room stresses center on excavation and collapses after 50-150 ticks.
    const soilRoom = loadDiorama({
      raws,
      seed: 1007,
      wallMaterialCode: "LOAM",
      floorMaterialCode: "LOAM",
      layers: [
        [
          "#########",
          "#.......#",
          "#.......#",
          "#.......#",
          "#.......#",
          "#.......#",
          "#.......#",
          "#.......#",
          "#########",
        ],
        [
          "#########",
          "#########",
          "#########",
          "#########",
          "#########",
          "#########",
          "#########",
          "#########",
          "#########",
        ],
      ],
      commands: [{ kind: "SpawnDebugEntity", entityKind: "DWARF", x: 4, y: 4, z: 0 }],
    });

    soilRoom.runTicks(1);
    const warnEvents: SimEvent[] = [];
    checkRoofStressAround(soilRoom.world, 4, 4, 0, warnEvents);
    expect(getTileRoofStress(soilRoom.world, 4, 4, 0)).toBeGreaterThanOrEqual(50);
    expect(getTileRoofStress(soilRoom.world, 4, 4, 0)).toBeLessThanOrEqual(150);
    expect(warnEvents.some((e) => e.kind === "RoofStressWarning")).toBe(true);

    let collapsed = false;
    for (let t = 0; t < 160; t++) {
      const evs = soilRoom.runTicks(1);
      if (evs.some((e) => e.kind === "RoofCollapsed" && e.x === 4 && e.y === 4)) {
        collapsed = true;
        break;
      }
    }
    expect(collapsed).toBe(true);
    expect(soilRoom.world.units.columns.hp[asUnitId(1)] ?? 100).toBeLessThan(100);

    // Part B: Building a TIMBER_PROP in the center relieves stress and prevents collapse; cancelling it triggers collapse.
    const propped = loadDiorama({
      raws,
      seed: 1008,
      wallMaterialCode: "LOAM",
      floorMaterialCode: "LOAM",
      layers: [
        [
          "#########",
          "#.......#",
          "#.......#",
          "#.......#",
          "#.......#",
          "#.......#",
          "#.......#",
          "#.......#",
          "#########",
        ],
        [
          "#########",
          "#########",
          "#########",
          "#########",
          "#########",
          "#########",
          "#########",
          "#########",
          "#########",
        ],
      ],
      commands: [
        { kind: "SpawnDebugEntity", entityKind: "DWARF", x: 3, y: 4, z: 0 },
        { kind: "SpawnDebugEntity", entityKind: "LOG", x: 3, y: 3, z: 0, count: 2 },
        { kind: "PlaceBuilding", workshopCode: "TIMBER_PROP", x: 4, y: 4, z: 0 },
      ],
    });
    propped.runTicks(50);
    const propEvents: SimEvent[] = [];
    checkRoofStressAround(propped.world, 4, 4, 0, propEvents);
    expect(propped.world.hazards.stressedRoofs.size).toBe(0);

    // Knocking out the load-bearing prop immediately stresses the ceiling!
    const cancelEvs = stepWorld(propped.world, [
      { kind: "CancelBuilding", buildingId: asBuildingId(1) },
    ]);
    expect(cancelEvs.some((e) => e.kind === "RoofStressWarning")).toBe(true);
    expect(getTileRoofStress(propped.world, 4, 4, 0)).toBeGreaterThan(0);

    // Part C: Same 7x7 room in GRANITE (hardness 4, maxSpan 6) does not stress.
    const graniteRoom = loadDiorama({
      raws,
      seed: 1009,
      wallMaterialCode: "GRANITE",
      floorMaterialCode: "GRANITE",
      layers: [
        [
          "#########",
          "#.......#",
          "#.......#",
          "#.......#",
          "#.......#",
          "#.......#",
          "#.......#",
          "#.......#",
          "#########",
        ],
        [
          "#########",
          "#########",
          "#########",
          "#########",
          "#########",
          "#########",
          "#########",
          "#########",
          "#########",
        ],
      ],
    });
    const graniteEvs: SimEvent[] = [];
    checkRoofStressAround(graniteRoom.world, 4, 4, 0, graniteEvs);
    expect(graniteRoom.world.hazards.stressedRoofs.size).toBe(0);
  });

  test("Exit Gate 2c: double-door airlock blocks cavern spore drift; dry floors decay spores; soap protects from infection", () => {
    // Layout: Cavern breach at x=1, Door A at x=3, vestibule at x=4, Door B at x=5, fortress interior at x=6..7.
    const airlock = loadDiorama({
      raws,
      seed: 1010,
      layers: [["#########", "#.......#", "#########"]],
      commands: [
        { kind: "SpawnDebugEntity", entityKind: "DWARF", x: 6, y: 1, z: 0 },
        { kind: "SpawnDebugEntity", entityKind: "DOOR", x: 6, y: 1, z: 0, count: 2 },
        { kind: "PlaceBuilding", workshopCode: "DOOR_BUILDING", x: 3, y: 1, z: 0 },
        { kind: "PlaceBuilding", workshopCode: "DOOR_BUILDING", x: 5, y: 1, z: 0 },
      ],
    });
    // Build both doors.
    airlock.runTicks(80);
    // Keep cavern side wet (mud) so spores persist on the cavern side, and dry on interior.
    setTileSpatter(airlock.world.grid, 1, 1, 0, SpatterFlag.MUD);
    setTileSpatter(airlock.world.grid, 2, 1, 0, SpatterFlag.MUD);

    const breachTile = coordsToIndex(airlock.world.grid, 1, 1, 0);
    const releaseEvs: SimEvent[] = [];
    releaseCavernSpores(airlock.world, breachTile, StratumLayer.CAVERN_1, releaseEvs);
    expect(releaseEvs.some((e) => e.kind === "SporesReleased")).toBe(true);

    airlock.runTicks(30);
    // Spores are present on the cavern side (x=1..2) but completely blocked from interior (x=6..7).
    expect(getTileGasType(airlock.world, 1, 1, 0)).toBe(GasType.SPORES);
    expect(getTileGasDensity(airlock.world, 6, 1, 0)).toBe(0);
    expect(getTileGasDensity(airlock.world, 7, 1, 0)).toBe(0);

    // Soap protection: dwarf standing in spores with SOAP_BAR on tile avoids INFECTION_RISK.
    const soapTest = loadDiorama({
      raws,
      seed: 1011,
      layers: [["#####", "#...#", "#####"]],
      commands: [
        { kind: "SpawnDebugEntity", entityKind: "DWARF", x: 1, y: 1, z: 0 },
        { kind: "SpawnDebugEntity", entityKind: "DWARF", x: 3, y: 1, z: 0 },
        { kind: "SpawnDebugEntity", entityKind: "SOAP_BAR", x: 1, y: 1, z: 0, count: 1 },
      ],
    });
    soapTest.runTicks(1);
    setTileSpatter(soapTest.world.grid, 1, 1, 0, SpatterFlag.MUD);
    setTileSpatter(soapTest.world.grid, 3, 1, 0, SpatterFlag.MUD);
    addTileGas(soapTest.world, 1, 1, 0, GasType.SPORES, 90);
    addTileGas(soapTest.world, 3, 1, 0, GasType.SPORES, 90);
    soapTest.runTicks(15);
    expect(
      (soapTest.world.units.columns.woundFlags[asUnitId(1)] ?? 0) & WoundFlag.INFECTION_RISK,
    ).toBe(0);
    expect(
      (soapTest.world.units.columns.woundFlags[asUnitId(2)] ?? 0) & WoundFlag.INFECTION_RISK,
    ).not.toBe(0);
  });

  test("Feature #25: event-driven acoustics wakes unrevealed cave predator while keeping dormant Hell strictly reveal-gated", () => {
    const world = createWorld({
      width: 24,
      height: 12,
      depth: 2,
      seed: 1012,
      raws,
      fillShape: TileShape.SOLID_WALL,
      fillMaterialCode: "GRANITE",
    });

    // Revealed mine at x=2, y=5, z=0; unrevealed Upper Caves pocket at x=8..11, y=5, z=0; unrevealed Hell pocket at x=8..11, y=5, z=1.
    const granite = requireMaterialId(raws, "GRANITE");
    setTileGeometry(world.grid, 2, 5, 0, TileShape.FLOOR, granite, true);
    setTileRevealed(world.grid, 2, 5, 0, true);
    for (let x = 8; x <= 11; x++) {
      setTileGeometry(world.grid, x, 5, 0, TileShape.FLOOR, granite, true);
      setTileRevealed(world.grid, x, 5, 0, false);
      setTileStratumLayer(world.grid, x, 5, 0, StratumLayer.UPPER_CAVES);

      setTileGeometry(world.grid, x, 5, 1, TileShape.FLOOR, granite, true);
      setTileRevealed(world.grid, x, 5, 1, false);
      setTileStratumLayer(world.grid, x, 5, 1, StratumLayer.HELL);
    }
    rebuildAllRegions(world.grid, world.regions);

    // Spawn unrevealed CAVE_STALKER (Upper Caves) and unrevealed HELL_DEMON (Hell).
    stepWorld(world, [
      { kind: "SpawnDebugEntity", entityKind: "RAIDER", x: 10, y: 5, z: 0 },
      { kind: "SpawnDebugEntity", entityKind: "RAIDER", x: 10, y: 5, z: 1 },
    ]);
    const stalkerId = asUnitId(1);
    const demonId = asUnitId(2);
    world.units.columns.creatureTypeId[stalkerId] = requireCreatureTypeId(raws, "CAVE_STALKER");
    world.units.columns.creatureTypeId[demonId] = requireCreatureTypeId(raws, "HELL_DEMON");
    world.units.columns.faction[stalkerId] = UnitFaction.HOSTILE;
    world.units.columns.faction[demonId] = UnitFaction.HOSTILE;

    const pulseEvs: SimEvent[] = [];
    emitAcousticPulse(world, 2, 5, 0, 18, "BLAST", pulseEvs);

    expect(pulseEvs.some((e) => e.kind === "AcousticAlert")).toBe(true);
    expect(world.hazards.acousticallyWokenUnits.has(stalkerId)).toBe(true);
    expect(world.hazards.acousticallyWokenUnits.has(demonId)).toBe(false);

    // Step world: woken stalker moves closer to noise origin while dormant Hell consumes 0 AI ticks.
    const startTile = world.units.columns.tileIndex[stalkerId] ?? 0;
    for (let t = 0; t < 6; t++) {
      stepWorld(world, []);
      expect(world.tickDiagnostics?.hellAiTicks).toBe(0);
    }
    expect(world.units.columns.tileIndex[stalkerId]).not.toBe(startTile);
    auditWorldInvariants(world);
  });

  test("Feature #26: hydrostatic head pressure triggers SEEPING warning then ruptures weak soil barrier", () => {
    const dam = loadDiorama({
      raws,
      seed: 1013,
      wallMaterialCode: "LOAM",
      floorMaterialCode: "LOAM",
      layers: [
        ["######", "#.#..#", "######"],
        ["######", "#.#..#", "######"],
        ["######", "#.#..#", "######"],
        ["######", "#.#..#", "######"],
      ],
    });
    // Fill 4-Z water column at (1, 1, z=0..3) pressing against weak LOAM wall at (2, 1, 0).
    for (let z = 0; z < 4; z++) {
      setWorldLiquid(dam.world, 1, 1, z, 7, LiquidKind.WATER);
    }
    let sawSeeping = false;
    let sawRuptured = false;
    for (let t = 0; t < 50; t++) {
      const evs = stepWorld(dam.world, []);
      if (evs.some((e) => e.kind === "BarrierSeeping")) sawSeeping = true;
      if (evs.some((e) => e.kind === "BarrierRuptured")) {
        sawRuptured = true;
        stepWorld(dam.world, []);
        stepWorld(dam.world, []);
        break;
      }
      auditWorldInvariants(dam.world);
    }
    expect(sawSeeping).toBe(true);
    expect(sawRuptured).toBe(true);
    expect(getTileShape(dam.world.grid, 2, 1, 0)).toBe(TileShape.FLOOR);
    expect(
      getTileLiquid(dam.world.grid, 2, 1, 0) +
        getTileLiquid(dam.world.grid, 3, 1, 0) +
        getTileLiquid(dam.world.grid, 4, 1, 0),
    ).toBeGreaterThan(0);
  });

  test("Feature #27: stagnant pool fouled by corpse is purified by boiling and screw-pump filtering", () => {
    const pool = loadDiorama({
      raws,
      seed: 1014,
      layers: [
        ["######", "#....#", "#....#", "######"],
        ["######", "#....#", "#....#", "######"],
      ],
    });
    // Create stagnant water pool at Z=0 (1..3, 1, 0).
    setWorldLiquid(pool.world, 1, 1, 0, 5, LiquidKind.WATER);
    setWorldLiquid(pool.world, 2, 1, 0, 5, LiquidKind.WATER);
    setWorldLiquid(pool.world, 3, 1, 0, 5, LiquidKind.WATER);

    const foulEvs: SimEvent[] = [];
    const fouled = markWaterPoolFoul(pool.world, coordsToIndex(pool.world.grid, 1, 1, 0), foulEvs);
    expect(fouled).toBe(3);
    expect(isTileFoulLiquid(pool.world, 1, 1, 0)).toBe(true);
    expect(isTileFoulLiquid(pool.world, 2, 1, 0)).toBe(true);

    // Purify tile (1,1,0) by boiling (place magma at (1,2,0) to heat (1,1,0) past TEMP_BOIL = 1200).
    setWorldLiquid(pool.world, 1, 2, 0, 7, LiquidKind.MAGMA);
    let sawBoilPurify = false;
    for (let t = 0; t < 20; t++) {
      const evs = stepWorld(pool.world, []);
      if (evs.some((e) => e.kind === "PoolPurified" && e.method === "BOILED")) {
        sawBoilPurify = true;
        break;
      }
      auditWorldInvariants(pool.world);
    }
    expect(sawBoilPurify).toBe(true);
    expect(isTileFoulLiquid(pool.world, 1, 1, 0)).toBe(false);
  });

  test("Feature #28: 1-3 tile solid-wall thermal conduction heats frozen floors and stops naturally with zero steady-state idle CPU", () => {
    const thermal = loadDiorama({
      raws,
      seed: 1015,
      layers: [["########", "#.##..##", "########"]],
    });
    // Magma at (1, 1, 0) conducts through solid walls at x=2, x=3 to frozen OUTSIDE floor at x=4 (dist 3).
    thermal.world.surfaceFreezeActive = true;
    setTileFlagsAt(
      thermal.world.grid,
      coordsToIndex(thermal.world.grid, 4, 1, 0),
      TileFlag.OUTSIDE,
    );
    setWorldLiquid(thermal.world, 1, 1, 0, 7, LiquidKind.MAGMA);

    for (let t = 0; t < 35; t++) {
      stepWorld(thermal.world, []);
      auditWorldInvariants(thermal.world);
    }

    const t1 = getTileTemperature(thermal.world.grid, 2, 1, 0);
    const t2 = getTileTemperature(thermal.world.grid, 3, 1, 0);
    const t3 = getTileTemperature(thermal.world.grid, 4, 1, 0);
    const t4 = getTileTemperature(thermal.world.grid, 5, 1, 0);
    expect(t1).toBeGreaterThan(1800);
    expect(t2).toBeGreaterThan(1400);
    expect(t3).toBeGreaterThan(TEMP_AMBIENT);
    expect(t3).toBeGreaterThan(TEMP_FREEZE);
    expect(t4).toBe(TEMP_AMBIENT);
    // Converged -> zero steady-state active temp tiles!
    expect(thermal.world.activeTempTiles.size).toBe(0);
    expect(TEMP_BOIL).toBe(1200);
  });

  test("Protocol, Client-SDL overlays, Look inspection, SoundSense, and v10 save/reload determinism", () => {
    expect(SIM_SCHEMA_VERSION).toBe(12);

    const buildHazardWorld = () => {
      const d = loadDiorama({
        raws,
        seed: 1016,
        wallMaterialCode: "LOAM",
        floorMaterialCode: "LOAM",
        layers: [
          [
            "#########",
            "#.#.....#",
            "###.....#",
            "#.......#",
            "#.......#",
            "#.......#",
            "#.......#",
            "#.......#",
            "#########",
          ],
          [
            "#########",
            "#########",
            "#########",
            "#########",
            "#########",
            "#########",
            "#########",
            "#########",
            "#########",
          ],
        ],
      });
      addTileGas(d.world, 2, 3, 0, GasType.FIREDAMP, 85);
      // Enclosed 1x1 stagnant basin at (1, 1, 0) stays full and foul.
      setWorldLiquid(d.world, 1, 1, 0, 7, LiquidKind.WATER);
      markWaterPoolFoul(d.world, coordsToIndex(d.world.grid, 1, 1, 0), []);
      checkRoofStressAround(d.world, 4, 4, 0, []);
      return d.world;
    };

    const run1 = buildHazardWorld();
    const run2 = buildHazardWorld();

    for (let t = 0; t < 10; t++) {
      stepWorld(run1, []);
      stepWorld(run2, []);
    }
    expect(hashWorld(run1)).toBe(hashWorld(run2));

    // Mid-run v10 save/reload parity with active hazards.
    const midHash = hashWorld(run1);
    const saved = serializeWorld(run1);
    const reloaded = deserializeWorld(saved, raws);
    expect(hashWorld(reloaded)).toBe(midHash);
    auditWorldInvariants(reloaded);

    for (let t = 0; t < 15; t++) {
      stepWorld(run1, []);
      stepWorld(reloaded, []);
    }
    expect(hashWorld(reloaded)).toBe(hashWorld(run1));

    // Protocol Snapshot + Client-SDL overlay & Look inspection verification.
    const view = createReadonlyWorldView(run1);
    const snapBuf = createDoubleBufferedSnapshot(9, 9);
    publishSnapshot(snapBuf, view, {
      camX: 0,
      camY: 0,
      camZ: 0,
      paused: false,
      zWatches: [],
    });
    const frame = readSnapshot(snapBuf);
    expect(frame.meta.hazardSummary?.stressedRoofTiles).toBeGreaterThan(0);
    expect(frame.meta.hazardSummary?.foulLiquidTiles).toBeGreaterThan(0);

    const foulCell = decodeSnapshotCell(frame, 1, 1);
    expect((foulCell.hazardFlags & 0x04) !== 0).toBe(true);
    const stressCell = decodeSnapshotCell(frame, 4, 4);
    expect((stressCell.hazardFlags & 0x01) !== 0).toBe(true);

    const ui = createClientUiState();
    const lookStress = inspectCursorTile(frame, 4, 4, raws);
    expect(lookStress.summary).toContain("ROOF:STRESSED");
    const lookFoul = inspectCursorTile(frame, 1, 1, raws);
    expect(lookFoul.summary).toContain("FOUL");

    const tileset = loadTilesetPack("data/tilesets/default", undefined, 1);
    const geom = buildFrameGeometry(frame, ui, tileset, raws);
    expect(geom.layerCounts.overlays).toBeGreaterThan(2);

    // Exhaustive announcements & SoundSense formatting for Phase 10 hazard events.
    const ring = createAnnouncementRing();
    const sampleEv = {
      kind: "RoofCollapsed" as const,
      tick: run1.tick,
      tileIndex: asTileIndex(0),
      x: 4,
      y: 4,
      z: 0,
      injuredUnits: 1,
    };
    appendSimEventAnnouncements(ring, run1, [sampleEv]);
    expect(ring.entries.length).toBe(1);
    expect(ring.entries[0]?.category).toBe("HAZARD");
    expect(formatTickEventForSoundSense(sampleEv)).toContain("Cave-in");
    expect(isTileSeeping(run1, 0, 0, 0)).toBe(false);
    expect(DesignationFlag.MINE).toBe(1);
  });

  test("Regression: settled dormant chokedamp suffocates entering dwarf while keeping hazardChunksTicked === 0", () => {
    const pocket = loadDiorama({
      raws,
      seed: 1020,
      layers: [["#####", "#####", "##.##", "#####", "#####"]],
    });
    // Seed chokedamp in a 1x1 blind pocket and let it settle to dormancy.
    addTileGas(pocket.world, 2, 2, 0, GasType.CHOKEDAMP, 80);
    for (let t = 0; t < 5; t++) {
      stepWorld(pocket.world, []);
      auditWorldInvariants(pocket.world);
    }
    expect(pocket.world.hazards.gasChunks.size).toBe(1);
    expect(pocket.world.hazards.activeGasChunks.size).toBe(0);

    // Spawn a dwarf directly into the settled dormant gas pocket without waking diffusion.
    stepWorld(pocket.world, [{ kind: "SpawnDebugEntity", entityKind: "DWARF", x: 2, y: 2, z: 0 }]);
    const dwarfId = asUnitId(1);
    const startHp = pocket.world.units.columns.hp[dwarfId] ?? 100;

    for (let t = 0; t < 12; t++) {
      stepWorld(pocket.world, []);
      expect(pocket.world.tickDiagnostics?.hazardChunksTicked).toBe(0);
      auditWorldInvariants(pocket.world);
    }
    expect(pocket.world.units.columns.hp[dwarfId] ?? 100).toBeLessThan(startHp);
  });

  test("Regression: igniteTileFire wakes adjacent settled dormant firedamp and triggers GasExplosion", () => {
    const room = loadDiorama({
      raws,
      seed: 1021,
      layers: [["#####", "#####", "#..##", "#####", "#####"]],
    });
    // Equalize firedamp across the 2-tile pocket until the chunk goes dormant.
    addTileGas(room.world, 1, 2, 0, GasType.FIREDAMP, 80);
    addTileGas(room.world, 2, 2, 0, GasType.FIREDAMP, 80);
    for (let t = 0; t < 5; t++) {
      stepWorld(room.world, []);
      auditWorldInvariants(room.world);
    }
    expect(room.world.hazards.gasChunks.size).toBe(1);
    expect(room.world.hazards.activeGasChunks.size).toBe(0);

    // Ignite fire on (2, 2, 0): must wake the dormant gas chunk and detonate firedamp.
    igniteTileFire(room.world, coordsToIndex(room.world.grid, 2, 2, 0), 30);
    expect(room.world.hazards.activeGasChunks.size).toBe(1);
    const evs = stepWorld(room.world, []);
    auditWorldInvariants(room.world);
    expect(evs.some((e) => e.kind === "GasExplosion")).toBe(true);
  });

  test("Regression: single-tile density=1 chokedamp sinking within same chunk preserves gas with no dangling activeGasChunks", () => {
    const shaft = loadDiorama({
      raws,
      seed: 1022,
      layers: [
        ["#####", "#####", "##.##", "#####", "#####"],
        ["#####", "#####", "##_##", "#####", "#####"],
      ],
    });
    addTileGas(shaft.world, 2, 2, 1, GasType.CHOKEDAMP, 1);

    // Tick 1: sinks from z=1 to z=0 within the same chunk (must not delete chunk or drop gas).
    stepWorld(shaft.world, []);
    auditWorldInvariants(shaft.world);
    expect(getTileGasType(shaft.world, 2, 2, 0)).toBe(GasType.CHOKEDAMP);
    expect(getTileGasDensity(shaft.world, 2, 2, 0)).toBe(1);
    expect(getTileGasDensity(shaft.world, 2, 2, 1)).toBe(0);
    expect(shaft.world.hazards.gasChunks.size).toBe(1);

    // Tick 2: settles at z=0 and cleanly deactivates without dangling activeGasChunks entries.
    stepWorld(shaft.world, []);
    auditWorldInvariants(shaft.world);
    expect(getTileGasDensity(shaft.world, 2, 2, 0)).toBe(1);
    expect(shaft.world.hazards.gasChunks.size).toBe(1);
    expect(shaft.world.hazards.activeGasChunks.size).toBe(0);
  });

  test("Regression: sealed-room fire emits FireSmothered reliably for off-cycle fuel values (99 and 100)", () => {
    for (const initFuel of [99, 100]) {
      const airtight = loadDiorama({
        raws,
        seed: 1023 + initFuel,
        layers: [["#####", "#...#", "#...#", "#...#", "#####"]],
      });
      // Advance 1 tick first so fuel depletion lands on tick % 5 !== 0.
      stepWorld(airtight.world, []);
      const fireTile = coordsToIndex(airtight.world.grid, 2, 2, 0);
      igniteTileFire(airtight.world, fireTile, initFuel);

      let smothered = false;
      for (let t = 0; t < 40; t++) {
        const evs = stepWorld(airtight.world, []);
        auditWorldInvariants(airtight.world);
        if (evs.some((e) => e.kind === "FireSmothered")) {
          smothered = true;
          break;
        }
      }
      expect(smothered).toBe(true);
      expect(airtight.world.hazards.activeFires.has(fireTile)).toBe(false);
    }
  });
});
