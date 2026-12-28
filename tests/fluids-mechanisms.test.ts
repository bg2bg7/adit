import { describe, expect, test } from "bun:test";
import { resolve } from "node:path";
import { buildFrameGeometry, createClientUiState, createTilesetManager } from "@adit/client-sdl";
import {
  createDoubleBufferedSnapshot,
  createReadonlyWorldView,
  decodeSnapshotCell,
  publishSnapshot,
  readSnapshot,
} from "@adit/protocol";
import {
  asBuildingId,
  createStarterRawRegistry,
  LABOR_BIT_CONSTRUCTION,
  LABOR_BIT_MECHANICS,
  requireMaterialId,
} from "@adit/raws";
import {
  coordsToIndex,
  getEffectiveItemTemperature,
  getItemsOnTile,
  getTileFlags,
  getTileLiquid,
  getTileLiquidKind,
  getTileMaterial,
  getTileShape,
  getTileTemperature,
  getU8,
  LiquidKind,
  loadDiorama,
  MECHANICAL_DELAY_TICKS,
  PlateMode,
  setTileFlagsAt,
  setTileLiquid,
  TEMP_AMBIENT,
  TEMP_FREEZE,
  TEMP_IGNITE,
  TileFlag,
  TileShape,
} from "@adit/sim-core";

const ASSETS_DIR = resolve(import.meta.dir, "..", "data", "assets");

describe("Phase 3 Gate 1: sparse fluids, temperature, pumps, levers & plates", () => {
  test("water equalizes horizontally, depth-1 water evaporates, magma moves slower, and ActiveChunkSet sleeps", () => {
    const raws = createStarterRawRegistry();

    // Sealed water trough: total depth = 7 + 7 = 14 across 4 tiles -> equalizes to >= 3, settles & sleeps.
    const waterH = loadDiorama({
      raws,
      layers: [["######", "#....#", "######"]],
    });
    waterH.dispatch({
      kind: "SpawnLiquid",
      x: 1,
      y: 1,
      z: 0,
      depth: 7,
      liquidKind: LiquidKind.WATER,
    });
    waterH.dispatch({
      kind: "SpawnLiquid",
      x: 2,
      y: 1,
      z: 0,
      depth: 7,
      liquidKind: LiquidKind.WATER,
    });
    waterH.runTicks(40);
    const waterDepths = [1, 2, 3, 4].map((x) => getTileLiquid(waterH.world.grid, x, 1, 0));
    expect(waterDepths.reduce((a, b) => a + b, 0)).toBe(14);
    for (let i = 0; i < waterDepths.length - 1; i++) {
      expect(Math.abs((waterDepths[i] ?? 0) - (waterDepths[i + 1] ?? 0))).toBeLessThanOrEqual(1);
    }
    expect(waterH.world.activeFluidChunks.size).toBe(0);

    // Wide basin with depth-1 water evaporates completely and sleeps.
    const evapH = loadDiorama({
      raws,
      layers: [["#####", "#...#", "#####"]],
    });
    evapH.dispatch({
      kind: "SpawnLiquid",
      x: 1,
      y: 1,
      z: 0,
      depth: 1,
      liquidKind: LiquidKind.WATER,
    });
    evapH.runTicks(20);
    expect(getTileLiquid(evapH.world.grid, 1, 1, 0)).toBe(0);
    expect(getTileLiquidKind(evapH.world.grid, 1, 1, 0)).toBe(LiquidKind.NONE);
    expect(evapH.world.activeFluidChunks.size).toBe(0);

    // Magma viscosity: spreads only on even ticks and sleeps once settled.
    const magmaH = loadDiorama({
      raws,
      layers: [["######", "#....#", "######"]],
    });
    // Advance to tick 1 (odd) before spawning magma so first step is an odd tick.
    magmaH.runTicks(1);
    magmaH.dispatch({
      kind: "SpawnLiquid",
      x: 1,
      y: 1,
      z: 0,
      depth: 7,
      liquidKind: LiquidKind.MAGMA,
    });
    magmaH.runTicks(1);
    const magmaAfterOdd = getTileLiquid(magmaH.world.grid, 1, 1, 0);
    expect(magmaAfterOdd).toBe(7);
    magmaH.runTicks(60);
    const magmaDepths = [1, 2, 3, 4].map((x) => getTileLiquid(magmaH.world.grid, x, 1, 0));
    expect(magmaDepths.reduce((a, b) => a + b, 0)).toBe(7);
    for (let i = 0; i < magmaDepths.length - 1; i++) {
      expect(Math.abs((magmaDepths[i] ?? 0) - (magmaDepths[i + 1] ?? 0))).toBeLessThanOrEqual(1);
    }
    expect(magmaH.world.activeFluidChunks.size).toBe(0);
  });

  test("U-bend hydrostatic water pressure pushes water down a shaft and up the opposite side", () => {
    const raws = createStarterRawRegistry();
    // 3-z U-tube:
    // z=2: left intake floor at x=1, open shaft top at x=2, divider wall x=3, open shaft top at x=4, right basin floor at x=5
    // z=1: open shafts at x=2 and x=4
    // z=0: horizontal floor tunnel x=2..4
    const uH = loadDiorama({
      raws,
      layers: [
        ["#######", "##...##", "#######"], // z=0: floor tunnel x=2,3,4
        ["#######", "##_#_##", "#######"], // z=1: open shafts at x=2 and x=4
        ["#######", "#._#_##", "#######"], // z=2: left intake x=1 (floor), shaft x=2, wall x=3, shaft x=4
      ],
    });
    expect(getTileShape(uH.world.grid, 2, 1, 1)).toBe(TileShape.OPEN_SPACE);
    expect(getTileShape(uH.world.grid, 4, 1, 1)).toBe(TileShape.OPEN_SPACE);
    // Keep left intake fed via SOURCE so pressure lifts water up the right shaft to z=1/z=2.
    uH.dispatch({
      kind: "ConfigureFluidEndpoint",
      x: 1,
      y: 1,
      z: 2,
      mode: "SOURCE",
      liquidKind: LiquidKind.WATER,
    });
    uH.runTicks(60);
    expect(getTileLiquid(uH.world.grid, 2, 1, 0)).toBe(7);
    expect(getTileLiquid(uH.world.grid, 3, 1, 0)).toBe(7);
    expect(getTileLiquid(uH.world.grid, 4, 1, 0)).toBe(7);
    const rightShaftWater =
      getTileLiquid(uH.world.grid, 4, 1, 1) + getTileLiquid(uH.world.grid, 4, 1, 2);
    expect(rightShaftWater).toBeGreaterThan(0);

    // Clear source endpoint and let everything stay invariant-valid.
    uH.dispatch({ kind: "ConfigureFluidEndpoint", x: 1, y: 1, z: 2, mode: "CLEAR" });
    uH.runTicks(20);
  });

  test("screw pump lifts water across z-levels and lever seals floodgate after deterministic mechanical delay", () => {
    const raws = createStarterRawRegistry();
    // Clean layout:
    // z=0: reservoir floor at (2,1,0)
    // z=1: aqueduct y=1 (x=2..6), worker stands at (1,1), (1,2), (2,2), (6,2), (6,1)
    const d = loadDiorama({
      raws,
      layers: [
        ["########", "##.###.#", "########", "########"], // z=0: (2,1,0) is floor under pump
        ["########", "#......#", "#..###.#", "########"], // z=1: pump at (2,1), floodgate at (4,1), lever at (1,2)
      ],
    });
    // Wait: lever needs a walkable tile beside it; put lever at (1,2,1), worker at (1,1,1), floodgate at (4,1,1).
    // Let's also allow worker to reach (4,1,1) to build floodgate: x=2..6 y=1 is open!
    // Once built, water flows east from (3,1) -> (4,1) -> (5,1) -> (6,1).
    d.dispatch({
      kind: "ConfigureFluidEndpoint",
      x: 2,
      y: 1,
      z: 0,
      mode: "SOURCE",
      liquidKind: LiquidKind.WATER,
    });
    d.dispatch({
      kind: "SpawnDebugEntity",
      entityKind: "DWARF",
      x: 1,
      y: 2,
      z: 1,
      laborMask: LABOR_BIT_CONSTRUCTION | LABOR_BIT_MECHANICS,
      onlyAssignedLabors: true,
    });
    d.dispatch({ kind: "SpawnDebugEntity", entityKind: "LOG", x: 1, y: 2, z: 1, count: 2 });
    d.dispatch({ kind: "SpawnDebugEntity", entityKind: "BOULDER", x: 2, y: 2, z: 1, count: 2 });
    d.dispatch({ kind: "SpawnDebugEntity", entityKind: "MECHANISM", x: 6, y: 2, z: 1, count: 1 });

    // Place SCREW_PUMP at (2,1,1) facing EAST (direction: 1), FLOODGATE at (4,1,1), LEVER at (6,2,1).
    d.dispatch({
      kind: "PlaceBuilding",
      workshopCode: "SCREW_PUMP",
      x: 2,
      y: 1,
      z: 1,
      direction: 1,
    });
    d.dispatch({ kind: "PlaceBuilding", workshopCode: "FLOODGATE", x: 4, y: 1, z: 1 });
    d.dispatch({ kind: "PlaceBuilding", workshopCode: "LEVER", x: 6, y: 2, z: 1 });

    // Let dwarf construct all 3 buildings. Wait for lever + floodgate + pump to complete.
    d.runTicks(120);
    expect(getTileLiquid(d.world.grid, 2, 1, 0)).toBe(7);
    // Pump auto-activates on completion and should have pumped water into (3,1,1)!
    expect(getTileLiquid(d.world.grid, 3, 1, 1)).toBeGreaterThan(0);

    const pumpId = asBuildingId(1);
    const gateId = asBuildingId(2);
    const leverId = asBuildingId(3);
    expect(getU8(d.world.buildings.columns.status, pumpId)).toBe(4);
    expect(getU8(d.world.buildings.columns.status, gateId)).toBe(4);
    expect(getU8(d.world.buildings.columns.status, leverId)).toBe(4);

    // Initially FLOODGATE is closed (activeState=0) -> blocks fluid, move, and sight!
    const closedFlags = getTileFlags(d.world.grid, 4, 1, 1);
    expect((closedFlags & TileFlag.BARRIER_BLOCKS_FLUID) !== 0).toBe(true);
    expect((closedFlags & TileFlag.BARRIER_BLOCKS_MOVE) !== 0).toBe(true);
    expect((closedFlags & TileFlag.BLOCKS_SIGHT) !== 0).toBe(true);
    expect(getTileLiquid(d.world.grid, 4, 1, 1)).toBe(0);
    expect(getTileLiquid(d.world.grid, 5, 1, 1)).toBe(0);

    // Link lever -> floodgate and pull lever to OPEN the floodgate.
    d.dispatch({ kind: "LinkBuildings", triggerId: leverId, targetId: gateId });
    d.dispatch({ kind: "PullLever", buildingId: leverId });

    let leverPulledTick = -1;
    let toggledTick = -1;
    for (let i = 0; i < 40; i++) {
      const evs = d.runTicks(1);
      for (const ev of evs) {
        if (ev.kind === "LeverPulled" && ev.buildingId === leverId) {
          leverPulledTick = ev.tick;
        }
        if (ev.kind === "MechanismToggled" && ev.buildingId === gateId) {
          toggledTick = ev.tick;
        }
      }
    }
    expect(leverPulledTick).toBeGreaterThan(0);
    expect(toggledTick).toBe(leverPulledTick + MECHANICAL_DELAY_TICKS);

    // Floodgate is now open -> fluid flows through (4,1,1) into (5,1,1).
    const openFlags = getTileFlags(d.world.grid, 4, 1, 1);
    expect((openFlags & TileFlag.BARRIER_BLOCKS_FLUID) !== 0).toBe(false);
    expect((openFlags & TileFlag.BARRIER_BLOCKS_MOVE) !== 0).toBe(false);
    expect((openFlags & TileFlag.BLOCKS_SIGHT) !== 0).toBe(false);
    d.runTicks(30);
    expect(getTileLiquid(d.world.grid, 5, 1, 1)).toBeGreaterThan(0);

    // Pull lever again to seal the floodgate!
    d.dispatch({ kind: "PullLever", buildingId: leverId });
    d.runTicks(40);
    const resealedFlags = getTileFlags(d.world.grid, 4, 1, 1);
    expect((resealedFlags & TileFlag.BARRIER_BLOCKS_FLUID) !== 0).toBe(true);
    expect((resealedFlags & TileFlag.BARRIER_BLOCKS_MOVE) !== 0).toBe(true);
    expect((resealedFlags & TileFlag.BLOCKS_SIGHT) !== 0).toBe(true);
    expect(getTileLiquid(d.world.grid, 4, 1, 1)).toBe(0);
  });

  test("pressure plates trigger linked barriers on fluid depth and hostile unit weight", () => {
    const raws = createStarterRawRegistry();
    const h = loadDiorama({
      raws,
      layers: [["#######", "#.....#", "#######"]],
    });
    h.dispatch({
      kind: "SpawnDebugEntity",
      entityKind: "DWARF",
      x: 1,
      y: 1,
      z: 0,
      laborMask: LABOR_BIT_CONSTRUCTION | LABOR_BIT_MECHANICS,
      onlyAssignedLabors: true,
    });
    // MECHANISM has maxStack = 1, so spawn two separate items.
    h.dispatch({ kind: "SpawnDebugEntity", entityKind: "MECHANISM", x: 1, y: 1, z: 0 });
    h.dispatch({ kind: "SpawnDebugEntity", entityKind: "MECHANISM", x: 1, y: 1, z: 0 });
    h.dispatch({ kind: "SpawnDebugEntity", entityKind: "BOULDER", x: 1, y: 1, z: 0, count: 1 });

    // Place fluid-mode pressure plate at (2,1), unit-mode plate at (3,1), floodgate at (5,1).
    h.dispatch({ kind: "PlaceBuilding", workshopCode: "PRESSURE_PLATE", x: 2, y: 1, z: 0 });
    h.dispatch({ kind: "PlaceBuilding", workshopCode: "PRESSURE_PLATE", x: 3, y: 1, z: 0 });
    h.dispatch({ kind: "PlaceBuilding", workshopCode: "FLOODGATE", x: 5, y: 1, z: 0 });
    h.runTicks(80);

    const fluidPlateId = asBuildingId(1);
    const unitPlateId = asBuildingId(2);
    const gateId = asBuildingId(3);

    h.dispatch({ kind: "LinkBuildings", triggerId: fluidPlateId, targetId: gateId });
    h.dispatch({ kind: "LinkBuildings", triggerId: unitPlateId, targetId: gateId });
    h.dispatch({
      kind: "ConfigurePressurePlate",
      buildingId: fluidPlateId,
      mode: PlateMode.FLUID_DEPTH,
      minFluid: 3,
      maxFluid: 7,
    });
    h.dispatch({
      kind: "ConfigurePressurePlate",
      buildingId: unitPlateId,
      mode: PlateMode.UNIT_WEIGHT,
      minWeight: 1,
      hostileOnly: true,
    });
    h.runTicks(2);
    expect(getU8(h.world.buildings.columns.activeState, gateId)).toBe(0);

    // Trigger fluid pressure plate by keeping water depth >= 3 at (2,1).
    h.dispatch({
      kind: "ConfigureFluidEndpoint",
      x: 2,
      y: 1,
      z: 0,
      mode: "SOURCE",
      liquidKind: LiquidKind.WATER,
    });
    h.runTicks(MECHANICAL_DELAY_TICKS + 2);
    expect(getU8(h.world.buildings.columns.activeState, gateId)).toBe(1);

    // Trigger hostile-only unit plate by spawning a raider directly on (3,1).
    h.dispatch({ kind: "SpawnDebugEntity", entityKind: "RAIDER", x: 3, y: 1, z: 0 });
    h.runTicks(MECHANICAL_DELAY_TICKS + 2);
    expect(getU8(h.world.buildings.columns.activeState, gateId)).toBe(0);
  });

  test("obsidian casting, ActiveTempSet ignition/sleeping, ambient loose items, and surface freeze", () => {
    const raws = createStarterRawRegistry();
    const obsidianMat = requireMaterialId(raws, "OBSIDIAN");
    const h = loadDiorama({
      raws,
      layers: [["#######", "#.....#", "#######"]],
    });

    // Place a flammable LOG at (3,1) and a non-flammable BOULDER at (5,1).
    h.dispatch({ kind: "SpawnDebugEntity", entityKind: "LOG", x: 3, y: 1, z: 0, count: 1 });
    h.dispatch({ kind: "SpawnDebugEntity", entityKind: "BOULDER", x: 5, y: 1, z: 0, count: 1 });
    h.runTicks(1);

    const boulderId = getItemsOnTile(h.world.placement, coordsToIndex(h.world.grid, 5, 1, 0))[0];
    expect(boulderId).toBeDefined();
    if (boulderId !== undefined) {
      expect(getEffectiveItemTemperature(h.world, boulderId)).toBe(TEMP_AMBIENT);
    }

    // Spawn MAGMA at (2,1): adjacent tile (3,1) heats up and burns the LOG.
    h.dispatch({ kind: "SpawnLiquid", x: 2, y: 1, z: 0, depth: 7, liquidKind: LiquidKind.MAGMA });
    h.runTicks(15);
    expect(getTileTemperature(h.world.grid, 3, 1, 0)).toBeGreaterThanOrEqual(TEMP_IGNITE);
    expect(getItemsOnTile(h.world.placement, coordsToIndex(h.world.grid, 3, 1, 0)).length).toBe(0);

    // Pour WATER at (1,1) to contact MAGMA and cast OBSIDIAN wall!
    h.dispatch({ kind: "SpawnLiquid", x: 1, y: 1, z: 0, depth: 7, liquidKind: LiquidKind.WATER });
    const events = h.runTicks(40);
    const castEv = events.find((e) => e.kind === "ObsidianCast");
    expect(castEv).toBeDefined();
    if (castEv !== undefined && castEv.kind === "ObsidianCast") {
      expect(getTileShape(h.world.grid, castEv.x, castEv.y, castEv.z)).toBe(TileShape.SOLID_WALL);
      expect(getTileMaterial(h.world.grid, castEv.x, castEv.y, castEv.z)).toBe(obsidianMat);
      expect(
        (getTileFlags(h.world.grid, castEv.x, castEv.y, castEv.z) & TileFlag.BLOCKS_SIGHT) !== 0,
      ).toBe(true);
    }

    // Clear any remaining liquid and verify ActiveFluidChunks and ActiveTempTiles return to 0!
    for (let x = 1; x <= 5; x++) {
      h.dispatch({ kind: "SpawnLiquid", x, y: 1, z: 0, depth: 0, liquidKind: LiquidKind.NONE });
    }
    h.runTicks(40);
    expect(h.world.activeFluidChunks.size).toBe(0);
    expect(h.world.activeTempTiles.size).toBe(0);

    // Verify SetSurfaceFreeze cools outside tiles toward TEMP_FREEZE and wakes/clears cleanly.
    const outsideIdx = coordsToIndex(h.world.grid, 4, 1, 0);
    setTileFlagsAt(
      h.world.grid,
      outsideIdx,
      getTileFlags(h.world.grid, 4, 1, 0) | TileFlag.OUTSIDE,
    );
    h.dispatch({ kind: "SetSurfaceFreeze", active: true });
    h.runTicks(5);
    expect(getTileTemperature(h.world.grid, 4, 1, 0)).toBeLessThan(TEMP_AMBIENT);
    expect(getTileTemperature(h.world.grid, 4, 1, 0)).toBeGreaterThanOrEqual(TEMP_FREEZE);
    h.dispatch({ kind: "SetSurfaceFreeze", active: false });
    h.runTicks(5);
    expect(getTileTemperature(h.world.grid, 4, 1, 0)).toBe(TEMP_AMBIENT);
    expect(h.world.activeTempTiles.size).toBe(0);
  });

  test("SDL3 Layer 2 packs and renders fractional N/7 water and magma depths + Z-Watch PiP", () => {
    const raws = createStarterRawRegistry();
    const h = loadDiorama({
      raws,
      layers: [["######", "#....#", "######"]],
    });
    setTileLiquid(h.world.grid, 2, 1, 0, 3, LiquidKind.WATER);
    setTileLiquid(h.world.grid, 3, 1, 0, 6, LiquidKind.MAGMA);

    const snapBuf = createDoubleBufferedSnapshot(6, 3);
    publishSnapshot(snapBuf, createReadonlyWorldView(h.world), {
      camX: 0,
      camY: 0,
      camZ: 0,
      paused: false,
      zWatches: [{ x: 0, y: 0, z: 0 }],
    });
    const frame = readSnapshot(snapBuf);
    const waterCell = decodeSnapshotCell(frame, 2, 1);
    const magmaCell = decodeSnapshotCell(frame, 3, 1);
    expect(waterCell.liquidDepth).toBe(3);
    expect(waterCell.liquidKind).toBe(LiquidKind.WATER);
    expect(magmaCell.liquidDepth).toBe(6);
    expect(magmaCell.liquidKind).toBe(LiquidKind.MAGMA);

    const tileset = createTilesetManager(ASSETS_DIR).current;
    const geom = buildFrameGeometry(frame, createClientUiState(0), tileset, raws);
    expect(geom.layerCounts.fluid).toBeGreaterThanOrEqual(2);
    expect(geom.layerCounts.zWatch).toBe(20 * 20);
  });
});
