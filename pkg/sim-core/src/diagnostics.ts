import {
  ALL_LABOR_TAGS,
  asItemId,
  asItemTypeId,
  asMaterialId,
  asUnitId,
  asWorkshopTypeId,
  getItemTypeDef,
  getMaterialDef,
  getReactionDef,
  getWorkshopTypeDef,
  type ItemTypeId,
  LABOR_BIT_BY_TAG,
  LABOR_BIT_CONSTRUCTION,
  LABOR_BIT_FARMING,
  LABOR_BIT_MASONRY,
  LABOR_BIT_MINING,
  LABOR_BIT_WOODCUTTING,
  NO_BUILDING,
  NO_REGION,
  type RegionId,
  type TileIndex,
} from "@adit/raws";
import { MedicalState } from "./combat";
import {
  coordsToIndex,
  DesignationFlag,
  getTileDesignationAt,
  getTileFlagsAt,
  getTileMaterialAt,
  getTileShapeAt,
  getTileSpatterAt,
  inBounds,
  indexToX,
  indexToY,
  indexToZ,
  isTileWalkable,
  isTileWalkableAt,
  SpatterFlag,
  TileFlag,
  TileShape,
} from "./grid";
import { getTileRegion } from "./regions";
import type { ReadonlyWorldState } from "./sim";
import { getU8, getU16, getU32 } from "./soa/access";
import {
  BuildingStatus,
  getBuildingAtTile,
  getBuildingCenterTile,
  isBuildingAlive,
} from "./stores/buildings";
import {
  getFreeItemsInRegion,
  getItemLocationKind,
  getItemTileIndex,
  getUnitEquippedItems,
  LocationKind,
} from "./tables/placement";
import {
  getAvailableItemCount,
  getItemReservedCount,
  isResourceReserved,
  ResourceKind,
} from "./tables/reservation";

export type StallKind =
  | "SUSPENDED"
  | "BLOCKED_FOOTPRINT"
  | "UNREACHABLE_TILE"
  | "RESERVED_STOCK"
  | "UNREACHABLE_INPUT"
  | "MISSING_INPUT"
  | "NO_ELIGIBLE_WORKER";

export interface StallDiagnostic {
  readonly kind: StallKind;
  readonly message: string;
  readonly itemCode?: string;
  readonly regionId?: RegionId;
  readonly otherRegionId?: RegionId;
  readonly otherRegionCount?: number;
  readonly reservedCount?: number;
}

function itemMatchesMaterialFilter(
  world: ReadonlyWorldState,
  materialId: number,
  filter: string,
): boolean {
  if (filter === "ANY") return true;
  if (materialId <= 0) return false;
  const mat = getMaterialDef(world.raws, asMaterialId(materialId));
  return mat.code === filter || mat.materialClass === filter;
}

function formatItemRequirementLabel(
  world: ReadonlyWorldState,
  candidateItemTypeIds: readonly ItemTypeId[],
  materialFilter: string,
): string {
  const firstId = candidateItemTypeIds[0];
  const itemCode = firstId !== undefined ? getItemTypeDef(world.raws, firstId).code : "ITEM";
  if (materialFilter !== "ANY") {
    return `${materialFilter}_${itemCode}`;
  }
  return itemCode;
}

function laborBitToLabel(laborBit: number): string {
  for (const tag of ALL_LABOR_TAGS) {
    if (LABOR_BIT_BY_TAG[tag] === laborBit) return tag;
  }
  return "LABOR";
}

function collectAdjacentWalkableRegions(
  world: ReadonlyWorldState,
  x: number,
  y: number,
  z: number,
): RegionId[] {
  const set = new Set<RegionId>();
  const offsets: readonly (readonly [number, number])[] = [
    [0, 0],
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
    const reg = getTileRegion(world.regions, coordsToIndex(world.grid, nx, ny, z));
    if (reg !== NO_REGION) set.add(reg);
  }
  return Array.from(set).sort((a, b) => a - b);
}

function diagnoseItemRequirement(
  world: ReadonlyWorldState,
  targetRegions: readonly RegionId[],
  candidateItemTypeIds: readonly ItemTypeId[],
  needCount: number,
  materialFilter: string,
): StallDiagnostic | null {
  const primaryRegion = targetRegions[0] ?? NO_REGION;
  const targetRegionSet = new Set<RegionId>(targetRegions);
  const candidateSet = new Set<ItemTypeId>(candidateItemTypeIds);
  const label = formatItemRequirementLabel(world, candidateItemTypeIds, materialFilter);

  // Check 1: Free available stock in targetRegions
  let availableInTarget = 0;
  for (const reg of targetRegions) {
    for (const itId of candidateItemTypeIds) {
      const freeIds = getFreeItemsInRegion(world.placement, itId, reg);
      if (freeIds === undefined) continue;
      for (const itemId of freeIds) {
        if (getU8(world.items.columns.alive, itemId) !== 1) continue;
        if (
          !itemMatchesMaterialFilter(
            world,
            getU16(world.items.columns.materialId, itemId),
            materialFilter,
          )
        ) {
          continue;
        }
        const count = getU32(world.items.columns.count, itemId);
        availableInTarget += getAvailableItemCount(world.reservations, itemId, count);
        if (availableInTarget >= needCount) return null;
      }
    }
  }

  // Scan all alive ON_TILE matching items to distinguish RESERVED_STOCK vs UNREACHABLE_INPUT vs MISSING_INPUT
  let reservedInTarget = 0;
  const otherRegionCounts = new Map<RegionId, number>();

  const ic = world.items.columns;
  for (let rawId = 1; rawId < world.items.nextId; rawId++) {
    const itemId = asItemId(rawId);
    if (getU8(ic.alive, itemId) !== 1) continue;
    if (getItemLocationKind(world.placement, itemId) !== LocationKind.ON_TILE) continue;
    const itId = asItemTypeId(getU16(ic.itemTypeId, itemId));
    if (!candidateSet.has(itId)) continue;
    if (!itemMatchesMaterialFilter(world, getU16(ic.materialId, itemId), materialFilter)) {
      continue;
    }
    const tileIdx = getItemTileIndex(world.placement, itemId);
    if (tileIdx === undefined) continue;
    const reg = getTileRegion(world.regions, tileIdx);
    const count = getU32(ic.count, itemId);
    if (targetRegionSet.has(reg)) {
      if (isResourceReserved(world.reservations, ResourceKind.ITEM, itemId)) {
        reservedInTarget += count;
      } else {
        reservedInTarget += getItemReservedCount(world.reservations, itemId);
      }
    } else if (reg !== NO_REGION) {
      otherRegionCounts.set(reg, (otherRegionCounts.get(reg) ?? 0) + count);
    }
  }

  if (reservedInTarget > 0) {
    return {
      kind: "RESERVED_STOCK",
      itemCode: label,
      regionId: primaryRegion,
      reservedCount: reservedInTarget,
      message: `[STALLED: All ${label} currently reserved (${reservedInTarget} reserved by other jobs)]`,
    };
  }

  let bestOtherReg: RegionId = NO_REGION;
  let bestOtherCount = 0;
  for (const [reg, cnt] of otherRegionCounts) {
    if (cnt > bestOtherCount || (cnt === bestOtherCount && reg < bestOtherReg)) {
      bestOtherCount = cnt;
      bestOtherReg = reg;
    }
  }
  if (bestOtherReg !== NO_REGION && bestOtherCount > 0) {
    return {
      kind: "UNREACHABLE_INPUT",
      itemCode: label,
      regionId: primaryRegion,
      otherRegionId: bestOtherReg,
      otherRegionCount: bestOtherCount,
      message: `[STALLED: No reachable ${label} in Region #${primaryRegion} (${bestOtherCount} exist in unlinked Region #${bestOtherReg})]`,
    };
  }

  return {
    kind: "MISSING_INPUT",
    itemCode: label,
    regionId: primaryRegion,
    message: `[STALLED: Missing required ${label} (0 available)]`,
  };
}

function diagnoseEligibleWorker(
  world: ReadonlyWorldState,
  targetRegions: readonly RegionId[],
  laborBit: number,
  laborLabel: string,
): StallDiagnostic | null {
  const targetRegionSet = new Set<RegionId>(targetRegions);
  const uc = world.units.columns;
  for (let rawId = 1; rawId < world.units.nextId; rawId++) {
    const uId = asUnitId(rawId);
    if (getU8(uc.alive, uId) !== 1) continue;
    if (getU8(uc.faction, uId) !== 0) continue;
    const med = getU8(uc.medicalState, uId);
    if (
      med === MedicalState.NEEDS_RESCUE ||
      med === MedicalState.RESTING_UNDX ||
      med === MedicalState.DIAGNOSED
    ) {
      continue;
    }
    const uTile = getU32(uc.tileIndex, uId) as TileIndex;
    const uReg = getTileRegion(world.regions, uTile);
    if (!targetRegionSet.has(uReg)) continue;
    const laborMask = getU32(uc.laborMask, uId);
    const onlyAssigned = getU8(uc.onlyAssignedLabors, uId);
    if ((laborMask & laborBit) !== 0 || onlyAssigned === 0) {
      return null;
    }
  }
  const primaryRegion = targetRegions[0] ?? NO_REGION;
  return {
    kind: "NO_ELIGIBLE_WORKER",
    regionId: primaryRegion,
    message: `[STALLED: No eligible worker with ${laborLabel} labor in Region #${primaryRegion}]`,
  };
}

function hasEquippedToolInRegions(
  world: ReadonlyWorldState,
  targetRegions: readonly RegionId[],
  laborBit: number,
  toolItemTypeId: ItemTypeId,
): boolean {
  const targetRegionSet = new Set<RegionId>(targetRegions);
  const uc = world.units.columns;
  for (let rawId = 1; rawId < world.units.nextId; rawId++) {
    const uId = asUnitId(rawId);
    if (getU8(uc.alive, uId) !== 1 || getU8(uc.faction, uId) !== 0) continue;
    const uTile = getU32(uc.tileIndex, uId) as TileIndex;
    if (!targetRegionSet.has(getTileRegion(world.regions, uTile))) continue;
    if ((getU32(uc.laborMask, uId) & laborBit) === 0 && getU8(uc.onlyAssignedLabors, uId) === 1) {
      continue;
    }
    const equipped = getUnitEquippedItems(world.placement, uId);
    if (equipped === undefined) continue;
    for (const eqId of equipped) {
      if (getU8(world.items.columns.alive, eqId) !== 1) continue;
      if (asItemTypeId(getU16(world.items.columns.itemTypeId, eqId)) === toolItemTypeId) {
        return true;
      }
    }
  }
  return false;
}

export function analyzeTileStall(
  world: ReadonlyWorldState,
  x: number,
  y: number,
  z: number,
): StallDiagnostic | null {
  if (!inBounds(world.grid, x, y, z)) return null;
  const tileIdx = coordsToIndex(world.grid, x, y, z);

  // Case A: Building at (x, y, z)
  const bId = getBuildingAtTile(world.buildings, tileIdx);
  if (bId !== NO_BUILDING && isBuildingAlive(world.buildings, bId)) {
    if (isResourceReserved(world.reservations, ResourceKind.BUILDING, bId)) {
      return null;
    }
    const bc = world.buildings.columns;
    const status = getU8(bc.status, bId);
    const wsId = asWorkshopTypeId(getU16(bc.workshopTypeId, bId));
    const wsDef = getWorkshopTypeDef(world.raws, wsId);

    if (status === BuildingStatus.PLANNED_SUSPENDED || status === BuildingStatus.PLANNED_READY) {
      if (getU8(bc.userSuspended, bId) === 1) {
        return {
          kind: "SUSPENDED",
          message: "[STALLED: Building plan suspended by player]",
        };
      }
      const ox = getU16(bc.originX, bId);
      const oy = getU16(bc.originY, bId);
      const oz = getU16(bc.originZ, bId);
      const w = getU8(bc.width, bId);
      const h = getU8(bc.height, bId);
      const reqSmooth = getU8(bc.requiresSmoothedFloor, bId) === 1;
      const allowOpenSpace =
        wsDef.code === "CHUTE_INLET" ||
        wsDef.code === "WINCH_HOIST" ||
        wsDef.code === "GRATE" ||
        wsDef.code === "FLOOR_BARS";

      for (let dy = 0; dy < h; dy++) {
        for (let dx = 0; dx < w; dx++) {
          const ftIdx = coordsToIndex(world.grid, ox + dx, oy + dy, oz);
          const walkable = isTileWalkableAt(world.grid, ftIdx);
          if (
            !walkable &&
            !(allowOpenSpace && getTileShapeAt(world.grid, ftIdx) === TileShape.OPEN_SPACE)
          ) {
            return {
              kind: "BLOCKED_FOOTPRINT",
              message: "[STALLED: Blocked building footprint tile]",
            };
          }
          if (reqSmooth && (getTileFlagsAt(world.grid, ftIdx) & TileFlag.SMOOTHED) === 0) {
            return {
              kind: "BLOCKED_FOOTPRINT",
              message: "[STALLED: Floor requires smoothing]",
            };
          }
          if (wsDef.requiresSoilOrMud) {
            const matId = getTileMaterialAt(world.grid, ftIdx);
            const matClass = matId > 0 ? getMaterialDef(world.raws, matId).materialClass : "";
            const hasMud = (getTileSpatterAt(world.grid, ftIdx) & SpatterFlag.MUD) !== 0;
            if (matClass !== "SOIL" && !hasMud) {
              return {
                kind: "BLOCKED_FOOTPRINT",
                message: "[STALLED: Requires soil or mud floor]",
              };
            }
          }
        }
      }

      const center = getBuildingCenterTile(world.buildings, world.grid, bId);
      const anchorRegions = collectAdjacentWalkableRegions(
        world,
        indexToX(world.grid, center),
        indexToY(world.grid, center),
        indexToZ(world.grid, center),
      );
      if (anchorRegions.length === 0) {
        return {
          kind: "UNREACHABLE_TILE",
          message: "[STALLED: Unreachable building site (no walkable region)]",
        };
      }
      if (wsDef.buildItemCount > 0 && wsDef.buildItemTypeIds.length > 0) {
        const matDiag = diagnoseItemRequirement(
          world,
          anchorRegions,
          wsDef.buildItemTypeIds,
          wsDef.buildItemCount,
          "ANY",
        );
        if (matDiag !== null) return matDiag;
      }
      return diagnoseEligibleWorker(world, anchorRegions, LABOR_BIT_CONSTRUCTION, "CONSTRUCTION");
    }

    if (status === BuildingStatus.COMPLETE) {
      const queue = world.buildings.reactionQueues.get(bId);
      const task = queue?.[0];
      if (task === undefined) return null;
      const rDef = getReactionDef(world.raws, task.reactionId);
      const center = getBuildingCenterTile(world.buildings, world.grid, bId);
      const reg = getTileRegion(world.regions, center);
      if (reg === NO_REGION) {
        return {
          kind: "UNREACHABLE_TILE",
          message: "[STALLED: Unreachable workshop (no walkable region)]",
        };
      }
      for (let i = 0; i < rDef.inputItemTypeIds.length; i++) {
        const itId = rDef.inputItemTypeIds[i];
        if (itId === undefined) continue;
        const count = rDef.inputCounts[i] ?? 1;
        const filter = rDef.inputMaterialFilters[i] ?? "ANY";
        const inputDiag = diagnoseItemRequirement(world, [reg], [itId], count, filter);
        if (inputDiag !== null) return inputDiag;
      }
      return diagnoseEligibleWorker(world, [reg], rDef.laborBit, laborBitToLabel(rDef.laborBit));
    }

    return null;
  }

  // Case B: Terrain Construction Blueprint
  if (world.constructions.has(tileIdx)) {
    if (isResourceReserved(world.reservations, ResourceKind.TILE, tileIdx)) {
      return null;
    }
    const adjRegions = collectAdjacentWalkableRegions(world, x, y, z);
    if (adjRegions.length === 0) {
      return {
        kind: "UNREACHABLE_TILE",
        message: "[STALLED: Unreachable construction blueprint (no adjacent walkable tile)]",
      };
    }
    const cands: ItemTypeId[] = [];
    const blockId = world.raws.itemTypeIdByCode["BLOCK"];
    const boulderId = world.raws.itemTypeIdByCode["BOULDER"];
    const logId = world.raws.itemTypeIdByCode["LOG"];
    if (blockId !== undefined) cands.push(blockId);
    if (boulderId !== undefined) cands.push(boulderId);
    if (logId !== undefined) cands.push(logId);
    if (cands.length > 0) {
      const matDiag = diagnoseItemRequirement(world, adjRegions, cands, 1, "ANY");
      if (matDiag !== null) return matDiag;
    }
    return diagnoseEligibleWorker(world, adjRegions, LABOR_BIT_MASONRY, "MASONRY");
  }

  // Case C: Tile Designation
  if (world.designatedTiles.has(tileIdx)) {
    if (isResourceReserved(world.reservations, ResourceKind.TILE, tileIdx)) {
      return null;
    }
    const desig = getTileDesignationAt(world.grid, tileIdx);
    const adjRegions = collectAdjacentWalkableRegions(world, x, y, z);
    if (adjRegions.length === 0) {
      return {
        kind: "UNREACHABLE_TILE",
        message: "[STALLED: Unreachable designation (no adjacent walkable tile)]",
      };
    }
    if (
      desig === DesignationFlag.MINE ||
      desig === DesignationFlag.CHANNEL ||
      desig === DesignationFlag.STAIR_UP ||
      desig === DesignationFlag.STAIR_DOWN ||
      desig === DesignationFlag.STAIR_UP_DOWN ||
      desig === DesignationFlag.RAMP
    ) {
      const pickId = world.raws.itemTypeIdByCode["PICK"];
      if (
        pickId !== undefined &&
        !hasEquippedToolInRegions(world, adjRegions, LABOR_BIT_MINING, pickId)
      ) {
        const pickDiag = diagnoseItemRequirement(world, adjRegions, [pickId], 1, "ANY");
        if (pickDiag !== null) return pickDiag;
      }
      return diagnoseEligibleWorker(world, adjRegions, LABOR_BIT_MINING, "MINING");
    }
    if (desig === DesignationFlag.CHOP_TREE) {
      const axeId = world.raws.itemTypeIdByCode["AXE"];
      if (
        axeId !== undefined &&
        !hasEquippedToolInRegions(world, adjRegions, LABOR_BIT_WOODCUTTING, axeId)
      ) {
        const axeDiag = diagnoseItemRequirement(world, adjRegions, [axeId], 1, "ANY");
        if (axeDiag !== null) return axeDiag;
      }
      return diagnoseEligibleWorker(world, adjRegions, LABOR_BIT_WOODCUTTING, "WOODCUTTING");
    }
    if (desig === DesignationFlag.SMOOTH) {
      return diagnoseEligibleWorker(world, adjRegions, LABOR_BIT_MASONRY, "MASONRY");
    }
    if (desig === DesignationFlag.GATHER_PLANT) {
      return diagnoseEligibleWorker(world, adjRegions, LABOR_BIT_FARMING, "FARMING");
    }
  }

  return null;
}

export function getStallDiagnostic(
  world: ReadonlyWorldState,
  x: number,
  y: number,
  z: number,
): string | null {
  return analyzeTileStall(world, x, y, z)?.message ?? null;
}
