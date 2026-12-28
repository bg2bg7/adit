import {
  asBuildingId,
  asItemId,
  asItemTypeId,
  asJobId,
  asMaterialId,
  asReactionId,
  asRegionId,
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
  setTileDesignationAt,
} from "./grid";
import {
  type ArtifactEntry,
  createMoodAndArtifactStore,
  createThoughtStore,
  THOUGHT_RING_CAPACITY,
} from "./moods";
import { createPathScratch } from "./pathfinding";
import { clonePrngFromWords } from "./prng";
import { createRegionIndex } from "./regions";
import {
  applyTileGeometryAndUpdateRegions,
  createWorld,
  ITEM_COLUMN_SPECS,
  JOB_COLUMN_SPECS,
  SIM_SCHEMA_VERSION,
  UNIT_COLUMN_SPECS,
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
import { BUILDING_COLUMN_SPECS, type WorkshopReactionTask } from "./stores/buildings";
import {
  createSquadStore,
  type SquadEntry,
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
  createReservationTable,
  getAllReservationEntriesSorted,
  type ResourceKind,
  reserveResource,
} from "./tables/reservation";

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
} as const;

export function hashWorld(world: WorldState): string {
  const h = createHasher64();
  hashString(h, "ADIT_WORLD_V4");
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
  }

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
    }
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
    const entry: SquadEntry = { id, alive, name, schedule, stationTile, memberIds, uniform };
    squads.entries.set(id, entry);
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

  const world: WorldState = {
    schemaVersion,
    tick,
    raws,
    prng: clonePrngFromWords(prngWords),
    grid,
    regions,
    units: {
      capacity: unitsData.capacity,
      nextId: unitsData.nextId,
      columns: unitsData.columns,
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
    economy,
    thoughts,
    moods,
    fortressRenown,
    activeFluidChunks,
    activeTempTiles,
    fluidEndpoints,
    surfaceFreezeActive,
    designatedTiles,
    pathScratch: createPathScratch(grid.tileCount),
    pickItemTypeId: requireItemTypeId(raws, "PICK"),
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
