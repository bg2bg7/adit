import { describe, expect, test } from "bun:test";
import { auditCivInvariants } from "@adit/civ-core";
import { isCivCommand, isSimCommand } from "@adit/protocol";
import { auditWorldInvariants, ItemStockFlag, ZoneRole } from "@adit/sim-core";
import {
  assertContractEnum,
  getNumberProp,
  getProp,
  tryValidateCommand,
} from "../harness/contract-probe";
import {
  createTestCivWorld,
  createTestEmbark,
  stepAndAuditCivDays,
  stepAndAuditWorld,
  verifyCivSaveLoadParity,
  verifyWorldSaveLoadParity,
} from "../harness/sim-driver";
import { createHeadlessUiSession } from "../harness/ui-driver";

describe("Tier 4 Scenario 4 — 5-Year Regional Trade, Frontier Sponsorship, Faith & Justice", () => {
  test("Coupled civ-core + fortress macro-trade, 4-bucket growth, frontier sponsorship, orthopraxic religion, and proportional justice", () => {
    // 1. Generate regional civ-core world and verify 4 growth buckets + CivEdge availabilityMask/transitCost
    const civ = createTestCivWorld({ seed: 44004, nodeCount: 56 });
    expect(getProp(civ.nodes, "subsistenceBucket")).toBeInstanceOf(Int32Array);
    expect(getProp(civ.nodes, "industryBucket")).toBeInstanceOf(Int32Array);
    expect(getProp(civ.nodes, "luxuryCultureBucket")).toBeInstanceOf(Int32Array);
    expect(getProp(civ.nodes, "infrastructureBucket")).toBeInstanceOf(Int32Array);
    expect(getProp(civ.nodes, "nodeTier")).toBeInstanceOf(Uint8Array);
    expect(getNumberProp(civ.edges[0], "availabilityMask")).toBeDefined();
    expect(getNumberProp(civ.edges[0], "transitCost")).toBeDefined();

    // 2. Sponsor frontier mine and step multi-season macro world
    const sponsorCmd = tryValidateCommand({
      kind: "SponsorFrontierMine",
      nodeId: 2,
      picksDelivered: 12,
      drinkDelivered: 24,
    });
    expect(sponsorCmd.ok).toBe(true);
    if (sponsorCmd.ok && isCivCommand(sponsorCmd.command)) {
      stepAndAuditCivDays(civ, 180, [sponsorCmd.command], 15);
    } else {
      stepAndAuditCivDays(civ, 180, [], 15);
    }
    const civParity = verifyCivSaveLoadParity(civ, 10);
    expect(civParity.diverged).toBe(false);

    // 3. Configure fortress Trade Zone + FOR_EXPORT stockpile + SetTradePolicy + dual-pane 't' UI
    assertContractEnum(ZoneRole, "TRADE_ZONE", 12);
    expect(ItemStockFlag.FOR_EXPORT).toBe(1);

    const { raws, world } = createTestEmbark({ width: 32, height: 32, depth: 32, seed: 44004 });
    const tradeZoneCmd = tryValidateCommand({
      kind: "CreateZone",
      x0: 12,
      y0: 12,
      z0: 16,
      x1: 15,
      y1: 15,
      z1: 16,
      role: 12,
    });
    const policyCmd = tryValidateCommand({
      kind: "SetTradePolicy",
      itemClass: "CRAFTS",
      autoExportAbove: 15,
      autoImportBelow: 4,
    });
    expect(tradeZoneCmd.ok).toBe(true);
    expect(policyCmd.ok).toBe(true);

    if (tradeZoneCmd.ok && isSimCommand(tradeZoneCmd.command)) {
      stepAndAuditWorld(world, 5, [tradeZoneCmd.command]);
    }
    if (policyCmd.ok && isSimCommand(policyCmd.command)) {
      stepAndAuditWorld(world, 15, [policyCmd.command]);
    }

    // 4. Verify tradeLedger, pantheon, and proportional justice walletByUnit & IssueFine in snapshot & UI
    const session = createHeadlessUiSession({ raws, viewCols: 32, viewRows: 24 });
    const frame = session.publish(world);
    expect(getProp(frame.meta, "tradeLedger")).toBeDefined();
    expect(getProp(frame.meta, "pantheon")).toBeDefined();
    expect(getProp(world.units, "walletByUnit") ?? getProp(world, "walletByUnit")).toBeDefined();
    const fineCmd = tryValidateCommand({
      kind: "IssueFine",
      unitId: 1,
      amount: 25,
    });
    expect(fineCmd.ok).toBe(true);

    session.pressKey({ key: "t" }, frame);
    expect(String(session.ui.mode)).toBe("TRADE");
    session.renderFrame(frame);

    const worldParity = verifyWorldSaveLoadParity(world, raws, 10);
    expect(worldParity.diverged).toBe(false);
    auditCivInvariants(civ);
    auditWorldInvariants(world);
  }, 30_000);
});
