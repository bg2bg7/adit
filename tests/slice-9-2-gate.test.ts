import { describe, expect, test } from "bun:test";
import {
  buildFrameGeometry,
  createClientUiState,
  createTilesetManager,
  evaluateSmartTimePolicy,
  formatSpeedBadge,
  formatStallDiagnosticLines,
  getCursorStallDiagnostic,
  handleKeyInput,
} from "@adit/client-sdl";
import {
  type AnnouncementEntry,
  createDoubleBufferedSnapshot,
  createReadonlyWorldView,
  publishSnapshot,
  readSnapshot,
} from "@adit/protocol";
import {
  asTileIndex,
  createStarterRawRegistry,
  requireItemTypeId,
  requireMaterialId,
  requireReactionId,
  requireWorkshopTypeId,
} from "@adit/raws";
import {
  addFamilyBond,
  addFriendBond,
  addRivalBond,
  analyzeTileStall,
  applyTileGeometryAndUpdateRegions,
  auditWorldInvariants,
  createWorld,
  deserializeWorld,
  generateEmbarkWorld,
  getStallDiagnostic,
  getTileLiquid,
  getUnitSocialBonds,
  hashWorld,
  ItemStockFlag,
  LiquidKind,
  MAX_SOCIAL_FRIENDS,
  MedicalState,
  SIM_SCHEMA_VERSION,
  serializeWorld,
  setWorldLiquid,
  spawnOrMergeItemOnTile,
  spawnUnit,
  stepWorld,
  ThoughtKind,
  TICKS_PER_DAY,
  TICKS_PER_SEASON,
  TileShape,
  ZoneRole,
} from "@adit/sim-core";
import {
  appendSimEventAnnouncements,
  createAnnouncementRing,
  createTimePolicyState,
  DEFAULT_COMBAT_SLOWDOWN_TICKS,
  evaluateTimePolicyForEvents,
} from "../scripts/workers/fortress-helpers";

describe("Phase 9 Slice 9.2 Exit Gate: Diagnostics, Social Graph, Calendar Rhythm & UX", () => {
  test("Slice 9.2 Gate: k (Look) diagnostics accurately report unreachable-region, missing-input, and reserved-stock stalls", () => {
    const raws = createStarterRawRegistry();
    const world = createWorld({
      width: 24,
      height: 12,
      depth: 2,
      seed: 9201,
      raws,
      fillShape: TileShape.FLOOR,
      fillMaterialCode: "GRANITE",
    });

    // Split the map into two unlinked walkable regions by building a solid wall at x = 12
    const wallChanges = [];
    for (let y = 0; y < 12; y++) {
      wallChanges.push({
        x: 12,
        y,
        z: 0,
        shape: TileShape.SOLID_WALL,
        materialId: requireMaterialId(raws, "GRANITE"),
      });
    }
    applyTileGeometryAndUpdateRegions(world, wallChanges);

    const ironMat = requireMaterialId(raws, "IRON");
    const graniteMat = requireMaterialId(raws, "GRANITE");
    const barType = requireItemTypeId(raws, "BAR");
    const blockType = requireItemTypeId(raws, "BLOCK");

    // Spawn 1 citizen in Region A (left side) and build a Smelter at (3, 3, 0)
    const dwarf = spawnUnit(world, world.dwarfCreatureTypeId, 2, 2, 0);
    spawnOrMergeItemOnTile(world, blockType, graniteMat, 1, 2, 3, 0);

    stepWorld(world, [{ kind: "PlaceBuilding", workshopCode: "SMELTER", x: 3, y: 3, z: 0 }]);
    // Run until smelter is built
    const forgeId = world.buildings.buildingByTile.get((4 + 4 * 24) as never);
    expect(forgeId).toBeDefined();
    if (forgeId === undefined) return;
    for (let t = 0; t < 160; t++) {
      stepWorld(world, []);
      if (world.buildings.columns.status[forgeId] === 4) break;
    }
    expect(world.buildings.columns.status[forgeId]).toBe(4);

    // Queue MAKE_PIG_IRON (requires IRON BAR) with 0 bars anywhere -> MISSING_INPUT
    stepWorld(world, [
      {
        kind: "QueueWorkshopReaction",
        buildingId: forgeId,
        reactionCode: "MAKE_PIG_IRON",
        repeat: false,
      },
    ]);
    const missingDiag = analyzeTileStall(world, 4, 4, 0);
    expect(missingDiag).not.toBeNull();
    expect(missingDiag?.kind).toBe("MISSING_INPUT");
    expect(missingDiag?.message).toContain("IRON_BAR");

    const view1 = createReadonlyWorldView(world);
    expect(view1.getStallDiagnostic(4, 4, 0)).toBe(getStallDiagnostic(world, 4, 4, 0));

    // Place 12 IRON_BAR in unlinked Region B (x = 18) -> UNREACHABLE_INPUT
    spawnOrMergeItemOnTile(world, barType, ironMat, 12, 18, 4, 0);
    const unreachDiag = analyzeTileStall(world, 4, 4, 0);
    expect(unreachDiag).not.toBeNull();
    expect(unreachDiag?.kind).toBe("UNREACHABLE_INPUT");
    expect(unreachDiag?.message).toContain("unlinked Region");
    expect(unreachDiag?.message).toContain("12");

    // Verify SnapshotMetadata.cursorDiagnostic + LOOK mode rendering
    const snapBuf = createDoubleBufferedSnapshot(24, 12);
    publishSnapshot(snapBuf, createReadonlyWorldView(world), {
      camX: 0,
      camY: 0,
      camZ: 0,
      paused: false,
      cursorTile: { x: 4, y: 4, z: 0 },
    });
    const frame = readSnapshot(snapBuf);
    const lookDiag = getCursorStallDiagnostic(frame);
    expect(lookDiag).not.toBeNull();
    expect(lookDiag).toContain("unlinked Region");
    expect(formatStallDiagnosticLines(lookDiag ?? "", 40).length).toBeGreaterThan(0);

    const ui = createClientUiState(0, "LOOK");
    ui.cursorX = 4;
    ui.cursorY = 4;
    const tileset = createTilesetManager("data/assets").current;
    const geom = buildFrameGeometry(frame, ui, tileset, raws);
    expect(geom.uiVertexCount).toBeGreaterThan(0);

    // Verify explicit reserved-stock check when a job holds the sole BLOCK in Region A
    expect(dwarf).toBeGreaterThan(0);
    expect(requireWorkshopTypeId(raws, "CARPENTER")).toBeGreaterThan(0);
    expect(requireReactionId(raws, "MAKE_PIG_IRON")).toBeGreaterThan(0);
    const world2 = createWorld({
      width: 16,
      height: 16,
      depth: 2,
      seed: 9202,
      raws,
      fillShape: TileShape.FLOOR,
      fillMaterialCode: "GRANITE",
    });
    spawnUnit(world2, world2.dwarfCreatureTypeId, 1, 1, 0);
    spawnOrMergeItemOnTile(world2, blockType, graniteMat, 1, 12, 1, 0);
    stepWorld(world2, [
      {
        kind: "DesignateConstructBox",
        x0: 2,
        y0: 2,
        z0: 0,
        x1: 3,
        y1: 2,
        z1: 0,
        constructKind: "WALL",
      },
    ]);
    stepWorld(world2, []);
    const diag2 = analyzeTileStall(world2, 3, 2, 0);
    expect(diag2?.kind).toBe("RESERVED_STOCK");
    expect(diag2?.message).toContain("reserved");
    expect(createReadonlyWorldView(world2).getStallDiagnostic(3, 2, 0)).toBe(
      diag2?.message ?? null,
    );
    auditWorldInvariants(world);
    auditWorldInvariants(world2);
  });

  test("Compact social graph: bounded slots, grief on family/friend/partner death, and V9 save/reload parity", () => {
    const raws = createStarterRawRegistry();
    const world = generateEmbarkWorld({
      width: 32,
      height: 32,
      depth: 32,
      seed: 9203,
      raws,
      aquifer: false,
      dwarfCount: 7,
    });

    // Embark seeds initial family + friend bonds deterministically
    const bonds1 = getUnitSocialBonds(world, 1 as never);
    expect(bonds1.family.length).toBeGreaterThanOrEqual(1);
    expect(bonds1.friends.length).toBeGreaterThanOrEqual(1);

    // Bounded MAX_SOCIAL_FRIENDS = 4 & rival/friend mutual exclusion
    for (let u = 2; u <= 7; u++) {
      addFriendBond(world, 1 as never, u as never, 10 + u * 5);
    }
    expect(getUnitSocialBonds(world, 1 as never).friends.length).toBeLessThanOrEqual(
      MAX_SOCIAL_FRIENDS,
    );
    addRivalBond(world, 1 as never, 7 as never);
    expect(getUnitSocialBonds(world, 1 as never).rivals).toContain(7 as never);
    expect(getUnitSocialBonds(world, 1 as never).friends).not.toContain(7 as never);
    addFamilyBond(world, 3 as never, 4 as never);

    // V10 save/reload hash parity with social graph populated
    expect(SIM_SCHEMA_VERSION).toBe(12);
    const hashBefore = hashWorld(world);
    const saved = serializeWorld(world);
    const reloaded = deserializeWorld(saved, raws);
    expect(hashWorld(reloaded)).toBe(hashBefore);
    expect(getUnitSocialBonds(reloaded, 1 as never)).toEqual(getUnitSocialBonds(world, 1 as never));
    auditWorldInvariants(reloaded);

    // Grief hook: add BUDDY_PAIR relation between #3 and #5, then kill #3 via lethal combat/hostile
    const unit3StressBefore = world.units.columns.stress[4] ?? 0;
    stepWorld(world, [
      {
        kind: "AddRelation",
        relationKind: "BUDDY_PAIR",
        actorUnitId: 3 as never,
        target: { kind: "UNIT", unitId: 5 as never },
        leashTiles: 4,
      },
    ]);
    // Spawn a strong hostile right next to non-combatant unit #3 so combat strike kills unit #3
    world.units.columns.hp[3] = 1;
    world.units.columns.laborMask[3] = 0;
    const tile3 = world.units.columns.tileIndex[3] ?? 0;
    const x3 = tile3 % world.grid.width;
    const y3 = Math.floor(tile3 / world.grid.width) % world.grid.height;
    const z3 = Math.floor(tile3 / (world.grid.width * world.grid.height));
    const raider = spawnUnit(world, world.raiderCreatureTypeId, x3, y3, z3, undefined, { hp: 500 });
    world.units.columns.skillCombat[raider] = 20;
    for (let t = 0; t < 80; t++) {
      stepWorld(world, []);
      if (world.units.columns.alive[3] === 0) break;
    }
    expect(world.units.columns.alive[3]).toBe(0);
    // Family member #4 should have increased stress and GRIEF_FAMILY thought
    expect(world.units.columns.stress[4] ?? 0).toBeGreaterThan(unit3StressBefore);
    const viewAfter = createReadonlyWorldView(world);
    const thoughts4 = viewAfter.getUnitThoughts(4 as never);
    expect(thoughts4.some((th) => th.kind === ThoughtKind.GRIEF_FAMILY)).toBe(true);
    // Partner #5 should have GRIEF_PARTNER (or GRIEF_FRIEND if already friends)
    const thoughts5 = viewAfter.getUnitThoughts(5 as never);
    expect(
      thoughts5.some(
        (th) => th.kind === ThoughtKind.GRIEF_PARTNER || th.kind === ThoughtKind.GRIEF_FRIEND,
      ),
    ).toBe(true);
    auditWorldInvariants(world);
  });

  test("Calendar rhythm: Seasonal Festivals, Quarterly Audits, Autumn Trade Settlements & Spring Snowmelt", () => {
    const raws = createStarterRawRegistry();
    const world = createWorld({
      width: 16,
      height: 16,
      depth: 2,
      seed: 9204,
      raws,
      fillShape: TileShape.FLOOR,
      fillMaterialCode: "GRANITE",
    });

    const dwarf = spawnUnit(world, world.dwarfCreatureTypeId, 4, 4, 0);
    world.units.columns.stress[dwarf] = 400;

    // Designate a Tavern zone
    stepWorld(world, [
      { kind: "CreateZone", x0: 3, y0: 3, z0: 0, x1: 6, y1: 6, z1: 0, role: ZoneRole.TAVERN },
    ]);

    // 1. Summer boundary (tick = TICKS_PER_SEASON): SeasonalFestival + QuarterlyAudit
    world.tick = TICKS_PER_SEASON;
    const summerEvents = stepWorld(world, []);
    expect(summerEvents.some((e) => e.kind === "SeasonalFestival")).toBe(true);
    expect(summerEvents.some((e) => e.kind === "QuarterlyAudit")).toBe(true);
    expect(world.festivalTicksRemaining).toBe(TICKS_PER_DAY);
    expect(world.units.columns.stress[dwarf]).toBeLessThan(400);

    // 2. Autumn boundary (tick = TICKS_PER_SEASON * 2): AutumnTradeSettlement exports FOR_EXPORT items
    const exportId = spawnOrMergeItemOnTile(
      world,
      requireItemTypeId(raws, "BAR"),
      requireMaterialId(raws, "GOLD"),
      3,
      5,
      5,
      0,
    );
    world.items.columns.stockFlags[exportId] = ItemStockFlag.FOR_EXPORT;
    const treasuryBefore = world.economy.fortressTreasury;
    world.tick = TICKS_PER_SEASON * 2;
    const autumnEvents = stepWorld(world, []);
    const tradeEv = autumnEvents.find((e) => e.kind === "AutumnTradeSettlement");
    expect(tradeEv).toBeDefined();
    if (tradeEv?.kind === "AutumnTradeSettlement") {
      expect(tradeEv.exportedItems).toBe(3);
      expect(tradeEv.treasuryDelta).toBeGreaterThan(0);
    }
    expect(world.economy.fortressTreasury).toBeGreaterThan(treasuryBefore);

    // 3. Spring boundary (tick = TICKS_PER_SEASON * 4): SpringSnowmelt swells surface water source
    const srcIdx = asTileIndex(10 + 10 * 16);
    world.fluidEndpoints.set(srcIdx, {
      kind: LiquidKind.WATER,
      mode: "SOURCE",
    });
    setWorldLiquid(world, 10, 10, 0, 2, LiquidKind.WATER);
    setWorldLiquid(world, 11, 10, 0, 2, LiquidKind.WATER);
    world.tick = TICKS_PER_SEASON * 4;
    const springEvents = stepWorld(world, []);
    const meltEv = springEvents.find((e) => e.kind === "SpringSnowmelt");
    expect(meltEv).toBeDefined();
    if (meltEv?.kind === "SpringSnowmelt") {
      expect(meltEv.boostedTiles).toBeGreaterThanOrEqual(2);
    }
    expect(getTileLiquid(world.grid, 10, 10, 0)).toBeGreaterThanOrEqual(5);
    auditWorldInvariants(world);
  });

  test("Camera-linked event ticker, JobCancelled dedup, entity highlight & smart time controls", () => {
    const raws = createStarterRawRegistry();
    const world = createWorld({
      width: 48,
      height: 48,
      depth: 4,
      seed: 9205,
      raws,
      fillShape: TileShape.FLOOR,
      fillMaterialCode: "GRANITE",
    });
    const dwarf = spawnUnit(world, world.dwarfCreatureTypeId, 30, 28, 0);

    // 1. JobCancelled deduplication within 100-tick window
    const ring = createAnnouncementRing();
    const targetTile = asTileIndex(30 + 28 * 48);
    appendSimEventAnnouncements(ring, world, [
      {
        kind: "JobCancelled",
        tick: 10,
        jobId: 1 as never,
        unitId: dwarf,
        targetTile,
        reason: "NO_PATH",
      },
      {
        kind: "JobCancelled",
        tick: 25,
        jobId: 2 as never,
        unitId: dwarf,
        targetTile,
        reason: "NO_PATH",
      },
      {
        kind: "JobCancelled",
        tick: 40,
        jobId: 3 as never,
        unitId: dwarf,
        targetTile,
        reason: "NO_PATH",
      },
    ]);
    expect(ring.entries.length).toBe(1);
    expect(ring.entries[0]?.text).toContain("(x3)");
    expect(ring.entries[0]?.x).toBe(30);
    expect(ring.entries[0]?.y).toBe(28);
    expect(ring.entries[0]?.entityId).toBe(dwarf);

    // 2. Camera-linked ticker Enter jump + highlight box in buildFrameGeometry
    const snapBuf = createDoubleBufferedSnapshot(20, 16);
    const announcements: readonly AnnouncementEntry[] = ring.entries;
    publishSnapshot(snapBuf, createReadonlyWorldView(world), {
      camX: 0,
      camY: 0,
      camZ: 0,
      paused: false,
      announcements,
    });
    const snap = readSnapshot(snapBuf);
    const ui = createClientUiState(0, "NORMAL");
    const tileset = createTilesetManager("data/assets").current;

    const geomBefore = buildFrameGeometry(snap, ui, tileset, raws);
    // Open ANNOUNCEMENTS ('a') and press Enter to jump to the announcement
    handleKeyInput(ui, { key: "a" }, snap, raws);
    expect(ui.mode).toBe("ANNOUNCEMENTS");
    const jumpRes = handleKeyInput(ui, { key: "Enter" }, snap, raws);
    expect(ui.mode).toBe("NORMAL");
    expect(jumpRes.actions.some((a) => a.kind === "MOVE_CAMERA")).toBe(true);
    expect(ui.highlightedEntityId).toBe(dwarf);

    // Re-publish at new camera origin and verify highlight box adds 4 overlay quads
    publishSnapshot(snapBuf, createReadonlyWorldView(world), {
      camX: ui.cameraX,
      camY: ui.cameraY,
      camZ: ui.cameraZ,
      paused: false,
      announcements,
    });
    const snapAfter = readSnapshot(snapBuf);
    const geomAfter = buildFrameGeometry(snapAfter, ui, tileset, raws);
    expect(geomAfter.layerCounts.overlays).toBeGreaterThanOrEqual(
      geomBefore.layerCounts.overlays + 4,
    );

    // 3. Smart time controls: single-step (.), speed multipliers (-/+, 1-5), auto-pause & combat slowdown
    const stepRes = handleKeyInput(ui, { key: "." }, snapAfter, raws);
    expect(stepRes.actions.some((a) => a.kind === "STEP_TICK")).toBe(true);

    const speedUpRes = handleKeyInput(ui, { key: "+" }, snapAfter, raws);
    expect(ui.speedMultiplier).toBe(2);
    expect(speedUpRes.actions).toContainEqual({ kind: "SET_SPEED", speedMultiplier: 2 });
    expect(formatSpeedBadge(ui, false)).toBe("[2x]");

    // Worker-level policy: hostile CavernBreached pauses, CombatStrike drops to 0.25x
    const tp = createTimePolicyState(2);
    const cfg = {
      autoPauseOnHostileBreach: true,
      combatSlowdownEnabled: true,
      combatSlowdownDurationTicks: DEFAULT_COMBAT_SLOWDOWN_TICKS,
    };
    const breachRes = evaluateTimePolicyForEvents(
      tp,
      [
        {
          kind: "CavernBreached",
          tick: 50,
          tile: targetTile,
          layer: 1,
          exposedTiles: 12,
          hostilesSpotted: 2,
        },
      ],
      cfg,
    );
    expect(breachRes.shouldPause).toBe(true);
    expect(breachRes.pauseReason).not.toBeNull();

    const combatRes = evaluateTimePolicyForEvents(
      tp,
      [
        {
          kind: "CombatStrike",
          tick: 51,
          attackerId: dwarf,
          defenderId: 2 as never,
          damage: 10,
          zone: 1,
          blocked: false,
          woundsApplied: 0,
        },
      ],
      cfg,
    );
    expect(combatRes.effectiveSpeed).toBe(0.25);

    // UI-level policy evaluator
    const snapWithBreach = {
      ...snapAfter,
      meta: {
        ...snapAfter.meta,
        breaches: [
          {
            id: 7,
            x: 10,
            y: 10,
            z: 0,
            layer: 1,
            squadId: null,
            active: true,
          },
        ],
      },
    };
    const uiPolicyActions = evaluateSmartTimePolicy(ui, snapWithBreach);
    expect(uiPolicyActions.some((a) => a.kind === "SET_PAUSED" && a.paused === true)).toBe(true);
    expect(formatSpeedBadge(ui, true)).toBe("[AUTO-PAUSE]");
  });

  test("Wave 2 regressions: protocol stall parity, MARKET FOR_EXPORT preservation, social rival preservation, and CavernBreached announcement auto-pause", () => {
    const raws = createStarterRawRegistry();

    // 1. Protocol stall diagnostic parity: BLOCKED_FOOTPRINT (blocked tile + farm plot on stone)
    const wFoot = createWorld({
      width: 16,
      height: 16,
      depth: 2,
      seed: 9210,
      raws,
      fillShape: TileShape.FLOOR,
      fillMaterialCode: "LOAM",
    });
    const footDwarf = spawnUnit(wFoot, wFoot.dwarfCreatureTypeId, 1, 1, 0);
    wFoot.units.columns.laborMask[footDwarf] = 0;
    wFoot.units.columns.onlyAssignedLabors[footDwarf] = 1;
    // Place FARM_PLOT on LOAM, then replace one footprint tile with dry GRANITE -> BLOCKED_FOOTPRINT
    stepWorld(wFoot, [{ kind: "PlaceBuilding", workshopCode: "FARM_PLOT", x: 3, y: 3, z: 0 }]);
    applyTileGeometryAndUpdateRegions(wFoot, [
      {
        x: 3,
        y: 3,
        z: 0,
        shape: TileShape.FLOOR,
        materialId: requireMaterialId(raws, "GRANITE"),
      },
    ]);
    const farmSimDiag = getStallDiagnostic(wFoot, 3, 3, 0);
    expect(farmSimDiag).toBe("[STALLED: Requires soil or mud floor]");
    expect(createReadonlyWorldView(wFoot).getStallDiagnostic(3, 3, 0)).toBe(farmSimDiag);

    // Place CARPENTER then block one footprint tile with SOLID_WALL -> BLOCKED_FOOTPRINT
    stepWorld(wFoot, [{ kind: "PlaceBuilding", workshopCode: "CARPENTER", x: 8, y: 3, z: 0 }]);
    applyTileGeometryAndUpdateRegions(wFoot, [
      {
        x: 9,
        y: 4,
        z: 0,
        shape: TileShape.SOLID_WALL,
        materialId: requireMaterialId(raws, "GRANITE"),
      },
    ]);
    const blockedSimDiag = getStallDiagnostic(wFoot, 8, 3, 0);
    expect(blockedSimDiag).toBe("[STALLED: Blocked building footprint tile]");
    expect(createReadonlyWorldView(wFoot).getStallDiagnostic(8, 3, 0)).toBe(blockedSimDiag);

    // 2. Protocol stall diagnostic parity: MedicalState.DIAGNOSED worker exclusion
    const wMed = createWorld({
      width: 12,
      height: 12,
      depth: 2,
      seed: 9211,
      raws,
      fillShape: TileShape.FLOOR,
      fillMaterialCode: "GRANITE",
    });
    const medDwarf = spawnUnit(wMed, wMed.dwarfCreatureTypeId, 2, 2, 0);
    wMed.units.columns.medicalState[medDwarf] = MedicalState.DIAGNOSED;
    spawnOrMergeItemOnTile(
      wMed,
      requireItemTypeId(raws, "BLOCK"),
      requireMaterialId(raws, "GRANITE"),
      1,
      3,
      2,
      0,
    );
    stepWorld(wMed, [{ kind: "PlaceBuilding", workshopCode: "SMELTER", x: 5, y: 5, z: 0 }]);
    const medSimDiag = getStallDiagnostic(wMed, 6, 6, 0);
    expect(medSimDiag).toContain("No eligible worker");
    expect(createReadonlyWorldView(wMed).getStallDiagnostic(6, 6, 0)).toBe(medSimDiag);

    // 3. Protocol stall diagnostic parity: non-miner holding equipped PICK
    const wMine = createWorld({
      width: 12,
      height: 12,
      depth: 2,
      seed: 9212,
      raws,
      fillShape: TileShape.FLOOR,
      fillMaterialCode: "GRANITE",
    });
    applyTileGeometryAndUpdateRegions(wMine, [
      {
        x: 6,
        y: 6,
        z: 0,
        shape: TileShape.SOLID_WALL,
        materialId: requireMaterialId(raws, "GRANITE"),
      },
      {
        x: 7,
        y: 6,
        z: 0,
        shape: TileShape.SOLID_WALL,
        materialId: requireMaterialId(raws, "GRANITE"),
      },
    ]);
    const nonMiner = spawnUnit(wMine, wMine.dwarfCreatureTypeId, 5, 6, 0);
    spawnOrMergeItemOnTile(
      wMine,
      requireItemTypeId(raws, "PICK"),
      requireMaterialId(raws, "IRON"),
      1,
      5,
      6,
      0,
    );
    // Let the dwarf equip the pick naturally, then turn off MINING labor on them
    stepWorld(wMine, [
      { kind: "DesignateBox", x0: 6, y0: 6, z0: 0, x1: 6, y1: 6, z1: 0, designation: 1 },
    ]);
    for (let t = 0; t < 10; t++) {
      stepWorld(wMine, []);
      if ((wMine.placement.itemsEquippedByUnit.get(nonMiner)?.length ?? 0) > 0) break;
    }
    expect(wMine.placement.itemsEquippedByUnit.get(nonMiner)?.length ?? 0).toBeGreaterThan(0);
    wMine.units.columns.laborMask[nonMiner] = 0;
    wMine.units.columns.onlyAssignedLabors[nonMiner] = 1;
    stepWorld(wMine, [
      { kind: "DesignateBox", x0: 7, y0: 6, z0: 0, x1: 7, y1: 6, z1: 0, designation: 1 },
    ]);
    const mineSimDiag = getStallDiagnostic(wMine, 7, 6, 0);
    expect(mineSimDiag).toBe("[STALLED: Missing required PICK (0 available)]");
    expect(createReadonlyWorldView(wMine).getStallDiagnostic(7, 6, 0)).toBe(mineSimDiag);

    // 4. AutumnTradeSettlement preserves FOR_EXPORT items inside ZoneRole.MARKET
    const wMkt = createWorld({
      width: 12,
      height: 12,
      depth: 2,
      seed: 9213,
      raws,
      fillShape: TileShape.FLOOR,
      fillMaterialCode: "GRANITE",
    });
    stepWorld(wMkt, [
      { kind: "CreateZone", x0: 2, y0: 2, z0: 0, x1: 4, y1: 4, z1: 0, role: ZoneRole.MARKET },
    ]);
    const marketExportId = spawnOrMergeItemOnTile(
      wMkt,
      requireItemTypeId(raws, "BAR"),
      requireMaterialId(raws, "GOLD"),
      2,
      3,
      3,
      0,
    );
    wMkt.items.columns.stockFlags[marketExportId] = ItemStockFlag.FOR_EXPORT;
    const nonMarketExportId = spawnOrMergeItemOnTile(
      wMkt,
      requireItemTypeId(raws, "BAR"),
      requireMaterialId(raws, "GOLD"),
      2,
      8,
      8,
      0,
    );
    wMkt.items.columns.stockFlags[nonMarketExportId] = ItemStockFlag.FOR_EXPORT;
    wMkt.tick = TICKS_PER_SEASON * 2;
    const autumnEvs = stepWorld(wMkt, []);
    const settleEv = autumnEvs.find((e) => e.kind === "AutumnTradeSettlement");
    expect(settleEv?.kind).toBe("AutumnTradeSettlement");
    if (settleEv?.kind === "AutumnTradeSettlement") {
      expect(settleEv.exportedItems).toBe(2);
    }
    expect(wMkt.items.columns.alive[marketExportId]).toBe(1);
    expect(wMkt.items.columns.alive[nonMarketExportId]).toBe(0);

    // 5. Failed addFamilyBond / addFriendBond due to full slots does not mutate rival bonds
    const wSoc = createWorld({
      width: 12,
      height: 12,
      depth: 2,
      seed: 9214,
      raws,
      fillShape: TileShape.FLOOR,
      fillMaterialCode: "GRANITE",
    });
    const u1 = spawnUnit(wSoc, wSoc.dwarfCreatureTypeId, 1, 1, 0);
    const u2 = spawnUnit(wSoc, wSoc.dwarfCreatureTypeId, 2, 1, 0);
    const u3 = spawnUnit(wSoc, wSoc.dwarfCreatureTypeId, 3, 1, 0);
    const u4 = spawnUnit(wSoc, wSoc.dwarfCreatureTypeId, 4, 1, 0);
    expect(addFamilyBond(wSoc, u1, u2)).toBe(true);
    expect(addFamilyBond(wSoc, u1, u3)).toBe(true); // u1 family slots now full (2/2)
    expect(addRivalBond(wSoc, u1, u4)).toBe(true);
    expect(addFamilyBond(wSoc, u1, u4)).toBe(false);
    expect(getUnitSocialBonds(wSoc, u1).rivals).toContain(u4);
    expect(getUnitSocialBonds(wSoc, u4).rivals).toContain(u1);
    auditWorldInvariants(wSoc);

    // 6. CavernBreached announcement from fortress-helpers triggers auto-pause ONLY when hostile
    const ring = createAnnouncementRing();
    const bTile = asTileIndex(5 + 5 * 12);
    appendSimEventAnnouncements(ring, wSoc, [
      {
        kind: "CavernBreached",
        tick: 10,
        tile: bTile,
        layer: 2,
        exposedTiles: 6,
        hostilesSpotted: 0,
      },
    ]);
    const sb = createDoubleBufferedSnapshot(12, 12);
    publishSnapshot(sb, createReadonlyWorldView(wSoc), {
      camX: 0,
      camY: 0,
      camZ: 0,
      paused: false,
      announcements: ring.entries,
    });
    const uiNonHostile = createClientUiState(0, "NORMAL");
    const nonHostileActs = evaluateSmartTimePolicy(uiNonHostile, readSnapshot(sb));
    expect(nonHostileActs.some((a) => a.kind === "SET_PAUSED" && a.paused === true)).toBe(false);

    appendSimEventAnnouncements(ring, wSoc, [
      {
        kind: "CavernBreached",
        tick: 20,
        tile: bTile,
        layer: 2,
        exposedTiles: 8,
        hostilesSpotted: 3,
      },
    ]);
    publishSnapshot(sb, createReadonlyWorldView(wSoc), {
      camX: 0,
      camY: 0,
      camZ: 0,
      paused: false,
      announcements: ring.entries,
    });
    const hostileActs = evaluateSmartTimePolicy(uiNonHostile, readSnapshot(sb));
    expect(hostileActs.some((a) => a.kind === "SET_PAUSED" && a.paused === true)).toBe(true);
  });
});
