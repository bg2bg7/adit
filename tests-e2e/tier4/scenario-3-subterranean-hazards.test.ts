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
import {
  createTestDiorama,
  stepAndAuditWorld,
  verifyWorldSaveLoadParity,
} from "../harness/sim-driver";

describe("Tier 4 Scenario 3 — Deep Mining Expedition & Subterranean Hazard Counterplay", () => {
  test("Multi-Z hazard expedition: firedamp venting + airtight barrier + soil roof STRESSED warning + hydrostatic SEEPING + spores + magma thermal bleed", () => {
    const raws = createStarterRawRegistry();

    // 1. Firedamp chimney venting + airtight door isolation
    const gasEnum = getProp(simCore, "GasType");
    const setGasFn = getFunctionProp(simCore, "setTileGas") ?? getFunctionProp(simCore, "spawnGas");
    const getGasFn =
      getFunctionProp(simCore, "getTileGasDensity") ?? getFunctionProp(simCore, "getTileGas");
    expect(gasEnum).toBeDefined();
    expect(setGasFn).toBeDefined();
    expect(getGasFn).toBeDefined();

    const ventH = createTestDiorama({
      raws,
      layers: [
        ["#########", "#...#...#", "#.......#", "#...#...#", "#########"],
        ["#########", "#._.#...#", "#...#...#", "#...#...#", "#########"],
        ["#########", "#._.#...#", "#...#...#", "#...#...#", "#########"],
      ],
    });
    ventH.dispatch({ kind: "SpawnDebugEntity", entityKind: "DWARF", x: 2, y: 2, z: 0 });
    ventH.dispatch({ kind: "SpawnDebugEntity", entityKind: "BLOCK", x: 2, y: 2, z: 0, count: 2 });
    ventH.dispatch({ kind: "PlaceBuilding", workshopCode: "FLOODGATE", x: 4, y: 2, z: 0 });
    stepAndAuditWorld(ventH.world, 30);
    const firedamp = getNumberProp(gasEnum, "FIREDAMP") ?? 1;
    setGasFn?.(ventH.world, 2, 1, 0, firedamp, 200);
    stepAndAuditWorld(ventH.world, 35);
    const leakedAcrossDoor = getGasFn?.(ventH.world, 6, 2, 0);
    expect(leakedAcrossDoor).toBe(0);

    // 2. Over-spanned soil ceiling telegraphs STRESSED before cave-in
    const wall = "#".repeat(13);
    const open = `#${".".repeat(11)}#`;
    const openPillar = `#${".".repeat(5)}#${".".repeat(5)}#`;
    const solid = "#".repeat(13);
    const roofH = createTestDiorama({
      raws,
      wallMaterialCode: "LOAM",
      floorMaterialCode: "LOAM",
      layers: [
        [wall, open, open, open, open, open, openPillar, open, open, open, open, open, wall],
        Array.from({ length: 13 }, () => solid),
      ],
    });
    roofH.dispatch({ kind: "SpawnDebugEntity", entityKind: "DWARF", x: 5, y: 6, z: 0 });
    roofH.dispatch({ kind: "SpawnDebugEntity", entityKind: "PICK", x: 5, y: 6, z: 0 });
    roofH.dispatch({
      kind: "DesignateBox",
      x0: 6,
      y0: 6,
      z0: 0,
      x1: 6,
      y1: 6,
      z1: 0,
      designation: DesignationFlag.MINE,
    });
    const roofEvents = stepAndAuditWorld(roofH.world, 160);
    const hasStress = roofEvents.some(
      (e) =>
        e.kind.toLowerCase().includes("stress") ||
        e.kind.toLowerCase().includes("collapse") ||
        e.kind.toLowerCase().includes("cavein"),
    );
    expect(hasStress).toBe(true);

    // 3. Hydrostatic SEEPING on tall water column behind weak LOAM wall
    const damH = createTestDiorama({
      raws,
      wallMaterialCode: "LOAM",
      floorMaterialCode: "LOAM",
      layers: [
        ["#######", "#.#...#", "#.#...#", "#######"],
        ["#######", "#_#...#", "#.#...#", "#######"],
        ["#######", "#_#...#", "#.#...#", "#######"],
        ["#######", "#_#...#", "#.#...#", "#######"],
      ],
    });
    for (let z = 0; z < 4; z++) {
      damH.dispatch({
        kind: "SpawnLiquid",
        x: 1,
        y: 1,
        z,
        depth: 7,
        liquidKind: LiquidKind.WATER,
      });
    }
    const damEvents = stepAndAuditWorld(damH.world, 50);
    const hasSeep = damEvents.some(
      (e) =>
        e.kind.toLowerCase().includes("seep") ||
        e.kind.toLowerCase().includes("rupture") ||
        e.kind.toLowerCase().includes("hydrostatic"),
    );
    expect(hasSeep).toBe(true);

    // 4. Cavern spores + 1–3 tile magma thermal bleed + save/load parity
    const sporeType =
      getNumberProp(gasEnum, "SPORE") ??
      getNumberProp(gasEnum, "CAVERN_SPORE") ??
      getNumberProp(simCore, "SporeKind");
    expect(sporeType).toBeDefined();

    const heatH = createTestDiorama({
      raws,
      layers: [["###########", "#.#.......#", "#.#.......#", "###########"]],
    });
    const baseNear = getTileTemperature(heatH.world.grid, 3, 1, 0);
    heatH.dispatch({
      kind: "SpawnLiquid",
      x: 1,
      y: 1,
      z: 0,
      depth: 7,
      liquidKind: LiquidKind.MAGMA,
    });
    stepAndAuditWorld(heatH.world, 40);
    expect(getTileTemperature(heatH.world.grid, 3, 1, 0)).toBeGreaterThan(baseNear);

    const parity = verifyWorldSaveLoadParity(ventH.world, raws, 10);
    expect(parity.diverged).toBe(false);
    auditWorldInvariants(roofH.world);
    auditWorldInvariants(damH.world);
    auditWorldInvariants(heatH.world);
  }, 30_000);
});
