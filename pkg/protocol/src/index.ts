import type { CivCommand, CivEvent } from "@adit/civ-core";
import {
  ALL_LABOR_TAGS,
  asBuildingId,
  asCreatureTypeId,
  asItemId,
  asItemTypeId,
  asJobId,
  asMaterialId,
  asNodeId,
  asReactionId,
  asRegionId,
  asRelationId,
  asSquadId,
  asStockpileId,
  asTileIndex,
  asUnitId,
  asWorkOrderId,
  asWorkshopTypeId,
  asZoneId,
  type BuildingId,
  type CalendarDate,
  type CalendarSeason,
  formatDwarfName,
  getCalendarDate,
  getCreatureTypeDef,
  getItemTypeDef,
  getMaterialDef,
  getReactionDef,
  getWorkshopTypeDef,
  type ItemId,
  type ItemTypeId,
  type JobId,
  LABOR_BIT_BREWING,
  LABOR_BIT_BY_TAG,
  LABOR_BIT_CARPENTRY,
  LABOR_BIT_COMBAT,
  LABOR_BIT_CONSTRUCTION,
  LABOR_BIT_COOKING,
  LABOR_BIT_FARMING,
  LABOR_BIT_HAULING,
  LABOR_BIT_MASONRY,
  LABOR_BIT_MECHANICS,
  LABOR_BIT_MEDICAL,
  LABOR_BIT_METALCRAFT,
  LABOR_BIT_MINING,
  LABOR_BIT_WOODCUTTING,
  type MaterialId,
  NO_BUILDING,
  NO_STOCKPILE,
  type NodeId,
  type RawRegistry,
  type ReactionId,
  type RegionId,
  type RelationId,
  type SquadId,
  type StockpileId,
  type TileIndex,
  type UnitId,
  type WorkOrderId,
  type WorkshopTypeId,
  type ZoneId,
} from "@adit/raws";
import type {
  AlertAction,
  AquiferKind,
  BreachObjective,
  BuildingStatus,
  ConstructionPlan,
  DebugEntityKind,
  DesignationFlag,
  EconomyPolicy,
  EngagementLeash,
  FormationKind,
  GasType,
  HazardSummary,
  HitZone,
  JobKind,
  LiquidKind,
  MedicalState,
  MoodState,
  PlateMode,
  ReadonlyWorldState,
  RelationKind,
  RelationTarget,
  SiegeObjectiveKind,
  SiegePhase,
  SimCommand,
  SimEvent,
  SpatterFlag,
  SquadSchedule,
  StockpilePresetCode,
  StratumLayer,
  SurfacePlantKind,
  TerrainConstructKind,
  ThoughtKind,
  TileShape,
  UnitFaction,
  UnitNobleRole,
  UnitStatus,
  WeatherKind,
  WorkOrderConditionOp,
  ZoneRole,
} from "@adit/sim-core";

export { type CalendarDate, type CalendarSeason, getCalendarDate };

export type Command = SimCommand | CivCommand;
export type TickEvent = SimEvent | CivEvent;

export type AnnouncementSeverity = "INFO" | "WARN" | "ALERT";

export interface AnnouncementEntry {
  readonly id: number;
  readonly tick: number;
  readonly severity: AnnouncementSeverity;
  readonly category: string;
  readonly text: string;
  readonly x?: number;
  readonly y?: number;
  readonly z?: number;
  readonly entityId?: number;
}

export interface QueuedReactionSnapshot {
  readonly reactionId: ReactionId;
  readonly reactionCode: string;
  readonly repeat: boolean;
  readonly workOrderId: WorkOrderId;
}

export interface UnitSnapshot {
  readonly id: UnitId;
  readonly name: string;
  readonly profession: string;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly status: UnitStatus;
  readonly faction: UnitFaction;
  readonly creatureTypeId: number;
  readonly laborMask: number;
  readonly onlyAssignedLabors: boolean;
  readonly hp: number;
  readonly maxHp: number;
  readonly thirst: number;
  readonly hunger: number;
  readonly fatigue: number;
  readonly activeJobId: JobId;
  readonly activeJobKind: JobKind;
  readonly woundFlags: number;
  readonly medicalState: MedicalState;
  readonly squadId: SquadId;
  readonly wallet: number;
  readonly moodScore: number;
  readonly stress: number;
  readonly moodState: MoodState;
  readonly nobleRole: UnitNobleRole;
  readonly skills: readonly number[];
}

export interface ItemSnapshot {
  readonly id: ItemId;
  readonly itemTypeId: ItemTypeId;
  readonly itemCode: string;
  readonly materialId: MaterialId;
  readonly count: number;
  readonly quality: number;
  readonly locationKind: number;
  readonly locationTarget: number;
  readonly reserved: boolean;
  readonly stockFlags: number;
  readonly artifactId: number;
}

export interface StockpileSnapshot {
  readonly id: StockpileId;
  readonly presetCode: StockpilePresetCode;
  readonly tileCount: number;
  readonly maxStacksPerTile: number;
  readonly desiredCount: number;
}

export interface ZoneSnapshot {
  readonly id: ZoneId;
  readonly role: ZoneRole;
  readonly ownerUnitId: UnitId;
  readonly tileCount: number;
  readonly rent: number;
}

export interface EconomySnapshot {
  readonly enabled: boolean;
  readonly autoActivate: boolean;
  readonly autoActivateMinPop: number;
  readonly fortressTreasury: number;
  readonly vaultCoinCount: number;
  readonly fortressRenown: number;
  readonly salesTaxCollected: number;
  readonly rentCollected: number;
  readonly coinHaulJobsCount: number;
  readonly basicWage: number;
  readonly skilledWage: number;
  readonly expertWage: number;
  readonly salesTaxBps: number;
  readonly rentTaxBps: number;
  readonly nobleStipend: number;
  readonly soldierStipend: number;
  readonly totalCitizenWealth: number;
  readonly minWallet: number;
  readonly medianWallet: number;
  readonly maxWallet: number;
  readonly zeroWalletCount: number;
  readonly totalBedrooms: number;
  readonly occupiedBedrooms: number;
  readonly vacantBedrooms: number;
  readonly avgBedroomRent: number;
}

export interface ArtifactSnapshot {
  readonly id: number;
  readonly name: string;
  readonly itemId: ItemId;
  readonly creatorUnitId: UnitId;
  readonly materialId: MaterialId;
  readonly createdTick: number;
  readonly renownValue: number;
}

export interface ThoughtSnapshot {
  readonly kind: ThoughtKind;
  readonly delta: number;
  readonly ticksRemaining: number;
}

export interface BuildingSnapshot {
  readonly id: BuildingId;
  readonly workshopTypeId: WorkshopTypeId;
  readonly workshopCode: string;
  readonly status: BuildingStatus;
  readonly originX: number;
  readonly originY: number;
  readonly originZ: number;
  readonly width: number;
  readonly height: number;
  readonly userSuspended: boolean;
  readonly requiresSmoothedFloor: boolean;
  readonly cropReady: boolean;
  readonly cropTicksRemaining: number;
  readonly activeState: number;
  readonly direction: number;
  readonly trapArmed: boolean;
  readonly cagedUnitId: UnitId;
  readonly queueLength: number;
  readonly queuedReactions: readonly QueuedReactionSnapshot[];
}

export interface SquadSnapshot {
  readonly id: SquadId;
  readonly name: string;
  readonly schedule: SquadSchedule;
  readonly stationTile: TileIndex | null;
  readonly memberIds: readonly UnitId[];
  readonly uniformCount: number;
  readonly leash: EngagementLeash;
  readonly leashRadius: number;
  readonly formation: FormationKind;
  readonly leaderUnitId: UnitId;
  readonly focusTargetId: UnitId;
  readonly alerted: boolean;
}

export interface RelationSnapshot {
  readonly id: RelationId;
  readonly kind: RelationKind;
  readonly actorUnitId: UnitId;
  readonly target: RelationTarget;
  readonly leashTiles: number;
  readonly alertSquadId: SquadId;
  readonly alertAction: AlertAction;
  readonly requireWarhornCrossZ: boolean;
  readonly supplyItemCode: string;
  readonly watchTile: TileIndex | null;
  readonly activeShiftOwner: UnitId;
}

export interface SiegeSnapshot {
  readonly id: number;
  readonly armyId: number;
  readonly factionId: number;
  readonly phase: SiegePhase;
  readonly objective: SiegeObjectiveKind;
  readonly weaponTier: "CRUDE" | "IRON" | "STEEL";
  readonly morale: number;
  readonly casualties: number;
  readonly initialStrength: number;
  readonly memberCount: number;
  readonly sapperCount: number;
  readonly scoutCount: number;
}

export interface WorkOrderSnapshot {
  readonly id: WorkOrderId;
  readonly enabled: boolean;
  readonly reactionId: ReactionId;
  readonly reactionCode: string;
  readonly batchSize: number;
  readonly conditions: readonly {
    readonly itemCode: string;
    readonly op: WorkOrderConditionOp;
    readonly threshold: number;
  }[];
}

export interface JobQueueSummary {
  readonly pendingMining: number;
  readonly pendingSmoothing: number;
  readonly readyConstructions: number;
  readonly queuedByLaborBit: Readonly<Record<string, number>>;
  readonly unhauledItemCount: number;
}

export interface ReadonlyWorldView {
  readonly tick: number;
  readonly width: number;
  readonly height: number;
  readonly depth: number;
  readonly raws: RawRegistry;
  getTileShape(x: number, y: number, z: number): TileShape;
  getTileMaterial(x: number, y: number, z: number): MaterialId;
  getTileFlags(x: number, y: number, z: number): number;
  getTileMeta(x: number, y: number, z: number): number;
  isTileRevealed(x: number, y: number, z: number): boolean;
  isTilePrioritySeal(x: number, y: number, z: number): boolean;
  isTileFortOwned(x: number, y: number, z: number): boolean;
  getTileAquifer(x: number, y: number, z: number): AquiferKind;
  isTileAdjacentToActiveAquifer(x: number, y: number, z: number): boolean;
  getTileStratumLayer(x: number, y: number, z: number): StratumLayer;
  getTileLiquid(x: number, y: number, z: number): number;
  getTileLiquidKind(x: number, y: number, z: number): LiquidKind;
  getTileTemperature(x: number, y: number, z: number): number;
  getTileSpatter(x: number, y: number, z: number): SpatterFlag;
  getTileDesignation(x: number, y: number, z: number): DesignationFlag;
  getTileSurfacePlant(x: number, y: number, z: number): SurfacePlantKind;
  getConstructionPlan(x: number, y: number, z: number): ConstructionPlan | undefined;
  getTileRegion(x: number, y: number, z: number): RegionId;
  getTileItems(x: number, y: number, z: number): readonly ItemSnapshot[];
  getTileBuildingId(x: number, y: number, z: number): BuildingId;
  getTileStockpileId(x: number, y: number, z: number): StockpileId;
  getTileZoneRoles(x: number, y: number, z: number): readonly ZoneRole[];
  getFreeItemsInRegion(itemTypeId: ItemTypeId, regionId: RegionId): readonly ItemId[];
  getActiveFluidChunkCount(): number;
  getActiveTempTileCount(): number;
  getActiveAquiferTileCount(): number;
  getActiveHazardChunkCount(): number;
  getTileGasType(x: number, y: number, z: number): GasType;
  getTileGasDensity(x: number, y: number, z: number): number;
  getTileRoofStress(x: number, y: number, z: number): number;
  isTileSeeping(x: number, y: number, z: number): boolean;
  isTileFoulLiquid(x: number, y: number, z: number): boolean;
  getHazardSummary(): HazardSummary;
  getConstructionPlanCount(): number;
  listIdleUnits(): readonly UnitId[];
  listUnits(): readonly UnitSnapshot[];
  getUnitInfo(unitId: UnitId): UnitSnapshot | null;
  getUnitName(unitId: UnitId): string;
  getUnitProfession(unitId: UnitId): string;
  getCalendarDate(): CalendarDate;
  listItems(): readonly ItemSnapshot[];
  getItemStockCounts(): Readonly<Record<string, number>>;
  listStockpiles(): readonly StockpileSnapshot[];
  listZones(): readonly ZoneSnapshot[];
  listBuildings(): readonly BuildingSnapshot[];
  listSquads(): readonly SquadSnapshot[];
  listRelations(): readonly RelationSnapshot[];
  listSieges(): readonly SiegeSnapshot[];
  listBreachObjectives(): readonly BreachObjective[];
  listLinks(): readonly {
    readonly triggerId: BuildingId;
    readonly targetIds: readonly BuildingId[];
  }[];
  listWorkOrders(): readonly WorkOrderSnapshot[];
  getJobQueueSummary(): JobQueueSummary;
  getTileItemCount(x: number, y: number, z: number): number;
  getDesignatedCount(): number;
  getEconomySummary(): EconomySnapshot;
  listArtifacts(): readonly ArtifactSnapshot[];
  getUnitThoughts(unitId: UnitId): readonly ThoughtSnapshot[];
  getWeather(): WeatherKind;
  getStallDiagnostic(x: number, y: number, z: number): string | null;
  getTradeLedger(): TradeLedgerSnapshot;
  getPantheon(): PantheonSnapshot;
  listMinecartRoutes(): readonly MinecartRouteSnapshot[];
  listAnnouncements(): readonly AnnouncementEntry[];
}

export interface MinecartRouteSnapshot {
  readonly id: number;
  readonly loadingBayId: BuildingId;
  readonly unloadingBayId: BuildingId;
  readonly itemTypeCode: string;
  readonly trackTiles: readonly { readonly x: number; readonly y: number; readonly z: number }[];
  readonly cartTileIndex: number;
  readonly cartX: number;
  readonly cartY: number;
  readonly cartZ: number;
  readonly phase: "LOADING" | "TO_UNLOAD" | "UNLOADING" | "TO_LOAD";
  readonly direction: 1 | -1;
  readonly cargoCount: number;
  readonly powered: boolean;
  readonly ticksPerTile: number;
  readonly cartCapacity: number;
  readonly totalDelivered: number;
}

export interface TradeLedgerCaravanEntry {
  readonly caravanId: number;
  readonly factionId: number;
  readonly originNodeId: NodeId;
  readonly treatyModifierBps: number;
  readonly coinBudget: number;
  readonly manifestSigned: boolean;
  readonly isPilgrim: boolean;
  readonly settled: boolean;
  readonly packAnimalCount: number;
  readonly offers: readonly {
    readonly itemCode: string;
    readonly materialCode: string;
    readonly count: number;
    readonly unitQuote: number;
    readonly isExoticLuxury: boolean;
  }[];
}

export interface TradeLedgerExportEntry {
  readonly itemId: ItemId;
  readonly itemCode: string;
  readonly count: number;
  readonly quality: number;
  readonly sellQuote: number;
}

export interface TradeLedgerSnapshot {
  readonly treasury: number;
  readonly creditBalance: number;
  readonly brokerAppraisalSkill: number;
  readonly activeCaravans: readonly TradeLedgerCaravanEntry[];
  readonly exportableItems: readonly TradeLedgerExportEntry[];
  readonly policies: readonly {
    readonly itemClass: string;
    readonly autoExportAbove: number;
    readonly autoImportBelow: number;
    readonly maxImportPrice: number;
    readonly autoApprove: boolean;
  }[];
  readonly importOrders: readonly {
    readonly orderId: number;
    readonly itemCode: string;
    readonly count: number;
    readonly maxUnitPrice: number;
    readonly bonusBps: number;
    readonly fulfilled: boolean;
  }[];
  readonly autoSettledContractsCount: number;
  readonly totalCaravanSalesTax: number;
}

export interface PantheonAspectSnapshot {
  readonly kind: string;
  readonly name: string;
  readonly myth: string;
  readonly sacredMaterialCode: string;
  readonly devotionScore: number;
  readonly violationsCount: number;
}

export interface PantheonSnapshot {
  readonly name: string;
  readonly aspects: readonly PantheonAspectSnapshot[];
  readonly templeTreasury: number;
  readonly altarCount: number;
  readonly reliquaryCount: number;
  readonly unburiedDeadCount: number;
  readonly totalFuneralsOfficiated: number;
}

export interface AditPlugin {
  readonly name: string;
  readonly tickInterval: number;
  onTick?(view: ReadonlyWorldView): readonly Command[];
  onEvent?(event: TickEvent, view: ReadonlyWorldView): readonly Command[];
}

const VALID_DEBUG_ENTITY_KINDS: ReadonlySet<string> = new Set<DebugEntityKind>([
  "DWARF",
  "PICK",
  "BOULDER",
  "LOG",
  "PLANT",
  "SEED",
  "DRINK",
  "MEAL",
  "BED",
  "TABLE",
  "CHAIR",
  "DOOR",
  "RAIDER",
  "BAR",
  "BLOCK",
  "FUEL",
  "ASH",
  "LYE",
  "TALLOW",
  "SOAP_BAR",
  "SAND",
  "GLASS_GOODS",
  "GLASS_WINDOW",
  "MECHANISM",
  "CAGE",
  "SWORD",
  "WAR_HAMMER",
  "HELM",
  "BREASTPLATE",
  "GAUNTLETS",
  "GREAVES",
  "THREAD",
  "CLOTH",
  "SPLINT",
  "TRACTION_BENCH",
  "CHEST",
  "SHEEP",
  "COW",
  "POULTRY",
  "COIN",
  "ROAST",
  "FINE_TUNIC",
  "CRAFT_GOOD",
  "ROUGH_GEM",
  "CUT_GEM",
  "ARTIFACT",
  "MILK_BUCKET",
  "WOOL_FLEECE",
  "EGG",
  "STATUE",
  "SHIELD",
  "CROSSBOW",
  "BOLT",
  "WARHORN",
  "POLEARM",
  "AXE",
  "WHEELBARROW",
  "HANDCART",
  "MINECART",
]);

const VALID_PRESETS: ReadonlySet<string> = new Set<StockpilePresetCode>([
  "ALL",
  "STONE",
  "WOOD",
  "FOOD",
  "DRINK",
  "FURNITURE",
  "TOOLS",
  "BLOCKS",
  "CUSTOM",
]);

const VALID_OPS: ReadonlySet<string> = new Set<WorkOrderConditionOp>(["LT", "LTE", "GT", "GTE"]);
const VALID_EDGES: ReadonlySet<string> = new Set(["NORTH", "SOUTH", "EAST", "WEST"]);
const VALID_SCHEDULES: ReadonlySet<string> = new Set<SquadSchedule>([
  "OFF_DUTY",
  "TRAIN",
  "STATION",
  "KILL",
]);
const VALID_LEASHES: ReadonlySet<string> = new Set<EngagementLeash>([
  "HOLD_LINE",
  "DEFEND_ZONE",
  "SKIRMISH",
  "PURSUE",
]);
const VALID_FORMATIONS: ReadonlySet<string> = new Set<FormationKind>([
  "LINE",
  "WEDGE",
  "SHIELD_WALL",
]);
const VALID_RELATION_KINDS: ReadonlySet<string> = new Set<RelationKind>([
  "ESCORT",
  "WATCH_AND_ALERT",
  "SUPPLY_FEED",
  "BUDDY_PAIR",
  "CLEAR_BEHIND",
  "RELIEVE_SHIFT",
]);
const VALID_ALERT_ACTIONS: ReadonlySet<string> = new Set<AlertAction>([
  "RALLY_TO_ACTOR",
  "HOLD_NEAREST_CHOKE",
  "SOUND_BURROW_ALARM",
]);
const VALID_SIEGE_OBJECTIVES: ReadonlySet<string> = new Set<SiegeObjectiveKind>([
  "BREACH_FORT",
  "RAID_PASTURE",
  "RAID_MARKET",
  "HUNT_VIP",
  "BLOCKADE_CARAVAN",
]);
const VALID_WEAPON_TIERS: ReadonlySet<string> = new Set(["CRUDE", "IRON", "STEEL"]);
const VALID_ENDPOINT_MODES: ReadonlySet<string> = new Set(["SOURCE", "DRAIN", "CLEAR"]);
const VALID_TERRAIN_CONSTRUCT_KINDS: ReadonlySet<string> = new Set<TerrainConstructKind>([
  "WALL",
  "FLOOR",
  "STAIR_UP",
  "STAIR_DOWN",
  "STAIR_UP_DOWN",
]);

function isValidTerrainConstructKind(value: unknown): value is TerrainConstructKind {
  return typeof value === "string" && VALID_TERRAIN_CONSTRUCT_KINDS.has(value);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isFiniteInt(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value);
}

function isValidDesignation(value: unknown): value is Exclude<DesignationFlag, 0> {
  return isFiniteInt(value) && value >= 1 && value <= 9;
}

function isValidZoneRole(value: unknown): value is Exclude<ZoneRole, 0> {
  return isFiniteInt(value) && value >= 1 && value <= 12;
}

function isValidPreset(value: unknown): value is StockpilePresetCode {
  return typeof value === "string" && VALID_PRESETS.has(value);
}

function isValidDebugKind(value: unknown): value is DebugEntityKind {
  return typeof value === "string" && VALID_DEBUG_ENTITY_KINDS.has(value);
}

export function validateCommand(raw: unknown): Command {
  if (!isRecord(raw)) {
    throw new Error("Command must be a plain object");
  }
  const kind = raw["kind"];
  if (kind === "DesignateBox") {
    const { x0, y0, z0, x1, y1, z1, designation } = raw;
    if (
      !isFiniteInt(x0) ||
      !isFiniteInt(y0) ||
      !isFiniteInt(z0) ||
      !isFiniteInt(x1) ||
      !isFiniteInt(y1) ||
      !isFiniteInt(z1) ||
      !isValidDesignation(designation)
    ) {
      throw new Error("Invalid DesignateBox command payload");
    }
    return { kind: "DesignateBox", x0, y0, z0, x1, y1, z1, designation };
  }
  if (kind === "CancelDesignation") {
    const { x0, y0, z0, x1, y1, z1 } = raw;
    if (
      !isFiniteInt(x0) ||
      !isFiniteInt(y0) ||
      !isFiniteInt(z0) ||
      !isFiniteInt(x1) ||
      !isFiniteInt(y1) ||
      !isFiniteInt(z1)
    ) {
      throw new Error("Invalid CancelDesignation command payload");
    }
    return { kind: "CancelDesignation", x0, y0, z0, x1, y1, z1 };
  }
  if (kind === "DesignateConstruct") {
    const { x, y, z, constructKind, prioritySeal } = raw;
    if (
      !isFiniteInt(x) ||
      !isFiniteInt(y) ||
      !isFiniteInt(z) ||
      !isValidTerrainConstructKind(constructKind)
    ) {
      throw new Error("Invalid DesignateConstruct command payload");
    }
    if (prioritySeal !== undefined && typeof prioritySeal !== "boolean") {
      throw new Error("DesignateConstruct.prioritySeal must be a boolean");
    }
    return {
      kind: "DesignateConstruct",
      x,
      y,
      z,
      constructKind,
      ...(prioritySeal !== undefined ? { prioritySeal } : {}),
    };
  }
  if (kind === "DesignateConstructBox") {
    const { x0, y0, z0, x1, y1, z1, constructKind, prioritySeal } = raw;
    if (
      !isFiniteInt(x0) ||
      !isFiniteInt(y0) ||
      !isFiniteInt(z0) ||
      !isFiniteInt(x1) ||
      !isFiniteInt(y1) ||
      !isFiniteInt(z1) ||
      !isValidTerrainConstructKind(constructKind)
    ) {
      throw new Error("Invalid DesignateConstructBox command payload");
    }
    if (prioritySeal !== undefined && typeof prioritySeal !== "boolean") {
      throw new Error("DesignateConstructBox.prioritySeal must be a boolean");
    }
    return {
      kind: "DesignateConstructBox",
      x0,
      y0,
      z0,
      x1,
      y1,
      z1,
      constructKind,
      ...(prioritySeal !== undefined ? { prioritySeal } : {}),
    };
  }
  if (kind === "CancelConstruct") {
    const { x, y, z } = raw;
    if (!isFiniteInt(x) || !isFiniteInt(y) || !isFiniteInt(z)) {
      throw new Error("Invalid CancelConstruct command payload");
    }
    return { kind: "CancelConstruct", x, y, z };
  }
  if (kind === "SpawnDebugEntity") {
    const {
      entityKind,
      x,
      y,
      z,
      materialCode,
      count,
      laborMask,
      onlyAssignedLabors,
      quality,
      combatSkill,
      tacticsSkill,
    } = raw;
    if (!isValidDebugKind(entityKind) || !isFiniteInt(x) || !isFiniteInt(y) || !isFiniteInt(z)) {
      throw new Error("Invalid SpawnDebugEntity command payload");
    }
    if (materialCode !== undefined && typeof materialCode !== "string") {
      throw new Error("SpawnDebugEntity.materialCode must be a string");
    }
    if (count !== undefined && (!isFiniteInt(count) || count <= 0)) {
      throw new Error("SpawnDebugEntity.count must be a positive integer");
    }
    if (laborMask !== undefined && (!isFiniteInt(laborMask) || laborMask < 0)) {
      throw new Error("SpawnDebugEntity.laborMask must be a non-negative integer");
    }
    if (onlyAssignedLabors !== undefined && typeof onlyAssignedLabors !== "boolean") {
      throw new Error("SpawnDebugEntity.onlyAssignedLabors must be a boolean");
    }
    if (quality !== undefined && (!isFiniteInt(quality) || quality < 0 || quality > 4)) {
      throw new Error("SpawnDebugEntity.quality must be an integer 0..4");
    }
    if (combatSkill !== undefined && (!isFiniteInt(combatSkill) || combatSkill < 0)) {
      throw new Error("SpawnDebugEntity.combatSkill must be a non-negative integer");
    }
    if (tacticsSkill !== undefined && (!isFiniteInt(tacticsSkill) || tacticsSkill < 0)) {
      throw new Error("SpawnDebugEntity.tacticsSkill must be a non-negative integer");
    }
    return {
      kind: "SpawnDebugEntity",
      entityKind,
      x,
      y,
      z,
      ...(materialCode !== undefined ? { materialCode } : {}),
      ...(count !== undefined ? { count } : {}),
      ...(laborMask !== undefined ? { laborMask } : {}),
      ...(onlyAssignedLabors !== undefined ? { onlyAssignedLabors } : {}),
      ...(quality !== undefined ? { quality } : {}),
      ...(combatSkill !== undefined ? { combatSkill } : {}),
      ...(tacticsSkill !== undefined ? { tacticsSkill } : {}),
    };
  }
  if (kind === "CreateStockpile") {
    const { x0, y0, z0, x1, y1, z1, presetCode, maxStacksPerTile } = raw;
    if (
      !isFiniteInt(x0) ||
      !isFiniteInt(y0) ||
      !isFiniteInt(z0) ||
      !isFiniteInt(x1) ||
      !isFiniteInt(y1) ||
      !isFiniteInt(z1) ||
      !isValidPreset(presetCode)
    ) {
      throw new Error("Invalid CreateStockpile command payload");
    }
    if (
      maxStacksPerTile !== undefined &&
      (!isFiniteInt(maxStacksPerTile) || maxStacksPerTile <= 0)
    ) {
      throw new Error("CreateStockpile.maxStacksPerTile must be positive int");
    }
    return {
      kind: "CreateStockpile",
      x0,
      y0,
      z0,
      x1,
      y1,
      z1,
      presetCode,
      ...(maxStacksPerTile !== undefined ? { maxStacksPerTile } : {}),
    };
  }
  if (kind === "ResizeStockpile") {
    const { stockpileId, mode, x0, y0, z0, x1, y1, z1 } = raw;
    if (
      !isFiniteInt(stockpileId) ||
      stockpileId < 0 ||
      (mode !== "ADD" && mode !== "REMOVE") ||
      !isFiniteInt(x0) ||
      !isFiniteInt(y0) ||
      !isFiniteInt(z0) ||
      !isFiniteInt(x1) ||
      !isFiniteInt(y1) ||
      !isFiniteInt(z1)
    ) {
      throw new Error("Invalid ResizeStockpile command payload");
    }
    return {
      kind: "ResizeStockpile",
      stockpileId: asStockpileId(stockpileId),
      mode,
      x0,
      y0,
      z0,
      x1,
      y1,
      z1,
    };
  }
  if (kind === "SetStockpileFilter") {
    const { stockpileId, presetCode, customItemCodes } = raw;
    if (!isFiniteInt(stockpileId) || stockpileId < 0 || !isValidPreset(presetCode)) {
      throw new Error("Invalid SetStockpileFilter command payload");
    }
    if (
      customItemCodes !== undefined &&
      (!Array.isArray(customItemCodes) ||
        !customItemCodes.every((s): s is string => typeof s === "string"))
    ) {
      throw new Error("SetStockpileFilter.customItemCodes must be string[]");
    }
    return {
      kind: "SetStockpileFilter",
      stockpileId: asStockpileId(stockpileId),
      presetCode,
      ...(customItemCodes !== undefined ? { customItemCodes } : {}),
    };
  }
  if (kind === "CopyStockpileSettings") {
    const { sourceId, targetId } = raw;
    if (!isFiniteInt(sourceId) || sourceId < 0 || !isFiniteInt(targetId) || targetId < 0) {
      throw new Error("Invalid CopyStockpileSettings command payload");
    }
    return {
      kind: "CopyStockpileSettings",
      sourceId: asStockpileId(sourceId),
      targetId: asStockpileId(targetId),
    };
  }
  if (kind === "DeleteStockpile") {
    const { stockpileId } = raw;
    if (!isFiniteInt(stockpileId) || stockpileId < 0) {
      throw new Error("Invalid DeleteStockpile command payload");
    }
    return { kind: "DeleteStockpile", stockpileId: asStockpileId(stockpileId) };
  }
  if (kind === "SetStockpileDesiredCount") {
    const { stockpileId, desiredCount } = raw;
    if (
      !isFiniteInt(stockpileId) ||
      stockpileId < 0 ||
      !isFiniteInt(desiredCount) ||
      desiredCount < 0 ||
      desiredCount > 100_000
    ) {
      throw new Error("Invalid SetStockpileDesiredCount command payload");
    }
    return {
      kind: "SetStockpileDesiredCount",
      stockpileId: asStockpileId(stockpileId),
      desiredCount,
    };
  }
  if (kind === "CreateZone") {
    const { role, x0, y0, z0, x1, y1, z1, ownerUnitId, initialRent } = raw;
    if (
      !isValidZoneRole(role) ||
      !isFiniteInt(x0) ||
      !isFiniteInt(y0) ||
      !isFiniteInt(z0) ||
      !isFiniteInt(x1) ||
      !isFiniteInt(y1) ||
      !isFiniteInt(z1)
    ) {
      throw new Error("Invalid CreateZone command payload");
    }
    if (ownerUnitId !== undefined && (!isFiniteInt(ownerUnitId) || ownerUnitId < 0)) {
      throw new Error("CreateZone.ownerUnitId must be non-negative int");
    }
    if (initialRent !== undefined && (!isFiniteInt(initialRent) || initialRent < 0)) {
      throw new Error("CreateZone.initialRent must be non-negative int");
    }
    return {
      kind: "CreateZone",
      role,
      x0,
      y0,
      z0,
      x1,
      y1,
      z1,
      ...(ownerUnitId !== undefined ? { ownerUnitId: asUnitId(ownerUnitId) } : {}),
      ...(initialRent !== undefined ? { initialRent } : {}),
    };
  }
  if (kind === "ResizeZone") {
    const { zoneId, mode, x0, y0, z0, x1, y1, z1 } = raw;
    if (
      !isFiniteInt(zoneId) ||
      zoneId < 0 ||
      (mode !== "ADD" && mode !== "REMOVE") ||
      !isFiniteInt(x0) ||
      !isFiniteInt(y0) ||
      !isFiniteInt(z0) ||
      !isFiniteInt(x1) ||
      !isFiniteInt(y1) ||
      !isFiniteInt(z1)
    ) {
      throw new Error("Invalid ResizeZone command payload");
    }
    return {
      kind: "ResizeZone",
      zoneId: asZoneId(zoneId),
      mode,
      x0,
      y0,
      z0,
      x1,
      y1,
      z1,
    };
  }
  if (kind === "FloodFillZone") {
    const { role, x, y, z, maxTiles, ownerUnitId, initialRent } = raw;
    if (!isValidZoneRole(role) || !isFiniteInt(x) || !isFiniteInt(y) || !isFiniteInt(z)) {
      throw new Error("Invalid FloodFillZone command payload");
    }
    if (maxTiles !== undefined && (!isFiniteInt(maxTiles) || maxTiles <= 0)) {
      throw new Error("FloodFillZone.maxTiles must be positive int");
    }
    if (ownerUnitId !== undefined && (!isFiniteInt(ownerUnitId) || ownerUnitId < 0)) {
      throw new Error("FloodFillZone.ownerUnitId must be non-negative int");
    }
    if (initialRent !== undefined && (!isFiniteInt(initialRent) || initialRent < 0)) {
      throw new Error("FloodFillZone.initialRent must be non-negative int");
    }
    return {
      kind: "FloodFillZone",
      role,
      x,
      y,
      z,
      ...(maxTiles !== undefined ? { maxTiles } : {}),
      ...(ownerUnitId !== undefined ? { ownerUnitId: asUnitId(ownerUnitId) } : {}),
      ...(initialRent !== undefined ? { initialRent } : {}),
    };
  }
  if (kind === "AssignZoneOwner") {
    const { zoneId, ownerUnitId } = raw;
    if (!isFiniteInt(zoneId) || zoneId < 0 || !isFiniteInt(ownerUnitId) || ownerUnitId < 0) {
      throw new Error("Invalid AssignZoneOwner command payload");
    }
    return {
      kind: "AssignZoneOwner",
      zoneId: asZoneId(zoneId),
      ownerUnitId: asUnitId(ownerUnitId),
    };
  }
  if (kind === "DeleteZone") {
    const { zoneId } = raw;
    if (!isFiniteInt(zoneId) || zoneId < 0) {
      throw new Error("Invalid DeleteZone command payload");
    }
    return { kind: "DeleteZone", zoneId: asZoneId(zoneId) };
  }
  if (kind === "PlaceBuilding") {
    const { workshopCode, x, y, z, width, height, requiresSmoothedFloor, direction } = raw;
    if (
      typeof workshopCode !== "string" ||
      workshopCode.length === 0 ||
      !isFiniteInt(x) ||
      !isFiniteInt(y) ||
      !isFiniteInt(z)
    ) {
      throw new Error("Invalid PlaceBuilding command payload");
    }
    if (width !== undefined && (!isFiniteInt(width) || width <= 0)) {
      throw new Error("PlaceBuilding.width must be positive int");
    }
    if (height !== undefined && (!isFiniteInt(height) || height <= 0)) {
      throw new Error("PlaceBuilding.height must be positive int");
    }
    if (requiresSmoothedFloor !== undefined && typeof requiresSmoothedFloor !== "boolean") {
      throw new Error("PlaceBuilding.requiresSmoothedFloor must be boolean");
    }
    if (direction !== undefined && (!isFiniteInt(direction) || direction < 0 || direction > 3)) {
      throw new Error("PlaceBuilding.direction must be an integer 0..3");
    }
    return {
      kind: "PlaceBuilding",
      workshopCode,
      x,
      y,
      z,
      ...(width !== undefined ? { width } : {}),
      ...(height !== undefined ? { height } : {}),
      ...(requiresSmoothedFloor !== undefined ? { requiresSmoothedFloor } : {}),
      ...(direction !== undefined ? { direction } : {}),
    };
  }
  if (kind === "CancelBuilding") {
    const { buildingId } = raw;
    if (!isFiniteInt(buildingId) || buildingId < 0) {
      throw new Error("Invalid CancelBuilding command payload");
    }
    return { kind: "CancelBuilding", buildingId: asBuildingId(buildingId) };
  }
  if (kind === "ToggleBuildingSuspend") {
    const { buildingId, suspended } = raw;
    if (!isFiniteInt(buildingId) || buildingId < 0 || typeof suspended !== "boolean") {
      throw new Error("Invalid ToggleBuildingSuspend command payload");
    }
    return {
      kind: "ToggleBuildingSuspend",
      buildingId: asBuildingId(buildingId),
      suspended,
    };
  }
  if (kind === "QueueWorkshopReaction") {
    const { buildingId, reactionCode, repeat } = raw;
    if (
      !isFiniteInt(buildingId) ||
      buildingId < 0 ||
      typeof reactionCode !== "string" ||
      reactionCode.length === 0
    ) {
      throw new Error("Invalid QueueWorkshopReaction command payload");
    }
    if (repeat !== undefined && typeof repeat !== "boolean") {
      throw new Error("QueueWorkshopReaction.repeat must be boolean");
    }
    return {
      kind: "QueueWorkshopReaction",
      buildingId: asBuildingId(buildingId),
      reactionCode,
      ...(repeat !== undefined ? { repeat } : {}),
    };
  }
  if (kind === "AddWorkOrder") {
    const { reactionCode, batchSize, conditions } = raw;
    if (
      typeof reactionCode !== "string" ||
      reactionCode.length === 0 ||
      !isFiniteInt(batchSize) ||
      batchSize <= 0 ||
      !Array.isArray(conditions)
    ) {
      throw new Error("Invalid AddWorkOrder command payload");
    }
    const parsedConds: { itemCode: string; op: WorkOrderConditionOp; threshold: number }[] = [];
    for (const c of conditions) {
      if (!isRecord(c)) throw new Error("WorkOrder condition must be object");
      const itemCode = c["itemCode"];
      const op = c["op"];
      const threshold = c["threshold"];
      if (
        typeof itemCode !== "string" ||
        itemCode.trim().length === 0 ||
        typeof op !== "string" ||
        !VALID_OPS.has(op) ||
        !isFiniteInt(threshold)
      ) {
        throw new Error("Invalid WorkOrder condition");
      }
      parsedConds.push({ itemCode, op: op as WorkOrderConditionOp, threshold });
    }
    return { kind: "AddWorkOrder", reactionCode, batchSize, conditions: parsedConds };
  }
  if (kind === "RemoveWorkOrder") {
    const { workOrderId } = raw;
    if (!isFiniteInt(workOrderId) || workOrderId < 0) {
      throw new Error("Invalid RemoveWorkOrder command payload");
    }
    return { kind: "RemoveWorkOrder", workOrderId: asWorkOrderId(workOrderId) };
  }
  if (kind === "ToggleWorkOrder") {
    const { workOrderId, enabled } = raw;
    if (!isFiniteInt(workOrderId) || workOrderId < 0 || typeof enabled !== "boolean") {
      throw new Error("Invalid ToggleWorkOrder command payload");
    }
    return { kind: "ToggleWorkOrder", workOrderId: asWorkOrderId(workOrderId), enabled };
  }
  if (kind === "SetUnitLabor") {
    const { updates } = raw;
    if (!Array.isArray(updates)) {
      throw new Error("SetUnitLabor.updates must be an array");
    }
    const parsed: { unitId: UnitId; laborMask: number; onlyAssignedLabors?: boolean }[] = [];
    for (const u of updates) {
      if (!isRecord(u)) throw new Error("SetUnitLabor update must be object");
      const unitId = u["unitId"];
      const laborMask = u["laborMask"];
      const onlyAssignedLabors = u["onlyAssignedLabors"];
      if (!isFiniteInt(unitId) || unitId < 0 || !isFiniteInt(laborMask) || laborMask < 0) {
        throw new Error("Invalid SetUnitLabor update entry");
      }
      if (onlyAssignedLabors !== undefined && typeof onlyAssignedLabors !== "boolean") {
        throw new Error("SetUnitLabor.onlyAssignedLabors must be boolean");
      }
      parsed.push({
        unitId: asUnitId(unitId),
        laborMask,
        ...(onlyAssignedLabors !== undefined ? { onlyAssignedLabors } : {}),
      });
    }
    return { kind: "SetUnitLabor", updates: parsed };
  }
  if (kind === "SpawnRaid") {
    const {
      count,
      edge,
      z,
      objective,
      sapperCount,
      weaponTier,
      armorCoveragePct,
      supplyIntegrityPct,
    } = raw;
    if (!isFiniteInt(count) || count <= 0) {
      throw new Error("Invalid SpawnRaid command payload");
    }
    if (edge !== undefined && (typeof edge !== "string" || !VALID_EDGES.has(edge))) {
      throw new Error("Invalid SpawnRaid.edge");
    }
    if (z !== undefined && !isFiniteInt(z)) {
      throw new Error("Invalid SpawnRaid.z");
    }
    if (
      objective !== undefined &&
      (typeof objective !== "string" || !VALID_SIEGE_OBJECTIVES.has(objective))
    ) {
      throw new Error("Invalid SpawnRaid.objective");
    }
    if (sapperCount !== undefined && (!isFiniteInt(sapperCount) || sapperCount < 0)) {
      throw new Error("Invalid SpawnRaid.sapperCount");
    }
    if (
      weaponTier !== undefined &&
      (typeof weaponTier !== "string" || !VALID_WEAPON_TIERS.has(weaponTier))
    ) {
      throw new Error("Invalid SpawnRaid.weaponTier");
    }
    if (
      armorCoveragePct !== undefined &&
      (!isFiniteInt(armorCoveragePct) || armorCoveragePct < 0)
    ) {
      throw new Error("Invalid SpawnRaid.armorCoveragePct");
    }
    if (
      supplyIntegrityPct !== undefined &&
      (!isFiniteInt(supplyIntegrityPct) || supplyIntegrityPct < 0)
    ) {
      throw new Error("Invalid SpawnRaid.supplyIntegrityPct");
    }
    return {
      kind: "SpawnRaid",
      count,
      ...(edge !== undefined ? { edge: edge as "NORTH" | "SOUTH" | "EAST" | "WEST" } : {}),
      ...(z !== undefined ? { z } : {}),
      ...(objective !== undefined ? { objective: objective as SiegeObjectiveKind } : {}),
      ...(sapperCount !== undefined ? { sapperCount } : {}),
      ...(weaponTier !== undefined ? { weaponTier: weaponTier as "CRUDE" | "IRON" | "STEEL" } : {}),
      ...(armorCoveragePct !== undefined ? { armorCoveragePct } : {}),
      ...(supplyIntegrityPct !== undefined ? { supplyIntegrityPct } : {}),
    };
  }
  if (kind === "LinkBuildings") {
    const { triggerId, targetId } = raw;
    if (!isFiniteInt(triggerId) || triggerId < 0 || !isFiniteInt(targetId) || targetId < 0) {
      throw new Error("Invalid LinkBuildings command payload");
    }
    return {
      kind: "LinkBuildings",
      triggerId: asBuildingId(triggerId),
      targetId: asBuildingId(targetId),
    };
  }
  if (kind === "PullLever") {
    const { buildingId } = raw;
    if (!isFiniteInt(buildingId) || buildingId < 0) {
      throw new Error("Invalid PullLever command payload");
    }
    return { kind: "PullLever", buildingId: asBuildingId(buildingId) };
  }
  if (kind === "ConfigurePressurePlate") {
    const { buildingId, mode, minWeight, minFluid, maxFluid, hostileOnly } = raw;
    if (!isFiniteInt(buildingId) || buildingId < 0 || !isFiniteInt(mode) || mode < 0 || mode > 3) {
      throw new Error("Invalid ConfigurePressurePlate command payload");
    }
    if (minWeight !== undefined && (!isFiniteInt(minWeight) || minWeight < 0)) {
      throw new Error("ConfigurePressurePlate.minWeight must be non-negative int");
    }
    if (minFluid !== undefined && (!isFiniteInt(minFluid) || minFluid < 0 || minFluid > 7)) {
      throw new Error("ConfigurePressurePlate.minFluid must be int 0..7");
    }
    if (maxFluid !== undefined && (!isFiniteInt(maxFluid) || maxFluid < 0 || maxFluid > 7)) {
      throw new Error("ConfigurePressurePlate.maxFluid must be int 0..7");
    }
    if (hostileOnly !== undefined && typeof hostileOnly !== "boolean") {
      throw new Error("ConfigurePressurePlate.hostileOnly must be boolean");
    }
    return {
      kind: "ConfigurePressurePlate",
      buildingId: asBuildingId(buildingId),
      mode: mode as PlateMode,
      ...(minWeight !== undefined ? { minWeight } : {}),
      ...(minFluid !== undefined ? { minFluid } : {}),
      ...(maxFluid !== undefined ? { maxFluid } : {}),
      ...(hostileOnly !== undefined ? { hostileOnly } : {}),
    };
  }
  if (kind === "SetBuildingActive") {
    const { buildingId, active } = raw;
    if (!isFiniteInt(buildingId) || buildingId < 0 || typeof active !== "boolean") {
      throw new Error("Invalid SetBuildingActive command payload");
    }
    return { kind: "SetBuildingActive", buildingId: asBuildingId(buildingId), active };
  }
  if (kind === "ConfigureFluidEndpoint") {
    const { x, y, z, mode, liquidKind } = raw;
    if (
      !isFiniteInt(x) ||
      !isFiniteInt(y) ||
      !isFiniteInt(z) ||
      typeof mode !== "string" ||
      !VALID_ENDPOINT_MODES.has(mode)
    ) {
      throw new Error("Invalid ConfigureFluidEndpoint command payload");
    }
    if (
      liquidKind !== undefined &&
      (!isFiniteInt(liquidKind) || (liquidKind !== 1 && liquidKind !== 2))
    ) {
      throw new Error("ConfigureFluidEndpoint.liquidKind must be 1 (WATER) or 2 (MAGMA)");
    }
    return {
      kind: "ConfigureFluidEndpoint",
      x,
      y,
      z,
      mode: mode as "SOURCE" | "DRAIN" | "CLEAR",
      ...(liquidKind !== undefined ? { liquidKind: liquidKind as Exclude<LiquidKind, 0> } : {}),
    };
  }
  if (kind === "SpawnLiquid") {
    const { x, y, z, depth, liquidKind } = raw;
    if (
      !isFiniteInt(x) ||
      !isFiniteInt(y) ||
      !isFiniteInt(z) ||
      !isFiniteInt(depth) ||
      depth < 0 ||
      depth > 7 ||
      !isFiniteInt(liquidKind) ||
      liquidKind < 0 ||
      liquidKind > 2
    ) {
      throw new Error("Invalid SpawnLiquid command payload");
    }
    return {
      kind: "SpawnLiquid",
      x,
      y,
      z,
      depth,
      liquidKind: liquidKind as LiquidKind,
    };
  }
  if (kind === "SetSurfaceFreeze") {
    const { active } = raw;
    if (typeof active !== "boolean") {
      throw new Error("Invalid SetSurfaceFreeze command payload");
    }
    return { kind: "SetSurfaceFreeze", active };
  }
  if (kind === "CreateSquad") {
    const { name } = raw;
    if (typeof name !== "string" || name.length === 0) {
      throw new Error("Invalid CreateSquad command payload");
    }
    return { kind: "CreateSquad", name };
  }
  if (kind === "AssignSquadMember") {
    const { squadId, unitId } = raw;
    if (!isFiniteInt(squadId) || squadId < 0 || !isFiniteInt(unitId) || unitId < 0) {
      throw new Error("Invalid AssignSquadMember command payload");
    }
    return {
      kind: "AssignSquadMember",
      squadId: asSquadId(squadId),
      unitId: asUnitId(unitId),
    };
  }
  if (kind === "SetSquadSchedule") {
    const { squadId, schedule, stationX, stationY, stationZ } = raw;
    if (
      !isFiniteInt(squadId) ||
      squadId < 0 ||
      typeof schedule !== "string" ||
      !VALID_SCHEDULES.has(schedule)
    ) {
      throw new Error("Invalid SetSquadSchedule command payload");
    }
    if (stationX !== undefined && !isFiniteInt(stationX)) {
      throw new Error("SetSquadSchedule.stationX must be int");
    }
    if (stationY !== undefined && !isFiniteInt(stationY)) {
      throw new Error("SetSquadSchedule.stationY must be int");
    }
    if (stationZ !== undefined && !isFiniteInt(stationZ)) {
      throw new Error("SetSquadSchedule.stationZ must be int");
    }
    return {
      kind: "SetSquadSchedule",
      squadId: asSquadId(squadId),
      schedule: schedule as SquadSchedule,
      ...(stationX !== undefined ? { stationX } : {}),
      ...(stationY !== undefined ? { stationY } : {}),
      ...(stationZ !== undefined ? { stationZ } : {}),
    };
  }
  if (kind === "SetSquadUniform") {
    const { squadId, slots } = raw;
    if (!isFiniteInt(squadId) || squadId < 0 || !Array.isArray(slots)) {
      throw new Error("Invalid SetSquadUniform command payload");
    }
    const parsedSlots: { itemCode: string; materialCode?: string }[] = [];
    for (const s of slots) {
      if (!isRecord(s)) throw new Error("SetSquadUniform slot must be object");
      const itemCode = s["itemCode"];
      const materialCode = s["materialCode"];
      if (typeof itemCode !== "string" || itemCode.length === 0) {
        throw new Error("SetSquadUniform slot.itemCode must be non-empty string");
      }
      if (materialCode !== undefined && typeof materialCode !== "string") {
        throw new Error("SetSquadUniform slot.materialCode must be string");
      }
      parsedSlots.push({
        itemCode,
        ...(materialCode !== undefined ? { materialCode } : {}),
      });
    }
    return { kind: "SetSquadUniform", squadId: asSquadId(squadId), slots: parsedSlots };
  }
  if (kind === "SetSquadDoctrine") {
    const {
      squadId,
      leash,
      leashRadius,
      formation,
      facingDx,
      facingDy,
      rotateFatigueThreshold,
      rotateWoundedRatioPct,
      reserveSquadId,
    } = raw;
    if (!isFiniteInt(squadId) || squadId < 0) {
      throw new Error("Invalid SetSquadDoctrine.squadId");
    }
    if (leash !== undefined && (typeof leash !== "string" || !VALID_LEASHES.has(leash))) {
      throw new Error("Invalid SetSquadDoctrine.leash");
    }
    if (leashRadius !== undefined && (!isFiniteInt(leashRadius) || leashRadius < 0)) {
      throw new Error("Invalid SetSquadDoctrine.leashRadius");
    }
    if (
      formation !== undefined &&
      (typeof formation !== "string" || !VALID_FORMATIONS.has(formation))
    ) {
      throw new Error("Invalid SetSquadDoctrine.formation");
    }
    if (facingDx !== undefined && !isFiniteInt(facingDx)) {
      throw new Error("Invalid SetSquadDoctrine.facingDx");
    }
    if (facingDy !== undefined && !isFiniteInt(facingDy)) {
      throw new Error("Invalid SetSquadDoctrine.facingDy");
    }
    if (
      rotateFatigueThreshold !== undefined &&
      (!isFiniteInt(rotateFatigueThreshold) || rotateFatigueThreshold < 1)
    ) {
      throw new Error("Invalid SetSquadDoctrine.rotateFatigueThreshold");
    }
    if (
      rotateWoundedRatioPct !== undefined &&
      (!isFiniteInt(rotateWoundedRatioPct) ||
        rotateWoundedRatioPct < 1 ||
        rotateWoundedRatioPct > 100)
    ) {
      throw new Error("Invalid SetSquadDoctrine.rotateWoundedRatioPct");
    }
    if (reserveSquadId !== undefined && (!isFiniteInt(reserveSquadId) || reserveSquadId < 0)) {
      throw new Error("Invalid SetSquadDoctrine.reserveSquadId");
    }
    return {
      kind: "SetSquadDoctrine",
      squadId: asSquadId(squadId),
      ...(leash !== undefined ? { leash: leash as EngagementLeash } : {}),
      ...(leashRadius !== undefined ? { leashRadius } : {}),
      ...(formation !== undefined ? { formation: formation as FormationKind } : {}),
      ...(facingDx !== undefined ? { facingDx } : {}),
      ...(facingDy !== undefined ? { facingDy } : {}),
      ...(rotateFatigueThreshold !== undefined ? { rotateFatigueThreshold } : {}),
      ...(rotateWoundedRatioPct !== undefined ? { rotateWoundedRatioPct } : {}),
      ...(reserveSquadId !== undefined ? { reserveSquadId: asSquadId(reserveSquadId) } : {}),
    };
  }
  if (kind === "AddRelation") {
    const {
      relationKind,
      actorUnitId,
      target,
      leashTiles,
      alertSquadId,
      alertAction,
      requireWarhornCrossZ,
      supplyItemCode,
      watchX,
      watchY,
      watchZ,
    } = raw;
    if (
      typeof relationKind !== "string" ||
      !VALID_RELATION_KINDS.has(relationKind) ||
      !isFiniteInt(actorUnitId) ||
      actorUnitId < 0 ||
      !isRecord(target)
    ) {
      throw new Error("Invalid AddRelation command payload");
    }
    let parsedTarget: RelationTarget;
    if (target["kind"] === "UNIT") {
      const unitId = target["unitId"];
      if (!isFiniteInt(unitId) || unitId < 0) {
        throw new Error("Invalid AddRelation.target.unitId");
      }
      parsedTarget = { kind: "UNIT", unitId: asUnitId(unitId) };
    } else if (target["kind"] === "ROLE_IN_ZONE") {
      const laborBit = target["laborBit"];
      const zMin = target["zMin"];
      const zMax = target["zMax"];
      const zoneId = target["zoneId"];
      if (!isFiniteInt(laborBit) || laborBit < 0 || !isFiniteInt(zMin) || !isFiniteInt(zMax)) {
        throw new Error("Invalid AddRelation ROLE_IN_ZONE target");
      }
      if (zoneId !== undefined && (!isFiniteInt(zoneId) || zoneId < 0)) {
        throw new Error("Invalid AddRelation.target.zoneId");
      }
      parsedTarget = {
        kind: "ROLE_IN_ZONE",
        laborBit,
        zMin,
        zMax,
        ...(zoneId !== undefined ? { zoneId: asZoneId(zoneId) } : {}),
      };
    } else {
      throw new Error("Invalid AddRelation.target.kind");
    }
    if (leashTiles !== undefined && (!isFiniteInt(leashTiles) || leashTiles < 1)) {
      throw new Error("Invalid AddRelation.leashTiles");
    }
    if (alertSquadId !== undefined && (!isFiniteInt(alertSquadId) || alertSquadId < 0)) {
      throw new Error("Invalid AddRelation.alertSquadId");
    }
    if (
      alertAction !== undefined &&
      (typeof alertAction !== "string" || !VALID_ALERT_ACTIONS.has(alertAction))
    ) {
      throw new Error("Invalid AddRelation.alertAction");
    }
    if (requireWarhornCrossZ !== undefined && typeof requireWarhornCrossZ !== "boolean") {
      throw new Error("Invalid AddRelation.requireWarhornCrossZ");
    }
    if (supplyItemCode !== undefined && typeof supplyItemCode !== "string") {
      throw new Error("Invalid AddRelation.supplyItemCode");
    }
    if (watchX !== undefined && !isFiniteInt(watchX)) throw new Error("Invalid AddRelation.watchX");
    if (watchY !== undefined && !isFiniteInt(watchY)) throw new Error("Invalid AddRelation.watchY");
    if (watchZ !== undefined && !isFiniteInt(watchZ)) throw new Error("Invalid AddRelation.watchZ");
    return {
      kind: "AddRelation",
      relationKind: relationKind as RelationKind,
      actorUnitId: asUnitId(actorUnitId),
      target: parsedTarget,
      ...(leashTiles !== undefined ? { leashTiles } : {}),
      ...(alertSquadId !== undefined ? { alertSquadId: asSquadId(alertSquadId) } : {}),
      ...(alertAction !== undefined ? { alertAction: alertAction as AlertAction } : {}),
      ...(requireWarhornCrossZ !== undefined ? { requireWarhornCrossZ } : {}),
      ...(supplyItemCode !== undefined ? { supplyItemCode } : {}),
      ...(watchX !== undefined ? { watchX } : {}),
      ...(watchY !== undefined ? { watchY } : {}),
      ...(watchZ !== undefined ? { watchZ } : {}),
    };
  }
  if (kind === "RemoveRelation") {
    const { relationId } = raw;
    if (!isFiniteInt(relationId) || relationId < 0) {
      throw new Error("Invalid RemoveRelation command payload");
    }
    return { kind: "RemoveRelation", relationId: asRelationId(relationId) };
  }
  if (kind === "ExileUnit") {
    const { unitId } = raw;
    if (!isFiniteInt(unitId) || unitId < 0) {
      throw new Error("Invalid ExileUnit command payload");
    }
    return { kind: "ExileUnit", unitId: asUnitId(unitId) };
  }
  if (kind === "SetEconomyPolicy") {
    const out: {
      kind: "SetEconomyPolicy";
      enabled?: boolean;
      autoActivate?: boolean;
      autoActivateMinPop?: number;
      basicWage?: number;
      skilledWage?: number;
      expertWage?: number;
      salesTaxBps?: number;
      rentTaxBps?: number;
      nobleStipend?: number;
      soldierStipend?: number;
    } = { kind: "SetEconomyPolicy" };
    if (raw["enabled"] !== undefined) {
      if (typeof raw["enabled"] !== "boolean") {
        throw new Error("SetEconomyPolicy.enabled must be boolean");
      }
      out.enabled = raw["enabled"];
    }
    if (raw["autoActivate"] !== undefined) {
      if (typeof raw["autoActivate"] !== "boolean") {
        throw new Error("SetEconomyPolicy.autoActivate must be boolean");
      }
      out.autoActivate = raw["autoActivate"];
    }
    const intFields = [
      "autoActivateMinPop",
      "basicWage",
      "skilledWage",
      "expertWage",
      "salesTaxBps",
      "rentTaxBps",
      "nobleStipend",
      "soldierStipend",
    ] as const;
    for (const f of intFields) {
      const v = raw[f];
      if (v !== undefined) {
        if (!isFiniteInt(v) || v < 0) {
          throw new Error(`SetEconomyPolicy.${f} must be non-negative int`);
        }
        if ((f === "salesTaxBps" || f === "rentTaxBps") && v > 10000) {
          throw new Error(`SetEconomyPolicy.${f} must be <= 10000`);
        }
        out[f] = v;
      }
    }
    return out;
  }
  if (kind === "SetZoneRent") {
    const { zoneId, rent } = raw;
    if (!isFiniteInt(zoneId) || zoneId < 0 || !isFiniteInt(rent) || rent < 0) {
      throw new Error("Invalid SetZoneRent command payload");
    }
    return { kind: "SetZoneRent", zoneId: asZoneId(zoneId), rent };
  }
  if (kind === "SetItemStockFlags") {
    const { itemId, x0, y0, z0, x1, y1, z1, flags, mode } = raw;
    if (
      !isFiniteInt(flags) ||
      flags < 0 ||
      flags > 7 ||
      (mode !== "SET" && mode !== "ADD" && mode !== "REMOVE")
    ) {
      throw new Error("Invalid SetItemStockFlags command payload");
    }
    if (itemId !== undefined && (!isFiniteInt(itemId) || itemId < 0)) {
      throw new Error("SetItemStockFlags.itemId must be non-negative int");
    }
    const coords = [x0, y0, z0, x1, y1, z1];
    let definedCoords = 0;
    for (const c of coords) {
      if (c !== undefined) {
        if (!isFiniteInt(c)) {
          throw new Error("SetItemStockFlags box coordinates must be int");
        }
        definedCoords++;
      }
    }
    if (definedCoords !== 0 && definedCoords !== 6) {
      throw new Error("SetItemStockFlags requires either all 6 box coordinates or none");
    }
    if (itemId === undefined && definedCoords === 0) {
      throw new Error("SetItemStockFlags requires itemId or box coordinates");
    }
    return {
      kind: "SetItemStockFlags",
      ...(itemId !== undefined ? { itemId: asItemId(itemId) } : {}),
      ...(x0 !== undefined ? { x0: x0 as number } : {}),
      ...(y0 !== undefined ? { y0: y0 as number } : {}),
      ...(z0 !== undefined ? { z0: z0 as number } : {}),
      ...(x1 !== undefined ? { x1: x1 as number } : {}),
      ...(y1 !== undefined ? { y1: y1 as number } : {}),
      ...(z1 !== undefined ? { z1: z1 as number } : {}),
      flags,
      mode,
    };
  }
  if (kind === "AssignNobleRole") {
    const { unitId, nobleRole } = raw;
    if (
      !isFiniteInt(unitId) ||
      unitId < 0 ||
      !isFiniteInt(nobleRole) ||
      nobleRole < 0 ||
      nobleRole > 3
    ) {
      throw new Error("Invalid AssignNobleRole command payload");
    }
    return {
      kind: "AssignNobleRole",
      unitId: asUnitId(unitId),
      nobleRole: nobleRole as UnitNobleRole,
    };
  }
  if (kind === "TriggerStrangeMood") {
    const { unitId, materialTags } = raw;
    if (!isFiniteInt(unitId) || unitId < 0) {
      throw new Error("Invalid TriggerStrangeMood command payload");
    }
    if (materialTags !== undefined) {
      if (
        !Array.isArray(materialTags) ||
        !materialTags.every((t) => typeof t === "string" && t.length > 0)
      ) {
        throw new Error("TriggerStrangeMood.materialTags must be array of non-empty strings");
      }
    }
    return {
      kind: "TriggerStrangeMood",
      unitId: asUnitId(unitId),
      ...(materialTags !== undefined ? { materialTags: materialTags as string[] } : {}),
    };
  }
  if (kind === "AdvanceCivDay") {
    const dayIndex = raw["dayIndex"];
    if (!isFiniteInt(dayIndex) || dayIndex < 0) {
      throw new Error("Invalid AdvanceCivDay command payload");
    }
    return { kind: "AdvanceCivDay", dayIndex };
  }
  const VALID_EXPEDITION_MISSIONS = new Set([
    "SCOUT",
    "INTERDICT_SUPPLY",
    "CUT_BRIDGE",
    "FOUND_OUTPOST",
    "BUILD_ROAD",
    "BUILD_CANAL",
    "BUILD_BEACON",
  ]);
  const VALID_OUTPOST_KINDS = new Set(["LOGGING", "GRANGE", "SALTWORKS", "WATCHTOWER"]);
  const VALID_WEAPON_MATS = new Set(["COPPER", "IRON", "STEEL"]);
  const VALID_TREATY_KINDS = new Set([
    "OPEN_TRADE",
    "MUTUAL_DEFENSE",
    "TIMBER_QUOTA",
    "TRIBUTE_DEMAND",
    "SAFE_PASSAGE",
  ]);
  const VALID_TREATY_ACTIONS = new Set(["PROPOSE", "ACCEPT", "REJECT", "CANCEL"]);

  if (kind === "SpawnCaravanArrival") {
    const {
      caravanId,
      factionId,
      originNodeId,
      ironBars,
      grainPlants,
      timberLogs,
      craftGoods,
      luxuryGoods,
      weapons,
      coinBudget,
      isVassalWagon,
    } = raw;
    if (
      !isFiniteInt(caravanId) ||
      !isFiniteInt(factionId) ||
      !isFiniteInt(originNodeId) ||
      originNodeId <= 0 ||
      !isFiniteInt(ironBars) ||
      ironBars < 0 ||
      !isFiniteInt(grainPlants) ||
      grainPlants < 0 ||
      !isFiniteInt(timberLogs) ||
      timberLogs < 0 ||
      !isFiniteInt(craftGoods) ||
      craftGoods < 0 ||
      !isFiniteInt(luxuryGoods) ||
      luxuryGoods < 0 ||
      !isFiniteInt(weapons) ||
      weapons < 0 ||
      !isFiniteInt(coinBudget) ||
      coinBudget < 0
    ) {
      throw new Error("Invalid SpawnCaravanArrival command payload");
    }
    if (isVassalWagon !== undefined && typeof isVassalWagon !== "boolean") {
      throw new Error("SpawnCaravanArrival.isVassalWagon must be boolean");
    }
    return {
      kind: "SpawnCaravanArrival",
      caravanId,
      factionId,
      originNodeId: asNodeId(originNodeId),
      ironBars,
      grainPlants,
      timberLogs,
      craftGoods,
      luxuryGoods,
      weapons,
      coinBudget,
      ...(isVassalWagon !== undefined ? { isVassalWagon } : {}),
    };
  }
  if (kind === "MaterializeSiege") {
    const {
      armyId,
      factionId,
      originNodeId,
      generalVipId,
      generalName,
      generalMartialSkill,
      generalWeaponMaterial,
      generalWeaponQuality,
      generalArmorQuality,
      troopCount,
      weaponTier,
      armorCoveragePct,
      supplyIntegrityPct,
    } = raw;
    if (
      !isFiniteInt(armyId) ||
      !isFiniteInt(factionId) ||
      !isFiniteInt(originNodeId) ||
      originNodeId <= 0 ||
      !isFiniteInt(generalVipId) ||
      typeof generalName !== "string" ||
      !isFiniteInt(generalMartialSkill) ||
      typeof generalWeaponMaterial !== "string" ||
      !VALID_WEAPON_MATS.has(generalWeaponMaterial) ||
      !isFiniteInt(generalWeaponQuality) ||
      !isFiniteInt(generalArmorQuality) ||
      !isFiniteInt(troopCount) ||
      troopCount < 0 ||
      typeof weaponTier !== "string" ||
      !VALID_WEAPON_TIERS.has(weaponTier) ||
      !isFiniteInt(armorCoveragePct) ||
      !isFiniteInt(supplyIntegrityPct)
    ) {
      throw new Error("Invalid MaterializeSiege command payload");
    }
    return {
      kind: "MaterializeSiege",
      armyId,
      factionId,
      originNodeId: asNodeId(originNodeId),
      generalVipId,
      generalName,
      generalMartialSkill,
      generalWeaponMaterial: generalWeaponMaterial as "COPPER" | "IRON" | "STEEL",
      generalWeaponQuality,
      generalArmorQuality,
      troopCount,
      weaponTier: weaponTier as "CRUDE" | "IRON" | "STEEL",
      armorCoveragePct,
      supplyIntegrityPct,
    };
  }
  if (kind === "ArriveMigrants") {
    const { count, originNodeId } = raw;
    if (!isFiniteInt(count) || count <= 0 || !isFiniteInt(originNodeId) || originNodeId <= 0) {
      throw new Error("Invalid ArriveMigrants command payload");
    }
    return { kind: "ArriveMigrants", count, originNodeId: asNodeId(originNodeId) };
  }
  if (kind === "ArriveTavernVisitor") {
    const { vipId, visitorName, originNodeId, covertRole } = raw;
    if (
      !isFiniteInt(vipId) ||
      typeof visitorName !== "string" ||
      !isFiniteInt(originNodeId) ||
      originNodeId <= 0
    ) {
      throw new Error("Invalid ArriveTavernVisitor command payload");
    }
    if (
      covertRole !== undefined &&
      covertRole !== "NONE" &&
      covertRole !== "SPY" &&
      covertRole !== "THIEF" &&
      covertRole !== "SABOTEUR"
    ) {
      throw new Error("Invalid ArriveTavernVisitor.covertRole");
    }
    return {
      kind: "ArriveTavernVisitor",
      vipId,
      visitorName,
      originNodeId: asNodeId(originNodeId),
      ...(covertRole !== undefined ? { covertRole } : {}),
    };
  }
  if (kind === "DispatchFortExpedition") {
    const { mission, targetNodeId, targetEdgeId, squadSize, blocksInvested, outpostKind } = raw;
    if (
      typeof mission !== "string" ||
      !VALID_EXPEDITION_MISSIONS.has(mission) ||
      !isFiniteInt(targetNodeId) ||
      targetNodeId <= 0 ||
      !isFiniteInt(squadSize) ||
      squadSize <= 0
    ) {
      throw new Error("Invalid DispatchFortExpedition command payload");
    }
    if (targetEdgeId !== undefined && !isFiniteInt(targetEdgeId)) {
      throw new Error("DispatchFortExpedition.targetEdgeId must be integer");
    }
    if (blocksInvested !== undefined && (!isFiniteInt(blocksInvested) || blocksInvested < 0)) {
      throw new Error("DispatchFortExpedition.blocksInvested must be non-negative int");
    }
    if (
      outpostKind !== undefined &&
      (typeof outpostKind !== "string" || !VALID_OUTPOST_KINDS.has(outpostKind))
    ) {
      throw new Error("Invalid DispatchFortExpedition.outpostKind");
    }
    return {
      kind: "DispatchFortExpedition",
      mission: mission as
        | "SCOUT"
        | "INTERDICT_SUPPLY"
        | "CUT_BRIDGE"
        | "FOUND_OUTPOST"
        | "BUILD_ROAD"
        | "BUILD_CANAL"
        | "BUILD_BEACON",
      targetNodeId: asNodeId(targetNodeId),
      ...(targetEdgeId !== undefined ? { targetEdgeId } : {}),
      squadSize,
      ...(blocksInvested !== undefined ? { blocksInvested } : {}),
      ...(outpostKind !== undefined
        ? { outpostKind: outpostKind as "LOGGING" | "GRANGE" | "SALTWORKS" | "WATCHTOWER" }
        : {}),
    };
  }
  if (kind === "ReceiveExpeditionReturn") {
    const { expeditionId, targetNodeId, ironOre, timberLogs, grainPlants, roughGems, craftGoods } =
      raw;
    if (
      !isFiniteInt(expeditionId) ||
      !isFiniteInt(targetNodeId) ||
      targetNodeId <= 0 ||
      !isFiniteInt(ironOre) ||
      ironOre < 0 ||
      !isFiniteInt(timberLogs) ||
      timberLogs < 0 ||
      !isFiniteInt(grainPlants) ||
      grainPlants < 0 ||
      !isFiniteInt(roughGems) ||
      roughGems < 0 ||
      !isFiniteInt(craftGoods) ||
      craftGoods < 0
    ) {
      throw new Error("Invalid ReceiveExpeditionReturn command payload");
    }
    return {
      kind: "ReceiveExpeditionReturn",
      expeditionId,
      targetNodeId: asNodeId(targetNodeId),
      ironOre,
      timberLogs,
      grainPlants,
      roughGems,
      craftGoods,
    };
  }
  if (kind === "CaravanDeparted") {
    const { factionId, targetNodeId, exportedGoods, importedValue, vaultCoinsPaid } = raw;
    if (
      !isFiniteInt(factionId) ||
      !isFiniteInt(targetNodeId) ||
      targetNodeId <= 0 ||
      !isRecord(exportedGoods) ||
      !isFiniteInt(importedValue) ||
      !isFiniteInt(vaultCoinsPaid)
    ) {
      throw new Error("Invalid CaravanDeparted command payload");
    }
    const bundle: Partial<{
      IRON: number;
      GRAIN: number;
      TIMBER: number;
      CRAFTS: number;
      LUXURY: number;
      WEAPONS: number;
    }> = {};
    for (const k of ["IRON", "GRAIN", "TIMBER", "CRAFTS", "LUXURY", "WEAPONS"] as const) {
      const v = exportedGoods[k];
      if (v !== undefined) {
        if (!isFiniteInt(v) || v < 0) {
          throw new Error(`Invalid CaravanDeparted.exportedGoods.${k}`);
        }
        bundle[k] = v;
      }
    }
    return {
      kind: "CaravanDeparted",
      factionId,
      targetNodeId: asNodeId(targetNodeId),
      exportedGoods: bundle,
      importedValue,
      vaultCoinsPaid,
    };
  }
  if (kind === "RaidOutcome") {
    const { factionId, raidersKilled, citizensLost, generalSlainVipId } = raw;
    if (
      !isFiniteInt(factionId) ||
      !isFiniteInt(raidersKilled) ||
      raidersKilled < 0 ||
      !isFiniteInt(citizensLost) ||
      citizensLost < 0
    ) {
      throw new Error("Invalid RaidOutcome command payload");
    }
    if (generalSlainVipId !== undefined && !isFiniteInt(generalSlainVipId)) {
      throw new Error("RaidOutcome.generalSlainVipId must be integer");
    }
    return {
      kind: "RaidOutcome",
      factionId,
      raidersKilled,
      citizensLost,
      ...(generalSlainVipId !== undefined ? { generalSlainVipId } : {}),
    };
  }
  if (kind === "ArtifactRenownBoost") {
    const { artifactId, artifactName, renownDelta, totalRenown } = raw;
    if (
      !isFiniteInt(artifactId) ||
      typeof artifactName !== "string" ||
      !isFiniteInt(renownDelta) ||
      !isFiniteInt(totalRenown)
    ) {
      throw new Error("Invalid ArtifactRenownBoost command payload");
    }
    return { kind: "ArtifactRenownBoost", artifactId, artifactName, renownDelta, totalRenown };
  }
  if (kind === "ExpeditionDispatched") {
    const { mission, targetNodeId, targetEdgeId, squadSize, blocksInvested, outpostKind } = raw;
    if (
      typeof mission !== "string" ||
      !VALID_EXPEDITION_MISSIONS.has(mission) ||
      !isFiniteInt(targetNodeId) ||
      targetNodeId <= 0 ||
      !isFiniteInt(squadSize) ||
      squadSize <= 0
    ) {
      throw new Error("Invalid ExpeditionDispatched command payload");
    }
    if (targetEdgeId !== undefined && !isFiniteInt(targetEdgeId)) {
      throw new Error("ExpeditionDispatched.targetEdgeId must be integer");
    }
    if (blocksInvested !== undefined && (!isFiniteInt(blocksInvested) || blocksInvested < 0)) {
      throw new Error("ExpeditionDispatched.blocksInvested must be non-negative int");
    }
    if (
      outpostKind !== undefined &&
      (typeof outpostKind !== "string" || !VALID_OUTPOST_KINDS.has(outpostKind))
    ) {
      throw new Error("Invalid ExpeditionDispatched.outpostKind");
    }
    return {
      kind: "ExpeditionDispatched",
      mission: mission as
        | "SCOUT"
        | "INTERDICT_SUPPLY"
        | "CUT_BRIDGE"
        | "FOUND_OUTPOST"
        | "BUILD_ROAD"
        | "BUILD_CANAL"
        | "BUILD_BEACON",
      targetNodeId: asNodeId(targetNodeId),
      ...(targetEdgeId !== undefined ? { targetEdgeId } : {}),
      squadSize,
      ...(blocksInvested !== undefined ? { blocksInvested } : {}),
      ...(outpostKind !== undefined
        ? { outpostKind: outpostKind as "LOGGING" | "GRANGE" | "SALTWORKS" | "WATCHTOWER" }
        : {}),
    };
  }
  if (kind === "OutpostFounded") {
    const { targetNodeId, outpostKind, assignedWorkers } = raw;
    if (
      !isFiniteInt(targetNodeId) ||
      targetNodeId <= 0 ||
      typeof outpostKind !== "string" ||
      !VALID_OUTPOST_KINDS.has(outpostKind) ||
      !isFiniteInt(assignedWorkers) ||
      assignedWorkers < 0
    ) {
      throw new Error("Invalid OutpostFounded command payload");
    }
    return {
      kind: "OutpostFounded",
      targetNodeId: asNodeId(targetNodeId),
      outpostKind: outpostKind as "LOGGING" | "GRANGE" | "SALTWORKS" | "WATCHTOWER",
      assignedWorkers,
    };
  }
  if (kind === "TreatyDecision") {
    const { factionId, treatyKind, action, proposalId } = raw;
    if (
      !isFiniteInt(factionId) ||
      typeof treatyKind !== "string" ||
      !VALID_TREATY_KINDS.has(treatyKind) ||
      typeof action !== "string" ||
      !VALID_TREATY_ACTIONS.has(action)
    ) {
      throw new Error("Invalid TreatyDecision command payload");
    }
    if (proposalId !== undefined && !isFiniteInt(proposalId)) {
      throw new Error("TreatyDecision.proposalId must be integer");
    }
    return {
      kind: "TreatyDecision",
      factionId,
      treatyKind: treatyKind as
        | "OPEN_TRADE"
        | "MUTUAL_DEFENSE"
        | "TIMBER_QUOTA"
        | "TRIBUTE_DEMAND"
        | "SAFE_PASSAGE",
      action: action as "PROPOSE" | "ACCEPT" | "REJECT" | "CANCEL",
      ...(proposalId !== undefined ? { proposalId } : {}),
    };
  }
  if (kind === "DomesticDemandSignal") {
    const { wealthyCitizenCount, totalCitizenWealth, fortressRenown, vaultCoinCount } = raw;
    if (
      !isFiniteInt(wealthyCitizenCount) ||
      !isFiniteInt(totalCitizenWealth) ||
      !isFiniteInt(fortressRenown) ||
      !isFiniteInt(vaultCoinCount)
    ) {
      throw new Error("Invalid DomesticDemandSignal command payload");
    }
    return {
      kind: "DomesticDemandSignal",
      wealthyCitizenCount,
      totalCitizenWealth,
      fortressRenown,
      vaultCoinCount,
    };
  }
  if (kind === "SetCautiousExcavation") {
    const { enabled } = raw;
    if (typeof enabled !== "boolean") {
      throw new Error("SetCautiousExcavation.enabled must be a boolean");
    }
    return { kind: "SetCautiousExcavation", enabled };
  }
  if (kind === "SetStockpileFlags") {
    const { stockpileId, flags, mode } = raw;
    if (
      !isFiniteInt(stockpileId) ||
      stockpileId <= 0 ||
      !isFiniteInt(flags) ||
      flags < 0 ||
      flags > 1
    ) {
      throw new Error("Invalid SetStockpileFlags command payload");
    }
    if (mode !== undefined && mode !== "SET" && mode !== "ADD" && mode !== "REMOVE") {
      throw new Error("Invalid SetStockpileFlags.mode");
    }
    return {
      kind: "SetStockpileFlags",
      stockpileId: asStockpileId(stockpileId),
      flags,
      ...(mode !== undefined ? { mode } : {}),
    };
  }
  if (kind === "SetTradePolicy") {
    const { itemClass, autoExportAbove, autoImportBelow, maxImportPrice, autoApprove } = raw;
    if (typeof itemClass !== "string" || itemClass.trim().length === 0) {
      throw new Error("SetTradePolicy.itemClass must be a non-empty string");
    }
    if (
      !isFiniteInt(autoExportAbove) ||
      autoExportAbove < 0 ||
      !isFiniteInt(autoImportBelow) ||
      autoImportBelow < 0
    ) {
      throw new Error("SetTradePolicy thresholds must be non-negative integers");
    }
    if (maxImportPrice !== undefined && (!isFiniteInt(maxImportPrice) || maxImportPrice < 0)) {
      throw new Error("SetTradePolicy.maxImportPrice must be a non-negative integer");
    }
    if (autoApprove !== undefined && typeof autoApprove !== "boolean") {
      throw new Error("SetTradePolicy.autoApprove must be a boolean");
    }
    return {
      kind: "SetTradePolicy",
      itemClass,
      autoExportAbove,
      autoImportBelow,
      ...(maxImportPrice !== undefined ? { maxImportPrice } : {}),
      ...(autoApprove !== undefined ? { autoApprove } : {}),
    };
  }
  if (kind === "ExecuteTradeManifest") {
    const { caravanId, exportItemIds, importOffers, settleMode } = raw;
    if (!isFiniteInt(caravanId) || caravanId < 0) {
      throw new Error("ExecuteTradeManifest.caravanId must be a non-negative integer");
    }
    if (!Array.isArray(exportItemIds)) {
      throw new Error("ExecuteTradeManifest.exportItemIds must be an array");
    }
    const cleanExports: ItemId[] = [];
    for (const id of exportItemIds) {
      if (!isFiniteInt(id) || id < 0) {
        throw new Error("ExecuteTradeManifest.exportItemIds entries must be non-negative integers");
      }
      cleanExports.push(asItemId(id));
    }
    if (!Array.isArray(importOffers)) {
      throw new Error("ExecuteTradeManifest.importOffers must be an array");
    }
    const cleanImports: {
      readonly itemCode: string;
      readonly count: number;
      readonly unitPrice?: number;
    }[] = [];
    for (const offer of importOffers) {
      if (!isRecord(offer)) {
        throw new Error("ExecuteTradeManifest.importOffers entries must be objects");
      }
      const { itemCode, count, unitPrice } = offer;
      if (
        typeof itemCode !== "string" ||
        itemCode.length === 0 ||
        !isFiniteInt(count) ||
        count < 0
      ) {
        throw new Error("Invalid ExecuteTradeManifest.importOffers entry");
      }
      if (unitPrice !== undefined && (!isFiniteInt(unitPrice) || unitPrice < 0)) {
        throw new Error("Invalid ExecuteTradeManifest.importOffers.unitPrice");
      }
      cleanImports.push({
        itemCode,
        count,
        ...(unitPrice !== undefined ? { unitPrice } : {}),
      });
    }
    if (
      settleMode !== undefined &&
      settleMode !== "CASH" &&
      settleMode !== "CREDIT" &&
      settleMode !== "BARTER"
    ) {
      throw new Error("Invalid ExecuteTradeManifest.settleMode");
    }
    return {
      kind: "ExecuteTradeManifest",
      caravanId,
      exportItemIds: cleanExports,
      importOffers: cleanImports,
      ...(settleMode !== undefined ? { settleMode } : {}),
    };
  }
  if (kind === "PostImportOrder") {
    const { itemCode, count, maxUnitPrice, bonusBps } = raw;
    if (
      typeof itemCode !== "string" ||
      itemCode.trim().length === 0 ||
      !isFiniteInt(count) ||
      count <= 0 ||
      !isFiniteInt(maxUnitPrice) ||
      maxUnitPrice <= 0
    ) {
      throw new Error("Invalid PostImportOrder command payload");
    }
    if (bonusBps !== undefined && (!isFiniteInt(bonusBps) || bonusBps < 0)) {
      throw new Error("PostImportOrder.bonusBps must be a non-negative integer");
    }
    return {
      kind: "PostImportOrder",
      itemCode,
      count,
      maxUnitPrice,
      ...(bonusBps !== undefined ? { bonusBps } : {}),
    };
  }
  if (kind === "IssueFine") {
    const { unitId, amount, reason, penalHauls } = raw;
    if (!isFiniteInt(unitId) || unitId <= 0 || !isFiniteInt(amount) || amount <= 0) {
      throw new Error("IssueFine requires positive integer unitId and amount");
    }
    if (reason !== undefined && typeof reason !== "string") {
      throw new Error("IssueFine.reason must be a string");
    }
    if (penalHauls !== undefined && (!isFiniteInt(penalHauls) || penalHauls < 0)) {
      throw new Error("IssueFine.penalHauls must be a non-negative integer");
    }
    return {
      kind: "IssueFine",
      unitId: asUnitId(unitId),
      amount,
      ...(reason !== undefined ? { reason } : {}),
      ...(penalHauls !== undefined ? { penalHauls } : {}),
    };
  }
  if (kind === "SponsorFrontierMine") {
    const { nodeId, picksDelivered, drinkDelivered } = raw;
    if (
      !isFiniteInt(nodeId) ||
      nodeId <= 0 ||
      !isFiniteInt(picksDelivered) ||
      picksDelivered < 0 ||
      !isFiniteInt(drinkDelivered) ||
      drinkDelivered < 0
    ) {
      throw new Error("Invalid SponsorFrontierMine command payload");
    }
    return {
      kind: "SponsorFrontierMine",
      nodeId: asNodeId(nodeId),
      picksDelivered,
      drinkDelivered,
    };
  }
  if (kind === "InvestCivicProject") {
    const { nodeId, amount, targetBucket } = raw;
    if (
      !isFiniteInt(nodeId) ||
      nodeId <= 0 ||
      !isFiniteInt(amount) ||
      amount <= 0 ||
      (targetBucket !== "SUBSISTENCE" &&
        targetBucket !== "INDUSTRY" &&
        targetBucket !== "LUXURY_CULTURE" &&
        targetBucket !== "INFRASTRUCTURE")
    ) {
      throw new Error("Invalid InvestCivicProject command payload");
    }
    return {
      kind: "InvestCivicProject",
      nodeId: asNodeId(nodeId),
      amount,
      targetBucket,
    };
  }
  if (kind === "PostCivImportOrder") {
    const { commodity, quantity, premiumPct } = raw;
    if (
      (commodity !== "GRAIN" &&
        commodity !== "TIMBER" &&
        commodity !== "IRON" &&
        commodity !== "CRAFTS" &&
        commodity !== "WEAPONS" &&
        commodity !== "LUXURY") ||
      !isFiniteInt(quantity) ||
      quantity <= 0 ||
      !isFiniteInt(premiumPct) ||
      premiumPct < 0
    ) {
      throw new Error("Invalid PostCivImportOrder command payload");
    }
    return {
      kind: "PostCivImportOrder",
      commodity,
      quantity,
      premiumPct,
    };
  }
  if (kind === "ReligiousStandingSignal") {
    const { reliquaryCount, desecrationCount, hellCultActive } = raw;
    if (
      !isFiniteInt(reliquaryCount) ||
      reliquaryCount < 0 ||
      !isFiniteInt(desecrationCount) ||
      desecrationCount < 0 ||
      typeof hellCultActive !== "boolean"
    ) {
      throw new Error("Invalid ReligiousStandingSignal command payload");
    }
    return {
      kind: "ReligiousStandingSignal",
      reliquaryCount,
      desecrationCount,
      hellCultActive,
    };
  }
  if (kind === "CreateMinecartRoute") {
    const { loadingBayId, unloadingBayId, trackTiles, itemTypeCode, powered, cartItemId } = raw;
    if (
      !isFiniteInt(loadingBayId) ||
      loadingBayId <= 0 ||
      !isFiniteInt(unloadingBayId) ||
      unloadingBayId <= 0 ||
      loadingBayId === unloadingBayId ||
      typeof itemTypeCode !== "string" ||
      itemTypeCode.trim().length === 0 ||
      !Array.isArray(trackTiles) ||
      trackTiles.length < 2 ||
      (powered !== undefined && typeof powered !== "boolean") ||
      (cartItemId !== undefined && (!isFiniteInt(cartItemId) || cartItemId <= 0))
    ) {
      throw new Error("Invalid CreateMinecartRoute command payload");
    }
    const cleanTrack: { readonly x: number; readonly y: number; readonly z: number }[] = [];
    for (const pt of trackTiles) {
      if (typeof pt !== "object" || pt === null) {
        throw new Error("Invalid CreateMinecartRoute track tile entry");
      }
      const p = pt as Record<string, unknown>;
      if (
        !isFiniteInt(p["x"]) ||
        p["x"] < 0 ||
        !isFiniteInt(p["y"]) ||
        p["y"] < 0 ||
        !isFiniteInt(p["z"]) ||
        p["z"] < 0
      ) {
        throw new Error("Invalid CreateMinecartRoute track tile coordinates");
      }
      const curr = { x: p["x"], y: p["y"], z: p["z"] };
      const prev = cleanTrack[cleanTrack.length - 1];
      if (prev !== undefined) {
        const dx = Math.abs(curr.x - prev.x);
        const dy = Math.abs(curr.y - prev.y);
        const dz = Math.abs(curr.z - prev.z);
        const contiguous = (dz === 0 && dx + dy === 1) || (dz === 1 && dx + dy <= 1);
        if (!contiguous) {
          throw new Error(
            "Invalid CreateMinecartRoute: trackTiles must form a contiguous polyline",
          );
        }
      }
      cleanTrack.push(curr);
    }
    return {
      kind: "CreateMinecartRoute",
      loadingBayId: asBuildingId(loadingBayId),
      unloadingBayId: asBuildingId(unloadingBayId),
      trackTiles: cleanTrack,
      itemTypeCode,
      ...(powered !== undefined ? { powered } : {}),
      ...(cartItemId !== undefined ? { cartItemId: asItemId(cartItemId) } : {}),
    };
  }
  if (kind === "RemoveMinecartRoute") {
    const { routeId } = raw;
    if (!isFiniteInt(routeId) || routeId <= 0) {
      throw new Error("Invalid RemoveMinecartRoute command payload");
    }
    return {
      kind: "RemoveMinecartRoute",
      routeId,
    };
  }
  throw new Error(`Unknown command kind: ${String(kind)}`);
}

export function createReadonlyWorldView(world: ReadonlyWorldState): ReadonlyWorldView {
  const { width, height, depth } = world.grid;
  const toIdx = (x: number, y: number, z: number): TileIndex =>
    asTileIndex(x + y * width + z * width * height);

  const resolveTile = (x: number, y: number, z: number) => {
    if (x < 0 || x >= width || y < 0 || y >= height || z < 0 || z >= depth) {
      throw new RangeError(`Coordinate (${x},${y},${z}) out of bounds`);
    }
    const cx = x >> 4;
    const cy = y >> 4;
    const cz = z >> 4;
    const chunkIdx = cx + cy * world.grid.chunksX + cz * world.grid.chunksX * world.grid.chunksY;
    const chunk = world.grid.chunks[chunkIdx];
    if (chunk === undefined) {
      throw new RangeError(`Missing chunk ${chunkIdx}`);
    }
    const offset = (x & 15) + ((y & 15) << 4) + ((z & 15) << 8);
    return { chunk, offset };
  };

  const makeItemSnapshot = (itemId: ItemId): ItemSnapshot => {
    const itemTypeId = asItemTypeId(world.items.columns.itemTypeId[itemId] ?? 0);
    const typeDef = world.raws.itemTypesById[itemTypeId];
    return Object.freeze({
      id: itemId,
      itemTypeId,
      itemCode: typeDef?.code ?? "UNKNOWN",
      materialId: asMaterialId(world.items.columns.materialId[itemId] ?? 0),
      count: world.items.columns.count[itemId] ?? 0,
      quality: world.items.columns.quality[itemId] ?? 0,
      locationKind: world.placement.locationKind[itemId] ?? 0,
      locationTarget: world.placement.locationTarget[itemId] ?? 0,
      reserved: world.reservations.jobByResource.has(`1:${itemId}`),
      stockFlags: world.items.columns.stockFlags[itemId] ?? 0,
      artifactId: world.items.columns.artifactId[itemId] ?? 0,
    });
  };

  const deriveUnitName = (unitId: UnitId): string => {
    if (unitId <= 0 || unitId >= world.units.nextId) return "Unknown";
    const uc = world.units.columns;
    const faction = uc.faction[unitId] ?? 0;
    if (faction !== 0) {
      const ctId = asCreatureTypeId(uc.creatureTypeId[unitId] ?? 0);
      return getCreatureTypeDef(world.raws, ctId).name;
    }
    return formatDwarfName(uc.nameSeed[unitId] ?? 0);
  };

  const deriveUnitProfession = (unitId: UnitId): string => {
    if (unitId <= 0 || unitId >= world.units.nextId) return "Unknown";
    const uc = world.units.columns;
    const faction = uc.faction[unitId] ?? 0;
    if (faction !== 0) {
      const ctId = asCreatureTypeId(uc.creatureTypeId[unitId] ?? 0);
      return getCreatureTypeDef(world.raws, ctId).name;
    }
    const nobleRole = uc.nobleRole[unitId] ?? 0;
    if (nobleRole === 3) return "Mayor";
    if (nobleRole === 2) return "Bookkeeper";
    if (nobleRole === 1) return "Expedition Leader";

    const skillEntries: readonly (readonly [number, string])[] = [
      [uc.skillMining[unitId] ?? 0, "Miner"],
      [uc.skillWoodcutting[unitId] ?? 0, "Woodcutter"],
      [uc.skillCarpentry[unitId] ?? 0, "Carpenter"],
      [uc.skillMasonry[unitId] ?? 0, "Mason"],
      [uc.skillBrewing[unitId] ?? 0, "Brewer"],
      [uc.skillFarming[unitId] ?? 0, "Planter"],
      [uc.skillCooking[unitId] ?? 0, "Cook"],
      [uc.skillConstruction[unitId] ?? 0, "Architect"],
      [uc.skillCombat[unitId] ?? 0, "Soldier"],
      [uc.skillMechanics[unitId] ?? 0, "Mechanic"],
      [uc.skillMedical[unitId] ?? 0, "Doctor"],
      [uc.skillMetalcraft[unitId] ?? 0, "Metalsmith"],
      [uc.skillHauling[unitId] ?? 0, "Hauler"],
    ];
    let bestSkill = 0;
    let bestLabel = "";
    for (const [val, label] of skillEntries) {
      if (val > bestSkill) {
        bestSkill = val;
        bestLabel = label;
      }
    }
    if (bestSkill > 0 && bestLabel.length > 0) return bestLabel;

    const mask = uc.laborMask[unitId] ?? 0;
    if ((mask & LABOR_BIT_MINING) !== 0) return "Miner";
    if ((mask & LABOR_BIT_WOODCUTTING) !== 0) return "Woodcutter";
    if ((mask & LABOR_BIT_CARPENTRY) !== 0) return "Carpenter";
    if ((mask & LABOR_BIT_MASONRY) !== 0) return "Mason";
    if ((mask & LABOR_BIT_FARMING) !== 0) return "Planter";
    if ((mask & LABOR_BIT_BREWING) !== 0) return "Brewer";
    if ((mask & LABOR_BIT_COOKING) !== 0) return "Cook";
    if ((mask & LABOR_BIT_METALCRAFT) !== 0) return "Metalsmith";
    if ((mask & LABOR_BIT_CONSTRUCTION) !== 0) return "Architect";
    if ((mask & LABOR_BIT_MECHANICS) !== 0) return "Mechanic";
    if ((mask & LABOR_BIT_MEDICAL) !== 0) return "Doctor";
    if ((mask & LABOR_BIT_COMBAT) !== 0) return "Soldier";
    if ((mask & LABOR_BIT_HAULING) !== 0) return "Hauler";
    return "Peasant";
  };

  const makeUnitSnapshot = (unitId: UnitId): UnitSnapshot => {
    const uc = world.units.columns;
    const tileIdx = uc.tileIndex[unitId] ?? 0;
    const x = tileIdx % width;
    const y = Math.floor(tileIdx / width) % height;
    const z = Math.floor(tileIdx / (width * height));
    const activeJobId = asJobId(uc.activeJobId[unitId] ?? 0);
    const activeJobKind = (
      activeJobId > 0 && (world.jobs.columns.status[activeJobId] ?? 0) === 1
        ? (world.jobs.columns.kind[activeJobId] ?? 0)
        : 0
    ) as JobKind;
    return Object.freeze({
      id: unitId,
      name: deriveUnitName(unitId),
      profession: deriveUnitProfession(unitId),
      x,
      y,
      z,
      status: (uc.status[unitId] ?? 0) as UnitStatus,
      faction: (uc.faction[unitId] ?? 0) as UnitFaction,
      creatureTypeId: uc.creatureTypeId[unitId] ?? 0,
      laborMask: uc.laborMask[unitId] ?? 0,
      onlyAssignedLabors: (uc.onlyAssignedLabors[unitId] ?? 0) === 1,
      hp: uc.hp[unitId] ?? 0,
      maxHp: uc.maxHp[unitId] ?? 0,
      thirst: uc.thirst[unitId] ?? 0,
      hunger: uc.hunger[unitId] ?? 0,
      fatigue: uc.fatigue[unitId] ?? 0,
      activeJobId,
      activeJobKind,
      woundFlags: uc.woundFlags[unitId] ?? 0,
      medicalState: (uc.medicalState[unitId] ?? 0) as MedicalState,
      squadId: asSquadId(uc.squadId[unitId] ?? 0),
      wallet: uc.wallet[unitId] ?? 0,
      moodScore: uc.moodScore[unitId] ?? 0,
      stress: uc.stress[unitId] ?? 0,
      moodState: (uc.moodState[unitId] ?? 0) as MoodState,
      nobleRole: (uc.nobleRole[unitId] ?? 0) as UnitNobleRole,
      skills: Object.freeze([
        uc.skillMining[unitId] ?? 0,
        uc.skillHauling[unitId] ?? 0,
        uc.skillCarpentry[unitId] ?? 0,
        uc.skillMasonry[unitId] ?? 0,
        uc.skillBrewing[unitId] ?? 0,
        uc.skillFarming[unitId] ?? 0,
        uc.skillCooking[unitId] ?? 0,
        uc.skillConstruction[unitId] ?? 0,
        uc.skillCombat[unitId] ?? 0,
        uc.skillMechanics[unitId] ?? 0,
        uc.skillMedical[unitId] ?? 0,
        uc.skillMetalcraft[unitId] ?? 0,
        uc.skillWoodcutting[unitId] ?? 0,
      ]),
    });
  };

  return Object.freeze({
    get tick() {
      return world.tick;
    },
    width,
    height,
    depth,
    raws: world.raws,
    getTileShape(x: number, y: number, z: number): TileShape {
      const { chunk, offset } = resolveTile(x, y, z);
      return (chunk.tileShape[offset] ?? 0) as TileShape;
    },
    getTileMaterial(x: number, y: number, z: number): MaterialId {
      const { chunk, offset } = resolveTile(x, y, z);
      return asMaterialId(chunk.materialId[offset] ?? 0);
    },
    getTileFlags(x: number, y: number, z: number): number {
      const { chunk, offset } = resolveTile(x, y, z);
      return chunk.tileFlags[offset] ?? 0;
    },
    getTileMeta(x: number, y: number, z: number): number {
      const { chunk, offset } = resolveTile(x, y, z);
      return chunk.tileMeta[offset] ?? 0;
    },
    isTileRevealed(x: number, y: number, z: number): boolean {
      const { chunk, offset } = resolveTile(x, y, z);
      return ((chunk.tileMeta[offset] ?? 0) & 0x01) !== 0;
    },
    isTilePrioritySeal(x: number, y: number, z: number): boolean {
      const { chunk, offset } = resolveTile(x, y, z);
      return ((chunk.tileMeta[offset] ?? 0) & 0x08) !== 0;
    },
    isTileFortOwned(x: number, y: number, z: number): boolean {
      const { chunk, offset } = resolveTile(x, y, z);
      return ((chunk.tileMeta[offset] ?? 0) & 0x80) !== 0;
    },
    getTileAquifer(x: number, y: number, z: number): AquiferKind {
      const { chunk, offset } = resolveTile(x, y, z);
      return (((chunk.tileMeta[offset] ?? 0) >>> 1) & 0x03) as AquiferKind;
    },
    isTileAdjacentToActiveAquifer(x: number, y: number, z: number): boolean {
      if (world.activeAquiferTiles.size === 0) return false;
      if (x > 0 && world.activeAquiferTiles.has(toIdx(x - 1, y, z))) return true;
      if (x + 1 < width && world.activeAquiferTiles.has(toIdx(x + 1, y, z))) return true;
      if (y > 0 && world.activeAquiferTiles.has(toIdx(x, y - 1, z))) return true;
      if (y + 1 < height && world.activeAquiferTiles.has(toIdx(x, y + 1, z))) return true;
      if (z + 1 < depth && world.activeAquiferTiles.has(toIdx(x, y, z + 1))) return true;
      if (z > 0 && world.activeAquiferTiles.has(toIdx(x, y, z - 1))) {
        const { chunk, offset } = resolveTile(x, y, z - 1);
        const belowAq = ((chunk.tileMeta[offset] ?? 0) >>> 1) & 0x03;
        if (belowAq === 2) return true; // AquiferKind.HEAVY
      }
      return false;
    },
    getTileStratumLayer(x: number, y: number, z: number): StratumLayer {
      const { chunk, offset } = resolveTile(x, y, z);
      return (((chunk.tileMeta[offset] ?? 0) >>> 4) & 0x07) as StratumLayer;
    },
    getTileLiquid(x: number, y: number, z: number): number {
      const { chunk, offset } = resolveTile(x, y, z);
      return chunk.liquidDepth[offset] ?? 0;
    },
    getTileLiquidKind(x: number, y: number, z: number): LiquidKind {
      const { chunk, offset } = resolveTile(x, y, z);
      return (chunk.liquidKind[offset] ?? 0) as LiquidKind;
    },
    getTileTemperature(x: number, y: number, z: number): number {
      const { chunk, offset } = resolveTile(x, y, z);
      return chunk.temperature[offset] ?? 1000;
    },
    getTileSpatter(x: number, y: number, z: number): SpatterFlag {
      const { chunk, offset } = resolveTile(x, y, z);
      return (chunk.spatterFlag[offset] ?? 0) as SpatterFlag;
    },
    getTileDesignation(x: number, y: number, z: number): DesignationFlag {
      const { chunk, offset } = resolveTile(x, y, z);
      return (chunk.designationFlags[offset] ?? 0) as DesignationFlag;
    },
    getConstructionPlan(x: number, y: number, z: number): ConstructionPlan | undefined {
      const plan = world.constructions.get(toIdx(x, y, z));
      if (plan === undefined) return undefined;
      return Object.freeze({ kind: plan.kind, prioritySeal: plan.prioritySeal });
    },
    getTileRegion(x: number, y: number, z: number): RegionId {
      const idx = toIdx(x, y, z);
      return asRegionId(world.regions.regionIdByTile[idx] ?? 0);
    },
    getTileItems(x: number, y: number, z: number): readonly ItemSnapshot[] {
      const list = world.placement.itemsOnTile.get(toIdx(x, y, z));
      if (list === undefined) return Object.freeze([]);
      const out: ItemSnapshot[] = [];
      for (const itemId of list) {
        if ((world.items.columns.alive[itemId] ?? 0) === 1) {
          out.push(makeItemSnapshot(itemId));
        }
      }
      return Object.freeze(out);
    },
    getTileBuildingId(x: number, y: number, z: number): BuildingId {
      return world.buildings.buildingByTile.get(toIdx(x, y, z)) ?? NO_BUILDING;
    },
    getTileStockpileId(x: number, y: number, z: number): StockpileId {
      return world.stockpiles.stockpileByTile.get(toIdx(x, y, z)) ?? NO_STOCKPILE;
    },
    getTileZoneRoles(x: number, y: number, z: number): readonly ZoneRole[] {
      const set = world.zones.zonesByTile.get(toIdx(x, y, z));
      if (set === undefined) return Object.freeze([]);
      const roles: ZoneRole[] = [];
      for (const zId of set) {
        if ((world.zones.columns.alive[zId] ?? 0) === 1) {
          roles.push((world.zones.columns.role[zId] ?? 0) as ZoneRole);
        }
      }
      return Object.freeze(roles);
    },
    getFreeItemsInRegion(itemTypeId: ItemTypeId, regionId: RegionId): readonly ItemId[] {
      const bucket = world.placement.freeItemsByTypeAndRegion.get(itemTypeId)?.get(regionId);
      if (bucket === undefined) return Object.freeze([]);
      return Object.freeze([...bucket].sort((a, b) => a - b));
    },
    getActiveFluidChunkCount(): number {
      return world.activeFluidChunks.size;
    },
    getActiveTempTileCount(): number {
      return world.activeTempTiles.size;
    },
    getActiveAquiferTileCount(): number {
      return world.activeAquiferTiles.size;
    },
    getActiveHazardChunkCount(): number {
      return world.hazards.activeGasChunks.size;
    },
    getTileGasType(x: number, y: number, z: number): GasType {
      if (x < 0 || y < 0 || z < 0 || x >= width || y >= height || z >= depth) {
        return 0 as GasType;
      }
      const cx = x >> 4;
      const cy = y >> 4;
      const cz = z >> 4;
      const ci = cx + cy * world.grid.chunksX + cz * world.grid.chunksX * world.grid.chunksY;
      const buf = world.hazards.gasChunks.get(ci);
      if (buf === undefined) return 0 as GasType;
      const off = (x & 15) + ((y & 15) << 4) + ((z & 15) << 8);
      if ((buf.gasDensity[off] ?? 0) === 0) return 0 as GasType;
      return (buf.gasType[off] ?? 0) as GasType;
    },
    getTileGasDensity(x: number, y: number, z: number): number {
      if (x < 0 || y < 0 || z < 0 || x >= width || y >= height || z >= depth) return 0;
      const cx = x >> 4;
      const cy = y >> 4;
      const cz = z >> 4;
      const ci = cx + cy * world.grid.chunksX + cz * world.grid.chunksX * world.grid.chunksY;
      const buf = world.hazards.gasChunks.get(ci);
      if (buf === undefined) return 0;
      const off = (x & 15) + ((y & 15) << 4) + ((z & 15) << 8);
      return buf.gasDensity[off] ?? 0;
    },
    getTileRoofStress(x: number, y: number, z: number): number {
      if (x < 0 || y < 0 || z < 0 || x >= width || y >= height || z >= depth) return 0;
      const idx = asTileIndex(x + y * width + z * width * height);
      const entry = world.hazards.stressedRoofs.get(idx);
      if (entry === undefined) return 0;
      return Math.max(1, entry.collapseAtTick - world.tick);
    },
    isTileSeeping(x: number, y: number, z: number): boolean {
      if (x < 0 || y < 0 || z < 0 || x >= width || y >= height || z >= depth) return false;
      const idx = asTileIndex(x + y * width + z * width * height);
      return world.hazards.seepingBarriers.has(idx);
    },
    isTileFoulLiquid(x: number, y: number, z: number): boolean {
      if (x < 0 || y < 0 || z < 0 || x >= width || y >= height || z >= depth) return false;
      const idx = asTileIndex(x + y * width + z * width * height);
      return world.hazards.foulWaterTiles.has(idx);
    },
    getHazardSummary(): HazardSummary {
      let activeGasTiles = 0;
      for (const buf of world.hazards.gasChunks.values()) {
        for (let i = 0; i < buf.gasDensity.length; i++) {
          if ((buf.gasDensity[i] ?? 0) > 0) activeGasTiles++;
        }
      }
      return Object.freeze({
        activeGasTiles,
        stressedRoofTiles: world.hazards.stressedRoofs.size,
        seepingTiles: world.hazards.seepingBarriers.size,
        foulLiquidTiles: world.hazards.foulWaterTiles.size,
        activeHazardChunks: world.hazards.activeGasChunks.size,
      });
    },
    getConstructionPlanCount(): number {
      return world.constructions.size;
    },
    listIdleUnits(): readonly UnitId[] {
      const idle: UnitId[] = [];
      for (let id = 1; id < world.units.nextId; id++) {
        if (world.units.columns.alive[id] === 1 && world.units.columns.status[id] === 1) {
          idle.push(asUnitId(id));
        }
      }
      return Object.freeze(idle);
    },
    listUnits(): readonly UnitSnapshot[] {
      const out: UnitSnapshot[] = [];
      for (let id = 1; id < world.units.nextId; id++) {
        if (world.units.columns.alive[id] === 1) {
          out.push(makeUnitSnapshot(asUnitId(id)));
        }
      }
      return Object.freeze(out);
    },
    getUnitInfo(unitId: UnitId): UnitSnapshot | null {
      if (unitId <= 0 || unitId >= world.units.nextId) return null;
      if (world.units.columns.alive[unitId] !== 1) return null;
      return makeUnitSnapshot(unitId);
    },
    listItems(): readonly ItemSnapshot[] {
      const out: ItemSnapshot[] = [];
      for (let id = 1; id < world.items.nextId; id++) {
        if (world.items.columns.alive[id] === 1) {
          out.push(makeItemSnapshot(asItemId(id)));
        }
      }
      return Object.freeze(out);
    },
    getItemStockCounts(): Readonly<Record<string, number>> {
      const counts: Record<string, number> = {};
      for (let id = 1; id < world.items.nextId; id++) {
        if (world.items.columns.alive[id] !== 1) continue;
        const typeId = world.items.columns.itemTypeId[id] ?? 0;
        const code = world.raws.itemTypesById[typeId]?.code;
        if (code === undefined) continue;
        counts[code] = (counts[code] ?? 0) + (world.items.columns.count[id] ?? 0);
      }
      return Object.freeze(counts);
    },
    listStockpiles(): readonly StockpileSnapshot[] {
      const out: StockpileSnapshot[] = [];
      for (let id = 1; id < world.stockpiles.nextId; id++) {
        if (world.stockpiles.columns.alive[id] !== 1) continue;
        const spId = asStockpileId(id);
        out.push(
          Object.freeze({
            id: spId,
            presetCode: world.stockpiles.filtersByStockpile.get(spId)?.presetCode ?? "ALL",
            tileCount: world.stockpiles.tilesByStockpile.get(spId)?.size ?? 0,
            maxStacksPerTile: world.stockpiles.columns.maxStacksPerTile[spId] ?? 1,
            desiredCount: world.stockpiles.columns.desiredCount[spId] ?? 0,
          }),
        );
      }
      return Object.freeze(out);
    },
    listZones(): readonly ZoneSnapshot[] {
      const out: ZoneSnapshot[] = [];
      for (let id = 1; id < world.zones.nextId; id++) {
        if (world.zones.columns.alive[id] !== 1) continue;
        const zId = asZoneId(id);
        out.push(
          Object.freeze({
            id: zId,
            role: (world.zones.columns.role[zId] ?? 0) as ZoneRole,
            ownerUnitId: asUnitId(world.zones.columns.ownerUnitId[zId] ?? 0),
            tileCount: world.zones.tilesByZone.get(zId)?.size ?? 0,
            rent: world.zones.columns.rent[zId] ?? 0,
          }),
        );
      }
      return Object.freeze(out);
    },
    listBuildings(): readonly BuildingSnapshot[] {
      const bc = world.buildings.columns;
      const out: BuildingSnapshot[] = [];
      for (let id = 1; id < world.buildings.nextId; id++) {
        if (bc.alive[id] !== 1) continue;
        const bId = asBuildingId(id);
        const wsId = asWorkshopTypeId(bc.workshopTypeId[bId] ?? 0);
        const wsDef = getWorkshopTypeDef(world.raws, wsId);
        out.push(
          Object.freeze({
            id: bId,
            workshopTypeId: wsId,
            workshopCode: wsDef.code,
            status: (bc.status[bId] ?? 0) as BuildingStatus,
            originX: bc.originX[bId] ?? 0,
            originY: bc.originY[bId] ?? 0,
            originZ: bc.originZ[bId] ?? 0,
            width: bc.width[bId] ?? 1,
            height: bc.height[bId] ?? 1,
            userSuspended: (bc.userSuspended[bId] ?? 0) === 1,
            requiresSmoothedFloor: (bc.requiresSmoothedFloor[bId] ?? 0) === 1,
            cropReady: (bc.cropReady[bId] ?? 0) === 1,
            cropTicksRemaining: bc.cropTicksRemaining[bId] ?? 0,
            activeState: bc.activeState[bId] ?? 0,
            direction: bc.direction[bId] ?? 0,
            trapArmed: (bc.trapArmed[bId] ?? 0) === 1,
            cagedUnitId: asUnitId(bc.cagedUnitId[bId] ?? 0),
            queueLength: world.buildings.reactionQueues.get(bId)?.length ?? 0,
            queuedReactions: Object.freeze(
              (world.buildings.reactionQueues.get(bId) ?? []).map((task) =>
                Object.freeze({
                  reactionId: task.reactionId,
                  reactionCode: getReactionDef(world.raws, task.reactionId).code,
                  repeat: task.repeat,
                  workOrderId: task.workOrderId,
                }),
              ),
            ),
          }),
        );
      }
      return Object.freeze(out);
    },
    listSquads(): readonly SquadSnapshot[] {
      const out: SquadSnapshot[] = [];
      const ids = [...world.squads.entries.keys()].sort((a, b) => a - b);
      for (const id of ids) {
        const s = world.squads.entries.get(id);
        if (s === undefined || !s.alive) continue;
        out.push(
          Object.freeze({
            id: s.id,
            name: s.name,
            schedule: s.schedule,
            stationTile: s.stationTile,
            memberIds: Object.freeze([...s.memberIds]),
            uniformCount: s.uniform.length,
            leash: s.leash,
            leashRadius: s.leashRadius,
            formation: s.formation,
            leaderUnitId: s.leaderUnitId,
            focusTargetId: s.focusTargetId,
            alerted: s.alerted,
          }),
        );
      }
      return Object.freeze(out);
    },
    listRelations(): readonly RelationSnapshot[] {
      const out: RelationSnapshot[] = [];
      const ids = [...world.relations.entries.keys()].sort((a, b) => a - b);
      for (const id of ids) {
        const rel = world.relations.entries.get(id);
        if (rel === undefined || !rel.alive) continue;
        out.push(
          Object.freeze({
            id: rel.id,
            kind: rel.kind,
            actorUnitId: rel.actorUnitId,
            target: rel.target,
            leashTiles: rel.leashTiles,
            alertSquadId: rel.alertSquadId,
            alertAction: rel.alertAction,
            requireWarhornCrossZ: rel.requireWarhornCrossZ,
            supplyItemCode: rel.supplyItemCode,
            watchTile: rel.watchTile,
            activeShiftOwner: rel.activeShiftOwner,
          }),
        );
      }
      return Object.freeze(out);
    },
    listSieges(): readonly SiegeSnapshot[] {
      const out: SiegeSnapshot[] = [];
      const ids = [...world.tactical.sieges.keys()].sort((a, b) => a - b);
      for (const id of ids) {
        const sg = world.tactical.sieges.get(id);
        if (sg === undefined) continue;
        out.push(
          Object.freeze({
            id: sg.id,
            armyId: sg.armyId,
            factionId: sg.factionId,
            phase: sg.phase,
            objective: sg.objective,
            weaponTier: sg.weaponTier,
            morale: sg.morale,
            casualties: sg.casualties,
            initialStrength: sg.initialStrength,
            memberCount: sg.memberIds.length,
            sapperCount: sg.sapperIds.length,
            scoutCount: sg.scoutIds.length,
          }),
        );
      }
      return Object.freeze(out);
    },
    listBreachObjectives(): readonly BreachObjective[] {
      const out: BreachObjective[] = [];
      const ids = [...world.tactical.breachObjectives.keys()].sort((a, b) => a - b);
      for (const id of ids) {
        const b = world.tactical.breachObjectives.get(id);
        if (b === undefined) continue;
        out.push(
          Object.freeze({
            id: b.id,
            tile: b.tile,
            layer: b.layer,
            fortRegionId: b.fortRegionId,
            ...(b.fortSeedTile !== undefined ? { fortSeedTile: b.fortSeedTile } : {}),
            wildSeedTile: b.wildSeedTile,
            squadId: b.squadId,
            active: b.active,
          }),
        );
      }
      return Object.freeze(out);
    },
    listLinks(): readonly {
      readonly triggerId: BuildingId;
      readonly targetIds: readonly BuildingId[];
    }[] {
      const out: { readonly triggerId: BuildingId; readonly targetIds: readonly BuildingId[] }[] =
        [];
      const ids = [...world.links.linksByTrigger.keys()].sort((a, b) => a - b);
      for (const triggerId of ids) {
        const targets = world.links.linksByTrigger.get(triggerId);
        if (targets === undefined || targets.length === 0) continue;
        out.push(Object.freeze({ triggerId, targetIds: Object.freeze([...targets]) }));
      }
      return Object.freeze(out);
    },
    listWorkOrders(): readonly WorkOrderSnapshot[] {
      const out: WorkOrderSnapshot[] = [];
      const ids = [...world.workOrders.entries.keys()].sort((a, b) => a - b);
      for (const id of ids) {
        const e = world.workOrders.entries.get(id);
        if (e === undefined || !e.alive) continue;
        const rDef = getReactionDef(world.raws, e.reactionId);
        out.push(
          Object.freeze({
            id: e.id,
            enabled: e.enabled,
            reactionId: asReactionId(e.reactionId),
            reactionCode: rDef.code,
            batchSize: e.batchSize,
            conditions: Object.freeze(
              e.conditions.map((c) => ({
                itemCode: world.raws.itemTypesById[c.itemTypeId]?.code ?? "UNKNOWN",
                op: c.op,
                threshold: c.threshold,
              })),
            ),
          }),
        );
      }
      return Object.freeze(out);
    },
    getJobQueueSummary(): JobQueueSummary {
      let pendingMining = 0;
      let pendingSmoothing = 0;
      let pendingChopping = 0;
      let pendingGathering = 0;
      for (const tileIdx of world.designatedTiles) {
        const x = tileIdx % width;
        const y = Math.floor(tileIdx / width) % height;
        const z = Math.floor(tileIdx / (width * height));
        const { chunk, offset } = resolveTile(x, y, z);
        const flag = chunk.designationFlags[offset] ?? 0;
        if (flag === 7) pendingSmoothing += 1;
        else if (flag === 8) pendingChopping += 1;
        else if (flag === 9) pendingGathering += 1;
        else if (flag >= 1 && flag <= 6) pendingMining += 1;
      }
      const queuedByLaborBit: Record<string, number> = {};
      const addLabor = (bit: number, amount: number): void => {
        if (amount <= 0) return;
        const key = String(bit);
        queuedByLaborBit[key] = (queuedByLaborBit[key] ?? 0) + amount;
      };
      addLabor(LABOR_BIT_MINING, pendingMining);
      addLabor(LABOR_BIT_MASONRY, pendingSmoothing);
      addLabor(LABOR_BIT_WOODCUTTING, pendingChopping);
      addLabor(LABOR_BIT_FARMING, pendingGathering);

      let readyConstructions = 0;
      const bc = world.buildings.columns;
      for (let id = 1; id < world.buildings.nextId; id++) {
        if (bc.alive[id] !== 1) continue;
        const bId = asBuildingId(id);
        const status = bc.status[bId] ?? 0;
        if (status === 2) {
          readyConstructions += 1;
          addLabor(LABOR_BIT_CONSTRUCTION, 1);
        } else if (status === 4) {
          if (bc.cropReady[bId] === 1) {
            addLabor(LABOR_BIT_FARMING, 1);
          }
          const q = world.buildings.reactionQueues.get(bId);
          if (q !== undefined) {
            for (const task of q) {
              const rDef = getReactionDef(world.raws, task.reactionId);
              addLabor(rDef.laborBit, 1);
            }
          }
        }
      }

      let unhauledItemCount = 0;
      if (world.stockpiles.tilesByStockpile.size > 0) {
        for (const byRegion of world.placement.freeItemsByTypeAndRegion.values()) {
          for (const bucket of byRegion.values()) {
            unhauledItemCount += bucket.size;
          }
        }
        addLabor(LABOR_BIT_HAULING, unhauledItemCount);
      }

      return Object.freeze({
        pendingMining,
        pendingSmoothing,
        readyConstructions,
        queuedByLaborBit: Object.freeze(queuedByLaborBit),
        unhauledItemCount,
      });
    },
    getTileItemCount(x: number, y: number, z: number): number {
      return world.placement.itemsOnTile.get(toIdx(x, y, z))?.length ?? 0;
    },
    getDesignatedCount(): number {
      return world.designatedTiles.size;
    },
    getEconomySummary(): EconomySnapshot {
      const p = world.economy.policy;
      let vaultCoinCount = 0;
      const coinTypeId = world.raws.itemTypeIdByCode["COIN"];
      if (coinTypeId !== undefined) {
        for (let id = 1; id < world.items.nextId; id++) {
          if (world.items.columns.alive[id] !== 1) continue;
          if (world.items.columns.itemTypeId[id] === coinTypeId) {
            vaultCoinCount += world.items.columns.count[id] ?? 0;
          }
        }
      }

      const wallets: number[] = [];
      let totalCitizenWealth = 0;
      let zeroWalletCount = 0;
      const uc = world.units.columns;
      for (let id = 1; id < world.units.nextId; id++) {
        if (uc.alive[id] !== 1 || uc.faction[id] !== 0) continue;
        const w = uc.wallet[id] ?? 0;
        wallets.push(w);
        totalCitizenWealth += w;
        if (w <= 0) zeroWalletCount += 1;
      }
      wallets.sort((a, b) => a - b);
      const minWallet = wallets[0] ?? 0;
      const maxWallet = wallets.length > 0 ? (wallets[wallets.length - 1] ?? 0) : 0;
      const medianWallet =
        wallets.length === 0
          ? 0
          : wallets.length % 2 === 1
            ? (wallets[Math.floor(wallets.length / 2)] ?? 0)
            : Math.round(
                ((wallets[wallets.length / 2 - 1] ?? 0) + (wallets[wallets.length / 2] ?? 0)) / 2,
              );

      let totalBedrooms = 0;
      let occupiedBedrooms = 0;
      let vacantBedrooms = 0;
      let sumRent = 0;
      const zc = world.zones.columns;
      for (let id = 1; id < world.zones.nextId; id++) {
        if (zc.alive[id] !== 1 || zc.role[id] !== 1) continue;
        totalBedrooms += 1;
        sumRent += zc.rent[id] ?? 0;
        if ((zc.ownerUnitId[id] ?? 0) !== 0) occupiedBedrooms += 1;
        else vacantBedrooms += 1;
      }

      return Object.freeze({
        enabled: p.enabled,
        autoActivate: p.autoActivate,
        autoActivateMinPop: p.autoActivateMinPop,
        fortressTreasury: world.economy.fortressTreasury,
        vaultCoinCount,
        fortressRenown: world.fortressRenown,
        salesTaxCollected: world.economy.salesTaxCollected,
        rentCollected: world.economy.rentCollected,
        coinHaulJobsCount: world.economy.coinHaulJobsCount,
        basicWage: p.wageByLaborTier.BASIC,
        skilledWage: p.wageByLaborTier.SKILLED,
        expertWage: p.wageByLaborTier.EXPERT,
        salesTaxBps: p.salesTaxBps,
        rentTaxBps: p.rentTaxBps,
        nobleStipend: p.nobleStipend,
        soldierStipend: p.soldierStipend,
        totalCitizenWealth,
        minWallet,
        medianWallet,
        maxWallet,
        zeroWalletCount,
        totalBedrooms,
        occupiedBedrooms,
        vacantBedrooms,
        avgBedroomRent: totalBedrooms > 0 ? Math.round(sumRent / totalBedrooms) : 0,
      });
    },
    listArtifacts(): readonly ArtifactSnapshot[] {
      return Object.freeze(
        world.moods.artifacts.map((a) =>
          Object.freeze({
            id: a.id,
            name: a.name,
            itemId: a.itemId,
            creatorUnitId: a.creatorUnitId,
            materialId: a.materialId,
            createdTick: a.createdTick,
            renownValue: a.renownValue,
          }),
        ),
      );
    },
    getUnitThoughts(unitId: UnitId): readonly ThoughtSnapshot[] {
      if (unitId <= 0 || unitId >= world.units.nextId) return Object.freeze([]);
      const ringCap = 8;
      const base = unitId * ringCap;
      const out: ThoughtSnapshot[] = [];
      for (let slot = 0; slot < ringCap; slot++) {
        const ticksRemaining = world.thoughts.ticksRemaining[base + slot] ?? 0;
        const kind = (world.thoughts.kind[base + slot] ?? 0) as ThoughtKind;
        if (kind === 0 || ticksRemaining === 0) continue;
        out.push(
          Object.freeze({
            kind,
            delta: world.thoughts.delta[base + slot] ?? 0,
            ticksRemaining,
          }),
        );
      }
      return Object.freeze(out);
    },
    getTileSurfacePlant(x: number, y: number, z: number): SurfacePlantKind {
      if (x < 0 || y < 0 || z < 0 || x >= width || y >= height || z >= depth) {
        return 0 as SurfacePlantKind;
      }
      return (world.surfacePlants.get(toIdx(x, y, z))?.kind ?? 0) as SurfacePlantKind;
    },
    getCalendarDate(): CalendarDate {
      return Object.freeze(getCalendarDate(world.tick));
    },
    getUnitName(unitId: UnitId): string {
      return deriveUnitName(unitId);
    },
    getUnitProfession(unitId: UnitId): string {
      return deriveUnitProfession(unitId);
    },
    getWeather(): WeatherKind {
      return world.weather;
    },
    getStallDiagnostic(x: number, y: number, z: number): string | null {
      if (x < 0 || y < 0 || z < 0 || x >= width || y >= height || z >= depth) return null;
      const tileIdx = toIdx(x, y, z);

      const isWalkableAtCoords = (tx: number, ty: number, tz: number): boolean => {
        if (tx < 0 || ty < 0 || tz < 0 || tx >= width || ty >= height || tz >= depth) return false;
        const { chunk, offset } = resolveTile(tx, ty, tz);
        const shape = chunk.tileShape[offset] ?? 0;
        if (shape === 0 || shape === 1) return false; // OPEN_SPACE or SOLID_WALL
        const flags = chunk.tileFlags[offset] ?? 0;
        return (flags & 32) === 0; // !BARRIER_BLOCKS_MOVE
      };

      const collectAdjRegions = (tx: number, ty: number, tz: number): RegionId[] => {
        const regSet = new Set<RegionId>();
        const offsets: readonly (readonly [number, number])[] = [
          [0, 0],
          [1, 0],
          [-1, 0],
          [0, 1],
          [0, -1],
        ];
        for (const [dx, dy] of offsets) {
          const nx = tx + dx;
          const ny = ty + dy;
          if (!isWalkableAtCoords(nx, ny, tz)) continue;
          const rid = asRegionId(world.regions.regionIdByTile[toIdx(nx, ny, tz)] ?? 0);
          if (rid !== 0) regSet.add(rid);
        }
        return Array.from(regSet).sort((a, b) => a - b);
      };

      const matchesFilter = (materialId: number, filter: string): boolean => {
        if (filter === "ANY") return true;
        if (materialId <= 0) return false;
        const mat = getMaterialDef(world.raws, asMaterialId(materialId));
        return mat.code === filter || mat.materialClass === filter;
      };

      const diagnoseItems = (
        targetRegions: readonly RegionId[],
        candidateIds: readonly ItemTypeId[],
        needCount: number,
        materialFilter: string,
      ): string | null => {
        const primaryReg = targetRegions[0] ?? asRegionId(0);
        const targetSet = new Set<RegionId>(targetRegions);
        const candSet = new Set<ItemTypeId>(candidateIds);
        const firstId = candidateIds[0];
        const baseCode = firstId !== undefined ? getItemTypeDef(world.raws, firstId).code : "ITEM";
        const label = materialFilter !== "ANY" ? `${materialFilter}_${baseCode}` : baseCode;

        let available = 0;
        let reservedInTarget = 0;
        const otherRegCounts = new Map<RegionId, number>();
        const ic = world.items.columns;

        for (let rawId = 1; rawId < world.items.nextId; rawId++) {
          const itemId = asItemId(rawId);
          if ((ic.alive[itemId] ?? 0) !== 1) continue;
          if ((world.placement.locationKind[itemId] ?? 0) !== 1) continue; // LocationKind.ON_TILE = 1
          const itId = asItemTypeId(ic.itemTypeId[itemId] ?? 0);
          if (!candSet.has(itId)) continue;
          if (!matchesFilter(ic.materialId[itemId] ?? 0, materialFilter)) continue;
          const iTile = asTileIndex(world.placement.locationTarget[itemId] ?? 0);
          const reg = asRegionId(world.regions.regionIdByTile[iTile] ?? 0);
          const count = ic.count[itemId] ?? 0;
          if (targetSet.has(reg)) {
            const exclReserved = world.reservations.jobByResource.has(`1:${itemId}`);
            if (exclReserved) {
              reservedInTarget += count;
            } else {
              const partRes = world.reservations.itemReservedCount.get(itemId) ?? 0;
              reservedInTarget += partRes;
              available += Math.max(0, count - partRes);
              if (available >= needCount) return null;
            }
          } else if (reg !== 0) {
            otherRegCounts.set(reg, (otherRegCounts.get(reg) ?? 0) + count);
          }
        }

        if (reservedInTarget > 0) {
          return `[STALLED: All ${label} currently reserved (${reservedInTarget} reserved by other jobs)]`;
        }
        let bestOtherReg = asRegionId(0);
        let bestOtherCount = 0;
        for (const [reg, cnt] of otherRegCounts) {
          if (cnt > bestOtherCount || (cnt === bestOtherCount && reg < bestOtherReg)) {
            bestOtherCount = cnt;
            bestOtherReg = reg;
          }
        }
        if (bestOtherReg !== 0 && bestOtherCount > 0) {
          return `[STALLED: No reachable ${label} in Region #${primaryReg} (${bestOtherCount} exist in unlinked Region #${bestOtherReg})]`;
        }
        return `[STALLED: Missing required ${label} (0 available)]`;
      };

      const diagnoseWorker = (
        targetRegions: readonly RegionId[],
        laborBit: number,
        laborLabel: string,
      ): string | null => {
        const targetSet = new Set<RegionId>(targetRegions);
        const uc = world.units.columns;
        for (let rawId = 1; rawId < world.units.nextId; rawId++) {
          const uId = asUnitId(rawId);
          if ((uc.alive[uId] ?? 0) !== 1 || (uc.faction[uId] ?? 0) !== 0) continue;
          const med = uc.medicalState[uId] ?? 0;
          if (med === 1 || med === 2 || med === 3) continue;
          const uTile = asTileIndex(uc.tileIndex[uId] ?? 0);
          const uReg = asRegionId(world.regions.regionIdByTile[uTile] ?? 0);
          if (!targetSet.has(uReg)) continue;
          if (
            ((uc.laborMask[uId] ?? 0) & laborBit) !== 0 ||
            (uc.onlyAssignedLabors[uId] ?? 0) === 0
          ) {
            return null;
          }
        }
        const primaryReg = targetRegions[0] ?? asRegionId(0);
        return `[STALLED: No eligible worker with ${laborLabel} labor in Region #${primaryReg}]`;
      };

      const laborBitLabel = (bit: number): string => {
        for (const tag of ALL_LABOR_TAGS) {
          if (LABOR_BIT_BY_TAG[tag] === bit) return tag;
        }
        return "LABOR";
      };

      // Case A: Building at (x, y, z)
      const bId = world.buildings.buildingByTile.get(tileIdx) ?? NO_BUILDING;
      if (bId !== NO_BUILDING && (world.buildings.columns.alive[bId] ?? 0) === 1) {
        if (world.reservations.jobByResource.has(`4:${bId}`)) return null;
        const bc = world.buildings.columns;
        const status = bc.status[bId] ?? 0;
        const wsId = asWorkshopTypeId(bc.workshopTypeId[bId] ?? 0);
        const wsDef = getWorkshopTypeDef(world.raws, wsId);

        if (status === 1 || status === 2) {
          if ((bc.userSuspended[bId] ?? 0) === 1) {
            return "[STALLED: Building plan suspended by player]";
          }
          const ox = bc.originX[bId] ?? 0;
          const oy = bc.originY[bId] ?? 0;
          const oz = bc.originZ[bId] ?? 0;
          const bw = bc.width[bId] ?? 1;
          const bh = bc.height[bId] ?? 1;
          const reqSmooth = (bc.requiresSmoothedFloor[bId] ?? 0) === 1;
          const allowOpenSpace =
            wsDef.code === "CHUTE_INLET" ||
            wsDef.code === "WINCH_HOIST" ||
            wsDef.code === "GRATE" ||
            wsDef.code === "FLOOR_BARS";

          for (let dy = 0; dy < bh; dy++) {
            for (let dx = 0; dx < bw; dx++) {
              const fx = ox + dx;
              const fy = oy + dy;
              if (fx < 0 || fy < 0 || oz < 0 || fx >= width || fy >= height || oz >= depth) {
                return "[STALLED: Blocked building footprint tile]";
              }
              const walkable = isWalkableAtCoords(fx, fy, oz);
              const { chunk: fChunk, offset: fOff } = resolveTile(fx, fy, oz);
              const fShape = fChunk.tileShape[fOff] ?? 0;
              if (!walkable && !(allowOpenSpace && fShape === 0)) {
                return "[STALLED: Blocked building footprint tile]";
              }
              if (reqSmooth && ((fChunk.tileFlags[fOff] ?? 0) & 4) === 0) {
                return "[STALLED: Floor requires smoothing]";
              }
              if (wsDef.requiresSoilOrMud) {
                const matId = fChunk.materialId[fOff] ?? 0;
                const matClass =
                  matId > 0 ? getMaterialDef(world.raws, asMaterialId(matId)).materialClass : "";
                const hasMud = ((fChunk.spatterFlag[fOff] ?? 0) & 1) !== 0;
                if (matClass !== "SOIL" && !hasMud) {
                  return "[STALLED: Requires soil or mud floor]";
                }
              }
            }
          }

          const cx = ox + Math.floor(bw / 2);
          const cy = oy + Math.floor(bh / 2);
          const anchorRegs = collectAdjRegions(cx, cy, oz);
          if (anchorRegs.length === 0) {
            return "[STALLED: Unreachable building site (no walkable region)]";
          }
          if (wsDef.buildItemCount > 0 && wsDef.buildItemTypeIds.length > 0) {
            const matDiag = diagnoseItems(
              anchorRegs,
              wsDef.buildItemTypeIds,
              wsDef.buildItemCount,
              "ANY",
            );
            if (matDiag !== null) return matDiag;
          }
          return diagnoseWorker(anchorRegs, LABOR_BIT_CONSTRUCTION, "CONSTRUCTION");
        }

        if (status === 4) {
          const task = world.buildings.reactionQueues.get(bId)?.[0];
          if (task === undefined) return null;
          const rDef = getReactionDef(world.raws, task.reactionId);
          const ox = bc.originX[bId] ?? 0;
          const oy = bc.originY[bId] ?? 0;
          const oz = bc.originZ[bId] ?? 0;
          const bw = bc.width[bId] ?? 1;
          const bh = bc.height[bId] ?? 1;
          const centerIdx = toIdx(ox + Math.floor(bw / 2), oy + Math.floor(bh / 2), oz);
          const reg = asRegionId(world.regions.regionIdByTile[centerIdx] ?? 0);
          if (reg === 0) return "[STALLED: Unreachable workshop (no walkable region)]";
          for (let i = 0; i < rDef.inputItemTypeIds.length; i++) {
            const itId = rDef.inputItemTypeIds[i];
            if (itId === undefined) continue;
            const count = rDef.inputCounts[i] ?? 1;
            const filter = rDef.inputMaterialFilters[i] ?? "ANY";
            const d = diagnoseItems([reg], [itId], count, filter);
            if (d !== null) return d;
          }
          return diagnoseWorker([reg], rDef.laborBit, laborBitLabel(rDef.laborBit));
        }
        return null;
      }

      // Case B: Terrain Construction Blueprint
      if (world.constructions.has(tileIdx)) {
        if (world.reservations.jobByResource.has(`2:${tileIdx}`)) return null;
        const adjRegs = collectAdjRegions(x, y, z);
        if (adjRegs.length === 0) {
          return "[STALLED: Unreachable construction blueprint (no adjacent walkable tile)]";
        }
        const blockId = world.raws.itemTypeIdByCode["BLOCK"];
        const boulderId = world.raws.itemTypeIdByCode["BOULDER"];
        const logId = world.raws.itemTypeIdByCode["LOG"];
        const cands: ItemTypeId[] = [];
        if (blockId !== undefined) cands.push(blockId);
        if (boulderId !== undefined) cands.push(boulderId);
        if (logId !== undefined) cands.push(logId);
        if (cands.length > 0) {
          const matDiag = diagnoseItems(adjRegs, cands, 1, "ANY");
          if (matDiag !== null) return matDiag;
        }
        return diagnoseWorker(adjRegs, LABOR_BIT_MASONRY, "MASONRY");
      }

      // Case C: Tile Designation
      if (world.designatedTiles.has(tileIdx)) {
        if (world.reservations.jobByResource.has(`2:${tileIdx}`)) return null;
        const { chunk, offset } = resolveTile(x, y, z);
        const desig = chunk.designationFlags[offset] ?? 0;
        const adjRegs = collectAdjRegions(x, y, z);
        if (adjRegs.length === 0) {
          return "[STALLED: Unreachable designation (no adjacent walkable tile)]";
        }
        if (desig >= 1 && desig <= 6) {
          const pickId = world.raws.itemTypeIdByCode["PICK"];
          if (pickId !== undefined) {
            const targetSet = new Set<RegionId>(adjRegs);
            let hasEquippedPick = false;
            const uc = world.units.columns;
            for (let rawId = 1; rawId < world.units.nextId; rawId++) {
              const uId = asUnitId(rawId);
              if ((uc.alive[uId] ?? 0) !== 1 || (uc.faction[uId] ?? 0) !== 0) continue;
              const uTile = asTileIndex(uc.tileIndex[uId] ?? 0);
              if (!targetSet.has(asRegionId(world.regions.regionIdByTile[uTile] ?? 0))) continue;
              if (
                ((uc.laborMask[uId] ?? 0) & LABOR_BIT_MINING) === 0 &&
                (uc.onlyAssignedLabors[uId] ?? 0) === 1
              ) {
                continue;
              }
              const eq = world.placement.itemsEquippedByUnit.get(uId);
              if (eq !== undefined) {
                for (const eqId of eq) {
                  if (
                    (world.items.columns.alive[eqId] ?? 0) === 1 &&
                    asItemTypeId(world.items.columns.itemTypeId[eqId] ?? 0) === pickId
                  ) {
                    hasEquippedPick = true;
                    break;
                  }
                }
              }
              if (hasEquippedPick) break;
            }
            if (!hasEquippedPick) {
              const pickDiag = diagnoseItems(adjRegs, [pickId], 1, "ANY");
              if (pickDiag !== null) return pickDiag;
            }
          }
          return diagnoseWorker(adjRegs, LABOR_BIT_MINING, "MINING");
        }
        if (desig === 8) {
          const axeId = world.raws.itemTypeIdByCode["AXE"];
          if (axeId !== undefined) {
            const targetSet = new Set<RegionId>(adjRegs);
            let hasEquippedAxe = false;
            const uc = world.units.columns;
            for (let rawId = 1; rawId < world.units.nextId; rawId++) {
              const uId = asUnitId(rawId);
              if ((uc.alive[uId] ?? 0) !== 1 || (uc.faction[uId] ?? 0) !== 0) continue;
              const uTile = asTileIndex(uc.tileIndex[uId] ?? 0);
              if (!targetSet.has(asRegionId(world.regions.regionIdByTile[uTile] ?? 0))) continue;
              if (
                ((uc.laborMask[uId] ?? 0) & LABOR_BIT_WOODCUTTING) === 0 &&
                (uc.onlyAssignedLabors[uId] ?? 0) === 1
              ) {
                continue;
              }
              const eq = world.placement.itemsEquippedByUnit.get(uId);
              if (eq !== undefined) {
                for (const eqId of eq) {
                  if (
                    (world.items.columns.alive[eqId] ?? 0) === 1 &&
                    asItemTypeId(world.items.columns.itemTypeId[eqId] ?? 0) === axeId
                  ) {
                    hasEquippedAxe = true;
                    break;
                  }
                }
              }
              if (hasEquippedAxe) break;
            }
            if (!hasEquippedAxe) {
              const axeDiag = diagnoseItems(adjRegs, [axeId], 1, "ANY");
              if (axeDiag !== null) return axeDiag;
            }
          }
          return diagnoseWorker(adjRegs, LABOR_BIT_WOODCUTTING, "WOODCUTTING");
        }
        if (desig === 7) return diagnoseWorker(adjRegs, LABOR_BIT_MASONRY, "MASONRY");
        if (desig === 9) return diagnoseWorker(adjRegs, LABOR_BIT_FARMING, "FARMING");
      }

      return null;
    },
    getTradeLedger(): TradeLedgerSnapshot {
      const uc = world.units.columns;
      let brokerAppraisalSkill = 0;
      for (let rawId = 1; rawId < world.units.nextId; rawId++) {
        if ((uc.alive[rawId] ?? 0) !== 1 || (uc.faction[rawId] ?? 0) !== 0) continue;
        const role = uc.nobleRole[rawId] ?? 0;
        if (role === 5 || role === 2 || role === 1) {
          const bonus = role === 5 ? 10 : role === 2 ? 6 : 3;
          const skill = bonus + Math.floor((uc.skillMasonry[rawId] ?? 0) / 3);
          if (skill > brokerAppraisalSkill) brokerAppraisalSkill = skill;
        }
      }

      const activeCaravans: TradeLedgerCaravanEntry[] = world.trade.activeCaravans.map((c) => {
        const discountBps = Math.min(
          2000,
          brokerAppraisalSkill * 80 + (c.manifestSigned ? 400 : 0),
        );
        const treatyRatio =
          c.treatyModifierBps > 0 ? Math.max(8000, 20000 - c.treatyModifierBps) : 10000;
        const effBps = Math.max(6000, treatyRatio - discountBps);
        return {
          caravanId: c.caravanId,
          factionId: c.factionId,
          originNodeId: c.originNodeId,
          treatyModifierBps: c.treatyModifierBps,
          coinBudget: c.coinBudget,
          manifestSigned: c.manifestSigned,
          isPilgrim: c.isPilgrim,
          settled: c.settled,
          packAnimalCount: c.packAnimalUnitIds.length,
          offers: c.inventory
            .filter((o) => o.count > 0)
            .map((o) => ({
              itemCode: o.itemCode,
              materialCode: o.materialCode,
              count: o.count,
              unitQuote: Math.max(1, Math.floor((o.baseUnitPrice * effBps) / 10000)),
              isExoticLuxury: o.isExoticLuxury,
            })),
        };
      });

      const exportableItems: TradeLedgerExportEntry[] = [];
      const ic = world.items.columns;
      for (let rawId = 1; rawId < world.items.nextId && exportableItems.length < 64; rawId++) {
        const itemId = asItemId(rawId);
        if ((ic.alive[itemId] ?? 0) !== 1) continue;
        if (
          world.reservations.jobByResource.has(`1:${itemId}`) ||
          world.reservations.partialItemJobs.has(itemId)
        ) {
          continue;
        }
        let isExp = ((ic.stockFlags[itemId] ?? 0) & 1) !== 0;
        if (!isExp && (world.placement.locationKind[itemId] ?? 0) === 1) {
          const tileIdx = asTileIndex(world.placement.locationTarget[itemId] ?? 0);
          const spId = world.stockpiles.stockpileByTile.get(tileIdx);
          if (spId !== undefined && ((world.stockpiles.columns.flags[spId] ?? 0) & 1) !== 0) {
            isExp = true;
          }
        }
        if (!isExp) continue;
        const typeId = asItemTypeId(ic.itemTypeId[itemId] ?? 0);
        const def = getItemTypeDef(world.raws, typeId);
        const count = Math.max(1, ic.count[itemId] ?? 1);
        const quality = ic.quality[itemId] ?? 0;
        const sellQuote = Math.max(1, Math.round(16 * (1 + quality * 0.25)) * count);
        exportableItems.push({
          itemId,
          itemCode: def.code,
          count,
          quality,
          sellQuote,
        });
      }

      const policies = [...world.trade.policiesByClass.values()].map((p) => ({
        itemClass: p.itemClass,
        autoExportAbove: p.autoExportAbove,
        autoImportBelow: p.autoImportBelow,
        maxImportPrice: p.maxImportPrice,
        autoApprove: p.autoApprove,
      }));

      const importOrders = world.trade.importOrders.map((o) => ({
        orderId: o.orderId,
        itemCode: o.itemCode,
        count: o.count,
        maxUnitPrice: o.maxUnitPrice,
        bonusBps: o.bonusBps,
        fulfilled: o.fulfilled,
      }));

      return {
        treasury: world.economy.fortressTreasury,
        creditBalance: world.trade.creditBalance,
        brokerAppraisalSkill,
        activeCaravans,
        exportableItems,
        policies,
        importOrders,
        autoSettledContractsCount: world.trade.autoSettledContractsCount,
        totalCaravanSalesTax: world.trade.totalCaravanSalesTax,
      };
    },
    getPantheon(): PantheonSnapshot {
      let unburiedDeadCount = 0;
      for (const entry of world.religion.unburiedDead.values()) {
        if (!entry.buried) unburiedDeadCount++;
      }
      return {
        name: world.religion.pantheonName,
        aspects: world.religion.aspects.map((a) => ({
          kind: a.kind,
          name: a.name,
          myth: a.myth,
          sacredMaterialCode: a.sacredMaterialCode,
          devotionScore: a.devotionScore,
          violationsCount: a.violationsCount,
        })),
        templeTreasury: world.religion.templeTreasury,
        altarCount: world.religion.altarCount,
        reliquaryCount: world.religion.reliquaryCount,
        unburiedDeadCount,
        totalFuneralsOfficiated: world.religion.totalFuneralsOfficiated,
      };
    },
    listMinecartRoutes(): readonly MinecartRouteSnapshot[] {
      const out: MinecartRouteSnapshot[] = [];
      const layerSize = width * height;
      const routeKeys = [...world.minecarts.routes.keys()].sort((a, b) => a - b);
      for (const rId of routeKeys) {
        const route = world.minecarts.routes.get(rId);
        if (route === undefined) continue;
        const trackTiles = route.trackTiles.map((tileIdx) => ({
          x: tileIdx % width,
          y: Math.floor(tileIdx / width) % height,
          z: Math.floor(tileIdx / layerSize),
        }));
        const cartTile = route.trackTiles[route.cursorIndex] ?? route.trackTiles[0];
        const cartX = cartTile !== undefined ? cartTile % width : 0;
        const cartY = cartTile !== undefined ? Math.floor(cartTile / width) % height : 0;
        const cartZ = cartTile !== undefined ? Math.floor(cartTile / layerSize) : 0;
        let cargoCount = 0;
        for (const entry of route.cargo) {
          cargoCount += entry.count;
        }
        const direction: 1 | -1 = route.phase === "TO_LOAD" || route.phase === "UNLOADING" ? -1 : 1;
        out.push(
          Object.freeze({
            id: route.routeId,
            loadingBayId: route.loadingBayId,
            unloadingBayId: route.unloadingBayId,
            itemTypeCode: route.itemTypeCode,
            trackTiles,
            cartTileIndex: route.cursorIndex,
            cartX,
            cartY,
            cartZ,
            phase: route.phase,
            direction,
            cargoCount,
            powered: route.powered,
            ticksPerTile: route.ticksPerTile,
            cartCapacity: route.cartCapacity,
            totalDelivered: route.totalDelivered,
          }),
        );
      }
      return out;
    },
    listAnnouncements(): readonly AnnouncementEntry[] {
      return world.announcements.map((a) => Object.freeze({ ...a }));
    },
  });
}

export * from "./boundary";
export * from "./governor";
export * from "./ipc";
export * from "./worker-bus";

export type {
  AlertAction,
  AquiferKind,
  BreachObjective,
  BuildingStatus,
  CivCommand,
  CivEvent,
  DebugEntityKind,
  DesignationFlag,
  EconomyPolicy,
  EngagementLeash,
  FormationKind,
  GasType,
  HazardSummary,
  HitZone,
  JobKind,
  LiquidKind,
  MedicalState,
  MoodState,
  PlateMode,
  RelationKind,
  RelationTarget,
  SiegeObjectiveKind,
  SiegePhase,
  SimCommand,
  SimEvent,
  SpatterFlag,
  SquadSchedule,
  StockpilePresetCode,
  StratumLayer,
  SurfacePlantKind,
  TerrainConstructKind,
  ThoughtKind,
  TileShape,
  UnitFaction,
  UnitNobleRole,
  UnitStatus,
  WeatherKind,
  WorkOrderConditionOp,
  ZoneRole,
};
