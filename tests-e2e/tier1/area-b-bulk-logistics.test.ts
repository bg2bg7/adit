import { describe, expect, test } from "bun:test";
import { createReadonlyWorldView } from "@adit/protocol";
import { createStarterRawRegistry, requireItemTypeId, requireWorkshopTypeId } from "@adit/raws";
import { auditWorldInvariants, getTileShape, TileShape } from "@adit/sim-core";
import {
  dispatchContractCommand,
  getNumberProp,
  getProp,
  tryValidateCommand,
} from "../harness/contract-probe";
import {
  createTestDiorama,
  stepAndAuditWorld,
  verifyWorldSaveLoadParity,
} from "../harness/sim-driver";

describe("Tier 1 Area B — Phase 9 Slice 9.1 Bulk Material Logistics (Features #12–15)", () => {
  test("Feature #12a: Partial stack reservations (reservedCount) allow concurrent haulers on one 50-block stack", () => {
    const raws = createStarterRawRegistry();
    const h = createTestDiorama({
      raws,
      layers: [["############", "#..........#", "#..........#", "#..........#", "############"]],
    });
    h.dispatch({ kind: "SpawnDebugEntity", entityKind: "DWARF", x: 1, y: 1, z: 0 });
    h.dispatch({ kind: "SpawnDebugEntity", entityKind: "DWARF", x: 1, y: 3, z: 0 });
    h.dispatch({
      kind: "SpawnDebugEntity",
      entityKind: "BLOCK",
      x: 2,
      y: 2,
      z: 0,
      count: 50,
    });

    // Two distinct stockpiles so both haulers draw from the same 50-block stack simultaneously.
    h.dispatch({
      kind: "CreateStockpile",
      x0: 9,
      y0: 1,
      z0: 0,
      x1: 10,
      y1: 1,
      z1: 0,
      presetCode: "BLOCKS",
    });
    h.dispatch({
      kind: "CreateStockpile",
      x0: 9,
      y0: 3,
      z0: 0,
      x1: 10,
      y1: 3,
      z1: 0,
      presetCode: "BLOCKS",
    });

    // Contract: ReservationTable tracks partial reservedCount per stack.
    const reservations = getProp(h.world, "reservations");
    const hasPartialReserveApi =
      getProp(reservations, "reservedCount") !== undefined ||
      getProp(reservations, "itemReservedCount") !== undefined ||
      getProp(reservations, "reservedCounts") !== undefined ||
      getProp(reservations, "partialReservations") !== undefined;
    expect(hasPartialReserveApi).toBe(true);

    const events = stepAndAuditWorld(h.world, 80);
    const cancelledHauls = events.filter((e) => e.kind === "JobCancelled");
    expect(cancelledHauls.length).toBe(0);

    const parity = verifyWorldSaveLoadParity(h.world, raws, 5);
    expect(parity.diverged).toBe(false);
  });

  test("Feature #12b: Quantity-based stack hauling splits a weight-budgeted slice (> 1 block per trip) and merges on drop", () => {
    const raws = createStarterRawRegistry();
    const h = createTestDiorama({
      raws,
      layers: [["############", "#..........#", "#..........#", "############"]],
    });
    h.dispatch({ kind: "SpawnDebugEntity", entityKind: "DWARF", x: 1, y: 1, z: 0 });
    h.dispatch({
      kind: "SpawnDebugEntity",
      entityKind: "BLOCK",
      x: 2,
      y: 1,
      z: 0,
      count: 20,
    });
    h.dispatch({
      kind: "CreateStockpile",
      x0: 9,
      y0: 1,
      z0: 0,
      x1: 10,
      y1: 1,
      z1: 0,
      presetCode: "BLOCKS",
    });

    // Run enough ticks for 1 single trip (distance ~8 tiles => ~16-25 ticks)
    stepAndAuditWorld(h.world, 35);
    const view = createReadonlyWorldView(h.world);
    const delivered =
      view.getTileItems(9, 1, 0).reduce((acc, it) => acc + it.count, 0) +
      view.getTileItems(10, 1, 0).reduce((acc, it) => acc + it.count, 0);
    // A weight-budgeted slice must move >= 4 blocks in a single trip (not 1-by-1).
    expect(delivered).toBeGreaterThanOrEqual(4);
    auditWorldInvariants(h.world);
  });

  test("Feature #13: Wheelbarrows & Handcarts exist in raws and enable bulk hauling over > 15 tiles", () => {
    const raws = createStarterRawRegistry();
    const wheelbarrowId = requireItemTypeId(raws, "WHEELBARROW");
    expect(wheelbarrowId).toBeGreaterThan(0);

    const corridor = `#${".".repeat(24)}#`;
    const wall = "#".repeat(26);
    const h = createTestDiorama({
      raws,
      layers: [[wall, corridor, corridor, wall]],
    });
    h.dispatch({ kind: "SpawnDebugEntity", entityKind: "DWARF", x: 1, y: 1, z: 0 });
    h.dispatch({
      kind: "SpawnDebugEntity",
      entityKind: "BLOCK",
      x: 2,
      y: 1,
      z: 0,
      count: 25,
    });
    dispatchContractCommand(h.world, {
      kind: "SpawnDebugEntity",
      entityKind: "WHEELBARROW",
      x: 2,
      y: 2,
      z: 0,
      count: 1,
    });
    h.dispatch({
      kind: "CreateStockpile",
      x0: 22,
      y0: 1,
      z0: 0,
      x1: 24,
      y1: 1,
      z1: 0,
      presetCode: "BLOCKS",
    });

    // One long-corridor trip with a wheelbarrow should deliver >= 15 blocks in <= 70 ticks.
    stepAndAuditWorld(h.world, 70);
    const view = createReadonlyWorldView(h.world);
    let delivered = 0;
    for (let x = 22; x <= 24; x++) {
      delivered += view.getTileItems(x, 1, 0).reduce((acc, it) => acc + it.count, 0);
    }
    expect(delivered).toBeGreaterThanOrEqual(15);
    auditWorldInvariants(h.world);
  });

  test("Feature #14: > 10-tile WANT_WALL blueprint auto-generates Staging Tile and supports DesiredCount pull targets", () => {
    const raws = createStarterRawRegistry();
    const wall = "#".repeat(20);
    const open = `#${".".repeat(18)}#`;
    const h = createTestDiorama({
      raws,
      layers: [[wall, open, open, open, open, wall]],
    });
    h.dispatch({ kind: "SpawnDebugEntity", entityKind: "DWARF", x: 1, y: 1, z: 0 });
    h.dispatch({
      kind: "SpawnDebugEntity",
      entityKind: "BLOCK",
      x: 2,
      y: 1,
      z: 0,
      count: 30,
    });

    // Stamp a 12-tile WANT_WALL blueprint (> 10 tiles triggers auto Staging Tile).
    h.dispatch({
      kind: "DesignateConstructBox",
      x0: 5,
      y0: 2,
      z0: 0,
      x1: 16,
      y1: 2,
      z1: 0,
      constructKind: "WALL",
    });
    stepAndAuditWorld(h.world, 5);

    const stagingTiles =
      getProp(h.world, "stagingTiles") ??
      getProp(h.world, "constructionStaging") ??
      getProp(h.world, "staging");
    expect(stagingTiles).toBeDefined();

    // Declarative DesiredCount pull target command must be validated by @adit/protocol.
    const desiredCountValidation = tryValidateCommand({
      kind: "SetStockpileDesiredCount",
      stockpileId: 1,
      desiredCount: 30,
    });
    expect(desiredCountValidation.ok).toBe(true);
    auditWorldInvariants(h.world);
  });

  test("Feature #15: Vertical logistics (Gravity Chutes & Winch Hoists) transfer blocks across Z-levels", () => {
    const raws = createStarterRawRegistry();
    const chuteInletId = requireWorkshopTypeId(raws, "CHUTE_INLET");
    const chuteHopperId = requireWorkshopTypeId(raws, "CHUTE_HOPPER");
    const winchHoistId = requireWorkshopTypeId(raws, "WINCH_HOIST");
    expect(chuteInletId).toBeGreaterThan(0);
    expect(chuteHopperId).toBeGreaterThan(0);
    expect(winchHoistId).toBeGreaterThan(0);

    // 4-Z vertical shaft diorama: z=3 top inlet, z=2 & z=1 open shaft, z=0 receiving hopper
    const h = createTestDiorama({
      raws,
      layers: [
        ["#######", "#.....#", "#.....#", "#.....#", "#######"],
        ["#######", "#.._..#", "#.....#", "#.....#", "#######"],
        ["#######", "#.._..#", "#.....#", "#.....#", "#######"],
        ["#######", "#.._..#", "#.....#", "#.....#", "#######"],
      ],
    });
    h.dispatch({ kind: "SpawnDebugEntity", entityKind: "DWARF", x: 1, y: 2, z: 3 });
    h.dispatch({
      kind: "SpawnDebugEntity",
      entityKind: "BLOCK",
      x: 2,
      y: 2,
      z: 3,
      count: 10,
    });
    h.dispatch({ kind: "SpawnDebugEntity", entityKind: "DWARF", x: 1, y: 2, z: 0 });
    h.dispatch({
      kind: "SpawnDebugEntity",
      entityKind: "BLOCK",
      x: 2,
      y: 2,
      z: 0,
      count: 1,
    });
    h.dispatch({ kind: "PlaceBuilding", workshopCode: "CHUTE_INLET", x: 3, y: 1, z: 3 });
    h.dispatch({ kind: "PlaceBuilding", workshopCode: "CHUTE_HOPPER", x: 3, y: 1, z: 0 });
    stepAndAuditWorld(h.world, 120);

    const view = createReadonlyWorldView(h.world);
    const hopperBlocks = view.getTileItems(3, 1, 0).reduce((acc, it) => acc + it.count, 0);
    expect(hopperBlocks).toBeGreaterThan(0);
    expect(getTileShape(h.world.grid, 3, 1, 0)).toBe(TileShape.FLOOR);
    const topUnits = view.listUnits();
    // Zero injury on chute transfer
    expect(
      topUnits.every(
        (u) => getNumberProp(u, "hp") === undefined || (getNumberProp(u, "hp") ?? 1) > 0,
      ),
    ).toBe(true);
    auditWorldInvariants(h.world);
  });
});
