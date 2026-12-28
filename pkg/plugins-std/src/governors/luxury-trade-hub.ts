import type { Command, GovernorPlugin, GovernorTickContext } from "@adit/protocol";
import { NO_BUILDING } from "@adit/raws";
import {
  buildAutolaborCommands,
  buildSurvivalBootstrapCommands,
  clampCoord,
  countBuildingsByCode,
  createSurvivalBootstrapState,
  DESIG_NONE,
  DESIG_SMOOTH,
  ensureWorkOrder,
  ensureWorkshop,
  findNearestBuildableSpot,
  type GovernorOptions,
  isInInteriorBounds,
  markFootprintOccupied,
  resetSurvivalBootstrapState,
  STOCK_FLAG_FOR_EXPORT,
  TILE_FLAG_SMOOTHED,
  TILE_SHAPE_FLOOR,
  validateMacroIntervalOption,
  ZONE_ROLE_BEDROOM,
  ZONE_ROLE_GUILDHALL,
  ZONE_ROLE_MARKET,
  ZONE_ROLE_TAVERN,
  ZONE_ROLE_TEMPLE,
} from "./shared";

const DEFAULT_MACRO_INTERVAL = 250;

/**
 * Luxury Trade Hub governor archetype:
 * smooths central hall floors, stands up craftsdwarf/jeweler/clothier/forge workshops,
 * opens market/tavern/temple/guildhall zones, crafts lavish food/crafts/statues/coins,
 * and configures economy policies, zone rents, and export stock flags.
 */
export function createLuxuryTradeHubGovernor(options?: GovernorOptions): GovernorPlugin {
  const macroInterval = validateMacroIntervalOption(options?.macroInterval, DEFAULT_MACRO_INTERVAL);
  const bootstrap = createSurvivalBootstrapState();
  let economyConfigured = false;
  let smoothPlazaIssued = false;
  const rentedZoneIds = new Set<number>();

  return {
    name: "luxury-trade-hub",
    archetype: "LUXURY_TRADE_HUB",
    tickInterval: macroInterval,
    macroInterval,
    version: "1.0.0",
    onMacroTick(ctx: GovernorTickContext): readonly Command[] {
      const { view } = ctx;
      const occupied = new Set<string>();
      const { anchor, commands } = buildSurvivalBootstrapCommands(view, bootstrap, occupied, {
        quarryRadius: 2,
        blocksThreshold: 18,
      });
      const { cx, cy, surfaceZ } = anchor;

      const buildings = view.listBuildings();
      const zones = view.listZones();
      const existingOrders = new Set(view.listWorkOrders().map((wo) => wo.reactionCode));
      const stocks = view.getItemStockCounts();

      // Luxury workshops: craftsdwarf, jeweler, clothier, and minting forge.
      ensureWorkshop(
        view,
        buildings,
        occupied,
        commands,
        "CRAFTSDWARF",
        cx + 5,
        cy - 3,
        surfaceZ,
        3,
        3,
      );
      ensureWorkshop(
        view,
        buildings,
        occupied,
        commands,
        "JEWELER",
        cx + 5,
        cy + 1,
        surfaceZ,
        3,
        3,
      );
      ensureWorkshop(
        view,
        buildings,
        occupied,
        commands,
        "CLOTHIER",
        cx - 9,
        cy - 3,
        surfaceZ,
        3,
        3,
      );
      ensureWorkshop(
        view,
        buildings,
        occupied,
        commands,
        "METALS_FORGE",
        cx - 9,
        cy + 1,
        surfaceZ,
        3,
        3,
      );

      // Smooth central plaza floor tiles for high room value & trade hub aesthetic.
      if (!smoothPlazaIssued) {
        const sx0 = clampCoord(cx - 3, 2, view.width - 3);
        const sy0 = clampCoord(cy - 3, 2, view.height - 3);
        const sx1 = clampCoord(cx + 2, 2, view.width - 3);
        const sy1 = clampCoord(cy + 2, 2, view.height - 3);
        for (let y = sy0; y <= sy1; y++) {
          for (let x = sx0; x <= sx1; x++) {
            if (!isInInteriorBounds(view, x, y, surfaceZ)) continue;
            if (view.getTileShape(x, y, surfaceZ) !== TILE_SHAPE_FLOOR) continue;
            if (view.getTileLiquid(x, y, surfaceZ) > 0) continue;
            if ((view.getTileFlags(x, y, surfaceZ) & TILE_FLAG_SMOOTHED) !== 0) continue;
            if (view.getTileDesignation(x, y, surfaceZ) !== DESIG_NONE) continue;
            if (view.getTileBuildingId(x, y, surfaceZ) !== NO_BUILDING) continue;
            commands.push({
              kind: "DesignateBox",
              x0: x,
              y0: y,
              z0: surfaceZ,
              x1: x,
              y1: y,
              z1: surfaceZ,
              designation: DESIG_SMOOTH,
            });
          }
        }
        smoothPlazaIssued = true;
      }

      // Luxury production work orders.
      ensureWorkOrder(existingOrders, commands, "COOK_LAVISH_ROAST", 2, "ROAST", 20);
      ensureWorkOrder(existingOrders, commands, "MAKE_STONE_CRAFT", 2, "CRAFT_GOOD", 16);
      ensureWorkOrder(existingOrders, commands, "MAKE_STATUE", 1, "STATUE", 4);
      ensureWorkOrder(existingOrders, commands, "CUT_GEMS", 1, "CUT_GEM", 10);
      ensureWorkOrder(existingOrders, commands, "MINT_COINS", 1, "COIN", 100);
      ensureWorkOrder(existingOrders, commands, "MAKE_TABLE", 1, "TABLE", 4);
      ensureWorkOrder(existingOrders, commands, "MAKE_CHAIR", 1, "CHAIR", 4);

      // Decorative statues and tavern furniture once crafted.
      if ((stocks["STATUE"] ?? 0) > 0 && countBuildingsByCode(buildings, "STATUE_BUILDING") < 2) {
        const spot = findNearestBuildableSpot(view, cx + 1, cy - 1, surfaceZ, 1, 1, 6, occupied);
        if (spot !== null) {
          commands.push({
            kind: "PlaceBuilding",
            workshopCode: "STATUE_BUILDING",
            x: spot.x,
            y: spot.y,
            z: surfaceZ,
          });
          markFootprintOccupied(occupied, spot.x, spot.y, surfaceZ, 1, 1);
        }
      }
      if ((stocks["TABLE"] ?? 0) > 0 && countBuildingsByCode(buildings, "TABLE_BUILDING") < 2) {
        const spot = findNearestBuildableSpot(view, cx - 1, cy + 1, surfaceZ, 1, 1, 6, occupied);
        if (spot !== null) {
          commands.push({
            kind: "PlaceBuilding",
            workshopCode: "TABLE_BUILDING",
            x: spot.x,
            y: spot.y,
            z: surfaceZ,
          });
          markFootprintOccupied(occupied, spot.x, spot.y, surfaceZ, 1, 1);
        }
      }
      if ((stocks["CHAIR"] ?? 0) > 0 && countBuildingsByCode(buildings, "CHAIR_BUILDING") < 2) {
        const spot = findNearestBuildableSpot(view, cx, cy + 1, surfaceZ, 1, 1, 6, occupied);
        if (spot !== null) {
          commands.push({
            kind: "PlaceBuilding",
            workshopCode: "CHAIR_BUILDING",
            x: spot.x,
            y: spot.y,
            z: surfaceZ,
          });
          markFootprintOccupied(occupied, spot.x, spot.y, surfaceZ, 1, 1);
        }
      }

      // Commercial & civic zones: MARKET, TAVERN, TEMPLE, GUILDHALL.
      const roleSet = new Set(zones.map((z) => z.role));
      if (!roleSet.has(ZONE_ROLE_MARKET)) {
        commands.push({
          kind: "CreateZone",
          role: ZONE_ROLE_MARKET,
          x0: clampCoord(cx + 1, 2, view.width - 3),
          y0: clampCoord(cy - 3, 2, view.height - 3),
          z0: surfaceZ,
          x1: clampCoord(cx + 3, 2, view.width - 3),
          y1: clampCoord(cy - 1, 2, view.height - 3),
          z1: surfaceZ,
        });
      }
      if (!roleSet.has(ZONE_ROLE_TAVERN)) {
        commands.push({
          kind: "CreateZone",
          role: ZONE_ROLE_TAVERN,
          x0: clampCoord(cx - 3, 2, view.width - 3),
          y0: clampCoord(cy - 1, 2, view.height - 3),
          z0: surfaceZ,
          x1: clampCoord(cx - 1, 2, view.width - 3),
          y1: clampCoord(cy + 1, 2, view.height - 3),
          z1: surfaceZ,
        });
      }
      if (!roleSet.has(ZONE_ROLE_TEMPLE)) {
        commands.push({
          kind: "CreateZone",
          role: ZONE_ROLE_TEMPLE,
          x0: clampCoord(cx + 1, 2, view.width - 3),
          y0: clampCoord(cy + 1, 2, view.height - 3),
          z0: surfaceZ,
          x1: clampCoord(cx + 3, 2, view.width - 3),
          y1: clampCoord(cy + 3, 2, view.height - 3),
          z1: surfaceZ,
        });
      }
      if (!roleSet.has(ZONE_ROLE_GUILDHALL)) {
        commands.push({
          kind: "CreateZone",
          role: ZONE_ROLE_GUILDHALL,
          x0: clampCoord(cx - 4, 2, view.width - 3),
          y0: clampCoord(cy + 4, 2, view.height - 3),
          z0: surfaceZ,
          x1: clampCoord(cx - 2, 2, view.width - 3),
          y1: clampCoord(cy + 6, 2, view.height - 3),
          z1: surfaceZ,
        });
      }

      // Enable coin economy & configure mercantile tax/wage policy.
      if (!economyConfigured) {
        commands.push({
          kind: "SetEconomyPolicy",
          enabled: true,
          autoActivate: true,
          basicWage: 6,
          skilledWage: 12,
          expertWage: 20,
          salesTaxBps: 750,
          rentTaxBps: 500,
          nobleStipend: 15,
          soldierStipend: 10,
        });
        economyConfigured = true;
      }

      // Set rents on bedroom and market zones once created.
      for (const z of zones) {
        if (rentedZoneIds.has(z.id)) continue;
        if (z.role === ZONE_ROLE_BEDROOM) {
          commands.push({ kind: "SetZoneRent", zoneId: z.id, rent: 18 });
          rentedZoneIds.add(z.id);
        } else if (z.role === ZONE_ROLE_MARKET) {
          commands.push({ kind: "SetZoneRent", zoneId: z.id, rent: 25 });
          rentedZoneIds.add(z.id);
        }
      }

      // Tag crafted luxury goods FOR_EXPORT.
      let taggedThisTick = 0;
      for (const item of view.listItems()) {
        if (taggedThisTick >= 8) break;
        if (
          (item.itemCode === "CRAFT_GOOD" ||
            item.itemCode === "CUT_GEM" ||
            item.itemCode === "STATUE") &&
          (item.stockFlags & STOCK_FLAG_FOR_EXPORT) === 0
        ) {
          commands.push({
            kind: "SetItemStockFlags",
            itemId: item.id,
            flags: STOCK_FLAG_FOR_EXPORT,
            mode: "ADD",
          });
          taggedThisTick += 1;
        }
      }

      commands.push(...buildAutolaborCommands(view));
      return commands;
    },
    reset(): void {
      resetSurvivalBootstrapState(bootstrap);
      economyConfigured = false;
      smoothPlazaIssued = false;
      rentedZoneIds.clear();
    },
  };
}
