import { describe, expect, test } from "bun:test";
import { compileDeclarativeBlueprint } from "@adit/plugins-std";
import { createReadonlyWorldView, validateCommand } from "@adit/protocol";
import {
  asItemId,
  asRegionId,
  createStarterRawRegistry,
  LABOR_BIT_MASONRY,
  LABOR_BIT_MINING,
  NO_BUILDING,
  NO_JOB,
  NO_REGION,
  requireItemTypeId,
  requireMaterialId,
} from "@adit/raws";
import {
  AquiferKind,
  applyTileGeometryAndUpdateRegions,
  auditWorldInvariants,
  computeReferenceRegionsBfs,
  coordsToIndex,
  DesignationFlag,
  deserializeWorld,
  getBuildingAtTile,
  getFreeItemsInRegion,
  getItemLocationKind,
  getItemsOnTile,
  getReservingJob,
  getTileFlags,
  getTileMaterial,
  getTileRegion,
  getTileShape,
  getU8,
  getU32,
  hasAnyItemReservation,
  hashWorld,
  isItemAlive,
  isResourceReserved,
  isTilePrioritySeal,
  isUnitAlive,
  JobKind,
  JobStep,
  LiquidKind,
  LocationKind,
  loadDiorama,
  ResourceKind,
  StratumLayer,
  serializeWorld,
  setTileAquifer,
  setTileFlagsAt,
  setTileRevealed,
  setTileStratumLayer,
  spawnOrMergeItemOnTile,
  spawnUnit,
  stepWorld,
  TileFlag,
  TileShape,
  type WorldState,
} from "@adit/sim-core";

function assertRegionsMatchOracle(world: WorldState): void {
  const ref = computeReferenceRegionsBfs(world.grid);
  const actualClasses = new Map<number, number>();
  const refClasses = new Map<number, number>();
  for (let idx = 0; idx < world.grid.tileCount; idx++) {
    const a = world.regions.regionIdByTile[idx] ?? 0;
    const b = ref[idx] ?? 0;
    if (a === NO_REGION || b === NO_REGION) {
      expect(a).toBe(b);
      continue;
    }
    const mappedA = actualClasses.get(a);
    if (mappedA === undefined) {
      actualClasses.set(a, b);
    } else {
      expect(mappedA).toBe(b);
    }
    const mappedB = refClasses.get(b);
    if (mappedB === undefined) {
      refClasses.set(b, a);
    } else {
      expect(mappedB).toBe(a);
    }
  }
}

describe("Phase 7 Slice 7.1: Terrain constructions & PRIORITY_SEAL", () => {
  test("constructs WALL from adjacent walkable tile consuming BLOCK > BOULDER > LOG and matches BFS oracle", () => {
    const raws = createStarterRawRegistry();
    const h = loadDiorama({
      raws,
      seed: 101,
      layers: [["#######", "#.....#", "#.....#", "#.....#", "#######"]],
    });

    const blockTypeId = requireItemTypeId(raws, "BLOCK");
    const boulderTypeId = requireItemTypeId(raws, "BOULDER");
    const logTypeId = requireItemTypeId(raws, "LOG");
    const graniteMat = requireMaterialId(raws, "GRANITE");
    const oakMat = requireMaterialId(raws, "OAK_WOOD");

    // Spawn mason and all three material types; BLOCK must be preferred over BOULDER and LOG even if farther.
    h.dispatch({ kind: "SpawnDebugEntity", entityKind: "DWARF", x: 1, y: 2, z: 0 });
    h.dispatch({
      kind: "SpawnDebugEntity",
      entityKind: "LOG",
      x: 2,
      y: 2,
      z: 0,
      materialCode: "OAK_WOOD",
      count: 1,
    });
    h.dispatch({
      kind: "SpawnDebugEntity",
      entityKind: "BOULDER",
      x: 2,
      y: 1,
      z: 0,
      materialCode: "GRANITE",
      count: 1,
    });
    h.dispatch({
      kind: "SpawnDebugEntity",
      entityKind: "BLOCK",
      x: 5,
      y: 2,
      z: 0,
      materialCode: "LIMESTONE",
      count: 1,
    });
    h.runTicks(1);

    const targetX = 3;
    const targetY = 2;
    const targetIdx = coordsToIndex(h.world.grid, targetX, targetY, 0);
    const masonId = 1 as Parameters<typeof isUnitAlive>[1];

    h.dispatch({
      kind: "DesignateConstruct",
      x: targetX,
      y: targetY,
      z: 0,
      constructKind: "WALL",
    });

    let completed = false;
    let sawReservationPairing = false;
    let sawWorkStep = false;
    for (let t = 0; t < 80; t++) {
      const evs = h.runTicks(1);
      const masonTile = getU32(h.world.units.columns.tileIndex, masonId);

      // Verify workTile and WORK-step position are always adjacent walkable tiles, never targetIdx.
      const activeJob = getU32(h.world.units.columns.activeJobId, masonId);
      if (
        activeJob !== NO_JOB &&
        getU8(h.world.jobs.columns.kind, activeJob) === JobKind.CONSTRUCT_TERRAIN
      ) {
        expect(getU32(h.world.jobs.columns.workTile, activeJob)).not.toBe(targetIdx);
        const step = getU8(h.world.jobs.columns.step, activeJob);
        if (step === JobStep.WORK) {
          expect(masonTile).not.toBe(targetIdx);
          sawWorkStep = true;
        }
        const resItem = getU32(h.world.jobs.columns.itemId, activeJob);
        if (
          resItem !== 0 &&
          isItemAlive(h.world, resItem as Parameters<typeof isItemAlive>[1]) &&
          getItemLocationKind(
            h.world.placement,
            resItem as Parameters<typeof getItemLocationKind>[1],
          ) === LocationKind.ON_TILE
        ) {
          expect(hasAnyItemReservation(h.world.reservations, asItemId(resItem))).toBe(true);
          const reg = getTileRegion(
            h.world.regions,
            getU32(h.world.units.columns.tileIndex, masonId) as typeof targetIdx,
          );
          const freeBlocks = getFreeItemsInRegion(h.world.placement, blockTypeId, reg);
          expect(freeBlocks.includes(resItem as Parameters<typeof freeBlocks.includes>[0])).toBe(
            false,
          );
          sawReservationPairing = true;
        }
      }

      if (evs.some((e) => e.kind === "TerrainConstructed" && e.tileIndex === targetIdx)) {
        expect(masonTile).not.toBe(targetIdx);
        completed = true;
        break;
      }
    }

    expect(sawWorkStep).toBe(true);
    expect(sawReservationPairing).toBe(true);
    expect(completed).toBe(true);
    expect(getTileShape(h.world.grid, targetX, targetY, 0)).toBe(TileShape.SOLID_WALL);
    expect(getTileFlags(h.world.grid, targetX, targetY, 0) & TileFlag.NATURAL).toBe(0);
    expect(getTileFlags(h.world.grid, targetX, targetY, 0) & TileFlag.BLOCKS_SIGHT).toBe(
      TileFlag.BLOCKS_SIGHT,
    );
    expect(getTileMaterial(h.world.grid, targetX, targetY, 0)).toBe(
      requireMaterialId(raws, "LIMESTONE"),
    );
    expect(h.world.constructions.has(targetIdx)).toBe(false);
    assertRegionsMatchOracle(h.world);

    // Next build should fall back to BOULDER over LOG.
    const t2Idx = coordsToIndex(h.world.grid, 3, 1, 0);
    h.dispatch({ kind: "DesignateConstruct", x: 3, y: 1, z: 0, constructKind: "WALL" });
    for (let t = 0; t < 80; t++) {
      h.runTicks(1);
      if (getTileShape(h.world.grid, 3, 1, 0) === TileShape.SOLID_WALL) break;
    }
    expect(getTileShape(h.world.grid, 3, 1, 0)).toBe(TileShape.SOLID_WALL);
    expect(getTileMaterial(h.world.grid, 3, 1, 0)).toBe(graniteMat);
    expect(h.world.constructions.has(t2Idx)).toBe(false);
    // Verify boulder consumed and log still alive.
    let aliveBoulders = 0;
    let aliveLogs = 0;
    for (let id = 1; id < h.world.items.nextId; id++) {
      if (getU8(h.world.items.columns.alive, id) === 0) continue;
      const tId = h.world.items.columns.itemTypeId[id];
      if (tId === boulderTypeId) aliveBoulders++;
      if (tId === logTypeId) aliveLogs++;
    }
    expect(aliveBoulders).toBe(0);
    expect(aliveLogs).toBe(1);
    assertRegionsMatchOracle(h.world);

    // Third build should consume the remaining LOG.
    h.dispatch({ kind: "DesignateConstruct", x: 3, y: 3, z: 0, constructKind: "WALL" });
    for (let t = 0; t < 80; t++) {
      h.runTicks(1);
      if (getTileShape(h.world.grid, 3, 3, 0) === TileShape.SOLID_WALL) break;
    }
    expect(getTileShape(h.world.grid, 3, 3, 0)).toBe(TileShape.SOLID_WALL);
    expect(getTileMaterial(h.world.grid, 3, 3, 0)).toBe(oakMat);
    // East and west halves of the room are now completely split into distinct WalkableRegions!
    const westReg = getTileRegion(h.world.regions, coordsToIndex(h.world.grid, 1, 2, 0));
    const eastReg = getTileRegion(h.world.regions, coordsToIndex(h.world.grid, 5, 2, 0));
    expect(westReg).not.toBe(NO_REGION);
    expect(eastReg).not.toBe(NO_REGION);
    expect(westReg).not.toBe(eastReg);
    assertRegionsMatchOracle(h.world);
  });

  test("constructs FLOOR over OPEN_SPACE from adjacent walkable tile across multi-Z diorama", () => {
    const raws = createStarterRawRegistry();
    const h = loadDiorama({
      raws,
      seed: 202,
      layers: [
        // z = 0: lower solid floor room
        ["#####", "#...#", "#...#", "#...#", "#####"],
        // z = 1: upper deck with an open-space gap at (2, 2)
        ["#####", "#...#", "#._.#", "#...#", "#####"],
      ],
    });

    h.dispatch({ kind: "SpawnDebugEntity", entityKind: "DWARF", x: 1, y: 2, z: 1 });
    h.dispatch({
      kind: "SpawnDebugEntity",
      entityKind: "BLOCK",
      x: 1,
      y: 1,
      z: 1,
      materialCode: "GRANITE",
      count: 2,
    });
    h.runTicks(1);

    const gapIdx = coordsToIndex(h.world.grid, 2, 2, 1);
    expect(getTileShape(h.world.grid, 2, 2, 1)).toBe(TileShape.OPEN_SPACE);
    expect(getTileRegion(h.world.regions, gapIdx)).toBe(NO_REGION);

    h.dispatch({ kind: "DesignateConstruct", x: 2, y: 2, z: 1, constructKind: "FLOOR" });
    for (let t = 0; t < 80; t++) {
      h.runTicks(1);
      if (getTileShape(h.world.grid, 2, 2, 1) === TileShape.FLOOR) break;
    }

    expect(getTileShape(h.world.grid, 2, 2, 1)).toBe(TileShape.FLOOR);
    expect(getTileFlags(h.world.grid, 2, 2, 1) & TileFlag.NATURAL).toBe(0);
    const adjReg = getTileRegion(h.world.regions, coordsToIndex(h.world.grid, 1, 2, 1));
    expect(getTileRegion(h.world.regions, gapIdx)).toBe(adjReg);
    // Floor below at z=0 remains intact and separate from z=1.
    expect(getTileShape(h.world.grid, 2, 2, 0)).toBe(TileShape.FLOOR);
    expect(getTileRegion(h.world.regions, coordsToIndex(h.world.grid, 2, 2, 0))).not.toBe(adjReg);
    assertRegionsMatchOracle(h.world);
  });

  test("constructs STAIR_UP, STAIR_DOWN, and STAIR_UP_DOWN connecting Z levels and merges regions", () => {
    const raws = createStarterRawRegistry();
    const h = loadDiorama({
      raws,
      seed: 303,
      layers: [
        // z = 0
        ["#####", "#...#", "#...#", "#...#", "#####"],
        // z = 1: starts with open space shaft on (3, 1), floor on (1, 1) and (2, 1)
        ["#####", "#.._#", "#.._#", "#...#", "#####"],
      ],
    });

    // Give mason access via starter blocks on both levels, or test all 3 stair types sequentially.
    h.dispatch({ kind: "SpawnDebugEntity", entityKind: "DWARF", x: 1, y: 1, z: 0 });
    h.dispatch({
      kind: "SpawnDebugEntity",
      entityKind: "BLOCK",
      x: 1,
      y: 2,
      z: 0,
      materialCode: "GRANITE",
      count: 5,
    });
    h.dispatch({ kind: "SpawnDebugEntity", entityKind: "DWARF", x: 1, y: 1, z: 1 });
    h.dispatch({
      kind: "SpawnDebugEntity",
      entityKind: "BLOCK",
      x: 1,
      y: 2,
      z: 1,
      materialCode: "GRANITE",
      count: 5,
    });
    h.runTicks(1);

    const z0RegBefore = getTileRegion(h.world.regions, coordsToIndex(h.world.grid, 1, 1, 0));
    const z1RegBefore = getTileRegion(h.world.regions, coordsToIndex(h.world.grid, 1, 1, 1));
    expect(z0RegBefore).not.toBe(z1RegBefore);

    // Pair STAIR_UP at (2,1,0) and STAIR_DOWN at (2,1,1) to connect z=0 and z=1.
    h.dispatch({ kind: "DesignateConstruct", x: 2, y: 1, z: 0, constructKind: "STAIR_UP" });
    h.dispatch({ kind: "DesignateConstruct", x: 2, y: 1, z: 1, constructKind: "STAIR_DOWN" });
    h.dispatch({ kind: "DesignateConstruct", x: 3, y: 2, z: 1, constructKind: "STAIR_UP_DOWN" });

    for (let t = 0; t < 120; t++) {
      h.runTicks(1);
      if (
        getTileShape(h.world.grid, 2, 1, 0) === TileShape.STAIR_UP &&
        getTileShape(h.world.grid, 2, 1, 1) === TileShape.STAIR_DOWN &&
        getTileShape(h.world.grid, 3, 2, 1) === TileShape.STAIR_UP_DOWN
      ) {
        break;
      }
    }

    expect(getTileShape(h.world.grid, 2, 1, 0)).toBe(TileShape.STAIR_UP);
    expect(getTileShape(h.world.grid, 2, 1, 1)).toBe(TileShape.STAIR_DOWN);
    expect(getTileShape(h.world.grid, 3, 2, 1)).toBe(TileShape.STAIR_UP_DOWN);
    expect(getTileFlags(h.world.grid, 2, 1, 0) & TileFlag.NATURAL).toBe(0);
    expect(getTileFlags(h.world.grid, 2, 1, 1) & TileFlag.NATURAL).toBe(0);
    expect(getTileFlags(h.world.grid, 3, 2, 1) & TileFlag.NATURAL).toBe(0);

    // Regions on z=0 and z=1 must now be merged!
    expect(getTileRegion(h.world.regions, coordsToIndex(h.world.grid, 1, 1, 0))).toBe(
      getTileRegion(h.world.regions, coordsToIndex(h.world.grid, 1, 1, 1)),
    );
    assertRegionsMatchOracle(h.world);
  });

  test("DesignateConstructBox skips incompatible tiles and CancelConstruct releases pending & active jobs cleanly", () => {
    const raws = createStarterRawRegistry();
    const h = loadDiorama({
      raws,
      seed: 404,
      layers: [["######", "#....#", "#.._.#", "#....#", "######"]],
    });

    const blockTypeId = requireItemTypeId(raws, "BLOCK");
    h.dispatch({ kind: "SpawnDebugEntity", entityKind: "DWARF", x: 1, y: 1, z: 0 });
    h.dispatch({
      kind: "SpawnDebugEntity",
      entityKind: "BLOCK",
      x: 4,
      y: 1,
      z: 0,
      materialCode: "GRANITE",
      count: 3,
    });
    h.runTicks(1);

    // Box spans existing SOLID_WALL at x=0, FLOORs, and OPEN_SPACE at (3,2).
    // FLOOR must skip SOLID_WALL and existing FLOORs, designating ONLY (3,2).
    h.dispatch({
      kind: "DesignateConstructBox",
      x0: 0,
      y0: 0,
      z0: 0,
      x1: 5,
      y1: 4,
      z1: 0,
      constructKind: "FLOOR",
      prioritySeal: true,
    });
    // WALL box covering (0,0)-(1,1) must skip SOLID_WALL tiles and designate only (1,1).
    h.dispatch({
      kind: "DesignateConstructBox",
      x0: 0,
      y0: 0,
      z0: 0,
      x1: 1,
      y1: 1,
      z1: 0,
      constructKind: "WALL",
    });
    // Flush queued commands via 1 tick and inspect immediately.
    const events1 = h.runTicks(1);
    const openIdx = coordsToIndex(h.world.grid, 3, 2, 0);
    const wallPlanIdx = coordsToIndex(h.world.grid, 1, 1, 0);
    expect(h.world.constructions.has(openIdx)).toBe(true);
    expect(isTilePrioritySeal(h.world.grid, 3, 2, 0)).toBe(true);
    expect(h.world.constructions.has(wallPlanIdx)).toBe(true);
    expect(h.world.constructions.has(coordsToIndex(h.world.grid, 0, 0, 0))).toBe(false);
    expect(h.world.constructions.has(coordsToIndex(h.world.grid, 2, 1, 0))).toBe(false);
    expect(events1.length).toBeGreaterThanOrEqual(0);

    // At tick 1 the mason should have picked up the PRIORITY_SEAL job targeting (3,2) and reserved 1 BLOCK.
    const activeJob = getReservingJob(h.world.reservations, ResourceKind.TILE, openIdx);
    expect(activeJob).not.toBe(NO_JOB);
    expect(getU8(h.world.jobs.columns.kind, activeJob)).toBe(JobKind.CONSTRUCT_TERRAIN);
    const reservedItem = getU32(h.world.jobs.columns.itemId, activeJob);
    expect(reservedItem).not.toBe(0);
    expect(hasAnyItemReservation(h.world.reservations, asItemId(reservedItem))).toBe(true);

    // Cancel BOTH the in-progress PRIORITY_SEAL job and the pending WALL plan.
    h.dispatch({ kind: "CancelConstruct", x: 3, y: 2, z: 0 });
    h.dispatch({ kind: "CancelConstruct", x: 1, y: 1, z: 0 });
    const cancelEvents = h.runTicks(1);
    expect(cancelEvents.some((e) => e.kind === "JobCancelled" && e.jobId === activeJob)).toBe(true);
    expect(h.world.constructions.has(openIdx)).toBe(false);
    expect(h.world.constructions.has(wallPlanIdx)).toBe(false);
    expect(isTilePrioritySeal(h.world.grid, 3, 2, 0)).toBe(false);
    expect(hasAnyItemReservation(h.world.reservations, asItemId(reservedItem))).toBe(false);
    expect(isResourceReserved(h.world.reservations, ResourceKind.TILE, openIdx)).toBe(false);

    // Reserved item must be back in freeItemsByTypeAndRegion!
    const reg = getTileRegion(h.world.regions, coordsToIndex(h.world.grid, 4, 1, 0));
    const freeAfterCancel = getFreeItemsInRegion(h.world.placement, blockTypeId, reg);
    expect(
      freeAfterCancel.includes(reservedItem as Parameters<typeof freeAfterCancel.includes>[0]),
    ).toBe(true);
    // And nothing constructed.
    expect(getTileShape(h.world.grid, 3, 2, 0)).toBe(TileShape.OPEN_SPACE);
    expect(getTileShape(h.world.grid, 1, 1, 0)).toBe(TileShape.FLOOR);
    assertRegionsMatchOracle(h.world);
  });

  test("PRIORITY_SEAL construction preempts both normal MINE and normal DesignateConstruct jobs", () => {
    const raws = createStarterRawRegistry();
    const h = loadDiorama({
      raws,
      seed: 505,
      layers: [["########", "#......#", "#......#", "#......#", "########"]],
    });

    const laborMask = LABOR_BIT_MINING | LABOR_BIT_MASONRY;
    h.dispatch({ kind: "SpawnDebugEntity", entityKind: "DWARF", x: 1, y: 2, z: 0, laborMask });
    h.dispatch({
      kind: "SpawnDebugEntity",
      entityKind: "PICK",
      x: 1,
      y: 2,
      z: 0,
      materialCode: "IRON",
      count: 1,
    });
    h.dispatch({
      kind: "SpawnDebugEntity",
      entityKind: "BLOCK",
      x: 1,
      y: 2,
      z: 0,
      materialCode: "GRANITE",
      count: 2,
    });
    h.runTicks(1);

    // Queue normal MINE right next to dwarf, normal WALL next to dwarf, and PRIORITY_SEAL WALL farther away.
    const mineTile = coordsToIndex(h.world.grid, 0, 2, 0);
    const normalWallTile = coordsToIndex(h.world.grid, 2, 2, 0);
    const sealWallTile = coordsToIndex(h.world.grid, 5, 2, 0);

    h.dispatch({
      kind: "DesignateBox",
      x0: 0,
      y0: 2,
      z0: 0,
      x1: 0,
      y1: 2,
      z1: 0,
      designation: DesignationFlag.MINE,
    });
    h.dispatch({
      kind: "DesignateConstruct",
      x: 2,
      y: 2,
      z: 0,
      constructKind: "WALL",
      prioritySeal: false,
    });
    h.dispatch({
      kind: "DesignateConstruct",
      x: 5,
      y: 2,
      z: 0,
      constructKind: "WALL",
      prioritySeal: true,
    });

    const completionOrder: string[] = [];
    for (let t = 0; t < 180; t++) {
      const evs = h.runTicks(1);
      for (const e of evs) {
        if (e.kind === "TerrainConstructed" && e.tileIndex === sealWallTile) {
          completionOrder.push("PRIORITY_SEAL");
        } else if (e.kind === "TerrainConstructed" && e.tileIndex === normalWallTile) {
          completionOrder.push("NORMAL_WALL");
        } else if (e.kind === "TileMined" && e.tileIndex === mineTile) {
          completionOrder.push("MINE");
        }
      }
      if (completionOrder.length === 3) break;
    }

    expect(completionOrder[0]).toBe("PRIORITY_SEAL");
    expect(completionOrder).toHaveLength(3);
    expect(completionOrder).toContain("NORMAL_WALL");
    expect(completionOrder).toContain("MINE");
    expect(isTilePrioritySeal(h.world.grid, 5, 2, 0)).toBe(false);
    assertRegionsMatchOracle(h.world);
  });

  test("safely displaces alive unit and loose item on WALL target tile, and kills completely trapped unit", () => {
    const raws = createStarterRawRegistry();
    // Case A: bystander unit + loose boulder on target tile -> displaced to adjacent walkable tile.
    const h = loadDiorama({
      raws,
      seed: 606,
      layers: [["#####", "#...#", "#...#", "#####"]],
    });
    h.dispatch({ kind: "SpawnDebugEntity", entityKind: "DWARF", x: 1, y: 1, z: 0 });
    h.dispatch({
      kind: "SpawnDebugEntity",
      entityKind: "BLOCK",
      x: 1,
      y: 1,
      z: 0,
      materialCode: "GRANITE",
      count: 1,
    });
    // Bystander sits right on target (2,1,0) and has a loose plant item there.
    h.dispatch({ kind: "SpawnDebugEntity", entityKind: "SHEEP", x: 2, y: 1, z: 0 });
    h.dispatch({
      kind: "SpawnDebugEntity",
      entityKind: "PLANT",
      x: 2,
      y: 1,
      z: 0,
      materialCode: "PLUMP_HELMET",
      count: 2,
    });
    h.runTicks(1);

    const targetIdx = coordsToIndex(h.world.grid, 2, 1, 0);
    const sheepId = 2 as Parameters<typeof isUnitAlive>[1];
    h.dispatch({ kind: "DesignateConstruct", x: 2, y: 1, z: 0, constructKind: "WALL" });
    for (let t = 0; t < 80; t++) {
      h.runTicks(1);
      if (getTileShape(h.world.grid, 2, 1, 0) === TileShape.SOLID_WALL) break;
    }

    expect(getTileShape(h.world.grid, 2, 1, 0)).toBe(TileShape.SOLID_WALL);
    expect(isUnitAlive(h.world, sheepId)).toBe(true);
    expect(getU32(h.world.units.columns.tileIndex, sheepId)).not.toBe(targetIdx);
    expect(getItemsOnTile(h.world.placement, targetIdx).length).toBe(0);
    // Loose plant item must still exist somewhere adjacent.
    let plantCount = 0;
    const plantType = requireItemTypeId(raws, "PLANT");
    for (let id = 1; id < h.world.items.nextId; id++) {
      if (
        getU8(h.world.items.columns.alive, id) === 1 &&
        h.world.items.columns.itemTypeId[id] === plantType
      ) {
        plantCount += getU32(h.world.items.columns.count, id);
      }
    }
    expect(plantCount).toBe(2);
    assertRegionsMatchOracle(h.world);

    // Case B: trapped unit in a 1x1 walled pit at z=0, mason stands on STAIR_DOWN at z=1 above it.
    const hTrap = loadDiorama({
      raws,
      seed: 607,
      layers: [
        ["###", "#.#", "###"],
        ["###", "#>.", "###"],
      ],
    });
    hTrap.dispatch({ kind: "SpawnDebugEntity", entityKind: "DWARF", x: 2, y: 1, z: 1 });
    hTrap.dispatch({
      kind: "SpawnDebugEntity",
      entityKind: "BLOCK",
      x: 2,
      y: 1,
      z: 1,
      materialCode: "GRANITE",
      count: 1,
    });
    hTrap.dispatch({ kind: "SpawnDebugEntity", entityKind: "SHEEP", x: 1, y: 1, z: 0 });
    hTrap.dispatch({
      kind: "SpawnDebugEntity",
      entityKind: "PLANT",
      x: 1,
      y: 1,
      z: 0,
      materialCode: "PLUMP_HELMET",
      count: 1,
    });
    hTrap.runTicks(1);

    const trappedSheep = 2 as Parameters<typeof isUnitAlive>[1];
    hTrap.dispatch({ kind: "DesignateConstruct", x: 1, y: 1, z: 0, constructKind: "WALL" });
    for (let t = 0; t < 80; t++) {
      hTrap.runTicks(1);
      if (getTileShape(hTrap.world.grid, 1, 1, 0) === TileShape.SOLID_WALL) break;
    }
    expect(getTileShape(hTrap.world.grid, 1, 1, 0)).toBe(TileShape.SOLID_WALL);
    expect(isUnitAlive(hTrap.world, trappedSheep)).toBe(false);
    expect(
      getItemsOnTile(hTrap.world.placement, coordsToIndex(hTrap.world.grid, 1, 1, 0)).length,
    ).toBe(0);
    assertRegionsMatchOracle(hTrap.world);
  });

  test("preserves V6 save/reload hash parity mid-construction and protocol validation + ReadonlyWorldView lookup", () => {
    const raws = createStarterRawRegistry();
    const h = loadDiorama({
      raws,
      seed: 707,
      layers: [["#######", "#.....#", "#.._..#", "#.....#", "#######"]],
    });

    // Protocol validation checks.
    expect(
      validateCommand({
        kind: "DesignateConstruct",
        x: 3,
        y: 2,
        z: 0,
        constructKind: "FLOOR",
        prioritySeal: true,
      }),
    ).toEqual({
      kind: "DesignateConstruct",
      x: 3,
      y: 2,
      z: 0,
      constructKind: "FLOOR",
      prioritySeal: true,
    });
    expect(
      validateCommand({
        kind: "DesignateConstructBox",
        x0: 1,
        y0: 1,
        z0: 0,
        x1: 3,
        y1: 2,
        z1: 0,
        constructKind: "STAIR_UP_DOWN",
      }),
    ).toEqual({
      kind: "DesignateConstructBox",
      x0: 1,
      y0: 1,
      z0: 0,
      x1: 3,
      y1: 2,
      z1: 0,
      constructKind: "STAIR_UP_DOWN",
    });
    expect(validateCommand({ kind: "CancelConstruct", x: 3, y: 2, z: 0 })).toEqual({
      kind: "CancelConstruct",
      x: 3,
      y: 2,
      z: 0,
    });
    expect(() =>
      validateCommand({ kind: "DesignateConstruct", x: 1, y: 1, z: 0, constructKind: "BRIDGE" }),
    ).toThrow();
    expect(() =>
      validateCommand({
        kind: "DesignateConstruct",
        x: 1.5,
        y: 1,
        z: 0,
        constructKind: "WALL",
      }),
    ).toThrow();
    expect(() =>
      validateCommand({
        kind: "DesignateConstruct",
        x: 1,
        y: 1,
        z: 0,
        constructKind: "WALL",
        prioritySeal: "yes",
      }),
    ).toThrow();
    expect(() => validateCommand({ kind: "CancelConstruct", x: 1, y: "2", z: 0 })).toThrow();

    h.dispatch({ kind: "SpawnDebugEntity", entityKind: "DWARF", x: 1, y: 2, z: 0 });
    h.dispatch({
      kind: "SpawnDebugEntity",
      entityKind: "BLOCK",
      x: 5,
      y: 2,
      z: 0,
      materialCode: "GRANITE",
      count: 2,
    });
    h.dispatch({
      kind: "DesignateConstruct",
      x: 3,
      y: 2,
      z: 0,
      constructKind: "FLOOR",
      prioritySeal: true,
    });
    h.runTicks(2);

    const view = createReadonlyWorldView(h.world);
    expect(view.getConstructionPlan(3, 2, 0)).toEqual({ kind: "FLOOR", prioritySeal: true });
    expect(view.getConstructionPlan(1, 1, 0)).toBeUndefined();

    // Save mid-construction (while mason is actively moving toward the block or work tile).
    const activeJob = getReservingJob(
      h.world.reservations,
      ResourceKind.TILE,
      coordsToIndex(h.world.grid, 3, 2, 0),
    );
    expect(activeJob).not.toBe(NO_JOB);
    expect(getU8(h.world.jobs.columns.step, activeJob)).not.toBe(JobStep.NONE);

    const saved = serializeWorld(h.world);
    const hashBefore = hashWorld(h.world);
    const restored = deserializeWorld(saved, raws);
    expect(hashWorld(restored)).toBe(hashBefore);
    auditWorldInvariants(restored);

    // Run both uninterrupted and restored worlds forward to completion and compare hashes.
    for (let t = 0; t < 60; t++) {
      stepWorld(h.world, []);
      auditWorldInvariants(h.world);
      stepWorld(restored, []);
      auditWorldInvariants(restored);
    }

    expect(getTileShape(restored.grid, 3, 2, 0)).toBe(TileShape.FLOOR);
    expect(hashWorld(restored)).toBe(hashWorld(h.world));
    assertRegionsMatchOracle(restored);
    // Keep unused imports clean (asRegionId verified in typecheck).
    expect(asRegionId(0)).toBe(NO_REGION);
  });

  test("CONSTRUCT_TERRAIN rejects overwriting live DOOR_BUILDING, CARPENTER, FLOODGATE, LEVER, and DRAWBRIDGE and invariant rejects walled buildings", () => {
    const raws = createStarterRawRegistry();
    const cases: { code: string; kind: "WALL" | "FLOOR"; openSpace?: boolean }[] = [
      { code: "DOOR_BUILDING", kind: "WALL" },
      { code: "CARPENTER", kind: "WALL" },
      { code: "FLOODGATE", kind: "WALL" },
      { code: "LEVER", kind: "WALL" },
      { code: "DRAWBRIDGE", kind: "WALL" },
      { code: "DRAWBRIDGE", kind: "FLOOR", openSpace: true },
    ];

    for (let i = 0; i < cases.length; i++) {
      const c = cases[i];
      if (c === undefined) continue;
      const h = loadDiorama({
        raws,
        seed: 7180 + i,
        layers: [
          c.openSpace
            ? [
                "#########",
                "#..._...#",
                "#.......#",
                "#.......#",
                "#.......#",
                "#.......#",
                "#########",
              ]
            : [
                "#########",
                "#.......#",
                "#.......#",
                "#.......#",
                "#.......#",
                "#.......#",
                "#########",
              ],
        ],
      });
      const g = h.world.grid;
      const bx = 4;
      const by = 1;
      const bTile = coordsToIndex(g, bx, by, 0);
      const worker = spawnUnit(h.world, h.world.dwarfCreatureTypeId, 1, 2, 0, LABOR_BIT_MASONRY);
      h.world.units.columns.laborMask[worker] = 0xffffffff;
      h.world.units.columns.onlyAssignedLabors[worker] = 0;
      const blockType = requireItemTypeId(raws, "BLOCK");
      const mechType = requireItemTypeId(raws, "MECHANISM");
      const logType = requireItemTypeId(raws, "LOG");
      const doorType = requireItemTypeId(raws, "DOOR");
      const granite = requireMaterialId(raws, "GRANITE");
      const oak = requireMaterialId(raws, "OAK_WOOD");
      spawnOrMergeItemOnTile(h.world, blockType, granite, 4, 2, 2, 0);
      spawnOrMergeItemOnTile(h.world, logType, oak, 4, 2, 3, 0);
      spawnOrMergeItemOnTile(h.world, mechType, granite, 1, 1, 3, 0);
      spawnOrMergeItemOnTile(h.world, doorType, oak, 1, 2, 4, 0);

      stepWorld(h.world, [{ kind: "PlaceBuilding", workshopCode: c.code, x: bx, y: by, z: 0 }]);
      const bId = getBuildingAtTile(h.world.buildings, bTile);
      expect(bId).not.toBe(NO_BUILDING);

      for (let t = 0; t < 160; t++) {
        stepWorld(h.world, []);
        if (getU8(h.world.buildings.columns.status, bId) === 4) break;
      }
      expect(getU8(h.world.buildings.columns.status, bId)).toBe(4); // BuildingStatus.COMPLETE

      // Attempting to construct WALL/FLOOR over the live building must be rejected cleanly.
      stepWorld(h.world, [
        {
          kind: "DesignateConstruct",
          x: bx,
          y: by,
          z: 0,
          constructKind: c.kind,
          prioritySeal: true,
        },
      ]);
      for (let t = 0; t < 40; t++) {
        stepWorld(h.world, []);
        auditWorldInvariants(h.world);
      }
      expect(h.world.constructions.has(bTile)).toBe(false);
      expect(getTileShape(g, bx, by, 0)).not.toBe(TileShape.SOLID_WALL);
      if (c.openSpace) {
        expect(getTileShape(g, bx, by, 0)).toBe(TileShape.OPEN_SPACE);
      }
      expect(getBuildingAtTile(h.world.buildings, bTile)).toBe(bId);
    }

    // Verify auditWorldInvariants explicitly rejects a live building forced into a SOLID_WALL.
    const hInv = loadDiorama({
      raws,
      seed: 7189,
      layers: [["#####", "#...#", "#...#", "#...#", "#####"]],
    });
    const oak = requireMaterialId(raws, "OAK_WOOD");
    spawnOrMergeItemOnTile(hInv.world, requireItemTypeId(raws, "DOOR"), oak, 1, 1, 1, 0);
    stepWorld(hInv.world, [
      { kind: "PlaceBuilding", workshopCode: "DOOR_BUILDING", x: 2, y: 2, z: 0 },
    ]);
    const invTile = coordsToIndex(hInv.world.grid, 2, 2, 0);
    expect(getBuildingAtTile(hInv.world.buildings, invTile)).not.toBe(NO_BUILDING);
    applyTileGeometryAndUpdateRegions(hInv.world, [
      {
        x: 2,
        y: 2,
        z: 0,
        shape: TileShape.SOLID_WALL,
        materialId: requireMaterialId(raws, "GRANITE"),
        naturalFlag: false,
      },
    ]);
    expect(() => auditWorldInvariants(hInv.world)).toThrow(/SOLID_WALL/i);
  });

  test("CONSTRUCT_TERRAIN WALL removes any fluidEndpoints entry on the walled tile", () => {
    const raws = createStarterRawRegistry();
    const h = loadDiorama({
      raws,
      seed: 7190,
      layers: [["#####", "#...#", "#...#", "#...#", "#####"]],
    });
    const g = h.world.grid;
    const tIdx = coordsToIndex(g, 3, 2, 0);
    h.world.fluidEndpoints.set(tIdx, { kind: LiquidKind.WATER, mode: "SOURCE" });
    spawnUnit(h.world, h.world.dwarfCreatureTypeId, 1, 2, 0, LABOR_BIT_MASONRY, {
      onlyAssignedLabors: true,
    });
    spawnOrMergeItemOnTile(
      h.world,
      requireItemTypeId(raws, "BLOCK"),
      requireMaterialId(raws, "GRANITE"),
      2,
      1,
      1,
      0,
    );

    stepWorld(h.world, [
      { kind: "DesignateConstruct", x: 3, y: 2, z: 0, constructKind: "WALL", prioritySeal: true },
    ]);
    for (let t = 0; t < 60; t++) {
      stepWorld(h.world, []);
      auditWorldInvariants(h.world);
      if (getTileShape(g, 3, 2, 0) === TileShape.SOLID_WALL) break;
    }
    expect(getTileShape(g, 3, 2, 0)).toBe(TileShape.SOLID_WALL);
    expect(h.world.fluidEndpoints.has(tIdx)).toBe(false);
  });

  test("compileDeclarativeBlueprint does not tag prioritySeal next to a SMOOTHED dormant LIGHT aquifer wall", () => {
    const raws = createStarterRawRegistry();
    const h = loadDiorama({
      raws,
      seed: 7195,
      layers: [["#####", "#...#", "#...#", "#...#", "#####"]],
    });
    const g = h.world.grid;
    const aqIdx = coordsToIndex(g, 1, 2, 0);
    setTileAquifer(g, 1, 2, 0, AquiferKind.LIGHT);
    setTileRevealed(g, 1, 2, 0, true);
    setTileStratumLayer(g, 1, 2, 0, StratumLayer.AQUIFER);
    setTileFlagsAt(g, aqIdx, getTileFlags(g, 1, 2, 0) | TileFlag.NATURAL | TileFlag.SMOOTHED);

    const view = createReadonlyWorldView(h.world);
    const cmds = compileDeclarativeBlueprint(
      {
        name: "smoothed-light-test",
        cells: [{ kind: "WANT_WALL", x: 2, y: 2, z: 0 }],
      },
      view,
    );
    expect(cmds).toEqual([{ kind: "DesignateConstruct", x: 2, y: 2, z: 0, constructKind: "WALL" }]);
  });
});
