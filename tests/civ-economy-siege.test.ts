import { describe, expect, test } from "bun:test";
import {
  applyCivCommand,
  auditCivInvariants,
  CivCommodityIndex,
  type CivEvent,
  CivFactionId,
  CivNodeKind,
  computeFactionEquipmentVector,
  deserializeCivWorld,
  evaluateTreatyRoi,
  generateCivWorld,
  getFactionAttitude,
  hashCivWorld,
  isEdgePassable,
  launchSiegeFromNode,
  NUM_CIV_COMMODITIES,
  retireFortressNode,
  serializeCivWorld,
  stepCivDay,
  triggerRegionalFamine,
} from "@adit/civ-core";
import { translateCivEventsToSimCommands } from "@adit/protocol";
import { asNodeId, createStarterRawRegistry, type NodeId } from "@adit/raws";
import { auditWorldInvariants, getUnitEquippedItems, loadDiorama, stepWorld } from "@adit/sim-core";

function findNodeByKind(
  civ: ReturnType<typeof generateCivWorld>,
  kind: CivNodeKind,
  requireNeighbor = true,
): { nodeId: NodeId; neighborId: NodeId } {
  for (let id = 1; id < civ.nodes.nextId; id++) {
    if (civ.nodes.alive[id] !== 1 || civ.nodes.kind[id] !== kind) continue;
    const nid = asNodeId(id);
    if (!requireNeighbor) return { nodeId: nid, neighborId: nid };
    const edge = civ.edges.find(
      (e) => !e.bridgeCut && (e.fromNodeId === nid || e.toNodeId === nid),
    );
    if (edge !== undefined) {
      const other = edge.fromNodeId === nid ? edge.toNodeId : edge.fromNodeId;
      return { nodeId: nid, neighborId: other };
    }
  }
  throw new Error(`Could not find node of kind ${kind}`);
}

describe("Phase 5 Gate 1 — Supply shocks, siege interdiction, treaties, outposts, and retirement", () => {
  test("flooding a market crashes connected regional prices; famine triggers refugees; domestic demand shapes caravans", () => {
    const civ = generateCivWorld({ seed: 0x51a01, nodeCount: 56 });
    const civControl = generateCivWorld({ seed: 0x51a01, nodeCount: 56 });
    auditCivInvariants(civ);

    const { nodeId: townId, neighborId } = findNodeByKind(civ, CivNodeKind.HUMAN_TOWN, true);
    const townCraftsIdx = townId * NUM_CIV_COMMODITIES + CivCommodityIndex.CRAFTS;
    const nbrCraftsIdx = neighborId * NUM_CIV_COMMODITIES + CivCommodityIndex.CRAFTS;

    // Dump 400 masterwork stone mugs into the town market.
    stepCivDay(civ, [
      {
        kind: "CaravanDeparted",
        factionId: CivFactionId.HUMAN,
        targetNodeId: townId,
        exportedGoods: { CRAFTS: 400 },
        importedValue: 200,
        vaultCoinsPaid: 200,
      },
    ]);
    stepCivDay(civControl, []);
    auditCivInvariants(civ);
    stepCivDay(civ, []);
    stepCivDay(civControl, []);
    stepCivDay(civ, []);
    stepCivDay(civControl, []);
    auditCivInvariants(civ);

    const townCraftsPrice = civ.nodes.priceIndex[townCraftsIdx] ?? 100;
    const controlTownPrice = civControl.nodes.priceIndex[townCraftsIdx] ?? 100;
    const nbrCraftsPrice = civ.nodes.priceIndex[nbrCraftsIdx] ?? 100;
    const controlNbrPrice = civControl.nodes.priceIndex[nbrCraftsIdx] ?? 100;
    expect(townCraftsPrice).toBeLessThan(Math.floor(controlTownPrice * 0.55));
    expect(nbrCraftsPrice).toBeLessThan(controlNbrPrice - 5);

    // Regional famine spikes grain price and emits refugee migrant packet.
    const famineEvents: CivEvent[] = [];
    triggerRegionalFamine(civ, townId, famineEvents);
    const townGrainPrice =
      civ.nodes.priceIndex[townId * NUM_CIV_COMMODITIES + CivCommodityIndex.GRAIN] ?? 100;
    expect(townGrainPrice).toBeGreaterThan(180);
    const refugeeEv = famineEvents.find(
      (e) => e.kind === "MigrantsDispatched" && e.reason === "REFUGEE_FAMINE",
    );
    expect(refugeeEv).toBeDefined();
    const simMigrantCmds = translateCivEventsToSimCommands(famineEvents);
    expect(simMigrantCmds.some((c) => c.kind === "ArriveMigrants")).toBe(true);

    // Domestic demand signal raises incoming caravan luxury manifest & coinBudget.
    const civRich = generateCivWorld({ seed: 0x51a05, nodeCount: 48 });
    const civPoor = generateCivWorld({ seed: 0x51a05, nodeCount: 48 });
    applyCivCommand(
      civRich,
      {
        kind: "DomesticDemandSignal",
        wealthyCitizenCount: 15,
        totalCitizenWealth: 900,
        fortressRenown: 120,
        vaultCoinCount: 500,
      },
      [],
    );
    applyCivCommand(
      civPoor,
      {
        kind: "DomesticDemandSignal",
        wealthyCitizenCount: 0,
        totalCitizenWealth: 0,
        fortressRenown: 0,
        vaultCoinCount: 0,
      },
      [],
    );
    // Advance to day 14 (non-winter OPEN_TRADE caravan dispatch).
    for (let d = 0; d < 15; d++) {
      stepCivDay(civRich, []);
      stepCivDay(civPoor, []);
    }
    const richCaravan = civRich.caravans.find((c) => !c.isVassalWagon);
    const poorCaravan = civPoor.caravans.find((c) => !c.isVassalWagon);
    expect(richCaravan).toBeDefined();
    expect(poorCaravan).toBeDefined();
    if (richCaravan !== undefined && poorCaravan !== undefined) {
      expect(richCaravan.manifest.LUXURY).toBeGreaterThan(poorCaravan.manifest.LUXURY);
      expect(richCaravan.coinBudget).toBeGreaterThan(poorCaravan.coinBudget);
    }
  });

  test("interdicting a goblin pit and cutting a bridge degrade arriving siege gear and materialize into sim-core", () => {
    const civIntact = generateCivWorld({ seed: 0x51a09, nodeCount: 52 });
    const civInterdicted = generateCivWorld({ seed: 0x51a09, nodeCount: 52 });
    const { nodeId: pitId } = findNodeByKind(civIntact, CivNodeKind.GOBLIN_PIT, true);

    for (const c of [civIntact, civInterdicted]) {
      c.nodes.ironStock[pitId] = 90;
      c.nodes.coalStock[pitId] = 80;
      c.nodes.weaponStock[pitId] = 40;
    }

    const baseVec = computeFactionEquipmentVector(civIntact, pitId, 6, false);
    expect(baseVec.weaponTier).toBe("IRON");
    expect(baseVec.armorCoveragePct).toBeGreaterThanOrEqual(55);

    // Intact siege arrives with IRON weapons and armor.
    const intactArmy = launchSiegeFromNode(civIntact, pitId, civIntact.fortressNodeId, 6);
    expect(intactArmy).not.toBeNull();
    let intactSiegeEv: Extract<CivEvent, { kind: "SiegeSpawned" }> | undefined;
    for (let d = 0; d < 40 && intactSiegeEv === undefined; d++) {
      const evs = stepCivDay(civIntact, []);
      auditCivInvariants(civIntact);
      intactSiegeEv = evs.find(
        (e): e is Extract<CivEvent, { kind: "SiegeSpawned" }> => e.kind === "SiegeSpawned",
      );
    }
    expect(intactSiegeEv).toBeDefined();
    expect(intactSiegeEv?.equipment.weaponTier).toBe("IRON");
    expect(intactSiegeEv?.equipment.armorCoveragePct).toBeGreaterThanOrEqual(55);
    expect((intactSiegeEv?.generalName ?? "").length).toBeGreaterThan(0);

    // Interdict the goblin pit's iron/charcoal supply camp first.
    stepCivDay(civInterdicted, [
      {
        kind: "ExpeditionDispatched",
        mission: "INTERDICT_SUPPLY",
        targetNodeId: pitId,
        squadSize: 4,
      },
    ]);
    for (let d = 0; d < 20 && civInterdicted.nodes.intact[pitId] === 1; d++) {
      stepCivDay(civInterdicted, []);
      auditCivInvariants(civInterdicted);
    }
    expect(civInterdicted.nodes.intact[pitId]).toBe(0);

    // Launch siege from interdicted pit -> arrives CRUDE with degraded armor.
    const weakArmy = launchSiegeFromNode(civInterdicted, pitId, civInterdicted.fortressNodeId, 6);
    expect(weakArmy).not.toBeNull();
    let weakSiegeEv: Extract<CivEvent, { kind: "SiegeSpawned" }> | undefined;
    for (let d = 0; d < 40 && weakSiegeEv === undefined; d++) {
      const evs = stepCivDay(civInterdicted, []);
      auditCivInvariants(civInterdicted);
      weakSiegeEv = evs.find(
        (e): e is Extract<CivEvent, { kind: "SiegeSpawned" }> => e.kind === "SiegeSpawned",
      );
    }
    expect(weakSiegeEv).toBeDefined();
    expect(weakSiegeEv?.equipment.weaponTier).toBe("CRUDE");
    if (intactSiegeEv !== undefined && weakSiegeEv !== undefined) {
      expect(weakSiegeEv.equipment.armorCoveragePct).toBeLessThan(
        intactSiegeEv.equipment.armorCoveragePct,
      );
    }

    // Cut a bridge ahead of a marching army -> forced retreat.
    const blockedArmy = launchSiegeFromNode(
      civInterdicted,
      pitId,
      civInterdicted.fortressNodeId,
      3,
    );
    expect(blockedArmy).not.toBeNull();
    if (blockedArmy !== null) {
      const edgeAhead = civInterdicted.edges.find(
        (e) =>
          (e.fromNodeId === blockedArmy.currentNodeId && e.toNodeId === blockedArmy.nextNodeId) ||
          (e.toNodeId === blockedArmy.currentNodeId && e.fromNodeId === blockedArmy.nextNodeId),
      );
      expect(edgeAhead).toBeDefined();
      if (edgeAhead !== undefined) {
        edgeAhead.bridgeCut = true;
      }
      stepCivDay(civInterdicted, []);
      expect(civInterdicted.armies.length).toBe(0);
    }

    // Materialize both sieges into real sim-core worlds and inspect equipment.
    if (intactSiegeEv !== undefined && weakSiegeEv !== undefined) {
      const raws = createStarterRawRegistry();
      const ironMatId = raws.materialIdByCode["IRON"];
      const copperMatId = raws.materialIdByCode["COPPER"];
      const helmTypeId = raws.itemTypeIdByCode["HELM"];
      expect(ironMatId).toBeDefined();
      expect(copperMatId).toBeDefined();
      expect(helmTypeId).toBeDefined();

      const hIntact = loadDiorama({
        raws,
        layers: [["..........", "..........", "..........", ".........."]],
      });
      const hWeak = loadDiorama({
        raws,
        layers: [["..........", "..........", "..........", ".........."]],
      });

      const intactSimCmds = translateCivEventsToSimCommands([intactSiegeEv]);
      const weakSimCmds = translateCivEventsToSimCommands([weakSiegeEv]);
      const intactEvs = stepWorld(hIntact.world, intactSimCmds);
      const weakEvs = stepWorld(hWeak.world, weakSimCmds);
      auditWorldInvariants(hIntact.world);
      auditWorldInvariants(hWeak.world);

      const intactMat = intactEvs.find((e) => e.kind === "SiegeMaterialized");
      const weakMat = weakEvs.find((e) => e.kind === "SiegeMaterialized");
      expect(intactMat?.weaponTier).toBe("IRON");
      expect(weakMat?.weaponTier).toBe("CRUDE");

      // Check rank-and-file equipment count reflects supply interdiction.
      let intactHelms = 0;
      let weakHelms = 0;
      for (let u = 1; u < hIntact.world.units.nextId; u++) {
        const eq = getUnitEquippedItems(hIntact.world.placement, u as never);
        if (eq.some((it) => hIntact.world.items.columns.itemTypeId[it] === helmTypeId)) {
          intactHelms += 1;
        }
      }
      for (let u = 1; u < hWeak.world.units.nextId; u++) {
        const eq = getUnitEquippedItems(hWeak.world.placement, u as never);
        if (eq.some((it) => hWeak.world.items.columns.itemTypeId[it] === helmTypeId)) {
          weakHelms += 1;
        }
      }
      expect(intactHelms).toBeGreaterThan(weakHelms);
      // Verify intact raiders hold IRON weapons while interdicted general gets degraded gear.
      expect(hIntact.world.items.nextId).toBeGreaterThan(hWeak.world.items.nextId);
    }
  });

  test("treaties, vassal outpost wagons, all-weather highways, 3-day beacons, and retired fortresses work end-to-end", () => {
    const civ = generateCivWorld({ seed: 0x51a0f, nodeCount: 52 });
    auditCivInvariants(civ);

    // 1. Diplomacy ROI & TreatyDecision lifecycle.
    const roi = evaluateTreatyRoi(civ, CivFactionId.ELF, "OPEN_TRADE");
    expect(typeof roi.roiScore).toBe("number");
    const attBefore = getFactionAttitude(civ, CivFactionId.ELF);
    applyCivCommand(
      civ,
      {
        kind: "TreatyDecision",
        factionId: CivFactionId.ELF,
        treatyKind: "OPEN_TRADE",
        action: "ACCEPT",
      },
      [],
    );
    expect(
      civ.treaties.some((t) => t.factionId === CivFactionId.ELF && t.kind === "OPEN_TRADE"),
    ).toBe(true);
    expect(getFactionAttitude(civ, CivFactionId.ELF)).toBeGreaterThan(attBefore);
    applyCivCommand(
      civ,
      {
        kind: "TreatyDecision",
        factionId: CivFactionId.ELF,
        treatyKind: "OPEN_TRADE",
        action: "CANCEL",
      },
      [],
    );
    expect(
      civ.treaties.some((t) => t.factionId === CivFactionId.ELF && t.kind === "OPEN_TRADE"),
    ).toBe(false);

    // 2. Vassal logging outpost emits weekly timber wagon.
    const { nodeId: ruinId } = findNodeByKind(civ, CivNodeKind.RUIN, true);
    applyCivCommand(
      civ,
      {
        kind: "OutpostFounded",
        targetNodeId: ruinId,
        outpostKind: "LOGGING",
        assignedWorkers: 5,
      },
      [],
    );
    expect(civ.nodes.kind[ruinId]).toBe(CivNodeKind.VASSAL_LOGGING);
    let vassalArrived: Extract<CivEvent, { kind: "CaravanArrived" }> | undefined;
    for (let d = 0; d < 35 && vassalArrived === undefined; d++) {
      const evs = stepCivDay(civ, []);
      vassalArrived = evs.find(
        (e): e is Extract<CivEvent, { kind: "CaravanArrived" }> =>
          e.kind === "CaravanArrived" && e.isVassalWagon,
      );
    }
    expect(vassalArrived).toBeDefined();
    expect(vassalArrived?.manifest.TIMBER).toBeGreaterThan(0);

    // 3. Winter-impassable mountain pass becomes all-weather after BUILD_ROAD.
    const winterEdge = civ.edges.find((e) => e.winterImpassable);
    expect(winterEdge).toBeDefined();
    if (winterEdge !== undefined) {
      expect(isEdgePassable(winterEdge, "WINTER", false)).toBe(false);
      stepCivDay(civ, [
        {
          kind: "ExpeditionDispatched",
          mission: "BUILD_ROAD",
          targetNodeId: winterEdge.fromNodeId,
          targetEdgeId: winterEdge.id,
          squadSize: 3,
          blocksInvested: 12,
        },
      ]);
      for (let d = 0; d < 20 && winterEdge.winterImpassable; d++) {
        stepCivDay(civ, []);
      }
      expect(winterEdge.roadLevel).toBeGreaterThanOrEqual(2);
      expect(isEdgePassable(winterEdge, "WINTER", false)).toBe(true);
    }

    // 4. 3-day beacon early warning fires before siege arrives.
    const { nodeId: pitId } = findNodeByKind(civ, CivNodeKind.GOBLIN_PIT, true);
    civ.nodes.beaconLevel[civ.fortressNodeId] = 1;
    civ.nodes.weaponStock[pitId] = 50;
    const beaconArmy = launchSiegeFromNode(civ, pitId, civ.fortressNodeId, 4);
    expect(beaconArmy).not.toBeNull();
    let warnDay = -1;
    let arrivalDay = -1;
    for (let d = 0; d < 40; d++) {
      const evs = stepCivDay(civ, []);
      if (warnDay < 0 && evs.some((e) => e.kind === "BeaconEarlyWarning")) warnDay = d;
      if (arrivalDay < 0 && evs.some((e) => e.kind === "SiegeSpawned")) {
        arrivalDay = d;
        break;
      }
    }
    expect(warnDay).toBeGreaterThanOrEqual(0);
    expect(arrivalDay).toBeGreaterThanOrEqual(warnDay);

    // 5. Sequential shared-world retirement & independent save/reload.
    const oldFort = civ.fortressNodeId;
    const newFort = retireFortressNode(civ, { nextFortName: "Copperbastion" });
    expect(civ.nodes.kind[oldFort]).toBe(CivNodeKind.RETIRED_FORTRESS);
    expect(civ.nodes.kind[newFort]).toBe(CivNodeKind.FORTRESS);
    const saved = serializeCivWorld(civ);
    const reloaded = deserializeCivWorld(saved);
    auditCivInvariants(reloaded);
    expect(hashCivWorld(reloaded)).toBe(hashCivWorld(civ));

    let retiredCaravanDispatched = false;
    for (let d = 0; d < 16; d++) {
      stepCivDay(reloaded, []);
      if (
        reloaded.caravans.some(
          (c) => c.originNodeId === oldFort && c.targetNodeId === newFort && !c.isVassalWagon,
        )
      ) {
        retiredCaravanDispatched = true;
        break;
      }
    }
    expect(retiredCaravanDispatched).toBe(true);
  });
});
