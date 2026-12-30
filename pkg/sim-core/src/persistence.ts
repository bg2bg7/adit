import {
  asBuildingId,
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
  asZoneId,
  type ItemId,
  type ItemTypeId,
  type JobId,
  type MaterialClass,
  NO_ITEM_TYPE,
  NO_WORKSHOP_TYPE,
  type RawRegistry,
  requireCreatureTypeId,
  requireItemTypeId,
  requireMaterialId,
  requireWorkshopTypeId,
  type TileIndex,
  type UnitId,
} from "@adit/raws";
import { createEconomyState } from "./economy";
import type { FluidEndpoint } from "./fluids";
import {
  CHUNK_COLUMN_SPECS,
  CHUNK_VOLUME,
  createVoxelGrid,
  type DesignationFlag,
  getTileDesignationAt,
  type LiquidKind,
  StratumLayer,
  setTileDesignationAt,
} from "./grid";
import { createHazardState, type GasChunkBuffer } from "./hazards";
import { type CovertRole, createJusticeState } from "./justice";
import {
  createMinecartState,
  decodeMinecartPhase,
  encodeMinecartPhase,
  type MinecartCargoEntry,
  type MinecartRoute,
} from "./minecarts";
import {
  type ArtifactEntry,
  createMoodAndArtifactStore,
  createThoughtStore,
  THOUGHT_RING_CAPACITY,
} from "./moods";
import { createPathScratch } from "./pathfinding";
import { type SurfacePlantEntry, SurfacePlantKind } from "./plants";
import { clonePrngFromWords } from "./prng";
import { createRegionIndex } from "./regions";
import type { AspectKind, ReligionState } from "./religion";
import {
  applyTileGeometryAndUpdateRegions,
  type ConstructionPlan,
  type ConstructionStagingTile,
  createWorld,
  ITEM_COLUMN_SPECS,
  JOB_COLUMN_SPECS,
  SIM_SCHEMA_VERSION,
  UNIT_COLUMN_SPECS,
  type WeatherKind,
  type WorldAnnouncementEntry,
  type WorldAnnouncementSeverity,
  type WorldState,
} from "./sim";
import { getI32, getU8, getU32 } from "./soa/access";
import {
  allocateColumnsFromSpecs,
  type ColumnsFromSpecs,
  copyBytesIntoColumn,
  createHasher64,
  dtypeTag,
  finalizeHasher64Hex,
  getColumnRawBytes,
  hashBytes,
  hashColumnsFromSpecs,
  hashI32,
  hashString,
  hashU32,
  isValidColumnLength,
} from "./soa/schema";
import {
  createSocialStore,
  MAX_SOCIAL_FAMILY,
  MAX_SOCIAL_FRIENDS,
  MAX_SOCIAL_RIVALS,
} from "./social";
import { BUILDING_COLUMN_SPECS, type WorkshopReactionTask } from "./stores/buildings";
import {
  createSquadStore,
  type EngagementLeash,
  type FormationKind,
  type SquadEntry,
  type SquadRole,
  type SquadSchedule,
  type UniformSlotSpec,
} from "./stores/squads";
import {
  STOCKPILE_COLUMN_SPECS,
  type StockpileFilter,
  type StockpilePresetCode,
  serializeStockpileFilter,
} from "./stores/stockpiles";
import type { WorkOrderCondition, WorkOrderConditionOp, WorkOrderEntry } from "./stores/workorders";
import { ZONE_COLUMN_SPECS } from "./stores/zones";
import { addMechanismLink, createLinkTable } from "./tables/links";
import {
  addFreeItemToIndex,
  createPlacementTable,
  LocationKind,
  placeItemEquippedByUnit,
  placeItemHeldByUnit,
  placeItemInContainer,
  placeItemOnTile,
  serializePlacementFreeRegionEntries,
} from "./tables/placement";
import {
  type AlertAction,
  createRelationTable,
  insertRelationEntry,
  type RelationKind,
  type RelationTarget,
} from "./tables/relations";
import {
  createReservationTable,
  getAllPartialReservationEntriesSorted,
  getAllReservationEntriesSorted,
  type ResourceKind,
  reserveItemPartial,
  reserveResource,
} from "./tables/reservation";
import {
  type BreachObjective,
  createTacticalState,
  type SiegeGroup,
  type SiegeObjectiveKind,
  type SiegePhase,
} from "./tactics";
import { createTradeState } from "./trade";

const SAVE_MAGIC_0 = 0x41; // 'A'
const SAVE_MAGIC_1 = 0x44; // 'D'
const SAVE_MAGIC_2 = 0x49; // 'I'
const SAVE_MAGIC_3 = 0x54; // 'T'

const SectionTag = {
  META: 1,
  PRNG: 2,
  CHUNKS: 3,
  REGIONS: 4,
  UNITS: 5,
  ITEMS: 6,
  JOBS: 7,
  PLACEMENT: 8,
  RESERVATIONS: 9,
  PATHS: 10,
  DESIGNATIONS: 11,
  STOCKPILES: 12,
  ZONES: 13,
  BUILDINGS: 14,
  WORK_ORDERS: 15,
  FLUIDS_AND_TEMP: 16,
  LINKS: 17,
  SQUADS: 18,
  ECONOMY: 19,
  THOUGHTS_AND_MOODS: 20,
  RELATIONS: 21,
  TACTICAL_SIEGE: 22,
  CONSTRUCTIONS: 23,
  AQUIFERS: 24,
  BREACH_OBJECTIVES: 25,
  SURFACE_PLANTS: 26,
  BULK_LOGISTICS: 27,
  SOCIAL_AND_ATMOSPHERE: 28,
  HAZARDS: 29,
  TRADE: 30,
  RELIGION_AND_JUSTICE: 31,
  MINECARTS: 32,
  EMBARK_AND_ANNOUNCEMENTS: 33,
} as const;

function weatherToCode(weather: WeatherKind): number {
  if (weather === "RAIN") return 1;
  if (weather === "SNOW") return 2;
  return 0;
}

function codeToWeather(code: number): WeatherKind {
  if (code === 1) return "RAIN";
  if (code === 2) return "SNOW";
  return "CLEAR";
}

export function hashWorld(world: WorldState): string {
  const h = createHasher64();
  hashString(h, "ADIT_WORLD_V12");
  hashU32(h, world.schemaVersion);
  hashU32(h, world.tick);
  hashU32(h, world.grid.width);
  hashU32(h, world.grid.height);
  hashU32(h, world.grid.depth);

  // PRNG words
  const prngBytes = new Uint8Array(
    world.prng.words.buffer,
    world.prng.words.byteOffset,
    world.prng.words.byteLength,
  );
  hashBytes(h, prngBytes);

  // Chunk SoA columns (schema-driven)
  hashU32(h, world.grid.chunks.length);
  for (const chunk of world.grid.chunks) {
    hashColumnsFromSpecs(h, CHUNK_COLUMN_SPECS, chunk, CHUNK_VOLUME);
  }

  // Regions
  hashU32(h, world.regions.nextRegionId);
  const regBytes = new Uint8Array(
    world.regions.regionIdByTile.buffer,
    world.regions.regionIdByTile.byteOffset,
    world.regions.regionIdByTile.byteLength,
  );
  hashBytes(h, regBytes);

  // Units / Items / Jobs SoA columns (schema-driven)
  hashU32(h, world.units.nextId);
  hashColumnsFromSpecs(h, UNIT_COLUMN_SPECS, world.units.columns, world.units.nextId);

  hashU32(h, world.items.nextId);
  hashColumnsFromSpecs(h, ITEM_COLUMN_SPECS, world.items.columns, world.items.nextId);

  hashU32(h, world.jobs.nextId);
  hashColumnsFromSpecs(h, JOB_COLUMN_SPECS, world.jobs.columns, world.jobs.nextId);

  // Placement locations & free-item region index
  for (let i = 1; i < world.items.nextId; i++) {
    hashU32(h, getU8(world.placement.locationKind, i));
    hashI32(h, getI32(world.placement.locationTarget, i));
  }
  const freeEntries = serializePlacementFreeRegionEntries(world.placement);
  hashU32(h, freeEntries.length);
  for (const e of freeEntries) {
    hashU32(h, e.itemTypeId);
    hashU32(h, e.regionId);
    hashU32(h, e.itemId);
  }

  // Reservations
  const resEntries = getAllReservationEntriesSorted(world.reservations);
  hashU32(h, resEntries.length);
  for (const e of resEntries) {
    hashU32(h, e.jobId);
    hashU32(h, e.kind);
    hashU32(h, e.id);
  }
  const partialResEntries = getAllPartialReservationEntriesSorted(world.reservations);
  hashU32(h, partialResEntries.length);
  for (const e of partialResEntries) {
    hashU32(h, e.jobId);
    hashU32(h, e.itemId);
    hashU32(h, e.count);
  }

  // Unit paths
  const pathUnitIds = [...world.units.paths.keys()].sort((a, b) => a - b);
  hashU32(h, pathUnitIds.length);
  for (const uid of pathUnitIds) {
    const p = world.units.paths.get(uid);
    if (p === undefined) continue;
    hashU32(h, uid);
    hashU32(h, p.length);
    for (const step of p) {
      hashU32(h, step);
    }
  }

  // Designated tiles
  const desigSorted = [...world.designatedTiles].sort((a, b) => a - b);
  hashU32(h, desigSorted.length);
  for (const tileIdx of desigSorted) {
    hashU32(h, tileIdx);
    hashU32(h, getTileDesignationAt(world.grid, tileIdx));
  }

  // Stockpiles
  hashU32(h, world.stockpiles.nextId);
  hashColumnsFromSpecs(
    h,
    STOCKPILE_COLUMN_SPECS,
    world.stockpiles.columns,
    world.stockpiles.nextId,
  );
  const spIds = [...world.stockpiles.tilesByStockpile.keys()].sort((a, b) => a - b);
  hashU32(h, spIds.length);
  for (const spId of spIds) {
    const tiles = [...(world.stockpiles.tilesByStockpile.get(spId) ?? [])].sort((a, b) => a - b);
    hashU32(h, spId);
    hashU32(h, tiles.length);
    for (const t of tiles) hashU32(h, t);
  }
  const spFilterIds = [...world.stockpiles.filtersByStockpile.keys()].sort((a, b) => a - b);
  hashU32(h, spFilterIds.length);
  for (const spId of spFilterIds) {
    const f = world.stockpiles.filtersByStockpile.get(spId);
    if (f === undefined) continue;
    const sf = serializeStockpileFilter(f);
    hashU32(h, spId);
    hashString(h, sf.presetCode);
    hashU32(h, sf.allowedItemTypes.length);
    for (const it of sf.allowedItemTypes) hashU32(h, it);
    hashU32(h, sf.allowedMaterialClasses.length);
    for (const mc of sf.allowedMaterialClasses) hashString(h, mc);
  }

  // Zones
  hashU32(h, world.zones.nextId);
  hashColumnsFromSpecs(h, ZONE_COLUMN_SPECS, world.zones.columns, world.zones.nextId);
  const zIds = [...world.zones.tilesByZone.keys()].sort((a, b) => a - b);
  hashU32(h, zIds.length);
  for (const zId of zIds) {
    const tiles = [...(world.zones.tilesByZone.get(zId) ?? [])].sort((a, b) => a - b);
    hashU32(h, zId);
    hashU32(h, tiles.length);
    for (const t of tiles) hashU32(h, t);
  }

  // Buildings
  hashU32(h, world.buildings.nextId);
  hashColumnsFromSpecs(h, BUILDING_COLUMN_SPECS, world.buildings.columns, world.buildings.nextId);
  const rqIds = [...world.buildings.reactionQueues.keys()].sort((a, b) => a - b);
  hashU32(h, rqIds.length);
  for (const bId of rqIds) {
    const queue = world.buildings.reactionQueues.get(bId) ?? [];
    hashU32(h, bId);
    hashU32(h, queue.length);
    for (const task of queue) {
      hashU32(h, task.reactionId);
      hashU32(h, task.repeat ? 1 : 0);
      hashU32(h, task.workOrderId);
    }
  }

  // WorkOrders
  hashU32(h, world.workOrders.nextId);
  const woIds = [...world.workOrders.entries.keys()].sort((a, b) => a - b);
  hashU32(h, woIds.length);
  for (const woId of woIds) {
    const entry = world.workOrders.entries.get(woId);
    if (entry === undefined) continue;
    hashU32(h, entry.id);
    hashU32(h, entry.alive ? 1 : 0);
    hashU32(h, entry.enabled ? 1 : 0);
    hashU32(h, entry.reactionId);
    hashU32(h, entry.batchSize);
    hashU32(h, entry.conditions.length);
    for (const c of entry.conditions) {
      hashU32(h, c.itemTypeId);
      hashString(h, c.op);
      hashI32(h, c.threshold);
    }
  }

  // Job extraInputs
  const extraJobIds = [...world.jobs.extraInputs.keys()].sort((a, b) => a - b);
  hashU32(h, extraJobIds.length);
  for (const jId of extraJobIds) {
    const list = world.jobs.extraInputs.get(jId) ?? [];
    hashU32(h, jId);
    hashU32(h, list.length);
    for (const itemId of list) hashU32(h, itemId);
  }

  // Fluids & temperature active sets + endpoints
  const afc = [...world.activeFluidChunks].sort((a, b) => a - b);
  hashU32(h, afc.length);
  for (const ci of afc) hashU32(h, ci);
  const att = [...world.activeTempTiles].sort((a, b) => a - b);
  hashU32(h, att.length);
  for (const ti of att) hashU32(h, ti);
  const epTiles = [...world.fluidEndpoints.keys()].sort((a, b) => a - b);
  hashU32(h, epTiles.length);
  for (const ti of epTiles) {
    const ep = world.fluidEndpoints.get(ti);
    if (ep === undefined) continue;
    hashU32(h, ti);
    hashU32(h, ep.kind);
    hashString(h, ep.mode);
  }
  hashU32(h, world.surfaceFreezeActive ? 1 : 0);

  // Mechanism links & pending toggles
  const trigIds = [...world.links.linksByTrigger.keys()].sort((a, b) => a - b);
  hashU32(h, trigIds.length);
  for (const trigId of trigIds) {
    const targets = [...(world.links.linksByTrigger.get(trigId) ?? [])].sort((a, b) => a - b);
    hashU32(h, trigId);
    hashU32(h, targets.length);
    for (const tid of targets) hashU32(h, tid);
  }
  hashU32(h, world.links.pendingToggles.length);
  for (const pt of world.links.pendingToggles) {
    hashU32(h, pt.targetId);
    hashU32(h, pt.executeTick);
    hashI32(h, pt.desiredState);
  }

  // Squads
  hashU32(h, world.squads.nextId);
  const sqIds = [...world.squads.entries.keys()].sort((a, b) => a - b);
  hashU32(h, sqIds.length);
  for (const sqId of sqIds) {
    const sq = world.squads.entries.get(sqId);
    if (sq === undefined) continue;
    hashU32(h, sq.id);
    hashU32(h, sq.alive ? 1 : 0);
    hashString(h, sq.name);
    hashString(h, sq.schedule);
    hashU32(h, sq.stationTile !== null ? 1 : 0);
    if (sq.stationTile !== null) hashU32(h, sq.stationTile);
    const members = [...sq.memberIds].sort((a, b) => a - b);
    hashU32(h, members.length);
    for (const m of members) hashU32(h, m);
    hashU32(h, sq.uniform.length);
    for (const u of sq.uniform) {
      hashU32(h, u.itemTypeId);
      hashU32(h, u.materialId !== undefined ? 1 : 0);
      if (u.materialId !== undefined) hashU32(h, u.materialId);
    }
    hashU32(h, sq.leaderUnitId);
    hashString(h, sq.leash);
    hashU32(h, sq.leashRadius);
    hashString(h, sq.formation);
    hashI32(h, sq.facingDx);
    hashI32(h, sq.facingDy);
    hashU32(h, sq.nextThinkTick);
    hashU32(h, sq.focusTargetId);
    hashU32(h, sq.alerted ? 1 : 0);
    hashU32(h, sq.reservePolicy.rotateFatigueThreshold);
    hashU32(h, sq.reservePolicy.rotateWoundedRatioPct);
    hashU32(h, sq.reservePolicy.reserveSquadId);
    const slotIds = [...sq.slotAssignments.keys()].sort((a, b) => a - b);
    hashU32(h, slotIds.length);
    for (const uId of slotIds) {
      hashU32(h, uId);
      hashU32(h, sq.slotAssignments.get(uId) ?? 0);
    }
    const roleIds = [...sq.roleAssignments.keys()].sort((a, b) => a - b);
    hashU32(h, roleIds.length);
    for (const uId of roleIds) {
      hashU32(h, uId);
      hashString(h, sq.roleAssignments.get(uId) ?? "FRONT_MELEE");
    }
  }

  // Relations
  hashU32(h, world.relations.nextId);
  const relIds = [...world.relations.entries.keys()].sort((a, b) => a - b);
  hashU32(h, relIds.length);
  for (const rid of relIds) {
    const rel = world.relations.entries.get(rid);
    if (rel === undefined) continue;
    hashU32(h, rel.id);
    hashU32(h, rel.alive ? 1 : 0);
    hashString(h, rel.kind);
    hashU32(h, rel.actorUnitId);
    hashString(h, rel.target.kind);
    if (rel.target.kind === "UNIT") {
      hashU32(h, rel.target.unitId);
    } else {
      hashU32(h, rel.target.laborBit);
      hashI32(h, rel.target.zMin);
      hashI32(h, rel.target.zMax);
      hashU32(h, rel.target.zoneId !== undefined ? 1 : 0);
      if (rel.target.zoneId !== undefined) hashU32(h, rel.target.zoneId);
    }
    hashU32(h, rel.leashTiles);
    hashU32(h, rel.alertSquadId);
    hashString(h, rel.alertAction);
    hashU32(h, rel.requireWarhornCrossZ ? 1 : 0);
    hashString(h, rel.supplyItemCode);
    hashU32(h, rel.watchTile !== null ? 1 : 0);
    if (rel.watchTile !== null) hashU32(h, rel.watchTile);
    hashI32(h, rel.lastTriggeredTick);
    hashU32(h, rel.activeShiftOwner);
  }

  // Tactical / Siege / Influence / Hazard Memory
  hashI32(h, world.tactical.lastInfluenceTick);
  hashU32(h, world.tactical.nextSiegeId);
  const siegeIds = [...world.tactical.sieges.keys()].sort((a, b) => a - b);
  hashU32(h, siegeIds.length);
  for (const sid of siegeIds) {
    const s = world.tactical.sieges.get(sid);
    if (s === undefined) continue;
    hashU32(h, s.id);
    hashU32(h, s.armyId);
    hashU32(h, s.factionId);
    hashString(h, s.phase);
    hashString(h, s.objective);
    hashString(h, s.weaponTier);
    hashU32(h, s.armorCoveragePct);
    hashU32(h, s.supplyIntegrityPct);
    hashU32(h, s.generalUnitId);
    hashU32(h, s.initialStrength);
    hashU32(h, s.casualties);
    hashU32(h, s.morale);
    hashU32(h, s.phaseEnteredTick);
    hashU32(h, s.nextThinkTick);
    hashU32(h, s.retreatTile);
    hashU32(h, s.targetVipUnitId);
    hashU32(h, s.memberIds.length);
    for (const m of s.memberIds) hashU32(h, m);
    hashU32(h, s.scoutIds.length);
    for (const m of s.scoutIds) hashU32(h, m);
    hashU32(h, s.sapperIds.length);
    for (const m of s.sapperIds) hashU32(h, m);
    hashU32(h, s.lostContactTiles.length);
    for (const t of s.lostContactTiles) hashU32(h, t);
  }
  const hazFacIds = [...world.tactical.hazardMemoryByFaction.keys()].sort((a, b) => a - b);
  hashU32(h, hazFacIds.length);
  for (const fId of hazFacIds) {
    const mem = world.tactical.hazardMemoryByFaction.get(fId);
    if (mem === undefined) continue;
    const tiles = [...mem.keys()].sort((a, b) => a - b);
    hashU32(h, fId);
    hashU32(h, tiles.length);
    for (const t of tiles) {
      hashU32(h, t);
      hashU32(h, mem.get(t) ?? 0);
    }
  }
  const hashThreatChunks = (chunks: Map<number, Uint16Array>): void => {
    const cIds = [...chunks.keys()].sort((a, b) => a - b);
    hashU32(h, cIds.length);
    for (const ci of cIds) {
      const buf = chunks.get(ci);
      if (buf === undefined) continue;
      hashU32(h, ci);
      let nonZero = 0;
      for (let i = 0; i < buf.length; i++) {
        if ((buf[i] ?? 0) !== 0) nonZero++;
      }
      hashU32(h, nonZero);
      for (let i = 0; i < buf.length; i++) {
        const v = buf[i] ?? 0;
        if (v !== 0) {
          hashU32(h, i);
          hashU32(h, v);
        }
      }
    }
  };
  hashThreatChunks(world.tactical.citizenThreatChunks);
  hashThreatChunks(world.tactical.hostileThreatChunks);

  // Economy & renown
  hashI32(h, world.fortressRenown);
  hashI32(h, world.economy.fortressTreasury);
  hashI32(h, world.economy.salesTaxCollected);
  hashI32(h, world.economy.rentCollected);
  hashU32(h, world.economy.coinHaulJobsCount);
  hashU32(h, world.economy.policy.enabled ? 1 : 0);
  hashU32(h, world.economy.policy.autoActivate ? 1 : 0);
  hashU32(h, world.economy.policy.autoActivateMinPop);
  hashI32(h, world.economy.policy.wageByLaborTier.BASIC);
  hashI32(h, world.economy.policy.wageByLaborTier.SKILLED);
  hashI32(h, world.economy.policy.wageByLaborTier.EXPERT);
  hashI32(h, world.economy.policy.salesTaxBps);
  hashI32(h, world.economy.policy.rentTaxBps);
  hashI32(h, world.economy.policy.nobleStipend);
  hashI32(h, world.economy.policy.soldierStipend);

  // Thoughts & moods/artifacts
  hashU32(h, world.units.nextId);
  for (let u = 0; u < world.units.nextId; u++) {
    hashU32(h, world.thoughts.writeCursor[u] ?? 0);
    const base = u * THOUGHT_RING_CAPACITY;
    for (let slot = 0; slot < THOUGHT_RING_CAPACITY; slot++) {
      hashU32(h, world.thoughts.kind[base + slot] ?? 0);
      hashI32(h, world.thoughts.delta[base + slot] ?? 0);
      hashU32(h, world.thoughts.ticksRemaining[base + slot] ?? 0);
    }
  }
  const reqUnitIds = [...world.moods.requestsByUnit.keys()].sort((a, b) => a - b);
  hashU32(h, reqUnitIds.length);
  for (const uid of reqUnitIds) {
    const tags = world.moods.requestsByUnit.get(uid) ?? [];
    hashU32(h, uid);
    hashU32(h, tags.length);
    for (const tag of tags) hashString(h, tag);
  }
  hashU32(h, world.moods.nextArtifactId);
  hashU32(h, world.moods.artifacts.length);
  for (const art of world.moods.artifacts) {
    hashU32(h, art.id);
    hashString(h, art.name);
    hashU32(h, art.itemId);
    hashU32(h, art.creatorUnitId);
    hashU32(h, art.materialId);
    hashU32(h, art.createdTick);
    hashI32(h, art.renownValue);
  }

  // Constructions (Phase 7 V6)
  const constTiles = [...world.constructions.keys()].sort((a, b) => a - b);
  hashU32(h, constTiles.length);
  for (const ti of constTiles) {
    const plan = world.constructions.get(ti);
    if (plan === undefined) continue;
    hashU32(h, ti);
    hashString(h, plan.kind);
    hashU32(h, plan.prioritySeal ? 1 : 0);
  }

  // Active aquifer tiles (Phase 7 V6)
  const aqTiles = [...world.activeAquiferTiles].sort((a, b) => a - b);
  hashU32(h, aqTiles.length);
  for (const ti of aqTiles) hashU32(h, ti);

  // Breach objectives (Phase 7 V6)
  hashU32(h, world.tactical.nextBreachId);
  hashU32(h, world.tactical.cautiousExcavation ? 1 : 0);
  const breachIds = [...world.tactical.breachObjectives.keys()].sort((a, b) => a - b);
  hashU32(h, breachIds.length);
  for (const bid of breachIds) {
    const b = world.tactical.breachObjectives.get(bid);
    if (b === undefined) continue;
    hashU32(h, b.id);
    hashU32(h, b.tile);
    hashU32(h, b.layer);
    hashU32(h, b.fortRegionId);
    hashU32(h, b.fortSeedTile !== undefined ? 1 : 0);
    if (b.fortSeedTile !== undefined) hashU32(h, b.fortSeedTile);
    hashU32(h, b.wildSeedTile);
    hashU32(h, b.squadId !== null ? 1 : 0);
    if (b.squadId !== null) hashU32(h, b.squadId);
    hashU32(h, b.active ? 1 : 0);
  }

  // Surface plants (Phase 9 V7)
  const plantTiles = [...world.surfacePlants.keys()].sort((a, b) => a - b);
  hashU32(h, plantTiles.length);
  for (const ti of plantTiles) {
    const p = world.surfacePlants.get(ti);
    if (p === undefined) continue;
    hashU32(h, ti);
    hashU32(h, p.kind);
    hashU32(h, p.materialId);
    hashU32(h, p.yieldCount);
  }

  // Bulk logistics staging tiles (Phase 9 V8)
  const stagingKeys = [...world.stagingTiles.keys()].sort((a, b) => a - b);
  hashU32(h, stagingKeys.length);
  for (const stTile of stagingKeys) {
    const st = world.stagingTiles.get(stTile);
    if (st === undefined) continue;
    hashU32(h, st.tileIndex);
    hashU32(h, st.desiredCount);
    hashU32(h, st.itemTypeId);
    hashU32(h, st.blueprintTiles.length);
    for (const bpTile of st.blueprintTiles) {
      hashU32(h, bpTile);
    }
  }

  // Social graph & atmosphere (Phase 9 V9)
  hashU32(h, weatherToCode(world.weather));
  hashU32(h, world.festivalTicksRemaining);
  const socialLimit = Math.min(world.units.nextId, world.social.capacity);
  hashU32(h, socialLimit);
  for (let rawId = 1; rawId < socialLimit; rawId++) {
    const fBase = rawId * MAX_SOCIAL_FAMILY;
    for (let i = 0; i < MAX_SOCIAL_FAMILY; i++) {
      hashU32(h, getU32(world.social.family, fBase + i));
    }
    const frBase = rawId * MAX_SOCIAL_FRIENDS;
    for (let i = 0; i < MAX_SOCIAL_FRIENDS; i++) {
      hashU32(h, getU32(world.social.friends, frBase + i));
      hashU32(h, getU8(world.social.friendStrength, frBase + i));
    }
    const rBase = rawId * MAX_SOCIAL_RIVALS;
    for (let i = 0; i < MAX_SOCIAL_RIVALS; i++) {
      hashU32(h, getU32(world.social.rivals, rBase + i));
    }
  }

  // Sparse environmental & physical hazards (Phase 10 V10)
  const { hazards } = world;
  const activeGas = [...hazards.activeGasChunks].sort((a, b) => a - b);
  hashU32(h, activeGas.length);
  for (const ci of activeGas) {
    hashU32(h, ci);
  }
  const gasChunkKeys = [...hazards.gasChunks.keys()].sort((a, b) => a - b);
  hashU32(h, gasChunkKeys.length);
  for (const ci of gasChunkKeys) {
    const buf = hazards.gasChunks.get(ci);
    if (buf === undefined) continue;
    hashU32(h, ci);
    let nonZero = 0;
    for (let i = 0; i < CHUNK_VOLUME; i++) {
      if ((buf.gasDensity[i] ?? 0) > 0) nonZero++;
    }
    hashU32(h, nonZero);
    for (let i = 0; i < CHUNK_VOLUME; i++) {
      const d = buf.gasDensity[i] ?? 0;
      if (d > 0) {
        hashU32(h, i);
        hashU32(h, buf.gasType[i] ?? 0);
        hashU32(h, d);
      }
    }
  }
  const fireKeys = [...hazards.activeFires.keys()].sort((a, b) => a - b);
  hashU32(h, fireKeys.length);
  for (const tIdx of fireKeys) {
    hashU32(h, tIdx);
    hashU32(h, hazards.activeFires.get(tIdx) ?? 0);
  }
  const roofKeys = [...hazards.stressedRoofs.keys()].sort((a, b) => a - b);
  hashU32(h, roofKeys.length);
  for (const tIdx of roofKeys) {
    const e = hazards.stressedRoofs.get(tIdx);
    if (e === undefined) continue;
    hashU32(h, tIdx);
    hashU32(h, e.collapseAtTick);
    hashU32(h, e.span);
    hashU32(h, e.ceilingMaterialId);
    hashU32(h, e.lastWarnTick);
  }
  const seepKeys = [...hazards.seepingBarriers.keys()].sort((a, b) => a - b);
  hashU32(h, seepKeys.length);
  for (const tIdx of seepKeys) {
    const e = hazards.seepingBarriers.get(tIdx);
    if (e === undefined) continue;
    hashU32(h, tIdx);
    hashU32(h, e.headPressure);
    hashU32(h, e.ruptureAtTick);
    hashU32(h, e.liquidKind);
    hashU32(h, e.sourceTile);
  }
  const foulKeys = [...hazards.foulWaterTiles].sort((a, b) => a - b);
  hashU32(h, foulKeys.length);
  for (const tIdx of foulKeys) {
    hashU32(h, tIdx);
  }
  const wokenKeys = [...hazards.acousticallyWokenUnits.keys()].sort((a, b) => a - b);
  hashU32(h, wokenKeys.length);
  for (const uId of wokenKeys) {
    const e = hazards.acousticallyWokenUnits.get(uId);
    if (e === undefined) continue;
    hashU32(h, uId);
    hashU32(h, e.targetTile);
    hashU32(h, e.wokenAtTick);
    hashU32(h, e.expiresAtTick);
  }

  // Phase 11: TradeState
  const { trade } = world;
  hashU32(h, trade.nextImportOrderId);
  hashI32(h, trade.creditBalance);
  hashU32(h, trade.totalExportsValue);
  hashU32(h, trade.totalImportsValue);
  hashU32(h, trade.totalCaravanSalesTax);
  hashU32(h, trade.autoSettledContractsCount);
  hashU32(h, trade.activeCaravans.length);
  for (const c of trade.activeCaravans) {
    hashU32(h, c.caravanId);
    hashU32(h, c.factionId);
    hashU32(h, c.originNodeId);
    hashU32(h, c.packAnimalUnitIds.length);
    for (const uId of c.packAnimalUnitIds) hashU32(h, uId);
    hashU32(h, c.anchorTile);
    hashU32(h, c.arrivedTick);
    hashU32(h, c.departAtTick);
    hashU32(h, c.treatyModifierBps);
    hashU32(h, c.coinBudget);
    hashU32(h, c.manifestSigned ? 1 : 0);
    hashU32(h, c.brokerUnitId);
    hashU32(h, c.isPilgrim ? 1 : 0);
    hashU32(h, c.settled ? 1 : 0);
    hashU32(h, c.inventory.length);
    for (const item of c.inventory) {
      hashString(h, item.itemCode);
      hashString(h, item.materialCode);
      hashU32(h, item.count);
      hashU32(h, item.baseUnitPrice);
      hashU32(h, item.isExoticLuxury ? 1 : 0);
    }
  }
  const polKeys = [...trade.policiesByClass.keys()].sort();
  hashU32(h, polKeys.length);
  for (const key of polKeys) {
    const p = trade.policiesByClass.get(key);
    if (p === undefined) continue;
    hashString(h, p.itemClass);
    hashU32(h, p.autoExportAbove);
    hashU32(h, p.autoImportBelow);
    hashU32(h, p.maxImportPrice);
    hashU32(h, p.autoApprove ? 1 : 0);
  }
  hashU32(h, trade.importOrders.length);
  for (const ord of trade.importOrders) {
    hashU32(h, ord.orderId);
    hashString(h, ord.itemCode);
    hashU32(h, ord.count);
    hashU32(h, ord.maxUnitPrice);
    hashU32(h, ord.bonusBps);
    hashU32(h, ord.createdTick);
    hashU32(h, ord.fulfilled ? 1 : 0);
  }

  // Phase 11: ReligionState
  const { religion } = world;
  hashString(h, religion.pantheonName);
  hashU32(h, religion.aspects.length);
  for (const a of religion.aspects) {
    hashString(h, a.kind);
    hashString(h, a.name);
    hashString(h, a.myth);
    hashString(h, a.sacredMaterialCode);
    hashU32(h, a.devotionScore);
    hashU32(h, a.violationsCount);
    hashU32(h, a.lastEvaluatedTick);
  }
  hashU32(h, religion.templeTreasury);
  hashU32(h, religion.altarCount);
  hashU32(h, religion.reliquaryCount);
  hashU32(h, religion.desecrationCount);
  hashU32(h, religion.hellCultActive ? 1 : 0);
  hashU32(h, religion.totalTithesCollected);
  hashU32(h, religion.totalFuneralsOfficiated);
  hashU32(h, religion.lastPilgrimPulseTick);
  const deadKeys = [...religion.unburiedDead.keys()].sort((a, b) => a - b);
  hashU32(h, deadKeys.length);
  for (const deadId of deadKeys) {
    const e = religion.unburiedDead.get(deadId);
    if (e === undefined) continue;
    hashU32(h, e.unitId);
    hashU32(h, e.tileIndex);
    hashU32(h, e.diedAtTick);
    hashU32(h, e.buried ? 1 : 0);
    hashU32(h, e.penalized ? 1 : 0);
    hashU32(h, e.funeralJobId);
  }
  const blessKeys = [...religion.squadBlessUntilTick.keys()].sort((a, b) => a - b);
  hashU32(h, blessKeys.length);
  for (const sqId of blessKeys) {
    hashU32(h, sqId);
    hashU32(h, religion.squadBlessUntilTick.get(sqId) ?? 0);
  }

  // Phase 11: JusticeState
  const { justice } = world;
  hashU32(h, justice.totalFinesCollected);
  hashU32(h, justice.totalInfiltratorsExposed);
  const recKeys = [...justice.recordsByUnit.keys()].sort((a, b) => a - b);
  hashU32(h, recKeys.length);
  for (const uId of recKeys) {
    const rec = justice.recordsByUnit.get(uId);
    if (rec === undefined) continue;
    hashU32(h, rec.unitId);
    hashString(h, rec.reason);
    hashU32(h, rec.fineTotal);
    hashU32(h, rec.finePaid);
    hashU32(h, rec.garnishBps);
    hashU32(h, rec.penalHaulsRemaining);
    hashU32(h, rec.issuedTick);
  }
  const infKeys = [...justice.infiltrators.keys()].sort((a, b) => a - b);
  hashU32(h, infKeys.length);
  for (const infId of infKeys) {
    const inf = justice.infiltrators.get(infId);
    if (inf === undefined) continue;
    hashU32(h, inf.unitId);
    hashU32(h, inf.vipId);
    hashString(h, inf.role);
    hashU32(h, inf.originNodeId);
    hashU32(h, inf.exposed ? 1 : 0);
    hashU32(h, inf.arrivedTick);
    hashU32(h, inf.nextActionTick);
  }

  // Minecart routes (Phase 12)
  hashU32(h, world.minecarts.nextRouteId);
  const routeKeys = [...world.minecarts.routes.keys()].sort((a, b) => a - b);
  hashU32(h, routeKeys.length);
  for (const rId of routeKeys) {
    const route = world.minecarts.routes.get(rId);
    if (route === undefined) continue;
    hashU32(h, route.routeId);
    hashU32(h, route.loadingBayId);
    hashU32(h, route.unloadingBayId);
    hashU32(h, route.itemTypeId);
    hashString(h, route.itemTypeCode);
    hashU32(h, route.powered ? 1 : 0);
    hashU32(h, route.ticksPerTile);
    hashU32(h, route.cartCapacity);
    hashU32(h, route.cartItemId);
    hashU32(h, route.cursorIndex);
    hashU32(h, encodeMinecartPhase(route.phase));
    hashU32(h, route.tickCooldown);
    hashU32(h, route.totalDelivered);
    hashU32(h, route.trackTiles.length);
    for (const tileIdx of route.trackTiles) {
      hashU32(h, tileIdx);
    }
    hashU32(h, route.cargo.length);
    for (const entry of route.cargo) {
      hashU32(h, entry.itemTypeId);
      hashU32(h, entry.materialId);
      hashU32(h, entry.count);
      hashU32(h, entry.quality);
      hashU32(h, entry.stockFlags);
    }
  }

  // Embark center & announcements (section 33)
  hashU32(h, world.embarkCenter.x);
  hashU32(h, world.embarkCenter.y);
  hashU32(h, world.embarkCenter.z);
  hashU32(h, world.nextAnnouncementId);
  hashU32(h, world.announcements.length);
  for (const ann of world.announcements) {
    hashU32(h, ann.id);
    hashU32(h, ann.tick);
    hashString(h, ann.severity);
    hashString(h, ann.category);
    hashString(h, ann.text);
    const optFlags =
      (ann.x !== undefined ? 1 : 0) |
      (ann.y !== undefined ? 2 : 0) |
      (ann.z !== undefined ? 4 : 0) |
      (ann.entityId !== undefined ? 8 : 0);
    hashU32(h, optFlags);
    if (ann.x !== undefined) hashU32(h, ann.x >>> 0);
    if (ann.y !== undefined) hashU32(h, ann.y >>> 0);
    if (ann.z !== undefined) hashU32(h, ann.z >>> 0);
    if (ann.entityId !== undefined) hashU32(h, ann.entityId >>> 0);
  }

  return finalizeHasher64Hex(h);
}

interface ByteWriter {
  chunks: Uint8Array[];
  byteLength: number;
}

function createWriter(): ByteWriter {
  return { chunks: [], byteLength: 0 };
}

function writeBytes(w: ByteWriter, bytes: Uint8Array): void {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  w.chunks.push(copy);
  w.byteLength += copy.byteLength;
}

function writeU8(w: ByteWriter, value: number): void {
  writeBytes(w, new Uint8Array([value & 0xff]));
}

function writeU32(w: ByteWriter, value: number): void {
  const buf = new Uint8Array(4);
  new DataView(buf.buffer).setUint32(0, value >>> 0, true);
  writeBytes(w, buf);
}

function writeI32(w: ByteWriter, value: number): void {
  const buf = new Uint8Array(4);
  new DataView(buf.buffer).setInt32(0, value | 0, true);
  writeBytes(w, buf);
}

function writeString(w: ByteWriter, text: string): void {
  const encoded = new TextEncoder().encode(text);
  writeU32(w, encoded.byteLength);
  writeBytes(w, encoded);
}

function finishWriter(w: ByteWriter): Uint8Array {
  const out = new Uint8Array(w.byteLength);
  let offset = 0;
  for (const ch of w.chunks) {
    out.set(ch, offset);
    offset += ch.byteLength;
  }
  return out;
}

function writeTlvSection(w: ByteWriter, tag: number, build: (inner: ByteWriter) => void): void {
  const inner = createWriter();
  build(inner);
  const payload = finishWriter(inner);
  writeU8(w, tag);
  writeU32(w, payload.byteLength);
  writeBytes(w, payload);
}

interface ByteReader {
  readonly view: DataView;
  readonly bytes: Uint8Array;
  offset: number;
}

function createReader(bytes: Uint8Array): ByteReader {
  return {
    view: new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength),
    bytes,
    offset: 0,
  };
}

function ensureRemaining(r: ByteReader, count: number): void {
  if (count < 0 || r.offset + count > r.bytes.byteLength) {
    throw new Error(`Unexpected EOF while reading binary save at offset ${r.offset}`);
  }
}

function readU8(r: ByteReader): number {
  ensureRemaining(r, 1);
  const val = r.view.getUint8(r.offset);
  r.offset += 1;
  return val;
}

function readU32(r: ByteReader): number {
  ensureRemaining(r, 4);
  const val = r.view.getUint32(r.offset, true);
  r.offset += 4;
  return val;
}

function readI32(r: ByteReader): number {
  ensureRemaining(r, 4);
  const val = r.view.getInt32(r.offset, true);
  r.offset += 4;
  return val;
}

function readBytes(r: ByteReader, length: number): Uint8Array {
  ensureRemaining(r, length);
  const slice = r.bytes.slice(r.offset, r.offset + length);
  r.offset += length;
  return slice;
}

function readString(r: ByteReader): string {
  const len = readU32(r);
  const bytes = readBytes(r, len);
  return new TextDecoder().decode(bytes);
}

function writeStoreColumns<
  const Specs extends readonly {
    readonly name: string;
    readonly dtype: "u8" | "u16" | "u32" | "i32";
  }[],
>(
  s: ByteWriter,
  capacity: number,
  nextId: number,
  specs: Specs,
  columns: ColumnsFromSpecs<Specs>,
): void {
  writeU32(s, capacity);
  writeU32(s, nextId);
  writeU32(s, specs.length);
  for (const spec of specs) {
    writeString(s, spec.name);
    writeU8(s, dtypeTag(spec.dtype));
    const raw = getColumnRawBytes(columns, spec, nextId);
    writeU32(s, raw.byteLength);
    writeBytes(s, raw);
  }
}

export function serializeWorld(world: WorldState): Uint8Array {
  const w = createWriter();
  const worldHashHex = hashWorld(world);

  writeBytes(w, new Uint8Array([SAVE_MAGIC_0, SAVE_MAGIC_1, SAVE_MAGIC_2, SAVE_MAGIC_3]));
  writeU32(w, world.schemaVersion);
  writeBytes(w, new TextEncoder().encode(worldHashHex));

  writeTlvSection(w, SectionTag.META, (s) => {
    writeU32(s, world.tick);
    writeU32(s, world.grid.width);
    writeU32(s, world.grid.height);
    writeU32(s, world.grid.depth);
  });

  writeTlvSection(w, SectionTag.PRNG, (s) => {
    const prngBytes = new Uint8Array(
      world.prng.words.buffer,
      world.prng.words.byteOffset,
      world.prng.words.byteLength,
    );
    writeBytes(s, prngBytes);
  });

  writeTlvSection(w, SectionTag.CHUNKS, (s) => {
    writeU32(s, world.grid.chunks.length);
    writeU32(s, CHUNK_COLUMN_SPECS.length);
    for (const chunk of world.grid.chunks) {
      for (const spec of CHUNK_COLUMN_SPECS) {
        writeString(s, spec.name);
        writeU8(s, dtypeTag(spec.dtype));
        const raw = getColumnRawBytes(chunk, spec, CHUNK_VOLUME);
        writeU32(s, raw.byteLength);
        writeBytes(s, raw);
      }
    }
  });

  writeTlvSection(w, SectionTag.REGIONS, (s) => {
    writeU32(s, world.regions.nextRegionId);
    const regBytes = new Uint8Array(
      world.regions.regionIdByTile.buffer,
      world.regions.regionIdByTile.byteOffset,
      world.regions.regionIdByTile.byteLength,
    );
    writeU32(s, regBytes.byteLength);
    writeBytes(s, regBytes);
  });

  writeTlvSection(w, SectionTag.UNITS, (s) => {
    writeStoreColumns(
      s,
      world.units.capacity,
      world.units.nextId,
      UNIT_COLUMN_SPECS,
      world.units.columns,
    );
  });

  writeTlvSection(w, SectionTag.ITEMS, (s) => {
    writeStoreColumns(
      s,
      world.items.capacity,
      world.items.nextId,
      ITEM_COLUMN_SPECS,
      world.items.columns,
    );
  });

  writeTlvSection(w, SectionTag.JOBS, (s) => {
    writeStoreColumns(
      s,
      world.jobs.capacity,
      world.jobs.nextId,
      JOB_COLUMN_SPECS,
      world.jobs.columns,
    );
    const extraJobIds = [...world.jobs.extraInputs.keys()].sort((a, b) => a - b);
    writeU32(s, extraJobIds.length);
    for (const jId of extraJobIds) {
      const list = world.jobs.extraInputs.get(jId) ?? [];
      writeU32(s, jId);
      writeU32(s, list.length);
      for (const itemId of list) writeU32(s, itemId);
    }
  });

  writeTlvSection(w, SectionTag.PLACEMENT, (s) => {
    writeU32(s, world.items.nextId);
    for (let i = 1; i < world.items.nextId; i++) {
      writeU8(s, getU8(world.placement.locationKind, i));
      writeI32(s, getI32(world.placement.locationTarget, i));
    }
    const freeEntries = serializePlacementFreeRegionEntries(world.placement);
    writeU32(s, freeEntries.length);
    for (const e of freeEntries) {
      writeU32(s, e.itemTypeId);
      writeU32(s, e.regionId);
      writeU32(s, e.itemId);
    }
  });

  writeTlvSection(w, SectionTag.RESERVATIONS, (s) => {
    const entries = getAllReservationEntriesSorted(world.reservations);
    writeU32(s, entries.length);
    for (const e of entries) {
      writeU32(s, e.jobId);
      writeU8(s, e.kind);
      writeU32(s, e.id);
    }
    const partialEntries = getAllPartialReservationEntriesSorted(world.reservations);
    writeU32(s, partialEntries.length);
    for (const e of partialEntries) {
      writeU32(s, e.jobId);
      writeU32(s, e.itemId);
      writeU32(s, e.count);
    }
  });

  writeTlvSection(w, SectionTag.PATHS, (s) => {
    const unitIds = [...world.units.paths.keys()].sort((a, b) => a - b);
    writeU32(s, unitIds.length);
    for (const uid of unitIds) {
      const p = world.units.paths.get(uid);
      if (p === undefined) continue;
      writeU32(s, uid);
      writeU32(s, p.length);
      for (const step of p) {
        writeU32(s, step);
      }
    }
  });

  writeTlvSection(w, SectionTag.DESIGNATIONS, (s) => {
    const sorted = [...world.designatedTiles].sort((a, b) => a - b);
    writeU32(s, sorted.length);
    for (const tileIdx of sorted) {
      writeU32(s, tileIdx);
      writeU8(s, getTileDesignationAt(world.grid, tileIdx));
    }
  });

  writeTlvSection(w, SectionTag.STOCKPILES, (s) => {
    writeStoreColumns(
      s,
      world.stockpiles.capacity,
      world.stockpiles.nextId,
      STOCKPILE_COLUMN_SPECS,
      world.stockpiles.columns,
    );
    const spIds = [...world.stockpiles.tilesByStockpile.keys()].sort((a, b) => a - b);
    writeU32(s, spIds.length);
    for (const spId of spIds) {
      const tiles = [...(world.stockpiles.tilesByStockpile.get(spId) ?? [])].sort((a, b) => a - b);
      writeU32(s, spId);
      writeU32(s, tiles.length);
      for (const t of tiles) writeU32(s, t);
    }
    const fIds = [...world.stockpiles.filtersByStockpile.keys()].sort((a, b) => a - b);
    writeU32(s, fIds.length);
    for (const spId of fIds) {
      const f = world.stockpiles.filtersByStockpile.get(spId);
      if (f === undefined) continue;
      const sf = serializeStockpileFilter(f);
      writeU32(s, spId);
      writeString(s, sf.presetCode);
      writeU32(s, sf.allowedItemTypes.length);
      for (const it of sf.allowedItemTypes) writeU32(s, it);
      writeU32(s, sf.allowedMaterialClasses.length);
      for (const mc of sf.allowedMaterialClasses) writeString(s, mc);
    }
  });

  writeTlvSection(w, SectionTag.ZONES, (s) => {
    writeStoreColumns(
      s,
      world.zones.capacity,
      world.zones.nextId,
      ZONE_COLUMN_SPECS,
      world.zones.columns,
    );
    const zIds = [...world.zones.tilesByZone.keys()].sort((a, b) => a - b);
    writeU32(s, zIds.length);
    for (const zId of zIds) {
      const tiles = [...(world.zones.tilesByZone.get(zId) ?? [])].sort((a, b) => a - b);
      writeU32(s, zId);
      writeU32(s, tiles.length);
      for (const t of tiles) writeU32(s, t);
    }
  });

  writeTlvSection(w, SectionTag.BUILDINGS, (s) => {
    writeStoreColumns(
      s,
      world.buildings.capacity,
      world.buildings.nextId,
      BUILDING_COLUMN_SPECS,
      world.buildings.columns,
    );
    const rqIds = [...world.buildings.reactionQueues.keys()].sort((a, b) => a - b);
    writeU32(s, rqIds.length);
    for (const bId of rqIds) {
      const queue = world.buildings.reactionQueues.get(bId) ?? [];
      writeU32(s, bId);
      writeU32(s, queue.length);
      for (const task of queue) {
        writeU32(s, task.reactionId);
        writeU8(s, task.repeat ? 1 : 0);
        writeU32(s, task.workOrderId);
      }
    }
  });

  writeTlvSection(w, SectionTag.WORK_ORDERS, (s) => {
    writeU32(s, world.workOrders.nextId);
    const woIds = [...world.workOrders.entries.keys()].sort((a, b) => a - b);
    writeU32(s, woIds.length);
    for (const woId of woIds) {
      const entry = world.workOrders.entries.get(woId);
      if (entry === undefined) continue;
      writeU32(s, entry.id);
      writeU8(s, entry.alive ? 1 : 0);
      writeU8(s, entry.enabled ? 1 : 0);
      writeU32(s, entry.reactionId);
      writeU32(s, entry.batchSize);
      writeU32(s, entry.conditions.length);
      for (const c of entry.conditions) {
        writeU32(s, c.itemTypeId);
        writeString(s, c.op);
        writeI32(s, c.threshold);
      }
    }
  });

  writeTlvSection(w, SectionTag.FLUIDS_AND_TEMP, (s) => {
    const afc = [...world.activeFluidChunks].sort((a, b) => a - b);
    writeU32(s, afc.length);
    for (const ci of afc) writeU32(s, ci);
    const att = [...world.activeTempTiles].sort((a, b) => a - b);
    writeU32(s, att.length);
    for (const ti of att) writeU32(s, ti);
    const epTiles = [...world.fluidEndpoints.keys()].sort((a, b) => a - b);
    writeU32(s, epTiles.length);
    for (const ti of epTiles) {
      const ep = world.fluidEndpoints.get(ti);
      if (ep === undefined) continue;
      writeU32(s, ti);
      writeU8(s, ep.kind);
      writeString(s, ep.mode);
    }
    writeU8(s, world.surfaceFreezeActive ? 1 : 0);
  });

  writeTlvSection(w, SectionTag.LINKS, (s) => {
    const trigIds = [...world.links.linksByTrigger.keys()].sort((a, b) => a - b);
    writeU32(s, trigIds.length);
    for (const trigId of trigIds) {
      const targets = [...(world.links.linksByTrigger.get(trigId) ?? [])].sort((a, b) => a - b);
      writeU32(s, trigId);
      writeU32(s, targets.length);
      for (const tid of targets) writeU32(s, tid);
    }
    writeU32(s, world.links.pendingToggles.length);
    for (const pt of world.links.pendingToggles) {
      writeU32(s, pt.targetId);
      writeU32(s, pt.executeTick);
      writeI32(s, pt.desiredState);
    }
  });

  writeTlvSection(w, SectionTag.SQUADS, (s) => {
    writeU32(s, world.squads.nextId);
    const sqIds = [...world.squads.entries.keys()].sort((a, b) => a - b);
    writeU32(s, sqIds.length);
    for (const sqId of sqIds) {
      const sq = world.squads.entries.get(sqId);
      if (sq === undefined) continue;
      writeU32(s, sq.id);
      writeU8(s, sq.alive ? 1 : 0);
      writeString(s, sq.name);
      writeString(s, sq.schedule);
      writeU8(s, sq.stationTile !== null ? 1 : 0);
      if (sq.stationTile !== null) writeU32(s, sq.stationTile);
      const members = [...sq.memberIds].sort((a, b) => a - b);
      writeU32(s, members.length);
      for (const m of members) writeU32(s, m);
      writeU32(s, sq.uniform.length);
      for (const u of sq.uniform) {
        writeU32(s, u.itemTypeId);
        writeU8(s, u.materialId !== undefined ? 1 : 0);
        if (u.materialId !== undefined) writeU32(s, u.materialId);
      }
      writeU32(s, sq.leaderUnitId);
      writeString(s, sq.leash);
      writeU32(s, sq.leashRadius);
      writeString(s, sq.formation);
      writeI32(s, sq.facingDx);
      writeI32(s, sq.facingDy);
      writeU32(s, sq.nextThinkTick);
      writeU32(s, sq.focusTargetId);
      writeU8(s, sq.alerted ? 1 : 0);
      writeU32(s, sq.reservePolicy.rotateFatigueThreshold);
      writeU32(s, sq.reservePolicy.rotateWoundedRatioPct);
      writeU32(s, sq.reservePolicy.reserveSquadId);
      const slotIds = [...sq.slotAssignments.keys()].sort((a, b) => a - b);
      writeU32(s, slotIds.length);
      for (const uId of slotIds) {
        writeU32(s, uId);
        writeU32(s, sq.slotAssignments.get(uId) ?? 0);
      }
      const roleIds = [...sq.roleAssignments.keys()].sort((a, b) => a - b);
      writeU32(s, roleIds.length);
      for (const uId of roleIds) {
        writeU32(s, uId);
        writeString(s, sq.roleAssignments.get(uId) ?? "FRONT_MELEE");
      }
    }
  });

  writeTlvSection(w, SectionTag.RELATIONS, (s) => {
    writeU32(s, world.relations.nextId);
    const relIds = [...world.relations.entries.keys()].sort((a, b) => a - b);
    writeU32(s, relIds.length);
    for (const rid of relIds) {
      const rel = world.relations.entries.get(rid);
      if (rel === undefined) continue;
      writeU32(s, rel.id);
      writeU8(s, rel.alive ? 1 : 0);
      writeString(s, rel.kind);
      writeU32(s, rel.actorUnitId);
      writeString(s, rel.target.kind);
      if (rel.target.kind === "UNIT") {
        writeU32(s, rel.target.unitId);
      } else {
        writeU32(s, rel.target.laborBit);
        writeI32(s, rel.target.zMin);
        writeI32(s, rel.target.zMax);
        writeU8(s, rel.target.zoneId !== undefined ? 1 : 0);
        if (rel.target.zoneId !== undefined) writeU32(s, rel.target.zoneId);
      }
      writeU32(s, rel.leashTiles);
      writeU32(s, rel.alertSquadId);
      writeString(s, rel.alertAction);
      writeU8(s, rel.requireWarhornCrossZ ? 1 : 0);
      writeString(s, rel.supplyItemCode);
      writeU8(s, rel.watchTile !== null ? 1 : 0);
      if (rel.watchTile !== null) writeU32(s, rel.watchTile);
      writeI32(s, rel.lastTriggeredTick);
      writeU32(s, rel.activeShiftOwner);
    }
  });

  writeTlvSection(w, SectionTag.TACTICAL_SIEGE, (s) => {
    writeI32(s, world.tactical.lastInfluenceTick);
    writeU32(s, world.tactical.nextSiegeId);
    const siegeIds = [...world.tactical.sieges.keys()].sort((a, b) => a - b);
    writeU32(s, siegeIds.length);
    for (const sid of siegeIds) {
      const sg = world.tactical.sieges.get(sid);
      if (sg === undefined) continue;
      writeU32(s, sg.id);
      writeU32(s, sg.armyId);
      writeU32(s, sg.factionId);
      writeString(s, sg.phase);
      writeString(s, sg.objective);
      writeString(s, sg.weaponTier);
      writeU32(s, sg.armorCoveragePct);
      writeU32(s, sg.supplyIntegrityPct);
      writeU32(s, sg.generalUnitId);
      writeU32(s, sg.initialStrength);
      writeU32(s, sg.casualties);
      writeU32(s, sg.morale);
      writeU32(s, sg.phaseEnteredTick);
      writeU32(s, sg.nextThinkTick);
      writeU32(s, sg.retreatTile);
      writeU32(s, sg.targetVipUnitId);
      writeU32(s, sg.memberIds.length);
      for (const m of sg.memberIds) writeU32(s, m);
      writeU32(s, sg.scoutIds.length);
      for (const m of sg.scoutIds) writeU32(s, m);
      writeU32(s, sg.sapperIds.length);
      for (const m of sg.sapperIds) writeU32(s, m);
      writeU32(s, sg.lostContactTiles.length);
      for (const t of sg.lostContactTiles) writeU32(s, t);
    }
    const hazFacIds = [...world.tactical.hazardMemoryByFaction.keys()].sort((a, b) => a - b);
    writeU32(s, hazFacIds.length);
    for (const fId of hazFacIds) {
      const mem = world.tactical.hazardMemoryByFaction.get(fId);
      if (mem === undefined) continue;
      const tiles = [...mem.keys()].sort((a, b) => a - b);
      writeU32(s, fId);
      writeU32(s, tiles.length);
      for (const t of tiles) {
        writeU32(s, t);
        writeU32(s, mem.get(t) ?? 0);
      }
    }
    const writeThreatChunks = (chunks: Map<number, Uint16Array>): void => {
      const cIds = [...chunks.keys()].sort((a, b) => a - b);
      writeU32(s, cIds.length);
      for (const ci of cIds) {
        const buf = chunks.get(ci);
        if (buf === undefined) continue;
        writeU32(s, ci);
        let nonZero = 0;
        for (let i = 0; i < buf.length; i++) {
          if ((buf[i] ?? 0) !== 0) nonZero++;
        }
        writeU32(s, nonZero);
        for (let i = 0; i < buf.length; i++) {
          const v = buf[i] ?? 0;
          if (v !== 0) {
            writeU32(s, i);
            writeU32(s, v);
          }
        }
      }
    };
    writeThreatChunks(world.tactical.citizenThreatChunks);
    writeThreatChunks(world.tactical.hostileThreatChunks);
  });

  writeTlvSection(w, SectionTag.ECONOMY, (s) => {
    writeI32(s, world.fortressRenown);
    writeI32(s, world.economy.fortressTreasury);
    writeI32(s, world.economy.salesTaxCollected);
    writeI32(s, world.economy.rentCollected);
    writeU32(s, world.economy.coinHaulJobsCount);
    writeU8(s, world.economy.policy.enabled ? 1 : 0);
    writeU8(s, world.economy.policy.autoActivate ? 1 : 0);
    writeU32(s, world.economy.policy.autoActivateMinPop);
    writeI32(s, world.economy.policy.wageByLaborTier.BASIC);
    writeI32(s, world.economy.policy.wageByLaborTier.SKILLED);
    writeI32(s, world.economy.policy.wageByLaborTier.EXPERT);
    writeI32(s, world.economy.policy.salesTaxBps);
    writeI32(s, world.economy.policy.rentTaxBps);
    writeI32(s, world.economy.policy.nobleStipend);
    writeI32(s, world.economy.policy.soldierStipend);
  });

  writeTlvSection(w, SectionTag.THOUGHTS_AND_MOODS, (s) => {
    writeU32(s, world.units.nextId);
    for (let u = 0; u < world.units.nextId; u++) {
      writeU8(s, world.thoughts.writeCursor[u] ?? 0);
      const base = u * THOUGHT_RING_CAPACITY;
      for (let slot = 0; slot < THOUGHT_RING_CAPACITY; slot++) {
        writeU8(s, world.thoughts.kind[base + slot] ?? 0);
        writeI32(s, world.thoughts.delta[base + slot] ?? 0);
        writeU32(s, world.thoughts.ticksRemaining[base + slot] ?? 0);
      }
    }
    const reqUnitIds = [...world.moods.requestsByUnit.keys()].sort((a, b) => a - b);
    writeU32(s, reqUnitIds.length);
    for (const uid of reqUnitIds) {
      const tags = world.moods.requestsByUnit.get(uid) ?? [];
      writeU32(s, uid);
      writeU32(s, tags.length);
      for (const tag of tags) writeString(s, tag);
    }
    writeU32(s, world.moods.nextArtifactId);
    writeU32(s, world.moods.artifacts.length);
    for (const art of world.moods.artifacts) {
      writeU32(s, art.id);
      writeString(s, art.name);
      writeU32(s, art.itemId);
      writeU32(s, art.creatorUnitId);
      writeU32(s, art.materialId);
      writeU32(s, art.createdTick);
      writeI32(s, art.renownValue);
    }
  });

  writeTlvSection(w, SectionTag.CONSTRUCTIONS, (s) => {
    const constTiles = [...world.constructions.keys()].sort((a, b) => a - b);
    writeU32(s, constTiles.length);
    for (const ti of constTiles) {
      const plan = world.constructions.get(ti);
      if (plan === undefined) continue;
      writeU32(s, ti);
      writeString(s, plan.kind);
      writeU8(s, plan.prioritySeal ? 1 : 0);
    }
  });

  writeTlvSection(w, SectionTag.AQUIFERS, (s) => {
    const aqTiles = [...world.activeAquiferTiles].sort((a, b) => a - b);
    writeU32(s, aqTiles.length);
    for (const ti of aqTiles) writeU32(s, ti);
  });

  writeTlvSection(w, SectionTag.BREACH_OBJECTIVES, (s) => {
    writeU32(s, world.tactical.nextBreachId);
    writeU8(s, world.tactical.cautiousExcavation ? 1 : 0);
    const breachIds = [...world.tactical.breachObjectives.keys()].sort((a, b) => a - b);
    writeU32(s, breachIds.length);
    for (const bid of breachIds) {
      const b = world.tactical.breachObjectives.get(bid);
      if (b === undefined) continue;
      writeU32(s, b.id);
      writeU32(s, b.tile);
      writeU8(s, b.layer);
      writeU32(s, b.fortRegionId);
      writeU8(s, b.fortSeedTile !== undefined ? 1 : 0);
      if (b.fortSeedTile !== undefined) writeU32(s, b.fortSeedTile);
      writeU32(s, b.wildSeedTile);
      writeU8(s, b.squadId !== null ? 1 : 0);
      if (b.squadId !== null) writeU32(s, b.squadId);
      writeU8(s, b.active ? 1 : 0);
    }
  });

  writeTlvSection(w, SectionTag.SURFACE_PLANTS, (s) => {
    const plantTiles = [...world.surfacePlants.keys()].sort((a, b) => a - b);
    writeU32(s, plantTiles.length);
    for (const ti of plantTiles) {
      const p = world.surfacePlants.get(ti);
      if (p === undefined) continue;
      writeU32(s, ti);
      writeU8(s, p.kind);
      writeU32(s, p.materialId);
      writeU8(s, p.yieldCount);
    }
  });

  writeTlvSection(w, SectionTag.BULK_LOGISTICS, (s) => {
    const stagingKeys = [...world.stagingTiles.keys()].sort((a, b) => a - b);
    writeU32(s, stagingKeys.length);
    for (const stTile of stagingKeys) {
      const st = world.stagingTiles.get(stTile);
      if (st === undefined) continue;
      writeU32(s, st.tileIndex);
      writeU32(s, st.desiredCount);
      writeU32(s, st.itemTypeId);
      writeU32(s, st.blueprintTiles.length);
      for (const bpTile of st.blueprintTiles) {
        writeU32(s, bpTile);
      }
    }
  });

  writeTlvSection(w, SectionTag.SOCIAL_AND_ATMOSPHERE, (s) => {
    writeU8(s, weatherToCode(world.weather));
    writeU32(s, world.festivalTicksRemaining);
    writeU32(s, world.social.capacity);
    const unitCount = Math.min(world.units.nextId, world.social.capacity);
    writeU32(s, unitCount);
    for (let rawId = 0; rawId < unitCount; rawId++) {
      const fBase = rawId * MAX_SOCIAL_FAMILY;
      for (let i = 0; i < MAX_SOCIAL_FAMILY; i++) {
        writeU32(s, getU32(world.social.family, fBase + i));
      }
      const frBase = rawId * MAX_SOCIAL_FRIENDS;
      for (let i = 0; i < MAX_SOCIAL_FRIENDS; i++) {
        writeU32(s, getU32(world.social.friends, frBase + i));
      }
      for (let i = 0; i < MAX_SOCIAL_FRIENDS; i++) {
        writeU8(s, getU8(world.social.friendStrength, frBase + i));
      }
      const rBase = rawId * MAX_SOCIAL_RIVALS;
      for (let i = 0; i < MAX_SOCIAL_RIVALS; i++) {
        writeU32(s, getU32(world.social.rivals, rBase + i));
      }
    }
  });

  writeTlvSection(w, SectionTag.HAZARDS, (s) => {
    const { hazards } = world;
    const activeGas = [...hazards.activeGasChunks].sort((a, b) => a - b);
    writeU32(s, activeGas.length);
    for (const ci of activeGas) {
      writeU32(s, ci);
    }
    const gasChunkKeys = [...hazards.gasChunks.keys()].sort((a, b) => a - b);
    writeU32(s, gasChunkKeys.length);
    for (const ci of gasChunkKeys) {
      const buf = hazards.gasChunks.get(ci);
      if (buf === undefined) continue;
      writeU32(s, ci);
      let nonZero = 0;
      for (let i = 0; i < CHUNK_VOLUME; i++) {
        if ((buf.gasDensity[i] ?? 0) > 0) nonZero++;
      }
      writeU32(s, nonZero);
      for (let i = 0; i < CHUNK_VOLUME; i++) {
        const d = buf.gasDensity[i] ?? 0;
        if (d > 0) {
          writeU32(s, i);
          writeU8(s, buf.gasType[i] ?? 0);
          writeU8(s, d);
        }
      }
    }
    const fireKeys = [...hazards.activeFires.keys()].sort((a, b) => a - b);
    writeU32(s, fireKeys.length);
    for (const tIdx of fireKeys) {
      writeU32(s, tIdx);
      writeU32(s, hazards.activeFires.get(tIdx) ?? 0);
    }
    const roofKeys = [...hazards.stressedRoofs.keys()].sort((a, b) => a - b);
    writeU32(s, roofKeys.length);
    for (const tIdx of roofKeys) {
      const e = hazards.stressedRoofs.get(tIdx);
      if (e === undefined) continue;
      writeU32(s, tIdx);
      writeU32(s, e.collapseAtTick);
      writeU32(s, e.span);
      writeU32(s, e.ceilingMaterialId);
      writeU32(s, e.lastWarnTick);
    }
    const seepKeys = [...hazards.seepingBarriers.keys()].sort((a, b) => a - b);
    writeU32(s, seepKeys.length);
    for (const tIdx of seepKeys) {
      const e = hazards.seepingBarriers.get(tIdx);
      if (e === undefined) continue;
      writeU32(s, tIdx);
      writeU8(s, e.headPressure);
      writeU32(s, e.ruptureAtTick);
      writeU8(s, e.liquidKind);
      writeU32(s, e.sourceTile);
    }
    const foulKeys = [...hazards.foulWaterTiles].sort((a, b) => a - b);
    writeU32(s, foulKeys.length);
    for (const tIdx of foulKeys) {
      writeU32(s, tIdx);
    }
    const wokenKeys = [...hazards.acousticallyWokenUnits.keys()].sort((a, b) => a - b);
    writeU32(s, wokenKeys.length);
    for (const uId of wokenKeys) {
      const e = hazards.acousticallyWokenUnits.get(uId);
      if (e === undefined) continue;
      writeU32(s, uId);
      writeU32(s, e.targetTile);
      writeU32(s, e.wokenAtTick);
      writeU32(s, e.expiresAtTick);
    }
  });

  writeTlvSection(w, SectionTag.TRADE, (s) => {
    const { trade } = world;
    writeU32(s, trade.nextImportOrderId);
    writeI32(s, trade.creditBalance);
    writeU32(s, trade.totalExportsValue);
    writeU32(s, trade.totalImportsValue);
    writeU32(s, trade.totalCaravanSalesTax);
    writeU32(s, trade.autoSettledContractsCount);
    writeU32(s, trade.activeCaravans.length);
    for (const c of trade.activeCaravans) {
      writeU32(s, c.caravanId);
      writeU32(s, c.factionId);
      writeU32(s, c.originNodeId);
      writeU32(s, c.packAnimalUnitIds.length);
      for (const uId of c.packAnimalUnitIds) writeU32(s, uId);
      writeU32(s, c.anchorTile);
      writeU32(s, c.arrivedTick);
      writeU32(s, c.departAtTick);
      writeU32(s, c.treatyModifierBps);
      writeU32(s, c.coinBudget);
      writeU8(s, c.manifestSigned ? 1 : 0);
      writeU32(s, c.brokerUnitId);
      writeU8(s, c.isPilgrim ? 1 : 0);
      writeU8(s, c.settled ? 1 : 0);
      writeU32(s, c.inventory.length);
      for (const item of c.inventory) {
        writeString(s, item.itemCode);
        writeString(s, item.materialCode);
        writeU32(s, item.count);
        writeU32(s, item.baseUnitPrice);
        writeU8(s, item.isExoticLuxury ? 1 : 0);
      }
    }
    const polKeys = [...trade.policiesByClass.keys()].sort();
    writeU32(s, polKeys.length);
    for (const key of polKeys) {
      const p = trade.policiesByClass.get(key);
      if (p === undefined) continue;
      writeString(s, p.itemClass);
      writeU32(s, p.autoExportAbove);
      writeU32(s, p.autoImportBelow);
      writeU32(s, p.maxImportPrice);
      writeU8(s, p.autoApprove ? 1 : 0);
    }
    writeU32(s, trade.importOrders.length);
    for (const ord of trade.importOrders) {
      writeU32(s, ord.orderId);
      writeString(s, ord.itemCode);
      writeU32(s, ord.count);
      writeU32(s, ord.maxUnitPrice);
      writeU32(s, ord.bonusBps);
      writeU32(s, ord.createdTick);
      writeU8(s, ord.fulfilled ? 1 : 0);
    }
  });

  writeTlvSection(w, SectionTag.RELIGION_AND_JUSTICE, (s) => {
    const { religion, justice } = world;
    writeString(s, religion.pantheonName);
    writeU32(s, religion.aspects.length);
    for (const a of religion.aspects) {
      writeString(s, a.kind);
      writeString(s, a.name);
      writeString(s, a.myth);
      writeString(s, a.sacredMaterialCode);
      writeU32(s, a.devotionScore);
      writeU32(s, a.violationsCount);
      writeU32(s, a.lastEvaluatedTick);
    }
    writeU32(s, religion.templeTreasury);
    writeU32(s, religion.altarCount);
    writeU32(s, religion.reliquaryCount);
    writeU32(s, religion.desecrationCount);
    writeU8(s, religion.hellCultActive ? 1 : 0);
    writeU32(s, religion.totalTithesCollected);
    writeU32(s, religion.totalFuneralsOfficiated);
    writeU32(s, religion.lastPilgrimPulseTick);
    const deadKeys = [...religion.unburiedDead.keys()].sort((a, b) => a - b);
    writeU32(s, deadKeys.length);
    for (const deadId of deadKeys) {
      const e = religion.unburiedDead.get(deadId);
      if (e === undefined) continue;
      writeU32(s, e.unitId);
      writeU32(s, e.tileIndex);
      writeU32(s, e.diedAtTick);
      writeU8(s, e.buried ? 1 : 0);
      writeU8(s, e.penalized ? 1 : 0);
      writeU32(s, e.funeralJobId);
    }
    const blessKeys = [...religion.squadBlessUntilTick.keys()].sort((a, b) => a - b);
    writeU32(s, blessKeys.length);
    for (const sqId of blessKeys) {
      writeU32(s, sqId);
      writeU32(s, religion.squadBlessUntilTick.get(sqId) ?? 0);
    }

    writeU32(s, justice.totalFinesCollected);
    writeU32(s, justice.totalInfiltratorsExposed);
    const recKeys = [...justice.recordsByUnit.keys()].sort((a, b) => a - b);
    writeU32(s, recKeys.length);
    for (const uId of recKeys) {
      const rec = justice.recordsByUnit.get(uId);
      if (rec === undefined) continue;
      writeU32(s, rec.unitId);
      writeString(s, rec.reason);
      writeU32(s, rec.fineTotal);
      writeU32(s, rec.finePaid);
      writeU32(s, rec.garnishBps);
      writeU32(s, rec.penalHaulsRemaining);
      writeU32(s, rec.issuedTick);
    }
    const infKeys = [...justice.infiltrators.keys()].sort((a, b) => a - b);
    writeU32(s, infKeys.length);
    for (const infId of infKeys) {
      const inf = justice.infiltrators.get(infId);
      if (inf === undefined) continue;
      writeU32(s, inf.unitId);
      writeU32(s, inf.vipId);
      writeString(s, inf.role);
      writeU32(s, inf.originNodeId);
      writeU8(s, inf.exposed ? 1 : 0);
      writeU32(s, inf.arrivedTick);
      writeU32(s, inf.nextActionTick);
    }
  });

  writeTlvSection(w, SectionTag.MINECARTS, (s) => {
    writeU32(s, world.minecarts.nextRouteId);
    const routeKeys = [...world.minecarts.routes.keys()].sort((a, b) => a - b);
    writeU32(s, routeKeys.length);
    for (const rId of routeKeys) {
      const route = world.minecarts.routes.get(rId);
      if (route === undefined) continue;
      writeU32(s, route.routeId);
      writeU32(s, route.loadingBayId);
      writeU32(s, route.unloadingBayId);
      writeU32(s, route.itemTypeId);
      writeString(s, route.itemTypeCode);
      writeU8(s, route.powered ? 1 : 0);
      writeU32(s, route.ticksPerTile);
      writeU32(s, route.cartCapacity);
      writeU32(s, route.cartItemId);
      writeU32(s, route.cursorIndex);
      writeU8(s, encodeMinecartPhase(route.phase));
      writeU32(s, route.tickCooldown);
      writeU32(s, route.totalDelivered);
      writeU32(s, route.trackTiles.length);
      for (const tileIdx of route.trackTiles) {
        writeU32(s, tileIdx);
      }
      writeU32(s, route.cargo.length);
      for (const entry of route.cargo) {
        writeU32(s, entry.itemTypeId);
        writeU32(s, entry.materialId);
        writeU32(s, entry.count);
        writeU8(s, entry.quality);
        writeU8(s, entry.stockFlags);
      }
    }
  });

  writeTlvSection(w, SectionTag.EMBARK_AND_ANNOUNCEMENTS, (s) => {
    const body = createWriter();
    writeU32(body, world.embarkCenter.x);
    writeU32(body, world.embarkCenter.y);
    writeU32(body, world.embarkCenter.z);
    writeU32(body, world.nextAnnouncementId);
    writeU32(body, world.announcements.length);
    for (const ann of world.announcements) {
      writeU32(body, ann.id);
      writeU32(body, ann.tick);
      writeU8(body, ann.severity === "ALERT" ? 2 : ann.severity === "WARN" ? 1 : 0);
      writeString(body, ann.category);
      writeString(body, ann.text);
      const flags =
        (ann.x !== undefined ? 1 : 0) |
        (ann.y !== undefined ? 2 : 0) |
        (ann.z !== undefined ? 4 : 0) |
        (ann.entityId !== undefined ? 8 : 0);
      writeU8(body, flags);
      if (ann.x !== undefined) writeI32(body, ann.x);
      if (ann.y !== undefined) writeI32(body, ann.y);
      if (ann.z !== undefined) writeI32(body, ann.z);
      if (ann.entityId !== undefined) writeI32(body, ann.entityId);
    }
    const bodyBytes = finishWriter(body);
    let checksum = 0x811c9dc5 >>> 0;
    for (let i = 0; i < bodyBytes.byteLength; i++) {
      checksum ^= bodyBytes[i] ?? 0;
      checksum = Math.imul(checksum, 0x01000193) >>> 0;
    }
    writeBytes(s, bodyBytes);
    writeU32(s, checksum);
  });

  return finishWriter(w);
}

export function deserializeWorld(bytes: Uint8Array, raws: RawRegistry): WorldState {
  const r = createReader(bytes);
  const m0 = readU8(r);
  const m1 = readU8(r);
  const m2 = readU8(r);
  const m3 = readU8(r);
  if (m0 !== SAVE_MAGIC_0 || m1 !== SAVE_MAGIC_1 || m2 !== SAVE_MAGIC_2 || m3 !== SAVE_MAGIC_3) {
    throw new Error("Invalid Adit save file magic header");
  }
  const schemaVersion = readU32(r);
  if (schemaVersion !== SIM_SCHEMA_VERSION) {
    throw new Error(
      `Unsupported Adit save schemaVersion ${schemaVersion} (expected ${SIM_SCHEMA_VERSION})`,
    );
  }
  const expectedHashHex = new TextDecoder().decode(readBytes(r, 16));

  let tick = 0;
  let width = 0;
  let height = 0;
  let depth = 0;
  const sections = new Map<number, Uint8Array>();

  while (r.offset < r.bytes.byteLength) {
    const tag = readU8(r);
    const len = readU32(r);
    const payload = readBytes(r, len);
    sections.set(tag, payload);
  }

  const metaBytes = sections.get(SectionTag.META);
  if (metaBytes === undefined) throw new Error("Save missing META section");
  {
    const mr = createReader(metaBytes);
    tick = readU32(mr);
    width = readU32(mr);
    height = readU32(mr);
    depth = readU32(mr);
  }

  const prngBytes = sections.get(SectionTag.PRNG);
  if (prngBytes === undefined || prngBytes.byteLength !== 16) {
    throw new Error("Save missing or corrupt PRNG section");
  }
  const prngAligned = new Uint8Array(16);
  prngAligned.set(prngBytes);
  const prngWords = new Uint32Array(prngAligned.buffer);

  const grid = createVoxelGrid(width, height, depth);
  const chunkSpecMap = new Map<string, (typeof CHUNK_COLUMN_SPECS)[number]>(
    CHUNK_COLUMN_SPECS.map((s) => [s.name, s]),
  );
  const chunksBytes = sections.get(SectionTag.CHUNKS);
  if (chunksBytes === undefined) throw new Error("Save missing CHUNKS section");
  {
    const cr = createReader(chunksBytes);
    const chunkCount = readU32(cr);
    const colCount = readU32(cr);
    if (chunkCount !== grid.chunks.length) {
      throw new Error(`Chunk count mismatch in save (${chunkCount} !== ${grid.chunks.length})`);
    }
    for (let ci = 0; ci < chunkCount; ci++) {
      const chunk = grid.chunks[ci];
      if (chunk === undefined) throw new Error(`Missing target chunk ${ci}`);
      for (let ki = 0; ki < colCount; ki++) {
        const name = readString(cr);
        const tag = readU8(cr);
        const dataLen = readU32(cr);
        const data = readBytes(cr, dataLen);
        const spec = chunkSpecMap.get(name);
        if (spec === undefined) continue;
        if (dtypeTag(spec.dtype) !== tag || !isValidColumnLength(spec.dtype, dataLen)) {
          throw new Error(`Corrupt chunk column "${name}"`);
        }
        copyBytesIntoColumn(chunk, spec, data);
      }
    }
  }

  const regions = createRegionIndex(grid.tileCount);
  const regSection = sections.get(SectionTag.REGIONS);
  if (regSection === undefined) throw new Error("Save missing REGIONS section");
  {
    const rr = createReader(regSection);
    regions.nextRegionId = readU32(rr);
    const regByteLen = readU32(rr);
    if (regByteLen !== regions.regionIdByTile.byteLength) {
      throw new Error("Region buffer size mismatch in save");
    }
    const rawReg = readBytes(rr, regByteLen);
    new Uint8Array(regions.regionIdByTile.buffer).set(rawReg);
    for (let i = 0; i < grid.tileCount; i++) {
      const rid = asRegionId(getU32(regions.regionIdByTile, i));
      if (rid !== 0) {
        regions.regionSizes.set(rid, (regions.regionSizes.get(rid) ?? 0) + 1);
      }
    }
  }

  const readStore = <
    const Specs extends readonly {
      readonly name: string;
      readonly dtype: "u8" | "u16" | "u32" | "i32";
    }[],
  >(
    sr: ByteReader,
    specs: Specs,
    label: string,
  ) => {
    const capacity = readU32(sr);
    const nextId = readU32(sr);
    const colCount = readU32(sr);
    const actualCap = Math.max(capacity, nextId + 1);
    const columns = allocateColumnsFromSpecs(specs, actualCap);
    const specMap = new Map(specs.map((s) => [s.name, s]));
    for (let ki = 0; ki < colCount; ki++) {
      const name = readString(sr);
      const dtype = readU8(sr);
      const dataLen = readU32(sr);
      const data = readBytes(sr, dataLen);
      const spec = specMap.get(name);
      if (spec === undefined) continue;
      if (dtypeTag(spec.dtype) !== dtype || !isValidColumnLength(spec.dtype, dataLen)) {
        throw new Error(`Corrupt ${label} column "${name}"`);
      }
      copyBytesIntoColumn(columns, spec, data);
    }
    return { capacity: actualCap, nextId, columns };
  };

  const readStoreSection = <
    const Specs extends readonly {
      readonly name: string;
      readonly dtype: "u8" | "u16" | "u32" | "i32";
    }[],
  >(
    tag: number,
    specs: Specs,
    label: string,
  ) => {
    const secBytes = sections.get(tag);
    if (secBytes === undefined) throw new Error(`Save missing ${label} section`);
    return readStore(createReader(secBytes), specs, label);
  };

  const unitsData = readStoreSection(SectionTag.UNITS, UNIT_COLUMN_SPECS, "UNITS");
  const itemsData = readStoreSection(SectionTag.ITEMS, ITEM_COLUMN_SPECS, "ITEMS");
  const jobsBytes = sections.get(SectionTag.JOBS);
  if (jobsBytes === undefined) throw new Error("Save missing JOBS section");
  const jr = createReader(jobsBytes);
  const jobsBase = readStore(jr, JOB_COLUMN_SPECS, "JOBS");
  const jobExtraInputs = new Map<JobId, ItemId[]>();
  {
    const extraCount = readU32(jr);
    for (let i = 0; i < extraCount; i++) {
      const jId = asJobId(readU32(jr));
      const len = readU32(jr);
      const list: ItemId[] = [];
      for (let j = 0; j < len; j++) list.push(asItemId(readU32(jr)));
      jobExtraInputs.set(jId, list);
    }
  }

  const placement = createPlacementTable(itemsData.capacity);
  const placeSection = sections.get(SectionTag.PLACEMENT);
  if (placeSection === undefined) throw new Error("Save missing PLACEMENT section");
  {
    const pr = createReader(placeSection);
    const itemNextId = readU32(pr);
    for (let rawId = 1; rawId < itemNextId; rawId++) {
      const itemId = asItemId(rawId);
      const kind = readU8(pr) as LocationKind;
      const target = readI32(pr);
      const itemTypeId = asItemTypeId(itemsData.columns.itemTypeId[itemId] ?? 0);
      if (kind === LocationKind.ON_TILE) {
        placeItemOnTile(
          placement,
          itemId,
          itemTypeId,
          asTileIndex(target),
          asRegionId(0),
          asRegionId(0),
          true,
        );
      } else if (kind === LocationKind.IN_CONTAINER) {
        placeItemInContainer(placement, itemId, itemTypeId, asItemId(target), asRegionId(0));
      } else if (kind === LocationKind.HELD_BY_UNIT) {
        placeItemHeldByUnit(placement, itemId, itemTypeId, asUnitId(target), asRegionId(0));
      } else if (kind === LocationKind.EQUIPPED_BY_UNIT) {
        placeItemEquippedByUnit(placement, itemId, itemTypeId, asUnitId(target), asRegionId(0));
      }
    }
    const freeCount = readU32(pr);
    for (let i = 0; i < freeCount; i++) {
      const itemTypeId = asItemTypeId(readU32(pr));
      const regionId = asRegionId(readU32(pr));
      const itemId = asItemId(readU32(pr));
      addFreeItemToIndex(placement, itemId, itemTypeId, regionId);
    }
  }

  const reservations = createReservationTable();
  const resSection = sections.get(SectionTag.RESERVATIONS);
  if (resSection === undefined) throw new Error("Save missing RESERVATIONS section");
  {
    const rr = createReader(resSection);
    const count = readU32(rr);
    for (let i = 0; i < count; i++) {
      const jobId = asJobId(readU32(rr));
      const kind = readU8(rr) as ResourceKind;
      const id = readU32(rr);
      reserveResource(reservations, jobId, kind, id);
    }
    const partialCount = readU32(rr);
    for (let i = 0; i < partialCount; i++) {
      const jobId = asJobId(readU32(rr));
      const itemId = asItemId(readU32(rr));
      const qty = readU32(rr);
      if (itemId <= 0 || itemId >= itemsData.nextId) {
        throw new Error(`Out-of-bounds partial reservation itemId ${itemId}`);
      }
      const stackCount = getU32(itemsData.columns.count, itemId);
      if (!reserveItemPartial(reservations, jobId, itemId, qty, stackCount)) {
        throw new Error(`Invalid partial reservation (job=${jobId}, item=${itemId}, qty=${qty})`);
      }
    }
    if (rr.offset !== rr.bytes.byteLength) {
      throw new Error(
        `Unexpected trailing bytes in RESERVATIONS section (${rr.bytes.byteLength - rr.offset})`,
      );
    }
  }

  const paths = new Map<UnitId, TileIndex[]>();
  const pathSection = sections.get(SectionTag.PATHS);
  if (pathSection === undefined) throw new Error("Save missing PATHS section");
  {
    const pr = createReader(pathSection);
    const count = readU32(pr);
    for (let i = 0; i < count; i++) {
      const uid = asUnitId(readU32(pr));
      const len = readU32(pr);
      const list: TileIndex[] = [];
      for (let j = 0; j < len; j++) list.push(asTileIndex(readU32(pr)));
      paths.set(uid, list);
    }
  }

  const designatedTiles = new Set<TileIndex>();
  const desigSection = sections.get(SectionTag.DESIGNATIONS);
  if (desigSection === undefined) throw new Error("Save missing DESIGNATIONS section");
  {
    const dr = createReader(desigSection);
    const count = readU32(dr);
    for (let i = 0; i < count; i++) {
      const tileIdx = asTileIndex(readU32(dr));
      const flag = readU8(dr) as DesignationFlag;
      setTileDesignationAt(grid, tileIdx, flag);
      designatedTiles.add(tileIdx);
    }
  }

  // Stockpiles
  const spBytes = sections.get(SectionTag.STOCKPILES);
  if (spBytes === undefined) throw new Error("Save missing STOCKPILES section");
  const spr = createReader(spBytes);
  const spBase = readStore(spr, STOCKPILE_COLUMN_SPECS, "STOCKPILES");
  const tilesByStockpile = new Map<ReturnType<typeof asStockpileId>, Set<TileIndex>>();
  const stockpileByTile = new Map<TileIndex, ReturnType<typeof asStockpileId>>();
  const filtersByStockpile = new Map<ReturnType<typeof asStockpileId>, StockpileFilter>();
  {
    const spCount = readU32(spr);
    for (let i = 0; i < spCount; i++) {
      const spId = asStockpileId(readU32(spr));
      const tCount = readU32(spr);
      const set = new Set<TileIndex>();
      for (let j = 0; j < tCount; j++) {
        const t = asTileIndex(readU32(spr));
        set.add(t);
        stockpileByTile.set(t, spId);
      }
      tilesByStockpile.set(spId, set);
    }
    const fCount = readU32(spr);
    for (let i = 0; i < fCount; i++) {
      const spId = asStockpileId(readU32(spr));
      const presetCode = readString(spr) as StockpilePresetCode;
      const itemLen = readU32(spr);
      const allowedItemTypes = new Set<ItemTypeId>();
      for (let j = 0; j < itemLen; j++) allowedItemTypes.add(asItemTypeId(readU32(spr)));
      const matLen = readU32(spr);
      const allowedMaterialClasses = new Set<MaterialClass>();
      for (let j = 0; j < matLen; j++) {
        allowedMaterialClasses.add(readString(spr) as MaterialClass);
      }
      filtersByStockpile.set(spId, { presetCode, allowedItemTypes, allowedMaterialClasses });
    }
  }

  // Zones
  const zBytes = sections.get(SectionTag.ZONES);
  if (zBytes === undefined) throw new Error("Save missing ZONES section");
  const zr = createReader(zBytes);
  const zBase = readStore(zr, ZONE_COLUMN_SPECS, "ZONES");
  const tilesByZone = new Map<ReturnType<typeof asZoneId>, Set<TileIndex>>();
  const zonesByTile = new Map<TileIndex, Set<ReturnType<typeof asZoneId>>>();
  {
    const zCount = readU32(zr);
    for (let i = 0; i < zCount; i++) {
      const zId = asZoneId(readU32(zr));
      const tCount = readU32(zr);
      const set = new Set<TileIndex>();
      for (let j = 0; j < tCount; j++) {
        const t = asTileIndex(readU32(zr));
        set.add(t);
        let tz = zonesByTile.get(t);
        if (tz === undefined) {
          tz = new Set();
          zonesByTile.set(t, tz);
        }
        tz.add(zId);
      }
      tilesByZone.set(zId, set);
    }
  }

  // Buildings
  const bBytes = sections.get(SectionTag.BUILDINGS);
  if (bBytes === undefined) throw new Error("Save missing BUILDINGS section");
  const br = createReader(bBytes);
  const bBase = readStore(br, BUILDING_COLUMN_SPECS, "BUILDINGS");
  const buildingByTile = new Map<TileIndex, ReturnType<typeof asBuildingId>>();
  for (let rawId = 1; rawId < bBase.nextId; rawId++) {
    const bId = asBuildingId(rawId);
    if ((bBase.columns.alive[bId] ?? 0) === 0) continue;
    const ox = bBase.columns.originX[bId] ?? 0;
    const oy = bBase.columns.originY[bId] ?? 0;
    const oz = bBase.columns.originZ[bId] ?? 0;
    const w = bBase.columns.width[bId] ?? 0;
    const h = bBase.columns.height[bId] ?? 0;
    for (let dy = 0; dy < h; dy++) {
      for (let dx = 0; dx < w; dx++) {
        const idx = asTileIndex(ox + dx + (oy + dy) * width + oz * width * height);
        buildingByTile.set(idx, bId);
      }
    }
  }
  const reactionQueues = new Map<ReturnType<typeof asBuildingId>, WorkshopReactionTask[]>();
  {
    const rqCount = readU32(br);
    for (let i = 0; i < rqCount; i++) {
      const bId = asBuildingId(readU32(br));
      const len = readU32(br);
      const list: WorkshopReactionTask[] = [];
      for (let j = 0; j < len; j++) {
        list.push({
          reactionId: asReactionId(readU32(br)),
          repeat: readU8(br) === 1,
          workOrderId: asWorkOrderId(readU32(br)),
        });
      }
      reactionQueues.set(bId, list);
    }
  }

  // WorkOrders
  const woBytes = sections.get(SectionTag.WORK_ORDERS);
  if (woBytes === undefined) throw new Error("Save missing WORK_ORDERS section");
  const wor = createReader(woBytes);
  const woNextId = readU32(wor);
  const woEntries = new Map<ReturnType<typeof asWorkOrderId>, WorkOrderEntry>();
  {
    const woCount = readU32(wor);
    for (let i = 0; i < woCount; i++) {
      const id = asWorkOrderId(readU32(wor));
      const alive = readU8(wor) === 1;
      const enabled = readU8(wor) === 1;
      const reactionId = asReactionId(readU32(wor));
      const batchSize = readU32(wor);
      const cLen = readU32(wor);
      const conditions: WorkOrderCondition[] = [];
      for (let j = 0; j < cLen; j++) {
        const itemTypeId = asItemTypeId(readU32(wor));
        const op = readString(wor) as WorkOrderConditionOp;
        const threshold = readI32(wor);
        conditions.push({ itemTypeId, op, threshold });
      }
      woEntries.set(id, { id, alive, enabled, reactionId, batchSize, conditions });
    }
  }

  // Fluids & temperature
  const ftBytes = sections.get(SectionTag.FLUIDS_AND_TEMP);
  if (ftBytes === undefined) throw new Error("Save missing FLUIDS_AND_TEMP section");
  const ftr = createReader(ftBytes);
  const activeFluidChunks = new Set<number>();
  const afcLen = readU32(ftr);
  for (let i = 0; i < afcLen; i++) activeFluidChunks.add(readU32(ftr));
  const activeTempTiles = new Set<TileIndex>();
  const attLen = readU32(ftr);
  for (let i = 0; i < attLen; i++) activeTempTiles.add(asTileIndex(readU32(ftr)));
  const fluidEndpoints = new Map<TileIndex, FluidEndpoint>();
  const epLen = readU32(ftr);
  for (let i = 0; i < epLen; i++) {
    const ti = asTileIndex(readU32(ftr));
    const kind = readU8(ftr) as Exclude<LiquidKind, 0>;
    const mode = readString(ftr) as "SOURCE" | "DRAIN";
    fluidEndpoints.set(ti, { kind, mode });
  }
  const surfaceFreezeActive = readU8(ftr) === 1;

  // Links
  const linksBytes = sections.get(SectionTag.LINKS);
  if (linksBytes === undefined) throw new Error("Save missing LINKS section");
  const lr = createReader(linksBytes);
  const links = createLinkTable();
  const trigCount = readU32(lr);
  for (let i = 0; i < trigCount; i++) {
    const trigId = asBuildingId(readU32(lr));
    const tLen = readU32(lr);
    for (let j = 0; j < tLen; j++) {
      addMechanismLink(links, trigId, asBuildingId(readU32(lr)));
    }
  }
  const pendingLen = readU32(lr);
  for (let i = 0; i < pendingLen; i++) {
    const targetId = asBuildingId(readU32(lr));
    const executeTick = readU32(lr);
    const desiredState = readI32(lr);
    links.pendingToggles.push({ targetId, executeTick, desiredState });
  }

  // Squads
  const sqBytes = sections.get(SectionTag.SQUADS);
  if (sqBytes === undefined) throw new Error("Save missing SQUADS section");
  const sqr = createReader(sqBytes);
  const squads = createSquadStore();
  squads.nextId = readU32(sqr);
  const sqCount = readU32(sqr);
  for (let i = 0; i < sqCount; i++) {
    const id = asSquadId(readU32(sqr));
    const alive = readU8(sqr) === 1;
    const name = readString(sqr);
    const schedule = readString(sqr) as SquadSchedule;
    const hasStation = readU8(sqr) === 1;
    const stationTile = hasStation ? asTileIndex(readU32(sqr)) : null;
    const mLen = readU32(sqr);
    const memberIds: UnitId[] = [];
    for (let j = 0; j < mLen; j++) memberIds.push(asUnitId(readU32(sqr)));
    const uLen = readU32(sqr);
    const uniform: UniformSlotSpec[] = [];
    for (let j = 0; j < uLen; j++) {
      const itemTypeId = asItemTypeId(readU32(sqr));
      const hasMat = readU8(sqr) === 1;
      const materialId = hasMat ? asMaterialId(readU32(sqr)) : undefined;
      uniform.push({
        itemTypeId,
        ...(materialId !== undefined ? { materialId } : {}),
      });
    }
    const leaderUnitId = asUnitId(readU32(sqr));
    const leash = readString(sqr) as EngagementLeash;
    const leashRadius = readU32(sqr);
    const formation = readString(sqr) as FormationKind;
    const facingDx = readI32(sqr);
    const facingDy = readI32(sqr);
    const nextThinkTick = readU32(sqr);
    const focusTargetId = asUnitId(readU32(sqr));
    const alerted = readU8(sqr) === 1;
    const rotateFatigueThreshold = readU32(sqr);
    const rotateWoundedRatioPct = readU32(sqr);
    const reserveSquadId = asSquadId(readU32(sqr));
    const slotCount = readU32(sqr);
    const slotAssignments = new Map<UnitId, TileIndex>();
    for (let j = 0; j < slotCount; j++) {
      slotAssignments.set(asUnitId(readU32(sqr)), asTileIndex(readU32(sqr)));
    }
    const roleCount = readU32(sqr);
    const roleAssignments = new Map<UnitId, SquadRole>();
    for (let j = 0; j < roleCount; j++) {
      roleAssignments.set(asUnitId(readU32(sqr)), readString(sqr) as SquadRole);
    }
    const entry: SquadEntry = {
      id,
      alive,
      name,
      schedule,
      stationTile,
      memberIds,
      uniform,
      leaderUnitId,
      leash,
      leashRadius,
      formation,
      facingDx,
      facingDy,
      nextThinkTick,
      focusTargetId,
      slotAssignments,
      roleAssignments,
      reservePolicy: {
        rotateFatigueThreshold,
        rotateWoundedRatioPct,
        reserveSquadId,
      },
      alerted,
    };
    squads.entries.set(id, entry);
  }

  // Relations
  const relations = createRelationTable();
  const relBytes = sections.get(SectionTag.RELATIONS);
  if (relBytes === undefined) throw new Error("Save missing RELATIONS section");
  {
    const rr = createReader(relBytes);
    relations.nextId = readU32(rr);
    const relCount = readU32(rr);
    for (let i = 0; i < relCount; i++) {
      const id = asRelationId(readU32(rr));
      const alive = readU8(rr) === 1;
      const kind = readString(rr) as RelationKind;
      const actorUnitId = asUnitId(readU32(rr));
      const targetKind = readString(rr);
      let target: RelationTarget;
      if (targetKind === "UNIT") {
        target = { kind: "UNIT", unitId: asUnitId(readU32(rr)) };
      } else {
        const laborBit = readU32(rr);
        const zMin = readI32(rr);
        const zMax = readI32(rr);
        const hasZone = readU8(rr) === 1;
        const zoneId = hasZone ? asZoneId(readU32(rr)) : undefined;
        target = {
          kind: "ROLE_IN_ZONE",
          laborBit,
          zMin,
          zMax,
          ...(zoneId !== undefined ? { zoneId } : {}),
        };
      }
      const leashTiles = readU32(rr);
      const alertSquadId = asSquadId(readU32(rr));
      const alertAction = readString(rr) as AlertAction;
      const requireWarhornCrossZ = readU8(rr) === 1;
      const supplyItemCode = readString(rr);
      const hasWatch = readU8(rr) === 1;
      const watchTile = hasWatch ? asTileIndex(readU32(rr)) : null;
      const lastTriggeredTick = readI32(rr);
      const activeShiftOwner = asUnitId(readU32(rr));
      insertRelationEntry(relations, {
        id,
        alive,
        kind,
        actorUnitId,
        target,
        leashTiles,
        alertSquadId,
        alertAction,
        requireWarhornCrossZ,
        supplyItemCode,
        watchTile,
        lastTriggeredTick,
        activeShiftOwner,
      });
    }
  }

  // Tactical / Siege / Influence / Hazard Memory
  const tactical = createTacticalState();
  const tacBytes = sections.get(SectionTag.TACTICAL_SIEGE);
  if (tacBytes === undefined) throw new Error("Save missing TACTICAL_SIEGE section");
  {
    const tr = createReader(tacBytes);
    tactical.lastInfluenceTick = readI32(tr);
    tactical.nextSiegeId = readU32(tr);
    const siegeCount = readU32(tr);
    for (let i = 0; i < siegeCount; i++) {
      const id = readU32(tr);
      const armyId = readU32(tr);
      const factionId = readU32(tr);
      const phase = readString(tr) as SiegePhase;
      const objective = readString(tr) as SiegeObjectiveKind;
      const weaponTier = readString(tr) as "CRUDE" | "IRON" | "STEEL";
      const armorCoveragePct = readU32(tr);
      const supplyIntegrityPct = readU32(tr);
      const generalUnitId = asUnitId(readU32(tr));
      const initialStrength = readU32(tr);
      const casualties = readU32(tr);
      const morale = readU32(tr);
      const phaseEnteredTick = readU32(tr);
      const nextThinkTick = readU32(tr);
      const retreatTile = asTileIndex(readU32(tr));
      const targetVipUnitId = asUnitId(readU32(tr));
      const mLen = readU32(tr);
      const memberIds: UnitId[] = [];
      for (let j = 0; j < mLen; j++) memberIds.push(asUnitId(readU32(tr)));
      const scLen = readU32(tr);
      const scoutIds: UnitId[] = [];
      for (let j = 0; j < scLen; j++) scoutIds.push(asUnitId(readU32(tr)));
      const spLen = readU32(tr);
      const sapperIds: UnitId[] = [];
      for (let j = 0; j < spLen; j++) sapperIds.push(asUnitId(readU32(tr)));
      const lcLen = readU32(tr);
      const lostContactTiles: TileIndex[] = [];
      for (let j = 0; j < lcLen; j++) lostContactTiles.push(asTileIndex(readU32(tr)));
      const sg: SiegeGroup = {
        id,
        armyId,
        factionId,
        phase,
        objective,
        weaponTier,
        armorCoveragePct,
        supplyIntegrityPct,
        generalUnitId,
        initialStrength,
        casualties,
        morale,
        phaseEnteredTick,
        nextThinkTick,
        retreatTile,
        targetVipUnitId,
        memberIds,
        scoutIds,
        sapperIds,
        lostContactTiles,
      };
      tactical.sieges.set(id, sg);
    }
    const hazFacCount = readU32(tr);
    for (let i = 0; i < hazFacCount; i++) {
      const fId = readU32(tr);
      const tCount = readU32(tr);
      const mem = new Map<TileIndex, number>();
      for (let j = 0; j < tCount; j++) {
        mem.set(asTileIndex(readU32(tr)), readU32(tr));
      }
      tactical.hazardMemoryByFaction.set(fId, mem);
    }
    const readThreatChunks = (target: Map<number, Uint16Array>): void => {
      const cCount = readU32(tr);
      for (let i = 0; i < cCount; i++) {
        const ci = readU32(tr);
        const nonZero = readU32(tr);
        const buf = new Uint16Array(CHUNK_VOLUME);
        for (let j = 0; j < nonZero; j++) {
          const offset = readU32(tr);
          const val = readU32(tr);
          if (offset < CHUNK_VOLUME) buf[offset] = val;
        }
        target.set(ci, buf);
      }
    };
    readThreatChunks(tactical.citizenThreatChunks);
    readThreatChunks(tactical.hostileThreatChunks);
  }

  // Economy & renown
  const econBytes = sections.get(SectionTag.ECONOMY);
  if (econBytes === undefined) throw new Error("Save missing ECONOMY section");
  const er = createReader(econBytes);
  const fortressRenown = readI32(er);
  const economy = createEconomyState();
  economy.fortressTreasury = readI32(er);
  economy.salesTaxCollected = readI32(er);
  economy.rentCollected = readI32(er);
  economy.coinHaulJobsCount = readU32(er);
  economy.policy.enabled = readU8(er) === 1;
  economy.policy.autoActivate = readU8(er) === 1;
  economy.policy.autoActivateMinPop = readU32(er);
  economy.policy.wageByLaborTier.BASIC = readI32(er);
  economy.policy.wageByLaborTier.SKILLED = readI32(er);
  economy.policy.wageByLaborTier.EXPERT = readI32(er);
  economy.policy.salesTaxBps = readI32(er);
  economy.policy.rentTaxBps = readI32(er);
  economy.policy.nobleStipend = readI32(er);
  economy.policy.soldierStipend = readI32(er);

  // Thoughts & moods/artifacts
  const tmBytes = sections.get(SectionTag.THOUGHTS_AND_MOODS);
  if (tmBytes === undefined) throw new Error("Save missing THOUGHTS_AND_MOODS section");
  const tmr = createReader(tmBytes);
  const thoughts = createThoughtStore(unitsData.capacity);
  const savedUnitCount = readU32(tmr);
  for (let u = 0; u < savedUnitCount; u++) {
    thoughts.writeCursor[u] = readU8(tmr);
    const base = u * THOUGHT_RING_CAPACITY;
    for (let s = 0; s < THOUGHT_RING_CAPACITY; s++) {
      thoughts.kind[base + s] = readU8(tmr);
      thoughts.delta[base + s] = readI32(tmr);
      thoughts.ticksRemaining[base + s] = readU32(tmr);
    }
  }
  const moods = createMoodAndArtifactStore();
  const reqCount = readU32(tmr);
  for (let i = 0; i < reqCount; i++) {
    const uid = asUnitId(readU32(tmr));
    const tagLen = readU32(tmr);
    const tags: string[] = [];
    for (let j = 0; j < tagLen; j++) tags.push(readString(tmr));
    moods.requestsByUnit.set(uid, tags);
  }
  moods.nextArtifactId = readU32(tmr);
  const artCount = readU32(tmr);
  for (let i = 0; i < artCount; i++) {
    const entry: ArtifactEntry = {
      id: readU32(tmr),
      name: readString(tmr),
      itemId: asItemId(readU32(tmr)),
      creatorUnitId: asUnitId(readU32(tmr)),
      materialId: asMaterialId(readU32(tmr)),
      createdTick: readU32(tmr),
      renownValue: readI32(tmr),
    };
    moods.artifacts.push(entry);
  }

  // Constructions (Phase 7 V6)
  const constBytes = sections.get(SectionTag.CONSTRUCTIONS);
  if (constBytes === undefined) throw new Error("Save missing CONSTRUCTIONS section");
  const constructions = new Map<TileIndex, ConstructionPlan>();
  {
    const cr = createReader(constBytes);
    const count = readU32(cr);
    for (let i = 0; i < count; i++) {
      const ti = asTileIndex(readU32(cr));
      if (ti >= grid.tileCount) {
        throw new Error(`TileIndex ${ti} out of bounds in CONSTRUCTIONS section`);
      }
      const kind = readString(cr);
      if (
        kind !== "WALL" &&
        kind !== "FLOOR" &&
        kind !== "STAIR_UP" &&
        kind !== "STAIR_DOWN" &&
        kind !== "STAIR_UP_DOWN"
      ) {
        throw new Error(`Invalid TerrainConstructKind "${kind}" in CONSTRUCTIONS section`);
      }
      const prioritySealByte = readU8(cr);
      if (prioritySealByte > 1) {
        throw new Error(`Invalid prioritySeal byte ${prioritySealByte} in CONSTRUCTIONS section`);
      }
      constructions.set(ti, { kind, prioritySeal: prioritySealByte === 1 });
    }
    if (cr.offset !== cr.bytes.byteLength) {
      throw new Error(
        `Unexpected trailing bytes in CONSTRUCTIONS section (${cr.bytes.byteLength - cr.offset})`,
      );
    }
  }

  // Active aquifer tiles (Phase 7 V6)
  const aqBytes = sections.get(SectionTag.AQUIFERS);
  if (aqBytes === undefined) throw new Error("Save missing AQUIFERS section");
  const activeAquiferTiles = new Set<TileIndex>();
  {
    const ar = createReader(aqBytes);
    const count = readU32(ar);
    for (let i = 0; i < count; i++) {
      const ti = asTileIndex(readU32(ar));
      if (ti >= grid.tileCount) {
        throw new Error(`TileIndex ${ti} out of bounds in AQUIFERS section`);
      }
      activeAquiferTiles.add(ti);
    }
    if (ar.offset !== ar.bytes.byteLength) {
      throw new Error(
        `Unexpected trailing bytes in AQUIFERS section (${ar.bytes.byteLength - ar.offset})`,
      );
    }
  }

  // Breach objectives (Phase 7 V6)
  const breachBytes = sections.get(SectionTag.BREACH_OBJECTIVES);
  if (breachBytes === undefined) throw new Error("Save missing BREACH_OBJECTIVES section");
  {
    const br = createReader(breachBytes);
    tactical.nextBreachId = readU32(br);
    const cautiousByte = readU8(br);
    if (cautiousByte > 1) {
      throw new Error(
        `Invalid cautiousExcavation byte ${cautiousByte} in BREACH_OBJECTIVES section`,
      );
    }
    tactical.cautiousExcavation = cautiousByte === 1;
    const count = readU32(br);
    for (let i = 0; i < count; i++) {
      const id = readU32(br);
      const tile = asTileIndex(readU32(br));
      if (tile >= grid.tileCount) {
        throw new Error(`Breach tile ${tile} out of bounds in BREACH_OBJECTIVES section`);
      }
      const layerRaw = readU8(br);
      if (layerRaw > StratumLayer.HELL) {
        throw new Error(`Invalid stratum layer ${layerRaw} in BREACH_OBJECTIVES section`);
      }
      const layer = layerRaw as StratumLayer;
      const fortRegionId = asRegionId(readU32(br));
      const hasFortSeedByte = readU8(br);
      if (hasFortSeedByte > 1) {
        throw new Error(`Invalid hasFortSeed byte ${hasFortSeedByte} in BREACH_OBJECTIVES section`);
      }
      const fortSeedTile = hasFortSeedByte === 1 ? asTileIndex(readU32(br)) : undefined;
      if (fortSeedTile !== undefined && fortSeedTile >= grid.tileCount) {
        throw new Error(`fortSeedTile ${fortSeedTile} out of bounds in BREACH_OBJECTIVES section`);
      }
      const wildSeedTile = asTileIndex(readU32(br));
      if (wildSeedTile >= grid.tileCount) {
        throw new Error(`wildSeedTile ${wildSeedTile} out of bounds in BREACH_OBJECTIVES section`);
      }
      const hasSquadByte = readU8(br);
      if (hasSquadByte > 1) {
        throw new Error(`Invalid hasSquad byte ${hasSquadByte} in BREACH_OBJECTIVES section`);
      }
      const squadId = hasSquadByte === 1 ? asSquadId(readU32(br)) : null;
      const activeByte = readU8(br);
      if (activeByte > 1) {
        throw new Error(`Invalid active byte ${activeByte} in BREACH_OBJECTIVES section`);
      }
      const active = activeByte === 1;
      const entry: BreachObjective = {
        id,
        tile,
        layer,
        fortRegionId,
        ...(fortSeedTile !== undefined ? { fortSeedTile } : {}),
        wildSeedTile,
        squadId,
        active,
      };
      tactical.breachObjectives.set(id, entry);
    }
    if (br.offset !== br.bytes.byteLength) {
      throw new Error(
        `Unexpected trailing bytes in BREACH_OBJECTIVES section (${br.bytes.byteLength - br.offset})`,
      );
    }
  }

  const surfacePlants = new Map<TileIndex, SurfacePlantEntry>();
  const spSec = sections.get(SectionTag.SURFACE_PLANTS);
  if (spSec !== undefined) {
    const spr = createReader(spSec);
    const plantCount = readU32(spr);
    for (let i = 0; i < plantCount; i++) {
      const ti = asTileIndex(readU32(spr));
      if (ti >= grid.tileCount) {
        throw new Error(`Out-of-bounds tile ${ti} in SURFACE_PLANTS section`);
      }
      const kindByte = readU8(spr);
      if (kindByte !== SurfacePlantKind.TREE && kindByte !== SurfacePlantKind.SHRUB) {
        throw new Error(`Invalid kind ${kindByte} in SURFACE_PLANTS section`);
      }
      const materialId = asMaterialId(readU32(spr));
      const yieldCount = readU8(spr);
      if (yieldCount < 1) {
        throw new Error(`Invalid yieldCount ${yieldCount} in SURFACE_PLANTS section`);
      }
      surfacePlants.set(ti, { kind: kindByte, materialId, yieldCount });
    }
    if (spr.offset !== spr.bytes.byteLength) {
      throw new Error(
        `Unexpected trailing bytes in SURFACE_PLANTS section (${spr.bytes.byteLength - spr.offset})`,
      );
    }
  }

  const stagingTiles = new Map<TileIndex, ConstructionStagingTile>();
  const blSec = sections.get(SectionTag.BULK_LOGISTICS);
  if (blSec !== undefined) {
    const blr = createReader(blSec);
    const stCount = readU32(blr);
    for (let i = 0; i < stCount; i++) {
      const tileIndex = asTileIndex(readU32(blr));
      if (tileIndex >= grid.tileCount) {
        throw new Error(`Out-of-bounds staging tile ${tileIndex} in BULK_LOGISTICS section`);
      }
      const desiredCount = readU32(blr);
      const itemTypeId = asItemTypeId(readU32(blr));
      const bpLen = readU32(blr);
      const blueprintTiles: TileIndex[] = [];
      for (let j = 0; j < bpLen; j++) {
        const bpTile = asTileIndex(readU32(blr));
        if (bpTile >= grid.tileCount) {
          throw new Error(`Out-of-bounds blueprint tile ${bpTile} in BULK_LOGISTICS section`);
        }
        blueprintTiles.push(bpTile);
      }
      stagingTiles.set(tileIndex, { tileIndex, blueprintTiles, desiredCount, itemTypeId });
    }
    if (blr.offset !== blr.bytes.byteLength) {
      throw new Error(
        `Unexpected trailing bytes in BULK_LOGISTICS section (${blr.bytes.byteLength - blr.offset})`,
      );
    }
  }

  let weather: WeatherKind = "CLEAR";
  let festivalTicksRemaining = 0;
  const social = createSocialStore(Math.max(unitsData.capacity, 64));
  const saSec = sections.get(SectionTag.SOCIAL_AND_ATMOSPHERE);
  if (saSec !== undefined) {
    const sar = createReader(saSec);
    weather = codeToWeather(readU8(sar));
    festivalTicksRemaining = readU32(sar);
    const savedCap = readU32(sar);
    const unitCount = readU32(sar);
    const targetCap = Math.max(unitsData.capacity, savedCap, unitCount + 1, 64);
    if (targetCap > social.capacity) {
      social.capacity = targetCap;
      social.family = new Uint32Array(targetCap * MAX_SOCIAL_FAMILY);
      social.friends = new Uint32Array(targetCap * MAX_SOCIAL_FRIENDS);
      social.friendStrength = new Uint8Array(targetCap * MAX_SOCIAL_FRIENDS);
      social.rivals = new Uint32Array(targetCap * MAX_SOCIAL_RIVALS);
    }
    for (let rawId = 0; rawId < unitCount; rawId++) {
      const fBase = rawId * MAX_SOCIAL_FAMILY;
      for (let i = 0; i < MAX_SOCIAL_FAMILY; i++) {
        social.family[fBase + i] = readU32(sar);
      }
      const frBase = rawId * MAX_SOCIAL_FRIENDS;
      for (let i = 0; i < MAX_SOCIAL_FRIENDS; i++) {
        social.friends[frBase + i] = readU32(sar);
      }
      for (let i = 0; i < MAX_SOCIAL_FRIENDS; i++) {
        social.friendStrength[frBase + i] = readU8(sar);
      }
      const rBase = rawId * MAX_SOCIAL_RIVALS;
      for (let i = 0; i < MAX_SOCIAL_RIVALS; i++) {
        social.rivals[rBase + i] = readU32(sar);
      }
    }
    if (sar.offset !== sar.bytes.byteLength) {
      throw new Error(
        `Unexpected trailing bytes in SOCIAL_AND_ATMOSPHERE section (${sar.bytes.byteLength - sar.offset})`,
      );
    }
  }

  const hazards = createHazardState();
  const hazardsPayload = sections.get(SectionTag.HAZARDS);
  if (hazardsPayload !== undefined) {
    const hr = createReader(hazardsPayload);
    const activeGasCount = readU32(hr);
    for (let i = 0; i < activeGasCount; i++) {
      hazards.activeGasChunks.add(readU32(hr));
    }
    const gasChunkCount = readU32(hr);
    for (let i = 0; i < gasChunkCount; i++) {
      const ci = readU32(hr);
      const nonZeroCount = readU32(hr);
      const buf: GasChunkBuffer = {
        gasType: new Uint8Array(CHUNK_VOLUME),
        gasDensity: new Uint8Array(CHUNK_VOLUME),
      };
      for (let j = 0; j < nonZeroCount; j++) {
        const off = readU32(hr);
        if (off >= CHUNK_VOLUME) {
          throw new Error(`Invalid HAZARDS gas offset ${off} (chunk volume ${CHUNK_VOLUME})`);
        }
        const gType = readU8(hr);
        const gDensity = readU8(hr);
        buf.gasType[off] = gType;
        buf.gasDensity[off] = gDensity;
      }
      hazards.gasChunks.set(ci, buf);
    }
    const fireCount = readU32(hr);
    for (let i = 0; i < fireCount; i++) {
      const tIdx = asTileIndex(readU32(hr));
      if (tIdx >= grid.tileCount) {
        throw new Error(
          `Invalid HAZARDS activeFire tileIndex ${tIdx} (tileCount ${grid.tileCount})`,
        );
      }
      const fuel = readU32(hr);
      hazards.activeFires.set(tIdx, fuel);
    }
    const roofCount = readU32(hr);
    for (let i = 0; i < roofCount; i++) {
      const tIdx = asTileIndex(readU32(hr));
      if (tIdx >= grid.tileCount) {
        throw new Error(
          `Invalid HAZARDS stressedRoof tileIndex ${tIdx} (tileCount ${grid.tileCount})`,
        );
      }
      const collapseAtTick = readU32(hr);
      const span = readU32(hr);
      const ceilingMaterialId = asMaterialId(readU32(hr));
      const lastWarnTick = readU32(hr);
      hazards.stressedRoofs.set(tIdx, {
        collapseAtTick,
        span,
        ceilingMaterialId,
        lastWarnTick,
      });
    }
    const seepCount = readU32(hr);
    for (let i = 0; i < seepCount; i++) {
      const tIdx = asTileIndex(readU32(hr));
      if (tIdx >= grid.tileCount) {
        throw new Error(
          `Invalid HAZARDS seepingBarrier tileIndex ${tIdx} (tileCount ${grid.tileCount})`,
        );
      }
      const headPressure = readU8(hr);
      const ruptureAtTick = readU32(hr);
      const liquidKind = readU8(hr) as LiquidKind;
      const sourceTile = asTileIndex(readU32(hr));
      if (sourceTile >= grid.tileCount) {
        throw new Error(
          `Invalid HAZARDS seepingBarrier sourceTile ${sourceTile} (tileCount ${grid.tileCount})`,
        );
      }
      hazards.seepingBarriers.set(tIdx, {
        headPressure,
        ruptureAtTick,
        liquidKind,
        sourceTile,
      });
    }
    const foulCount = readU32(hr);
    for (let i = 0; i < foulCount; i++) {
      const tIdx = asTileIndex(readU32(hr));
      if (tIdx >= grid.tileCount) {
        throw new Error(
          `Invalid HAZARDS foulWater tileIndex ${tIdx} (tileCount ${grid.tileCount})`,
        );
      }
      hazards.foulWaterTiles.add(tIdx);
    }
    const wokenCount = readU32(hr);
    for (let i = 0; i < wokenCount; i++) {
      const uId = asUnitId(readU32(hr));
      const targetTile = asTileIndex(readU32(hr));
      if (targetTile >= grid.tileCount) {
        throw new Error(
          `Invalid HAZARDS acousticallyWoken targetTile ${targetTile} (tileCount ${grid.tileCount})`,
        );
      }
      const wokenAtTick = readU32(hr);
      const expiresAtTick = readU32(hr);
      hazards.acousticallyWokenUnits.set(uId, {
        targetTile,
        wokenAtTick,
        expiresAtTick,
      });
    }
    if (hr.offset !== hr.bytes.byteLength) {
      throw new Error(
        `Unexpected trailing bytes in HAZARDS section (${hr.bytes.byteLength - hr.offset})`,
      );
    }
  }

  const trade = createTradeState();
  const tradeBytes = sections.get(SectionTag.TRADE);
  if (tradeBytes !== undefined) {
    const tr = createReader(tradeBytes);
    trade.nextImportOrderId = readU32(tr);
    trade.creditBalance = readI32(tr);
    trade.totalExportsValue = readU32(tr);
    trade.totalImportsValue = readU32(tr);
    trade.totalCaravanSalesTax = readU32(tr);
    trade.autoSettledContractsCount = readU32(tr);
    const caravanCount = readU32(tr);
    for (let i = 0; i < caravanCount; i++) {
      const caravanId = readU32(tr);
      const factionId = readU32(tr);
      const originNodeId = asNodeId(readU32(tr));
      const muleCount = readU32(tr);
      const packAnimalUnitIds: UnitId[] = [];
      for (let m = 0; m < muleCount; m++) {
        packAnimalUnitIds.push(asUnitId(readU32(tr)));
      }
      const anchorTile = asTileIndex(readU32(tr));
      const arrivedTick = readU32(tr);
      const departAtTick = readU32(tr);
      const treatyModifierBps = readU32(tr);
      const coinBudget = readU32(tr);
      const manifestSigned = readU8(tr) === 1;
      const brokerUnitId = asUnitId(readU32(tr));
      const isPilgrim = readU8(tr) === 1;
      const settled = readU8(tr) === 1;
      const invCount = readU32(tr);
      const inventory = [];
      for (let j = 0; j < invCount; j++) {
        inventory.push({
          itemCode: readString(tr),
          materialCode: readString(tr),
          count: readU32(tr),
          baseUnitPrice: readU32(tr),
          isExoticLuxury: readU8(tr) === 1,
        });
      }
      trade.activeCaravans.push({
        caravanId,
        factionId,
        originNodeId,
        packAnimalUnitIds,
        anchorTile,
        arrivedTick,
        departAtTick,
        treatyModifierBps,
        coinBudget,
        manifestSigned,
        brokerUnitId,
        inventory,
        isPilgrim,
        settled,
      });
    }
    const polCount = readU32(tr);
    for (let i = 0; i < polCount; i++) {
      const itemClass = readString(tr);
      const autoExportAbove = readU32(tr);
      const autoImportBelow = readU32(tr);
      const maxImportPrice = readU32(tr);
      const autoApprove = readU8(tr) === 1;
      trade.policiesByClass.set(itemClass, {
        itemClass,
        autoExportAbove,
        autoImportBelow,
        maxImportPrice,
        autoApprove,
      });
    }
    const ordCount = readU32(tr);
    for (let i = 0; i < ordCount; i++) {
      trade.importOrders.push({
        orderId: readU32(tr),
        itemCode: readString(tr),
        count: readU32(tr),
        maxUnitPrice: readU32(tr),
        bonusBps: readU32(tr),
        createdTick: readU32(tr),
        fulfilled: readU8(tr) === 1,
      });
    }
    if (tr.offset !== tr.bytes.byteLength) {
      throw new Error(
        `Unexpected trailing bytes in TRADE section (${tr.bytes.byteLength - tr.offset})`,
      );
    }
  }

  let religion: ReligionState = {
    pantheonName: "The Four Pillars of Deepstone",
    aspects: [],
    templeTreasury: 0,
    unburiedDead: new Map(),
    squadBlessUntilTick: new Map(),
    altarCount: 0,
    reliquaryCount: 0,
    desecrationCount: 0,
    hellCultActive: false,
    totalTithesCollected: 0,
    totalFuneralsOfficiated: 0,
    lastPilgrimPulseTick: 0,
  };
  const justice = createJusticeState();
  const rjBytes = sections.get(SectionTag.RELIGION_AND_JUSTICE);
  if (rjBytes !== undefined) {
    const rr = createReader(rjBytes);
    const pantheonName = readString(rr);
    const aspectCount = readU32(rr);
    const aspects = [];
    for (let i = 0; i < aspectCount; i++) {
      aspects.push({
        kind: readString(rr) as AspectKind,
        name: readString(rr),
        myth: readString(rr),
        sacredMaterialCode: readString(rr),
        devotionScore: readU32(rr),
        violationsCount: readU32(rr),
        lastEvaluatedTick: readU32(rr),
      });
    }
    religion = {
      pantheonName,
      aspects,
      templeTreasury: readU32(rr),
      altarCount: readU32(rr),
      reliquaryCount: readU32(rr),
      desecrationCount: readU32(rr),
      hellCultActive: readU8(rr) === 1,
      totalTithesCollected: readU32(rr),
      totalFuneralsOfficiated: readU32(rr),
      lastPilgrimPulseTick: readU32(rr),
      unburiedDead: new Map(),
      squadBlessUntilTick: new Map(),
    };
    const deadCount = readU32(rr);
    for (let i = 0; i < deadCount; i++) {
      const unitId = asUnitId(readU32(rr));
      religion.unburiedDead.set(unitId, {
        unitId,
        tileIndex: asTileIndex(readU32(rr)),
        diedAtTick: readU32(rr),
        buried: readU8(rr) === 1,
        penalized: readU8(rr) === 1,
        funeralJobId: asJobId(readU32(rr)),
      });
    }
    const blessCount = readU32(rr);
    for (let i = 0; i < blessCount; i++) {
      const sqId = asSquadId(readU32(rr));
      religion.squadBlessUntilTick.set(sqId, readU32(rr));
    }

    justice.totalFinesCollected = readU32(rr);
    justice.totalInfiltratorsExposed = readU32(rr);
    const recCount = readU32(rr);
    for (let i = 0; i < recCount; i++) {
      const unitId = asUnitId(readU32(rr));
      justice.recordsByUnit.set(unitId, {
        unitId,
        reason: readString(rr),
        fineTotal: readU32(rr),
        finePaid: readU32(rr),
        garnishBps: readU32(rr),
        penalHaulsRemaining: readU32(rr),
        issuedTick: readU32(rr),
      });
    }
    const infCount = readU32(rr);
    for (let i = 0; i < infCount; i++) {
      const unitId = asUnitId(readU32(rr));
      justice.infiltrators.set(unitId, {
        unitId,
        vipId: readU32(rr),
        role: readString(rr) as Exclude<CovertRole, "NONE">,
        originNodeId: asNodeId(readU32(rr)),
        exposed: readU8(rr) === 1,
        arrivedTick: readU32(rr),
        nextActionTick: readU32(rr),
      });
    }
    if (rr.offset !== rr.bytes.byteLength) {
      throw new Error(
        `Unexpected trailing bytes in RELIGION_AND_JUSTICE section (${rr.bytes.byteLength - rr.offset})`,
      );
    }
  }

  const minecarts = createMinecartState();
  const minecartSec = sections.get(SectionTag.MINECARTS);
  if (minecartSec !== undefined) {
    const mr = createReader(minecartSec);
    minecarts.nextRouteId = readU32(mr);
    const routeCount = readU32(mr);
    for (let i = 0; i < routeCount; i++) {
      const routeId = readU32(mr);
      const loadingBayId = asBuildingId(readU32(mr));
      const unloadingBayId = asBuildingId(readU32(mr));
      const itemTypeId = asItemTypeId(readU32(mr));
      const itemTypeCode = readString(mr);
      const powered = readU8(mr) !== 0;
      const ticksPerTile = readU32(mr);
      const cartCapacity = readU32(mr);
      const cartItemId = asItemId(readU32(mr));
      const cursorIndex = readU32(mr);
      const phase = decodeMinecartPhase(readU8(mr));
      const tickCooldown = readU32(mr);
      const totalDelivered = readU32(mr);
      const trackLen = readU32(mr);
      const trackTiles: TileIndex[] = [];
      for (let t = 0; t < trackLen; t++) {
        const tIdx = asTileIndex(readU32(mr));
        if (tIdx >= grid.tileCount) {
          throw new Error(
            `Invalid MINECARTS track tileIndex ${tIdx} (tileCount ${grid.tileCount})`,
          );
        }
        trackTiles.push(tIdx);
      }
      if (
        (trackTiles.length > 0 && cursorIndex >= trackTiles.length) ||
        (trackTiles.length === 0 && cursorIndex !== 0)
      ) {
        throw new Error(
          `Invalid MINECARTS cursorIndex ${cursorIndex} for track length ${trackTiles.length}`,
        );
      }
      const cargoLen = readU32(mr);
      const cargo: MinecartCargoEntry[] = [];
      for (let c = 0; c < cargoLen; c++) {
        cargo.push({
          itemTypeId: asItemTypeId(readU32(mr)),
          materialId: asMaterialId(readU32(mr)),
          count: readU32(mr),
          quality: readU8(mr),
          stockFlags: readU8(mr),
        });
      }
      const route: MinecartRoute = {
        routeId,
        loadingBayId,
        unloadingBayId,
        itemTypeId,
        itemTypeCode,
        trackTiles,
        powered,
        ticksPerTile,
        cartCapacity,
        cartItemId,
        cursorIndex,
        phase,
        tickCooldown,
        cargo,
        totalDelivered,
      };
      minecarts.routes.set(routeId, route);
    }
    if (mr.offset !== mr.bytes.byteLength) {
      throw new Error(
        `Unexpected trailing bytes in MINECARTS section (${mr.bytes.byteLength - mr.offset})`,
      );
    }
  }

  let embarkCenter: { readonly x: number; readonly y: number; readonly z: number } = {
    x: Math.floor(grid.width / 2),
    y: Math.floor(grid.height / 2),
    z: 0,
  };
  let nextAnnouncementId = 1;
  const announcements: WorldAnnouncementEntry[] = [];
  const embarkAnnBytes = sections.get(SectionTag.EMBARK_AND_ANNOUNCEMENTS);
  if (embarkAnnBytes === undefined) {
    if (schemaVersion >= 12) {
      throw new Error("Missing required EMBARK_AND_ANNOUNCEMENTS section");
    }
  } else {
    if (embarkAnnBytes.byteLength < 4) {
      throw new Error("Corrupted EMBARK_AND_ANNOUNCEMENTS section (truncated)");
    }
    const bodyLen = embarkAnnBytes.byteLength - 4;
    let computedChecksum = 0x811c9dc5 >>> 0;
    for (let i = 0; i < bodyLen; i++) {
      computedChecksum ^= embarkAnnBytes[i] ?? 0;
      computedChecksum = Math.imul(computedChecksum, 0x01000193) >>> 0;
    }
    const er = createReader(embarkAnnBytes);
    const ex = readU32(er);
    const ey = readU32(er);
    const ez = readU32(er);
    embarkCenter = { x: ex, y: ey, z: ez };
    nextAnnouncementId = readU32(er);
    const annCount = readU32(er);
    for (let i = 0; i < annCount; i++) {
      const id = readU32(er);
      const annTick = readU32(er);
      const sevCode = readU8(er);
      const severity: WorldAnnouncementSeverity =
        sevCode === 2 ? "ALERT" : sevCode === 1 ? "WARN" : "INFO";
      const category = readString(er);
      const text = readString(er);
      const flags = readU8(er);
      const x = (flags & 1) !== 0 ? readI32(er) : undefined;
      const y = (flags & 2) !== 0 ? readI32(er) : undefined;
      const z = (flags & 4) !== 0 ? readI32(er) : undefined;
      const entityId = (flags & 8) !== 0 ? readI32(er) : undefined;
      announcements.push({
        id,
        tick: annTick,
        severity,
        category,
        text,
        ...(x !== undefined ? { x } : {}),
        ...(y !== undefined ? { y } : {}),
        ...(z !== undefined ? { z } : {}),
        ...(entityId !== undefined ? { entityId } : {}),
      });
    }
    const storedChecksum = readU32(er);
    if (storedChecksum !== computedChecksum) {
      throw new Error(
        `Corrupted EMBARK_AND_ANNOUNCEMENTS section checksum (expected ${storedChecksum}, got ${computedChecksum})`,
      );
    }
    if (er.offset !== er.bytes.byteLength) {
      throw new Error(
        `Unexpected trailing bytes in EMBARK_AND_ANNOUNCEMENTS section (${er.bytes.byteLength - er.offset})`,
      );
    }
  }

  const world: WorldState = {
    schemaVersion,
    tick,
    embarkCenter,
    announcements,
    nextAnnouncementId,
    raws,
    prng: clonePrngFromWords(prngWords),
    grid,
    regions,
    units: {
      capacity: unitsData.capacity,
      nextId: unitsData.nextId,
      columns: unitsData.columns,
      walletByUnit: unitsData.columns.wallet,
      paths,
    },
    items: itemsData,
    jobs: {
      capacity: jobsBase.capacity,
      nextId: jobsBase.nextId,
      columns: jobsBase.columns,
      extraInputs: jobExtraInputs,
    },
    placement,
    reservations,
    stockpiles: {
      capacity: spBase.capacity,
      nextId: spBase.nextId,
      columns: spBase.columns,
      tilesByStockpile,
      stockpileByTile,
      filtersByStockpile,
    },
    zones: {
      capacity: zBase.capacity,
      nextId: zBase.nextId,
      columns: zBase.columns,
      tilesByZone,
      zonesByTile,
    },
    buildings: {
      capacity: bBase.capacity,
      nextId: bBase.nextId,
      columns: bBase.columns,
      buildingByTile,
      reactionQueues,
    },
    workOrders: {
      nextId: woNextId,
      entries: woEntries,
    },
    links,
    squads,
    relations,
    tactical,
    economy,
    thoughts,
    moods,
    social,
    hazards,
    trade,
    religion,
    justice,
    minecarts,
    fortressRenown,
    festivalTicksRemaining,
    weather,
    activeFluidChunks,
    activeTempTiles,
    activeAquiferTiles,
    fluidEndpoints,
    surfaceFreezeActive,
    designatedTiles,
    constructions,
    surfacePlants,
    stagingTiles,
    pathScratch: createPathScratch(grid.tileCount),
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

  const actualHashHex = hashWorld(world);
  if (actualHashHex !== expectedHashHex) {
    throw new Error(
      `Save hash mismatch after deserialization (expected ${expectedHashHex}, got ${actualHashHex})`,
    );
  }

  return world;
}

export { applyTileGeometryAndUpdateRegions, createWorld };
