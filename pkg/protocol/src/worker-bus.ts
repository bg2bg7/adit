import type {
  AnnouncementEntry,
  CalendarDate,
  CivUiSnapshot,
  Command,
  EconomySnapshot,
  MinecartRouteSnapshot,
  PantheonSnapshot,
  ReadonlyWorldView,
  TradeLedgerSnapshot,
  WeatherKind,
} from "./index";
import { getCalendarDate, validateCommand } from "./index";

/**
 * Lock-free Single-Producer Single-Consumer (SPSC) UTF-8 JSON command ring buffer
 * backed by a SharedArrayBuffer. Main thread pushes Commands; Fortress Worker drains.
 */
export const RING_HEADER_BYTES = 16; // head:i32, tail:i32, capacity:i32, reserved:i32
export const DEFAULT_RING_PAYLOAD_BYTES = 256 * 1024;

export interface CommandRingBuffer {
  readonly sab: SharedArrayBuffer;
  readonly header: Int32Array;
  readonly payload: Uint8Array;
  readonly capacity: number;
}

export function createCommandRingBuffer(
  payloadBytes = DEFAULT_RING_PAYLOAD_BYTES,
): CommandRingBuffer {
  const sab = new SharedArrayBuffer(RING_HEADER_BYTES + payloadBytes);
  const header = new Int32Array(sab, 0, 4);
  header[0] = 0; // head (write offset)
  header[1] = 0; // tail (read offset)
  header[2] = payloadBytes;
  header[3] = 0;
  return {
    sab,
    header,
    payload: new Uint8Array(sab, RING_HEADER_BYTES, payloadBytes),
    capacity: payloadBytes,
  };
}

export function attachCommandRingBuffer(sab: SharedArrayBuffer): CommandRingBuffer {
  const header = new Int32Array(sab, 0, 4);
  const capacity = Atomics.load(header, 2);
  return { sab, header, payload: new Uint8Array(sab, RING_HEADER_BYTES, capacity), capacity };
}

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

export function tryPushCommand(ring: CommandRingBuffer, command: Command): boolean {
  const encoded = textEncoder.encode(JSON.stringify(command));
  const frameLen = 4 + encoded.byteLength;
  if (frameLen >= ring.capacity) return false;

  const head = Atomics.load(ring.header, 0);
  const tail = Atomics.load(ring.header, 1);
  const used = head >= tail ? head - tail : ring.capacity - tail + head;
  const free = ring.capacity - 1 - used;
  if (frameLen > free) return false;

  const writeByte = (pos: number, value: number): void => {
    ring.payload[pos % ring.capacity] = value & 0xff;
  };
  const len = encoded.byteLength;
  writeByte(head, len & 0xff);
  writeByte(head + 1, (len >>> 8) & 0xff);
  writeByte(head + 2, (len >>> 16) & 0xff);
  writeByte(head + 3, (len >>> 24) & 0xff);
  for (let i = 0; i < len; i++) {
    writeByte(head + 4 + i, encoded[i] ?? 0);
  }
  Atomics.store(ring.header, 0, (head + frameLen) % ring.capacity);
  return true;
}

export function drainCommands(ring: CommandRingBuffer, maxCount = 256): Command[] {
  const out: Command[] = [];
  let tail = Atomics.load(ring.header, 1);
  const head = Atomics.load(ring.header, 0);
  if (tail < 0 || tail >= ring.capacity || head < 0 || head >= ring.capacity) {
    Atomics.store(ring.header, 1, 0);
    return out;
  }
  let remaining = head >= tail ? head - tail : ring.capacity - tail + head;
  const readByte = (pos: number): number => ring.payload[pos % ring.capacity] ?? 0;

  while (remaining > 0 && out.length < maxCount) {
    if (remaining < 4) {
      tail = head;
      break;
    }
    const len =
      (readByte(tail) |
        (readByte(tail + 1) << 8) |
        (readByte(tail + 2) << 16) |
        (readByte(tail + 3) << 24)) >>>
      0;
    if (len === 0 || 4 + len > remaining) {
      tail = head;
      break;
    }
    const buf = new Uint8Array(len);
    for (let i = 0; i < len; i++) {
      buf[i] = readByte(tail + 4 + i);
    }
    tail = (tail + 4 + len) % ring.capacity;
    remaining -= 4 + len;
    try {
      const parsed: unknown = JSON.parse(textDecoder.decode(buf));
      out.push(validateCommand(parsed));
    } catch {
      // Skip malformed entry safely.
    }
  }
  Atomics.store(ring.header, 1, tail);
  return out;
}

/**
 * Double-buffered visible-slice + UI snapshot in SharedArrayBuffer.
 * Allows Fortress Worker to write the next frame completely lock-free while
 * client-sdl reads the active front buffer at locked 60 Hz.
 */
export const SNAPSHOT_MAX_DEPTH_DIM = 15;
export const ZWATCH_SIZE = 20;
export const ZWATCH_CELL_COUNT = ZWATCH_SIZE * ZWATCH_SIZE;
export const SNAPSHOT_MAX_ZWATCHES = 2;
export const CELL_STRIDE_U32 = 8;
// Field offsets per cell (Uint32Array):
// 0: shape | (materialId << 8) | (depthOffset << 24)
// 1: tileFlags | ((liquidDepth & 0xf) << 8) | ((liquidKind & 0xf) << 12) | (spatter << 16) | (designation << 24)
// 2: cliffMask | (stockpileId << 8) | (zoneRole << 24)
// 3: buildingId | (workshopTypeId << 16) | (buildingStatus << 28)
// 4: topItemTypeId | (topItemMatId << 16)
// 5: topItemCount | (topItemReserved << 24) | ((surfacePlantKind & 0x3) << 25) | ((gasType & 0x7) << 27) | ((gasDensityLevel & 0x3) << 30)
// 6: topUnitId | (creatureTypeId << 20) | (unitFaction << 28) | (unitStatus << 30)
// 7: unitHpPct | (buildingFlags << 8) | ((hazardFlags & 0x3f) << 10) | ((visibleZ & 0xff) << 16) | ((tileMeta & 0xff) << 24)

export const SNAPSHOT_META_BYTES = 262144; // 256 KiB UTF-8 JSON UI metadata per slot (with progressive overflow compaction)

const HEADER_INTS = 8; // frontIndex, generation, viewCols, viewRows, slotU32Stride, zWatchOffsetU32, metaOffsetBytes, slotByteStride

export interface DoubleBufferedSnapshot {
  readonly sab: SharedArrayBuffer;
  readonly header: Int32Array;
  readonly viewCols: number;
  readonly viewRows: number;
  readonly cellCount: number;
  readonly slotByteStride: number;
}

export interface SnapshotCellView {
  readonly shape: number;
  readonly materialId: number;
  readonly depthOffset: number;
  readonly visibleZ: number;
  readonly tileFlags: number;
  readonly liquidDepth: number;
  readonly liquidKind: number;
  readonly spatterFlag: number;
  readonly designationFlag: number;
  readonly cliffMask: number;
  readonly stockpileId: number;
  readonly zoneRole: number;
  readonly buildingId: number;
  readonly workshopTypeId: number;
  readonly buildingStatus: number;
  readonly buildingCropReady: boolean;
  readonly buildingUserSuspended: boolean;
  readonly topItemTypeId: number;
  readonly topItemMaterialId: number;
  readonly topItemCount: number;
  readonly topItemReserved: boolean;
  readonly surfacePlantKind: number;
  readonly gasType: number;
  readonly gasDensityLevel: number;
  readonly hazardFlags: number;
  readonly topUnitId: number;
  readonly topUnitCreatureTypeId: number;
  readonly topUnitFaction: number;
  readonly topUnitStatus: number;
  readonly topUnitHpPct: number;
  readonly tileMeta: number;
}

export interface ZWatchConfig {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export interface SnapshotBreachEntry {
  readonly id: number;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly layer: number;
  readonly active: boolean;
}

export interface CursorStackItem {
  readonly id: number;
  readonly itemCode: string;
  readonly materialId: number;
  readonly count: number;
  readonly quality: number;
  readonly reserved: boolean;
}

export interface CursorTileStack {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly surfacePlantKind: number;
  readonly buildingId: number;
  readonly unitIds: readonly number[];
  readonly items: readonly CursorStackItem[];
}

export interface SnapshotMetadata {
  readonly tick: number;
  readonly calendar: CalendarDate;
  readonly announcements: readonly AnnouncementEntry[];
  readonly cursorStack?: CursorTileStack;
  readonly cursorDiagnostic?: string;
  readonly weather?: WeatherKind;
  readonly speedMultiplier?: number;
  readonly combatSlowdownActive?: boolean;
  readonly autoPausedReason?: string;
  readonly hazardSummary?: {
    readonly activeGasTiles: number;
    readonly stressedRoofTiles: number;
    readonly seepingTiles: number;
    readonly foulLiquidTiles: number;
    readonly activeHazardChunks: number;
  };
  readonly camX: number;
  readonly camY: number;
  readonly camZ: number;
  readonly worldWidth: number;
  readonly worldHeight: number;
  readonly worldDepth: number;
  readonly paused: boolean;
  readonly stocks: Readonly<Record<string, number>>;
  readonly unitCount: number;
  readonly idleUnitCount: number;
  readonly designatedCount: number;
  readonly zWatches: readonly ZWatchConfig[];
  readonly units: readonly {
    readonly id: number;
    readonly name: string;
    readonly profession: string;
    readonly activeJobKind: number;
    readonly x: number;
    readonly y: number;
    readonly z: number;
    readonly status: number;
    readonly faction: number;
    readonly laborMask: number;
    readonly onlyAssignedLabors: boolean;
    readonly hp: number;
    readonly maxHp: number;
    readonly thirst: number;
    readonly hunger: number;
    readonly fatigue: number;
    readonly wallet: number;
    readonly moodScore: number;
    readonly moodState: number;
    readonly stress: number;
    readonly skills: readonly number[];
    readonly recentThoughts: readonly {
      readonly kind: number;
      readonly delta: number;
      readonly ticksRemaining: number;
    }[];
  }[];
  readonly buildings: readonly {
    readonly id: number;
    readonly workshopCode: string;
    readonly status: number;
    readonly originX: number;
    readonly originY: number;
    readonly originZ: number;
    readonly width: number;
    readonly height: number;
    readonly userSuspended: boolean;
    readonly activeState: number;
    readonly queueLength: number;
    readonly queuedReactions: readonly {
      readonly reactionCode: string;
      readonly repeat: boolean;
      readonly workOrderId: number;
    }[];
  }[];
  readonly workOrders: readonly {
    readonly id: number;
    readonly enabled: boolean;
    readonly reactionCode: string;
    readonly batchSize: number;
  }[];
  readonly relations: readonly {
    readonly id: number;
    readonly kind: string;
    readonly actorUnitId: number;
    readonly targetKind: "UNIT" | "ROLE_IN_ZONE";
    readonly targetUnitId: number;
    readonly targetLaborBit: number;
    readonly targetZMin: number;
    readonly targetZMax: number;
    readonly leashTiles: number;
    readonly alertSquadId: number;
    readonly alertAction: string;
    readonly supplyItemCode: string;
    readonly watchX: number | null;
    readonly watchY: number | null;
    readonly watchZ: number | null;
  }[];
  readonly squads: readonly {
    readonly id: number;
    readonly name: string;
    readonly schedule: string;
    readonly leash: string;
    readonly memberIds: readonly number[];
    readonly stationX: number | null;
    readonly stationY: number | null;
    readonly stationZ: number | null;
    readonly alerted: boolean;
  }[];
  readonly breaches?: readonly SnapshotBreachEntry[];
  readonly economy: EconomySnapshot;
  readonly artifactCount: number;
  readonly tradeLedger?: TradeLedgerSnapshot;
  readonly pantheon?: PantheonSnapshot;
  readonly minecartRoutes?: readonly MinecartRouteSnapshot[];
  readonly civ?: CivUiSnapshot;
}

export interface SnapshotFrame {
  readonly generation: number;
  readonly viewCols: number;
  readonly viewRows: number;
  readonly cells: Uint32Array;
  readonly zWatchCells: readonly Uint32Array[];
  readonly meta: SnapshotMetadata;
}

function align4(n: number): number {
  return (n + 3) & ~3;
}

export function createDoubleBufferedSnapshot(viewCols = 64, viewRows = 40): DoubleBufferedSnapshot {
  const cellCount = viewCols * viewRows;
  const cellsU32Len = cellCount * CELL_STRIDE_U32;
  const zWatchU32Len = SNAPSHOT_MAX_ZWATCHES * ZWATCH_CELL_COUNT * 2; // 2 u32 per pip cell
  const metaLenOffsetBytes = (cellsU32Len + zWatchU32Len) * 4;
  const slotByteStride = align4(
    metaLenOffsetBytes + 4 + SNAPSHOT_MAX_DEPTH_DIM * 0 + SNAPSHOT_META_BYTES,
  );
  const totalBytes = HEADER_INTS * 4 + slotByteStride * 2;
  const sab = new SharedArrayBuffer(totalBytes);
  const header = new Int32Array(sab, 0, HEADER_INTS);
  header[0] = 0; // frontIndex
  header[1] = 0; // generation
  header[2] = viewCols;
  header[3] = viewRows;
  header[4] = cellsU32Len;
  header[5] = cellsU32Len; // zWatchOffsetU32
  header[6] = metaLenOffsetBytes;
  header[7] = slotByteStride;
  return { sab, header, viewCols, viewRows, cellCount, slotByteStride };
}

export function attachDoubleBufferedSnapshot(sab: SharedArrayBuffer): DoubleBufferedSnapshot {
  const header = new Int32Array(sab, 0, HEADER_INTS);
  const viewCols = Atomics.load(header, 2);
  const viewRows = Atomics.load(header, 3);
  const slotByteStride = Atomics.load(header, 7);
  return { sab, header, viewCols, viewRows, cellCount: viewCols * viewRows, slotByteStride };
}

const TILE_FLAG_OUTSIDE = 0x08;
const TILE_FLAG_BRIDGE_FLOOR = 0x80;

function isSkyExposed(view: ReadonlyWorldView, x: number, y: number, z: number): boolean {
  for (let uz = z + 1; uz < view.depth; uz++) {
    if (
      view.getTileShape(x, y, uz) !== 0 ||
      (view.getTileFlags(x, y, uz) & TILE_FLAG_BRIDGE_FLOOR) !== 0
    ) {
      return false;
    }
  }
  return true;
}

function computeCliffMask(view: ReadonlyWorldView, x: number, y: number, visibleZ: number): number {
  if (visibleZ <= 0) return 0;
  let mask = 0;
  const check = (nx: number, ny: number, bit: number): void => {
    if (nx < 0 || nx >= view.width || ny < 0 || ny >= view.height) return;
    if (view.getTileShape(nx, ny, visibleZ) === 0) {
      mask |= bit;
    }
  };
  check(x, y - 1, 1); // N
  check(x + 1, y, 2); // E
  check(x, y + 1, 4); // S
  check(x - 1, y, 8); // W
  return mask;
}

export function encodeSnapshotMetadataSafe(
  meta: SnapshotMetadata,
  maxBytes = SNAPSHOT_META_BYTES,
): Uint8Array {
  const tryEncode = (candidate: SnapshotMetadata): Uint8Array | null => {
    const encoded = textEncoder.encode(JSON.stringify(candidate));
    return encoded.byteLength <= maxBytes ? encoded : null;
  };

  const fast = tryEncode(meta);
  if (fast !== null) return fast;

  // Tier 1: strip recentThoughts from units and trim announcements to last 32.
  const tier1: SnapshotMetadata = {
    ...meta,
    announcements: meta.announcements.slice(-32),
    units: meta.units.map((u) => ({ ...u, recentThoughts: [] })),
  };
  const enc1 = tryEncode(tier1);
  if (enc1 !== null) return enc1;

  // Tier 2: drop cursorStack/cursorDiagnostic and trim announcements/relations/workOrders.
  const { cursorStack: _dropCursor, cursorDiagnostic: _dropDiag, ...withoutCursor } = tier1;
  const tier2: SnapshotMetadata = {
    ...withoutCursor,
    announcements: meta.announcements.slice(-16),
    relations: meta.relations.slice(0, 16),
    workOrders: meta.workOrders.slice(0, 16),
  };
  const enc2 = tryEncode(tier2);
  if (enc2 !== null) return enc2;

  // Tier 3: trim units/buildings and drop civ snapshot.
  const { civ: _dropCiv, ...withoutCiv } = tier2;
  const tier3: SnapshotMetadata = {
    ...withoutCiv,
    units: tier2.units.slice(0, 32),
    buildings: tier2.buildings.slice(0, 24).map((b) => ({ ...b, queuedReactions: [] })),
    announcements: meta.announcements.slice(-8),
  };
  const enc3 = tryEncode(tier3);
  if (enc3 !== null) return enc3;

  // Tier 4: minimal core HUD fallback guaranteed to fit and parse cleanly.
  const tier4: SnapshotMetadata = {
    tick: meta.tick,
    calendar: meta.calendar,
    announcements: [],
    weather: meta.weather ?? "CLEAR",
    camX: meta.camX,
    camY: meta.camY,
    camZ: meta.camZ,
    worldWidth: meta.worldWidth,
    worldHeight: meta.worldHeight,
    worldDepth: meta.worldDepth,
    paused: meta.paused,
    stocks: meta.stocks,
    unitCount: meta.unitCount,
    idleUnitCount: meta.idleUnitCount,
    designatedCount: meta.designatedCount,
    zWatches: [],
    units: [],
    buildings: [],
    workOrders: [],
    relations: [],
    squads: [],
    economy: meta.economy,
    artifactCount: meta.artifactCount,
  };
  const enc4 = tryEncode(tier4);
  if (enc4 !== null) return enc4;

  // Extreme micro-budget fallback (e.g., synthetic tests with tiny maxBytes)
  const minimal = textEncoder.encode(
    JSON.stringify({
      ...tier4,
      stocks: {},
    }),
  );
  if (minimal.byteLength <= maxBytes) return minimal;
  return maxBytes >= 2 ? textEncoder.encode("{}") : new Uint8Array(0);
}

export function publishSnapshot(
  buf: DoubleBufferedSnapshot,
  view: ReadonlyWorldView,
  options: {
    readonly camX: number;
    readonly camY: number;
    readonly camZ: number;
    readonly paused: boolean;
    readonly zWatches?: readonly ZWatchConfig[];
    readonly civ?: CivUiSnapshot;
    readonly announcements?: readonly AnnouncementEntry[];
    readonly cursorTile?: { readonly x: number; readonly y: number; readonly z: number };
    readonly speedMultiplier?: number;
    readonly combatSlowdownActive?: boolean;
    readonly autoPausedReason?: string;
  },
): number {
  const front = Atomics.load(buf.header, 0);
  const back = 1 - front;
  const slotBase = HEADER_INTS * 4 + back * buf.slotByteStride;
  const cellsU32Len = Atomics.load(buf.header, 4);
  const metaLenOffsetBytes = Atomics.load(buf.header, 6);

  const cells = new Uint32Array(buf.sab, slotBase, cellsU32Len);
  const zWatchU32 = new Uint32Array(
    buf.sab,
    slotBase + cellsU32Len * 4,
    SNAPSHOT_MAX_ZWATCHES * ZWATCH_CELL_COUNT * 2,
  );

  // Build quick unit lookup map for top revealed unit on each visible tile.
  const units = view.listUnits().filter((u) => view.isTileRevealed(u.x, u.y, u.z));
  const unitByCoord = new Map<number, (typeof units)[number]>();
  for (const u of units) {
    const key = u.x + u.y * view.width + u.z * view.width * view.height;
    const prev = unitByCoord.get(key);
    if (prev === undefined || u.faction > prev.faction || u.id < prev.id) {
      unitByCoord.set(key, u);
    }
  }
  const buildings = view.listBuildings();
  const buildingById = new Map<number, (typeof buildings)[number]>();
  for (const b of buildings) buildingById.set(b.id, b);

  const rawCamX = Number.isFinite(options.camX) ? Math.trunc(options.camX) : 0;
  const rawCamY = Number.isFinite(options.camY) ? Math.trunc(options.camY) : 0;
  const rawCamZ = Number.isFinite(options.camZ) ? Math.trunc(options.camZ) : 0;
  const camX = Math.max(0, Math.min(Math.max(0, view.width - buf.viewCols), rawCamX));
  const camY = Math.max(0, Math.min(Math.max(0, view.height - buf.viewRows), rawCamY));
  const camZ = Math.max(0, Math.min(Math.max(0, view.depth - 1), rawCamZ));

  for (let row = 0; row < buf.viewRows; row++) {
    const wy = camY + row;
    for (let col = 0; col < buf.viewCols; col++) {
      const wx = camX + col;
      const base = (row * buf.viewCols + col) * CELL_STRIDE_U32;
      if (wx >= view.width || wy >= view.height) {
        cells.fill(0, base, base + CELL_STRIDE_U32);
        continue;
      }

      // Cross-z look-down up to SNAPSHOT_MAX_DEPTH_DIM through revealed OPEN_SPACE (shape === 0).
      let depthOffset = 0;
      let visibleZ = camZ;
      let tileMeta = view.getTileMeta(wx, wy, visibleZ);
      let shape = (tileMeta & 0x01) !== 0 ? view.getTileShape(wx, wy, visibleZ) : 0;
      while (
        (tileMeta & 0x01) !== 0 &&
        shape === 0 &&
        depthOffset < SNAPSHOT_MAX_DEPTH_DIM &&
        visibleZ > 0
      ) {
        depthOffset += 1;
        visibleZ -= 1;
        tileMeta = view.getTileMeta(wx, wy, visibleZ);
        if ((tileMeta & 0x01) === 0) break;
        shape = view.getTileShape(wx, wy, visibleZ);
      }

      // Fog-of-war: zero out all non-metadata cell words on unrevealed tiles.
      if ((tileMeta & 0x01) === 0) {
        cells[base + 0] = 0;
        cells[base + 1] = 0;
        cells[base + 2] = 0;
        cells[base + 3] = 0;
        cells[base + 4] = 0;
        cells[base + 5] = 0;
        cells[base + 6] = 0;
        cells[base + 7] = (visibleZ & 0xff) << 16;
        continue;
      }

      const matId = view.getTileMaterial(wx, wy, visibleZ);
      const rawTileFlags = view.getTileFlags(wx, wy, visibleZ);
      const tileFlags = isSkyExposed(view, wx, wy, visibleZ)
        ? rawTileFlags | TILE_FLAG_OUTSIDE
        : rawTileFlags & ~TILE_FLAG_OUTSIDE;
      const liquid = view.getTileLiquid(wx, wy, visibleZ);
      const liquidKind = view.getTileLiquidKind(wx, wy, visibleZ);
      const spatter = view.getTileSpatter(wx, wy, visibleZ);
      const desig = view.getTileDesignation(wx, wy, visibleZ);
      const cliffMask = computeCliffMask(view, wx, wy, visibleZ);
      const spId = view.getTileStockpileId(wx, wy, visibleZ);
      const zoneRoles = view.getTileZoneRoles(wx, wy, visibleZ);
      const zoneRole = zoneRoles[0] ?? 0;

      const bId = view.getTileBuildingId(wx, wy, visibleZ);
      const b = bId !== 0 ? buildingById.get(bId) : undefined;
      const bFlags = (b?.cropReady ? 1 : 0) | (b?.userSuspended ? 2 : 0);

      const tileItems = view.getTileItems(wx, wy, visibleZ);
      const topItem = tileItems[0];
      const topItemCount = topItem !== undefined ? Math.min(0xffffff, topItem.count) : 0;
      const topItemReserved = tileItems.some((it) => it.reserved) ? 1 : 0;

      const unitKey = wx + wy * view.width + visibleZ * view.width * view.height;
      const topUnit = unitByCoord.get(unitKey);
      const hpPct =
        topUnit !== undefined && topUnit.maxHp > 0
          ? Math.min(100, Math.round((topUnit.hp * 100) / topUnit.maxHp))
          : 0;

      cells[base + 0] = (shape & 0xff) | ((matId & 0xffff) << 8) | ((depthOffset & 0xff) << 24);
      cells[base + 1] =
        (tileFlags & 0xff) |
        (((liquid & 0x0f) | ((liquidKind & 0x0f) << 4)) << 8) |
        ((spatter & 0xff) << 16) |
        ((desig & 0xff) << 24);
      cells[base + 2] = (cliffMask & 0xff) | ((spId & 0xffff) << 8) | ((zoneRole & 0xff) << 24);
      cells[base + 3] =
        (bId & 0xffff) |
        (((b?.workshopTypeId ?? 0) & 0xfff) << 16) |
        (((b?.status ?? 0) & 0xf) << 28);
      cells[base + 4] =
        ((topItem?.itemTypeId ?? 0) & 0xffff) | (((topItem?.materialId ?? 0) & 0xffff) << 16);
      const surfacePlantKind = view.getTileSurfacePlant(wx, wy, visibleZ);
      const gasType = view.getTileGasType(wx, wy, visibleZ);
      const gasDensity = view.getTileGasDensity(wx, wy, visibleZ);
      const gasDensityLevel = gasDensity === 0 ? 0 : gasDensity < 40 ? 1 : gasDensity < 100 ? 2 : 3;
      const tileTemp = view.getTileTemperature(wx, wy, visibleZ);
      const hazardFlags =
        (view.getTileRoofStress(wx, wy, visibleZ) > 0 ? 0x01 : 0) |
        (view.isTileSeeping(wx, wy, visibleZ) ? 0x02 : 0) |
        (view.isTileFoulLiquid(wx, wy, visibleZ) ? 0x04 : 0) |
        (tileTemp >= 1400 ? 0x08 : tileTemp >= 1100 ? 0x10 : 0);
      cells[base + 5] =
        ((topItemCount & 0xffffff) |
          ((topItemReserved & 1) << 24) |
          ((surfacePlantKind & 0x3) << 25) |
          ((gasType & 0x7) << 27) |
          ((gasDensityLevel & 0x3) << 30)) >>>
        0;
      cells[base + 6] =
        topUnit !== undefined
          ? (topUnit.id & 0xfffff) |
            ((topUnit.creatureTypeId & 0xff) << 20) |
            ((topUnit.faction & 0x3) << 28) |
            ((topUnit.status & 0x3) << 30)
          : 0;
      cells[base + 7] =
        ((hpPct & 0xff) |
          ((bFlags & 0x3) << 8) |
          ((hazardFlags & 0x3f) << 10) |
          ((visibleZ & 0xff) << 16) |
          ((tileMeta & 0xff) << 24)) >>>
        0;
    }
  }

  // Write Z-Watch PiP viewports (up to 2 x 20x20); bit 17 (0x20000) marks revealed tiles.
  const zWatches = (options.zWatches ?? []).slice(0, SNAPSHOT_MAX_ZWATCHES);
  zWatchU32.fill(0);
  for (let wi = 0; wi < zWatches.length; wi++) {
    const zw = zWatches[wi];
    if (zw === undefined) continue;
    const zBase = wi * ZWATCH_CELL_COUNT * 2;
    const wz = Math.max(0, Math.min(view.depth - 1, zw.z));
    for (let ry = 0; ry < ZWATCH_SIZE; ry++) {
      const wy = zw.y + ry;
      for (let rx = 0; rx < ZWATCH_SIZE; rx++) {
        const wx = zw.x + rx;
        const idx = zBase + (ry * ZWATCH_SIZE + rx) * 2;
        if (wx < 0 || wx >= view.width || wy < 0 || wy >= view.height) continue;
        if (!view.isTileRevealed(wx, wy, wz)) continue;
        const shape = view.getTileShape(wx, wy, wz);
        const liquid = view.getTileLiquid(wx, wy, wz);
        const liquidKind = view.getTileLiquidKind(wx, wy, wz);
        const bId = view.getTileBuildingId(wx, wy, wz);
        const u = unitByCoord.get(wx + wy * view.width + wz * view.width * view.height);
        zWatchU32[idx] =
          (shape & 0xff) |
          (((liquid & 0x0f) | ((liquidKind & 0x0f) << 4)) << 8) |
          ((bId > 0 ? 1 : 0) << 16) |
          0x20000;
        zWatchU32[idx + 1] = u !== undefined ? (u.id & 0xffff) | ((u.faction & 0xff) << 16) : 0;
      }
    }
  }

  let cursorStack: CursorTileStack | undefined;
  let cursorDiagnostic: string | undefined;
  const ct = options.cursorTile;
  if (
    ct !== undefined &&
    ct.x >= 0 &&
    ct.y >= 0 &&
    ct.z >= 0 &&
    ct.x < view.width &&
    ct.y < view.height &&
    ct.z < view.depth &&
    view.isTileRevealed(ct.x, ct.y, ct.z)
  ) {
    const unitIdsAtCursor = units
      .filter((u) => u.x === ct.x && u.y === ct.y && u.z === ct.z)
      .map((u) => u.id);
    const itemsAtCursor = view
      .getTileItems(ct.x, ct.y, ct.z)
      .slice(0, 32)
      .map((it) => ({
        id: it.id,
        itemCode: it.itemCode,
        materialId: it.materialId,
        count: it.count,
        quality: it.quality,
        reserved: it.reserved,
      }));
    cursorStack = {
      x: ct.x,
      y: ct.y,
      z: ct.z,
      surfacePlantKind: view.getTileSurfacePlant(ct.x, ct.y, ct.z),
      buildingId: view.getTileBuildingId(ct.x, ct.y, ct.z),
      unitIds: unitIdsAtCursor,
      items: itemsAtCursor,
    };
    const diag = view.getStallDiagnostic(ct.x, ct.y, ct.z);
    if (diag !== null) {
      cursorDiagnostic = diag;
    }
  }

  const workOrders = view.listWorkOrders();
  const rawStocks = view.getItemStockCounts();
  const stocks: Record<string, number> = {
    ...rawStocks,
    DRINK: rawStocks["DRINK"] ?? 0,
    FOOD:
      (rawStocks["PLANT"] ?? 0) +
      (rawStocks["MEAL"] ?? 0) +
      (rawStocks["EGG"] ?? 0) +
      (rawStocks["ROAST"] ?? 0) +
      (rawStocks["MILK_BUCKET"] ?? 0),
    WOOD: rawStocks["LOG"] ?? 0,
    STONE: (rawStocks["BOULDER"] ?? 0) + (rawStocks["BLOCK"] ?? 0),
  };
  const meta: SnapshotMetadata = {
    tick: view.tick,
    calendar: view.getCalendarDate(),
    announcements: options.announcements ?? view.listAnnouncements(),
    ...(cursorStack !== undefined ? { cursorStack } : {}),
    ...(cursorDiagnostic !== undefined ? { cursorDiagnostic } : {}),
    weather: view.getWeather(),
    ...(options.speedMultiplier !== undefined ? { speedMultiplier: options.speedMultiplier } : {}),
    ...(options.combatSlowdownActive !== undefined
      ? { combatSlowdownActive: options.combatSlowdownActive }
      : {}),
    ...(options.autoPausedReason !== undefined
      ? { autoPausedReason: options.autoPausedReason }
      : {}),
    camX,
    camY,
    camZ,
    worldWidth: view.width,
    worldHeight: view.height,
    worldDepth: view.depth,
    paused: options.paused,
    stocks,
    unitCount: units.length,
    idleUnitCount: units.filter((u) => u.status === 1).length,
    designatedCount: view.getDesignatedCount(),
    zWatches,
    units: units.slice(0, 64).map((u) => ({
      id: u.id,
      name: u.name,
      profession: u.profession,
      activeJobKind: u.activeJobKind,
      x: u.x,
      y: u.y,
      z: u.z,
      status: u.status,
      faction: u.faction,
      laborMask: u.laborMask,
      onlyAssignedLabors: u.onlyAssignedLabors,
      hp: u.hp,
      maxHp: u.maxHp,
      thirst: u.thirst,
      hunger: u.hunger,
      fatigue: u.fatigue,
      wallet: u.wallet,
      moodScore: u.moodScore,
      moodState: u.moodState,
      stress: u.stress,
      skills: u.skills,
      recentThoughts: view
        .getUnitThoughts(u.id)
        .slice(0, 4)
        .map((t) => ({
          kind: t.kind,
          delta: t.delta,
          ticksRemaining: t.ticksRemaining,
        })),
    })),
    buildings: buildings.slice(0, 48).map((b) => ({
      id: b.id,
      workshopCode: b.workshopCode,
      status: b.status,
      originX: b.originX,
      originY: b.originY,
      originZ: b.originZ,
      width: b.width,
      height: b.height,
      userSuspended: b.userSuspended,
      activeState: b.activeState,
      queueLength: b.queueLength,
      queuedReactions: b.queuedReactions.slice(0, 16).map((q) => ({
        reactionCode: q.reactionCode,
        repeat: q.repeat,
        workOrderId: q.workOrderId,
      })),
    })),
    workOrders: workOrders.slice(0, 32).map((w) => ({
      id: w.id,
      enabled: w.enabled,
      reactionCode: w.reactionCode,
      batchSize: w.batchSize,
    })),
    relations: view
      .listRelations()
      .slice(0, 64)
      .map((r) => {
        const wTile = r.watchTile;
        const wx = wTile !== null ? wTile % view.width : null;
        const wy = wTile !== null ? Math.floor(wTile / view.width) % view.height : null;
        const wz = wTile !== null ? Math.floor(wTile / (view.width * view.height)) : null;
        return {
          id: r.id,
          kind: r.kind,
          actorUnitId: r.actorUnitId,
          targetKind: r.target.kind,
          targetUnitId: r.target.kind === "UNIT" ? r.target.unitId : 0,
          targetLaborBit: r.target.kind === "ROLE_IN_ZONE" ? r.target.laborBit : 0,
          targetZMin: r.target.kind === "ROLE_IN_ZONE" ? r.target.zMin : 0,
          targetZMax: r.target.kind === "ROLE_IN_ZONE" ? r.target.zMax : 0,
          leashTiles: r.leashTiles,
          alertSquadId: r.alertSquadId,
          alertAction: r.alertAction,
          supplyItemCode: r.supplyItemCode,
          watchX: wx,
          watchY: wy,
          watchZ: wz,
        };
      }),
    squads: view
      .listSquads()
      .slice(0, 16)
      .map((s) => {
        const st = s.stationTile;
        return {
          id: s.id,
          name: s.name,
          schedule: s.schedule,
          leash: s.leash,
          memberIds: s.memberIds,
          stationX: st !== null ? st % view.width : null,
          stationY: st !== null ? Math.floor(st / view.width) % view.height : null,
          stationZ: st !== null ? Math.floor(st / (view.width * view.height)) : null,
          alerted: s.alerted,
        };
      }),
    breaches: view
      .listBreachObjectives()
      .filter((b) => b.active)
      .slice(0, 16)
      .map((b) => ({
        id: b.id,
        x: b.tile % view.width,
        y: Math.floor(b.tile / view.width) % view.height,
        z: Math.floor(b.tile / (view.width * view.height)),
        layer: b.layer,
        active: b.active,
      })),
    economy: view.getEconomySummary(),
    hazardSummary: view.getHazardSummary(),
    artifactCount: view.listArtifacts().length,
    tradeLedger: view.getTradeLedger(),
    pantheon: view.getPantheon(),
    minecartRoutes: view.listMinecartRoutes(),
    ...(options.civ !== undefined ? { civ: options.civ } : {}),
  };

  const metaEncoded = encodeSnapshotMetadataSafe(meta, SNAPSHOT_META_BYTES);
  const copyLen = metaEncoded.byteLength;
  const lenView = new Uint32Array(buf.sab, slotBase + metaLenOffsetBytes, 1);
  lenView[0] = copyLen;
  const metaBytes = new Uint8Array(buf.sab, slotBase + metaLenOffsetBytes + 4, copyLen);
  metaBytes.set(metaEncoded);

  Atomics.store(buf.header, 0, back);
  return Atomics.add(buf.header, 1, 1) + 1;
}

export function readSnapshot(buf: DoubleBufferedSnapshot): SnapshotFrame {
  const front = Atomics.load(buf.header, 0);
  const generation = Atomics.load(buf.header, 1);
  const slotBase = HEADER_INTS * 4 + front * buf.slotByteStride;
  const cellsU32Len = Atomics.load(buf.header, 4);
  const metaLenOffsetBytes = Atomics.load(buf.header, 6);

  const cells = new Uint32Array(buf.sab, slotBase, cellsU32Len).slice();
  const zWatchCells: Uint32Array[] = [];
  for (let wi = 0; wi < SNAPSHOT_MAX_ZWATCHES; wi++) {
    const byteOff = slotBase + (cellsU32Len + wi * ZWATCH_CELL_COUNT * 2) * 4;
    zWatchCells.push(new Uint32Array(buf.sab, byteOff, ZWATCH_CELL_COUNT * 2).slice());
  }

  const lenView = new Uint32Array(buf.sab, slotBase + metaLenOffsetBytes, 1);
  const metaLen = Math.min(SNAPSHOT_META_BYTES, lenView[0] ?? 0);
  const metaRaw = new Uint8Array(buf.sab, slotBase + metaLenOffsetBytes + 4, metaLen).slice();
  let meta: SnapshotMetadata;
  try {
    const parsed: unknown = JSON.parse(textDecoder.decode(metaRaw));
    if (
      typeof parsed !== "object" ||
      parsed === null ||
      Array.isArray(parsed) ||
      !Array.isArray((parsed as Record<string, unknown>)["announcements"]) ||
      !Array.isArray((parsed as Record<string, unknown>)["units"]) ||
      !Array.isArray((parsed as Record<string, unknown>)["buildings"]) ||
      !Array.isArray((parsed as Record<string, unknown>)["workOrders"]) ||
      !Array.isArray((parsed as Record<string, unknown>)["relations"]) ||
      !Array.isArray((parsed as Record<string, unknown>)["squads"]) ||
      !Array.isArray((parsed as Record<string, unknown>)["zWatches"]) ||
      typeof (parsed as Record<string, unknown>)["calendar"] !== "object" ||
      (parsed as Record<string, unknown>)["calendar"] === null ||
      typeof (parsed as Record<string, unknown>)["economy"] !== "object" ||
      (parsed as Record<string, unknown>)["economy"] === null ||
      typeof (parsed as Record<string, unknown>)["stocks"] !== "object" ||
      (parsed as Record<string, unknown>)["stocks"] === null
    ) {
      throw new Error("Invalid SnapshotMetadata structure");
    }
    meta = parsed as SnapshotMetadata;
  } catch {
    meta = {
      tick: 0,
      calendar: getCalendarDate(0),
      announcements: [],
      camX: 0,
      camY: 0,
      camZ: 0,
      worldWidth: buf.viewCols,
      worldHeight: buf.viewRows,
      worldDepth: 1,
      paused: false,
      stocks: {},
      unitCount: 0,
      idleUnitCount: 0,
      designatedCount: 0,
      zWatches: [],
      units: [],
      buildings: [],
      workOrders: [],
      relations: [],
      squads: [],
      economy: {
        enabled: false,
        autoActivate: true,
        autoActivateMinPop: 25,
        fortressTreasury: 0,
        vaultCoinCount: 0,
        fortressRenown: 0,
        salesTaxCollected: 0,
        rentCollected: 0,
        coinHaulJobsCount: 0,
        basicWage: 4,
        skilledWage: 8,
        expertWage: 14,
        salesTaxBps: 1000,
        rentTaxBps: 1500,
        nobleStipend: 25,
        soldierStipend: 18,
        totalCitizenWealth: 0,
        minWallet: 0,
        medianWallet: 0,
        maxWallet: 0,
        zeroWalletCount: 0,
        totalBedrooms: 0,
        occupiedBedrooms: 0,
        vacantBedrooms: 0,
        avgBedroomRent: 0,
      },
      artifactCount: 0,
    };
  }
  return { generation, viewCols: buf.viewCols, viewRows: buf.viewRows, cells, zWatchCells, meta };
}

export function decodeSnapshotCell(
  frame: SnapshotFrame,
  col: number,
  row: number,
): SnapshotCellView {
  const base = (row * frame.viewCols + col) * CELL_STRIDE_U32;
  const w0 = frame.cells[base + 0] ?? 0;
  const w1 = frame.cells[base + 1] ?? 0;
  const w2 = frame.cells[base + 2] ?? 0;
  const w3 = frame.cells[base + 3] ?? 0;
  const w4 = frame.cells[base + 4] ?? 0;
  const w5 = frame.cells[base + 5] ?? 0;
  const w6 = frame.cells[base + 6] ?? 0;
  const w7 = frame.cells[base + 7] ?? 0;
  const bFlags = (w7 >>> 8) & 0x3;
  const hazardFlags = (w7 >>> 10) & 0x3f;
  return {
    shape: w0 & 0xff,
    materialId: (w0 >>> 8) & 0xffff,
    depthOffset: (w0 >>> 24) & 0xff,
    tileFlags: w1 & 0xff,
    liquidDepth: (w1 >>> 8) & 0x0f,
    liquidKind: (w1 >>> 12) & 0x0f,
    spatterFlag: (w1 >>> 16) & 0xff,
    designationFlag: (w1 >>> 24) & 0xff,
    cliffMask: w2 & 0xff,
    stockpileId: (w2 >>> 8) & 0xffff,
    zoneRole: (w2 >>> 24) & 0xff,
    buildingId: w3 & 0xffff,
    workshopTypeId: (w3 >>> 16) & 0xfff,
    buildingStatus: (w3 >>> 28) & 0xf,
    buildingCropReady: (bFlags & 1) !== 0,
    buildingUserSuspended: (bFlags & 2) !== 0,
    topItemTypeId: w4 & 0xffff,
    topItemMaterialId: (w4 >>> 16) & 0xffff,
    topItemCount: w5 & 0xffffff,
    topItemReserved: ((w5 >>> 24) & 1) !== 0,
    surfacePlantKind: (w5 >>> 25) & 0x3,
    gasType: (w5 >>> 27) & 0x7,
    gasDensityLevel: (w5 >>> 30) & 0x3,
    hazardFlags,
    topUnitId: w6 & 0xfffff,
    topUnitCreatureTypeId: (w6 >>> 20) & 0xff,
    topUnitFaction: (w6 >>> 28) & 0x3,
    topUnitStatus: (w6 >>> 30) & 0x3,
    topUnitHpPct: w7 & 0xff,
    visibleZ: (w7 >>> 16) & 0xff,
    tileMeta: (w7 >>> 24) & 0xff,
  };
}
