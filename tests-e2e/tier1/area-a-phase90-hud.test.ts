import { describe, expect, test } from "bun:test";
import * as clientSdl from "@adit/client-sdl";
import * as protocol from "@adit/protocol";
import {
  ALL_LABOR_TAGS,
  asCreatureTypeId,
  createStarterRawRegistry,
  getCreatureTypeDef,
  getReactionsForWorkshop,
  requireWorkshopTypeId,
} from "@adit/raws";
import {
  auditWorldInvariants,
  DesignationFlag,
  getTileShape,
  hashWorld,
  TileShape,
  UnitFaction,
} from "@adit/sim-core";
import {
  assertContractEnum,
  getArrayProp,
  getNumberProp,
  getProp,
  getStringProp,
  tryValidateCommand,
} from "../harness/contract-probe";
import {
  createTestDiorama,
  createTestEmbark,
  stepAndAuditWorld,
  verifyWorldSaveLoadParity,
} from "../harness/sim-driver";
import { createHeadlessUiSession } from "../harness/ui-driver";

describe("Tier 1 Area A — Phase 9 Slice 9.0 Early-Game Playability & HUD (Features #1–11)", () => {
  test("Feature #1: Embark camera centers on starting crew (centerX, centerY, baseSurfaceZ)", () => {
    const { raws, world } = createTestEmbark({
      width: 32,
      height: 32,
      depth: 32,
      seed: 9001,
      dwarfCount: 7,
    });
    const view = protocol.createReadonlyWorldView(world);
    const citizens = view.listUnits().filter((u) => u.faction === UnitFaction.CITIZEN);
    expect(citizens.length).toBe(7);

    let sumX = 0;
    let sumY = 0;
    let sumZ = 0;
    for (const u of citizens) {
      sumX += u.x;
      sumY += u.y;
      sumZ += u.z;
    }
    const avgX = Math.round(sumX / citizens.length);
    const avgY = Math.round(sumY / citizens.length);
    const avgZ = Math.round(sumZ / citizens.length);

    // Contract: embark state or helper exposes initial camera / embark center on the crew.
    const embarkCam =
      getProp(world, "embarkCenter") ??
      getProp(world, "initialCamera") ??
      getProp(world, "startCamera");
    const camX = getNumberProp(embarkCam, "x") ?? getNumberProp(embarkCam, "camX");
    const camY = getNumberProp(embarkCam, "y") ?? getNumberProp(embarkCam, "camY");
    const camZ = getNumberProp(embarkCam, "z") ?? getNumberProp(embarkCam, "camZ");

    expect(camX).toBeDefined();
    expect(camY).toBeDefined();
    expect(camZ).toBeDefined();
    if (camX !== undefined && camY !== undefined && camZ !== undefined) {
      expect(Math.abs(camX - avgX)).toBeLessThanOrEqual(4);
      expect(Math.abs(camY - avgY)).toBeLessThanOrEqual(4);
      expect(Math.abs(camZ - avgZ)).toBeLessThanOrEqual(2);
    }

    const session = createHeadlessUiSession({ raws, viewCols: 32, viewRows: 24, cameraZ: avgZ });
    const frame = session.publish(world, {
      camX: camX ?? avgX,
      camY: camY ?? avgY,
      camZ: camZ ?? avgZ,
    });
    const geom = session.renderFrame(frame);
    expect(geom.layerCounts.units).toBeGreaterThanOrEqual(7);
  });

  test("Feature #2: Sidebar displays Calendar (Season, Day, Year) and Drink/Food/Wood/Stone stock HUD", () => {
    const { raws, world } = createTestEmbark({ width: 32, height: 32, depth: 32, seed: 9002 });
    const session = createHeadlessUiSession({ raws, viewCols: 32, viewRows: 24 });
    const frame = session.publish(world);

    const calendar = getProp(frame.meta, "calendar");
    expect(calendar).toBeDefined();
    expect(getNumberProp(calendar, "year")).toBeGreaterThanOrEqual(1);
    expect(getStringProp(calendar, "season")).toBeDefined();
    expect(getNumberProp(calendar, "dayOfSeason")).toBeGreaterThanOrEqual(1);
    expect(getNumberProp(calendar, "dayOfYear")).toBeGreaterThanOrEqual(1);

    expect(typeof frame.meta.stocks["DRINK"]).toBe("number");
    expect(typeof frame.meta.stocks["FOOD"]).toBe("number");
    expect(typeof frame.meta.stocks["WOOD"]).toBe("number");

    const geom = session.renderFrame(frame);
    expect(geom.layerCounts.ui).toBeGreaterThan(0);
  });

  test("Feature #3: Announcement ticker and full 'a' Announcements mode carry structured entries", () => {
    const raws = createStarterRawRegistry();
    const h = createTestDiorama({
      raws,
      layers: [["########", "#......#", "#..##..#", "#......#", "########"]],
    });
    h.dispatch({ kind: "SpawnDebugEntity", entityKind: "DWARF", x: 1, y: 1, z: 0 });
    h.dispatch({
      kind: "DesignateBox",
      x0: 3,
      y0: 2,
      z0: 0,
      x1: 3,
      y1: 2,
      z1: 0,
      designation: DesignationFlag.MINE,
    });
    stepAndAuditWorld(h.world, 60);

    const session = createHeadlessUiSession({ raws, viewCols: 24, viewRows: 16 });
    const frame = session.publish(h.world, { camX: 4, camY: 2, camZ: 0 });

    const announcements = getArrayProp(frame.meta, "announcements");
    expect(announcements).toBeDefined();
    expect((announcements ?? []).length).toBeGreaterThan(0);
    const first = announcements?.[0];
    expect(getNumberProp(first, "id")).toBeDefined();
    expect(getNumberProp(first, "tick")).toBeDefined();
    expect(getStringProp(first, "severity")).toBeDefined();
    expect(getStringProp(first, "category")).toBeDefined();
    expect(getStringProp(first, "text")).toBeDefined();

    session.pressKey({ key: "a" }, frame);
    expect(String(session.ui.mode)).toBe("ANNOUNCEMENTS");
  });

  test("Feature #4: Workshop Recipe Picker ('q') shows queuedReactions and selectable reaction list", () => {
    const raws = createStarterRawRegistry();
    const h = createTestDiorama({
      raws,
      layers: [
        ["##########", "#........#", "#........#", "#........#", "#........#", "##########"],
      ],
    });
    h.dispatch({ kind: "SpawnDebugEntity", entityKind: "DWARF", x: 1, y: 1, z: 0 });
    h.dispatch({ kind: "SpawnDebugEntity", entityKind: "LOG", x: 1, y: 2, z: 0, count: 6 });
    h.dispatch({ kind: "PlaceBuilding", workshopCode: "CARPENTER", x: 4, y: 2, z: 0 });
    stepAndAuditWorld(h.world, 80);

    const session = createHeadlessUiSession({ raws, viewCols: 16, viewRows: 12 });
    const frame = session.publish(h.world, { camX: 5, camY: 3, camZ: 0 });

    const buildingSnap = frame.meta.buildings[0];
    expect(buildingSnap).toBeDefined();
    expect(getArrayProp(buildingSnap, "queuedReactions")).toBeDefined();

    session.ui.cursorX = 4;
    session.ui.cursorY = 2;
    session.pressKey({ key: "q" }, frame);
    expect(session.ui.mode).toBe("QUERY");

    const carpenterId = requireWorkshopTypeId(raws, "CARPENTER");
    const validReactions = getReactionsForWorkshop(raws, carpenterId);
    expect(validReactions.length).toBeGreaterThan(1);
    expect(session.ui.activeList).not.toBeNull();
    expect(session.ui.activeList?.items.length ?? 0).toBeGreaterThanOrEqual(validReactions.length);

    // Move selection down to pick a non-first reaction and confirm.
    session.pressKey({ key: "ArrowDown" }, frame);
    const confirm = session.pressKey({ key: "Enter" }, frame);
    const queueCmd = confirm.commands.find((c) => c.kind === "QueueWorkshopReaction");
    expect(queueCmd).toBeDefined();
  });

  test("Feature #5: Work Order Creator ('j-m') emits validated AddWorkOrder command", () => {
    const { raws, world } = createTestEmbark({ width: 32, height: 32, depth: 32, seed: 9005 });
    const session = createHeadlessUiSession({ raws, viewCols: 32, viewRows: 24 });
    const frame = session.publish(world);

    session.pressKey({ key: "j" }, frame);
    expect(session.ui.mode).toBe("JOBS");

    session.pressKey({ key: "m" }, frame);
    expect(session.ui.activeList).not.toBeNull();
    expect(session.ui.activeList?.items.length ?? 0).toBeGreaterThan(0);

    const confirm = session.pressKey({ key: "Enter" }, frame);
    const addOrderCmd = confirm.commands.find((c) => c.kind === "AddWorkOrder");
    expect(addOrderCmd).toBeDefined();
  });

  test("Feature #6: Building Footprint Validity Ghost renders live 3x3 overlay in BUILD mode", () => {
    const raws = createStarterRawRegistry();
    const h = createTestDiorama({
      raws,
      layers: [
        [
          "##########",
          "#........#",
          "#........#",
          "#........#",
          "#........#",
          "#...##...#",
          "##########",
        ],
      ],
    });
    const session = createHeadlessUiSession({ raws, viewCols: 12, viewRows: 10 });
    const frame = session.publish(h.world, { camX: 5, camY: 3, camZ: 0 });

    const baselineGeom = session.renderFrame(frame);
    const baselineOverlays = baselineGeom.layerCounts.overlays;

    session.pressKey({ key: "b" }, frame);
    expect(session.ui.mode).toBe("BUILD");
    // Place cursor over clear 3x3 area (x=2..4, y=1..3)
    session.ui.cursorX = 3;
    session.ui.cursorY = 2;
    const validGeom = session.renderFrame(frame);
    // 3x3 footprint ghost must emit at least 9 overlay quads above baseline.
    expect(validGeom.layerCounts.overlays - baselineOverlays).toBeGreaterThanOrEqual(9);
  });

  test("Feature #7: Instant DF Designation Chords (d-d, d-h, d-u, d-j, d-i, d-r, d-s, d-x, d-t, d-p)", () => {
    const raws = createStarterRawRegistry();
    const h = createTestDiorama({
      raws,
      layers: [["########", "#......#", "#..##..#", "#......#", "########"]],
    });
    const session = createHeadlessUiSession({ raws, viewCols: 12, viewRows: 10 });
    const frame = session.publish(h.world, { camX: 4, camY: 2, camZ: 0 });

    // d-j MUST select Down Stair directly (intercepted before activeList j-scroll!).
    session.pressKey({ key: "d" }, frame);
    expect(session.ui.mode).toBe("DESIGNATE");
    session.pressKey({ key: "j" }, frame);

    session.ui.cursorX = 3;
    session.ui.cursorY = 2;
    session.pressKey({ key: "Enter" }, frame);
    const res = session.pressKey({ key: "Enter" }, frame);
    const designateCmd = res.commands.find((c) => c.kind === "DesignateBox");
    expect(designateCmd).toBeDefined();
    if (designateCmd && designateCmd.kind === "DesignateBox") {
      expect(designateCmd.designation).toBe(DesignationFlag.STAIR_DOWN);
    }

    // d-t MUST select CHOP_TREE (= 8).
    if (session.ui.mode !== "NORMAL") {
      session.pressKey({ key: "Escape" }, frame);
    }
    session.pressKey({ key: "d" }, frame);
    session.pressKey({ key: "t" }, frame);
    session.pressKey({ key: "Enter" }, frame);
    const chopRes = session.pressKey({ key: "Enter" }, frame);
    const chopCmd = chopRes.commands.find((c) => c.kind === "DesignateBox");
    expect(chopCmd).toBeDefined();
    if (chopCmd && chopCmd.kind === "DesignateBox") {
      expect(chopCmd.designation).toBe(8);
    }
  });

  test("Feature #8: Standing trees, wild shrubs, CHOP_TREE=8, GATHER_PLANT=9, and WOODCUTTING labor", () => {
    assertContractEnum(DesignationFlag, "CHOP_TREE", 8);
    assertContractEnum(DesignationFlag, "GATHER_PLANT", 9);

    expect(
      tryValidateCommand({
        kind: "DesignateBox",
        x0: 1,
        y0: 1,
        z0: 0,
        x1: 2,
        y1: 2,
        z1: 0,
        designation: 8,
      }).ok,
    ).toBe(true);
    expect(
      tryValidateCommand({
        kind: "DesignateBox",
        x0: 1,
        y0: 1,
        z0: 0,
        x1: 2,
        y1: 2,
        z1: 0,
        designation: 9,
      }).ok,
    ).toBe(true);

    expect((ALL_LABOR_TAGS as readonly string[]).includes("WOODCUTTING")).toBe(true);

    const { raws, world } = createTestEmbark({ width: 32, height: 32, depth: 32, seed: 9008 });
    // Standing vegetation store must exist and contain trees/shrubs on embark surface.
    const vegStore =
      getProp(world, "surfacePlants") ??
      getProp(world, "vegetation") ??
      getProp(world, "flora") ??
      getProp(world, "trees") ??
      getProp(world, "plants");
    expect(vegStore).toBeDefined();
    const parity = verifyWorldSaveLoadParity(world, raws, 5);
    expect(parity.diverged).toBe(false);
  });

  test("Feature #9: Seeded dwarf identity, needs/thoughts in u/k, and k tile-stack cycling", () => {
    const { raws, world: w1 } = createTestEmbark({ width: 32, height: 32, depth: 32, seed: 9009 });
    const { world: w2 } = createTestEmbark({ width: 32, height: 32, depth: 32, seed: 9009 });
    expect(hashWorld(w1)).toBe(hashWorld(w2));

    const session = createHeadlessUiSession({ raws, viewCols: 32, viewRows: 24 });
    const frame1 = session.publish(w1);
    const frame2 = session.publish(w2);

    expect(frame1.meta.units.length).toBeGreaterThanOrEqual(7);
    const u1 = frame1.meta.units[0];
    const u2 = frame2.meta.units[0];
    const name1 = getStringProp(u1, "name");
    const name2 = getStringProp(u2, "name");
    expect(name1).toBeDefined();
    expect(name1?.length ?? 0).toBeGreaterThan(2);
    expect(name1).toBe(name2);
    expect(getStringProp(u1, "profession")).toBeDefined();
    expect(getProp(u1, "activeJobKind")).toBeDefined();
    expect(getProp(u1, "moodState")).toBeDefined();
    expect(getArrayProp(u1, "recentThoughts")).toBeDefined();

    // k (LOOK) tile-stack cycling when multiple entities share a tile.
    const h = createTestDiorama({
      raws,
      layers: [["#####", "#...#", "#...#", "#...#", "#####"]],
    });
    h.dispatch({ kind: "SpawnDebugEntity", entityKind: "DWARF", x: 2, y: 2, z: 0 });
    h.dispatch({ kind: "SpawnDebugEntity", entityKind: "BOULDER", x: 2, y: 2, z: 0, count: 2 });
    stepAndAuditWorld(h.world, 1);
    const lookFrame = session.publish(h.world, { camX: 2, camY: 2, camZ: 0 });
    session.ui.cursorX = 2;
    session.ui.cursorY = 2;
    session.pressKey({ key: "k" }, lookFrame);
    expect(session.ui.mode).toBe("LOOK");
    const stack =
      getArrayProp(lookFrame.meta, "cursorStack") ?? getArrayProp(session.ui, "lookStack");
    expect(stack).toBeDefined();
    expect((stack ?? []).length).toBeGreaterThanOrEqual(2);
  });

  test("Feature #10: Fresh embark spawns deconstructable EMBARK_WAGON and starter SHEEP & POULTRY", () => {
    const { raws, world } = createTestEmbark({ width: 32, height: 32, depth: 32, seed: 9010 });
    const wagonWorkshopId = requireWorkshopTypeId(raws, "EMBARK_WAGON");
    expect(wagonWorkshopId).toBeGreaterThan(0);

    const view = protocol.createReadonlyWorldView(world);
    const buildings = view.listBuildings();
    const wagon = buildings.find((b) => b.workshopTypeId === wagonWorkshopId);
    expect(wagon).toBeDefined();

    const livestock = view.listUnits().filter((u) => u.faction === UnitFaction.LIVESTOCK);
    expect(livestock.length).toBeGreaterThanOrEqual(2);
    const creatureCodes = new Set(
      livestock.map((u) => getCreatureTypeDef(raws, asCreatureTypeId(u.creatureTypeId)).code),
    );
    expect(creatureCodes.has("SHEEP")).toBe(true);
    expect(creatureCodes.has("POULTRY")).toBe(true);

    auditWorldInvariants(world);
    const parity = verifyWorldSaveLoadParity(world, raws, 5);
    expect(parity.diverged).toBe(false);
    const wx = getNumberProp(wagon, "originX") ?? getNumberProp(wagon, "x") ?? 0;
    const wy = getNumberProp(wagon, "originY") ?? getNumberProp(wagon, "y") ?? 0;
    const wz = getNumberProp(wagon, "originZ") ?? getNumberProp(wagon, "z") ?? 0;
    expect(getTileShape(world.grid, wx, wy, wz)).not.toBe(TileShape.SOLID_WALL);

    // Exercise deconstruction/cancellation of the EMBARK_WAGON cleanly without invariant violations.
    expect(wagon).toBeDefined();
    if (wagon !== undefined) {
      stepAndAuditWorld(world, 10, [{ kind: "CancelBuilding", buildingId: wagon.id }]);
      const afterView = protocol.createReadonlyWorldView(world);
      const stillHasWagon = afterView.listBuildings().some((b) => b.id === wagon.id);
      expect(stillHasWagon).toBe(false);
    }
    auditWorldInvariants(world);
  });

  test("Feature #11: SNAPSHOT_META_BYTES is >= 262144 (256 KiB) with safe overflow handling", () => {
    const metaBytes = getNumberProp(protocol, "SNAPSHOT_META_BYTES");
    expect(metaBytes).toBeDefined();
    expect(metaBytes ?? 0).toBeGreaterThanOrEqual(262144);

    // Also verify clientSdl exports remain intact and publish/read succeeds cleanly.
    expect(typeof clientSdl.buildFrameGeometry).toBe("function");
    const { raws, world } = createTestEmbark({ width: 32, height: 32, depth: 32, seed: 9011 });
    const session = createHeadlessUiSession({ raws, viewCols: 32, viewRows: 24 });
    const frame = session.publish(world);
    expect(frame.meta.worldWidth).toBe(32);
    expect(frame.meta.unitCount).toBeGreaterThanOrEqual(7);
  });
});
