import {
  asItemId,
  asItemTypeId,
  asJobId,
  asRegionId,
  asTileIndex,
  asUnitId,
  type RawRegistry,
  requireCreatureTypeId,
  requireItemTypeId,
  type TileIndex,
  type UnitId,
} from "@adit/raws";
import {
  CHUNK_COLUMN_SPECS,
  CHUNK_VOLUME,
  createVoxelGrid,
  type DesignationFlag,
  getTileDesignationAt,
  setTileDesignationAt,
} from "./grid";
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
import { getI32, getU8, getU16, getU32 } from "./soa/access";
import {
  allocateColumnsFromSpecs,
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
} as const;

export function hashWorld(world: WorldState): string {
  const h = createHasher64();
  hashString(h, "ADIT_WORLD_V1");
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

export function serializeWorld(world: WorldState): Uint8Array {
  const w = createWriter();
  const worldHashHex = hashWorld(world);

  // Header: Magic "ADIT" + schemaVersion:u32 + hashHex(16 ascii bytes)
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
    writeU32(s, world.units.capacity);
    writeU32(s, world.units.nextId);
    writeU32(s, UNIT_COLUMN_SPECS.length);
    for (const spec of UNIT_COLUMN_SPECS) {
      writeString(s, spec.name);
      writeU8(s, dtypeTag(spec.dtype));
      const raw = getColumnRawBytes(world.units.columns, spec, world.units.nextId);
      writeU32(s, raw.byteLength);
      writeBytes(s, raw);
    }
  });

  writeTlvSection(w, SectionTag.ITEMS, (s) => {
    writeU32(s, world.items.capacity);
    writeU32(s, world.items.nextId);
    writeU32(s, ITEM_COLUMN_SPECS.length);
    for (const spec of ITEM_COLUMN_SPECS) {
      writeString(s, spec.name);
      writeU8(s, dtypeTag(spec.dtype));
      const raw = getColumnRawBytes(world.items.columns, spec, world.items.nextId);
      writeU32(s, raw.byteLength);
      writeBytes(s, raw);
    }
  });

  writeTlvSection(w, SectionTag.JOBS, (s) => {
    writeU32(s, world.jobs.capacity);
    writeU32(s, world.jobs.nextId);
    writeU32(s, JOB_COLUMN_SPECS.length);
    for (const spec of JOB_COLUMN_SPECS) {
      writeString(s, spec.name);
      writeU8(s, dtypeTag(spec.dtype));
      const raw = getColumnRawBytes(world.jobs.columns, spec, world.jobs.nextId);
      writeU32(s, raw.byteLength);
      writeBytes(s, raw);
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
  const prngWords = new Uint32Array(prngBytes.buffer, prngBytes.byteOffset, 4);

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
        if (spec === undefined) continue; // Forward-compatible skip of unknown future columns.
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
    tag: number,
    specs: Specs,
    label: string,
  ) => {
    const secBytes = sections.get(tag);
    if (secBytes === undefined) throw new Error(`Save missing ${label} section`);
    const sr = createReader(secBytes);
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

  const unitsData = readStore(SectionTag.UNITS, UNIT_COLUMN_SPECS, "UNITS");
  const itemsData = readStore(SectionTag.ITEMS, ITEM_COLUMN_SPECS, "ITEMS");
  const jobsData = readStore(SectionTag.JOBS, JOB_COLUMN_SPECS, "JOBS");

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
      const itemTypeId = asItemTypeId(getU16(itemsData.columns.itemTypeId, itemId));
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
      for (let j = 0; j < len; j++) {
        list.push(asTileIndex(readU32(pr)));
      }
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
    jobs: jobsData,
    placement,
    reservations,
    designatedTiles,
    pickItemTypeId: requireItemTypeId(raws, "PICK"),
    dwarfCreatureTypeId: requireCreatureTypeId(raws, "DWARF"),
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
