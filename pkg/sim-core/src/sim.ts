import {
  asBuildingId,
  asItemId,
  asItemTypeId,
  asJobId,
  asMaterialId,
  asReactionId,
  asSquadId,
  assertNever,
  asTileIndex,
  asUnitId,
  asWorkshopTypeId,
  asZoneId,
  type BuildingId,
  type CalendarSeason,
  type CreatureTypeId,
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
  MAT_AIR,
  type MaterialId,
  NO_BUILDING,
  NO_ITEM,
  NO_ITEM_TYPE,
  NO_JOB,
  NO_REACTION,
  NO_REGION,
  NO_SQUAD,
  NO_STOCKPILE,
  NO_UNIT,
  NO_WORK_ORDER,
  NO_WORKSHOP_TYPE,
  type NodeId,
  type RawRegistry,
  type ReactionId,
  type RegionId,
  type RelationId,
  requireCreatureTypeId,
  requireItemTypeId,
  requireMaterialId,
  requireReactionId,
  requireWorkshopTypeId,
  type SquadId,
  type StockpileId,
  type TileIndex,
  type UnitId,
  type WorkOrderId,
  type WorkshopTypeId,
  type ZoneId,
} from "@adit/raws";
import {
  type HitZone,
  ItemQuality,
  MedicalState,
  resolveCombatStrike,
  rollCraftedItemQuality,
  WoundFlag,
} from "./combat";
import {
  activateEconomy,
  checkEconomyAutoActivation,
  computeBedroomBaseRent,
  countVaultCoins,
  createEconomyState,
  type EconomyState,
  getMarketItemBasePrice,
  getMarketItemPriceBreakdown,
  ItemStockFlag,
  payJobWage,
  RESTRICTED_SHOP_MASK,
  stepWeeklyEconomyClearing,
  TAVERN_ROUND_PRICE,
  TICKS_PER_DAY,
  TICKS_PER_SEASON,
  UnitNobleRole,
} from "./economy";
import {
  type FluidCallbacks,
  type FluidEndpoint,
  setWorldLiquid,
  stepAquifers,
  stepFluids,
  stepTemperatures,
  wakeAdjacentAquifers,
  wakeFluidAt,
  wakeTempAround,
} from "./fluids";
import {
  AquiferKind,
  coordsToIndex,
  createVoxelGrid,
  DesignationFlag,
  getTileAquiferAt,
  getTileDesignationAt,
  getTileFlagsAt,
  getTileLiquid,
  getTileLiquidAt,
  getTileLiquidKindAt,
  getTileMaterial,
  getTileMaterialAt,
  getTileShape,
  getTileShapeAt,
  getTileSpatterAt,
  getTileStratumLayerAt,
  inBounds,
  indexToX,
  indexToY,
  indexToZ,
  isTileRevealedAt,
  isTileWalkable,
  isTileWalkableAt,
  LiquidKind,
  SpatterFlag,
  StratumLayer,
  setTileAquiferAt,
  setTileDesignationAt,
  setTileFlagsAt,
  setTileFortOwnedAt,
  setTileGeometry,
  setTileLiquid,
  setTilePrioritySealAt,
  setTileRevealedAt,
  TileFlag,
  TileMetaFlag,
  TileShape,
  type VoxelGrid,
} from "./grid";
import {
  addTileGas,
  checkRoofStressAround,
  createHazardState,
  emitAcousticPulse,
  GasType,
  type HazardCallbacks,
  type HazardState,
  markWaterPoolFoul,
  purifyWaterTile,
  releaseCavernSpores,
  stepHazards,
  wakeGasAt,
} from "./hazards";
import {
  getFactionHazardAt,
  hasLineOfSight,
  recomputeSparseInfluenceMaps,
  recordWitnessedHazard,
} from "./influence";
import {
  applyIssueFine,
  type CovertRole,
  createJusticeState,
  decrementPenalHaul,
  type JusticeState,
  registerInfiltrator,
  stepJustice,
} from "./justice";
import {
  cleanupMinecartRoutesForBuilding,
  createMinecartRoute,
  createMinecartState,
  isItemProtectedByMinecartLoadingBay,
  type MinecartItemCallbacks,
  type MinecartState,
  removeMinecartRoute,
  stepMinecartRoutes,
} from "./minecarts";
import {
  createMoodAndArtifactStore,
  createThoughtStore,
  ensureThoughtCapacity,
  generateArtifactName,
  itemMatchesMoodTag,
  type MoodAndArtifactStore,
  MoodState,
  recordThought,
  stepOrganicStrangeMoods,
  stepThoughtsAndStress,
  ThoughtKind,
  type ThoughtStore,
  triggerUnitStrangeMood,
} from "./moods";
import {
  createPathScratch,
  findMiningWorkTiles,
  findPath3D,
  type PathScratch,
} from "./pathfinding";
import { removeSurfacePlant, type SurfacePlantEntry, SurfacePlantKind } from "./plants";
import { createPrng, nextInt, type PrngState } from "./prng";
import {
  createRegionIndex,
  forEachWalkableNeighbor,
  getTileRegion,
  type RegionIndex,
  rebuildAllRegions,
  updateRegionsForChangedTiles,
} from "./regions";
import {
  type AspectKind,
  collectCitizenTithe,
  completeBlessSquad,
  completeCounselCitizen,
  completeOfficiateFuneral,
  createReligionState,
  findStressedCitizenForCounsel,
  findTempleAnchorTile,
  findUnblessedActiveSquad,
  findUnburiedDeadForFuneral,
  handleAltarDestroyed,
  isUnitPriest,
  markFuneralJobAssigned,
  type ReligionState,
  recordHearthHospitality,
  registerUnburiedCitizen,
  stepReligion,
} from "./religion";
import { getI32, getU8, getU16, getU32 } from "./soa/access";
import {
  allocateColumnsFromSpecs,
  type ColumnSpec,
  type ColumnsFromSpecs,
  growColumnsFromSpecs,
} from "./soa/schema";
import {
  addFriendBond,
  createSocialStore,
  ensureSocialCapacity,
  getUnitSocialBonds,
  MAX_SOCIAL_FAMILY,
  MAX_SOCIAL_FRIENDS,
  MAX_SOCIAL_RIVALS,
  removeUnitFromSocialGraph,
  type SocialStore,
} from "./social";
import {
  BuildingStatus,
  type BuildingStore,
  countQueuedTasksForWorkOrder,
  createBuildingRecord,
  createBuildingStore,
  enqueueBuildingReaction,
  getBuildingAtTile,
  getBuildingCenterTile,
  getBuildingWorkAnchorTile,
  isBuildingAlive,
  isDoorBuildingTile,
  PlateMode,
  removeBuildingRecord,
} from "./stores/buildings";
import {
  addMemberToSquad,
  createSquad,
  createSquadStore,
  type EngagementLeash,
  type FormationKind,
  isSquadAlive,
  removeMemberFromSquad,
  type SquadSchedule,
  type SquadStore,
  type UniformSlotSpec,
} from "./stores/squads";
import {
  addBoxToStockpile,
  buildStockpileFilterPreset,
  copyStockpileSettings,
  createStockpile,
  createStockpileStore,
  deleteStockpile,
  getStockpileAtTile,
  getStockpileDesiredCount,
  isStockpileAlive,
  isStockpileForExport,
  itemMatchesStockpile,
  removeBoxFromStockpile,
  type StockpilePresetCode,
  type StockpileStore,
  setStockpileDesiredCount,
  setStockpileFlags,
} from "./stores/stockpiles";
import {
  addWorkOrder,
  checkWorkOrderConditions,
  createWorkOrderStore,
  removeWorkOrder,
  setWorkOrderEnabled,
  type WorkOrderConditionOp,
  type WorkOrderStore,
} from "./stores/workorders";
import {
  addBoxToZone,
  addTilesToZone,
  createZone,
  createZoneStore,
  deleteZone,
  floodFillRoom,
  isZoneAlive,
  removeBoxFromZone,
  ZoneRole,
  type ZoneStore,
} from "./stores/zones";
import {
  addMechanismLink,
  createLinkTable,
  type LinkTable,
  MECHANICAL_DELAY_TICKS,
  removeLinksForBuilding,
  scheduleTargetToggle,
} from "./tables/links";
import {
  addFreeItemToIndex,
  createPlacementTable,
  ensurePlacementCapacity,
  getFreeItemsInRegion,
  getItemLocationKind,
  getItemLocationTarget,
  getItemsOnTile,
  getUnitEquippedItems,
  LocationKind,
  moveIndexEntryOnRegionChange,
  type PlacementTable,
  placeItemEquippedByUnit,
  placeItemHeldByUnit,
  placeItemOnTile,
  removeFreeItemFromIndex,
  removeItemPlacement,
} from "./tables/placement";
import {
  type AlertAction,
  addRelation,
  cleanupRelationsForSquad,
  cleanupRelationsForUnit,
  createRelationTable,
  type RelationKind,
  type RelationTable,
  type RelationTarget,
  removeRelation,
} from "./tables/relations";
import {
  createReservationTable,
  getAllReservingJobsForItem,
  getAvailableItemCount,
  getItemReservedCount,
  getPartialReservationCount,
  getReservingJob,
  hasAnyItemReservation,
  isItemFullyReserved,
  isResourceReserved,
  parseResourceKey,
  type ReservationTable,
  ResourceKind,
  releaseAllForJob,
  releaseItemPartial,
  releaseResource,
  reserveItemPartial,
  reserveResource,
} from "./tables/reservation";
import {
  createTacticalState,
  deploySquadForBreach,
  findNearestSafeTileForUnit,
  findSiegeForUnit,
  registerLostScoutContact,
  removeUnitFromSieges,
  type SiegeObjectiveKind,
  type SiegePhase,
  stepSiegeControllers,
  stepSquadBrains,
  stepTacticalBreaches,
  stepTacticalRelations,
  type TacticalCallbacks,
  type TacticalState,
  tryAssignDragToSafety,
  tryAssignHostileTacticalJob,
  tryAssignRelationJob,
  unitHasRangedWeapon,
  unitHasReachWeapon,
  yieldBreachGuardForMason,
} from "./tactics";
import {
  applyPostImportOrder,
  applySetTradePolicy,
  type CaravanOfferItem,
  createTradeState,
  executeTradeManifestInternal,
  findTradeZoneAnchorTile,
  stepTrade,
  type TradeSettleMode,
  type TradeState,
  tryAutoSettleCaravanByPolicies,
  type VisitingCaravan,
} from "./trade";

export const SIM_SCHEMA_VERSION = 12;
export type WeatherKind = "CLEAR" | "RAIN" | "SNOW";
export const HAUL_BATCH_SIZE = 10;
export const CART_HAUL_DISTANCE_THRESHOLD = 15;
export const NORMAL_BLOCK_HAUL_SLICE = 6;
export const NORMAL_BOULDER_HAUL_SLICE = 1;
export const WHEELBARROW_BLOCK_HAUL_SLICE = 15;
export const HANDCART_BLOCK_HAUL_SLICE = 25;
export const CART_BOULDER_HAUL_SLICE = 3;
export const STAGING_TILE_MIN_BLUEPRINT_TILES = 10;
export const WINCH_HOIST_CRATE_CAPACITY = 20;
export const WINCH_HOIST_RAISE_TICKS = 30;
export const WORK_ORDER_EVAL_INTERVAL = 20;
export const THIRST_THRESHOLD = 400;
export const HUNGER_THRESHOLD = 500;
export const FATIGUE_THRESHOLD = 600;
export const SOCIAL_THRESHOLD = 450;
export const WORSHIP_THRESHOLD = 450;

export const UnitStatus = {
  DEAD: 0,
  IDLE: 1,
  WORKING: 2,
} as const;
export type UnitStatus = (typeof UnitStatus)[keyof typeof UnitStatus];

export const UnitFaction = {
  CITIZEN: 0,
  HOSTILE: 1,
  LIVESTOCK: 2,
  WILDLIFE: 3,
  MERCHANT: 4,
} as const;
export type UnitFaction = (typeof UnitFaction)[keyof typeof UnitFaction];

export const JobKind = {
  NONE: 0,
  MINE: 1,
  SMOOTH: 2,
  HAUL: 3,
  CONSTRUCT: 4,
  REACTION: 5,
  FARM_PLANT: 6,
  FARM_HARVEST: 7,
  DRINK: 8,
  EAT: 9,
  SLEEP: 10,
  ATTACK: 11,
  PULL_LEVER: 12,
  EQUIP_UNIFORM: 13,
  RESCUE_PATIENT: 14,
  MEDICAL_DIAGNOSE: 15,
  MEDICAL_SUTURE: 16,
  MEDICAL_SET_FRACTURE: 17,
  MEDICAL_WASH: 18,
  MEDICAL_CARE_NEEDS: 19,
  SQUAD_TRAIN: 20,
  SQUAD_STATION: 21,
  SHOP_LUXURY: 22,
  SOCIALIZE_TAVERN: 23,
  PRAY_TEMPLE: 24,
  VISIT_GUILDHALL: 25,
  STRANGE_MOOD: 26,
  PASTURE_GRAZE: 27,
  DRAG_TO_SAFETY: 28,
  SUPPLY_FEED: 29,
  SAPPER_BREACH: 30,
  RETREAT_EDGE: 31,
  CONSTRUCT_TERRAIN: 32,
  CHOP_TREE: 33,
  GATHER_PLANT: 34,
  SIGN_MANIFEST: 35,
  OFFICIATE_FUNERAL: 36,
  COUNSEL_CITIZEN: 37,
  BLESS_SQUAD: 38,
} as const;
export type JobKind = (typeof JobKind)[keyof typeof JobKind];

export const JobStep = {
  NONE: 0,
  FETCH_TOOL: 1,
  MOVE_TO_WORK: 2,
  WORK: 3,
  FETCH_ITEM: 4,
  HAUL_DROP: 5,
} as const;
export type JobStep = (typeof JobStep)[keyof typeof JobStep];

export const JobStatus = {
  NONE: 0,
  ACTIVE: 1,
  COMPLETED: 2,
  CANCELLED: 3,
} as const;
export type JobStatus = (typeof JobStatus)[keyof typeof JobStatus];

export const UNIT_COLUMN_SPECS = [
  { name: "alive", dtype: "u8" },
  { name: "creatureTypeId", dtype: "u16" },
  { name: "tileIndex", dtype: "u32" },
  { name: "status", dtype: "u8" },
  { name: "laborMask", dtype: "u32" },
  { name: "activeJobId", dtype: "u32" },
  { name: "moveCooldown", dtype: "u16" },
  { name: "moveTicks", dtype: "u16" },
  { name: "onlyAssignedLabors", dtype: "u8" },
  { name: "faction", dtype: "u8" },
  { name: "hp", dtype: "u16" },
  { name: "maxHp", dtype: "u16" },
  { name: "attackCooldown", dtype: "u16" },
  { name: "thirst", dtype: "u16" },
  { name: "hunger", dtype: "u16" },
  { name: "fatigue", dtype: "u16" },
  { name: "skillMining", dtype: "u8" },
  { name: "skillHauling", dtype: "u8" },
  { name: "skillCarpentry", dtype: "u8" },
  { name: "skillMasonry", dtype: "u8" },
  { name: "skillBrewing", dtype: "u8" },
  { name: "skillFarming", dtype: "u8" },
  { name: "skillCooking", dtype: "u8" },
  { name: "skillConstruction", dtype: "u8" },
  { name: "skillCombat", dtype: "u8" },
  { name: "skillMechanics", dtype: "u8" },
  { name: "skillMedical", dtype: "u8" },
  { name: "skillMetalcraft", dtype: "u8" },
  { name: "woundFlags", dtype: "u8" },
  { name: "zoneWoundsHead", dtype: "u8" },
  { name: "zoneWoundsTorso", dtype: "u8" },
  { name: "zoneWoundsArms", dtype: "u8" },
  { name: "zoneWoundsLegs", dtype: "u8" },
  { name: "bleedTimer", dtype: "u8" },
  { name: "medicalState", dtype: "u8" },
  { name: "recoveryTicks", dtype: "u16" },
  { name: "hospitalBedId", dtype: "u32" },
  { name: "squadId", dtype: "u16" },
  { name: "wallet", dtype: "i32" },
  { name: "moodScore", dtype: "i32" },
  { name: "stress", dtype: "u16" },
  { name: "moodState", dtype: "u8" },
  { name: "hadMood", dtype: "u8" },
  { name: "nobleRole", dtype: "u8" },
  { name: "socialNeed", dtype: "u16" },
  { name: "worshipNeed", dtype: "u16" },
  { name: "shopCooldown", dtype: "u16" },
  { name: "ownedLuxuries", dtype: "u8" },
  { name: "pastureTimer", dtype: "u16" },
  { name: "skillTactics", dtype: "u8" },
  { name: "skillWoodcutting", dtype: "u8" },
  { name: "nameSeed", dtype: "u32" },
] as const satisfies readonly ColumnSpec[];

export const ITEM_COLUMN_SPECS = [
  { name: "alive", dtype: "u8" },
  { name: "itemTypeId", dtype: "u16" },
  { name: "materialId", dtype: "u16" },
  { name: "count", dtype: "u32" },
  { name: "quality", dtype: "u8" },
  { name: "stockFlags", dtype: "u8" },
  { name: "artifactId", dtype: "u16" },
] as const satisfies readonly ColumnSpec[];

export const JOB_COLUMN_SPECS = [
  { name: "status", dtype: "u8" },
  { name: "step", dtype: "u8" },
  { name: "unitId", dtype: "u32" },
  { name: "targetTile", dtype: "u32" },
  { name: "workTile", dtype: "u32" },
  { name: "toolItemId", dtype: "u32" },
  { name: "designation", dtype: "u8" },
  { name: "ticksRemaining", dtype: "i32" },
  { name: "kind", dtype: "u8" },
  { name: "buildingId", dtype: "u32" },
  { name: "reactionId", dtype: "u16" },
  { name: "itemId", dtype: "u32" },
  { name: "itemCount", dtype: "u32" },
  { name: "destTile", dtype: "u32" },
  { name: "laborBit", dtype: "u32" },
  { name: "workOrderId", dtype: "u32" },
] as const satisfies readonly ColumnSpec[];

export interface UnitStore {
  capacity: number;
  nextId: number;
  columns: ColumnsFromSpecs<typeof UNIT_COLUMN_SPECS>;
  /** Direct SAB-backed alias to `columns.wallet` (kept synced on capacity growth). */
  walletByUnit: Int32Array;
  /** Remaining tile steps along the unit's current A* path (head is index 0). */
  readonly paths: Map<UnitId, TileIndex[]>;
}

export interface ItemStore {
  capacity: number;
  nextId: number;
  columns: ColumnsFromSpecs<typeof ITEM_COLUMN_SPECS>;
}

export interface JobStore {
  capacity: number;
  nextId: number;
  columns: ColumnsFromSpecs<typeof JOB_COLUMN_SPECS>;
  /** Additional reserved/fetched input items for multi-input reactions. */
  readonly extraInputs: Map<JobId, ItemId[]>;
}

export type TerrainConstructKind = "WALL" | "FLOOR" | "STAIR_UP" | "STAIR_DOWN" | "STAIR_UP_DOWN";

export interface ConstructionPlan {
  readonly kind: TerrainConstructKind;
  readonly prioritySeal: boolean;
}

export interface TickDiagnostics {
  hellAiTicks: number;
  hellFluidTicks: number;
  hellTempTicks: number;
  hazardChunksTicked: number;
  gasTilesUpdated: number;
  acousticPulsesEmitted: number;
  roofStressChecks: number;
  seepingBarriersTicked: number;
  thermalConductionUpdates: number;
}

export type WorldAnnouncementSeverity = "INFO" | "WARN" | "ALERT";

export interface WorldAnnouncementEntry {
  readonly id: number;
  readonly tick: number;
  readonly severity: WorldAnnouncementSeverity;
  readonly category: string;
  readonly text: string;
  readonly x?: number;
  readonly y?: number;
  readonly z?: number;
  readonly entityId?: number;
}

export const MAX_WORLD_ANNOUNCEMENTS = 128;

export interface WorldState {
  readonly schemaVersion: number;
  tick: number;
  embarkCenter: { readonly x: number; readonly y: number; readonly z: number };
  readonly announcements: WorldAnnouncementEntry[];
  nextAnnouncementId: number;
  readonly raws: RawRegistry;
  readonly prng: PrngState;
  readonly grid: VoxelGrid;
  readonly regions: RegionIndex;
  readonly units: UnitStore;
  readonly items: ItemStore;
  readonly jobs: JobStore;
  readonly placement: PlacementTable;
  readonly reservations: ReservationTable;
  readonly stockpiles: StockpileStore;
  readonly zones: ZoneStore;
  readonly buildings: BuildingStore;
  readonly workOrders: WorkOrderStore;
  readonly links: LinkTable;
  readonly squads: SquadStore;
  readonly relations: RelationTable;
  readonly tactical: TacticalState;
  readonly economy: EconomyState;
  readonly thoughts: ThoughtStore;
  readonly moods: MoodAndArtifactStore;
  readonly social: SocialStore;
  readonly hazards: HazardState;
  readonly trade: TradeState;
  readonly religion: ReligionState;
  readonly justice: JusticeState;
  readonly minecarts: MinecartState;
  fortressRenown: number;
  festivalTicksRemaining: number;
  weather: WeatherKind;
  readonly activeFluidChunks: Set<number>;
  readonly activeTempTiles: Set<TileIndex>;
  readonly activeAquiferTiles: Set<TileIndex>;
  readonly fluidEndpoints: Map<TileIndex, FluidEndpoint>;
  surfaceFreezeActive: boolean;
  /** Deterministic sorted set of designated tile indices awaiting or undergoing mining/smoothing. */
  readonly designatedTiles: Set<TileIndex>;
  /** Pending terrain construction designations (`WALL`, `FLOOR`, stairs). */
  readonly constructions: Map<TileIndex, ConstructionPlan>;
  /** Sparse standing surface trees and wild shrubs (plain-data; never overlaps TileFlag/tileMeta). */
  readonly surfacePlants: Map<TileIndex, SurfacePlantEntry>;
  /** Auto-generated temporary construction staging tiles for >10-tile blueprints. */
  readonly stagingTiles: Map<TileIndex, ConstructionStagingTile>;
  /** Transient reusable A* scratch buffer (not serialized or hashed). */
  readonly pathScratch: PathScratch;
  /** Non-hashed, non-serialized observational counters reset at the start of every stepWorld(). */
  tickDiagnostics?: TickDiagnostics | undefined;
  /** Convenience cached raw IDs. */
  readonly pickItemTypeId: ItemTypeId;
  readonly axeItemTypeId: ItemTypeId;
  readonly logItemTypeId: ItemTypeId;
  readonly blockItemTypeId: ItemTypeId;
  readonly boulderItemTypeId: ItemTypeId;
  readonly wheelbarrowItemTypeId: ItemTypeId;
  readonly handcartItemTypeId: ItemTypeId;
  readonly chuteInletWorkshopTypeId: WorkshopTypeId;
  readonly chuteHopperWorkshopTypeId: WorkshopTypeId;
  readonly winchHoistWorkshopTypeId: WorkshopTypeId;
  readonly oakWoodMaterialId: MaterialId;
  readonly plumpHelmetMaterialId: MaterialId;
  readonly embarkWagonWorkshopTypeId: WorkshopTypeId;
  readonly dwarfCreatureTypeId: CreatureTypeId;
  readonly raiderCreatureTypeId: CreatureTypeId;
  readonly drinkItemTypeId: ItemTypeId;
  readonly mealItemTypeId: ItemTypeId;
  readonly plantItemTypeId: ItemTypeId;
  readonly seedItemTypeId: ItemTypeId;
  readonly obsidianMaterialId: MaterialId;
  readonly floorHatchWorkshopTypeId: WorkshopTypeId;
  readonly screwPumpWorkshopTypeId: WorkshopTypeId;
  readonly leverWorkshopTypeId: WorkshopTypeId;
  readonly plateWorkshopTypeId: WorkshopTypeId;
  readonly weaponTrapWorkshopTypeId: WorkshopTypeId;
  readonly cageTrapWorkshopTypeId: WorkshopTypeId;
  readonly threadItemTypeId: ItemTypeId;
  readonly clothItemTypeId: ItemTypeId;
  readonly splintItemTypeId: ItemTypeId;
  readonly soapBarItemTypeId: ItemTypeId;
  readonly coinItemTypeId: ItemTypeId;
  readonly roastItemTypeId: ItemTypeId;
  readonly fineTunicItemTypeId: ItemTypeId;
  readonly craftGoodItemTypeId: ItemTypeId;
  readonly cutGemItemTypeId: ItemTypeId;
  readonly glassGoodsItemTypeId: ItemTypeId;
  readonly artifactItemTypeId: ItemTypeId;
  readonly woolFleeceItemTypeId: ItemTypeId;
  readonly milkBucketItemTypeId: ItemTypeId;
  readonly eggItemTypeId: ItemTypeId;
  readonly woolMaterialId: MaterialId;
  readonly milkMaterialId: MaterialId;
  readonly eggMaterialId: MaterialId;
  readonly silverMaterialId: MaterialId;
  readonly goldMaterialId: MaterialId;
  readonly timberPropWorkshopTypeId: WorkshopTypeId;
  readonly masonryPillarWorkshopTypeId: WorkshopTypeId;
  readonly loadingBayWorkshopTypeId: WorkshopTypeId;
  readonly unloadingBayWorkshopTypeId: WorkshopTypeId;
  readonly minecartItemTypeId: ItemTypeId;
}

export interface ConstructionStagingTile {
  readonly tileIndex: TileIndex;
  readonly blueprintTiles: TileIndex[];
  readonly desiredCount: number;
  readonly itemTypeId: ItemTypeId;
}

export type ReadonlyWorldState = {
  readonly schemaVersion: number;
  readonly tick: number;
  readonly embarkCenter: { readonly x: number; readonly y: number; readonly z: number };
  readonly announcements: readonly WorldAnnouncementEntry[];
  readonly raws: RawRegistry;
  readonly grid: VoxelGrid;
  readonly regions: RegionIndex;
  readonly units: UnitStore;
  readonly items: ItemStore;
  readonly jobs: JobStore;
  readonly placement: PlacementTable;
  readonly reservations: ReservationTable;
  readonly stockpiles: StockpileStore;
  readonly zones: ZoneStore;
  readonly buildings: BuildingStore;
  readonly workOrders: WorkOrderStore;
  readonly links: LinkTable;
  readonly squads: SquadStore;
  readonly relations: RelationTable;
  readonly tactical: TacticalState;
  readonly economy: EconomyState;
  readonly thoughts: ThoughtStore;
  readonly moods: MoodAndArtifactStore;
  readonly social: SocialStore;
  readonly hazards: HazardState;
  readonly trade: TradeState;
  readonly religion: ReligionState;
  readonly justice: JusticeState;
  readonly minecarts: MinecartState;
  readonly fortressRenown: number;
  readonly festivalTicksRemaining: number;
  readonly weather: WeatherKind;
  readonly activeFluidChunks: ReadonlySet<number>;
  readonly activeTempTiles: ReadonlySet<TileIndex>;
  readonly activeAquiferTiles: ReadonlySet<TileIndex>;
  readonly fluidEndpoints: ReadonlyMap<TileIndex, FluidEndpoint>;
  readonly surfaceFreezeActive: boolean;
  readonly designatedTiles: ReadonlySet<TileIndex>;
  readonly constructions: ReadonlyMap<TileIndex, ConstructionPlan>;
  readonly surfacePlants: ReadonlyMap<TileIndex, SurfacePlantEntry>;
  readonly stagingTiles: ReadonlyMap<TileIndex, ConstructionStagingTile>;
};

export type DebugEntityKind =
  | "DWARF"
  | "PICK"
  | "BOULDER"
  | "LOG"
  | "PLANT"
  | "SEED"
  | "DRINK"
  | "MEAL"
  | "BED"
  | "TABLE"
  | "CHAIR"
  | "DOOR"
  | "RAIDER"
  | "BAR"
  | "BLOCK"
  | "FUEL"
  | "ASH"
  | "LYE"
  | "TALLOW"
  | "SOAP_BAR"
  | "SAND"
  | "GLASS_GOODS"
  | "GLASS_WINDOW"
  | "MECHANISM"
  | "CAGE"
  | "SWORD"
  | "WAR_HAMMER"
  | "HELM"
  | "BREASTPLATE"
  | "GAUNTLETS"
  | "GREAVES"
  | "THREAD"
  | "CLOTH"
  | "SPLINT"
  | "TRACTION_BENCH"
  | "CHEST"
  | "SHEEP"
  | "COW"
  | "POULTRY"
  | "COIN"
  | "ROAST"
  | "FINE_TUNIC"
  | "CRAFT_GOOD"
  | "ROUGH_GEM"
  | "CUT_GEM"
  | "ARTIFACT"
  | "MILK_BUCKET"
  | "WOOL_FLEECE"
  | "EGG"
  | "STATUE"
  | "SHIELD"
  | "CROSSBOW"
  | "BOLT"
  | "WARHORN"
  | "POLEARM"
  | "AXE"
  | "WHEELBARROW"
  | "HANDCART"
  | "MINECART";

export type SimCommand =
  | {
      readonly kind: "DesignateBox";
      readonly x0: number;
      readonly y0: number;
      readonly z0: number;
      readonly x1: number;
      readonly y1: number;
      readonly z1: number;
      readonly designation: Exclude<DesignationFlag, typeof DesignationFlag.NONE>;
    }
  | {
      readonly kind: "CancelDesignation";
      readonly x0: number;
      readonly y0: number;
      readonly z0: number;
      readonly x1: number;
      readonly y1: number;
      readonly z1: number;
    }
  | {
      readonly kind: "DesignateConstruct";
      readonly x: number;
      readonly y: number;
      readonly z: number;
      readonly constructKind: TerrainConstructKind;
      readonly prioritySeal?: boolean;
    }
  | {
      readonly kind: "DesignateConstructBox";
      readonly x0: number;
      readonly y0: number;
      readonly z0: number;
      readonly x1: number;
      readonly y1: number;
      readonly z1: number;
      readonly constructKind: TerrainConstructKind;
      readonly prioritySeal?: boolean;
    }
  | {
      readonly kind: "CancelConstruct";
      readonly x: number;
      readonly y: number;
      readonly z: number;
    }
  | {
      readonly kind: "SpawnDebugEntity";
      readonly entityKind: DebugEntityKind;
      readonly x: number;
      readonly y: number;
      readonly z: number;
      readonly materialCode?: string;
      readonly count?: number;
      readonly laborMask?: number;
      readonly onlyAssignedLabors?: boolean;
      readonly quality?: number;
      readonly combatSkill?: number;
      readonly tacticsSkill?: number;
    }
  | {
      readonly kind: "CreateStockpile";
      readonly x0: number;
      readonly y0: number;
      readonly z0: number;
      readonly x1: number;
      readonly y1: number;
      readonly z1: number;
      readonly presetCode: StockpilePresetCode;
      readonly maxStacksPerTile?: number;
    }
  | {
      readonly kind: "ResizeStockpile";
      readonly stockpileId: StockpileId;
      readonly mode: "ADD" | "REMOVE";
      readonly x0: number;
      readonly y0: number;
      readonly z0: number;
      readonly x1: number;
      readonly y1: number;
      readonly z1: number;
    }
  | {
      readonly kind: "SetStockpileFilter";
      readonly stockpileId: StockpileId;
      readonly presetCode: StockpilePresetCode;
      readonly customItemCodes?: readonly string[];
    }
  | {
      readonly kind: "CopyStockpileSettings";
      readonly sourceId: StockpileId;
      readonly targetId: StockpileId;
    }
  | {
      readonly kind: "DeleteStockpile";
      readonly stockpileId: StockpileId;
    }
  | {
      readonly kind: "SetStockpileDesiredCount";
      readonly stockpileId: StockpileId;
      readonly desiredCount: number;
    }
  | {
      readonly kind: "CreateZone";
      readonly role: Exclude<ZoneRole, typeof ZoneRole.NONE>;
      readonly x0: number;
      readonly y0: number;
      readonly z0: number;
      readonly x1: number;
      readonly y1: number;
      readonly z1: number;
      readonly ownerUnitId?: UnitId;
      readonly initialRent?: number;
    }
  | {
      readonly kind: "ResizeZone";
      readonly zoneId: ZoneId;
      readonly mode: "ADD" | "REMOVE";
      readonly x0: number;
      readonly y0: number;
      readonly z0: number;
      readonly x1: number;
      readonly y1: number;
      readonly z1: number;
    }
  | {
      readonly kind: "FloodFillZone";
      readonly role: Exclude<ZoneRole, typeof ZoneRole.NONE>;
      readonly x: number;
      readonly y: number;
      readonly z: number;
      readonly maxTiles?: number;
      readonly ownerUnitId?: UnitId;
      readonly initialRent?: number;
    }
  | {
      readonly kind: "AssignZoneOwner";
      readonly zoneId: ZoneId;
      readonly ownerUnitId: UnitId;
    }
  | {
      readonly kind: "DeleteZone";
      readonly zoneId: ZoneId;
    }
  | {
      readonly kind: "PlaceBuilding";
      readonly workshopCode: string;
      readonly x: number;
      readonly y: number;
      readonly z: number;
      readonly width?: number;
      readonly height?: number;
      readonly requiresSmoothedFloor?: boolean;
      readonly direction?: number;
    }
  | {
      readonly kind: "CancelBuilding";
      readonly buildingId: BuildingId;
    }
  | {
      readonly kind: "ToggleBuildingSuspend";
      readonly buildingId: BuildingId;
      readonly suspended: boolean;
    }
  | {
      readonly kind: "QueueWorkshopReaction";
      readonly buildingId: BuildingId;
      readonly reactionCode: string;
      readonly repeat?: boolean;
    }
  | {
      readonly kind: "AddWorkOrder";
      readonly reactionCode: string;
      readonly batchSize: number;
      readonly conditions: readonly {
        readonly itemCode: string;
        readonly op: WorkOrderConditionOp;
        readonly threshold: number;
      }[];
    }
  | {
      readonly kind: "RemoveWorkOrder";
      readonly workOrderId: WorkOrderId;
    }
  | {
      readonly kind: "ToggleWorkOrder";
      readonly workOrderId: WorkOrderId;
      readonly enabled: boolean;
    }
  | {
      readonly kind: "SetUnitLabor";
      readonly updates: readonly {
        readonly unitId: UnitId;
        readonly laborMask: number;
        readonly onlyAssignedLabors?: boolean;
      }[];
    }
  | {
      readonly kind: "SpawnRaid";
      readonly count: number;
      readonly edge?: "NORTH" | "SOUTH" | "EAST" | "WEST";
      readonly z?: number;
      readonly objective?: SiegeObjectiveKind;
      readonly sapperCount?: number;
      readonly weaponTier?: "CRUDE" | "IRON" | "STEEL";
      readonly armorCoveragePct?: number;
      readonly supplyIntegrityPct?: number;
    }
  | {
      readonly kind: "LinkBuildings";
      readonly triggerId: BuildingId;
      readonly targetId: BuildingId;
    }
  | {
      readonly kind: "PullLever";
      readonly buildingId: BuildingId;
    }
  | {
      readonly kind: "ConfigurePressurePlate";
      readonly buildingId: BuildingId;
      readonly mode: PlateMode;
      readonly minWeight?: number;
      readonly minFluid?: number;
      readonly maxFluid?: number;
      readonly hostileOnly?: boolean;
    }
  | {
      readonly kind: "SetBuildingActive";
      readonly buildingId: BuildingId;
      readonly active: boolean;
    }
  | {
      readonly kind: "ConfigureFluidEndpoint";
      readonly x: number;
      readonly y: number;
      readonly z: number;
      readonly mode: "SOURCE" | "DRAIN" | "CLEAR";
      readonly liquidKind?: Exclude<LiquidKind, typeof LiquidKind.NONE>;
    }
  | {
      readonly kind: "SpawnLiquid";
      readonly x: number;
      readonly y: number;
      readonly z: number;
      readonly depth: number;
      readonly liquidKind: LiquidKind;
    }
  | {
      readonly kind: "SetSurfaceFreeze";
      readonly active: boolean;
    }
  | {
      readonly kind: "CreateSquad";
      readonly name: string;
    }
  | {
      readonly kind: "AssignSquadMember";
      readonly squadId: SquadId;
      readonly unitId: UnitId;
    }
  | {
      readonly kind: "SetSquadSchedule";
      readonly squadId: SquadId;
      readonly schedule: SquadSchedule;
      readonly stationX?: number;
      readonly stationY?: number;
      readonly stationZ?: number;
    }
  | {
      readonly kind: "SetSquadUniform";
      readonly squadId: SquadId;
      readonly slots: readonly {
        readonly itemCode: string;
        readonly materialCode?: string;
      }[];
    }
  | {
      readonly kind: "SetSquadDoctrine";
      readonly squadId: SquadId;
      readonly leash?: EngagementLeash;
      readonly leashRadius?: number;
      readonly formation?: FormationKind;
      readonly facingDx?: number;
      readonly facingDy?: number;
      readonly rotateFatigueThreshold?: number;
      readonly rotateWoundedRatioPct?: number;
      readonly reserveSquadId?: SquadId;
    }
  | {
      readonly kind: "AddRelation";
      readonly relationKind: RelationKind;
      readonly actorUnitId: UnitId;
      readonly target: RelationTarget;
      readonly leashTiles?: number;
      readonly alertSquadId?: SquadId;
      readonly alertAction?: AlertAction;
      readonly requireWarhornCrossZ?: boolean;
      readonly supplyItemCode?: string;
      readonly watchX?: number;
      readonly watchY?: number;
      readonly watchZ?: number;
    }
  | {
      readonly kind: "RemoveRelation";
      readonly relationId: RelationId;
    }
  | {
      readonly kind: "ExileUnit";
      readonly unitId: UnitId;
    }
  | {
      readonly kind: "SetEconomyPolicy";
      readonly enabled?: boolean;
      readonly autoActivate?: boolean;
      readonly autoActivateMinPop?: number;
      readonly basicWage?: number;
      readonly skilledWage?: number;
      readonly expertWage?: number;
      readonly salesTaxBps?: number;
      readonly rentTaxBps?: number;
      readonly nobleStipend?: number;
      readonly soldierStipend?: number;
    }
  | {
      readonly kind: "SetZoneRent";
      readonly zoneId: ZoneId;
      readonly rent: number;
    }
  | {
      readonly kind: "SetItemStockFlags";
      readonly itemId?: ItemId;
      readonly x0?: number;
      readonly y0?: number;
      readonly z0?: number;
      readonly x1?: number;
      readonly y1?: number;
      readonly z1?: number;
      readonly flags: number;
      readonly mode: "SET" | "ADD" | "REMOVE";
    }
  | {
      readonly kind: "AssignNobleRole";
      readonly unitId: UnitId;
      readonly nobleRole: UnitNobleRole;
    }
  | {
      readonly kind: "TriggerStrangeMood";
      readonly unitId: UnitId;
      readonly materialTags?: readonly string[];
    }
  | {
      readonly kind: "SpawnCaravanArrival";
      readonly caravanId: number;
      readonly factionId: number;
      readonly originNodeId: NodeId;
      readonly ironBars: number;
      readonly grainPlants: number;
      readonly timberLogs: number;
      readonly craftGoods: number;
      readonly luxuryGoods: number;
      readonly weapons: number;
      readonly coinBudget: number;
      readonly isVassalWagon?: boolean;
      readonly isPilgrim?: boolean;
      readonly treatyModifierBps?: number;
    }
  | {
      readonly kind: "MaterializeSiege";
      readonly armyId: number;
      readonly factionId: number;
      readonly originNodeId: NodeId;
      readonly generalVipId: number;
      readonly generalName: string;
      readonly generalMartialSkill: number;
      readonly generalWeaponMaterial: "COPPER" | "IRON" | "STEEL";
      readonly generalWeaponQuality: number;
      readonly generalArmorQuality: number;
      readonly troopCount: number;
      readonly weaponTier: "CRUDE" | "IRON" | "STEEL";
      readonly armorCoveragePct: number;
      readonly supplyIntegrityPct: number;
    }
  | {
      readonly kind: "ArriveMigrants";
      readonly count: number;
      readonly originNodeId: NodeId;
    }
  | {
      readonly kind: "ArriveTavernVisitor";
      readonly vipId: number;
      readonly visitorName: string;
      readonly originNodeId: NodeId;
      readonly covertRole?: CovertRole;
    }
  | {
      readonly kind: "DispatchFortExpedition";
      readonly mission:
        | "SCOUT"
        | "INTERDICT_SUPPLY"
        | "CUT_BRIDGE"
        | "FOUND_OUTPOST"
        | "BUILD_ROAD"
        | "BUILD_CANAL"
        | "BUILD_BEACON";
      readonly targetNodeId: NodeId;
      readonly targetEdgeId?: number;
      readonly squadSize: number;
      readonly blocksInvested?: number;
      readonly outpostKind?: "LOGGING" | "GRANGE" | "SALTWORKS" | "WATCHTOWER";
    }
  | {
      readonly kind: "ReceiveExpeditionReturn";
      readonly expeditionId: number;
      readonly targetNodeId: NodeId;
      readonly ironOre: number;
      readonly timberLogs: number;
      readonly grainPlants: number;
      readonly roughGems: number;
      readonly craftGoods: number;
    }
  | {
      readonly kind: "SetCautiousExcavation";
      readonly enabled: boolean;
    }
  | {
      readonly kind: "SetStockpileFlags";
      readonly stockpileId: StockpileId;
      readonly flags: number;
      readonly mode?: "SET" | "ADD" | "REMOVE";
    }
  | {
      readonly kind: "SetTradePolicy";
      readonly itemClass: string;
      readonly autoExportAbove: number;
      readonly autoImportBelow: number;
      readonly maxImportPrice?: number;
      readonly autoApprove?: boolean;
    }
  | {
      readonly kind: "ExecuteTradeManifest";
      readonly caravanId: number;
      readonly exportItemIds: readonly ItemId[];
      readonly importOffers: readonly {
        readonly itemCode: string;
        readonly count: number;
        readonly unitPrice?: number;
      }[];
      readonly settleMode?: TradeSettleMode;
    }
  | {
      readonly kind: "PostImportOrder";
      readonly itemCode: string;
      readonly count: number;
      readonly maxUnitPrice: number;
      readonly bonusBps?: number;
    }
  | {
      readonly kind: "IssueFine";
      readonly unitId: UnitId;
      readonly amount: number;
      readonly reason?: string;
      readonly penalHauls?: number;
    }
  | {
      readonly kind: "CreateMinecartRoute";
      readonly loadingBayId: BuildingId;
      readonly unloadingBayId: BuildingId;
      readonly trackTiles: readonly {
        readonly x: number;
        readonly y: number;
        readonly z: number;
      }[];
      readonly itemTypeCode: string;
      readonly powered?: boolean;
      readonly cartItemId?: ItemId;
    }
  | {
      readonly kind: "RemoveMinecartRoute";
      readonly routeId: number;
    };

export type SimEvent =
  | {
      readonly kind: "TileMined";
      readonly tick: number;
      readonly tileIndex: TileIndex;
      readonly x: number;
      readonly y: number;
      readonly z: number;
      readonly designation: DesignationFlag;
      readonly droppedItemId: ItemId;
    }
  | {
      readonly kind: "TileSmoothed";
      readonly tick: number;
      readonly tileIndex: TileIndex;
      readonly x: number;
      readonly y: number;
      readonly z: number;
    }
  | {
      readonly kind: "TerrainConstructed";
      readonly tick: number;
      readonly tileIndex: TileIndex;
      readonly x: number;
      readonly y: number;
      readonly z: number;
      readonly constructKind: TerrainConstructKind;
      readonly materialId: MaterialId;
      readonly prioritySeal: boolean;
    }
  | {
      readonly kind: "JobCompleted";
      readonly tick: number;
      readonly jobId: JobId;
      readonly unitId: UnitId;
      readonly targetTile: TileIndex;
    }
  | {
      readonly kind: "JobCancelled";
      readonly tick: number;
      readonly jobId: JobId;
      readonly unitId: UnitId;
      readonly targetTile: TileIndex;
      readonly reason: "DESIGNATION_CANCELLED" | "NO_PATH" | "INVALID_TARGET";
    }
  | {
      readonly kind: "BuildingPlanStatusChanged";
      readonly tick: number;
      readonly buildingId: BuildingId;
      readonly status: BuildingStatus;
    }
  | {
      readonly kind: "BuildingCompleted";
      readonly tick: number;
      readonly buildingId: BuildingId;
      readonly workshopTypeId: WorkshopTypeId;
    }
  | {
      readonly kind: "ReactionCompleted";
      readonly tick: number;
      readonly buildingId: BuildingId;
      readonly reactionId: ReactionId;
    }
  | {
      readonly kind: "UnitDied";
      readonly tick: number;
      readonly unitId: UnitId;
      readonly faction: UnitFaction;
    }
  | {
      readonly kind: "ObsidianCast";
      readonly tick: number;
      readonly tileIndex: TileIndex;
      readonly x: number;
      readonly y: number;
      readonly z: number;
    }
  | {
      readonly kind: "LeverPulled";
      readonly tick: number;
      readonly buildingId: BuildingId;
      readonly activeState: number;
    }
  | {
      readonly kind: "MechanismToggled";
      readonly tick: number;
      readonly buildingId: BuildingId;
      readonly activeState: number;
    }
  | {
      readonly kind: "TrapTriggered";
      readonly tick: number;
      readonly buildingId: BuildingId;
      readonly victimUnitId: UnitId;
      readonly trapKind: "WEAPON" | "CAGE";
    }
  | {
      readonly kind: "CombatStrike";
      readonly tick: number;
      readonly attackerId: UnitId;
      readonly defenderId: UnitId;
      readonly zone: HitZone;
      readonly damage: number;
      readonly woundsApplied: number;
      readonly blocked: boolean;
    }
  | {
      readonly kind: "PatientAdmitted";
      readonly tick: number;
      readonly unitId: UnitId;
      readonly bedBuildingId: BuildingId;
    }
  | {
      readonly kind: "PatientRecovered";
      readonly tick: number;
      readonly unitId: UnitId;
      readonly bedBuildingId: BuildingId;
    }
  | {
      readonly kind: "EconomyActivated";
      readonly tick: number;
      readonly citizenCount: number;
      readonly treasury: number;
    }
  | {
      readonly kind: "EconomyWeeklyCleared";
      readonly tick: number;
      readonly rentCollected: number;
      readonly stipendsPaid: number;
      readonly occupiedBedrooms: number;
      readonly vacantBedrooms: number;
      readonly treasury: number;
    }
  | {
      readonly kind: "ArtifactCreated";
      readonly tick: number;
      readonly artifactId: number;
      readonly itemId: ItemId;
      readonly creatorUnitId: UnitId;
      readonly name: string;
      readonly renownValue: number;
      readonly totalRenown: number;
    }
  | {
      readonly kind: "FortCaravanSettled";
      readonly tick: number;
      readonly caravanId: number;
      readonly factionId: number;
      readonly originNodeId: NodeId;
      readonly exportedCrafts: number;
      readonly exportedWeapons: number;
      readonly exportedTimber: number;
      readonly exportedIron: number;
      readonly exportedLuxury: number;
      readonly exportedValue: number;
      readonly importedValue: number;
    }
  | {
      readonly kind: "SiegeMaterialized";
      readonly tick: number;
      readonly armyId: number;
      readonly factionId: number;
      readonly originNodeId: NodeId;
      readonly generalUnitId: UnitId;
      readonly generalVipId: number;
      readonly troopCount: number;
      readonly weaponTier: "CRUDE" | "IRON" | "STEEL";
    }
  | {
      readonly kind: "MigrantsArrived";
      readonly tick: number;
      readonly count: number;
      readonly originNodeId: NodeId;
    }
  | {
      readonly kind: "VisitorArrived";
      readonly tick: number;
      readonly vipId: number;
      readonly visitorName: string;
      readonly originNodeId: NodeId;
    }
  | {
      readonly kind: "FortExpeditionLaunched";
      readonly tick: number;
      readonly mission:
        | "SCOUT"
        | "INTERDICT_SUPPLY"
        | "CUT_BRIDGE"
        | "FOUND_OUTPOST"
        | "BUILD_ROAD"
        | "BUILD_CANAL"
        | "BUILD_BEACON";
      readonly targetNodeId: NodeId;
      readonly targetEdgeId?: number;
      readonly squadSize: number;
      readonly blocksInvested: number;
      readonly outpostKind?: "LOGGING" | "GRANGE" | "SALTWORKS" | "WATCHTOWER";
    }
  | {
      readonly kind: "ExpeditionLootReceived";
      readonly tick: number;
      readonly expeditionId: number;
      readonly targetNodeId: NodeId;
    }
  | {
      readonly kind: "WoundedExtracted";
      readonly tick: number;
      readonly rescuerUnitId: UnitId;
      readonly woundedUnitId: UnitId;
      readonly safeTile: TileIndex;
    }
  | {
      readonly kind: "SquadAlerted";
      readonly tick: number;
      readonly relationId: RelationId;
      readonly actorUnitId: UnitId;
      readonly squadId: SquadId;
      readonly alertAction: AlertAction;
      readonly threatTile: TileIndex;
    }
  | {
      readonly kind: "SquadRotated";
      readonly tick: number;
      readonly outgoingSquadId: SquadId;
      readonly incomingSquadId: SquadId;
    }
  | {
      readonly kind: "SiegePhaseChanged";
      readonly tick: number;
      readonly siegeId: number;
      readonly phase: SiegePhase;
      readonly morale: number;
    }
  | {
      readonly kind: "SapperBreached";
      readonly tick: number;
      readonly siegeId: number;
      readonly sapperUnitId: UnitId;
      readonly tileIndex: TileIndex;
      readonly x: number;
      readonly y: number;
      readonly z: number;
      readonly tool: "DIG" | "RAM";
    }
  | {
      readonly kind: "CavernBreached";
      readonly tick: number;
      readonly tile: TileIndex;
      readonly layer: StratumLayer;
      readonly exposedTiles: number;
      readonly hostilesSpotted: number;
    }
  | {
      readonly kind: "BreachSealed";
      readonly tick: number;
      readonly breachId: number;
      readonly tile: TileIndex;
      readonly layer: StratumLayer;
    }
  | {
      readonly kind: "SeasonalFestival";
      readonly tick: number;
      readonly season: CalendarSeason;
      readonly year: number;
      readonly participants: number;
    }
  | {
      readonly kind: "SpringSnowmelt";
      readonly tick: number;
      readonly year: number;
      readonly boostedTiles: number;
    }
  | {
      readonly kind: "AutumnTradeSettlement";
      readonly tick: number;
      readonly year: number;
      readonly exportedItems: number;
      readonly treasuryDelta: number;
      readonly treasury: number;
    }
  | {
      readonly kind: "QuarterlyAudit";
      readonly tick: number;
      readonly year: number;
      readonly season: CalendarSeason;
      readonly treasury: number;
      readonly rentCollected: number;
      readonly salesTaxCollected: number;
      readonly vaultCoins: number;
      readonly occupiedBedrooms: number;
      readonly vacantBedrooms: number;
    }
  | {
      readonly kind: "WeatherChanged";
      readonly tick: number;
      readonly weather: WeatherKind;
      readonly season: CalendarSeason;
    }
  | {
      readonly kind: "GasExplosion";
      readonly tick: number;
      readonly tileIndex: TileIndex;
      readonly x: number;
      readonly y: number;
      readonly z: number;
      readonly affectedUnits: number;
    }
  | {
      readonly kind: "FireSmothered";
      readonly tick: number;
      readonly tileIndex: TileIndex;
      readonly x: number;
      readonly y: number;
      readonly z: number;
    }
  | {
      readonly kind: "RoofStressWarning";
      readonly tick: number;
      readonly tileIndex: TileIndex;
      readonly x: number;
      readonly y: number;
      readonly z: number;
      readonly ticksRemaining: number;
    }
  | {
      readonly kind: "RoofCollapsed";
      readonly tick: number;
      readonly tileIndex: TileIndex;
      readonly x: number;
      readonly y: number;
      readonly z: number;
      readonly injuredUnits: number;
    }
  | {
      readonly kind: "AcousticAlert";
      readonly tick: number;
      readonly originTile: TileIndex;
      readonly x: number;
      readonly y: number;
      readonly z: number;
      readonly radius: number;
      readonly sourceKind: "MINING" | "BLAST" | "PUMP";
      readonly wokenUnitIds: readonly UnitId[];
    }
  | {
      readonly kind: "BarrierSeeping";
      readonly tick: number;
      readonly tileIndex: TileIndex;
      readonly x: number;
      readonly y: number;
      readonly z: number;
      readonly headPressure: number;
      readonly ticksRemaining: number;
    }
  | {
      readonly kind: "BarrierRuptured";
      readonly tick: number;
      readonly tileIndex: TileIndex;
      readonly x: number;
      readonly y: number;
      readonly z: number;
      readonly liquidKind: LiquidKind;
    }
  | {
      readonly kind: "SporesReleased";
      readonly tick: number;
      readonly tileIndex: TileIndex;
      readonly x: number;
      readonly y: number;
      readonly z: number;
      readonly layer: StratumLayer;
    }
  | {
      readonly kind: "PoolFouled";
      readonly tick: number;
      readonly tileIndex: TileIndex;
      readonly x: number;
      readonly y: number;
      readonly z: number;
      readonly tileCount: number;
    }
  | {
      readonly kind: "PoolPurified";
      readonly tick: number;
      readonly tileIndex: TileIndex;
      readonly x: number;
      readonly y: number;
      readonly z: number;
      readonly method: "BOILED" | "BREWED" | "PUMPED";
    }
  | {
      readonly kind: "TradeManifestExecuted";
      readonly tick: number;
      readonly caravanId: number;
      readonly exportedCount: number;
      readonly importedCount: number;
      readonly exportValue: number;
      readonly importValue: number;
      readonly netDelta: number;
      readonly settleMode: TradeSettleMode;
    }
  | {
      readonly kind: "ImportOrderPosted";
      readonly tick: number;
      readonly orderId: number;
      readonly itemCode: string;
      readonly count: number;
      readonly maxUnitPrice: number;
      readonly bonusBps: number;
    }
  | {
      readonly kind: "CitizenCaravanPurchase";
      readonly tick: number;
      readonly unitId: UnitId;
      readonly caravanId: number;
      readonly itemCode: string;
      readonly basePrice: number;
      readonly salesTax: number;
    }
  | {
      readonly kind: "TenetViolated";
      readonly tick: number;
      readonly aspect: AspectKind;
      readonly reason: string;
      readonly affectedUnitId: UnitId;
    }
  | {
      readonly kind: "FuneralOfficiated";
      readonly tick: number;
      readonly priestUnitId: UnitId;
      readonly deceasedUnitId: UnitId;
      readonly citizensRelieved: number;
    }
  | {
      readonly kind: "CitizenCounseled";
      readonly tick: number;
      readonly priestUnitId: UnitId;
      readonly targetUnitId: UnitId;
      readonly stressAfter: number;
    }
  | {
      readonly kind: "SquadBlessed";
      readonly tick: number;
      readonly priestUnitId: UnitId;
      readonly squadId: SquadId;
      readonly blessedCount: number;
      readonly untilTick: number;
    }
  | {
      readonly kind: "TitheCollected";
      readonly tick: number;
      readonly unitId: UnitId;
      readonly amount: number;
      readonly templeTreasury: number;
    }
  | {
      readonly kind: "ReliquaryRenown";
      readonly tick: number;
      readonly reliquaryCount: number;
      readonly artifactCount: number;
    }
  | {
      readonly kind: "ReligiousCrisis";
      readonly tick: number;
      readonly crisisKind: "DESECRATION" | "HELL_CULT";
      readonly severity: number;
    }
  | {
      readonly kind: "FineIssued";
      readonly tick: number;
      readonly unitId: UnitId;
      readonly amount: number;
      readonly paidImmediately: number;
      readonly garnishedRemaining: number;
      readonly penalHaulsAssigned: number;
      readonly reason: string;
    }
  | {
      readonly kind: "InfiltratorExposed";
      readonly tick: number;
      readonly unitId: UnitId;
      readonly detectorUnitId: UnitId;
      readonly role: Exclude<CovertRole, "NONE">;
      readonly originNodeId: NodeId;
    }
  | {
      readonly kind: "EspionageOccurred";
      readonly tick: number;
      readonly unitId: UnitId;
      readonly originNodeId: NodeId;
      readonly intelKind: string;
    }
  | {
      readonly kind: "SabotageOccurred";
      readonly tick: number;
      readonly unitId: UnitId;
      readonly buildingId: BuildingId;
      readonly originNodeId: NodeId;
    }
  | {
      readonly kind: "MinecartRouteCreated";
      readonly tick: number;
      readonly routeId: number;
      readonly loadingBayId: BuildingId;
      readonly unloadingBayId: BuildingId;
      readonly itemTypeCode: string;
      readonly trackLength: number;
      readonly powered: boolean;
    }
  | {
      readonly kind: "MinecartCargoDelivered";
      readonly tick: number;
      readonly routeId: number;
      readonly loadingBayId: BuildingId;
      readonly unloadingBayId: BuildingId;
      readonly itemTypeCode: string;
      readonly count: number;
      readonly x: number;
      readonly y: number;
      readonly z: number;
    }
  | {
      readonly kind: "MinecartRouteRemoved";
      readonly tick: number;
      readonly routeId: number;
      readonly loadingBayId: BuildingId;
      readonly unloadingBayId: BuildingId;
    };

export function createWorld(options: {
  readonly width: number;
  readonly height: number;
  readonly depth: number;
  readonly seed: number | bigint;
  readonly raws: RawRegistry;
  readonly fillShape?: TileShape;
  readonly fillMaterialCode?: string;
}): WorldState {
  const { width, height, depth, seed, raws } = options;
  const grid = createVoxelGrid(width, height, depth);
  const regions = createRegionIndex(grid.tileCount);
  const fillShape = options.fillShape ?? TileShape.SOLID_WALL;
  const fillMat =
    options.fillMaterialCode !== undefined
      ? requireMaterialId(raws, options.fillMaterialCode)
      : requireMaterialId(raws, "GRANITE");

  for (let z = 0; z < depth; z++) {
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        setTileGeometry(
          grid,
          x,
          y,
          z,
          fillShape,
          fillShape === TileShape.OPEN_SPACE ? MAT_AIR : fillMat,
          true,
        );
      }
    }
  }
  for (const chunk of grid.chunks) {
    chunk.tileMeta.fill(TileMetaFlag.REVEALED);
  }
  rebuildAllRegions(grid, regions);

  const initialUnitCap = 64;
  const initialItemCap = 256;
  const initialJobCap = 256;
  const prng = createPrng(seed);
  const unitColumns = allocateColumnsFromSpecs(UNIT_COLUMN_SPECS, initialUnitCap);
  const religionSeed = (typeof seed === "bigint" ? seed : BigInt(seed)) ^ 0x517cc1b727220a95n;
  const religion = createReligionState(createPrng(religionSeed));

  return {
    schemaVersion: SIM_SCHEMA_VERSION,
    tick: 0,
    embarkCenter: {
      x: Math.floor(grid.width / 2),
      y: Math.floor(grid.height / 2),
      z: 0,
    },
    announcements: [],
    nextAnnouncementId: 1,
    raws,
    prng,
    grid,
    regions,
    units: {
      capacity: initialUnitCap,
      nextId: 1,
      columns: unitColumns,
      walletByUnit: unitColumns.wallet,
      paths: new Map<UnitId, TileIndex[]>(),
    },
    items: {
      capacity: initialItemCap,
      nextId: 1,
      columns: allocateColumnsFromSpecs(ITEM_COLUMN_SPECS, initialItemCap),
    },
    jobs: {
      capacity: initialJobCap,
      nextId: 1,
      columns: allocateColumnsFromSpecs(JOB_COLUMN_SPECS, initialJobCap),
      extraInputs: new Map<JobId, ItemId[]>(),
    },
    placement: createPlacementTable(initialItemCap),
    reservations: createReservationTable(),
    stockpiles: createStockpileStore(),
    zones: createZoneStore(),
    buildings: createBuildingStore(),
    workOrders: createWorkOrderStore(),
    links: createLinkTable(),
    squads: createSquadStore(),
    relations: createRelationTable(),
    tactical: createTacticalState(),
    economy: createEconomyState(),
    thoughts: createThoughtStore(initialUnitCap),
    moods: createMoodAndArtifactStore(),
    social: createSocialStore(initialUnitCap),
    hazards: createHazardState(),
    trade: createTradeState(),
    religion,
    justice: createJusticeState(),
    minecarts: createMinecartState(),
    fortressRenown: 0,
    festivalTicksRemaining: 0,
    weather: "CLEAR",
    activeFluidChunks: new Set<number>(),
    activeTempTiles: new Set<TileIndex>(),
    activeAquiferTiles: new Set<TileIndex>(),
    fluidEndpoints: new Map<TileIndex, FluidEndpoint>(),
    surfaceFreezeActive: false,
    designatedTiles: new Set<TileIndex>(),
    constructions: new Map<TileIndex, ConstructionPlan>(),
    surfacePlants: new Map<TileIndex, SurfacePlantEntry>(),
    stagingTiles: new Map<TileIndex, ConstructionStagingTile>(),
    pathScratch: createPathScratch(grid.tileCount),
    tickDiagnostics: {
      hellAiTicks: 0,
      hellFluidTicks: 0,
      hellTempTicks: 0,
      hazardChunksTicked: 0,
      gasTilesUpdated: 0,
      acousticPulsesEmitted: 0,
      roofStressChecks: 0,
      seepingBarriersTicked: 0,
      thermalConductionUpdates: 0,
    },
    pickItemTypeId: requireItemTypeId(raws, "PICK"),
    axeItemTypeId: requireItemTypeId(raws, "AXE"),
    logItemTypeId: requireItemTypeId(raws, "LOG"),
    blockItemTypeId: requireItemTypeId(raws, "BLOCK"),
    boulderItemTypeId: requireItemTypeId(raws, "BOULDER"),
    wheelbarrowItemTypeId: requireItemTypeId(raws, "WHEELBARROW"),
    handcartItemTypeId: requireItemTypeId(raws, "HANDCART"),
    chuteInletWorkshopTypeId: requireWorkshopTypeId(raws, "CHUTE_INLET"),
    chuteHopperWorkshopTypeId: requireWorkshopTypeId(raws, "CHUTE_HOPPER"),
    winchHoistWorkshopTypeId: requireWorkshopTypeId(raws, "WINCH_HOIST"),
    oakWoodMaterialId: requireMaterialId(raws, "OAK_WOOD"),
    plumpHelmetMaterialId: requireMaterialId(raws, "PLUMP_HELMET"),
    embarkWagonWorkshopTypeId: requireWorkshopTypeId(raws, "EMBARK_WAGON"),
    dwarfCreatureTypeId: requireCreatureTypeId(raws, "DWARF"),
    raiderCreatureTypeId: requireCreatureTypeId(raws, "GOBLIN_RAIDER"),
    drinkItemTypeId: requireItemTypeId(raws, "DRINK"),
    mealItemTypeId: requireItemTypeId(raws, "MEAL"),
    plantItemTypeId: requireItemTypeId(raws, "PLANT"),
    seedItemTypeId: requireItemTypeId(raws, "SEED"),
    obsidianMaterialId: requireMaterialId(raws, "OBSIDIAN"),
    floorHatchWorkshopTypeId: requireWorkshopTypeId(raws, "FLOOR_HATCH"),
    screwPumpWorkshopTypeId: requireWorkshopTypeId(raws, "SCREW_PUMP"),
    leverWorkshopTypeId: requireWorkshopTypeId(raws, "LEVER"),
    plateWorkshopTypeId: requireWorkshopTypeId(raws, "PRESSURE_PLATE"),
    weaponTrapWorkshopTypeId: requireWorkshopTypeId(raws, "WEAPON_TRAP"),
    cageTrapWorkshopTypeId: requireWorkshopTypeId(raws, "CAGE_TRAP"),
    threadItemTypeId: requireItemTypeId(raws, "THREAD"),
    clothItemTypeId: requireItemTypeId(raws, "CLOTH"),
    splintItemTypeId: requireItemTypeId(raws, "SPLINT"),
    soapBarItemTypeId: requireItemTypeId(raws, "SOAP_BAR"),
    coinItemTypeId: requireItemTypeId(raws, "COIN"),
    roastItemTypeId: requireItemTypeId(raws, "ROAST"),
    fineTunicItemTypeId: requireItemTypeId(raws, "FINE_TUNIC"),
    craftGoodItemTypeId: requireItemTypeId(raws, "CRAFT_GOOD"),
    cutGemItemTypeId: requireItemTypeId(raws, "CUT_GEM"),
    glassGoodsItemTypeId: requireItemTypeId(raws, "GLASS_GOODS"),
    artifactItemTypeId: requireItemTypeId(raws, "ARTIFACT"),
    woolFleeceItemTypeId: requireItemTypeId(raws, "WOOL_FLEECE"),
    milkBucketItemTypeId: requireItemTypeId(raws, "MILK_BUCKET"),
    eggItemTypeId: requireItemTypeId(raws, "EGG"),
    woolMaterialId: requireMaterialId(raws, "WOOL"),
    milkMaterialId: requireMaterialId(raws, "MILK"),
    eggMaterialId: requireMaterialId(raws, "EGG_MAT"),
    silverMaterialId: requireMaterialId(raws, "SILVER"),
    goldMaterialId: requireMaterialId(raws, "GOLD"),
    timberPropWorkshopTypeId: raws.workshopTypeIdByCode["TIMBER_PROP"] ?? NO_WORKSHOP_TYPE,
    masonryPillarWorkshopTypeId: raws.workshopTypeIdByCode["MASONRY_PILLAR"] ?? NO_WORKSHOP_TYPE,
    loadingBayWorkshopTypeId: raws.workshopTypeIdByCode["LOADING_BAY"] ?? NO_WORKSHOP_TYPE,
    unloadingBayWorkshopTypeId: raws.workshopTypeIdByCode["UNLOADING_BAY"] ?? NO_WORKSHOP_TYPE,
    minecartItemTypeId: raws.itemTypeIdByCode["MINECART"] ?? NO_ITEM_TYPE,
  };
}

function ensureUnitCapacity(world: WorldState, minCap: number): void {
  if (minCap <= world.units.capacity) return;
  let nextCap = world.units.capacity;
  while (nextCap < minCap) nextCap *= 2;
  world.units.columns = growColumnsFromSpecs(UNIT_COLUMN_SPECS, world.units.columns, nextCap);
  world.units.walletByUnit = world.units.columns.wallet;
  world.units.capacity = nextCap;
  ensureThoughtCapacity(world.thoughts, nextCap);
  ensureSocialCapacity(world.social, nextCap);
}

function ensureItemCapacity(world: WorldState, minCap: number): void {
  if (minCap <= world.items.capacity) return;
  let nextCap = world.items.capacity;
  while (nextCap < minCap) nextCap *= 2;
  world.items.columns = growColumnsFromSpecs(ITEM_COLUMN_SPECS, world.items.columns, nextCap);
  world.items.capacity = nextCap;
  ensurePlacementCapacity(world.placement, nextCap);
}

function ensureJobCapacity(world: WorldState, minCap: number): void {
  if (minCap <= world.jobs.capacity) return;
  let nextCap = world.jobs.capacity;
  while (nextCap < minCap) nextCap *= 2;
  world.jobs.columns = growColumnsFromSpecs(JOB_COLUMN_SPECS, world.jobs.columns, nextCap);
  world.jobs.capacity = nextCap;
}

function makeRegionChangeListener(world: WorldState) {
  return (tileIdx: TileIndex, oldRegion: RegionId, newRegion: RegionId): void => {
    const items = getItemsOnTile(world.placement, tileIdx);
    for (const itemId of items) {
      if (getU8(world.items.columns.alive, itemId) === 0) continue;
      const itemTypeId = asItemTypeId(getU16(world.items.columns.itemTypeId, itemId));
      const count = getU32(world.items.columns.count, itemId);
      const fullyReserved = isItemFullyReserved(world.reservations, itemId, count);
      moveIndexEntryOnRegionChange(
        world.placement,
        itemId,
        itemTypeId,
        oldRegion,
        newRegion,
        fullyReserved,
      );
    }
  };
}

export function applyTileGeometryAndUpdateRegions(
  world: WorldState,
  changes: ReadonlyArray<{
    readonly x: number;
    readonly y: number;
    readonly z: number;
    readonly shape: TileShape;
    readonly materialId: MaterialId;
    readonly naturalFlag?: boolean;
  }>,
): TileIndex[] {
  const changedTiles: TileIndex[] = [];
  for (const ch of changes) {
    setTileGeometry(world.grid, ch.x, ch.y, ch.z, ch.shape, ch.materialId, ch.naturalFlag);
    const ti = coordsToIndex(world.grid, ch.x, ch.y, ch.z);
    if (!isTileWalkableAt(world.grid, ti)) {
      world.surfacePlants.delete(ti);
    }
    changedTiles.push(ti);
  }
  updateRegionsForChangedTiles(
    world.grid,
    world.regions,
    changedTiles,
    makeRegionChangeListener(world),
  );
  return changedTiles;
}

export function spawnUnit(
  world: WorldState,
  creatureTypeId: CreatureTypeId,
  x: number,
  y: number,
  z: number,
  laborMaskOverride?: number,
  options?: {
    readonly faction?: UnitFaction;
    readonly onlyAssignedLabors?: boolean;
    readonly hp?: number;
  },
): UnitId {
  const def = getCreatureTypeDef(world.raws, creatureTypeId);
  const tileIdx = coordsToIndex(world.grid, x, y, z);
  const id = asUnitId(world.units.nextId++);
  ensureUnitCapacity(world, id + 1);
  const isHostile = def.tags.includes("HOSTILE");
  const isLivestock = def.tags.includes("LIVESTOCK");
  const isWildlife = def.tags.includes("WILDLIFE");
  const faction =
    options?.faction ??
    (isHostile
      ? UnitFaction.HOSTILE
      : isLivestock
        ? UnitFaction.LIVESTOCK
        : isWildlife
          ? UnitFaction.WILDLIFE
          : UnitFaction.CITIZEN);
  const maxHp = options?.hp ?? (isHostile ? 40 : isLivestock || isWildlife ? 30 : 100);
  const c = world.units.columns;
  c.alive[id] = 1;
  c.creatureTypeId[id] = creatureTypeId;
  c.tileIndex[id] = tileIdx;
  c.status[id] = UnitStatus.IDLE;
  c.laborMask[id] = laborMaskOverride ?? def.defaultLaborMask;
  c.activeJobId[id] = NO_JOB;
  c.moveCooldown[id] = 0;
  c.moveTicks[id] = def.moveTicks;
  c.onlyAssignedLabors[id] = options?.onlyAssignedLabors ? 1 : 0;
  c.faction[id] = faction;
  c.hp[id] = maxHp;
  c.maxHp[id] = maxHp;
  c.attackCooldown[id] = 0;
  c.thirst[id] = 0;
  c.hunger[id] = 0;
  c.fatigue[id] = 0;
  c.skillMining[id] = 0;
  c.skillHauling[id] = 0;
  c.skillCarpentry[id] = 0;
  c.skillMasonry[id] = 0;
  c.skillBrewing[id] = 0;
  c.skillFarming[id] = 0;
  c.skillCooking[id] = 0;
  c.skillConstruction[id] = 0;
  c.skillCombat[id] = 0;
  c.skillMechanics[id] = 0;
  c.skillMedical[id] = 0;
  c.skillMetalcraft[id] = 0;
  c.woundFlags[id] = WoundFlag.NONE;
  c.zoneWoundsHead[id] = WoundFlag.NONE;
  c.zoneWoundsTorso[id] = WoundFlag.NONE;
  c.zoneWoundsArms[id] = WoundFlag.NONE;
  c.zoneWoundsLegs[id] = WoundFlag.NONE;
  c.bleedTimer[id] = 0;
  c.medicalState[id] = MedicalState.NONE;
  c.recoveryTicks[id] = 0;
  c.hospitalBedId[id] = NO_BUILDING;
  c.squadId[id] = NO_SQUAD;
  c.wallet[id] = 0;
  c.moodScore[id] = 0;
  c.stress[id] = faction === UnitFaction.CITIZEN ? 100 : 0;
  c.moodState[id] = MoodState.NONE;
  c.hadMood[id] = 0;
  c.nobleRole[id] = 0;
  c.socialNeed[id] = 0;
  c.worshipNeed[id] = 0;
  c.shopCooldown[id] = 0;
  c.ownedLuxuries[id] = 0;
  c.pastureTimer[id] = 0;
  c.skillTactics[id] = 0;
  c.skillWoodcutting[id] = 0;
  const prngW0 = (world.prng.words[0] ?? 0) >>> 0;
  const prngW1 = (world.prng.words[1] ?? 0) >>> 0;
  let ns = (prngW0 ^ Math.imul(prngW1, 0x9e3779b1) ^ Math.imul(id, 0x85ebca6b)) >>> 0;
  ns = Math.imul(ns ^ (ns >>> 16), 0x85ebca6b) >>> 0;
  ns = Math.imul(ns ^ (ns >>> 13), 0xc2b2ae35) >>> 0;
  c.nameSeed[id] = (ns ^ (ns >>> 16)) >>> 0;
  return id;
}

function findLowestSupportingFloor(
  world: WorldState,
  x: number,
  y: number,
  startZ: number,
): TileIndex {
  let z = startZ;
  while (z > 0) {
    const idx = coordsToIndex(world.grid, x, y, z);
    if (getTileShapeAt(world.grid, idx) !== TileShape.OPEN_SPACE) break;
    if ((getTileFlagsAt(world.grid, idx) & TileFlag.BRIDGE_FLOOR) !== 0) break;
    z--;
  }
  return coordsToIndex(world.grid, x, y, z);
}

/**
 * Spawns or merges a fungible stack item onto a tile. Returns the resulting ItemId.
 */
export function spawnOrMergeItemOnTile(
  world: WorldState,
  itemTypeId: ItemTypeId,
  materialId: MaterialId,
  count: number,
  x: number,
  y: number,
  z: number,
  quality: number = ItemQuality.STANDARD,
  stockFlags = 0,
): ItemId {
  if (!Number.isInteger(count) || count <= 0) {
    throw new RangeError(`Item stack count must be a positive integer, got ${count}`);
  }
  const typeDef = getItemTypeDef(world.raws, itemTypeId);
  const tileIdx = findLowestSupportingFloor(world, x, y, z);
  const tileRegion = getTileRegion(world.regions, tileIdx);
  const cleanFlags = stockFlags & 0x07;

  if (typeDef.stackable) {
    const existingItems = getItemsOnTile(world.placement, tileIdx);
    for (const existingId of existingItems) {
      if (getU8(world.items.columns.alive, existingId) === 0) continue;
      if (asItemTypeId(getU16(world.items.columns.itemTypeId, existingId)) !== itemTypeId) continue;
      if (asMaterialId(getU16(world.items.columns.materialId, existingId)) !== materialId) continue;
      if (getU8(world.items.columns.stockFlags, existingId) !== cleanFlags) continue;
      if (getU16(world.items.columns.artifactId, existingId) !== 0) continue;
      if (isResourceReserved(world.reservations, ResourceKind.ITEM, existingId)) continue;
      const curCount = getU32(world.items.columns.count, existingId);
      if (curCount + count <= typeDef.maxStack) {
        world.items.columns.count[existingId] = curCount + count;
        syncItemFreeIndex(world, existingId);
        return existingId;
      }
    }
  }

  const itemId = asItemId(world.items.nextId++);
  ensureItemCapacity(world, itemId + 1);
  const c = world.items.columns;
  c.alive[itemId] = 1;
  c.itemTypeId[itemId] = itemTypeId;
  c.materialId[itemId] = materialId;
  c.count[itemId] = Math.min(count, typeDef.maxStack);
  c.quality[itemId] = typeDef.stackable ? 0 : Math.max(0, Math.min(5, quality | 0));
  c.stockFlags[itemId] = cleanFlags;
  c.artifactId[itemId] = 0;
  placeItemOnTile(world.placement, itemId, itemTypeId, tileIdx, NO_REGION, tileRegion, false);
  return itemId;
}

/**
 * Splits `takeCount` units off an ON_TILE unreserved stackable item.
 * Returns the original ItemId if taking the whole stack, or a new ItemId with `takeCount`.
 */
export function splitItemStack(world: WorldState, itemId: ItemId, takeCount: number): ItemId {
  const curCount = getU32(world.items.columns.count, itemId);
  if (takeCount >= curCount) return itemId;
  if (takeCount <= 0) {
    throw new RangeError(`splitItemStack takeCount must be positive, got ${takeCount}`);
  }
  const itemTypeId = asItemTypeId(getU16(world.items.columns.itemTypeId, itemId));
  const materialId = asMaterialId(getU16(world.items.columns.materialId, itemId));
  const tileIdx = asTileIndex(getItemLocationTarget(world.placement, itemId));
  const regionId = getTileRegion(world.regions, tileIdx);

  world.items.columns.count[itemId] = curCount - takeCount;

  const newItemId = asItemId(world.items.nextId++);
  ensureItemCapacity(world, newItemId + 1);
  const c = world.items.columns;
  c.alive[newItemId] = 1;
  c.itemTypeId[newItemId] = itemTypeId;
  c.materialId[newItemId] = materialId;
  c.count[newItemId] = takeCount;
  c.quality[newItemId] = getU8(c.quality, itemId);
  c.stockFlags[newItemId] = getU8(c.stockFlags, itemId);
  c.artifactId[newItemId] = getU16(c.artifactId, itemId);
  placeItemOnTile(world.placement, newItemId, itemTypeId, tileIdx, NO_REGION, regionId, false);
  return newItemId;
}

/**
 * Places an item onto `targetIdx`, merging into matching unreserved stacks if unreserved.
 * Returns the surviving ItemId (either `itemId` or the merged target stack).
 */
export function mergeOrPlaceItemOnTile(
  world: WorldState,
  itemId: ItemId,
  targetIdx: TileIndex,
  oldRegion: RegionId,
  isReserved: boolean,
): ItemId {
  const itemTypeId = asItemTypeId(getU16(world.items.columns.itemTypeId, itemId));
  const materialId = asMaterialId(getU16(world.items.columns.materialId, itemId));
  const stockFlags = getU8(world.items.columns.stockFlags, itemId);
  const artifactId = getU16(world.items.columns.artifactId, itemId);
  let count = getU32(world.items.columns.count, itemId);
  const typeDef = getItemTypeDef(world.raws, itemTypeId);
  const newRegion = getTileRegion(world.regions, targetIdx);
  const itemHasRes = isReserved || hasAnyItemReservation(world.reservations, itemId);

  if (!itemHasRes && typeDef.stackable && artifactId === 0) {
    for (const otherId of getItemsOnTile(world.placement, targetIdx)) {
      if (otherId === itemId) continue;
      if (getU8(world.items.columns.alive, otherId) === 0) continue;
      if (asItemTypeId(getU16(world.items.columns.itemTypeId, otherId)) !== itemTypeId) continue;
      if (asMaterialId(getU16(world.items.columns.materialId, otherId)) !== materialId) continue;
      if (getU8(world.items.columns.stockFlags, otherId) !== stockFlags) continue;
      if (getU16(world.items.columns.artifactId, otherId) !== 0) continue;
      if (isResourceReserved(world.reservations, ResourceKind.ITEM, otherId)) continue;
      const otherCount = getU32(world.items.columns.count, otherId);
      const space = typeDef.maxStack - otherCount;
      if (space <= 0) continue;
      if (count <= space) {
        world.items.columns.count[otherId] = otherCount + count;
        removeItemPlacement(world.placement, itemId, itemTypeId, oldRegion);
        world.items.columns.alive[itemId] = 0;
        world.items.columns.count[itemId] = 0;
        syncItemFreeIndex(world, otherId);
        return otherId;
      }
      world.items.columns.count[otherId] = typeDef.maxStack;
      count -= space;
      world.items.columns.count[itemId] = count;
      syncItemFreeIndex(world, otherId);
    }
  }

  const fullyReserved = isReserved || isItemFullyReserved(world.reservations, itemId, count);
  placeItemOnTile(
    world.placement,
    itemId,
    itemTypeId,
    targetIdx,
    oldRegion,
    newRegion,
    fullyReserved,
  );
  return itemId;
}

function syncItemFreeIndex(world: WorldState, itemId: ItemId): void {
  if (itemId <= NO_ITEM || itemId >= world.items.nextId) return;
  if (getU8(world.items.columns.alive, itemId) === 0) return;
  if (getItemLocationKind(world.placement, itemId) !== LocationKind.ON_TILE) return;
  const itemTypeId = asItemTypeId(getU16(world.items.columns.itemTypeId, itemId));
  const count = getU32(world.items.columns.count, itemId);
  const tileIdx = asTileIndex(getI32(world.placement.locationTarget, itemId));
  const regionId = getTileRegion(world.regions, tileIdx);
  if (regionId === NO_REGION || isItemFullyReserved(world.reservations, itemId, count)) {
    removeFreeItemFromIndex(world.placement, itemId, itemTypeId, regionId);
  } else {
    addFreeItemToIndex(world.placement, itemId, itemTypeId, regionId);
  }
}

function reserveItemForJob(
  world: WorldState,
  jobId: JobId,
  itemId: ItemId,
  qty: number,
  regionId: RegionId,
): boolean {
  if (itemId <= NO_ITEM || itemId >= world.items.nextId) return false;
  if (getU8(world.items.columns.alive, itemId) === 0) return false;
  const itemTypeId = asItemTypeId(getU16(world.items.columns.itemTypeId, itemId));
  const typeDef = getItemTypeDef(world.raws, itemTypeId);
  const curCount = getU32(world.items.columns.count, itemId);
  if (typeDef.stackable) {
    if (!reserveItemPartial(world.reservations, jobId, itemId, qty, curCount)) {
      return false;
    }
    if (isItemFullyReserved(world.reservations, itemId, curCount)) {
      removeFreeItemFromIndex(world.placement, itemId, itemTypeId, regionId);
    }
    return true;
  }
  if (!reserveResource(world.reservations, jobId, ResourceKind.ITEM, itemId)) {
    return false;
  }
  removeFreeItemFromIndex(world.placement, itemId, itemTypeId, regionId);
  return true;
}

function getHaulSliceLimit(
  world: WorldState,
  itemTypeId: ItemTypeId,
  cartItemTypeId: ItemTypeId = NO_ITEM_TYPE,
): number {
  const typeDef = getItemTypeDef(world.raws, itemTypeId);
  if (cartItemTypeId !== NO_ITEM_TYPE) {
    const cartDef = getItemTypeDef(world.raws, cartItemTypeId);
    const cap = Math.max(1, cartDef.cartCapacity);
    if (itemTypeId === world.boulderItemTypeId) return CART_BOULDER_HAUL_SLICE;
    if (itemTypeId === world.logItemTypeId) {
      return cartItemTypeId === world.handcartItemTypeId ? 5 : 3;
    }
    if (!typeDef.stackable) return CART_BOULDER_HAUL_SLICE;
    return cap;
  }
  if (!typeDef.stackable) return 1;
  if (itemTypeId === world.boulderItemTypeId) return NORMAL_BOULDER_HAUL_SLICE;
  if (itemTypeId === world.logItemTypeId) return 1;
  if (itemTypeId === world.blockItemTypeId) return NORMAL_BLOCK_HAUL_SLICE;
  return HAUL_BATCH_SIZE;
}

function pickUpReservedItem(
  world: WorldState,
  jobId: JobId,
  unitId: UnitId,
  sourceItemId: ItemId,
  regionId: RegionId,
): ItemId {
  if (sourceItemId === NO_ITEM || getU8(world.items.columns.alive, sourceItemId) === 0) {
    return sourceItemId;
  }
  if (getItemLocationKind(world.placement, sourceItemId) !== LocationKind.ON_TILE) {
    return sourceItemId;
  }
  const itemTypeId = asItemTypeId(getU16(world.items.columns.itemTypeId, sourceItemId));
  const partialQty = getPartialReservationCount(world.reservations, jobId, sourceItemId);
  if (partialQty > 0) {
    const curCount = getU32(world.items.columns.count, sourceItemId);
    releaseItemPartial(world.reservations, jobId, sourceItemId, partialQty);
    if (partialQty < curCount) {
      world.items.columns.count[sourceItemId] = curCount - partialQty;
      syncItemFreeIndex(world, sourceItemId);
      const splitId = asItemId(world.items.nextId++);
      ensureItemCapacity(world, splitId + 1);
      const c = world.items.columns;
      c.alive[splitId] = 1;
      c.itemTypeId[splitId] = itemTypeId;
      c.materialId[splitId] = getU16(c.materialId, sourceItemId);
      c.count[splitId] = partialQty;
      c.quality[splitId] = getU8(c.quality, sourceItemId);
      c.stockFlags[splitId] = getU8(c.stockFlags, sourceItemId);
      c.artifactId[splitId] = getU16(c.artifactId, sourceItemId);
      placeItemHeldByUnit(world.placement, splitId, itemTypeId, unitId, NO_REGION);
      reserveResource(world.reservations, jobId, ResourceKind.ITEM, splitId);
      return splitId;
    }
    reserveResource(world.reservations, jobId, ResourceKind.ITEM, sourceItemId);
    placeItemHeldByUnit(world.placement, sourceItemId, itemTypeId, unitId, regionId);
    return sourceItemId;
  }
  placeItemHeldByUnit(world.placement, sourceItemId, itemTypeId, unitId, regionId);
  return sourceItemId;
}

function buildingAllowsOpenSpace(code: string): boolean {
  return code === "DRAWBRIDGE" || code === "CHUTE_INLET" || code === "WINCH_HOIST";
}

function createAutoStagingTileForBlueprint(
  world: WorldState,
  blueprintTiles: readonly TileIndex[],
  minX: number,
  maxX: number,
  minY: number,
  maxY: number,
  minZ: number,
): TileIndex | null {
  const bpSet = new Set<TileIndex>(blueprintTiles);
  let entryTile: TileIndex | null = null;

  const isValidStagingCandidate = (x: number, y: number, z: number): TileIndex | null => {
    if (!inBounds(world.grid, x, y, z)) return null;
    if (!isTileWalkable(world.grid, x, y, z)) return null;
    const idx = coordsToIndex(world.grid, x, y, z);
    if (bpSet.has(idx)) return null;
    if (world.constructions.has(idx)) return null;
    if (world.stagingTiles.has(idx)) return null;
    const bId = getBuildingAtTile(world.buildings, idx);
    if (bId !== NO_BUILDING && isBuildingAlive(world.buildings, bId)) return null;
    return idx;
  };

  for (let y = minY - 1; y <= maxY + 1 && entryTile === null; y++) {
    for (let x = minX - 1; x <= maxX + 1 && entryTile === null; x++) {
      if (x >= minX && x <= maxX && y >= minY && y <= maxY) continue;
      entryTile = isValidStagingCandidate(x, y, minZ);
    }
  }

  if (entryTile === null) {
    const dirs: readonly (readonly [number, number])[] = [
      [-1, 0],
      [1, 0],
      [0, -1],
      [0, 1],
    ];
    for (const bpTile of blueprintTiles) {
      const bx = indexToX(world.grid, bpTile);
      const by = indexToY(world.grid, bpTile);
      const bz = indexToZ(world.grid, bpTile);
      for (const [dx, dy] of dirs) {
        const cand = isValidStagingCandidate(bx + dx, by + dy, bz);
        if (cand !== null) {
          entryTile = cand;
          break;
        }
      }
      if (entryTile !== null) break;
    }
  }

  if (entryTile === null) return null;
  const sortedBp = [...blueprintTiles].sort((a, b) => a - b);
  world.stagingTiles.set(entryTile, {
    tileIndex: entryTile,
    blueprintTiles: sortedBp,
    desiredCount: Math.max(12, Math.min(60, sortedBp.length)),
    itemTypeId: world.blockItemTypeId,
  });
  return entryTile;
}

function pruneStagingTilesForCompletedBlueprintTile(
  world: WorldState,
  completedTile: TileIndex,
): void {
  if (world.stagingTiles.size === 0) return;
  for (const [stTile, entry] of world.stagingTiles) {
    let writeIdx = 0;
    for (let i = 0; i < entry.blueprintTiles.length; i++) {
      const t = entry.blueprintTiles[i];
      if (t !== undefined && t !== completedTile && world.constructions.has(t)) {
        entry.blueprintTiles[writeIdx++] = t;
      }
    }
    entry.blueprintTiles.length = writeIdx;
    if (writeIdx === 0) {
      world.stagingTiles.delete(stTile);
    }
  }
}

export function consumeItem(world: WorldState, itemId: ItemId, amount: number): void {
  if (getU8(world.items.columns.alive, itemId) === 0) return;
  const curCount = getU32(world.items.columns.count, itemId);
  const itemTypeId = asItemTypeId(getU16(world.items.columns.itemTypeId, itemId));
  if (amount >= curCount) {
    let regionId: RegionId = NO_REGION;
    if (getItemLocationKind(world.placement, itemId) === LocationKind.ON_TILE) {
      regionId = getTileRegion(
        world.regions,
        asTileIndex(getItemLocationTarget(world.placement, itemId)),
      );
    }
    removeItemPlacement(world.placement, itemId, itemTypeId, regionId);
    world.items.columns.alive[itemId] = 0;
    world.items.columns.count[itemId] = 0;
  } else {
    world.items.columns.count[itemId] = curCount - amount;
  }
}

function dropLooseItemsFromOpenSpace(world: WorldState, x: number, y: number, z: number): void {
  const fromIdx = coordsToIndex(world.grid, x, y, z);
  const items = [...getItemsOnTile(world.placement, fromIdx)];
  if (items.length === 0) return;

  const targetIdx = findLowestSupportingFloor(world, x, y, z);
  if (targetIdx === fromIdx) return;
  const oldRegion = getTileRegion(world.regions, fromIdx);

  for (const itemId of items) {
    if (getU8(world.items.columns.alive, itemId) === 0) continue;
    const count = getU32(world.items.columns.count, itemId);
    const fullyReserved = isItemFullyReserved(world.reservations, itemId, count);
    mergeOrPlaceItemOnTile(world, itemId, targetIdx, oldRegion, fullyReserved);
  }
}

function unitHasMiningTool(world: WorldState, unitId: UnitId): boolean {
  const equipped = getUnitEquippedItems(world.placement, unitId);
  for (const itemId of equipped) {
    if (getU8(world.items.columns.alive, itemId) === 0) continue;
    const typeId = asItemTypeId(getU16(world.items.columns.itemTypeId, itemId));
    if (getItemTypeDef(world.raws, typeId).isMiningTool) {
      return true;
    }
  }
  return false;
}

function unitHasWoodcuttingTool(world: WorldState, unitId: UnitId): boolean {
  const equipped = getUnitEquippedItems(world.placement, unitId);
  for (const itemId of equipped) {
    if (getU8(world.items.columns.alive, itemId) === 0) continue;
    const typeId = asItemTypeId(getU16(world.items.columns.itemTypeId, itemId));
    if (getItemTypeDef(world.raws, typeId).isWoodcuttingTool) {
      return true;
    }
  }
  return false;
}

function canDesignateTile(
  world: WorldState,
  x: number,
  y: number,
  z: number,
  designation: Exclude<DesignationFlag, typeof DesignationFlag.NONE>,
): boolean {
  if (!inBounds(world.grid, x, y, z)) return false;
  const shape = getTileShape(world.grid, x, y, z);
  switch (designation) {
    case DesignationFlag.MINE:
      return shape === TileShape.SOLID_WALL;
    case DesignationFlag.CHANNEL:
      return z > 0 && (shape === TileShape.FLOOR || shape === TileShape.SOLID_WALL);
    case DesignationFlag.STAIR_UP:
    case DesignationFlag.STAIR_DOWN:
    case DesignationFlag.STAIR_UP_DOWN:
    case DesignationFlag.RAMP:
      return shape === TileShape.SOLID_WALL || shape === TileShape.FLOOR;
    case DesignationFlag.SMOOTH: {
      if (shape !== TileShape.FLOOR && shape !== TileShape.SOLID_WALL) return false;
      const flags = getTileFlagsAt(world.grid, coordsToIndex(world.grid, x, y, z));
      return (flags & TileFlag.SMOOTHED) === 0;
    }
    case DesignationFlag.CHOP_TREE: {
      const ti = coordsToIndex(world.grid, x, y, z);
      return world.surfacePlants.get(ti)?.kind === SurfacePlantKind.TREE;
    }
    case DesignationFlag.GATHER_PLANT: {
      const ti = coordsToIndex(world.grid, x, y, z);
      return world.surfacePlants.get(ti)?.kind === SurfacePlantKind.SHRUB;
    }
    default:
      return assertNever(designation);
  }
}

function constructKindToShape(kind: TerrainConstructKind): TileShape {
  switch (kind) {
    case "WALL":
      return TileShape.SOLID_WALL;
    case "FLOOR":
      return TileShape.FLOOR;
    case "STAIR_UP":
      return TileShape.STAIR_UP;
    case "STAIR_DOWN":
      return TileShape.STAIR_DOWN;
    case "STAIR_UP_DOWN":
      return TileShape.STAIR_UP_DOWN;
    default:
      return assertNever(kind);
  }
}

function canConstructTerrainAt(
  world: WorldState,
  x: number,
  y: number,
  z: number,
  kind: TerrainConstructKind,
): boolean {
  if (!inBounds(world.grid, x, y, z)) return false;
  const tileIdx = coordsToIndex(world.grid, x, y, z);
  const bId = getBuildingAtTile(world.buildings, tileIdx);
  if (bId !== NO_BUILDING && isBuildingAlive(world.buildings, bId)) return false;
  const shape = getTileShape(world.grid, x, y, z);
  switch (kind) {
    case "WALL":
      return shape !== TileShape.SOLID_WALL;
    case "FLOOR":
      return shape !== TileShape.SOLID_WALL && shape !== TileShape.FLOOR;
    case "STAIR_UP":
      return shape !== TileShape.SOLID_WALL && shape !== TileShape.STAIR_UP;
    case "STAIR_DOWN":
      return shape !== TileShape.SOLID_WALL && shape !== TileShape.STAIR_DOWN;
    case "STAIR_UP_DOWN":
      return shape !== TileShape.SOLID_WALL && shape !== TileShape.STAIR_UP_DOWN;
    default:
      return assertNever(kind);
  }
}

function applyConstructionDesignation(
  world: WorldState,
  x: number,
  y: number,
  z: number,
  kind: TerrainConstructKind,
  prioritySeal: boolean,
  events: SimEvent[],
): void {
  if (!canConstructTerrainAt(world, x, y, z, kind)) return;
  const tileIdx = coordsToIndex(world.grid, x, y, z);
  const existing = world.constructions.get(tileIdx);
  if (existing !== undefined) {
    if (existing.kind === kind && existing.prioritySeal === prioritySeal) return;
    if (existing.kind !== kind) {
      const rj = getReservingJob(world.reservations, ResourceKind.TILE, tileIdx);
      if (rj !== NO_JOB && getU8(world.jobs.columns.kind, rj) === JobKind.CONSTRUCT_TERRAIN) {
        cancelJob(world, rj, "DESIGNATION_CANCELLED", events);
      }
    }
  }
  world.constructions.set(tileIdx, { kind, prioritySeal });
  setTilePrioritySealAt(world.grid, tileIdx, prioritySeal);
}

function releaseJobAndReindexItems(world: WorldState, jobId: JobId): void {
  const released = releaseAllForJob(world.reservations, jobId);
  for (const ref of released) {
    if (ref.kind === ResourceKind.ITEM) {
      syncItemFreeIndex(world, asItemId(ref.id));
    }
  }
}

function dropUnitHeldItems(world: WorldState, unitId: UnitId): void {
  const unitTile = asTileIndex(getU32(world.units.columns.tileIndex, unitId));
  const held = [...(world.placement.itemsHeldByUnit.get(unitId) ?? [])];
  for (const itemId of held) {
    if (getU8(world.items.columns.alive, itemId) === 0) continue;
    const count = getU32(world.items.columns.count, itemId);
    const fullyReserved = isItemFullyReserved(world.reservations, itemId, count);
    mergeOrPlaceItemOnTile(world, itemId, unitTile, NO_REGION, fullyReserved);
  }
}

function cancelJob(
  world: WorldState,
  jobId: JobId,
  reason: "DESIGNATION_CANCELLED" | "NO_PATH" | "INVALID_TARGET",
  events: SimEvent[],
): void {
  const jc = world.jobs.columns;
  const uc = world.units.columns;
  const unitId = asUnitId(getU32(jc.unitId, jobId));
  const targetTile = asTileIndex(getU32(jc.targetTile, jobId));
  const carriedItem = asItemId(getU32(jc.itemId, jobId));
  const carriedTool = asItemId(getU32(jc.toolItemId, jobId));

  // If unit was carrying job item(s) or a cart tool, drop them on the unit's tile before releasing reservation.
  const dropCarriedJobItem = (itemId: ItemId): void => {
    if (
      unitId !== NO_UNIT &&
      itemId !== NO_ITEM &&
      itemId < world.items.nextId &&
      getU8(world.items.columns.alive, itemId) === 1 &&
      getItemLocationKind(world.placement, itemId) === LocationKind.HELD_BY_UNIT
    ) {
      const unitTile = asTileIndex(getU32(uc.tileIndex, unitId));
      placeItemOnTile(
        world.placement,
        itemId,
        asItemTypeId(getU16(world.items.columns.itemTypeId, itemId)),
        unitTile,
        NO_REGION,
        getTileRegion(world.regions, unitTile),
        true,
      );
    }
  };
  dropCarriedJobItem(carriedItem);
  dropCarriedJobItem(carriedTool);
  const extras = world.jobs.extraInputs.get(jobId);
  if (extras !== undefined) {
    for (const extraId of extras) {
      dropCarriedJobItem(extraId);
    }
    world.jobs.extraInputs.delete(jobId);
  }

  releaseJobAndReindexItems(world, jobId);
  jc.status[jobId] = JobStatus.CANCELLED;
  jc.step[jobId] = JobStep.NONE;
  jc.unitId[jobId] = NO_UNIT;
  jc.toolItemId[jobId] = NO_ITEM;
  jc.itemId[jobId] = NO_ITEM;

  const jobKind = getU8(jc.kind, jobId) as JobKind;
  if (jobKind === JobKind.SIGN_MANIFEST && unitId !== NO_UNIT) {
    for (const caravan of world.trade.activeCaravans) {
      if (!caravan.manifestSigned && caravan.brokerUnitId === unitId) {
        caravan.brokerUnitId = NO_UNIT;
      }
    }
  }
  if (
    jobKind === JobKind.STRANGE_MOOD &&
    unitId !== NO_UNIT &&
    getU8(uc.alive, unitId) === 1 &&
    getU8(uc.moodState, unitId) === MoodState.CRAFTING_ARTIFACT
  ) {
    uc.moodState[unitId] = MoodState.FELL_MOOD;
  }

  if (unitId !== NO_UNIT && getU8(uc.alive, unitId) === 1) {
    if (asJobId(getU32(uc.activeJobId, unitId)) === jobId) {
      uc.activeJobId[unitId] = NO_JOB;
      uc.status[unitId] = UnitStatus.IDLE;
      world.units.paths.delete(unitId);
    }
  }

  events.push({
    kind: "JobCancelled",
    tick: world.tick,
    jobId,
    unitId,
    targetTile,
    reason,
  });
}

function killUnit(world: WorldState, unitId: UnitId, events: SimEvent[]): void {
  const uc = world.units.columns;
  if (getU8(uc.alive, unitId) === 0) return;

  const activeJob = asJobId(getU32(uc.activeJobId, unitId));
  if (activeJob !== NO_JOB) {
    cancelJob(world, activeJob, "INVALID_TARGET", events);
  }
  const resJob = getReservingJob(world.reservations, ResourceKind.UNIT, unitId);
  if (resJob !== NO_JOB) {
    cancelJob(world, resJob, "INVALID_TARGET", events);
  }
  const factionBeforeDeath = getU8(uc.faction, unitId) as UnitFaction;
  if (factionBeforeDeath === UnitFaction.CITIZEN) {
    // Capture social graph + active RelationTable partners & squadmates BEFORE cleanup.
    const bonds = getUnitSocialBonds(world, unitId);
    const grieved = new Set<UnitId>();
    for (const fId of bonds.family) {
      if (grieved.has(fId)) continue;
      grieved.add(fId);
      recordThought(world, fId, ThoughtKind.GRIEF_FAMILY, -28, 3600);
      uc.stress[fId] = Math.min(1000, getU16(uc.stress, fId) + 120);
    }
    for (const frId of bonds.friends) {
      if (grieved.has(frId)) continue;
      grieved.add(frId);
      recordThought(world, frId, ThoughtKind.GRIEF_FRIEND, -18, 2400);
      uc.stress[frId] = Math.min(1000, getU16(uc.stress, frId) + 70);
    }
    for (const pId of bonds.partners) {
      if (grieved.has(pId)) continue;
      grieved.add(pId);
      recordThought(world, pId, ThoughtKind.GRIEF_PARTNER, -20, 2400);
      uc.stress[pId] = Math.min(1000, getU16(uc.stress, pId) + 80);
    }
    removeUnitFromSocialGraph(world, unitId);
  }
  const sqId = getU16(uc.squadId, unitId) as SquadId;
  if (sqId !== NO_SQUAD) {
    removeMemberFromSquad(world.squads, sqId, unitId);
    uc.squadId[unitId] = NO_SQUAD;
  }
  const bedId = asBuildingId(getU32(uc.hospitalBedId, unitId));
  if (bedId !== NO_BUILDING && isBuildingAlive(world.buildings, bedId)) {
    if (getU32(world.buildings.columns.ownerUnitId, bedId) === unitId) {
      world.buildings.columns.ownerUnitId[bedId] = NO_UNIT;
    }
  }
  uc.hospitalBedId[unitId] = NO_BUILDING;
  uc.medicalState[unitId] = MedicalState.NONE;
  uc.moodState[unitId] = MoodState.NONE;
  world.moods.requestsByUnit.delete(unitId);
  for (let rawZ = 1; rawZ < world.zones.nextId; rawZ++) {
    if (
      getU8(world.zones.columns.alive, rawZ) === 1 &&
      getU32(world.zones.columns.ownerUnitId, rawZ) === unitId
    ) {
      world.zones.columns.ownerUnitId[rawZ] = NO_UNIT;
    }
  }

  for (const caravan of world.trade.activeCaravans) {
    if (!caravan.manifestSigned && caravan.brokerUnitId === unitId) {
      caravan.brokerUnitId = NO_UNIT;
    }
  }

  const unitTile = asTileIndex(getU32(uc.tileIndex, unitId));
  world.hazards.acousticallyWokenUnits.delete(unitId);
  registerLostScoutContact(world, unitId, unitTile);
  removeUnitFromSieges(world, unitId, true);
  cleanupRelationsForUnit(world.relations, unitId);
  dropUnitHeldItems(world, unitId);
  const equipped = [...(world.placement.itemsEquippedByUnit.get(unitId) ?? [])];
  for (const itemId of equipped) {
    if (getU8(world.items.columns.alive, itemId) === 0) continue;
    mergeOrPlaceItemOnTile(world, itemId, unitTile, NO_REGION, false);
  }
  // Phase 10 (#27): corpse in or beside stagnant water fouls the connected pool.
  if (
    getTileLiquidKindAt(world.grid, unitTile) === LiquidKind.WATER &&
    getTileLiquidAt(world.grid, unitTile) > 0
  ) {
    markWaterPoolFoul(world, unitTile, events);
  } else {
    const ux = indexToX(world.grid, unitTile);
    const uy = indexToY(world.grid, unitTile);
    const uz = indexToZ(world.grid, unitTile);
    const adjOffsets: readonly (readonly [number, number])[] = [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ];
    for (const [dx, dy] of adjOffsets) {
      if (!inBounds(world.grid, ux + dx, uy + dy, uz)) continue;
      const nIdx = coordsToIndex(world.grid, ux + dx, uy + dy, uz);
      if (
        getTileLiquidKindAt(world.grid, nIdx) === LiquidKind.WATER &&
        getTileLiquidAt(world.grid, nIdx) > 0
      ) {
        markWaterPoolFoul(world, nIdx, events);
      }
    }
  }

  const faction = getU8(uc.faction, unitId) as UnitFaction;
  uc.alive[unitId] = 0;
  uc.status[unitId] = UnitStatus.DEAD;
  uc.activeJobId[unitId] = NO_JOB;
  uc.hp[unitId] = 0;
  world.units.paths.delete(unitId);

  if (faction === UnitFaction.CITIZEN) {
    registerUnburiedCitizen(world, unitId, unitTile);
    let witnesses = 0;
    for (let rawW = 1; rawW < world.units.nextId && witnesses < 3; rawW++) {
      const wId = asUnitId(rawW);
      if (wId === unitId || getU8(uc.alive, wId) === 0 || getU8(uc.faction, wId) !== 0) continue;
      if (manhattan3D(world.grid, unitTile, asTileIndex(getU32(uc.tileIndex, wId))) <= 6) {
        recordThought(world, wId, ThoughtKind.WITNESSED_DEATH, -12, 1600);
        witnesses++;
      }
    }
  }

  events.push({
    kind: "UnitDied",
    tick: world.tick,
    unitId,
    faction,
  });
}

function exileUnit(
  world: WorldState,
  unitId: UnitId,
  events: SimEvent[],
  dropItems: boolean,
): void {
  const uc = world.units.columns;
  if (unitId <= NO_UNIT || unitId >= world.units.nextId) return;
  if (getU8(uc.alive, unitId) === 0) return;

  const activeJob = asJobId(getU32(uc.activeJobId, unitId));
  if (activeJob !== NO_JOB) {
    cancelJob(world, activeJob, "INVALID_TARGET", events);
  }
  const resJob = getReservingJob(world.reservations, ResourceKind.UNIT, unitId);
  if (resJob !== NO_JOB) {
    cancelJob(world, resJob, "INVALID_TARGET", events);
  }
  const sqId = getU16(uc.squadId, unitId) as SquadId;
  if (sqId !== NO_SQUAD) {
    removeMemberFromSquad(world.squads, sqId, unitId);
    uc.squadId[unitId] = NO_SQUAD;
  }
  removeUnitFromSieges(world, unitId, false);
  cleanupRelationsForUnit(world.relations, unitId);

  const bedId = asBuildingId(getU32(uc.hospitalBedId, unitId));
  if (bedId !== NO_BUILDING && isBuildingAlive(world.buildings, bedId)) {
    if (getU32(world.buildings.columns.ownerUnitId, bedId) === unitId) {
      world.buildings.columns.ownerUnitId[bedId] = NO_UNIT;
    }
  }
  uc.hospitalBedId[unitId] = NO_BUILDING;
  uc.medicalState[unitId] = MedicalState.NONE;
  uc.moodState[unitId] = MoodState.NONE;
  world.moods.requestsByUnit.delete(unitId);
  for (let rawZ = 1; rawZ < world.zones.nextId; rawZ++) {
    if (
      getU8(world.zones.columns.alive, rawZ) === 1 &&
      getU32(world.zones.columns.ownerUnitId, rawZ) === unitId
    ) {
      world.zones.columns.ownerUnitId[rawZ] = NO_UNIT;
    }
  }
  for (const caravan of world.trade.activeCaravans) {
    if (!caravan.manifestSigned && caravan.brokerUnitId === unitId) {
      caravan.brokerUnitId = NO_UNIT;
    }
  }

  const unitTile = asTileIndex(getU32(uc.tileIndex, unitId));
  if (dropItems) {
    dropUnitHeldItems(world, unitId);
    const equipped = [...(world.placement.itemsEquippedByUnit.get(unitId) ?? [])];
    for (const itemId of equipped) {
      if (getU8(world.items.columns.alive, itemId) === 0) continue;
      mergeOrPlaceItemOnTile(world, itemId, unitTile, NO_REGION, false);
    }
  } else {
    const held = [...(world.placement.itemsHeldByUnit.get(unitId) ?? [])];
    for (const itemId of held) {
      consumeItem(world, itemId, getU32(world.items.columns.count, itemId));
    }
    const equipped = [...(world.placement.itemsEquippedByUnit.get(unitId) ?? [])];
    for (const itemId of equipped) {
      if (getU8(world.items.columns.alive, itemId) === 0) continue;
      consumeItem(world, itemId, getU32(world.items.columns.count, itemId));
    }
  }

  uc.alive[unitId] = 0;
  uc.status[unitId] = UnitStatus.DEAD;
  uc.activeJobId[unitId] = NO_JOB;
  uc.hp[unitId] = 0;
  world.units.paths.delete(unitId);
}

function makeTacticalCallbacks(): TacticalCallbacks {
  return {
    allocateJob,
    cancelJob,
    exileUnit(w, uId, ev) {
      exileUnit(w, uId, ev, false);
    },
  };
}

function getUnitSkillForLabor(world: WorldState, unitId: UnitId, laborBit: number): number {
  const uc = world.units.columns;
  switch (laborBit) {
    case LABOR_BIT_MINING:
      return getU8(uc.skillMining, unitId);
    case LABOR_BIT_HAULING:
      return getU8(uc.skillHauling, unitId);
    case LABOR_BIT_CARPENTRY:
      return getU8(uc.skillCarpentry, unitId);
    case LABOR_BIT_MASONRY:
      return getU8(uc.skillMasonry, unitId);
    case LABOR_BIT_BREWING:
      return getU8(uc.skillBrewing, unitId);
    case LABOR_BIT_FARMING:
      return getU8(uc.skillFarming, unitId);
    case LABOR_BIT_COOKING:
      return getU8(uc.skillCooking, unitId);
    case LABOR_BIT_CONSTRUCTION:
      return getU8(uc.skillConstruction, unitId);
    case LABOR_BIT_COMBAT:
      return getU8(uc.skillCombat, unitId);
    case LABOR_BIT_MECHANICS:
      return getU8(uc.skillMechanics, unitId);
    case LABOR_BIT_MEDICAL:
      return getU8(uc.skillMedical, unitId);
    case LABOR_BIT_METALCRAFT:
      return getU8(uc.skillMetalcraft, unitId);
    case LABOR_BIT_WOODCUTTING:
      return getU8(uc.skillWoodcutting, unitId);
    default:
      return 0;
  }
}

function incrementUnitSkill(world: WorldState, unitId: UnitId, laborBit: number): void {
  const uc = world.units.columns;
  const bump = (col: Uint8Array): void => {
    const v = getU8(col, unitId);
    if (v < 100) col[unitId] = v + 1;
  };
  switch (laborBit) {
    case LABOR_BIT_MINING:
      bump(uc.skillMining);
      break;
    case LABOR_BIT_HAULING:
      bump(uc.skillHauling);
      break;
    case LABOR_BIT_CARPENTRY:
      bump(uc.skillCarpentry);
      break;
    case LABOR_BIT_MASONRY:
      bump(uc.skillMasonry);
      break;
    case LABOR_BIT_BREWING:
      bump(uc.skillBrewing);
      break;
    case LABOR_BIT_FARMING:
      bump(uc.skillFarming);
      break;
    case LABOR_BIT_COOKING:
      bump(uc.skillCooking);
      break;
    case LABOR_BIT_CONSTRUCTION:
      bump(uc.skillConstruction);
      break;
    case LABOR_BIT_COMBAT:
      bump(uc.skillCombat);
      break;
    case LABOR_BIT_MECHANICS:
      bump(uc.skillMechanics);
      break;
    case LABOR_BIT_MEDICAL:
      bump(uc.skillMedical);
      break;
    case LABOR_BIT_METALCRAFT:
      bump(uc.skillMetalcraft);
      break;
    case LABOR_BIT_WOODCUTTING:
      bump(uc.skillWoodcutting);
      break;
    default:
      break;
  }
}

function canUnitTakeLabor(world: WorldState, unitId: UnitId, laborBit: number): number {
  const uc = world.units.columns;
  const assigned = (getU32(uc.laborMask, unitId) & laborBit) !== 0;
  if (getU8(uc.onlyAssignedLabors, unitId) === 1 && !assigned) {
    return -1;
  }
  const skill = getUnitSkillForLabor(world, unitId, laborBit);
  return (assigned ? 1000 : 0) + skill * 10;
}

function applySkillSpeedup(baseTicks: number, skill: number): number {
  const reduction = Math.floor((baseTicks * Math.min(skill, 60)) / 100);
  return Math.max(1, baseTicks - reduction);
}

function manhattan3D(grid: VoxelGrid, a: TileIndex, b: TileIndex): number {
  return (
    Math.abs(indexToX(grid, a) - indexToX(grid, b)) +
    Math.abs(indexToY(grid, a) - indexToY(grid, b)) +
    Math.abs(indexToZ(grid, a) - indexToZ(grid, b)) * 2
  );
}

interface SpawnRaidOptions {
  readonly objective?: SiegeObjectiveKind;
  readonly sapperCount?: number;
  readonly weaponTier?: "CRUDE" | "IRON" | "STEEL";
  readonly armorCoveragePct?: number;
  readonly supplyIntegrityPct?: number;
}

function spawnRaidOnEdge(
  world: WorldState,
  count: number,
  edge: "NORTH" | "SOUTH" | "EAST" | "WEST",
  targetZ?: number,
  options?: SpawnRaidOptions,
): void {
  const { width, height, depth } = world.grid;
  const candidates: { x: number; y: number; z: number }[] = [];
  const zMin = targetZ !== undefined ? Math.max(0, Math.min(depth - 1, targetZ)) : depth - 1;
  const zMax = targetZ !== undefined ? zMin : 0;
  const stepZ = zMin >= zMax ? -1 : 1;

  for (let z = zMin; stepZ < 0 ? z >= zMax : z <= zMax; z += stepZ) {
    if (edge === "NORTH" || edge === "SOUTH") {
      const y = edge === "NORTH" ? 0 : height - 1;
      for (let x = 0; x < width; x++) {
        if (isTileWalkable(world.grid, x, y, z)) candidates.push({ x, y, z });
      }
    } else {
      const x = edge === "WEST" ? 0 : width - 1;
      for (let y = 0; y < height; y++) {
        if (isTileWalkable(world.grid, x, y, z)) candidates.push({ x, y, z });
      }
    }
    if (candidates.length > 0 && targetZ === undefined) break;
  }

  if (candidates.length === 0) return;

  const weaponTier = options?.weaponTier ?? "CRUDE";
  const armorCoveragePct = options?.armorCoveragePct ?? 0;
  const supplyIntegrityPct = options?.supplyIntegrityPct ?? 100;
  const swordType = requireItemTypeId(world.raws, "SWORD");
  const pickType = requireItemTypeId(world.raws, "PICK");
  const helmType = requireItemTypeId(world.raws, "HELM");
  const matCode = weaponTier === "STEEL" ? "STEEL" : weaponTier === "IRON" ? "IRON" : "COPPER";
  const troopMat = requireMaterialId(world.raws, matCode);

  const memberIds: UnitId[] = [];
  const scoutIds: UnitId[] = [];
  const sapperIds: UnitId[] = [];
  const scoutTarget = count >= 3 ? Math.min(2, Math.max(1, Math.floor(count / 5))) : 0;
  const sapperTarget =
    options?.sapperCount !== undefined
      ? Math.max(0, Math.min(count - scoutTarget, options.sapperCount))
      : count >= 5
        ? Math.floor(count / 5)
        : 0;

  for (let i = 0; i < count; i++) {
    const idx = nextInt(world.prng, candidates.length);
    const pos = candidates[idx];
    if (pos === undefined) continue;
    const uId = spawnUnit(
      world,
      world.raiderCreatureTypeId,
      pos.x,
      pos.y,
      pos.z,
      LABOR_BIT_COMBAT,
      {
        faction: UnitFaction.HOSTILE,
      },
    );
    memberIds.push(uId);
    const reg = getTileRegion(world.regions, coordsToIndex(world.grid, pos.x, pos.y, pos.z));
    if (scoutIds.length < scoutTarget) {
      scoutIds.push(uId);
    } else if (sapperIds.length < sapperTarget) {
      sapperIds.push(uId);
      const pItem = spawnOrMergeItemOnTile(world, pickType, troopMat, 1, pos.x, pos.y, pos.z, 0);
      placeItemEquippedByUnit(world.placement, pItem, pickType, uId, reg);
    }
    if (options !== undefined && supplyIntegrityPct >= 30) {
      const wItem = spawnOrMergeItemOnTile(world, swordType, troopMat, 1, pos.x, pos.y, pos.z, 0);
      placeItemEquippedByUnit(world.placement, wItem, swordType, uId, reg);
    }
    if (armorCoveragePct >= 50) {
      const hItem = spawnOrMergeItemOnTile(world, helmType, troopMat, 1, pos.x, pos.y, pos.z, 0);
      placeItemEquippedByUnit(world.placement, hItem, helmType, uId, reg);
    }
  }

  const retreatPos = candidates[0];
  if (memberIds.length >= 2 && retreatPos !== undefined) {
    const sId = world.tactical.nextSiegeId++;
    const objective = options?.objective ?? "BREACH_FORT";
    world.tactical.sieges.set(sId, {
      id: sId,
      armyId: 0,
      factionId: 4,
      phase:
        scoutIds.length > 0
          ? "SCOUT_PROBE"
          : objective === "BREACH_FORT"
            ? "ASSAULT_COUNTERPLAY"
            : "OBJECTIVE_RAID",
      objective,
      weaponTier,
      armorCoveragePct,
      supplyIntegrityPct,
      generalUnitId: memberIds[0] ?? NO_UNIT,
      initialStrength: memberIds.length,
      casualties: 0,
      morale: 100,
      phaseEnteredTick: world.tick,
      nextThinkTick: world.tick,
      retreatTile: coordsToIndex(world.grid, retreatPos.x, retreatPos.y, retreatPos.z),
      targetVipUnitId: NO_UNIT,
      memberIds,
      scoutIds,
      sapperIds,
      lostContactTiles: [],
    });
  }
}

function findAdjacentWalkableTile(world: WorldState, tileIdx: TileIndex): TileIndex | null {
  const x = indexToX(world.grid, tileIdx);
  const y = indexToY(world.grid, tileIdx);
  const z = indexToZ(world.grid, tileIdx);
  const dirs = [
    [0, -1],
    [1, 0],
    [0, 1],
    [-1, 0],
    [1, -1],
    [1, 1],
    [-1, 1],
    [-1, -1],
  ] as const;
  for (const [dx, dy] of dirs) {
    const nx = x + dx;
    const ny = y + dy;
    if (inBounds(world.grid, nx, ny, z) && isTileWalkable(world.grid, nx, ny, z)) {
      return coordsToIndex(world.grid, nx, ny, z);
    }
  }
  return null;
}

function clearSurfacePlantAndDesignationAt(
  world: WorldState,
  tileIdx: TileIndex,
  events: SimEvent[],
): void {
  world.surfacePlants.delete(tileIdx);
  const desig = getTileDesignationAt(world.grid, tileIdx);
  if (desig === DesignationFlag.CHOP_TREE || desig === DesignationFlag.GATHER_PLANT) {
    setTileDesignationAt(world.grid, tileIdx, DesignationFlag.NONE);
    world.designatedTiles.delete(tileIdx);
    const rj = getReservingJob(world.reservations, ResourceKind.TILE, tileIdx);
    if (rj !== NO_JOB) {
      const rjKind = getU8(world.jobs.columns.kind, rj);
      if (rjKind === JobKind.CHOP_TREE || rjKind === JobKind.GATHER_PLANT) {
        cancelJob(world, rj, "INVALID_TARGET", events);
      }
    }
  }
}

export function syncBarrierTileFlagsAndRegions(
  world: WorldState,
  buildingId: BuildingId,
  events: SimEvent[],
  removing = false,
): void {
  if (!isBuildingAlive(world.buildings, buildingId)) return;
  const bc = world.buildings.columns;
  const wsId = asWorkshopTypeId(getU16(bc.workshopTypeId, buildingId));
  const wsDef = getWorkshopTypeDef(world.raws, wsId);
  if (wsDef.kind !== "BARRIER" && !wsDef.isDoor) return;

  const ox = getU16(bc.originX, buildingId);
  const oy = getU16(bc.originY, buildingId);
  const oz = getU16(bc.originZ, buildingId);
  const w = getU8(bc.width, buildingId);
  const h = getU8(bc.height, buildingId);
  const activeState = getU8(bc.activeState, buildingId);
  const status = getU8(bc.status, buildingId) as BuildingStatus;

  const changedTiles: TileIndex[] = [];
  for (let dy = 0; dy < h; dy++) {
    for (let dx = 0; dx < w; dx++) {
      const x = ox + dx;
      const y = oy + dy;
      if (!inBounds(world.grid, x, y, oz)) continue;
      const idx = coordsToIndex(world.grid, x, y, oz);
      const prevFlags = getTileFlagsAt(world.grid, idx);
      let nextFlags =
        prevFlags &
        ~(TileFlag.BARRIER_BLOCKS_MOVE | TileFlag.BARRIER_BLOCKS_FLUID | TileFlag.BRIDGE_FLOOR);
      const shape = getTileShapeAt(world.grid, idx);

      if (!removing && status === BuildingStatus.COMPLETE) {
        if (wsDef.code === "FLOODGATE") {
          if (activeState === 0) {
            nextFlags |=
              TileFlag.BARRIER_BLOCKS_MOVE | TileFlag.BARRIER_BLOCKS_FLUID | TileFlag.BLOCKS_SIGHT;
          } else if (shape !== TileShape.SOLID_WALL) {
            nextFlags &= ~TileFlag.BLOCKS_SIGHT;
          }
        } else if (wsDef.code === "DRAWBRIDGE") {
          if (activeState === 0) {
            nextFlags |= TileFlag.BRIDGE_FLOOR;
            if (shape !== TileShape.SOLID_WALL) nextFlags &= ~TileFlag.BLOCKS_SIGHT;
          } else {
            nextFlags |=
              TileFlag.BARRIER_BLOCKS_MOVE | TileFlag.BARRIER_BLOCKS_FLUID | TileFlag.BLOCKS_SIGHT;
          }
        } else if (wsDef.code === "VERTICAL_BARS" || wsDef.code === "FORTIFICATION") {
          if (activeState === 0) {
            nextFlags |= TileFlag.BARRIER_BLOCKS_MOVE;
          }
          if (shape !== TileShape.SOLID_WALL) nextFlags &= ~TileFlag.BLOCKS_SIGHT;
        } else if (wsDef.isDoor) {
          if (activeState === 1) {
            nextFlags |=
              TileFlag.BARRIER_BLOCKS_MOVE | TileFlag.BARRIER_BLOCKS_FLUID | TileFlag.BLOCKS_SIGHT;
          } else if (shape !== TileShape.SOLID_WALL) {
            nextFlags &= ~TileFlag.BLOCKS_SIGHT;
          }
        }
      } else if (shape !== TileShape.SOLID_WALL) {
        nextFlags &= ~TileFlag.BLOCKS_SIGHT;
      }

      if (nextFlags !== prevFlags) {
        setTileFlagsAt(world.grid, idx, nextFlags);
        changedTiles.push(idx);
        if ((nextFlags & TileFlag.BARRIER_BLOCKS_FLUID) !== 0) {
          setTileLiquid(world.grid, x, y, oz, 0, LiquidKind.NONE);
        }
        wakeFluidAt(world, x, y, oz);
      }
    }
  }

  if (changedTiles.length === 0) return;

  // Update WalkableRegion before displacing units/items so adjacent regions are accurate.
  updateRegionsForChangedTiles(
    world.grid,
    world.regions,
    changedTiles,
    makeRegionChangeListener(world),
  );

  // Displace or crush units/items on tiles that became non-walkable.
  for (const idx of changedTiles) {
    if (isTileWalkableAt(world.grid, idx)) continue;
    clearSurfacePlantAndDesignationAt(world, idx, events);
    const x = indexToX(world.grid, idx);
    const y = indexToY(world.grid, idx);
    const z = indexToZ(world.grid, idx);
    const isOpen = getTileShapeAt(world.grid, idx) === TileShape.OPEN_SPACE;
    const safeTile = isOpen
      ? findLowestSupportingFloor(world, x, y, z)
      : findAdjacentWalkableTile(world, idx);

    const uc = world.units.columns;
    for (let rawId = 1; rawId < world.units.nextId; rawId++) {
      const uId = asUnitId(rawId);
      if (getU8(uc.alive, uId) === 0) continue;
      if (asTileIndex(getU32(uc.tileIndex, uId)) !== idx) continue;
      if (safeTile !== null && safeTile !== idx && isTileWalkableAt(world.grid, safeTile)) {
        uc.tileIndex[uId] = safeTile;
        world.units.paths.delete(uId);
        const activeJob = asJobId(getU32(uc.activeJobId, uId));
        if (activeJob !== NO_JOB) {
          cancelJob(world, activeJob, "NO_PATH", events);
        }
      } else {
        killUnit(world, uId, events);
      }
    }

    const items = [...getItemsOnTile(world.placement, idx)];
    for (const itemId of items) {
      if (getU8(world.items.columns.alive, itemId) === 0) continue;
      const count = getU32(world.items.columns.count, itemId);
      const fullyReserved = isItemFullyReserved(world.reservations, itemId, count);
      if (safeTile !== null && safeTile !== idx && isTileWalkableAt(world.grid, safeTile)) {
        mergeOrPlaceItemOnTile(world, itemId, safeTile, NO_REGION, fullyReserved);
      } else {
        for (const rj of getAllReservingJobsForItem(world.reservations, itemId)) {
          if (rj !== NO_JOB) cancelJob(world, rj, "INVALID_TARGET", events);
        }
        consumeItem(world, itemId, 999999);
      }
    }
  }
}

function makeFluidCallbacks(): FluidCallbacks {
  return {
    applyGeometry: applyTileGeometryAndUpdateRegions,
    consumeItem,
    killUnit,
    damageUnitFromHeat(world, unitId, amount, events) {
      const uc = world.units.columns;
      if (getU8(uc.alive, unitId) === 0) return;
      const hp = getU16(uc.hp, unitId);
      if (amount >= hp) {
        killUnit(world, unitId, events);
      } else {
        uc.hp[unitId] = hp - amount;
      }
    },
  };
}

function applyCommand(world: WorldState, cmd: SimCommand, events: SimEvent[]): void {
  switch (cmd.kind) {
    case "DesignateBox": {
      const minX = Math.max(0, Math.min(cmd.x0, cmd.x1));
      const maxX = Math.min(world.grid.width - 1, Math.max(cmd.x0, cmd.x1));
      const minY = Math.max(0, Math.min(cmd.y0, cmd.y1));
      const maxY = Math.min(world.grid.height - 1, Math.max(cmd.y0, cmd.y1));
      const minZ = Math.max(0, Math.min(cmd.z0, cmd.z1));
      const maxZ = Math.min(world.grid.depth - 1, Math.max(cmd.z0, cmd.z1));

      for (let z = minZ; z <= maxZ; z++) {
        for (let y = minY; y <= maxY; y++) {
          for (let x = minX; x <= maxX; x++) {
            if (!canDesignateTile(world, x, y, z, cmd.designation)) continue;
            const tileIdx = coordsToIndex(world.grid, x, y, z);
            setTileDesignationAt(world.grid, tileIdx, cmd.designation);
            world.designatedTiles.add(tileIdx);
          }
        }
      }
      break;
    }

    case "CancelDesignation": {
      const minX = Math.max(0, Math.min(cmd.x0, cmd.x1));
      const maxX = Math.min(world.grid.width - 1, Math.max(cmd.x0, cmd.x1));
      const minY = Math.max(0, Math.min(cmd.y0, cmd.y1));
      const maxY = Math.min(world.grid.height - 1, Math.max(cmd.y0, cmd.y1));
      const minZ = Math.max(0, Math.min(cmd.z0, cmd.z1));
      const maxZ = Math.min(world.grid.depth - 1, Math.max(cmd.z0, cmd.z1));

      for (let z = minZ; z <= maxZ; z++) {
        for (let y = minY; y <= maxY; y++) {
          for (let x = minX; x <= maxX; x++) {
            const tileIdx = coordsToIndex(world.grid, x, y, z);
            setTileDesignationAt(world.grid, tileIdx, DesignationFlag.NONE);
            world.designatedTiles.delete(tileIdx);
            const jobId = getReservingJob(world.reservations, ResourceKind.TILE, tileIdx);
            if (jobId !== NO_JOB) {
              cancelJob(world, jobId, "DESIGNATION_CANCELLED", events);
            }
          }
        }
      }
      break;
    }

    case "DesignateConstruct": {
      applyConstructionDesignation(
        world,
        cmd.x,
        cmd.y,
        cmd.z,
        cmd.constructKind,
        cmd.prioritySeal === true,
        events,
      );
      break;
    }

    case "DesignateConstructBox": {
      const minX = Math.max(0, Math.min(cmd.x0, cmd.x1));
      const maxX = Math.min(world.grid.width - 1, Math.max(cmd.x0, cmd.x1));
      const minY = Math.max(0, Math.min(cmd.y0, cmd.y1));
      const maxY = Math.min(world.grid.height - 1, Math.max(cmd.y0, cmd.y1));
      const minZ = Math.max(0, Math.min(cmd.z0, cmd.z1));
      const maxZ = Math.min(world.grid.depth - 1, Math.max(cmd.z0, cmd.z1));
      const prioritySeal = cmd.prioritySeal === true;
      const designatedInBox: TileIndex[] = [];

      for (let z = minZ; z <= maxZ; z++) {
        for (let y = minY; y <= maxY; y++) {
          for (let x = minX; x <= maxX; x++) {
            applyConstructionDesignation(world, x, y, z, cmd.constructKind, prioritySeal, events);
            const tileIdx = coordsToIndex(world.grid, x, y, z);
            if (world.constructions.has(tileIdx)) {
              designatedInBox.push(tileIdx);
            }
          }
        }
      }
      if (designatedInBox.length > STAGING_TILE_MIN_BLUEPRINT_TILES) {
        createAutoStagingTileForBlueprint(world, designatedInBox, minX, maxX, minY, maxY, minZ);
      }
      break;
    }

    case "CancelConstruct": {
      if (!inBounds(world.grid, cmd.x, cmd.y, cmd.z)) break;
      const tileIdx = coordsToIndex(world.grid, cmd.x, cmd.y, cmd.z);
      world.constructions.delete(tileIdx);
      pruneStagingTilesForCompletedBlueprintTile(world, tileIdx);
      setTilePrioritySealAt(world.grid, tileIdx, false);
      const jobId = getReservingJob(world.reservations, ResourceKind.TILE, tileIdx);
      if (jobId !== NO_JOB && getU8(world.jobs.columns.kind, jobId) === JobKind.CONSTRUCT_TERRAIN) {
        cancelJob(world, jobId, "DESIGNATION_CANCELLED", events);
      }
      wakeAdjacentAquifers(world, cmd.x, cmd.y, cmd.z);
      break;
    }

    case "SpawnDebugEntity": {
      if (!inBounds(world.grid, cmd.x, cmd.y, cmd.z)) return;
      if (cmd.entityKind === "DWARF") {
        if (!isTileWalkable(world.grid, cmd.x, cmd.y, cmd.z)) return;
        const uId = spawnUnit(
          world,
          world.dwarfCreatureTypeId,
          cmd.x,
          cmd.y,
          cmd.z,
          cmd.laborMask,
          {
            ...(cmd.onlyAssignedLabors !== undefined
              ? { onlyAssignedLabors: cmd.onlyAssignedLabors }
              : {}),
          },
        );
        if (cmd.combatSkill !== undefined) {
          world.units.columns.skillCombat[uId] = Math.max(0, Math.min(100, cmd.combatSkill | 0));
        }
        if (cmd.tacticsSkill !== undefined) {
          world.units.columns.skillTactics[uId] = Math.max(0, Math.min(100, cmd.tacticsSkill | 0));
        }
      } else if (cmd.entityKind === "RAIDER") {
        if (!isTileWalkable(world.grid, cmd.x, cmd.y, cmd.z)) return;
        const uId = spawnUnit(
          world,
          world.raiderCreatureTypeId,
          cmd.x,
          cmd.y,
          cmd.z,
          LABOR_BIT_COMBAT,
          {
            faction: UnitFaction.HOSTILE,
          },
        );
        if (cmd.combatSkill !== undefined) {
          world.units.columns.skillCombat[uId] = Math.max(0, Math.min(100, cmd.combatSkill | 0));
        }
        if (cmd.tacticsSkill !== undefined) {
          world.units.columns.skillTactics[uId] = Math.max(0, Math.min(100, cmd.tacticsSkill | 0));
        }
      } else if (
        cmd.entityKind === "SHEEP" ||
        cmd.entityKind === "COW" ||
        cmd.entityKind === "POULTRY"
      ) {
        if (!isTileWalkable(world.grid, cmd.x, cmd.y, cmd.z)) return;
        const cType = requireCreatureTypeId(world.raws, cmd.entityKind);
        spawnUnit(world, cType, cmd.x, cmd.y, cmd.z, 0, {
          faction: UnitFaction.LIVESTOCK,
        });
      } else {
        const defaultMat: Record<
          Exclude<DebugEntityKind, "DWARF" | "RAIDER" | "SHEEP" | "COW" | "POULTRY">,
          string
        > = {
          PICK: "IRON",
          BOULDER: "GRANITE",
          LOG: "OAK_WOOD",
          PLANT: "PLUMP_HELMET",
          SEED: "PLUMP_HELMET",
          DRINK: "DWARVEN_WINE",
          MEAL: "MUSHROOM_STEW",
          BED: "OAK_WOOD",
          TABLE: "OAK_WOOD",
          CHAIR: "OAK_WOOD",
          DOOR: "OAK_WOOD",
          BAR: "IRON",
          BLOCK: "GRANITE",
          FUEL: "CHARCOAL",
          ASH: "ASH",
          LYE: "LYE",
          TALLOW: "TALLOW",
          SOAP_BAR: "SOAP",
          SAND: "SILICA_SAND",
          GLASS_GOODS: "GREEN_GLASS",
          GLASS_WINDOW: "GREEN_GLASS",
          MECHANISM: "GRANITE",
          CAGE: "OAK_WOOD",
          SWORD: "STEEL",
          WAR_HAMMER: "STEEL",
          HELM: "STEEL",
          BREASTPLATE: "STEEL",
          GAUNTLETS: "STEEL",
          GREAVES: "STEEL",
          THREAD: "CAVE_SILK",
          CLOTH: "CAVE_SILK",
          SPLINT: "OAK_WOOD",
          TRACTION_BENCH: "OAK_WOOD",
          CHEST: "OAK_WOOD",
          COIN: "GOLD",
          ROAST: "ROAST_MEAT",
          FINE_TUNIC: "WOOL",
          CRAFT_GOOD: "GRANITE",
          ROUGH_GEM: "EMERALD",
          CUT_GEM: "EMERALD",
          ARTIFACT: "GOLD",
          MILK_BUCKET: "MILK",
          WOOL_FLEECE: "WOOL",
          EGG: "EGG_MAT",
          STATUE: "LIMESTONE",
          SHIELD: "STEEL",
          CROSSBOW: "OAK_WOOD",
          BOLT: "IRON",
          WARHORN: "LIMESTONE",
          POLEARM: "STEEL",
          AXE: "IRON",
          WHEELBARROW: "OAK_WOOD",
          HANDCART: "OAK_WOOD",
          MINECART: "OAK_WOOD",
        };
        const mat = requireMaterialId(world.raws, cmd.materialCode ?? defaultMat[cmd.entityKind]);
        const itemType = requireItemTypeId(world.raws, cmd.entityKind);
        const typeDef = getItemTypeDef(world.raws, itemType);
        spawnOrMergeItemOnTile(
          world,
          itemType,
          mat,
          typeDef.stackable ? (cmd.count ?? 1) : 1,
          cmd.x,
          cmd.y,
          cmd.z,
          cmd.quality ?? ItemQuality.STANDARD,
        );
      }
      break;
    }

    case "CreateStockpile": {
      createStockpile(
        world.stockpiles,
        world.grid,
        world.raws,
        cmd.x0,
        cmd.y0,
        cmd.z0,
        cmd.x1,
        cmd.y1,
        cmd.z1,
        cmd.presetCode,
        cmd.maxStacksPerTile ?? 1,
      );
      break;
    }

    case "ResizeStockpile": {
      if (cmd.mode === "ADD") {
        addBoxToStockpile(
          world.stockpiles,
          world.grid,
          cmd.stockpileId,
          cmd.x0,
          cmd.y0,
          cmd.z0,
          cmd.x1,
          cmd.y1,
          cmd.z1,
        );
      } else {
        removeBoxFromStockpile(
          world.stockpiles,
          world.grid,
          cmd.stockpileId,
          cmd.x0,
          cmd.y0,
          cmd.z0,
          cmd.x1,
          cmd.y1,
          cmd.z1,
        );
      }
      break;
    }

    case "SetStockpileFilter": {
      if (isStockpileAlive(world.stockpiles, cmd.stockpileId)) {
        world.stockpiles.filtersByStockpile.set(
          cmd.stockpileId,
          buildStockpileFilterPreset(world.raws, cmd.presetCode, cmd.customItemCodes),
        );
      }
      break;
    }

    case "CopyStockpileSettings": {
      copyStockpileSettings(world.stockpiles, cmd.sourceId, cmd.targetId);
      break;
    }

    case "DeleteStockpile": {
      deleteStockpile(world.stockpiles, cmd.stockpileId);
      break;
    }

    case "SetStockpileDesiredCount": {
      setStockpileDesiredCount(world.stockpiles, cmd.stockpileId, cmd.desiredCount);
      break;
    }

    case "CreateZone": {
      const zoneId = createZone(
        world.zones,
        cmd.role,
        cmd.ownerUnitId ?? NO_UNIT,
        cmd.initialRent ?? 0,
      );
      addBoxToZone(world.zones, world.grid, zoneId, cmd.x0, cmd.y0, cmd.z0, cmd.x1, cmd.y1, cmd.z1);
      if (
        cmd.role === ZoneRole.BEDROOM &&
        cmd.initialRent === undefined &&
        world.economy.policy.enabled
      ) {
        world.zones.columns.rent[zoneId] = computeBedroomBaseRent(world, zoneId);
      }
      break;
    }

    case "ResizeZone": {
      if (cmd.mode === "ADD") {
        addBoxToZone(
          world.zones,
          world.grid,
          cmd.zoneId,
          cmd.x0,
          cmd.y0,
          cmd.z0,
          cmd.x1,
          cmd.y1,
          cmd.z1,
        );
      } else {
        removeBoxFromZone(
          world.zones,
          world.grid,
          cmd.zoneId,
          cmd.x0,
          cmd.y0,
          cmd.z0,
          cmd.x1,
          cmd.y1,
          cmd.z1,
        );
      }
      break;
    }

    case "FloodFillZone": {
      const tiles = floodFillRoom(
        world.grid,
        (tileIdx) => isDoorBuildingTile(world.buildings, world.raws, tileIdx),
        cmd.x,
        cmd.y,
        cmd.z,
        cmd.maxTiles ?? 256,
      );
      if (tiles.length > 0) {
        const zoneId = createZone(
          world.zones,
          cmd.role,
          cmd.ownerUnitId ?? NO_UNIT,
          cmd.initialRent ?? 0,
        );
        addTilesToZone(world.zones, zoneId, tiles);
        if (
          cmd.role === ZoneRole.BEDROOM &&
          cmd.initialRent === undefined &&
          world.economy.policy.enabled
        ) {
          world.zones.columns.rent[zoneId] = computeBedroomBaseRent(world, zoneId);
        }
      }
      break;
    }

    case "AssignZoneOwner": {
      if (isZoneAlive(world.zones, cmd.zoneId)) {
        world.zones.columns.ownerUnitId[cmd.zoneId] = cmd.ownerUnitId;
      }
      break;
    }

    case "DeleteZone": {
      deleteZone(world.zones, cmd.zoneId);
      break;
    }

    case "PlaceBuilding": {
      const wsId = world.raws.workshopTypeIdByCode[cmd.workshopCode];
      if (wsId === undefined) return;
      const wsDef = getWorkshopTypeDef(world.raws, wsId);
      const resizable = wsDef.kind === "FARM_PLOT" || wsDef.code === "DRAWBRIDGE";
      const width = resizable ? Math.max(1, cmd.width ?? wsDef.width) : wsDef.width;
      const height = resizable ? Math.max(1, cmd.height ?? wsDef.height) : wsDef.height;
      const reqSmooth = cmd.requiresSmoothedFloor ?? wsDef.requiresSmoothedFloor;
      const allowOpenSpace = buildingAllowsOpenSpace(wsDef.code);
      createBuildingRecord(
        world.buildings,
        world.grid,
        wsId,
        cmd.x,
        cmd.y,
        cmd.z,
        width,
        height,
        wsDef.buildTicks,
        reqSmooth,
        allowOpenSpace,
        cmd.direction ?? 0,
      );
      break;
    }

    case "CancelBuilding": {
      const jobId = getReservingJob(world.reservations, ResourceKind.BUILDING, cmd.buildingId);
      if (jobId !== NO_JOB) {
        cancelJob(world, jobId, "INVALID_TARGET", events);
      }
      if (isBuildingAlive(world.buildings, cmd.buildingId)) {
        const owner = asUnitId(getU32(world.buildings.columns.ownerUnitId, cmd.buildingId));
        if (owner !== NO_UNIT && owner < world.units.nextId) {
          if (asBuildingId(getU32(world.units.columns.hospitalBedId, owner)) === cmd.buildingId) {
            world.units.columns.hospitalBedId[owner] = NO_BUILDING;
          }
        }
        syncBarrierTileFlagsAndRegions(world, cmd.buildingId, events, true);
        removeLinksForBuilding(world.links, cmd.buildingId);

        const wsTypeId = asWorkshopTypeId(
          getU16(world.buildings.columns.workshopTypeId, cmd.buildingId),
        );
        const status = getU8(world.buildings.columns.status, cmd.buildingId) as BuildingStatus;
        const bOx = getU16(world.buildings.columns.originX, cmd.buildingId);
        const bOy = getU16(world.buildings.columns.originY, cmd.buildingId);
        const bOz = getU16(world.buildings.columns.originZ, cmd.buildingId);
        const wasSupport =
          status === BuildingStatus.COMPLETE &&
          ((world.timberPropWorkshopTypeId !== NO_WORKSHOP_TYPE &&
            wsTypeId === world.timberPropWorkshopTypeId) ||
            (world.masonryPillarWorkshopTypeId !== NO_WORKSHOP_TYPE &&
              wsTypeId === world.masonryPillarWorkshopTypeId));
        if (wsTypeId === world.embarkWagonWorkshopTypeId && status === BuildingStatus.COMPLETE) {
          const center = getBuildingCenterTile(world.buildings, world.grid, cmd.buildingId);
          const rawMat = asMaterialId(getU16(world.buildings.columns.materialId, cmd.buildingId));
          const matId = rawMat !== MAT_AIR ? rawMat : world.oakWoodMaterialId;
          spawnOrMergeItemOnTile(
            world,
            world.logItemTypeId,
            matId,
            4,
            indexToX(world.grid, center),
            indexToY(world.grid, center),
            indexToZ(world.grid, center),
          );
        }
        if (status === BuildingStatus.COMPLETE) {
          handleAltarDestroyed(world, cmd.buildingId, events);
        }
        cleanupMinecartRoutesForBuilding(world, cmd.buildingId, events, MINECART_ITEM_CALLBACKS);
        removeBuildingRecord(world.buildings, world.grid, cmd.buildingId);
        wakeGasAt(world, bOx, bOy, bOz);
        if (wasSupport) {
          checkRoofStressAround(world, bOx, bOy, bOz, events);
        }
        break;
      }
      cleanupMinecartRoutesForBuilding(world, cmd.buildingId, events, MINECART_ITEM_CALLBACKS);
      removeBuildingRecord(world.buildings, world.grid, cmd.buildingId);
      break;
    }

    case "ToggleBuildingSuspend": {
      if (isBuildingAlive(world.buildings, cmd.buildingId)) {
        world.buildings.columns.userSuspended[cmd.buildingId] = cmd.suspended ? 1 : 0;
        const curStatus = getU8(world.buildings.columns.status, cmd.buildingId) as BuildingStatus;
        if (cmd.suspended && curStatus === BuildingStatus.PLANNED_READY) {
          world.buildings.columns.status[cmd.buildingId] = BuildingStatus.PLANNED_SUSPENDED;
          events.push({
            kind: "BuildingPlanStatusChanged",
            tick: world.tick,
            buildingId: cmd.buildingId,
            status: BuildingStatus.PLANNED_SUSPENDED,
          });
        }
      }
      break;
    }

    case "QueueWorkshopReaction": {
      if (!isBuildingAlive(world.buildings, cmd.buildingId)) return;
      const reactionId = world.raws.reactionIdByCode[cmd.reactionCode];
      if (reactionId === undefined) return;
      const wsTypeId = asWorkshopTypeId(
        getU16(world.buildings.columns.workshopTypeId, cmd.buildingId),
      );
      const rDef = getReactionDef(world.raws, reactionId);
      if (rDef.workshopTypeId !== wsTypeId) return;
      enqueueBuildingReaction(world.buildings, cmd.buildingId, {
        reactionId,
        repeat: cmd.repeat ?? false,
        workOrderId: NO_WORK_ORDER,
      });
      break;
    }

    case "AddWorkOrder": {
      const reactionId = world.raws.reactionIdByCode[cmd.reactionCode];
      if (reactionId === undefined) return;
      const conds = [];
      for (const c of cmd.conditions) {
        const itemTypeId = world.raws.itemTypeIdByCode[c.itemCode];
        if (itemTypeId === undefined) return;
        conds.push({ itemTypeId, op: c.op, threshold: c.threshold });
      }
      addWorkOrder(world.workOrders, reactionId, cmd.batchSize, conds);
      break;
    }

    case "RemoveWorkOrder": {
      removeWorkOrder(world.workOrders, cmd.workOrderId);
      break;
    }

    case "ToggleWorkOrder": {
      setWorkOrderEnabled(world.workOrders, cmd.workOrderId, cmd.enabled);
      break;
    }

    case "SetUnitLabor": {
      const uc = world.units.columns;
      for (const upd of cmd.updates) {
        if (upd.unitId <= NO_UNIT || upd.unitId >= world.units.nextId) continue;
        if (getU8(uc.alive, upd.unitId) === 0) continue;
        uc.laborMask[upd.unitId] = upd.laborMask >>> 0;
        if (upd.onlyAssignedLabors !== undefined) {
          uc.onlyAssignedLabors[upd.unitId] = upd.onlyAssignedLabors ? 1 : 0;
        }
      }
      break;
    }

    case "SpawnRaid": {
      const opts: SpawnRaidOptions = {
        ...(cmd.objective !== undefined ? { objective: cmd.objective } : {}),
        ...(cmd.sapperCount !== undefined ? { sapperCount: cmd.sapperCount } : {}),
        ...(cmd.weaponTier !== undefined ? { weaponTier: cmd.weaponTier } : {}),
        ...(cmd.armorCoveragePct !== undefined ? { armorCoveragePct: cmd.armorCoveragePct } : {}),
        ...(cmd.supplyIntegrityPct !== undefined
          ? { supplyIntegrityPct: cmd.supplyIntegrityPct }
          : {}),
      };
      spawnRaidOnEdge(world, Math.max(1, cmd.count | 0), cmd.edge ?? "NORTH", cmd.z, opts);
      break;
    }

    case "LinkBuildings": {
      if (
        isBuildingAlive(world.buildings, cmd.triggerId) &&
        isBuildingAlive(world.buildings, cmd.targetId)
      ) {
        addMechanismLink(world.links, cmd.triggerId, cmd.targetId);
      }
      break;
    }

    case "PullLever": {
      if (
        isBuildingAlive(world.buildings, cmd.buildingId) &&
        getU8(world.buildings.columns.status, cmd.buildingId) === BuildingStatus.COMPLETE
      ) {
        const wsId = asWorkshopTypeId(
          getU16(world.buildings.columns.workshopTypeId, cmd.buildingId),
        );
        if (wsId === world.leverWorkshopTypeId) {
          world.buildings.columns.pullRequested[cmd.buildingId] = 1;
        }
      }
      break;
    }

    case "ConfigurePressurePlate": {
      if (isBuildingAlive(world.buildings, cmd.buildingId)) {
        const bc = world.buildings.columns;
        bc.plateMode[cmd.buildingId] = cmd.mode;
        if (cmd.minWeight !== undefined) bc.plateMinWeight[cmd.buildingId] = cmd.minWeight;
        if (cmd.minFluid !== undefined) bc.plateMinFluid[cmd.buildingId] = cmd.minFluid;
        if (cmd.maxFluid !== undefined) bc.plateMaxFluid[cmd.buildingId] = cmd.maxFluid;
        if (cmd.hostileOnly !== undefined) {
          bc.plateHostileOnly[cmd.buildingId] = cmd.hostileOnly ? 1 : 0;
        }
      }
      break;
    }

    case "SetBuildingActive": {
      if (
        isBuildingAlive(world.buildings, cmd.buildingId) &&
        getU8(world.buildings.columns.status, cmd.buildingId) === BuildingStatus.COMPLETE
      ) {
        const nextState = cmd.active ? 1 : 0;
        world.buildings.columns.activeState[cmd.buildingId] = nextState;
        syncBarrierTileFlagsAndRegions(world, cmd.buildingId, events);
        events.push({
          kind: "MechanismToggled",
          tick: world.tick,
          buildingId: cmd.buildingId,
          activeState: nextState,
        });
      }
      break;
    }

    case "ConfigureFluidEndpoint": {
      if (!inBounds(world.grid, cmd.x, cmd.y, cmd.z)) break;
      const tileIdx = coordsToIndex(world.grid, cmd.x, cmd.y, cmd.z);
      if (cmd.mode === "CLEAR") {
        world.fluidEndpoints.delete(tileIdx);
      } else {
        const lKind = cmd.liquidKind ?? LiquidKind.WATER;
        world.fluidEndpoints.set(tileIdx, { kind: lKind, mode: cmd.mode });
        wakeFluidAt(world, cmd.x, cmd.y, cmd.z);
      }
      break;
    }

    case "SpawnLiquid": {
      if (!inBounds(world.grid, cmd.x, cmd.y, cmd.z)) break;
      setWorldLiquid(world, cmd.x, cmd.y, cmd.z, cmd.depth, cmd.liquidKind);
      break;
    }

    case "SetSurfaceFreeze": {
      if (world.surfaceFreezeActive !== cmd.active) {
        world.surfaceFreezeActive = cmd.active;
        for (let z = 0; z < world.grid.depth; z++) {
          for (let y = 0; y < world.grid.height; y++) {
            for (let x = 0; x < world.grid.width; x++) {
              const idx = coordsToIndex(world.grid, x, y, z);
              if ((getTileFlagsAt(world.grid, idx) & TileFlag.OUTSIDE) !== 0) {
                world.activeTempTiles.add(idx);
              }
            }
          }
        }
      }
      break;
    }

    case "CreateSquad": {
      createSquad(world.squads, cmd.name);
      break;
    }

    case "AssignSquadMember": {
      if (
        !isSquadAlive(world.squads, cmd.squadId) ||
        cmd.unitId <= NO_UNIT ||
        cmd.unitId >= world.units.nextId ||
        getU8(world.units.columns.alive, cmd.unitId) === 0
      ) {
        break;
      }
      const prevSquad = getU16(world.units.columns.squadId, cmd.unitId) as SquadId;
      if (prevSquad !== NO_SQUAD) {
        removeMemberFromSquad(world.squads, prevSquad, cmd.unitId);
      }
      if (addMemberToSquad(world.squads, cmd.squadId, cmd.unitId)) {
        world.units.columns.squadId[cmd.unitId] = cmd.squadId;
        world.units.columns.laborMask[cmd.unitId] =
          getU32(world.units.columns.laborMask, cmd.unitId) | LABOR_BIT_COMBAT;
      }
      break;
    }

    case "SetSquadSchedule": {
      const sq = world.squads.entries.get(cmd.squadId);
      if (sq === undefined || !sq.alive) break;
      sq.schedule = cmd.schedule;
      if (
        cmd.stationX !== undefined &&
        cmd.stationY !== undefined &&
        cmd.stationZ !== undefined &&
        inBounds(world.grid, cmd.stationX, cmd.stationY, cmd.stationZ)
      ) {
        sq.stationTile = coordsToIndex(world.grid, cmd.stationX, cmd.stationY, cmd.stationZ);
      }
      break;
    }

    case "SetSquadUniform": {
      const sq = world.squads.entries.get(cmd.squadId);
      if (sq === undefined || !sq.alive) break;
      const slots: UniformSlotSpec[] = [];
      for (const s of cmd.slots) {
        const itId = world.raws.itemTypeIdByCode[s.itemCode];
        if (itId === undefined) continue;
        const matId =
          s.materialCode !== undefined ? world.raws.materialIdByCode[s.materialCode] : undefined;
        slots.push({
          itemTypeId: itId,
          ...(matId !== undefined ? { materialId: matId } : {}),
        });
      }
      sq.uniform = slots;
      break;
    }

    case "SetSquadDoctrine": {
      const sq = world.squads.entries.get(cmd.squadId);
      if (sq === undefined || !sq.alive) break;
      if (cmd.leash !== undefined) sq.leash = cmd.leash;
      if (cmd.leashRadius !== undefined) sq.leashRadius = Math.max(0, cmd.leashRadius | 0);
      if (cmd.formation !== undefined) sq.formation = cmd.formation;
      if (cmd.facingDx !== undefined) sq.facingDx = Math.sign(cmd.facingDx);
      if (cmd.facingDy !== undefined) sq.facingDy = Math.sign(cmd.facingDy);
      if (cmd.rotateFatigueThreshold !== undefined) {
        sq.reservePolicy.rotateFatigueThreshold = Math.max(1, cmd.rotateFatigueThreshold | 0);
      }
      if (cmd.rotateWoundedRatioPct !== undefined) {
        sq.reservePolicy.rotateWoundedRatioPct = Math.max(
          1,
          Math.min(100, cmd.rotateWoundedRatioPct | 0),
        );
      }
      if (cmd.reserveSquadId !== undefined) {
        sq.reservePolicy.reserveSquadId = cmd.reserveSquadId;
      }
      sq.nextThinkTick = world.tick;
      break;
    }

    case "AddRelation": {
      if (
        cmd.actorUnitId <= NO_UNIT ||
        cmd.actorUnitId >= world.units.nextId ||
        getU8(world.units.columns.alive, cmd.actorUnitId) === 0
      ) {
        break;
      }
      if (
        cmd.target.kind === "UNIT" &&
        (cmd.target.unitId <= NO_UNIT ||
          cmd.target.unitId >= world.units.nextId ||
          getU8(world.units.columns.alive, cmd.target.unitId) === 0 ||
          cmd.target.unitId === cmd.actorUnitId)
      ) {
        break;
      }
      let watchTile: TileIndex | null = null;
      if (
        cmd.watchX !== undefined &&
        cmd.watchY !== undefined &&
        cmd.watchZ !== undefined &&
        inBounds(world.grid, cmd.watchX, cmd.watchY, cmd.watchZ)
      ) {
        watchTile = coordsToIndex(world.grid, cmd.watchX, cmd.watchY, cmd.watchZ);
      }
      addRelation(world.relations, {
        kind: cmd.relationKind,
        actorUnitId: cmd.actorUnitId,
        target: cmd.target,
        ...(cmd.leashTiles !== undefined ? { leashTiles: cmd.leashTiles } : {}),
        ...(cmd.alertSquadId !== undefined ? { alertSquadId: cmd.alertSquadId } : {}),
        ...(cmd.alertAction !== undefined ? { alertAction: cmd.alertAction } : {}),
        ...(cmd.requireWarhornCrossZ !== undefined
          ? { requireWarhornCrossZ: cmd.requireWarhornCrossZ }
          : {}),
        ...(cmd.supplyItemCode !== undefined ? { supplyItemCode: cmd.supplyItemCode } : {}),
        watchTile,
      });
      break;
    }

    case "RemoveRelation": {
      removeRelation(world.relations, cmd.relationId);
      break;
    }

    case "ExileUnit": {
      exileUnit(world, cmd.unitId, events, true);
      break;
    }

    case "SetEconomyPolicy": {
      const p = world.economy.policy;
      const prevEnabled = p.enabled;
      if (cmd.autoActivate !== undefined) p.autoActivate = cmd.autoActivate;
      if (cmd.autoActivateMinPop !== undefined) {
        p.autoActivateMinPop = Math.max(1, cmd.autoActivateMinPop | 0);
      }
      if (cmd.basicWage !== undefined) p.wageByLaborTier.BASIC = Math.max(1, cmd.basicWage | 0);
      if (cmd.skilledWage !== undefined) {
        p.wageByLaborTier.SKILLED = Math.max(1, cmd.skilledWage | 0);
      }
      if (cmd.expertWage !== undefined) p.wageByLaborTier.EXPERT = Math.max(1, cmd.expertWage | 0);
      if (cmd.salesTaxBps !== undefined) {
        p.salesTaxBps = Math.max(0, Math.min(5000, cmd.salesTaxBps | 0));
      }
      if (cmd.rentTaxBps !== undefined) {
        p.rentTaxBps = Math.max(0, Math.min(5000, cmd.rentTaxBps | 0));
      }
      if (cmd.nobleStipend !== undefined) {
        p.nobleStipend = Math.max(0, Math.min(500, cmd.nobleStipend | 0));
      }
      if (cmd.soldierStipend !== undefined) {
        p.soldierStipend = Math.max(0, Math.min(500, cmd.soldierStipend | 0));
      }
      if (cmd.enabled === true && !prevEnabled) {
        activateEconomy(world, events);
      } else if (cmd.enabled === false) {
        p.enabled = false;
      }
      break;
    }

    case "SetZoneRent": {
      if (isZoneAlive(world.zones, cmd.zoneId)) {
        world.zones.columns.rent[cmd.zoneId] = Math.max(0, cmd.rent | 0);
      }
      break;
    }

    case "SetItemStockFlags": {
      const mask = cmd.flags & 0x07;
      const applyToItem = (itemId: ItemId): void => {
        if (itemId <= NO_ITEM || itemId >= world.items.nextId) return;
        if (getU8(world.items.columns.alive, itemId) === 0) return;
        const cur = getU8(world.items.columns.stockFlags, itemId);
        const next = cmd.mode === "SET" ? mask : cmd.mode === "ADD" ? cur | mask : cur & ~mask;
        world.items.columns.stockFlags[itemId] = next & 0x07;
        if ((next & RESTRICTED_SHOP_MASK) !== 0) {
          for (const rj of getAllReservingJobsForItem(world.reservations, itemId)) {
            if (getU8(world.jobs.columns.kind, rj) === JobKind.SHOP_LUXURY) {
              cancelJob(world, rj, "INVALID_TARGET", events);
            }
          }
        }
      };

      if (cmd.itemId !== undefined) {
        applyToItem(cmd.itemId);
      } else if (
        cmd.x0 !== undefined &&
        cmd.y0 !== undefined &&
        cmd.z0 !== undefined &&
        cmd.x1 !== undefined &&
        cmd.y1 !== undefined &&
        cmd.z1 !== undefined
      ) {
        const minX = Math.max(0, Math.min(cmd.x0, cmd.x1));
        const maxX = Math.min(world.grid.width - 1, Math.max(cmd.x0, cmd.x1));
        const minY = Math.max(0, Math.min(cmd.y0, cmd.y1));
        const maxY = Math.min(world.grid.height - 1, Math.max(cmd.y0, cmd.y1));
        const minZ = Math.max(0, Math.min(cmd.z0, cmd.z1));
        const maxZ = Math.min(world.grid.depth - 1, Math.max(cmd.z0, cmd.z1));
        for (let z = minZ; z <= maxZ; z++) {
          for (let y = minY; y <= maxY; y++) {
            for (let x = minX; x <= maxX; x++) {
              const tileIdx = coordsToIndex(world.grid, x, y, z);
              for (const itemId of [...getItemsOnTile(world.placement, tileIdx)]) {
                applyToItem(itemId);
              }
            }
          }
        }
      }
      break;
    }

    case "AssignNobleRole": {
      const uc = world.units.columns;
      if (
        cmd.unitId > NO_UNIT &&
        cmd.unitId < world.units.nextId &&
        getU8(uc.alive, cmd.unitId) === 1 &&
        getU8(uc.faction, cmd.unitId) === UnitFaction.CITIZEN
      ) {
        uc.nobleRole[cmd.unitId] = cmd.nobleRole;
      }
      break;
    }

    case "TriggerStrangeMood": {
      triggerUnitStrangeMood(world, cmd.unitId, cmd.materialTags, (uId) => {
        const aj = asJobId(getU32(world.units.columns.activeJobId, uId));
        if (aj !== NO_JOB) cancelJob(world, aj, "INVALID_TARGET", events);
      });
      break;
    }

    case "SpawnCaravanArrival": {
      // Prefer TRADE_ZONE (12), fallback to MARKET (7), fallback to any walkable surface tile.
      let destTile: TileIndex | null = findTradeZoneAnchorTile(world) ?? null;
      if (destTile === null) {
        for (let z = world.grid.depth - 1; z >= 0 && destTile === null; z--) {
          for (let y = 0; y < world.grid.height && destTile === null; y++) {
            for (let x = 0; x < world.grid.width; x++) {
              if (isTileWalkable(world.grid, x, y, z)) {
                destTile = coordsToIndex(world.grid, x, y, z);
                break;
              }
            }
          }
        }
      }
      if (destTile === null) break;
      const dx = indexToX(world.grid, destTile);
      const dy = indexToY(world.grid, destTile);
      const dz = indexToZ(world.grid, destTile);

      const barType = requireItemTypeId(world.raws, "BAR");
      const logType = requireItemTypeId(world.raws, "LOG");
      const swordType = requireItemTypeId(world.raws, "SWORD");
      const ironMat = requireMaterialId(world.raws, "IRON");
      const plantMat = requireMaterialId(world.raws, "PLUMP_HELMET");
      const woodMat = requireMaterialId(world.raws, "OAK_WOOD");
      const graniteMat = requireMaterialId(world.raws, "GRANITE");

      // Spawn 1x1 pack-animal train (strict 1x1 occupancy per contract §6.5).
      const packAnimalUnitIds: UnitId[] = [];
      const packMuleTypeId = world.raws.creatureTypeIdByCode["PACK_MULE"];
      if (packMuleTypeId !== undefined && !cmd.isVassalWagon) {
        const cargoTotal =
          cmd.ironBars +
          cmd.grainPlants +
          cmd.timberLogs +
          cmd.craftGoods +
          cmd.luxuryGoods +
          cmd.weapons;
        const muleCount = Math.max(1, Math.min(3, Math.ceil(cargoTotal / 8)));
        for (let m = 0; m < muleCount; m++) {
          const muleId = spawnUnit(world, packMuleTypeId, dx, dy, dz, 0, {
            faction: UnitFaction.MERCHANT,
          });
          packAnimalUnitIds.push(muleId);
        }
      }

      // Build ledger-backed caravan offer inventory.
      const inventory: CaravanOfferItem[] = [];
      if (cmd.ironBars > 0) {
        inventory.push({
          itemCode: "BAR",
          materialCode: "IRON",
          count: cmd.ironBars,
          baseUnitPrice: 24,
          isExoticLuxury: false,
        });
      }
      if (cmd.grainPlants > 0) {
        inventory.push({
          itemCode: "PLANT",
          materialCode: "PLUMP_HELMET",
          count: cmd.grainPlants,
          baseUnitPrice: 8,
          isExoticLuxury: false,
        });
      }
      if (cmd.timberLogs > 0) {
        inventory.push({
          itemCode: "LOG",
          materialCode: "OAK_WOOD",
          count: cmd.timberLogs,
          baseUnitPrice: 10,
          isExoticLuxury: false,
        });
      }
      if (cmd.craftGoods > 0) {
        inventory.push({
          itemCode: "CRAFT_GOOD",
          materialCode: "GRANITE",
          count: cmd.craftGoods,
          baseUnitPrice: 20,
          isExoticLuxury: true,
        });
      }
      if (cmd.luxuryGoods > 0) {
        inventory.push({
          itemCode: "FINE_TUNIC",
          materialCode: "WOOL",
          count: cmd.luxuryGoods,
          baseUnitPrice: 26,
          isExoticLuxury: true,
        });
      }
      if (cmd.weapons > 0) {
        inventory.push({
          itemCode: "SWORD",
          materialCode: "IRON",
          count: cmd.weapons,
          baseUnitPrice: 45,
          isExoticLuxury: false,
        });
      }

      const hasTradeZone = isTileInZoneRole(world, destTile, ZoneRole.TRADE_ZONE);
      const visitingCaravan: VisitingCaravan | null = !cmd.isVassalWagon
        ? {
            caravanId: cmd.caravanId,
            factionId: cmd.factionId,
            originNodeId: cmd.originNodeId,
            packAnimalUnitIds,
            anchorTile: destTile,
            arrivedTick: world.tick,
            departAtTick: world.tick + TICKS_PER_DAY * 3,
            treatyModifierBps: cmd.treatyModifierBps ?? 10000,
            coinBudget: cmd.coinBudget,
            manifestSigned: false,
            brokerUnitId: NO_UNIT,
            inventory,
            isPilgrim: cmd.isPilgrim ?? false,
            settled: false,
          }
        : null;

      if (visitingCaravan !== null) {
        world.trade.activeCaravans.push(visitingCaravan);
      }

      // If TRADE_ZONE is active and standing trade policies exist, auto-settle without human clicks!
      if (visitingCaravan !== null && hasTradeZone && world.trade.policiesByClass.size > 0) {
        const autoSettled = tryAutoSettleCaravanByPolicies(
          world,
          visitingCaravan,
          (itemCode, matId, tileIdx, count) => {
            const itType = requireItemTypeId(world.raws, itemCode);
            return spawnOrMergeItemOnTile(
              world,
              itType,
              matId,
              count,
              indexToX(world.grid, tileIdx),
              indexToY(world.grid, tileIdx),
              indexToZ(world.grid, tileIdx),
            );
          },
          (itemId) => {
            const cnt = getU32(world.items.columns.count, itemId);
            consumeItem(world, itemId, cnt);
          },
          events,
        );
        if (autoSettled) {
          break;
        }
      }

      // If TRADE_ZONE is used without auto-settle, keep caravan inventory for interactive
      // ExecuteTradeManifest / citizen shopping; otherwise preserve legacy immediate drop/settle.
      if (hasTradeZone && visitingCaravan !== null) {
        break;
      }

      if (cmd.ironBars > 0) {
        spawnOrMergeItemOnTile(world, barType, ironMat, cmd.ironBars, dx, dy, dz);
      }
      if (cmd.grainPlants > 0) {
        spawnOrMergeItemOnTile(world, world.plantItemTypeId, plantMat, cmd.grainPlants, dx, dy, dz);
      }
      if (cmd.timberLogs > 0) {
        spawnOrMergeItemOnTile(world, logType, woodMat, cmd.timberLogs, dx, dy, dz);
      }
      for (let i = 0; i < cmd.craftGoods; i++) {
        spawnOrMergeItemOnTile(world, world.craftGoodItemTypeId, graniteMat, 1, dx, dy, dz);
      }
      for (let i = 0; i < cmd.luxuryGoods; i++) {
        spawnOrMergeItemOnTile(
          world,
          world.fineTunicItemTypeId,
          world.woolMaterialId,
          1,
          dx,
          dy,
          dz,
        );
      }
      for (let i = 0; i < cmd.weapons; i++) {
        spawnOrMergeItemOnTile(world, swordType, ironMat, 1, dx, dy, dz);
      }

      let exportedCrafts = 0;
      let exportedWeapons = 0;
      let exportedTimber = 0;
      let exportedIron = 0;
      let exportedLuxury = 0;
      let exportedValue = 0;
      const importedValue =
        cmd.ironBars * 12 +
        cmd.grainPlants * 5 +
        cmd.timberLogs * 6 +
        cmd.craftGoods * 16 +
        cmd.luxuryGoods * 22 +
        cmd.weapons * 28;

      if (!cmd.isVassalWagon) {
        const toConsume: { itemId: ItemId; count: number }[] = [];
        for (let rawId = 1; rawId < world.items.nextId; rawId++) {
          const itemId = asItemId(rawId);
          if (getU8(world.items.columns.alive, itemId) === 0) continue;
          if (getU16(world.items.columns.artifactId, itemId) !== 0) continue;
          if (getItemLocationKind(world.placement, itemId) !== LocationKind.ON_TILE) continue;
          if (hasAnyItemReservation(world.reservations, itemId)) continue;
          if ((getU8(world.items.columns.stockFlags, itemId) & ItemStockFlag.FOR_EXPORT) === 0) {
            continue;
          }
          const cnt = getU32(world.items.columns.count, itemId);
          const code = getItemTypeDef(
            world.raws,
            asItemTypeId(getU16(world.items.columns.itemTypeId, itemId)),
          ).code;
          if (code === "CRAFT_GOOD" || code === "GLASS_GOODS" || code === "STATUE") {
            exportedCrafts += cnt;
            exportedValue += cnt * 16;
          } else if (code === "SWORD" || code === "WAR_HAMMER") {
            exportedWeapons += cnt;
            exportedValue += cnt * 28;
          } else if (code === "LOG" || code === "BLOCK") {
            exportedTimber += cnt;
            exportedValue += cnt * 6;
          } else if (code === "BAR" || code === "BOULDER") {
            exportedIron += cnt;
            exportedValue += cnt * 12;
          } else {
            exportedLuxury += cnt;
            exportedValue += cnt * 18;
          }
          toConsume.push({ itemId, count: cnt });
        }
        for (const entry of toConsume) {
          consumeItem(world, entry.itemId, entry.count);
        }
        const delta = Math.min(cmd.coinBudget, exportedValue) - Math.floor(importedValue * 0.5);
        world.economy.fortressTreasury = Math.max(0, world.economy.fortressTreasury + delta);
        if (visitingCaravan !== null) {
          visitingCaravan.settled = true;
        }
      }

      events.push({
        kind: "FortCaravanSettled",
        tick: world.tick,
        caravanId: cmd.caravanId,
        factionId: cmd.factionId,
        originNodeId: cmd.originNodeId,
        exportedCrafts,
        exportedWeapons,
        exportedTimber,
        exportedIron,
        exportedLuxury,
        exportedValue,
        importedValue,
      });
      break;
    }

    case "MaterializeSiege": {
      const candidates: { x: number; y: number; z: number }[] = [];
      for (let z = world.grid.depth - 1; z >= 0 && candidates.length === 0; z--) {
        for (let x = 0; x < world.grid.width; x++) {
          if (isTileWalkable(world.grid, x, 0, z)) candidates.push({ x, y: 0, z });
        }
        for (let y = 1; y < world.grid.height - 1; y++) {
          if (isTileWalkable(world.grid, 0, y, z)) candidates.push({ x: 0, y, z });
        }
      }
      if (candidates.length === 0) {
        for (let z = world.grid.depth - 1; z >= 0 && candidates.length === 0; z--) {
          for (let y = 0; y < world.grid.height && candidates.length < 8; y++) {
            for (let x = 0; x < world.grid.width && candidates.length < 8; x++) {
              if (isTileWalkable(world.grid, x, y, z)) candidates.push({ x, y, z });
            }
          }
        }
      }
      if (candidates.length === 0) break;

      const swordType = requireItemTypeId(world.raws, "SWORD");
      const helmType = requireItemTypeId(world.raws, "HELM");
      const chestType = requireItemTypeId(world.raws, "BREASTPLATE");
      const matCode =
        cmd.weaponTier === "STEEL" ? "STEEL" : cmd.weaponTier === "IRON" ? "IRON" : "COPPER";
      const troopMat = requireMaterialId(world.raws, matCode);
      const genMat = requireMaterialId(world.raws, cmd.generalWeaponMaterial);
      const equipUnit = (
        uId: UnitId,
        itemType: ItemTypeId,
        matId: MaterialId,
        quality: number,
        px: number,
        py: number,
        pz: number,
      ): void => {
        const itId = spawnOrMergeItemOnTile(world, itemType, matId, 1, px, py, pz, quality);
        const reg = getTileRegion(world.regions, coordsToIndex(world.grid, px, py, pz));
        placeItemEquippedByUnit(world.placement, itId, itemType, uId, reg);
      };

      const pickType = requireItemTypeId(world.raws, "PICK");
      const troopCount = Math.max(1, cmd.troopCount | 0);
      const memberIds: UnitId[] = [];
      const scoutIds: UnitId[] = [];
      const sapperIds: UnitId[] = [];
      const scoutTarget = Math.max(1, Math.min(2, Math.floor(troopCount / 4)));
      const sapperTarget = troopCount >= 4 ? Math.max(1, Math.floor(troopCount / 5)) : 0;

      for (let i = 0; i < troopCount; i++) {
        const pos = candidates[nextInt(world.prng, candidates.length)];
        if (pos === undefined) continue;
        const uId = spawnUnit(
          world,
          world.raiderCreatureTypeId,
          pos.x,
          pos.y,
          pos.z,
          LABOR_BIT_COMBAT,
          {
            faction: UnitFaction.HOSTILE,
          },
        );
        memberIds.push(uId);
        if (scoutIds.length < scoutTarget) {
          scoutIds.push(uId);
        } else if (sapperIds.length < sapperTarget) {
          sapperIds.push(uId);
          equipUnit(uId, pickType, troopMat, 0, pos.x, pos.y, pos.z);
        }
        if (cmd.supplyIntegrityPct >= 30) {
          equipUnit(
            uId,
            swordType,
            troopMat,
            cmd.weaponTier === "STEEL" ? 2 : 0,
            pos.x,
            pos.y,
            pos.z,
          );
        }
        if (cmd.armorCoveragePct >= 50) {
          equipUnit(
            uId,
            helmType,
            troopMat,
            cmd.weaponTier === "STEEL" ? 2 : 0,
            pos.x,
            pos.y,
            pos.z,
          );
        }
        if (cmd.armorCoveragePct >= 75) {
          equipUnit(
            uId,
            chestType,
            troopMat,
            cmd.weaponTier === "STEEL" ? 2 : 0,
            pos.x,
            pos.y,
            pos.z,
          );
        }
      }

      const gPos = candidates[0];
      let generalUnitId: UnitId = NO_UNIT;
      if (gPos !== undefined) {
        generalUnitId = spawnUnit(
          world,
          world.raiderCreatureTypeId,
          gPos.x,
          gPos.y,
          gPos.z,
          LABOR_BIT_COMBAT,
          { faction: UnitFaction.HOSTILE },
        );
        world.units.columns.hp[generalUnitId] = 180;
        world.units.columns.maxHp[generalUnitId] = 180;
        world.units.columns.skillCombat[generalUnitId] = Math.min(20, cmd.generalMartialSkill);
        world.units.columns.skillTactics[generalUnitId] = Math.min(20, cmd.generalMartialSkill);
        equipUnit(
          generalUnitId,
          swordType,
          genMat,
          cmd.generalWeaponQuality,
          gPos.x,
          gPos.y,
          gPos.z,
        );
        equipUnit(
          generalUnitId,
          chestType,
          genMat,
          cmd.generalArmorQuality,
          gPos.x,
          gPos.y,
          gPos.z,
        );
        equipUnit(generalUnitId, helmType, genMat, cmd.generalArmorQuality, gPos.x, gPos.y, gPos.z);
        memberIds.push(generalUnitId);
      }

      if (gPos !== undefined && memberIds.length > 0) {
        const sId = world.tactical.nextSiegeId++;
        world.tactical.sieges.set(sId, {
          id: sId,
          armyId: cmd.armyId,
          factionId: cmd.factionId,
          phase: "SCOUT_PROBE",
          objective: "BREACH_FORT",
          weaponTier: cmd.weaponTier,
          armorCoveragePct: cmd.armorCoveragePct,
          supplyIntegrityPct: cmd.supplyIntegrityPct,
          generalUnitId,
          initialStrength: memberIds.length,
          casualties: 0,
          morale: 100,
          phaseEnteredTick: world.tick,
          nextThinkTick: world.tick,
          retreatTile: coordsToIndex(world.grid, gPos.x, gPos.y, gPos.z),
          targetVipUnitId: NO_UNIT,
          memberIds,
          scoutIds,
          sapperIds,
          lostContactTiles: [],
        });
      }

      events.push({
        kind: "SiegeMaterialized",
        tick: world.tick,
        armyId: cmd.armyId,
        factionId: cmd.factionId,
        originNodeId: cmd.originNodeId,
        generalUnitId,
        generalVipId: cmd.generalVipId,
        troopCount,
        weaponTier: cmd.weaponTier,
      });
      break;
    }

    case "ArriveMigrants": {
      let spawnTile: TileIndex | null = null;
      for (let z = world.grid.depth - 1; z >= 0 && spawnTile === null; z--) {
        for (let y = 0; y < world.grid.height && spawnTile === null; y++) {
          for (let x = 0; x < world.grid.width; x++) {
            if (isTileWalkable(world.grid, x, y, z)) {
              spawnTile = coordsToIndex(world.grid, x, y, z);
              break;
            }
          }
        }
      }
      if (spawnTile === null) break;
      const sx = indexToX(world.grid, spawnTile);
      const sy = indexToY(world.grid, spawnTile);
      const sz = indexToZ(world.grid, spawnTile);
      const count = Math.max(1, Math.min(12, cmd.count | 0));
      for (let i = 0; i < count; i++) {
        spawnUnit(
          world,
          world.dwarfCreatureTypeId,
          sx,
          sy,
          sz,
          LABOR_BIT_HAULING | LABOR_BIT_CONSTRUCTION,
        );
      }
      events.push({
        kind: "MigrantsArrived",
        tick: world.tick,
        count,
        originNodeId: cmd.originNodeId,
      });
      break;
    }

    case "ArriveTavernVisitor": {
      let spawnTile: TileIndex | null = null;
      for (const [zId, tiles] of world.zones.tilesByZone) {
        if (!isZoneAlive(world.zones, zId)) continue;
        if (getU8(world.zones.columns.role, zId) !== ZoneRole.TAVERN) continue;
        for (const tIdx of tiles) {
          if (
            isTileWalkable(
              world.grid,
              indexToX(world.grid, tIdx),
              indexToY(world.grid, tIdx),
              indexToZ(world.grid, tIdx),
            )
          ) {
            spawnTile = tIdx;
            break;
          }
        }
        if (spawnTile !== null) break;
      }
      if (spawnTile === null) {
        for (let z = world.grid.depth - 1; z >= 0 && spawnTile === null; z--) {
          for (let y = 0; y < world.grid.height && spawnTile === null; y++) {
            for (let x = 0; x < world.grid.width; x++) {
              if (isTileWalkable(world.grid, x, y, z)) {
                spawnTile = coordsToIndex(world.grid, x, y, z);
                break;
              }
            }
          }
        }
      }
      if (spawnTile !== null) {
        const vx = indexToX(world.grid, spawnTile);
        const vy = indexToY(world.grid, spawnTile);
        const vz = indexToZ(world.grid, spawnTile);
        const vId = spawnUnit(world, world.dwarfCreatureTypeId, vx, vy, vz, 0);
        recordThought(world, vId, ThoughtKind.TAVERN_ROUND, 10, 1600);
        if (cmd.covertRole !== undefined && cmd.covertRole !== "NONE") {
          registerInfiltrator(world, vId, cmd.vipId, cmd.covertRole, cmd.originNodeId);
        } else {
          recordHearthHospitality(world);
        }
      }
      let cheered = 0;
      for (let rawId = 1; rawId < world.units.nextId && cheered < 3; rawId++) {
        const uId = asUnitId(rawId);
        if (getU8(world.units.columns.alive, uId) === 0) continue;
        if (getU8(world.units.columns.faction, uId) !== UnitFaction.CITIZEN) continue;
        recordThought(world, uId, ThoughtKind.TAVERN_ROUND, 10, 1600);
        cheered++;
      }
      events.push({
        kind: "VisitorArrived",
        tick: world.tick,
        vipId: cmd.vipId,
        visitorName: cmd.visitorName,
        originNodeId: cmd.originNodeId,
      });
      break;
    }

    case "DispatchFortExpedition": {
      const needed = Math.max(0, cmd.blocksInvested ?? 0);
      if (needed > 0) {
        const blockType = requireItemTypeId(world.raws, "BLOCK");
        const boulderType = requireItemTypeId(world.raws, "BOULDER");
        let remaining = needed;
        const consumeList: { itemId: ItemId; take: number }[] = [];
        for (let rawId = 1; rawId < world.items.nextId && remaining > 0; rawId++) {
          const itemId = asItemId(rawId);
          if (getU8(world.items.columns.alive, itemId) === 0) continue;
          if (getItemLocationKind(world.placement, itemId) !== LocationKind.ON_TILE) continue;
          const cnt = getU32(world.items.columns.count, itemId);
          const avail = getAvailableItemCount(world.reservations, itemId, cnt);
          if (avail <= 0) continue;
          const itType = getU16(world.items.columns.itemTypeId, itemId);
          if (itType !== blockType && itType !== boulderType) continue;
          const take = Math.min(avail, remaining);
          consumeList.push({ itemId, take });
          remaining -= take;
        }
        if (remaining > 0) break;
        for (const c of consumeList) {
          consumeItem(world, c.itemId, c.take);
          syncItemFreeIndex(world, c.itemId);
        }
      }
      events.push({
        kind: "FortExpeditionLaunched",
        tick: world.tick,
        mission: cmd.mission,
        targetNodeId: cmd.targetNodeId,
        ...(cmd.targetEdgeId !== undefined ? { targetEdgeId: cmd.targetEdgeId } : {}),
        squadSize: Math.max(1, cmd.squadSize),
        blocksInvested: needed,
        ...(cmd.outpostKind !== undefined ? { outpostKind: cmd.outpostKind } : {}),
      });
      break;
    }

    case "ReceiveExpeditionReturn": {
      let destTile: TileIndex | null = null;
      for (const [zId, tiles] of world.zones.tilesByZone) {
        if (!isZoneAlive(world.zones, zId)) continue;
        if (getU8(world.zones.columns.role, zId) !== ZoneRole.MARKET) continue;
        const first = tiles.values().next().value;
        if (first !== undefined && isTileWalkableAt(world.grid, first)) {
          destTile = first;
          break;
        }
      }
      if (destTile === null) {
        for (let z = world.grid.depth - 1; z >= 0 && destTile === null; z--) {
          for (let y = 0; y < world.grid.height && destTile === null; y++) {
            for (let x = 0; x < world.grid.width; x++) {
              if (isTileWalkable(world.grid, x, y, z)) {
                destTile = coordsToIndex(world.grid, x, y, z);
                break;
              }
            }
          }
        }
      }
      if (destTile !== null) {
        const dx = indexToX(world.grid, destTile);
        const dy = indexToY(world.grid, destTile);
        const dz = indexToZ(world.grid, destTile);
        if (cmd.ironOre > 0) {
          spawnOrMergeItemOnTile(
            world,
            requireItemTypeId(world.raws, "BOULDER"),
            requireMaterialId(world.raws, "HEMATITE"),
            cmd.ironOre,
            dx,
            dy,
            dz,
          );
        }
        if (cmd.timberLogs > 0) {
          spawnOrMergeItemOnTile(
            world,
            requireItemTypeId(world.raws, "LOG"),
            requireMaterialId(world.raws, "OAK_WOOD"),
            cmd.timberLogs,
            dx,
            dy,
            dz,
          );
        }
        if (cmd.grainPlants > 0) {
          spawnOrMergeItemOnTile(
            world,
            world.plantItemTypeId,
            requireMaterialId(world.raws, "PLUMP_HELMET"),
            cmd.grainPlants,
            dx,
            dy,
            dz,
          );
        }
        if (cmd.roughGems > 0) {
          spawnOrMergeItemOnTile(
            world,
            requireItemTypeId(world.raws, "ROUGH_GEM"),
            requireMaterialId(world.raws, "EMERALD"),
            cmd.roughGems,
            dx,
            dy,
            dz,
          );
        }
        for (let i = 0; i < cmd.craftGoods; i++) {
          spawnOrMergeItemOnTile(
            world,
            world.craftGoodItemTypeId,
            requireMaterialId(world.raws, "GRANITE"),
            1,
            dx,
            dy,
            dz,
          );
        }
      }
      events.push({
        kind: "ExpeditionLootReceived",
        tick: world.tick,
        expeditionId: cmd.expeditionId,
        targetNodeId: cmd.targetNodeId,
      });
      break;
    }

    case "SetCautiousExcavation": {
      world.tactical.cautiousExcavation = cmd.enabled;
      break;
    }

    case "SetStockpileFlags": {
      setStockpileFlags(world.stockpiles, cmd.stockpileId, cmd.flags, cmd.mode ?? "SET");
      break;
    }

    case "SetTradePolicy": {
      applySetTradePolicy(
        world,
        cmd.itemClass,
        cmd.autoExportAbove,
        cmd.autoImportBelow,
        cmd.maxImportPrice,
        cmd.autoApprove,
      );
      break;
    }

    case "ExecuteTradeManifest": {
      executeTradeManifestInternal(
        world,
        cmd.caravanId,
        cmd.exportItemIds,
        cmd.importOffers,
        cmd.settleMode ?? "CASH",
        (itemCode, matId, tileIdx, count) => {
          const itType = requireItemTypeId(world.raws, itemCode);
          return spawnOrMergeItemOnTile(
            world,
            itType,
            matId,
            count,
            indexToX(world.grid, tileIdx),
            indexToY(world.grid, tileIdx),
            indexToZ(world.grid, tileIdx),
          );
        },
        (itemId) => {
          const cnt = getU32(world.items.columns.count, itemId);
          consumeItem(world, itemId, cnt);
        },
        events,
      );
      break;
    }

    case "PostImportOrder": {
      applyPostImportOrder(world, cmd.itemCode, cmd.count, cmd.maxUnitPrice, cmd.bonusBps, events);
      break;
    }

    case "IssueFine": {
      applyIssueFine(world, cmd.unitId, cmd.amount, cmd.reason, cmd.penalHauls, events);
      break;
    }

    case "CreateMinecartRoute": {
      createMinecartRoute(world, cmd, events);
      break;
    }

    case "RemoveMinecartRoute": {
      removeMinecartRoute(world, cmd.routeId, events, MINECART_ITEM_CALLBACKS);
      break;
    }

    default:
      assertNever(cmd);
  }
}

function evaluateBuildingPlans(world: WorldState, events: SimEvent[]): void {
  const bc = world.buildings.columns;
  for (let rawId = 1; rawId < world.buildings.nextId; rawId++) {
    const bId = asBuildingId(rawId);
    if (getU8(bc.alive, bId) === 0) continue;
    const status = getU8(bc.status, bId) as BuildingStatus;
    if (status !== BuildingStatus.PLANNED_SUSPENDED && status !== BuildingStatus.PLANNED_READY) {
      continue;
    }
    if (getU8(bc.userSuspended, bId) === 1) {
      if (status !== BuildingStatus.PLANNED_SUSPENDED) {
        bc.status[bId] = BuildingStatus.PLANNED_SUSPENDED;
        events.push({
          kind: "BuildingPlanStatusChanged",
          tick: world.tick,
          buildingId: bId,
          status: BuildingStatus.PLANNED_SUSPENDED,
        });
      }
      continue;
    }

    const wsTypeId = asWorkshopTypeId(getU16(bc.workshopTypeId, bId));
    const wsDef = getWorkshopTypeDef(world.raws, wsTypeId);
    const ox = getU16(bc.originX, bId);
    const oy = getU16(bc.originY, bId);
    const oz = getU16(bc.originZ, bId);
    const w = getU8(bc.width, bId);
    const h = getU8(bc.height, bId);
    const reqSmooth = getU8(bc.requiresSmoothedFloor, bId) === 1;

    const allowOpenSpace = buildingAllowsOpenSpace(wsDef.code);
    let tilesOk = true;
    for (let dy = 0; dy < h && tilesOk; dy++) {
      for (let dx = 0; dx < w && tilesOk; dx++) {
        const x = ox + dx;
        const y = oy + dy;
        if (!inBounds(world.grid, x, y, oz)) {
          tilesOk = false;
          break;
        }
        const walkable = isTileWalkable(world.grid, x, y, oz);
        const openOk =
          allowOpenSpace && getTileShape(world.grid, x, y, oz) === TileShape.OPEN_SPACE;
        if (!walkable && !openOk) {
          tilesOk = false;
          break;
        }
        const idx = coordsToIndex(world.grid, x, y, oz);
        if (reqSmooth && (getTileFlagsAt(world.grid, idx) & TileFlag.SMOOTHED) === 0) {
          tilesOk = false;
          break;
        }
        if (wsDef.requiresSoilOrMud) {
          const mat = getTileMaterialAt(world.grid, idx);
          const matDef = getMaterialDef(world.raws, mat);
          const spatter = getTileSpatterAt(world.grid, idx);
          if (matDef.materialClass !== "SOIL" && spatter !== SpatterFlag.MUD) {
            tilesOk = false;
            break;
          }
        }
      }
    }

    let matsOk = true;
    if (tilesOk && wsDef.buildItemCount > 0) {
      const anchor = allowOpenSpace
        ? getBuildingWorkAnchorTile(world.buildings, world.grid, bId)
        : getBuildingCenterTile(world.buildings, world.grid, bId);
      const regionId = anchor !== null ? getTileRegion(world.regions, anchor) : NO_REGION;
      if (regionId === NO_REGION) {
        matsOk = false;
      } else {
        matsOk = false;
        for (const itemTypeId of wsDef.buildItemTypeIds) {
          const freeIds = getFreeItemsInRegion(world.placement, itemTypeId, regionId);
          let avail = 0;
          for (const id of freeIds) {
            avail += getU32(world.items.columns.count, id);
            if (avail >= wsDef.buildItemCount) {
              matsOk = true;
              break;
            }
          }
          if (matsOk) break;
        }
      }
    }

    const nextStatus =
      tilesOk && matsOk ? BuildingStatus.PLANNED_READY : BuildingStatus.PLANNED_SUSPENDED;
    if (nextStatus !== status) {
      bc.status[bId] = nextStatus;
      events.push({
        kind: "BuildingPlanStatusChanged",
        tick: world.tick,
        buildingId: bId,
        status: nextStatus,
      });
    }
  }
}

function stepMechanicalLinks(world: WorldState, events: SimEvent[]): void {
  const pending = world.links.pendingToggles;
  if (pending.length === 0) return;

  for (let i = 0; i < pending.length; ) {
    const item = pending[i];
    if (item === undefined || item.executeTick > world.tick) {
      i++;
      continue;
    }
    pending.splice(i, 1);
    const bId = item.targetId;
    if (!isBuildingAlive(world.buildings, bId)) continue;
    if (getU8(world.buildings.columns.status, bId) !== BuildingStatus.COMPLETE) continue;
    const curState = getU8(world.buildings.columns.activeState, bId);
    const nextState = item.desiredState === -1 ? (curState === 0 ? 1 : 0) : item.desiredState & 1;
    if (nextState !== curState) {
      world.buildings.columns.activeState[bId] = nextState;
      syncBarrierTileFlagsAndRegions(world, bId, events);
      events.push({
        kind: "MechanismToggled",
        tick: world.tick,
        buildingId: bId,
        activeState: nextState,
      });
    }
  }
}

function stepPressurePlatesAndTraps(world: WorldState, events: SimEvent[]): void {
  const bc = world.buildings.columns;
  const uc = world.units.columns;

  // Build quick map of alive units by tile only when plates/traps exist.
  let hasPlatesOrTraps = false;
  for (let rawId = 1; rawId < world.buildings.nextId; rawId++) {
    if (getU8(bc.alive, rawId) === 0 || getU8(bc.status, rawId) !== BuildingStatus.COMPLETE) {
      continue;
    }
    const wsId = asWorkshopTypeId(getU16(bc.workshopTypeId, rawId));
    if (
      wsId === world.plateWorkshopTypeId ||
      wsId === world.weaponTrapWorkshopTypeId ||
      wsId === world.cageTrapWorkshopTypeId
    ) {
      hasPlatesOrTraps = true;
      break;
    }
  }
  if (!hasPlatesOrTraps) return;

  const unitsByTile = new Map<TileIndex, UnitId[]>();
  for (let rawU = 1; rawU < world.units.nextId; rawU++) {
    const uId = asUnitId(rawU);
    if (getU8(uc.alive, uId) === 0) continue;
    const t = asTileIndex(getU32(uc.tileIndex, uId));
    let list = unitsByTile.get(t);
    if (list === undefined) {
      list = [];
      unitsByTile.set(t, list);
    }
    list.push(uId);
  }

  for (let rawId = 1; rawId < world.buildings.nextId; rawId++) {
    const bId = asBuildingId(rawId);
    if (getU8(bc.alive, bId) === 0 || getU8(bc.status, bId) !== BuildingStatus.COMPLETE) {
      continue;
    }
    const wsId = asWorkshopTypeId(getU16(bc.workshopTypeId, bId));
    const ox = getU16(bc.originX, bId);
    const oy = getU16(bc.originY, bId);
    const oz = getU16(bc.originZ, bId);
    const tileIdx = coordsToIndex(world.grid, ox, oy, oz);

    if (wsId === world.plateWorkshopTypeId) {
      const mode = getU8(bc.plateMode, bId) as PlateMode;
      if (mode === PlateMode.NONE) continue;
      let unitMatched = false;
      if (mode === PlateMode.UNIT_WEIGHT || mode === PlateMode.BOTH) {
        const minW = getU16(bc.plateMinWeight, bId);
        const hostileOnly = getU8(bc.plateHostileOnly, bId) === 1;
        const onTile = unitsByTile.get(tileIdx);
        if (onTile !== undefined) {
          for (const uId of onTile) {
            if (hostileOnly && getU8(uc.faction, uId) !== UnitFaction.HOSTILE) continue;
            // Citizens weigh 60, raiders weigh 50 (simple deterministic unit weight).
            const weight = getU8(uc.faction, uId) === UnitFaction.HOSTILE ? 50 : 60;
            if (weight >= minW) {
              unitMatched = true;
              break;
            }
          }
        }
      }
      let fluidMatched = false;
      if (mode === PlateMode.FLUID_DEPTH || mode === PlateMode.BOTH) {
        const depth = getTileLiquid(world.grid, ox, oy, oz);
        const minF = getU8(bc.plateMinFluid, bId);
        const maxF = getU8(bc.plateMaxFluid, bId);
        if (depth >= minF && depth <= maxF) {
          fluidMatched = true;
        }
      }
      const triggered =
        mode === PlateMode.UNIT_WEIGHT
          ? unitMatched
          : mode === PlateMode.FLUID_DEPTH
            ? fluidMatched
            : unitMatched && fluidMatched;
      const prev = getU8(bc.plateTriggered, bId) === 1;
      if (triggered !== prev) {
        bc.plateTriggered[bId] = triggered ? 1 : 0;
        const targets = world.links.linksByTrigger.get(bId);
        if (targets !== undefined) {
          for (const tid of targets) {
            scheduleTargetToggle(world.links, tid, world.tick + MECHANICAL_DELAY_TICKS, -1);
          }
        }
      }
    } else if (wsId === world.weaponTrapWorkshopTypeId || wsId === world.cageTrapWorkshopTypeId) {
      if (getU8(bc.trapArmed, bId) === 0) continue;
      const onTile = unitsByTile.get(tileIdx);
      if (onTile === undefined) continue;
      let victim: UnitId = NO_UNIT;
      for (const uId of onTile) {
        if (getU8(uc.alive, uId) === 1 && getU8(uc.faction, uId) === UnitFaction.HOSTILE) {
          victim = uId;
          break;
        }
      }
      if (victim === NO_UNIT) continue;

      if (wsId === world.weaponTrapWorkshopTypeId) {
        const matId = asMaterialId(getU16(bc.materialId, bId));
        const safeMat = matId === MAT_AIR ? requireMaterialId(world.raws, "IRON") : matId;
        events.push({
          kind: "TrapTriggered",
          tick: world.tick,
          buildingId: bId,
          victimUnitId: victim,
          trapKind: "WEAPON",
        });
        resolveCombatStrike(
          world,
          null,
          victim,
          events,
          {
            killUnit,
            cancelActiveJob(w, uId, ev) {
              const aj = asJobId(getU32(w.units.columns.activeJobId, uId));
              if (aj !== NO_JOB) cancelJob(w, aj, "INVALID_TARGET", ev);
            },
          },
          safeMat,
        );
        // Fog-fair: only record trap tile if victim survived OR an ally has LOS.
        recordWitnessedHazard(world, UnitFaction.HOSTILE, tileIdx, 90, victim, false);
      } else {
        // Fog-fair: check witness before removing victim from alive units.
        recordWitnessedHazard(world, UnitFaction.HOSTILE, tileIdx, 90, victim, false);
        registerLostScoutContact(world, victim, tileIdx);
        removeUnitFromSieges(world, victim, true);
        cleanupRelationsForUnit(world.relations, victim);
        // Cage trap captures hostile cleanly and releases all reservations.
        const aj = asJobId(getU32(uc.activeJobId, victim));
        if (aj !== NO_JOB) cancelJob(world, aj, "INVALID_TARGET", events);
        const rj = getReservingJob(world.reservations, ResourceKind.UNIT, victim);
        if (rj !== NO_JOB) cancelJob(world, rj, "INVALID_TARGET", events);
        const vsq = getU16(uc.squadId, victim) as SquadId;
        if (vsq !== NO_SQUAD) {
          removeMemberFromSquad(world.squads, vsq, victim);
          uc.squadId[victim] = NO_SQUAD;
        }
        uc.hospitalBedId[victim] = NO_BUILDING;
        uc.moodState[victim] = MoodState.NONE;
        world.moods.requestsByUnit.delete(victim);
        for (let rawZ = 1; rawZ < world.zones.nextId; rawZ++) {
          if (
            getU8(world.zones.columns.alive, rawZ) === 1 &&
            getU32(world.zones.columns.ownerUnitId, rawZ) === victim
          ) {
            world.zones.columns.ownerUnitId[rawZ] = NO_UNIT;
          }
        }
        dropUnitHeldItems(world, victim);
        uc.alive[victim] = 0;
        uc.status[victim] = UnitStatus.DEAD;
        uc.activeJobId[victim] = NO_JOB;
        world.units.paths.delete(victim);
        const equipped = [...(world.placement.itemsEquippedByUnit.get(victim) ?? [])];
        for (const itemId of equipped) {
          if (getU8(world.items.columns.alive, itemId) === 0) continue;
          mergeOrPlaceItemOnTile(world, itemId, tileIdx, NO_REGION, false);
        }
        bc.trapArmed[bId] = 0;
        bc.cagedUnitId[bId] = victim;
        events.push({
          kind: "TrapTriggered",
          tick: world.tick,
          buildingId: bId,
          victimUnitId: victim,
          trapKind: "CAGE",
        });
      }
    }
  }
}

function stepHospitalRecovery(world: WorldState, events: SimEvent[]): void {
  const uc = world.units.columns;
  const bc = world.buildings.columns;
  for (let rawId = 1; rawId < world.units.nextId; rawId++) {
    const uId = asUnitId(rawId);
    if (getU8(uc.alive, uId) === 0) continue;
    const wounds = getU8(uc.woundFlags, uId);
    if ((wounds & WoundFlag.BLEEDING) !== 0) {
      const bt = getU8(uc.bleedTimer, uId) + 1;
      if (bt >= 25) {
        uc.bleedTimer[uId] = 0;
        const hp = getU16(uc.hp, uId);
        if (hp <= 2) {
          killUnit(world, uId, events);
          continue;
        }
        uc.hp[uId] = hp - 2;
      } else {
        uc.bleedTimer[uId] = bt;
      }
    }
    const mState = getU8(uc.medicalState, uId) as MedicalState;
    if (mState === MedicalState.RECOVERING) {
      const rem = getU16(uc.recoveryTicks, uId);
      if (rem > 1) {
        uc.recoveryTicks[uId] = rem - 1;
      } else {
        uc.recoveryTicks[uId] = 0;
        uc.hp[uId] = getU16(uc.maxHp, uId);
        uc.woundFlags[uId] = WoundFlag.NONE;
        uc.zoneWoundsHead[uId] = WoundFlag.NONE;
        uc.zoneWoundsTorso[uId] = WoundFlag.NONE;
        uc.zoneWoundsArms[uId] = WoundFlag.NONE;
        uc.zoneWoundsLegs[uId] = WoundFlag.NONE;
        uc.bleedTimer[uId] = 0;
        uc.medicalState[uId] = MedicalState.NONE;
        const bedId = asBuildingId(getU32(uc.hospitalBedId, uId));
        uc.hospitalBedId[uId] = NO_BUILDING;
        if (bedId !== NO_BUILDING && isBuildingAlive(world.buildings, bedId)) {
          if (getU32(bc.ownerUnitId, bedId) === uId) {
            bc.ownerUnitId[bedId] = NO_UNIT;
          }
        }
        events.push({
          kind: "PatientRecovered",
          tick: world.tick,
          unitId: uId,
          bedBuildingId: bedId,
        });
      }
    }
  }
}

function stepFarmCropGrowth(world: WorldState): void {
  const bc = world.buildings.columns;
  for (let rawId = 1; rawId < world.buildings.nextId; rawId++) {
    const bId = asBuildingId(rawId);
    if (getU8(bc.alive, bId) === 0) continue;
    if (getU8(bc.status, bId) !== BuildingStatus.COMPLETE) continue;
    const rem = getI32(bc.cropTicksRemaining, bId);
    if (rem > 0) {
      const next = rem - 1;
      bc.cropTicksRemaining[bId] = next;
      if (next === 0) {
        bc.cropReady[bId] = 1;
      }
    }
  }
}

function evaluateWorkOrders(world: WorldState): void {
  if (world.workOrders.entries.size === 0) return;

  // One linear pass to count total alive unreserved items by ItemTypeId.
  const stockCounts = new Map<ItemTypeId, number>();
  for (let rawId = 1; rawId < world.items.nextId; rawId++) {
    const itemId = asItemId(rawId);
    if (getU8(world.items.columns.alive, itemId) === 0) continue;
    if (isResourceReserved(world.reservations, ResourceKind.ITEM, itemId)) continue;
    const typeId = asItemTypeId(getU16(world.items.columns.itemTypeId, itemId));
    const count = getU32(world.items.columns.count, itemId);
    stockCounts.set(typeId, (stockCounts.get(typeId) ?? 0) + count);
  }

  // Group complete workshops by workshopTypeId.
  const workshopsByType = new Map<WorkshopTypeId, BuildingId[]>();
  const bc = world.buildings.columns;
  for (let rawId = 1; rawId < world.buildings.nextId; rawId++) {
    const bId = asBuildingId(rawId);
    if (getU8(bc.alive, bId) === 0) continue;
    if (getU8(bc.status, bId) !== BuildingStatus.COMPLETE) continue;
    const wsId = asWorkshopTypeId(getU16(bc.workshopTypeId, bId));
    let list = workshopsByType.get(wsId);
    if (list === undefined) {
      list = [];
      workshopsByType.set(wsId, list);
    }
    list.push(bId);
  }

  const orderIds = [...world.workOrders.entries.keys()].sort((a, b) => a - b);
  for (const orderId of orderIds) {
    const entry = world.workOrders.entries.get(orderId);
    if (entry === undefined || !entry.alive || !entry.enabled) continue;
    if (!checkWorkOrderConditions(entry, stockCounts)) continue;

    const rDef = getReactionDef(world.raws, entry.reactionId);
    const matchingWs = workshopsByType.get(rDef.workshopTypeId);
    if (matchingWs === undefined || matchingWs.length === 0) continue;

    const existing = countQueuedTasksForWorkOrder(world.buildings, entry.id);
    const toQueue = entry.batchSize - existing;
    for (let i = 0; i < toQueue; i++) {
      const targetWs = matchingWs[i % matchingWs.length];
      if (targetWs !== undefined) {
        enqueueBuildingReaction(world.buildings, targetWs, {
          reactionId: entry.reactionId,
          repeat: false,
          workOrderId: entry.id,
        });
      }
    }
  }
}

function chooseReachableWorkTile(
  world: WorldState,
  fromTile: TileIndex,
  targetTile: TileIndex,
): { readonly workTile: TileIndex; readonly path: TileIndex[] } | null {
  const fromRegion = getTileRegion(world.regions, fromTile);
  if (fromRegion === NO_REGION) return null;

  const candidates = findMiningWorkTiles(world.grid, targetTile);
  const reachable: { tile: TileIndex; dist: number }[] = [];
  for (const wt of candidates) {
    if (getTileRegion(world.regions, wt) === fromRegion) {
      reachable.push({ tile: wt, dist: manhattan3D(world.grid, fromTile, wt) });
    }
  }
  reachable.sort((a, b) => a.dist - b.dist || a.tile - b.tile);
  const limit = Math.min(3, reachable.length);
  let best: { readonly workTile: TileIndex; readonly path: TileIndex[] } | null = null;
  for (let i = 0; i < limit; i++) {
    const cand = reachable[i];
    if (cand === undefined) continue;
    const path = findPath3D(world.grid, world.regions, fromTile, cand.tile, world.pathScratch);
    if (path === null) continue;
    if (best === null || path.length < best.path.length) {
      best = { workTile: cand.tile, path };
    }
  }
  return best;
}

function allocateJob(world: WorldState): JobId {
  const jobId = asJobId(world.jobs.nextId++);
  ensureJobCapacity(world, jobId + 1);
  const jc = world.jobs.columns;
  jc.status[jobId] = JobStatus.ACTIVE;
  jc.step[jobId] = JobStep.NONE;
  jc.unitId[jobId] = NO_UNIT;
  jc.targetTile[jobId] = 0;
  jc.workTile[jobId] = 0;
  jc.toolItemId[jobId] = NO_ITEM;
  jc.designation[jobId] = DesignationFlag.NONE;
  jc.ticksRemaining[jobId] = 1;
  jc.kind[jobId] = JobKind.NONE;
  jc.buildingId[jobId] = NO_BUILDING;
  jc.reactionId[jobId] = NO_REACTION;
  jc.itemId[jobId] = NO_ITEM;
  jc.itemCount[jobId] = 0;
  jc.destTile[jobId] = 0;
  jc.laborBit[jobId] = 0;
  jc.workOrderId[jobId] = NO_WORK_ORDER;
  return jobId;
}

function itemMatchesMaterialFilter(world: WorldState, itemId: ItemId, filter: string): boolean {
  if (filter === "ANY") return true;
  const matId = asMaterialId(getU16(world.items.columns.materialId, itemId));
  const matDef = getMaterialDef(world.raws, matId);
  return matDef.code === filter || matDef.materialClass === filter;
}

function findClosestFreeItemOfTypeInRegion(
  world: WorldState,
  itemTypeId: ItemTypeId,
  regionId: RegionId,
  fromTile: TileIndex,
  minCount = 1,
  materialFilter = "ANY",
  excludeIds?: ReadonlySet<ItemId>,
): ItemId {
  const bucket = world.placement.freeItemsByTypeAndRegion.get(itemTypeId)?.get(regionId);
  if (bucket === undefined || bucket.size === 0) return NO_ITEM;
  let bestId: ItemId = NO_ITEM;
  let bestDist = 0x7fffffff;
  for (const itemId of bucket) {
    if (excludeIds?.has(itemId)) continue;
    if (getU8(world.items.columns.alive, itemId) === 0) continue;
    const avail = getAvailableItemCount(
      world.reservations,
      itemId,
      getU32(world.items.columns.count, itemId),
    );
    if (avail < minCount) continue;
    if (!itemMatchesMaterialFilter(world, itemId, materialFilter)) continue;
    const itemTile = asTileIndex(getItemLocationTarget(world.placement, itemId));
    const d = manhattan3D(world.grid, fromTile, itemTile);
    if (d < bestDist || (d === bestDist && itemId < bestId)) {
      bestDist = d;
      bestId = itemId;
    }
  }
  return bestId;
}

function findClosestFreeCartInRegion(
  world: WorldState,
  regionId: RegionId,
  fromTile: TileIndex,
): ItemId {
  let bestId: ItemId = NO_ITEM;
  let bestDist = 0x7fffffff;
  let bestCap = 0;
  const cartTypes = [world.handcartItemTypeId, world.wheelbarrowItemTypeId] as const;
  for (const cartTypeId of cartTypes) {
    const bucket = world.placement.freeItemsByTypeAndRegion.get(cartTypeId)?.get(regionId);
    if (bucket === undefined || bucket.size === 0) continue;
    const cap = getItemTypeDef(world.raws, cartTypeId).cartCapacity;
    for (const itemId of bucket) {
      if (getU8(world.items.columns.alive, itemId) === 0) continue;
      if (hasAnyItemReservation(world.reservations, itemId)) continue;
      const itemTile = asTileIndex(getItemLocationTarget(world.placement, itemId));
      const d = manhattan3D(world.grid, fromTile, itemTile);
      if (
        d < bestDist ||
        (d === bestDist && (cap > bestCap || (cap === bestCap && itemId < bestId)))
      ) {
        bestDist = d;
        bestCap = cap;
        bestId = itemId;
      }
    }
  }
  return bestId;
}

function isTileInZoneRole(world: WorldState, tileIdx: TileIndex, role: ZoneRole): boolean {
  const zSet = world.zones.zonesByTile.get(tileIdx);
  if (zSet === undefined) return false;
  for (const zId of zSet) {
    if (isZoneAlive(world.zones, zId) && getU8(world.zones.columns.role, zId) === role) {
      return true;
    }
  }
  return false;
}

function isHospitalSupplyItemType(world: WorldState, itemTypeId: ItemTypeId): boolean {
  return (
    itemTypeId === world.threadItemTypeId ||
    itemTypeId === world.clothItemTypeId ||
    itemTypeId === world.splintItemTypeId ||
    itemTypeId === world.soapBarItemTypeId
  );
}

function isTileHospitalChest(world: WorldState, tileIdx: TileIndex): boolean {
  if (!isTileInZoneRole(world, tileIdx, ZoneRole.HOSPITAL)) return false;
  const bId = getBuildingAtTile(world.buildings, tileIdx);
  if (bId === NO_BUILDING || !isBuildingAlive(world.buildings, bId)) return false;
  if (getU8(world.buildings.columns.status, bId) !== BuildingStatus.COMPLETE) return false;
  const wsId = asWorkshopTypeId(getU16(world.buildings.columns.workshopTypeId, bId));
  return getWorkshopTypeDef(world.raws, wsId).code === "CHEST_BUILDING";
}

function findHospitalChestDestination(
  world: WorldState,
  itemId: ItemId,
  regionId: RegionId,
  fromTile: TileIndex,
): TileIndex | null {
  const itemTypeId = asItemTypeId(getU16(world.items.columns.itemTypeId, itemId));
  if (!isHospitalSupplyItemType(world, itemTypeId)) return null;
  const itemTile = asTileIndex(getItemLocationTarget(world.placement, itemId));
  if (isTileHospitalChest(world, itemTile)) return null;

  const bc = world.buildings.columns;
  let bestTile: TileIndex | null = null;
  let bestDist = 0x7fffffff;
  for (let rawId = 1; rawId < world.buildings.nextId; rawId++) {
    const bId = asBuildingId(rawId);
    if (getU8(bc.alive, bId) === 0 || getU8(bc.status, bId) !== BuildingStatus.COMPLETE) {
      continue;
    }
    const wsId = asWorkshopTypeId(getU16(bc.workshopTypeId, bId));
    if (getWorkshopTypeDef(world.raws, wsId).code !== "CHEST_BUILDING") continue;
    const center = getBuildingCenterTile(world.buildings, world.grid, bId);
    if (getTileRegion(world.regions, center) !== regionId) continue;
    if (!isTileInZoneRole(world, center, ZoneRole.HOSPITAL)) continue;
    if (isResourceReserved(world.reservations, ResourceKind.TILE, center)) continue;

    // Count existing stock of this medical item type on the chest tile.
    let have = 0;
    for (const oid of getItemsOnTile(world.placement, center)) {
      if (getU8(world.items.columns.alive, oid) === 0) continue;
      if (asItemTypeId(getU16(world.items.columns.itemTypeId, oid)) === itemTypeId) {
        have += getU32(world.items.columns.count, oid);
      }
    }
    if (have >= 5) continue;
    const d = manhattan3D(world.grid, fromTile, center);
    if (d < bestDist) {
      bestDist = d;
      bestTile = center;
    }
  }
  return bestTile;
}

function isMarketGoodItem(world: WorldState, itemId: ItemId): boolean {
  if (getU8(world.items.columns.alive, itemId) === 0) return false;
  if (getU16(world.items.columns.artifactId, itemId) !== 0) return false;
  if ((getU8(world.items.columns.stockFlags, itemId) & RESTRICTED_SHOP_MASK) !== 0) return false;
  const itemTypeId = asItemTypeId(getU16(world.items.columns.itemTypeId, itemId));
  if (itemTypeId === world.glassGoodsItemTypeId) return true;
  return getItemTypeDef(world.raws, itemTypeId).tags.includes("MARKET_GOOD");
}

function findMarketDestination(
  world: WorldState,
  itemId: ItemId,
  regionId: RegionId,
  fromTile: TileIndex,
): TileIndex | null {
  if (!isMarketGoodItem(world, itemId)) return null;
  const itemTile = asTileIndex(getItemLocationTarget(world.placement, itemId));
  if (isTileInZoneRole(world, itemTile, ZoneRole.MARKET)) return null;

  let bestTile: TileIndex | null = null;
  let bestDist = 0x7fffffff;
  for (const [zId, tiles] of world.zones.tilesByZone) {
    if (!isZoneAlive(world.zones, zId)) continue;
    if (getU8(world.zones.columns.role, zId) !== ZoneRole.MARKET) continue;
    for (const tileIdx of tiles) {
      if (getTileRegion(world.regions, tileIdx) !== regionId) continue;
      if (isResourceReserved(world.reservations, ResourceKind.TILE, tileIdx)) continue;
      if (getItemsOnTile(world.placement, tileIdx).length >= 4) continue;
      const d = manhattan3D(world.grid, fromTile, tileIdx);
      if (d < bestDist || (d === bestDist && (bestTile === null || tileIdx < bestTile))) {
        bestDist = d;
        bestTile = tileIdx;
      }
    }
  }
  return bestTile;
}

interface HaulDestination {
  readonly destTile: TileIndex;
  readonly buildingId: BuildingId;
  readonly isUnreservedDest: boolean;
  readonly maxDeliver?: number;
}

function findLinkedChuteHopper(
  world: WorldState,
  inletId: BuildingId,
): { readonly hopperId: BuildingId; readonly hopperTile: TileIndex } | null {
  if (!isBuildingAlive(world.buildings, inletId)) return null;
  const bc = world.buildings.columns;
  const ox = getU16(bc.originX, inletId);
  const oy = getU16(bc.originY, inletId);
  const oz = getU16(bc.originZ, inletId);
  if (getTileShape(world.grid, ox, oy, oz) !== TileShape.OPEN_SPACE) {
    return null;
  }
  for (let z = oz - 1; z >= 0; z--) {
    const tIdx = coordsToIndex(world.grid, ox, oy, z);
    const bId = getBuildingAtTile(world.buildings, tIdx);
    if (
      bId !== NO_BUILDING &&
      isBuildingAlive(world.buildings, bId) &&
      getU8(bc.status, bId) === BuildingStatus.COMPLETE &&
      asWorkshopTypeId(getU16(bc.workshopTypeId, bId)) === world.chuteHopperWorkshopTypeId
    ) {
      return { hopperId: bId, hopperTile: tIdx };
    }
    if (getTileShape(world.grid, ox, oy, z) !== TileShape.OPEN_SPACE) {
      return null;
    }
  }
  return null;
}

function transferItemDownChute(
  world: WorldState,
  itemId: ItemId,
  inletId: BuildingId,
  fallbackTile: TileIndex,
): void {
  const linked = findLinkedChuteHopper(world, inletId);
  const targetTile = linked !== null ? linked.hopperTile : fallbackTile;
  mergeOrPlaceItemOnTile(world, itemId, targetTile, NO_REGION, false);
}

function resolveWinchHoistShaft(
  world: WorldState,
  hoistId: BuildingId,
): {
  readonly bottomTile: TileIndex;
  readonly topZ: number;
  readonly unloadTile: TileIndex;
} | null {
  if (!isBuildingAlive(world.buildings, hoistId)) return null;
  const bc = world.buildings.columns;
  const ox = getU16(bc.originX, hoistId);
  const oy = getU16(bc.originY, hoistId);
  const oz = getU16(bc.originZ, hoistId);
  const dirs: readonly (readonly [number, number])[] = [
    [-1, 0],
    [1, 0],
    [0, -1],
    [0, 1],
  ];

  const findAdjWalkable = (x: number, y: number, z: number): TileIndex | null => {
    for (const [dx, dy] of dirs) {
      if (
        inBounds(world.grid, x + dx, y + dy, z) &&
        isTileWalkable(world.grid, x + dx, y + dy, z)
      ) {
        return coordsToIndex(world.grid, x + dx, y + dy, z);
      }
    }
    return null;
  };

  // Mode 1: Hoist built at bottom of shaft (scan upward for unload landing).
  const bottomAnchor = getBuildingWorkAnchorTile(world.buildings, world.grid, hoistId);
  if (bottomAnchor !== null) {
    let blockedUp = false;
    let bestTopZ = -1;
    let bestUnload: TileIndex | null = null;
    for (let z = oz + 1; z < world.grid.depth; z++) {
      const shape = getTileShape(world.grid, ox, oy, z);
      if (shape === TileShape.SOLID_WALL) {
        blockedUp = true;
        break;
      }
      if (isTileWalkable(world.grid, ox, oy, z)) {
        bestTopZ = z;
        bestUnload = coordsToIndex(world.grid, ox, oy, z);
        break;
      }
      if (shape === TileShape.OPEN_SPACE) {
        const adj = findAdjWalkable(ox, oy, z);
        if (adj !== null) {
          bestTopZ = z;
          bestUnload = adj;
        }
        continue;
      }
      blockedUp = true;
      break;
    }
    if (!blockedUp && bestUnload !== null && bestTopZ > oz) {
      return { bottomTile: bottomAnchor, topZ: bestTopZ, unloadTile: bestUnload };
    }
  }

  // Mode 2: Hoist crank built at top of shaft (scan downward through OPEN_SPACE for loading floor).
  if (bottomAnchor !== null && oz > 0) {
    for (let z = oz - 1; z >= 0; z--) {
      const shape = getTileShape(world.grid, ox, oy, z);
      if (shape === TileShape.SOLID_WALL) {
        return null;
      }
      if (isTileWalkable(world.grid, ox, oy, z)) {
        return {
          bottomTile: coordsToIndex(world.grid, ox, oy, z),
          topZ: oz,
          unloadTile: bottomAnchor,
        };
      }
      if (shape !== TileShape.OPEN_SPACE) {
        return null;
      }
    }
  }

  return null;
}

function isHoistableItemType(world: WorldState, itemTypeId: ItemTypeId): boolean {
  return (
    itemTypeId === world.blockItemTypeId ||
    itemTypeId === world.boulderItemTypeId ||
    itemTypeId === world.logItemTypeId
  );
}

function stepVerticalLogistics(world: WorldState): void {
  const bNext = world.buildings.nextId;
  if (bNext <= 1) return;
  const bc = world.buildings.columns;
  for (let rawId = 1; rawId < bNext; rawId++) {
    const bId = asBuildingId(rawId);
    if (getU8(bc.alive, bId) === 0) continue;
    if (getU8(bc.status, bId) !== BuildingStatus.COMPLETE) continue;
    const wsTypeId = asWorkshopTypeId(getU16(bc.workshopTypeId, bId));

    if (wsTypeId === world.chuteInletWorkshopTypeId) {
      const linked = findLinkedChuteHopper(world, bId);
      if (linked === null) continue;
      const inletTile = getBuildingCenterTile(world.buildings, world.grid, bId);
      const itemsOnInlet = [...getItemsOnTile(world.placement, inletTile)];
      for (const itemId of itemsOnInlet) {
        if (getU8(world.items.columns.alive, itemId) === 0) continue;
        if (hasAnyItemReservation(world.reservations, itemId)) continue;
        const itType = asItemTypeId(getU16(world.items.columns.itemTypeId, itemId));
        if (itType === world.coinItemTypeId) continue;
        mergeOrPlaceItemOnTile(world, itemId, linked.hopperTile, NO_REGION, false);
      }
      continue;
    }

    if (wsTypeId === world.winchHoistWorkshopTypeId) {
      const rem = getI32(bc.hoistTicksRemaining, bId);
      if (rem > 0) {
        const nextRem = rem - 1;
        bc.hoistTicksRemaining[bId] = nextRem;
        if (nextRem === 0) {
          const shaft = resolveWinchHoistShaft(world, bId);
          if (shaft !== null) {
            const bottomRegion = getTileRegion(world.regions, shaft.bottomTile);
            let remainingCap = WINCH_HOIST_CRATE_CAPACITY;
            const bottomItems = [...getItemsOnTile(world.placement, shaft.bottomTile)];
            for (const itemId of bottomItems) {
              if (remainingCap <= 0) break;
              if (getU8(world.items.columns.alive, itemId) === 0) continue;
              if (hasAnyItemReservation(world.reservations, itemId)) continue;
              const itType = asItemTypeId(getU16(world.items.columns.itemTypeId, itemId));
              if (!isHoistableItemType(world, itType)) continue;
              const curCount = getU32(world.items.columns.count, itemId);
              const take = Math.min(curCount, remainingCap);
              const crateId = splitItemStack(world, itemId, take);
              mergeOrPlaceItemOnTile(world, crateId, shaft.unloadTile, bottomRegion, false);
              remainingCap -= take;
            }
          }
          bc.hoistTargetZ[bId] = 0;
        }
      } else {
        const shaft = resolveWinchHoistShaft(world, bId);
        if (shaft === null) continue;
        const bottomItems = getItemsOnTile(world.placement, shaft.bottomTile);
        let hasCargo = false;
        for (const itemId of bottomItems) {
          if (getU8(world.items.columns.alive, itemId) === 0) continue;
          if (hasAnyItemReservation(world.reservations, itemId)) continue;
          const itType = asItemTypeId(getU16(world.items.columns.itemTypeId, itemId));
          if (isHoistableItemType(world, itType)) {
            hasCargo = true;
            break;
          }
        }
        if (hasCargo) {
          bc.hoistTicksRemaining[bId] = WINCH_HOIST_RAISE_TICKS;
          bc.hoistTargetZ[bId] = shaft.topZ;
        }
      }
    }
  }
}

function stockpileAcceptsItem(
  world: WorldState,
  stockpileId: StockpileId,
  itemId: ItemId,
): boolean {
  const itemTypeId = asItemTypeId(getU16(world.items.columns.itemTypeId, itemId));
  const matId = asMaterialId(getU16(world.items.columns.materialId, itemId));
  const matClass = getMaterialDef(world.raws, matId).materialClass;
  return itemMatchesStockpile(world.stockpiles, stockpileId, itemTypeId, matClass);
}

function countStockpileTotalItems(world: WorldState, stockpileId: StockpileId): number {
  const tiles = world.stockpiles.tilesByStockpile.get(stockpileId);
  if (tiles === undefined) return 0;
  let total = 0;
  for (const tileIdx of tiles) {
    for (const itemId of getItemsOnTile(world.placement, tileIdx)) {
      if (getU8(world.items.columns.alive, itemId) === 0) continue;
      if (!stockpileAcceptsItem(world, stockpileId, itemId)) continue;
      total += getU32(world.items.columns.count, itemId);
    }
  }
  return total;
}

function countStockpileAvailableItems(world: WorldState, stockpileId: StockpileId): number {
  const tiles = world.stockpiles.tilesByStockpile.get(stockpileId);
  if (tiles === undefined) return 0;
  let total = 0;
  for (const tileIdx of tiles) {
    for (const itemId of getItemsOnTile(world.placement, tileIdx)) {
      if (getU8(world.items.columns.alive, itemId) === 0) continue;
      if (!stockpileAcceptsItem(world, stockpileId, itemId)) continue;
      const count = getU32(world.items.columns.count, itemId);
      total += getAvailableItemCount(world.reservations, itemId, count);
    }
  }
  return total;
}

function countInFlightHaulToTile(world: WorldState, targetTile: TileIndex): number {
  let total = 0;
  const jc = world.jobs.columns;
  for (let rawId = 1; rawId < world.jobs.nextId; rawId++) {
    const jId = asJobId(rawId);
    if (getU8(jc.status, jId) !== JobStatus.ACTIVE) continue;
    if (getU8(jc.kind, jId) !== JobKind.HAUL) continue;
    if (asTileIndex(getU32(jc.destTile, jId)) === targetTile) {
      total += getU32(jc.itemCount, jId);
    }
  }
  return total;
}

function countInFlightHaulToStockpile(world: WorldState, stockpileId: StockpileId): number {
  const tiles = world.stockpiles.tilesByStockpile.get(stockpileId);
  if (tiles === undefined) return 0;
  let total = 0;
  const jc = world.jobs.columns;
  for (let rawId = 1; rawId < world.jobs.nextId; rawId++) {
    const jId = asJobId(rawId);
    if (getU8(jc.status, jId) !== JobStatus.ACTIVE) continue;
    if (getU8(jc.kind, jId) !== JobKind.HAUL) continue;
    const dest = asTileIndex(getU32(jc.destTile, jId));
    if (tiles.has(dest)) {
      total += getU32(jc.itemCount, jId);
    }
  }
  return total;
}

function countTileItemTypeCount(
  world: WorldState,
  tileIdx: TileIndex,
  itemTypeId: ItemTypeId,
): number {
  let total = 0;
  for (const itemId of getItemsOnTile(world.placement, tileIdx)) {
    if (getU8(world.items.columns.alive, itemId) === 0) continue;
    if (asItemTypeId(getU16(world.items.columns.itemTypeId, itemId)) !== itemTypeId) continue;
    total += getU32(world.items.columns.count, itemId);
  }
  return total + countInFlightHaulToTile(world, tileIdx);
}

function findBestTileInStockpile(
  world: WorldState,
  spId: StockpileId,
  itemTypeId: ItemTypeId,
  matId: MaterialId,
  stockFlags: number,
  regionId: RegionId,
  fromTile: TileIndex,
): TileIndex | null {
  const tiles = world.stockpiles.tilesByStockpile.get(spId);
  if (tiles === undefined) return null;
  const typeDef = getItemTypeDef(world.raws, itemTypeId);
  const maxStacks = getU8(world.stockpiles.columns.maxStacksPerTile, spId);
  let bestMergeTile: TileIndex | null = null;
  let bestMergeDist = 0x7fffffff;
  let bestEmptyTile: TileIndex | null = null;
  let bestEmptyDist = 0x7fffffff;

  for (const tileIdx of tiles) {
    if (getTileRegion(world.regions, tileIdx) !== regionId) continue;
    if (isResourceReserved(world.reservations, ResourceKind.TILE, tileIdx)) continue;
    const existing = getItemsOnTile(world.placement, tileIdx);
    if (typeDef.stackable && existing.length > 0) {
      let canMerge = false;
      for (const oid of existing) {
        if (getU8(world.items.columns.alive, oid) === 0) continue;
        if (isResourceReserved(world.reservations, ResourceKind.ITEM, oid)) continue;
        if (
          asItemTypeId(getU16(world.items.columns.itemTypeId, oid)) === itemTypeId &&
          asMaterialId(getU16(world.items.columns.materialId, oid)) === matId &&
          getU8(world.items.columns.stockFlags, oid) === stockFlags &&
          getU16(world.items.columns.artifactId, oid) === 0 &&
          getU32(world.items.columns.count, oid) < typeDef.maxStack
        ) {
          canMerge = true;
          break;
        }
      }
      if (canMerge) {
        const d = manhattan3D(world.grid, fromTile, tileIdx);
        if (
          d < bestMergeDist ||
          (d === bestMergeDist && (bestMergeTile === null || tileIdx < bestMergeTile))
        ) {
          bestMergeDist = d;
          bestMergeTile = tileIdx;
        }
        continue;
      }
    }
    if (existing.length < maxStacks) {
      const d = manhattan3D(world.grid, fromTile, tileIdx);
      if (
        d < bestEmptyDist ||
        (d === bestEmptyDist && (bestEmptyTile === null || tileIdx < bestEmptyTile))
      ) {
        bestEmptyDist = d;
        bestEmptyTile = tileIdx;
      }
    }
  }
  return bestMergeTile ?? bestEmptyTile;
}

function findStockpileDestinationForItem(
  world: WorldState,
  itemId: ItemId,
  regionId: RegionId,
  fromTile: TileIndex,
  hasDesiredCountStockpiles = true,
  hasActiveVerticalLogistics = true,
  hasHospitalChests = true,
  hasMarketZones = true,
): HaulDestination | null {
  const itemTypeId = asItemTypeId(getU16(world.items.columns.itemTypeId, itemId));
  // Ledger currency invariant: minted COIN Vault Reserve stacks are NEVER hauled.
  if (itemTypeId === world.coinItemTypeId) {
    return null;
  }
  const matId = asMaterialId(getU16(world.items.columns.materialId, itemId));
  const matClass = getMaterialDef(world.raws, matId).materialClass;
  const typeDef = getItemTypeDef(world.raws, itemTypeId);
  const itemTile = asTileIndex(getItemLocationTarget(world.placement, itemId));
  const stockFlags = getU8(world.items.columns.stockFlags, itemId);

  // Never pull construction blocks/boulders away from an active Staging Tile.
  if (
    world.stagingTiles.has(itemTile) &&
    (itemTypeId === world.blockItemTypeId || itemTypeId === world.boulderItemTypeId)
  ) {
    return null;
  }

  // Never pull matching freight away from an active Minecart Loading Bay tile.
  if (isItemProtectedByMinecartLoadingBay(world, itemTile, itemTypeId)) {
    return null;
  }

  // Never drain a DesiredCount stockpile at or below its target.
  const curSp = getStockpileAtTile(world.stockpiles, itemTile);
  const curSpMatches =
    curSp !== NO_STOCKPILE && itemMatchesStockpile(world.stockpiles, curSp, itemTypeId, matClass);
  const curSpDesired = curSpMatches ? getStockpileDesiredCount(world.stockpiles, curSp) : 0;
  const curSpSurplus =
    curSpDesired > 0
      ? Math.max(0, countStockpileAvailableItems(world, curSp) - curSpDesired)
      : null;
  const curSpProtected = curSpSurplus !== null && curSpSurplus <= 0;
  const makeHaulDest = (
    destTile: TileIndex,
    buildingId: BuildingId,
    isUnreservedDest: boolean,
    limit?: number,
  ): HaulDestination => {
    const capped =
      curSpSurplus === null
        ? limit
        : limit !== undefined
          ? Math.min(limit, curSpSurplus)
          : curSpSurplus;
    return capped !== undefined
      ? { destTile, buildingId, isUnreservedDest, maxDeliver: capped }
      : { destTile, buildingId, isUnreservedDest };
  };

  // Priority 1: Active Construction Staging Tiles in same region.
  if (
    !curSpProtected &&
    world.stagingTiles.size > 0 &&
    (itemTypeId === world.blockItemTypeId || itemTypeId === world.boulderItemTypeId)
  ) {
    let bestStTile: TileIndex | null = null;
    let bestStDist = 0x7fffffff;
    let bestStDeficit = 0;
    for (const st of world.stagingTiles.values()) {
      if (getTileRegion(world.regions, st.tileIndex) !== regionId) continue;
      if (st.tileIndex === itemTile) continue;
      const curStCount = countTileItemTypeCount(world, st.tileIndex, itemTypeId);
      if (curStCount >= st.desiredCount) continue;
      const d = manhattan3D(world.grid, fromTile, st.tileIndex);
      if (
        d < bestStDist ||
        (d === bestStDist && (bestStTile === null || st.tileIndex < bestStTile))
      ) {
        bestStDist = d;
        bestStTile = st.tileIndex;
        bestStDeficit = st.desiredCount - curStCount;
      }
    }
    if (bestStTile !== null) {
      const itemZ = indexToZ(world.grid, itemTile);
      const stZ = indexToZ(world.grid, bestStTile);
      if (itemZ < stZ && isHoistableItemType(world, itemTypeId) && world.buildings.nextId > 1) {
        const bc = world.buildings.columns;
        for (let rawId = 1; rawId < world.buildings.nextId; rawId++) {
          const bId = asBuildingId(rawId);
          if (getU8(bc.alive, bId) === 0 || getU8(bc.status, bId) !== BuildingStatus.COMPLETE) {
            continue;
          }
          if (asWorkshopTypeId(getU16(bc.workshopTypeId, bId)) !== world.winchHoistWorkshopTypeId) {
            continue;
          }
          const shaft = resolveWinchHoistShaft(world, bId);
          if (shaft === null) continue;
          if (itemTile === shaft.bottomTile || itemTile === shaft.unloadTile) continue;
          if (indexToZ(world.grid, shaft.bottomTile) !== itemZ || shaft.topZ < stZ) continue;
          if (getTileRegion(world.regions, shaft.bottomTile) !== regionId) continue;
          return makeHaulDest(shaft.bottomTile, bId, true, bestStDeficit);
        }
      }
      return makeHaulDest(bestStTile, NO_BUILDING, true, bestStDeficit);
    }
  }

  if (hasHospitalChests) {
    // Do not pull medical supplies out of a stocked hospital chest.
    if (isHospitalSupplyItemType(world, itemTypeId) && isTileHospitalChest(world, itemTile)) {
      return null;
    }

    // Prefer stocking unstocked hospital chests before general stockpiles.
    const hospitalDest = findHospitalChestDestination(world, itemId, regionId, fromTile);
    if (hospitalDest !== null) {
      return { destTile: hospitalDest, buildingId: NO_BUILDING, isUnreservedDest: false };
    }
  }

  if (hasMarketZones) {
    // Keep unrestricted market goods stocked inside Market zones when available.
    if (isMarketGoodItem(world, itemId) && isTileInZoneRole(world, itemTile, ZoneRole.MARKET)) {
      return null;
    }
    const marketDest = findMarketDestination(world, itemId, regionId, fromTile);
    if (marketDest !== null) {
      return { destTile: marketDest, buildingId: NO_BUILDING, isUnreservedDest: false };
    }
  }

  // Priority 3: DesiredCount pull-target stockpiles.
  if (hasDesiredCountStockpiles && !curSpProtected) {
    let bestPullTile: TileIndex | null = null;
    let bestPullDist = 0x7fffffff;
    let bestPullDeficit = 0;
    for (const spId of world.stockpiles.tilesByStockpile.keys()) {
      if (spId === curSp) continue;
      const desired = getStockpileDesiredCount(world.stockpiles, spId);
      if (desired <= 0) continue;
      if (!itemMatchesStockpile(world.stockpiles, spId, itemTypeId, matClass)) continue;
      const curTotal =
        countStockpileTotalItems(world, spId) + countInFlightHaulToStockpile(world, spId);
      if (curTotal >= desired) continue;
      const candTile = findBestTileInStockpile(
        world,
        spId,
        itemTypeId,
        matId,
        stockFlags,
        regionId,
        fromTile,
      );
      if (candTile === null) continue;
      const d = manhattan3D(world.grid, fromTile, candTile);
      if (
        d < bestPullDist ||
        (d === bestPullDist && (bestPullTile === null || candTile < bestPullTile))
      ) {
        bestPullDist = d;
        bestPullTile = candTile;
        bestPullDeficit = desired - curTotal;
      }
    }
    if (bestPullTile !== null) {
      return makeHaulDest(bestPullTile, NO_BUILDING, false, bestPullDeficit);
    }
  }

  // Priority 4: Vertical Logistics (CHUTE_INLET / WINCH_HOIST) when feeding upper staging/constructions or dropping down chutes.
  if (hasActiveVerticalLogistics && !curSpProtected && world.buildings.nextId > 1) {
    const bc = world.buildings.columns;
    const itemZ = indexToZ(world.grid, itemTile);
    for (let rawId = 1; rawId < world.buildings.nextId; rawId++) {
      const bId = asBuildingId(rawId);
      if (getU8(bc.alive, bId) === 0 || getU8(bc.status, bId) !== BuildingStatus.COMPLETE) continue;
      const wsType = asWorkshopTypeId(getU16(bc.workshopTypeId, bId));
      if (wsType === world.chuteInletWorkshopTypeId) {
        if (curSp !== NO_STOCKPILE) continue;
        const linked = findLinkedChuteHopper(world, bId);
        if (linked === null) continue;
        if (itemTile === linked.hopperTile) continue;
        const inletZ = getU16(bc.originZ, bId);
        if (itemZ !== inletZ) continue;
        const anchor = getBuildingWorkAnchorTile(world.buildings, world.grid, bId);
        if (anchor !== null && getTileRegion(world.regions, anchor) === regionId) {
          return { destTile: anchor, buildingId: bId, isUnreservedDest: true };
        }
      } else if (
        wsType === world.winchHoistWorkshopTypeId &&
        isHoistableItemType(world, itemTypeId)
      ) {
        const shaft = resolveWinchHoistShaft(world, bId);
        if (shaft === null) continue;
        if (itemTile === shaft.bottomTile || itemTile === shaft.unloadTile) continue;
        if (itemZ >= shaft.topZ) continue;
        if (getTileRegion(world.regions, shaft.bottomTile) !== regionId) continue;
        // Feed hoist when upper Z has active staging tiles or terrain constructions needing blocks.
        let upperNeedsBlocks = false;
        for (const st of world.stagingTiles.values()) {
          if (
            indexToZ(world.grid, st.tileIndex) >= shaft.topZ &&
            countTileItemTypeCount(world, st.tileIndex, itemTypeId) < st.desiredCount
          ) {
            upperNeedsBlocks = true;
            break;
          }
        }
        if (!upperNeedsBlocks && world.constructions.size > 0) {
          for (const bpTile of world.constructions.keys()) {
            if (indexToZ(world.grid, bpTile) >= shaft.topZ) {
              upperNeedsBlocks = true;
              break;
            }
          }
        }
        if (upperNeedsBlocks) {
          return makeHaulDest(shaft.bottomTile, bId, true);
        }
      }
    }
  }

  // If item is already resting in a matching stockpile, no standard haul needed.
  if (
    curSp !== NO_STOCKPILE &&
    itemMatchesStockpile(world.stockpiles, curSp, itemTypeId, matClass)
  ) {
    return null;
  }

  let bestMergeTile: TileIndex | null = null;
  let bestMergeDist = 0x7fffffff;
  let bestEmptyTile: TileIndex | null = null;
  let bestEmptyDist = 0x7fffffff;

  for (const [spId, tiles] of world.stockpiles.tilesByStockpile) {
    if (getStockpileDesiredCount(world.stockpiles, spId) > 0) continue;
    if (!itemMatchesStockpile(world.stockpiles, spId, itemTypeId, matClass)) continue;
    const maxStacks = getU8(world.stockpiles.columns.maxStacksPerTile, spId);
    for (const tileIdx of tiles) {
      if (getTileRegion(world.regions, tileIdx) !== regionId) continue;
      if (isResourceReserved(world.reservations, ResourceKind.TILE, tileIdx)) continue;
      const existing = getItemsOnTile(world.placement, tileIdx);
      if (typeDef.stackable && existing.length > 0) {
        let canMerge = false;
        for (const oid of existing) {
          if (getU8(world.items.columns.alive, oid) === 0) continue;
          if (isResourceReserved(world.reservations, ResourceKind.ITEM, oid)) continue;
          if (
            asItemTypeId(getU16(world.items.columns.itemTypeId, oid)) === itemTypeId &&
            asMaterialId(getU16(world.items.columns.materialId, oid)) === matId &&
            getU8(world.items.columns.stockFlags, oid) === stockFlags &&
            getU16(world.items.columns.artifactId, oid) === 0 &&
            getU32(world.items.columns.count, oid) < typeDef.maxStack
          ) {
            canMerge = true;
            break;
          }
        }
        if (canMerge) {
          const d = manhattan3D(world.grid, fromTile, tileIdx);
          if (
            d < bestMergeDist ||
            (d === bestMergeDist && (bestMergeTile === null || tileIdx < bestMergeTile))
          ) {
            bestMergeDist = d;
            bestMergeTile = tileIdx;
          }
          continue;
        }
      }
      if (existing.length < maxStacks) {
        const d = manhattan3D(world.grid, fromTile, tileIdx);
        if (
          d < bestEmptyDist ||
          (d === bestEmptyDist && (bestEmptyTile === null || tileIdx < bestEmptyTile))
        ) {
          bestEmptyDist = d;
          bestEmptyTile = tileIdx;
        }
      }
    }
  }

  const chosenTile = bestMergeTile ?? bestEmptyTile;
  if (chosenTile === null) return null;
  return { destTile: chosenTile, buildingId: NO_BUILDING, isUnreservedDest: false };
}

function findClosestZoneTileInRegion(
  world: WorldState,
  role: ZoneRole,
  regionId: RegionId,
  fromTile: TileIndex,
  ownerFilter?: UnitId,
): TileIndex | null {
  let bestTile: TileIndex | null = null;
  let bestDist = 0x7fffffff;
  for (const [zId, tiles] of world.zones.tilesByZone) {
    if (!isZoneAlive(world.zones, zId)) continue;
    if (getU8(world.zones.columns.role, zId) !== role) continue;
    if (
      ownerFilter !== undefined &&
      asUnitId(getU32(world.zones.columns.ownerUnitId, zId)) !== ownerFilter
    ) {
      continue;
    }
    for (const t of tiles) {
      if (getTileRegion(world.regions, t) !== regionId) continue;
      const d = manhattan3D(world.grid, fromTile, t);
      if (d < bestDist || (d === bestDist && (bestTile === null || t < bestTile))) {
        bestDist = d;
        bestTile = t;
      }
    }
  }
  return bestTile;
}

function tryAssignNeedJob(
  world: WorldState,
  unitId: UnitId,
  unitTile: TileIndex,
  unitRegion: RegionId,
): boolean {
  const uc = world.units.columns;
  const thirst = getU16(uc.thirst, unitId);
  const hunger = getU16(uc.hunger, unitId);
  const fatigue = getU16(uc.fatigue, unitId);
  const socialNeed = getU16(uc.socialNeed, unitId);
  const worshipNeed = getU16(uc.worshipNeed, unitId);
  const stress = getU16(uc.stress, unitId);

  if (thirst >= THIRST_THRESHOLD) {
    const drinkId = findClosestFreeItemOfTypeInRegion(
      world,
      world.drinkItemTypeId,
      unitRegion,
      unitTile,
    );
    if (drinkId !== NO_ITEM) {
      const targetTile = asTileIndex(getItemLocationTarget(world.placement, drinkId));
      const path = findPath3D(world.grid, world.regions, unitTile, targetTile, world.pathScratch);
      if (path !== null) {
        const jobId = allocateJob(world);
        if (reserveItemForJob(world, jobId, drinkId, 1, unitRegion)) {
          const jc = world.jobs.columns;
          jc.kind[jobId] = JobKind.DRINK;
          jc.step[jobId] = JobStep.MOVE_TO_WORK;
          jc.unitId[jobId] = unitId;
          jc.itemId[jobId] = drinkId;
          jc.itemCount[jobId] = 1;
          jc.targetTile[jobId] = targetTile;
          jc.workTile[jobId] = targetTile;
          jc.ticksRemaining[jobId] = 4;
          uc.status[unitId] = UnitStatus.WORKING;
          uc.activeJobId[unitId] = jobId;
          world.units.paths.set(unitId, path);
          return true;
        }
        world.jobs.columns.status[jobId] = JobStatus.CANCELLED;
      }
    }
  }

  if (hunger >= HUNGER_THRESHOLD) {
    // Communal floor staples are always free; lavish roasts are reserved for the market when economy is enabled.
    const foodTypes: ItemTypeId[] = [
      world.mealItemTypeId,
      world.plantItemTypeId,
      world.milkBucketItemTypeId,
      world.eggItemTypeId,
    ];
    if (!world.economy.policy.enabled) {
      foodTypes.push(world.roastItemTypeId);
    }
    for (const ft of foodTypes) {
      const foodId = findClosestFreeItemOfTypeInRegion(world, ft, unitRegion, unitTile);
      if (foodId === NO_ITEM) continue;
      const targetTile = asTileIndex(getItemLocationTarget(world.placement, foodId));
      const path = findPath3D(world.grid, world.regions, unitTile, targetTile, world.pathScratch);
      if (path === null) continue;
      const jobId = allocateJob(world);
      if (!reserveItemForJob(world, jobId, foodId, 1, unitRegion)) {
        world.jobs.columns.status[jobId] = JobStatus.CANCELLED;
        continue;
      }
      const jc = world.jobs.columns;
      jc.kind[jobId] = JobKind.EAT;
      jc.step[jobId] = JobStep.MOVE_TO_WORK;
      jc.unitId[jobId] = unitId;
      jc.itemId[jobId] = foodId;
      jc.itemCount[jobId] = 1;
      jc.targetTile[jobId] = targetTile;
      jc.workTile[jobId] = targetTile;
      jc.ticksRemaining[jobId] = 5;
      uc.status[unitId] = UnitStatus.WORKING;
      uc.activeJobId[unitId] = jobId;
      world.units.paths.set(unitId, path);
      return true;
    }
  }

  if (fatigue >= FATIGUE_THRESHOLD) {
    // 1. Owned private bedroom zone, 2. Communal barracks (or unowned bedroom if economy off), 3. Current floor.
    let sleepTile: TileIndex = unitTile;
    const ownTile = findClosestZoneTileInRegion(
      world,
      ZoneRole.BEDROOM,
      unitRegion,
      unitTile,
      unitId,
    );
    if (ownTile !== null) {
      sleepTile = ownTile;
    } else {
      const barracksTile = findClosestZoneTileInRegion(
        world,
        ZoneRole.BARRACKS,
        unitRegion,
        unitTile,
      );
      if (barracksTile !== null) {
        sleepTile = barracksTile;
      } else if (!world.economy.policy.enabled) {
        const freeBedTile = findClosestZoneTileInRegion(
          world,
          ZoneRole.BEDROOM,
          unitRegion,
          unitTile,
        );
        if (freeBedTile !== null) sleepTile = freeBedTile;
      }
    }
    const path = findPath3D(world.grid, world.regions, unitTile, sleepTile, world.pathScratch);
    if (path !== null) {
      const jobId = allocateJob(world);
      const jc = world.jobs.columns;
      jc.kind[jobId] = JobKind.SLEEP;
      jc.step[jobId] = path.length === 0 ? JobStep.WORK : JobStep.MOVE_TO_WORK;
      jc.unitId[jobId] = unitId;
      jc.targetTile[jobId] = sleepTile;
      jc.workTile[jobId] = sleepTile;
      jc.ticksRemaining[jobId] = 12;
      uc.status[unitId] = UnitStatus.WORKING;
      uc.activeJobId[unitId] = jobId;
      world.units.paths.set(unitId, path);
      return true;
    }
  }

  const festivalActive = world.festivalTicksRemaining > 0;
  if (worshipNeed >= WORSHIP_THRESHOLD || stress >= 500 || (festivalActive && stress > 0)) {
    const templeTile = findClosestZoneTileInRegion(world, ZoneRole.TEMPLE, unitRegion, unitTile);
    if (templeTile !== null) {
      const path = findPath3D(world.grid, world.regions, unitTile, templeTile, world.pathScratch);
      if (path !== null) {
        const jobId = allocateJob(world);
        const jc = world.jobs.columns;
        jc.kind[jobId] = JobKind.PRAY_TEMPLE;
        jc.step[jobId] = path.length === 0 ? JobStep.WORK : JobStep.MOVE_TO_WORK;
        jc.unitId[jobId] = unitId;
        jc.targetTile[jobId] = templeTile;
        jc.workTile[jobId] = templeTile;
        jc.ticksRemaining[jobId] = 6;
        uc.status[unitId] = UnitStatus.WORKING;
        uc.activeJobId[unitId] = jobId;
        world.units.paths.set(unitId, path);
        return true;
      }
    }
  }

  if (socialNeed >= SOCIAL_THRESHOLD || (festivalActive && (stress > 0 || socialNeed >= 100))) {
    const tavernTile = findClosestZoneTileInRegion(world, ZoneRole.TAVERN, unitRegion, unitTile);
    if (tavernTile !== null) {
      const drinkId = findClosestFreeItemOfTypeInRegion(
        world,
        world.drinkItemTypeId,
        unitRegion,
        tavernTile,
      );
      if (drinkId !== NO_ITEM) {
        const drinkTile = asTileIndex(getItemLocationTarget(world.placement, drinkId));
        const path = findPath3D(world.grid, world.regions, unitTile, drinkTile, world.pathScratch);
        if (path !== null) {
          const jobId = allocateJob(world);
          if (reserveItemForJob(world, jobId, drinkId, 1, unitRegion)) {
            const jc = world.jobs.columns;
            jc.kind[jobId] = JobKind.SOCIALIZE_TAVERN;
            jc.step[jobId] = JobStep.FETCH_ITEM;
            jc.unitId[jobId] = unitId;
            jc.itemId[jobId] = drinkId;
            jc.itemCount[jobId] = 1;
            jc.targetTile[jobId] = tavernTile;
            jc.workTile[jobId] = tavernTile;
            jc.ticksRemaining[jobId] = 6;
            uc.status[unitId] = UnitStatus.WORKING;
            uc.activeJobId[unitId] = jobId;
            world.units.paths.set(unitId, path);
            return true;
          }
          world.jobs.columns.status[jobId] = JobStatus.CANCELLED;
        }
      } else {
        const path = findPath3D(world.grid, world.regions, unitTile, tavernTile, world.pathScratch);
        if (path !== null) {
          const jobId = allocateJob(world);
          const jc = world.jobs.columns;
          jc.kind[jobId] = JobKind.SOCIALIZE_TAVERN;
          jc.step[jobId] = path.length === 0 ? JobStep.WORK : JobStep.MOVE_TO_WORK;
          jc.unitId[jobId] = unitId;
          jc.targetTile[jobId] = tavernTile;
          jc.workTile[jobId] = tavernTile;
          jc.ticksRemaining[jobId] = 6;
          uc.status[unitId] = UnitStatus.WORKING;
          uc.activeJobId[unitId] = jobId;
          world.units.paths.set(unitId, path);
          return true;
        }
      }
    }
  }

  return false;
}

function findFreeHospitalBed(
  world: WorldState,
  regionId: RegionId,
  fromTile: TileIndex,
): BuildingId {
  const bc = world.buildings.columns;
  let bestBed: BuildingId = NO_BUILDING;
  let bestScore = -1;
  for (let rawId = 1; rawId < world.buildings.nextId; rawId++) {
    const bId = asBuildingId(rawId);
    if (getU8(bc.alive, bId) === 0 || getU8(bc.status, bId) !== BuildingStatus.COMPLETE) {
      continue;
    }
    if (getU32(bc.ownerUnitId, bId) !== NO_UNIT) continue;
    if (isResourceReserved(world.reservations, ResourceKind.BUILDING, bId)) continue;
    const wsId = asWorkshopTypeId(getU16(bc.workshopTypeId, bId));
    const code = getWorkshopTypeDef(world.raws, wsId).code;
    if (code !== "TRACTION_BENCH_BUILDING" && code !== "BED_BUILDING") continue;
    const center = getBuildingCenterTile(world.buildings, world.grid, bId);
    if (getTileRegion(world.regions, center) !== regionId) continue;
    if (!isTileInZoneRole(world, center, ZoneRole.HOSPITAL)) continue;
    const d = manhattan3D(world.grid, fromTile, center);
    const score = (code === "TRACTION_BENCH_BUILDING" ? 1000 : 500) - d;
    if (score > bestScore) {
      bestScore = score;
      bestBed = bId;
    }
  }
  return bestBed;
}

function tryAssignPullLever(
  world: WorldState,
  unitId: UnitId,
  unitTile: TileIndex,
  unitRegion: RegionId,
  leverTargets: BuildingId[],
): boolean {
  for (const bId of leverTargets) {
    if (isResourceReserved(world.reservations, ResourceKind.BUILDING, bId)) continue;
    const center = getBuildingCenterTile(world.buildings, world.grid, bId);
    if (getTileRegion(world.regions, center) !== unitRegion) continue;
    const path = findPath3D(world.grid, world.regions, unitTile, center, world.pathScratch);
    if (path === null) continue;
    const jobId = allocateJob(world);
    if (!reserveResource(world.reservations, jobId, ResourceKind.BUILDING, bId)) {
      world.jobs.columns.status[jobId] = JobStatus.CANCELLED;
      continue;
    }
    const jc = world.jobs.columns;
    jc.kind[jobId] = JobKind.PULL_LEVER;
    jc.step[jobId] = path.length === 0 ? JobStep.WORK : JobStep.MOVE_TO_WORK;
    jc.unitId[jobId] = unitId;
    jc.buildingId[jobId] = bId;
    jc.targetTile[jobId] = center;
    jc.workTile[jobId] = center;
    jc.laborBit[jobId] = LABOR_BIT_MECHANICS;
    jc.ticksRemaining[jobId] = 4;
    world.units.columns.status[unitId] = UnitStatus.WORKING;
    world.units.columns.activeJobId[unitId] = jobId;
    world.units.paths.set(unitId, path);
    return true;
  }
  return false;
}

function getEquipmentSlotTag(tags: readonly string[]): string | null {
  if (tags.includes("WEAPON")) return "WEAPON";
  if (tags.includes("SHIELD")) return "SHIELD";
  if (tags.includes("WARHORN")) return "WARHORN";
  if (tags.includes("ARMOR_HEAD")) return "ARMOR_HEAD";
  if (tags.includes("ARMOR_TORSO")) return "ARMOR_TORSO";
  if (tags.includes("ARMOR_ARMS")) return "ARMOR_ARMS";
  if (tags.includes("ARMOR_LEGS")) return "ARMOR_LEGS";
  return null;
}

function tryAssignEquipUniform(
  world: WorldState,
  unitId: UnitId,
  unitTile: TileIndex,
  unitRegion: RegionId,
): boolean {
  const sqId = getU16(world.units.columns.squadId, unitId) as SquadId;
  if (sqId === NO_SQUAD) return false;
  const squad = world.squads.entries.get(sqId);
  if (squad === undefined || !squad.alive || squad.uniform.length === 0) return false;

  const equipped = getUnitEquippedItems(world.placement, unitId);
  for (const slot of squad.uniform) {
    let alreadyHave = false;
    for (const eqId of equipped) {
      if (getU8(world.items.columns.alive, eqId) === 0) continue;
      const eqType = asItemTypeId(getU16(world.items.columns.itemTypeId, eqId));
      const eqMat = asMaterialId(getU16(world.items.columns.materialId, eqId));
      if (
        eqType === slot.itemTypeId &&
        (slot.materialId === undefined || eqMat === slot.materialId)
      ) {
        alreadyHave = true;
        break;
      }
    }
    if (alreadyHave) continue;

    const filter =
      slot.materialId !== undefined ? getMaterialDef(world.raws, slot.materialId).code : "ANY";
    const found = findClosestFreeItemOfTypeInRegion(
      world,
      slot.itemTypeId,
      unitRegion,
      unitTile,
      1,
      filter,
    );
    if (found === NO_ITEM) continue;
    const itemTile = asTileIndex(getItemLocationTarget(world.placement, found));
    const path = findPath3D(world.grid, world.regions, unitTile, itemTile, world.pathScratch);
    if (path === null) continue;

    const jobId = allocateJob(world);
    if (!reserveResource(world.reservations, jobId, ResourceKind.ITEM, found)) {
      world.jobs.columns.status[jobId] = JobStatus.CANCELLED;
      continue;
    }
    removeFreeItemFromIndex(world.placement, found, slot.itemTypeId, unitRegion);
    const jc = world.jobs.columns;
    jc.kind[jobId] = JobKind.EQUIP_UNIFORM;
    jc.step[jobId] = path.length === 0 ? JobStep.WORK : JobStep.MOVE_TO_WORK;
    jc.unitId[jobId] = unitId;
    jc.itemId[jobId] = found;
    jc.itemCount[jobId] = 1;
    jc.targetTile[jobId] = itemTile;
    jc.workTile[jobId] = itemTile;
    jc.laborBit[jobId] = LABOR_BIT_COMBAT;
    jc.ticksRemaining[jobId] = 2;
    world.units.columns.status[unitId] = UnitStatus.WORKING;
    world.units.columns.activeJobId[unitId] = jobId;
    world.units.paths.set(unitId, path);
    return true;
  }
  return false;
}

function tryAssignPatientRescue(
  world: WorldState,
  unitId: UnitId,
  unitTile: TileIndex,
  unitRegion: RegionId,
  rescuePatients: UnitId[],
): boolean {
  const uc = world.units.columns;
  for (const patientId of rescuePatients) {
    if (patientId === unitId) continue;
    if (isResourceReserved(world.reservations, ResourceKind.UNIT, patientId)) continue;
    const pTile = asTileIndex(getU32(uc.tileIndex, patientId));
    if (getTileRegion(world.regions, pTile) !== unitRegion) continue;
    const bedId = findFreeHospitalBed(world, unitRegion, pTile);
    if (bedId === NO_BUILDING) continue;
    const bedTile = getBuildingCenterTile(world.buildings, world.grid, bedId);
    const pathToPatient = findPath3D(world.grid, world.regions, unitTile, pTile, world.pathScratch);
    if (pathToPatient === null) continue;
    const pathToBed = findPath3D(world.grid, world.regions, pTile, bedTile, world.pathScratch);
    if (pathToBed === null) continue;

    const jobId = allocateJob(world);
    if (!reserveResource(world.reservations, jobId, ResourceKind.UNIT, patientId)) {
      world.jobs.columns.status[jobId] = JobStatus.CANCELLED;
      continue;
    }
    if (!reserveResource(world.reservations, jobId, ResourceKind.BUILDING, bedId)) {
      releaseResource(world.reservations, jobId, ResourceKind.UNIT, patientId);
      world.jobs.columns.status[jobId] = JobStatus.CANCELLED;
      continue;
    }
    const jc = world.jobs.columns;
    jc.kind[jobId] = JobKind.RESCUE_PATIENT;
    jc.step[jobId] = pathToPatient.length === 0 ? JobStep.HAUL_DROP : JobStep.FETCH_ITEM;
    jc.unitId[jobId] = unitId;
    jc.destTile[jobId] = bedTile;
    jc.targetTile[jobId] = pTile;
    jc.workTile[jobId] = bedTile;
    jc.buildingId[jobId] = bedId;
    // Store patientId in itemCount (u32) so ReservationTable UNIT and job remain cleanly linked.
    jc.itemCount[jobId] = patientId;
    jc.laborBit[jobId] = LABOR_BIT_MEDICAL;
    jc.ticksRemaining[jobId] = 2;
    uc.status[unitId] = UnitStatus.WORKING;
    uc.activeJobId[unitId] = jobId;
    world.units.paths.set(unitId, jc.step[jobId] === JobStep.HAUL_DROP ? pathToBed : pathToPatient);
    return true;
  }
  return false;
}

function tryAssignMedicalTreatment(
  world: WorldState,
  unitId: UnitId,
  unitTile: TileIndex,
  unitRegion: RegionId,
  admittedPatients: UnitId[],
): boolean {
  const uc = world.units.columns;
  for (const patientId of admittedPatients) {
    if (patientId === unitId) continue;
    if (isResourceReserved(world.reservations, ResourceKind.UNIT, patientId)) continue;
    const pTile = asTileIndex(getU32(uc.tileIndex, patientId));
    if (getTileRegion(world.regions, pTile) !== unitRegion) continue;
    const mState = getU8(uc.medicalState, patientId) as MedicalState;
    const wounds = getU8(uc.woundFlags, patientId);

    let kind: JobKind | null = null;
    let supplyTypeId: ItemTypeId = NO_ITEM_TYPE;
    if (mState === MedicalState.RESTING_UNDX) {
      kind = JobKind.MEDICAL_DIAGNOSE;
    } else if (mState === MedicalState.DIAGNOSED) {
      if ((wounds & WoundFlag.BLEEDING) !== 0) {
        kind = JobKind.MEDICAL_SUTURE;
        supplyTypeId = world.threadItemTypeId;
      } else if ((wounds & WoundFlag.INFECTION_RISK) !== 0) {
        kind = JobKind.MEDICAL_WASH;
        supplyTypeId = world.soapBarItemTypeId;
      } else if ((wounds & WoundFlag.FRACTURED) !== 0) {
        kind = JobKind.MEDICAL_SET_FRACTURE;
        supplyTypeId = world.splintItemTypeId;
      }
    }
    if (
      kind === null &&
      (getU16(uc.thirst, patientId) >= THIRST_THRESHOLD ||
        getU16(uc.hunger, patientId) >= HUNGER_THRESHOLD)
    ) {
      kind = JobKind.MEDICAL_CARE_NEEDS;
      supplyTypeId =
        getU16(uc.thirst, patientId) >= THIRST_THRESHOLD
          ? world.drinkItemTypeId
          : world.mealItemTypeId;
    }
    if (kind === null) continue;

    let itemId: ItemId = NO_ITEM;
    let path: TileIndex[] | null = null;
    if (supplyTypeId !== NO_ITEM_TYPE) {
      const found = findClosestFreeItemOfTypeInRegion(world, supplyTypeId, unitRegion, pTile, 1);
      if (
        found === NO_ITEM &&
        kind === JobKind.MEDICAL_CARE_NEEDS &&
        supplyTypeId === world.mealItemTypeId
      ) {
        supplyTypeId = world.plantItemTypeId;
        itemId = findClosestFreeItemOfTypeInRegion(world, supplyTypeId, unitRegion, pTile, 1);
      } else {
        itemId = found;
      }
      if (itemId === NO_ITEM) continue;
      const itemTile = asTileIndex(getItemLocationTarget(world.placement, itemId));
      path = findPath3D(world.grid, world.regions, unitTile, itemTile, world.pathScratch);
      if (path === null) continue;
    } else {
      path = findPath3D(world.grid, world.regions, unitTile, pTile, world.pathScratch);
      if (path === null) continue;
    }

    const jobId = allocateJob(world);
    if (!reserveResource(world.reservations, jobId, ResourceKind.UNIT, patientId)) {
      world.jobs.columns.status[jobId] = JobStatus.CANCELLED;
      continue;
    }
    let step: JobStep = path.length === 0 ? JobStep.WORK : JobStep.MOVE_TO_WORK;
    if (itemId !== NO_ITEM) {
      if (!reserveItemForJob(world, jobId, itemId, 1, unitRegion)) {
        releaseResource(world.reservations, jobId, ResourceKind.UNIT, patientId);
        world.jobs.columns.status[jobId] = JobStatus.CANCELLED;
        continue;
      }
      step = JobStep.FETCH_ITEM;
    }

    const jc = world.jobs.columns;
    jc.kind[jobId] = kind;
    jc.step[jobId] = step;
    jc.unitId[jobId] = unitId;
    jc.itemId[jobId] = itemId;
    jc.itemCount[jobId] = patientId;
    jc.targetTile[jobId] = pTile;
    jc.workTile[jobId] = pTile;
    jc.laborBit[jobId] = LABOR_BIT_MEDICAL;
    jc.ticksRemaining[jobId] = applySkillSpeedup(4, getU8(uc.skillMedical, unitId));
    uc.status[unitId] = UnitStatus.WORKING;
    uc.activeJobId[unitId] = jobId;
    world.units.paths.set(unitId, path);
    return true;
  }
  return false;
}

function tryAssignCombatForUnit(
  world: WorldState,
  unitId: UnitId,
  unitTile: TileIndex,
  unitRegion: RegionId,
  hostiles: readonly UnitId[],
): boolean {
  if (hostiles.length === 0) return false;
  const uc = world.units.columns;
  const sqId = getU16(uc.squadId, unitId) as SquadId;
  const squad = sqId !== NO_SQUAD ? world.squads.entries.get(sqId) : undefined;
  const isSquadActive = Boolean(
    squad?.alive && (squad.schedule === "KILL" || squad.schedule === "STATION"),
  );
  const score = isSquadActive ? 2000 : canUnitTakeLabor(world, unitId, LABOR_BIT_COMBAT);
  if (score < 0) return false;

  const hasRanged = unitHasRangedWeapon(world, unitId);
  const hasReach = unitHasReachWeapon(world, unitId);
  const mx = indexToX(world.grid, unitTile);
  const my = indexToY(world.grid, unitTile);
  const mz = indexToZ(world.grid, unitTile);

  const inEngagementEnvelope = (hTile: TileIndex): boolean => {
    const hx = indexToX(world.grid, hTile);
    const hy = indexToY(world.grid, hTile);
    const hz = indexToZ(world.grid, hTile);
    const cheb = Math.max(Math.abs(mx - hx), Math.abs(my - hy));
    const dz = Math.abs(mz - hz);
    if (hasRanged && cheb <= 8 && dz <= 1 && hasLineOfSight(world.grid, mx, my, mz, hx, hy, hz)) {
      return true;
    }
    if (hasReach && cheb <= 2 && dz === 0 && hasLineOfSight(world.grid, mx, my, mz, hx, hy, hz)) {
      return true;
    }
    if (cheb <= 1 && dz === 0) return true;
    if (!isSquadActive || squad === undefined) {
      return score >= 1000 || manhattan3D(world.grid, unitTile, hTile) <= 8;
    }
    if (squad.leash === "HOLD_LINE") {
      return false; // Hold formation slot; only strike in weapon range.
    }
    if (squad.leash === "DEFEND_ZONE" && squad.stationTile !== null) {
      return manhattan3D(world.grid, squad.stationTile, hTile) <= squad.leashRadius;
    }
    return true;
  };

  let targetHostile: UnitId = NO_UNIT;
  // Prefer squad focus-fire target if within engagement envelope.
  if (
    isSquadActive &&
    squad !== undefined &&
    squad.focusTargetId !== NO_UNIT &&
    getU8(uc.alive, squad.focusTargetId) === 1 &&
    getU8(uc.faction, squad.focusTargetId) === UnitFaction.HOSTILE
  ) {
    const fTile = asTileIndex(getU32(uc.tileIndex, squad.focusTargetId));
    if (
      (hasRanged || getTileRegion(world.regions, fTile) === unitRegion) &&
      inEngagementEnvelope(fTile)
    ) {
      targetHostile = squad.focusTargetId;
    }
  }

  if (targetHostile === NO_UNIT) {
    let bestDist = 0x7fffffff;
    for (const hId of hostiles) {
      const hTile = asTileIndex(getU32(uc.tileIndex, hId));
      if (!hasRanged && getTileRegion(world.regions, hTile) !== unitRegion) continue;
      if (!inEngagementEnvelope(hTile)) continue;
      const d = manhattan3D(world.grid, unitTile, hTile);
      if (d < bestDist) {
        bestDist = d;
        targetHostile = hId;
      }
    }
  }
  if (targetHostile === NO_UNIT) return false;

  const hTile = asTileIndex(getU32(uc.tileIndex, targetHostile));
  const needsPath =
    !hasRanged &&
    !(
      hasReach &&
      Math.max(
        Math.abs(mx - indexToX(world.grid, hTile)),
        Math.abs(my - indexToY(world.grid, hTile)),
      ) <= 2
    );
  const path = needsPath
    ? findPath3D(world.grid, world.regions, unitTile, hTile, world.pathScratch, 4096)
    : [];
  if (path === null) return false;
  const jobId = allocateJob(world);
  const jc = world.jobs.columns;
  jc.kind[jobId] = JobKind.ATTACK;
  jc.step[jobId] = JobStep.WORK;
  jc.unitId[jobId] = unitId;
  jc.targetTile[jobId] = hTile;
  jc.destTile[jobId] = targetHostile;
  jc.laborBit[jobId] = LABOR_BIT_COMBAT;
  uc.status[unitId] = UnitStatus.WORKING;
  uc.activeJobId[unitId] = jobId;
  world.units.paths.set(unitId, path);
  return true;
}

function tryAssignSquadDuty(
  world: WorldState,
  unitId: UnitId,
  unitTile: TileIndex,
  unitRegion: RegionId,
): boolean {
  const uc = world.units.columns;
  const sqId = getU16(uc.squadId, unitId) as SquadId;
  if (sqId === NO_SQUAD) return false;
  const squad = world.squads.entries.get(sqId);
  if (squad === undefined || !squad.alive) return false;
  if (squad.schedule === "STATION" || (squad.schedule === "KILL" && squad.leash === "HOLD_LINE")) {
    const slotTile = squad.slotAssignments.get(unitId) ?? squad.stationTile;
    if (slotTile === null || unitTile === slotTile) return false;
    if (getTileRegion(world.regions, slotTile) !== unitRegion) return false;
    const path = findPath3D(world.grid, world.regions, unitTile, slotTile, world.pathScratch, 4096);
    if (path === null) return false;
    const jobId = allocateJob(world);
    const jc = world.jobs.columns;
    jc.kind[jobId] = JobKind.SQUAD_STATION;
    jc.step[jobId] = path.length === 0 ? JobStep.WORK : JobStep.MOVE_TO_WORK;
    jc.unitId[jobId] = unitId;
    jc.targetTile[jobId] = slotTile;
    jc.workTile[jobId] = slotTile;
    jc.laborBit[jobId] = LABOR_BIT_COMBAT;
    jc.ticksRemaining[jobId] = 4;
    uc.status[unitId] = UnitStatus.WORKING;
    uc.activeJobId[unitId] = jobId;
    world.units.paths.set(unitId, path);
    return true;
  }
  if (squad.schedule === "TRAIN") {
    let dest: TileIndex = squad.stationTile ?? unitTile;
    let bestDist = 0x7fffffff;
    for (const [zId, tiles] of world.zones.tilesByZone) {
      if (!isZoneAlive(world.zones, zId)) continue;
      if (getU8(world.zones.columns.role, zId) !== ZoneRole.BARRACKS) continue;
      for (const t of tiles) {
        if (getTileRegion(world.regions, t) !== unitRegion) continue;
        const d = manhattan3D(world.grid, unitTile, t);
        if (d < bestDist || (d === bestDist && t < dest)) {
          bestDist = d;
          dest = t;
        }
      }
    }
    if (getTileRegion(world.regions, dest) !== unitRegion) return false;
    const path = findPath3D(world.grid, world.regions, unitTile, dest, world.pathScratch);
    if (path === null) return false;
    const jobId = allocateJob(world);
    const jc = world.jobs.columns;
    jc.kind[jobId] = JobKind.SQUAD_TRAIN;
    jc.step[jobId] = path.length === 0 ? JobStep.WORK : JobStep.MOVE_TO_WORK;
    jc.unitId[jobId] = unitId;
    jc.targetTile[jobId] = dest;
    jc.workTile[jobId] = dest;
    jc.laborBit[jobId] = LABOR_BIT_COMBAT;
    jc.ticksRemaining[jobId] = 8;
    uc.status[unitId] = UnitStatus.WORKING;
    uc.activeJobId[unitId] = jobId;
    world.units.paths.set(unitId, path);
    return true;
  }
  return false;
}

function tryAssignStrangeMood(
  world: WorldState,
  unitId: UnitId,
  unitTile: TileIndex,
  unitRegion: RegionId,
): boolean {
  const uc = world.units.columns;
  if ((getU8(uc.moodState, unitId) as MoodState) !== MoodState.FELL_MOOD) return false;
  const tags = world.moods.requestsByUnit.get(unitId);
  if (tags === undefined || tags.length === 0) return false;

  // Find an unreserved completed WORKSHOP in unitRegion.
  const bc = world.buildings.columns;
  let targetWs: BuildingId = NO_BUILDING;
  let wsCenter: TileIndex | null = null;
  let bestDist = 0x7fffffff;
  for (let rawB = 1; rawB < world.buildings.nextId; rawB++) {
    const bId = asBuildingId(rawB);
    if (getU8(bc.alive, bId) === 0 || getU8(bc.status, bId) !== BuildingStatus.COMPLETE) {
      continue;
    }
    if (isResourceReserved(world.reservations, ResourceKind.BUILDING, bId)) continue;
    const wsId = asWorkshopTypeId(getU16(bc.workshopTypeId, bId));
    if (getWorkshopTypeDef(world.raws, wsId).kind !== "WORKSHOP") continue;
    const center = getBuildingCenterTile(world.buildings, world.grid, bId);
    if (getTileRegion(world.regions, center) !== unitRegion) continue;
    const d = manhattan3D(world.grid, unitTile, center);
    if (d < bestDist) {
      bestDist = d;
      targetWs = bId;
      wsCenter = center;
    }
  }
  if (targetWs === NO_BUILDING || wsCenter === null) return false;

  // Match all requested tags to distinct unreserved ON_TILE items in unitRegion.
  const matched: ItemId[] = [];
  const used = new Set<ItemId>();
  for (const tag of tags) {
    let found: ItemId = NO_ITEM;
    let foundDist = 0x7fffffff;
    for (let rawItem = 1; rawItem < world.items.nextId; rawItem++) {
      const itId = asItemId(rawItem);
      if (used.has(itId)) continue;
      if (getU8(world.items.columns.alive, itId) === 0) continue;
      if (getU16(world.items.columns.artifactId, itId) !== 0) continue;
      const itCount = getU32(world.items.columns.count, itId);
      if (getAvailableItemCount(world.reservations, itId, itCount) <= 0) continue;
      if (getItemLocationKind(world.placement, itId) !== LocationKind.ON_TILE) continue;
      const itTile = asTileIndex(getItemLocationTarget(world.placement, itId));
      if (getTileRegion(world.regions, itTile) !== unitRegion) continue;
      if (!itemMatchesMoodTag(world, itId, tag)) continue;
      const d = manhattan3D(world.grid, wsCenter, itTile);
      if (d < foundDist || (d === foundDist && itId < found)) {
        foundDist = d;
        found = itId;
      }
    }
    if (found === NO_ITEM) return false;
    used.add(found);
    matched.push(found);
  }

  const firstItem = matched[0];
  if (firstItem === undefined) return false;
  const firstTile = asTileIndex(getItemLocationTarget(world.placement, firstItem));
  const path = findPath3D(world.grid, world.regions, unitTile, firstTile, world.pathScratch);
  if (path === null) return false;

  const jobId = allocateJob(world);
  if (!reserveResource(world.reservations, jobId, ResourceKind.BUILDING, targetWs)) {
    world.jobs.columns.status[jobId] = JobStatus.CANCELLED;
    return false;
  }

  const reservedIds: ItemId[] = [];
  for (const mId of matched) {
    if (!reserveItemForJob(world, jobId, mId, 1, unitRegion)) {
      releaseJobAndReindexItems(world, jobId);
      world.jobs.columns.status[jobId] = JobStatus.CANCELLED;
      return false;
    }
    reservedIds.push(mId);
  }

  const primaryId = reservedIds[0] ?? NO_ITEM;
  if (reservedIds.length > 1) {
    world.jobs.extraInputs.set(jobId, reservedIds.slice(1));
  }
  const wsTypeId = asWorkshopTypeId(getU16(bc.workshopTypeId, targetWs));
  const wsDef = getWorkshopTypeDef(world.raws, wsTypeId);

  const jc = world.jobs.columns;
  jc.kind[jobId] = JobKind.STRANGE_MOOD;
  jc.step[jobId] = JobStep.FETCH_ITEM;
  jc.unitId[jobId] = unitId;
  jc.buildingId[jobId] = targetWs;
  jc.itemId[jobId] = primaryId;
  jc.itemCount[jobId] = 1;
  jc.targetTile[jobId] = wsCenter;
  jc.workTile[jobId] = wsCenter;
  jc.laborBit[jobId] = wsDef.laborBit;
  jc.ticksRemaining[jobId] = 16;
  uc.status[unitId] = UnitStatus.WORKING;
  uc.activeJobId[unitId] = jobId;
  uc.moodState[unitId] = MoodState.CRAFTING_ARTIFACT;
  world.units.paths.set(unitId, path);
  return true;
}

function tryAssignShopLuxury(
  world: WorldState,
  unitId: UnitId,
  unitTile: TileIndex,
  unitRegion: RegionId,
): boolean {
  if (!world.economy.policy.enabled) return false;
  const uc = world.units.columns;
  if (getU16(uc.shopCooldown, unitId) > 0) return false;
  const wallet = getI32(uc.wallet, unitId);
  if (wallet <= 0) return false;

  let bestItem: ItemId = NO_ITEM;
  let bestTile: TileIndex | null = null;
  let bestDist = 0x7fffffff;

  for (const [zId, tiles] of world.zones.tilesByZone) {
    if (!isZoneAlive(world.zones, zId)) continue;
    if (getU8(world.zones.columns.role, zId) !== ZoneRole.MARKET) continue;
    for (const tileIdx of tiles) {
      if (getTileRegion(world.regions, tileIdx) !== unitRegion) continue;
      if (isStockpileForExport(world.stockpiles, getStockpileAtTile(world.stockpiles, tileIdx))) {
        continue;
      }
      for (const itemId of getItemsOnTile(world.placement, tileIdx)) {
        if (getU8(world.items.columns.alive, itemId) === 0) continue;
        const avail = getAvailableItemCount(
          world.reservations,
          itemId,
          getU32(world.items.columns.count, itemId),
        );
        if (avail <= 0) continue;
        if (!isMarketGoodItem(world, itemId)) continue;
        const { totalPrice } = getMarketItemPriceBreakdown(world, itemId);
        if (wallet - totalPrice < 10) continue;
        const d = manhattan3D(world.grid, unitTile, tileIdx);
        if (d < bestDist || (d === bestDist && itemId < bestItem)) {
          bestDist = d;
          bestItem = itemId;
          bestTile = tileIdx;
        }
      }
    }
  }

  if (bestItem === NO_ITEM || bestTile === null) return false;
  const path = findPath3D(world.grid, world.regions, unitTile, bestTile, world.pathScratch);
  if (path === null) return false;

  const jobId = allocateJob(world);
  if (!reserveItemForJob(world, jobId, bestItem, 1, unitRegion)) {
    world.jobs.columns.status[jobId] = JobStatus.CANCELLED;
    return false;
  }

  const jc = world.jobs.columns;
  jc.kind[jobId] = JobKind.SHOP_LUXURY;
  jc.step[jobId] = path.length === 0 ? JobStep.WORK : JobStep.MOVE_TO_WORK;
  jc.unitId[jobId] = unitId;
  jc.itemId[jobId] = bestItem;
  jc.itemCount[jobId] = 1;
  jc.targetTile[jobId] = bestTile;
  jc.workTile[jobId] = bestTile;
  jc.ticksRemaining[jobId] = 4;
  uc.status[unitId] = UnitStatus.WORKING;
  uc.activeJobId[unitId] = jobId;
  world.units.paths.set(unitId, path);
  return true;
}

function tryAssignGuildhallVisit(
  world: WorldState,
  unitId: UnitId,
  unitTile: TileIndex,
  unitRegion: RegionId,
): boolean {
  if (isTileInZoneRole(world, unitTile, ZoneRole.GUILDHALL)) return false;
  const dest = findClosestZoneTileInRegion(world, ZoneRole.GUILDHALL, unitRegion, unitTile);
  if (dest === null) return false;
  const path = findPath3D(world.grid, world.regions, unitTile, dest, world.pathScratch);
  if (path === null) return false;

  const jobId = allocateJob(world);
  const jc = world.jobs.columns;
  jc.kind[jobId] = JobKind.VISIT_GUILDHALL;
  jc.step[jobId] = path.length === 0 ? JobStep.WORK : JobStep.MOVE_TO_WORK;
  jc.unitId[jobId] = unitId;
  jc.targetTile[jobId] = dest;
  jc.workTile[jobId] = dest;
  jc.ticksRemaining[jobId] = 12;
  world.units.columns.status[unitId] = UnitStatus.WORKING;
  world.units.columns.activeJobId[unitId] = jobId;
  world.units.paths.set(unitId, path);
  return true;
}

const GUILDHALL_CRAFT_LABORS = [
  LABOR_BIT_MINING,
  LABOR_BIT_CARPENTRY,
  LABOR_BIT_MASONRY,
  LABOR_BIT_BREWING,
  LABOR_BIT_FARMING,
  LABOR_BIT_COOKING,
  LABOR_BIT_CONSTRUCTION,
  LABOR_BIT_MECHANICS,
  LABOR_BIT_MEDICAL,
  LABOR_BIT_METALCRAFT,
] as const;

function stepGuildhallAuras(world: WorldState): void {
  if (world.tick <= 0 || world.tick % 100 !== 0) return;
  const uc = world.units.columns;
  for (const [zId, tiles] of world.zones.tilesByZone) {
    if (!isZoneAlive(world.zones, zId)) continue;
    if (getU8(world.zones.columns.role, zId) !== ZoneRole.GUILDHALL) continue;
    const present: UnitId[] = [];
    for (let rawId = 1; rawId < world.units.nextId; rawId++) {
      const uId = asUnitId(rawId);
      if (getU8(uc.alive, uId) === 0 || getU8(uc.faction, uId) !== UnitFaction.CITIZEN) continue;
      const t = asTileIndex(getU32(uc.tileIndex, uId));
      if (tiles.has(t)) present.push(uId);
    }
    if (present.length < 2) continue;

    for (const bit of GUILDHALL_CRAFT_LABORS) {
      const members = present.filter((uId) => (getU32(uc.laborMask, uId) & bit) !== 0);
      if (members.length < 2) continue;
      for (const uId of members) {
        incrementUnitSkill(world, uId, bit);
        recordThought(world, uId, ThoughtKind.GUILD_FELLOWSHIP, 8, 1200);
      }
    }
  }
}

function stepPastureLivestock(world: WorldState): void {
  const uc = world.units.columns;
  for (let rawId = 1; rawId < world.units.nextId; rawId++) {
    const uId = asUnitId(rawId);
    if (getU8(uc.alive, uId) === 0) continue;
    if (getU8(uc.faction, uId) !== UnitFaction.LIVESTOCK) continue;
    const uTile = asTileIndex(getU32(uc.tileIndex, uId));

    if (isTileInZoneRole(world, uTile, ZoneRole.PASTURE)) {
      const next = getU16(uc.pastureTimer, uId) + 1;
      if (next >= TICKS_PER_DAY) {
        uc.pastureTimer[uId] = 0;
        const cType = getU16(uc.creatureTypeId, uId);
        const def = world.raws.creatureTypesById[cType];
        if (def !== undefined) {
          const x = indexToX(world.grid, uTile);
          const y = indexToY(world.grid, uTile);
          const z = indexToZ(world.grid, uTile);
          if (def.tags.includes("PRODUCES_WOOL")) {
            spawnOrMergeItemOnTile(
              world,
              world.woolFleeceItemTypeId,
              world.woolMaterialId,
              1,
              x,
              y,
              z,
            );
          } else if (def.tags.includes("PRODUCES_MILK")) {
            spawnOrMergeItemOnTile(
              world,
              world.milkBucketItemTypeId,
              world.milkMaterialId,
              1,
              x,
              y,
              z,
            );
          } else if (def.tags.includes("PRODUCES_EGG")) {
            spawnOrMergeItemOnTile(world, world.eggItemTypeId, world.eggMaterialId, 2, x, y, z);
          }
        }
      } else {
        uc.pastureTimer[uId] = next;
      }
    } else if (world.tick % 200 === 0 && getU8(uc.status, uId) === UnitStatus.IDLE) {
      const uReg = getTileRegion(world.regions, uTile);
      if (uReg === NO_REGION) continue;
      const pastureTile = findClosestZoneTileInRegion(world, ZoneRole.PASTURE, uReg, uTile);
      if (pastureTile === null) continue;
      const path = findPath3D(world.grid, world.regions, uTile, pastureTile, world.pathScratch);
      if (path === null) continue;
      const jobId = allocateJob(world);
      const jc = world.jobs.columns;
      jc.kind[jobId] = JobKind.PASTURE_GRAZE;
      jc.step[jobId] = path.length === 0 ? JobStep.WORK : JobStep.MOVE_TO_WORK;
      jc.unitId[jobId] = uId;
      jc.targetTile[jobId] = pastureTile;
      jc.workTile[jobId] = pastureTile;
      jc.ticksRemaining[jobId] = 2;
      uc.status[uId] = UnitStatus.WORKING;
      uc.activeJobId[uId] = jobId;
      world.units.paths.set(uId, path);
    }
  }
}

function assignJobs(world: WorldState): void {
  const uc = world.units.columns;
  const citizens: UnitId[] = [];
  const hostiles: UnitId[] = [];
  const idleCitizens: UnitId[] = [];
  const rescuePatients: UnitId[] = [];
  const admittedPatients: UnitId[] = [];

  for (let rawId = 1; rawId < world.units.nextId; rawId++) {
    const uId = asUnitId(rawId);
    if (getU8(uc.alive, uId) === 0) continue;
    const uTile = asTileIndex(getU32(uc.tileIndex, uId));
    const revealed = isTileRevealedAt(world.grid, uTile);
    const faction = getU8(uc.faction, uId);
    const acousticallyWoken =
      !revealed &&
      faction === UnitFaction.HOSTILE &&
      getTileStratumLayerAt(world.grid, uTile) !== StratumLayer.HELL &&
      world.hazards.acousticallyWokenUnits.has(uId);
    if (!revealed && !acousticallyWoken) continue;
    if (
      faction === UnitFaction.LIVESTOCK ||
      faction === UnitFaction.WILDLIFE ||
      faction === UnitFaction.MERCHANT
    ) {
      continue;
    }
    if (faction === UnitFaction.HOSTILE) {
      hostiles.push(uId);
    } else {
      citizens.push(uId);
      const mState = getU8(uc.medicalState, uId) as MedicalState;
      if (mState === MedicalState.NEEDS_RESCUE) {
        rescuePatients.push(uId);
      } else if (mState === MedicalState.RESTING_UNDX || mState === MedicalState.DIAGNOSED) {
        admittedPatients.push(uId);
      }
      const incapacitated =
        (getU8(uc.woundFlags, uId) & WoundFlag.IMPAIRED_STAND) !== 0 ||
        mState === MedicalState.RESTING_UNDX ||
        mState === MedicalState.DIAGNOSED ||
        mState === MedicalState.RECOVERING;
      if (getU8(uc.status, uId) === UnitStatus.IDLE && !incapacitated) {
        idleCitizens.push(uId);
      }
    }
  }

  // Hostile raiders use 4-phase Fog-Fair Siege Controller & hazard-weighted routing.
  const tacCb = makeTacticalCallbacks();
  for (const hId of hostiles) {
    if (getU8(uc.status, hId) !== UnitStatus.IDLE) continue;
    const hTile = asTileIndex(getU32(uc.tileIndex, hId));
    if (
      getTileStratumLayerAt(world.grid, hTile) === StratumLayer.HELL &&
      world.tickDiagnostics !== undefined
    ) {
      world.tickDiagnostics.hellAiTicks++;
    }
    const wokenEntry = world.hazards.acousticallyWokenUnits.get(hId);
    if (wokenEntry !== undefined && !isTileRevealedAt(world.grid, hTile)) {
      // Move unrevealed woken predator toward the walkable tile in its cave closest to the acoustic origin.
      const hRegion = getTileRegion(world.regions, hTile);
      const tx = indexToX(world.grid, wokenEntry.targetTile);
      const ty = indexToY(world.grid, wokenEntry.targetTile);
      const tz = indexToZ(world.grid, wokenEntry.targetTile);
      const hx = indexToX(world.grid, hTile);
      const hy = indexToY(world.grid, hTile);
      const hz = indexToZ(world.grid, hTile);
      let bestTile: TileIndex = hTile;
      let bestDist = Math.abs(hx - tx) + Math.abs(hy - ty) + Math.abs(hz - tz);
      for (let dy = -4; dy <= 4; dy++) {
        for (let dx = -4; dx <= 4; dx++) {
          const cx = hx + dx;
          const cy = hy + dy;
          if (!inBounds(world.grid, cx, cy, hz)) continue;
          const cIdx = coordsToIndex(world.grid, cx, cy, hz);
          if (getTileRegion(world.regions, cIdx) !== hRegion) continue;
          const d = Math.abs(cx - tx) + Math.abs(cy - ty) + Math.abs(hz - tz);
          if (d < bestDist) {
            bestDist = d;
            bestTile = cIdx;
          }
        }
      }
      if (bestTile !== hTile) {
        const path = findPath3D(world.grid, world.regions, hTile, bestTile, world.pathScratch);
        if (path !== null && path.length > 0) {
          const jobId = allocateJob(world);
          const jc = world.jobs.columns;
          jc.kind[jobId] = JobKind.SQUAD_STATION;
          jc.step[jobId] = JobStep.MOVE_TO_WORK;
          jc.unitId[jobId] = hId;
          jc.targetTile[jobId] = bestTile;
          jc.workTile[jobId] = bestTile;
          jc.ticksRemaining[jobId] = 1;
          world.units.columns.status[hId] = UnitStatus.WORKING;
          world.units.columns.activeJobId[hId] = jobId;
          world.units.paths.set(hId, path);
        }
      }
      continue;
    }
    tryAssignHostileTacticalJob(world, hId, citizens, tacCb);
  }

  if (idleCitizens.length === 0) return;

  // Build per-tick candidate lists once (O(N), not O(Units * N)).
  const miningTargets: TileIndex[] = [];
  const smoothTargets: TileIndex[] = [];
  const chopTreeTargets: TileIndex[] = [];
  const gatherPlantTargets: TileIndex[] = [];
  if (world.designatedTiles.size > 0) {
    for (const tileIdx of world.designatedTiles) {
      if (isResourceReserved(world.reservations, ResourceKind.TILE, tileIdx)) continue;
      const desig = getTileDesignationAt(world.grid, tileIdx);
      if (desig === DesignationFlag.NONE) {
        world.designatedTiles.delete(tileIdx);
        continue;
      }
      if (desig === DesignationFlag.SMOOTH) {
        smoothTargets.push(tileIdx);
      } else if (desig === DesignationFlag.CHOP_TREE) {
        if (world.surfacePlants.get(tileIdx)?.kind === SurfacePlantKind.TREE) {
          chopTreeTargets.push(tileIdx);
        } else {
          setTileDesignationAt(world.grid, tileIdx, DesignationFlag.NONE);
          world.designatedTiles.delete(tileIdx);
        }
      } else if (desig === DesignationFlag.GATHER_PLANT) {
        if (world.surfacePlants.get(tileIdx)?.kind === SurfacePlantKind.SHRUB) {
          gatherPlantTargets.push(tileIdx);
        } else {
          setTileDesignationAt(world.grid, tileIdx, DesignationFlag.NONE);
          world.designatedTiles.delete(tileIdx);
        }
      } else {
        miningTargets.push(tileIdx);
      }
    }
  }
  miningTargets.sort((a, b) => a - b);
  smoothTargets.sort((a, b) => a - b);
  chopTreeTargets.sort((a, b) => a - b);
  gatherPlantTargets.sort((a, b) => a - b);

  const prioritySealTargets: TileIndex[] = [];
  const terrainConstructTargets: TileIndex[] = [];
  if (world.constructions.size > 0) {
    for (const [tileIdx, plan] of world.constructions) {
      if (isResourceReserved(world.reservations, ResourceKind.TILE, tileIdx)) continue;
      if (plan.prioritySeal) {
        prioritySealTargets.push(tileIdx);
      } else {
        terrainConstructTargets.push(tileIdx);
      }
    }
    prioritySealTargets.sort((a, b) => a - b);
    terrainConstructTargets.sort((a, b) => a - b);
  }

  const readyBuildings: BuildingId[] = [];
  const harvestFarms: BuildingId[] = [];
  const queuedWorkshops: BuildingId[] = [];
  const leverTargets: BuildingId[] = [];
  let hasHospitalChests = false;
  let hasAnyHospitalChest = false;
  const bc = world.buildings.columns;
  for (let rawId = 1; rawId < world.buildings.nextId; rawId++) {
    const bId = asBuildingId(rawId);
    if (getU8(bc.alive, bId) === 0) continue;
    const status = getU8(bc.status, bId) as BuildingStatus;
    const isReservedBuilding = isResourceReserved(world.reservations, ResourceKind.BUILDING, bId);
    if (status === BuildingStatus.COMPLETE) {
      const wsId = asWorkshopTypeId(getU16(bc.workshopTypeId, bId));
      if (getWorkshopTypeDef(world.raws, wsId).code === "CHEST_BUILDING") {
        const center = getBuildingCenterTile(world.buildings, world.grid, bId);
        if (isTileInZoneRole(world, center, ZoneRole.HOSPITAL)) {
          hasAnyHospitalChest = true;
          if (!isReservedBuilding) {
            hasHospitalChests = true;
          }
        }
      }
      if (isReservedBuilding) continue;
      if (wsId === world.leverWorkshopTypeId && getU8(bc.pullRequested, bId) === 1) {
        leverTargets.push(bId);
      }
      if (getU8(bc.cropReady, bId) === 1) {
        harvestFarms.push(bId);
      } else if (getI32(bc.cropTicksRemaining, bId) === 0) {
        const q = world.buildings.reactionQueues.get(bId);
        if (q !== undefined && q.length > 0) {
          queuedWorkshops.push(bId);
        }
      }
    } else if (!isReservedBuilding && status === BuildingStatus.PLANNED_READY) {
      readyBuildings.push(bId);
    }
  }

  let hasMarketZones = false;
  for (const zId of world.zones.tilesByZone.keys()) {
    if (isZoneAlive(world.zones, zId) && getU8(world.zones.columns.role, zId) === ZoneRole.MARKET) {
      hasMarketZones = true;
      break;
    }
  }

  let hasActiveVerticalLogistics = false;
  for (let rawId = 1; rawId < world.buildings.nextId; rawId++) {
    const bId = asBuildingId(rawId);
    if (getU8(bc.alive, bId) === 1 && getU8(bc.status, bId) === BuildingStatus.COMPLETE) {
      const wsId = asWorkshopTypeId(getU16(bc.workshopTypeId, bId));
      if (wsId === world.chuteInletWorkshopTypeId || wsId === world.winchHoistWorkshopTypeId) {
        hasActiveVerticalLogistics = true;
        break;
      }
    }
  }

  let hasDesiredCountStockpiles = false;
  for (const spId of world.stockpiles.tilesByStockpile.keys()) {
    if (getStockpileDesiredCount(world.stockpiles, spId) > 0) {
      hasDesiredCountStockpiles = true;
      break;
    }
  }

  const hasStockpiles =
    world.stockpiles.tilesByStockpile.size > 0 ||
    world.stagingTiles.size > 0 ||
    hasHospitalChests ||
    hasMarketZones ||
    hasActiveVerticalLogistics;
  const haulCandidates: ItemId[] = [];
  if (hasStockpiles) {
    for (const byRegion of world.placement.freeItemsByTypeAndRegion.values()) {
      for (const bucket of byRegion.values()) {
        for (const itemId of bucket) {
          if (getU8(world.items.columns.alive, itemId) === 1) {
            const itType = asItemTypeId(getU16(world.items.columns.itemTypeId, itemId));
            if (
              itType === world.coinItemTypeId ||
              itType === world.wheelbarrowItemTypeId ||
              itType === world.handcartItemTypeId
            ) {
              continue;
            }
            haulCandidates.push(itemId);
          }
        }
      }
    }
    haulCandidates.sort((a, b) => a - b);
  }

  let miningReachableRegions: Set<RegionId> | null = null;
  const noHaulDestByRegion = new Map<RegionId, Set<ItemId>>();

  for (const unitId of idleCitizens) {
    const unitTile = asTileIndex(getU32(uc.tileIndex, unitId));
    const unitRegion = getTileRegion(world.regions, unitTile);
    if (unitRegion === NO_REGION) continue;

    // 1. Needs preemption (drink, communal eat, bedroom/barracks sleep, temple, tavern)
    if (tryAssignNeedJob(world, unitId, unitTile, unitRegion)) continue;

    // 1b. Strange mood claim & artifact crafting
    if (tryAssignStrangeMood(world, unitId, unitTile, unitRegion)) continue;

    // 2. Squad uniform equipping (non-deadlocking single finished item reservation)
    if (tryAssignEquipUniform(world, unitId, unitTile, unitRegion)) continue;

    // 2b. Tactical wounded extraction (DragToSafety, BUDDY_PAIR priority)
    if (tryAssignDragToSafety(world, unitId, unitTile, unitRegion, tacCb)) continue;

    // 2c. Persistent RelationTable standing orders (ESCORT, WATCH_AND_ALERT, SUPPLY_FEED, CLEAR_BEHIND, RELIEVE_SHIFT)
    if (tryAssignRelationJob(world, unitId, unitTile, unitRegion, hostiles, tacCb)) continue;

    // 3. Combat response
    if (tryAssignCombatForUnit(world, unitId, unitTile, unitRegion, hostiles)) continue;

    // 3b. Squad station/train schedule
    if (tryAssignSquadDuty(world, unitId, unitTile, unitRegion)) continue;

    // 3c. Domestic luxury shopping at Market zones (strictly excludes restricted stock tags)
    if (tryAssignShopLuxury(world, unitId, unitTile, unitRegion)) continue;

    // 3c2. Clergy jobs (Priest: funerals for unburied dead, counseling stressed citizens, squad blessings)
    if (isUnitPriest(world, unitId)) {
      const unburied = findUnburiedDeadForFuneral(world);
      if (unburied !== undefined) {
        const destTile = findTempleAnchorTile(world, unitRegion) ?? unitTile;
        const path = findPath3D(world.grid, world.regions, unitTile, destTile, world.pathScratch);
        if (path !== null) {
          const jobId = allocateJob(world);
          const jc = world.jobs.columns;
          jc.kind[jobId] = JobKind.OFFICIATE_FUNERAL;
          jc.step[jobId] = path.length > 0 ? JobStep.MOVE_TO_WORK : JobStep.WORK;
          jc.unitId[jobId] = unitId;
          jc.targetTile[jobId] = destTile;
          jc.workTile[jobId] = destTile;
          jc.itemCount[jobId] = unburied.unitId;
          jc.ticksRemaining[jobId] = 20;
          markFuneralJobAssigned(world, unburied.unitId, jobId);
          uc.status[unitId] = UnitStatus.WORKING;
          uc.activeJobId[unitId] = jobId;
          world.units.paths.set(unitId, path);
          continue;
        }
      }
      const stressedId = findStressedCitizenForCounsel(world, unitId, unitRegion);
      if (stressedId !== NO_UNIT) {
        const targetTile = asTileIndex(getU32(uc.tileIndex, stressedId));
        const path = findPath3D(world.grid, world.regions, unitTile, targetTile, world.pathScratch);
        if (path !== null) {
          const jobId = allocateJob(world);
          const jc = world.jobs.columns;
          jc.kind[jobId] = JobKind.COUNSEL_CITIZEN;
          jc.step[jobId] = path.length > 0 ? JobStep.MOVE_TO_WORK : JobStep.WORK;
          jc.unitId[jobId] = unitId;
          jc.targetTile[jobId] = targetTile;
          jc.workTile[jobId] = targetTile;
          jc.itemCount[jobId] = stressedId;
          jc.ticksRemaining[jobId] = 15;
          uc.status[unitId] = UnitStatus.WORKING;
          uc.activeJobId[unitId] = jobId;
          world.units.paths.set(unitId, path);
          continue;
        }
      }
      const sqId = findUnblessedActiveSquad(world);
      if (sqId !== NO_SQUAD) {
        const destTile = findTempleAnchorTile(world, unitRegion) ?? unitTile;
        const path = findPath3D(world.grid, world.regions, unitTile, destTile, world.pathScratch);
        if (path !== null) {
          const jobId = allocateJob(world);
          const jc = world.jobs.columns;
          jc.kind[jobId] = JobKind.BLESS_SQUAD;
          jc.step[jobId] = path.length > 0 ? JobStep.MOVE_TO_WORK : JobStep.WORK;
          jc.unitId[jobId] = unitId;
          jc.targetTile[jobId] = destTile;
          jc.workTile[jobId] = destTile;
          jc.itemCount[jobId] = sqId;
          jc.ticksRemaining[jobId] = 15;
          uc.status[unitId] = UnitStatus.WORKING;
          uc.activeJobId[unitId] = jobId;
          world.units.paths.set(unitId, path);
          continue;
        }
      }
    }

    // 3c3. Broker 100-tick SignManifest appraisal job when an unsigned caravan is at TRADE_ZONE
    const roleForBroker = getU8(uc.nobleRole, unitId) as UnitNobleRole;
    if (
      (roleForBroker === UnitNobleRole.BROKER ||
        roleForBroker === UnitNobleRole.BOOKKEEPER ||
        roleForBroker === UnitNobleRole.EXPEDITION_LEADER) &&
      world.trade.activeCaravans.length > 0
    ) {
      const unsigned = world.trade.activeCaravans.find(
        (c) => !c.manifestSigned && !c.settled && c.brokerUnitId === NO_UNIT,
      );
      if (
        unsigned !== undefined &&
        getTileRegion(world.regions, unsigned.anchorTile) === unitRegion
      ) {
        const path = findPath3D(
          world.grid,
          world.regions,
          unitTile,
          unsigned.anchorTile,
          world.pathScratch,
        );
        if (path !== null) {
          const jobId = allocateJob(world);
          const jc = world.jobs.columns;
          jc.kind[jobId] = JobKind.SIGN_MANIFEST;
          jc.step[jobId] = path.length > 0 ? JobStep.MOVE_TO_WORK : JobStep.WORK;
          jc.unitId[jobId] = unitId;
          jc.targetTile[jobId] = unsigned.anchorTile;
          jc.workTile[jobId] = unsigned.anchorTile;
          jc.itemCount[jobId] = unsigned.caravanId;
          jc.ticksRemaining[jobId] = 100;
          unsigned.brokerUnitId = unitId;
          uc.status[unitId] = UnitStatus.WORKING;
          uc.activeJobId[unitId] = jobId;
          world.units.paths.set(unitId, path);
          continue;
        }
      }
    }

    // 3d. Hard preemption for PRIORITY_SEAL terrain constructions (even if mining skill >> masonry skill)
    if (
      prioritySealTargets.length > 0 &&
      canUnitTakeLabor(world, unitId, LABOR_BIT_MASONRY) >= 0 &&
      tryAssignTerrainConstruction(world, unitId, unitTile, unitRegion, prioritySealTargets)
    ) {
      continue;
    }

    // 4. Score available work categories via hybrid labor matching
    const candidates: {
      category:
        | "MINE"
        | "SMOOTH"
        | "CHOP_TREE"
        | "GATHER_PLANT"
        | "CONSTRUCT"
        | "CONSTRUCT_TERRAIN"
        | "HARVEST"
        | "REACTION"
        | "HAUL"
        | "LEVER"
        | "RESCUE"
        | "MEDICAL";
      score: number;
    }[] = [];
    const rescueScore =
      rescuePatients.length > 0
        ? Math.max(
            canUnitTakeLabor(world, unitId, LABOR_BIT_MEDICAL),
            canUnitTakeLabor(world, unitId, LABOR_BIT_HAULING),
          )
        : -1;
    if (rescueScore >= 0) candidates.push({ category: "RESCUE", score: rescueScore + 8 });
    const medScore =
      admittedPatients.length > 0 ? canUnitTakeLabor(world, unitId, LABOR_BIT_MEDICAL) : -1;
    if (medScore >= 0) candidates.push({ category: "MEDICAL", score: medScore + 7 });
    const leverScore =
      leverTargets.length > 0 ? canUnitTakeLabor(world, unitId, LABOR_BIT_MECHANICS) : -1;
    if (leverScore >= 0) candidates.push({ category: "LEVER", score: leverScore + 6 });
    const mineScore =
      miningTargets.length > 0 ? canUnitTakeLabor(world, unitId, LABOR_BIT_MINING) : -1;
    if (mineScore >= 0) candidates.push({ category: "MINE", score: mineScore + 2 });
    const chopScore =
      chopTreeTargets.length > 0 ? canUnitTakeLabor(world, unitId, LABOR_BIT_WOODCUTTING) : -1;
    if (chopScore >= 0) candidates.push({ category: "CHOP_TREE", score: chopScore + 2 });
    const gatherScore =
      gatherPlantTargets.length > 0 ? canUnitTakeLabor(world, unitId, LABOR_BIT_FARMING) : -1;
    if (gatherScore >= 0) candidates.push({ category: "GATHER_PLANT", score: gatherScore + 2 });
    const smoothScore =
      smoothTargets.length > 0 ? canUnitTakeLabor(world, unitId, LABOR_BIT_MASONRY) : -1;
    if (smoothScore >= 0) candidates.push({ category: "SMOOTH", score: smoothScore });
    const buildScore =
      readyBuildings.length > 0 ? canUnitTakeLabor(world, unitId, LABOR_BIT_CONSTRUCTION) : -1;
    if (buildScore >= 0) candidates.push({ category: "CONSTRUCT", score: buildScore + 3 });
    const terrainBuildScore =
      terrainConstructTargets.length > 0 ? canUnitTakeLabor(world, unitId, LABOR_BIT_MASONRY) : -1;
    if (terrainBuildScore >= 0) {
      candidates.push({ category: "CONSTRUCT_TERRAIN", score: terrainBuildScore + 3 });
    }
    const harvestScore =
      harvestFarms.length > 0 ? canUnitTakeLabor(world, unitId, LABOR_BIT_FARMING) : -1;
    if (harvestScore >= 0) candidates.push({ category: "HARVEST", score: harvestScore + 4 });
    if (queuedWorkshops.length > 0) {
      let bestWsScore = -1;
      for (const bId of queuedWorkshops) {
        const q = world.buildings.reactionQueues.get(bId);
        const task = q?.[0];
        if (task === undefined) continue;
        const rDef = getReactionDef(world.raws, task.reactionId);
        const s = canUnitTakeLabor(world, unitId, rDef.laborBit);
        if (s > bestWsScore) bestWsScore = s;
      }
      if (bestWsScore >= 0) candidates.push({ category: "REACTION", score: bestWsScore + 3 });
    }
    const haulScore =
      haulCandidates.length > 0 ? canUnitTakeLabor(world, unitId, LABOR_BIT_HAULING) : -1;
    if (haulScore >= 0) {
      const stagingHaulBoost =
        world.stagingTiles.size > 0 && getU8(uc.skillMasonry, unitId) < 3 ? 4 : -1;
      candidates.push({ category: "HAUL", score: haulScore + stagingHaulBoost });
    }

    candidates.sort((a, b) => b.score - a.score);

    let assigned = false;
    for (const cand of candidates) {
      if (assigned) break;

      if (cand.category === "RESCUE") {
        assigned = tryAssignPatientRescue(world, unitId, unitTile, unitRegion, rescuePatients);
      } else if (cand.category === "MEDICAL") {
        assigned = tryAssignMedicalTreatment(world, unitId, unitTile, unitRegion, admittedPatients);
      } else if (cand.category === "LEVER") {
        assigned = tryAssignPullLever(world, unitId, unitTile, unitRegion, leverTargets);
      } else if (cand.category === "MINE") {
        if (miningReachableRegions === null) {
          miningReachableRegions = new Set<RegionId>();
          for (let i = 0; i < miningTargets.length; i++) {
            const t = miningTargets[i];
            if (t === undefined) continue;
            const workTiles = findMiningWorkTiles(world.grid, t);
            for (let j = 0; j < workTiles.length; j++) {
              const wt = workTiles[j];
              if (wt === undefined) continue;
              const r = getTileRegion(world.regions, wt);
              if (r !== NO_REGION) miningReachableRegions.add(r);
            }
          }
        }
        if (miningReachableRegions.has(unitRegion)) {
          assigned = tryAssignMining(world, unitId, unitTile, unitRegion, miningTargets);
        }
      } else if (cand.category === "CHOP_TREE") {
        assigned = tryAssignChopTree(world, unitId, unitTile, unitRegion, chopTreeTargets);
      } else if (cand.category === "GATHER_PLANT") {
        assigned = tryAssignGatherPlant(world, unitId, unitTile, unitRegion, gatherPlantTargets);
      } else if (cand.category === "SMOOTH") {
        assigned = tryAssignSmoothing(world, unitId, unitTile, unitRegion, smoothTargets);
      } else if (cand.category === "CONSTRUCT") {
        assigned = tryAssignConstruction(world, unitId, unitTile, unitRegion, readyBuildings);
      } else if (cand.category === "CONSTRUCT_TERRAIN") {
        assigned = tryAssignTerrainConstruction(
          world,
          unitId,
          unitTile,
          unitRegion,
          terrainConstructTargets,
        );
      } else if (cand.category === "HARVEST") {
        assigned = tryAssignFarmHarvest(world, unitId, unitTile, unitRegion, harvestFarms);
      } else if (cand.category === "REACTION") {
        assigned = tryAssignWorkshopReaction(world, unitId, unitTile, unitRegion, queuedWorkshops);
      } else if (cand.category === "HAUL") {
        assigned = tryAssignHaul(
          world,
          unitId,
          unitTile,
          unitRegion,
          haulCandidates,
          hasDesiredCountStockpiles,
          hasActiveVerticalLogistics,
          hasAnyHospitalChest,
          hasMarketZones,
          noHaulDestByRegion,
        );
      }
    }

    if (!assigned) {
      tryAssignGuildhallVisit(world, unitId, unitTile, unitRegion);
    }
  }
}

function insertTopKTile(
  topTiles: TileIndex[],
  topDists: number[],
  k: number,
  tile: TileIndex,
  dist: number,
): void {
  const len = topTiles.length;
  if (len === k) {
    const lastD = topDists[k - 1] ?? 0x7fffffff;
    const lastT = topTiles[k - 1] ?? asTileIndex(0x7fffffff);
    if (dist > lastD || (dist === lastD && tile >= lastT)) return;
  }
  let pos = len < k ? len : k - 1;
  if (len < k) {
    topTiles.push(tile);
    topDists.push(dist);
  }
  while (pos > 0) {
    const prevD = topDists[pos - 1] ?? 0;
    const prevT = topTiles[pos - 1] ?? asTileIndex(0);
    if (dist < prevD || (dist === prevD && tile < prevT)) {
      topTiles[pos] = prevT;
      topDists[pos] = prevD;
      pos -= 1;
    } else {
      break;
    }
  }
  topTiles[pos] = tile;
  topDists[pos] = dist;
}

function tryAssignMining(
  world: WorldState,
  unitId: UnitId,
  unitTile: TileIndex,
  unitRegion: RegionId,
  miningTargets: TileIndex[],
): boolean {
  const hasTool = unitHasMiningTool(world, unitId);
  let pickItemId: ItemId = NO_ITEM;
  let pickPath: TileIndex[] | null = null;
  let pickTile: TileIndex | undefined;

  if (!hasTool) {
    pickItemId = findClosestFreeItemOfTypeInRegion(
      world,
      world.pickItemTypeId,
      unitRegion,
      unitTile,
    );
    if (pickItemId === NO_ITEM) return false;
    pickTile = asTileIndex(getItemLocationTarget(world.placement, pickItemId));
  }

  const origin = pickTile ?? unitTile;
  // Select top-4 targets by Manhattan distance from origin without full sort allocations.
  const topTiles: TileIndex[] = [];
  const topDists: number[] = [];
  for (let i = 0; i < miningTargets.length; i++) {
    const t = miningTargets[i];
    if (t === undefined) continue;
    if (isResourceReserved(world.reservations, ResourceKind.TILE, t)) continue;
    insertTopKTile(topTiles, topDists, 4, t, manhattan3D(world.grid, origin, t));
  }

  for (let i = 0; i < topTiles.length; i++) {
    const targetTile = topTiles[i];
    if (targetTile === undefined) continue;
    const desig = getTileDesignationAt(world.grid, targetTile);
    if (
      desig === DesignationFlag.NONE ||
      desig === DesignationFlag.SMOOTH ||
      desig === DesignationFlag.CHOP_TREE ||
      desig === DesignationFlag.GATHER_PLANT
    ) {
      continue;
    }
    const workChoice = chooseReachableWorkTile(world, origin, targetTile);
    if (workChoice === null) continue;

    if (!hasTool && pickTile !== undefined && pickPath === null) {
      pickPath = findPath3D(world.grid, world.regions, unitTile, pickTile, world.pathScratch);
      if (pickPath === null) return false;
    }

    const jobId = allocateJob(world);
    if (!reserveResource(world.reservations, jobId, ResourceKind.TILE, targetTile)) {
      world.jobs.columns.status[jobId] = JobStatus.CANCELLED;
      continue;
    }

    let step: JobStep;
    if (!hasTool && pickItemId !== NO_ITEM) {
      if (!reserveResource(world.reservations, jobId, ResourceKind.ITEM, pickItemId)) {
        releaseResource(world.reservations, jobId, ResourceKind.TILE, targetTile);
        world.jobs.columns.status[jobId] = JobStatus.CANCELLED;
        return false;
      }
      removeFreeItemFromIndex(world.placement, pickItemId, world.pickItemTypeId, unitRegion);
      step = JobStep.FETCH_TOOL;
      world.units.paths.set(unitId, pickPath ?? []);
    } else {
      step = JobStep.MOVE_TO_WORK;
      world.units.paths.set(unitId, workChoice.path);
    }

    const matId = getTileMaterialAt(world.grid, targetTile);
    const baseTicks = matId === MAT_AIR ? 4 : getMaterialDef(world.raws, matId).digTicks;
    const jitter = nextInt(world.prng, 2);
    const skill = getU8(world.units.columns.skillMining, unitId);
    const jc = world.jobs.columns;
    jc.kind[jobId] = JobKind.MINE;
    jc.step[jobId] = step;
    jc.unitId[jobId] = unitId;
    jc.targetTile[jobId] = targetTile;
    jc.workTile[jobId] = workChoice.workTile;
    jc.toolItemId[jobId] = pickItemId;
    jc.designation[jobId] = desig;
    jc.laborBit[jobId] = LABOR_BIT_MINING;
    jc.ticksRemaining[jobId] = applySkillSpeedup(baseTicks + jitter, skill);

    world.units.columns.status[unitId] = UnitStatus.WORKING;
    world.units.columns.activeJobId[unitId] = jobId;
    world.units.columns.moveCooldown[unitId] = 0;
    return true;
  }
  return false;
}

function tryAssignChopTree(
  world: WorldState,
  unitId: UnitId,
  unitTile: TileIndex,
  unitRegion: RegionId,
  chopTreeTargets: TileIndex[],
): boolean {
  const hasTool = unitHasWoodcuttingTool(world, unitId);
  let axeItemId: ItemId = NO_ITEM;
  let axePath: TileIndex[] | null = null;
  let axeTile: TileIndex | undefined;

  if (!hasTool) {
    axeItemId = findClosestFreeItemOfTypeInRegion(world, world.axeItemTypeId, unitRegion, unitTile);
    if (axeItemId === NO_ITEM) return false;
    axeTile = asTileIndex(getItemLocationTarget(world.placement, axeItemId));
  }

  const origin = axeTile ?? unitTile;
  const topTiles: TileIndex[] = [];
  const topDists: number[] = [];
  for (let i = 0; i < chopTreeTargets.length; i++) {
    const t = chopTreeTargets[i];
    if (t === undefined) continue;
    if (
      isResourceReserved(world.reservations, ResourceKind.TILE, t) ||
      getTileRegion(world.regions, t) !== unitRegion ||
      world.surfacePlants.get(t)?.kind !== SurfacePlantKind.TREE
    ) {
      continue;
    }
    insertTopKTile(topTiles, topDists, 4, t, manhattan3D(world.grid, origin, t));
  }

  for (let i = 0; i < topTiles.length; i++) {
    const targetTile = topTiles[i];
    if (targetTile === undefined) continue;
    const pathToTree = findPath3D(world.grid, world.regions, origin, targetTile, world.pathScratch);
    if (pathToTree === null) continue;

    if (!hasTool && axeTile !== undefined && axePath === null) {
      axePath = findPath3D(world.grid, world.regions, unitTile, axeTile, world.pathScratch);
      if (axePath === null) return false;
    }

    const jobId = allocateJob(world);
    if (!reserveResource(world.reservations, jobId, ResourceKind.TILE, targetTile)) {
      world.jobs.columns.status[jobId] = JobStatus.CANCELLED;
      continue;
    }

    let step: JobStep;
    if (!hasTool && axeItemId !== NO_ITEM) {
      if (!reserveResource(world.reservations, jobId, ResourceKind.ITEM, axeItemId)) {
        releaseResource(world.reservations, jobId, ResourceKind.TILE, targetTile);
        world.jobs.columns.status[jobId] = JobStatus.CANCELLED;
        return false;
      }
      removeFreeItemFromIndex(world.placement, axeItemId, world.axeItemTypeId, unitRegion);
      step = JobStep.FETCH_TOOL;
      world.units.paths.set(unitId, axePath ?? []);
    } else {
      step = pathToTree.length === 0 ? JobStep.WORK : JobStep.MOVE_TO_WORK;
      world.units.paths.set(unitId, pathToTree);
    }

    const jitter = nextInt(world.prng, 3);
    const skill = getU8(world.units.columns.skillWoodcutting, unitId);
    const jc = world.jobs.columns;
    jc.kind[jobId] = JobKind.CHOP_TREE;
    jc.step[jobId] = step;
    jc.unitId[jobId] = unitId;
    jc.targetTile[jobId] = targetTile;
    jc.workTile[jobId] = targetTile;
    jc.toolItemId[jobId] = axeItemId;
    jc.designation[jobId] = DesignationFlag.CHOP_TREE;
    jc.laborBit[jobId] = LABOR_BIT_WOODCUTTING;
    jc.ticksRemaining[jobId] = applySkillSpeedup(8 + jitter, skill);

    world.units.columns.status[unitId] = UnitStatus.WORKING;
    world.units.columns.activeJobId[unitId] = jobId;
    world.units.columns.moveCooldown[unitId] = 0;
    return true;
  }
  return false;
}

function tryAssignGatherPlant(
  world: WorldState,
  unitId: UnitId,
  unitTile: TileIndex,
  unitRegion: RegionId,
  gatherPlantTargets: TileIndex[],
): boolean {
  const topTiles: TileIndex[] = [];
  const topDists: number[] = [];
  for (let i = 0; i < gatherPlantTargets.length; i++) {
    const t = gatherPlantTargets[i];
    if (t === undefined) continue;
    if (
      isResourceReserved(world.reservations, ResourceKind.TILE, t) ||
      getTileRegion(world.regions, t) !== unitRegion ||
      world.surfacePlants.get(t)?.kind !== SurfacePlantKind.SHRUB
    ) {
      continue;
    }
    insertTopKTile(topTiles, topDists, 4, t, manhattan3D(world.grid, unitTile, t));
  }

  for (let i = 0; i < topTiles.length; i++) {
    const targetTile = topTiles[i];
    if (targetTile === undefined) continue;
    const path = findPath3D(world.grid, world.regions, unitTile, targetTile, world.pathScratch);
    if (path === null) continue;

    const jobId = allocateJob(world);
    if (!reserveResource(world.reservations, jobId, ResourceKind.TILE, targetTile)) {
      world.jobs.columns.status[jobId] = JobStatus.CANCELLED;
      continue;
    }

    const jitter = nextInt(world.prng, 2);
    const skill = getU8(world.units.columns.skillFarming, unitId);
    const jc = world.jobs.columns;
    jc.kind[jobId] = JobKind.GATHER_PLANT;
    jc.step[jobId] = path.length === 0 ? JobStep.WORK : JobStep.MOVE_TO_WORK;
    jc.unitId[jobId] = unitId;
    jc.targetTile[jobId] = targetTile;
    jc.workTile[jobId] = targetTile;
    jc.designation[jobId] = DesignationFlag.GATHER_PLANT;
    jc.laborBit[jobId] = LABOR_BIT_FARMING;
    jc.ticksRemaining[jobId] = applySkillSpeedup(5 + jitter, skill);

    world.units.columns.status[unitId] = UnitStatus.WORKING;
    world.units.columns.activeJobId[unitId] = jobId;
    world.units.columns.moveCooldown[unitId] = 0;
    world.units.paths.set(unitId, path);
    return true;
  }
  return false;
}

function tryAssignSmoothing(
  world: WorldState,
  unitId: UnitId,
  unitTile: TileIndex,
  unitRegion: RegionId,
  smoothTargets: TileIndex[],
): boolean {
  const topTiles: TileIndex[] = [];
  const topDists: number[] = [];
  for (let i = 0; i < smoothTargets.length; i++) {
    const t = smoothTargets[i];
    if (t === undefined) continue;
    if (isResourceReserved(world.reservations, ResourceKind.TILE, t)) continue;
    if (getTileShapeAt(world.grid, t) === TileShape.SOLID_WALL) {
      if (
        !findMiningWorkTiles(world.grid, t).some(
          (wt) => getTileRegion(world.regions, wt) === unitRegion,
        )
      ) {
        continue;
      }
    } else if (getTileRegion(world.regions, t) !== unitRegion) {
      continue;
    }
    insertTopKTile(topTiles, topDists, 3, t, manhattan3D(world.grid, unitTile, t));
  }

  for (let i = 0; i < topTiles.length; i++) {
    const targetTile = topTiles[i];
    if (targetTile === undefined) continue;
    const isWall = getTileShapeAt(world.grid, targetTile) === TileShape.SOLID_WALL;
    let workTile = targetTile;
    let path: TileIndex[] | null = null;
    if (isWall) {
      const choice = chooseReachableWorkTile(world, unitTile, targetTile);
      if (choice === null) continue;
      workTile = choice.workTile;
      path = choice.path;
    } else {
      path = findPath3D(world.grid, world.regions, unitTile, targetTile, world.pathScratch);
      if (path === null) {
        const choice = chooseReachableWorkTile(world, unitTile, targetTile);
        if (choice === null) continue;
        workTile = choice.workTile;
        path = choice.path;
      }
    }
    const jobId = allocateJob(world);
    if (!reserveResource(world.reservations, jobId, ResourceKind.TILE, targetTile)) {
      world.jobs.columns.status[jobId] = JobStatus.CANCELLED;
      continue;
    }
    const jc = world.jobs.columns;
    jc.kind[jobId] = JobKind.SMOOTH;
    jc.step[jobId] = path.length === 0 ? JobStep.WORK : JobStep.MOVE_TO_WORK;
    jc.unitId[jobId] = unitId;
    jc.targetTile[jobId] = targetTile;
    jc.workTile[jobId] = workTile;
    jc.designation[jobId] = DesignationFlag.SMOOTH;
    jc.laborBit[jobId] = LABOR_BIT_MASONRY;
    jc.ticksRemaining[jobId] = applySkillSpeedup(
      6,
      getU8(world.units.columns.skillMasonry, unitId),
    );
    world.units.columns.status[unitId] = UnitStatus.WORKING;
    world.units.columns.activeJobId[unitId] = jobId;
    world.units.paths.set(unitId, path);
    return true;
  }
  return false;
}

function tryAssignConstruction(
  world: WorldState,
  unitId: UnitId,
  unitTile: TileIndex,
  unitRegion: RegionId,
  readyBuildings: BuildingId[],
): boolean {
  for (const bId of readyBuildings) {
    if (isResourceReserved(world.reservations, ResourceKind.BUILDING, bId)) continue;
    const wsTypeId = asWorkshopTypeId(getU16(world.buildings.columns.workshopTypeId, bId));
    const wsDef = getWorkshopTypeDef(world.raws, wsTypeId);
    const anchor = buildingAllowsOpenSpace(wsDef.code)
      ? getBuildingWorkAnchorTile(world.buildings, world.grid, bId)
      : getBuildingCenterTile(world.buildings, world.grid, bId);
    if (anchor === null || getTileRegion(world.regions, anchor) !== unitRegion) continue;

    let itemId: ItemId = NO_ITEM;
    let path: TileIndex[] | null = null;
    if (wsDef.buildItemCount > 0) {
      for (const candidateType of wsDef.buildItemTypeIds) {
        const found = findClosestFreeItemOfTypeInRegion(
          world,
          candidateType,
          unitRegion,
          anchor,
          wsDef.buildItemCount,
        );
        if (found !== NO_ITEM) {
          const itemTile = asTileIndex(getItemLocationTarget(world.placement, found));
          const p = findPath3D(world.grid, world.regions, unitTile, itemTile, world.pathScratch);
          if (p !== null) {
            itemId = found;
            path = p;
            break;
          }
        }
      }
      if (itemId === NO_ITEM || path === null) continue;
    } else {
      path = findPath3D(world.grid, world.regions, unitTile, anchor, world.pathScratch);
      if (path === null) continue;
    }

    const jobId = allocateJob(world);
    if (!reserveResource(world.reservations, jobId, ResourceKind.BUILDING, bId)) {
      world.jobs.columns.status[jobId] = JobStatus.CANCELLED;
      continue;
    }

    let step: JobStep = JobStep.MOVE_TO_WORK;
    if (itemId !== NO_ITEM) {
      if (!reserveItemForJob(world, jobId, itemId, wsDef.buildItemCount, unitRegion)) {
        releaseResource(world.reservations, jobId, ResourceKind.BUILDING, bId);
        world.jobs.columns.status[jobId] = JobStatus.CANCELLED;
        continue;
      }
      step = JobStep.FETCH_ITEM;
    } else if (path.length === 0) {
      step = JobStep.WORK;
    }

    const jc = world.jobs.columns;
    jc.kind[jobId] = JobKind.CONSTRUCT;
    jc.step[jobId] = step;
    jc.unitId[jobId] = unitId;
    jc.buildingId[jobId] = bId;
    jc.itemId[jobId] = itemId;
    jc.itemCount[jobId] = wsDef.buildItemCount;
    jc.targetTile[jobId] = anchor;
    jc.workTile[jobId] = anchor;
    jc.laborBit[jobId] = LABOR_BIT_CONSTRUCTION;
    jc.ticksRemaining[jobId] = applySkillSpeedup(
      wsDef.buildTicks,
      getU8(world.units.columns.skillConstruction, unitId),
    );
    world.buildings.columns.status[bId] = BuildingStatus.UNDER_CONSTRUCTION;
    world.units.columns.status[unitId] = UnitStatus.WORKING;
    world.units.columns.activeJobId[unitId] = jobId;
    world.units.paths.set(unitId, path);
    return true;
  }
  return false;
}

function tryAssignTerrainConstruction(
  world: WorldState,
  unitId: UnitId,
  unitTile: TileIndex,
  unitRegion: RegionId,
  targets: TileIndex[],
): boolean {
  if (targets.length === 0) return false;
  const blockTypeId = requireItemTypeId(world.raws, "BLOCK");
  const boulderTypeId = requireItemTypeId(world.raws, "BOULDER");
  const logTypeId = requireItemTypeId(world.raws, "LOG");
  const materialPriority = [blockTypeId, boulderTypeId, logTypeId] as const;

  const ordered = targets
    .filter(
      (t) =>
        world.constructions.has(t) && !isResourceReserved(world.reservations, ResourceKind.TILE, t),
    )
    .map((t) => ({ tile: t, prioritySeal: world.constructions.get(t)?.prioritySeal === true }))
    .sort((a, b) => (a.prioritySeal ? 0 : 1) - (b.prioritySeal ? 0 : 1) || a.tile - b.tile);

  for (const entry of ordered) {
    const targetTile = entry.tile;
    let chosenItemId: ItemId = NO_ITEM;
    let itemPath: TileIndex[] | null = null;
    let chosenWorkTile: TileIndex | null = null;

    for (const candTypeId of materialPriority) {
      const found = findClosestFreeItemOfTypeInRegion(world, candTypeId, unitRegion, targetTile, 1);
      if (found === NO_ITEM) continue;
      const itemTile = asTileIndex(getItemLocationTarget(world.placement, found));
      const p = findPath3D(world.grid, world.regions, unitTile, itemTile, world.pathScratch);
      if (p === null) continue;
      const workChoice = chooseReachableWorkTile(world, itemTile, targetTile);
      if (workChoice === null) continue;
      chosenItemId = found;
      itemPath = p;
      chosenWorkTile = workChoice.workTile;
      break;
    }

    if (chosenItemId === NO_ITEM || itemPath === null || chosenWorkTile === null) continue;

    const jobId = allocateJob(world);
    if (!reserveResource(world.reservations, jobId, ResourceKind.TILE, targetTile)) {
      world.jobs.columns.status[jobId] = JobStatus.CANCELLED;
      continue;
    }
    if (!reserveItemForJob(world, jobId, chosenItemId, 1, unitRegion)) {
      releaseResource(world.reservations, jobId, ResourceKind.TILE, targetTile);
      world.jobs.columns.status[jobId] = JobStatus.CANCELLED;
      continue;
    }

    const jc = world.jobs.columns;
    jc.kind[jobId] = JobKind.CONSTRUCT_TERRAIN;
    jc.step[jobId] = JobStep.FETCH_ITEM;
    jc.unitId[jobId] = unitId;
    jc.targetTile[jobId] = targetTile;
    jc.workTile[jobId] = chosenWorkTile;
    jc.itemId[jobId] = chosenItemId;
    jc.itemCount[jobId] = 1;
    jc.laborBit[jobId] = LABOR_BIT_MASONRY;
    jc.ticksRemaining[jobId] = applySkillSpeedup(
      6,
      getU8(world.units.columns.skillMasonry, unitId),
    );
    world.units.columns.status[unitId] = UnitStatus.WORKING;
    world.units.columns.activeJobId[unitId] = jobId;
    world.units.columns.moveCooldown[unitId] = 0;
    world.units.paths.set(unitId, itemPath);
    return true;
  }
  return false;
}

function tryAssignFarmHarvest(
  world: WorldState,
  unitId: UnitId,
  unitTile: TileIndex,
  unitRegion: RegionId,
  harvestFarms: BuildingId[],
): boolean {
  for (const bId of harvestFarms) {
    if (isResourceReserved(world.reservations, ResourceKind.BUILDING, bId)) continue;
    const center = getBuildingCenterTile(world.buildings, world.grid, bId);
    if (getTileRegion(world.regions, center) !== unitRegion) continue;
    const path = findPath3D(world.grid, world.regions, unitTile, center, world.pathScratch);
    if (path === null) continue;
    const jobId = allocateJob(world);
    if (!reserveResource(world.reservations, jobId, ResourceKind.BUILDING, bId)) {
      world.jobs.columns.status[jobId] = JobStatus.CANCELLED;
      continue;
    }
    const jc = world.jobs.columns;
    jc.kind[jobId] = JobKind.FARM_HARVEST;
    jc.step[jobId] = path.length === 0 ? JobStep.WORK : JobStep.MOVE_TO_WORK;
    jc.unitId[jobId] = unitId;
    jc.buildingId[jobId] = bId;
    jc.reactionId[jobId] = requireReactionId(world.raws, "PLANT_CROPS");
    jc.targetTile[jobId] = center;
    jc.workTile[jobId] = center;
    jc.laborBit[jobId] = LABOR_BIT_FARMING;
    jc.ticksRemaining[jobId] = applySkillSpeedup(
      6,
      getU8(world.units.columns.skillFarming, unitId),
    );
    world.units.columns.status[unitId] = UnitStatus.WORKING;
    world.units.columns.activeJobId[unitId] = jobId;
    world.units.paths.set(unitId, path);
    return true;
  }
  return false;
}

function tryAssignWorkshopReaction(
  world: WorldState,
  unitId: UnitId,
  unitTile: TileIndex,
  unitRegion: RegionId,
  queuedWorkshops: BuildingId[],
): boolean {
  for (const bId of queuedWorkshops) {
    if (isResourceReserved(world.reservations, ResourceKind.BUILDING, bId)) continue;
    const queue = world.buildings.reactionQueues.get(bId);
    const task = queue?.[0];
    if (task === undefined) continue;
    const rDef = getReactionDef(world.raws, task.reactionId);
    const laborScore = canUnitTakeLabor(world, unitId, rDef.laborBit);
    if (laborScore < 0) continue;

    const center = getBuildingCenterTile(world.buildings, world.grid, bId);
    if (getTileRegion(world.regions, center) !== unitRegion) continue;

    const matched: { itemId: ItemId; itemTypeId: ItemTypeId; needCount: number }[] = [];
    const exclude = new Set<ItemId>();
    let allFound = true;
    for (let i = 0; i < rDef.inputItemTypeIds.length; i++) {
      const itId = rDef.inputItemTypeIds[i] ?? NO_ITEM_TYPE;
      const count = rDef.inputCounts[i] ?? 1;
      const filter = rDef.inputMaterialFilters[i] ?? "ANY";
      const found = findClosestFreeItemOfTypeInRegion(
        world,
        itId,
        unitRegion,
        center,
        count,
        filter,
        exclude,
      );
      if (found === NO_ITEM) {
        allFound = false;
        break;
      }
      exclude.add(found);
      matched.push({ itemId: found, itemTypeId: itId, needCount: count });
    }
    if (!allFound) continue;

    let path: TileIndex[] | null = null;
    if (matched.length > 0 && matched[0] !== undefined) {
      const firstTile = asTileIndex(getItemLocationTarget(world.placement, matched[0].itemId));
      path = findPath3D(world.grid, world.regions, unitTile, firstTile, world.pathScratch);
    } else {
      path = findPath3D(world.grid, world.regions, unitTile, center, world.pathScratch);
    }
    if (path === null) continue;

    const jobId = allocateJob(world);
    if (!reserveResource(world.reservations, jobId, ResourceKind.BUILDING, bId)) {
      world.jobs.columns.status[jobId] = JobStatus.CANCELLED;
      continue;
    }

    const reservedIds: ItemId[] = [];
    let primaryItemId: ItemId = NO_ITEM;
    let primaryCount = 0;
    let reserveOk = true;
    for (let i = 0; i < matched.length; i++) {
      const m = matched[i];
      if (m === undefined) continue;
      if (!reserveItemForJob(world, jobId, m.itemId, m.needCount, unitRegion)) {
        reserveOk = false;
        break;
      }
      reservedIds.push(m.itemId);
      if (i === 0) {
        primaryItemId = m.itemId;
        primaryCount = m.needCount;
      }
    }
    if (!reserveOk) {
      releaseJobAndReindexItems(world, jobId);
      world.jobs.columns.status[jobId] = JobStatus.CANCELLED;
      continue;
    }
    if (reservedIds.length > 1) {
      world.jobs.extraInputs.set(jobId, reservedIds.slice(1));
    }

    const step: JobStep =
      reservedIds.length > 0
        ? JobStep.FETCH_ITEM
        : path.length === 0
          ? JobStep.WORK
          : JobStep.MOVE_TO_WORK;

    const jc = world.jobs.columns;
    jc.kind[jobId] = rDef.growTicks > 0 ? JobKind.FARM_PLANT : JobKind.REACTION;
    jc.step[jobId] = step;
    jc.unitId[jobId] = unitId;
    jc.buildingId[jobId] = bId;
    jc.reactionId[jobId] = rDef.id;
    jc.itemId[jobId] = primaryItemId;
    jc.itemCount[jobId] = primaryCount;
    jc.targetTile[jobId] = center;
    jc.workTile[jobId] = center;
    jc.laborBit[jobId] = rDef.laborBit;
    jc.workOrderId[jobId] = task.workOrderId;
    jc.ticksRemaining[jobId] = applySkillSpeedup(
      rDef.workTicks,
      getUnitSkillForLabor(world, unitId, rDef.laborBit),
    );
    world.units.columns.status[unitId] = UnitStatus.WORKING;
    world.units.columns.activeJobId[unitId] = jobId;
    world.units.paths.set(unitId, path);
    return true;
  }
  return false;
}

function tryAssignHaul(
  world: WorldState,
  unitId: UnitId,
  unitTile: TileIndex,
  unitRegion: RegionId,
  haulCandidates: ItemId[],
  hasDesiredCountStockpiles = true,
  hasActiveVerticalLogistics = true,
  hasHospitalChests = true,
  hasMarketZones = true,
  noHaulDestByRegion?: Map<RegionId, Set<ItemId>>,
): boolean {
  let checked = 0;
  const useLocalFirst = world.stagingTiles.size > 0 || hasDesiredCountStockpiles;
  const maxCheck = useLocalFirst ? 24 : 8;
  let bestItemId: ItemId = NO_ITEM;
  let bestItemTile: TileIndex = asTileIndex(0);
  let bestDest: HaulDestination | null = null;
  let bestScore = 0x7fffffff;
  let noHaulSet = noHaulDestByRegion?.get(unitRegion);

  for (const itemId of haulCandidates) {
    if (checked >= maxCheck) break;
    if (getU8(world.items.columns.alive, itemId) === 0) continue;
    const itemTypeId = asItemTypeId(getU16(world.items.columns.itemTypeId, itemId));
    if (
      itemTypeId === world.coinItemTypeId ||
      itemTypeId === world.wheelbarrowItemTypeId ||
      itemTypeId === world.handcartItemTypeId
    ) {
      continue;
    }
    const curCount = getU32(world.items.columns.count, itemId);
    if (getAvailableItemCount(world.reservations, itemId, curCount) <= 0) continue;
    if (getItemLocationKind(world.placement, itemId) !== LocationKind.ON_TILE) continue;
    const itemTile = asTileIndex(getItemLocationTarget(world.placement, itemId));
    if (getTileRegion(world.regions, itemTile) !== unitRegion) continue;
    checked += 1;

    if (noHaulSet?.has(itemId)) continue;

    const dest = findStockpileDestinationForItem(
      world,
      itemId,
      unitRegion,
      itemTile,
      hasDesiredCountStockpiles,
      hasActiveVerticalLogistics,
      hasHospitalChests,
      hasMarketZones,
    );
    if (dest === null) {
      if (noHaulDestByRegion !== undefined) {
        if (noHaulSet === undefined) {
          noHaulSet = new Set<ItemId>();
          noHaulDestByRegion.set(unitRegion, noHaulSet);
        }
        noHaulSet.add(itemId);
      }
      continue;
    }

    if (!useLocalFirst) {
      bestItemId = itemId;
      bestItemTile = itemTile;
      bestDest = dest;
      break;
    }

    // Distance-weighted local-first scoring: prefer source piles closest to destination + unit.
    const distToDest = manhattan3D(world.grid, itemTile, dest.destTile);
    const distToUnit = manhattan3D(world.grid, unitTile, itemTile);
    const score = distToDest * 2 + distToUnit;
    if (score < bestScore || (score === bestScore && itemId < bestItemId)) {
      bestScore = score;
      bestItemId = itemId;
      bestItemTile = itemTile;
      bestDest = dest;
    }
  }

  if (bestItemId === NO_ITEM || bestDest === null) return false;

  const itemId = bestItemId;
  const itemTile = bestItemTile;
  const dest = bestDest;
  const itemTypeId = asItemTypeId(getU16(world.items.columns.itemTypeId, itemId));
  const typeDef = getItemTypeDef(world.raws, itemTypeId);
  const haulDist = manhattan3D(world.grid, itemTile, dest.destTile);

  // Reserve an idle general-purpose cart (WHEELBARROW/HANDCART) for bulk hauls exceeding threshold.
  let cartId: ItemId = NO_ITEM;
  let cartTypeId: ItemTypeId = NO_ITEM_TYPE;
  let initialPath: TileIndex[] | null = null;
  if (haulDist > CART_HAUL_DISTANCE_THRESHOLD) {
    const candidateCart = findClosestFreeCartInRegion(world, unitRegion, unitTile);
    if (candidateCart !== NO_ITEM) {
      const cartTile = asTileIndex(getItemLocationTarget(world.placement, candidateCart));
      const pCart = findPath3D(world.grid, world.regions, unitTile, cartTile, world.pathScratch);
      if (pCart !== null) {
        cartId = candidateCart;
        cartTypeId = asItemTypeId(getU16(world.items.columns.itemTypeId, cartId));
        initialPath = pCart;
      }
    }
  }

  if (initialPath === null) {
    initialPath = findPath3D(world.grid, world.regions, unitTile, itemTile, world.pathScratch);
    if (initialPath === null) return false;
  }

  const curCount = getU32(world.items.columns.count, itemId);
  const availCount = getAvailableItemCount(world.reservations, itemId, curCount);
  if (availCount <= 0) return false;
  const sliceLimit = getHaulSliceLimit(world, itemTypeId, cartTypeId);
  const maxDeliver = dest.maxDeliver !== undefined ? Math.max(1, dest.maxDeliver) : sliceLimit;
  const takeCount = Math.min(availCount, sliceLimit, maxDeliver);

  const jobId = allocateJob(world);
  if (!reserveItemForJob(world, jobId, itemId, takeCount, unitRegion)) {
    world.jobs.columns.status[jobId] = JobStatus.CANCELLED;
    return false;
  }
  if (!dest.isUnreservedDest) {
    if (!reserveResource(world.reservations, jobId, ResourceKind.TILE, dest.destTile)) {
      releaseJobAndReindexItems(world, jobId);
      world.jobs.columns.status[jobId] = JobStatus.CANCELLED;
      return false;
    }
  }
  if (cartId !== NO_ITEM) {
    if (!reserveResource(world.reservations, jobId, ResourceKind.ITEM, cartId)) {
      releaseJobAndReindexItems(world, jobId);
      world.jobs.columns.status[jobId] = JobStatus.CANCELLED;
      return false;
    }
    removeFreeItemFromIndex(world.placement, cartId, cartTypeId, unitRegion);
  }

  // Multi-boulder / non-stackable cart batch pickup: collect up to sliceLimit - 1 nearby matching items.
  let totalPlannedCount = takeCount;
  if (cartId !== NO_ITEM && !typeDef.stackable && sliceLimit > 1) {
    const extraIds: ItemId[] = [];
    const maxExtra = Math.min(sliceLimit - 1, Math.max(0, maxDeliver - takeCount));
    const bucket = world.placement.freeItemsByTypeAndRegion.get(itemTypeId)?.get(unitRegion);
    if (bucket !== undefined && maxExtra > 0) {
      for (const candId of bucket) {
        if (extraIds.length >= maxExtra) break;
        if (candId === itemId || candId === cartId) continue;
        if (getU8(world.items.columns.alive, candId) === 0) continue;
        if (hasAnyItemReservation(world.reservations, candId)) continue;
        const candTile = asTileIndex(getItemLocationTarget(world.placement, candId));
        if (manhattan3D(world.grid, itemTile, candTile) > 4) continue;
        if (reserveItemForJob(world, jobId, candId, 1, unitRegion)) {
          extraIds.push(candId);
          totalPlannedCount += 1;
        }
      }
    }
    if (extraIds.length > 0) {
      world.jobs.extraInputs.set(jobId, extraIds);
    }
  }

  const jc = world.jobs.columns;
  jc.kind[jobId] = JobKind.HAUL;
  jc.step[jobId] = cartId !== NO_ITEM ? JobStep.FETCH_TOOL : JobStep.FETCH_ITEM;
  jc.unitId[jobId] = unitId;
  jc.toolItemId[jobId] = cartId;
  jc.buildingId[jobId] = dest.buildingId;
  jc.itemId[jobId] = itemId;
  jc.itemCount[jobId] = totalPlannedCount;
  jc.targetTile[jobId] = itemTile;
  jc.workTile[jobId] = dest.destTile;
  jc.destTile[jobId] = dest.destTile;
  jc.laborBit[jobId] = LABOR_BIT_HAULING;
  jc.ticksRemaining[jobId] = 1;
  world.units.columns.status[unitId] = UnitStatus.WORKING;
  world.units.columns.activeJobId[unitId] = jobId;
  world.units.paths.set(unitId, initialPath);
  return true;
}

function advanceUnitAlongPath(world: WorldState, unitId: UnitId): "ARRIVED" | "MOVING" | "BLOCKED" {
  const path = world.units.paths.get(unitId);
  if (path === undefined || path.length === 0) {
    return "ARRIVED";
  }
  const uc = world.units.columns;
  const cd = getU16(uc.moveCooldown, unitId);
  if (cd > 0) {
    uc.moveCooldown[unitId] = cd - 1;
    return "MOVING";
  }

  const nextTile = path[0];
  if (nextTile === undefined) return "ARRIVED";
  if (!isTileWalkableAt(world.grid, nextTile)) {
    return "BLOCKED";
  }

  const curTile = asTileIndex(getU32(uc.tileIndex, unitId));
  let reachable = false;
  forEachWalkableNeighbor(world.grid, curTile, (neighbor) => {
    if (neighbor === nextTile) {
      reachable = true;
    }
  });
  if (!reachable) {
    return "BLOCKED";
  }

  path.shift();
  uc.tileIndex[unitId] = nextTile;
  uc.moveCooldown[unitId] = Math.max(0, getU16(uc.moveTicks, unitId) - 1);
  return path.length === 0 ? "ARRIVED" : "MOVING";
}

function dropStandingUnitsFromOpenSpace(
  world: WorldState,
  x: number,
  y: number,
  z: number,
  events: SimEvent[],
): void {
  const fromIdx = coordsToIndex(world.grid, x, y, z);
  const targetIdx = findLowestSupportingFloor(world, x, y, z);
  if (targetIdx === fromIdx) return;

  const uc = world.units.columns;
  for (let rawId = 1; rawId < world.units.nextId; rawId++) {
    const unitId = asUnitId(rawId);
    if (getU8(uc.alive, unitId) === 0) continue;
    if (asTileIndex(getU32(uc.tileIndex, unitId)) !== fromIdx) continue;

    uc.tileIndex[unitId] = targetIdx;
    world.units.paths.delete(unitId);
    const activeJob = asJobId(getU32(uc.activeJobId, unitId));
    if (activeJob !== NO_JOB) {
      cancelJob(world, activeJob, "NO_PATH", events);
    }
  }
}

function revealCavityOnBreach(
  world: WorldState,
  breachTile: TileIndex,
  fortSeedTile: TileIndex | null,
  fortRegionBefore: RegionId,
  events: SimEvent[],
  extraSeedTiles: readonly TileIndex[] = [],
): void {
  const g = world.grid;
  const bx = indexToX(g, breachTile);
  const by = indexToY(g, breachTile);
  const bz = indexToZ(g, breachTile);

  setTileRevealedAt(g, breachTile, true);

  const queue: TileIndex[] = [];
  const seen = new Set<TileIndex>();
  const revealWallShell = (wx: number, wy: number, wz: number): void => {
    for (let dz = -1; dz <= 1; dz++) {
      const nz = wz + dz;
      if (nz < 0 || nz >= g.depth) continue;
      for (let dy = -1; dy <= 1; dy++) {
        const ny = wy + dy;
        if (ny < 0 || ny >= g.height) continue;
        for (let dx = -1; dx <= 1; dx++) {
          if (dx === 0 && dy === 0 && dz === 0) continue;
          const nx = wx + dx;
          if (nx < 0 || nx >= g.width) continue;
          const nIdx = coordsToIndex(g, nx, ny, nz);
          if (getTileShapeAt(g, nIdx) === TileShape.SOLID_WALL && !isTileRevealedAt(g, nIdx)) {
            setTileRevealedAt(g, nIdx, true);
            if (getTileAquiferAt(g, nIdx) !== AquiferKind.NONE) {
              wakeAdjacentAquifers(world, nx, ny, nz);
            }
          }
        }
      }
    }
  };

  const enqueueCavityNeighbors = (idx: TileIndex): void => {
    const cx = indexToX(g, idx);
    const cy = indexToY(g, idx);
    const cz = indexToZ(g, idx);

    forEachWalkableNeighbor(g, idx, (nIdx) => {
      if (!isTileRevealedAt(g, nIdx) && !seen.has(nIdx)) {
        seen.add(nIdx);
        queue.push(nIdx);
      }
    });

    // Traverse 6-way face-adjacent non-solid tiles (OPEN_SPACE, tall caverns, multi-Z Magma Sea, Hell).
    const faceOffsets: readonly [number, number, number][] = [
      [1, 0, 0],
      [-1, 0, 0],
      [0, 1, 0],
      [0, -1, 0],
      [0, 0, 1],
      [0, 0, -1],
    ];
    for (const [dx, dy, dz] of faceOffsets) {
      const nx = cx + dx;
      const ny = cy + dy;
      const nz = cz + dz;
      if (!inBounds(g, nx, ny, nz)) continue;
      const nIdx = coordsToIndex(g, nx, ny, nz);
      if (getTileShapeAt(g, nIdx) === TileShape.SOLID_WALL) continue;
      if (!isTileRevealedAt(g, nIdx) && !seen.has(nIdx)) {
        seen.add(nIdx);
        queue.push(nIdx);
      }
    }
  };

  enqueueCavityNeighbors(breachTile);
  revealWallShell(bx, by, bz);

  for (const extra of extraSeedTiles) {
    if (extra === breachTile) continue;
    const ex = indexToX(g, extra);
    const ey = indexToY(g, extra);
    const ez = indexToZ(g, extra);
    if (!isTileRevealedAt(g, extra) && getTileShapeAt(g, extra) !== TileShape.SOLID_WALL) {
      if (!seen.has(extra)) {
        seen.add(extra);
        queue.push(extra);
      }
    } else {
      setTileRevealedAt(g, extra, true);
      enqueueCavityNeighbors(extra);
      revealWallShell(ex, ey, ez);
    }
  }

  if (queue.length === 0) return;

  // Deterministic BFS over connected unrevealed cavity tiles (walkable + OPEN_SPACE + fluid-bearing).
  const newlyRevealed = new Set<TileIndex>();
  let layer: StratumLayer = getTileStratumLayerAt(g, breachTile);

  for (let head = 0; head < queue.length; head++) {
    const cur = queue[head];
    if (cur === undefined) break;
    setTileRevealedAt(g, cur, true);
    newlyRevealed.add(cur);

    const cx = indexToX(g, cur);
    const cy = indexToY(g, cur);
    const cz = indexToZ(g, cur);

    const curLayer = getTileStratumLayerAt(g, cur);
    if (curLayer > layer) layer = curLayer;

    if (getTileLiquidAt(g, cur) > 0) {
      wakeFluidAt(world, cx, cy, cz);
      wakeTempAround(world, cx, cy, cz);
    }
    revealWallShell(cx, cy, cz);
    wakeAdjacentAquifers(world, cx, cy, cz);
    enqueueCavityNeighbors(cur);
  }

  const exposedTiles = newlyRevealed.size;
  if (exposedTiles === 0) return;

  const uc = world.units.columns;
  const hostilesInNewlyRevealed = new Set<TileIndex>();
  let hostilesSpotted = 0;
  for (let rawId = 1; rawId < world.units.nextId; rawId++) {
    const uId = asUnitId(rawId);
    if (getU8(uc.alive, uId) === 0 || getU8(uc.faction, uId) !== UnitFaction.HOSTILE) continue;
    const uTile = asTileIndex(getU32(uc.tileIndex, uId));
    if (!newlyRevealed.has(uTile)) continue;
    hostilesSpotted += 1;
    hostilesInNewlyRevealed.add(uTile);
  }

  if (hostilesSpotted === 0 && layer === StratumLayer.SURFACE) return;

  events.push({
    kind: "CavernBreached",
    tick: world.tick,
    tile: breachTile,
    layer,
    exposedTiles,
    hostilesSpotted,
  });

  // Phase 10 (#27): Breaching Cavern 1 or Cavern 2 releases buoyant fungal spores.
  releaseCavernSpores(world, breachTile, layer, events);

  // Safety interlock: auto-suspend adjacent mining designations on the breach Z level.
  if (hostilesSpotted > 0 || world.tactical.cautiousExcavation) {
    const toSuspend: TileIndex[] = [];
    for (const dTile of world.designatedTiles) {
      if (dTile === breachTile) continue;
      const dz = indexToZ(g, dTile);
      if (dz !== bz) continue;
      const dx = Math.abs(indexToX(g, dTile) - bx);
      const dy = Math.abs(indexToY(g, dTile) - by);
      if (dx > 4 || dy > 4) continue;
      const flag = getTileDesignationAt(g, dTile);
      if (
        flag !== DesignationFlag.NONE &&
        flag !== DesignationFlag.SMOOTH &&
        flag !== DesignationFlag.CHOP_TREE &&
        flag !== DesignationFlag.GATHER_PLANT
      ) {
        toSuspend.push(dTile);
      }
    }
    toSuspend.sort((a, b) => a - b);
    for (const dTile of toSuspend) {
      setTileDesignationAt(g, dTile, DesignationFlag.NONE);
      world.designatedTiles.delete(dTile);
      const rj = getReservingJob(world.reservations, ResourceKind.TILE, dTile);
      if (rj !== NO_JOB && getU8(world.jobs.columns.kind, rj) === JobKind.MINE) {
        cancelJob(world, rj, "DESIGNATION_CANCELLED", events);
      }
    }
  }

  // Pick a strictly walkable fort-side seed tile !== breachTile whenever available.
  let effectiveFortSeed: TileIndex | null =
    fortSeedTile !== null && fortSeedTile !== breachTile && isTileWalkableAt(g, fortSeedTile)
      ? fortSeedTile
      : null;
  if (effectiveFortSeed === null) {
    forEachWalkableNeighbor(g, breachTile, (nIdx) => {
      if (
        effectiveFortSeed === null &&
        nIdx !== breachTile &&
        isTileRevealedAt(g, nIdx) &&
        !newlyRevealed.has(nIdx)
      ) {
        effectiveFortSeed = nIdx;
      }
    });
  }
  if (effectiveFortSeed === null) {
    forEachWalkableNeighbor(g, breachTile, (nIdx) => {
      if (effectiveFortSeed === null && nIdx !== breachTile && isTileRevealedAt(g, nIdx)) {
        effectiveFortSeed = nIdx;
      }
    });
  }
  const finalFortSeed = effectiveFortSeed ?? breachTile;
  const fortRegionId =
    fortRegionBefore !== NO_REGION ? fortRegionBefore : getTileRegion(world.regions, finalFortSeed);

  // Partition newly revealed walkable tiles into connected components strictly within newlyRevealed
  // (so mining one tile between Cave A and Cave B creates one BreachObjective per distinct cave).
  const isAdjacentToBreach = (idx: TileIndex): boolean => {
    const x = indexToX(g, idx);
    const y = indexToY(g, idx);
    const z = indexToZ(g, idx);
    return Math.abs(x - bx) <= 1 && Math.abs(y - by) <= 1 && Math.abs(z - bz) <= 1;
  };

  const sortedNewWalkable: TileIndex[] = [];
  for (const ti of newlyRevealed) {
    if (isTileWalkableAt(g, ti)) sortedNewWalkable.push(ti);
  }
  sortedNewWalkable.sort((a, b) => a - b);

  const compVisited = new Set<TileIndex>();
  for (const start of sortedNewWalkable) {
    if (compVisited.has(start)) continue;
    compVisited.add(start);
    const compQueue: TileIndex[] = [start];
    let compLayer: StratumLayer = getTileStratumLayerAt(g, start);
    let compHostiles = 0;

    let bestHostileDeep: TileIndex | null = null;
    let bestHostileAny: TileIndex | null = null;
    let bestDeepWalk: TileIndex | null = null;
    let bestDeepDist = -1;
    let bestAnyWalk: TileIndex = start;
    let bestAnyDist = -1;

    for (let head = 0; head < compQueue.length; head++) {
      const cur = compQueue[head];
      if (cur === undefined) break;
      const cx = indexToX(g, cur);
      const cy = indexToY(g, cur);
      const cz = indexToZ(g, cur);
      const cLayer = getTileStratumLayerAt(g, cur);
      if (cLayer > compLayer) compLayer = cLayer;

      const d = Math.abs(cx - bx) + Math.abs(cy - by) + Math.abs(cz - bz) * 2;
      const adj = isAdjacentToBreach(cur);

      if (d > bestAnyDist || (d === bestAnyDist && cur < bestAnyWalk)) {
        bestAnyDist = d;
        bestAnyWalk = cur;
      }
      if (
        !adj &&
        (d > bestDeepDist || (d === bestDeepDist && (bestDeepWalk === null || cur < bestDeepWalk)))
      ) {
        bestDeepDist = d;
        bestDeepWalk = cur;
      }
      if (hostilesInNewlyRevealed.has(cur)) {
        compHostiles += 1;
        if (bestHostileAny === null || cur < bestHostileAny) bestHostileAny = cur;
        if (!adj && (bestHostileDeep === null || cur < bestHostileDeep)) bestHostileDeep = cur;
      }

      forEachWalkableNeighbor(g, cur, (nIdx) => {
        if (newlyRevealed.has(nIdx) && !compVisited.has(nIdx)) {
          compVisited.add(nIdx);
          compQueue.push(nIdx);
        }
      });
    }

    if (compHostiles === 0 && compLayer === StratumLayer.SURFACE) continue;
    const wildSeedTile: TileIndex =
      bestHostileDeep ?? bestDeepWalk ?? bestHostileAny ?? bestAnyWalk;

    const squadId = deploySquadForBreach(world, breachTile);
    const breachId = world.tactical.nextBreachId++;
    world.tactical.breachObjectives.set(breachId, {
      id: breachId,
      tile: breachTile,
      layer: compLayer,
      fortRegionId,
      fortSeedTile: finalFortSeed,
      wildSeedTile,
      squadId,
      active: true,
    });
  }
}

function executeMiningCompletion(
  world: WorldState,
  targetTile: TileIndex,
  designation: DesignationFlag,
  events: SimEvent[],
  fortSeedTile: TileIndex | null = null,
): ItemId {
  const tx = indexToX(world.grid, targetTile);
  const ty = indexToY(world.grid, targetTile);
  const tz = indexToZ(world.grid, targetTile);
  const oldMat = getTileMaterial(world.grid, tx, ty, tz);
  const fortRegionBefore =
    fortSeedTile !== null ? getTileRegion(world.regions, fortSeedTile) : NO_REGION;

  setTileDesignationAt(world.grid, targetTile, DesignationFlag.NONE);
  world.designatedTiles.delete(targetTile);

  const changes: {
    x: number;
    y: number;
    z: number;
    shape: TileShape;
    materialId: MaterialId;
    naturalFlag?: boolean;
  }[] = [];

  let dropMat: MaterialId = oldMat;
  let belowTile: TileIndex | null = null;
  let belowConvertedToRamp = false;

  switch (designation) {
    case DesignationFlag.NONE:
    case DesignationFlag.SMOOTH:
    case DesignationFlag.CHOP_TREE:
    case DesignationFlag.GATHER_PLANT:
      return NO_ITEM;
    case DesignationFlag.MINE:
      changes.push({ x: tx, y: ty, z: tz, shape: TileShape.FLOOR, materialId: oldMat });
      break;
    case DesignationFlag.STAIR_UP:
      changes.push({ x: tx, y: ty, z: tz, shape: TileShape.STAIR_UP, materialId: oldMat });
      break;
    case DesignationFlag.STAIR_DOWN:
      changes.push({ x: tx, y: ty, z: tz, shape: TileShape.STAIR_DOWN, materialId: oldMat });
      break;
    case DesignationFlag.STAIR_UP_DOWN:
      changes.push({ x: tx, y: ty, z: tz, shape: TileShape.STAIR_UP_DOWN, materialId: oldMat });
      break;
    case DesignationFlag.RAMP:
      changes.push({ x: tx, y: ty, z: tz, shape: TileShape.RAMP_UP, materialId: oldMat });
      break;
    case DesignationFlag.CHANNEL: {
      changes.push({ x: tx, y: ty, z: tz, shape: TileShape.OPEN_SPACE, materialId: MAT_AIR });
      if (inBounds(world.grid, tx, ty, tz - 1)) {
        belowTile = coordsToIndex(world.grid, tx, ty, tz - 1);
        const belowShape = getTileShape(world.grid, tx, ty, tz - 1);
        const belowMat = getTileMaterial(world.grid, tx, ty, tz - 1);
        if (belowShape === TileShape.SOLID_WALL) {
          changes.push({
            x: tx,
            y: ty,
            z: tz - 1,
            shape: TileShape.RAMP_UP,
            materialId: belowMat,
          });
          dropMat = belowMat;
          belowConvertedToRamp = true;
        }
      }
      break;
    }
    default:
      assertNever(designation);
  }

  if (getTileAquiferAt(world.grid, targetTile) !== AquiferKind.NONE) {
    setTileAquiferAt(world.grid, targetTile, AquiferKind.NONE);
    world.activeAquiferTiles.delete(targetTile);
  }
  if (
    belowConvertedToRamp &&
    belowTile !== null &&
    getTileAquiferAt(world.grid, belowTile) !== AquiferKind.NONE
  ) {
    setTileAquiferAt(world.grid, belowTile, AquiferKind.NONE);
    world.activeAquiferTiles.delete(belowTile);
  }
  applyTileGeometryAndUpdateRegions(world, changes);
  setTileFortOwnedAt(world.grid, targetTile, true);
  if (belowConvertedToRamp && belowTile !== null) {
    setTileFortOwnedAt(world.grid, belowTile, true);
    setTileRevealedAt(world.grid, belowTile, true);
  }
  revealCavityOnBreach(
    world,
    targetTile,
    fortSeedTile,
    fortRegionBefore,
    events,
    belowTile !== null ? [belowTile] : [],
  );
  wakeFluidAt(world, tx, ty, tz);
  wakeAdjacentAquifers(world, tx, ty, tz);
  wakeGasAt(world, tx, ty, tz);
  if (tz > 0) {
    wakeFluidAt(world, tx, ty, tz - 1);
    if (designation === DesignationFlag.CHANNEL) {
      wakeAdjacentAquifers(world, tx, ty, tz - 1);
    }
  }

  // Phase 10 (#23): Mining subterranean coal seams releases buoyant firedamp (methane).
  if (dropMat !== MAT_AIR && (getTileFlagsAt(world.grid, targetTile) & TileFlag.OUTSIDE) === 0) {
    const dropMatDef = getMaterialDef(world.raws, dropMat);
    if (dropMatDef.materialClass === "COAL") {
      addTileGas(world, tx, ty, tz, GasType.FIREDAMP, 45);
    }
  }

  // Phase 10 (#24 & #25): Event-driven roof stress BFS & bounded mining acoustic pulse.
  checkRoofStressAround(world, tx, ty, tz, events);
  emitAcousticPulse(world, tx, ty, tz, 12, "MINING", events);

  if (designation === DesignationFlag.CHANNEL) {
    dropLooseItemsFromOpenSpace(world, tx, ty, tz);
    dropStandingUnitsFromOpenSpace(world, tx, ty, tz, events);
  }

  let droppedItemId: ItemId = NO_ITEM;
  if (dropMat !== MAT_AIR) {
    const matDef = getMaterialDef(world.raws, dropMat);
    if (matDef.mineDropItemTypeId !== NO_ITEM_TYPE) {
      droppedItemId = spawnOrMergeItemOnTile(
        world,
        matDef.mineDropItemTypeId,
        dropMat,
        1,
        tx,
        ty,
        tz,
      );
    }
  }

  return droppedItemId;
}

function completeReactionOutputs(
  world: WorldState,
  reactionId: ReactionId,
  inputMaterialId: MaterialId,
  tx: number,
  ty: number,
  tz: number,
  crafterSkill = 0,
): void {
  const rDef = getReactionDef(world.raws, reactionId);
  for (let i = 0; i < rDef.outputItemTypeIds.length; i++) {
    const outTypeId = rDef.outputItemTypeIds[i];
    const outCount = rDef.outputCounts[i];
    const outMatCode = rDef.outputMaterialCodes[i];
    if (outTypeId === undefined || outCount === undefined || outMatCode === undefined) continue;
    const outMatId =
      outMatCode === "INHERIT"
        ? inputMaterialId !== MAT_AIR
          ? inputMaterialId
          : requireMaterialId(world.raws, "GRANITE")
        : requireMaterialId(world.raws, outMatCode);
    if (outTypeId === world.coinItemTypeId) {
      const credit =
        outMatId === world.goldMaterialId ? 400 : outMatId === world.silverMaterialId ? 200 : 100;
      world.economy.fortressTreasury += credit;
      const wsTile = coordsToIndex(world.grid, tx, ty, tz);
      const wsRegion = getTileRegion(world.regions, wsTile);
      const vaultTile = findClosestZoneTileInRegion(world, ZoneRole.TREASURY, wsRegion, wsTile);
      if (vaultTile !== null) {
        spawnOrMergeItemOnTile(
          world,
          outTypeId,
          outMatId,
          outCount,
          indexToX(world.grid, vaultTile),
          indexToY(world.grid, vaultTile),
          indexToZ(world.grid, vaultTile),
          0,
        );
      } else {
        spawnOrMergeItemOnTile(world, outTypeId, outMatId, outCount, tx, ty, tz, 0);
      }
      continue;
    }
    const outDef = getItemTypeDef(world.raws, outTypeId);
    if (outDef.stackable) {
      spawnOrMergeItemOnTile(world, outTypeId, outMatId, outCount, tx, ty, tz, 0);
    } else {
      for (let k = 0; k < outCount; k++) {
        const quality = rollCraftedItemQuality(world, crafterSkill);
        spawnOrMergeItemOnTile(world, outTypeId, outMatId, 1, tx, ty, tz, quality);
      }
    }
  }
}

function completeJobCleanup(world: WorldState, jobId: JobId, unitId: UnitId): void {
  const jc = world.jobs.columns;
  const uc = world.units.columns;
  const laborBit = getU32(jc.laborBit, jobId);
  if (laborBit !== 0) {
    const skill = getUnitSkillForLabor(world, unitId, laborBit);
    incrementUnitSkill(world, unitId, laborBit);
    if (laborBit !== LABOR_BIT_COMBAT) {
      payJobWage(world, unitId, laborBit, skill);
    }
  }
  world.jobs.extraInputs.delete(jobId);
  releaseJobAndReindexItems(world, jobId);
  jc.status[jobId] = JobStatus.COMPLETED;
  jc.step[jobId] = JobStep.NONE;
  jc.itemId[jobId] = NO_ITEM;
  uc.status[unitId] = UnitStatus.IDLE;
  uc.activeJobId[unitId] = NO_JOB;
  world.units.paths.delete(unitId);
}

function stepNeeds(world: WorldState): void {
  const tick4 = world.tick % 4 === 0;
  const tick8 = world.tick % 8 === 0;
  const tick12 = world.tick % 12 === 0;
  const tick200 = world.tick % 200 === 0;
  if (!tick4 && !tick8 && !tick12 && !tick200) return;
  const uc = world.units.columns;
  for (let rawId = 1; rawId < world.units.nextId; rawId++) {
    const uId = asUnitId(rawId);
    if (getU8(uc.alive, uId) === 0) continue;
    if (getU8(uc.faction, uId) !== UnitFaction.CITIZEN) continue;
    if (tick4) {
      uc.thirst[uId] = Math.min(1000, getU16(uc.thirst, uId) + 1);
      uc.hunger[uId] = Math.min(1000, getU16(uc.hunger, uId) + 1);
      uc.fatigue[uId] = Math.min(1000, getU16(uc.fatigue, uId) + 1);
      const sc = getU16(uc.shopCooldown, uId);
      if (sc > 0) uc.shopCooldown[uId] = Math.max(0, sc - 4);
    }
    if (tick8) {
      uc.socialNeed[uId] = Math.min(1000, getU16(uc.socialNeed, uId) + 1);
    }
    if (tick12) {
      uc.worshipNeed[uId] = Math.min(1000, getU16(uc.worshipNeed, uId) + 1);
    }
    if (tick200) {
      if (getU16(uc.thirst, uId) >= 850) {
        recordThought(world, uId, ThoughtKind.UNMET_THIRST, -12, 1200);
      }
      if (getU16(uc.hunger, uId) >= 850) {
        recordThought(world, uId, ThoughtKind.UNMET_HUNGER, -12, 1200);
      }
      if (getU16(uc.fatigue, uId) >= 850) {
        recordThought(world, uId, ThoughtKind.UNMET_FATIGUE, -12, 1200);
      }
    }
  }
}

function stepActiveUnits(world: WorldState, events: SimEvent[]): void {
  const uc = world.units.columns;
  const jc = world.jobs.columns;

  for (let rawUnitId = 1; rawUnitId < world.units.nextId; rawUnitId++) {
    const unitId = asUnitId(rawUnitId);
    if (getU8(uc.alive, unitId) === 0) continue;
    const unitTile = asTileIndex(getU32(uc.tileIndex, unitId));
    const unitRevealed = isTileRevealedAt(world.grid, unitTile);
    const unitWoken =
      !unitRevealed &&
      getU8(uc.faction, unitId) === UnitFaction.HOSTILE &&
      getTileStratumLayerAt(world.grid, unitTile) !== StratumLayer.HELL &&
      world.hazards.acousticallyWokenUnits.has(unitId);
    if (!unitRevealed && !unitWoken) continue;
    if (
      getTileStratumLayerAt(world.grid, unitTile) === StratumLayer.HELL &&
      world.tickDiagnostics !== undefined
    ) {
      world.tickDiagnostics.hellAiTicks++;
    }
    const acd = getU16(uc.attackCooldown, unitId);
    if (acd > 0) uc.attackCooldown[unitId] = acd - 1;

    if (getU8(uc.status, unitId) !== UnitStatus.WORKING) continue;

    const jobId = asJobId(getU32(uc.activeJobId, unitId));
    if (jobId === NO_JOB || getU8(jc.status, jobId) !== JobStatus.ACTIVE) {
      uc.activeJobId[unitId] = NO_JOB;
      uc.status[unitId] = UnitStatus.IDLE;
      world.units.paths.delete(unitId);
      continue;
    }

    const kind = getU8(jc.kind, jobId) as JobKind;
    const step = getU8(jc.step, jobId) as JobStep;
    const targetTile = asTileIndex(getU32(jc.targetTile, jobId));

    // Combat job: tactical ranged crossbow, polearm reach, leash enforcement, and 4-zone melee.
    if (kind === JobKind.ATTACK) {
      const targetUnitId = asUnitId(getU32(jc.destTile, jobId));
      if (
        targetUnitId <= NO_UNIT ||
        targetUnitId >= world.units.nextId ||
        getU8(uc.alive, targetUnitId) === 0
      ) {
        completeJobCleanup(world, jobId, unitId);
        continue;
      }
      const myTile = asTileIndex(getU32(uc.tileIndex, unitId));
      const tTile = asTileIndex(getU32(uc.tileIndex, targetUnitId));
      const mx = indexToX(world.grid, myTile);
      const my = indexToY(world.grid, myTile);
      const mz = indexToZ(world.grid, myTile);
      const tx = indexToX(world.grid, tTile);
      const ty = indexToY(world.grid, tTile);
      const tz = indexToZ(world.grid, tTile);
      const dx = Math.abs(mx - tx);
      const dy = Math.abs(my - ty);
      const dz = Math.abs(mz - tz);
      const cheb = Math.max(dx, dy);

      const sqId = getU16(uc.squadId, unitId) as SquadId;
      const squad = sqId !== NO_SQUAD ? world.squads.entries.get(sqId) : undefined;
      const hasRanged = unitHasRangedWeapon(world, unitId);
      const hasReach = unitHasReachWeapon(world, unitId);
      const inMeleeRange = dx <= 1 && dy <= 1 && dz === 0;
      const inReachRange =
        hasReach && cheb <= 2 && dz === 0 && hasLineOfSight(world.grid, mx, my, mz, tx, ty, tz);
      const inRangedRange =
        hasRanged &&
        cheb >= 1 &&
        cheb <= 8 &&
        dz <= 1 &&
        hasLineOfSight(world.grid, mx, my, mz, tx, ty, tz);

      // Leash check for squads: HOLD_LINE never chases off its slot; DEFEND_ZONE stays within radius.
      const isSquadActive = Boolean(
        squad?.alive && (squad.schedule === "KILL" || squad.schedule === "STATION"),
      );
      const isHoldLine = isSquadActive && squad?.leash === "HOLD_LINE";
      const isDefendZone =
        isSquadActive && squad?.leash === "DEFEND_ZONE" && squad.stationTile !== null;
      const isSkirmish = isSquadActive && squad?.leash === "SKIRMISH";

      if (inRangedRange && (!inMeleeRange || isSkirmish)) {
        if (getU16(uc.attackCooldown, unitId) === 0) {
          uc.attackCooldown[unitId] = 6;
          // Consume a nearby loose bolt if present for bonus piercing damage.
          let hasBolts = false;
          const boltType = world.raws.itemTypeIdByCode["BOLT"];
          if (boltType !== undefined) {
            for (let rawI = 1; rawI < world.items.nextId; rawI++) {
              const bItem = asItemId(rawI);
              if (getU8(world.items.columns.alive, bItem) === 0) continue;
              if (getU16(world.items.columns.itemTypeId, bItem) !== boltType) continue;
              if (getItemLocationKind(world.placement, bItem) !== LocationKind.ON_TILE) continue;
              const bt = asTileIndex(getItemLocationTarget(world.placement, bItem));
              if (manhattan3D(world.grid, myTile, bt) <= 2) {
                consumeItem(world, bItem, 1);
                hasBolts = true;
                break;
              }
            }
          }
          resolveCombatStrike(
            world,
            unitId,
            targetUnitId,
            events,
            {
              killUnit,
              cancelActiveJob(w, uId, ev) {
                const aj = asJobId(getU32(w.units.columns.activeJobId, uId));
                if (aj !== NO_JOB) cancelJob(w, aj, "INVALID_TARGET", ev);
              },
            },
            undefined,
            { isRanged: true, highGround: mz > tz, hasBolts },
          );
          // Fog-fair: if firing across a fortification, record defender's tile as hazard if witnessed.
          if (getU8(uc.faction, targetUnitId) === UnitFaction.HOSTILE) {
            recordWitnessedHazard(world, UnitFaction.HOSTILE, tTile, 25, targetUnitId, false);
          }
          if (getU8(uc.alive, targetUnitId) === 0) {
            completeJobCleanup(world, jobId, unitId);
            continue;
          }
        }
        // In SKIRMISH leash, ranged unit kites back if hostile closes within 2 tiles.
        if (isSkirmish && cheb <= 2 && dz === 0) {
          const safe = findNearestSafeTileForUnit(world, myTile, tTile, 4);
          if (safe !== null && safe !== myTile) {
            const kitePath = findPath3D(
              world.grid,
              world.regions,
              myTile,
              safe,
              world.pathScratch,
              1024,
            );
            if (kitePath !== null && kitePath.length > 0) {
              world.units.paths.set(unitId, kitePath);
              advanceUnitAlongPath(world, unitId);
            }
          }
        }
      } else if (inMeleeRange || inReachRange) {
        if (getU16(uc.attackCooldown, unitId) === 0) {
          uc.attackCooldown[unitId] = 5;
          resolveCombatStrike(world, unitId, targetUnitId, events, {
            killUnit,
            cancelActiveJob(w, uId, ev) {
              const aj = asJobId(getU32(w.units.columns.activeJobId, uId));
              if (aj !== NO_JOB) cancelJob(w, aj, "INVALID_TARGET", ev);
            },
          });
          if (getU8(uc.alive, targetUnitId) === 0) {
            completeJobCleanup(world, jobId, unitId);
          }
        }
      } else if (isHoldLine) {
        // Hold formation slot: do not chase out of position!
        const slot = squad.slotAssignments.get(unitId);
        if (slot !== undefined && slot !== myTile) {
          const slotPath = findPath3D(
            world.grid,
            world.regions,
            myTile,
            slot,
            world.pathScratch,
            2048,
          );
          if (slotPath !== null && slotPath.length > 0) {
            world.units.paths.set(unitId, slotPath);
            advanceUnitAlongPath(world, unitId);
          } else {
            completeJobCleanup(world, jobId, unitId);
          }
        } else {
          completeJobCleanup(world, jobId, unitId);
        }
      } else if (
        isDefendZone &&
        squad.stationTile !== null &&
        manhattan3D(world.grid, squad.stationTile, tTile) > squad.leashRadius + 1
      ) {
        completeJobCleanup(world, jobId, unitId);
      } else {
        const res = advanceUnitAlongPath(world, unitId);
        if (res === "BLOCKED" || res === "ARRIVED") {
          const hasHazard =
            getU8(uc.faction, unitId) === UnitFaction.HOSTILE &&
            (world.tactical.hazardMemoryByFaction.get(UnitFaction.HOSTILE)?.size ?? 0) > 0;
          const repath = findPath3D(
            world.grid,
            world.regions,
            myTile,
            tTile,
            world.pathScratch,
            4096,
            hasHazard
              ? (ti) => getFactionHazardAt(world.tactical, UnitFaction.HOSTILE, ti) * 1000
              : undefined,
          );
          if (repath === null) {
            cancelJob(world, jobId, "NO_PATH", events);
          } else {
            world.units.paths.set(unitId, repath);
          }
        }
      }
      continue;
    }

    if (kind === JobKind.MINE || kind === JobKind.SMOOTH) {
      const designation = getTileDesignationAt(world.grid, targetTile);
      if (designation === DesignationFlag.NONE) {
        cancelJob(world, jobId, "DESIGNATION_CANCELLED", events);
        continue;
      }
    } else if (kind === JobKind.CHOP_TREE) {
      const designation = getTileDesignationAt(world.grid, targetTile);
      if (
        designation !== DesignationFlag.CHOP_TREE ||
        world.surfacePlants.get(targetTile)?.kind !== SurfacePlantKind.TREE
      ) {
        cancelJob(world, jobId, "DESIGNATION_CANCELLED", events);
        continue;
      }
    } else if (kind === JobKind.GATHER_PLANT) {
      const designation = getTileDesignationAt(world.grid, targetTile);
      if (
        designation !== DesignationFlag.GATHER_PLANT ||
        world.surfacePlants.get(targetTile)?.kind !== SurfacePlantKind.SHRUB
      ) {
        cancelJob(world, jobId, "DESIGNATION_CANCELLED", events);
        continue;
      }
    }

    if (kind === JobKind.CONSTRUCT_TERRAIN && !world.constructions.has(targetTile)) {
      cancelJob(world, jobId, "DESIGNATION_CANCELLED", events);
      continue;
    }

    if (
      (kind === JobKind.CONSTRUCT ||
        kind === JobKind.REACTION ||
        kind === JobKind.FARM_PLANT ||
        kind === JobKind.FARM_HARVEST ||
        kind === JobKind.PULL_LEVER ||
        kind === JobKind.RESCUE_PATIENT ||
        kind === JobKind.STRANGE_MOOD) &&
      !isBuildingAlive(world.buildings, asBuildingId(getU32(jc.buildingId, jobId)))
    ) {
      cancelJob(world, jobId, "INVALID_TARGET", events);
      continue;
    }

    switch (step) {
      case JobStep.NONE:
        cancelJob(world, jobId, "INVALID_TARGET", events);
        break;

      case JobStep.FETCH_TOOL: {
        const moveResult = advanceUnitAlongPath(world, unitId);
        if (moveResult === "BLOCKED") {
          cancelJob(world, jobId, "NO_PATH", events);
          break;
        }
        if (moveResult === "ARRIVED") {
          const toolId = asItemId(getU32(jc.toolItemId, jobId));
          const unitTile = asTileIndex(getU32(uc.tileIndex, unitId));
          const regionId = getTileRegion(world.regions, unitTile);
          const itemTypeId = asItemTypeId(getU16(world.items.columns.itemTypeId, toolId));
          if (kind === JobKind.HAUL) {
            placeItemHeldByUnit(world.placement, toolId, itemTypeId, unitId, regionId);
            const itemTile = asTileIndex(getU32(jc.targetTile, jobId));
            const pathToItem = findPath3D(
              world.grid,
              world.regions,
              unitTile,
              itemTile,
              world.pathScratch,
            );
            if (pathToItem === null) {
              cancelJob(world, jobId, "NO_PATH", events);
              break;
            }
            jc.step[jobId] = JobStep.FETCH_ITEM;
            world.units.paths.set(unitId, pathToItem);
          } else {
            placeItemEquippedByUnit(world.placement, toolId, itemTypeId, unitId, regionId);
            releaseResource(world.reservations, jobId, ResourceKind.ITEM, toolId);
            jc.toolItemId[jobId] = NO_ITEM;

            const workTile = asTileIndex(getU32(jc.workTile, jobId));
            const pathToWork = findPath3D(
              world.grid,
              world.regions,
              unitTile,
              workTile,
              world.pathScratch,
            );
            if (pathToWork === null) {
              cancelJob(world, jobId, "NO_PATH", events);
              break;
            }
            jc.step[jobId] = JobStep.MOVE_TO_WORK;
            world.units.paths.set(unitId, pathToWork);
          }
        }
        break;
      }

      case JobStep.FETCH_ITEM: {
        const moveResult = advanceUnitAlongPath(world, unitId);
        if (moveResult === "BLOCKED") {
          cancelJob(world, jobId, "NO_PATH", events);
          break;
        }
        if (moveResult === "ARRIVED") {
          const unitTile = asTileIndex(getU32(uc.tileIndex, unitId));
          if (kind === JobKind.RESCUE_PATIENT || kind === JobKind.DRAG_TO_SAFETY) {
            const patientId = asUnitId(getU32(jc.itemCount, jobId));
            if (
              patientId <= NO_UNIT ||
              patientId >= world.units.nextId ||
              getU8(uc.alive, patientId) === 0
            ) {
              cancelJob(world, jobId, "INVALID_TARGET", events);
              break;
            }
            if (kind === JobKind.DRAG_TO_SAFETY) {
              const pJob = asJobId(getU32(uc.activeJobId, patientId));
              if (pJob !== NO_JOB && pJob !== jobId) {
                cancelJob(world, pJob, "INVALID_TARGET", events);
              }
            }
            const bedTile = asTileIndex(getU32(jc.destTile, jobId));
            const pathToBed = findPath3D(
              world.grid,
              world.regions,
              unitTile,
              bedTile,
              world.pathScratch,
            );
            if (pathToBed === null) {
              cancelJob(world, jobId, "NO_PATH", events);
              break;
            }
            jc.step[jobId] = JobStep.HAUL_DROP;
            world.units.paths.set(unitId, pathToBed);
            break;
          }

          const regionId = getTileRegion(world.regions, unitTile);
          const primaryItem = asItemId(getU32(jc.itemId, jobId));
          if (primaryItem === NO_ITEM || getU8(world.items.columns.alive, primaryItem) === 0) {
            cancelJob(world, jobId, "INVALID_TARGET", events);
            break;
          }
          // Pick up all reserved reaction/job inputs sitting on this tile (lazy split for partial reservations).
          const extras = world.jobs.extraInputs.get(jobId);
          if (
            getItemLocationKind(world.placement, primaryItem) === LocationKind.ON_TILE &&
            asTileIndex(getItemLocationTarget(world.placement, primaryItem)) === unitTile
          ) {
            const pickedPrimary = pickUpReservedItem(world, jobId, unitId, primaryItem, regionId);
            jc.itemId[jobId] = pickedPrimary;
          }
          if (extras !== undefined) {
            for (let ei = 0; ei < extras.length; ei++) {
              const eid = extras[ei];
              if (
                eid !== undefined &&
                getU8(world.items.columns.alive, eid) === 1 &&
                getItemLocationKind(world.placement, eid) === LocationKind.ON_TILE &&
                asTileIndex(getItemLocationTarget(world.placement, eid)) === unitTile
              ) {
                extras[ei] = pickUpReservedItem(world, jobId, unitId, eid, regionId);
              }
            }
          }

          // Check if any remaining extra input still lies ON_TILE.
          let nextItemTile: TileIndex | null = null;
          if (extras !== undefined) {
            for (const eid of extras) {
              if (getU8(world.items.columns.alive, eid) === 0) continue;
              if (getItemLocationKind(world.placement, eid) === LocationKind.ON_TILE) {
                nextItemTile = asTileIndex(getItemLocationTarget(world.placement, eid));
                break;
              }
            }
          }
          if (nextItemTile !== null) {
            const pathToNext = findPath3D(
              world.grid,
              world.regions,
              unitTile,
              nextItemTile,
              world.pathScratch,
            );
            if (pathToNext === null) {
              cancelJob(world, jobId, "NO_PATH", events);
              break;
            }
            jc.step[jobId] = JobStep.FETCH_ITEM;
            world.units.paths.set(unitId, pathToNext);
            break;
          }

          const workTile = asTileIndex(getU32(jc.workTile, jobId));
          const pathToWork = findPath3D(
            world.grid,
            world.regions,
            unitTile,
            workTile,
            world.pathScratch,
          );
          if (pathToWork === null) {
            cancelJob(world, jobId, "NO_PATH", events);
            break;
          }
          jc.step[jobId] =
            kind === JobKind.HAUL || kind === JobKind.SUPPLY_FEED
              ? JobStep.HAUL_DROP
              : JobStep.MOVE_TO_WORK;
          world.units.paths.set(unitId, pathToWork);
        }
        break;
      }

      case JobStep.HAUL_DROP: {
        const moveResult = advanceUnitAlongPath(world, unitId);
        if (moveResult === "BLOCKED") {
          cancelJob(world, jobId, "NO_PATH", events);
          break;
        }
        if (kind === JobKind.RESCUE_PATIENT || kind === JobKind.DRAG_TO_SAFETY) {
          const patientId = asUnitId(getU32(jc.itemCount, jobId));
          if (
            patientId <= NO_UNIT ||
            patientId >= world.units.nextId ||
            getU8(uc.alive, patientId) === 0
          ) {
            cancelJob(world, jobId, "INVALID_TARGET", events);
            break;
          }
          // Carry patient along with rescuer.
          uc.tileIndex[patientId] = getU32(uc.tileIndex, unitId);
          if (moveResult === "ARRIVED") {
            const destTile = asTileIndex(getU32(jc.destTile, jobId));
            if (kind === JobKind.RESCUE_PATIENT) {
              const bedId = asBuildingId(getU32(jc.buildingId, jobId));
              uc.hospitalBedId[patientId] = bedId;
              world.buildings.columns.ownerUnitId[bedId] = patientId;
              uc.medicalState[patientId] = MedicalState.RESTING_UNDX;
              addFriendBond(world, unitId, patientId, 30);
              recordThought(world, patientId, ThoughtKind.RESCUED_BY_ALLY, 16, 2400);
              uc.stress[patientId] = Math.max(0, getU16(uc.stress, patientId) - 60);
              recordThought(world, unitId, ThoughtKind.RESCUED_ALLY, 12, 1800);
              uc.stress[unitId] = Math.max(0, getU16(uc.stress, unitId) - 40);
              completeJobCleanup(world, jobId, unitId);
              events.push({
                kind: "PatientAdmitted",
                tick: world.tick,
                unitId: patientId,
                bedBuildingId: bedId,
              });
              events.push({
                kind: "JobCompleted",
                tick: world.tick,
                jobId,
                unitId,
                targetTile: destTile,
              });
            } else {
              addFriendBond(world, unitId, patientId, 30);
              recordThought(world, patientId, ThoughtKind.RESCUED_BY_ALLY, 16, 2400);
              uc.stress[patientId] = Math.max(0, getU16(uc.stress, patientId) - 60);
              recordThought(world, unitId, ThoughtKind.RESCUED_ALLY, 12, 1800);
              uc.stress[unitId] = Math.max(0, getU16(uc.stress, unitId) - 40);
              completeJobCleanup(world, jobId, unitId);
              events.push({
                kind: "WoundedExtracted",
                tick: world.tick,
                rescuerUnitId: unitId,
                woundedUnitId: patientId,
                safeTile: destTile,
              });
              events.push({
                kind: "JobCompleted",
                tick: world.tick,
                jobId,
                unitId,
                targetTile: destTile,
              });
            }
          }
          break;
        }
        if (moveResult === "ARRIVED") {
          const unitTile = asTileIndex(getU32(uc.tileIndex, unitId));
          const itemId = asItemId(getU32(jc.itemId, jobId));
          const destTile = asTileIndex(getU32(jc.destTile, jobId));
          const targetBld = asBuildingId(getU32(jc.buildingId, jobId));
          const isChuteDrop =
            targetBld !== NO_BUILDING &&
            isBuildingAlive(world.buildings, targetBld) &&
            getU8(world.buildings.columns.status, targetBld) === BuildingStatus.COMPLETE &&
            asWorkshopTypeId(getU16(world.buildings.columns.workshopTypeId, targetBld)) ===
              world.chuteInletWorkshopTypeId;

          const dropDeliveredItem = (id: ItemId): void => {
            if (id === NO_ITEM || getU8(world.items.columns.alive, id) === 0) return;
            releaseResource(world.reservations, jobId, ResourceKind.ITEM, id);
            releaseItemPartial(world.reservations, jobId, id);
            if (isChuteDrop) {
              transferItemDownChute(world, id, targetBld, destTile);
            } else {
              mergeOrPlaceItemOnTile(world, id, destTile, NO_REGION, false);
            }
          };

          releaseResource(world.reservations, jobId, ResourceKind.TILE, destTile);
          dropDeliveredItem(itemId);
          const extras = world.jobs.extraInputs.get(jobId);
          if (extras !== undefined) {
            for (const eid of extras) {
              dropDeliveredItem(eid);
            }
            world.jobs.extraInputs.delete(jobId);
          }

          // Release general-purpose cart cleanly onto the unit's tile.
          const cartId = asItemId(getU32(jc.toolItemId, jobId));
          if (cartId !== NO_ITEM && getU8(world.items.columns.alive, cartId) === 1) {
            releaseResource(world.reservations, jobId, ResourceKind.ITEM, cartId);
            mergeOrPlaceItemOnTile(world, cartId, unitTile, NO_REGION, false);
            jc.toolItemId[jobId] = NO_ITEM;
          }

          decrementPenalHaul(world, unitId);
          completeJobCleanup(world, jobId, unitId);
          events.push({
            kind: "JobCompleted",
            tick: world.tick,
            jobId,
            unitId,
            targetTile: destTile,
          });
        }
        break;
      }

      case JobStep.MOVE_TO_WORK: {
        const moveResult = advanceUnitAlongPath(world, unitId);
        if (moveResult === "BLOCKED") {
          cancelJob(world, jobId, "NO_PATH", events);
          break;
        }
        if (kind === JobKind.CONSTRUCT_TERRAIN) {
          const plan = world.constructions.get(targetTile);
          if (plan?.prioritySeal === true) {
            const workTile = asTileIndex(getU32(jc.workTile, jobId));
            yieldBreachGuardForMason(world, targetTile, workTile, unitId, (w, jId) =>
              cancelJob(w, jId, "INVALID_TARGET", events),
            );
          }
        }
        if (moveResult === "ARRIVED") {
          world.units.paths.delete(unitId);
          if (kind === JobKind.RETREAT_EDGE) {
            exileUnit(world, unitId, events, false);
            break;
          }
          jc.step[jobId] = JobStep.WORK;
        }
        break;
      }

      case JobStep.WORK: {
        if (kind === JobKind.CONSTRUCT_TERRAIN) {
          const plan = world.constructions.get(targetTile);
          if (plan?.prioritySeal === true) {
            const workTile = asTileIndex(getU32(jc.workTile, jobId));
            yieldBreachGuardForMason(world, targetTile, workTile, unitId, (w, jId) =>
              cancelJob(w, jId, "INVALID_TARGET", events),
            );
          }
        }
        const remaining = getI32(jc.ticksRemaining, jobId) - 1;
        jc.ticksRemaining[jobId] = remaining;
        if (remaining > 0) break;

        if (kind === JobKind.MINE) {
          const designation = getTileDesignationAt(world.grid, targetTile);
          const actorTile = asTileIndex(getU32(uc.tileIndex, unitId));
          const droppedItemId = executeMiningCompletion(
            world,
            targetTile,
            designation,
            events,
            actorTile,
          );
          completeJobCleanup(world, jobId, unitId);
          const tx = indexToX(world.grid, targetTile);
          const ty = indexToY(world.grid, targetTile);
          const tz = indexToZ(world.grid, targetTile);
          events.push({
            kind: "TileMined",
            tick: world.tick,
            tileIndex: targetTile,
            x: tx,
            y: ty,
            z: tz,
            designation,
            droppedItemId,
          });
          events.push({ kind: "JobCompleted", tick: world.tick, jobId, unitId, targetTile });
        } else if (kind === JobKind.SMOOTH) {
          const sx = indexToX(world.grid, targetTile);
          const sy = indexToY(world.grid, targetTile);
          const sz = indexToZ(world.grid, targetTile);
          setTileDesignationAt(world.grid, targetTile, DesignationFlag.NONE);
          world.designatedTiles.delete(targetTile);
          const flags = getTileFlagsAt(world.grid, targetTile);
          setTileFlagsAt(world.grid, targetTile, flags | TileFlag.SMOOTHED);
          setTileFortOwnedAt(world.grid, targetTile, true);
          if (getTileAquiferAt(world.grid, targetTile) === AquiferKind.LIGHT) {
            setTileAquiferAt(world.grid, targetTile, AquiferKind.NONE);
            world.activeAquiferTiles.delete(targetTile);
            wakeFluidAt(world, sx, sy, sz);
          }
          completeJobCleanup(world, jobId, unitId);
          events.push({
            kind: "TileSmoothed",
            tick: world.tick,
            tileIndex: targetTile,
            x: sx,
            y: sy,
            z: sz,
          });
          events.push({ kind: "JobCompleted", tick: world.tick, jobId, unitId, targetTile });
        } else if (kind === JobKind.CONSTRUCT) {
          const bId = asBuildingId(getU32(jc.buildingId, jobId));
          const itemId = asItemId(getU32(jc.itemId, jobId));
          const count = getU32(jc.itemCount, jobId);
          let matId: MaterialId = MAT_AIR;
          if (itemId !== NO_ITEM && getU8(world.items.columns.alive, itemId) === 1) {
            matId = asMaterialId(getU16(world.items.columns.materialId, itemId));
            consumeItem(world, itemId, count);
          }
          world.buildings.columns.status[bId] = BuildingStatus.COMPLETE;
          world.buildings.columns.materialId[bId] = matId;
          world.buildings.columns.buildTicksRemaining[bId] = 0;
          const bCols = world.buildings.columns;
          const bOx = getU16(bCols.originX, bId);
          const bOy = getU16(bCols.originY, bId);
          const bOz = getU16(bCols.originZ, bId);
          const bW = getU8(bCols.width, bId);
          const bH = getU8(bCols.height, bId);
          for (let dy = 0; dy < bH; dy++) {
            for (let dx = 0; dx < bW; dx++) {
              const bx = bOx + dx;
              const by = bOy + dy;
              if (!inBounds(world.grid, bx, by, bOz)) continue;
              clearSurfacePlantAndDesignationAt(
                world,
                coordsToIndex(world.grid, bx, by, bOz),
                events,
              );
            }
          }
          const wsTypeId = asWorkshopTypeId(getU16(world.buildings.columns.workshopTypeId, bId));
          if (wsTypeId === world.screwPumpWorkshopTypeId) {
            world.buildings.columns.activeState[bId] = 1;
          }
          syncBarrierTileFlagsAndRegions(world, bId, events);
          wakeGasAt(world, bOx, bOy, bOz);
          if (
            (world.timberPropWorkshopTypeId !== NO_WORKSHOP_TYPE &&
              wsTypeId === world.timberPropWorkshopTypeId) ||
            (world.masonryPillarWorkshopTypeId !== NO_WORKSHOP_TYPE &&
              wsTypeId === world.masonryPillarWorkshopTypeId)
          ) {
            checkRoofStressAround(world, bOx, bOy, bOz, events);
          }
          completeJobCleanup(world, jobId, unitId);
          events.push({
            kind: "BuildingCompleted",
            tick: world.tick,
            buildingId: bId,
            workshopTypeId: wsTypeId,
          });
          events.push({ kind: "JobCompleted", tick: world.tick, jobId, unitId, targetTile });
        } else if (kind === JobKind.CONSTRUCT_TERRAIN) {
          const plan = world.constructions.get(targetTile);
          if (plan === undefined) {
            cancelJob(world, jobId, "INVALID_TARGET", events);
            break;
          }
          const existingBuilding = getBuildingAtTile(world.buildings, targetTile);
          if (
            existingBuilding !== NO_BUILDING &&
            isBuildingAlive(world.buildings, existingBuilding)
          ) {
            world.constructions.delete(targetTile);
            pruneStagingTilesForCompletedBlueprintTile(world, targetTile);
            setTilePrioritySealAt(world.grid, targetTile, false);
            cancelJob(world, jobId, "INVALID_TARGET", events);
            break;
          }
          const itemId = asItemId(getU32(jc.itemId, jobId));
          let matId: MaterialId = requireMaterialId(world.raws, "GRANITE");
          if (itemId !== NO_ITEM && getU8(world.items.columns.alive, itemId) === 1) {
            matId = asMaterialId(getU16(world.items.columns.materialId, itemId));
            consumeItem(world, itemId, 1);
          }
          const tx = indexToX(world.grid, targetTile);
          const ty = indexToY(world.grid, targetTile);
          const tz = indexToZ(world.grid, targetTile);
          const targetShape = constructKindToShape(plan.kind);
          world.constructions.delete(targetTile);
          pruneStagingTilesForCompletedBlueprintTile(world, targetTile);
          setTilePrioritySealAt(world.grid, targetTile, false);
          if (plan.kind === "WALL") {
            world.fluidEndpoints.delete(targetTile);
          }
          applyTileGeometryAndUpdateRegions(world, [
            { x: tx, y: ty, z: tz, shape: targetShape, materialId: matId, naturalFlag: false },
          ]);
          setTileFortOwnedAt(world.grid, targetTile, true);

          // Safely displace or crush any alive units/items left on a non-walkable constructed tile.
          if (!isTileWalkableAt(world.grid, targetTile)) {
            const safeTile = findAdjacentWalkableTile(world, targetTile);
            for (let rawId = 1; rawId < world.units.nextId; rawId++) {
              const uId = asUnitId(rawId);
              if (getU8(uc.alive, uId) === 0) continue;
              if (asTileIndex(getU32(uc.tileIndex, uId)) !== targetTile) continue;
              if (
                safeTile !== null &&
                safeTile !== targetTile &&
                isTileWalkableAt(world.grid, safeTile)
              ) {
                uc.tileIndex[uId] = safeTile;
                world.units.paths.delete(uId);
                const activeJob = asJobId(getU32(uc.activeJobId, uId));
                if (activeJob !== NO_JOB && activeJob !== jobId) {
                  cancelJob(world, activeJob, "NO_PATH", events);
                }
              } else {
                killUnit(world, uId, events);
              }
            }
            const displacedItems = [...getItemsOnTile(world.placement, targetTile)];
            for (const dItemId of displacedItems) {
              if (getU8(world.items.columns.alive, dItemId) === 0) continue;
              const dCount = getU32(world.items.columns.count, dItemId);
              const fullyReserved = isItemFullyReserved(world.reservations, dItemId, dCount);
              if (
                safeTile !== null &&
                safeTile !== targetTile &&
                isTileWalkableAt(world.grid, safeTile)
              ) {
                mergeOrPlaceItemOnTile(world, dItemId, safeTile, NO_REGION, fullyReserved);
              } else {
                for (const rj of getAllReservingJobsForItem(world.reservations, dItemId)) {
                  if (rj !== NO_JOB && rj !== jobId) {
                    cancelJob(world, rj, "INVALID_TARGET", events);
                  }
                }
                consumeItem(world, dItemId, 999999);
              }
            }
          }

          wakeFluidAt(world, tx, ty, tz);
          if (tz > 0) wakeFluidAt(world, tx, ty, tz - 1);
          wakeTempAround(world, tx, ty, tz);
          wakeAdjacentAquifers(world, tx, ty, tz);
          wakeGasAt(world, tx, ty, tz);
          if (plan.kind === "WALL") {
            checkRoofStressAround(world, tx, ty, tz, events);
          }

          completeJobCleanup(world, jobId, unitId);
          events.push({
            kind: "TerrainConstructed",
            tick: world.tick,
            tileIndex: targetTile,
            x: tx,
            y: ty,
            z: tz,
            constructKind: plan.kind,
            materialId: matId,
            prioritySeal: plan.prioritySeal,
          });
          stepTacticalBreaches(world, events, (w, jId) =>
            cancelJob(w, jId, "DESIGNATION_CANCELLED", events),
          );
          events.push({ kind: "JobCompleted", tick: world.tick, jobId, unitId, targetTile });
        } else if (kind === JobKind.PULL_LEVER) {
          const bId = asBuildingId(getU32(jc.buildingId, jobId));
          const bc = world.buildings.columns;
          bc.pullRequested[bId] = 0;
          const nextState = getU8(bc.activeState, bId) === 0 ? 1 : 0;
          bc.activeState[bId] = nextState;
          const targets = world.links.linksByTrigger.get(bId);
          if (targets !== undefined) {
            for (const tid of targets) {
              scheduleTargetToggle(world.links, tid, world.tick + MECHANICAL_DELAY_TICKS, -1);
            }
          }
          completeJobCleanup(world, jobId, unitId);
          events.push({
            kind: "LeverPulled",
            tick: world.tick,
            buildingId: bId,
            activeState: nextState,
          });
          events.push({ kind: "JobCompleted", tick: world.tick, jobId, unitId, targetTile });
        } else if (kind === JobKind.EQUIP_UNIFORM) {
          const itemId = asItemId(getU32(jc.itemId, jobId));
          const unitTile = asTileIndex(getU32(uc.tileIndex, unitId));
          const regionId = getTileRegion(world.regions, unitTile);
          if (itemId !== NO_ITEM && getU8(world.items.columns.alive, itemId) === 1) {
            const itTypeId = asItemTypeId(getU16(world.items.columns.itemTypeId, itemId));
            const slotTag = getEquipmentSlotTag(getItemTypeDef(world.raws, itTypeId).tags);
            if (slotTag !== null) {
              const curEq = [...(world.placement.itemsEquippedByUnit.get(unitId) ?? [])];
              for (const oid of curEq) {
                if (oid === itemId || getU8(world.items.columns.alive, oid) === 0) continue;
                const oType = asItemTypeId(getU16(world.items.columns.itemTypeId, oid));
                if (getEquipmentSlotTag(getItemTypeDef(world.raws, oType).tags) === slotTag) {
                  mergeOrPlaceItemOnTile(world, oid, unitTile, NO_REGION, false);
                }
              }
            }
            placeItemEquippedByUnit(world.placement, itemId, itTypeId, unitId, regionId);
          }
          completeJobCleanup(world, jobId, unitId);
          events.push({ kind: "JobCompleted", tick: world.tick, jobId, unitId, targetTile });
        } else if (
          kind === JobKind.MEDICAL_DIAGNOSE ||
          kind === JobKind.MEDICAL_SUTURE ||
          kind === JobKind.MEDICAL_WASH ||
          kind === JobKind.MEDICAL_SET_FRACTURE ||
          kind === JobKind.MEDICAL_CARE_NEEDS
        ) {
          const patientId = asUnitId(getU32(jc.itemCount, jobId));
          const itemId = asItemId(getU32(jc.itemId, jobId));
          if (itemId !== NO_ITEM && getU8(world.items.columns.alive, itemId) === 1) {
            consumeItem(world, itemId, 1);
          }
          const clearWoundBit = (bit: number): void => {
            uc.woundFlags[patientId] = getU8(uc.woundFlags, patientId) & ~bit;
            uc.zoneWoundsHead[patientId] = getU8(uc.zoneWoundsHead, patientId) & ~bit;
            uc.zoneWoundsTorso[patientId] = getU8(uc.zoneWoundsTorso, patientId) & ~bit;
            uc.zoneWoundsArms[patientId] = getU8(uc.zoneWoundsArms, patientId) & ~bit;
            uc.zoneWoundsLegs[patientId] = getU8(uc.zoneWoundsLegs, patientId) & ~bit;
          };
          if (
            patientId > NO_UNIT &&
            patientId < world.units.nextId &&
            getU8(uc.alive, patientId) === 1
          ) {
            if (kind === JobKind.MEDICAL_DIAGNOSE) {
              uc.medicalState[patientId] = MedicalState.DIAGNOSED;
            } else if (kind === JobKind.MEDICAL_SUTURE) {
              clearWoundBit(WoundFlag.BLEEDING);
              uc.bleedTimer[patientId] = 0;
            } else if (kind === JobKind.MEDICAL_WASH) {
              clearWoundBit(WoundFlag.INFECTION_RISK);
            } else if (kind === JobKind.MEDICAL_SET_FRACTURE) {
              clearWoundBit(WoundFlag.FRACTURED);
            } else if (kind === JobKind.MEDICAL_CARE_NEEDS) {
              uc.thirst[patientId] = 0;
              uc.hunger[patientId] = 0;
            }
            const remWounds = getU8(uc.woundFlags, patientId);
            if (
              getU8(uc.medicalState, patientId) === MedicalState.DIAGNOSED &&
              (remWounds &
                (WoundFlag.BLEEDING | WoundFlag.INFECTION_RISK | WoundFlag.FRACTURED)) ===
                0
            ) {
              const bedId = asBuildingId(getU32(uc.hospitalBedId, patientId));
              const isTraction =
                bedId !== NO_BUILDING &&
                isBuildingAlive(world.buildings, bedId) &&
                getWorkshopTypeDef(
                  world.raws,
                  asWorkshopTypeId(getU16(world.buildings.columns.workshopTypeId, bedId)),
                ).code === "TRACTION_BENCH_BUILDING";
              uc.medicalState[patientId] = MedicalState.RECOVERING;
              uc.recoveryTicks[patientId] = isTraction ? 8 : 12;
            }
          }
          completeJobCleanup(world, jobId, unitId);
          events.push({ kind: "JobCompleted", tick: world.tick, jobId, unitId, targetTile });
        } else if (kind === JobKind.REACTION || kind === JobKind.FARM_PLANT) {
          const bId = asBuildingId(getU32(jc.buildingId, jobId));
          const reactionId = asReactionId(getU16(jc.reactionId, jobId));
          const rDef = getReactionDef(world.raws, reactionId);
          const itemId = asItemId(getU32(jc.itemId, jobId));
          const count = getU32(jc.itemCount, jobId);
          let inputMat: MaterialId = MAT_AIR;
          if (itemId !== NO_ITEM && getU8(world.items.columns.alive, itemId) === 1) {
            inputMat = asMaterialId(getU16(world.items.columns.materialId, itemId));
            consumeItem(world, itemId, count);
          }
          const extras = world.jobs.extraInputs.get(jobId);
          if (extras !== undefined) {
            for (const eid of extras) {
              if (getU8(world.items.columns.alive, eid) === 1) {
                consumeItem(world, eid, getU32(world.items.columns.count, eid));
              }
            }
            world.jobs.extraInputs.delete(jobId);
          }
          const queue = world.buildings.reactionQueues.get(bId);
          const completedTask = queue?.shift();
          if (completedTask?.repeat && queue !== undefined) {
            queue.push(completedTask);
          }
          if (queue !== undefined && queue.length === 0) {
            world.buildings.reactionQueues.delete(bId);
          }
          if (kind === JobKind.FARM_PLANT) {
            world.buildings.columns.cropTicksRemaining[bId] = rDef.growTicks;
            world.buildings.columns.cropReady[bId] = 0;
          } else {
            const rx = indexToX(world.grid, targetTile);
            const ry = indexToY(world.grid, targetTile);
            const rz = indexToZ(world.grid, targetTile);
            const skill = getUnitSkillForLabor(world, unitId, rDef.laborBit);
            completeReactionOutputs(world, reactionId, inputMat, rx, ry, rz, skill);
            // Phase 10 (#27): Brewing at a Still purifies adjacent foul water.
            if (rDef.code === "BREW_DRINK" && world.hazards.foulWaterTiles.size > 0) {
              for (let dy = -2; dy <= 2; dy++) {
                for (let dx = -2; dx <= 2; dx++) {
                  if (!inBounds(world.grid, rx + dx, ry + dy, rz)) continue;
                  const fIdx = coordsToIndex(world.grid, rx + dx, ry + dy, rz);
                  if (world.hazards.foulWaterTiles.has(fIdx)) {
                    purifyWaterTile(world, fIdx, "BREWED", events);
                  }
                }
              }
            }
            // Phase 10 (#23): Unvented underground furnaces/smelters emit heavy fumes.
            const wsCode = getWorkshopTypeDef(world.raws, rDef.workshopTypeId).code;
            if (
              (wsCode === "SMELTER" ||
                wsCode === "METALS_FORGE" ||
                wsCode === "WOOD_FURNACE" ||
                wsCode === "GLASS_FURNACE") &&
              (getTileFlagsAt(world.grid, targetTile) & TileFlag.OUTSIDE) === 0
            ) {
              const fumeKind = wsCode === "SMELTER" ? GasType.MAGMA_FUME : GasType.CHOKEDAMP;
              addTileGas(world, rx, ry, rz, fumeKind, 14);
            }
          }
          completeJobCleanup(world, jobId, unitId);
          events.push({
            kind: "ReactionCompleted",
            tick: world.tick,
            buildingId: bId,
            reactionId,
          });
          events.push({ kind: "JobCompleted", tick: world.tick, jobId, unitId, targetTile });
        } else if (kind === JobKind.FARM_HARVEST) {
          const bId = asBuildingId(getU32(jc.buildingId, jobId));
          const reactionId = asReactionId(getU16(jc.reactionId, jobId));
          world.buildings.columns.cropReady[bId] = 0;
          completeReactionOutputs(
            world,
            reactionId,
            MAT_AIR,
            indexToX(world.grid, targetTile),
            indexToY(world.grid, targetTile),
            indexToZ(world.grid, targetTile),
            getU8(uc.skillFarming, unitId),
          );
          completeJobCleanup(world, jobId, unitId);
          events.push({
            kind: "ReactionCompleted",
            tick: world.tick,
            buildingId: bId,
            reactionId,
          });
          events.push({ kind: "JobCompleted", tick: world.tick, jobId, unitId, targetTile });
        } else if (kind === JobKind.DRINK) {
          const itemId = asItemId(getU32(jc.itemId, jobId));
          releaseItemPartial(world.reservations, jobId, itemId, 1);
          consumeItem(world, itemId, 1);
          syncItemFreeIndex(world, itemId);
          uc.thirst[unitId] = 0;
          completeJobCleanup(world, jobId, unitId);
          events.push({ kind: "JobCompleted", tick: world.tick, jobId, unitId, targetTile });
        } else if (kind === JobKind.EAT) {
          const itemId = asItemId(getU32(jc.itemId, jobId));
          releaseItemPartial(world.reservations, jobId, itemId, 1);
          consumeItem(world, itemId, 1);
          syncItemFreeIndex(world, itemId);
          uc.hunger[unitId] = 0;
          if (
            isTileInZoneRole(world, targetTile, ZoneRole.DINING) ||
            isTileInZoneRole(world, asTileIndex(getU32(uc.tileIndex, unitId)), ZoneRole.DINING)
          ) {
            recordThought(world, unitId, ThoughtKind.ATE_DINING_HALL, 6, 1200);
          }
          completeJobCleanup(world, jobId, unitId);
          events.push({ kind: "JobCompleted", tick: world.tick, jobId, unitId, targetTile });
        } else if (kind === JobKind.SLEEP) {
          uc.fatigue[unitId] = 0;
          let sleepThought: ThoughtKind = ThoughtKind.SLEPT_ON_FLOOR;
          let sleepDelta = -4;
          let sleepDuration = 1200;
          const zSet = world.zones.zonesByTile.get(targetTile);
          if (zSet !== undefined) {
            for (const zId of zSet) {
              if (!isZoneAlive(world.zones, zId)) continue;
              if (
                getU8(world.zones.columns.role, zId) === ZoneRole.BEDROOM &&
                asUnitId(getU32(world.zones.columns.ownerUnitId, zId)) === unitId
              ) {
                if (computeBedroomBaseRent(world, zId) >= 25) {
                  sleepThought = ThoughtKind.SLEPT_LUXURY_BEDROOM;
                  sleepDelta = 16;
                } else {
                  sleepThought = ThoughtKind.SLEPT_OWN_BEDROOM;
                  sleepDelta = 10;
                }
                sleepDuration = 1600;
                break;
              }
            }
          }
          if (
            sleepThought === ThoughtKind.SLEPT_ON_FLOOR &&
            (isTileInZoneRole(world, targetTile, ZoneRole.BARRACKS) ||
              isTileInZoneRole(world, targetTile, ZoneRole.BEDROOM))
          ) {
            sleepThought = ThoughtKind.SLEPT_COMMUNAL;
            sleepDelta = 3;
            sleepDuration = 1200;
          }
          recordThought(world, unitId, sleepThought, sleepDelta, sleepDuration);
          completeJobCleanup(world, jobId, unitId);
          events.push({ kind: "JobCompleted", tick: world.tick, jobId, unitId, targetTile });
        } else if (kind === JobKind.PRAY_TEMPLE) {
          uc.worshipNeed[unitId] = 0;
          uc.stress[unitId] = Math.max(0, getU16(uc.stress, unitId) - 80);
          recordThought(world, unitId, ThoughtKind.TEMPLE_PRAYER, 10, 1600);
          collectCitizenTithe(world, unitId, events);
          completeJobCleanup(world, jobId, unitId);
          events.push({ kind: "JobCompleted", tick: world.tick, jobId, unitId, targetTile });
        } else if (kind === JobKind.SIGN_MANIFEST) {
          const cid = getU32(jc.itemCount, jobId);
          const caravan = world.trade.activeCaravans.find((c) => c.caravanId === cid);
          if (caravan !== undefined) {
            caravan.manifestSigned = true;
            caravan.brokerUnitId = unitId;
          }
          completeJobCleanup(world, jobId, unitId);
          events.push({ kind: "JobCompleted", tick: world.tick, jobId, unitId, targetTile });
        } else if (kind === JobKind.OFFICIATE_FUNERAL) {
          const deadUnitId = asUnitId(getU32(jc.itemCount, jobId));
          completeOfficiateFuneral(world, unitId, deadUnitId, events);
          completeJobCleanup(world, jobId, unitId);
          events.push({ kind: "JobCompleted", tick: world.tick, jobId, unitId, targetTile });
        } else if (kind === JobKind.COUNSEL_CITIZEN) {
          const targetCitizen = asUnitId(getU32(jc.itemCount, jobId));
          completeCounselCitizen(world, unitId, targetCitizen, events);
          completeJobCleanup(world, jobId, unitId);
          events.push({ kind: "JobCompleted", tick: world.tick, jobId, unitId, targetTile });
        } else if (kind === JobKind.BLESS_SQUAD) {
          const sqId = asSquadId(getU32(jc.itemCount, jobId));
          completeBlessSquad(world, unitId, sqId, events);
          completeJobCleanup(world, jobId, unitId);
          events.push({ kind: "JobCompleted", tick: world.tick, jobId, unitId, targetTile });
        } else if (kind === JobKind.SOCIALIZE_TAVERN) {
          const itemId = asItemId(getU32(jc.itemId, jobId));
          if (itemId !== NO_ITEM && getU8(world.items.columns.alive, itemId) === 1) {
            consumeItem(world, itemId, 1);
            uc.thirst[unitId] = 0;
          }
          uc.socialNeed[unitId] = 0;
          if (world.economy.policy.enabled && getI32(uc.wallet, unitId) >= TAVERN_ROUND_PRICE) {
            uc.wallet[unitId] = getI32(uc.wallet, unitId) - TAVERN_ROUND_PRICE;
            world.economy.fortressTreasury += TAVERN_ROUND_PRICE;
            recordThought(world, unitId, ThoughtKind.TAVERN_ROUND, 14, 1600);
          } else {
            recordThought(world, unitId, ThoughtKind.TAVERN_ROUND, 6, 1200);
          }
          // Form/deepen friendship with closest nearby citizen at the tavern
          const myTile = asTileIndex(getU32(uc.tileIndex, unitId));
          const myX = indexToX(world.grid, myTile);
          const myY = indexToY(world.grid, myTile);
          const myZ = indexToZ(world.grid, myTile);
          let bestBuddy: UnitId = NO_UNIT;
          let bestDist = 6;
          for (let rawO = 1; rawO < world.units.nextId; rawO++) {
            const oId = asUnitId(rawO);
            if (oId === unitId || getU8(uc.alive, oId) === 0) continue;
            if (getU8(uc.faction, oId) !== UnitFaction.CITIZEN) continue;
            const oTile = asTileIndex(getU32(uc.tileIndex, oId));
            if (indexToZ(world.grid, oTile) !== myZ) continue;
            const dist =
              Math.abs(indexToX(world.grid, oTile) - myX) +
              Math.abs(indexToY(world.grid, oTile) - myY);
            if (dist < bestDist) {
              bestDist = dist;
              bestBuddy = oId;
            }
          }
          if (bestBuddy !== NO_UNIT) {
            addFriendBond(world, unitId, bestBuddy, 15);
            recordThought(world, unitId, ThoughtKind.BONDED_FRIEND, 10, 1600);
          }
          completeJobCleanup(world, jobId, unitId);
          events.push({ kind: "JobCompleted", tick: world.tick, jobId, unitId, targetTile });
        } else if (kind === JobKind.VISIT_GUILDHALL || kind === JobKind.PASTURE_GRAZE) {
          completeJobCleanup(world, jobId, unitId);
          events.push({ kind: "JobCompleted", tick: world.tick, jobId, unitId, targetTile });
        } else if (kind === JobKind.SHOP_LUXURY) {
          const itemId = asItemId(getU32(jc.itemId, jobId));
          if (
            itemId === NO_ITEM ||
            getU8(world.items.columns.alive, itemId) === 0 ||
            (getU8(world.items.columns.stockFlags, itemId) & RESTRICTED_SHOP_MASK) !== 0
          ) {
            cancelJob(world, jobId, "INVALID_TARGET", events);
            break;
          }
          const { totalPrice, tax } = getMarketItemPriceBreakdown(world, itemId);
          const wallet = getI32(uc.wallet, unitId);
          if (wallet < totalPrice) {
            cancelJob(world, jobId, "INVALID_TARGET", events);
            break;
          }
          uc.wallet[unitId] = wallet - totalPrice;
          world.economy.fortressTreasury += totalPrice;
          world.economy.salesTaxCollected += tax;
          uc.shopCooldown[unitId] = 600;
          recordThought(world, unitId, ThoughtKind.BOUGHT_LUXURY, 18, 2000);
          const itTypeId = asItemTypeId(getU16(world.items.columns.itemTypeId, itemId));
          if (itTypeId === world.fineTunicItemTypeId) {
            const unitTile = asTileIndex(getU32(uc.tileIndex, unitId));
            const regionId = getTileRegion(world.regions, unitTile);
            const slotTag = getEquipmentSlotTag(getItemTypeDef(world.raws, itTypeId).tags);
            if (slotTag !== null) {
              const curEq = [...(world.placement.itemsEquippedByUnit.get(unitId) ?? [])];
              for (const oid of curEq) {
                if (oid === itemId || getU8(world.items.columns.alive, oid) === 0) continue;
                const oType = asItemTypeId(getU16(world.items.columns.itemTypeId, oid));
                if (getEquipmentSlotTag(getItemTypeDef(world.raws, oType).tags) === slotTag) {
                  mergeOrPlaceItemOnTile(world, oid, unitTile, NO_REGION, false);
                }
              }
            }
            releaseResource(world.reservations, jobId, ResourceKind.ITEM, itemId);
            jc.itemId[jobId] = NO_ITEM;
            placeItemEquippedByUnit(world.placement, itemId, itTypeId, unitId, regionId);
          } else if (itTypeId === world.roastItemTypeId) {
            releaseItemPartial(world.reservations, jobId, itemId, 1);
            consumeItem(world, itemId, 1);
            syncItemFreeIndex(world, itemId);
            uc.hunger[unitId] = 0;
            recordThought(world, unitId, ThoughtKind.ATE_LAVISH_ROAST, 12, 1600);
          } else {
            releaseItemPartial(world.reservations, jobId, itemId, 1);
            consumeItem(world, itemId, 1);
            syncItemFreeIndex(world, itemId);
            uc.ownedLuxuries[unitId] = Math.min(255, getU8(uc.ownedLuxuries, unitId) + 1);
          }
          completeJobCleanup(world, jobId, unitId);
          events.push({ kind: "JobCompleted", tick: world.tick, jobId, unitId, targetTile });
        } else if (kind === JobKind.STRANGE_MOOD) {
          const itemId = asItemId(getU32(jc.itemId, jobId));
          let inputMat: MaterialId = MAT_AIR;
          if (itemId !== NO_ITEM && getU8(world.items.columns.alive, itemId) === 1) {
            inputMat = asMaterialId(getU16(world.items.columns.materialId, itemId));
            consumeItem(world, itemId, 1);
          }
          const extras = world.jobs.extraInputs.get(jobId);
          if (extras !== undefined) {
            for (const eid of extras) {
              if (getU8(world.items.columns.alive, eid) === 1) {
                consumeItem(world, eid, getU32(world.items.columns.count, eid));
              }
            }
            world.jobs.extraInputs.delete(jobId);
          }
          const artMat = inputMat !== MAT_AIR ? inputMat : world.goldMaterialId;
          const name = generateArtifactName(world.prng);
          const artItemId = spawnOrMergeItemOnTile(
            world,
            world.artifactItemTypeId,
            artMat,
            1,
            indexToX(world.grid, targetTile),
            indexToY(world.grid, targetTile),
            indexToZ(world.grid, targetTile),
            ItemQuality.ARTIFACT,
          );
          const artId = world.moods.nextArtifactId++;
          world.items.columns.artifactId[artItemId] = artId;
          const renownValue = 50;
          world.moods.artifacts.push({
            id: artId,
            name,
            itemId: artItemId,
            creatorUnitId: unitId,
            materialId: artMat,
            createdTick: world.tick,
            renownValue,
          });
          world.fortressRenown += renownValue;
          uc.moodState[unitId] = MoodState.NONE;
          uc.hadMood[unitId] = 1;
          world.moods.requestsByUnit.delete(unitId);
          const laborBit = getU32(jc.laborBit, jobId);
          if (laborBit !== 0) {
            for (let k = 0; k < 5; k++) {
              incrementUnitSkill(world, unitId, laborBit);
            }
          }
          recordThought(world, unitId, ThoughtKind.CRAFTED_ARTIFACT, 35, 3200);
          completeJobCleanup(world, jobId, unitId);
          events.push({
            kind: "ArtifactCreated",
            tick: world.tick,
            artifactId: artId,
            itemId: artItemId,
            creatorUnitId: unitId,
            name,
            renownValue,
            totalRenown: world.fortressRenown,
          });
          events.push({ kind: "JobCompleted", tick: world.tick, jobId, unitId, targetTile });
        } else if (kind === JobKind.SQUAD_TRAIN || kind === JobKind.SQUAD_STATION) {
          if (kind === JobKind.SQUAD_TRAIN) {
            const curTac = getU8(uc.skillTactics, unitId);
            if (curTac < 100) uc.skillTactics[unitId] = curTac + 1;
          }
          completeJobCleanup(world, jobId, unitId);
          events.push({ kind: "JobCompleted", tick: world.tick, jobId, unitId, targetTile });
        } else if (kind === JobKind.SAPPER_BREACH) {
          const isRam = getU8(jc.designation, jobId) === 2;
          const bx = indexToX(world.grid, targetTile);
          const by = indexToY(world.grid, targetTile);
          const bz = indexToZ(world.grid, targetTile);
          const actorTile = asTileIndex(getU32(uc.tileIndex, unitId));
          const actorRegionBefore = getTileRegion(world.regions, actorTile);
          if (isRam) {
            const bId = getBuildingAtTile(world.buildings, targetTile);
            if (bId !== NO_BUILDING && isBuildingAlive(world.buildings, bId)) {
              if (
                (getU8(world.buildings.columns.status, bId) as BuildingStatus) ===
                BuildingStatus.COMPLETE
              ) {
                handleAltarDestroyed(world, bId, events);
              }
              syncBarrierTileFlagsAndRegions(world, bId, events, true);
              removeLinksForBuilding(world.links, bId);
              cleanupMinecartRoutesForBuilding(world, bId, events, MINECART_ITEM_CALLBACKS);
              removeBuildingRecord(world.buildings, world.grid, bId);
              // Force tile walkable after barrier rammed down
              if (getTileShapeAt(world.grid, targetTile) === TileShape.SOLID_WALL) {
                setTileAquiferAt(world.grid, targetTile, AquiferKind.NONE);
                world.activeAquiferTiles.delete(targetTile);
                applyTileGeometryAndUpdateRegions(world, [
                  {
                    x: bx,
                    y: by,
                    z: bz,
                    shape: TileShape.FLOOR,
                    materialId: getTileMaterialAt(world.grid, targetTile),
                    naturalFlag: false,
                  },
                ]);
                revealCavityOnBreach(world, targetTile, actorTile, actorRegionBefore, events);
                wakeAdjacentAquifers(world, bx, by, bz);
              }
            }
          } else if (getTileShapeAt(world.grid, targetTile) === TileShape.SOLID_WALL) {
            setTileAquiferAt(world.grid, targetTile, AquiferKind.NONE);
            world.activeAquiferTiles.delete(targetTile);
            applyTileGeometryAndUpdateRegions(world, [
              {
                x: bx,
                y: by,
                z: bz,
                shape: TileShape.FLOOR,
                materialId: getTileMaterialAt(world.grid, targetTile),
                naturalFlag: false,
              },
            ]);
            revealCavityOnBreach(world, targetTile, actorTile, actorRegionBefore, events);
            wakeAdjacentAquifers(world, bx, by, bz);
          }
          const siege = findSiegeForUnit(world, unitId);
          wakeGasAt(world, bx, by, bz);
          checkRoofStressAround(world, bx, by, bz, events);
          emitAcousticPulse(world, bx, by, bz, 20, "BLAST", events);
          events.push({
            kind: "SapperBreached",
            tick: world.tick,
            siegeId: siege?.id ?? 0,
            sapperUnitId: unitId,
            tileIndex: targetTile,
            x: bx,
            y: by,
            z: bz,
            tool: isRam ? "RAM" : "DIG",
          });
          completeJobCleanup(world, jobId, unitId);
          events.push({ kind: "JobCompleted", tick: world.tick, jobId, unitId, targetTile });
        } else if (kind === JobKind.CHOP_TREE) {
          setTileDesignationAt(world.grid, targetTile, DesignationFlag.NONE);
          world.designatedTiles.delete(targetTile);
          const plant = removeSurfacePlant(world.surfacePlants, targetTile);
          const matId = plant !== undefined ? plant.materialId : world.oakWoodMaterialId;
          const logCount = plant !== undefined ? plant.yieldCount : 3 + nextInt(world.prng, 2);
          spawnOrMergeItemOnTile(
            world,
            world.logItemTypeId,
            matId,
            logCount,
            indexToX(world.grid, targetTile),
            indexToY(world.grid, targetTile),
            indexToZ(world.grid, targetTile),
          );
          completeJobCleanup(world, jobId, unitId);
          events.push({ kind: "JobCompleted", tick: world.tick, jobId, unitId, targetTile });
        } else if (kind === JobKind.GATHER_PLANT) {
          setTileDesignationAt(world.grid, targetTile, DesignationFlag.NONE);
          world.designatedTiles.delete(targetTile);
          const plant = removeSurfacePlant(world.surfacePlants, targetTile);
          const matId = plant !== undefined ? plant.materialId : world.plumpHelmetMaterialId;
          const plantCount = plant !== undefined ? plant.yieldCount : 2;
          const tx = indexToX(world.grid, targetTile);
          const ty = indexToY(world.grid, targetTile);
          const tz = indexToZ(world.grid, targetTile);
          spawnOrMergeItemOnTile(world, world.plantItemTypeId, matId, plantCount, tx, ty, tz);
          spawnOrMergeItemOnTile(world, world.seedItemTypeId, matId, 1, tx, ty, tz);
          completeJobCleanup(world, jobId, unitId);
          events.push({ kind: "JobCompleted", tick: world.tick, jobId, unitId, targetTile });
        } else {
          cancelJob(world, jobId, "INVALID_TARGET", events);
        }
        break;
      }

      default:
        assertNever(step);
    }
  }
}

function applySpringSnowmeltPulse(world: WorldState): number {
  let boostedTiles = 0;
  for (const [epTile, ep] of world.fluidEndpoints) {
    if (ep.mode !== "SOURCE" || ep.kind !== LiquidKind.WATER) continue;
    if (!isTileRevealedAt(world.grid, epTile)) continue;
    const x = indexToX(world.grid, epTile);
    const y = indexToY(world.grid, epTile);
    const z = indexToZ(world.grid, epTile);
    const cur = getTileLiquidAt(world.grid, epTile);
    if (cur < 7) {
      setWorldLiquid(world, x, y, z, 7, LiquidKind.WATER);
      boostedTiles++;
    } else {
      wakeFluidAt(world, x, y, z);
    }
    const offsets: readonly (readonly [number, number])[] = [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ];
    for (const [dx, dy] of offsets) {
      const nx = x + dx;
      const ny = y + dy;
      if (!inBounds(world.grid, nx, ny, z)) continue;
      if (!isTileWalkable(world.grid, nx, ny, z)) continue;
      const nIdx = coordsToIndex(world.grid, nx, ny, z);
      if ((getTileFlagsAt(world.grid, nIdx) & TileFlag.BARRIER_BLOCKS_FLUID) !== 0) continue;
      const nDepth = getTileLiquidAt(world.grid, nIdx);
      const nKind = getTileLiquidKindAt(world.grid, nIdx);
      if (nKind === LiquidKind.WATER && nDepth >= 1 && nDepth < 7) {
        setWorldLiquid(world, nx, ny, z, Math.min(7, nDepth + 2), LiquidKind.WATER);
        boostedTiles++;
      } else if (nDepth === 0 && (getTileFlagsAt(world.grid, nIdx) & TileFlag.OUTSIDE) !== 0) {
        // Phase 10 (#26): Spring snowmelt runoff surges into unsealed hillside/entrance tiles.
        setWorldLiquid(world, nx, ny, z, 3, LiquidKind.WATER);
        boostedTiles++;
      }
    }
  }
  return boostedTiles;
}

function stepCalendarRhythm(world: WorldState, events: SimEvent[]): void {
  if (world.festivalTicksRemaining > 0) {
    world.festivalTicksRemaining--;
  }
  if (world.tick <= 0) return;

  const cal = getCalendarDate(world.tick);

  if (world.tick % TICKS_PER_SEASON === 0) {
    // 1. 1-day Seasonal Festival
    world.festivalTicksRemaining = TICKS_PER_DAY;
    let hasGatheringHall = false;
    for (let rawZ = 1; rawZ < world.zones.nextId; rawZ++) {
      const zId = asZoneId(rawZ);
      if (!isZoneAlive(world.zones, zId)) continue;
      const role = getU8(world.zones.columns.role, zId);
      if (role === ZoneRole.TAVERN || role === ZoneRole.TEMPLE) {
        hasGatheringHall = true;
        break;
      }
    }
    const uc = world.units.columns;
    let participants = 0;
    for (let rawU = 1; rawU < world.units.nextId; rawU++) {
      const uId = asUnitId(rawU);
      if (getU8(uc.alive, uId) === 0 || getU8(uc.faction, uId) !== UnitFaction.CITIZEN) continue;
      uc.stress[uId] = Math.max(0, getU16(uc.stress, uId) - (hasGatheringHall ? 200 : 120));
      uc.socialNeed[uId] = 0;
      uc.worshipNeed[uId] = 0;
      recordThought(world, uId, ThoughtKind.SEASONAL_FESTIVAL, hasGatheringHall ? 18 : 12, 2400);
      participants++;
    }
    events.push({
      kind: "SeasonalFestival",
      tick: world.tick,
      season: cal.season,
      year: cal.year,
      participants,
    });

    // 2. Quarterly Treasury & Rent Audit
    let occupiedBedrooms = 0;
    let vacantBedrooms = 0;
    for (let rawZ = 1; rawZ < world.zones.nextId; rawZ++) {
      const zId = asZoneId(rawZ);
      if (!isZoneAlive(world.zones, zId)) continue;
      if (getU8(world.zones.columns.role, zId) !== ZoneRole.BEDROOM) continue;
      if (getU32(world.zones.columns.ownerUnitId, zId) !== NO_UNIT) {
        occupiedBedrooms++;
      } else {
        vacantBedrooms++;
      }
    }
    const vaultCoins = countVaultCoins(world);
    events.push({
      kind: "QuarterlyAudit",
      tick: world.tick,
      year: cal.year,
      season: cal.season,
      treasury: world.economy.fortressTreasury,
      rentCollected: world.economy.rentCollected,
      salesTaxCollected: world.economy.salesTaxCollected,
      vaultCoins,
      occupiedBedrooms,
      vacantBedrooms,
    });

    // 3. Autumn Trade-Contract Settlement
    if (cal.season === "Autumn") {
      let exportedItems = 0;
      let treasuryDelta = 0;
      const ic = world.items.columns;
      for (let rawI = 1; rawI < world.items.nextId; rawI++) {
        const itemId = asItemId(rawI);
        if (getU8(ic.alive, itemId) === 0) continue;
        if (getItemLocationKind(world.placement, itemId) !== LocationKind.ON_TILE) continue;
        if ((getU8(ic.stockFlags, itemId) & ItemStockFlag.FOR_EXPORT) === 0) continue;
        if (hasAnyItemReservation(world.reservations, itemId)) continue;
        const itemTile = asTileIndex(getItemLocationTarget(world.placement, itemId));
        if (isTileInZoneRole(world, itemTile, ZoneRole.MARKET)) continue;
        const count = getU32(ic.count, itemId);
        const unitPrice = getMarketItemBasePrice(world, itemId);
        treasuryDelta += unitPrice * count;
        exportedItems += count;
        consumeItem(world, itemId, count);
      }
      if (world.fortressRenown > 0) {
        treasuryDelta += Math.min(500, Math.floor(world.fortressRenown / 2));
      }
      world.economy.fortressTreasury += treasuryDelta;
      events.push({
        kind: "AutumnTradeSettlement",
        tick: world.tick,
        year: cal.year,
        exportedItems,
        treasuryDelta,
        treasury: world.economy.fortressTreasury,
      });
    }

    // 4. Spring Snowmelt Flow Spike
    if (cal.season === "Spring") {
      const boostedTiles = applySpringSnowmeltPulse(world);
      events.push({
        kind: "SpringSnowmelt",
        tick: world.tick,
        year: cal.year,
        boostedTiles,
      });
    }
  } else if (cal.season === "Spring" && cal.dayOfSeason <= 3 && world.tick % 200 === 0) {
    applySpringSnowmeltPulse(world);
  }
}

function stepWeather(world: WorldState, events: SimEvent[]): void {
  if (world.tick <= 0 || world.tick % TICKS_PER_DAY !== 0) return;
  const season = getCalendarDate(world.tick).season;
  const roll = nextInt(world.prng, 100);
  let nextWeather: WeatherKind = "CLEAR";
  if (season === "Spring") {
    nextWeather = roll < 45 ? "RAIN" : "CLEAR";
  } else if (season === "Summer") {
    nextWeather = roll < 20 ? "RAIN" : "CLEAR";
  } else if (season === "Autumn") {
    nextWeather = roll < 35 ? "RAIN" : "CLEAR";
  } else {
    nextWeather = roll < 55 ? "SNOW" : "CLEAR";
  }
  if (nextWeather !== world.weather) {
    world.weather = nextWeather;
    events.push({
      kind: "WeatherChanged",
      tick: world.tick,
      weather: nextWeather,
      season,
    });
  }
}

function stepSurfaceWildlife(world: WorldState): void {
  const uc = world.units.columns;
  const offsets: readonly (readonly [number, number])[] = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ];
  for (let rawId = 1; rawId < world.units.nextId; rawId++) {
    const uId = asUnitId(rawId);
    if (getU8(uc.alive, uId) === 0) continue;
    if (getU8(uc.faction, uId) !== UnitFaction.WILDLIFE) continue;
    if (getU8(uc.status, uId) !== UnitStatus.IDLE) continue;
    if ((world.tick + rawId * 13) % 60 !== 0) continue;
    const tileIdx = asTileIndex(getU32(uc.tileIndex, uId));
    const x = indexToX(world.grid, tileIdx);
    const y = indexToY(world.grid, tileIdx);
    const z = indexToZ(world.grid, tileIdx);
    const candidates: TileIndex[] = [];
    for (const [dx, dy] of offsets) {
      const nx = x + dx;
      const ny = y + dy;
      if (!inBounds(world.grid, nx, ny, z)) continue;
      if (!isTileWalkable(world.grid, nx, ny, z)) continue;
      const nIdx = coordsToIndex(world.grid, nx, ny, z);
      if (!isTileRevealedAt(world.grid, nIdx)) continue;
      if (getTileLiquidAt(world.grid, nIdx) > 1) continue;
      if (getBuildingAtTile(world.buildings, nIdx) !== NO_BUILDING) continue;
      candidates.push(nIdx);
    }
    if (candidates.length > 0) {
      const chosen = candidates[nextInt(world.prng, candidates.length)];
      if (chosen !== undefined) {
        uc.tileIndex[uId] = chosen;
      }
    }
  }
}

function makeHazardCallbacks(): HazardCallbacks {
  return {
    killUnit,
    spawnRubbleOnTile: (world, materialId, x, y, z) => {
      const matDef = getMaterialDef(world.raws, materialId);
      if (matDef.mineDropItemTypeId !== NO_ITEM_TYPE) {
        spawnOrMergeItemOnTile(world, matDef.mineDropItemTypeId, materialId, 1, x, y, z);
      }
    },
    ruptureWallToFloor: (world, x, y, z) => {
      const tileIdx = coordsToIndex(world.grid, x, y, z);
      setTileAquiferAt(world.grid, tileIdx, AquiferKind.NONE);
      world.activeAquiferTiles.delete(tileIdx);
      applyTileGeometryAndUpdateRegions(world, [
        {
          x,
          y,
          z,
          shape: TileShape.FLOOR,
          materialId: getTileMaterialAt(world.grid, tileIdx),
          naturalFlag: false,
        },
      ]);
    },
    destroyBarrierBuilding: (world, buildingId, events) => {
      const jobId = getReservingJob(world.reservations, ResourceKind.BUILDING, buildingId);
      if (jobId !== NO_JOB) {
        cancelJob(world, jobId, "INVALID_TARGET", events);
      }
      if (isBuildingAlive(world.buildings, buildingId)) {
        if (
          (getU8(world.buildings.columns.status, buildingId) as BuildingStatus) ===
          BuildingStatus.COMPLETE
        ) {
          handleAltarDestroyed(world, buildingId, events);
        }
        syncBarrierTileFlagsAndRegions(world, buildingId, events, true);
        removeLinksForBuilding(world.links, buildingId);
        cleanupMinecartRoutesForBuilding(world, buildingId, events, MINECART_ITEM_CALLBACKS);
        removeBuildingRecord(world.buildings, world.grid, buildingId);
      }
    },
  };
}

const MINECART_ITEM_CALLBACKS: MinecartItemCallbacks = {
  consumeItem,
  spawnOrMergeItemOnTile,
};

export function stepWorld(world: WorldState, commands: readonly SimCommand[]): SimEvent[] {
  const diag = world.tickDiagnostics;
  if (diag !== undefined) {
    diag.hellAiTicks = 0;
    diag.hellFluidTicks = 0;
    diag.hellTempTicks = 0;
    diag.hazardChunksTicked = 0;
    diag.gasTilesUpdated = 0;
    diag.acousticPulsesEmitted = 0;
    diag.roofStressChecks = 0;
    diag.seepingBarriersTicked = 0;
    diag.thermalConductionUpdates = 0;
  } else {
    world.tickDiagnostics = {
      hellAiTicks: 0,
      hellFluidTicks: 0,
      hellTempTicks: 0,
      hazardChunksTicked: 0,
      gasTilesUpdated: 0,
      acousticPulsesEmitted: 0,
      roofStressChecks: 0,
      seepingBarriersTicked: 0,
      thermalConductionUpdates: 0,
    };
  }
  const events: SimEvent[] = [];
  for (const cmd of commands) {
    applyCommand(world, cmd, events);
  }
  const fluidCallbacks = makeFluidCallbacks();
  const hazardCallbacks = makeHazardCallbacks();
  stepMechanicalLinks(world, events);
  stepPressurePlatesAndTraps(world, events);
  stepVerticalLogistics(world);
  stepMinecartRoutes(world, events, MINECART_ITEM_CALLBACKS);
  stepAquifers(world);
  stepFluids(world, events, fluidCallbacks);
  stepTemperatures(world, events, fluidCallbacks);
  stepHazards(world, events, hazardCallbacks);
  stepFarmCropGrowth(world);
  if (world.tick % 5 === 0 || commands.length > 0) {
    evaluateBuildingPlans(world, events);
  }
  if (world.tick % WORK_ORDER_EVAL_INTERVAL === 0) {
    evaluateWorkOrders(world);
  }
  checkEconomyAutoActivation(world, events);
  stepWeeklyEconomyClearing(world, events);
  stepCalendarRhythm(world, events);
  stepWeather(world, events);
  stepNeeds(world);
  stepThoughtsAndStress(world);
  stepOrganicStrangeMoods(world, (uId) => {
    const aj = asJobId(getU32(world.units.columns.activeJobId, uId));
    if (aj !== NO_JOB) {
      cancelJob(world, aj, "INVALID_TARGET", events);
    }
  });
  stepGuildhallAuras(world);
  stepPastureLivestock(world);
  stepSurfaceWildlife(world);
  stepHospitalRecovery(world, events);
  if (world.tick % 20 === 0 || world.tactical.lastInfluenceTick < 0) {
    recomputeSparseInfluenceMaps(world);
  }
  const tacCb = makeTacticalCallbacks();
  stepSquadBrains(world, events);
  stepTacticalRelations(world, events, tacCb);
  stepSiegeControllers(world, events, tacCb);
  assignJobs(world);
  stepActiveUnits(world, events);
  stepTrade(
    world,
    (itemCode, matId, tileIdx, count) => {
      const itType = requireItemTypeId(world.raws, itemCode);
      return spawnOrMergeItemOnTile(
        world,
        itType,
        matId,
        count,
        indexToX(world.grid, tileIdx),
        indexToY(world.grid, tileIdx),
        indexToZ(world.grid, tileIdx),
      );
    },
    (itemId) => {
      const cnt = getU32(world.items.columns.count, itemId);
      consumeItem(world, itemId, cnt);
    },
    (uId) => exileUnit(world, uId, events, false),
    events,
  );
  stepReligion(world, events);
  stepJustice(world, events);
  stepTacticalBreaches(world, events, (w, jId) =>
    cancelJob(w, jId, "DESIGNATION_CANCELLED", events),
  );
  recordStepAnnouncements(world, commands, events);
  world.tick++;
  return events;
}

export function pushWorldAnnouncement(
  world: WorldState,
  entry: Omit<WorldAnnouncementEntry, "id" | "tick">,
): void {
  world.announcements.push({
    ...entry,
    id: world.nextAnnouncementId++,
    tick: world.tick,
  });
  if (world.announcements.length > MAX_WORLD_ANNOUNCEMENTS) {
    world.announcements.splice(0, world.announcements.length - MAX_WORLD_ANNOUNCEMENTS);
  }
}

function recordStepAnnouncements(
  world: WorldState,
  commands: readonly SimCommand[],
  events: readonly SimEvent[],
): void {
  for (const cmd of commands) {
    if (cmd.kind === "DesignateBox") {
      pushWorldAnnouncement(world, {
        severity: "INFO",
        category: "DESIGNATE",
        text: `Designated area at (${cmd.x0},${cmd.y0},${cmd.z0})`,
        x: cmd.x0,
        y: cmd.y0,
        z: cmd.z0,
      });
    }
  }
  for (const ev of events) {
    switch (ev.kind) {
      case "TileMined":
        pushWorldAnnouncement(world, {
          severity: "INFO",
          category: "MINING",
          text: `Mined tile at (${ev.x},${ev.y},${ev.z})`,
          x: ev.x,
          y: ev.y,
          z: ev.z,
        });
        break;
      case "JobCancelled":
        pushWorldAnnouncement(world, {
          severity: "WARN",
          category: "JOB",
          text: `Job #${ev.jobId} cancelled (${ev.reason})`,
          x: indexToX(world.grid, ev.targetTile),
          y: indexToY(world.grid, ev.targetTile),
          z: indexToZ(world.grid, ev.targetTile),
          entityId: ev.unitId,
        });
        break;
      case "BuildingCompleted":
        pushWorldAnnouncement(world, {
          severity: "INFO",
          category: "BUILD",
          text: `Building #${ev.buildingId} completed`,
          entityId: ev.buildingId,
        });
        break;
      case "CombatStrike":
        pushWorldAnnouncement(world, {
          severity: "WARN",
          category: "COMBAT",
          text: `Unit #${ev.attackerId} struck Unit #${ev.defenderId} (${ev.damage} dmg)`,
          entityId: ev.defenderId,
        });
        break;
      case "UnitDied":
        pushWorldAnnouncement(world, {
          severity: "ALERT",
          category: "DEATH",
          text: `Unit #${ev.unitId} has died`,
          entityId: ev.unitId,
        });
        break;
      case "CavernBreached":
        pushWorldAnnouncement(world, {
          severity: ev.hostilesSpotted > 0 ? "ALERT" : "WARN",
          category: "CAVERN",
          text: `Cavern breached (${ev.exposedTiles} tiles, ${ev.hostilesSpotted} hostiles)`,
          x: indexToX(world.grid, ev.tile),
          y: indexToY(world.grid, ev.tile),
          z: indexToZ(world.grid, ev.tile),
        });
        break;
      case "RoofStressWarning":
        pushWorldAnnouncement(world, {
          severity: "WARN",
          category: "HAZARD",
          text: `Roof stress warning at (${ev.x},${ev.y},${ev.z})`,
          x: ev.x,
          y: ev.y,
          z: ev.z,
        });
        break;
      case "RoofCollapsed":
        pushWorldAnnouncement(world, {
          severity: "ALERT",
          category: "HAZARD",
          text: `Roof collapsed at (${ev.x},${ev.y},${ev.z})`,
          x: ev.x,
          y: ev.y,
          z: ev.z,
        });
        break;
      case "AcousticAlert":
        pushWorldAnnouncement(world, {
          severity: "WARN",
          category: "HAZARD",
          text: `Acoustic disturbance at (${ev.x},${ev.y},${ev.z}) woke ${ev.wokenUnitIds.length} threats`,
          x: ev.x,
          y: ev.y,
          z: ev.z,
        });
        break;
      case "BarrierSeeping":
        pushWorldAnnouncement(world, {
          severity: "WARN",
          category: "HAZARD",
          text: `Barrier seeping at (${ev.x},${ev.y},${ev.z})`,
          x: ev.x,
          y: ev.y,
          z: ev.z,
        });
        break;
      case "BarrierRuptured":
        pushWorldAnnouncement(world, {
          severity: "ALERT",
          category: "HAZARD",
          text: `Barrier ruptured at (${ev.x},${ev.y},${ev.z})`,
          x: ev.x,
          y: ev.y,
          z: ev.z,
        });
        break;
      case "GasExplosion":
        pushWorldAnnouncement(world, {
          severity: "ALERT",
          category: "HAZARD",
          text: `Gas explosion at (${ev.x},${ev.y},${ev.z})`,
          x: ev.x,
          y: ev.y,
          z: ev.z,
        });
        break;
      default:
        break;
    }
  }
}

/**
 * Post-tick invariant auditor verifying:
 *  - Voxel consistency (SOLID_WALL/BARRIER_BLOCKS_FLUID: 0 liquid + BLOCKS_SIGHT; liquidDepth/liquidKind pairing; region === isTileWalkable; HAS_RAMP_BELOW)
 *  - PlacementTable bijection & loose-item region index accuracy
 *  - ReservationTable reciprocity & zero dead/idle unit reservations
 *  - Fungible stack bounds (1 <= count <= maxStack)
 *  - StockpileStore, ZoneStore, BuildingStore, LinkTable, SquadStore, and hospital bed reciprocity
 */
export function auditWorldInvariants(world: WorldState): void {
  const { grid, regions, placement, reservations, items, units, jobs, raws } = world;

  // 1. Voxel & region consistency.
  for (let z = 0; z < grid.depth; z++) {
    for (let y = 0; y < grid.height; y++) {
      for (let x = 0; x < grid.width; x++) {
        const idx = coordsToIndex(grid, x, y, z);
        const shape = getTileShape(grid, x, y, z);
        const mat = getTileMaterial(grid, x, y, z);
        const flags = getTileFlagsAt(grid, idx);
        const liquid = getTileLiquidAt(grid, idx);
        const liquidKind = getTileLiquidKindAt(grid, idx);
        const rid = getTileRegion(regions, idx);

        if ((liquid === 0) !== (liquidKind === LiquidKind.NONE)) {
          throw new Error(
            `Invariant failed: liquidDepth/liquidKind mismatch at (${x},${y},${z}): depth=${liquid} kind=${liquidKind}`,
          );
        }

        const expectBlocksSight =
          shape === TileShape.SOLID_WALL || (flags & TileFlag.BARRIER_BLOCKS_FLUID) !== 0;
        if (expectBlocksSight) {
          if ((flags & TileFlag.BLOCKS_SIGHT) === 0) {
            throw new Error(
              `Invariant failed: wall/fluid-barrier at (${x},${y},${z}) lacks BLOCKS_SIGHT`,
            );
          }
          if (liquid !== 0 || liquidKind !== LiquidKind.NONE) {
            throw new Error(
              `Invariant failed: wall/fluid-barrier at (${x},${y},${z}) has liquid=${liquid}`,
            );
          }
        } else if ((flags & TileFlag.BLOCKS_SIGHT) !== 0) {
          throw new Error(
            `Invariant failed: transparent tile at (${x},${y},${z}) has BLOCKS_SIGHT`,
          );
        }

        if (shape === TileShape.OPEN_SPACE && mat !== MAT_AIR) {
          throw new Error(`Invariant failed: OPEN_SPACE at (${x},${y},${z}) has material=${mat}`);
        }

        const walkable = isTileWalkableAt(grid, idx);
        if (walkable && rid === NO_REGION) {
          throw new Error(`Invariant failed: walkable tile at (${x},${y},${z}) has regionId=0`);
        }
        if (!walkable && rid !== NO_REGION) {
          throw new Error(
            `Invariant failed: non-walkable tile at (${x},${y},${z}) has regionId=${rid}`,
          );
        }

        const expectedRampBelow = z > 0 && getTileShape(grid, x, y, z - 1) === TileShape.RAMP_UP;
        const hasRampBelow = (flags & TileFlag.HAS_RAMP_BELOW) !== 0;
        if (hasRampBelow !== expectedRampBelow) {
          throw new Error(
            `Invariant failed: HAS_RAMP_BELOW mismatch at (${x},${y},${z}): flag=${hasRampBelow} expected=${expectedRampBelow}`,
          );
        }
      }
    }
  }

  // Verify regionSizes matches regionIdByTile counts.
  const countedSizes = new Map<RegionId, number>();
  for (let i = 0; i < grid.tileCount; i++) {
    const rid = getTileRegion(regions, asTileIndex(i));
    if (rid !== NO_REGION) {
      countedSizes.set(rid, (countedSizes.get(rid) ?? 0) + 1);
    }
  }
  if (countedSizes.size !== regions.regionSizes.size) {
    throw new Error("Invariant failed: regionSizes key count mismatch");
  }
  for (const [rid, size] of countedSizes) {
    if (regions.regionSizes.get(rid) !== size) {
      throw new Error(`Invariant failed: regionSizes[${rid}] mismatch`);
    }
  }

  // 2. PlacementTable bijection & stack count bounds.
  const expectedFreeItems = new Set<string>();
  let totalForwardItems = 0;

  for (const [tileIdx, list] of placement.itemsOnTile) {
    if (
      !inBounds(grid, indexToX(grid, tileIdx), indexToY(grid, tileIdx), indexToZ(grid, tileIdx))
    ) {
      throw new Error(`Invariant failed: itemsOnTile has out-of-bounds tile ${tileIdx}`);
    }
    if (!isTileWalkableAt(grid, tileIdx)) {
      throw new Error(
        `Invariant failed: items resting on non-supporting tile ${tileIdx} (shape=${getTileShapeAt(grid, tileIdx)})`,
      );
    }
    for (const itemId of list) {
      totalForwardItems++;
      if (getItemLocationKind(placement, itemId) !== LocationKind.ON_TILE) {
        throw new Error(`Invariant failed: item ${itemId} in itemsOnTile has wrong locationKind`);
      }
      if (getI32(placement.locationTarget, itemId) !== tileIdx) {
        throw new Error(
          `Invariant failed: item ${itemId} in itemsOnTile has mismatched locationTarget`,
        );
      }
    }
  }
  for (const [containerId, list] of placement.itemsInContainer) {
    for (const itemId of list) {
      totalForwardItems++;
      if (
        getItemLocationKind(placement, itemId) !== LocationKind.IN_CONTAINER ||
        getI32(placement.locationTarget, itemId) !== containerId
      ) {
        throw new Error(`Invariant failed: container placement mismatch for item ${itemId}`);
      }
    }
  }
  for (const [unitId, list] of placement.itemsHeldByUnit) {
    for (const itemId of list) {
      totalForwardItems++;
      if (
        getItemLocationKind(placement, itemId) !== LocationKind.HELD_BY_UNIT ||
        getI32(placement.locationTarget, itemId) !== unitId
      ) {
        throw new Error(`Invariant failed: held placement mismatch for item ${itemId}`);
      }
    }
  }
  for (const [unitId, list] of placement.itemsEquippedByUnit) {
    for (const itemId of list) {
      totalForwardItems++;
      if (
        getItemLocationKind(placement, itemId) !== LocationKind.EQUIPPED_BY_UNIT ||
        getI32(placement.locationTarget, itemId) !== unitId
      ) {
        throw new Error(`Invariant failed: equipped placement mismatch for item ${itemId}`);
      }
    }
  }

  let totalPlacedAlive = 0;
  for (let rawId = 1; rawId < items.nextId; rawId++) {
    const itemId = asItemId(rawId);
    const alive = getU8(items.columns.alive, itemId);
    const kind = getItemLocationKind(placement, itemId);
    if (alive === 0) {
      if (kind !== LocationKind.NONE) {
        throw new Error(`Invariant failed: dead item ${itemId} still placed (kind=${kind})`);
      }
      continue;
    }
    const count = getU32(items.columns.count, itemId);
    const typeId = asItemTypeId(getU16(items.columns.itemTypeId, itemId));
    const typeDef = getItemTypeDef(raws, typeId);
    if (count <= 0 || count > typeDef.maxStack) {
      throw new Error(`Invariant failed: item ${itemId} has invalid stack count ${count}`);
    }
    if (kind === LocationKind.NONE) {
      throw new Error(`Invariant failed: alive item ${itemId} has LocationKind.NONE`);
    }
    totalPlacedAlive++;

    if (kind === LocationKind.ON_TILE) {
      const tileIdx = asTileIndex(getI32(placement.locationTarget, itemId));
      const rid = getTileRegion(regions, tileIdx);
      const fullyReserved = isItemFullyReserved(reservations, itemId, count);
      if (!fullyReserved && rid !== NO_REGION) {
        expectedFreeItems.add(`${typeId}:${rid}:${itemId}`);
      }
    }
  }
  if (totalForwardItems !== totalPlacedAlive) {
    throw new Error(
      `Invariant failed: PlacementTable bijection broken (forward=${totalForwardItems}, alive=${totalPlacedAlive})`,
    );
  }

  const actualFreeItems = new Set<string>();
  for (const [typeId, byRegion] of placement.freeItemsByTypeAndRegion) {
    for (const [rid, bucket] of byRegion) {
      for (const itemId of bucket) {
        actualFreeItems.add(`${typeId}:${rid}:${itemId}`);
      }
    }
  }
  if (actualFreeItems.size !== expectedFreeItems.size) {
    throw new Error(
      `Invariant failed: freeItemsByTypeAndRegion size mismatch (actual=${actualFreeItems.size}, expected=${expectedFreeItems.size})`,
    );
  }
  for (const key of expectedFreeItems) {
    if (!actualFreeItems.has(key)) {
      throw new Error(`Invariant failed: freeItemsByTypeAndRegion missing ${key}`);
    }
  }

  // 3. ReservationTable reciprocity & unit/job validity.
  for (const [key, jobId] of reservations.jobByResource) {
    const set = reservations.resourcesByJob.get(jobId);
    if (set === undefined || !set.has(key)) {
      throw new Error(`Invariant failed: reservation ${key} -> job ${jobId} lacks reverse link`);
    }
    const ref = parseResourceKey(key);
    if (
      ref.kind === ResourceKind.ITEM &&
      getItemReservedCount(reservations, asItemId(ref.id)) > 0
    ) {
      throw new Error(
        `Invariant failed: item ${ref.id} has both exclusive and partial reservations`,
      );
    }
    if (
      jobId <= NO_JOB ||
      jobId >= jobs.nextId ||
      getU8(jobs.columns.status, jobId) !== JobStatus.ACTIVE
    ) {
      throw new Error(`Invariant failed: reservation ${key} owned by non-active job ${jobId}`);
    }
  }
  for (const [jobId, set] of reservations.resourcesByJob) {
    if (getU8(jobs.columns.status, jobId) !== JobStatus.ACTIVE) {
      throw new Error(`Invariant failed: non-active job ${jobId} holds reservations`);
    }
    const unitId = asUnitId(getU32(jobs.columns.unitId, jobId));
    if (
      unitId === NO_UNIT ||
      getU8(units.columns.alive, unitId) === 0 ||
      getU8(units.columns.status, unitId) !== UnitStatus.WORKING ||
      asJobId(getU32(units.columns.activeJobId, unitId)) !== jobId
    ) {
      throw new Error(
        `Invariant failed: job ${jobId} reservations belong to dead/idle/mismatched unit ${unitId}`,
      );
    }
    for (const key of set) {
      if (reservations.jobByResource.get(key) !== jobId) {
        throw new Error(`Invariant failed: reverse reservation job ${jobId} -> ${key} mismatch`);
      }
    }
  }

  // 3b. Partial item-stack reservation reciprocity & count bounds.
  if (reservations.itemReservedCount.size !== reservations.partialItemJobs.size) {
    throw new Error(
      `Invariant failed: partial reservation count map size mismatch (${reservations.itemReservedCount.size} vs ${reservations.partialItemJobs.size})`,
    );
  }
  for (const [itemId, jobMap] of reservations.partialItemJobs) {
    if (jobMap.size === 0) {
      throw new Error(`Invariant failed: empty partialItemJobs map for item ${itemId}`);
    }
    if (itemId <= NO_ITEM || itemId >= items.nextId || getU8(items.columns.alive, itemId) === 0) {
      throw new Error(`Invariant failed: partial reservation on dead/invalid item ${itemId}`);
    }
    if (getItemLocationKind(placement, itemId) !== LocationKind.ON_TILE) {
      throw new Error(`Invariant failed: partial reservation on non-ON_TILE item ${itemId}`);
    }
    let sum = 0;
    for (const [jobId, qty] of jobMap) {
      if (!Number.isInteger(qty) || qty <= 0) {
        throw new Error(`Invariant failed: invalid partial qty ${qty} for item ${itemId}`);
      }
      if (
        jobId <= NO_JOB ||
        jobId >= jobs.nextId ||
        getU8(jobs.columns.status, jobId) !== JobStatus.ACTIVE
      ) {
        throw new Error(
          `Invariant failed: partial reservation on item ${itemId} owned by non-active job ${jobId}`,
        );
      }
      const unitId = asUnitId(getU32(jobs.columns.unitId, jobId));
      if (
        unitId === NO_UNIT ||
        getU8(units.columns.alive, unitId) === 0 ||
        getU8(units.columns.status, unitId) !== UnitStatus.WORKING ||
        asJobId(getU32(units.columns.activeJobId, unitId)) !== jobId
      ) {
        throw new Error(
          `Invariant failed: partial reservation job ${jobId} belongs to dead/idle/mismatched unit ${unitId}`,
        );
      }
      if (reservations.partialItemsByJob.get(jobId)?.get(itemId) !== qty) {
        throw new Error(
          `Invariant failed: partial reservation forward/reverse mismatch item ${itemId} job ${jobId}`,
        );
      }
      sum += qty;
    }
    const cached = reservations.itemReservedCount.get(itemId);
    if (cached !== sum) {
      throw new Error(
        `Invariant failed: itemReservedCount mismatch for item ${itemId} (cached=${cached}, sum=${sum})`,
      );
    }
    const stackCount = getU32(items.columns.count, itemId);
    if (sum > stackCount) {
      throw new Error(
        `Invariant failed: partial reserved sum ${sum} exceeds stack count ${stackCount} for item ${itemId}`,
      );
    }
  }
  for (const [jobId, itemMap] of reservations.partialItemsByJob) {
    if (itemMap.size === 0) {
      throw new Error(`Invariant failed: empty partialItemsByJob map for job ${jobId}`);
    }
    if (getU8(jobs.columns.status, jobId) !== JobStatus.ACTIVE) {
      throw new Error(`Invariant failed: non-active job ${jobId} holds partial reservations`);
    }
    for (const [itemId, qty] of itemMap) {
      if (reservations.partialItemJobs.get(itemId)?.get(jobId) !== qty) {
        throw new Error(
          `Invariant failed: partial reverse mismatch job ${jobId} -> item ${itemId}`,
        );
      }
    }
  }

  // Zero dead/idle units hold activeJobId or held items.
  for (let rawUnitId = 1; rawUnitId < units.nextId; rawUnitId++) {
    const unitId = asUnitId(rawUnitId);
    const alive = getU8(units.columns.alive, unitId);
    const status = getU8(units.columns.status, unitId);
    const activeJob = asJobId(getU32(units.columns.activeJobId, unitId));
    if ((alive === 0 || status === UnitStatus.IDLE) && activeJob !== NO_JOB) {
      throw new Error(
        `Invariant failed: dead/idle unit ${unitId} still points to job ${activeJob}`,
      );
    }
    if (alive === 0) {
      if ((placement.itemsHeldByUnit.get(unitId)?.length ?? 0) > 0) {
        throw new Error(`Invariant failed: dead unit ${unitId} still holds items`);
      }
      if ((placement.itemsEquippedByUnit.get(unitId)?.length ?? 0) > 0) {
        throw new Error(`Invariant failed: dead unit ${unitId} still equips items`);
      }
    } else {
      const unitTile = asTileIndex(getU32(units.columns.tileIndex, unitId));
      if (!isTileWalkableAt(grid, unitTile)) {
        throw new Error(
          `Invariant failed: alive unit ${unitId} stands on non-walkable tile ${unitTile}`,
        );
      }
    }
  }

  // 4. StockpileStore reciprocity.
  for (const [tileIdx, spId] of world.stockpiles.stockpileByTile) {
    if (!isStockpileAlive(world.stockpiles, spId)) {
      throw new Error(`Invariant failed: tile ${tileIdx} points to dead stockpile ${spId}`);
    }
    if (!world.stockpiles.tilesByStockpile.get(spId)?.has(tileIdx)) {
      throw new Error(`Invariant failed: stockpile ${spId} missing reverse tile ${tileIdx}`);
    }
  }
  for (const [spId, tiles] of world.stockpiles.tilesByStockpile) {
    if (!isStockpileAlive(world.stockpiles, spId)) {
      throw new Error(`Invariant failed: dead stockpile ${spId} still in tilesByStockpile`);
    }
    for (const tileIdx of tiles) {
      if (world.stockpiles.stockpileByTile.get(tileIdx) !== spId) {
        throw new Error(`Invariant failed: tile ${tileIdx} reverse stockpile mismatch`);
      }
    }
  }

  // 5. ZoneStore reciprocity.
  for (const [tileIdx, zSet] of world.zones.zonesByTile) {
    for (const zId of zSet) {
      if (!isZoneAlive(world.zones, zId)) {
        throw new Error(`Invariant failed: tile ${tileIdx} points to dead zone ${zId}`);
      }
      if (!world.zones.tilesByZone.get(zId)?.has(tileIdx)) {
        throw new Error(`Invariant failed: zone ${zId} missing reverse tile ${tileIdx}`);
      }
    }
  }
  for (const [zId, tiles] of world.zones.tilesByZone) {
    if (!isZoneAlive(world.zones, zId)) {
      throw new Error(`Invariant failed: dead zone ${zId} still in tilesByZone`);
    }
    for (const tileIdx of tiles) {
      if (!world.zones.zonesByTile.get(tileIdx)?.has(zId)) {
        throw new Error(`Invariant failed: tile ${tileIdx} missing reverse zone ${zId}`);
      }
    }
  }

  // 6. BuildingStore footprint reciprocity.
  let expectedBuildingTiles = 0;
  for (let rawId = 1; rawId < world.buildings.nextId; rawId++) {
    const bId = asBuildingId(rawId);
    if (getU8(world.buildings.columns.alive, bId) === 0) continue;
    const ox = getU16(world.buildings.columns.originX, bId);
    const oy = getU16(world.buildings.columns.originY, bId);
    const oz = getU16(world.buildings.columns.originZ, bId);
    const w = getU8(world.buildings.columns.width, bId);
    const h = getU8(world.buildings.columns.height, bId);
    for (let dy = 0; dy < h; dy++) {
      for (let dx = 0; dx < w; dx++) {
        if (!inBounds(grid, ox + dx, oy + dy, oz)) {
          throw new Error(`Invariant failed: building ${bId} footprint out of bounds`);
        }
        const idx = coordsToIndex(grid, ox + dx, oy + dy, oz);
        if (getBuildingAtTile(world.buildings, idx) !== bId) {
          throw new Error(`Invariant failed: building ${bId} tile ${idx} mismatch`);
        }
        if (getTileShapeAt(grid, idx) === TileShape.SOLID_WALL) {
          throw new Error(
            `Invariant failed: alive building ${bId} occupies SOLID_WALL tile (${ox + dx},${oy + dy},${oz})`,
          );
        }
        expectedBuildingTiles++;
      }
    }
  }
  if (expectedBuildingTiles !== world.buildings.buildingByTile.size) {
    throw new Error(
      `Invariant failed: buildingByTile count mismatch (actual=${world.buildings.buildingByTile.size}, expected=${expectedBuildingTiles})`,
    );
  }

  // 7. LinkTable reciprocity.
  for (const [trigId, targets] of world.links.linksByTrigger) {
    if (!isBuildingAlive(world.buildings, trigId)) {
      throw new Error(`Invariant failed: LinkTable trigger ${trigId} is not alive`);
    }
    for (const targetId of targets) {
      if (!isBuildingAlive(world.buildings, targetId)) {
        throw new Error(`Invariant failed: LinkTable target ${targetId} is not alive`);
      }
      if (!world.links.triggersByTarget.get(targetId)?.includes(trigId)) {
        throw new Error(
          `Invariant failed: LinkTable missing reverse link ${targetId} <- ${trigId}`,
        );
      }
    }
  }
  for (const [targetId, triggers] of world.links.triggersByTarget) {
    if (!isBuildingAlive(world.buildings, targetId)) {
      throw new Error(`Invariant failed: LinkTable reverse target ${targetId} is not alive`);
    }
    for (const trigId of triggers) {
      if (!world.links.linksByTrigger.get(trigId)?.includes(targetId)) {
        throw new Error(
          `Invariant failed: LinkTable missing forward link ${trigId} -> ${targetId}`,
        );
      }
    }
  }

  // 8. SquadStore <-> unit.squadId reciprocity.
  for (let rawUnitId = 1; rawUnitId < units.nextId; rawUnitId++) {
    const uId = asUnitId(rawUnitId);
    const alive = getU8(units.columns.alive, uId);
    const sqId = getU16(units.columns.squadId, uId) as SquadId;
    if (alive === 0) {
      if (sqId !== NO_SQUAD) {
        throw new Error(`Invariant failed: dead unit ${uId} still in squad ${sqId}`);
      }
      continue;
    }
    if (sqId !== NO_SQUAD) {
      const sq = world.squads.entries.get(sqId);
      if (sq === undefined || !sq.alive || !sq.memberIds.includes(uId)) {
        throw new Error(`Invariant failed: unit ${uId} squadId ${sqId} missing reverse entry`);
      }
    }
  }
  for (const sq of world.squads.entries.values()) {
    if (!sq.alive) continue;
    for (const memberId of sq.memberIds) {
      if (
        memberId <= NO_UNIT ||
        memberId >= units.nextId ||
        getU8(units.columns.alive, memberId) === 0 ||
        (getU16(units.columns.squadId, memberId) as SquadId) !== sq.id
      ) {
        throw new Error(`Invariant failed: squad ${sq.id} member ${memberId} reciprocity broken`);
      }
    }
    if (sq.leaderUnitId !== NO_UNIT && !sq.memberIds.includes(sq.leaderUnitId)) {
      sq.leaderUnitId = NO_UNIT;
    }
    for (const slotUnitId of [...sq.slotAssignments.keys()]) {
      if (!sq.memberIds.includes(slotUnitId)) sq.slotAssignments.delete(slotUnitId);
    }
    for (const roleUnitId of [...sq.roleAssignments.keys()]) {
      if (!sq.memberIds.includes(roleUnitId)) sq.roleAssignments.delete(roleUnitId);
    }
  }

  // 9. Hospital bed <-> unit.hospitalBedId reciprocity.
  for (let rawUnitId = 1; rawUnitId < units.nextId; rawUnitId++) {
    const uId = asUnitId(rawUnitId);
    const bedId = asBuildingId(getU32(units.columns.hospitalBedId, uId));
    if (getU8(units.columns.alive, uId) === 0) {
      if (bedId !== NO_BUILDING) {
        throw new Error(`Invariant failed: dead unit ${uId} still assigned hospitalBed ${bedId}`);
      }
      continue;
    }
    if (bedId !== NO_BUILDING) {
      if (
        !isBuildingAlive(world.buildings, bedId) ||
        getU32(world.buildings.columns.ownerUnitId, bedId) !== uId
      ) {
        throw new Error(`Invariant failed: unit ${uId} hospitalBed ${bedId} owner mismatch`);
      }
    }
  }

  // 10. Economy bounds & bedroom ownership invariants.
  if (world.economy.fortressTreasury < 0) {
    throw new Error(
      `Invariant failed: negative fortressTreasury=${world.economy.fortressTreasury}`,
    );
  }
  for (let rawUnitId = 1; rawUnitId < units.nextId; rawUnitId++) {
    const uId = asUnitId(rawUnitId);
    if (getU8(units.columns.alive, uId) === 0) continue;
    const wallet = getI32(units.columns.wallet, uId);
    if (wallet < 0) {
      throw new Error(`Invariant failed: alive unit ${uId} has negative wallet=${wallet}`);
    }
  }
  const bedroomsByOwner = new Map<UnitId, ZoneId>();
  for (let rawZ = 1; rawZ < world.zones.nextId; rawZ++) {
    const zId = asZoneId(rawZ);
    if (getU8(world.zones.columns.alive, zId) === 0) continue;
    const rent = getI32(world.zones.columns.rent, zId);
    if (rent < 0) {
      throw new Error(`Invariant failed: zone ${zId} has negative rent=${rent}`);
    }
    const owner = asUnitId(getU32(world.zones.columns.ownerUnitId, zId));
    if (owner !== NO_UNIT) {
      if (
        owner <= NO_UNIT ||
        owner >= units.nextId ||
        getU8(units.columns.alive, owner) === 0 ||
        getU8(units.columns.faction, owner) !== UnitFaction.CITIZEN
      ) {
        throw new Error(`Invariant failed: zone ${zId} ownerUnitId=${owner} is not alive citizen`);
      }
      if (getU8(world.zones.columns.role, zId) === ZoneRole.BEDROOM) {
        const prev = bedroomsByOwner.get(owner);
        if (prev !== undefined) {
          throw new Error(
            `Invariant failed: citizen ${owner} owns multiple bedrooms (${prev} and ${zId})`,
          );
        }
        bedroomsByOwner.set(owner, zId);
      }
    }
  }

  // 11. Zero coin hauling & zero restricted-item shopping invariants.
  if (world.economy.coinHaulJobsCount !== 0) {
    throw new Error(`Invariant failed: coinHaulJobsCount=${world.economy.coinHaulJobsCount} !== 0`);
  }
  for (let rawJob = 1; rawJob < jobs.nextId; rawJob++) {
    const jId = asJobId(rawJob);
    if (getU8(jobs.columns.status, jId) !== JobStatus.ACTIVE) continue;
    const kind = getU8(jobs.columns.kind, jId) as JobKind;
    const itemId = asItemId(getU32(jobs.columns.itemId, jId));
    if (itemId === NO_ITEM || itemId >= items.nextId) continue;
    if (kind === JobKind.HAUL) {
      if (asItemTypeId(getU16(items.columns.itemTypeId, itemId)) === world.coinItemTypeId) {
        throw new Error(`Invariant failed: active HAUL job ${jId} targets COIN item ${itemId}`);
      }
    } else if (kind === JobKind.SHOP_LUXURY) {
      const flags = getU8(items.columns.stockFlags, itemId);
      if ((flags & RESTRICTED_SHOP_MASK) !== 0) {
        throw new Error(
          `Invariant failed: active SHOP_LUXURY job ${jId} targets restricted item ${itemId} (flags=${flags})`,
        );
      }
    }
  }

  // 12. Artifact registry & strange mood invariants.
  for (const art of world.moods.artifacts) {
    if (art.itemId <= NO_ITEM || art.itemId >= items.nextId) {
      throw new Error(`Invariant failed: artifact ${art.id} itemId ${art.itemId} out of bounds`);
    }
    if (getU8(items.columns.alive, art.itemId) === 0) {
      throw new Error(`Invariant failed: artifact ${art.id} item ${art.itemId} is not alive`);
    }
    if (getU16(items.columns.artifactId, art.itemId) !== art.id) {
      throw new Error(
        `Invariant failed: artifact ${art.id} item ${art.itemId} artifactId mismatch`,
      );
    }
    if (getU8(items.columns.quality, art.itemId) !== ItemQuality.ARTIFACT) {
      throw new Error(
        `Invariant failed: artifact ${art.id} item ${art.itemId} does not have ARTIFACT quality`,
      );
    }
  }
  for (let rawUnitId = 1; rawUnitId < units.nextId; rawUnitId++) {
    const uId = asUnitId(rawUnitId);
    if (getU8(units.columns.alive, uId) === 0) {
      if ((getU8(units.columns.moodState, uId) as MoodState) !== MoodState.NONE) {
        throw new Error(`Invariant failed: dead unit ${uId} still has active moodState`);
      }
      if (world.moods.requestsByUnit.has(uId)) {
        throw new Error(`Invariant failed: dead unit ${uId} still in moods.requestsByUnit`);
      }
    }
  }

  // 13. RelationTable auto-cleanup on death/exile & bidirectional index reciprocity.
  for (const rel of [...world.relations.entries.values()]) {
    const actorAlive =
      rel.actorUnitId > NO_UNIT &&
      rel.actorUnitId < units.nextId &&
      getU8(units.columns.alive, rel.actorUnitId) === 1;
    const targetAlive =
      rel.target.kind !== "UNIT" ||
      (rel.target.unitId > NO_UNIT &&
        rel.target.unitId < units.nextId &&
        getU8(units.columns.alive, rel.target.unitId) === 1);
    if (!rel.alive || !actorAlive || !targetAlive) {
      removeRelation(world.relations, rel.id);
      continue;
    }
    if (rel.alertSquadId !== NO_SQUAD && !isSquadAlive(world.squads, rel.alertSquadId)) {
      cleanupRelationsForSquad(world.relations, rel.alertSquadId);
    }
  }
  for (const [rid, rel] of world.relations.entries) {
    if (!rel.alive) {
      throw new Error(`Invariant failed: dead relation ${rid} still in RelationTable.entries`);
    }
    if (!world.relations.byActor.get(rel.actorUnitId)?.includes(rid)) {
      throw new Error(`Invariant failed: RelationTable missing byActor entry for relation ${rid}`);
    }
    if (
      rel.target.kind === "UNIT" &&
      !world.relations.byTargetUnit.get(rel.target.unitId)?.includes(rid)
    ) {
      throw new Error(
        `Invariant failed: RelationTable missing byTargetUnit entry for relation ${rid}`,
      );
    }
  }
  for (const [actorId, rids] of world.relations.byActor) {
    for (const rid of rids) {
      const rel = world.relations.entries.get(rid);
      if (rel === undefined || rel.actorUnitId !== actorId) {
        throw new Error(`Invariant failed: RelationTable stale byActor ${actorId} -> ${rid}`);
      }
    }
  }
  for (const [targetId, rids] of world.relations.byTargetUnit) {
    for (const rid of rids) {
      const rel = world.relations.entries.get(rid);
      if (rel === undefined || rel.target.kind !== "UNIT" || rel.target.unitId !== targetId) {
        throw new Error(`Invariant failed: RelationTable stale byTargetUnit ${targetId} -> ${rid}`);
      }
    }
  }

  // Surface plants invariants
  for (const [ti, entry] of world.surfacePlants) {
    if (ti < 0 || ti >= world.grid.tileCount) {
      throw new Error(`Invariant failed: surfacePlant out of bounds tile ${ti}`);
    }
    if (!isTileWalkableAt(world.grid, ti)) {
      throw new Error(`Invariant failed: surfacePlant on non-walkable tile ${ti}`);
    }
    if (entry.kind !== SurfacePlantKind.TREE && entry.kind !== SurfacePlantKind.SHRUB) {
      throw new Error(`Invariant failed: invalid surfacePlant kind ${entry.kind} at tile ${ti}`);
    }
    if (entry.yieldCount < 1 || entry.yieldCount > 255) {
      throw new Error(
        `Invariant failed: invalid surfacePlant yieldCount ${entry.yieldCount} at tile ${ti}`,
      );
    }
  }

  // Construction staging tiles invariants
  for (const [stTile, entry] of world.stagingTiles) {
    if (entry.tileIndex !== stTile) {
      throw new Error(
        `Invariant failed: stagingTile key ${stTile} !== entry.tileIndex ${entry.tileIndex}`,
      );
    }
    if (stTile < 0 || stTile >= world.grid.tileCount) {
      throw new Error(`Invariant failed: stagingTile out of bounds tile ${stTile}`);
    }
    if (entry.desiredCount <= 0) {
      throw new Error(
        `Invariant failed: stagingTile ${stTile} has non-positive desiredCount ${entry.desiredCount}`,
      );
    }
    if (entry.blueprintTiles.length === 0) {
      throw new Error(`Invariant failed: stagingTile ${stTile} has empty blueprintTiles`);
    }
    for (const bpTile of entry.blueprintTiles) {
      if (!world.constructions.has(bpTile)) {
        throw new Error(
          `Invariant failed: stagingTile ${stTile} references non-existent construction tile ${bpTile}`,
        );
      }
    }
  }

  // Vertical logistics hoist tick invariants
  for (let rawId = 1; rawId < world.buildings.nextId; rawId++) {
    const bId = asBuildingId(rawId);
    if (getU8(world.buildings.columns.alive, bId) === 0) continue;
    if (getI32(world.buildings.columns.hoistTicksRemaining, bId) < 0) {
      throw new Error(`Invariant failed: building ${bId} has negative hoistTicksRemaining`);
    }
  }

  // Social graph, calendar festival, and weather invariants
  if (world.weather !== "CLEAR" && world.weather !== "RAIN" && world.weather !== "SNOW") {
    throw new Error(`Invariant failed: invalid weather value ${String(world.weather)}`);
  }
  if (!Number.isInteger(world.festivalTicksRemaining) || world.festivalTicksRemaining < 0) {
    throw new Error(
      `Invariant failed: invalid festivalTicksRemaining ${world.festivalTicksRemaining}`,
    );
  }
  const socialLimit = Math.min(world.units.nextId, world.social.capacity);
  for (let rawId = 1; rawId < socialLimit; rawId++) {
    const uId = asUnitId(rawId);
    if (getU8(units.columns.alive, uId) === 0) continue;
    if (getU8(units.columns.faction, uId) !== UnitFaction.CITIZEN) continue;
    const friendSet = new Set<number>();
    const fBase = uId * MAX_SOCIAL_FAMILY;
    for (let i = 0; i < MAX_SOCIAL_FAMILY; i++) {
      const target = asUnitId(getU32(world.social.family, fBase + i));
      if (target === NO_UNIT) continue;
      if (
        target === uId ||
        target >= units.nextId ||
        getU8(units.columns.alive, target) === 0 ||
        getU8(units.columns.faction, target) !== UnitFaction.CITIZEN
      ) {
        throw new Error(`Invariant failed: unit ${uId} has invalid family bond ${target}`);
      }
    }
    const frBase = uId * MAX_SOCIAL_FRIENDS;
    for (let i = 0; i < MAX_SOCIAL_FRIENDS; i++) {
      const target = asUnitId(getU32(world.social.friends, frBase + i));
      if (target === NO_UNIT) continue;
      if (
        target === uId ||
        target >= units.nextId ||
        getU8(units.columns.alive, target) === 0 ||
        getU8(units.columns.faction, target) !== UnitFaction.CITIZEN
      ) {
        throw new Error(`Invariant failed: unit ${uId} has invalid friend bond ${target}`);
      }
      friendSet.add(target);
    }
    const rBase = uId * MAX_SOCIAL_RIVALS;
    for (let i = 0; i < MAX_SOCIAL_RIVALS; i++) {
      const target = asUnitId(getU32(world.social.rivals, rBase + i));
      if (target === NO_UNIT) continue;
      if (
        target === uId ||
        target >= units.nextId ||
        getU8(units.columns.alive, target) === 0 ||
        getU8(units.columns.faction, target) !== UnitFaction.CITIZEN
      ) {
        throw new Error(`Invariant failed: unit ${uId} has invalid rival bond ${target}`);
      }
      if (friendSet.has(target)) {
        throw new Error(`Invariant failed: unit ${uId} has ${target} as both friend and rival`);
      }
    }
  }

  // Phase 10: Sparse hazard store invariants.
  const { hazards } = world;
  for (const ci of hazards.activeGasChunks) {
    if (ci < 0 || ci >= grid.chunks.length) {
      throw new Error(`Invariant failed: activeGasChunks contains out-of-bounds chunk ${ci}`);
    }
  }
  for (const [ci, buf] of hazards.gasChunks) {
    if (ci < 0 || ci >= grid.chunks.length) {
      throw new Error(`Invariant failed: gasChunks contains out-of-bounds chunk ${ci}`);
    }
    let nonZero = 0;
    for (let i = 0; i < buf.gasDensity.length; i++) {
      const d = buf.gasDensity[i] ?? 0;
      const t = buf.gasType[i] ?? 0;
      if (d > 0) {
        nonZero++;
        if (t === GasType.NONE) {
          throw new Error(
            `Invariant failed: gasChunk ${ci} offset ${i} has density ${d} with GasType.NONE`,
          );
        }
      }
    }
    if (nonZero === 0 && !hazards.activeGasChunks.has(ci)) {
      throw new Error(`Invariant failed: gasChunk ${ci} is empty and dormant (should be pruned)`);
    }
  }
  for (const tileIdx of hazards.foulWaterTiles) {
    if (tileIdx < 0 || tileIdx >= grid.tileCount) {
      throw new Error(`Invariant failed: foulWaterTiles contains out-of-bounds tile ${tileIdx}`);
    }
    if (
      getTileLiquidKindAt(grid, tileIdx) !== LiquidKind.WATER ||
      getTileLiquidAt(grid, tileIdx) === 0
    ) {
      throw new Error(`Invariant failed: foulWaterTiles tile ${tileIdx} has no water`);
    }
  }
  for (const tileIdx of hazards.stressedRoofs.keys()) {
    if (tileIdx < 0 || tileIdx >= grid.tileCount) {
      throw new Error(`Invariant failed: stressedRoofs contains out-of-bounds tile ${tileIdx}`);
    }
  }
  for (const tileIdx of hazards.seepingBarriers.keys()) {
    if (tileIdx < 0 || tileIdx >= grid.tileCount) {
      throw new Error(`Invariant failed: seepingBarriers contains out-of-bounds tile ${tileIdx}`);
    }
  }
  for (const tileIdx of hazards.activeFires.keys()) {
    if (tileIdx < 0 || tileIdx >= grid.tileCount) {
      throw new Error(`Invariant failed: activeFires contains out-of-bounds tile ${tileIdx}`);
    }
  }
  for (const uId of hazards.acousticallyWokenUnits.keys()) {
    if (uId <= NO_UNIT || uId >= units.nextId || getU8(units.columns.alive, uId) === 0) {
      throw new Error(`Invariant failed: acousticallyWokenUnits contains invalid/dead unit ${uId}`);
    }
  }

  // Phase 11: Trade, Religion & Justice invariants.
  if (world.religion.templeTreasury < 0) {
    throw new Error(
      `Invariant failed: templeTreasury is negative (${world.religion.templeTreasury})`,
    );
  }
  if (world.religion.aspects.length < 3 || world.religion.aspects.length > 5) {
    throw new Error(
      `Invariant failed: pantheon aspect count ${world.religion.aspects.length} out of bounds (3..5)`,
    );
  }
  for (const [deadId, entry] of world.religion.unburiedDead) {
    if (deadId <= NO_UNIT || deadId >= units.nextId) {
      throw new Error(`Invariant failed: unburiedDead contains out-of-range unit ${deadId}`);
    }
    if (!entry.buried && getU8(units.columns.alive, deadId) !== 0) {
      throw new Error(`Invariant failed: unburiedDead unit ${deadId} is still alive`);
    }
  }
  for (const [uId, rec] of world.justice.recordsByUnit) {
    if (uId <= NO_UNIT || uId >= units.nextId) {
      throw new Error(`Invariant failed: criminal record unit ${uId} out of bounds`);
    }
    if (rec.finePaid < 0 || rec.finePaid > rec.fineTotal) {
      throw new Error(
        `Invariant failed: criminal record for unit ${uId} has invalid finePaid ${rec.finePaid}/${rec.fineTotal}`,
      );
    }
    if (rec.penalHaulsRemaining < 0) {
      throw new Error(
        `Invariant failed: criminal record for unit ${uId} has negative penalHaulsRemaining`,
      );
    }
  }
  for (const infId of world.justice.infiltrators.keys()) {
    if (infId <= NO_UNIT || infId >= units.nextId) {
      throw new Error(`Invariant failed: infiltrator unit ${infId} out of bounds`);
    }
  }
  for (let rawZ = 1; rawZ < world.zones.nextId; rawZ++) {
    if (getU8(world.zones.columns.alive, rawZ) === 1) {
      const role = getU8(world.zones.columns.role, rawZ);
      if (role < 1 || role > ZoneRole.TRADE_ZONE) {
        throw new Error(`Invariant failed: zone ${rawZ} has invalid role ${role}`);
      }
    }
  }
  if (world.units.walletByUnit !== world.units.columns.wallet) {
    throw new Error(
      "Invariant failed: units.walletByUnit is out of sync with units.columns.wallet",
    );
  }
  if (!Number.isInteger(world.minecarts.nextRouteId) || world.minecarts.nextRouteId < 1) {
    throw new Error(
      `Invariant failed: minecarts.nextRouteId ${world.minecarts.nextRouteId} must be >= 1`,
    );
  }
  for (const [routeKey, route] of world.minecarts.routes) {
    if (
      route.routeId !== routeKey ||
      route.routeId <= 0 ||
      route.routeId >= world.minecarts.nextRouteId
    ) {
      throw new Error(
        `Invariant failed: minecart route ${routeKey} has invalid routeId ${route.routeId}`,
      );
    }
    if (
      !isBuildingAlive(world.buildings, route.loadingBayId) ||
      !isBuildingAlive(world.buildings, route.unloadingBayId)
    ) {
      throw new Error(
        `Invariant failed: minecart route ${route.routeId} references dead bay building`,
      );
    }
    if (route.trackTiles.length < 2) {
      throw new Error(`Invariant failed: minecart route ${route.routeId} has track length < 2`);
    }
    if (route.cursorIndex < 0 || route.cursorIndex >= route.trackTiles.length) {
      throw new Error(
        `Invariant failed: minecart route ${route.routeId} cursorIndex ${route.cursorIndex} out of range`,
      );
    }
    for (const tileIdx of route.trackTiles) {
      if (tileIdx < 0 || tileIdx >= world.grid.tileCount) {
        throw new Error(
          `Invariant failed: minecart route ${route.routeId} track tile ${tileIdx} out of bounds`,
        );
      }
    }
    if (route.ticksPerTile < 1 || route.tickCooldown < 0 || route.cartCapacity < 1) {
      throw new Error(
        `Invariant failed: minecart route ${route.routeId} has invalid speed/capacity state`,
      );
    }
    for (const entry of route.cargo) {
      if (!Number.isInteger(entry.count) || entry.count <= 0) {
        throw new Error(
          `Invariant failed: minecart route ${route.routeId} has non-positive cargo count ${entry.count}`,
        );
      }
    }
  }
}

export function getUnitTile(world: ReadonlyWorldState, unitId: UnitId): TileIndex {
  return asTileIndex(getU32(world.units.columns.tileIndex, unitId));
}

export function isUnitAlive(world: ReadonlyWorldState, unitId: UnitId): boolean {
  return (
    unitId > NO_UNIT &&
    unitId < world.units.nextId &&
    getU8(world.units.columns.alive, unitId) === 1
  );
}

export function isItemAlive(world: ReadonlyWorldState, itemId: ItemId): boolean {
  return (
    itemId > NO_ITEM &&
    itemId < world.items.nextId &&
    getU8(world.items.columns.alive, itemId) === 1
  );
}
