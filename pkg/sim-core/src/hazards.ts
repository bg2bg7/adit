import {
  asCreatureTypeId,
  asItemTypeId,
  asMaterialId,
  asTileIndex,
  asUnitId,
  asWorkshopTypeId,
  type BuildingId,
  getCreatureTypeDef,
  getMaterialDef,
  getWorkshopTypeDef,
  type MaterialDef,
  type MaterialId,
  NO_BUILDING,
  NO_ITEM_TYPE,
  NO_WORKSHOP_TYPE,
  type TileIndex,
  type UnitId,
} from "@adit/raws";
import { addZoneWoundFlags, HitZone, MedicalState, WoundFlag } from "./combat";
import { chunkIndexForCoords, wakeFluidAt, wakeTempAround } from "./fluids";
import {
  CHUNK_SIZE,
  CHUNK_VOLUME,
  coordsToIndex,
  getTileFlags,
  getTileFlagsAt,
  getTileLiquid,
  getTileLiquidAt,
  getTileLiquidKind,
  getTileLiquidKindAt,
  getTileMaterial,
  getTileShape,
  getTileShapeAt,
  getTileSpatterAt,
  getTileStratumLayerAt,
  getTileTemperatureAt,
  inBounds,
  indexToX,
  indexToY,
  indexToZ,
  isTileRevealed,
  isTileRevealedAt,
  LiquidKind,
  SpatterFlag,
  StratumLayer,
  setTileSpatter,
  setTileTemperatureAt,
  TEMP_AMBIENT,
  TEMP_FIRE,
  TEMP_IGNITE,
  TileFlag,
  TileShape,
} from "./grid";
import { recordThought, ThoughtKind } from "./moods";
import type { SimEvent, WorldState } from "./sim";
import { getU8, getU16, getU32 } from "./soa/access";
import {
  BuildingStatus,
  getBuildingAtTile,
  isBuildingAlive,
  isDoorBuildingTile,
} from "./stores/buildings";

export const GasType = {
  NONE: 0,
  FIREDAMP: 1,
  CHOKEDAMP: 2,
  MAGMA_FUME: 3,
  SPORES: 4,
  SPORE: 4,
} as const;
export type GasType = (typeof GasType)[keyof typeof GasType];

export interface GasChunkBuffer {
  readonly gasType: Uint8Array;
  readonly gasDensity: Uint8Array;
}

export interface StressedRoofEntry {
  collapseAtTick: number;
  span: number;
  ceilingMaterialId: MaterialId;
  lastWarnTick: number;
}

export interface SeepingBarrierEntry {
  headPressure: number;
  ruptureAtTick: number;
  liquidKind: LiquidKind;
  sourceTile: TileIndex;
}

export interface AcousticallyWokenEntry {
  targetTile: TileIndex;
  wokenAtTick: number;
  expiresAtTick: number;
}

export interface HazardState {
  readonly gasChunks: Map<number, GasChunkBuffer>;
  readonly activeGasChunks: Set<number>;
  readonly activeFires: Map<TileIndex, number>;
  readonly stressedRoofs: Map<TileIndex, StressedRoofEntry>;
  readonly seepingBarriers: Map<TileIndex, SeepingBarrierEntry>;
  readonly foulWaterTiles: Set<TileIndex>;
  readonly acousticallyWokenUnits: Map<UnitId, AcousticallyWokenEntry>;
}

export interface HazardSummary {
  readonly activeGasTiles: number;
  readonly stressedRoofTiles: number;
  readonly seepingTiles: number;
  readonly foulLiquidTiles: number;
  readonly activeHazardChunks: number;
}

export interface HazardCallbacks {
  readonly killUnit: (world: WorldState, unitId: UnitId, events: SimEvent[]) => void;
  readonly spawnRubbleOnTile: (
    world: WorldState,
    materialId: MaterialId,
    x: number,
    y: number,
    z: number,
  ) => void;
  readonly ruptureWallToFloor: (world: WorldState, x: number, y: number, z: number) => void;
  readonly destroyBarrierBuilding: (
    world: WorldState,
    buildingId: BuildingId,
    events: SimEvent[],
  ) => void;
}

const CARDINAL_DIRS: readonly (readonly [number, number])[] = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];

const DIRS_6: readonly (readonly [number, number, number])[] = [
  [1, 0, 0],
  [-1, 0, 0],
  [0, 1, 0],
  [0, -1, 0],
  [0, 0, 1],
  [0, 0, -1],
];

const ROOF_BFS_RADIUS = 8;
const FIRE_AIRTIGHT_BFS_MAX = 64;
const FOUL_POOL_BFS_MAX = 256;

export function createHazardState(): HazardState {
  return {
    gasChunks: new Map(),
    activeGasChunks: new Set(),
    activeFires: new Map(),
    stressedRoofs: new Map(),
    seepingBarriers: new Map(),
    foulWaterTiles: new Set(),
    acousticallyWokenUnits: new Map(),
  };
}

function localOffset(x: number, y: number, z: number): number {
  return (x & 15) + ((y & 15) << 4) + ((z & 15) << 8);
}

function detHash(a: number, b: number): number {
  let h = (Math.imul(a ^ 0x9e3779b1, 0x85ebca77) ^ Math.imul(b ^ 0xc2b2ae3d, 0x27d4eb2f)) >>> 0;
  h ^= h >>> 15;
  h = Math.imul(h, 0x2c1b3c6d) >>> 0;
  h ^= h >>> 12;
  return h >>> 0;
}

function getOrCreateGasChunk(hazards: HazardState, chunkIdx: number): GasChunkBuffer {
  let buf = hazards.gasChunks.get(chunkIdx);
  if (buf === undefined) {
    buf = {
      gasType: new Uint8Array(CHUNK_VOLUME),
      gasDensity: new Uint8Array(CHUNK_VOLUME),
    };
    hazards.gasChunks.set(chunkIdx, buf);
  }
  return buf;
}

export function wakeGasAt(world: WorldState, x: number, y: number, z: number): void {
  const { grid } = world;
  if (!inBounds(grid, x, y, z)) return;
  const ci = chunkIndexForCoords(grid, x, y, z);
  if (world.hazards.gasChunks.has(ci)) {
    world.hazards.activeGasChunks.add(ci);
  }
  for (const [dx, dy, dz] of DIRS_6) {
    const nx = x + dx;
    const ny = y + dy;
    const nz = z + dz;
    if (!inBounds(grid, nx, ny, nz)) continue;
    const nci = chunkIndexForCoords(grid, nx, ny, nz);
    if (nci !== ci && world.hazards.gasChunks.has(nci)) {
      world.hazards.activeGasChunks.add(nci);
    }
  }
}

function isTileGasBlocked(world: WorldState, x: number, y: number, z: number): boolean {
  const { grid } = world;
  if (!inBounds(grid, x, y, z)) return true;
  if (getTileShape(grid, x, y, z) === TileShape.SOLID_WALL) return true;
  if ((getTileFlags(grid, x, y, z) & TileFlag.BARRIER_BLOCKS_FLUID) !== 0) return true;
  return false;
}

function hasClosedFloorHatchAt(world: WorldState, x: number, y: number, z: number): boolean {
  if (!inBounds(world.grid, x, y, z)) return false;
  const tileIdx = coordsToIndex(world.grid, x, y, z);
  const bId = getBuildingAtTile(world.buildings, tileIdx);
  if (bId === NO_BUILDING || !isBuildingAlive(world.buildings, bId)) return false;
  const bc = world.buildings.columns;
  if (getU8(bc.status, bId) !== BuildingStatus.COMPLETE) return false;
  const wsId = asWorkshopTypeId(getU16(bc.workshopTypeId, bId));
  return wsId === world.floorHatchWorkshopTypeId && getU8(bc.activeState, bId) === 0;
}

export function setTileGas(
  world: WorldState,
  x: number,
  y: number,
  z: number,
  gasType: GasType,
  density: number,
): void {
  const { grid, hazards } = world;
  if (!inBounds(grid, x, y, z)) return;
  if (!Number.isFinite(density)) return;
  const clamped = Math.max(0, Math.min(255, Math.floor(density)));
  const ci = chunkIndexForCoords(grid, x, y, z);
  const off = localOffset(x, y, z);

  if (clamped === 0 || gasType === GasType.NONE || isTileGasBlocked(world, x, y, z)) {
    const existing = hazards.gasChunks.get(ci);
    if (existing !== undefined) {
      existing.gasType[off] = GasType.NONE;
      existing.gasDensity[off] = 0;
      hazards.activeGasChunks.add(ci);
    }
    return;
  }

  const buf = getOrCreateGasChunk(hazards, ci);
  buf.gasType[off] = gasType;
  buf.gasDensity[off] = clamped;
  hazards.activeGasChunks.add(ci);
}

export function addTileGas(
  world: WorldState,
  x: number,
  y: number,
  z: number,
  gasType: GasType,
  delta: number,
): void {
  if (!Number.isFinite(delta) || delta <= 0 || gasType === GasType.NONE) return;
  if (isTileGasBlocked(world, x, y, z)) return;
  const curType = getTileGasType(world, x, y, z);
  const curDensity = getTileGasDensity(world, x, y, z);
  if (curType === GasType.NONE || curType === gasType) {
    setTileGas(world, x, y, z, gasType, curDensity + delta);
  } else if (delta > curDensity) {
    setTileGas(world, x, y, z, gasType, delta - curDensity);
  }
}

export function getTileGasType(world: WorldState, x: number, y: number, z: number): GasType {
  if (!inBounds(world.grid, x, y, z)) return GasType.NONE;
  const ci = chunkIndexForCoords(world.grid, x, y, z);
  const buf = world.hazards.gasChunks.get(ci);
  if (buf === undefined) return GasType.NONE;
  const off = localOffset(x, y, z);
  if ((buf.gasDensity[off] ?? 0) === 0) return GasType.NONE;
  return (buf.gasType[off] ?? GasType.NONE) as GasType;
}

export function getTileGasDensity(world: WorldState, x: number, y: number, z: number): number {
  if (!inBounds(world.grid, x, y, z)) return 0;
  const ci = chunkIndexForCoords(world.grid, x, y, z);
  const buf = world.hazards.gasChunks.get(ci);
  if (buf === undefined) return 0;
  return buf.gasDensity[localOffset(x, y, z)] ?? 0;
}

export function getTileRoofStress(world: WorldState, x: number, y: number, z: number): number {
  if (!inBounds(world.grid, x, y, z)) return 0;
  const tileIdx = coordsToIndex(world.grid, x, y, z);
  const entry = world.hazards.stressedRoofs.get(tileIdx);
  if (entry === undefined) return 0;
  return Math.max(1, entry.collapseAtTick - world.tick);
}

export function isTileSeeping(world: WorldState, x: number, y: number, z: number): boolean {
  if (!inBounds(world.grid, x, y, z)) return false;
  return world.hazards.seepingBarriers.has(coordsToIndex(world.grid, x, y, z));
}

export function isTileFoulLiquid(world: WorldState, x: number, y: number, z: number): boolean {
  if (!inBounds(world.grid, x, y, z)) return false;
  const tileIdx = coordsToIndex(world.grid, x, y, z);
  if (!world.hazards.foulWaterTiles.has(tileIdx)) return false;
  return (
    getTileLiquidKindAt(world.grid, tileIdx) === LiquidKind.WATER &&
    getTileLiquidAt(world.grid, tileIdx) > 0
  );
}

export function getHazardSummary(world: WorldState): HazardSummary {
  let activeGasTiles = 0;
  for (const buf of world.hazards.gasChunks.values()) {
    for (let i = 0; i < CHUNK_VOLUME; i++) {
      if ((buf.gasDensity[i] ?? 0) > 0) activeGasTiles++;
    }
  }
  return {
    activeGasTiles,
    stressedRoofTiles: world.hazards.stressedRoofs.size,
    seepingTiles: world.hazards.seepingBarriers.size,
    foulLiquidTiles: world.hazards.foulWaterTiles.size,
    activeHazardChunks: world.hazards.activeGasChunks.size,
  };
}

export function igniteTileFire(world: WorldState, tileIdx: TileIndex, fuelTicks = 60): void {
  const { grid } = world;
  const x = indexToX(grid, tileIdx);
  const y = indexToY(grid, tileIdx);
  const z = indexToZ(grid, tileIdx);
  if (!inBounds(grid, x, y, z)) return;
  if (getTileShapeAt(grid, tileIdx) === TileShape.SOLID_WALL) return;
  if (
    getTileLiquidKindAt(grid, tileIdx) === LiquidKind.WATER &&
    getTileLiquidAt(grid, tileIdx) > 0
  ) {
    return;
  }
  world.hazards.activeFires.set(tileIdx, Math.max(1, fuelTicks));
  setTileTemperatureAt(grid, tileIdx, TEMP_FIRE);
  world.activeTempTiles.add(tileIdx);
  wakeTempAround(world, x, y, z);
  wakeGasAt(world, x, y, z);
}

function isRoomAirtightEnclosed(world: WorldState, startTile: TileIndex): boolean {
  const { grid } = world;
  const visited = new Set<TileIndex>();
  const queue: TileIndex[] = [startTile];
  visited.add(startTile);

  let head = 0;
  while (head < queue.length) {
    const cur = queue[head] ?? startTile;
    head++;
    if (visited.size > FIRE_AIRTIGHT_BFS_MAX) {
      return false;
    }
    const cx = indexToX(grid, cur);
    const cy = indexToY(grid, cur);
    const cz = indexToZ(grid, cur);
    if ((getTileFlagsAt(grid, cur) & TileFlag.OUTSIDE) !== 0) {
      return false;
    }

    for (const [dx, dy, dz] of DIRS_6) {
      const nx = cx + dx;
      const ny = cy + dy;
      const nz = cz + dz;
      if (!inBounds(grid, nx, ny, nz)) continue;
      if (dz === 1 && hasClosedFloorHatchAt(world, nx, ny, nz)) continue;
      if (dz === -1 && hasClosedFloorHatchAt(world, cx, cy, cz)) continue;
      if (isTileGasBlocked(world, nx, ny, nz)) continue;
      const nIdx = coordsToIndex(grid, nx, ny, nz);
      if (visited.has(nIdx)) continue;
      visited.add(nIdx);
      queue.push(nIdx);
    }
  }
  return true;
}

function stepActiveFires(world: WorldState, events: SimEvent[]): void {
  if (world.hazards.activeFires.size === 0) return;
  const { grid, hazards } = world;
  const fireTiles = [...hazards.activeFires.keys()].sort((a, b) => a - b);

  for (const tileIdx of fireTiles) {
    const fuel = hazards.activeFires.get(tileIdx);
    if (fuel === undefined) continue;
    const x = indexToX(grid, tileIdx);
    const y = indexToY(grid, tileIdx);
    const z = indexToZ(grid, tileIdx);

    if (
      !isTileRevealedAt(grid, tileIdx) ||
      getTileShapeAt(grid, tileIdx) === TileShape.SOLID_WALL ||
      (getTileLiquidKindAt(grid, tileIdx) === LiquidKind.WATER &&
        getTileLiquidAt(grid, tileIdx) > 0)
    ) {
      hazards.activeFires.delete(tileIdx);
      continue;
    }

    let nextFuel = fuel - 1;
    let smothered = false;
    if (world.tick % 5 === 0 && isRoomAirtightEnclosed(world, tileIdx)) {
      nextFuel -= 20;
      addTileGas(world, x, y, z, GasType.CHOKEDAMP, 12);
      if (nextFuel <= 0) {
        smothered = true;
      }
    }

    if (nextFuel <= 0) {
      if (!smothered && isRoomAirtightEnclosed(world, tileIdx)) {
        smothered = true;
      }
      hazards.activeFires.delete(tileIdx);
      if (smothered) {
        setTileTemperatureAt(grid, tileIdx, TEMP_AMBIENT + 200);
        world.activeTempTiles.add(tileIdx);
        events.push({
          kind: "FireSmothered",
          tick: world.tick,
          tileIndex: tileIdx,
          x,
          y,
          z,
        });
      }
    } else {
      hazards.activeFires.set(tileIdx, nextFuel);
      if (getTileTemperatureAt(grid, tileIdx) < TEMP_FIRE) {
        setTileTemperatureAt(grid, tileIdx, TEMP_FIRE);
      }
      world.activeTempTiles.add(tileIdx);
    }
  }
}

function isIgnitionWorkshopActiveAt(world: WorldState, tileIdx: TileIndex): boolean {
  const bId = getBuildingAtTile(world.buildings, tileIdx);
  if (bId === NO_BUILDING || !isBuildingAlive(world.buildings, bId)) return false;
  const bc = world.buildings.columns;
  if (getU8(bc.status, bId) !== BuildingStatus.COMPLETE) return false;
  const wsId = asWorkshopTypeId(getU16(bc.workshopTypeId, bId));
  const wsDef = getWorkshopTypeDef(world.raws, wsId);
  return (
    wsDef.code === "METALS_FORGE" ||
    wsDef.code === "SMELTER" ||
    wsDef.code === "WOOD_FURNACE" ||
    wsDef.code === "GLASS_FURNACE"
  );
}

function hasIgnitionSourceNear(world: WorldState, x: number, y: number, z: number): boolean {
  const { grid, hazards } = world;
  const checkTile = (tx: number, ty: number, tz: number): boolean => {
    if (!inBounds(grid, tx, ty, tz)) return false;
    const tIdx = coordsToIndex(grid, tx, ty, tz);
    if (getTileTemperatureAt(grid, tIdx) >= TEMP_IGNITE) return true;
    if (hazards.activeFires.has(tIdx)) return true;
    if (getTileLiquidKindAt(grid, tIdx) === LiquidKind.MAGMA && getTileLiquidAt(grid, tIdx) > 0) {
      return true;
    }
    if (isIgnitionWorkshopActiveAt(world, tIdx)) return true;
    return false;
  };
  if (checkTile(x, y, z)) return true;
  for (const [dx, dy, dz] of DIRS_6) {
    if (checkTile(x + dx, y + dy, z + dz)) return true;
  }
  return false;
}

function triggerFiredampBlast(
  world: WorldState,
  ox: number,
  oy: number,
  oz: number,
  events: SimEvent[],
  callbacks: HazardCallbacks,
): void {
  const { grid } = world;
  const radius = 3;
  for (let dz = -radius; dz <= radius; dz++) {
    for (let dy = -radius; dy <= radius; dy++) {
      for (let dx = -radius; dx <= radius; dx++) {
        if (Math.abs(dx) + Math.abs(dy) + Math.abs(dz) > radius) continue;
        const nx = ox + dx;
        const ny = oy + dy;
        const nz = oz + dz;
        if (!inBounds(grid, nx, ny, nz)) continue;
        if (getTileGasType(world, nx, ny, nz) === GasType.FIREDAMP) {
          setTileGas(world, nx, ny, nz, GasType.NONE, 0);
        }
      }
    }
  }

  const originTile = coordsToIndex(grid, ox, oy, oz);
  igniteTileFire(world, originTile, 35);

  let affectedUnits = 0;
  const uc = world.units.columns;
  for (let rawId = 1; rawId < world.units.nextId; rawId++) {
    const uId = asUnitId(rawId);
    if (getU8(uc.alive, uId) === 0) continue;
    const uTile = asTileIndex(getU32(uc.tileIndex, uId));
    const ux = indexToX(grid, uTile);
    const uy = indexToY(grid, uTile);
    const uz = indexToZ(grid, uTile);
    const dist = Math.abs(ux - ox) + Math.abs(uy - oy) + Math.abs(uz - oz);
    if (dist > radius) continue;

    affectedUnits++;
    const dmg = Math.max(10, 38 - dist * 8);
    const curHp = getU16(uc.hp, uId);
    if (curHp <= dmg) {
      callbacks.killUnit(world, uId, events);
    } else {
      uc.hp[uId] = curHp - dmg;
      addZoneWoundFlags(world, uId, HitZone.TORSO, WoundFlag.FRACTURED | WoundFlag.BLEEDING);
      setTileSpatter(grid, ux, uy, uz, SpatterFlag.BLOOD);
      if (getU8(uc.faction, uId) === 0 && getU8(uc.medicalState, uId) === MedicalState.NONE) {
        uc.medicalState[uId] = MedicalState.NEEDS_RESCUE;
      }
    }
  }

  events.push({
    kind: "GasExplosion",
    tick: world.tick,
    tileIndex: originTile,
    x: ox,
    y: oy,
    z: oz,
    affectedUnits,
  });

  emitAcousticPulse(world, ox, oy, oz, 25, "BLAST", events);
}

function buildOccupiedTileSet(world: WorldState): Set<TileIndex> {
  const occupied = new Set<TileIndex>();
  const uc = world.units.columns;
  for (let rawId = 1; rawId < world.units.nextId; rawId++) {
    if (getU8(uc.alive, rawId) === 0) continue;
    occupied.add(asTileIndex(getU32(uc.tileIndex, rawId)));
  }
  return occupied;
}

function canGasEnterTile(
  world: WorldState,
  nx: number,
  ny: number,
  nz: number,
  occupiedTiles: Set<TileIndex>,
): boolean {
  const { grid } = world;
  if (!inBounds(grid, nx, ny, nz)) return false;
  if (!isTileRevealed(grid, nx, ny, nz)) return false;
  if (isTileGasBlocked(world, nx, ny, nz)) return false;
  const nIdx = coordsToIndex(grid, nx, ny, nz);
  // Unlocked doors act as closed seals unless an alive unit is actively standing in the doorway.
  // In a double-door airlock (Door A - vestibule - Door B), a unit can only open one door at a time.
  if (isDoorBuildingTile(world.buildings, world.raws, nIdx) && !occupiedTiles.has(nIdx)) {
    return false;
  }
  return true;
}

function unitHasSoapAvailable(world: WorldState, unitId: UnitId): boolean {
  const held = world.placement.itemsHeldByUnit.get(unitId);
  if (held !== undefined) {
    for (const itemId of held) {
      if (getU8(world.items.columns.alive, itemId) === 0) continue;
      if (
        asItemTypeId(getU16(world.items.columns.itemTypeId, itemId)) === world.soapBarItemTypeId
      ) {
        return true;
      }
    }
  }
  const unitTile = asTileIndex(getU32(world.units.columns.tileIndex, unitId));
  const onTile = world.placement.itemsOnTile.get(unitTile);
  if (onTile !== undefined) {
    for (const itemId of onTile) {
      if (getU8(world.items.columns.alive, itemId) === 0) continue;
      if (
        asItemTypeId(getU16(world.items.columns.itemTypeId, itemId)) === world.soapBarItemTypeId
      ) {
        return true;
      }
    }
  }
  return false;
}

function stepGasDiffusion(world: WorldState, events: SimEvent[], callbacks: HazardCallbacks): void {
  const { grid, hazards } = world;
  if (hazards.activeGasChunks.size > 0) {
    const activeBatch = [...hazards.activeGasChunks].sort((a, b) => a - b);
    hazards.activeGasChunks.clear();

    const occupiedTiles = buildOccupiedTileSet(world);
    const strideXY = grid.chunksX * grid.chunksY;
    const pendingTransfers: Array<{
      readonly x: number;
      readonly y: number;
      readonly z: number;
      readonly gasType: GasType;
      readonly amount: number;
    }> = [];
    const chunkFlags = new Map<
      number,
      {
        readonly nonZeroTiles: number;
        readonly chunkChanged: boolean;
        readonly hasActiveExposure: boolean;
      }
    >();

    for (const chunkIdx of activeBatch) {
      const buf = hazards.gasChunks.get(chunkIdx);
      if (buf === undefined) continue;
      if (world.tickDiagnostics !== undefined) {
        world.tickDiagnostics.hazardChunksTicked++;
      }

      const cz = Math.floor(chunkIdx / strideXY);
      const rem = chunkIdx % strideXY;
      const cy = Math.floor(rem / grid.chunksX);
      const cx = rem % grid.chunksX;

      const x0 = cx * CHUNK_SIZE;
      const y0 = cy * CHUNK_SIZE;
      const z0 = cz * CHUNK_SIZE;
      const x1 = Math.min(grid.width, x0 + CHUNK_SIZE);
      const y1 = Math.min(grid.height, y0 + CHUNK_SIZE);
      const z1 = Math.min(grid.depth, z0 + CHUNK_SIZE);

      let nonZeroTiles = 0;
      let chunkChanged = false;
      let hasActiveExposure = false;

      for (let z = z0; z < z1; z++) {
        for (let y = y0; y < y1; y++) {
          for (let x = x0; x < x1; x++) {
            const off = localOffset(x, y, z);
            let density = buf.gasDensity[off] ?? 0;
            if (density === 0) continue;
            const gType = (buf.gasType[off] ?? GasType.NONE) as GasType;
            if (gType === GasType.NONE) {
              buf.gasDensity[off] = 0;
              continue;
            }

            if (!isTileRevealed(grid, x, y, z) || isTileGasBlocked(world, x, y, z)) {
              buf.gasType[off] = GasType.NONE;
              buf.gasDensity[off] = 0;
              chunkChanged = true;
              continue;
            }

            if (world.tickDiagnostics !== undefined) {
              world.tickDiagnostics.gasTilesUpdated++;
            }

            // Firedamp ignition check before diffusion.
            if (
              gType === GasType.FIREDAMP &&
              density >= 25 &&
              hasIgnitionSourceNear(world, x, y, z)
            ) {
              triggerFiredampBlast(world, x, y, z, events, callbacks);
              chunkChanged = true;
              continue;
            }

            const flags = getTileFlags(grid, x, y, z);
            // Vent rapidly into open sky (chimney top / outdoor tile).
            if ((flags & TileFlag.OUTSIDE) !== 0) {
              density = Math.max(0, density - 24);
              buf.gasDensity[off] = density;
              if (density === 0) {
                buf.gasType[off] = GasType.NONE;
              }
              chunkChanged = true;
              if (density === 0) continue;
            }

            // Dry floors rapidly decay cavern spores; wet/muddy floors sustain them.
            if (gType === GasType.SPORES) {
              const tileIdx = coordsToIndex(grid, x, y, z);
              const isWet =
                (getTileLiquidKindAt(grid, tileIdx) === LiquidKind.WATER &&
                  getTileLiquidAt(grid, tileIdx) > 0) ||
                getTileSpatterAt(grid, tileIdx) === SpatterFlag.MUD;
              if (!isWet) {
                density = Math.max(0, density - 2);
                buf.gasDensity[off] = density;
                if (density === 0) {
                  buf.gasType[off] = GasType.NONE;
                }
                chunkChanged = true;
                if (density === 0) continue;
              }
            }

            // Vertical buoyancy / sinking (buffered to prevent single-tick multi-Z cascades).
            if (gType === GasType.FIREDAMP || gType === GasType.SPORES) {
              const nz = z + 1;
              if (
                !hasClosedFloorHatchAt(world, x, y, nz) &&
                canGasEnterTile(world, x, y, nz, occupiedTiles)
              ) {
                const upType = getTileGasType(world, x, y, nz);
                const upDensity = getTileGasDensity(world, x, y, nz);
                if (upType === GasType.NONE || upType === gType) {
                  const factor = gType === GasType.FIREDAMP ? 0.6 : 0.25;
                  const transfer = Math.min(
                    density,
                    255 - upDensity,
                    Math.max(1, Math.floor(density * factor)),
                  );
                  if (transfer > 0) {
                    density -= transfer;
                    buf.gasDensity[off] = density;
                    if (density === 0) buf.gasType[off] = GasType.NONE;
                    pendingTransfers.push({ x, y, z: nz, gasType: gType, amount: transfer });
                    chunkChanged = true;
                  }
                }
              }
            } else if (gType === GasType.CHOKEDAMP || gType === GasType.MAGMA_FUME) {
              const nz = z - 1;
              if (
                !hasClosedFloorHatchAt(world, x, y, z) &&
                canGasEnterTile(world, x, y, nz, occupiedTiles)
              ) {
                const downType = getTileGasType(world, x, y, nz);
                const downDensity = getTileGasDensity(world, x, y, nz);
                if (downType === GasType.NONE || downType === gType) {
                  const transfer = Math.min(
                    density,
                    255 - downDensity,
                    Math.max(1, Math.floor(density * 0.6)),
                  );
                  if (transfer > 0) {
                    density -= transfer;
                    buf.gasDensity[off] = density;
                    if (density === 0) buf.gasType[off] = GasType.NONE;
                    pendingTransfers.push({ x, y, z: nz, gasType: gType, amount: transfer });
                    chunkChanged = true;
                  }
                }
              }
            }

            if (density === 0) continue;

            // Horizontal 4-way diffusion (buffered to avoid directional sweep bias).
            for (const [dx, dy] of CARDINAL_DIRS) {
              if (density < 4) break;
              const nx = x + dx;
              const ny = y + dy;
              if (!canGasEnterTile(world, nx, ny, z, occupiedTiles)) continue;
              const nType = getTileGasType(world, nx, ny, z);
              const nDensity = getTileGasDensity(world, nx, ny, z);
              if (nType !== GasType.NONE && nType !== gType) continue;
              const diff = density - nDensity;
              if (diff >= 4) {
                const transfer = Math.min(
                  density,
                  255 - nDensity,
                  Math.max(1, Math.floor(diff / 4)),
                );
                if (transfer > 0) {
                  density -= transfer;
                  buf.gasDensity[off] = density;
                  if (density === 0) buf.gasType[off] = GasType.NONE;
                  pendingTransfers.push({ x: nx, y: ny, z, gasType: gType, amount: transfer });
                  chunkChanged = true;
                }
              }
            }

            if (density > 0) {
              nonZeroTiles++;
              const tileIdx = coordsToIndex(grid, x, y, z);
              if (occupiedTiles.has(tileIdx)) {
                hasActiveExposure = true;
              }
            }
          }
        }
      }

      chunkFlags.set(chunkIdx, { nonZeroTiles, chunkChanged, hasActiveExposure });
    }

    for (const tr of pendingTransfers) {
      addTileGas(world, tr.x, tr.y, tr.z, tr.gasType, tr.amount);
    }

    for (const chunkIdx of activeBatch) {
      const buf = hazards.gasChunks.get(chunkIdx);
      const st = chunkFlags.get(chunkIdx);
      if (buf === undefined || st === undefined) continue;
      if (st.nonZeroTiles === 0) {
        let hasAnyGas = false;
        for (let i = 0; i < CHUNK_VOLUME; i++) {
          if ((buf.gasDensity[i] ?? 0) > 0) {
            hasAnyGas = true;
            break;
          }
        }
        if (!hasAnyGas) {
          hazards.gasChunks.delete(chunkIdx);
          hazards.activeGasChunks.delete(chunkIdx);
        } else if (st.chunkChanged || st.hasActiveExposure) {
          hazards.activeGasChunks.add(chunkIdx);
        }
      } else if (st.chunkChanged || st.hasActiveExposure) {
        hazards.activeGasChunks.add(chunkIdx);
      }
    }
  }

  // Apply suffocation & spore exposure to alive units standing in gas.
  if (world.tick % 10 === 0 && hazards.gasChunks.size > 0) {
    const uc = world.units.columns;
    for (let rawId = 1; rawId < world.units.nextId; rawId++) {
      const uId = asUnitId(rawId);
      if (getU8(uc.alive, uId) === 0) continue;
      const uTile = asTileIndex(getU32(uc.tileIndex, uId));
      const ux = indexToX(grid, uTile);
      const uy = indexToY(grid, uTile);
      const uz = indexToZ(grid, uTile);
      const gType = getTileGasType(world, ux, uy, uz);
      const density = getTileGasDensity(world, ux, uy, uz);
      if (gType === GasType.NONE || density === 0) continue;

      const cDef = getCreatureTypeDef(world.raws, asCreatureTypeId(getU16(uc.creatureTypeId, uId)));
      if (gType === GasType.MAGMA_FUME && cDef.tags.includes("MAGMA_IMMUNE")) {
        continue;
      }

      if ((gType === GasType.CHOKEDAMP || gType === GasType.MAGMA_FUME) && density >= 35) {
        const curHp = getU16(uc.hp, uId);
        const dmg = 5;
        if (curHp <= dmg) {
          callbacks.killUnit(world, uId, events);
        } else {
          uc.hp[uId] = curHp - dmg;
          uc.stress[uId] = Math.min(1000, getU16(uc.stress, uId) + 30);
          recordThought(world, uId, ThoughtKind.SUFFOCATING, -15, 600);
        }
      } else if (gType === GasType.SPORES && density >= 30) {
        if (!unitHasSoapAvailable(world, uId)) {
          addZoneWoundFlags(world, uId, HitZone.TORSO, WoundFlag.INFECTION_RISK);
          uc.stress[uId] = Math.min(1000, getU16(uc.stress, uId) + 25);
          recordThought(world, uId, ThoughtKind.SPORE_SICKNESS, -14, 1200);
          setTileSpatter(grid, ux, uy, uz, SpatterFlag.VOMIT);
          if (getU8(uc.faction, uId) === 0 && getU8(uc.medicalState, uId) === MedicalState.NONE) {
            uc.medicalState[uId] = MedicalState.NEEDS_RESCUE;
          }
        }
      }
    }
  }
}

function isLoadBearingSupport(world: WorldState, x: number, y: number, z: number): boolean {
  const { grid } = world;
  if (!inBounds(grid, x, y, z)) return true;
  if (getTileShape(grid, x, y, z) === TileShape.SOLID_WALL) return true;
  const tileIdx = coordsToIndex(grid, x, y, z);
  const bId = getBuildingAtTile(world.buildings, tileIdx);
  if (bId === NO_BUILDING || !isBuildingAlive(world.buildings, bId)) return false;
  const bc = world.buildings.columns;
  if (getU8(bc.status, bId) !== BuildingStatus.COMPLETE) return false;
  const wsId = asWorkshopTypeId(getU16(bc.workshopTypeId, bId));
  return (
    (world.timberPropWorkshopTypeId !== NO_WORKSHOP_TYPE &&
      wsId === world.timberPropWorkshopTypeId) ||
    (world.masonryPillarWorkshopTypeId !== NO_WORKSHOP_TYPE &&
      wsId === world.masonryPillarWorkshopTypeId)
  );
}

export function maxUnsupportedSpanForMaterial(matDef: MaterialDef): number {
  if (matDef.hardness <= 1) return 2;
  if (matDef.hardness === 2) return 3;
  if (matDef.hardness === 3) return 5;
  if (matDef.hardness === 4) return 6;
  return 8;
}

export function checkRoofStressAround(
  world: WorldState,
  cx: number,
  cy: number,
  cz: number,
  events: SimEvent[],
): void {
  const { grid, hazards, raws } = world;
  if (!inBounds(grid, cx, cy, cz)) return;
  if (world.tickDiagnostics !== undefined) {
    world.tickDiagnostics.roofStressChecks++;
  }

  // Single O(N) pass: collect open tiles within radius ROOF_BFS_RADIUS + seed multi-source BFS from adjacent supports.
  const searchRadius = ROOF_BFS_RADIUS + 1;
  const openTiles: number[] = [];
  const distMap = new Map<number, number>();
  const qx: number[] = [];
  const qy: number[] = [];

  const minX = Math.max(0, cx - searchRadius);
  const maxX = Math.min(grid.width - 1, cx + searchRadius);
  const minY = Math.max(0, cy - searchRadius);
  const maxY = Math.min(grid.height - 1, cy + searchRadius);

  for (let y = minY; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) {
      const mDist = Math.abs(x - cx) + Math.abs(y - cy);
      if (mDist > searchRadius) continue;
      const key = x + y * grid.width;
      if (isLoadBearingSupport(world, x, y, cz)) {
        distMap.set(key, 0);
        qx.push(x);
        qy.push(y);
        if (mDist <= ROOF_BFS_RADIUS) {
          hazards.stressedRoofs.delete(coordsToIndex(grid, x, y, cz));
        }
      } else if (mDist <= ROOF_BFS_RADIUS) {
        openTiles.push(key);
      }
    }
  }

  // Multi-source BFS computing shortest 4-connected distance from every open tile to nearest support.
  let head = 0;
  while (head < qx.length) {
    const x = qx[head] ?? cx;
    const y = qy[head] ?? cy;
    head++;
    const curKey = x + y * grid.width;
    const cd = distMap.get(curKey) ?? 0;
    if (cd >= ROOF_BFS_RADIUS) continue;

    for (const [dx, dy] of CARDINAL_DIRS) {
      const nx = x + dx;
      const ny = y + dy;
      if (nx < minX || nx > maxX || ny < minY || ny > maxY) continue;
      if (Math.abs(nx - cx) + Math.abs(ny - cy) > searchRadius) continue;
      const nKey = nx + ny * grid.width;
      if (distMap.has(nKey)) continue;
      distMap.set(nKey, cd + 1);
      qx.push(nx);
      qy.push(ny);
    }
  }

  for (const key of openTiles) {
    const x = key % grid.width;
    const y = Math.floor(key / grid.width);
    const tileIdx = coordsToIndex(grid, x, y, cz);
    const hasSolidCeiling =
      cz + 1 < grid.depth &&
      (getTileFlagsAt(grid, tileIdx) & TileFlag.OUTSIDE) === 0 &&
      getTileShape(grid, x, y, cz + 1) === TileShape.SOLID_WALL;

    if (!hasSolidCeiling) {
      hazards.stressedRoofs.delete(tileIdx);
      continue;
    }

    const ceilingMatId = getTileMaterial(grid, x, y, cz + 1);
    const maxSpan = maxUnsupportedSpanForMaterial(getMaterialDef(raws, ceilingMatId));
    const span = distMap.get(key) ?? ROOF_BFS_RADIUS + 1;
    if (span > maxSpan) {
      if (!hazards.stressedRoofs.has(tileIdx)) {
        const delay = 50 + (detHash(tileIdx, world.tick) % 101);
        hazards.stressedRoofs.set(tileIdx, {
          collapseAtTick: world.tick + delay,
          span,
          ceilingMaterialId: ceilingMatId,
          lastWarnTick: world.tick,
        });
        events.push({
          kind: "RoofStressWarning",
          tick: world.tick,
          tileIndex: tileIdx,
          x,
          y,
          z: cz,
          ticksRemaining: delay,
        });
      }
    } else {
      hazards.stressedRoofs.delete(tileIdx);
    }
  }
}

function stepStressedRoofs(
  world: WorldState,
  events: SimEvent[],
  callbacks: HazardCallbacks,
): void {
  const { grid, hazards } = world;
  if (hazards.stressedRoofs.size === 0) return;

  const tiles = [...hazards.stressedRoofs.keys()].sort((a, b) => a - b);
  for (const tileIdx of tiles) {
    const entry = hazards.stressedRoofs.get(tileIdx);
    if (entry === undefined) continue;
    const x = indexToX(grid, tileIdx);
    const y = indexToY(grid, tileIdx);
    const z = indexToZ(grid, tileIdx);

    if (
      z + 1 >= grid.depth ||
      getTileShape(grid, x, y, z + 1) !== TileShape.SOLID_WALL ||
      isLoadBearingSupport(world, x, y, z)
    ) {
      hazards.stressedRoofs.delete(tileIdx);
      continue;
    }

    if (world.tick < entry.collapseAtTick) {
      if (world.tick - entry.lastWarnTick >= 30) {
        entry.lastWarnTick = world.tick;
        events.push({
          kind: "RoofStressWarning",
          tick: world.tick,
          tileIndex: tileIdx,
          x,
          y,
          z,
          ticksRemaining: entry.collapseAtTick - world.tick,
        });
      }
      continue;
    }

    // Trigger localized rockfall collapse.
    hazards.stressedRoofs.delete(tileIdx);
    const matDef = getMaterialDef(world.raws, entry.ceilingMaterialId);
    if (matDef.mineDropItemTypeId !== NO_ITEM_TYPE) {
      callbacks.spawnRubbleOnTile(world, entry.ceilingMaterialId, x, y, z);
    } else {
      setTileSpatter(grid, x, y, z, SpatterFlag.MUD);
    }

    let injuredUnits = 0;
    const uc = world.units.columns;
    for (let rawId = 1; rawId < world.units.nextId; rawId++) {
      const uId = asUnitId(rawId);
      if (getU8(uc.alive, uId) === 0) continue;
      if (asTileIndex(getU32(uc.tileIndex, uId)) !== tileIdx) continue;
      injuredUnits++;
      const dmg = 26;
      const curHp = getU16(uc.hp, uId);
      if (curHp <= dmg) {
        callbacks.killUnit(world, uId, events);
      } else {
        uc.hp[uId] = curHp - dmg;
        const zone = (rawId + world.tick) % 2 === 0 ? HitZone.HEAD : HitZone.TORSO;
        addZoneWoundFlags(world, uId, zone, WoundFlag.FRACTURED | WoundFlag.BLEEDING);
        setTileSpatter(grid, x, y, z, SpatterFlag.BLOOD);
        recordThought(world, uId, ThoughtKind.CAVE_IN_SHOCK, -20, 1800);
        if (getU8(uc.faction, uId) === 0 && getU8(uc.medicalState, uId) === MedicalState.NONE) {
          uc.medicalState[uId] = MedicalState.NEEDS_RESCUE;
        }
      }
    }

    events.push({
      kind: "RoofCollapsed",
      tick: world.tick,
      tileIndex: tileIdx,
      x,
      y,
      z,
      injuredUnits,
    });
    emitAcousticPulse(world, x, y, z, 20, "BLAST", events);
  }
}

function countSolidWallsAlongRay(
  world: WorldState,
  x0: number,
  y0: number,
  z0: number,
  x1: number,
  y1: number,
  z1: number,
): number {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const dz = z1 - z0;
  const steps = Math.max(Math.abs(dx), Math.abs(dy), Math.abs(dz));
  if (steps <= 1) return 0;
  let walls = 0;
  for (let i = 1; i < steps; i++) {
    const sx = Math.round(x0 + (dx * i) / steps);
    const sy = Math.round(y0 + (dy * i) / steps);
    const sz = Math.round(z0 + (dz * i) / steps);
    if (
      inBounds(world.grid, sx, sy, sz) &&
      getTileShape(world.grid, sx, sy, sz) === TileShape.SOLID_WALL
    ) {
      walls++;
    }
  }
  return walls;
}

export function emitAcousticPulse(
  world: WorldState,
  ox: number,
  oy: number,
  oz: number,
  rawRadius: number,
  sourceKind: "MINING" | "BLAST" | "PUMP",
  events: SimEvent[],
): void {
  const { grid, hazards, raws } = world;
  if (!inBounds(grid, ox, oy, oz)) return;
  const radius = Math.max(10, Math.min(25, Math.floor(rawRadius)));
  if (world.tickDiagnostics !== undefined) {
    world.tickDiagnostics.acousticPulsesEmitted++;
  }

  const originTile = coordsToIndex(grid, ox, oy, oz);
  const uc = world.units.columns;
  const wokenUnitIds: UnitId[] = [];

  for (let rawId = 1; rawId < world.units.nextId; rawId++) {
    const uId = asUnitId(rawId);
    if (getU8(uc.alive, uId) === 0) continue;
    // Hostile faction = 1
    if (getU8(uc.faction, uId) !== 1) continue;
    const uTile = asTileIndex(getU32(uc.tileIndex, uId));
    // Already revealed units are already awake.
    if (isTileRevealedAt(grid, uTile)) continue;
    // CRITICAL: Keep dormant Hell strictly reveal-gated so hellAiTicks === 0 before Hell breach.
    if (getTileStratumLayerAt(grid, uTile) === StratumLayer.HELL) continue;

    const ux = indexToX(grid, uTile);
    const uy = indexToY(grid, uTile);
    const uz = indexToZ(grid, uTile);
    const dist = Math.abs(ux - ox) + Math.abs(uy - oy) + Math.abs(uz - oz);
    if (dist > radius) continue;

    const solidWalls = countSolidWallsAlongRay(world, ox, oy, oz, ux, uy, uz);
    const effectiveDist = dist + Math.floor(solidWalls / 2);
    if (effectiveDist > radius) continue;

    const ctId = getU16(uc.creatureTypeId, uId);
    const cDef = raws.creatureTypesById[ctId];
    const isCavePredatorOrSapper =
      cDef !== undefined &&
      (cDef.tags.includes("SUBTERRANEAN") ||
        cDef.tags.includes("AMBUSH") ||
        cDef.tags.includes("MEGABEAST") ||
        cDef.tags.includes("SAPPER"));
    if (!isCavePredatorOrSapper) continue;

    hazards.acousticallyWokenUnits.set(uId, {
      targetTile: originTile,
      wokenAtTick: world.tick,
      expiresAtTick: world.tick + 200,
    });
    wokenUnitIds.push(uId);
  }

  if (wokenUnitIds.length > 0) {
    events.push({
      kind: "AcousticAlert",
      tick: world.tick,
      originTile,
      x: ox,
      y: oy,
      z: oz,
      radius,
      sourceKind,
      wokenUnitIds,
    });
  }
}

function stepAcousticallyWokenUnits(world: WorldState): void {
  const { grid, hazards } = world;
  if (hazards.acousticallyWokenUnits.size === 0) return;
  const uc = world.units.columns;
  const ids = [...hazards.acousticallyWokenUnits.keys()].sort((a, b) => a - b);
  for (const uId of ids) {
    const entry = hazards.acousticallyWokenUnits.get(uId);
    if (entry === undefined) continue;
    if (getU8(uc.alive, uId) === 0 || world.tick >= entry.expiresAtTick) {
      hazards.acousticallyWokenUnits.delete(uId);
      continue;
    }
    const uTile = asTileIndex(getU32(uc.tileIndex, uId));
    if (isTileRevealedAt(grid, uTile)) {
      hazards.acousticallyWokenUnits.delete(uId);
    }
  }
}

export function computeVerticalFluidHead(
  world: WorldState,
  x: number,
  y: number,
  z: number,
  kind: LiquidKind,
): number {
  const { grid } = world;
  if (getTileLiquid(grid, x, y, z) < 7 || getTileLiquidKind(grid, x, y, z) !== kind) return 0;
  let head = 1;
  for (let dz = 1; dz <= 12; dz++) {
    const nz = z + dz;
    if (!inBounds(grid, x, y, nz)) break;
    if (getTileLiquid(grid, x, y, nz) === 7 && getTileLiquidKind(grid, x, y, nz) === kind) {
      head++;
    } else {
      break;
    }
  }
  return head;
}

export function evaluateHydrostaticPressureAt(
  world: WorldState,
  x: number,
  y: number,
  z: number,
  kind: LiquidKind,
  events: SimEvent[],
): void {
  const head = computeVerticalFluidHead(world, x, y, z, kind);
  if (head < 3) return;
  const { grid, hazards, raws } = world;
  const sourceTile = coordsToIndex(grid, x, y, z);

  for (const [dx, dy] of CARDINAL_DIRS) {
    const nx = x + dx;
    const ny = y + dy;
    if (!inBounds(grid, nx, ny, z)) continue;
    const nIdx = coordsToIndex(grid, nx, ny, z);
    if (hazards.seepingBarriers.has(nIdx)) continue;

    let threshold = 0;
    const shape = getTileShape(grid, nx, ny, z);
    if (shape === TileShape.SOLID_WALL) {
      const matDef = getMaterialDef(raws, getTileMaterial(grid, nx, ny, z));
      if (matDef.hardness <= 1) {
        threshold = 3;
      }
    } else if ((getTileFlagsAt(grid, nIdx) & TileFlag.BARRIER_BLOCKS_FLUID) !== 0) {
      const bId = getBuildingAtTile(world.buildings, nIdx);
      if (bId !== NO_BUILDING && isBuildingAlive(world.buildings, bId)) {
        const bMat = asMaterialId(getU16(world.buildings.columns.materialId, bId));
        const bMatDef = getMaterialDef(raws, bMat);
        if (bMatDef.materialClass === "WOOD") {
          threshold = 3;
        } else {
          threshold = 6;
        }
      }
    }

    if (threshold > 0 && head >= threshold) {
      const warningTicks = 40;
      hazards.seepingBarriers.set(nIdx, {
        headPressure: head,
        ruptureAtTick: world.tick + warningTicks,
        liquidKind: kind,
        sourceTile,
      });
      events.push({
        kind: "BarrierSeeping",
        tick: world.tick,
        tileIndex: nIdx,
        x: nx,
        y: ny,
        z,
        headPressure: head,
        ticksRemaining: warningTicks,
      });
    }
  }
}

function getBarrierRuptureThreshold(world: WorldState, tileIdx: TileIndex): number {
  const { grid, raws } = world;
  const shape = getTileShapeAt(grid, tileIdx);
  if (shape === TileShape.SOLID_WALL) {
    const bx = indexToX(grid, tileIdx);
    const by = indexToY(grid, tileIdx);
    const bz = indexToZ(grid, tileIdx);
    const matDef = getMaterialDef(raws, getTileMaterial(grid, bx, by, bz));
    return matDef.hardness <= 1 ? 3 : 0;
  }
  if ((getTileFlagsAt(grid, tileIdx) & TileFlag.BARRIER_BLOCKS_FLUID) !== 0) {
    const bId = getBuildingAtTile(world.buildings, tileIdx);
    if (bId !== NO_BUILDING && isBuildingAlive(world.buildings, bId)) {
      const bMat = asMaterialId(getU16(world.buildings.columns.materialId, bId));
      const bMatDef = getMaterialDef(raws, bMat);
      return bMatDef.materialClass === "WOOD" ? 3 : 6;
    }
  }
  return 0;
}

function stepSeepingBarriers(
  world: WorldState,
  events: SimEvent[],
  callbacks: HazardCallbacks,
): void {
  const { grid, hazards } = world;
  if (hazards.seepingBarriers.size === 0) return;

  const tiles = [...hazards.seepingBarriers.keys()].sort((a, b) => a - b);
  for (const tileIdx of tiles) {
    const entry = hazards.seepingBarriers.get(tileIdx);
    if (entry === undefined) continue;
    if (world.tickDiagnostics !== undefined) {
      world.tickDiagnostics.seepingBarriersTicked++;
    }

    const threshold = getBarrierRuptureThreshold(world, tileIdx);
    if (threshold === 0) {
      hazards.seepingBarriers.delete(tileIdx);
      continue;
    }

    const sx = indexToX(grid, entry.sourceTile);
    const sy = indexToY(grid, entry.sourceTile);
    const sz = indexToZ(grid, entry.sourceTile);
    const curHead = computeVerticalFluidHead(world, sx, sy, sz, entry.liquidKind);
    if (curHead < threshold) {
      hazards.seepingBarriers.delete(tileIdx);
      continue;
    }
    entry.headPressure = curHead;

    if (world.tick < entry.ruptureAtTick) continue;

    hazards.seepingBarriers.delete(tileIdx);
    const bx = indexToX(grid, tileIdx);
    const by = indexToY(grid, tileIdx);
    const bz = indexToZ(grid, tileIdx);

    if (getTileShapeAt(grid, tileIdx) === TileShape.SOLID_WALL) {
      callbacks.ruptureWallToFloor(world, bx, by, bz);
    } else {
      const bId = getBuildingAtTile(world.buildings, tileIdx);
      if (bId !== NO_BUILDING && isBuildingAlive(world.buildings, bId)) {
        callbacks.destroyBarrierBuilding(world, bId, events);
      }
    }

    wakeFluidAt(world, sx, sy, sz);
    wakeFluidAt(world, bx, by, bz);
    events.push({
      kind: "BarrierRuptured",
      tick: world.tick,
      tileIndex: tileIdx,
      x: bx,
      y: by,
      z: bz,
      liquidKind: entry.liquidKind,
    });
    emitAcousticPulse(world, bx, by, bz, 15, "BLAST", events);
  }
}

export function releaseCavernSpores(
  world: WorldState,
  breachTile: TileIndex,
  layer: StratumLayer,
  events: SimEvent[],
): void {
  if (layer !== StratumLayer.CAVERN_1 && layer !== StratumLayer.CAVERN_2) return;
  const { grid } = world;
  const bx = indexToX(grid, breachTile);
  const by = indexToY(grid, breachTile);
  const bz = indexToZ(grid, breachTile);

  addTileGas(world, bx, by, bz, GasType.SPORES, 120);
  for (const [dx, dy] of CARDINAL_DIRS) {
    const nx = bx + dx;
    const ny = by + dy;
    if (inBounds(grid, nx, ny, bz) && isTileRevealed(grid, nx, ny, bz)) {
      addTileGas(world, nx, ny, bz, GasType.SPORES, 80);
    }
  }

  events.push({
    kind: "SporesReleased",
    tick: world.tick,
    tileIndex: breachTile,
    x: bx,
    y: by,
    z: bz,
    layer,
  });
}

export function markWaterPoolFoul(
  world: WorldState,
  startTile: TileIndex,
  events: SimEvent[],
): number {
  const { grid, hazards } = world;
  if (
    getTileLiquidKindAt(grid, startTile) !== LiquidKind.WATER ||
    getTileLiquidAt(grid, startTile) === 0
  ) {
    return 0;
  }

  const visited = new Set<TileIndex>();
  const queue: TileIndex[] = [startTile];
  visited.add(startTile);
  let newlyFouled = 0;

  let head = 0;
  while (head < queue.length && visited.size <= FOUL_POOL_BFS_MAX) {
    const cur = queue[head] ?? startTile;
    head++;
    const ep = world.fluidEndpoints.get(cur);
    if (ep !== undefined && ep.mode === "SOURCE") continue;

    if (!hazards.foulWaterTiles.has(cur)) {
      hazards.foulWaterTiles.add(cur);
      newlyFouled++;
    }

    const cx = indexToX(grid, cur);
    const cy = indexToY(grid, cur);
    const cz = indexToZ(grid, cur);
    for (const [dx, dy] of CARDINAL_DIRS) {
      const nx = cx + dx;
      const ny = cy + dy;
      if (!inBounds(grid, nx, ny, cz)) continue;
      const nIdx = coordsToIndex(grid, nx, ny, cz);
      if (visited.has(nIdx)) continue;
      if (
        getTileLiquidKindAt(grid, nIdx) !== LiquidKind.WATER ||
        getTileLiquidAt(grid, nIdx) === 0
      ) {
        continue;
      }
      visited.add(nIdx);
      queue.push(nIdx);
    }
  }

  if (newlyFouled > 0) {
    events.push({
      kind: "PoolFouled",
      tick: world.tick,
      tileIndex: startTile,
      x: indexToX(grid, startTile),
      y: indexToY(grid, startTile),
      z: indexToZ(grid, startTile),
      tileCount: newlyFouled,
    });
  }
  return newlyFouled;
}

export function purifyWaterTile(
  world: WorldState,
  tileIdx: TileIndex,
  method: "BOILED" | "BREWED" | "PUMPED",
  events: SimEvent[],
): boolean {
  if (!world.hazards.foulWaterTiles.delete(tileIdx)) return false;
  events.push({
    kind: "PoolPurified",
    tick: world.tick,
    tileIndex: tileIdx,
    x: indexToX(world.grid, tileIdx),
    y: indexToY(world.grid, tileIdx),
    z: indexToZ(world.grid, tileIdx),
    method,
  });
  return true;
}

function stepFoulWaterExposure(world: WorldState): void {
  if (world.hazards.foulWaterTiles.size === 0) return;
  for (const tileIdx of world.hazards.foulWaterTiles) {
    if (
      getTileLiquidKindAt(world.grid, tileIdx) !== LiquidKind.WATER ||
      getTileLiquidAt(world.grid, tileIdx) === 0
    ) {
      world.hazards.foulWaterTiles.delete(tileIdx);
    }
  }
  if (world.hazards.foulWaterTiles.size === 0 || world.tick % 20 !== 0) return;
  const uc = world.units.columns;
  for (let rawId = 1; rawId < world.units.nextId; rawId++) {
    const uId = asUnitId(rawId);
    if (getU8(uc.alive, uId) === 0) continue;
    const uTile = asTileIndex(getU32(uc.tileIndex, uId));
    if (!world.hazards.foulWaterTiles.has(uTile)) continue;
    addZoneWoundFlags(world, uId, HitZone.TORSO, WoundFlag.INFECTION_RISK);
    uc.stress[uId] = Math.min(1000, getU16(uc.stress, uId) + 20);
    recordThought(world, uId, ThoughtKind.DRANK_FOUL_WATER, -16, 1200);
    setTileSpatter(
      world.grid,
      indexToX(world.grid, uTile),
      indexToY(world.grid, uTile),
      indexToZ(world.grid, uTile),
      SpatterFlag.VOMIT,
    );
    if (getU8(uc.faction, uId) === 0 && getU8(uc.medicalState, uId) === MedicalState.NONE) {
      uc.medicalState[uId] = MedicalState.NEEDS_RESCUE;
    }
  }
}

export function stepHazards(
  world: WorldState,
  events: SimEvent[],
  callbacks: HazardCallbacks,
): void {
  stepActiveFires(world, events);
  stepGasDiffusion(world, events, callbacks);
  stepStressedRoofs(world, events, callbacks);
  stepSeepingBarriers(world, events, callbacks);
  stepAcousticallyWokenUnits(world);
  stepFoulWaterExposure(world);
}
