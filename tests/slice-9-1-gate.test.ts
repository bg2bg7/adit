import { describe, expect, test } from "bun:test";
import { validateCommand } from "@adit/protocol";
import {
  asBuildingId,
  asItemId,
  asStockpileId,
  asUnitId,
  createStarterRawRegistry,
  LABOR_BIT_CONSTRUCTION,
  LABOR_BIT_HAULING,
  LABOR_BIT_MASONRY,
  LABOR_BIT_MECHANICS,
  NO_ITEM,
  requireCreatureTypeId,
  requireItemTypeId,
  requireMaterialId,
  requireWorkshopTypeId,
} from "@adit/raws";
import {
  applyTileGeometryAndUpdateRegions,
  auditWorldInvariants,
  BuildingStatus,
  coordsToIndex,
  createWorld,
  deserializeWorld,
  getAvailableItemCount,
  getI32,
  getItemReservedCount,
  getItemsOnTile,
  getStockpileDesiredCount,
  getTileShape,
  getU8,
  getU16,
  getU32,
  hashWorld,
  isItemFullyReserved,
  JobKind,
  JobStatus,
  loadDiorama,
  SIM_SCHEMA_VERSION,
  serializeWorld,
  spawnOrMergeItemOnTile,
  spawnUnit,
  stepWorld,
  TileShape,
  WINCH_HOIST_CRATE_CAPACITY,
  WINCH_HOIST_RAISE_TICKS,
  type WorldState,
} from "@adit/sim-core";

function countItemsOfTypeAt(
  world: WorldState,
  x: number,
  y: number,
  z: number,
  itemCode: string,
): number {
  const typeId = requireItemTypeId(world.raws, itemCode);
  const idx = coordsToIndex(world.grid, x, y, z);
  let total = 0;
  for (const id of getItemsOnTile(world.placement, idx)) {
    if (getU8(world.items.columns.alive, id) === 0) continue;
    if (getU16(world.items.columns.itemTypeId, id) !== typeId) continue;
    total += getU32(world.items.columns.count, id);
  }
  return total;
}

function buildFortificationWorld(seed: number, useBulkLogistics: boolean): WorldState {
  const raws = createStarterRawRegistry();
  const width = 76;
  const height = 13;
  const depth = 6;
  const world = createWorld({
    width,
    height,
    depth,
    seed,
    raws,
    fillShape: TileShape.SOLID_WALL,
    fillMaterialCode: "GRANITE",
  });

  const granite = requireMaterialId(raws, "GRANITE");
  const oak = requireMaterialId(raws, "OAK_WOOD");
  const dwarfType = requireCreatureTypeId(raws, "DWARF");
  const blockType = requireItemTypeId(raws, "BLOCK");
  const handcartType = requireItemTypeId(raws, "HANDCART");

  // Carve quarry floor on z=1 and fortification deck on z=4, plus stairs at (8, 5, z=1..4).
  const changes: {
    x: number;
    y: number;
    z: number;
    shape: TileShape;
    materialId: typeof granite;
    naturalFlag: boolean;
  }[] = [];

  for (let y = 1; y <= 11; y++) {
    for (let x = 2; x <= 73; x++) {
      changes.push({ x, y, z: 4, shape: TileShape.FLOOR, materialId: granite, naturalFlag: true });
    }
  }
  for (let y = 4; y <= 7; y++) {
    for (let x = 2; x <= 14; x++) {
      changes.push({ x, y, z: 1, shape: TileShape.FLOOR, materialId: granite, naturalFlag: true });
    }
  }
  // Stairs connecting z=1..4 at (8, 5)
  changes.push({
    x: 8,
    y: 5,
    z: 1,
    shape: TileShape.STAIR_UP,
    materialId: granite,
    naturalFlag: true,
  });
  changes.push({
    x: 8,
    y: 5,
    z: 2,
    shape: TileShape.STAIR_UP_DOWN,
    materialId: granite,
    naturalFlag: true,
  });
  changes.push({
    x: 8,
    y: 5,
    z: 3,
    shape: TileShape.STAIR_UP_DOWN,
    materialId: granite,
    naturalFlag: true,
  });
  changes.push({
    x: 8,
    y: 5,
    z: 4,
    shape: TileShape.STAIR_DOWN,
    materialId: granite,
    naturalFlag: true,
  });

  if (useBulkLogistics) {
    // Open vertical hoist shaft at (10, 5, z=2..3) with floor at z=1 and z=4.
    changes.push({
      x: 10,
      y: 5,
      z: 2,
      shape: TileShape.OPEN_SPACE,
      materialId: granite,
      naturalFlag: true,
    });
    changes.push({
      x: 10,
      y: 5,
      z: 3,
      shape: TileShape.OPEN_SPACE,
      materialId: granite,
      naturalFlag: true,
    });
  }

  // Apply terrain edits via sim-core helper
  applyTileGeometryAndUpdateRegions(world, changes);

  // Spawn 150 granite blocks at quarry (x=3..5, y=5, z=1)
  spawnOrMergeItemOnTile(world, blockType, granite, 50, 3, 5, 1);
  spawnOrMergeItemOnTile(world, blockType, granite, 50, 4, 5, 1);
  spawnOrMergeItemOnTile(world, blockType, granite, 50, 5, 5, 1);

  // Spawn 4 skilled masons on z=4 near the fortification site, and 2 haulers (1 at z=1, 1 at z=4).
  const masonMask = LABOR_BIT_MASONRY | LABOR_BIT_CONSTRUCTION;
  const haulerMask = LABOR_BIT_HAULING | LABOR_BIT_MECHANICS;

  for (let i = 0; i < 4; i++) {
    const m = spawnUnit(world, dwarfType, 59, 2 + i * 2, 4);
    world.units.columns.onlyAssignedLabors[m] = 1;
    world.units.columns.laborMask[m] = masonMask;
    world.units.columns.skillMasonry[m] = 10;
  }

  const h1 = spawnUnit(world, dwarfType, 6, 5, 1);
  const h2 = spawnUnit(world, dwarfType, 11, 5, 4);
  const h3 = spawnUnit(world, dwarfType, 12, 5, 4);
  world.units.columns.onlyAssignedLabors[h1] = 1;
  world.units.columns.onlyAssignedLabors[h2] = 1;
  world.units.columns.onlyAssignedLabors[h3] = 1;
  world.units.columns.laborMask[h1] = haulerMask;
  world.units.columns.laborMask[h2] = haulerMask;
  world.units.columns.laborMask[h3] = haulerMask;

  if (useBulkLogistics) {
    // Spawn 2 Handcarts on z=4 near the hoist unload tile so haulers batch-deliver 25 blocks at once.
    spawnOrMergeItemOnTile(world, handcartType, oak, 1, 11, 4, 4);
    spawnOrMergeItemOnTile(world, handcartType, oak, 1, 12, 4, 4);

    // Place and immediately complete a WINCH_HOIST at (10, 5, z=1) lifting to (10, 5, z=4).
    stepWorld(world, [{ kind: "PlaceBuilding", workshopCode: "WINCH_HOIST", x: 10, y: 5, z: 1 }]);
    const hoistId = asBuildingId(world.buildings.nextId - 1);
    world.buildings.columns.status[hoistId] = BuildingStatus.COMPLETE;
    world.buildings.columns.buildTicksRemaining[hoistId] = 0;

    // Stamp all 100 WANT_WALL tiles (10x10) in a single box (> 10 tiles -> auto-generates Staging Tile).
    stepWorld(world, [
      {
        kind: "DesignateConstructBox",
        x0: 60,
        y0: 1,
        z0: 4,
        x1: 69,
        y1: 10,
        z1: 4,
        constructKind: "WALL",
      },
    ]);
  } else {
    // Baseline: stamp the exact same 100 WANT_WALL tiles in 10 small boxes of 10 tiles each
    // (<= 10 tiles -> no auto Staging Tile, no cart, no Winch Hoist).
    const cmds = [];
    for (let by = 1; by <= 10; by++) {
      cmds.push({
        kind: "DesignateConstructBox" as const,
        x0: 60,
        y0: by,
        z0: 4,
        x1: 69,
        y1: by,
        z1: 4,
        constructKind: "WALL" as const,
      });
    }
    stepWorld(world, cmds);
  }

  return world;
}

function countConstructedWalls(world: WorldState): number {
  let built = 0;
  for (let y = 1; y <= 10; y++) {
    for (let x = 60; x <= 69; x++) {
      if (getTileShape(world.grid, x, y, 4) === TileShape.SOLID_WALL) {
        built++;
      }
    }
  }
  return built;
}

describe("Phase 9 Slice 9.1 — Bulk Material Logistics Exit Gate", () => {
  test("1. Hard Exit Gate: 100-tile WANT_WALL fortification builds >= 3x faster with Staging Tiles + Carts + Winch Hoists, zero deadlocks, deterministic V8 parity", () => {
    const bulkWorld = buildFortificationWorld(9101, true);
    expect(bulkWorld.stagingTiles.size).toBe(1);

    let bulkTicks = 0;
    let midSaveBytes: Uint8Array | null = null;
    let midSaveHash = "";
    const maxBulkTicks = 6000;

    for (let t = 0; t < maxBulkTicks; t++) {
      stepWorld(bulkWorld, []);
      bulkTicks++;
      if (t % 200 === 0) {
        auditWorldInvariants(bulkWorld);
      }
      if (t === 150) {
        midSaveHash = hashWorld(bulkWorld);
        midSaveBytes = serializeWorld(bulkWorld);
      }
      if (countConstructedWalls(bulkWorld) === 100) {
        break;
      }
    }

    expect(countConstructedWalls(bulkWorld)).toBe(100);
    auditWorldInvariants(bulkWorld);

    // Staging tile cleans up automatically upon blueprint completion.
    expect(bulkWorld.stagingTiles.size).toBe(0);

    // Verify V10 mid-run save/reload parity and determinism.
    expect(SIM_SCHEMA_VERSION).toBe(11);
    expect(midSaveBytes).not.toBeNull();
    if (midSaveBytes !== null) {
      const reloaded = deserializeWorld(midSaveBytes, createStarterRawRegistry());
      expect(hashWorld(reloaded)).toBe(midSaveHash);
      auditWorldInvariants(reloaded);
      for (let t = 151; t < bulkTicks; t++) {
        stepWorld(reloaded, []);
      }
      expect(hashWorld(reloaded)).toBe(hashWorld(bulkWorld));
    }

    // Drain any in-flight haul trips and confirm zero leaked reservations.
    for (
      let t = 0;
      t < 400 &&
      (bulkWorld.reservations.jobByResource.size > 0 ||
        bulkWorld.reservations.partialItemJobs.size > 0);
      t++
    ) {
      stepWorld(bulkWorld, []);
    }
    expect(bulkWorld.reservations.jobByResource.size).toBe(0);
    expect(bulkWorld.reservations.partialItemJobs.size).toBe(0);
    auditWorldInvariants(bulkWorld);

    // Run A (Baseline): measure ticks to build the exact same 100 walls without staging/carts/hoist.
    const baseWorld = buildFortificationWorld(9101, false);
    expect(baseWorld.stagingTiles.size).toBe(0);
    let baseTicks = 0;
    const targetMinBaseTicks = bulkTicks * 3 + 50;
    for (let t = 0; t < targetMinBaseTicks; t++) {
      stepWorld(baseWorld, []);
      baseTicks++;
      if (t % 500 === 0) {
        auditWorldInvariants(baseWorld);
      }
      if (countConstructedWalls(baseWorld) === 100) {
        break;
      }
    }

    // Either baseline took >= 3x as long or still hasn't finished after 3x bulkTicks.
    const baseFinished = countConstructedWalls(baseWorld) === 100;
    if (baseFinished) {
      expect(baseTicks / bulkTicks).toBeGreaterThanOrEqual(3.0);
    } else {
      expect(baseTicks).toBeGreaterThanOrEqual(bulkTicks * 3);
    }
    auditWorldInvariants(baseWorld);
  });

  test("2. Non-blocking partial reservations allow 4 masons to draw concurrently from a single 50-block stack", () => {
    const raws = createStarterRawRegistry();
    const { world } = loadDiorama({
      seed: 9102,
      raws,
      layers: [["############", "#..........#", "#..........#", "#..........#", "############"]],
    });
    const granite = requireMaterialId(raws, "GRANITE");
    const blockType = requireItemTypeId(raws, "BLOCK");
    const dwarfType = requireCreatureTypeId(raws, "DWARF");

    const stackId = spawnOrMergeItemOnTile(world, blockType, granite, 50, 2, 2, 0);
    for (let i = 0; i < 4; i++) {
      const u = spawnUnit(world, dwarfType, 4 + i, 2, 0);
      world.units.columns.laborMask[u] = LABOR_BIT_MASONRY;
    }

    stepWorld(world, [
      { kind: "DesignateConstruct", x: 9, y: 1, z: 0, constructKind: "WALL" },
      { kind: "DesignateConstruct", x: 9, y: 2, z: 0, constructKind: "WALL" },
      { kind: "DesignateConstruct", x: 9, y: 3, z: 0, constructKind: "WALL" },
      { kind: "DesignateConstruct", x: 8, y: 1, z: 0, constructKind: "WALL" },
    ]);

    // After 1 tick, all 4 masons have active CONSTRUCT_TERRAIN jobs with partial reservations on stackId.
    expect(getItemReservedCount(world.reservations, stackId)).toBe(4);
    expect(getAvailableItemCount(world.reservations, stackId, 50)).toBe(46);
    expect(isItemFullyReserved(world.reservations, stackId, 50)).toBe(false);
    auditWorldInvariants(world);

    let cancelled = 0;
    for (let t = 0; t < 120; t++) {
      const evs = stepWorld(world, []);
      for (const e of evs) {
        if (e.kind === "JobCancelled") cancelled++;
      }
      auditWorldInvariants(world);
    }

    expect(cancelled).toBe(0);
    expect(getTileShape(world.grid, 9, 1, 0)).toBe(TileShape.SOLID_WALL);
    expect(getTileShape(world.grid, 9, 2, 0)).toBe(TileShape.SOLID_WALL);
    expect(getTileShape(world.grid, 9, 3, 0)).toBe(TileShape.SOLID_WALL);
    expect(getTileShape(world.grid, 8, 1, 0)).toBe(TileShape.SOLID_WALL);
    expect(countItemsOfTypeAt(world, 2, 2, 0, "BLOCK")).toBe(46);
  });

  test("3. General-purpose Handcart & Wheelbarrow batch haul >15 tiles and skip cart on short hauls <=15 tiles", () => {
    const raws = createStarterRawRegistry();
    const { world } = loadDiorama({
      seed: 9103,
      raws,
      layers: [
        [
          "##################################",
          "#................................#",
          "#................................#",
          "##################################",
        ],
      ],
    });
    const granite = requireMaterialId(raws, "GRANITE");
    const oak = requireMaterialId(raws, "OAK_WOOD");
    const blockType = requireItemTypeId(raws, "BLOCK");
    const handcartType = requireItemTypeId(raws, "HANDCART");
    const dwarfType = requireCreatureTypeId(raws, "DWARF");

    spawnOrMergeItemOnTile(world, blockType, granite, 30, 2, 1, 0);
    const cartId = spawnOrMergeItemOnTile(world, handcartType, oak, 1, 4, 1, 0);
    const hauler = spawnUnit(world, dwarfType, 3, 1, 0);
    world.units.columns.laborMask[hauler] = LABOR_BIT_HAULING;

    // Destination stockpile at x=28 (distance 26 > 15 -> reserves Handcart for 25-block batch!)
    stepWorld(world, [
      { kind: "CreateStockpile", x0: 28, y0: 1, z0: 0, x1: 28, y1: 1, z1: 0, presetCode: "BLOCKS" },
    ]);

    const activeJobId = getU32(world.units.columns.activeJobId, hauler);
    expect(activeJobId).toBeGreaterThan(0);
    expect(getU8(world.jobs.columns.kind, activeJobId)).toBe(JobKind.HAUL);
    expect(asItemId(getU32(world.jobs.columns.toolItemId, activeJobId))).toBe(cartId);
    expect(getU32(world.jobs.columns.itemCount, activeJobId)).toBe(25);
    auditWorldInvariants(world);

    // Run until the single cart trip completes.
    for (let t = 0; t < 160; t++) {
      stepWorld(world, []);
      if (getU8(world.jobs.columns.status, activeJobId) === JobStatus.COMPLETED) break;
    }
    expect(getU8(world.jobs.columns.status, activeJobId)).toBe(JobStatus.COMPLETED);
    expect(countItemsOfTypeAt(world, 28, 1, 0, "BLOCK")).toBe(25);
    // Cart is released cleanly and not reserved.
    expect(world.reservations.jobByResource.size).toBe(0);
    auditWorldInvariants(world);

    // Short haul (distance 6 <= 15) should NOT reserve a cart.
    const shortWorld = loadDiorama({
      seed: 9104,
      raws,
      layers: [["################", "#..............#", "################"]],
    }).world;
    spawnOrMergeItemOnTile(shortWorld, blockType, granite, 20, 2, 1, 0);
    spawnOrMergeItemOnTile(shortWorld, handcartType, oak, 1, 3, 1, 0);
    const shortHauler = spawnUnit(shortWorld, dwarfType, 3, 1, 0);
    shortWorld.units.columns.laborMask[shortHauler] = LABOR_BIT_HAULING;
    stepWorld(shortWorld, [
      { kind: "CreateStockpile", x0: 8, y0: 1, z0: 0, x1: 8, y1: 1, z1: 0, presetCode: "BLOCKS" },
    ]);
    const shortJobId = getU32(shortWorld.units.columns.activeJobId, shortHauler);
    expect(shortJobId).toBeGreaterThan(0);
    expect(asItemId(getU32(shortWorld.jobs.columns.toolItemId, shortJobId))).toBe(NO_ITEM);
    expect(getU32(shortWorld.jobs.columns.itemCount, shortJobId)).toBe(6);
    auditWorldInvariants(shortWorld);
  });

  test("4. SetStockpileDesiredCount validates bounds and pulls local-first up to target threshold", () => {
    // Protocol validation checks
    expect(
      validateCommand({ kind: "SetStockpileDesiredCount", stockpileId: 1, desiredCount: 0 }),
    ).toEqual({
      kind: "SetStockpileDesiredCount",
      stockpileId: asStockpileId(1),
      desiredCount: 0,
    });
    expect(
      validateCommand({ kind: "SetStockpileDesiredCount", stockpileId: 1, desiredCount: 100_000 }),
    ).toEqual({
      kind: "SetStockpileDesiredCount",
      stockpileId: asStockpileId(1),
      desiredCount: 100_000,
    });
    expect(() =>
      validateCommand({ kind: "SetStockpileDesiredCount", stockpileId: 1, desiredCount: -5 }),
    ).toThrow();
    expect(() =>
      validateCommand({ kind: "SetStockpileDesiredCount", stockpileId: 1, desiredCount: 1.5 }),
    ).toThrow();
    expect(() =>
      validateCommand({
        kind: "SetStockpileDesiredCount",
        stockpileId: 1,
        desiredCount: 1_000_000_000,
      }),
    ).toThrow();

    const raws = createStarterRawRegistry();
    const { world } = loadDiorama({
      seed: 9105,
      raws,
      layers: [
        [
          "##################################",
          "#................................#",
          "##################################",
        ],
      ],
    });
    const granite = requireMaterialId(raws, "GRANITE");
    const blockType = requireItemTypeId(raws, "BLOCK");
    const dwarfType = requireCreatureTypeId(raws, "DWARF");

    // Far pile at x=2 (dist 20 from target x=22), Near pile at x=17 (dist 5 from target x=22)
    spawnOrMergeItemOnTile(world, blockType, granite, 20, 2, 1, 0);
    spawnOrMergeItemOnTile(world, blockType, granite, 20, 17, 1, 0);
    const hauler = spawnUnit(world, dwarfType, 18, 1, 0);
    world.units.columns.laborMask[hauler] = LABOR_BIT_HAULING;

    stepWorld(world, [
      { kind: "CreateStockpile", x0: 22, y0: 1, z0: 0, x1: 22, y1: 1, z1: 0, presetCode: "BLOCKS" },
      { kind: "SetStockpileDesiredCount", stockpileId: asStockpileId(1), desiredCount: 12 },
    ]);
    expect(getStockpileDesiredCount(world.stockpiles, asStockpileId(1))).toBe(12);

    for (let t = 0; t < 160; t++) {
      stepWorld(world, []);
      auditWorldInvariants(world);
    }

    // Target stockpile reached desiredCount=12 by pulling from the NEAR pile (x=17), leaving far pile (x=2) untouched!
    expect(countItemsOfTypeAt(world, 22, 1, 0, "BLOCK")).toBe(12);
    expect(countItemsOfTypeAt(world, 17, 1, 0, "BLOCK")).toBe(8);
    expect(countItemsOfTypeAt(world, 2, 1, 0, "BLOCK")).toBe(20);
  });

  test("5. Vertical Logistics: Gravity Chute (unobstructed transfer + blocked-shaft rejection) and Winch Hoist (30-tick lift + V8 save parity)", () => {
    const raws = createStarterRawRegistry();
    const { world } = loadDiorama({
      seed: 9106,
      raws,
      layers: [
        // z=0: floor with CHUTE_HOPPER at (4,2) and blocked hopper at (7,2)
        ["##########", "#........#", "#........#", "#........#", "##########"],
        // z=1: open shaft at (4,2), SOLID_WALL blocking (7,2)
        ["##########", "####_#####", "####_#####", "##########", "##########"],
        // z=2: open shaft at (4,2) and (7,2)
        ["##########", "####_##_##", "####_##_##", "##########", "##########"],
        // z=3: floor with open chute inlets at (4,2) and (7,2)
        ["##########", "#........#", "#..._.._.#", "#........#", "##########"],
      ],
    });
    const granite = requireMaterialId(raws, "GRANITE");
    const blockType = requireItemTypeId(raws, "BLOCK");
    const dwarfType = requireCreatureTypeId(raws, "DWARF");

    // Standing dwarf right on the receiving hopper at (4,2,0) must suffer zero injury.
    const bystander = spawnUnit(world, dwarfType, 4, 2, 0);

    stepWorld(world, [
      { kind: "PlaceBuilding", workshopCode: "CHUTE_HOPPER", x: 4, y: 2, z: 0 },
      { kind: "PlaceBuilding", workshopCode: "CHUTE_INLET", x: 4, y: 2, z: 3 },
      { kind: "PlaceBuilding", workshopCode: "CHUTE_HOPPER", x: 7, y: 2, z: 0 },
      { kind: "PlaceBuilding", workshopCode: "CHUTE_INLET", x: 7, y: 2, z: 3 },
    ]);
    // Mark inlets complete
    for (let rawB = 1; rawB < world.buildings.nextId; rawB++) {
      const bId = asBuildingId(rawB);
      world.buildings.columns.status[bId] = BuildingStatus.COMPLETE;
      world.buildings.columns.buildTicksRemaining[bId] = 0;
    }

    // Place blocks at (3,2,3) next to unobstructed inlet, and (6,2,3) next to blocked inlet.
    spawnOrMergeItemOnTile(world, blockType, granite, 10, 3, 2, 3);
    const hauler = spawnUnit(world, dwarfType, 2, 2, 3);
    world.units.columns.laborMask[hauler] = LABOR_BIT_HAULING;

    for (let t = 0; t < 40; t++) {
      stepWorld(world, []);
      auditWorldInvariants(world);
    }

    // Unobstructed chute delivered blocks to hopper at z=0 with zero injury to bystander.
    expect(countItemsOfTypeAt(world, 4, 2, 0, "BLOCK")).toBe(10);
    expect(getU8(world.units.columns.alive, bystander)).toBe(1);
    expect(getU8(world.units.columns.woundFlags, bystander)).toBe(0);

    // Blocked chute at (7,2): put blocks at (7,2,3) or adjacent -> must NOT transfer to (7,2,0).
    spawnOrMergeItemOnTile(world, blockType, granite, 5, 6, 2, 3);
    for (let t = 0; t < 30; t++) {
      stepWorld(world, []);
      auditWorldInvariants(world);
    }
    expect(countItemsOfTypeAt(world, 7, 2, 0, "BLOCK")).toBe(0);

    // Winch Hoist test: raise 20 blocks from z=0 to z=3 in 30 ticks with mid-lift V8 save/reload parity.
    const hoistWorld = loadDiorama({
      seed: 9107,
      raws,
      layers: [
        ["######", "#....#", "#....#", "######"],
        ["######", "###_##", "######", "######"],
        ["######", "###_##", "######", "######"],
        ["######", "#....#", "#....#", "######"],
      ],
    }).world;
    stepWorld(hoistWorld, [
      { kind: "PlaceBuilding", workshopCode: "WINCH_HOIST", x: 3, y: 1, z: 0 },
    ]);
    const hoistId = asBuildingId(hoistWorld.buildings.nextId - 1);
    hoistWorld.buildings.columns.status[hoistId] = BuildingStatus.COMPLETE;
    hoistWorld.buildings.columns.buildTicksRemaining[hoistId] = 0;
    spawnOrMergeItemOnTile(hoistWorld, blockType, granite, 25, 3, 1, 0);

    // Tick 1 starts the 30-tick raise cycle.
    stepWorld(hoistWorld, []);
    expect(getI32(hoistWorld.buildings.columns.hoistTicksRemaining, hoistId)).toBe(
      WINCH_HOIST_RAISE_TICKS,
    );

    // Step 15 ticks, then test V8 serialize/deserialize parity mid-lift.
    for (let t = 0; t < 15; t++) {
      stepWorld(hoistWorld, []);
    }
    expect(getI32(hoistWorld.buildings.columns.hoistTicksRemaining, hoistId)).toBe(
      WINCH_HOIST_RAISE_TICKS - 15,
    );
    const midHash = hashWorld(hoistWorld);
    const saved = serializeWorld(hoistWorld);
    const reloaded = deserializeWorld(saved, raws);
    expect(hashWorld(reloaded)).toBe(midHash);

    // Finish remaining 15 ticks on both worlds.
    for (let t = 0; t < 15; t++) {
      stepWorld(hoistWorld, []);
      stepWorld(reloaded, []);
    }
    expect(hashWorld(reloaded)).toBe(hashWorld(hoistWorld));
    expect(countItemsOfTypeAt(hoistWorld, 3, 1, 3, "BLOCK")).toBe(WINCH_HOIST_CRATE_CAPACITY);
    expect(countItemsOfTypeAt(hoistWorld, 3, 1, 0, "BLOCK")).toBe(5);
    auditWorldInvariants(hoistWorld);

    // Unused helper sanity check
    expect(requireWorkshopTypeId(raws, "CHUTE_INLET")).toBeGreaterThan(0);
    expect(asUnitId(1)).toBeGreaterThan(0);
  });

  test("6. Regressions: (a) barrier crush cancels partial reservations cleanly; (b) DesiredCount stockpiles ignore dropped carts and clamp surplus with zero ping-pong livelock", () => {
    const raws = createStarterRawRegistry();
    const granite = requireMaterialId(raws, "GRANITE");
    const oak = requireMaterialId(raws, "OAK_WOOD");
    const blockType = requireItemTypeId(raws, "BLOCK");
    const handcartType = requireItemTypeId(raws, "HANDCART");
    const dwarfType = requireCreatureTypeId(raws, "DWARF");

    // (a) Barrier crush on a partially reserved stack over z=0 OPEN_SPACE (safeTile === null).
    const { world: crushWorld } = loadDiorama({
      seed: 9108,
      raws,
      layers: [["###########", "#...._....#", "#.........#", "###########"]],
    });
    // Spawn construction materials for DRAWBRIDGE (BLOCK) and LEVER (MECHANISM) and a mechanic/builder.
    const mechType = requireItemTypeId(raws, "MECHANISM");
    spawnOrMergeItemOnTile(crushWorld, blockType, granite, 2, 7, 1, 0);
    spawnOrMergeItemOnTile(crushWorld, mechType, granite, 2, 7, 2, 0);
    const mech = spawnUnit(crushWorld, dwarfType, 8, 1, 0);
    crushWorld.units.columns.onlyAssignedLabors[mech] = 1;
    crushWorld.units.columns.laborMask[mech] =
      LABOR_BIT_MECHANICS | LABOR_BIT_MASONRY | LABOR_BIT_CONSTRUCTION;

    // Place DRAWBRIDGE over z=0 OPEN_SPACE at (5,1,0) and LEVER at (8,1,0).
    stepWorld(crushWorld, [
      { kind: "PlaceBuilding", workshopCode: "DRAWBRIDGE", x: 5, y: 1, z: 0 },
      { kind: "PlaceBuilding", workshopCode: "LEVER", x: 8, y: 1, z: 0 },
    ]);
    const bridgeId = asBuildingId(1);
    const leverId = asBuildingId(2);
    for (let t = 0; t < 60; t++) {
      stepWorld(crushWorld, []);
      if (
        getU8(crushWorld.buildings.columns.status, bridgeId) === BuildingStatus.COMPLETE &&
        getU8(crushWorld.buildings.columns.status, leverId) === BuildingStatus.COMPLETE
      ) {
        break;
      }
    }
    expect(getU8(crushWorld.buildings.columns.status, bridgeId)).toBe(BuildingStatus.COMPLETE);
    expect(getU8(crushWorld.buildings.columns.status, leverId)).toBe(BuildingStatus.COMPLETE);
    // Lowered DRAWBRIDGE over OPEN_SPACE keeps shape OPEN_SPACE with BRIDGE_FLOOR walkable flag.
    expect(getTileShape(crushWorld.grid, 5, 1, 0)).toBe(TileShape.OPEN_SPACE);

    // Place a 20-block stack on the lowered drawbridge at (5,1,0).
    const stackId = spawnOrMergeItemOnTile(crushWorld, blockType, granite, 20, 5, 1, 0);

    // Two masons far to the left acquire partial reservations on stackId for wall constructions.
    const m1 = spawnUnit(crushWorld, dwarfType, 1, 1, 0);
    const m2 = spawnUnit(crushWorld, dwarfType, 1, 2, 0);
    crushWorld.units.columns.onlyAssignedLabors[m1] = 1;
    crushWorld.units.columns.onlyAssignedLabors[m2] = 1;
    crushWorld.units.columns.laborMask[m1] = LABOR_BIT_MASONRY;
    crushWorld.units.columns.laborMask[m2] = LABOR_BIT_MASONRY;

    // Restrict mechanic to MECHANICS so mech pulls the lever instead of taking a masonry job.
    crushWorld.units.columns.laborMask[mech] = LABOR_BIT_MECHANICS;

    stepWorld(crushWorld, [
      { kind: "LinkBuildings", triggerId: leverId, targetId: bridgeId },
      { kind: "DesignateConstruct", x: 2, y: 2, z: 0, constructKind: "WALL" },
      { kind: "DesignateConstruct", x: 3, y: 2, z: 0, constructKind: "WALL" },
      { kind: "PullLever", buildingId: leverId },
    ]);

    // Both masons must hold partial reservations on stackId before the bridge raises.
    expect(getItemReservedCount(crushWorld.reservations, stackId)).toBe(2);
    auditWorldInvariants(crushWorld);

    // Step until the lever pull finishes and raises the drawbridge, crushing the partially reserved stack.
    for (let t = 0; t < 25; t++) {
      stepWorld(crushWorld, []);
      auditWorldInvariants(crushWorld);
    }

    // Stack was crushed (dead), and all partial reservations were cleanly cancelled.
    expect(getU8(crushWorld.items.columns.alive, stackId)).toBe(0);
    expect(getItemReservedCount(crushWorld.reservations, stackId)).toBe(0);
    expect(crushWorld.reservations.partialItemJobs.size).toBe(0);
    auditWorldInvariants(crushWorld);

    // (b) Two BLOCKS stockpiles with desiredCount = 20 + a HANDCART:
    // Stockpile A starts with 21 blocks (1 surplus), Stockpile B starts with 0 blocks.
    // Must transfer ONLY the 1 surplus block (never drain A below 20) and never ping-pong livelock.
    const { world: spWorld } = loadDiorama({
      seed: 9109,
      raws,
      layers: [
        [
          "##################################",
          "#................................#",
          "#................................#",
          "##################################",
        ],
      ],
    });
    spawnOrMergeItemOnTile(spWorld, blockType, granite, 21, 3, 1, 0);
    spawnOrMergeItemOnTile(spWorld, handcartType, oak, 1, 4, 2, 0);
    const h1 = spawnUnit(spWorld, dwarfType, 4, 1, 0);
    const h2 = spawnUnit(spWorld, dwarfType, 5, 1, 0);
    const h3 = spawnUnit(spWorld, dwarfType, 6, 1, 0);
    for (const h of [h1, h2, h3]) {
      spWorld.units.columns.onlyAssignedLabors[h] = 1;
      spWorld.units.columns.laborMask[h] = LABOR_BIT_HAULING;
    }

    stepWorld(spWorld, [
      { kind: "CreateStockpile", x0: 3, y0: 1, z0: 0, x1: 3, y1: 1, z1: 0, presetCode: "BLOCKS" },
      { kind: "SetStockpileDesiredCount", stockpileId: asStockpileId(1), desiredCount: 20 },
      { kind: "CreateStockpile", x0: 25, y0: 1, z0: 0, x1: 25, y1: 1, z1: 0, presetCode: "BLOCKS" },
      { kind: "SetStockpileDesiredCount", stockpileId: asStockpileId(2), desiredCount: 20 },
    ]);

    let minSpA = 21;
    let completedHauls = 0;
    for (let t = 0; t < 300; t++) {
      const evs = stepWorld(spWorld, []);
      for (const e of evs) {
        if (e.kind === "JobCompleted") completedHauls++;
      }
      const curA = countItemsOfTypeAt(spWorld, 3, 1, 0, "BLOCK");
      if (curA < minSpA) minSpA = curA;
      auditWorldInvariants(spWorld);
    }

    // Stockpile A never drained below desiredCount=20; exactly 1 surplus block moved to Stockpile B;
    // dropped HANDCART on Stockpile B did not trigger ping-pong livelock.
    expect(minSpA).toBe(20);
    expect(countItemsOfTypeAt(spWorld, 3, 1, 0, "BLOCK")).toBe(20);
    expect(countItemsOfTypeAt(spWorld, 25, 1, 0, "BLOCK")).toBe(1);
    expect(completedHauls).toBe(1);
    expect(spWorld.reservations.jobByResource.size).toBe(0);
    expect(spWorld.reservations.partialItemJobs.size).toBe(0);
  });
});
