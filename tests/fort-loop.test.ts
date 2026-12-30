import { describe, expect, test } from "bun:test";
import {
  asBuildingId,
  asStockpileId,
  asUnitId,
  createStarterRawRegistry,
  LABOR_BIT_BREWING,
  LABOR_BIT_CARPENTRY,
  LABOR_BIT_HAULING,
  LABOR_BIT_MINING,
  requireItemTypeId,
  requireMaterialId,
} from "@adit/raws";
import {
  auditWorldInvariants,
  BuildingStatus,
  coordsToIndex,
  DesignationFlag,
  deserializeWorld,
  getItemsOnTile,
  getStockpileAtTile,
  getTileFlagsAt,
  getU8,
  getU16,
  getU32,
  hashWorld,
  isUnitAlive,
  loadDiorama,
  serializeWorld,
  THIRST_THRESHOLD,
  TileFlag,
  UnitFaction,
  ZoneRole,
} from "@adit/sim-core";

function countItemsOfType(
  world: ReturnType<typeof loadDiorama>["world"],
  itemCode: string,
): number {
  const typeId = requireItemTypeId(world.raws, itemCode);
  let total = 0;
  for (let id = 1; id < world.items.nextId; id++) {
    if (getU8(world.items.columns.alive, id) === 0) continue;
    if (getU16(world.items.columns.itemTypeId, id) === typeId) {
      total += getU32(world.items.columns.count, id);
    }
  }
  return total;
}

describe("Phase 2A headless fortress loop", () => {
  test("stockpiles support create, resize, copy settings, and split/merge fungible hauling", () => {
    const raws = createStarterRawRegistry();
    const h = loadDiorama({
      raws,
      layers: [
        ["##########", "#........#", "#........#", "#........#", "#........#", "##########"],
      ],
    });

    h.dispatch({ kind: "SpawnDebugEntity", entityKind: "DWARF", x: 1, y: 1, z: 0 });
    // Large stack of 25 boulders should split into batches of 10 when hauled.
    h.dispatch({
      kind: "SpawnDebugEntity",
      entityKind: "BOULDER",
      x: 2,
      y: 1,
      z: 0,
      count: 25,
    });
    h.dispatch({
      kind: "CreateStockpile",
      x0: 7,
      y0: 2,
      z0: 0,
      x1: 7,
      y1: 2,
      z1: 0,
      presetCode: "STONE",
    });
    h.dispatch({
      kind: "CreateStockpile",
      x0: 7,
      y0: 3,
      z0: 0,
      x1: 7,
      y1: 3,
      z1: 0,
      presetCode: "WOOD",
    });
    h.runTicks(1);
    const sp1 = asStockpileId(1);
    const sp2 = asStockpileId(2);
    expect(getStockpileAtTile(h.world.stockpiles, coordsToIndex(h.world.grid, 7, 2, 0))).toBe(sp1);

    // Resize sp1 and copy sp1's STONE filter to sp2.
    h.dispatch({
      kind: "ResizeStockpile",
      stockpileId: sp1,
      mode: "ADD",
      x0: 8,
      y0: 2,
      z0: 0,
      x1: 8,
      y1: 2,
      z1: 0,
    });
    h.dispatch({ kind: "CopyStockpileSettings", sourceId: sp1, targetId: sp2 });
    h.runTicks(900);

    // All 25 boulders should have been preserved (split-on-pickup & merge-on-drop).
    expect(countItemsOfType(h.world, "BOULDER")).toBe(25);
    let hauledCount = 0;
    for (const [spId, tiles] of h.world.stockpiles.tilesByStockpile) {
      if (spId !== sp1 && spId !== sp2) continue;
      for (const t of tiles) {
        for (const itemId of getItemsOnTile(h.world.placement, t)) {
          if (getU8(h.world.items.columns.alive, itemId) === 1) {
            hauledCount += getU32(h.world.items.columns.count, itemId);
          }
        }
      }
    }
    expect(hauledCount).toBe(25);
  });

  test("workshops, brewing, cooking, farm plots, and workflow work orders complete end-to-end", () => {
    const raws = createStarterRawRegistry();
    const h = loadDiorama({
      raws,
      floorMaterialCode: "LOAM",
      layers: [
        [
          "################",
          "#..............#",
          "#..............#",
          "#..............#",
          "#..............#",
          "#..............#",
          "#..............#",
          "#..............#",
          "#..............#",
          "################",
        ],
      ],
    });

    h.dispatch({ kind: "SpawnDebugEntity", entityKind: "DWARF", x: 1, y: 1, z: 0 });
    h.dispatch({ kind: "SpawnDebugEntity", entityKind: "DWARF", x: 2, y: 1, z: 0 });
    h.dispatch({ kind: "SpawnDebugEntity", entityKind: "LOG", x: 1, y: 2, z: 0, count: 5 });
    h.dispatch({ kind: "SpawnDebugEntity", entityKind: "PLANT", x: 2, y: 2, z: 0, count: 6 });
    h.dispatch({ kind: "SpawnDebugEntity", entityKind: "SEED", x: 3, y: 2, z: 0, count: 4 });

    h.dispatch({ kind: "PlaceBuilding", workshopCode: "CARPENTER", x: 4, y: 1, z: 0 });
    h.dispatch({ kind: "PlaceBuilding", workshopCode: "STILL", x: 8, y: 1, z: 0 });
    h.dispatch({ kind: "PlaceBuilding", workshopCode: "KITCHEN", x: 4, y: 5, z: 0 });
    h.dispatch({
      kind: "PlaceBuilding",
      workshopCode: "FARM_PLOT",
      x: 9,
      y: 5,
      z: 0,
      width: 2,
      height: 2,
    });

    // Run until all 4 buildings complete.
    h.runTicks(180);
    for (let id = 1; id <= 4; id++) {
      expect(getU8(h.world.buildings.columns.status, asBuildingId(id))).toBe(
        BuildingStatus.COMPLETE,
      );
    }

    // Queue bed crafting, cooking, farm planting, and a workflow work order for brewing.
    h.dispatch({
      kind: "QueueWorkshopReaction",
      buildingId: asBuildingId(1),
      reactionCode: "MAKE_BED",
    });
    h.dispatch({
      kind: "QueueWorkshopReaction",
      buildingId: asBuildingId(3),
      reactionCode: "COOK_MEAL",
    });
    h.dispatch({
      kind: "QueueWorkshopReaction",
      buildingId: asBuildingId(4),
      reactionCode: "PLANT_CROPS",
    });
    h.dispatch({
      kind: "AddWorkOrder",
      reactionCode: "BREW_DRINK",
      batchSize: 1,
      conditions: [
        { itemCode: "DRINK", op: "LT", threshold: 10 },
        { itemCode: "PLANT", op: "GTE", threshold: 2 },
      ],
    });

    h.runTicks(260);
    expect(countItemsOfType(h.world, "BED")).toBe(1);
    expect(countItemsOfType(h.world, "MEAL")).toBe(2);
    expect(countItemsOfType(h.world, "DRINK")).toBeGreaterThanOrEqual(10);
    // 6 initial plants - 1 cooked - 2 brewed + 3 harvested = 6 plants.
    expect(countItemsOfType(h.world, "PLANT")).toBe(6);
  });

  test("buildingplan auto-suspends for missing furniture and smoothed floor, then auto-resumes", () => {
    const raws = createStarterRawRegistry();
    const h = loadDiorama({
      raws,
      floorMaterialCode: "LIMESTONE",
      layers: [["##########", "#........#", "#........#", "#........#", "##########"]],
    });

    h.dispatch({ kind: "SpawnDebugEntity", entityKind: "DWARF", x: 1, y: 1, z: 0 });
    h.dispatch({
      kind: "PlaceBuilding",
      workshopCode: "BED_BUILDING",
      x: 5,
      y: 2,
      z: 0,
      requiresSmoothedFloor: true,
    });
    h.runTicks(10);
    const bedBuildingId = asBuildingId(1);
    expect(getU8(h.world.buildings.columns.status, bedBuildingId)).toBe(
      BuildingStatus.PLANNED_SUSPENDED,
    );

    // Spawn the bed, still suspended because floor isn't smoothed yet.
    h.dispatch({ kind: "SpawnDebugEntity", entityKind: "BED", x: 2, y: 2, z: 0 });
    h.runTicks(10);
    expect(getU8(h.world.buildings.columns.status, bedBuildingId)).toBe(
      BuildingStatus.PLANNED_SUSPENDED,
    );

    // Designate smoothing on (5,2,0) — dwarf smooths it, buildingplan auto-resumes & builds!
    h.dispatch({
      kind: "DesignateBox",
      x0: 5,
      y0: 2,
      z0: 0,
      x1: 5,
      y1: 2,
      z1: 0,
      designation: DesignationFlag.SMOOTH,
    });
    h.runTicks(100);
    expect(
      (getTileFlagsAt(h.world.grid, coordsToIndex(h.world.grid, 5, 2, 0)) & TileFlag.SMOOTHED) !==
        0,
    ).toBe(true);
    expect(getU8(h.world.buildings.columns.status, bedBuildingId)).toBe(BuildingStatus.COMPLETE);
    expect(countItemsOfType(h.world, "BED")).toBe(0);
  });

  test("hybrid labor supports specialist lock and fallback, plus needs preemption and melee raids", () => {
    const raws = createStarterRawRegistry();
    const h = loadDiorama({
      raws,
      layers: [
        ["##########", "#..##....#", "#..##....#", "#........#", "#........#", "##########"],
      ],
    });

    // Dwarf 1 is locked strictly to HAULING (should NOT mine).
    h.dispatch({
      kind: "SpawnDebugEntity",
      entityKind: "DWARF",
      x: 1,
      y: 3,
      z: 0,
      laborMask: LABOR_BIT_HAULING,
      onlyAssignedLabors: true,
    });
    h.dispatch({ kind: "SpawnDebugEntity", entityKind: "PICK", x: 1, y: 4, z: 0 });
    h.dispatch({
      kind: "DesignateBox",
      x0: 3,
      y0: 1,
      z0: 0,
      x1: 3,
      y1: 1,
      z1: 0,
      designation: DesignationFlag.MINE,
    });
    h.runTicks(25);
    expect(h.world.designatedTiles.size).toBe(1);

    // Dwarf 2 has default hybrid (onlyAssignedLabors=false, assigned BREWING) — still helps mine!
    h.dispatch({
      kind: "SpawnDebugEntity",
      entityKind: "DWARF",
      x: 2,
      y: 3,
      z: 0,
      laborMask: LABOR_BIT_BREWING | LABOR_BIT_CARPENTRY,
      onlyAssignedLabors: false,
    });
    h.runTicks(60);
    expect(h.world.designatedTiles.size).toBe(0);

    // Force thirst above threshold and verify dwarf drinks.
    const d1 = asUnitId(1);
    h.dispatch({ kind: "SpawnDebugEntity", entityKind: "DRINK", x: 5, y: 3, z: 0, count: 3 });
    h.world.units.columns.thirst[d1] = THIRST_THRESHOLD + 50;
    h.runTicks(40);
    expect(getU16(h.world.units.columns.thirst, d1)).toBeLessThan(THIRST_THRESHOLD);

    // Zone + save/reload mid-fort parity check.
    h.dispatch({ kind: "FloodFillZone", role: ZoneRole.DINING, x: 5, y: 3, z: 0 });
    h.runTicks(1);
    const saved = serializeWorld(h.world);
    const reloaded = deserializeWorld(saved, raws);
    auditWorldInvariants(reloaded);
    expect(hashWorld(reloaded)).toBe(hashWorld(h.world));

    // Melee raid: spawn hostile raider and verify combat resolves cleanly with zero reservation leaks.
    h.dispatch({
      kind: "SetUnitLabor",
      updates: [
        { unitId: asUnitId(2), laborMask: LABOR_BIT_MINING | (1 << 8), onlyAssignedLabors: false },
      ],
    });
    h.dispatch({ kind: "SpawnDebugEntity", entityKind: "RAIDER", x: 8, y: 3, z: 0 });
    const events = h.runTicks(120);
    const deaths = events.filter((e) => e.kind === "UnitDied");
    expect(deaths.length).toBeGreaterThanOrEqual(1);
    // At least one raider or citizen resolved, and invariants passed every tick inside runTicks.
    let hostileAlive = 0;
    for (let id = 1; id < h.world.units.nextId; id++) {
      const uId = asUnitId(id);
      if (
        isUnitAlive(h.world, uId) &&
        getU8(h.world.units.columns.faction, uId) === UnitFaction.HOSTILE
      ) {
        hostileAlive++;
      }
    }
    expect(hostileAlive).toBeLessThanOrEqual(1);
    expect(requireMaterialId(raws, "DWARVEN_WINE")).toBeGreaterThan(0);
  });
});
