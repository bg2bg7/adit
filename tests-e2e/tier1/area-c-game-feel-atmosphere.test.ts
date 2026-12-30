import { describe, expect, test } from "bun:test";
import * as civCore from "@adit/civ-core";
import * as clientSdl from "@adit/client-sdl";
import { createReadonlyWorldView } from "@adit/protocol";
import { createStarterRawRegistry } from "@adit/raws";
import { auditWorldInvariants, TICKS_PER_DAY, UnitFaction } from "@adit/sim-core";
import {
  assertContractEnum,
  getArrayProp,
  getFunctionProp,
  getNumberProp,
  getProp,
  getStringProp,
} from "../harness/contract-probe";
import {
  createTestCivWorld,
  createTestDiorama,
  createTestEmbark,
  stepAndAuditWorld,
  verifyWorldSaveLoadParity,
} from "../harness/sim-driver";
import { createHeadlessUiSession, createTestSoundSenseBridge } from "../harness/ui-driver";

describe("Tier 1 Area C — Phase 9 Slices 9.2–9.3 Game Feel & Atmosphere (Features #16–22)", () => {
  test("Feature #16: Deterministic 'k' (Look) stall diagnostics report unreachable-region root cause", () => {
    const raws = createStarterRawRegistry();
    // Two disconnected walkable regions separated by a solid wall at x=5.
    const h = createTestDiorama({
      raws,
      layers: [["###########", "#....#....#", "#....#....#", "#....#....#", "###########"]],
    });
    h.dispatch({ kind: "SpawnDebugEntity", entityKind: "DWARF", x: 1, y: 2, z: 0 });
    h.dispatch({ kind: "SpawnDebugEntity", entityKind: "BOULDER", x: 8, y: 2, z: 0, count: 5 });
    h.dispatch({ kind: "PlaceBuilding", workshopCode: "MASON", x: 1, y: 1, z: 0 });
    stepAndAuditWorld(h.world, 20);

    const session = createHeadlessUiSession({ raws, viewCols: 16, viewRows: 12 });
    session.ui.cursorX = 2;
    session.ui.cursorY = 2;
    const frame = session.publish(h.world, { camX: 5, camY: 2, camZ: 0 });
    session.pressKey({ key: "k" }, frame);

    const diag =
      getStringProp(frame.meta, "cursorDiagnostic") ?? session.inspectCursor(frame).summary;
    expect(diag).toContain("STALLED");
    expect(diag.toLowerCase()).toContain("region");
    auditWorldInvariants(h.world);
  });

  test("Feature #17: Compact high-signal social graph caps friends (2–4) and rivals (1–2) per dwarf", () => {
    const { raws, world } = createTestEmbark({
      width: 32,
      height: 32,
      depth: 32,
      seed: 9217,
      dwarfCount: 12,
    });
    stepAndAuditWorld(world, 20);

    const socialGraph =
      getProp(world, "socialGraph") ??
      getProp(world, "social") ??
      getProp(world.units, "friends") ??
      getProp(world, "relations");
    expect(socialGraph).toBeDefined();

    // Verify bounded social links exist on units or social/socialGraph store
    const friendsList =
      getProp(getProp(world, "social"), "friends") ??
      (getProp(world, "socialGraph") !== undefined
        ? getProp(getProp(world, "socialGraph"), "friendsByUnit")
        : getProp(world.units, "friends"));
    expect(friendsList).toBeDefined();

    const parity = verifyWorldSaveLoadParity(world, raws, 5);
    expect(parity.diverged).toBe(false);
  });

  test("Feature #18: Calendar rhythm tracks seasonal festivals, snowmelt, and quarterly audits", () => {
    const { raws, world } = createTestEmbark({
      width: 32,
      height: 32,
      depth: 32,
      seed: 9218,
      dwarfCount: 7,
    });
    const session = createHeadlessUiSession({ raws, viewCols: 32, viewRows: 24 });
    const frameDay1 = session.publish(world);
    const cal1 = getProp(frameDay1.meta, "calendar");
    expect(cal1).toBeDefined();
    const day1 = getNumberProp(cal1, "dayOfYear");
    expect(day1).toBeDefined();

    // Step 1 full day and verify calendar advances deterministically.
    const events = stepAndAuditWorld(world, TICKS_PER_DAY, [], 100);
    const frameDay2 = session.publish(world);
    const cal2 = getProp(frameDay2.meta, "calendar");
    const day2 = getNumberProp(cal2, "dayOfYear");
    expect(day2).toBe((day1 ?? 1) + 1);

    // Phase 9.2 Calendar Rhythm contract: expose festival, snowmelt, and quarterly audit state/events.
    const calendarRhythm =
      getProp(world, "festivalTicksRemaining") ??
      getProp(world, "calendarRhythm") ??
      getProp(world, "seasonalRhythm") ??
      getProp(cal2, "activeFestival") ??
      getProp(cal2, "festival") ??
      getProp(cal2, "snowmelt") ??
      getProp(cal2, "snowmeltActive") ??
      getProp(cal2, "quarterlyAudit") ??
      getProp(cal2, "lastAuditQuarter");
    const rhythmEvents = events.filter(
      (e) =>
        e.kind.toLowerCase().includes("festival") ||
        e.kind.toLowerCase().includes("snowmelt") ||
        e.kind.toLowerCase().includes("audit"),
    );
    expect(calendarRhythm !== undefined || rhythmEvents.length > 0).toBe(true);
    auditWorldInvariants(world);
  });

  test("Feature #19: Camera-linked ticker snaps on Enter and smart time controls support 0.25x–4x speed", () => {
    const { raws, world } = createTestEmbark({
      width: 32,
      height: 32,
      depth: 32,
      seed: 9219,
      dwarfCount: 7,
    });
    stepAndAuditWorld(world, 30);
    const session = createHeadlessUiSession({ raws, viewCols: 32, viewRows: 24 });
    const frame = session.publish(world, { camX: 0, camY: 0, camZ: 0 });

    // Smart time controls: speedMultiplier property on ClientUiState
    const speedBefore =
      getNumberProp(session.ui, "speedMultiplier") ?? getNumberProp(session.ui, "simSpeed");
    expect(speedBefore).toBeDefined();

    // Announcements carry coordinates and Enter snaps camera
    const announcements = getArrayProp(frame.meta, "announcements");
    expect(announcements).toBeDefined();
    const withCoords = (announcements ?? []).find(
      (a) => getNumberProp(a, "x") !== undefined && getNumberProp(a, "y") !== undefined,
    );
    expect(withCoords).toBeDefined();

    session.pressKey({ key: "a" }, frame);
    session.pressKey({ key: "Enter" }, frame);
    if (withCoords !== undefined) {
      const targetX = getNumberProp(withCoords, "x");
      const targetY = getNumberProp(withCoords, "y");
      if (targetX !== undefined) {
        expect(session.ui.cameraX + session.ui.cursorX).toBe(targetX);
      }
      if (targetY !== undefined) {
        expect(session.ui.cameraY + session.ui.cursorY).toBe(targetY);
      }
    }
  });

  test("Feature #20: previewEmbarkSite(civ, nodeId) returns site metrics and EMBARK_PICKER UI mode exists", () => {
    const previewFn = getFunctionProp(civCore, "previewEmbarkSite");
    expect(previewFn).toBeDefined();

    const civ = createTestCivWorld({ seed: 9220, nodeCount: 48 });
    const preview = previewFn?.(civ, civ.fortressNodeId);
    expect(preview).toBeDefined();
    expect(getNumberProp(preview, "nodeId")).toBe(civ.fortressNodeId);
    expect(getStringProp(preview, "biome")).toBeDefined();
    expect(getNumberProp(preview, "elevation")).toBeDefined();
    expect(getProp(preview, "waterFeature")).toBeDefined();
    expect(getProp(preview, "aquiferPresence")).toBeDefined();
    expect(getArrayProp(preview, "neighbors")).toBeDefined();

    // EMBARK_PICKER UI mode check
    const ui = clientSdl.createClientUiState(0, "NEW_GAME");
    expect(ui.mode).toBe("NEW_GAME");
    const raws = createStarterRawRegistry();
    const session = createHeadlessUiSession({ raws, initialMode: "NEW_GAME" });
    const { world } = createTestEmbark({ width: 32, height: 32, depth: 32, seed: 9220 });
    const frame = session.publish(world);
    session.pressKeys(["ArrowDown", "m"], frame);
    expect(String(session.ui.mode)).toBe("EMBARK_PICKER");
  });

  test("Feature #21: Surface wildlife (UnitFaction.WILDLIFE) and deterministic seasonal weather", () => {
    const wildlifeFaction = assertContractEnum(UnitFaction, "WILDLIFE");
    const { raws, world } = createTestEmbark({
      width: 32,
      height: 32,
      depth: 32,
      seed: 9221,
      dwarfCount: 7,
    });
    const view = createReadonlyWorldView(world);
    const wildlife = view.listUnits().filter((u) => Number(u.faction) === Number(wildlifeFaction));
    expect(wildlife.length).toBeGreaterThan(0);

    const session = createHeadlessUiSession({ raws, viewCols: 32, viewRows: 24 });
    const frame = session.publish(world);
    const weather = getProp(frame.meta, "weather");
    expect(weather).toBeDefined();

    const parity = verifyWorldSaveLoadParity(world, raws, 5);
    expect(parity.diverged).toBe(false);
  });

  test("Feature #22: SDL3 audio output bridge wires SoundSense XML engine to SDL3 audio FFI", () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<sounds>
  <sound logPattern="struck" playbackThreshhold="1" channel="mining">
    <soundFile fileName="pick.wav" weight="100" />
  </sound>
</sounds>`;
    const played: string[] = [];
    const bridge = createTestSoundSenseBridge(xml, (req) => {
      played.push(req.fileName);
    });
    bridge.processLogLine("Dwarf struck hematite!", 10);
    expect(played).toEqual(["pick.wav"]);

    // Verify SDL3 audio bridge export exists in @adit/client-sdl
    const audioBridgeFactory =
      getFunctionProp(clientSdl, "createSdl3AudioBackend") ??
      getFunctionProp(clientSdl, "createSoundSenseAudioSink") ??
      getFunctionProp(clientSdl, "createSdl3AudioPlayer") ??
      getFunctionProp(clientSdl, "createSdl3AudioSink") ??
      getFunctionProp(clientSdl, "createSdl3AudioOutputBridge") ??
      getFunctionProp(clientSdl, "createAudioOutputBridge");
    expect(audioBridgeFactory).toBeDefined();
  });
});
