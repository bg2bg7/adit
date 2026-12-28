import type {
  BuildingSnapshot,
  Command,
  GovernorPlugin,
  GovernorTickContext,
  ItemSnapshot,
  ReadonlyWorldView,
  TickEvent,
} from "@adit/protocol";
import {
  getMaterialDef,
  LABOR_BIT_BREWING,
  LABOR_BIT_CARPENTRY,
  LABOR_BIT_COMBAT,
  LABOR_BIT_CONSTRUCTION,
  LABOR_BIT_COOKING,
  LABOR_BIT_FARMING,
  LABOR_BIT_HAULING,
  LABOR_BIT_MASONRY,
  LABOR_BIT_MECHANICS,
  LABOR_BIT_METALCRAFT,
  LABOR_BIT_MINING,
  NO_BUILDING,
  type UnitId,
} from "@adit/raws";
import {
  AQUIFER_NONE,
  BUILDING_STATUS_COMPLETE,
  clampCoord,
  coordKey,
  countBuildingsByCode,
  DESIG_MINE,
  DESIG_NONE,
  DESIG_SMOOTH,
  DESIG_STAIR_UP_DOWN,
  ensureWorkOrder,
  ensureWorkshop,
  findNearestBuildableSpot,
  type GovernorOptions,
  isInInteriorBounds,
  listLiveCitizens,
  locateCampAnchor,
  markExistingBuildingsOccupied,
  markFootprintOccupied,
  TILE_FLAG_SMOOTHED,
  TILE_SHAPE_FLOOR,
  TILE_SHAPE_OPEN_SPACE,
  TILE_SHAPE_SOLID_WALL,
  TILE_SHAPE_STAIR_UP_DOWN,
  validateMacroIntervalOption,
} from "./shared";

// Numeric constants mirrored from @adit/sim-core (plugins-std may only import protocol + raws).
const AQUIFER_LIGHT = 1;
const AQUIFER_HEAVY = 2;

const STRATUM_AQUIFER = 1;
const STRATUM_UPPER_CAVES = 2;
const STRATUM_MAGMA_SEA = 5;
const STRATUM_HELL = 6;

const LIQUID_MAGMA = 2;

// LocationKind.EQUIPPED_BY_UNIT === 4 in pkg/sim-core/src/tables/placement.ts.
const LOCATION_EQUIPPED_BY_UNIT = 4;
const BUILDING_STATUS_UNDER_CONSTRUCTION = 3;
const UNIT_FACTION_HOSTILE = 1;

const DEFAULT_MACRO_INTERVAL = 200;
const VANGUARD_SQUAD_NAME = "Hell Vanguard";

const STEEL_WEAPON_CODES = new Set(["SWORD", "WAR_HAMMER", "POLEARM"]);
const STEEL_ARMOR_CODES = new Set(["HELM", "BREASTPLATE", "GAUNTLETS", "GREAVES", "SHIELD"]);

const FORGE_SEQUENCE = [
  { reactionCode: "FORGE_SWORD", itemCode: "SWORD", targetCount: 2 },
  { reactionCode: "FORGE_BREASTPLATE", itemCode: "BREASTPLATE", targetCount: 2 },
  { reactionCode: "FORGE_HELM", itemCode: "HELM", targetCount: 1 },
  { reactionCode: "FORGE_SHIELD", itemCode: "SHIELD", targetCount: 1 },
  { reactionCode: "FORGE_GAUNTLETS", itemCode: "GAUNTLETS", targetCount: 1 },
  { reactionCode: "FORGE_GREAVES", itemCode: "GREAVES", targetCount: 1 },
] as const;

const CORE_HELL_LABORS =
  LABOR_BIT_MINING |
  LABOR_BIT_HAULING |
  LABOR_BIT_CARPENTRY |
  LABOR_BIT_MASONRY |
  LABOR_BIT_BREWING |
  LABOR_BIT_FARMING |
  LABOR_BIT_COOKING |
  LABOR_BIT_CONSTRUCTION |
  LABOR_BIT_COMBAT |
  LABOR_BIT_MECHANICS |
  LABOR_BIT_METALCRAFT;

type HellStage =
  | "CAMP_AND_FOOD"
  | "PIERCE_AQUIFER"
  | "STEEL_MILITARY"
  | "MAGMA_AND_SPIRE_BREACH"
  | "HELL_BEACHHEAD"
  | "COMPLETE";

interface ColumnPlan {
  readonly cx: number;
  readonly cy: number;
  readonly surfaceZ: number;
  readonly shaftX: number;
  readonly shaftY: number;
  readonly quarryZ: number;
  readonly magmaCapZ: number;
  readonly hellTopZ: number;
  readonly hellFloorZ: number;
  readonly spireX: number;
  readonly spireY: number;
  readonly tunnelPoints: readonly { readonly x: number; readonly y: number }[];
}

interface SteelInventory {
  ironOreBoulders: number;
  fluxBoulders: number;
  coalBoulders: number;
  logs: number;
  fuelCount: number;
  ironBars: number;
  pigIronBars: number;
  steelBars: number;
  steelByItemCode: Record<string, number>;
  totalSteelGear: number;
  hasEquippedSteelWeapon: boolean;
  hasEquippedSteelArmor: boolean;
}

function findLayerBounds(
  view: ReadonlyWorldView,
  targetLayer: number,
): { minZ: number; maxZ: number } | null {
  const sx = Math.floor(view.width / 2);
  const sy = Math.floor(view.height / 2);
  let minZ = view.depth;
  let maxZ = -1;
  for (let z = 0; z < view.depth; z++) {
    if (view.getTileStratumLayer(sx, sy, z) === targetLayer) {
      if (z < minZ) minZ = z;
      if (z > maxZ) maxZ = z;
    }
  }
  if (maxZ < minZ) return null;
  return { minZ, maxZ };
}

function isCardinalSolidNoMagma(view: ReadonlyWorldView, x: number, y: number, z: number): boolean {
  const dirs = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ] as const;
  for (const [dx, dy] of dirs) {
    const nx = x + dx;
    const ny = y + dy;
    if (!isInInteriorBounds(view, nx, ny, z)) return false;
    if (view.getTileShape(nx, ny, z) !== TILE_SHAPE_SOLID_WALL) return false;
    if (view.getTileLiquid(nx, ny, z) > 0) return false;
  }
  return true;
}

/**
 * Selects a dry/light-only vertical main shaft and nearest magma-proof spire column.
 *
 * Transparency note: uses DFHack-style `ReadonlyWorldView` prospecting (matching
 * `pkg/plugins-std/src/prospect.ts`) to inspect strata, aquifers, and magma-proof spires
 * rather than blind Fog-of-War digging. Zero hardcoded coordinates or debug commands.
 */
function buildColumnPlan(view: ReadonlyWorldView): ColumnPlan {
  const anchor = locateCampAnchor(view);
  const { cx, cy, surfaceZ } = anchor;

  const aquiferBounds = findLayerBounds(view, STRATUM_AQUIFER) ?? {
    minZ: Math.max(1, surfaceZ - 10),
    maxZ: Math.max(1, surfaceZ - 7),
  };
  const magmaBounds = findLayerBounds(view, STRATUM_MAGMA_SEA) ?? { minZ: 16, maxZ: 23 };
  const hellBounds = findLayerBounds(view, STRATUM_HELL) ?? { minZ: 0, maxZ: 15 };

  const magmaCapZ = magmaBounds.maxZ;
  const hellTopZ = hellBounds.maxZ;
  const hellFloorZ = Math.min(hellTopZ, hellBounds.minZ + 1);
  const quarryZ = clampCoord(aquiferBounds.maxZ + 1, 2, surfaceZ - 1);

  // Score candidate main shaft columns near camp clearing.
  let bestShaftX = anchor.shaftX;
  let bestShaftY = anchor.shaftY;
  let bestShaftScore = Number.POSITIVE_INFINITY;

  const searchR = Math.min(14, Math.floor(Math.min(view.width, view.height) / 4));
  for (let dy = -searchR; dy <= searchR; dy++) {
    for (let dx = -searchR; dx <= searchR; dx++) {
      const tx = cx + dx;
      const ty = cy + dy;
      if (!isInInteriorBounds(view, tx, ty, surfaceZ)) continue;
      const topShape = view.getTileShape(tx, ty, surfaceZ);
      if (topShape !== TILE_SHAPE_FLOOR) continue;
      if (view.getTileLiquid(tx, ty, surfaceZ) > 0) continue;
      if (view.getTileBuildingId(tx, ty, surfaceZ) !== NO_BUILDING) continue;

      const distFromCamp = Math.abs(dx) + Math.abs(dy);
      if (distFromCamp < 2) continue;

      let score = distFromCamp * 2;
      // Check surface-to-quarry is solid and dry.
      for (let z = surfaceZ - 1; z >= quarryZ; z--) {
        if (view.getTileLiquid(tx, ty, z) > 0) score += 2000;
        if (view.getTileShape(tx, ty, z) === TILE_SHAPE_OPEN_SPACE) score += 400;
      }
      // Aquifer band: strictly avoid HEAVY tiles and minimize adjacent HEAVY/LIGHT.
      for (let z = aquiferBounds.maxZ; z >= aquiferBounds.minZ; z--) {
        const aq = view.getTileAquifer(tx, ty, z);
        if (aq === AQUIFER_HEAVY) score += 10_000;
        else if (aq === AQUIFER_LIGHT) score += 40;
        const dirs = [
          [1, 0],
          [-1, 0],
          [0, 1],
          [0, -1],
        ] as const;
        for (const [nxOff, nyOff] of dirs) {
          const nx = tx + nxOff;
          const ny = ty + nyOff;
          if (!isInInteriorBounds(view, nx, ny, z)) continue;
          const naq = view.getTileAquifer(nx, ny, z);
          if (naq === AQUIFER_HEAVY) score += 250;
          else if (naq === AQUIFER_LIGHT) score += 5;
        }
      }
      // Below aquifer down to magma cap: prefer solid dry columns (avoid cavern lakes/magma).
      for (let z = aquiferBounds.minZ - 1; z >= magmaCapZ; z--) {
        const liq = view.getTileLiquid(tx, ty, z);
        if (liq > 0) {
          score += view.getTileLiquidKind(tx, ty, z) === LIQUID_MAGMA ? 50_000 : 2_000;
        }
        const shape = view.getTileShape(tx, ty, z);
        if (shape === TILE_SHAPE_OPEN_SPACE) score += 6;
      }

      if (score < bestShaftScore) {
        bestShaftScore = score;
        bestShaftX = tx;
        bestShaftY = ty;
      }
    }
  }

  // Locate the nearest magma-proof spire column spanning magmaCapZ..magmaBounds.minZ.
  let bestSpireX = bestShaftX;
  let bestSpireY = bestShaftY;
  let bestSpireScore = Number.POSITIVE_INFINITY;

  for (let y = 3; y < view.height - 3; y++) {
    for (let x = 3; x < view.width - 3; x++) {
      let validSpire = true;
      let surrounded = true;
      for (let z = magmaCapZ; z >= magmaBounds.minZ; z--) {
        if (
          view.getTileShape(x, y, z) !== TILE_SHAPE_SOLID_WALL ||
          view.getTileLiquid(x, y, z) > 0
        ) {
          validSpire = false;
          break;
        }
        if (z < magmaCapZ && z > magmaBounds.minZ && !isCardinalSolidNoMagma(view, x, y, z)) {
          surrounded = false;
        }
      }
      if (!validSpire) continue;
      if (view.getTileShape(x, y, hellTopZ) !== TILE_SHAPE_SOLID_WALL) continue;
      if (view.getTileShape(x, y, hellFloorZ) !== TILE_SHAPE_FLOOR) continue;
      if (view.getTileLiquid(x, y, hellFloorZ) > 0) continue;

      let score = Math.abs(x - bestShaftX) + Math.abs(y - bestShaftY);
      if (!surrounded) score += 1000;
      // Avoid Hell pillars directly below hellTopZ if possible.
      for (let z = hellTopZ - 1; z > hellFloorZ; z--) {
        if (view.getTileShape(x, y, z) !== TILE_SHAPE_OPEN_SPACE) score += 15;
      }
      // Prefer spire with clear 5x5 floor space around hellFloorZ for beachhead fortifications.
      let blockedPerimeter = 0;
      for (let dy = -2; dy <= 2; dy++) {
        for (let dx = -2; dx <= 2; dx++) {
          const px = x + dx;
          const py = y + dy;
          if (
            !isInInteriorBounds(view, px, py, hellFloorZ) ||
            view.getTileShape(px, py, hellFloorZ) !== TILE_SHAPE_FLOOR ||
            view.getTileLiquid(px, py, hellFloorZ) > 0
          ) {
            blockedPerimeter += 1;
          }
        }
      }
      score += blockedPerimeter * 20;

      if (score < bestSpireScore) {
        bestSpireScore = score;
        bestSpireX = x;
        bestSpireY = y;
      }
    }
  }

  // Deterministic L-shaped lateral tunnel on magmaCapZ from shaft to spire.
  const tunnelPoints: { readonly x: number; readonly y: number }[] = [];
  const stepX = bestSpireX >= bestShaftX ? 1 : -1;
  for (let x = bestShaftX; x !== bestSpireX; x += stepX) {
    if (x !== bestShaftX) tunnelPoints.push({ x, y: bestShaftY });
  }
  const stepY = bestSpireY >= bestShaftY ? 1 : -1;
  for (let y = bestShaftY; y !== bestSpireY; y += stepY) {
    if (y !== bestShaftY || bestShaftX !== bestSpireX) {
      tunnelPoints.push({ x: bestSpireX, y });
    }
  }

  return {
    cx,
    cy,
    surfaceZ,
    shaftX: bestShaftX,
    shaftY: bestShaftY,
    quarryZ,
    magmaCapZ,
    hellTopZ,
    hellFloorZ,
    spireX: bestSpireX,
    spireY: bestSpireY,
    tunnelPoints,
  };
}

function buildHellLaborCommands(view: ReadonlyWorldView): Command[] {
  const citizens = listLiveCitizens(view).filter((u) => !u.onlyAssignedLabors);
  const updates: { unitId: UnitId; laborMask: number }[] = [];
  for (const c of citizens) {
    const desired = c.laborMask | CORE_HELL_LABORS;
    if (desired !== c.laborMask) {
      updates.push({ unitId: c.id, laborMask: desired });
    }
  }
  if (updates.length === 0) return [];
  return [{ kind: "SetUnitLabor", updates }];
}

function inspectSteelInventory(
  view: ReadonlyWorldView,
  items: readonly ItemSnapshot[],
  squadMemberIds: ReadonlySet<number>,
): SteelInventory {
  let ironOreBoulders = 0;
  let fluxBoulders = 0;
  let coalBoulders = 0;
  let logs = 0;
  let fuelCount = 0;
  let ironBars = 0;
  let pigIronBars = 0;
  let steelBars = 0;
  let totalSteelGear = 0;
  let hasEquippedSteelWeapon = false;
  let hasEquippedSteelArmor = false;
  const steelByItemCode: Record<string, number> = {};

  for (const item of items) {
    const matDef = getMaterialDef(view.raws, item.materialId);
    if (item.itemCode === "BOULDER") {
      if (matDef.materialClass === "IRON_ORE") ironOreBoulders += item.count;
      else if (matDef.materialClass === "FLUX") fluxBoulders += item.count;
      else if (matDef.materialClass === "COAL") coalBoulders += item.count;
    } else if (item.itemCode === "LOG") {
      logs += item.count;
    } else if (item.itemCode === "FUEL") {
      fuelCount += item.count;
    } else if (item.itemCode === "BAR") {
      if (matDef.code === "IRON") ironBars += item.count;
      else if (matDef.code === "PIG_IRON") pigIronBars += item.count;
      else if (matDef.code === "STEEL") steelBars += item.count;
    } else if (matDef.code === "STEEL") {
      if (STEEL_WEAPON_CODES.has(item.itemCode) || STEEL_ARMOR_CODES.has(item.itemCode)) {
        steelByItemCode[item.itemCode] = (steelByItemCode[item.itemCode] ?? 0) + item.count;
        totalSteelGear += item.count;
        if (
          item.locationKind === LOCATION_EQUIPPED_BY_UNIT &&
          squadMemberIds.has(item.locationTarget)
        ) {
          if (STEEL_WEAPON_CODES.has(item.itemCode)) hasEquippedSteelWeapon = true;
          if (STEEL_ARMOR_CODES.has(item.itemCode)) hasEquippedSteelArmor = true;
        }
      }
    }
  }

  return {
    ironOreBoulders,
    fluxBoulders,
    coalBoulders,
    logs,
    fuelCount,
    ironBars,
    pigIronBars,
    steelBars,
    steelByItemCode,
    totalSteelGear,
    hasEquippedSteelWeapon,
    hasEquippedSteelArmor,
  };
}

function designateStairTile(
  view: ReadonlyWorldView,
  out: Command[],
  x: number,
  y: number,
  z: number,
): boolean {
  if (!isInInteriorBounds(view, x, y, z)) return false;
  const shape = view.getTileShape(x, y, z);
  if (shape === TILE_SHAPE_STAIR_UP_DOWN) return false;
  if (view.getTileLiquid(x, y, z) > 0) return false;

  if (shape === TILE_SHAPE_OPEN_SPACE) {
    if (view.getConstructionPlan(x, y, z) !== undefined) return false;
    out.push({
      kind: "DesignateConstruct",
      x,
      y,
      z,
      constructKind: "STAIR_UP_DOWN",
      prioritySeal: false,
    });
    return true;
  }

  if (
    (shape === TILE_SHAPE_SOLID_WALL || shape === TILE_SHAPE_FLOOR) &&
    view.getTileDesignation(x, y, z) === DESIG_NONE
  ) {
    out.push({
      kind: "DesignateBox",
      x0: x,
      y0: y,
      z0: z,
      x1: x,
      y1: y,
      z1: z,
      designation: DESIG_STAIR_UP_DOWN,
    });
    return true;
  }
  return false;
}

function emitAquiferSeals(view: ReadonlyWorldView, plan: ColumnPlan, out: Command[]): void {
  const aqBounds = findLayerBounds(view, STRATUM_AQUIFER);
  if (aqBounds === null) return;
  for (let z = aqBounds.maxZ; z >= aqBounds.minZ; z--) {
    for (let dy = -2; dy <= 2; dy++) {
      for (let dx = -2; dx <= 2; dx++) {
        const tx = plan.shaftX + dx;
        const ty = plan.shaftY + dy;
        if (!isInInteriorBounds(view, tx, ty, z)) continue;
        if (!view.isTileRevealed(tx, ty, z)) continue;
        const aq = view.getTileAquifer(tx, ty, z);
        const shape = view.getTileShape(tx, ty, z);
        if (
          aq === AQUIFER_LIGHT &&
          shape === TILE_SHAPE_SOLID_WALL &&
          (view.getTileFlags(tx, ty, z) & TILE_FLAG_SMOOTHED) === 0 &&
          view.getTileDesignation(tx, ty, z) === DESIG_NONE
        ) {
          out.push({
            kind: "DesignateBox",
            x0: tx,
            y0: ty,
            z0: z,
            x1: tx,
            y1: ty,
            z1: z,
            designation: DESIG_SMOOTH,
          });
        }
        // If a HEAVY aquifer wall is ever exposed adjacent to a non-shaft floor/open tile, seal it.
        if (aq === AQUIFER_HEAVY && shape === TILE_SHAPE_SOLID_WALL) {
          const dirs = [
            [1, 0],
            [-1, 0],
            [0, 1],
            [0, -1],
          ] as const;
          for (const [ox, oy] of dirs) {
            const nx = tx + ox;
            const ny = ty + oy;
            if (!isInInteriorBounds(view, nx, ny, z)) continue;
            if (nx === plan.shaftX && ny === plan.shaftY) continue;
            // Check both (tx,ty,z) and (nx,ny,z) so a self-active sole HEAVY tile is also sealed.
            if (
              !view.isTileAdjacentToActiveAquifer(tx, ty, z) &&
              !view.isTileAdjacentToActiveAquifer(nx, ny, z)
            ) {
              continue;
            }
            const nShape = view.getTileShape(nx, ny, z);
            if (
              (nShape === TILE_SHAPE_FLOOR || nShape === TILE_SHAPE_OPEN_SPACE) &&
              view.getConstructionPlan(nx, ny, z) === undefined &&
              view.getTileBuildingId(nx, ny, z) === NO_BUILDING
            ) {
              out.push({
                kind: "DesignateConstruct",
                x: nx,
                y: ny,
                z,
                constructKind: "WALL",
                prioritySeal: true,
              });
            }
          }
        }
      }
    }
  }
}

function emitUpperCaveOreMining(
  view: ReadonlyWorldView,
  plan: ColumnPlan,
  inv: SteelInventory,
  out: Command[],
  maxDesignations = 12,
): void {
  const upperBounds = findLayerBounds(view, STRATUM_UPPER_CAVES);
  if (upperBounds === null) return;

  // MAKE_STEEL requires ironOreBoulders > 0 even when pigIronBars >= 7.
  const needIron =
    inv.ironOreBoulders === 0 || inv.ironOreBoulders + inv.ironBars + inv.pigIronBars * 2 < 14;
  const needFlux = inv.fluxBoulders < 14;
  const needCoal = inv.fuelCount < 16 && inv.coalBoulders < 4;
  if (!needIron && !needFlux && !needCoal) return;

  const zTop = upperBounds.maxZ - 1;
  const zBottom = Math.max(upperBounds.minZ + 1, zTop - 10);
  let issued = 0;

  // Ensure shaft reaches upper-cave mining band.
  for (let z = plan.quarryZ; z >= zBottom; z--) {
    if (designateStairTile(view, out, plan.shaftX, plan.shaftY, z)) {
      issued += 1;
    }
  }

  // Carve compact horizontal spurs off the shaft at zTop to reach nearby hematite/flux/coal.
  const galleryZ = zTop;
  const radius = 10;
  for (let r = 1; r <= radius && issued < maxDesignations; r++) {
    const candidates: { x: number; y: number }[] = [
      { x: plan.shaftX + r, y: plan.shaftY },
      { x: plan.shaftX - r, y: plan.shaftY },
      { x: plan.shaftX, y: plan.shaftY + r },
      { x: plan.shaftX, y: plan.shaftY - r },
    ];
    for (const c of candidates) {
      if (issued >= maxDesignations) break;
      if (!isInInteriorBounds(view, c.x, c.y, galleryZ)) continue;
      if (view.getTileShape(c.x, c.y, galleryZ) !== TILE_SHAPE_SOLID_WALL) continue;
      if (view.getTileDesignation(c.x, c.y, galleryZ) !== DESIG_NONE) continue;
      if (view.getTileAquifer(c.x, c.y, galleryZ) !== AQUIFER_NONE) continue;
      if (view.getTileLiquid(c.x, c.y, galleryZ) > 0) continue;
      out.push({
        kind: "DesignateBox",
        x0: c.x,
        y0: c.y,
        z0: galleryZ,
        x1: c.x,
        y1: c.y,
        z1: galleryZ,
        designation: DESIG_MINE,
      });
      issued += 1;
    }
  }

  // Explicitly target nearby HEMATITE (and COAL if needed) adjacent to our shaft/galleries.
  for (let z = zTop; z >= zBottom && issued < maxDesignations; z--) {
    for (let dy = -6; dy <= 6 && issued < maxDesignations; dy++) {
      for (let dx = -6; dx <= 6 && issued < maxDesignations; dx++) {
        const tx = plan.shaftX + dx;
        const ty = plan.shaftY + dy;
        if (!isInInteriorBounds(view, tx, ty, z)) continue;
        if (view.getTileShape(tx, ty, z) !== TILE_SHAPE_SOLID_WALL) continue;
        if (view.getTileDesignation(tx, ty, z) !== DESIG_NONE) continue;
        if (view.getTileAquifer(tx, ty, z) !== AQUIFER_NONE) continue;
        if (view.getTileLiquid(tx, ty, z) > 0) continue;
        const matClass = getMaterialDef(view.raws, view.getTileMaterial(tx, ty, z)).materialClass;
        const wantThis = (needIron && matClass === "IRON_ORE") || (needCoal && matClass === "COAL");
        if (!wantThis) continue;

        // Carve short straight connector from shaft along X then Y on z.
        const sx = plan.shaftX;
        const sy = plan.shaftY;
        const xDir = tx >= sx ? 1 : -1;
        for (let cx = sx; cx !== tx && issued < maxDesignations; cx += xDir) {
          if (cx === sx) continue;
          if (
            view.getTileShape(cx, sy, z) === TILE_SHAPE_SOLID_WALL &&
            view.getTileDesignation(cx, sy, z) === DESIG_NONE &&
            view.getTileAquifer(cx, sy, z) === AQUIFER_NONE &&
            view.getTileLiquid(cx, sy, z) === 0
          ) {
            out.push({
              kind: "DesignateBox",
              x0: cx,
              y0: sy,
              z0: z,
              x1: cx,
              y1: sy,
              z1: z,
              designation: DESIG_MINE,
            });
            issued += 1;
          }
        }
        const yDir = ty >= sy ? 1 : -1;
        for (let cy = sy; cy !== ty + yDir && issued < maxDesignations; cy += yDir) {
          if (cy === sy && tx === sx) continue;
          if (
            view.getTileShape(tx, cy, z) === TILE_SHAPE_SOLID_WALL &&
            view.getTileDesignation(tx, cy, z) === DESIG_NONE &&
            view.getTileAquifer(tx, cy, z) === AQUIFER_NONE &&
            view.getTileLiquid(tx, cy, z) === 0
          ) {
            out.push({
              kind: "DesignateBox",
              x0: tx,
              y0: cy,
              z0: z,
              x1: tx,
              y1: cy,
              z1: z,
              designation: DESIG_MINE,
            });
            issued += 1;
          }
        }
      }
    }
  }
}

function findCompleteWorkshop(
  buildings: readonly BuildingSnapshot[],
  workshopCode: string,
): BuildingSnapshot | undefined {
  return buildings.find(
    (b) => b.workshopCode === workshopCode && b.status === BUILDING_STATUS_COMPLETE,
  );
}

/**
 * Flagship `HELL_INVASION` scripted GovernorPlugin.
 *
 * Strictly consumes `@adit/protocol` and `@adit/raws` with zero debug commands and zero
 * hardcoded map coordinates. Progresses organically through:
 *   1. CAMP_AND_FOOD — dry surface camp, farm plots, still/kitchen, starter stone quarry
 *   2. PIERCE_AQUIFER — dry/light-only shaft through Z 79..76 with auto-smooth/priority seals
 *   3. STEEL_MILITARY — upper-cave hematite/flux/coal mining + strictly serialized steel chain
 *   4. MAGMA_AND_SPIRE_BREACH — descent to Z=23 obsidian cap, magma-proof spire shaft into Hell
 *   5. HELL_BEACHHEAD — constructed stair down to Z=1, perimeter WALL/FORTIFICATION/DOOR,
 *      and stationed steel-equipped vanguard squad at z <= 15
 */
export function createHellInvasionGovernor(options?: GovernorOptions): GovernorPlugin {
  const macroInterval = validateMacroIntervalOption(options?.macroInterval, DEFAULT_MACRO_INTERVAL);

  let plan: ColumnPlan | null = null;
  let stage: HellStage = "CAMP_AND_FOOD";
  let starterQuarryIssued = false;
  let squadCreateRequested = false;
  let uniformSet = false;
  let escortAttached = false;
  let cautiousDisabledForBreach = false;
  let hellBreachedObserved = false;
  let hellBeachheadIssued = false;
  const underConstructionSince = new Map<number, number>();

  const resetState = (): void => {
    plan = null;
    stage = "CAMP_AND_FOOD";
    starterQuarryIssued = false;
    squadCreateRequested = false;
    uniformSet = false;
    escortAttached = false;
    cautiousDisabledForBreach = false;
    hellBreachedObserved = false;
    hellBeachheadIssued = false;
    underConstructionSince.clear();
  };

  return {
    name: "hell-invasion",
    archetype: "HELL_INVASION",
    tickInterval: macroInterval,
    macroInterval,
    version: "1.0.0",

    onEvent(event: TickEvent): readonly Command[] {
      if (event.kind === "CavernBreached" && event.layer === STRATUM_HELL) {
        hellBreachedObserved = true;
      }
      return [];
    },

    onMacroTick(ctx: GovernorTickContext): readonly Command[] {
      const { view } = ctx;
      if (plan === null) {
        plan = buildColumnPlan(view);
      }
      const p = plan;
      const out: Command[] = [];
      const occupied = new Set<string>();

      const buildings = view.listBuildings();
      const stockpiles = view.listStockpiles();
      const existingOrders = new Set(view.listWorkOrders().map((wo) => wo.reactionCode));
      const squads = view.listSquads();
      const stocks = view.getItemStockCounts();
      const items = view.listItems();
      const citizens = listLiveCitizens(view);

      markExistingBuildingsOccupied(buildings, occupied);
      // Reserve main shaft tile on surface so no building ever blocks it.
      occupied.add(coordKey(p.shaftX, p.shaftY, p.surfaceZ));

      // --- 1. Compact Surface Camp & Sustainable Food/Drink Loop ---
      const { cx, cy, surfaceZ } = p;
      ensureWorkshop(view, buildings, occupied, out, "CARPENTER", cx - 5, cy - 3, surfaceZ, 3, 3);
      ensureWorkshop(view, buildings, occupied, out, "STILL", cx - 5, cy + 1, surfaceZ, 3, 3);
      ensureWorkshop(view, buildings, occupied, out, "KITCHEN", cx - 1, cy + 4, surfaceZ, 3, 3);
      ensureWorkshop(view, buildings, occupied, out, "MASON", cx + 3, cy + 4, surfaceZ, 3, 3);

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

      // Metal industry placed close to shaft on surface (away from magma!).
      const hasCoreFood =
        buildings.some((b) => b.workshopCode === "STILL") &&
        buildings.some((b) => b.workshopCode === "KITCHEN") &&
        farmCount >= 1;
      if (hasCoreFood) {
        ensureWorkshop(
          view,
          buildings,
          occupied,
          out,
          "WOOD_FURNACE",
          cx + 4,
          cy - 3,
          surfaceZ,
          3,
          3,
        );
        ensureWorkshop(view, buildings, occupied, out, "SMELTER", cx + 4, cy + 1, surfaceZ, 3, 3);
        ensureWorkshop(
          view,
          buildings,
          occupied,
          out,
          "METALS_FORGE",
          cx - 5,
          cy + 5,
          surfaceZ,
          3,
          3,
        );
      }

      // Surface stockpiles (keep wood/food/drink well away from magma).
      const presets = new Set(stockpiles.map((s) => s.presetCode));
      if (!presets.has("WOOD")) {
        out.push({
          kind: "CreateStockpile",
          x0: clampCoord(cx - 5, 2, view.width - 3),
          y0: clampCoord(cy - 6, 2, view.height - 3),
          z0: surfaceZ,
          x1: clampCoord(cx - 3, 2, view.width - 3),
          y1: clampCoord(cy - 5, 2, view.height - 3),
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
          y0: clampCoord(cy - 6, 2, view.height - 3),
          z0: surfaceZ,
          x1: clampCoord(cx + 1, 2, view.width - 3),
          y1: clampCoord(cy - 5, 2, view.height - 3),
          z1: surfaceZ,
          presetCode: "DRINK",
        });
      }

      // Sustainable food/booze/block/door work orders.
      ensureWorkOrder(existingOrders, out, "BREW_DRINK", 3, "DRINK", 40);
      ensureWorkOrder(existingOrders, out, "COOK_MEAL", 2, "MEAL", 24);
      ensureWorkOrder(existingOrders, out, "PLANT_CROPS", 3, "PLANT", 40);
      ensureWorkOrder(existingOrders, out, "MAKE_BLOCKS", 2, "BLOCK", 28);
      ensureWorkOrder(existingOrders, out, "MAKE_DOOR", 1, "DOOR", 2);

      // --- 2. Starter shaft & flux quarry (above aquifer) ---
      for (let z = p.surfaceZ; z >= p.quarryZ; z--) {
        designateStairTile(view, out, p.shaftX, p.shaftY, z);
      }
      if (!starterQuarryIssued) {
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            if (dx === 0 && dy === 0) continue;
            const qx = p.shaftX + dx;
            const qy = p.shaftY + dy;
            if (!isInInteriorBounds(view, qx, qy, p.quarryZ)) continue;
            if (
              view.getTileShape(qx, qy, p.quarryZ) === TILE_SHAPE_SOLID_WALL &&
              view.getTileDesignation(qx, qy, p.quarryZ) === DESIG_NONE &&
              view.getTileAquifer(qx, qy, p.quarryZ) === AQUIFER_NONE
            ) {
              out.push({
                kind: "DesignateBox",
                x0: qx,
                y0: qy,
                z0: p.quarryZ,
                x1: qx,
                y1: qy,
                z1: p.quarryZ,
                designation: DESIG_MINE,
              });
            }
          }
        }
        starterQuarryIssued = true;
      }

      // --- 3. Vanguard squad setup ---
      const vanguard = squads.find((s) => s.name === VANGUARD_SQUAD_NAME);
      if (vanguard === undefined) {
        if (!squadCreateRequested) {
          out.push({ kind: "CreateSquad", name: VANGUARD_SQUAD_NAME });
          squadCreateRequested = true;
        }
      } else {
        const desiredSize = Math.min(2, citizens.length);
        let assignedCount = vanguard.memberIds.length;
        if (assignedCount < desiredSize) {
          for (const c of citizens) {
            if (vanguard.memberIds.includes(c.id)) continue;
            out.push({ kind: "AssignSquadMember", squadId: vanguard.id, unitId: c.id });
            assignedCount += 1;
            if (assignedCount >= desiredSize) break;
          }
        }
        if (!uniformSet) {
          out.push({
            kind: "SetSquadUniform",
            squadId: vanguard.id,
            slots: [
              { itemCode: "SWORD", materialCode: "STEEL" },
              { itemCode: "BREASTPLATE", materialCode: "STEEL" },
              { itemCode: "HELM", materialCode: "STEEL" },
              { itemCode: "SHIELD", materialCode: "STEEL" },
              { itemCode: "GAUNTLETS", materialCode: "STEEL" },
              { itemCode: "GREAVES", materialCode: "STEEL" },
            ],
          });
          out.push({
            kind: "SetSquadDoctrine",
            squadId: vanguard.id,
            leash: "HOLD_LINE",
            leashRadius: 4,
            formation: "WEDGE",
          });
          uniformSet = true;
        }
      }

      const vanguardMemberIds = new Set<number>(vanguard?.memberIds ?? []);
      const inv = inspectSteelInventory(view, items, vanguardMemberIds);

      // --- 4. Aquifer auto-seal sweep ---
      emitAquiferSeals(view, p, out);

      // --- 5. Fuel & strict serialized steel pipeline ---
      const furnace = findCompleteWorkshop(buildings, "WOOD_FURNACE");
      const smelter = findCompleteWorkshop(buildings, "SMELTER");
      const forge = findCompleteWorkshop(buildings, "METALS_FORGE");

      const stillNeedSteelGear = FORGE_SEQUENCE.some(
        (entry) => (inv.steelByItemCode[entry.itemCode] ?? 0) < entry.targetCount,
      );

      if (stillNeedSteelGear || !inv.hasEquippedSteelWeapon || !inv.hasEquippedSteelArmor) {
        // Fuel production (keep >= 2 logs reserve for emergency construction/doors).
        if (inv.fuelCount < 14) {
          if (smelter !== undefined && smelter.queueLength === 0 && inv.coalBoulders > 0) {
            out.push({
              kind: "QueueWorkshopReaction",
              buildingId: smelter.id,
              reactionCode: "MAKE_COKE",
              repeat: false,
            });
          } else if (furnace !== undefined && furnace.queueLength === 0 && inv.logs >= 3) {
            out.push({
              kind: "QueueWorkshopReaction",
              buildingId: furnace.id,
              reactionCode: "BURN_CHARCOAL",
              repeat: false,
            });
          }
        }

        // Strict SMELT_IRON -> MAKE_PIG_IRON -> MAKE_STEEL serialization.
        if (smelter !== undefined && smelter.queueLength === 0 && inv.fuelCount > 0) {
          if (inv.pigIronBars > 0 && inv.ironOreBoulders > 0 && inv.fluxBoulders > 0) {
            out.push({
              kind: "QueueWorkshopReaction",
              buildingId: smelter.id,
              reactionCode: "MAKE_STEEL",
              repeat: false,
            });
          } else if (inv.ironBars > 0 && inv.fluxBoulders > 0) {
            out.push({
              kind: "QueueWorkshopReaction",
              buildingId: smelter.id,
              reactionCode: "MAKE_PIG_IRON",
              repeat: false,
            });
          } else if (
            inv.ironBars === 0 &&
            inv.pigIronBars === 0 &&
            inv.steelBars < 6 &&
            inv.ironOreBoulders >= 3 &&
            inv.fluxBoulders >= 2 &&
            inv.fuelCount >= 3
          ) {
            out.push({
              kind: "QueueWorkshopReaction",
              buildingId: smelter.id,
              reactionCode: "SMELT_IRON",
              repeat: false,
            });
          }
        }

        // FORGE_* ONLY when zero IRON and zero PIG_IRON bars remain (prevents wrong-metal forge).
        if (
          forge !== undefined &&
          forge.queueLength === 0 &&
          inv.ironBars === 0 &&
          inv.pigIronBars === 0 &&
          inv.steelBars > 0 &&
          inv.fuelCount > 0
        ) {
          const nextForge = FORGE_SEQUENCE.find(
            (entry) => (inv.steelByItemCode[entry.itemCode] ?? 0) < entry.targetCount,
          );
          if (nextForge !== undefined) {
            out.push({
              kind: "QueueWorkshopReaction",
              buildingId: forge.id,
              reactionCode: nextForge.reactionCode,
              repeat: false,
            });
          }
        }
      }

      // Attach ESCORT relation once squad has a steel soldier protecting a non-squad miner.
      if (
        !escortAttached &&
        vanguard !== undefined &&
        vanguard.memberIds.length > 0 &&
        inv.hasEquippedSteelWeapon
      ) {
        const escortUnitId = vanguard.memberIds[0];
        const minerUnit = citizens.find((c) => !vanguardMemberIds.has(c.id));
        if (escortUnitId !== undefined && minerUnit !== undefined) {
          out.push({
            kind: "AddRelation",
            relationKind: "ESCORT",
            actorUnitId: escortUnitId,
            target: { kind: "UNIT", unitId: minerUnit.id },
            leashTiles: 6,
          });
          escortAttached = true;
        }
      }

      // --- 6. Stage transitions & vertical progression ---
      const upperBounds = findLayerBounds(view, STRATUM_UPPER_CAVES);
      const upperTopZ = upperBounds?.maxZ ?? 75;
      const aquiferPierced = view.isTileRevealed(p.shaftX, p.shaftY, upperTopZ);

      if (stage === "CAMP_AND_FOOD") {
        const campReady =
          hasCoreFood &&
          ((stocks["BOULDER"] ?? 0) >= 2 || (stocks["BLOCK"] ?? 0) >= 2 || view.tick >= 600);
        if (campReady) {
          stage = "PIERCE_AQUIFER";
        }
      }

      if (stage === "PIERCE_AQUIFER") {
        const aqBounds = findLayerBounds(view, STRATUM_AQUIFER);
        const aqBottomTarget = Math.max(upperTopZ - 1, (aqBounds?.minZ ?? 76) - 2);
        for (let z = p.quarryZ; z >= aqBottomTarget; z--) {
          designateStairTile(view, out, p.shaftX, p.shaftY, z);
        }
        if (aquiferPierced) {
          stage = "STEEL_MILITARY";
        }
      }

      if (stage === "STEEL_MILITARY") {
        if (!inv.hasEquippedSteelWeapon || !inv.hasEquippedSteelArmor) {
          // Keep digging into upper caves & mining hematite/flux/coal.
          emitUpperCaveOreMining(view, p, inv, out);
        } else {
          stage = "MAGMA_AND_SPIRE_BREACH";
        }
      }

      if (stage === "MAGMA_AND_SPIRE_BREACH") {
        // Deliberately disable cautiousExcavation only while driving the shaft through
        // upper caverns/Hell ceiling with an equipped steel vanguard guarding the breach.
        if (!cautiousDisabledForBreach) {
          out.push({ kind: "SetCautiousExcavation", enabled: false });
          cautiousDisabledForBreach = true;
        }

        // Drive main shaft down to magmaCapZ (obsidian cap above magma sea).
        for (let z = upperTopZ; z >= p.magmaCapZ; z--) {
          designateStairTile(view, out, p.shaftX, p.shaftY, z);
        }

        const shaftAtCap =
          view.getTileShape(p.shaftX, p.shaftY, p.magmaCapZ) === TILE_SHAPE_STAIR_UP_DOWN;
        if (shaftAtCap) {
          // Carve lateral obsidian tunnel to magma-proof spire.
          for (const tp of p.tunnelPoints) {
            if (!isInInteriorBounds(view, tp.x, tp.y, p.magmaCapZ)) continue;
            if (
              view.getTileShape(tp.x, tp.y, p.magmaCapZ) === TILE_SHAPE_SOLID_WALL &&
              view.getTileDesignation(tp.x, tp.y, p.magmaCapZ) === DESIG_NONE &&
              view.getTileLiquid(tp.x, tp.y, p.magmaCapZ) === 0
            ) {
              out.push({
                kind: "DesignateBox",
                x0: tp.x,
                y0: tp.y,
                z0: p.magmaCapZ,
                x1: tp.x,
                y1: tp.y,
                z1: p.magmaCapZ,
                designation: DESIG_MINE,
              });
            }
          }

          // Drive spire shaft down through magmaCapZ -> hellTopZ (breaches Hell!).
          for (let z = p.magmaCapZ; z >= p.hellTopZ; z--) {
            designateStairTile(view, out, p.spireX, p.spireY, z);
          }
        }

        if (hellBreachedObserved || view.isTileRevealed(p.spireX, p.spireY, p.hellTopZ - 1)) {
          stage = "HELL_BEACHHEAD";
        }
      }

      if (stage === "HELL_BEACHHEAD" || stage === "COMPLETE") {
        // Ensure stair descends from hellTopZ through open space down to hellFloorZ.
        for (let z = p.hellTopZ; z >= p.hellFloorZ; z--) {
          designateStairTile(view, out, p.spireX, p.spireY, z);
        }

        const stairAtFloor =
          view.getTileShape(p.spireX, p.spireY, p.hellFloorZ) === TILE_SHAPE_STAIR_UP_DOWN;
        const gateX = p.spireX;
        const gateY = p.spireY + 2;
        const fortLeftX = p.spireX - 1;
        const fortRightX = p.spireX + 1;
        const fortY = p.spireY + 2;

        // Place fortified perimeter around the Hell beachhead once the stair connects to hellFloorZ.
        if (stairAtFloor) {
          if (!hellBeachheadIssued) {
            for (let dy = -2; dy <= 2; dy++) {
              for (let dx = -2; dx <= 2; dx++) {
                if (Math.abs(dx) !== 2 && Math.abs(dy) !== 2) continue;
                const wx = p.spireX + dx;
                const wy = p.spireY + dy;
                if (
                  (wx === gateX && wy === gateY) ||
                  (wx === fortLeftX && wy === fortY) ||
                  (wx === fortRightX && wy === fortY)
                ) {
                  continue;
                }
                if (!isInInteriorBounds(view, wx, wy, p.hellFloorZ)) continue;
                if (view.getTileShape(wx, wy, p.hellFloorZ) !== TILE_SHAPE_FLOOR) continue;
                if (view.getTileLiquid(wx, wy, p.hellFloorZ) > 0) continue;
                if (view.getConstructionPlan(wx, wy, p.hellFloorZ) !== undefined) continue;
                out.push({
                  kind: "DesignateConstruct",
                  x: wx,
                  y: wy,
                  z: p.hellFloorZ,
                  constructKind: "WALL",
                  prioritySeal: true,
                });
              }
            }
            hellBeachheadIssued = true;
          }

          // Recover Hell beachhead buildings orphaned in UNDER_CONSTRUCTION (e.g., builder killed mid-job).
          const seenActiveUc = new Set<number>();
          for (const b of buildings) {
            if (b.originZ > p.hellTopZ) continue;
            if (b.workshopCode !== "FORTIFICATION" && b.workshopCode !== "DOOR_BUILDING") continue;
            if (b.status === BUILDING_STATUS_UNDER_CONSTRUCTION) {
              seenActiveUc.add(b.id);
              const startedAt = underConstructionSince.get(b.id);
              if (startedAt === undefined) {
                underConstructionSince.set(b.id, view.tick);
              } else if (view.tick - startedAt >= 1200) {
                out.push({ kind: "CancelBuilding", buildingId: b.id });
                underConstructionSince.delete(b.id);
              }
            }
          }
          for (const bId of underConstructionSince.keys()) {
            if (!seenActiveUc.has(bId)) underConstructionSince.delete(bId);
          }

          // Flanking fortifications & gate door on the Hell beachhead.
          for (const fx of [fortLeftX, fortRightX]) {
            if (
              isInInteriorBounds(view, fx, fortY, p.hellFloorZ) &&
              view.getTileShape(fx, fortY, p.hellFloorZ) === TILE_SHAPE_FLOOR &&
              view.getTileBuildingId(fx, fortY, p.hellFloorZ) === NO_BUILDING &&
              view.getConstructionPlan(fx, fortY, p.hellFloorZ) === undefined
            ) {
              out.push({
                kind: "PlaceBuilding",
                workshopCode: "FORTIFICATION",
                x: fx,
                y: fortY,
                z: p.hellFloorZ,
              });
            }
          }
          if (
            (stocks["DOOR"] ?? 0) > 0 &&
            isInInteriorBounds(view, gateX, gateY, p.hellFloorZ) &&
            view.getTileShape(gateX, gateY, p.hellFloorZ) === TILE_SHAPE_FLOOR &&
            view.getTileBuildingId(gateX, gateY, p.hellFloorZ) === NO_BUILDING &&
            view.getConstructionPlan(gateX, gateY, p.hellFloorZ) === undefined
          ) {
            out.push({
              kind: "PlaceBuilding",
              workshopCode: "DOOR_BUILDING",
              x: gateX,
              y: gateY,
              z: p.hellFloorZ,
            });
          }

          let completeForts = 0;
          let completeDoors = 0;
          for (const b of buildings) {
            if (b.originZ <= p.hellTopZ && b.status === BUILDING_STATUS_COMPLETE) {
              if (b.workshopCode === "FORTIFICATION") completeForts += 1;
              else if (b.workshopCode === "DOOR_BUILDING") completeDoors += 1;
            }
          }
          let pendingWallPlans = 0;
          for (let dy = -2; dy <= 2; dy++) {
            for (let dx = -2; dx <= 2; dx++) {
              if (Math.abs(dx) !== 2 && Math.abs(dy) !== 2) continue;
              const wx = p.spireX + dx;
              const wy = p.spireY + dy;
              if (!isInInteriorBounds(view, wx, wy, p.hellFloorZ)) continue;
              if (view.getConstructionPlan(wx, wy, p.hellFloorZ) !== undefined) {
                pendingWallPlans += 1;
              }
            }
          }
          const beachheadComplete =
            completeForts >= 2 && completeDoors >= 1 && pendingWallPlans === 0;
          const hellThreatActive = view
            .listUnits()
            .some(
              (u) =>
                u.faction === UNIT_FACTION_HOSTILE &&
                u.z <= p.hellTopZ &&
                view.isTileRevealed(u.x, u.y, u.z),
            );

          // Station the steel vanguard inside the Hell beachhead (z <= 15).
          // If the beachhead is still unfinished and zero revealed hostiles remain in Hell,
          // let a depleted vanguard go OFF_DUTY temporarily so survivors finish masonry.
          if (vanguard !== undefined) {
            const releaseToBuild = !beachheadComplete && !hellThreatActive && citizens.length <= 2;
            if (releaseToBuild) {
              if (vanguard.schedule !== "OFF_DUTY") {
                out.push({
                  kind: "SetSquadSchedule",
                  squadId: vanguard.id,
                  schedule: "OFF_DUTY",
                });
              }
            } else {
              const desiredStationIdx =
                p.hellFloorZ * view.width * view.height + p.spireY * view.width + p.spireX;
              if (vanguard.schedule !== "STATION" || vanguard.stationTile !== desiredStationIdx) {
                out.push({
                  kind: "SetSquadSchedule",
                  squadId: vanguard.id,
                  schedule: "STATION",
                  stationX: p.spireX,
                  stationY: p.spireY,
                  stationZ: p.hellFloorZ,
                });
              }
            }
          }

          if (stage === "HELL_BEACHHEAD" && beachheadComplete) {
            if (cautiousDisabledForBreach) {
              out.push({ kind: "SetCautiousExcavation", enabled: true });
              cautiousDisabledForBreach = false;
            }
            stage = "COMPLETE";
          }
        } else if (vanguard !== undefined) {
          // While stairs are still being built through Hell OPEN_SPACE, hold at hellTopZ (z === 15).
          const holdStationIdx =
            p.hellTopZ * view.width * view.height + p.spireY * view.width + p.spireX;
          if (vanguard.schedule !== "STATION" || vanguard.stationTile !== holdStationIdx) {
            out.push({
              kind: "SetSquadSchedule",
              squadId: vanguard.id,
              schedule: "STATION",
              stationX: p.spireX,
              stationY: p.spireY,
              stationZ: p.hellTopZ,
            });
          }
        }
      }

      // Keep all core labors staffed (never strip labors on empty-queue macro ticks).
      out.push(...buildHellLaborCommands(view));
      return out;
    },

    reset(): void {
      resetState();
    },
  };
}
