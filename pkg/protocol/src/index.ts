import type { CivCommand, CivEvent, ReadonlyCivWorldState } from "@adit/civ-core";
import {
  asBuildingId,
  asItemId,
  asItemTypeId,
  asJobId,
  asMaterialId,
  asReactionId,
  asRegionId,
  asStockpileId,
  asTileIndex,
  asUnitId,
  asWorkOrderId,
  asWorkshopTypeId,
  asZoneId,
  type BuildingId,
  getReactionDef,
  getWorkshopTypeDef,
  type ItemId,
  type ItemTypeId,
  type JobId,
  LABOR_BIT_CONSTRUCTION,
  LABOR_BIT_FARMING,
  LABOR_BIT_HAULING,
  LABOR_BIT_MASONRY,
  LABOR_BIT_MINING,
  type MaterialId,
  NO_BUILDING,
  NO_STOCKPILE,
  type RawRegistry,
  type ReactionId,
  type RegionId,
  type StockpileId,
  type TileIndex,
  type UnitId,
  type WorkOrderId,
  type WorkshopTypeId,
  type ZoneId,
} from "@adit/raws";
import type {
  BuildingStatus,
  DebugEntityKind,
  DesignationFlag,
  ReadonlyWorldState,
  SimCommand,
  SimEvent,
  SpatterFlag,
  StockpilePresetCode,
  TileShape,
  UnitFaction,
  UnitStatus,
  WorkOrderConditionOp,
  ZoneRole,
} from "@adit/sim-core";

export type Command = SimCommand | CivCommand;
export type TickEvent = SimEvent | CivEvent;

export interface UnitSnapshot {
  readonly id: UnitId;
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
  readonly skills: readonly number[];
}

export interface ItemSnapshot {
  readonly id: ItemId;
  readonly itemTypeId: ItemTypeId;
  readonly itemCode: string;
  readonly materialId: MaterialId;
  readonly count: number;
  readonly locationKind: number;
  readonly locationTarget: number;
  readonly reserved: boolean;
}

export interface StockpileSnapshot {
  readonly id: StockpileId;
  readonly presetCode: StockpilePresetCode;
  readonly tileCount: number;
  readonly maxStacksPerTile: number;
}

export interface ZoneSnapshot {
  readonly id: ZoneId;
  readonly role: ZoneRole;
  readonly ownerUnitId: UnitId;
  readonly tileCount: number;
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
  readonly queueLength: number;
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
  getTileLiquid(x: number, y: number, z: number): number;
  getTileSpatter(x: number, y: number, z: number): SpatterFlag;
  getTileDesignation(x: number, y: number, z: number): DesignationFlag;
  getTileRegion(x: number, y: number, z: number): RegionId;
  getTileItems(x: number, y: number, z: number): readonly ItemSnapshot[];
  getTileBuildingId(x: number, y: number, z: number): BuildingId;
  getTileStockpileId(x: number, y: number, z: number): StockpileId;
  getTileZoneRoles(x: number, y: number, z: number): readonly ZoneRole[];
  getFreeItemsInRegion(itemTypeId: ItemTypeId, regionId: RegionId): readonly ItemId[];
  listIdleUnits(): readonly UnitId[];
  listUnits(): readonly UnitSnapshot[];
  getUnitInfo(unitId: UnitId): UnitSnapshot | null;
  listItems(): readonly ItemSnapshot[];
  getItemStockCounts(): Readonly<Record<string, number>>;
  listStockpiles(): readonly StockpileSnapshot[];
  listZones(): readonly ZoneSnapshot[];
  listBuildings(): readonly BuildingSnapshot[];
  listWorkOrders(): readonly WorkOrderSnapshot[];
  getJobQueueSummary(): JobQueueSummary;
  getTileItemCount(x: number, y: number, z: number): number;
  getDesignatedCount(): number;
}

export interface AditPlugin {
  readonly name: string;
  readonly tickInterval: number;
  onTick?(view: ReadonlyWorldView): readonly Command[];
  onEvent?(event: TickEvent, view: ReadonlyWorldView): readonly Command[];
}

export type ReadonlyCivView = Pick<ReadonlyCivWorldState, "schemaVersion" | "day" | "nodeIds">;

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

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isFiniteInt(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value);
}

function isValidDesignation(value: unknown): value is Exclude<DesignationFlag, 0> {
  return isFiniteInt(value) && value >= 1 && value <= 7;
}

function isValidZoneRole(value: unknown): value is Exclude<ZoneRole, 0> {
  return isFiniteInt(value) && value >= 1 && value <= 3;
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
  if (kind === "SpawnDebugEntity") {
    const { entityKind, x, y, z, materialCode, count, laborMask, onlyAssignedLabors } = raw;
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
  if (kind === "CreateZone") {
    const { role, x0, y0, z0, x1, y1, z1, ownerUnitId } = raw;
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
    const { role, x, y, z, maxTiles, ownerUnitId } = raw;
    if (!isValidZoneRole(role) || !isFiniteInt(x) || !isFiniteInt(y) || !isFiniteInt(z)) {
      throw new Error("Invalid FloodFillZone command payload");
    }
    if (maxTiles !== undefined && (!isFiniteInt(maxTiles) || maxTiles <= 0)) {
      throw new Error("FloodFillZone.maxTiles must be positive int");
    }
    if (ownerUnitId !== undefined && (!isFiniteInt(ownerUnitId) || ownerUnitId < 0)) {
      throw new Error("FloodFillZone.ownerUnitId must be non-negative int");
    }
    return {
      kind: "FloodFillZone",
      role,
      x,
      y,
      z,
      ...(maxTiles !== undefined ? { maxTiles } : {}),
      ...(ownerUnitId !== undefined ? { ownerUnitId: asUnitId(ownerUnitId) } : {}),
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
    const { workshopCode, x, y, z, width, height, requiresSmoothedFloor } = raw;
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
    return {
      kind: "PlaceBuilding",
      workshopCode,
      x,
      y,
      z,
      ...(width !== undefined ? { width } : {}),
      ...(height !== undefined ? { height } : {}),
      ...(requiresSmoothedFloor !== undefined ? { requiresSmoothedFloor } : {}),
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
    const { count, edge, z } = raw;
    if (!isFiniteInt(count) || count <= 0) {
      throw new Error("Invalid SpawnRaid command payload");
    }
    if (edge !== undefined && (typeof edge !== "string" || !VALID_EDGES.has(edge))) {
      throw new Error("Invalid SpawnRaid.edge");
    }
    if (z !== undefined && !isFiniteInt(z)) {
      throw new Error("Invalid SpawnRaid.z");
    }
    return {
      kind: "SpawnRaid",
      count,
      ...(edge !== undefined ? { edge: edge as "NORTH" | "SOUTH" | "EAST" | "WEST" } : {}),
      ...(z !== undefined ? { z } : {}),
    };
  }
  if (kind === "AdvanceCivDay") {
    const dayIndex = raw["dayIndex"];
    if (!isFiniteInt(dayIndex) || dayIndex < 0) {
      throw new Error("Invalid AdvanceCivDay command payload");
    }
    return { kind: "AdvanceCivDay", dayIndex };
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
      locationKind: world.placement.locationKind[itemId] ?? 0,
      locationTarget: world.placement.locationTarget[itemId] ?? 0,
      reserved: world.reservations.jobByResource.has(`1:${itemId}`),
    });
  };

  const makeUnitSnapshot = (unitId: UnitId): UnitSnapshot => {
    const uc = world.units.columns;
    const tileIdx = uc.tileIndex[unitId] ?? 0;
    const x = tileIdx % width;
    const y = Math.floor(tileIdx / width) % height;
    const z = Math.floor(tileIdx / (width * height));
    return Object.freeze({
      id: unitId,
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
      activeJobId: asJobId(uc.activeJobId[unitId] ?? 0),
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
    getTileLiquid(x: number, y: number, z: number): number {
      const { chunk, offset } = resolveTile(x, y, z);
      return chunk.liquidDepth[offset] ?? 0;
    },
    getTileSpatter(x: number, y: number, z: number): SpatterFlag {
      const { chunk, offset } = resolveTile(x, y, z);
      return (chunk.spatterFlag[offset] ?? 0) as SpatterFlag;
    },
    getTileDesignation(x: number, y: number, z: number): DesignationFlag {
      const { chunk, offset } = resolveTile(x, y, z);
      return (chunk.designationFlags[offset] ?? 0) as DesignationFlag;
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
            queueLength: world.buildings.reactionQueues.get(bId)?.length ?? 0,
          }),
        );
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
      for (const tileIdx of world.designatedTiles) {
        const x = tileIdx % width;
        const y = Math.floor(tileIdx / width) % height;
        const z = Math.floor(tileIdx / (width * height));
        const { chunk, offset } = resolveTile(x, y, z);
        const flag = chunk.designationFlags[offset] ?? 0;
        if (flag === 7) pendingSmoothing += 1;
        else if (flag !== 0) pendingMining += 1;
      }
      const queuedByLaborBit: Record<string, number> = {};
      const addLabor = (bit: number, amount: number): void => {
        if (amount <= 0) return;
        const key = String(bit);
        queuedByLaborBit[key] = (queuedByLaborBit[key] ?? 0) + amount;
      };
      addLabor(LABOR_BIT_MINING, pendingMining);
      addLabor(LABOR_BIT_MASONRY, pendingSmoothing);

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
  });
}

export * from "./ipc";
export * from "./worker-bus";

export type {
  BuildingStatus,
  CivCommand,
  CivEvent,
  DebugEntityKind,
  DesignationFlag,
  SimCommand,
  SimEvent,
  SpatterFlag,
  StockpilePresetCode,
  TileShape,
  UnitFaction,
  UnitStatus,
  WorkOrderConditionOp,
  ZoneRole,
};
