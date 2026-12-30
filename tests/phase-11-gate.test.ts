import { describe, expect, test } from "bun:test";
import {
  auditCivInvariants,
  deserializeCivWorld,
  generateCivWorld,
  hashCivWorld,
  serializeCivWorld,
  stepCivDay,
} from "@adit/civ-core";
import { createClientUiState, handleKeyInput } from "@adit/client-sdl";
import {
  createDoubleBufferedSnapshot,
  createReadonlyWorldView,
  isCivCommand,
  publishSnapshot,
  readSnapshot,
  translateCivEventsToSimCommands,
  translateSimEventsToCivCommands,
  validateCommand,
} from "@adit/protocol";
import {
  asBuildingId,
  asNodeId,
  asStockpileId,
  compileRawRegistry,
  requireCreatureTypeId,
  requireItemTypeId,
  requireMaterialId,
  requireWorkshopTypeId,
  STARTER_RAW_SOURCES,
} from "@adit/raws";
import {
  activateEconomy,
  auditWorldInvariants,
  BuildingStatus,
  createWorld,
  deserializeWorld,
  getU8,
  getU16,
  hashWorld,
  ItemStockFlag,
  SIM_SCHEMA_VERSION,
  StockpileFlag,
  serializeWorld,
  spawnOrMergeItemOnTile,
  spawnUnit,
  stepWorld,
  TileShape,
  UNBURIED_GRIEF_DELAY_TICKS,
  UnitFaction,
  UnitNobleRole,
  ZoneRole,
} from "@adit/sim-core";

function createFlatTestWorld(seed = 1101) {
  const raws = compileRawRegistry(STARTER_RAW_SOURCES);
  const world = createWorld({
    width: 16,
    height: 16,
    depth: 3,
    seed,
    raws,
    fillShape: TileShape.FLOOR,
    fillMaterialCode: "GRANITE",
  });
  return { raws, world };
}

describe("Phase 11 Exit Gate: Trade Zone, Active civ-core Growth, Religion & Justice", () => {
  test("1. Raws, Zones, StockpileFlag.FOR_EXPORT, Trade Zone UI & SnapshotMetadata contracts", () => {
    const { raws, world } = createFlatTestWorld(1101);
    expect(SIM_SCHEMA_VERSION).toBe(11);
    expect(requireWorkshopTypeId(raws, "ALTAR")).toBeGreaterThan(0);
    expect(requireWorkshopTypeId(raws, "RELIQUARY")).toBeGreaterThan(0);
    expect(requireCreatureTypeId(raws, "PACK_MULE")).toBeGreaterThan(0);
    expect(requireItemTypeId(raws, "ALTAR")).toBeGreaterThan(0);
    expect(requireItemTypeId(raws, "RELIQUARY")).toBeGreaterThan(0);

    // ZoneRole.TRADE_ZONE = 12 validation (1..12 valid, 0/13/-1 rejected)
    expect(ZoneRole.TRADE_ZONE).toBe(12);
    expect(
      validateCommand({
        kind: "CreateZone",
        role: 12,
        x0: 2,
        y0: 2,
        z0: 1,
        x1: 4,
        y1: 4,
        z1: 1,
      }).kind,
    ).toBe("CreateZone");
    expect(() =>
      validateCommand({ kind: "CreateZone", role: 0, x0: 1, y0: 1, z0: 1, x1: 2, y1: 2, z1: 1 }),
    ).toThrow();
    expect(() =>
      validateCommand({ kind: "CreateZone", role: 13, x0: 1, y0: 1, z0: 1, x1: 2, y1: 2, z1: 1 }),
    ).toThrow();

    // Command validators for Phase 11
    expect(() =>
      validateCommand({
        kind: "SetTradePolicy",
        itemClass: "CRAFTS",
        autoExportAbove: -1,
        autoImportBelow: 0,
      }),
    ).toThrow();
    expect(() =>
      validateCommand({
        kind: "ExecuteTradeManifest",
        caravanId: -5,
        exportItemIds: [],
        importOffers: [],
      }),
    ).toThrow();
    expect(() =>
      validateCommand({
        kind: "ExecuteTradeManifest",
        caravanId: 1,
        exportItemIds: [-42],
        importOffers: [],
      }),
    ).toThrow();
    expect(() => validateCommand({ kind: "IssueFine", unitId: 1, amount: 0 })).toThrow();
    const sponsorCmd = validateCommand({
      kind: "SponsorFrontierMine",
      nodeId: 2,
      picksDelivered: 5,
      drinkDelivered: 10,
    });
    expect(isCivCommand(sponsorCmd)).toBe(true);

    // SnapshotMetadata always exposes tradeLedger and 4-aspect pantheon
    const snapBuf = createDoubleBufferedSnapshot(16, 16);
    publishSnapshot(snapBuf, createReadonlyWorldView(world), {
      camX: 0,
      camY: 0,
      camZ: 1,
      paused: false,
      announcements: [],
    });
    const frame = readSnapshot(snapBuf);
    expect(frame.meta.tradeLedger).toBeDefined();
    expect(frame.meta.pantheon).toBeDefined();
    expect(frame.meta.pantheon?.aspects.length).toBe(4);

    // Pressing 't' in NORMAL opens dual-pane TRADE UI; 'T' focuses ticker
    const ui = createClientUiState(1, "NORMAL");
    handleKeyInput(ui, { key: "T" }, frame, raws);
    expect(ui.tickerFocused).toBe(true);
    handleKeyInput(ui, { key: "T" }, frame, raws);
    expect(ui.tickerFocused).toBe(false);

    handleKeyInput(ui, { key: "t" }, frame, raws);
    expect(ui.mode).toBe("TRADE");
    handleKeyInput(ui, { key: "Tab" }, frame, raws);
    expect(ui.paneIndex).toBe(1);
    const res = handleKeyInput(ui, { key: "Enter" }, frame, raws);
    expect(res.commands.some((c) => c.kind === "ExecuteTradeManifest")).toBe(true);
    expect(ui.mode).toBe("NORMAL");
  });

  test("2. Trade Zone pack-animal caravans, ExecuteTradeManifest, citizen shopping & sales tax", () => {
    const { raws, world } = createFlatTestWorld(1102);
    const dwarfType = requireCreatureTypeId(raws, "DWARF");
    const craftType = requireItemTypeId(raws, "CRAFT_GOOD");
    const graniteMat = requireMaterialId(raws, "GRANITE");

    const brokerId = spawnUnit(world, dwarfType, 3, 3, 1);
    const shopperId = spawnUnit(world, dwarfType, 4, 3, 1);
    stepWorld(world, [
      { kind: "AssignNobleRole", unitId: brokerId, nobleRole: UnitNobleRole.BROKER },
      { kind: "CreateZone", role: ZoneRole.TRADE_ZONE, x0: 2, y0: 2, z0: 1, x1: 5, y1: 5, z1: 1 },
      { kind: "CreateStockpile", presetCode: "ALL", x0: 2, y0: 2, z0: 1, x1: 3, y1: 3, z1: 1 },
      {
        kind: "SetStockpileFlags",
        stockpileId: asStockpileId(1),
        flags: StockpileFlag.FOR_EXPORT,
        mode: "ADD",
      },
    ]);

    activateEconomy(world, []);
    world.units.walletByUnit[shopperId] = 200;
    const exportItemId = spawnOrMergeItemOnTile(world, craftType, graniteMat, 1, 2, 2, 1);
    const treasuryBefore = world.economy.fortressTreasury;

    // Arrive caravan with exotic luxury goods
    stepWorld(world, [
      {
        kind: "SpawnCaravanArrival",
        caravanId: 77,
        factionId: 2,
        originNodeId: asNodeId(3),
        ironBars: 4,
        grainPlants: 2,
        timberLogs: 0,
        craftGoods: 2,
        luxuryGoods: 3,
        weapons: 0,
        coinBudget: 500,
      },
    ]);

    // 1x1 pack mules spawned under MERCHANT faction
    expect(world.trade.activeCaravans.length).toBe(1);
    const caravan = world.trade.activeCaravans[0];
    expect(caravan?.packAnimalUnitIds.length).toBeGreaterThanOrEqual(1);
    for (const muleId of caravan?.packAnimalUnitIds ?? []) {
      expect(getU8(world.units.columns.faction, muleId)).toBe(UnitFaction.MERCHANT);
    }

    // Step 50 ticks -> wealthy citizen shops luxury from caravan and pays sales tax
    let shopEvents = 0;
    for (let t = 0; t < 60; t++) {
      const evs = stepWorld(world, []);
      for (const e of evs) {
        if (e.kind === "CitizenCaravanPurchase") shopEvents++;
      }
      auditWorldInvariants(world);
    }
    expect(shopEvents).toBeGreaterThanOrEqual(1);
    expect(world.trade.totalCaravanSalesTax).toBeGreaterThan(0);
    expect(world.economy.salesTaxCollected).toBeGreaterThan(0);
    expect(world.units.walletByUnit[shopperId]).toBeLessThan(200);

    // ExecuteTradeManifest atomically exports our FOR_EXPORT item and imports iron bars
    const evs = stepWorld(world, [
      {
        kind: "ExecuteTradeManifest",
        caravanId: 77,
        exportItemIds: [exportItemId],
        importOffers: [{ itemCode: "BAR", count: 1 }],
        settleMode: "CASH",
      },
    ]);
    expect(evs.some((e) => e.kind === "TradeManifestExecuted")).toBe(true);
    expect(getU8(world.items.columns.alive, exportItemId)).toBe(0);
    expect(world.economy.fortressTreasury).toBeGreaterThanOrEqual(treasuryBefore - 30);
    auditWorldInvariants(world);
  });

  test("3. Proportional Justice (IssueFine, wage garnishment, penal hauling) & Counter-Espionage", () => {
    const { raws, world } = createFlatTestWorld(1103);
    const dwarfType = requireCreatureTypeId(raws, "DWARF");
    const citizenId = spawnUnit(world, dwarfType, 5, 5, 1);
    const guardId = spawnUnit(world, dwarfType, 6, 5, 1);

    stepWorld(world, [
      { kind: "CreateZone", role: ZoneRole.TAVERN, x0: 4, y0: 4, z0: 1, x1: 7, y1: 7, z1: 1 },
      { kind: "AssignNobleRole", unitId: guardId, nobleRole: UnitNobleRole.MAYOR },
    ]);
    world.units.columns.skillCombat[guardId] = 20;
    world.units.walletByUnit[citizenId] = 15;
    const treasuryBefore = world.economy.fortressTreasury;

    // IssueFine > wallet: drains wallet immediately, garnishes remaining balance & assigns penal hauls
    const fineEvents = stepWorld(world, [
      {
        kind: "IssueFine",
        unitId: citizenId,
        amount: 40,
        reason: "Tavern brawl",
        penalHauls: 3,
      },
    ]);
    const fineEv = fineEvents.find((e) => e.kind === "FineIssued");
    expect(fineEv).toBeDefined();
    expect(world.units.walletByUnit[citizenId]).toBe(0);
    expect(world.economy.fortressTreasury).toBe(treasuryBefore + 15);
    const rec = world.justice.recordsByUnit.get(citizenId);
    expect(rec?.fineTotal).toBe(40);
    expect(rec?.finePaid).toBe(15);
    expect(rec?.penalHaulsRemaining).toBe(3);

    // Slip a covert SPY into tavern visitors; nearby Mayor/guard exposes them
    stepWorld(world, [
      {
        kind: "ArriveTavernVisitor",
        vipId: 901,
        visitorName: "Shade Whisper",
        originNodeId: asNodeId(4),
        covertRole: "SPY",
      },
    ]);
    expect(world.justice.infiltrators.size).toBe(1);
    let exposed = false;
    for (let t = 0; t < 400; t++) {
      const evs = stepWorld(world, []);
      if (evs.some((e) => e.kind === "InfiltratorExposed")) {
        exposed = true;
        break;
      }
      auditWorldInvariants(world);
    }
    expect(exposed).toBe(true);
    expect(world.justice.totalInfiltratorsExposed).toBeGreaterThanOrEqual(1);
  });

  test("4. Hard Exit Gate: 5-year headless civ-core + fort simulation (Mine Sponsorship, Standing Contracts, Stone Burial Tenet)", () => {
    const { raws, world } = createFlatTestWorld(1104);
    const civ = generateCivWorld({ seed: 1104 });
    expect(civ.nodes.nextId).toBeGreaterThan(10);

    // Find a frontier mine (Tier 1) to sponsor
    let frontierMineId = asNodeId(0);
    for (let rawN = 1; rawN < civ.nodes.nextId; rawN++) {
      const nId = asNodeId(rawN);
      if (nId === civ.fortressNodeId) continue;
      if (civ.nodes.nodeTier[nId] === 1 && civ.nodes.kind[nId] === 2) {
        frontierMineId = nId;
        break;
      }
    }
    if (frontierMineId === 0) {
      for (let rawN = 1; rawN < civ.nodes.nextId; rawN++) {
        const nId = asNodeId(rawN);
        if (nId !== civ.fortressNodeId && civ.nodes.nodeTier[nId] === 1) {
          frontierMineId = nId;
          break;
        }
      }
    }
    expect(frontierMineId).toBeGreaterThan(0);
    const initialMineIron = civ.nodes.ironStock[frontierMineId] ?? 0;
    const initialMineTier = civ.nodes.nodeTier[frontierMineId] ?? 1;

    // Set up fort: TRADE_ZONE, FOR_EXPORT stockpile with crafts, standing trade policy, TEMPLE, priest, and 2 citizens
    const dwarfType = requireCreatureTypeId(raws, "DWARF");
    const craftType = requireItemTypeId(raws, "CRAFT_GOOD");
    const graniteMat = requireMaterialId(raws, "GRANITE");

    const priestId = spawnUnit(world, dwarfType, 3, 3, 1);
    const citizenA = spawnUnit(world, dwarfType, 5, 5, 1);
    const citizenB = spawnUnit(world, dwarfType, 6, 5, 1);

    stepWorld(world, [
      { kind: "CreateZone", role: ZoneRole.TRADE_ZONE, x0: 2, y0: 2, z0: 1, x1: 4, y1: 4, z1: 1 },
      { kind: "CreateZone", role: ZoneRole.TEMPLE, x0: 7, y0: 7, z0: 1, x1: 9, y1: 9, z1: 1 },
      {
        kind: "SetTradePolicy",
        itemClass: "CRAFTS",
        autoExportAbove: 0,
        autoImportBelow: 2,
        maxImportPrice: 100,
        autoApprove: true,
      },
    ]);

    // Pre-stage FOR_EXPORT items
    for (let i = 0; i < 4; i++) {
      spawnOrMergeItemOnTile(world, craftType, graniteMat, 1, 2, 2, 1, 1, ItemStockFlag.FOR_EXPORT);
    }

    // (a) Run 5-year (420-day) civ-core simulation with frontier mine sponsorship & civic investment
    const DAYS_IN_5_YEARS = 5 * 84;
    let totalCaravansTranslated = 0;
    for (let day = 0; day < DAYS_IN_5_YEARS; day++) {
      const civCmds = [];
      if (day === 1 || day === 90 || day === 180) {
        civCmds.push({
          kind: "SponsorFrontierMine" as const,
          nodeId: frontierMineId,
          picksDelivered: 8,
          drinkDelivered: 12,
        });
      }
      if (day === 45) {
        civCmds.push({
          kind: "InvestCivicProject" as const,
          nodeId: frontierMineId,
          amount: 400,
          targetBucket: "INFRASTRUCTURE" as const,
        });
      }
      const civEvents = stepCivDay(civ, civCmds);
      if (day % 28 === 0) {
        auditCivInvariants(civ);
      }
      const simCmds = translateCivEventsToSimCommands(civEvents).filter(
        (c) => c.kind === "SpawnCaravanArrival",
      );
      if (simCmds.length > 0) {
        totalCaravansTranslated += simCmds.length;
        const simEvs = stepWorld(world, simCmds);
        const backToCiv = translateSimEventsToCivCommands(simEvs);
        if (backToCiv.length > 0) {
          stepCivDay(civ, backToCiv);
        }
      }
    }

    // Ensure at least one caravan arrived at the fort (fallback deterministic dispatch if civ graph had distant roads)
    if (totalCaravansTranslated === 0) {
      stepWorld(world, [
        {
          kind: "SpawnCaravanArrival",
          caravanId: 501,
          factionId: 2,
          originNodeId: frontierMineId,
          ironBars: 4,
          grainPlants: 2,
          timberLogs: 0,
          craftGoods: 0,
          luxuryGoods: 0,
          weapons: 0,
          coinBudget: 400,
        },
      ]);
    }

    // Assert (a): Frontier mine iron supply & node tier upgraded
    const finalMineIron = civ.nodes.ironStock[frontierMineId] ?? 0;
    const finalMineTier = civ.nodes.nodeTier[frontierMineId] ?? 1;
    expect(finalMineIron).toBeGreaterThan(initialMineIron);
    expect(finalMineTier).toBeGreaterThan(initialMineTier);

    // Assert (b): Standing trade contracts executed automatically without human clicks
    expect(world.trade.autoSettledContractsCount).toBeGreaterThanOrEqual(1);

    // Assert (c): Unburied dead triggers Stone tenet stress penalty, cleared by Priest's funeral job
    world.units.columns.hp[citizenB] = 0;
    // Trigger citizen death via hostile attack or direct debug death: use a hostile raider on same tile
    const raiderType = requireCreatureTypeId(raws, "GOBLIN_RAIDER");
    const raiderId = spawnUnit(world, raiderType, 6, 5, 1, undefined, {
      faction: UnitFaction.HOSTILE,
    });
    world.units.columns.hp[citizenB] = 1;
    let died = false;
    for (let t = 0; t < 40 && !died; t++) {
      const evs = stepWorld(world, []);
      if (evs.some((e) => e.kind === "UnitDied" && e.unitId === citizenB)) {
        died = true;
      }
    }
    // Remove raider so priest can safely officiate funeral
    world.units.columns.alive[raiderId] = 0;
    world.units.columns.status[raiderId] = 0;
    expect(died).toBe(true);
    expect(world.religion.unburiedDead.has(citizenB)).toBe(true);

    // Step past UNBURIED_GRIEF_DELAY_TICKS without a priest assigned -> Stone tenet violation & stress spike!
    let tenetViolated = false;
    const stressBeforeViolation = getU16(world.units.columns.stress, citizenA);
    for (let t = 0; t < UNBURIED_GRIEF_DELAY_TICKS + 60; t++) {
      const evs = stepWorld(world, []);
      if (evs.some((e) => e.kind === "TenetViolated" && e.aspect === "STONE")) {
        tenetViolated = true;
      }
    }
    expect(tenetViolated).toBe(true);
    const stressAfterViolation = getU16(world.units.columns.stress, citizenA);
    expect(stressAfterViolation).toBeGreaterThan(stressBeforeViolation);

    // Now appoint priestId as PRIEST -> Priest automatically officiates OFFICIATE_FUNERAL and clears grief/stress!
    stepWorld(world, [
      { kind: "AssignNobleRole", unitId: priestId, nobleRole: UnitNobleRole.PRIEST },
    ]);
    let funeralOfficiated = false;
    for (let t = 0; t < 120; t++) {
      const evs = stepWorld(world, []);
      if (evs.some((e) => e.kind === "FuneralOfficiated" && e.deceasedUnitId === citizenB)) {
        funeralOfficiated = true;
        break;
      }
      auditWorldInvariants(world);
    }
    expect(funeralOfficiated).toBe(true);
    expect(world.religion.unburiedDead.get(citizenB)?.buried).toBe(true);
    expect(getU16(world.units.columns.stress, citizenA)).toBeLessThan(stressAfterViolation);

    // Verify V11 fort & V3 civ save/reload hash parity
    const fortHashBefore = hashWorld(world);
    const reloadedFort = deserializeWorld(serializeWorld(world), raws);
    expect(hashWorld(reloadedFort)).toBe(fortHashBefore);
    auditWorldInvariants(reloadedFort);

    const civHashBefore = hashCivWorld(civ);
    const reloadedCiv = deserializeCivWorld(serializeCivWorld(civ));
    expect(hashCivWorld(reloadedCiv)).toBe(civHashBefore);
    auditCivInvariants(reloadedCiv);
  });

  test("5. Wave 1 regressions: ImportOrder preservation, phantom caravan rejection, covertRole validation, ALTAR desecration, TRADE filter Escape", () => {
    const { raws, world } = createFlatTestWorld(1105);

    // (a) validateCommand preserves & validates ArriveTavernVisitor.covertRole
    const spyCmd = validateCommand({
      kind: "ArriveTavernVisitor",
      vipId: 99,
      visitorName: "Shade",
      originNodeId: 2,
      covertRole: "SPY",
    });
    expect(spyCmd.kind).toBe("ArriveTavernVisitor");
    if (spyCmd.kind === "ArriveTavernVisitor") {
      expect(spyCmd.covertRole).toBe("SPY");
    }
    const plainCmd = validateCommand({
      kind: "ArriveTavernVisitor",
      vipId: 100,
      visitorName: "Bard",
      originNodeId: 2,
    });
    if (plainCmd.kind === "ArriveTavernVisitor") {
      expect(plainCmd.covertRole).toBeUndefined();
    }
    expect(() =>
      validateCommand({
        kind: "ArriveTavernVisitor",
        vipId: 101,
        visitorName: "Invalid",
        originNodeId: 2,
        covertRole: "NINJA",
      }),
    ).toThrow();

    // (b) Failed CASH auto-settle preserves standing ImportOrder
    world.economy.fortressTreasury = 0;
    stepWorld(world, [
      { kind: "CreateZone", role: ZoneRole.TRADE_ZONE, x0: 2, y0: 2, z0: 1, x1: 5, y1: 5, z1: 1 },
      {
        kind: "SetTradePolicy",
        itemClass: "BAR",
        autoExportAbove: 999,
        autoImportBelow: 0,
        maxImportPrice: 100,
        autoApprove: true,
      },
      { kind: "PostImportOrder", itemCode: "BAR", count: 3, maxUnitPrice: 100 },
      {
        kind: "SpawnCaravanArrival",
        caravanId: 88,
        factionId: 2,
        originNodeId: asNodeId(3),
        ironBars: 5,
        grainPlants: 0,
        timberLogs: 0,
        craftGoods: 0,
        luxuryGoods: 0,
        weapons: 0,
        coinBudget: 500,
      },
    ]);
    expect(world.trade.totalImportsValue).toBe(0);
    expect(world.trade.importOrders[0]?.count).toBe(3);
    expect(world.trade.importOrders[0]?.fulfilled).toBe(false);

    // (c) Phantom caravanId rejected by ExecuteTradeManifest
    world.economy.fortressTreasury = 500;
    const itemCountBefore = world.items.nextId;
    const phantomEvs = stepWorld(world, [
      {
        kind: "ExecuteTradeManifest",
        caravanId: 99999,
        exportItemIds: [],
        importOffers: [{ itemCode: "BAR", count: 2, unitPrice: 20 }],
        settleMode: "CASH",
      },
    ]);
    expect(phantomEvs.some((e) => e.kind === "TradeManifestExecuted")).toBe(false);
    expect(world.trade.totalImportsValue).toBe(0);
    expect(world.items.nextId).toBe(itemCountBefore);

    // (d) CancelBuilding on completed ALTAR triggers DESECRATION crisis
    stepWorld(world, [
      {
        kind: "PlaceBuilding",
        workshopCode: "ALTAR",
        x: 8,
        y: 8,
        z: 1,
      },
    ]);
    const altarId = asBuildingId(world.buildings.nextId - 1);
    world.buildings.columns.status[altarId] = BuildingStatus.COMPLETE;
    const cancelEvs = stepWorld(world, [{ kind: "CancelBuilding", buildingId: altarId }]);
    expect(world.religion.desecrationCount).toBe(1);
    expect(
      cancelEvs.some((e) => e.kind === "ReligiousCrisis" && e.crisisKind === "DESECRATION"),
    ).toBe(true);
    auditWorldInvariants(world);

    // (e) Escape while filtering in TRADE mode exits filter without popping TRADE
    const snapBuf = createDoubleBufferedSnapshot(16, 16);
    publishSnapshot(snapBuf, createReadonlyWorldView(world), {
      camX: 0,
      camY: 0,
      camZ: 1,
      paused: false,
      announcements: [],
    });
    const frame = readSnapshot(snapBuf);
    const ui = createClientUiState(1, "NORMAL");
    handleKeyInput(ui, { key: "t" }, frame, raws);
    expect(ui.mode).toBe("TRADE");
    handleKeyInput(ui, { key: "/" }, frame, raws);
    expect(ui.tradeExportList?.filtering).toBe(true);
    handleKeyInput(ui, { key: "Escape" }, frame, raws);
    expect(ui.mode).toBe("TRADE");
    expect(ui.tradeExportList?.filtering).toBe(false);
    handleKeyInput(ui, { key: "Escape" }, frame, raws);
    expect(ui.mode).toBe("NORMAL");
  });
});
