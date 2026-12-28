import { describe, expect, test } from "bun:test";
import {
  asItemId,
  createStarterRawRegistry,
  requireItemTypeId,
  requireMaterialId,
} from "@adit/raws";
import {
  coordsToIndex,
  DesignationFlag,
  findPath3D,
  getAllReservationEntriesSorted,
  getItemsOnTile,
  getTileRegion,
  getTileShape,
  getU16,
  getU32,
  getUnitEquippedItems,
  loadDiorama,
  TileShape,
} from "@adit/sim-core";

describe("multi-z ASCII mining dioramas", () => {
  const raws = createStarterRawRegistry();

  test("horizontal mining acquires pick, mines wall to floor, and stacks boulders fungibly", () => {
    const diorama = loadDiorama({
      raws,
      seed: 101,
      layers: [["######", "#....#", "#..###", "#....#", "######"]],
      commands: [
        { kind: "SpawnDebugEntity", entityKind: "DWARF", x: 1, y: 1, z: 0 },
        { kind: "SpawnDebugEntity", entityKind: "PICK", x: 2, y: 1, z: 0 },
        {
          kind: "DesignateBox",
          x0: 3,
          y0: 2,
          z0: 0,
          x1: 4,
          y1: 2,
          z1: 0,
          designation: DesignationFlag.MINE,
        },
      ],
    });

    const events = diorama.runTicks(80);
    const minedEvents = events.filter((e) => e.kind === "TileMined");
    expect(minedEvents.length).toBe(2);
    expect(getTileShape(diorama.world.grid, 3, 2, 0)).toBe(TileShape.FLOOR);
    expect(getTileShape(diorama.world.grid, 4, 2, 0)).toBe(TileShape.FLOOR);

    // Dwarf equipped the pick, reservations are clean.
    expect(getUnitEquippedItems(diorama.world.placement, 1 as never).length).toBe(1);
    expect(getAllReservationEntriesSorted(diorama.world.reservations)).toEqual([]);

    // Confirm fungible stack merging on the same tile via SpawnDebugEntity.
    const boulderType = requireItemTypeId(raws, "BOULDER");
    const granite = requireMaterialId(raws, "GRANITE");
    diorama.dispatch({
      kind: "SpawnDebugEntity",
      entityKind: "BOULDER",
      x: 3,
      y: 2,
      z: 0,
      materialCode: "GRANITE",
      count: 4,
    });
    diorama.runTicks(1);
    const items = getItemsOnTile(
      diorama.world.placement,
      coordsToIndex(diorama.world.grid, 3, 2, 0),
    );
    expect(items.length).toBe(1);
    const stackId = items[0] ?? asItemId(0);
    expect(getU16(diorama.world.items.columns.itemTypeId, stackId)).toBe(boulderType);
    expect(getU16(diorama.world.items.columns.materialId, stackId)).toBe(granite);
    expect(getU32(diorama.world.items.columns.count, stackId)).toBe(5);
  });

  test("multi-z stair carving connects upper and lower levels", () => {
    const diorama = loadDiorama({
      raws,
      seed: 202,
      layers: [
        ["#####", "#####", "#####", "#####", "#####"],
        ["#####", "#...#", "#...#", "#...#", "#####"],
      ],
      commands: [
        { kind: "SpawnDebugEntity", entityKind: "DWARF", x: 1, y: 1, z: 1 },
        { kind: "SpawnDebugEntity", entityKind: "PICK", x: 2, y: 1, z: 1 },
        {
          kind: "DesignateBox",
          x0: 2,
          y0: 2,
          z0: 1,
          x1: 2,
          y1: 2,
          z1: 1,
          designation: DesignationFlag.STAIR_DOWN,
        },
        {
          kind: "DesignateBox",
          x0: 2,
          y0: 2,
          z0: 0,
          x1: 2,
          y1: 2,
          z1: 0,
          designation: DesignationFlag.STAIR_UP,
        },
      ],
    });

    diorama.runTicks(90);
    expect(getTileShape(diorama.world.grid, 2, 2, 1)).toBe(TileShape.STAIR_DOWN);
    expect(getTileShape(diorama.world.grid, 2, 2, 0)).toBe(TileShape.STAIR_UP);

    const upper = coordsToIndex(diorama.world.grid, 1, 1, 1);
    const lower = coordsToIndex(diorama.world.grid, 2, 2, 0);
    expect(getTileRegion(diorama.world.regions, upper)).toBe(
      getTileRegion(diorama.world.regions, lower),
    );
    const path = findPath3D(diorama.world.grid, diorama.world.regions, upper, lower);
    expect(path).not.toBeNull();
  });

  test("ramp traversal links lower floor across z-level to upper ledge", () => {
    const diorama = loadDiorama({
      raws,
      seed: 305,
      layers: [
        ["######", "#./###", "######"],
        ["######", "#__.>#", "######"],
      ],
    });

    const s = coordsToIndex(diorama.world.grid, 1, 1, 0);
    const g = coordsToIndex(diorama.world.grid, 3, 1, 1);
    expect(getTileRegion(diorama.world.regions, s)).toBe(getTileRegion(diorama.world.regions, g));
    const path = findPath3D(diorama.world.grid, diorama.world.regions, s, g);
    expect(path).not.toBeNull();
    expect(path?.at(-1)).toBe(g);
    expect(diorama.hash().length).toBe(16);
  });

  test("channeling opens upper floor, carves ramp in solid rock below, and drops boulders", () => {
    const diorama = loadDiorama({
      raws,
      seed: 404,
      layers: [
        ["#####", "#####", "#####"],
        ["#####", "#...#", "#####"],
      ],
      commands: [
        { kind: "SpawnDebugEntity", entityKind: "DWARF", x: 1, y: 1, z: 1 },
        { kind: "SpawnDebugEntity", entityKind: "PICK", x: 1, y: 1, z: 1 },
        {
          kind: "SpawnDebugEntity",
          entityKind: "BOULDER",
          x: 2,
          y: 1,
          z: 1,
          materialCode: "LIMESTONE",
          count: 2,
        },
        {
          kind: "DesignateBox",
          x0: 2,
          y0: 1,
          z0: 1,
          x1: 2,
          y1: 1,
          z1: 1,
          designation: DesignationFlag.CHANNEL,
        },
      ],
    });

    diorama.runTicks(40);
    expect(getTileShape(diorama.world.grid, 2, 1, 1)).toBe(TileShape.OPEN_SPACE);
    expect(getTileShape(diorama.world.grid, 2, 1, 0)).toBe(TileShape.RAMP_UP);

    // Pre-existing limestone boulders dropped to z=0.
    const upperItems = getItemsOnTile(
      diorama.world.placement,
      coordsToIndex(diorama.world.grid, 2, 1, 1),
    );
    const lowerItems = getItemsOnTile(
      diorama.world.placement,
      coordsToIndex(diorama.world.grid, 2, 1, 0),
    );
    expect(upperItems.length).toBe(0);
    expect(lowerItems.length).toBeGreaterThanOrEqual(1);
    expect(getAllReservationEntriesSorted(diorama.world.reservations)).toEqual([]);
  });

  test("channeling into open space / hollow room below preserves lower floor and drops items", () => {
    const diorama = loadDiorama({
      raws,
      seed: 405,
      layers: [
        ["#####", "#...#", "#####"],
        ["#####", "#...#", "#####"],
      ],
      commands: [
        { kind: "SpawnDebugEntity", entityKind: "DWARF", x: 1, y: 1, z: 1 },
        { kind: "SpawnDebugEntity", entityKind: "PICK", x: 1, y: 1, z: 1 },
        {
          kind: "SpawnDebugEntity",
          entityKind: "BOULDER",
          x: 2,
          y: 1,
          z: 1,
          materialCode: "SANDSTONE",
          count: 3,
        },
        {
          kind: "DesignateBox",
          x0: 2,
          y0: 1,
          z0: 1,
          x1: 2,
          y1: 1,
          z1: 1,
          designation: DesignationFlag.CHANNEL,
        },
      ],
    });

    diorama.runTicks(40);
    expect(getTileShape(diorama.world.grid, 2, 1, 1)).toBe(TileShape.OPEN_SPACE);
    expect(getTileShape(diorama.world.grid, 2, 1, 0)).toBe(TileShape.FLOOR);
    const upperItems = getItemsOnTile(
      diorama.world.placement,
      coordsToIndex(diorama.world.grid, 2, 1, 1),
    );
    const lowerItems = getItemsOnTile(
      diorama.world.placement,
      coordsToIndex(diorama.world.grid, 2, 1, 0),
    );
    expect(upperItems.length).toBe(0);
    expect(lowerItems.length).toBeGreaterThanOrEqual(1);
    expect(getAllReservationEntriesSorted(diorama.world.reservations)).toEqual([]);
  });

  test("O(1) unreachable-pick skip, pick contention, and mid-job cancellation with zero leaks", () => {
    const diorama = loadDiorama({
      raws,
      seed: 505,
      layers: [["########", "#..##..#", "#..##..#", "#..#####", "########"]],
      commands: [
        // Two dwarves share region A, only ONE pick in region A; second pick isolated in region B.
        { kind: "SpawnDebugEntity", entityKind: "DWARF", x: 1, y: 1, z: 0 },
        { kind: "SpawnDebugEntity", entityKind: "DWARF", x: 2, y: 1, z: 0 },
        { kind: "SpawnDebugEntity", entityKind: "PICK", x: 1, y: 3, z: 0 },
        { kind: "SpawnDebugEntity", entityKind: "PICK", x: 6, y: 1, z: 0 },
        {
          kind: "DesignateBox",
          x0: 3,
          y0: 1,
          z0: 0,
          x1: 3,
          y1: 2,
          z1: 0,
          designation: DesignationFlag.MINE,
        },
      ],
    });

    // Advance 1 tick: dwarf 1 reserves the single reachable pick and target tile; dwarf 2 skips.
    diorama.runTicks(1);
    expect(getAllReservationEntriesSorted(diorama.world.reservations).length).toBe(2);

    // Cancel designation mid-job; all reservations must release cleanly.
    diorama.dispatch({
      kind: "CancelDesignation",
      x0: 3,
      y0: 1,
      z0: 0,
      x1: 3,
      y1: 2,
      z1: 0,
    });
    const events = diorama.runTicks(5);
    expect(
      events.some((e) => e.kind === "JobCancelled" && e.reason === "DESIGNATION_CANCELLED"),
    ).toBe(true);
    expect(getAllReservationEntriesSorted(diorama.world.reservations)).toEqual([]);
  });
});
