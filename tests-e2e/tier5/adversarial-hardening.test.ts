import { describe, expect, test } from "bun:test";
import { writeFileSync } from "node:fs";
import path from "node:path";
import {
  auditCivInvariants,
  CivFactionId,
  generateCivWorld,
  retireFortressNode,
  stepCivDay,
} from "@adit/civ-core";
import {
  buildFrameGeometry,
  createClientUiState,
  createSoundSenseBridge,
  handleKeyInput,
  handleMouseInput,
  loadTilesetPack,
  parseSoundSenseXml,
} from "@adit/client-sdl";
import {
  createCommandRingBuffer,
  createDoubleBufferedSnapshot,
  createReadonlyWorldView,
  drainCommands,
  encodeSnapshotMetadataSafe,
  publishSnapshot,
  readSnapshot,
  SNAPSHOT_META_BYTES,
  validateCommand,
} from "@adit/protocol";
import {
  asBuildingId,
  asNodeId,
  asStockpileId,
  computeRawsHash,
  createStarterRawRegistry,
  requireCreatureTypeId,
  requireItemTypeId,
  requireMaterialId,
} from "@adit/raws";
import {
  addFriendBond,
  applyIssueFine,
  applyPostImportOrder,
  applySetTradePolicy,
  auditWorldInvariants,
  coordsToIndex,
  deserializeWorld,
  GasType,
  getTileGasDensity,
  getTileGasType,
  getTileShape,
  hashWorld,
  isTileFoulLiquid,
  LiquidKind,
  loadDiorama,
  markWaterPoolFoul,
  serializeWorld,
  setTileGas,
  setTileGeometry,
  setTileLiquid,
  spawnOrMergeItemOnTile,
  spawnUnit,
  stepWorld,
  TileShape,
  UnitFaction,
  ZoneRole,
} from "@adit/sim-core";
import { branchArena, chronicleArena, parseFarmManifest, runArena } from "../../scripts/arena";
import { runArenaCliSubprocess, withTempDir } from "../harness/cli-driver";

/**
 * Strips a specific TLV section tag from a serialized ADIT world binary save.
 * Header layout: magic(4) + schemaVersion(4) + expectedHashHex(16) = 24 bytes,
 * followed by [tag(1:u8) + len(4:u32 LE) + payload(len)]...
 */
function stripSaveSection(bytes: Uint8Array, tagToStrip: number): Uint8Array {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let off = 24;
  const parts: Uint8Array[] = [bytes.slice(0, 24)];
  while (off < bytes.byteLength) {
    const tag = bytes[off] ?? 0;
    const len = view.getUint32(off + 1, true);
    const slice = bytes.slice(off, off + 5 + len);
    off += 5 + len;
    if (tag !== tagToStrip) {
      parts.push(slice);
    }
  }
  const totalLen = parts.reduce((acc, s) => acc + s.byteLength, 0);
  const out = new Uint8Array(totalLen);
  let cur = 0;
  for (const s of parts) {
    out.set(s, cur);
    cur += s.byteLength;
  }
  return out;
}

/**
 * Replaces a specific TLV section's payload in a serialized ADIT world binary save.
 */
function replaceSaveSection(
  bytes: Uint8Array,
  targetTag: number,
  newPayload: Uint8Array,
): Uint8Array {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let off = 24;
  const parts: Uint8Array[] = [bytes.slice(0, 24)];
  while (off < bytes.byteLength) {
    const tag = bytes[off] ?? 0;
    const len = view.getUint32(off + 1, true);
    if (tag === targetTag) {
      const secHeader = new Uint8Array(5);
      secHeader[0] = tag;
      new DataView(secHeader.buffer).setUint32(1, newPayload.byteLength, true);
      parts.push(secHeader, newPayload);
    } else {
      parts.push(bytes.slice(off, off + 5 + len));
    }
    off += 5 + len;
  }
  const totalLen = parts.reduce((acc, p) => acc + p.byteLength, 0);
  const out = new Uint8Array(totalLen);
  let cur = 0;
  for (const p of parts) {
    out.set(p, cur);
    cur += p.byteLength;
  }
  return out;
}

describe("Tier 5 — Adversarial Hardening & Regression Suite", () => {
  test("Bug 1 & 2 (trade.ts): ExecuteTradeManifest blocks uncarried/duplicate imports and enforces CASH coinBudget cap", () => {
    const raws = createStarterRawRegistry();
    const { world } = loadDiorama({
      raws,
      layers: [["########", "#......#", "#......#", "#......#", "#......#", "########"]],
    });

    stepWorld(world, [
      {
        kind: "CreateZone",
        role: ZoneRole.TRADE_ZONE,
        name: "Depot",
        x0: 2,
        y0: 2,
        z0: 0,
        x1: 3,
        y1: 3,
        z1: 0,
      },
      {
        kind: "SpawnCaravanArrival",
        caravanId: 101,
        factionId: 1,
        originNodeId: asNodeId(2),
        ironBars: 3,
        grainPlants: 0,
        timberLogs: 0,
        craftGoods: 0,
        luxuryGoods: 0,
        weapons: 0,
        coinBudget: 10,
      },
    ]);
    world.economy.fortressTreasury = 5000;

    // 1A + 1B: Request uncarried ARTIFACT + duplicate BAR entries exceeding caravan stock (3)
    stepWorld(world, [
      {
        kind: "ExecuteTradeManifest",
        caravanId: 101,
        exportItemIds: [],
        importOffers: [
          { itemCode: "ARTIFACT", count: 2 },
          { itemCode: "BAR", count: 3 },
          { itemCode: "BAR", count: 3 },
        ],
        settleMode: "CASH",
      },
    ]);

    const artifactTypeId = requireItemTypeId(raws, "ARTIFACT");
    const barTypeId = requireItemTypeId(raws, "BAR");
    let artifactCount = 0;
    let barCount = 0;
    for (let id = 1; id < world.items.nextId; id++) {
      if ((world.items.columns.alive[id] ?? 0) === 0) continue;
      const tId = world.items.columns.itemTypeId[id];
      const cnt = world.items.columns.count[id] ?? 0;
      if (tId === artifactTypeId) artifactCount += cnt;
      if (tId === barTypeId) barCount += cnt;
    }
    expect(artifactCount).toBe(0);
    expect(barCount).toBe(3);

    // 2: Spawn caravan with coinBudget = 10; try CASH export worth much more -> must be rejected!
    const goldMat = requireMaterialId(raws, "GOLD");
    const craftType = requireItemTypeId(raws, "CRAFT_GOOD");
    const craftId = spawnOrMergeItemOnTile(world, craftType, goldMat, 1, 2, 2, 0);
    const treasuryBefore = world.economy.fortressTreasury;
    stepWorld(world, [
      {
        kind: "SpawnCaravanArrival",
        caravanId: 102,
        factionId: 1,
        originNodeId: asNodeId(2),
        ironBars: 1,
        grainPlants: 0,
        timberLogs: 0,
        craftGoods: 0,
        luxuryGoods: 0,
        weapons: 0,
        coinBudget: 10,
      },
      {
        kind: "ExecuteTradeManifest",
        caravanId: 102,
        exportItemIds: [craftId],
        importOffers: [],
        settleMode: "CASH",
      },
    ]);
    expect(world.economy.fortressTreasury).toBe(treasuryBefore);
    expect(world.items.columns.alive[craftId]).toBe(1);
    auditWorldInvariants(world);
  });

  test("Bug 3, 4, 11, 13 (hazards.ts): dried foul water pruned, removed seeping barrier does not rupture, rising gas moves <= 1 Z/tick, NaN setTileGas ignored", () => {
    const raws = createStarterRawRegistry();
    const { world } = loadDiorama({
      raws,
      layers: [0, 1, 2, 3, 4].map(() => ["######", "#....#", "#....#", "######"]),
    });

    // Bug 13: setTileGas with NaN does not allocate or activate empty chunk
    setTileGas(world, 2, 2, 1, GasType.FIREDAMP, Number.NaN);
    expect(world.hazards.gasChunks.size).toBe(0);
    expect(world.hazards.activeGasChunks.size).toBe(0);

    // Bug 11: Rising FIREDAMP moves at most 1 Z-level in 1 tick (z=1 -> z=2 only, z=3 & z=4 stay 0)
    setTileGas(world, 2, 2, 1, GasType.FIREDAMP, 200);
    stepWorld(world, []);
    expect(getTileGasType(world, 2, 2, 2)).toBe(GasType.FIREDAMP);
    expect(getTileGasDensity(world, 2, 2, 2)).toBeGreaterThan(0);
    expect(getTileGasDensity(world, 2, 2, 3)).toBe(0);
    expect(getTileGasDensity(world, 2, 2, 4)).toBe(0);

    // Bug 3: Dried/drained foulWaterTiles are pruned and do not infect units
    const foulTile = coordsToIndex(world.grid, 3, 2, 0);
    setTileLiquid(world.grid, 3, 2, 0, 4, LiquidKind.WATER);
    const fouled = markWaterPoolFoul(world, foulTile, []);
    expect(fouled).toBeGreaterThan(0);
    expect(isTileFoulLiquid(world, 3, 2, 0)).toBe(true);
    // Drain tile to depth 0
    setTileLiquid(world.grid, 3, 2, 0, 0, LiquidKind.NONE);
    expect(isTileFoulLiquid(world, 3, 2, 0)).toBe(false);
    const dwarfType = requireCreatureTypeId(raws, "DWARF");
    const uId = spawnUnit(world, dwarfType, 3, 2, 0, undefined, { faction: UnitFaction.CITIZEN });
    const stressBefore = world.units.columns.stress[uId] ?? 0;
    for (let t = 0; t < 25; t++) stepWorld(world, []);
    expect(world.hazards.foulWaterTiles.size).toBe(0);
    expect(world.units.columns.stress[uId]).toBe(stressBefore);

    // Bug 4: Removed seeping barrier before ruptureAtTick cancels cleanly without BarrierRuptured
    const loamMat = requireMaterialId(raws, "LOAM");
    setTileGeometry(world.grid, 2, 1, 0, TileShape.SOLID_WALL, loamMat);
    for (let z = 0; z <= 3; z++) {
      setTileLiquid(world.grid, 1, 1, z, 7, LiquidKind.WATER);
    }
    const barrierIdx = coordsToIndex(world.grid, 2, 1, 0);
    world.hazards.seepingBarriers.set(barrierIdx, {
      headPressure: 4,
      ruptureAtTick: world.tick + 2,
      liquidKind: LiquidKind.WATER,
      sourceTile: coordsToIndex(world.grid, 1, 1, 0),
    });
    // Safely remove the wall before ruptureAtTick
    setTileGeometry(world.grid, 2, 1, 0, TileShape.FLOOR, loamMat);
    const ev1 = stepWorld(world, []);
    const ev2 = stepWorld(world, []);
    const allEvs = [...ev1, ...ev2];
    expect(allEvs.some((e) => e.kind === "BarrierRuptured")).toBe(false);
    expect(world.hazards.seepingBarriers.has(barrierIdx)).toBe(false);
    expect(getTileShape(world.grid, 2, 1, 0)).toBe(TileShape.FLOOR);
    auditWorldInvariants(world);
  });

  test("Bug 8 & 9 (minecarts.ts): shared cartItemId rejected & diagonal stair jumps rejected", () => {
    const raws = createStarterRawRegistry();
    const { world } = loadDiorama({
      raws,
      layers: [0, 1].map(() => ["########", "#......#", "#......#", "#......#", "########"]),
    });

    const ironMat = requireMaterialId(raws, "IRON");
    const placeBay = (workshopCode: string, x: number, y: number, z: number) => {
      const prevNext = world.buildings.nextId;
      stepWorld(world, [{ kind: "PlaceBuilding", workshopCode, x, y, z }]);
      expect(world.buildings.nextId).toBe(prevNext + 1);
      return asBuildingId(prevNext);
    };
    const bayA = placeBay("LOADING_BAY", 1, 1, 0);
    const bayB = placeBay("UNLOADING_BAY", 5, 1, 0);
    const bayC = placeBay("LOADING_BAY", 1, 2, 0);
    const bayD = placeBay("UNLOADING_BAY", 5, 2, 0);
    const minecartType = requireItemTypeId(raws, "MINECART");
    const cartId = spawnOrMergeItemOnTile(world, minecartType, ironMat, 1, 1, 1, 0);

    const track1 = [
      { x: 1, y: 1, z: 0 },
      { x: 2, y: 1, z: 0 },
      { x: 3, y: 1, z: 0 },
      { x: 4, y: 1, z: 0 },
      { x: 5, y: 1, z: 0 },
    ];
    const track2 = [
      { x: 1, y: 2, z: 0 },
      { x: 2, y: 2, z: 0 },
      { x: 3, y: 2, z: 0 },
      { x: 4, y: 2, z: 0 },
      { x: 5, y: 2, z: 0 },
    ];

    stepWorld(world, [
      {
        kind: "CreateMinecartRoute",
        loadingBayId: bayA,
        unloadingBayId: bayB,
        trackTiles: track1,
        itemTypeCode: "BOULDER",
        cartItemId: cartId,
      },
    ]);
    expect(world.minecarts.routes.size).toBe(1);

    // Bug 8: Second route sharing same cartItemId must be rejected
    stepWorld(world, [
      {
        kind: "CreateMinecartRoute",
        loadingBayId: bayC,
        unloadingBayId: bayD,
        trackTiles: track2,
        itemTypeCode: "BOULDER",
        cartItemId: cartId,
      },
    ]);
    expect(world.minecarts.routes.size).toBe(1);

    // Bug 9: Diagonal stair jump (2,3,0 STAIR_UP -> 3,3,1 STAIR_DOWN) must be rejected
    const bayLow = placeBay("LOADING_BAY", 2, 3, 0);
    const bayHigh = placeBay("UNLOADING_BAY", 3, 3, 1);
    const graniteMat = requireMaterialId(raws, "GRANITE");
    setTileGeometry(world.grid, 2, 3, 0, TileShape.STAIR_UP, graniteMat);
    setTileGeometry(world.grid, 3, 3, 1, TileShape.STAIR_DOWN, graniteMat);
    stepWorld(world, [
      {
        kind: "CreateMinecartRoute",
        loadingBayId: bayLow,
        unloadingBayId: bayHigh,
        trackTiles: [
          { x: 2, y: 3, z: 0 },
          { x: 3, y: 3, z: 1 },
        ],
        itemTypeCode: "BOULDER",
      },
    ]);
    expect(world.minecarts.routes.size).toBe(1);

    // Strictly vertical aligned stair (2,3,0 STAIR_UP -> 2,3,1 STAIR_DOWN -> 3,3,1) must succeed
    setTileGeometry(world.grid, 2, 3, 1, TileShape.STAIR_DOWN, graniteMat);
    stepWorld(world, [
      {
        kind: "CreateMinecartRoute",
        loadingBayId: bayLow,
        unloadingBayId: bayHigh,
        trackTiles: [
          { x: 2, y: 3, z: 0 },
          { x: 2, y: 3, z: 1 },
          { x: 3, y: 3, z: 1 },
        ],
        itemTypeCode: "BOULDER",
      },
    ]);
    expect(world.minecarts.routes.size).toBe(2);
    auditWorldInvariants(world);
  });

  test("Bug 13 (direct-API NaN guards): trade, justice, and social reject NaN inputs cleanly", () => {
    const raws = createStarterRawRegistry();
    const { world } = loadDiorama({
      raws,
      layers: [["#####", "#...#", "#...#", "#####"]],
    });
    const dwarfType = requireCreatureTypeId(raws, "DWARF");
    const u1 = spawnUnit(world, dwarfType, 1, 1, 0, undefined, { faction: UnitFaction.CITIZEN });
    const u2 = spawnUnit(world, dwarfType, 2, 1, 0, undefined, { faction: UnitFaction.CITIZEN });

    applySetTradePolicy(world, "BAR", Number.NaN, 10, 50, true);
    expect(world.trade.policiesByClass.size).toBe(0);

    const orderId = applyPostImportOrder(world, "BAR", Number.NaN, 50, 1000, []);
    expect(orderId).toBe(0);
    expect(world.trade.importOrders.length).toBe(0);

    expect(applyIssueFine(world, u1, Number.NaN, "NaN fine", undefined, [])).toBe(false);
    expect(world.justice.recordsByUnit.size).toBe(0);

    expect(addFriendBond(world, u1, u2, Number.NaN)).toBe(false);
    auditWorldInvariants(world);
  });

  test("Bug 7 & 12 (persistence.ts): EMBARK_AND_ANNOUNCEMENTS hashed & required, HAZARDS/MINECARTS bounds enforced", () => {
    const raws = createStarterRawRegistry();
    const { world } = loadDiorama({
      raws,
      layers: [["#####", "#...#", "#...#", "#####"]],
    });
    const hashBefore = hashWorld(world);
    world.announcements.push({
      id: world.nextAnnouncementId++,
      tick: world.tick,
      severity: "WARN",
      category: "TEST",
      text: "Test announcement",
    });
    const hashAfter = hashWorld(world);
    expect(hashAfter).not.toBe(hashBefore);

    const saved = serializeWorld(world);
    // Bug 7: Stripping section 33 (EMBARK_AND_ANNOUNCEMENTS) must throw on v12 save
    const stripped = stripSaveSection(saved, 33);
    expect(() => deserializeWorld(stripped, raws)).toThrow(/EMBARK_AND_ANNOUNCEMENTS/);

    // Bug 12a: Out-of-bounds offset in HAZARDS gas chunk must throw
    const badHazards = new Uint8Array(4 * 5 + 2);
    const hv = new DataView(badHazards.buffer);
    hv.setUint32(0, 0, true); // activeGasCount = 0
    hv.setUint32(4, 1, true); // gasChunkCount = 1
    hv.setUint32(8, 0, true); // ci = 0
    hv.setUint32(12, 1, true); // nonZeroCount = 1
    hv.setUint32(16, 999999, true); // off >= CHUNK_VOLUME
    badHazards[20] = 1; // gType
    badHazards[21] = 10; // gDensity
    const tamperedHazards = replaceSaveSection(saved, 29, badHazards);
    expect(() => deserializeWorld(tamperedHazards, raws)).toThrow(/Invalid HAZARDS gas offset/);

    // Bug 12b: Out-of-bounds track tileIndex in MINECARTS must throw
    const badMinecarts = new Uint8Array(64);
    const mv = new DataView(badMinecarts.buffer);
    let p = 0;
    mv.setUint32(p, 2, true);
    p += 4; // nextRouteId
    mv.setUint32(p, 1, true);
    p += 4; // routeCount
    mv.setUint32(p, 1, true);
    p += 4; // routeId
    mv.setUint32(p, 1, true);
    p += 4; // loadingBayId
    mv.setUint32(p, 2, true);
    p += 4; // unloadingBayId
    mv.setUint32(p, 1, true);
    p += 4; // itemTypeId
    mv.setUint32(p, 0, true);
    p += 4; // itemTypeCode len = 0
    badMinecarts[p] = 0;
    p += 1; // powered
    mv.setUint32(p, 2, true);
    p += 4; // ticksPerTile
    mv.setUint32(p, 30, true);
    p += 4; // cartCapacity
    mv.setUint32(p, 0, true);
    p += 4; // cartItemId
    mv.setUint32(p, 0, true);
    p += 4; // cursorIndex
    badMinecarts[p] = 0;
    p += 1; // phase
    mv.setUint32(p, 0, true);
    p += 4; // tickCooldown
    mv.setUint32(p, 0, true);
    p += 4; // totalDelivered
    mv.setUint32(p, 1, true);
    p += 4; // trackLen = 1
    mv.setUint32(p, 999999, true);
    p += 4; // tileIdx >= tileCount
    const tamperedMinecarts = replaceSaveSection(saved, 32, badMinecarts.slice(0, p));
    expect(() => deserializeWorld(tamperedMinecarts, raws)).toThrow(
      /Invalid MINECARTS track tileIndex/,
    );
  });

  test("Bug 5, 6, 10, 13 (civ-core/sim.ts): Int32 saturation, ExpeditionDispatched bounds, retireFortressNode validation, and NaN guards", () => {
    const civ = generateCivWorld({ seed: 777, nodeCount: 40 });
    const targetNode = asNodeId(civ.fortressNodeId === 1 ? 2 : 1);

    // Bug 5: InvestCivicProject saturates at Int32 max without negative wrap-around
    stepCivDay(civ, [
      {
        kind: "InvestCivicProject",
        nodeId: targetNode,
        targetBucket: "SUBSISTENCE",
        amount: 2_147_483_647,
      },
    ]);
    expect(civ.nodes.subsistenceBucket[targetNode]).toBe(0x7fffffff);
    auditCivInvariants(civ);

    // Bug 6: ExpeditionDispatched with invalid targetNodeId does not pollute playerKnowledgeByNode
    const invalidNode = asNodeId(9999);
    stepCivDay(civ, [
      {
        kind: "ExpeditionDispatched",
        mission: "SCOUT",
        targetNodeId: invalidNode,
        squadSize: 3,
      },
    ]);
    for (let d = 0; d < 6; d++) stepCivDay(civ, []);
    expect(civ.playerKnowledgeByNode.has(invalidNode)).toBe(false);
    auditCivInvariants(civ);

    // Bug 10: retireFortressNode rejects out-of-bounds nextSiteNodeId without mutating fortressNodeId
    const origFort = civ.fortressNodeId;
    expect(() =>
      retireFortressNode(civ, { nextSiteNodeId: asNodeId(9999), nextFortName: "BadFort" }),
    ).toThrow(RangeError);
    expect(civ.fortressNodeId).toBe(origFort);
    auditCivInvariants(civ);

    // Bug 13: NaN commands do not corrupt stocks/buckets/orders/standing
    const ironBefore = civ.nodes.ironStock[targetNode] ?? 0;
    const subBefore = civ.nodes.subsistenceBucket[targetNode] ?? 0;
    stepCivDay(civ, [
      {
        kind: "CaravanDeparted",
        factionId: CivFactionId.DWARF,
        targetNodeId: targetNode,
        exportedGoods: { IRON: Number.NaN },
        importedValue: 0,
        vaultCoinsPaid: 0,
      },
      {
        kind: "InvestCivicProject",
        nodeId: targetNode,
        targetBucket: "SUBSISTENCE",
        amount: Number.NaN,
      },
      {
        kind: "SponsorFrontierMine",
        nodeId: targetNode,
        picksDelivered: Number.NaN,
        drinkDelivered: 5,
      },
      {
        kind: "PostCivImportOrder",
        commodity: "IRON",
        quantity: Number.NaN,
        premiumPct: 20,
      },
      {
        kind: "ReligiousStandingSignal",
        reliquaryCount: Number.NaN,
        desecrationCount: 0,
        hellCultActive: false,
      },
    ]);
    expect(civ.nodes.ironStock[targetNode]).toBeGreaterThanOrEqual(ironBefore);
    expect(civ.nodes.subsistenceBucket[targetNode]).toBeGreaterThanOrEqual(subBefore);
    expect(civ.importOrders.length).toBe(0);
    expect(Number.isFinite(civ.religiousStanding.reliquaryCount)).toBe(true);
    auditCivInvariants(civ);
  });

  test("Bug 15 (worker-bus.ts): drainCommands handles corrupted/truncated frames, readSnapshot validates metadata, publishSnapshot guards NaN cam", () => {
    // 15a: drainCommands with 0xffffffff length does not throw RangeError
    const ring1 = createCommandRingBuffer(128);
    ring1.payload[0] = 0xff;
    ring1.payload[1] = 0xff;
    ring1.payload[2] = 0xff;
    ring1.payload[3] = 0xff;
    Atomics.store(ring1.header, 0, 8);
    Atomics.store(ring1.header, 1, 0);
    expect(drainCommands(ring1)).toEqual([]);
    expect(Atomics.load(ring1.header, 1)).toBe(8);

    // 15b: drainCommands with truncated frame (len=100 > remaining=6) terminates immediately without hanging
    const ring2 = createCommandRingBuffer(128);
    ring2.payload[0] = 100;
    ring2.payload[1] = 0;
    ring2.payload[2] = 0;
    ring2.payload[3] = 0;
    Atomics.store(ring2.header, 0, 6);
    Atomics.store(ring2.header, 1, 0);
    expect(drainCommands(ring2)).toEqual([]);
    expect(Atomics.load(ring2.header, 1)).toBe(6);

    // 15c: readSnapshot with "{}" / "null" / "123" returns valid fallback so buildFrameGeometry renders cleanly
    const raws = createStarterRawRegistry();
    const { world } = loadDiorama({
      raws,
      layers: [["#####", "#...#", "#...#", "#####"]],
    });
    const snapBuf = createDoubleBufferedSnapshot(8, 8);
    const view = createReadonlyWorldView(world);

    // 15d: publishSnapshot with NaN camera coordinates does not throw
    expect(() =>
      publishSnapshot(snapBuf, view, {
        camX: Number.NaN,
        camY: Number.NaN,
        camZ: Number.NaN,
        paused: false,
      }),
    ).not.toThrow();

    const front = Atomics.load(snapBuf.header, 0);
    const slotBase = 8 * 4 + front * snapBuf.slotByteStride;
    const metaLenOffsetBytes = Atomics.load(snapBuf.header, 6);
    const assetsDir = path.resolve(import.meta.dir, "..", "..", "data", "assets");
    const tileset = loadTilesetPack(assetsDir);
    const ui = createClientUiState();

    for (const badJson of ["{}", "null", "123"]) {
      const encoded = new TextEncoder().encode(badJson);
      new Uint32Array(snapBuf.sab, slotBase + metaLenOffsetBytes, 1)[0] = encoded.byteLength;
      new Uint8Array(snapBuf.sab, slotBase + metaLenOffsetBytes + 4, SNAPSHOT_META_BYTES).set(
        encoded,
      );
      const frame = readSnapshot(snapBuf);
      expect(Array.isArray(frame.meta.announcements)).toBe(true);
      expect(Array.isArray(frame.meta.units)).toBe(true);
      expect(() => buildFrameGeometry(frame, ui, tileset, raws)).not.toThrow();
    }

    // 15e: encodeSnapshotMetadataSafe respects maxBytes < 2
    const validFrame = readSnapshot(snapBuf);
    expect(encodeSnapshotMetadataSafe(validFrame.meta, 1).byteLength).toBeLessThanOrEqual(1);
  });

  test("Bug 16 (protocol/index.ts): validateCommand rejects all 8 malformed payloads", () => {
    const malformedPayloads: readonly unknown[] = [
      // 1. SpawnCaravanArrival negative cargo
      {
        kind: "SpawnCaravanArrival",
        caravanId: 1,
        factionId: 1,
        originNodeId: 2,
        ironBars: -10,
        grainPlants: 0,
        timberLogs: 0,
        craftGoods: 0,
        luxuryGoods: 0,
        weapons: 0,
        coinBudget: 100,
      },
      // 2. SpawnCaravanArrival negative coinBudget
      {
        kind: "SpawnCaravanArrival",
        caravanId: 1,
        factionId: 1,
        originNodeId: 2,
        ironBars: 1,
        grainPlants: 0,
        timberLogs: 0,
        craftGoods: 0,
        luxuryGoods: 0,
        weapons: 0,
        coinBudget: -500,
      },
      // 3. ReceiveExpeditionReturn negative cargo
      {
        kind: "ReceiveExpeditionReturn",
        expeditionId: 1,
        targetNodeId: 2,
        ironOre: -5,
        timberLogs: 0,
        grainPlants: 0,
        roughGems: 0,
        craftGoods: 0,
      },
      // 4. SetEconomyPolicy salesTaxBps > 10000
      { kind: "SetEconomyPolicy", salesTaxBps: 50000 },
      // 5. CreateMinecartRoute self-loop & negative coords
      {
        kind: "CreateMinecartRoute",
        loadingBayId: 1,
        unloadingBayId: 1,
        itemTypeCode: "BOULDER",
        trackTiles: [
          { x: 1, y: 1, z: 0 },
          { x: 2, y: 1, z: 0 },
        ],
      },
      {
        kind: "CreateMinecartRoute",
        loadingBayId: 1,
        unloadingBayId: 2,
        itemTypeCode: "BOULDER",
        trackTiles: [
          { x: -1, y: 0, z: 0 },
          { x: 0, y: 0, z: 0 },
        ],
      },
      // 6. SetItemStockFlags missing target or partial box
      { kind: "SetItemStockFlags", flags: 1, mode: "SET" },
      { kind: "SetItemStockFlags", x0: 1, y0: 1, flags: 1, mode: "SET" },
      // 7. AddWorkOrder empty itemCode in condition
      {
        kind: "AddWorkOrder",
        reactionCode: "MAKE_CHARCOAL",
        batchSize: 5,
        conditions: [{ itemCode: "", op: "LT", threshold: 5 }],
      },
      // 8. SetStockpileFlags out-of-range flags
      { kind: "SetStockpileFlags", stockpileId: 1, flags: 999999 },
    ];

    for (const payload of malformedPayloads) {
      expect(() => validateCommand(payload)).toThrow();
    }
  });

  test("Bug 14 & 17 (ui.ts & soundsense.ts): TRADE nav/filter, BUILD 0-match filter, WHEEL deltaY=0, SoundSense backward tick & negative XML", () => {
    const raws = createStarterRawRegistry();
    const { world } = loadDiorama({
      raws,
      layers: [["########", "#......#", "#......#", "########"]],
    });
    stepWorld(world, [
      {
        kind: "CreateZone",
        role: ZoneRole.TRADE_ZONE,
        name: "Depot",
        x0: 1,
        y0: 1,
        z0: 0,
        x1: 2,
        y1: 2,
        z1: 0,
      },
      {
        kind: "SpawnCaravanArrival",
        caravanId: 77,
        factionId: 1,
        originNodeId: asNodeId(2),
        ironBars: 5,
        grainPlants: 5,
        timberLogs: 5,
        craftGoods: 0,
        luxuryGoods: 0,
        weapons: 0,
        coinBudget: 500,
      },
    ]);
    const ironMat = requireMaterialId(raws, "IRON");
    const craftType = requireItemTypeId(raws, "CRAFT_GOOD");
    spawnOrMergeItemOnTile(world, craftType, ironMat, 1, 1, 1, 0);
    spawnOrMergeItemOnTile(world, craftType, ironMat, 1, 2, 1, 0);
    spawnOrMergeItemOnTile(world, craftType, ironMat, 1, 1, 2, 0);
    stepWorld(world, [
      {
        kind: "CreateStockpile",
        preset: "ALL",
        x0: 1,
        y0: 1,
        z0: 0,
        x1: 2,
        y1: 2,
        z1: 0,
      },
      {
        kind: "SetStockpileFlags",
        stockpileId: asStockpileId(world.stockpiles.nextId),
        flags: 1,
        mode: "SET",
      },
      {
        kind: "PlaceBuilding",
        workshopCode: "FLOODGATE",
        x: 4,
        y: 1,
        z: 0,
      },
    ]);

    const snapBuf = createDoubleBufferedSnapshot(8, 8);
    publishSnapshot(snapBuf, createReadonlyWorldView(world), {
      camX: 0,
      camY: 0,
      camZ: 0,
      paused: false,
    });
    const frame = readSnapshot(snapBuf);

    // 14a: TRADE mode j/ArrowDown moves list cursor without panning map; "/" filter captures h/j/k/l
    const ui = createClientUiState();
    ui.cursorX = 3;
    ui.cursorY = 3;
    handleKeyInput(ui, { key: "t" }, frame, raws);
    expect(ui.mode).toBe("TRADE");
    handleKeyInput(ui, { key: "j" }, frame, raws);
    expect(ui.tradeExportList?.cursor).toBe(1);
    expect(ui.cursorX).toBe(3);
    expect(ui.cursorY).toBe(3);
    handleKeyInput(ui, { key: "ArrowDown" }, frame, raws);
    expect(ui.tradeExportList?.cursor).toBe(2);
    expect(ui.cursorY).toBe(3);

    handleKeyInput(ui, { key: "/" }, frame, raws);
    for (const ch of "block") {
      handleKeyInput(ui, { key: ch }, frame, raws);
    }
    expect(ui.tradeExportList?.filterQuery).toBe("block");
    expect(ui.cursorX).toBe(3);
    expect(ui.cursorY).toBe(3);
    handleKeyInput(ui, { key: "Escape" }, frame, raws); // exit filter
    expect(ui.mode).toBe("TRADE");
    handleKeyInput(ui, { key: "Escape" }, frame, raws); // exit TRADE
    expect(ui.mode).toBe("NORMAL");

    // 14b: BUILD mode 0-match filter keeps activeList open on Enter
    handleKeyInput(ui, { key: "b" }, frame, raws);
    handleKeyInput(ui, { key: "/" }, frame, raws);
    for (const ch of "zzzzz") {
      handleKeyInput(ui, { key: ch }, frame, raws);
    }
    handleKeyInput(ui, { key: "Enter" }, frame, raws); // close filter
    handleKeyInput(ui, { key: "Enter" }, frame, raws); // attempt select with 0 matches
    expect(ui.activeList).not.toBeNull();
    expect(ui.statusMessage).toBe("No matching building");
    handleKeyInput(ui, { key: "Escape" }, frame, raws);

    // 14c: Mouse WHEEL with deltaY === 0 does not move cameraZ
    const zBefore = ui.cameraZ;
    const wheelRes = handleMouseInput(
      ui,
      { kind: "WHEEL", pixelX: 18, pixelY: 18, deltaY: 0 },
      18,
      frame,
      raws,
    );
    expect(ui.cameraZ).toBe(zBefore);
    expect(wheelRes.actions.length).toBe(0);

    // 14d: QUERY mode `l` over a FLOODGATE emits SetBuildingActive without panning ui.cursorX
    ui.cursorX = 4;
    ui.cursorY = 1;
    handleKeyInput(ui, { key: "q" }, frame, raws);
    expect(ui.mode).toBe("QUERY");
    expect(ui.activeList).toBeNull();
    const toggleRes = handleKeyInput(ui, { key: "l" }, frame, raws);
    expect(ui.cursorX).toBe(4);
    expect(toggleRes.commands.length).toBe(1);
    const toggleCmd = toggleRes.commands[0];
    expect(toggleCmd?.kind).toBe("SetBuildingActive");
    if (toggleCmd?.kind === "SetBuildingActive") {
      expect(toggleCmd.buildingId).toBeGreaterThan(0);
      expect(toggleCmd.active).toBe(true);
    }
    handleKeyInput(ui, { key: "Escape" }, frame, raws);
    expect(ui.mode).toBe("NORMAL");

    // 17: SoundSense backward tick jump does not mute & negative XML attrs clamped to >= 0
    const pack = parseSoundSenseXml(
      `<sounds><sound logPattern="mined" channel="dig" playbackThreshold="-10" delay="-50"><soundFile fileName="dig.wav" /></sound></sounds>`,
    );
    expect(pack.rules[0]?.playbackThreshold).toBe(0);
    expect(pack.rules[0]?.delayMs).toBe(0);
    const bridge = createSoundSenseBridge(pack);
    expect(bridge.processLogLine("mined stone", 100).length).toBe(1);
    expect(bridge.processLogLine("mined stone", 50).length).toBe(1);
  });

  test("Bug 18a (scripts/arena.ts): nested branchArena parity, parseFarmManifest error paths, and chronicleArena season_hashes mismatch", () => {
    const raws = createStarterRawRegistry();
    const rawsHash = computeRawsHash(raws);

    // 18a: Nested branchArena baseline hash must match runArena on an already-branched manifest
    const branchedManifest = parseFarmManifest(
      [
        `engine_commit = "tier5"`,
        `raws_hash = "${rawsHash}"`,
        `world_seed = "4242"`,
        `embark_size = [32, 32, 32]`,
        `governor = "PARANOID_BUNKER"`,
        `branch_from_governor = "STRIP_MINING_BOOMTOWN"`,
        `branch_at_tick = 10`,
        `stop_tick = 20`,
        `season_hashes = []`,
        `dwarf_count = 7`,
        `macro_interval = 10`,
        `aquifer = false`,
        "",
      ].join("\n"),
    );
    const directRun = runArena(branchedManifest);
    const nestedBranch = branchArena(branchedManifest, {
      atTick: 15,
      governor: "LUXURY_TRADE_HUB",
    });
    expect(nestedBranch.baseline.finalHash).toBe(directRun.finalHash);

    // Untested parseFarmManifest error paths
    expect(() =>
      parseFarmManifest(
        [
          `engine_commit = "tier5"`,
          `raws_hash = "${rawsHash}"`,
          `world_seed = "4242"`,
          `embark_size = [32, 32, 32]`,
          `governor = "PARANOID_BUNKER"`,
          `branch_at_tick = 10`,
          `stop_tick = 20`,
          `season_hashes = []`,
        ].join("\n"),
      ),
    ).toThrow();
    expect(() => parseFarmManifest(`[nested]\nworld_seed = "1"\n`)).toThrow();
    expect(() =>
      parseFarmManifest(
        [
          `engine_commit = "tier5"`,
          `raws_hash = "${rawsHash}"`,
          `world_seed = "18446744073709551616"`,
          `embark_size = [32, 32, 32]`,
          `governor = "PARANOID_BUNKER"`,
          `stop_tick = 20`,
          `season_hashes = []`,
        ].join("\n"),
      ),
    ).toThrow();

    // chronicleArena rejects mismatched season_hashes
    const badSeasonManifest = parseFarmManifest(
      [
        `engine_commit = "tier5"`,
        `raws_hash = "${rawsHash}"`,
        `world_seed = "4242"`,
        `embark_size = [32, 32, 32]`,
        `governor = "PARANOID_BUNKER"`,
        `stop_tick = 25200`,
        `season_hashes = ["0000000000000000"]`,
        `dwarf_count = 7`,
        `aquifer = false`,
      ].join("\n"),
    );
    expect(() =>
      chronicleArena({ ...badSeasonManifest, stop_tick: 10 }, { allowHashMismatch: false }),
    ).toThrow(/season_hashes mismatch/);
  }, 20_000);

  test("Bug 18b (Arena CLI error paths): --out= pre-sim validation, --audit-every=0, and branch missing --governor", () => {
    const raws = createStarterRawRegistry();
    const rawsHash = computeRawsHash(raws);

    // CLI error paths (18b: --out= empty rejected before sim, --audit-every=0, missing --governor)
    withTempDir("adit-tier5-arena-cli-", (dir) => {
      const farmPath = path.join(dir, "tiny.toml");
      writeFileSync(
        farmPath,
        [
          `engine_commit = "tier5"`,
          `raws_hash = "${rawsHash}"`,
          `world_seed = "4242"`,
          `embark_size = [32, 32, 32]`,
          `governor = "PARANOID_BUNKER"`,
          `stop_tick = 25200`,
          `season_hashes = []`,
          `dwarf_count = 7`,
          `aquifer = false`,
          "",
        ].join("\n"),
        "utf8",
      );

      // 18b: --out= fails immediately (without running 25,200 ticks)
      const outRes = runArenaCliSubprocess(["run", farmPath, "--out="]);
      expect(outRes.exitCode).not.toBe(0);
      expect(outRes.stderr).toMatch(/--out/);

      // --audit-every=0 rejected
      const auditRes = runArenaCliSubprocess(["run", farmPath, "--audit-every=0"]);
      expect(auditRes.exitCode).not.toBe(0);

      // branch missing --governor rejected
      const branchRes = runArenaCliSubprocess(["branch", farmPath, "--at-tick=10"]);
      expect(branchRes.exitCode).not.toBe(0);
    });
  }, 20_000);
});
