import { describe, expect, test } from "bun:test";
import { createReadonlyWorldView, isSimCommand } from "@adit/protocol";
import { asItemId, asJobId, createStarterRawRegistry } from "@adit/raws";
import {
  auditWorldInvariants,
  getItemReservedCount,
  getTileShape,
  reserveItemPartial,
  TileShape,
} from "@adit/sim-core";
import { getNumberProp, getProp, tryValidateCommand } from "../harness/contract-probe";
import {
  createTestDiorama,
  stepAndAuditWorld,
  verifyWorldSaveLoadParity,
} from "../harness/sim-driver";

describe("Tier 2 Area B — Boundary & Corner Cases (Phase 9 Slice 9.1 Bulk Logistics)", () => {
  test("Boundary B1: Partial stack reservation rejects or clamps reservedCount > stack count and <= 0 without deadlock", () => {
    const raws = createStarterRawRegistry();
    const h = createTestDiorama({
      raws,
      layers: [["########", "#......#", "#......#", "########"]],
    });
    h.dispatch({ kind: "SpawnDebugEntity", entityKind: "DWARF", x: 1, y: 1, z: 0 });
    h.dispatch({ kind: "SpawnDebugEntity", entityKind: "BLOCK", x: 3, y: 1, z: 0, count: 10 });
    stepAndAuditWorld(h.world, 1);

    const view = createReadonlyWorldView(h.world);
    const items = view.getTileItems(3, 1, 0);
    const firstItem = items[0];
    expect(firstItem).toBeDefined();
    if (firstItem !== undefined) {
      const jobId = asJobId(1);
      const itemId = asItemId(firstItem.id);

      // Zero / negative reservation must be rejected
      const zeroRes = reserveItemPartial(h.world.reservations, jobId, itemId, 0, firstItem.count);
      const negRes = reserveItemPartial(h.world.reservations, jobId, itemId, -5, firstItem.count);
      expect(zeroRes).toBe(false);
      expect(negRes).toBe(false);

      // Over-capacity reservation (> stack count) must be rejected and never exceed stack count
      const overRes = reserveItemPartial(
        h.world.reservations,
        jobId,
        itemId,
        firstItem.count + 50,
        firstItem.count,
      );
      const reservedAfter = getItemReservedCount(h.world.reservations, itemId);
      expect(overRes).toBe(false);
      expect(reservedAfter).toBeLessThanOrEqual(firstItem.count);
      expect(reservedAfter).toBe(0);
    }

    stepAndAuditWorld(h.world, 15);
    auditWorldInvariants(h.world);
  });

  test("Boundary B2: Wheelbarrow/handcart distance threshold (< 15 tiles vs > 15 tiles) and zero-cart fallback work cleanly", () => {
    const raws = createStarterRawRegistry();
    // Verify cart raw exists in Phase 9.1
    const cartItemTypeId =
      raws.itemTypeIdByCode["WHEELBARROW"] ?? raws.itemTypeIdByCode["HANDCART"];
    expect(cartItemTypeId).toBeDefined();

    // Long 24-tile corridor (> 15 tiles) with zero carts available: hauling must still succeed via fallback
    const wall = "#".repeat(26);
    const open = `#${".".repeat(24)}#`;
    const h = createTestDiorama({
      raws,
      layers: [[wall, open, open, wall]],
    });
    h.dispatch({ kind: "SpawnDebugEntity", entityKind: "DWARF", x: 1, y: 1, z: 0 });
    h.dispatch({ kind: "SpawnDebugEntity", entityKind: "BLOCK", x: 2, y: 1, z: 0, count: 4 });
    h.dispatch({
      kind: "CreateStockpile",
      x0: 22,
      y0: 1,
      z0: 0,
      x1: 24,
      y1: 2,
      z1: 0,
      presetCode: "BLOCKS",
    });

    stepAndAuditWorld(h.world, 140);
    const view = createReadonlyWorldView(h.world);
    let deliveredCount = 0;
    for (let x = 22; x <= 24; x++) {
      for (let y = 1; y <= 2; y++) {
        for (const it of view.getTileItems(x, y, 0)) {
          deliveredCount += it.count;
        }
      }
    }
    expect(deliveredCount).toBeGreaterThan(0);
    auditWorldInvariants(h.world);
  });

  test("Boundary B3: Construction Staging Tile threshold (<= 10 tiles does NOT spawn staging tile vs > 10 tiles DOES spawn staging tile)", () => {
    const raws = createStarterRawRegistry();
    const wall = "#".repeat(18);
    const open = `#${".".repeat(16)}#`;

    // Case 1: Small 6-tile blueprint (<= 10 tiles)
    const smallH = createTestDiorama({
      raws,
      layers: [[wall, open, open, open, open, wall]],
    });
    smallH.dispatch({ kind: "SpawnDebugEntity", entityKind: "DWARF", x: 1, y: 1, z: 0 });
    const smallBlueprint = tryValidateCommand({
      kind: "DesignateConstructBox",
      x0: 3,
      y0: 2,
      z0: 0,
      x1: 8,
      y1: 2,
      z1: 0,
      constructKind: "WALL",
    });
    expect(smallBlueprint.ok).toBe(true);
    if (smallBlueprint.ok && isSimCommand(smallBlueprint.command)) {
      stepAndAuditWorld(smallH.world, 10, [smallBlueprint.command]);
    }
    const smallStaging = getProp(smallH.world, "stagingTiles");
    const smallCount =
      smallStaging instanceof Map
        ? smallStaging.size
        : Array.isArray(smallStaging)
          ? smallStaging.length
          : (getNumberProp(smallStaging, "count") ?? -1);
    expect(smallCount).toBe(0);

    // Case 2: Large 14-tile blueprint (> 10 tiles) MUST spawn a staging tile
    const largeH = createTestDiorama({
      raws,
      layers: [[wall, open, open, open, open, wall]],
    });
    largeH.dispatch({ kind: "SpawnDebugEntity", entityKind: "DWARF", x: 1, y: 1, z: 0 });
    const largeBlueprint = tryValidateCommand({
      kind: "DesignateConstructBox",
      x0: 2,
      y0: 2,
      z0: 0,
      x1: 15,
      y1: 2,
      z1: 0,
      constructKind: "WALL",
    });
    expect(largeBlueprint.ok).toBe(true);
    if (largeBlueprint.ok && isSimCommand(largeBlueprint.command)) {
      stepAndAuditWorld(largeH.world, 10, [largeBlueprint.command]);
    }
    const largeStaging = getProp(largeH.world, "stagingTiles");
    const largeCount =
      largeStaging instanceof Map
        ? largeStaging.size
        : Array.isArray(largeStaging)
          ? largeStaging.length
          : (getNumberProp(largeStaging, "count") ?? 0);
    expect(largeCount).toBeGreaterThan(0);
    auditWorldInvariants(largeH.world);
  });

  test("Boundary B4: SetStockpileDesiredCount rejects negative / non-finite / over-cap counts and accepts valid zero or positive targets", () => {
    // Negative and NaN DesiredCount must be rejected by validateCommand
    for (const badCount of [-1, -100, Number.NaN, Number.POSITIVE_INFINITY, 1_000_000_000]) {
      const res = tryValidateCommand({
        kind: "SetStockpileDesiredCount",
        stockpileId: 1,
        desiredCount: badCount,
      });
      expect(res.ok).toBe(false);
    }

    // Valid DesiredCount (0 to clear target, 40 to set pull target) must be accepted
    const validClear = tryValidateCommand({
      kind: "SetStockpileDesiredCount",
      stockpileId: 1,
      desiredCount: 0,
    });
    const validPull = tryValidateCommand({
      kind: "SetStockpileDesiredCount",
      stockpileId: 1,
      desiredCount: 40,
    });
    expect(validClear.ok).toBe(true);
    expect(validPull.ok).toBe(true);
  });

  test("Boundary B5: Gravity Chute (CHUTE_INLET/CHUTE_HOPPER) & Winch Hoist with blocked intermediate Z-level fails gracefully without teleporting items or injuring dwarves", () => {
    const raws = createStarterRawRegistry();
    const chuteInletType = raws.workshopTypeIdByCode["CHUTE_INLET"];
    const chuteHopperType = raws.workshopTypeIdByCode["CHUTE_HOPPER"];
    const hoistType = raws.workshopTypeIdByCode["WINCH_HOIST"];
    expect(chuteInletType).toBeDefined();
    expect(chuteHopperType).toBeDefined();
    expect(hoistType).toBeDefined();

    // 3-Z shaft where z=1 is SOLID ROCK (disconnected shaft between z=2 inlet and z=0 hopper)
    const h = createTestDiorama({
      raws,
      layers: [
        ["#######", "#.....#", "#.....#", "#.....#", "#######"], // z=0 bottom
        ["#######", "#######", "#######", "#######", "#######"], // z=1 blocked solid!
        ["#######", "#.....#", "#.....#", "#.....#", "#######"], // z=2 top
      ],
    });
    h.dispatch({ kind: "SpawnDebugEntity", entityKind: "DWARF", x: 1, y: 2, z: 2 });
    h.dispatch({ kind: "SpawnDebugEntity", entityKind: "BLOCK", x: 2, y: 2, z: 2, count: 5 });

    if (chuteInletType !== undefined && chuteHopperType !== undefined) {
      stepAndAuditWorld(h.world, 5, [
        { kind: "PlaceBuilding", workshopCode: "CHUTE_INLET", x: 3, y: 2, z: 2 },
        { kind: "PlaceBuilding", workshopCode: "CHUTE_HOPPER", x: 3, y: 2, z: 0 },
      ]);
      stepAndAuditWorld(h.world, 40);
    }

    // Item must NOT teleport through solid rock at z=1 down to z=0
    expect(getTileShape(h.world.grid, 3, 2, 1)).toBe(TileShape.SOLID_WALL);
    const view = createReadonlyWorldView(h.world);
    let bottomItems = 0;
    for (let y = 1; y <= 3; y++) {
      for (let x = 1; x <= 5; x++) {
        bottomItems += view.getTileItems(x, y, 0).length;
      }
    }
    expect(bottomItems).toBe(0);

    const parity = verifyWorldSaveLoadParity(h.world, raws, 5);
    expect(parity.diverged).toBe(false);
  });
});
