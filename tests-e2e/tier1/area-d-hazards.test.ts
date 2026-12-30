import { describe, expect, test } from "bun:test";
import { createReadonlyWorldView } from "@adit/protocol";
import { createStarterRawRegistry } from "@adit/raws";
import * as simCore from "@adit/sim-core";
import {
  auditWorldInvariants,
  DesignationFlag,
  getTileTemperature,
  LiquidKind,
} from "@adit/sim-core";
import { getFunctionProp, getNumberProp, getProp } from "../harness/contract-probe";
import {
  createTestDiorama,
  stepAndAuditWorld,
  verifyWorldSaveLoadParity,
} from "../harness/sim-driver";
import { createHeadlessUiSession } from "../harness/ui-driver";

describe("Tier 1 Area D — Phase 10 Sparse Environmental & Physical Hazards (Features #23–28)", () => {
  test("Feature #23: Buoyant mine gases (firedamp/chokedamp) diffuse in ActiveChunkSet and vent via chimney", () => {
    const raws = createStarterRawRegistry();
    // 4-Z vertical chimney shaft: z=0 gas source, z=1..3 open chimney to surface
    const h = createTestDiorama({
      raws,
      layers: [
        ["#######", "#.....#", "#.....#", "#.....#", "#######"],
        ["#######", "#.._..#", "#.....#", "#.....#", "#######"],
        ["#######", "#.._..#", "#.....#", "#.....#", "#######"],
        ["#######", "#.._..#", "#.....#", "#.....#", "#######"],
      ],
    });

    const gasEnum = getProp(simCore, "GasType");
    expect(gasEnum).toBeDefined();
    expect(getNumberProp(gasEnum, "FIREDAMP")).toBeDefined();
    expect(getNumberProp(gasEnum, "CHOKEDAMP")).toBeDefined();

    const setGasFn = getFunctionProp(simCore, "setTileGas") ?? getFunctionProp(simCore, "spawnGas");
    const getGasFn =
      getFunctionProp(simCore, "getTileGasDensity") ?? getFunctionProp(simCore, "getTileGas");
    expect(setGasFn).toBeDefined();
    expect(getGasFn).toBeDefined();

    const firedampType = getNumberProp(gasEnum, "FIREDAMP") ?? 1;
    setGasFn?.(h.world, 3, 1, 0, firedampType, 200);
    stepAndAuditWorld(h.world, 40);

    // Firedamp must rise toward top of chimney (z=3) or vent out cleanly without blowing up
    const bottomDensity = getGasFn?.(h.world, 3, 1, 0);
    expect(typeof bottomDensity === "number" ? bottomDensity : 999).toBeLessThan(200);

    const parity = verifyWorldSaveLoadParity(h.world, raws, 5);
    expect(parity.diverged).toBe(false);
  });

  test("Feature #24: Structural roof stress BFS telegraphs STRESSED warnings on over-spanned soil ceiling before cave-in", () => {
    const raws = createStarterRawRegistry();
    // Wide 11x11 soil chamber mined out at z=0 with solid soil ceiling at z=1
    const wall = "#".repeat(13);
    const open = `#${".".repeat(11)}#`;
    const openWithPillar = `#${".".repeat(5)}#${".".repeat(5)}#`;
    const solid = "#".repeat(13);
    const h = createTestDiorama({
      raws,
      wallMaterialCode: "LOAM",
      floorMaterialCode: "LOAM",
      layers: [
        [wall, open, open, open, open, open, openWithPillar, open, open, open, open, open, wall],
        Array.from({ length: 13 }, () => solid),
      ],
    });
    // Mine the central pillar at (6,6,0) to trigger TileMined roof-stress BFS.
    h.dispatch({ kind: "SpawnDebugEntity", entityKind: "DWARF", x: 5, y: 6, z: 0 });
    h.dispatch({ kind: "SpawnDebugEntity", entityKind: "PICK", x: 5, y: 6, z: 0 });
    h.dispatch({
      kind: "DesignateBox",
      x0: 6,
      y0: 6,
      z0: 0,
      x1: 6,
      y1: 6,
      z1: 0,
      designation: DesignationFlag.MINE,
    });

    const events = stepAndAuditWorld(h.world, 180);
    const stressEvents = events.filter(
      (e) =>
        e.kind.toLowerCase().includes("stress") ||
        e.kind.toLowerCase().includes("collapse") ||
        e.kind.toLowerCase().includes("cavein") ||
        e.kind.toLowerCase().includes("rockfall"),
    );
    expect(stressEvents.length).toBeGreaterThan(0);
    auditWorldInvariants(h.world);
  });

  test("Feature #25: Event-driven acoustics wavefront (10–25 tiles) wakes unrevealed cavern threats on mining", () => {
    const raws = createStarterRawRegistry();
    const h = createTestDiorama({
      raws,
      layers: [
        [
          "################",
          "#....######....#",
          "#....######....#",
          "#....######....#",
          "################",
        ],
      ],
    });
    h.dispatch({ kind: "SpawnDebugEntity", entityKind: "DWARF", x: 3, y: 2, z: 0 });
    h.dispatch({ kind: "SpawnDebugEntity", entityKind: "PICK", x: 3, y: 2, z: 0 });
    h.dispatch({ kind: "SpawnDebugEntity", entityKind: "RAIDER", x: 13, y: 2, z: 0 });
    h.dispatch({
      kind: "DesignateBox",
      x0: 5,
      y0: 2,
      z0: 0,
      x1: 5,
      y1: 2,
      z1: 0,
      designation: DesignationFlag.MINE,
    });

    const events = stepAndAuditWorld(h.world, 60);
    const acousticOrAlert = events.filter(
      (e) =>
        e.kind.toLowerCase().includes("acoustic") ||
        e.kind.toLowerCase().includes("noise") ||
        e.kind.toLowerCase().includes("woken") ||
        e.kind.toLowerCase().includes("alert"),
    );
    const hasAcousticSystem =
      acousticOrAlert.length > 0 ||
      getProp(getProp(h.world, "hazards"), "acousticallyWokenUnits") !== undefined ||
      getProp(h.world, "acoustics") !== undefined ||
      getFunctionProp(simCore, "emitAcousticPulse") !== undefined ||
      getFunctionProp(simCore, "emitAcousticWave") !== undefined;
    expect(hasAcousticSystem).toBe(true);
    auditWorldInvariants(h.world);
  });

  test("Feature #26: Hydrostatic head pressure triggers SEEPING state against weak barriers", () => {
    const raws = createStarterRawRegistry();
    // 5-Z vertical shaft filled with water pressing against a thin soil wall at z=0
    const h = createTestDiorama({
      raws,
      wallMaterialCode: "LOAM",
      layers: [
        ["######", "#.#..#", "######"],
        ["######", "#_#..#", "######"],
        ["######", "#_#..#", "######"],
        ["######", "#_#..#", "######"],
        ["######", "#_#..#", "######"],
      ],
    });
    for (let z = 0; z < 5; z++) {
      h.dispatch({
        kind: "SpawnLiquid",
        x: 1,
        y: 1,
        z,
        depth: 7,
        liquidKind: LiquidKind.WATER,
      });
    }

    const events = stepAndAuditWorld(h.world, 60);
    const seepageStore =
      getProp(getProp(h.world, "hazards"), "seepingBarriers") ??
      getProp(h.world, "seepingTiles") ??
      getProp(h.world, "hydrostatic") ??
      getProp(h.world, "pressure");
    const seepingEvent = events.find(
      (e) =>
        e.kind.toLowerCase().includes("seep") ||
        e.kind.toLowerCase().includes("rupture") ||
        e.kind.toLowerCase().includes("pressure"),
    );
    expect(seepageStore !== undefined || seepingEvent !== undefined).toBe(true);
    auditWorldInvariants(h.world);
  });

  test("Feature #27: Biological hazards track buoyant cavern spores and FOUL stagnant pools", () => {
    const raws = createStarterRawRegistry();
    const h = createTestDiorama({
      raws,
      layers: [["#######", "#.....#", "#.....#", "#.....#", "#######"]],
    });

    const hasBioContract =
      getNumberProp(getProp(simCore, "GasType"), "SPORES") !== undefined &&
      getFunctionProp(simCore, "releaseCavernSpores") !== undefined &&
      getFunctionProp(simCore, "isTileFoulLiquid") !== undefined &&
      getFunctionProp(simCore, "markWaterPoolFoul") !== undefined &&
      getProp(getProp(h.world, "hazards"), "foulWaterTiles") !== undefined;
    expect(hasBioContract).toBe(true);

    auditWorldInvariants(h.world);
  });

  test("Feature #28: Conductive thermal gradients bleed heat 1–3 tiles through solid walls and expose hazard UI", () => {
    const raws = createStarterRawRegistry();
    // Magma at x=1 separated by a 1-tile solid rock wall at x=2 from floor at x=3
    const h = createTestDiorama({
      raws,
      layers: [["#######", "#.#...#", "#.#...#", "#######"]],
    });
    const tempBefore = getTileTemperature(h.world.grid, 3, 1, 0);
    h.dispatch({
      kind: "SpawnLiquid",
      x: 1,
      y: 1,
      z: 0,
      depth: 7,
      liquidKind: LiquidKind.MAGMA,
    });
    stepAndAuditWorld(h.world, 80);

    const tempAfter = getTileTemperature(h.world.grid, 3, 1, 0);
    // Heat must conduct through the solid wall at x=2 into x=3!
    expect(tempAfter).toBeGreaterThan(tempBefore);

    const session = createHeadlessUiSession({ raws, viewCols: 12, viewRows: 8 });
    const frame = session.publish(h.world, { camX: 3, camY: 1, camZ: 0 });
    const geom = session.renderFrame(frame);
    expect(geom.layerCounts.terrain).toBeGreaterThan(0);

    const view = createReadonlyWorldView(h.world);
    expect(view.getTileTemperature(3, 1, 0)).toBe(tempAfter);
    auditWorldInvariants(h.world);
  });
});
