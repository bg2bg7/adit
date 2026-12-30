import type { NodeId } from "@adit/raws";
import type { CivPrngState } from "./prng";

export const CIV_SCHEMA_VERSION = 3;

export const CIV_DAYS_PER_SEASON = 21;
export const CIV_SEASONS_PER_YEAR = 4;
export const CIV_DAYS_PER_YEAR = CIV_DAYS_PER_SEASON * CIV_SEASONS_PER_YEAR;
export const CIV_MAP_WIDTH = 44;
export const CIV_MAP_HEIGHT = 24;
export const CIV_PRICE_PAR = 100;
export const CIV_PRICE_MIN = 15;
export const CIV_PRICE_MAX = 500;

export type CivSeason = "SPRING" | "SUMMER" | "AUTUMN" | "WINTER";

export const CivSeasonBit = {
  SPRING: 1 << 0,
  SUMMER: 1 << 1,
  AUTUMN: 1 << 2,
  WINTER: 1 << 3,
  ALL: 0b1111,
} as const;

export function seasonToBit(season: CivSeason): number {
  switch (season) {
    case "SPRING":
      return CivSeasonBit.SPRING;
    case "SUMMER":
      return CivSeasonBit.SUMMER;
    case "AUTUMN":
      return CivSeasonBit.AUTUMN;
    case "WINTER":
      return CivSeasonBit.WINTER;
  }
}

export type CivGrowthBucket = "SUBSISTENCE" | "INDUSTRY" | "LUXURY_CULTURE" | "INFRASTRUCTURE";

export interface LuxuryBasketItem {
  readonly category: string;
  readonly value: number;
}

export type CivEspionageRole = "NONE" | "SPY" | "THIEF" | "SABOTEUR";

export function getSeasonForDay(day: number): CivSeason {
  const s = Math.floor(Math.max(0, day) / CIV_DAYS_PER_SEASON) % CIV_SEASONS_PER_YEAR;
  if (s === 0) return "SPRING";
  if (s === 1) return "SUMMER";
  if (s === 2) return "AUTUMN";
  return "WINTER";
}

export const CivFactionId = {
  DWARF: 1,
  HUMAN: 2,
  ELF: 3,
  GOBLIN: 4,
  NEUTRAL: 5,
} as const;
export type CivFactionId = (typeof CivFactionId)[keyof typeof CivFactionId];

export const CivNodeKind = {
  FORTRESS: 1,
  MOUNTAINHOME: 2,
  HUMAN_TOWN: 3,
  ELVEN_GROVE: 4,
  GOBLIN_PIT: 5,
  RUIN: 6,
  MOUNTAIN_PASS: 7,
  RIVER_PORT: 8,
  VASSAL_LOGGING: 9,
  VASSAL_GRANGE: 10,
  VASSAL_SALTWORKS: 11,
  VASSAL_WATCHTOWER: 12,
  RETIRED_FORTRESS: 13,
} as const;
export type CivNodeKind = (typeof CivNodeKind)[keyof typeof CivNodeKind];

export const CivCommodityIndex = {
  IRON: 0,
  GRAIN: 1,
  TIMBER: 2,
  CRAFTS: 3,
  LUXURY: 4,
  WEAPONS: 5,
} as const;
export const NUM_CIV_COMMODITIES = 6;

export type CivCommodityCode = "IRON" | "GRAIN" | "TIMBER" | "CRAFTS" | "LUXURY" | "WEAPONS";

export const ALL_CIV_COMMODITIES: readonly CivCommodityCode[] = [
  "IRON",
  "GRAIN",
  "TIMBER",
  "CRAFTS",
  "LUXURY",
  "WEAPONS",
];

export interface CommodityBundle {
  IRON: number;
  GRAIN: number;
  TIMBER: number;
  CRAFTS: number;
  LUXURY: number;
  WEAPONS: number;
}

export function createEmptyBundle(): CommodityBundle {
  return { IRON: 0, GRAIN: 0, TIMBER: 0, CRAFTS: 0, LUXURY: 0, WEAPONS: 0 };
}

export function getBundleAmount(bundle: Partial<CommodityBundle>, code: CivCommodityCode): number {
  switch (code) {
    case "IRON":
      return bundle.IRON ?? 0;
    case "GRAIN":
      return bundle.GRAIN ?? 0;
    case "TIMBER":
      return bundle.TIMBER ?? 0;
    case "CRAFTS":
      return bundle.CRAFTS ?? 0;
    case "LUXURY":
      return bundle.LUXURY ?? 0;
    case "WEAPONS":
      return bundle.WEAPONS ?? 0;
  }
}

export function commodityIndex(code: CivCommodityCode): number {
  switch (code) {
    case "IRON":
      return CivCommodityIndex.IRON;
    case "GRAIN":
      return CivCommodityIndex.GRAIN;
    case "TIMBER":
      return CivCommodityIndex.TIMBER;
    case "CRAFTS":
      return CivCommodityIndex.CRAFTS;
    case "LUXURY":
      return CivCommodityIndex.LUXURY;
    case "WEAPONS":
      return CivCommodityIndex.WEAPONS;
  }
}

export interface CivNodeStore {
  readonly capacity: number;
  nextId: number;
  readonly alive: Uint8Array;
  readonly kind: Uint8Array;
  readonly factionId: Uint8Array;
  readonly mapX: Int16Array;
  readonly mapY: Int16Array;
  readonly pop: Int32Array;
  readonly garrison: Int32Array;
  readonly ironStock: Int32Array;
  readonly grainStock: Int32Array;
  readonly timberStock: Int32Array;
  readonly coalStock: Int32Array;
  readonly craftsStock: Int32Array;
  readonly luxuryStock: Int32Array;
  readonly weaponStock: Int32Array;
  readonly unrest: Uint16Array;
  readonly beaconLevel: Uint8Array;
  readonly intact: Uint8Array;
  readonly priceIndex: Int32Array;
  readonly subsistenceBucket: Int32Array;
  readonly industryBucket: Int32Array;
  readonly luxuryCultureBucket: Int32Array;
  readonly infrastructureBucket: Int32Array;
  readonly nodeTier: Uint8Array;
  readonly names: string[];
}

export function createCivNodeStore(capacity: number): CivNodeStore {
  const nodeTier = new Uint8Array(new SharedArrayBuffer(capacity));
  nodeTier.fill(1);
  return {
    capacity,
    nextId: 1,
    alive: new Uint8Array(new SharedArrayBuffer(capacity)),
    kind: new Uint8Array(new SharedArrayBuffer(capacity)),
    factionId: new Uint8Array(new SharedArrayBuffer(capacity)),
    mapX: new Int16Array(new SharedArrayBuffer(capacity * 2)),
    mapY: new Int16Array(new SharedArrayBuffer(capacity * 2)),
    pop: new Int32Array(new SharedArrayBuffer(capacity * 4)),
    garrison: new Int32Array(new SharedArrayBuffer(capacity * 4)),
    ironStock: new Int32Array(new SharedArrayBuffer(capacity * 4)),
    grainStock: new Int32Array(new SharedArrayBuffer(capacity * 4)),
    timberStock: new Int32Array(new SharedArrayBuffer(capacity * 4)),
    coalStock: new Int32Array(new SharedArrayBuffer(capacity * 4)),
    craftsStock: new Int32Array(new SharedArrayBuffer(capacity * 4)),
    luxuryStock: new Int32Array(new SharedArrayBuffer(capacity * 4)),
    weaponStock: new Int32Array(new SharedArrayBuffer(capacity * 4)),
    unrest: new Uint16Array(new SharedArrayBuffer(capacity * 2)),
    beaconLevel: new Uint8Array(new SharedArrayBuffer(capacity)),
    intact: new Uint8Array(new SharedArrayBuffer(capacity)),
    priceIndex: new Int32Array(new SharedArrayBuffer(capacity * NUM_CIV_COMMODITIES * 4)),
    subsistenceBucket: new Int32Array(new SharedArrayBuffer(capacity * 4)),
    industryBucket: new Int32Array(new SharedArrayBuffer(capacity * 4)),
    luxuryCultureBucket: new Int32Array(new SharedArrayBuffer(capacity * 4)),
    infrastructureBucket: new Int32Array(new SharedArrayBuffer(capacity * 4)),
    nodeTier,
    names: new Array<string>(capacity).fill(""),
  };
}

export interface CivEdge {
  readonly id: number;
  readonly fromNodeId: NodeId;
  readonly toNodeId: NodeId;
  travelDays: number;
  terrainHazard: number;
  roadLevel: number;
  winterImpassable: boolean;
  bridgeCut: boolean;
  availabilityMask: number;
  transitCost: number;
}

export type CivVipRole =
  "RULER" | "GENERAL" | "MASTER_SMITH" | "HIGH_PRIEST" | "ENVOY" | "TRAVELER" | "HERO";

export type CivWeaponMaterial = "COPPER" | "IRON" | "STEEL";

export interface CivVipEntry {
  readonly id: number;
  readonly name: string;
  readonly role: CivVipRole;
  readonly factionId: number;
  readonly homeNodeId: NodeId;
  currentNodeId: NodeId;
  alive: boolean;
  martialSkill: number;
  craftSkill: number;
  weaponQuality: number;
  armorQuality: number;
  weaponMaterialCode: CivWeaponMaterial;
  readonly scars: string[];
  readonly history: string[];
}

export interface EquipmentVector {
  readonly weaponTier: "CRUDE" | "IRON" | "STEEL";
  readonly armorCoveragePct: number;
  readonly avgQuality: number;
  readonly supplyIntegrityPct: number;
}

export interface ArmyPacket {
  readonly id: number;
  readonly factionId: number;
  readonly originNodeId: NodeId;
  readonly targetNodeId: NodeId;
  currentNodeId: NodeId;
  nextNodeId: NodeId;
  path: NodeId[];
  daysToNextEdge: number;
  troopCount: number;
  readonly generalVipId: number;
  equipment: EquipmentVector;
  beaconWarned: boolean;
  retreating: boolean;
}

export interface CaravanPacket {
  readonly id: number;
  readonly factionId: number;
  readonly originNodeId: NodeId;
  readonly targetNodeId: NodeId;
  currentNodeId: NodeId;
  nextNodeId: NodeId;
  path: NodeId[];
  daysToNextEdge: number;
  readonly manifest: CommodityBundle;
  readonly coinBudget: number;
  readonly rumorIds: number[];
  readonly isVassalWagon: boolean;
  readonly isPilgrim?: boolean;
}

export interface MineSponsorshipContract {
  readonly id: number;
  readonly nodeId: NodeId;
  picksRemaining: number;
  drinkRemaining: number;
  expiresDay: number;
  bonusIronProduced: number;
}

export interface CivImportOrder {
  readonly id: number;
  readonly commodity: CivCommodityCode;
  quantityRemaining: number;
  readonly premiumPct: number;
  readonly expiresDay: number;
}

export interface ReligiousStandingState {
  reliquaryCount: number;
  desecrationCount: number;
  hellCultActive: boolean;
  embargoActive: boolean;
}

export type VassalOutpostKind = "LOGGING" | "GRANGE" | "SALTWORKS" | "WATCHTOWER";

export type ExpeditionMission =
  | "SCOUT"
  | "INTERDICT_SUPPLY"
  | "CUT_BRIDGE"
  | "FOUND_OUTPOST"
  | "BUILD_ROAD"
  | "BUILD_CANAL"
  | "BUILD_BEACON";

export interface ExpeditionPacket {
  readonly id: number;
  readonly mission: ExpeditionMission;
  readonly targetNodeId: NodeId;
  readonly targetEdgeId: number;
  readonly squadSize: number;
  readonly blocksInvested: number;
  daysRemaining: number;
  outbound: boolean;
  readonly outpostKind?: VassalOutpostKind;
  readonly loot: CommodityBundle;
  readonly rumorIds: number[];
}

export type CivTreatyKind =
  "OPEN_TRADE" | "MUTUAL_DEFENSE" | "TIMBER_QUOTA" | "TRIBUTE_DEMAND" | "SAFE_PASSAGE";

export interface AttitudeModifier {
  readonly id: number;
  readonly factionId: number;
  readonly code: string;
  readonly label: string;
  readonly delta: number;
  readonly expiresDay: number;
}

export interface ActiveTreaty {
  readonly id: number;
  readonly factionId: number;
  readonly kind: CivTreatyKind;
  readonly signedDay: number;
  readonly expiresDay: number;
  readonly quotaPerSeason: number;
  fulfilledThisSeason: number;
}

export interface PendingEnvoyProposal {
  readonly id: number;
  readonly factionId: number;
  readonly envoyVipId: number;
  readonly kind: CivTreatyKind;
  readonly roiScore: number;
  readonly proposedDay: number;
}

export interface TreatyRoiBreakdown {
  readonly roiScore: number;
  readonly accept: boolean;
  readonly attitudeSum: number;
  readonly tradeComplementarity: number;
  readonly renownFactor: number;
  readonly militaryBalance: number;
  readonly quotaBurden: number;
}

export type NodeReportedStatus = "PEACEFUL" | "CONQUERED" | "FAMINE" | "SIEGED" | "BOOM";

export interface RumorPacket {
  readonly id: number;
  readonly createdDay: number;
  readonly subjectNodeId: NodeId;
  readonly headline: string;
  readonly snapshotPop: number;
  readonly snapshotFactionId: number;
  readonly snapshotKind: CivNodeKind;
  readonly snapshotUnrest: number;
  readonly snapshotStatus: NodeReportedStatus;
}

export interface PlayerNodeKnowledge {
  readonly nodeId: NodeId;
  knownName: string;
  knownFactionId: number;
  knownKind: CivNodeKind;
  knownPop: number;
  knownUnrest: number;
  knownStatus: NodeReportedStatus;
  lastReportDay: number;
  lastHeadline: string;
}

export type WorldHistoryCategory =
  | "FOUNDING"
  | "CONQUEST"
  | "TREATY"
  | "SIEGE"
  | "TRADE"
  | "ARTIFACT"
  | "OUTPOST"
  | "RETIREMENT"
  | "FAMINE";

export interface WorldHistoryEntry {
  readonly id: number;
  readonly day: number;
  readonly category: WorldHistoryCategory;
  readonly nodeId: NodeId;
  readonly vipId: number;
  readonly summary: string;
}

export interface DomesticDemandState {
  wealthyCitizenCount: number;
  totalCitizenWealth: number;
  fortressRenown: number;
  vaultCoinCount: number;
}

export interface BeaconWarningRecord {
  readonly day: number;
  readonly armyId: number;
  readonly factionId: number;
  readonly etaDays: number;
  readonly troopCount: number;
  readonly equipment: EquipmentVector;
}

export type CivCommand =
  | {
      readonly kind: "AdvanceCivDay";
      readonly dayIndex: number;
    }
  | {
      readonly kind: "CaravanDeparted";
      readonly factionId: number;
      readonly targetNodeId: NodeId;
      readonly exportedGoods: Partial<CommodityBundle>;
      readonly importedValue: number;
      readonly vaultCoinsPaid: number;
    }
  | {
      readonly kind: "RaidOutcome";
      readonly factionId: number;
      readonly raidersKilled: number;
      readonly citizensLost: number;
      readonly generalSlainVipId?: number;
    }
  | {
      readonly kind: "ArtifactRenownBoost";
      readonly artifactId: number;
      readonly artifactName: string;
      readonly renownDelta: number;
      readonly totalRenown: number;
    }
  | {
      readonly kind: "ExpeditionDispatched";
      readonly mission: ExpeditionMission;
      readonly targetNodeId: NodeId;
      readonly targetEdgeId?: number;
      readonly squadSize: number;
      readonly blocksInvested?: number;
      readonly outpostKind?: VassalOutpostKind;
    }
  | {
      readonly kind: "OutpostFounded";
      readonly targetNodeId: NodeId;
      readonly outpostKind: VassalOutpostKind;
      readonly assignedWorkers: number;
    }
  | {
      readonly kind: "TreatyDecision";
      readonly factionId: number;
      readonly treatyKind: CivTreatyKind;
      readonly action: "PROPOSE" | "ACCEPT" | "REJECT" | "CANCEL";
      readonly proposalId?: number;
    }
  | {
      readonly kind: "DomesticDemandSignal";
      readonly wealthyCitizenCount: number;
      readonly totalCitizenWealth: number;
      readonly fortressRenown: number;
      readonly vaultCoinCount: number;
    }
  | {
      readonly kind: "SponsorFrontierMine";
      readonly nodeId: NodeId;
      readonly picksDelivered: number;
      readonly drinkDelivered: number;
    }
  | {
      readonly kind: "InvestCivicProject";
      readonly nodeId: NodeId;
      readonly amount: number;
      readonly targetBucket: CivGrowthBucket;
    }
  | {
      readonly kind: "PostCivImportOrder";
      readonly commodity: CivCommodityCode;
      readonly quantity: number;
      readonly premiumPct: number;
    }
  | {
      readonly kind: "ReligiousStandingSignal";
      readonly reliquaryCount: number;
      readonly desecrationCount: number;
      readonly hellCultActive: boolean;
    };

export type CivEvent =
  | {
      readonly kind: "CivDayAdvanced";
      readonly dayIndex: number;
      readonly nodeCount: number;
    }
  | {
      readonly kind: "CaravanArrived";
      readonly day: number;
      readonly caravanId: number;
      readonly factionId: number;
      readonly originNodeId: NodeId;
      readonly manifest: CommodityBundle;
      readonly coinBudget: number;
      readonly isVassalWagon: boolean;
      readonly isPilgrim?: boolean;
    }
  | {
      readonly kind: "SiegeSpawned";
      readonly day: number;
      readonly armyId: number;
      readonly factionId: number;
      readonly originNodeId: NodeId;
      readonly generalVipId: number;
      readonly generalName: string;
      readonly generalMartialSkill: number;
      readonly generalWeaponMaterial: CivWeaponMaterial;
      readonly generalWeaponQuality: number;
      readonly generalArmorQuality: number;
      readonly generalScars: readonly string[];
      readonly troopCount: number;
      readonly equipment: EquipmentVector;
    }
  | {
      readonly kind: "MigrantsDispatched";
      readonly day: number;
      readonly count: number;
      readonly originNodeId: NodeId;
      readonly reason: "RENOWN" | "REFUGEE_FAMINE";
      readonly startingCoin?: number;
      readonly avgSkillBonus?: number;
    }
  | {
      readonly kind: "ExpeditionReturned";
      readonly day: number;
      readonly expeditionId: number;
      readonly mission: ExpeditionMission;
      readonly targetNodeId: NodeId;
      readonly squadSize: number;
      readonly success: boolean;
      readonly loot: CommodityBundle;
    }
  | {
      readonly kind: "EnvoyTreatyProposed";
      readonly day: number;
      readonly proposalId: number;
      readonly factionId: number;
      readonly envoyVipId: number;
      readonly envoyName: string;
      readonly treatyKind: CivTreatyKind;
      readonly roiScore: number;
    }
  | {
      readonly kind: "TavernVisitorArrived";
      readonly day: number;
      readonly vipId: number;
      readonly visitorName: string;
      readonly role: string;
      readonly originNodeId: NodeId;
      readonly espionageRole?: CivEspionageRole;
      readonly hostileFactionId?: number;
    }
  | {
      readonly kind: "RumorPacketDelivered";
      readonly day: number;
      readonly rumorId: number;
      readonly carrier: "CARAVAN" | "SCOUT" | "VISITOR";
      readonly subjectNodeId: NodeId;
      readonly headline: string;
    }
  | {
      readonly kind: "BeaconEarlyWarning";
      readonly day: number;
      readonly armyId: number;
      readonly factionId: number;
      readonly etaDays: number;
      readonly troopCount: number;
      readonly equipment: EquipmentVector;
    }
  | {
      readonly kind: "TransitTollCollected";
      readonly day: number;
      readonly caravanId: number;
      readonly edgeId: number;
      readonly amount: number;
    }
  | {
      readonly kind: "AlliedReliefDispatched";
      readonly day: number;
      readonly allyNodeId: NodeId;
      readonly allyFactionId: number;
      readonly targetArmyId: number;
      readonly hostileTroopsRemoved: number;
    };

export interface CivWorldState {
  readonly schemaVersion: number;
  day: number;
  readonly prng: CivPrngState;
  fortressNodeId: NodeId;
  readonly nodes: CivNodeStore;
  readonly edges: CivEdge[];
  readonly vips: CivVipEntry[];
  readonly armies: ArmyPacket[];
  readonly caravans: CaravanPacket[];
  readonly expeditions: ExpeditionPacket[];
  readonly treaties: ActiveTreaty[];
  readonly attitudeModifiers: AttitudeModifier[];
  readonly pendingProposals: PendingEnvoyProposal[];
  readonly rumors: RumorPacket[];
  readonly rumorsAtNode: Map<NodeId, number[]>;
  readonly playerKnowledgeByNode: Map<NodeId, PlayerNodeKnowledge>;
  readonly history: WorldHistoryEntry[];
  readonly beaconWarnings: BeaconWarningRecord[];
  readonly domesticDemand: DomesticDemandState;
  readonly mineSponsorships: MineSponsorshipContract[];
  readonly importOrders: CivImportOrder[];
  readonly religiousStanding: ReligiousStandingState;
  transitTollRevenue: number;
  nextEdgeId: number;
  nextPacketId: number;
  nextTreatyId: number;
  nextModifierId: number;
  nextProposalId: number;
  nextRumorId: number;
  nextHistoryId: number;
  nextSponsorshipId: number;
  nextImportOrderId: number;
}

export interface ReadonlyCivWorldState {
  readonly schemaVersion: number;
  readonly day: number;
  readonly fortressNodeId: NodeId;
  readonly nodes: CivNodeStore;
  readonly edges: readonly CivEdge[];
  readonly vips: readonly CivVipEntry[];
  readonly armies: readonly ArmyPacket[];
  readonly caravans: readonly CaravanPacket[];
  readonly expeditions: readonly ExpeditionPacket[];
  readonly treaties: readonly ActiveTreaty[];
  readonly attitudeModifiers: readonly AttitudeModifier[];
  readonly pendingProposals: readonly PendingEnvoyProposal[];
  readonly rumors: readonly RumorPacket[];
  readonly playerKnowledgeByNode: ReadonlyMap<NodeId, PlayerNodeKnowledge>;
  readonly history: readonly WorldHistoryEntry[];
  readonly beaconWarnings: readonly BeaconWarningRecord[];
  readonly domesticDemand: DomesticDemandState;
  readonly mineSponsorships: readonly MineSponsorshipContract[];
  readonly importOrders: readonly CivImportOrder[];
  readonly religiousStanding: ReligiousStandingState;
  readonly transitTollRevenue: number;
}

export type EmbarkBiome =
  | "ALPINE_MOUNTAIN"
  | "TEMPERATE_FOREST"
  | "RIVER_VALLEY"
  | "ROLLING_HILLS"
  | "HIGHLAND_PASS"
  | "BADLANDS"
  | "RUINED_FRONTIER";

export type EmbarkWaterFeature = "NONE" | "BROOK" | "RIVER";

export interface EmbarkSiteNeighbor {
  readonly nodeId: NodeId;
  readonly name: string;
  readonly factionId: number;
  readonly factionName: string;
  readonly kind: CivNodeKind;
  readonly travelDays: number;
}

export interface EmbarkSitePreview {
  readonly nodeId: NodeId;
  readonly name: string;
  readonly mapX: number;
  readonly mapY: number;
  readonly kind: CivNodeKind;
  readonly factionId: number;
  readonly factionName: string;
  readonly biome: EmbarkBiome;
  readonly elevation: number;
  readonly waterFeature: EmbarkWaterFeature;
  readonly aquiferPresence: boolean;
  readonly neighbors: readonly EmbarkSiteNeighbor[];
  readonly suggestedSeed: number;
}
