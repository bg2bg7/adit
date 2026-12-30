import type {
  ActiveTreaty,
  ArmyPacket,
  AttitudeModifier,
  BeaconWarningRecord,
  CaravanPacket,
  CivCommand,
  CivCommodityCode,
  CivEdge,
  CivEvent,
  CivNodeKind,
  CivSeason,
  CivTreatyKind,
  CivVipEntry,
  DomesticDemandState,
  EmbarkBiome,
  EmbarkSiteNeighbor,
  EmbarkSitePreview,
  EmbarkWaterFeature,
  EquipmentVector,
  ExpeditionMission,
  ExpeditionPacket,
  NodeReportedStatus,
  PendingEnvoyProposal,
  PlayerNodeKnowledge,
  ReadonlyCivWorldState,
  RumorPacket,
  TreatyRoiBreakdown,
  VassalOutpostKind,
  WorldHistoryCategory,
  WorldHistoryEntry,
} from "@adit/civ-core";

export type { EmbarkBiome, EmbarkSiteNeighbor, EmbarkSitePreview, EmbarkWaterFeature };

import { asNodeId, type NodeId } from "@adit/raws";
import type { SimCommand, SimEvent } from "@adit/sim-core";
import type { Command, ReadonlyWorldView } from "./index";

const CIV_DAYS_PER_SEASON = 21;
const CIV_SEASONS_PER_YEAR = 4;
const NUM_COMMODITIES = 6;

const COMMODITY_CODES: readonly CivCommodityCode[] = [
  "IRON",
  "GRAIN",
  "TIMBER",
  "CRAFTS",
  "LUXURY",
  "WEAPONS",
];

function seasonForDay(day: number): CivSeason {
  const idx = Math.floor(Math.max(0, day) / CIV_DAYS_PER_SEASON) % CIV_SEASONS_PER_YEAR;
  if (idx === 0) return "SPRING";
  if (idx === 1) return "SUMMER";
  if (idx === 2) return "AUTUMN";
  return "WINTER";
}

function factionName(factionId: number): string {
  switch (factionId) {
    case 1:
      return "DWARF";
    case 2:
      return "HUMAN";
    case 3:
      return "ELF";
    case 4:
      return "GOBLIN";
    default:
      return "NEUTRAL";
  }
}

export const CIV_COMMAND_KINDS: ReadonlySet<CivCommand["kind"]> = new Set<CivCommand["kind"]>([
  "AdvanceCivDay",
  "CaravanDeparted",
  "RaidOutcome",
  "ArtifactRenownBoost",
  "ExpeditionDispatched",
  "OutpostFounded",
  "TreatyDecision",
  "DomesticDemandSignal",
  "SponsorFrontierMine",
  "InvestCivicProject",
  "PostCivImportOrder",
  "ReligiousStandingSignal",
]);

export function isCivCommand(cmd: Command): cmd is CivCommand {
  return CIV_COMMAND_KINDS.has(cmd.kind as CivCommand["kind"]);
}

export function isSimCommand(cmd: Command): cmd is SimCommand {
  return !isCivCommand(cmd);
}

/**
 * Combines independent 64-bit hex hashes from `sim-core` and `civ-core`
 * using 64-bit FNV-1a for end-to-end replay & save-reload verification.
 */
export function combineWorldHashes(simHash: string, civHash: string): string {
  const FNV_OFFSET = 0xcbf29ce484222325n;
  const FNV_PRIME = 0x100000001b3n;
  const MASK_64 = 0xffffffffffffffffn;
  let h = FNV_OFFSET;
  const combined = `${simHash}|${civHash}`;
  for (let i = 0; i < combined.length; i++) {
    h ^= BigInt(combined.charCodeAt(i));
    h = (h * FNV_PRIME) & MASK_64;
  }
  return h.toString(16).padStart(16, "0");
}

export function formatReportStalenessTag(stalenessDays: number): string {
  if (stalenessDays <= 0) return "[Live]";
  if (stalenessDays >= CIV_DAYS_PER_SEASON) {
    const seasons = Math.floor(stalenessDays / CIV_DAYS_PER_SEASON);
    return `[Report: ${seasons} season${seasons === 1 ? "" : "s"} old]`;
  }
  return `[Report: ${stalenessDays}d old, Stale]`;
}

export function translateCivEventsToSimCommands(events: readonly CivEvent[]): SimCommand[] {
  const out: SimCommand[] = [];
  for (const ev of events) {
    switch (ev.kind) {
      case "CaravanArrived":
        out.push({
          kind: "SpawnCaravanArrival",
          caravanId: ev.caravanId,
          factionId: ev.factionId,
          originNodeId: ev.originNodeId,
          ironBars: ev.manifest.IRON,
          grainPlants: ev.manifest.GRAIN,
          timberLogs: ev.manifest.TIMBER,
          craftGoods: ev.manifest.CRAFTS,
          luxuryGoods: ev.manifest.LUXURY,
          weapons: ev.manifest.WEAPONS,
          coinBudget: ev.coinBudget,
          isVassalWagon: ev.isVassalWagon,
          ...(ev.isPilgrim !== undefined ? { isPilgrim: ev.isPilgrim } : {}),
        });
        break;
      case "SiegeSpawned":
        out.push({
          kind: "MaterializeSiege",
          armyId: ev.armyId,
          factionId: ev.factionId,
          originNodeId: ev.originNodeId,
          generalVipId: ev.generalVipId,
          generalName: ev.generalName,
          generalMartialSkill: ev.generalMartialSkill,
          generalWeaponMaterial: ev.generalWeaponMaterial,
          generalWeaponQuality: ev.generalWeaponQuality,
          generalArmorQuality: ev.generalArmorQuality,
          troopCount: ev.troopCount,
          weaponTier: ev.equipment.weaponTier,
          armorCoveragePct: ev.equipment.armorCoveragePct,
          supplyIntegrityPct: ev.equipment.supplyIntegrityPct,
        });
        break;
      case "MigrantsDispatched":
        out.push({
          kind: "ArriveMigrants",
          count: ev.count,
          originNodeId: ev.originNodeId,
        });
        break;
      case "TavernVisitorArrived":
        out.push({
          kind: "ArriveTavernVisitor",
          vipId: ev.vipId,
          visitorName: ev.visitorName,
          originNodeId: ev.originNodeId,
          ...(ev.espionageRole !== undefined ? { covertRole: ev.espionageRole } : {}),
        });
        break;
      case "ExpeditionReturned":
        if (ev.success) {
          out.push({
            kind: "ReceiveExpeditionReturn",
            expeditionId: ev.expeditionId,
            targetNodeId: ev.targetNodeId,
            ironOre: ev.loot.IRON,
            timberLogs: ev.loot.TIMBER,
            grainPlants: ev.loot.GRAIN,
            roughGems: ev.loot.LUXURY,
            craftGoods: ev.loot.CRAFTS,
          });
        }
        break;
      case "CivDayAdvanced":
      case "EnvoyTreatyProposed":
      case "RumorPacketDelivered":
      case "BeaconEarlyWarning":
      case "TransitTollCollected":
      case "AlliedReliefDispatched":
        break;
    }
  }
  return out;
}

export function translateSimEventsToCivCommands(
  events: readonly SimEvent[],
  view?: ReadonlyWorldView,
  emitDailyDemand = false,
): CivCommand[] {
  const out: CivCommand[] = [];
  let raidersKilled = 0;
  let citizensLost = 0;

  for (const ev of events) {
    switch (ev.kind) {
      case "FortCaravanSettled":
        out.push({
          kind: "CaravanDeparted",
          factionId: ev.factionId,
          targetNodeId: ev.originNodeId,
          exportedGoods: {
            CRAFTS: ev.exportedCrafts,
            WEAPONS: ev.exportedWeapons,
            TIMBER: ev.exportedTimber,
            IRON: ev.exportedIron,
            LUXURY: ev.exportedLuxury,
          },
          importedValue: ev.importedValue,
          vaultCoinsPaid: ev.importedValue,
        });
        break;
      case "ArtifactCreated":
        out.push({
          kind: "ArtifactRenownBoost",
          artifactId: ev.artifactId,
          artifactName: ev.name,
          renownDelta: ev.renownValue,
          totalRenown: ev.totalRenown,
        });
        break;
      case "FortExpeditionLaunched":
        out.push({
          kind: "ExpeditionDispatched",
          mission: ev.mission,
          targetNodeId: ev.targetNodeId,
          ...(ev.targetEdgeId !== undefined ? { targetEdgeId: ev.targetEdgeId } : {}),
          squadSize: ev.squadSize,
          blocksInvested: ev.blocksInvested,
          ...(ev.outpostKind !== undefined ? { outpostKind: ev.outpostKind } : {}),
        });
        break;
      case "UnitDied":
        if (ev.faction === 1) raidersKilled += 1;
        else if (ev.faction === 0) citizensLost += 1;
        break;
      case "ImportOrderPosted": {
        const commodity =
          ev.itemCode === "BAR"
            ? "IRON"
            : ev.itemCode === "LOG"
              ? "TIMBER"
              : ev.itemCode === "PLANT" || ev.itemCode === "MEAL"
                ? "GRAIN"
                : ev.itemCode === "SWORD" || ev.itemCode === "WAR_HAMMER"
                  ? "WEAPONS"
                  : ev.itemCode === "FINE_TUNIC" || ev.itemCode === "CUT_GEM"
                    ? "LUXURY"
                    : "CRAFTS";
        out.push({
          kind: "PostCivImportOrder",
          commodity,
          quantity: ev.count,
          premiumPct: Math.max(0, Math.round(ev.bonusBps / 100)),
        });
        break;
      }
      case "ReliquaryRenown":
        out.push({
          kind: "ReligiousStandingSignal",
          reliquaryCount: ev.reliquaryCount,
          desecrationCount: 0,
          hellCultActive: false,
        });
        break;
      case "ReligiousCrisis":
        out.push({
          kind: "ReligiousStandingSignal",
          reliquaryCount: 0,
          desecrationCount: ev.crisisKind === "DESECRATION" ? ev.severity : 0,
          hellCultActive: ev.crisisKind === "HELL_CULT",
        });
        break;
      default:
        break;
    }
  }

  if (raidersKilled > 0 || citizensLost > 0) {
    out.push({
      kind: "RaidOutcome",
      factionId: 4, // GOBLIN default hostile faction
      raidersKilled,
      citizensLost,
    });
  }

  if (emitDailyDemand && view !== undefined) {
    const econ = view.getEconomySummary();
    let wealthyCitizenCount = 0;
    for (const u of view.listUnits()) {
      if (u.faction === 0 && u.wallet >= 30) {
        wealthyCitizenCount += 1;
      }
    }
    out.push({
      kind: "DomesticDemandSignal",
      wealthyCitizenCount,
      totalCitizenWealth: econ.totalCitizenWealth,
      fortressRenown: econ.fortressRenown,
      vaultCoinCount: econ.vaultCoinCount,
    });
  }

  return out;
}

export interface CivNodeUiEntry {
  readonly id: NodeId;
  readonly name: string;
  readonly kind: CivNodeKind;
  readonly factionId: number;
  readonly mapX: number;
  readonly mapY: number;
  readonly knownFactionId: number;
  readonly knownKind: CivNodeKind;
  readonly knownPop: number;
  readonly knownUnrest: number;
  readonly knownStatus: NodeReportedStatus;
  readonly lastReportDay: number;
  readonly stalenessDays: number;
  readonly stalenessTag: string;
  readonly lastHeadline: string;
  readonly beaconLevel: number;
  readonly nodeTier: number;
  readonly subsistenceBucket: number;
  readonly industryBucket: number;
  readonly luxuryCultureBucket: number;
  readonly infrastructureBucket: number;
  readonly prices: Readonly<Record<CivCommodityCode, number>>;
}

export interface CivEdgeUiEntry {
  readonly id: number;
  readonly fromNodeId: NodeId;
  readonly toNodeId: NodeId;
  readonly travelDays: number;
  readonly roadLevel: number;
  readonly winterImpassable: boolean;
  readonly bridgeCut: boolean;
  readonly availabilityMask: number;
  readonly transitCost: number;
}

export interface CivActiveTreatyUi {
  readonly id: number;
  readonly factionId: number;
  readonly kind: CivTreatyKind;
  readonly expiresDay: number;
  readonly quotaPerSeason: number;
  readonly fulfilledThisSeason: number;
}

export interface CivPendingProposalUi {
  readonly id: number;
  readonly factionId: number;
  readonly envoyVipId: number;
  readonly kind: CivTreatyKind;
  readonly roiScore: number;
}

export interface CivFactionDiplomacyUi {
  readonly factionId: number;
  readonly factionName: string;
  readonly attitude: number;
  readonly modifiers: readonly {
    readonly code: string;
    readonly label: string;
    readonly delta: number;
    readonly expiresDay: number;
  }[];
  readonly treaties: readonly CivActiveTreatyUi[];
  readonly proposals: readonly CivPendingProposalUi[];
}

export interface CivBeaconWarningUi {
  readonly day: number;
  readonly armyId: number;
  readonly factionId: number;
  readonly etaDays: number;
  readonly troopCount: number;
  readonly weaponTier: "CRUDE" | "IRON" | "STEEL";
  readonly armorCoveragePct: number;
  readonly supplyIntegrityPct: number;
}

export interface CivExpeditionUiEntry {
  readonly id: number;
  readonly mission: ExpeditionMission;
  readonly targetNodeId: NodeId;
  readonly squadSize: number;
  readonly daysRemaining: number;
  readonly outbound: boolean;
  readonly outpostKind?: VassalOutpostKind;
}

export interface CivUiSnapshot {
  readonly day: number;
  readonly season: CivSeason;
  readonly fortressNodeId: NodeId;
  readonly nodes: readonly CivNodeUiEntry[];
  readonly edges: readonly CivEdgeUiEntry[];
  readonly diplomacy: readonly CivFactionDiplomacyUi[];
  readonly beaconWarnings: readonly CivBeaconWarningUi[];
  readonly expeditions: readonly CivExpeditionUiEntry[];
  readonly recentHistory: readonly {
    readonly id: number;
    readonly day: number;
    readonly category: WorldHistoryCategory;
    readonly nodeId: NodeId;
    readonly summary: string;
  }[];
  readonly rumorCount: number;
  readonly caravanCount: number;
  readonly armyCount: number;
}

export interface LegendsQueryFilter {
  readonly category?: WorldHistoryCategory;
  readonly nodeId?: NodeId;
  readonly vipId?: number;
  readonly factionId?: number;
  readonly limit?: number;
}

export interface LegendsHistoryItem {
  readonly id: number;
  readonly day: number;
  readonly category: WorldHistoryCategory;
  readonly nodeId: NodeId;
  readonly vipId: number;
  readonly summary: string;
}

export interface LegendsVipItem {
  readonly id: number;
  readonly name: string;
  readonly role: string;
  readonly factionId: number;
  readonly homeNodeId: NodeId;
  readonly currentNodeId: NodeId;
  readonly alive: boolean;
  readonly martialSkill: number;
  readonly craftSkill: number;
  readonly scars: readonly string[];
  readonly history: readonly string[];
}

export interface LegendsRumorItem {
  readonly id: number;
  readonly createdDay: number;
  readonly subjectNodeId: NodeId;
  readonly headline: string;
  readonly snapshotStatus: NodeReportedStatus;
}

export interface LegendsReport {
  readonly day: number;
  readonly season: CivSeason;
  readonly nodeCount: number;
  readonly activeCaravans: number;
  readonly activeArmies: number;
  readonly activeExpeditions: number;
  readonly totalHistoryEntries: number;
  readonly history: readonly LegendsHistoryItem[];
  readonly vips: readonly LegendsVipItem[];
  readonly rumors: readonly LegendsRumorItem[];
  readonly activeTreaties: readonly CivActiveTreatyUi[];
}

export interface CivNodeSnapshot {
  readonly id: NodeId;
  readonly name: string;
  readonly kind: CivNodeKind;
  readonly factionId: number;
  readonly mapX: number;
  readonly mapY: number;
  readonly pop: number;
  readonly garrison: number;
  readonly ironStock: number;
  readonly grainStock: number;
  readonly timberStock: number;
  readonly coalStock: number;
  readonly craftsStock: number;
  readonly luxuryStock: number;
  readonly weaponStock: number;
  readonly unrest: number;
  readonly beaconLevel: number;
  readonly intact: boolean;
  readonly nodeTier: number;
  readonly subsistenceBucket: number;
  readonly industryBucket: number;
  readonly luxuryCultureBucket: number;
  readonly infrastructureBucket: number;
  readonly prices: Readonly<Record<CivCommodityCode, number>>;
}

export interface ReadonlyCivView {
  readonly schemaVersion: number;
  readonly day: number;
  readonly season: CivSeason;
  readonly fortressNodeId: NodeId;
  readonly nodeIds: readonly NodeId[];
  listNodes(): readonly CivNodeSnapshot[];
  getNode(nodeId: NodeId): CivNodeSnapshot | null;
  listEdges(): readonly CivEdge[];
  listVips(): readonly CivVipEntry[];
  listArmies(): readonly ArmyPacket[];
  listCaravans(): readonly CaravanPacket[];
  listExpeditions(): readonly ExpeditionPacket[];
  listTreaties(): readonly ActiveTreaty[];
  listAttitudeModifiers(): readonly AttitudeModifier[];
  listPendingProposals(): readonly PendingEnvoyProposal[];
  listRumors(): readonly RumorPacket[];
  getNodeKnowledge(nodeId: NodeId): PlayerNodeKnowledge | null;
  listHistory(): readonly WorldHistoryEntry[];
  listBeaconWarnings(): readonly BeaconWarningRecord[];
  getDomesticDemand(): DomesticDemandState;
}

export function createReadonlyCivView(civ: ReadonlyCivWorldState): ReadonlyCivView {
  const buildNodeSnapshot = (id: NodeId): CivNodeSnapshot | null => {
    const n = civ.nodes;
    if (id <= 0 || id >= n.nextId || n.alive[id] !== 1) return null;
    const base = id * NUM_COMMODITIES;
    const prices: Record<CivCommodityCode, number> = {
      IRON: n.priceIndex[base + 0] ?? 100,
      GRAIN: n.priceIndex[base + 1] ?? 100,
      TIMBER: n.priceIndex[base + 2] ?? 100,
      CRAFTS: n.priceIndex[base + 3] ?? 100,
      LUXURY: n.priceIndex[base + 4] ?? 100,
      WEAPONS: n.priceIndex[base + 5] ?? 100,
    };
    return Object.freeze({
      id,
      name: n.names[id] ?? `Node #${id}`,
      kind: (n.kind[id] ?? 3) as CivNodeKind,
      factionId: n.factionId[id] ?? 5,
      mapX: n.mapX[id] ?? 0,
      mapY: n.mapY[id] ?? 0,
      pop: n.pop[id] ?? 0,
      garrison: n.garrison[id] ?? 0,
      ironStock: n.ironStock[id] ?? 0,
      grainStock: n.grainStock[id] ?? 0,
      timberStock: n.timberStock[id] ?? 0,
      coalStock: n.coalStock[id] ?? 0,
      craftsStock: n.craftsStock[id] ?? 0,
      luxuryStock: n.luxuryStock[id] ?? 0,
      weaponStock: n.weaponStock[id] ?? 0,
      unrest: n.unrest[id] ?? 0,
      beaconLevel: n.beaconLevel[id] ?? 0,
      intact: (n.intact[id] ?? 1) === 1,
      nodeTier: n.nodeTier[id] ?? 1,
      subsistenceBucket: n.subsistenceBucket[id] ?? 0,
      industryBucket: n.industryBucket[id] ?? 0,
      luxuryCultureBucket: n.luxuryCultureBucket[id] ?? 0,
      infrastructureBucket: n.infrastructureBucket[id] ?? 0,
      prices: Object.freeze(prices),
    });
  };

  const nodeIds: NodeId[] = [];
  for (let id = 1; id < civ.nodes.nextId; id++) {
    if (civ.nodes.alive[id] === 1) {
      nodeIds.push(asNodeId(id));
    }
  }
  const frozenNodeIds = Object.freeze(nodeIds);

  return Object.freeze({
    schemaVersion: civ.schemaVersion,
    get day() {
      return civ.day;
    },
    get season() {
      return seasonForDay(civ.day);
    },
    get fortressNodeId() {
      return civ.fortressNodeId;
    },
    nodeIds: frozenNodeIds,
    listNodes(): readonly CivNodeSnapshot[] {
      const out: CivNodeSnapshot[] = [];
      for (const id of frozenNodeIds) {
        const snap = buildNodeSnapshot(id);
        if (snap !== null) out.push(snap);
      }
      return Object.freeze(out);
    },
    getNode(nodeId: NodeId): CivNodeSnapshot | null {
      return buildNodeSnapshot(nodeId);
    },
    listEdges(): readonly CivEdge[] {
      return Object.freeze(civ.edges.map((e) => Object.freeze({ ...e })));
    },
    listVips(): readonly CivVipEntry[] {
      return Object.freeze(
        civ.vips.map((v) =>
          Object.freeze({
            ...v,
            scars: [...v.scars],
            history: [...v.history],
          }),
        ),
      );
    },
    listArmies(): readonly ArmyPacket[] {
      return Object.freeze(
        civ.armies.map((a) =>
          Object.freeze({
            ...a,
            path: [...a.path],
            equipment: Object.freeze({ ...a.equipment }),
          }),
        ),
      );
    },
    listCaravans(): readonly CaravanPacket[] {
      return Object.freeze(
        civ.caravans.map((c) =>
          Object.freeze({
            ...c,
            path: [...c.path],
            manifest: Object.freeze({ ...c.manifest }),
            rumorIds: [...c.rumorIds],
          }),
        ),
      );
    },
    listExpeditions(): readonly ExpeditionPacket[] {
      return Object.freeze(
        civ.expeditions.map((ex) =>
          Object.freeze({
            id: ex.id,
            mission: ex.mission,
            targetNodeId: ex.targetNodeId,
            targetEdgeId: ex.targetEdgeId,
            squadSize: ex.squadSize,
            blocksInvested: ex.blocksInvested,
            daysRemaining: ex.daysRemaining,
            outbound: ex.outbound,
            ...(ex.outpostKind !== undefined ? { outpostKind: ex.outpostKind } : {}),
            loot: Object.freeze({ ...ex.loot }),
            rumorIds: [...ex.rumorIds],
          }),
        ),
      );
    },
    listTreaties(): readonly ActiveTreaty[] {
      return Object.freeze(civ.treaties.map((t) => Object.freeze({ ...t })));
    },
    listAttitudeModifiers(): readonly AttitudeModifier[] {
      return Object.freeze(civ.attitudeModifiers.map((m) => Object.freeze({ ...m })));
    },
    listPendingProposals(): readonly PendingEnvoyProposal[] {
      return Object.freeze(civ.pendingProposals.map((p) => Object.freeze({ ...p })));
    },
    listRumors(): readonly RumorPacket[] {
      return Object.freeze(civ.rumors.map((r) => Object.freeze({ ...r })));
    },
    getNodeKnowledge(nodeId: NodeId): PlayerNodeKnowledge | null {
      const k = civ.playerKnowledgeByNode.get(nodeId);
      return k !== undefined ? Object.freeze({ ...k }) : null;
    },
    listHistory(): readonly WorldHistoryEntry[] {
      return Object.freeze(civ.history.map((h) => Object.freeze({ ...h })));
    },
    listBeaconWarnings(): readonly BeaconWarningRecord[] {
      return Object.freeze(
        civ.beaconWarnings.map((w) =>
          Object.freeze({ ...w, equipment: Object.freeze({ ...w.equipment }) }),
        ),
      );
    },
    getDomesticDemand(): DomesticDemandState {
      return Object.freeze({ ...civ.domesticDemand });
    },
  });
}

export function buildCivUiSnapshot(civView: ReadonlyCivView): CivUiSnapshot {
  const day = civView.day;
  const nodes: CivNodeUiEntry[] = [];
  for (const n of civView.listNodes()) {
    const knowledge = civView.getNodeKnowledge(n.id);
    const isFortress = n.id === civView.fortressNodeId;
    const lastReportDay = isFortress ? day : (knowledge?.lastReportDay ?? 0);
    const stalenessDays = isFortress ? 0 : Math.max(0, day - lastReportDay);
    const prices: Record<CivCommodityCode, number> = {
      IRON: n.prices.IRON,
      GRAIN: n.prices.GRAIN,
      TIMBER: n.prices.TIMBER,
      CRAFTS: n.prices.CRAFTS,
      LUXURY: n.prices.LUXURY,
      WEAPONS: n.prices.WEAPONS,
    };
    // Ensure all 6 codes are present and finite.
    for (const code of COMMODITY_CODES) {
      if (!Number.isFinite(prices[code])) prices[code] = 100;
    }
    nodes.push(
      Object.freeze({
        id: n.id,
        name: n.name,
        kind: n.kind,
        factionId: n.factionId,
        mapX: n.mapX,
        mapY: n.mapY,
        knownFactionId: isFortress ? n.factionId : (knowledge?.knownFactionId ?? n.factionId),
        knownKind: isFortress ? n.kind : (knowledge?.knownKind ?? n.kind),
        knownPop: isFortress ? n.pop : (knowledge?.knownPop ?? n.pop),
        knownUnrest: isFortress ? n.unrest : (knowledge?.knownUnrest ?? n.unrest),
        knownStatus: isFortress ? "PEACEFUL" : (knowledge?.knownStatus ?? "PEACEFUL"),
        lastReportDay,
        stalenessDays,
        stalenessTag: formatReportStalenessTag(stalenessDays),
        lastHeadline: isFortress
          ? "Fortress operational."
          : (knowledge?.lastHeadline ?? "No recent report."),
        beaconLevel: n.beaconLevel,
        nodeTier: n.nodeTier,
        subsistenceBucket: n.subsistenceBucket,
        industryBucket: n.industryBucket,
        luxuryCultureBucket: n.luxuryCultureBucket,
        infrastructureBucket: n.infrastructureBucket,
        prices: Object.freeze(prices),
      }),
    );
  }

  const edges: CivEdgeUiEntry[] = civView.listEdges().map((e) =>
    Object.freeze({
      id: e.id,
      fromNodeId: e.fromNodeId,
      toNodeId: e.toNodeId,
      travelDays: e.travelDays,
      roadLevel: e.roadLevel,
      winterImpassable: e.winterImpassable,
      bridgeCut: e.bridgeCut,
      availabilityMask: e.availabilityMask,
      transitCost: e.transitCost,
    }),
  );

  const modifiers = civView.listAttitudeModifiers();
  const treaties = civView.listTreaties();
  const proposals = civView.listPendingProposals();
  const diplomacy: CivFactionDiplomacyUi[] = [1, 2, 3, 4].map((fid) => {
    const fMods = modifiers.filter((m) => m.factionId === fid && m.expiresDay >= day);
    const attitude = fMods.reduce((sum, m) => sum + m.delta, 0);
    return Object.freeze({
      factionId: fid,
      factionName: factionName(fid),
      attitude,
      modifiers: Object.freeze(
        fMods.slice(0, 8).map((m) =>
          Object.freeze({
            code: m.code,
            label: m.label,
            delta: m.delta,
            expiresDay: m.expiresDay,
          }),
        ),
      ),
      treaties: Object.freeze(
        treaties
          .filter((t) => t.factionId === fid)
          .map((t) =>
            Object.freeze({
              id: t.id,
              factionId: t.factionId,
              kind: t.kind,
              expiresDay: t.expiresDay,
              quotaPerSeason: t.quotaPerSeason,
              fulfilledThisSeason: t.fulfilledThisSeason,
            }),
          ),
      ),
      proposals: Object.freeze(
        proposals
          .filter((p) => p.factionId === fid)
          .map((p) =>
            Object.freeze({
              id: p.id,
              factionId: p.factionId,
              envoyVipId: p.envoyVipId,
              kind: p.kind,
              roiScore: p.roiScore,
            }),
          ),
      ),
    });
  });

  const beaconWarnings: CivBeaconWarningUi[] = civView
    .listBeaconWarnings()
    .slice(-5)
    .map((w) =>
      Object.freeze({
        day: w.day,
        armyId: w.armyId,
        factionId: w.factionId,
        etaDays: w.etaDays,
        troopCount: w.troopCount,
        weaponTier: w.equipment.weaponTier,
        armorCoveragePct: w.equipment.armorCoveragePct,
        supplyIntegrityPct: w.equipment.supplyIntegrityPct,
      }),
    );

  const expeditions: CivExpeditionUiEntry[] = civView.listExpeditions().map((ex) =>
    Object.freeze({
      id: ex.id,
      mission: ex.mission,
      targetNodeId: ex.targetNodeId,
      squadSize: ex.squadSize,
      daysRemaining: ex.daysRemaining,
      outbound: ex.outbound,
      ...(ex.outpostKind !== undefined ? { outpostKind: ex.outpostKind } : {}),
    }),
  );

  const recentHistory = civView
    .listHistory()
    .slice(-12)
    .reverse()
    .map((h) =>
      Object.freeze({
        id: h.id,
        day: h.day,
        category: h.category,
        nodeId: h.nodeId,
        summary: h.summary,
      }),
    );

  return Object.freeze({
    day,
    season: civView.season,
    fortressNodeId: civView.fortressNodeId,
    nodes: Object.freeze(nodes),
    edges: Object.freeze(edges),
    diplomacy: Object.freeze(diplomacy),
    beaconWarnings: Object.freeze(beaconWarnings),
    expeditions: Object.freeze(expeditions),
    recentHistory: Object.freeze(recentHistory),
    rumorCount: civView.listRumors().length,
    caravanCount: civView.listCaravans().length,
    armyCount: civView.listArmies().length,
  });
}

export type {
  CivCommodityCode,
  CivNodeKind,
  CivSeason,
  CivTreatyKind,
  EquipmentVector,
  ExpeditionMission,
  NodeReportedStatus,
  TreatyRoiBreakdown,
  VassalOutpostKind,
  WorldHistoryCategory,
};
