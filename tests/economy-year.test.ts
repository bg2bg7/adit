import { describe, expect, test } from "bun:test";
import {
  buildFrameGeometry,
  createClientUiState,
  createTilesetManager,
  handleKeyInput,
} from "@adit/client-sdl";
import {
  createDoubleBufferedSnapshot,
  createReadonlyWorldView,
  publishSnapshot,
  readSnapshot,
} from "@adit/protocol";
import {
  asBuildingId,
  asItemId,
  asSquadId,
  asUnitId,
  asZoneId,
  createStarterRawRegistry,
  LABOR_BIT_BREWING,
  LABOR_BIT_COMBAT,
  LABOR_BIT_CONSTRUCTION,
  LABOR_BIT_COOKING,
  LABOR_BIT_FARMING,
  LABOR_BIT_HAULING,
  LABOR_BIT_MASONRY,
  LABOR_BIT_METALCRAFT,
  NO_ITEM,
  NO_UNIT,
  requireItemTypeId,
} from "@adit/raws";
import {
  auditWorldInvariants,
  BuildingStatus,
  coordsToIndex,
  countVaultCoins,
  getI32,
  getItemsOnTile,
  getTileFlagsAt,
  getU8,
  getU16,
  getU32,
  ItemStockFlag,
  JobKind,
  JobStatus,
  loadDiorama,
  setTileFlagsAt,
  stepWorld,
  TICKS_PER_DAY,
  TICKS_PER_WEEK,
  TICKS_PER_YEAR,
  TileFlag,
  UnitNobleRole,
  ZoneRole,
} from "@adit/sim-core";

describe("Phase 4 Gate 1: 1-year ledger internal economy stability & Treasury UI", () => {
  test("100,800-tick 1-year headless simulation obeys all 4 anti-trap rules", () => {
    const raws = createStarterRawRegistry();
    const h = loadDiorama({
      raws,
      seed: 0x40404041n,
      floorMaterialCode: "LOAM",
      layers: [
        [
          "########################",
          "#......................#",
          "#......................#",
          "#......................#",
          "#......................#",
          "#......................#",
          "#......................#",
          "#......................#",
          "#......................#",
          "#......................#",
          "#......................#",
          "#......................#",
          "#......................#",
          "#......................#",
          "########################",
        ],
      ],
    });

    // Spawn 10 citizens:
    // #1: Mayor (receives noble stipend)
    // #2: Active squad soldier (receives soldier stipend)
    // #3: Zero-labor, zero-wage peasant (communal floor test)
    // #4..#10: Workers (farmers, brewers, cooks, crafters, smiths, haulers, builders)
    h.dispatch({
      kind: "SpawnDebugEntity",
      entityKind: "DWARF",
      x: 2,
      y: 2,
      z: 0,
      laborMask: LABOR_BIT_HAULING | LABOR_BIT_CONSTRUCTION,
      onlyAssignedLabors: false,
    });
    h.dispatch({
      kind: "SpawnDebugEntity",
      entityKind: "DWARF",
      x: 3,
      y: 2,
      z: 0,
      laborMask: LABOR_BIT_COMBAT | LABOR_BIT_HAULING,
      onlyAssignedLabors: false,
    });
    h.dispatch({
      kind: "SpawnDebugEntity",
      entityKind: "DWARF",
      x: 4,
      y: 2,
      z: 0,
      laborMask: 0,
      onlyAssignedLabors: true,
    });
    const peasantId = asUnitId(3);
    for (let i = 0; i < 7; i++) {
      h.dispatch({
        kind: "SpawnDebugEntity",
        entityKind: "DWARF",
        x: 5 + i,
        y: 2,
        z: 0,
        laborMask:
          LABOR_BIT_FARMING |
          LABOR_BIT_BREWING |
          LABOR_BIT_COOKING |
          LABOR_BIT_MASONRY |
          LABOR_BIT_METALCRAFT |
          LABOR_BIT_CONSTRUCTION |
          LABOR_BIT_HAULING,
        onlyAssignedLabors: false,
      });
    }

    // Assign Mayor and Squad soldier.
    h.dispatch({
      kind: "AssignNobleRole",
      unitId: asUnitId(1),
      nobleRole: UnitNobleRole.MAYOR,
    });
    h.dispatch({ kind: "CreateSquad", name: "Citadel Guard" });
    h.dispatch({ kind: "AssignSquadMember", squadId: asSquadId(1), unitId: asUnitId(2) });
    h.dispatch({
      kind: "SetSquadSchedule",
      squadId: asSquadId(1),
      schedule: "STATION",
      stationX: 3,
      stationY: 2,
      stationZ: 0,
    });

    // Materials & abundant starter food/drink/seeds/bars/fuel.
    h.dispatch({ kind: "SpawnDebugEntity", entityKind: "LOG", x: 1, y: 1, z: 0, count: 15 });
    h.dispatch({ kind: "SpawnDebugEntity", entityKind: "BOULDER", x: 2, y: 1, z: 0, count: 25 });
    h.dispatch({ kind: "SpawnDebugEntity", entityKind: "BOULDER", x: 3, y: 1, z: 0, count: 25 });
    h.dispatch({ kind: "SpawnDebugEntity", entityKind: "PLANT", x: 4, y: 1, z: 0, count: 40 });
    h.dispatch({ kind: "SpawnDebugEntity", entityKind: "PLANT", x: 5, y: 1, z: 0, count: 40 });
    h.dispatch({ kind: "SpawnDebugEntity", entityKind: "SEED", x: 6, y: 1, z: 0, count: 30 });
    h.dispatch({ kind: "SpawnDebugEntity", entityKind: "DRINK", x: 7, y: 1, z: 0, count: 50 });
    h.dispatch({ kind: "SpawnDebugEntity", entityKind: "DRINK", x: 8, y: 1, z: 0, count: 50 });
    h.dispatch({ kind: "SpawnDebugEntity", entityKind: "MEAL", x: 9, y: 1, z: 0, count: 50 });
    h.dispatch({ kind: "SpawnDebugEntity", entityKind: "MEAL", x: 10, y: 1, z: 0, count: 50 });
    h.dispatch({
      kind: "SpawnDebugEntity",
      entityKind: "BAR",
      x: 11,
      y: 1,
      z: 0,
      materialCode: "GOLD",
      count: 4,
    });
    h.dispatch({
      kind: "SpawnDebugEntity",
      entityKind: "BAR",
      x: 12,
      y: 1,
      z: 0,
      materialCode: "SILVER",
      count: 4,
    });
    h.dispatch({ kind: "SpawnDebugEntity", entityKind: "FUEL", x: 13, y: 1, z: 0, count: 10 });

    // Furniture items for luxury bedroom & standard bedrooms.
    h.dispatch({ kind: "SpawnDebugEntity", entityKind: "BED", x: 14, y: 1, z: 0 });
    h.dispatch({ kind: "SpawnDebugEntity", entityKind: "CHAIR", x: 15, y: 1, z: 0 });
    h.dispatch({ kind: "SpawnDebugEntity", entityKind: "STATUE", x: 16, y: 1, z: 0 });
    h.dispatch({ kind: "SpawnDebugEntity", entityKind: "CHEST", x: 17, y: 1, z: 0 });

    // Workshops & farm plots.
    h.dispatch({ kind: "PlaceBuilding", workshopCode: "STILL", x: 1, y: 4, z: 0 });
    h.dispatch({ kind: "PlaceBuilding", workshopCode: "KITCHEN", x: 5, y: 4, z: 0 });
    h.dispatch({ kind: "PlaceBuilding", workshopCode: "CRAFTSDWARF", x: 9, y: 4, z: 0 });
    h.dispatch({ kind: "PlaceBuilding", workshopCode: "METALS_FORGE", x: 13, y: 4, z: 0 });
    h.dispatch({
      kind: "PlaceBuilding",
      workshopCode: "FARM_PLOT",
      x: 17,
      y: 4,
      z: 0,
      width: 2,
      height: 2,
    });
    h.dispatch({
      kind: "PlaceBuilding",
      workshopCode: "FARM_PLOT",
      x: 20,
      y: 4,
      z: 0,
      width: 2,
      height: 2,
    });

    // Build luxury bedroom furniture in (1..3, 9..11) and smooth its floor.
    for (let y = 9; y <= 11; y++) {
      for (let x = 1; x <= 3; x++) {
        const ti = coordsToIndex(h.world.grid, x, y, 0);
        setTileFlagsAt(h.world.grid, ti, getTileFlagsAt(h.world.grid, ti) | TileFlag.SMOOTHED);
      }
    }
    h.dispatch({ kind: "PlaceBuilding", workshopCode: "BED_BUILDING", x: 1, y: 9, z: 0 });
    h.dispatch({ kind: "PlaceBuilding", workshopCode: "CHAIR_BUILDING", x: 2, y: 9, z: 0 });
    h.dispatch({ kind: "PlaceBuilding", workshopCode: "STATUE_BUILDING", x: 3, y: 9, z: 0 });
    h.dispatch({ kind: "PlaceBuilding", workshopCode: "CHEST_BUILDING", x: 1, y: 10, z: 0 });

    // Let all buildings construct before turning on the 1-year economy clock.
    h.runTicks(260);
    for (let bId = 1; bId <= 10; bId++) {
      expect(getU8(h.world.buildings.columns.status, asBuildingId(bId))).toBe(
        BuildingStatus.COMPLETE,
      );
    }

    // Designate zones:
    // 1: TREASURY, 2: MARKET, 3: BARRACKS, 4: DINING, 5: TAVERN, 6: TEMPLE
    // 7..9: Affordable private bedrooms, 10: Overpriced luxury bedroom (initialRent: 120)
    h.dispatch({
      kind: "CreateZone",
      role: ZoneRole.TREASURY,
      x0: 1,
      y0: 12,
      z0: 0,
      x1: 3,
      y1: 13,
      z1: 0,
    });
    h.dispatch({
      kind: "CreateZone",
      role: ZoneRole.MARKET,
      x0: 5,
      y0: 12,
      z0: 0,
      x1: 9,
      y1: 13,
      z1: 0,
    });
    h.dispatch({
      kind: "CreateZone",
      role: ZoneRole.BARRACKS,
      x0: 11,
      y0: 12,
      z0: 0,
      x1: 13,
      y1: 13,
      z1: 0,
    });
    h.dispatch({
      kind: "CreateZone",
      role: ZoneRole.DINING,
      x0: 15,
      y0: 12,
      z0: 0,
      x1: 17,
      y1: 13,
      z1: 0,
    });
    h.dispatch({
      kind: "CreateZone",
      role: ZoneRole.TAVERN,
      x0: 18,
      y0: 12,
      z0: 0,
      x1: 20,
      y1: 13,
      z1: 0,
    });
    h.dispatch({
      kind: "CreateZone",
      role: ZoneRole.TEMPLE,
      x0: 21,
      y0: 12,
      z0: 0,
      x1: 22,
      y1: 13,
      z1: 0,
    });
    h.dispatch({
      kind: "CreateZone",
      role: ZoneRole.BEDROOM,
      x0: 5,
      y0: 9,
      z0: 0,
      x1: 6,
      y1: 10,
      z1: 0,
      initialRent: 10,
    });
    h.dispatch({
      kind: "CreateZone",
      role: ZoneRole.BEDROOM,
      x0: 8,
      y0: 9,
      z0: 0,
      x1: 9,
      y1: 10,
      z1: 0,
      initialRent: 10,
    });
    h.dispatch({
      kind: "CreateZone",
      role: ZoneRole.BEDROOM,
      x0: 11,
      y0: 9,
      z0: 0,
      x1: 12,
      y1: 10,
      z1: 0,
      initialRent: 10,
    });
    h.dispatch({
      kind: "CreateZone",
      role: ZoneRole.BEDROOM,
      x0: 1,
      y0: 9,
      z0: 0,
      x1: 3,
      y1: 11,
      z1: 0,
      initialRent: 120,
    });
    const luxuryZoneId = asZoneId(10);

    // Market stockpile to receive crafted goods / roasts, plus restricted items placed directly on MARKET.
    h.dispatch({
      kind: "CreateStockpile",
      x0: 14,
      y0: 9,
      z0: 0,
      x1: 18,
      y1: 10,
      z1: 0,
      presetCode: "ALL",
    });

    // Spawn purchasable luxury goods directly in Market.
    h.dispatch({ kind: "SpawnDebugEntity", entityKind: "CRAFT_GOOD", x: 5, y: 12, z: 0 });
    h.dispatch({ kind: "SpawnDebugEntity", entityKind: "CRAFT_GOOD", x: 5, y: 13, z: 0 });
    h.dispatch({ kind: "SpawnDebugEntity", entityKind: "ROAST", x: 6, y: 12, z: 0, count: 10 });
    h.dispatch({ kind: "SpawnDebugEntity", entityKind: "FINE_TUNIC", x: 6, y: 13, z: 0 });

    // Spawn 3 restricted items (maxStack=1 -> spawned individually) on Market tiles.
    const exportTile = coordsToIndex(h.world.grid, 7, 12, 0);
    const meltTile = coordsToIndex(h.world.grid, 8, 12, 0);
    const milTile = coordsToIndex(h.world.grid, 9, 12, 0);
    h.dispatch({ kind: "SpawnDebugEntity", entityKind: "CRAFT_GOOD", x: 7, y: 12, z: 0 });
    h.dispatch({ kind: "SpawnDebugEntity", entityKind: "CRAFT_GOOD", x: 8, y: 12, z: 0 });
    h.dispatch({ kind: "SpawnDebugEntity", entityKind: "CRAFT_GOOD", x: 9, y: 12, z: 0 });
    h.runTicks(1);
    const exportItemId = getItemsOnTile(h.world.placement, exportTile)[0] ?? NO_ITEM;
    const meltItemId = getItemsOnTile(h.world.placement, meltTile)[0] ?? NO_ITEM;
    const milItemId = getItemsOnTile(h.world.placement, milTile)[0] ?? NO_ITEM;
    expect(exportItemId).not.toBe(NO_ITEM);
    expect(meltItemId).not.toBe(NO_ITEM);
    expect(milItemId).not.toBe(NO_ITEM);

    h.dispatch({
      kind: "SetItemStockFlags",
      itemId: exportItemId,
      flags: ItemStockFlag.FOR_EXPORT,
      mode: "SET",
    });
    h.dispatch({
      kind: "SetItemStockFlags",
      itemId: meltItemId,
      flags: ItemStockFlag.MELT,
      mode: "SET",
    });
    h.dispatch({
      kind: "SetItemStockFlags",
      itemId: milItemId,
      flags: ItemStockFlag.MILITARY_STOCK,
      mode: "SET",
    });
    const restrictedIds = [asItemId(exportItemId), asItemId(meltItemId), asItemId(milItemId)];

    // Queue coin minting on forge and repeating work orders for food/drink/crafts.
    const forgeId = asBuildingId(4);
    h.dispatch({ kind: "QueueWorkshopReaction", buildingId: forgeId, reactionCode: "MINT_COINS" });
    h.dispatch({ kind: "QueueWorkshopReaction", buildingId: forgeId, reactionCode: "MINT_COINS" });
    h.dispatch({
      kind: "AddWorkOrder",
      reactionCode: "BREW_DRINK",
      batchSize: 1,
      conditions: [{ itemCode: "DRINK", op: "LT", threshold: 40 }],
    });
    h.dispatch({
      kind: "AddWorkOrder",
      reactionCode: "COOK_MEAL",
      batchSize: 1,
      conditions: [{ itemCode: "MEAL", op: "LT", threshold: 40 }],
    });
    h.dispatch({
      kind: "AddWorkOrder",
      reactionCode: "COOK_LAVISH_ROAST",
      batchSize: 1,
      conditions: [{ itemCode: "ROAST", op: "LT", threshold: 8 }],
    });
    h.dispatch({
      kind: "AddWorkOrder",
      reactionCode: "MAKE_STONE_CRAFT",
      batchSize: 1,
      conditions: [{ itemCode: "CRAFT_GOOD", op: "LT", threshold: 6 }],
    });

    // Enable ledger economy and record start tick.
    const startTick = h.world.tick;
    const endTick = startTick + TICKS_PER_YEAR;
    h.dispatch({ kind: "SetEconomyPolicy", enabled: true });
    h.runTicks(1);
    h.world.units.columns.wallet[peasantId] = 0;

    const coinTypeId = requireItemTypeId(raws, "COIN");
    let firstLeaseRent: number | null = null;
    let coinHaulSeen = 0;

    for (let t = 0; t < TICKS_PER_YEAR; t++) {
      // Keep the communal floor stocked across a full year by replanting / supplying grain if low.
      if (t % (TICKS_PER_DAY * 2) === 0) {
        let plants = 0;
        let drinks = 0;
        let meals = 0;
        const pType = requireItemTypeId(raws, "PLANT");
        const dType = requireItemTypeId(raws, "DRINK");
        const mType = requireItemTypeId(raws, "MEAL");
        for (let id = 1; id < h.world.items.nextId; id++) {
          if (getU8(h.world.items.columns.alive, id) === 0) continue;
          const it = getU16(h.world.items.columns.itemTypeId, id);
          const cnt = getU32(h.world.items.columns.count, id);
          if (it === pType) plants += cnt;
          else if (it === dType) drinks += cnt;
          else if (it === mType) meals += cnt;
        }
        if (plants < 30) {
          stepWorld(h.world, [
            { kind: "SpawnDebugEntity", entityKind: "PLANT", x: 4, y: 1, z: 0, count: 40 },
          ]);
        } else if (drinks < 20 || meals < 20) {
          stepWorld(h.world, [
            { kind: "SpawnDebugEntity", entityKind: "DRINK", x: 7, y: 1, z: 0, count: 30 },
            { kind: "SpawnDebugEntity", entityKind: "MEAL", x: 9, y: 1, z: 0, count: 30 },
          ]);
        } else {
          stepWorld(h.world, []);
        }
      } else {
        stepWorld(h.world, []);
      }

      if (
        firstLeaseRent === null &&
        asUnitId(getU32(h.world.zones.columns.ownerUnitId, luxuryZoneId)) !== NO_UNIT
      ) {
        firstLeaseRent = getI32(h.world.zones.columns.rent, luxuryZoneId);
      }

      // Check zero coin-hauling jobs and zero restricted-item claims every tick via active units.
      for (let rawU = 1; rawU < h.world.units.nextId; rawU++) {
        if (getU8(h.world.units.columns.alive, rawU) === 0) continue;
        const jId = getU32(h.world.units.columns.activeJobId, rawU);
        if (jId === 0 || getU8(h.world.jobs.columns.status, jId) !== JobStatus.ACTIVE) continue;
        const kind = getU8(h.world.jobs.columns.kind, jId);
        const itemId = getU32(h.world.jobs.columns.itemId, jId);
        if (
          kind === JobKind.HAUL &&
          itemId > 0 &&
          getU16(h.world.items.columns.itemTypeId, itemId) === coinTypeId
        ) {
          coinHaulSeen += 1;
        }
        if (kind === JobKind.SHOP_LUXURY && restrictedIds.includes(asItemId(itemId))) {
          throw new Error(`Restricted item ${itemId} was claimed by SHOP_LUXURY job ${jId}`);
        }
      }

      if (h.world.tick % TICKS_PER_DAY === 0 || h.world.tick % TICKS_PER_WEEK === 0) {
        auditWorldInvariants(h.world);
      }
    }

    expect(h.world.tick).toBeGreaterThanOrEqual(endTick);
    auditWorldInvariants(h.world);

    // 1. Zero coin-hauling jobs & minted COIN Vault Reserve sits in TREASURY.
    expect(coinHaulSeen).toBe(0);
    expect(h.world.economy.coinHaulJobsCount).toBe(0);
    expect(countVaultCoins(h.world)).toBeGreaterThan(0);
    let coinsInTreasury = 0;
    const treasuryTiles = h.world.zones.tilesByZone.get(asZoneId(1));
    expect(treasuryTiles).toBeDefined();
    for (const ti of treasuryTiles ?? []) {
      for (const itemId of getItemsOnTile(h.world.placement, ti)) {
        if (getU16(h.world.items.columns.itemTypeId, itemId) === coinTypeId) {
          coinsInTreasury += getU32(h.world.items.columns.count, itemId);
        }
      }
    }
    expect(coinsInTreasury).toBeGreaterThan(0);

    // 2. Zero starvation/dehydration across all 10 citizens (including 0-wage peasant).
    for (let rawId = 1; rawId <= 10; rawId++) {
      const uId = asUnitId(rawId);
      expect(getU8(h.world.units.columns.alive, uId)).toBe(1);
      expect(getU16(h.world.units.columns.hp, uId)).toBeGreaterThan(0);
      expect(getU16(h.world.units.columns.thirst, uId)).toBeLessThan(950);
      expect(getU16(h.world.units.columns.hunger, uId)).toBeLessThan(950);
    }
    expect(getI32(h.world.units.columns.wallet, peasantId)).toBe(0);

    // 3. Overpriced luxury bedroom rent converged below 120 and leased automatically.
    expect(firstLeaseRent).not.toBeNull();
    expect(firstLeaseRent ?? 999).toBeLessThan(120);
    expect(asUnitId(getU32(h.world.zones.columns.ownerUnitId, luxuryZoneId))).not.toBe(NO_UNIT);

    // 4. Restricted items (FOR_EXPORT, MELT, MILITARY_STOCK) remain untouched on Market tiles.
    for (const [idx, tile] of [
      [0, exportTile],
      [1, meltTile],
      [2, milTile],
    ] as const) {
      const rId = restrictedIds[idx];
      expect(rId).toBeDefined();
      if (rId !== undefined) {
        expect(getU8(h.world.items.columns.alive, rId)).toBe(1);
        expect(getItemsOnTile(h.world.placement, tile)).toContain(rId);
      }
    }

    // 5. Economy actively circulated taxes, rent, and noble/soldier stipends.
    expect(h.world.economy.salesTaxCollected).toBeGreaterThan(0);
    expect(h.world.economy.rentCollected).toBeGreaterThan(0);
    expect(getI32(h.world.units.columns.wallet, asUnitId(1))).toBeGreaterThan(0);
    expect(getI32(h.world.units.columns.wallet, asUnitId(2))).toBeGreaterThan(0);
  });

  test("auto-activates ledger economy at population >= 25 with 2 completed workshops", () => {
    const raws = createStarterRawRegistry();
    const h = loadDiorama({
      raws,
      layers: [
        [
          "########################",
          "#......................#",
          "#......................#",
          "#......................#",
          "#......................#",
          "#......................#",
          "########################",
        ],
      ],
    });
    h.dispatch({ kind: "SpawnDebugEntity", entityKind: "LOG", x: 1, y: 1, z: 0, count: 10 });
    h.dispatch({ kind: "SpawnDebugEntity", entityKind: "BOULDER", x: 2, y: 1, z: 0, count: 5 });
    h.dispatch({ kind: "PlaceBuilding", workshopCode: "CARPENTER", x: 3, y: 1, z: 0 });
    h.dispatch({ kind: "PlaceBuilding", workshopCode: "MASON", x: 7, y: 1, z: 0 });

    // Spawn 24 citizens first.
    for (let i = 0; i < 24; i++) {
      h.dispatch({
        kind: "SpawnDebugEntity",
        entityKind: "DWARF",
        x: 1 + (i % 20),
        y: 4,
        z: 0,
      });
    }
    h.runTicks(80);
    expect(getU8(h.world.buildings.columns.status, asBuildingId(1))).toBe(BuildingStatus.COMPLETE);
    expect(getU8(h.world.buildings.columns.status, asBuildingId(2))).toBe(BuildingStatus.COMPLETE);
    expect(h.world.economy.policy.enabled).toBe(false);

    // Spawning the 25th citizen triggers EconomyActivated.
    const events = stepWorld(h.world, [
      { kind: "SpawnDebugEntity", entityKind: "DWARF", x: 12, y: 3, z: 0 },
    ]);
    const activated = events.find((e) => e.kind === "EconomyActivated");
    expect(activated).toBeDefined();
    expect(h.world.economy.policy.enabled).toBe(true);
    auditWorldInvariants(h.world);
  });

  test("SDL3 TREASURY screen opens via 'e', renders ledger stats, and emits policy adjustments", () => {
    const raws = createStarterRawRegistry();
    const h = loadDiorama({
      raws,
      layers: [
        [
          "############",
          "#..........#",
          "#..........#",
          "#..........#",
          "#..........#",
          "############",
        ],
      ],
    });
    h.dispatch({ kind: "SpawnDebugEntity", entityKind: "DWARF", x: 2, y: 2, z: 0 });
    h.dispatch({
      kind: "CreateZone",
      role: ZoneRole.BEDROOM,
      x0: 4,
      y0: 1,
      z0: 0,
      x1: 5,
      y1: 2,
      z1: 0,
      initialRent: 20,
    });
    h.runTicks(1);

    const view = createReadonlyWorldView(h.world);
    const snapBuf = createDoubleBufferedSnapshot(12, 6);
    publishSnapshot(snapBuf, view, {
      camX: 0,
      camY: 0,
      camZ: 0,
      paused: false,
      zWatches: [],
    });
    const frame = readSnapshot(snapBuf);
    const tileset = createTilesetManager("data/tilesets/default").current;
    const ui = createClientUiState(0);

    // Open Treasury screen.
    handleKeyInput(ui, { key: "e" }, frame, raws);
    expect(ui.mode).toBe("TREASURY");
    const geom = buildFrameGeometry(frame, ui, tileset, raws);
    expect(geom.uiVertexCount).toBeGreaterThan(0);

    // Toggle row 0 (Economy Active).
    const r0 = handleKeyInput(ui, { key: " " }, frame, raws);
    expect(r0.commands).toEqual([{ kind: "SetEconomyPolicy", enabled: true }]);

    // Move to row 1 (Basic Wage) and increment by +1.
    handleKeyInput(ui, { key: "j" }, frame, raws);
    expect(ui.treasuryCursor).toBe(1);
    const r1 = handleKeyInput(ui, { key: "l" }, frame, raws);
    expect(r1.commands).toEqual([{ kind: "SetEconomyPolicy", basicWage: 5 }]);

    // Exit back to NORMAL.
    handleKeyInput(ui, { key: "Escape" }, frame, raws);
    expect(ui.mode).toBe("NORMAL");
  });
});
