import type {
  BuildingSnapshot,
  Command,
  GovernorPlugin,
  ReadonlyWorldView,
  UnitSnapshot,
} from "@adit/protocol";
import {
  getMaterialDef,
  LABOR_BIT_CONSTRUCTION,
  LABOR_BIT_HAULING,
  LABOR_BIT_MASONRY,
  LABOR_BIT_MINING,
  NO_BUILDING,
  type UnitId,
} from "@adit/raws";
import { createAutolaborPlugin } from "../autolabor";

// Numeric constants mirrored from @adit/sim-core (plugins-std may only import protocol + raws).
export const TILE_SHAPE_OPEN_SPACE = 0;
export const TILE_SHAPE_SOLID_WALL = 1;
export const TILE_SHAPE_FLOOR = 2;
export const TILE_SHAPE_RAMP_UP = 3;
export const TILE_SHAPE_STAIR_UP = 4;
export const TILE_SHAPE_STAIR_DOWN = 5;
export const TILE_SHAPE_STAIR_UP_DOWN = 6;

export const DESIG_NONE = 0;
export const DESIG_MINE = 1;
export const DESIG_STAIR_UP_DOWN = 5;
export const DESIG_SMOOTH = 7;

export const TILE_FLAG_SMOOTHED = 1 << 2;

export const AQUIFER_NONE = 0;
export const STRATUM_AQUIFER = 1;

export const ZONE_ROLE_BEDROOM = 1;
export const ZONE_ROLE_DINING = 2;
export const ZONE_ROLE_BARRACKS = 5;
export const ZONE_ROLE_MARKET = 7;
export const ZONE_ROLE_TAVERN = 8;
export const ZONE_ROLE_TEMPLE = 9;
export const ZONE_ROLE_GUILDHALL = 10;

export const STOCK_FLAG_FOR_EXPORT = 1;
export const UNIT_FACTION_CITIZEN = 0;
export const BUILDING_STATUS_COMPLETE = 4;

export interface GovernorOptions {
  readonly macroInterval?: number;
}

export interface GovernorCampAnchor {
  readonly cx: number;
  readonly cy: number;
  readonly surfaceZ: number;
  readonly shaftX: number;
  readonly shaftY: number;
  readonly stoneZ: number;
  readonly maxSafeDepthZ: number;
}

export interface SurvivalBootstrapState {
  anchor: GovernorCampAnchor | null;
  starterShaftIssued: boolean;
  starterQuarryIssued: boolean;
}

export function createSurvivalBootstrapState(): SurvivalBootstrapState {
  return {
    anchor: null,
    starterShaftIssued: false,
    starterQuarryIssued: false,
  };
}

export function resetSurvivalBootstrapState(state: SurvivalBootstrapState): void {
  state.anchor = null;
  state.starterShaftIssued = false;
  state.starterQuarryIssued = false;
}

export function clampCoord(value: number, min: number, max: number): number {
  if (value < min) return min;
  if (value > max) return max;
  return value;
}

export function coordKey(x: number, y: number, z: number): string {
  return `${x},${y},${z}`;
}

export function markFootprintOccupied(
  occupied: Set<string>,
  x: number,
  y: number,
  z: number,
  width: number,
  height: number,
): void {
  for (let dy = 0; dy < height; dy++) {
    for (let dx = 0; dx < width; dx++) {
      occupied.add(coordKey(x + dx, y + dy, z));
    }
  }
}

export function isInInteriorBounds(
  view: ReadonlyWorldView,
  x: number,
  y: number,
  z: number,
): boolean {
  return (
    x >= 1 && y >= 1 && z >= 1 && x < view.width - 1 && y < view.height - 1 && z < view.depth - 1
  );
}

/**
 * Infers the fortress camp center and surface Z purely from live `ReadonlyWorldView`
 * citizen positions and fort-owned tiles — zero hardcoded map coordinates.
 */
export function locateCampAnchor(view: ReadonlyWorldView): GovernorCampAnchor {
  const citizens = view
    .listUnits()
    .filter((u) => u.faction === UNIT_FACTION_CITIZEN && view.isTileRevealed(u.x, u.y, u.z));

  let cx = Math.floor(view.width / 2);
  let cy = Math.floor(view.height / 2);
  let surfaceZ = Math.max(2, Math.floor(view.depth / 2));

  if (citizens.length > 0) {
    let sumX = 0;
    let sumY = 0;
    const zCounts = new Map<number, number>();
    for (const c of citizens) {
      sumX += c.x;
      sumY += c.y;
      zCounts.set(c.z, (zCounts.get(c.z) ?? 0) + 1);
    }
    cx = Math.round(sumX / citizens.length);
    cy = Math.round(sumY / citizens.length);
    let bestZ = citizens[0]?.z ?? surfaceZ;
    let bestCount = -1;
    for (const [z, count] of zCounts) {
      if (count > bestCount || (count === bestCount && z > bestZ)) {
        bestZ = z;
        bestCount = count;
      }
    }
    surfaceZ = bestZ;
  } else {
    // Fallback: inspect middle column top-down for the highest revealed floor.
    for (let z = view.depth - 2; z >= 1; z--) {
      if (view.isTileRevealed(cx, cy, z) && view.getTileShape(cx, cy, z) === TILE_SHAPE_FLOOR) {
        surfaceZ = z;
        break;
      }
    }
  }

  // Refine surfaceZ to a revealed fort-owned tile if the average landed slightly off-elevation.
  let bestDist = Number.POSITIVE_INFINITY;
  let refinedX = cx;
  let refinedY = cy;
  let refinedZ = surfaceZ;
  for (let dy = -6; dy <= 6; dy++) {
    for (let dx = -6; dx <= 6; dx++) {
      const tx = cx + dx;
      const ty = cy + dy;
      if (!isInInteriorBounds(view, tx, ty, surfaceZ)) continue;
      if (
        view.isTileFortOwned(tx, ty, surfaceZ) &&
        view.getTileShape(tx, ty, surfaceZ) === TILE_SHAPE_FLOOR
      ) {
        const dist = dx * dx + dy * dy;
        if (dist < bestDist) {
          bestDist = dist;
          refinedX = tx;
          refinedY = ty;
          refinedZ = surfaceZ;
        }
      }
    }
  }

  // Pick a dry solid-floor shaft tile near the camp center.
  let shaftX = clampCoord(refinedX + 3, 2, view.width - 3);
  let shaftY = clampCoord(refinedY, 2, view.height - 3);
  for (let radius = 0; radius <= 5; radius++) {
    let found = false;
    for (let dy = -radius; dy <= radius && !found; dy++) {
      for (let dx = -radius; dx <= radius && !found; dx++) {
        const tx = refinedX + 3 + dx;
        const ty = refinedY + dy;
        if (!isInInteriorBounds(view, tx, ty, refinedZ)) continue;
        if (
          view.getTileShape(tx, ty, refinedZ) === TILE_SHAPE_FLOOR &&
          view.getTileLiquid(tx, ty, refinedZ) === 0 &&
          view.getTileBuildingId(tx, ty, refinedZ) === NO_BUILDING
        ) {
          shaftX = tx;
          shaftY = ty;
          found = true;
        }
      }
    }
    if (found) break;
  }

  // Walk downward stopping before any aquifer stratum or aquifer tile so starter quarries stay dry.
  let maxSafeDepthZ = refinedZ;
  for (let z = refinedZ - 1; z >= Math.max(2, refinedZ - 12); z--) {
    if (
      view.getTileStratumLayer(shaftX, shaftY, z) === STRATUM_AQUIFER ||
      view.getTileAquifer(shaftX, shaftY, z) !== AQUIFER_NONE ||
      view.getTileLiquid(shaftX, shaftY, z) > 0
    ) {
      break;
    }
    const shape = view.getTileShape(shaftX, shaftY, z);
    if (shape === TILE_SHAPE_OPEN_SPACE) break;
    maxSafeDepthZ = z;
  }

  // Target stone layer at depth >= 3 below surface (so sandstone/limestone drops boulders).
  const preferredStoneZ = Math.max(2, refinedZ - 5);
  const stoneZ = Math.min(refinedZ - 1, Math.max(maxSafeDepthZ, preferredStoneZ));

  return {
    cx: refinedX,
    cy: refinedY,
    surfaceZ: refinedZ,
    shaftX,
    shaftY,
    stoneZ: stoneZ < refinedZ ? stoneZ : Math.max(1, refinedZ - 1),
    maxSafeDepthZ,
  };
}

export function isFootprintBuildable(
  view: ReadonlyWorldView,
  x: number,
  y: number,
  z: number,
  width: number,
  height: number,
  occupied: ReadonlySet<string>,
  requireSoil = false,
): boolean {
  for (let dy = 0; dy < height; dy++) {
    for (let dx = 0; dx < width; dx++) {
      const tx = x + dx;
      const ty = y + dy;
      if (!isInInteriorBounds(view, tx, ty, z)) return false;
      if (occupied.has(coordKey(tx, ty, z))) return false;
      if (view.getTileShape(tx, ty, z) !== TILE_SHAPE_FLOOR) return false;
      if (view.getTileLiquid(tx, ty, z) > 0) return false;
      if (view.getTileBuildingId(tx, ty, z) !== NO_BUILDING) return false;
      if (view.getConstructionPlan(tx, ty, z) !== undefined) return false;
      if (requireSoil) {
        const matId = view.getTileMaterial(tx, ty, z);
        if (getMaterialDef(view.raws, matId).materialClass !== "SOIL") return false;
      }
    }
  }
  return true;
}

export function findNearestBuildableSpot(
  view: ReadonlyWorldView,
  targetX: number,
  targetY: number,
  z: number,
  width: number,
  height: number,
  maxRadius: number,
  occupied: ReadonlySet<string>,
  requireSoil = false,
): { readonly x: number; readonly y: number } | null {
  if (isFootprintBuildable(view, targetX, targetY, z, width, height, occupied, requireSoil)) {
    return { x: targetX, y: targetY };
  }
  for (let r = 1; r <= maxRadius; r++) {
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.abs(dx) !== r && Math.abs(dy) !== r) continue;
        const tx = targetX + dx;
        const ty = targetY + dy;
        if (isFootprintBuildable(view, tx, ty, z, width, height, occupied, requireSoil)) {
          return { x: tx, y: ty };
        }
      }
    }
  }
  return null;
}

export function countBuildingsByCode(
  buildings: readonly BuildingSnapshot[],
  workshopCode: string,
): number {
  let count = 0;
  for (const b of buildings) {
    if (b.workshopCode === workshopCode) count += 1;
  }
  return count;
}

export function hasBuilding(buildings: readonly BuildingSnapshot[], workshopCode: string): boolean {
  return countBuildingsByCode(buildings, workshopCode) > 0;
}

export function hasCompleteBuilding(
  buildings: readonly BuildingSnapshot[],
  workshopCode: string,
): boolean {
  return buildings.some(
    (b) => b.workshopCode === workshopCode && b.status === BUILDING_STATUS_COMPLETE,
  );
}

export function ensureWorkshop(
  view: ReadonlyWorldView,
  buildings: readonly BuildingSnapshot[],
  occupied: Set<string>,
  out: Command[],
  workshopCode: string,
  targetX: number,
  targetY: number,
  z: number,
  width: number,
  height: number,
  desiredCount = 1,
  searchRadius = 8,
): boolean {
  if (countBuildingsByCode(buildings, workshopCode) >= desiredCount) return false;
  const spot = findNearestBuildableSpot(
    view,
    targetX,
    targetY,
    z,
    width,
    height,
    searchRadius,
    occupied,
  );
  if (spot === null) return false;
  out.push({
    kind: "PlaceBuilding",
    workshopCode,
    x: spot.x,
    y: spot.y,
    z,
  });
  markFootprintOccupied(occupied, spot.x, spot.y, z, width, height);
  return true;
}

export function ensureWorkOrder(
  existingOrders: Set<string>,
  out: Command[],
  reactionCode: string,
  batchSize: number,
  itemCode: string,
  threshold: number,
): void {
  if (existingOrders.has(reactionCode)) return;
  out.push({
    kind: "AddWorkOrder",
    reactionCode,
    batchSize,
    conditions: [{ itemCode, op: "LT", threshold }],
  });
  existingOrders.add(reactionCode);
}

export function isMineableSafeWall(
  view: ReadonlyWorldView,
  x: number,
  y: number,
  z: number,
): boolean {
  if (!isInInteriorBounds(view, x, y, z)) return false;
  if (view.getTileShape(x, y, z) !== TILE_SHAPE_SOLID_WALL) return false;
  if (view.getTileDesignation(x, y, z) !== DESIG_NONE) return false;
  if (view.getTileStratumLayer(x, y, z) === STRATUM_AQUIFER) return false;
  if (view.getTileAquifer(x, y, z) !== AQUIFER_NONE) return false;
  if (view.getTileLiquid(x, y, z) > 0) return false;
  return true;
}

export function emitSafeMineBox(
  view: ReadonlyWorldView,
  out: Command[],
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  z: number,
  excludeKeys?: ReadonlySet<string>,
): number {
  const minX = clampCoord(Math.min(x0, x1), 2, view.width - 3);
  const maxX = clampCoord(Math.max(x0, x1), 2, view.width - 3);
  const minY = clampCoord(Math.min(y0, y1), 2, view.height - 3);
  const maxY = clampCoord(Math.max(y0, y1), 2, view.height - 3);
  let count = 0;
  for (let y = minY; y <= maxY; y++) {
    let runStart = -1;
    for (let x = minX; x <= maxX + 1; x++) {
      const ok =
        x <= maxX &&
        isMineableSafeWall(view, x, y, z) &&
        (excludeKeys === undefined || !excludeKeys.has(coordKey(x, y, z)));
      if (ok && runStart < 0) {
        runStart = x;
      } else if (!ok && runStart >= 0) {
        out.push({
          kind: "DesignateBox",
          x0: runStart,
          y0: y,
          z0: z,
          x1: x - 1,
          y1: y,
          z1: z,
          designation: DESIG_MINE,
        });
        count += x - runStart;
        runStart = -1;
      }
    }
  }
  return count;
}

export function markExistingBuildingsOccupied(
  buildings: readonly BuildingSnapshot[],
  occupied: Set<string>,
): void {
  for (const b of buildings) {
    markFootprintOccupied(occupied, b.originX, b.originY, b.originZ, b.width, b.height);
  }
}

export function buildAutolaborCommands(view: ReadonlyWorldView): Command[] {
  const plugin = createAutolaborPlugin({ tickInterval: 1, minHaulers: 1 });
  const raw = plugin.onTick?.(view) ?? [];
  const constructionPlans = view.getConstructionPlanCount();
  const pendingMining = view.getJobQueueSummary().pendingMining;
  if (constructionPlans === 0 && pendingMining === 0) {
    return [...raw];
  }

  // Ensure masonry/construction stays staffed when terrain construction plans are active
  // (getJobQueueSummary does not count WorldState.constructions under queuedByLaborBit).
  const citizens = view
    .listUnits()
    .filter((u) => u.faction === UNIT_FACTION_CITIZEN && !u.onlyAssignedLabors)
    .sort((a, b) => a.id - b.id);
  if (citizens.length === 0) return [...raw];

  const desiredByUnit = new Map<UnitId, number>();
  for (const c of citizens) {
    desiredByUnit.set(c.id, c.laborMask);
  }
  for (const cmd of raw) {
    if (cmd.kind === "SetUnitLabor") {
      for (const u of cmd.updates) {
        desiredByUnit.set(u.unitId, u.laborMask);
      }
    }
  }

  if (constructionPlans > 0) {
    const builders = Math.min(2, citizens.length);
    for (let i = 0; i < builders; i++) {
      const c = citizens[i];
      if (c === undefined) break;
      const cur = desiredByUnit.get(c.id) ?? c.laborMask;
      desiredByUnit.set(c.id, cur | LABOR_BIT_MASONRY | LABOR_BIT_CONSTRUCTION | LABOR_BIT_HAULING);
    }
  }
  if (pendingMining > 0) {
    const miners = Math.min(2, citizens.length);
    for (let i = 0; i < miners; i++) {
      const c = citizens[citizens.length - 1 - i];
      if (c === undefined) break;
      const cur = desiredByUnit.get(c.id) ?? c.laborMask;
      desiredByUnit.set(c.id, cur | LABOR_BIT_MINING);
    }
  }

  const updates: { unitId: UnitId; laborMask: number }[] = [];
  for (const c of citizens) {
    const next = desiredByUnit.get(c.id) ?? c.laborMask;
    if (next !== c.laborMask) {
      updates.push({ unitId: c.id, laborMask: next });
    }
  }
  if (updates.length === 0) return [];
  return [{ kind: "SetUnitLabor", updates }];
}

export function buildSurvivalBootstrapCommands(
  view: ReadonlyWorldView,
  state: SurvivalBootstrapState,
  occupied: Set<string>,
  options?: {
    readonly quarryRadius?: number;
    readonly blocksThreshold?: number;
    readonly skipZones?: boolean;
  },
): { readonly anchor: GovernorCampAnchor; readonly commands: Command[] } {
  if (state.anchor === null) {
    state.anchor = locateCampAnchor(view);
  }
  const anchor = state.anchor;
  const { cx, cy, surfaceZ, shaftX, shaftY, stoneZ } = anchor;
  const out: Command[] = [];

  const buildings = view.listBuildings();
  const zones = view.listZones();
  const stockpiles = view.listStockpiles();
  const existingOrders = new Set(view.listWorkOrders().map((wo) => wo.reactionCode));
  const stocks = view.getItemStockCounts();

  markExistingBuildingsOccupied(buildings, occupied);
  // Keep starter shaft tile unobstructed by surface workshops.
  occupied.add(coordKey(shaftX, shaftY, surfaceZ));

  // Starter shaft down to stone layer (strictly staying above aquifer strata).
  if (!state.starterShaftIssued) {
    for (let z = surfaceZ; z >= stoneZ; z--) {
      if (
        view.getTileStratumLayer(shaftX, shaftY, z) === STRATUM_AQUIFER ||
        view.getTileAquifer(shaftX, shaftY, z) !== AQUIFER_NONE
      ) {
        break;
      }
      const shape = view.getTileShape(shaftX, shaftY, z);
      if (
        (shape === TILE_SHAPE_FLOOR || shape === TILE_SHAPE_SOLID_WALL) &&
        view.getTileDesignation(shaftX, shaftY, z) === DESIG_NONE
      ) {
        out.push({
          kind: "DesignateBox",
          x0: shaftX,
          y0: shaftY,
          z0: z,
          x1: shaftX,
          y1: shaftY,
          z1: z,
          designation: DESIG_STAIR_UP_DOWN,
        });
      }
    }
    state.starterShaftIssued = true;
  }

  // Compact starter quarry at stoneZ to produce boulders/flux cleanly (never overwrite shaft stairs).
  if (!state.starterQuarryIssued) {
    const r = options?.quarryRadius ?? 2;
    const stairExclude = new Set<string>([coordKey(shaftX, shaftY, stoneZ)]);
    emitSafeMineBox(
      view,
      out,
      shaftX - r,
      shaftY - r,
      shaftX + r,
      shaftY + r,
      stoneZ,
      stairExclude,
    );
    state.starterQuarryIssued = true;
  }

  // Core survival workshops.
  ensureWorkshop(view, buildings, occupied, out, "CARPENTER", cx - 5, cy - 3, surfaceZ, 3, 3);
  ensureWorkshop(view, buildings, occupied, out, "STILL", cx - 5, cy + 1, surfaceZ, 3, 3);
  ensureWorkshop(view, buildings, occupied, out, "KITCHEN", cx - 1, cy + 4, surfaceZ, 3, 3);
  ensureWorkshop(view, buildings, occupied, out, "MASON", cx + 3, cy + 4, surfaceZ, 3, 3);

  // Soil farm plots (3 tiles) for sustainable food/drink loop.
  const farmCount = countBuildingsByCode(buildings, "FARM_PLOT");
  for (let i = farmCount; i < 3; i++) {
    const spot = findNearestBuildableSpot(
      view,
      cx - 1 + i,
      cy - 2,
      surfaceZ,
      1,
      1,
      7,
      occupied,
      true,
    );
    if (spot !== null) {
      out.push({
        kind: "PlaceBuilding",
        workshopCode: "FARM_PLOT",
        x: spot.x,
        y: spot.y,
        z: surfaceZ,
      });
      markFootprintOccupied(occupied, spot.x, spot.y, surfaceZ, 1, 1);
    }
  }

  // Starter furniture once crafted.
  if ((stocks["BED"] ?? 0) > 0 && countBuildingsByCode(buildings, "BED_BUILDING") < 2) {
    const spot = findNearestBuildableSpot(view, cx - 2, cy + 1, surfaceZ, 1, 1, 6, occupied);
    if (spot !== null) {
      out.push({
        kind: "PlaceBuilding",
        workshopCode: "BED_BUILDING",
        x: spot.x,
        y: spot.y,
        z: surfaceZ,
      });
      markFootprintOccupied(occupied, spot.x, spot.y, surfaceZ, 1, 1);
    }
  }

  // Starter stockpiles.
  const presets = new Set(stockpiles.map((s) => s.presetCode));
  if (!presets.has("WOOD")) {
    out.push({
      kind: "CreateStockpile",
      x0: clampCoord(cx - 5, 2, view.width - 3),
      y0: clampCoord(cy - 5, 2, view.height - 3),
      z0: surfaceZ,
      x1: clampCoord(cx - 3, 2, view.width - 3),
      y1: clampCoord(cy - 4, 2, view.height - 3),
      z1: surfaceZ,
      presetCode: "WOOD",
    });
  }
  if (!presets.has("FOOD")) {
    out.push({
      kind: "CreateStockpile",
      x0: clampCoord(cx - 1, 2, view.width - 3),
      y0: clampCoord(cy + 1, 2, view.height - 3),
      z0: surfaceZ,
      x1: clampCoord(cx + 1, 2, view.width - 3),
      y1: clampCoord(cy + 2, 2, view.height - 3),
      z1: surfaceZ,
      presetCode: "FOOD",
    });
  }
  if (!presets.has("DRINK")) {
    out.push({
      kind: "CreateStockpile",
      x0: clampCoord(cx - 1, 2, view.width - 3),
      y0: clampCoord(cy - 5, 2, view.height - 3),
      z0: surfaceZ,
      x1: clampCoord(cx + 1, 2, view.width - 3),
      y1: clampCoord(cy - 4, 2, view.height - 3),
      z1: surfaceZ,
      presetCode: "DRINK",
    });
  }

  // Core civic zones.
  if (options?.skipZones !== true) {
    const roleSet = new Set(zones.map((z) => z.role));
    if (!roleSet.has(ZONE_ROLE_DINING)) {
      out.push({
        kind: "CreateZone",
        role: ZONE_ROLE_DINING,
        x0: clampCoord(cx - 2, 2, view.width - 3),
        y0: clampCoord(cy, 2, view.height - 3),
        z0: surfaceZ,
        x1: clampCoord(cx, 2, view.width - 3),
        y1: clampCoord(cy + 1, 2, view.height - 3),
        z1: surfaceZ,
      });
    }
    if (!roleSet.has(ZONE_ROLE_BEDROOM)) {
      out.push({
        kind: "CreateZone",
        role: ZONE_ROLE_BEDROOM,
        x0: clampCoord(cx - 3, 2, view.width - 3),
        y0: clampCoord(cy + 1, 2, view.height - 3),
        z0: surfaceZ,
        x1: clampCoord(cx - 2, 2, view.width - 3),
        y1: clampCoord(cy + 2, 2, view.height - 3),
        z1: surfaceZ,
      });
    }
  }

  // Sustainable food/booze/construction work orders.
  ensureWorkOrder(existingOrders, out, "BREW_DRINK", 3, "DRINK", 30);
  ensureWorkOrder(existingOrders, out, "COOK_MEAL", 2, "MEAL", 20);
  ensureWorkOrder(existingOrders, out, "PLANT_CROPS", 3, "PLANT", 30);
  ensureWorkOrder(existingOrders, out, "MAKE_BED", 1, "BED", 6);
  ensureWorkOrder(existingOrders, out, "MAKE_DOOR", 1, "DOOR", 4);
  ensureWorkOrder(existingOrders, out, "MAKE_BLOCKS", 2, "BLOCK", options?.blocksThreshold ?? 20);

  return { anchor, commands: out };
}

export function listLiveCitizens(view: ReadonlyWorldView): readonly UnitSnapshot[] {
  return view
    .listUnits()
    .filter((u) => u.faction === UNIT_FACTION_CITIZEN)
    .sort((a, b) => a.id - b.id);
}

export function validateMacroIntervalOption(
  interval: number | undefined,
  fallback: number,
): number {
  const chosen = interval ?? fallback;
  if (!Number.isInteger(chosen) || chosen <= 0) {
    throw new Error(`macroInterval must be a positive integer, got ${String(chosen)}`);
  }
  return chosen;
}

export type GovernorFactory = (options?: GovernorOptions) => GovernorPlugin;
