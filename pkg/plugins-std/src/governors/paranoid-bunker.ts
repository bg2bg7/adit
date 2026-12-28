import type { Command, GovernorPlugin, GovernorTickContext } from "@adit/protocol";
import { NO_BUILDING } from "@adit/raws";
import {
  buildAutolaborCommands,
  buildSurvivalBootstrapCommands,
  clampCoord,
  countBuildingsByCode,
  createSurvivalBootstrapState,
  ensureWorkOrder,
  ensureWorkshop,
  type GovernorOptions,
  isInInteriorBounds,
  listLiveCitizens,
  markFootprintOccupied,
  resetSurvivalBootstrapState,
  TILE_SHAPE_FLOOR,
  validateMacroIntervalOption,
  ZONE_ROLE_BARRACKS,
} from "./shared";

const DEFAULT_MACRO_INTERVAL = 250;
const BUNKER_SQUAD_NAME = "Bunker Guard";

/**
 * Paranoid Bunker governor archetype:
 * builds a tight fortified perimeter with constructed walls, gate door, flanking
 * fortifications, mechanic workshop + traps, a barracks zone, and a HOLD_LINE guard squad.
 */
export function createParanoidBunkerGovernor(options?: GovernorOptions): GovernorPlugin {
  const macroInterval = validateMacroIntervalOption(options?.macroInterval, DEFAULT_MACRO_INTERVAL);
  const bootstrap = createSurvivalBootstrapState();
  let perimeterIssued = false;
  let squadCreatedRequested = false;

  return {
    name: "paranoid-bunker",
    archetype: "PARANOID_BUNKER",
    tickInterval: macroInterval,
    macroInterval,
    version: "1.0.0",
    onMacroTick(ctx: GovernorTickContext): readonly Command[] {
      const { view } = ctx;
      const occupied = new Set<string>();
      const { anchor, commands } = buildSurvivalBootstrapCommands(view, bootstrap, occupied, {
        quarryRadius: 1,
        blocksThreshold: 28,
      });
      const { cx, cy, surfaceZ } = anchor;

      const buildings = view.listBuildings();
      const zones = view.listZones();
      const squads = view.listSquads();
      const existingOrders = new Set(view.listWorkOrders().map((wo) => wo.reactionCode));
      const stocks = view.getItemStockCounts();

      // Defensive perimeter coordinates surrounding the compact bunker core.
      const x0 = clampCoord(cx - 7, 2, view.width - 3);
      const x1 = clampCoord(cx + 6, 2, view.width - 3);
      const y0 = clampCoord(cy - 6, 2, view.height - 3);
      const y1 = clampCoord(cy + 7, 2, view.height - 3);
      const gateX = clampCoord(cx, x0 + 2, x1 - 2);
      const gateY = y1;

      // Place mechanic's workshop inside perimeter for mechanisms & traps.
      ensureWorkshop(
        view,
        buildings,
        occupied,
        commands,
        "MECHANIC_WORKSHOP",
        cx + 2,
        cy - 3,
        surfaceZ,
        3,
        3,
      );
      ensureWorkOrder(existingOrders, commands, "MAKE_MECHANISM", 1, "MECHANISM", 6);
      ensureWorkOrder(existingOrders, commands, "MAKE_CAGE", 1, "CAGE", 3);

      // Wait until the still and stone supply are established before walling in,
      // and use normal construction priority so brewing/mining never starve.
      const hasStoneOrBlocks =
        (stocks["BLOCK"] ?? 0) >= 4 || (stocks["BOULDER"] ?? 0) >= 4 || view.tick >= 1200;
      const hasStill = buildings.some((b) => b.workshopCode === "STILL");
      if (!perimeterIssued && hasStill && hasStoneOrBlocks) {
        const wallCoords: { x: number; y: number }[] = [];
        for (let x = x0; x <= x1; x++) {
          if (x !== gateX) wallCoords.push({ x, y: y1 });
          wallCoords.push({ x, y: y0 });
        }
        for (let y = y0 + 1; y < y1; y++) {
          wallCoords.push({ x: x0, y });
          wallCoords.push({ x: x1, y });
        }
        for (const p of wallCoords) {
          if (!isInInteriorBounds(view, p.x, p.y, surfaceZ)) continue;
          if (view.getTileShape(p.x, p.y, surfaceZ) !== TILE_SHAPE_FLOOR) continue;
          if (view.getTileLiquid(p.x, p.y, surfaceZ) > 0) continue;
          if (view.getTileBuildingId(p.x, p.y, surfaceZ) !== NO_BUILDING) continue;
          if (view.getConstructionPlan(p.x, p.y, surfaceZ) !== undefined) continue;
          commands.push({
            kind: "DesignateConstruct",
            x: p.x,
            y: p.y,
            z: surfaceZ,
            constructKind: "WALL",
            prioritySeal: false,
          });
        }
        perimeterIssued = true;
      }

      // Flanking fortifications beside the gate once building stock exists.
      if (hasStoneOrBlocks) {
        const fortPositions = [
          { x: gateX - 1, y: gateY - 1 },
          { x: gateX + 1, y: gateY - 1 },
        ];
        for (const fp of fortPositions) {
          if (
            isInInteriorBounds(view, fp.x, fp.y, surfaceZ) &&
            view.getTileShape(fp.x, fp.y, surfaceZ) === TILE_SHAPE_FLOOR &&
            view.getTileLiquid(fp.x, fp.y, surfaceZ) === 0 &&
            view.getTileBuildingId(fp.x, fp.y, surfaceZ) === NO_BUILDING &&
            view.getConstructionPlan(fp.x, fp.y, surfaceZ) === undefined &&
            !occupied.has(`${fp.x},${fp.y},${surfaceZ}`)
          ) {
            commands.push({
              kind: "PlaceBuilding",
              workshopCode: "FORTIFICATION",
              x: fp.x,
              y: fp.y,
              z: surfaceZ,
            });
            markFootprintOccupied(occupied, fp.x, fp.y, surfaceZ, 1, 1);
          }
        }
      }

      // Gate door at the choke entrance once a door is available.
      if (
        (stocks["DOOR"] ?? 0) > 0 &&
        countBuildingsByCode(buildings, "DOOR_BUILDING") === 0 &&
        isInInteriorBounds(view, gateX, gateY, surfaceZ) &&
        view.getTileShape(gateX, gateY, surfaceZ) === TILE_SHAPE_FLOOR &&
        view.getTileBuildingId(gateX, gateY, surfaceZ) === NO_BUILDING
      ) {
        commands.push({
          kind: "PlaceBuilding",
          workshopCode: "DOOR_BUILDING",
          x: gateX,
          y: gateY,
          z: surfaceZ,
        });
        markFootprintOccupied(occupied, gateX, gateY, surfaceZ, 1, 1);
      }

      // Choke-point traps once mechanisms or cages are crafted.
      if ((stocks["MECHANISM"] ?? 0) > 0 && countBuildingsByCode(buildings, "WEAPON_TRAP") < 2) {
        const trapY = gateY - 1;
        if (
          isInInteriorBounds(view, gateX, trapY, surfaceZ) &&
          view.getTileShape(gateX, trapY, surfaceZ) === TILE_SHAPE_FLOOR &&
          view.getTileBuildingId(gateX, trapY, surfaceZ) === NO_BUILDING
        ) {
          commands.push({
            kind: "PlaceBuilding",
            workshopCode: "WEAPON_TRAP",
            x: gateX,
            y: trapY,
            z: surfaceZ,
          });
          markFootprintOccupied(occupied, gateX, trapY, surfaceZ, 1, 1);
        }
      }
      if ((stocks["CAGE"] ?? 0) > 0 && countBuildingsByCode(buildings, "CAGE_TRAP") < 1) {
        const trapY = gateY - 2;
        if (
          isInInteriorBounds(view, gateX, trapY, surfaceZ) &&
          view.getTileShape(gateX, trapY, surfaceZ) === TILE_SHAPE_FLOOR &&
          view.getTileBuildingId(gateX, trapY, surfaceZ) === NO_BUILDING
        ) {
          commands.push({
            kind: "PlaceBuilding",
            workshopCode: "CAGE_TRAP",
            x: gateX,
            y: trapY,
            z: surfaceZ,
          });
          markFootprintOccupied(occupied, gateX, trapY, surfaceZ, 1, 1);
        }
      }

      // Barracks zone inside the bunker.
      if (!zones.some((z) => z.role === ZONE_ROLE_BARRACKS)) {
        commands.push({
          kind: "CreateZone",
          role: ZONE_ROLE_BARRACKS,
          x0: clampCoord(cx + 2, 2, view.width - 3),
          y0: clampCoord(cy + 1, 2, view.height - 3),
          z0: surfaceZ,
          x1: clampCoord(cx + 4, 2, view.width - 3),
          y1: clampCoord(cy + 3, 2, view.height - 3),
          z1: surfaceZ,
        });
      }

      // Defensive HOLD_LINE squad stationed at the bunker choke point.
      const existingSquad = squads.find((s) => s.name === BUNKER_SQUAD_NAME);
      if (existingSquad === undefined) {
        if (!squadCreatedRequested) {
          commands.push({ kind: "CreateSquad", name: BUNKER_SQUAD_NAME });
          squadCreatedRequested = true;
        }
      } else {
        const citizens = listLiveCitizens(view);
        if (existingSquad.memberIds.length < 2) {
          for (const c of citizens) {
            if (existingSquad.memberIds.includes(c.id)) continue;
            commands.push({
              kind: "AssignSquadMember",
              squadId: existingSquad.id,
              unitId: c.id,
            });
            if (existingSquad.memberIds.length + 1 >= 2) break;
          }
        }
        if (
          existingSquad.leash !== "HOLD_LINE" ||
          existingSquad.leashRadius !== 4 ||
          existingSquad.formation !== "SHIELD_WALL"
        ) {
          commands.push({
            kind: "SetSquadDoctrine",
            squadId: existingSquad.id,
            leash: "HOLD_LINE",
            leashRadius: 4,
            formation: "SHIELD_WALL",
            facingDx: 0,
            facingDy: 1,
          });
        }
        if (existingSquad.schedule !== "STATION") {
          commands.push({
            kind: "SetSquadSchedule",
            squadId: existingSquad.id,
            schedule: "STATION",
            stationX: gateX,
            stationY: clampCoord(gateY - 2, 2, view.height - 3),
            stationZ: surfaceZ,
          });
        }
      }

      commands.push(...buildAutolaborCommands(view));
      return commands;
    },
    reset(): void {
      resetSurvivalBootstrapState(bootstrap);
      perimeterIssued = false;
      squadCreatedRequested = false;
    },
  };
}
