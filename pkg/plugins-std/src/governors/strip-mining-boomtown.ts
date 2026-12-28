import type { Command, GovernorPlugin, GovernorTickContext } from "@adit/protocol";
import {
  AQUIFER_NONE,
  buildAutolaborCommands,
  buildSurvivalBootstrapCommands,
  clampCoord,
  coordKey,
  createSurvivalBootstrapState,
  DESIG_NONE,
  DESIG_STAIR_UP_DOWN,
  emitSafeMineBox,
  ensureWorkOrder,
  ensureWorkshop,
  type GovernorOptions,
  resetSurvivalBootstrapState,
  STRATUM_AQUIFER,
  TILE_SHAPE_FLOOR,
  TILE_SHAPE_SOLID_WALL,
  validateMacroIntervalOption,
} from "./shared";

const DEFAULT_MACRO_INTERVAL = 250;
const MAX_EXPANSION_PHASE = 6;

/**
 * Strip-Mining Boomtown governor archetype:
 * minimal surface defense overhead, rapid multi-level stair shaft and expanding
 * grid galleries, wood furnace + smelter industry, and high-throughput block production.
 */
export function createStripMiningBoomtownGovernor(options?: GovernorOptions): GovernorPlugin {
  const macroInterval = validateMacroIntervalOption(options?.macroInterval, DEFAULT_MACRO_INTERVAL);
  const bootstrap = createSurvivalBootstrapState();
  let expansionPhase = 0;
  let deepShaftIssued = false;

  return {
    name: "strip-mining-boomtown",
    archetype: "STRIP_MINING_BOOMTOWN",
    tickInterval: macroInterval,
    macroInterval,
    version: "1.0.0",
    onMacroTick(ctx: GovernorTickContext): readonly Command[] {
      const { view } = ctx;
      const occupied = new Set<string>();
      const { anchor, commands } = buildSurvivalBootstrapCommands(view, bootstrap, occupied, {
        quarryRadius: 3,
        blocksThreshold: 60,
        skipZones: true,
      });
      const { cx, cy, surfaceZ, shaftX, shaftY, stoneZ, maxSafeDepthZ } = anchor;

      const buildings = view.listBuildings();
      const stockpiles = view.listStockpiles();
      const existingOrders = new Set(view.listWorkOrders().map((wo) => wo.reactionCode));

      // Industrial workshops: extra mason, wood furnace, and smelter.
      ensureWorkshop(
        view,
        buildings,
        occupied,
        commands,
        "WOOD_FURNACE",
        cx + 6,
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
        "SMELTER",
        cx + 6,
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
        "MASON",
        cx + 6,
        cy + 5,
        surfaceZ,
        3,
        3,
        2,
      );

      // Stone & blocks stockpiles to absorb boomtown output.
      const presets = new Set(stockpiles.map((s) => s.presetCode));
      if (!presets.has("STONE")) {
        commands.push({
          kind: "CreateStockpile",
          x0: clampCoord(cx + 2, 2, view.width - 3),
          y0: clampCoord(cy - 6, 2, view.height - 3),
          z0: surfaceZ,
          x1: clampCoord(cx + 5, 2, view.width - 3),
          y1: clampCoord(cy - 4, 2, view.height - 3),
          z1: surfaceZ,
          presetCode: "STONE",
        });
      }
      if (!presets.has("BLOCKS")) {
        commands.push({
          kind: "CreateStockpile",
          x0: clampCoord(cx - 5, 2, view.width - 3),
          y0: clampCoord(cy + 5, 2, view.height - 3),
          z0: surfaceZ,
          x1: clampCoord(cx - 2, 2, view.width - 3),
          y1: clampCoord(cy + 7, 2, view.height - 3),
          z1: surfaceZ,
          presetCode: "BLOCKS",
        });
      }

      // High-throughput smelting & block-cutting orders.
      ensureWorkOrder(existingOrders, commands, "BURN_CHARCOAL", 2, "FUEL", 24);
      ensureWorkOrder(existingOrders, commands, "MAKE_COKE", 2, "FUEL", 36);
      ensureWorkOrder(existingOrders, commands, "SMELT_IRON", 2, "BAR", 20);

      // Drive the central stair shaft down to the deepest safe dry layer above any aquifer.
      const lowerGalleryZ = Math.max(maxSafeDepthZ, stoneZ - 2);
      if (!deepShaftIssued) {
        for (let z = stoneZ; z >= lowerGalleryZ; z--) {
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
            commands.push({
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
        deepShaftIssued = true;
      }

      // Progressively carve parallel strip-mining galleries whenever the queue thins out.
      const pendingMining = view.getJobQueueSummary().pendingMining;
      if (pendingMining < 45 && expansionPhase < MAX_EXPANSION_PHASE) {
        const galleryLevels: number[] = [stoneZ];
        if (lowerGalleryZ < stoneZ) galleryLevels.push(lowerGalleryZ);
        if (stoneZ - 1 > lowerGalleryZ) galleryLevels.push(stoneZ - 1);

        const targetZ = galleryLevels[expansionPhase % galleryLevels.length] ?? stoneZ;
        const ring = 4 + Math.floor(expansionPhase / galleryLevels.length) * 3;
        const stairExclude = new Set<string>([coordKey(shaftX, shaftY, targetZ)]);
        // Main east-west trunk gallery + north-south branches for high boulder yield.
        emitSafeMineBox(
          view,
          commands,
          shaftX - ring,
          shaftY - 1,
          shaftX + ring,
          shaftY + 1,
          targetZ,
          stairExclude,
        );
        emitSafeMineBox(
          view,
          commands,
          shaftX - ring,
          shaftY - ring,
          shaftX - ring + 2,
          shaftY + ring,
          targetZ,
          stairExclude,
        );
        emitSafeMineBox(
          view,
          commands,
          shaftX + ring - 2,
          shaftY - ring,
          shaftX + ring,
          shaftY + ring,
          targetZ,
          stairExclude,
        );
        expansionPhase += 1;
      }

      commands.push(...buildAutolaborCommands(view));
      return commands;
    },
    reset(): void {
      resetSurvivalBootstrapState(bootstrap);
      expansionPhase = 0;
      deepShaftIssued = false;
    },
  };
}
