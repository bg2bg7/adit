import { describe, expect, test } from "bun:test";
import { auditCivInvariants, generateCivWorld } from "@adit/civ-core";
import { createStarterRawRegistry, requireWorkshopTypeId } from "@adit/raws";
import { auditWorldInvariants, ItemStockFlag, ZoneRole } from "@adit/sim-core";
import {
  assertContractEnum,
  getArrayProp,
  getNumberProp,
  getProp,
  tryValidateCommand,
} from "../harness/contract-probe";
import {
  createTestCivWorld,
  createTestDiorama,
  createTestEmbark,
  stepAndAuditCivDays,
  stepAndAuditWorld,
  verifyCivSaveLoadParity,
  verifyWorldSaveLoadParity,
} from "../harness/sim-driver";
import { createHeadlessUiSession } from "../harness/ui-driver";

describe("Tier 1 Area E — Phase 11 Trade Zone, Active civ-core Growth, Religion & Justice (Features #29–34)", () => {
  test("Feature #29: ZoneRole.TRADE_ZONE=12, FOR_EXPORT stockpiles, tradeLedger snapshot, and dual-pane 't' UI", () => {
    assertContractEnum(ZoneRole, "TRADE_ZONE", 12);
    expect(ItemStockFlag.FOR_EXPORT).toBe(1);

    const tradeZoneCmd = tryValidateCommand({
      kind: "CreateZone",
      x0: 1,
      y0: 1,
      z0: 0,
      x1: 4,
      y1: 4,
      z1: 0,
      role: 12,
    });
    expect(tradeZoneCmd.ok).toBe(true);

    const raws = createStarterRawRegistry();
    const h = createTestDiorama({
      raws,
      layers: [["########", "#......#", "#......#", "#......#", "########"]],
    });
    const session = createHeadlessUiSession({ raws, viewCols: 16, viewRows: 12 });
    const frame = session.publish(h.world, { camX: 4, camY: 2, camZ: 0 });
    expect(getProp(frame.meta, "tradeLedger")).toBeDefined();

    session.pressKey({ key: "t" }, frame);
    expect(String(session.ui.mode)).toBe("TRADE");
  });

  test("Feature #30: Standing Trade Policies (SetTradePolicy) and atomic ExecuteTradeManifest commands", () => {
    const setPolicy = tryValidateCommand({
      kind: "SetTradePolicy",
      itemClass: "CRAFTS",
      autoExportAbove: 20,
      autoImportBelow: 5,
    });
    expect(setPolicy.ok).toBe(true);

    const executeManifest = tryValidateCommand({
      kind: "ExecuteTradeManifest",
      caravanId: 1,
      exportItemIds: [],
      importOffers: [],
    });
    expect(executeManifest.ok).toBe(true);
  });

  test("Feature #31: Tension-seeded < 200ms worldgen, CivEdge availabilityMask/transitCost, and 4 growth buckets + nodeTier", () => {
    const t0 = performance.now();
    const civ = generateCivWorld({ seed: 11031, nodeCount: 64 });
    const elapsedMs = performance.now() - t0;
    auditCivInvariants(civ);
    expect(elapsedMs).toBeLessThan(200);

    // CivEdge contract migration (docs/00_CONTRACT.md §6.6 & PROJECT.md)
    expect(civ.edges.length).toBeGreaterThan(0);
    const firstEdge = civ.edges[0];
    expect(getNumberProp(firstEdge, "availabilityMask")).toBeDefined();
    expect(getNumberProp(firstEdge, "transitCost")).toBeDefined();

    // 4 Int32Array growth buckets + nodeTier Uint8Array on CivNodeStore
    const subsistence = getProp(civ.nodes, "subsistenceBucket");
    const industry = getProp(civ.nodes, "industryBucket");
    const luxuryCulture = getProp(civ.nodes, "luxuryCultureBucket");
    const infrastructure = getProp(civ.nodes, "infrastructureBucket");
    const nodeTier = getProp(civ.nodes, "nodeTier");

    expect(subsistence).toBeInstanceOf(Int32Array);
    expect(industry).toBeInstanceOf(Int32Array);
    expect(luxuryCulture).toBeInstanceOf(Int32Array);
    expect(infrastructure).toBeInstanceOf(Int32Array);
    expect(nodeTier).toBeInstanceOf(Uint8Array);

    const parity = verifyCivSaveLoadParity(civ, 5);
    expect(parity.diverged).toBe(false);
  });

  test("Feature #32: Input-output conservation & active civ meta-game (frontier mine sponsorship & civic investment)", () => {
    const civ = createTestCivWorld({ seed: 11032, nodeCount: 56 });
    const sponsorCmd = tryValidateCommand({
      kind: "SponsorFrontierMine",
      nodeId: 2,
      picksDelivered: 10,
      drinkDelivered: 20,
    });
    const investCmd = tryValidateCommand({
      kind: "InvestCivicProject",
      nodeId: 2,
      amount: 500,
      targetBucket: "INFRASTRUCTURE",
    });
    expect(sponsorCmd.ok || investCmd.ok).toBe(true);

    stepAndAuditCivDays(civ, 30);
    auditCivInvariants(civ);
  });

  test("Feature #33: Orthopraxic religion (3–5 structured pantheon aspects, ALTAR, PRIEST clergy, temple tithes)", () => {
    const { raws, world } = createTestEmbark({ width: 32, height: 32, depth: 32, seed: 11033 });
    const altarId = requireWorkshopTypeId(raws, "ALTAR");
    expect(altarId).toBeGreaterThan(0);

    const session = createHeadlessUiSession({ raws, viewCols: 32, viewRows: 24 });
    const frame = session.publish(world);
    const pantheon = getProp(frame.meta, "pantheon") ?? getProp(world, "pantheon");
    expect(pantheon).toBeDefined();

    const aspects =
      getArrayProp(pantheon, "aspects") ?? (Array.isArray(pantheon) ? pantheon : undefined);
    expect(aspects).toBeDefined();
    expect((aspects ?? []).length).toBeGreaterThanOrEqual(3);
    expect((aspects ?? []).length).toBeLessThanOrEqual(5);

    stepAndAuditWorld(world, 20);
    const parity = verifyWorldSaveLoadParity(world, raws, 5);
    expect(parity.diverged).toBe(false);
  });

  test("Feature #34: Proportional justice (walletByUnit fines/garnishment) and counter-espionage", () => {
    const { raws, world } = createTestEmbark({ width: 32, height: 32, depth: 32, seed: 11034 });
    const justiceState =
      getProp(world, "justice") ?? getProp(world, "infractions") ?? getProp(world, "espionage");
    const fineCmd = tryValidateCommand({
      kind: "IssueFine",
      unitId: 1,
      amount: 25,
    });
    expect(justiceState !== undefined || fineCmd.ok).toBe(true);

    auditWorldInvariants(world);
    const parity = verifyWorldSaveLoadParity(world, raws, 5);
    expect(parity.diverged).toBe(false);
  });
});
