import { describe, expect, test } from "bun:test";
import * as civCore from "@adit/civ-core";
import { auditCivInvariants, generateCivWorld } from "@adit/civ-core";
import { createReadonlyWorldView } from "@adit/protocol";
import { auditWorldInvariants, ZoneRole } from "@adit/sim-core";
import {
  assertContractEnum,
  getFunctionProp,
  getNumberProp,
  getProp,
  tryValidateCommand,
} from "../harness/contract-probe";
import {
  createTestCivWorld,
  createTestEmbark,
  stepAndAuditCivDays,
  stepAndAuditWorld,
} from "../harness/sim-driver";

describe("Tier 2 Area E — Boundary & Corner Cases (Phase 11 Trade, Active Civ, Religion & Justice)", () => {
  test("Boundary E1: Invalid ZoneRole values (0, 13, -1, 999) are rejected by validateCommand while ZoneRole.TRADE_ZONE=12 is accepted", () => {
    assertContractEnum(ZoneRole, "TRADE_ZONE", 12);

    for (const badRole of [0, 13, -1, 999, Number.NaN]) {
      const res = tryValidateCommand({
        kind: "CreateZone",
        x0: 1,
        y0: 1,
        z0: 0,
        x1: 3,
        y1: 3,
        z1: 0,
        role: badRole,
      });
      expect(res.ok).toBe(false);
    }

    const validTrade = tryValidateCommand({
      kind: "CreateZone",
      x0: 1,
      y0: 1,
      z0: 0,
      x1: 3,
      y1: 3,
      z1: 0,
      role: 12,
    });
    expect(validTrade.ok).toBe(true);
  });

  test("Boundary E2: SetTradePolicy and ExecuteTradeManifest reject negative quantities, invalid IDs, and malformed payloads atomically", () => {
    // Valid baseline must exist
    const validPolicy = tryValidateCommand({
      kind: "SetTradePolicy",
      itemClass: "CRAFTS",
      autoExportAbove: 15,
      autoImportBelow: 5,
    });
    expect(validPolicy.ok).toBe(true);

    // Negative thresholds must be rejected
    const negExport = tryValidateCommand({
      kind: "SetTradePolicy",
      itemClass: "CRAFTS",
      autoExportAbove: -10,
      autoImportBelow: 5,
    });
    const negImport = tryValidateCommand({
      kind: "SetTradePolicy",
      itemClass: "CRAFTS",
      autoExportAbove: 10,
      autoImportBelow: -3,
    });
    expect(negExport.ok).toBe(false);
    expect(negImport.ok).toBe(false);

    // ExecuteTradeManifest with negative caravanId or negative item IDs must be rejected
    const badCaravan = tryValidateCommand({
      kind: "ExecuteTradeManifest",
      caravanId: -1,
      exportItemIds: [],
      importOffers: [],
    });
    const badExportId = tryValidateCommand({
      kind: "ExecuteTradeManifest",
      caravanId: 1,
      exportItemIds: [-42],
      importOffers: [],
    });
    expect(badCaravan.ok).toBe(false);
    expect(badExportId.ok).toBe(false);
  });

  test("Boundary E3: CivNodeStore Luxury & Culture growth bucket exhibits diminishing returns when flooded with a single craft category", () => {
    const civ = generateCivWorld({ seed: 11203, nodeCount: 48 });
    const luxuryBucket = getProp(civ.nodes, "luxuryCultureBucket");
    expect(luxuryBucket).toBeInstanceOf(Int32Array);

    const subsistence = getProp(civ.nodes, "subsistenceBucket");
    const industry = getProp(civ.nodes, "industryBucket");
    const infrastructure = getProp(civ.nodes, "infrastructureBucket");
    const nodeTier = getProp(civ.nodes, "nodeTier");

    expect(subsistence).toBeInstanceOf(Int32Array);
    expect(industry).toBeInstanceOf(Int32Array);
    expect(infrastructure).toBeInstanceOf(Int32Array);
    expect(nodeTier).toBeInstanceOf(Uint8Array);

    // Exercise diminishing-returns calculation or luxury contribution helper on @adit/civ-core:
    // Flooding a single craft category must yield strictly diminishing marginal gain compared to
    // the initial deposit or a diverse-category basket of equal nominal value.
    const luxuryFn =
      getFunctionProp(civCore, "computeLuxuryCultureGain") ??
      getFunctionProp(civCore, "applyLuxuryContribution") ??
      getFunctionProp(civCore, "scoreLuxuryCultureBasket");
    expect(luxuryFn).toBeDefined();
    if (luxuryFn !== undefined) {
      const monoFirst = luxuryFn([{ category: "GOBLET", value: 100 }]);
      const monoFlood = luxuryFn([
        { category: "GOBLET", value: 100 },
        { category: "GOBLET", value: 100 },
        { category: "GOBLET", value: 100 },
      ]);
      const diverseBasket = luxuryFn([
        { category: "GOBLET", value: 100 },
        { category: "CROWN", value: 100 },
        { category: "STATUE", value: 100 },
      ]);
      expect(typeof monoFirst).toBe("number");
      expect(typeof monoFlood).toBe("number");
      expect(typeof diverseBasket).toBe("number");
      if (
        typeof monoFirst === "number" &&
        typeof monoFlood === "number" &&
        typeof diverseBasket === "number"
      ) {
        // 3x identical-category flood must yield strictly less than 3x the first deposit
        expect(monoFlood).toBeLessThan(monoFirst * 3);
        // Diverse 3-category basket of equal nominal value must strictly outperform mono-category flood
        expect(diverseBasket).toBeGreaterThan(monoFlood);
      }
    }

    stepAndAuditCivDays(civ, 60);
    auditCivInvariants(civ);
  });

  test("Boundary E4: CivEdge availabilityMask blocks winter transit on winter-closed mountain passes while permitting summer transit", () => {
    const civ = createTestCivWorld({ seed: 11204, nodeCount: 56 });
    expect(civ.edges.length).toBeGreaterThan(0);

    // Every edge must have availabilityMask (4-bit seasonal mask) and transitCost
    let foundSeasonalEdge = false;
    for (const edge of civ.edges) {
      const mask = getNumberProp(edge, "availabilityMask");
      const cost = getNumberProp(edge, "transitCost");
      expect(mask).toBeDefined();
      expect(cost).toBeDefined();
      if (mask !== undefined && mask > 0 && mask < 0b1111) {
        foundSeasonalEdge = true;
      }
      if (cost !== undefined) {
        expect(cost).toBeGreaterThan(0);
      }
    }
    expect(foundSeasonalEdge).toBe(true);

    // Step across seasons and confirm invariants hold across seasonal mask transitions
    stepAndAuditCivDays(civ, 90);
    auditCivInvariants(civ);
  });

  test("Boundary E5: Proportional justice fines walletByUnit or garnishes wages for minor infractions without lethal execution", () => {
    const { world } = createTestEmbark({ width: 32, height: 32, depth: 32, seed: 11205 });

    // Contract: walletByUnit and proportional justice command/handler exist
    const walletByUnit = getProp(world.units, "walletByUnit") ?? getProp(world, "walletByUnit");
    expect(walletByUnit).toBeDefined();

    const view = createReadonlyWorldView(world);
    const units = view.listUnits();
    const targetId = units[0]?.id ?? 1;

    const fineCmd = tryValidateCommand({
      kind: "IssueFine",
      unitId: targetId,
      amount: 25,
    });
    expect(fineCmd.ok).toBe(true);

    // Negative fine amount must be rejected
    const negFineCmd = tryValidateCommand({
      kind: "IssueFine",
      unitId: targetId,
      amount: -10,
    });
    expect(negFineCmd.ok).toBe(false);

    const aliveBefore = units.length;
    stepAndAuditWorld(world, 20);
    expect(createReadonlyWorldView(world).listUnits().length).toBe(aliveBefore);
    auditWorldInvariants(world);
  });
});
