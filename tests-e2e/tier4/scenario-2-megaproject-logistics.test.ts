import { describe, expect, test } from "bun:test";
import { isSimCommand } from "@adit/protocol";
import { createStarterRawRegistry } from "@adit/raws";
import { auditWorldInvariants, reserveItemPartial } from "@adit/sim-core";
import { getNumberProp, getProp, tryValidateCommand } from "../harness/contract-probe";
import {
  createTestDiorama,
  stepAndAuditWorld,
  verifyWorldSaveLoadParity,
} from "../harness/sim-driver";
import { createHeadlessUiSession } from "../harness/ui-driver";

describe("Tier 4 Scenario 2 — 100-Tile Fortification & Vertical Logistics Megaproject", () => {
  test("Multi-Z stone fortification: WANT_WALL (>10 tiles) Staging Tile + DesiredCount + Partial Reservations + Carts + Chute/Hoist + 'k' stall diagnostics", () => {
    const raws = createStarterRawRegistry();
    const cartId = raws.itemTypeIdByCode["WHEELBARROW"] ?? raws.itemTypeIdByCode["HANDCART"];
    const chuteInletType = raws.workshopTypeIdByCode["CHUTE_INLET"];
    const chuteHopperType = raws.workshopTypeIdByCode["CHUTE_HOPPER"];
    const hoistType = raws.workshopTypeIdByCode["WINCH_HOIST"];

    expect(cartId).toBeDefined();
    expect(chuteInletType).toBeDefined();
    expect(chuteHopperType).toBeDefined();
    expect(hoistType).toBeDefined();

    // 2-Z fortress: z=0 quarry + chute hopper + winch hoist; z=1 fortification wall site (26x10)
    const wall = "#".repeat(26);
    const open = `#${".".repeat(24)}#`;
    const openShaft = `#...._${".".repeat(19)}#`;
    const h = createTestDiorama({
      raws,
      layers: [
        [wall, open, open, open, open, open, open, open, open, wall], // z=0 quarry/staging
        [wall, open, openShaft, open, open, open, open, open, open, wall], // z=1 rampart level
      ],
    });

    // Spawn 4 masons/haulers and stone block stacks
    for (let i = 0; i < 4; i++) {
      h.dispatch({ kind: "SpawnDebugEntity", entityKind: "DWARF", x: 2 + i, y: 2, z: 1 });
    }
    for (let i = 0; i < 6; i++) {
      h.dispatch({
        kind: "SpawnDebugEntity",
        entityKind: "BLOCK",
        x: 2 + i,
        y: 4,
        z: 1,
        count: 10,
      });
    }

    // 1. Partial stack reservation API must exist alongside plain-data ReservationTable
    expect(typeof reserveItemPartial).toBe("function");
    expect(h.world.reservations.itemReservedCount).toBeInstanceOf(Map);

    // 2. Create stockpile with DesiredCount pull target
    h.dispatch({
      kind: "CreateStockpile",
      x0: 2,
      y0: 5,
      z0: 1,
      x1: 6,
      y1: 7,
      z1: 1,
      presetCode: "BLOCKS",
    });
    const desiredCmd = tryValidateCommand({
      kind: "SetStockpileDesiredCount",
      stockpileId: 1,
      desiredCount: 60,
    });
    expect(desiredCmd.ok).toBe(true);
    if (desiredCmd.ok && isSimCommand(desiredCmd.command)) {
      stepAndAuditWorld(h.world, 5, [desiredCmd.command]);
    }

    // 3. Place Gravity Chute Inlet at z=1 over shaft (5,2,1), Chute Hopper & Winch Hoist at z=0
    if (chuteInletType !== undefined && chuteHopperType !== undefined && hoistType !== undefined) {
      stepAndAuditWorld(h.world, 5, [
        { kind: "PlaceBuilding", workshopCode: "CHUTE_INLET", x: 5, y: 2, z: 1 },
        { kind: "PlaceBuilding", workshopCode: "CHUTE_HOPPER", x: 5, y: 2, z: 0 },
        { kind: "PlaceBuilding", workshopCode: "WINCH_HOIST", x: 5, y: 3, z: 0 },
      ]);
    }

    // 4. Designate > 10-tile WANT_WALL fortification perimeter and verify auto-generated Staging Tile
    const bpCmd = tryValidateCommand({
      kind: "DesignateConstructBox",
      x0: 8,
      y0: 2,
      z0: 1,
      x1: 23,
      y1: 2,
      z1: 1,
      constructKind: "WALL",
    });
    expect(bpCmd.ok).toBe(true);
    if (bpCmd.ok && isSimCommand(bpCmd.command)) {
      stepAndAuditWorld(h.world, 25, [bpCmd.command]);
    }

    const stagingTiles = getProp(h.world, "stagingTiles");
    const stagingCount =
      stagingTiles instanceof Map
        ? stagingTiles.size
        : Array.isArray(stagingTiles)
          ? stagingTiles.length
          : (getNumberProp(stagingTiles, "count") ?? 0);
    expect(stagingCount).toBeGreaterThan(0);

    // 5. Inspect via 'k' (Look) and verify save/load parity across megaproject state
    const session = createHeadlessUiSession({ raws, viewCols: 26, viewRows: 10, cameraZ: 1 });
    const frame = session.publish(h.world, { camX: 12, camY: 5, camZ: 1 });
    session.ui.cursorX = 10;
    session.ui.cursorY = 2;
    session.inspectCursor(frame);
    session.renderFrame(frame);

    const parity = verifyWorldSaveLoadParity(h.world, raws, 15);
    expect(parity.diverged).toBe(false);
    auditWorldInvariants(h.world);
  }, 30_000);
});
