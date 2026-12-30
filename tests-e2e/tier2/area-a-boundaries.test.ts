import { describe, expect, test } from "bun:test";
import * as protocol from "@adit/protocol";
import { createStarterRawRegistry } from "@adit/raws";
import {
  auditWorldInvariants,
  DesignationFlag,
  generateEmbarkWorld,
  hashWorld,
  UnitFaction,
} from "@adit/sim-core";
import {
  assertContractEnum,
  getNumberProp,
  getProp,
  tryValidateCommand,
} from "../harness/contract-probe";
import {
  createTestDiorama,
  stepAndAuditWorld,
  verifyWorldSaveLoadParity,
} from "../harness/sim-driver";
import { createHeadlessUiSession } from "../harness/ui-driver";

describe("Tier 2 Area A — Boundary & Corner Cases (Phase 9 Slice 9.0)", () => {
  test("Boundary A1: Invalid designation flag values (0, 10, -1, 999) are rejected by validateCommand while 1..9 are accepted", () => {
    const invalidValues = [0, 10, -1, 999, 1.5, Number.NaN];
    for (const designation of invalidValues) {
      const res = tryValidateCommand({
        kind: "DesignateBox",
        x0: 1,
        y0: 1,
        z0: 0,
        x1: 2,
        y1: 2,
        z1: 0,
        designation,
      });
      expect(res.ok).toBe(false);
    }

    // Valid Phase 9.0 designation range includes CHOP_TREE=8 and GATHER_PLANT=9
    assertContractEnum(DesignationFlag, "CHOP_TREE", 8);
    assertContractEnum(DesignationFlag, "GATHER_PLANT", 9);
    for (const validFlag of [1, 2, 3, 4, 5, 6, 7, 8, 9]) {
      const res = tryValidateCommand({
        kind: "DesignateBox",
        x0: 1,
        y0: 1,
        z0: 0,
        x1: 2,
        y1: 2,
        z1: 0,
        designation: validFlag,
      });
      expect(res.ok).toBe(true);
    }
  });

  test("Boundary A2: SNAPSHOT_META_BYTES is >= 256 KiB and handles high-density metadata without silent empty-snapshot corruption", () => {
    const metaBytes = getNumberProp(protocol, "SNAPSHOT_META_BYTES");
    expect(metaBytes).toBeDefined();
    expect(metaBytes ?? 0).toBeGreaterThanOrEqual(262_144);

    // Populate a dense diorama with many units to stress metadata serialization
    const raws = createStarterRawRegistry();
    const h = createTestDiorama({
      raws,
      layers: [
        [
          "################",
          "#..............#",
          "#..............#",
          "#..............#",
          "#..............#",
          "#..............#",
          "#..............#",
          "#..............#",
          "################",
        ],
      ],
    });
    for (let y = 1; y <= 6; y++) {
      for (let x = 1; x <= 10; x++) {
        h.dispatch({ kind: "SpawnDebugEntity", entityKind: "DWARF", x, y, z: 0 });
      }
    }
    stepAndAuditWorld(h.world, 5);

    const session = createHeadlessUiSession({ raws, viewCols: 16, viewRows: 9 });
    const frame = session.publish(h.world, { camX: 8, camY: 4, camZ: 0 });
    expect(frame.meta.units.length).toBeGreaterThanOrEqual(60);
    expect(frame.meta.tick).toBe(h.world.tick);
  });

  test("Boundary A3: BUILD footprint validity ghost rejects map edges and solid-wall tiles without emitting invalid placement", () => {
    const raws = createStarterRawRegistry();
    const h = createTestDiorama({
      raws,
      layers: [["########", "#......#", "#..##..#", "#......#", "########"]],
    });
    const session = createHeadlessUiSession({ raws, viewCols: 8, viewRows: 5 });
    const frame = session.publish(h.world, { camX: 4, camY: 2, camZ: 0 });

    // Enter BUILD mode and position cursor directly over solid wall / map edge (0,0)
    session.pressKey({ key: "b" }, frame);
    expect(session.ui.mode).toBe("BUILD");
    session.ui.cursorX = 0;
    session.ui.cursorY = 0;

    const geomEdge = session.renderFrame(frame);
    const ghostValid =
      getProp(session.ui, "buildFootprintValid") ??
      getProp(session.ui, "footprintValid") ??
      getProp(geomEdge, "buildFootprintValid");
    expect(ghostValid).toBe(false);

    // Attempting to place at blocked solid edge must NOT create a building on invalid walls
    const beforeCount = protocol.createReadonlyWorldView(h.world).listBuildings().length;
    const pressRes = session.pressKey({ key: "Enter" }, frame);
    for (const cmd of pressRes.commands) {
      if (cmd.kind === "PlaceBuilding") {
        stepAndAuditWorld(h.world, 1, [cmd]);
      }
    }
    expect(protocol.createReadonlyWorldView(h.world).listBuildings().length).toBe(beforeCount);

    // Direct PlaceBuilding command over solid rock does not violate invariants
    stepAndAuditWorld(h.world, 2, [
      { kind: "PlaceBuilding", workshopCode: "CARPENTER", x: 0, y: 0, z: 0 },
    ]);
    auditWorldInvariants(h.world);
  });

  test("Boundary A4: 'k' (Look) tile-stack cycling on empty tile, single-entity tile, and multi-entity stack wraps cleanly", () => {
    const raws = createStarterRawRegistry();
    const h = createTestDiorama({
      raws,
      layers: [["########", "#......#", "#......#", "#......#", "########"]],
    });
    // Single entity at (2, 1, 0), multi-entity stack at (4, 1, 0), empty floor at (6, 1, 0)
    h.dispatch({ kind: "SpawnDebugEntity", entityKind: "DWARF", x: 2, y: 1, z: 0 });
    h.dispatch({ kind: "SpawnDebugEntity", entityKind: "DWARF", x: 4, y: 1, z: 0 });
    h.dispatch({ kind: "SpawnDebugEntity", entityKind: "BOULDER", x: 4, y: 1, z: 0, count: 1 });
    h.dispatch({ kind: "SpawnDebugEntity", entityKind: "LOG", x: 4, y: 1, z: 0, count: 1 });
    stepAndAuditWorld(h.world, 1);

    const session = createHeadlessUiSession({ raws, viewCols: 8, viewRows: 5 });
    const frame = session.publish(h.world, { camX: 4, camY: 2, camZ: 0 });
    session.pressKey({ key: "k" }, frame);
    expect(session.ui.mode).toBe("LOOK");

    // 1. Empty tile (6, 1) — cycling must not throw or produce negative index
    session.ui.cursorX = 6;
    session.ui.cursorY = 1;
    session.pressKeys(["+", "-", "Tab"], frame);
    const emptyIdx =
      getNumberProp(session.ui, "lookStackIndex") ?? getNumberProp(session.ui, "cursorStackIndex");
    expect(emptyIdx).toBeDefined();
    expect(emptyIdx ?? -1).toBeGreaterThanOrEqual(0);

    // 2. Single-entity tile (2, 1) — stays valid on repeated cycles
    session.ui.cursorX = 2;
    session.ui.cursorY = 1;
    session.pressKeys(["+", "+", "-"], frame);
    const singleIdx =
      getNumberProp(session.ui, "lookStackIndex") ?? getNumberProp(session.ui, "cursorStackIndex");
    expect(singleIdx).toBe(0);

    // 3. Multi-entity stack at (4, 1) — advances and wraps cleanly
    session.ui.cursorX = 4;
    session.ui.cursorY = 1;
    session.pressKey({ key: "+" }, frame);
    const idx1 =
      getNumberProp(session.ui, "lookStackIndex") ?? getNumberProp(session.ui, "cursorStackIndex");
    expect(idx1).toBeGreaterThanOrEqual(1);
    session.pressKeys(["+", "+", "+", "+"], frame);
    const wrappedIdx =
      getNumberProp(session.ui, "lookStackIndex") ?? getNumberProp(session.ui, "cursorStackIndex");
    expect(wrappedIdx ?? -1).toBeGreaterThanOrEqual(0);
    session.renderFrame(frame);
  });

  test("Boundary A5: Fresh embark determinism and mid-run save/reload hash parity hold across independent runs", () => {
    const raws = createStarterRawRegistry();
    const w1 = generateEmbarkWorld({ width: 32, height: 32, depth: 32, seed: 90105, raws });
    const w2 = generateEmbarkWorld({ width: 32, height: 32, depth: 32, seed: 90105, raws });
    expect(hashWorld(w1)).toBe(hashWorld(w2));

    stepAndAuditWorld(w1, 25);
    stepAndAuditWorld(w2, 25);
    expect(hashWorld(w1)).toBe(hashWorld(w2));

    const parity = verifyWorldSaveLoadParity(w1, raws, 15);
    expect(parity.diverged).toBe(false);
    expect(parity.beforeHash).toBe(parity.afterReloadHash);
  });

  test("Boundary A6: d-t (CHOP_TREE) and d-p (GATHER_PLANT) on bare stone/open space without trees or shrubs do not crash or violate invariants", () => {
    assertContractEnum(DesignationFlag, "CHOP_TREE", 8);
    assertContractEnum(DesignationFlag, "GATHER_PLANT", 9);

    const raws = createStarterRawRegistry();
    const h = createTestDiorama({
      raws,
      layers: [["########", "#......#", "#..##..#", "#......#", "########"]],
    });
    h.dispatch({ kind: "SpawnDebugEntity", entityKind: "DWARF", x: 1, y: 1, z: 0 });

    const chopCmd = tryValidateCommand({
      kind: "DesignateBox",
      x0: 1,
      y0: 1,
      z0: 0,
      x1: 6,
      y1: 3,
      z1: 0,
      designation: 8,
    });
    const gatherCmd = tryValidateCommand({
      kind: "DesignateBox",
      x0: 1,
      y0: 1,
      z0: 0,
      x1: 6,
      y1: 3,
      z1: 0,
      designation: 9,
    });
    expect(chopCmd.ok).toBe(true);
    expect(gatherCmd.ok).toBe(true);

    if (chopCmd.ok && chopCmd.command.kind === "DesignateBox") {
      stepAndAuditWorld(h.world, 10, [chopCmd.command]);
    }
    if (gatherCmd.ok && gatherCmd.command.kind === "DesignateBox") {
      stepAndAuditWorld(h.world, 10, [gatherCmd.command]);
    }

    const view = protocol.createReadonlyWorldView(h.world);
    const dwarves = view.listUnits().filter((u) => u.faction === UnitFaction.CITIZEN);
    expect(dwarves.length).toBe(1);
    auditWorldInvariants(h.world);
  });
});
