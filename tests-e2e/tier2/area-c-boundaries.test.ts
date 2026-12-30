import { describe, expect, test } from "bun:test";
import * as civCore from "@adit/civ-core";
import { asUnitId, createStarterRawRegistry } from "@adit/raws";
import { auditWorldInvariants, getUnitSocialBonds } from "@adit/sim-core";
import { getFunctionProp, getNumberProp, getProp, getStringProp } from "../harness/contract-probe";
import {
  createTestCivWorld,
  createTestDiorama,
  createTestEmbark,
  stepAndAuditWorld,
} from "../harness/sim-driver";
import { createHeadlessUiSession, createTestSoundSenseBridge } from "../harness/ui-driver";

describe("Tier 2 Area C — Boundary & Corner Cases (Phase 9 Slices 9.2–9.3 Game Feel & Atmosphere)", () => {
  test("Boundary C1: 'k' stall diagnostics distinguish disconnected WalkableRegion vs healthy non-stalled tile", () => {
    const raws = createStarterRawRegistry();
    // Two chambers separated by solid wall: dwarf on left (4,2), MASON 3x3 at (1,1), unreachable boulders on right (8,2)
    const h = createTestDiorama({
      raws,
      layers: [["###########", "#....##...#", "#....##...#", "#....##...#", "###########"]],
    });
    h.dispatch({ kind: "SpawnDebugEntity", entityKind: "DWARF", x: 4, y: 2, z: 0 });
    h.dispatch({ kind: "SpawnDebugEntity", entityKind: "BOULDER", x: 8, y: 2, z: 0, count: 4 });
    h.dispatch({ kind: "PlaceBuilding", workshopCode: "MASON", x: 1, y: 1, z: 0 });
    stepAndAuditWorld(h.world, 25);

    const session = createHeadlessUiSession({ raws, viewCols: 11, viewRows: 5 });

    // Inspecting the stalled workshop tile (2, 2) must report a diagnostic reason
    session.ui.cursorX = 2;
    session.ui.cursorY = 2;
    const stallFrame = session.publish(h.world, { camX: 0, camY: 0, camZ: 0 });
    const stallInspection = session.inspectCursor(stallFrame);
    const stallDiag =
      getProp(stallInspection, "diagnostic") ??
      getProp(stallInspection, "stallDiagnostic") ??
      getProp(stallFrame.meta, "cursorDiagnostic");
    expect(stallDiag).toBeDefined();
    expect(String(stallDiag)).toContain("STALLED");

    // Inspecting an empty healthy floor tile (4, 3) should NOT report a false unreachable stall
    session.ui.cursorX = 4;
    session.ui.cursorY = 3;
    const healthyFrame = session.publish(h.world, { camX: 0, camY: 0, camZ: 0 });
    const healthyInspection = session.inspectCursor(healthyFrame);
    const healthyReason =
      getStringProp(
        getProp(healthyInspection, "diagnostic") ?? getProp(healthyInspection, "stallDiagnostic"),
        "reason",
      ) ?? healthyFrame.meta.cursorDiagnostic;
    expect(healthyReason ?? "").not.toContain("UNREACHABLE");
    expect(healthyFrame.meta.cursorDiagnostic).toBeUndefined();
    auditWorldInvariants(h.world);
  });

  test("Boundary C2: Compact social graph keeps per-unit friend/rival counts strictly bounded even with 40+ dwarves", () => {
    const { world } = createTestEmbark({
      width: 32,
      height: 32,
      depth: 32,
      seed: 92002,
      dwarfCount: 40,
    });
    stepAndAuditWorld(world, 60);

    // Compact social graph contract: bounded 2–4 friends and 1–2 rivals per unit (no N^2 bloat)
    const socialGraph =
      getProp(world, "social") ?? getProp(world, "socialGraph") ?? getProp(world, "socialLinks");
    expect(socialGraph).toBeDefined();

    // Verify per-unit bounds and O(N) total degree (strictly <= N * 10, never N*(N-1)/2 = 780+)
    let edgeCount = 0;
    for (let id = 1; id < world.units.nextId; id++) {
      const bonds = getUnitSocialBonds(world, asUnitId(id));
      expect(bonds.friends.length).toBeLessThanOrEqual(4);
      expect(bonds.rivals.length).toBeLessThanOrEqual(2);
      expect(bonds.family.length).toBeLessThanOrEqual(2);
      edgeCount += bonds.friends.length + bonds.rivals.length + bonds.family.length;
    }
    expect(edgeCount).toBeGreaterThan(0);
    expect(edgeCount).toBeLessThanOrEqual(40 * 10);
    auditWorldInvariants(world);
  });

  test("Boundary C3: Smart time controls clamp speed multipliers (0.25x..4x), support single-step while paused, and handle coordinate-less announcements safely", () => {
    const raws = createStarterRawRegistry();
    const h = createTestDiorama({
      raws,
      layers: [["########", "#......#", "#......#", "########"]],
    });
    const session = createHeadlessUiSession({ raws, viewCols: 8, viewRows: 4 });
    const frame = session.publish(h.world, { camX: 4, camY: 2, camZ: 0, paused: true });

    // Verify speedMultiplier field exists on ClientUiState and clamps within [0.25, 4]
    const initialSpeed =
      getNumberProp(session.ui, "speedMultiplier") ?? getNumberProp(session.ui, "timeScale");
    expect(initialSpeed).toBeDefined();

    // Press slow-down repeatedly; must clamp >= 0.25
    session.pressKeys(["[", "[", "[", "[", "["], frame);
    const minSpeed =
      getNumberProp(session.ui, "speedMultiplier") ?? getNumberProp(session.ui, "timeScale");
    expect(minSpeed).toBeDefined();
    if (minSpeed !== undefined) {
      expect(minSpeed).toBeGreaterThanOrEqual(0.25);
    }

    // Press speed-up repeatedly; must clamp <= 4
    session.pressKeys(["]", "]", "]", "]", "]", "]"], frame);
    const maxSpeed =
      getNumberProp(session.ui, "speedMultiplier") ?? getNumberProp(session.ui, "timeScale");
    expect(maxSpeed).toBeDefined();
    if (maxSpeed !== undefined) {
      expect(maxSpeed).toBeLessThanOrEqual(4);
    }

    // Single-step key '.' while paused must emit a step action without throwing
    const stepRes = session.pressKey({ key: "." }, frame);
    expect(stepRes.actions.length + stepRes.commands.length).toBeGreaterThan(0);

    // Pressing Enter in ANNOUNCEMENTS mode when no coordinates exist must not crash or produce NaN camera
    session.pressKey({ key: "a" }, frame);
    session.pressKey({ key: "Enter" }, frame);
    expect(Number.isFinite(session.ui.cameraX)).toBe(true);
    expect(Number.isFinite(session.ui.cameraY)).toBe(true);
    expect(Number.isFinite(session.ui.cameraZ)).toBe(true);
  });

  test("Boundary C4: previewEmbarkSite(civ, invalidNodeId) rejects out-of-range and negative node IDs cleanly", () => {
    const previewFn = getFunctionProp(civCore, "previewEmbarkSite");
    expect(previewFn).toBeDefined();

    const civ = createTestCivWorld({ seed: 92004, nodeCount: 40 });
    if (previewFn) {
      for (const badNodeId of [-1, 999_999, Number.NaN]) {
        let threw = false;
        let result: unknown;
        try {
          result = previewFn(civ, badNodeId);
        } catch {
          threw = true;
        }
        // Contract: must either throw a clean error or return null/undefined — never bogus data
        expect(threw || result === null || result === undefined).toBe(true);
      }
    }
  });

  test("Boundary C5: SoundSense audio bridge handles malformed XML, empty zero-rule pack, and high-frequency event bursts safely", () => {
    // 1. Empty zero-rule pack
    const played: string[] = [];
    const emptyBridge = createTestSoundSenseBridge("<sounds></sounds>", (req) => {
      played.push(req.fileName);
    });
    emptyBridge.processLogLine("A dwarf mined granite.", 1);
    expect(played.length).toBe(0);

    // 2. Malformed XML must not crash the process
    const malformedBridge = createTestSoundSenseBridge(
      '<sounds><sound logPattern="unclosed',
      (req) => {
        played.push(req.fileName);
      },
    );
    expect(malformedBridge).toBeDefined();

    // 3. High-frequency burst on a matching rule must not throw and must strictly throttle duplicates
    const sameTickPlayed: string[] = [];
    const burstXml = `<sounds><sound logPattern="mined" playbackThreshold="10" concurrency="1"><soundFile fileName="pick.ogg" weight="100" /></sound></sounds>`;
    const sameTickBridge = createTestSoundSenseBridge(burstXml, (req) => {
      sameTickPlayed.push(req.fileName);
    });
    for (let i = 0; i < 100; i++) {
      sameTickBridge.processLogLine("A dwarf mined granite.", 1);
    }
    expect(sameTickPlayed.length).toBe(1);

    const burstPlayed: string[] = [];
    const burstBridge = createTestSoundSenseBridge(burstXml, (req) => {
      burstPlayed.push(req.fileName);
    });
    for (let t = 1; t <= 100; t++) {
      burstBridge.processLogLine("A dwarf mined granite.", t);
    }
    expect(burstPlayed.length).toBeGreaterThan(0);
    expect(burstPlayed.length).toBeLessThan(20);
  });
});
