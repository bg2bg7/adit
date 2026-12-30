import { describe, expect, test } from "bun:test";
import { createStarterRawRegistry } from "@adit/raws";
import * as simCore from "@adit/sim-core";
import {
  auditWorldInvariants,
  DesignationFlag,
  getTileTemperature,
  LiquidKind,
} from "@adit/sim-core";
import { getFunctionProp, getNumberProp, getProp } from "../harness/contract-probe";
import { createTestDiorama, stepAndAuditWorld } from "../harness/sim-driver";

describe("Tier 2 Area D — Boundary & Corner Cases (Phase 10 Sparse Environmental & Physical Hazards)", () => {
  test("Boundary D1: Dormant hazard chunks outside ActiveChunkSet consume zero gas/hazard CPU ticks", () => {
    const raws = createStarterRawRegistry();
    // 48x16x16 world = 3 horizontal chunks; chunk 0 has gas, chunks 1 & 2 remain dormant
    const rowWall = "#".repeat(48);
    const rowOpen = `#${".".repeat(46)}#`;
    const h = createTestDiorama({
      raws,
      layers: [[rowWall, rowOpen, rowOpen, rowOpen, rowWall]],
    });

    const gasEnum = getProp(simCore, "GasType");
    const setGasFn = getFunctionProp(simCore, "setTileGas") ?? getFunctionProp(simCore, "spawnGas");
    expect(gasEnum).toBeDefined();
    expect(setGasFn).toBeDefined();

    const activeGasChunks =
      getProp(getProp(h.world, "hazards"), "activeGasChunks") ??
      getProp(h.world, "activeGasChunks") ??
      getProp(h.world, "activeHazardChunks") ??
      getProp(h.world, "activeChunks");
    expect(activeGasChunks).toBeDefined();

    // Spawn gas in chunk 0; distant tile in chunk 2 remains completely unaffected (dormant)
    const firedamp = getNumberProp(gasEnum, "FIREDAMP") ?? 1;
    setGasFn?.(h.world, 2, 2, 0, firedamp, 120);
    stepAndAuditWorld(h.world, 5);

    if (activeGasChunks instanceof Set) {
      expect(activeGasChunks.has(0)).toBe(true);
      expect(activeGasChunks.has(2)).toBe(false);
    }

    const getGasFn =
      getFunctionProp(simCore, "getTileGasDensity") ?? getFunctionProp(simCore, "getTileGas");
    expect(getGasFn).toBeDefined();
    const distantGas = getGasFn?.(h.world, 45, 2, 0);
    expect(distantGas).toBe(0);
    auditWorldInvariants(h.world);
  });

  test("Boundary D2: Airtight door/floodgate barrier blocks gas diffusion completely (zero leakage across closed airtight tile)", () => {
    const raws = createStarterRawRegistry();
    // Two rooms connected by a single doorway tile at (4, 2, 0) where a closed FLOODGATE is constructed
    const h = createTestDiorama({
      raws,
      layers: [["#########", "#...#...#", "#.......#", "#...#...#", "#########"]],
    });
    h.dispatch({ kind: "SpawnDebugEntity", entityKind: "DWARF", x: 2, y: 2, z: 0 });
    h.dispatch({ kind: "SpawnDebugEntity", entityKind: "BLOCK", x: 2, y: 2, z: 0, count: 2 });
    h.dispatch({ kind: "PlaceBuilding", workshopCode: "FLOODGATE", x: 4, y: 2, z: 0 });
    stepAndAuditWorld(h.world, 30);

    const gasEnum = getProp(simCore, "GasType");
    const setGasFn = getFunctionProp(simCore, "setTileGas") ?? getFunctionProp(simCore, "spawnGas");
    const getGasFn =
      getFunctionProp(simCore, "getTileGasDensity") ?? getFunctionProp(simCore, "getTileGas");
    expect(gasEnum).toBeDefined();
    expect(setGasFn).toBeDefined();
    expect(getGasFn).toBeDefined();

    const chokedamp = getNumberProp(gasEnum, "CHOKEDAMP") ?? 2;
    setGasFn?.(h.world, 2, 2, 0, chokedamp, 200);
    stepAndAuditWorld(h.world, 30);

    // Right chamber behind closed airtight barrier must have zero gas leakage
    const rightDensity = getGasFn?.(h.world, 6, 2, 0);
    expect(rightDensity).toBe(0);
    auditWorldInvariants(h.world);
  });

  test("Boundary D3: Roof stress material strength boundary — granite vault spans safely while over-spanned soil triggers STRESSED/collapse", () => {
    const raws = createStarterRawRegistry();
    const wall = "#".repeat(13);
    const open = `#${".".repeat(11)}#`;
    const openWithPillar = `#${".".repeat(5)}#${".".repeat(5)}#`;
    const solid = "#".repeat(13);

    // Strong GRANITE roof
    const graniteH = createTestDiorama({
      raws,
      wallMaterialCode: "GRANITE",
      floorMaterialCode: "GRANITE",
      layers: [
        [wall, open, open, open, open, open, openWithPillar, open, open, open, open, open, wall],
        Array.from({ length: 13 }, () => solid),
      ],
    });
    graniteH.dispatch({ kind: "SpawnDebugEntity", entityKind: "DWARF", x: 5, y: 6, z: 0 });
    graniteH.dispatch({ kind: "SpawnDebugEntity", entityKind: "PICK", x: 5, y: 6, z: 0 });
    graniteH.dispatch({
      kind: "DesignateBox",
      x0: 6,
      y0: 6,
      z0: 0,
      x1: 6,
      y1: 6,
      z1: 0,
      designation: DesignationFlag.MINE,
    });
    const graniteEvents = stepAndAuditWorld(graniteH.world, 140);
    const graniteCollapses = graniteEvents.filter(
      (e) => e.kind.toLowerCase().includes("collapse") || e.kind.toLowerCase().includes("cavein"),
    );

    // Weak LOAM soil roof
    const loamH = createTestDiorama({
      raws,
      wallMaterialCode: "LOAM",
      floorMaterialCode: "LOAM",
      layers: [
        [wall, open, open, open, open, open, openWithPillar, open, open, open, open, open, wall],
        Array.from({ length: 13 }, () => solid),
      ],
    });
    loamH.dispatch({ kind: "SpawnDebugEntity", entityKind: "DWARF", x: 5, y: 6, z: 0 });
    loamH.dispatch({ kind: "SpawnDebugEntity", entityKind: "PICK", x: 5, y: 6, z: 0 });
    loamH.dispatch({
      kind: "DesignateBox",
      x0: 6,
      y0: 6,
      z0: 0,
      x1: 6,
      y1: 6,
      z1: 0,
      designation: DesignationFlag.MINE,
    });
    const loamEvents = stepAndAuditWorld(loamH.world, 160);
    const loamStressOrCollapse = loamEvents.filter(
      (e) =>
        e.kind.toLowerCase().includes("stress") ||
        e.kind.toLowerCase().includes("collapse") ||
        e.kind.toLowerCase().includes("cavein") ||
        e.kind.toLowerCase().includes("rockfall"),
    );

    expect(graniteCollapses.length).toBe(0);
    expect(loamStressOrCollapse.length).toBeGreaterThan(0);
    auditWorldInvariants(graniteH.world);
    auditWorldInvariants(loamH.world);
  });

  test("Boundary D4: Hydrostatic head pressure — shallow 1-Z water behind masonry does NOT seep, tall vertical column behind weak soil triggers SEEPING", () => {
    const raws = createStarterRawRegistry();

    // Shallow 1-Z pool behind strong GRANITE wall
    const shallowH = createTestDiorama({
      raws,
      wallMaterialCode: "GRANITE",
      floorMaterialCode: "GRANITE",
      layers: [["#######", "#.#...#", "#.#...#", "#######"]],
    });
    shallowH.dispatch({
      kind: "SpawnLiquid",
      x: 1,
      y: 1,
      z: 0,
      depth: 7,
      liquidKind: LiquidKind.WATER,
    });
    const shallowEvents = stepAndAuditWorld(shallowH.world, 40);
    const shallowSeep = shallowEvents.filter(
      (e) => e.kind.toLowerCase().includes("seep") || e.kind.toLowerCase().includes("rupture"),
    );
    expect(shallowSeep.length).toBe(0);

    // Tall 5-Z water column behind weak LOAM wall
    const tallH = createTestDiorama({
      raws,
      wallMaterialCode: "LOAM",
      floorMaterialCode: "LOAM",
      layers: [
        ["#######", "#.#...#", "#.#...#", "#######"],
        ["#######", "#_#...#", "#.#...#", "#######"],
        ["#######", "#_#...#", "#.#...#", "#######"],
        ["#######", "#_#...#", "#.#...#", "#######"],
        ["#######", "#_#...#", "#.#...#", "#######"],
      ],
    });
    for (let z = 0; z < 5; z++) {
      tallH.dispatch({
        kind: "SpawnLiquid",
        x: 1,
        y: 1,
        z,
        depth: 7,
        liquidKind: LiquidKind.WATER,
      });
    }
    const tallEvents = stepAndAuditWorld(tallH.world, 60);
    const tallSeep = tallEvents.filter(
      (e) =>
        e.kind.toLowerCase().includes("seep") ||
        e.kind.toLowerCase().includes("rupture") ||
        e.kind.toLowerCase().includes("hydrostatic"),
    );
    expect(tallSeep.length).toBeGreaterThan(0);
    auditWorldInvariants(tallH.world);
  });

  test("Boundary D5: Conductive thermal bleed decays within 1–3 tiles of magma and does NOT heat tiles 6+ tiles away", () => {
    const raws = createStarterRawRegistry();
    // Magma at (1,2,0), solid granite wall at x=2, open corridor x=3..11
    const h = createTestDiorama({
      raws,
      layers: [
        ["#############", "#.#.........#", "#.#.........#", "#.#.........#", "#############"],
      ],
    });
    const baselineNear = getTileTemperature(h.world.grid, 3, 2, 0);
    const baselineFar = getTileTemperature(h.world.grid, 10, 2, 0);
    h.dispatch({
      kind: "SpawnLiquid",
      x: 1,
      y: 2,
      z: 0,
      depth: 7,
      liquidKind: LiquidKind.MAGMA,
    });

    stepAndAuditWorld(h.world, 50);

    const nearTemp = getTileTemperature(h.world.grid, 3, 2, 0);
    const farTemp = getTileTemperature(h.world.grid, 10, 2, 0);

    // Tile 2 steps from magma (through 1-tile solid wall) must warm up
    expect(nearTemp).toBeGreaterThan(baselineNear);
    // Tile 9 steps from magma must stay near ambient (bounded 1–3 tile decay)
    expect(farTemp - baselineFar).toBeLessThan(nearTemp - baselineNear);
    expect(Math.abs(farTemp - baselineFar)).toBeLessThanOrEqual(5);
    auditWorldInvariants(h.world);
  });
});
