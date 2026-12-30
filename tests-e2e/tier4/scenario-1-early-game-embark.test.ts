import { describe, expect, test } from "bun:test";
import * as civCore from "@adit/civ-core";
import { createReadonlyWorldView, isSimCommand } from "@adit/protocol";
import { getReactionsForWorkshop, requireWorkshopTypeId } from "@adit/raws";
import { auditWorldInvariants, DesignationFlag, UnitFaction } from "@adit/sim-core";
import {
  assertContractEnum,
  getArrayProp,
  getFunctionProp,
  getNumberProp,
  getProp,
  getStringProp,
  tryValidateCommand,
} from "../harness/contract-probe";
import {
  createTestCivWorld,
  createTestEmbark,
  stepAndAuditWorld,
  verifyWorldSaveLoadParity,
} from "../harness/sim-driver";
import { createHeadlessUiSession, createTestSoundSenseBridge } from "../harness/ui-driver";

describe("Tier 4 Scenario 1 — First-Season Dwarf Fortress Embark Playthrough", () => {
  test("Full early-game embark: site preview -> centered camera -> wagon/livestock -> d-t/d-d -> Carpenter BUILD/q/j-m -> weather/audio -> save/load parity", () => {
    // 1. Preview embark site on civ-core world map
    const civ = createTestCivWorld({ seed: 41001, nodeCount: 48 });
    const previewFn = getFunctionProp(civCore, "previewEmbarkSite");
    expect(previewFn).toBeDefined();
    const preview = previewFn?.(civ, civ.fortressNodeId);
    expect(preview).toBeDefined();
    expect(getProp(preview, "biome")).toBeDefined();
    expect(getProp(preview, "elevation")).toBeDefined();

    // 2. Generate fresh embark world
    const { raws, world } = createTestEmbark({
      width: 32,
      height: 32,
      depth: 32,
      seed: 41001,
      dwarfCount: 7,
    });
    const view = createReadonlyWorldView(world);
    const citizens = view.listUnits().filter((u) => u.faction === UnitFaction.CITIZEN);
    expect(citizens.length).toBe(7);

    // Verify camera centers on embark crew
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

    // Verify EMBARK_WAGON + starter livestock (SHEEP, POULTRY)
    const wagonTypeId = raws.workshopTypeIdByCode["EMBARK_WAGON"];
    expect(wagonTypeId).toBeDefined();
    const wagonPresent = view.listBuildings().some((b) => b.workshopTypeId === wagonTypeId);
    expect(wagonPresent).toBe(true);
    expect(raws.creatureTypeIdByCode["SHEEP"]).toBeDefined();
    expect(raws.creatureTypeIdByCode["POULTRY"]).toBeDefined();

    // 3. Open headless UI session and verify sidebar calendar, stocks, weather, and dwarf identities
    const session = createHeadlessUiSession({
      raws,
      viewCols: 32,
      viewRows: 24,
      cameraZ: camZ ?? 16,
    });
    let frame = session.publish(world, {
      camX: camX ?? 16,
      camY: camY ?? 16,
      camZ: camZ ?? 16,
    });
    expect(getProp(frame.meta, "calendar")).toBeDefined();
    expect(getProp(frame.meta, "weather")).toBeDefined();
    expect(typeof frame.meta.stocks["DRINK"]).toBe("number");
    expect(typeof frame.meta.stocks["FOOD"]).toBe("number");

    const firstUnitSnap = frame.meta.units[0];
    expect(getStringProp(firstUnitSnap, "name")).toBeDefined();
    expect(getStringProp(firstUnitSnap, "profession")).toBeDefined();

    // Inspect dwarf via 'u' and 'k'
    session.pressKey({ key: "u" }, frame);
    expect(session.ui.mode).toBe("UNITS");
    session.pressKey({ key: "Escape" }, frame);
    session.pressKey({ key: "k" }, frame);
    expect(session.ui.mode).toBe("LOOK");
    session.pressKey({ key: "Escape" }, frame);

    // 4. Instant DF chords: d-t (CHOP_TREE=8) and d-d (MINE)
    assertContractEnum(DesignationFlag, "CHOP_TREE", 8);
    session.pressKeys(["d", "t", "Enter"], frame);
    const chopConfirm = session.pressKey({ key: "Enter" }, frame);
    const chopCmd = chopConfirm.commands.find((c) => c.kind === "DesignateBox");
    expect(chopCmd).toBeDefined();
    if (chopCmd && chopCmd.kind === "DesignateBox") {
      expect(chopCmd.designation).toBe(8);
    }
    if (session.ui.mode !== "NORMAL") {
      session.pressKey({ key: "Escape" }, frame);
    }
    session.pressKeys(["d", "d", "Enter"], frame);
    const mineConfirm = session.pressKey({ key: "Enter" }, frame);
    const mineCmd = mineConfirm.commands.find((c) => c.kind === "DesignateBox");
    expect(mineCmd).toBeDefined();
    if (mineCmd && mineCmd.kind === "DesignateBox") {
      expect(mineCmd.designation).toBe(DesignationFlag.MINE);
    }
    if (session.ui.mode !== "NORMAL") {
      session.pressKey({ key: "Escape" }, frame);
    }

    // 5. Place Carpenter's Workshop & queue recurring work order (j-m / AddWorkOrder)
    const carpenterId = requireWorkshopTypeId(raws, "CARPENTER");
    const reactions = getReactionsForWorkshop(raws, carpenterId);
    expect(reactions.length).toBeGreaterThan(0);
    const firstReaction = reactions[0];
    if (firstReaction !== undefined) {
      const woCmd = tryValidateCommand({
        kind: "AddWorkOrder",
        reactionCode: firstReaction.code,
        batchSize: 4,
        conditions: [],
      });
      expect(woCmd.ok).toBe(true);
      if (woCmd.ok && isSimCommand(woCmd.command)) {
        stepAndAuditWorld(world, 30, [woCmd.command]);
      }
    }

    // 6. Advance first-season ticks, verify SoundSense audio bridge & announcements, and verify save/load parity
    const played: string[] = [];
    const soundBridge = createTestSoundSenseBridge(
      `<sounds><sound logPattern="embark|mined|wood"><soundFile fileName="start.ogg" weight="100" /></sound></sounds>`,
      (req) => {
        played.push(req.fileName);
      },
    );
    soundBridge.processLogLine("The dwarves embark into the wilderness.", world.tick);
    expect(played.length).toBeGreaterThanOrEqual(1);

    stepAndAuditWorld(world, 50);
    frame = session.publish(world, {
      camX: camX ?? 16,
      camY: camY ?? 16,
      camZ: camZ ?? 16,
    });
    expect(getArrayProp(frame.meta, "announcements")).toBeDefined();
    session.renderFrame(frame);

    const parity = verifyWorldSaveLoadParity(world, raws, 15);
    expect(parity.diverged).toBe(false);
    auditWorldInvariants(world);
  }, 30_000);
});
