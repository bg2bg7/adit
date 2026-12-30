import { describe, expect, test } from "bun:test";
import path from "node:path";
import {
  buildFrameGeometry,
  computeBuildFootprintGhost,
  createClientUiState,
  createTilesetManager,
  formatAnnouncementLine,
  formatCalendarHeader,
  formatJobKindLabel,
  formatNeedsBar,
  formatUnitDetailLines,
  getLookStackEntries,
  handleKeyInput,
  handleMouseInput,
  summarizeCoreStocks,
} from "@adit/client-sdl";
import {
  createDoubleBufferedSnapshot,
  createReadonlyWorldView,
  publishSnapshot,
  readSnapshot,
} from "@adit/protocol";
import {
  asBuildingId,
  asNodeId,
  asTileIndex,
  createStarterRawRegistry,
  LABOR_BIT_WOODCUTTING,
  requireItemTypeId,
  requireMaterialId,
} from "@adit/raws";
import {
  auditWorldInvariants,
  BuildingStatus,
  coordsToIndex,
  createWorld,
  DesignationFlag,
  deserializeWorld,
  generateEmbarkWorld,
  getSurfacePlantAt,
  hashWorld,
  indexToX,
  indexToY,
  indexToZ,
  JobKind,
  LiquidKind,
  recordThought,
  SurfacePlantKind,
  serializeWorld,
  setSurfacePlant,
  setTileLiquid,
  setTileRevealed,
  spawnOrMergeItemOnTile,
  spawnUnit,
  stepWorld,
  ThoughtKind,
  TileShape,
  UnitFaction,
} from "@adit/sim-core";
import {
  appendNeedWarningAnnouncements,
  appendSimEventAnnouncements,
  computeCenteredCameraForWorld,
  createAnnouncementRing,
} from "../scripts/workers/fortress-helpers";

const raws = createStarterRawRegistry();
const tileset = createTilesetManager(path.resolve(import.meta.dir, "..", "data", "assets")).current;

describe("Phase 9 Slice 9.0 Exit Gate — Early-Game Playability & DF Muscle-Memory", () => {
  test("1. Fresh embark centers camera on crew, spawns EMBARK_WAGON, starter livestock, and standing trees/shrubs", () => {
    const world = generateEmbarkWorld({
      width: 64,
      height: 64,
      depth: 64,
      seed: 4242,
      raws,
      aquifer: false,
      dwarfCount: 7,
    });
    expect(() => auditWorldInvariants(world)).not.toThrow();

    const viewCols = 48;
    const viewRows = 30;
    const centered = computeCenteredCameraForWorld(world, viewCols, viewRows);

    // All starting citizens must be inside the centered viewport on camZ.
    const uc = world.units.columns;
    let citizenCount = 0;
    let livestockCount = 0;
    for (let id = 1; id < world.units.nextId; id++) {
      if ((uc.alive[id] ?? 0) !== 1) continue;
      const faction = uc.faction[id] ?? 0;
      if (faction === UnitFaction.CITIZEN) {
        citizenCount += 1;
        const ti = asTileIndex(uc.tileIndex[id] ?? 0);
        const ux = indexToX(world.grid, ti);
        const uy = indexToY(world.grid, ti);
        const uz = indexToZ(world.grid, ti);
        expect(ux).toBeGreaterThanOrEqual(centered.camX);
        expect(ux).toBeLessThan(centered.camX + viewCols);
        expect(uy).toBeGreaterThanOrEqual(centered.camY);
        expect(uy).toBeLessThan(centered.camY + viewRows);
        expect(uz).toBe(centered.camZ);
      } else if (faction === UnitFaction.LIVESTOCK) {
        livestockCount += 1;
      }
    }
    expect(citizenCount).toBe(7);
    expect(livestockCount).toBeGreaterThanOrEqual(2);

    // Verify EMBARK_WAGON exists and deconstructing it yields 4 LOGs.
    const wagonWsId = raws.workshopTypeIdByCode["EMBARK_WAGON"];
    expect(wagonWsId).toBeDefined();
    let wagonId = 0;
    const bc = world.buildings.columns;
    for (let id = 1; id < world.buildings.nextId; id++) {
      if ((bc.alive[id] ?? 0) === 1 && (bc.workshopTypeId[id] ?? 0) === wagonWsId) {
        expect(bc.status[id]).toBe(BuildingStatus.COMPLETE);
        wagonId = id;
        break;
      }
    }
    expect(wagonId).toBeGreaterThan(0);

    const viewBefore = createReadonlyWorldView(world);
    const logsBefore = viewBefore.getItemStockCounts()["LOG"] ?? 0;
    stepWorld(world, [{ kind: "CancelBuilding", buildingId: asBuildingId(wagonId) }]);
    const viewAfter = createReadonlyWorldView(world);
    const logsAfter = viewAfter.getItemStockCounts()["LOG"] ?? 0;
    expect(logsAfter - logsBefore).toBe(4);
    expect(() => auditWorldInvariants(world)).not.toThrow();

    // Verify standing trees and wild shrubs exist in surfacePlants.
    let treeCount = 0;
    let shrubCount = 0;
    for (const plant of world.surfacePlants.values()) {
      if (plant.kind === SurfacePlantKind.TREE) treeCount += 1;
      else if (plant.kind === SurfacePlantKind.SHRUB) shrubCount += 1;
    }
    expect(treeCount).toBeGreaterThan(10);
    expect(shrubCount).toBeGreaterThan(5);
  });

  test("2. Sidebar Calendar, core stock counters, scrolling Announcement ticker, and a (ANNOUNCEMENTS) mode", () => {
    const world = generateEmbarkWorld({
      width: 32,
      height: 32,
      depth: 24,
      seed: 1337,
      raws,
      aquifer: false,
      dwarfCount: 7,
    });
    const centered = computeCenteredCameraForWorld(world, 24, 20);
    const snapBuf = createDoubleBufferedSnapshot(24, 20);
    const view = createReadonlyWorldView(world);

    // Publish without announcements first.
    publishSnapshot(snapBuf, view, {
      camX: centered.camX,
      camY: centered.camY,
      camZ: centered.camZ,
      paused: false,
      announcements: [],
    });
    const frameNoAnn = readSnapshot(snapBuf);
    expect(frameNoAnn.meta.calendar).toEqual({
      year: 1,
      season: "Spring",
      dayOfSeason: 1,
      dayOfYear: 1,
    });
    expect(formatCalendarHeader(frameNoAnn.meta.calendar)).toBe("Y1 Spring D1");

    const coreStocks = summarizeCoreStocks(frameNoAnn.meta.stocks);
    expect(coreStocks.drink).toBeGreaterThan(0);
    expect(coreStocks.food).toBeGreaterThan(0);
    expect(coreStocks.wood).toBeGreaterThan(0);
    // Verify BLOCK (not STONE_BLOCK) is counted in stone summary.
    const blockStocks = summarizeCoreStocks({ BLOCK: 12, BOULDER: 5, LOG: 3, DRINK: 8, MEAL: 4 });
    expect(blockStocks).toEqual({ drink: 8, food: 4, wood: 3, stone: 17 });

    const ui = createClientUiState(centered.camZ, "NORMAL");
    const geomNoAnn = buildFrameGeometry(frameNoAnn, ui, tileset, raws);

    // Build deterministic announcements via AnnouncementRingState.
    const ring = createAnnouncementRing();
    const events = stepWorld(world, []);
    appendSimEventAnnouncements(ring, world, [
      ...events,
      {
        kind: "MigrantsArrived",
        tick: world.tick,
        count: 3,
        originNodeId: asNodeId(1),
      },
    ]);
    // Trigger throttled need warning.
    world.units.columns.thirst[1] = 700;
    appendNeedWarningAnnouncements(ring, world);
    expect(ring.entries.length).toBeGreaterThanOrEqual(2);
    const firstEntry = ring.entries[0];
    expect(firstEntry).toBeDefined();
    if (firstEntry !== undefined) {
      expect(formatAnnouncementLine(firstEntry)).toContain("[Y1 Sp D1]");
    }

    publishSnapshot(snapBuf, createReadonlyWorldView(world), {
      camX: centered.camX,
      camY: centered.camY,
      camZ: centered.camZ,
      paused: false,
      announcements: ring.entries,
    });
    const frameWithAnn = readSnapshot(snapBuf);
    const geomWithAnn = buildFrameGeometry(frameWithAnn, ui, tileset, raws);
    expect(geomWithAnn.layerCounts.ui).toBeGreaterThan(geomNoAnn.layerCounts.ui);

    // Press 'a' -> ANNOUNCEMENTS full-window log mode, Escape -> back to NORMAL.
    handleKeyInput(ui, { key: "a" }, frameWithAnn, raws);
    expect(ui.mode).toBe("ANNOUNCEMENTS");
    expect(ui.activeList?.items.length).toBe(ring.entries.length);
    const geomLog = buildFrameGeometry(frameWithAnn, ui, tileset, raws);
    expect(geomLog.layerCounts.ui).toBeGreaterThan(20);

    handleKeyInput(ui, { key: "Escape" }, frameWithAnn, raws);
    expect(ui.mode).toBe("NORMAL");
  });

  test("3. Instant DF Designation chords (d-d/h/u/j/i/r/s/t/p/x), d-t tree chopping, d-p shrub gathering, and Layer 3 flora rendering", () => {
    const world = createWorld({
      width: 16,
      height: 16,
      depth: 4,
      seed: 9001,
      raws,
      fillShape: TileShape.FLOOR,
      fillMaterialCode: "LOAM",
    });
    for (let y = 0; y < 16; y++) {
      for (let x = 0; x < 16; x++) {
        setTileRevealed(world.grid, x, y, 1, true);
      }
    }
    const snapBuf = createDoubleBufferedSnapshot(16, 16);
    publishSnapshot(snapBuf, createReadonlyWorldView(world), {
      camX: 0,
      camY: 0,
      camZ: 1,
      paused: false,
    });
    const frame = readSnapshot(snapBuf);

    // Verify all 10 instant DF designation chords work immediately without Enter or activeList j/k interference.
    const chordCases: readonly [string, 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | "CANCEL"][] = [
      ["d", 1],
      ["h", 2],
      ["u", 3],
      ["j", 4],
      ["i", 5],
      ["r", 6],
      ["s", 7],
      ["t", 8],
      ["p", 9],
      ["x", "CANCEL"],
    ];
    for (const [chordKey, expectedDesig] of chordCases) {
      const ui = createClientUiState(1, "NORMAL");
      handleKeyInput(ui, { key: "d" }, frame, raws);
      expect(ui.mode).toBe("DESIGNATE");
      expect(ui.activeList).not.toBeNull();
      handleKeyInput(ui, { key: chordKey }, frame, raws);
      expect(ui.mode).toBe("DESIGNATE");
      expect(ui.selectedDesignation).toBe(expectedDesig);
      expect(ui.activeList).toBeNull();
    }

    // Place a standing tree and a wild shrub and verify Layer 3 rendering increases structures count.
    const uiRender = createClientUiState(1, "NORMAL");
    const geomBare = buildFrameGeometry(frame, uiRender, tileset, raws);

    const oakMatId = requireMaterialId(raws, "OAK_WOOD");
    const ironMatId = requireMaterialId(raws, "IRON");
    const treeTile = coordsToIndex(world.grid, 6, 5, 1);
    const shrubTile = coordsToIndex(world.grid, 8, 5, 1);
    setSurfacePlant(world.surfacePlants, treeTile, SurfacePlantKind.TREE, oakMatId, 4);
    setSurfacePlant(world.surfacePlants, shrubTile, SurfacePlantKind.SHRUB, oakMatId, 2);

    publishSnapshot(snapBuf, createReadonlyWorldView(world), {
      camX: 0,
      camY: 0,
      camZ: 1,
      paused: false,
    });
    const frameFlora = readSnapshot(snapBuf);
    const geomFlora = buildFrameGeometry(frameFlora, uiRender, tileset, raws);
    expect(geomFlora.layerCounts.structures).toBe(geomBare.layerCounts.structures + 2);

    // Spawn a woodcutter dwarf with an iron AXE + WOODCUTTING enabled, designate d-t and d-p, and run ticks.
    const dwarfId = spawnUnit(world, world.dwarfCreatureTypeId, 4, 5, 1);
    world.units.columns.laborMask[dwarfId] =
      (world.units.columns.laborMask[dwarfId] ?? 0) | LABOR_BIT_WOODCUTTING;
    spawnOrMergeItemOnTile(world, world.axeItemTypeId, ironMatId, 1, 5, 5, 1);

    stepWorld(world, [
      {
        kind: "DesignateBox",
        x0: 6,
        y0: 5,
        z0: 1,
        x1: 6,
        y1: 5,
        z1: 1,
        designation: DesignationFlag.CHOP_TREE,
      },
      {
        kind: "DesignateBox",
        x0: 8,
        y0: 5,
        z0: 1,
        x1: 8,
        y1: 5,
        z1: 1,
        designation: DesignationFlag.GATHER_PLANT,
      },
    ]);

    for (let t = 0; t < 160; t++) {
      stepWorld(world, []);
    }
    expect(getSurfacePlantAt(world.surfacePlants, treeTile)).toBeUndefined();
    expect(getSurfacePlantAt(world.surfacePlants, shrubTile)).toBeUndefined();

    const stocks = createReadonlyWorldView(world).getItemStockCounts();
    expect(stocks["LOG"] ?? 0).toBeGreaterThanOrEqual(2);
    expect(stocks["PLANT"] ?? 0).toBeGreaterThanOrEqual(1);
    expect(stocks["SEED"] ?? 0).toBeGreaterThanOrEqual(1);
    expect(() => auditWorldInvariants(world)).not.toThrow();
  });

  test("4. QUERY (q) reaction picker, JOBS (j-m) work order creator, and BUILD (b) 3x3 green/red footprint ghost", () => {
    const world = createWorld({
      width: 16,
      height: 16,
      depth: 4,
      seed: 9002,
      raws,
      fillShape: TileShape.FLOOR,
      fillMaterialCode: "GRANITE",
    });
    for (let y = 0; y < 16; y++) {
      for (let x = 0; x < 16; x++) {
        setTileRevealed(world.grid, x, y, 1, true);
      }
    }
    stepWorld(world, [{ kind: "PlaceBuilding", workshopCode: "CARPENTER", x: 2, y: 2, z: 1 }]);
    const carpIdNum = world.buildings.nextId - 1;
    expect(carpIdNum).toBeGreaterThan(0);
    const carpId = asBuildingId(carpIdNum);
    world.buildings.columns.status[carpId] = BuildingStatus.COMPLETE;
    // Add deep water at (11, 2, 1) to test invalid footprint tile.
    setTileLiquid(world.grid, 11, 2, 1, 5, LiquidKind.WATER);

    const snapBuf = createDoubleBufferedSnapshot(16, 16);
    publishSnapshot(snapBuf, createReadonlyWorldView(world), {
      camX: 0,
      camY: 0,
      camZ: 1,
      paused: false,
    });
    const frame = readSnapshot(snapBuf);

    // QUERY (q) -> press r -> opens FilterableList of Carpenter reactions (does NOT auto-queue).
    const ui = createClientUiState(1, "NORMAL");
    ui.cursorX = 2;
    ui.cursorY = 2;
    handleKeyInput(ui, { key: "q" }, frame, raws);
    expect(ui.mode).toBe("QUERY");

    const openPicker = handleKeyInput(ui, { key: "r" }, frame, raws);
    expect(openPicker.commands.length).toBe(0);
    expect(ui.activeList).not.toBeNull();
    expect((ui.activeList?.items.length ?? 0) > 1).toBe(true);

    // Fuzzy-filter for "barrel" and press Enter -> emits QueueWorkshopReaction("MAKE_BARREL").
    handleKeyInput(ui, { key: "/" }, frame, raws);
    for (const ch of "barrel") handleKeyInput(ui, { key: ch }, frame, raws);
    handleKeyInput(ui, { key: "Enter" }, frame, raws); // exit filter mode
    const queued = handleKeyInput(ui, { key: "Enter" }, frame, raws);
    expect(queued.commands.length).toBe(1);
    expect(queued.commands[0]).toEqual({
      kind: "QueueWorkshopReaction",
      buildingId: carpId,
      reactionCode: "MAKE_BARREL",
    });
    expect(ui.mode).toBe("QUERY");
    expect(ui.activeList).toBeNull();

    // Apply command and confirm snapshot.meta.buildings[].queuedReactions updates and renders cleanly.
    const simCmds = queued.commands.filter(
      (c): c is Extract<typeof c, { readonly kind: "QueueWorkshopReaction" }> =>
        c.kind === "QueueWorkshopReaction",
    );
    stepWorld(world, simCmds);
    publishSnapshot(snapBuf, createReadonlyWorldView(world), {
      camX: 0,
      camY: 0,
      camZ: 1,
      paused: false,
    });
    const frameQueued = readSnapshot(snapBuf);
    const carpSnap = frameQueued.meta.buildings.find((b) => b.id === carpId);
    expect(carpSnap?.queuedReactions.length).toBe(1);
    expect(carpSnap?.queuedReactions[0]?.reactionCode).toBe("MAKE_BARREL");
    const geomQuery = buildFrameGeometry(frameQueued, ui, tileset, raws);
    expect(geomQuery.layerCounts.ui).toBeGreaterThan(20);

    // Return to NORMAL, test JOBS (j -> m) work order creator with +/- batch size.
    handleKeyInput(ui, { key: "Escape" }, frameQueued, raws);
    expect(ui.mode).toBe("NORMAL");
    handleKeyInput(ui, { key: "j" }, frameQueued, raws);
    expect(ui.mode).toBe("JOBS");
    handleKeyInput(ui, { key: "m" }, frameQueued, raws);
    expect(ui.jobsCreatingOrder).toBe(true);
    expect(ui.workOrderBatchSize).toBe(5);
    handleKeyInput(ui, { key: "+" }, frameQueued, raws);
    handleKeyInput(ui, { key: "+" }, frameQueued, raws);
    handleKeyInput(ui, { key: "-" }, frameQueued, raws);
    expect(ui.workOrderBatchSize).toBe(6);

    const woRes = handleKeyInput(ui, { key: "Enter" }, frameQueued, raws);
    expect(woRes.commands.length).toBe(1);
    expect(woRes.commands[0]?.kind).toBe("AddWorkOrder");
    if (woRes.commands[0]?.kind === "AddWorkOrder") {
      expect(woRes.commands[0].batchSize).toBe(6);
    }
    expect(ui.jobsCreatingOrder).toBe(false);

    // BUILD (b) 3x3 footprint validity ghost: clear area vs overlapping deep water/building.
    const validGhost = computeBuildFootprintGhost(frameQueued, 6, 6, "CARPENTER", raws);
    expect(validGhost).not.toBeNull();
    expect(validGhost?.allValid).toBe(true);
    expect(validGhost?.tiles.length).toBe(9);
    expect(validGhost?.tiles.every((t) => t.valid)).toBe(true);

    const invalidWaterGhost = computeBuildFootprintGhost(frameQueued, 10, 2, "CARPENTER", raws);
    expect(invalidWaterGhost?.allValid).toBe(false);
    expect(invalidWaterGhost?.tiles.some((t) => !t.valid)).toBe(true);
    expect(invalidWaterGhost?.tiles.some((t) => t.valid)).toBe(true);

    const invalidBldgGhost = computeBuildFootprintGhost(frameQueued, 2, 2, "CARPENTER", raws);
    expect(invalidBldgGhost?.allValid).toBe(false);

    // Verify Layer 5 overlay quads increase by 2 * 9 = 18 when placing 3x3 workshop.
    const uiBuild = createClientUiState(1, "NORMAL");
    uiBuild.cursorX = 6;
    uiBuild.cursorY = 6;
    const geomBeforeBuild = buildFrameGeometry(frameQueued, uiBuild, tileset, raws);
    uiBuild.mode = "BUILD";
    uiBuild.selectedWorkshopCode = "CARPENTER";
    uiBuild.activeList = null;
    const geomWithGhost = buildFrameGeometry(frameQueued, uiBuild, tileset, raws);
    expect(geomWithGhost.layerCounts.overlays).toBe(geomBeforeBuild.layerCounts.overlays + 18);
  });

  test("5. UNITS (u) & LOOK (k) dwarf identity/needs/thoughts and k tile-stack cycling (Tab/,/.)", () => {
    const world = createWorld({
      width: 16,
      height: 16,
      depth: 4,
      seed: 9003,
      raws,
      fillShape: TileShape.FLOOR,
      fillMaterialCode: "GRANITE",
    });
    for (let y = 0; y < 16; y++) {
      for (let x = 0; x < 16; x++) {
        setTileRevealed(world.grid, x, y, 1, true);
      }
    }
    stepWorld(world, [{ kind: "PlaceBuilding", workshopCode: "CARPENTER", x: 5, y: 5, z: 1 }]);
    const bldgIdNum = world.buildings.nextId - 1;
    expect(bldgIdNum).toBeGreaterThan(0);
    world.buildings.columns.status[bldgIdNum] = BuildingStatus.COMPLETE;

    const dwarfId = spawnUnit(world, world.dwarfCreatureTypeId, 5, 5, 1);
    world.units.columns.hunger[dwarfId] = 250;
    world.units.columns.thirst[dwarfId] = 200;
    recordThought(world, dwarfId, ThoughtKind.TAVERN_ROUND, 15, 100);
    spawnOrMergeItemOnTile(
      world,
      requireItemTypeId(raws, "LOG"),
      requireMaterialId(raws, "OAK_WOOD"),
      2,
      5,
      5,
      1,
    );
    spawnOrMergeItemOnTile(
      world,
      requireItemTypeId(raws, "BOULDER"),
      requireMaterialId(raws, "GRANITE"),
      1,
      5,
      5,
      1,
    );

    const snapBuf = createDoubleBufferedSnapshot(16, 16);
    publishSnapshot(snapBuf, createReadonlyWorldView(world), {
      camX: 0,
      camY: 0,
      camZ: 1,
      paused: false,
      cursorTile: { x: 5, y: 5, z: 1 },
    });
    const frame = readSnapshot(snapBuf);

    // Verify dwarf identity, job label, needs bar, and recent thoughts.
    const dwarfSnap = frame.meta.units.find((u) => u.id === dwarfId);
    expect(dwarfSnap).toBeDefined();
    expect((dwarfSnap?.name.length ?? 0) > 2).toBe(true);
    expect((dwarfSnap?.profession.length ?? 0) > 2).toBe(true);
    expect(formatJobKindLabel(dwarfSnap?.activeJobKind ?? 0)).toBe("Idle");
    expect(formatNeedsBar(250, 500, 4)).toBe("[##..]");
    if (dwarfSnap !== undefined) {
      const detailLines = formatUnitDetailLines(dwarfSnap);
      expect(detailLines.some((l) => l.includes(dwarfSnap.name))).toBe(true);
      expect(detailLines.some((l) => l.includes("Enjoyed tavern round"))).toBe(true);
    }

    // Press 'u' -> UNITS mode renders detail card cleanly.
    const ui = createClientUiState(1, "NORMAL");
    handleKeyInput(ui, { key: "u" }, frame, raws);
    expect(ui.mode).toBe("UNITS");
    expect(ui.selectedUnitId).toBe(dwarfId);
    const geomUnits = buildFrameGeometry(frame, ui, tileset, raws);
    expect(geomUnits.layerCounts.ui).toBeGreaterThan(20);
    handleKeyInput(ui, { key: "Escape" }, frame, raws);

    // Press 'k' over stacked tile (5,5,1): building + unit + 2 items = 4 entries.
    ui.cursorX = 5;
    ui.cursorY = 5;
    handleKeyInput(ui, { key: "k" }, frame, raws);
    expect(ui.mode).toBe("LOOK");
    const stack = getLookStackEntries(frame, 5, 5, raws);
    expect(stack.length).toBe(4);
    expect(ui.lookStackIndex).toBe(0);

    // Tab cycles forward (and does NOT switch paneIndex or open Therapist).
    handleKeyInput(ui, { key: "Tab" }, frame, raws);
    expect(ui.mode).toBe("LOOK");
    expect(ui.lookStackIndex).toBe(1);
    handleKeyInput(ui, { key: "." }, frame, raws);
    expect(ui.lookStackIndex).toBe(2);
    handleKeyInput(ui, { key: "," }, frame, raws);
    expect(ui.lookStackIndex).toBe(1);

    const geomLook = buildFrameGeometry(frame, ui, tileset, raws);
    expect(geomLook.layerCounts.ui).toBeGreaterThan(20);

    // Moving cursor resets lookStackIndex to 0.
    handleKeyInput(ui, { key: "ArrowRight" }, frame, raws);
    expect(ui.lookStackIndex).toBe(0);
  });

  test("6. Full determinism and V7 mid-run save/reload parity across embark + Slice 9.0 actions", () => {
    const runScenario = (saveAtTick?: number) => {
      let world = generateEmbarkWorld({
        width: 32,
        height: 32,
        depth: 24,
        seed: 7777,
        raws,
        aquifer: false,
        dwarfCount: 7,
      });

      // Find wagon, a tree, and a shrub.
      const wagonWsId = raws.workshopTypeIdByCode["EMBARK_WAGON"];
      let wagonId = 0;
      for (let id = 1; id < world.buildings.nextId; id++) {
        if (
          (world.buildings.columns.alive[id] ?? 0) === 1 &&
          (world.buildings.columns.workshopTypeId[id] ?? 0) === wagonWsId
        ) {
          wagonId = id;
          break;
        }
      }
      let treePos: { x: number; y: number; z: number } | null = null;
      let shrubPos: { x: number; y: number; z: number } | null = null;
      for (const [ti, plant] of world.surfacePlants.entries()) {
        const idx = asTileIndex(ti);
        if (plant.kind === SurfacePlantKind.TREE && treePos === null) {
          treePos = {
            x: indexToX(world.grid, idx),
            y: indexToY(world.grid, idx),
            z: indexToZ(world.grid, idx),
          };
        } else if (plant.kind === SurfacePlantKind.SHRUB && shrubPos === null) {
          shrubPos = {
            x: indexToX(world.grid, idx),
            y: indexToY(world.grid, idx),
            z: indexToZ(world.grid, idx),
          };
        }
      }
      expect(wagonId).toBeGreaterThan(0);
      expect(treePos).not.toBeNull();
      expect(shrubPos).not.toBeNull();

      stepWorld(world, [
        { kind: "CancelBuilding", buildingId: asBuildingId(wagonId) },
        ...(treePos !== null
          ? [
              {
                kind: "DesignateBox" as const,
                x0: treePos.x,
                y0: treePos.y,
                z0: treePos.z,
                x1: treePos.x,
                y1: treePos.y,
                z1: treePos.z,
                designation: DesignationFlag.CHOP_TREE,
              },
            ]
          : []),
        ...(shrubPos !== null
          ? [
              {
                kind: "DesignateBox" as const,
                x0: shrubPos.x,
                y0: shrubPos.y,
                z0: shrubPos.z,
                x1: shrubPos.x,
                y1: shrubPos.y,
                z1: shrubPos.z,
                designation: DesignationFlag.GATHER_PLANT,
              },
            ]
          : []),
        { kind: "AddWorkOrder", reactionCode: "MAKE_BED", batchSize: 3, conditions: [] },
      ]);

      for (let t = 1; t <= 120; t++) {
        stepWorld(world, []);
        if (saveAtTick !== undefined && t === saveAtTick) {
          const bytes = serializeWorld(world);
          world = deserializeWorld(bytes, raws);
          expect(() => auditWorldInvariants(world)).not.toThrow();
        }
      }
      expect(() => auditWorldInvariants(world)).not.toThrow();
      return hashWorld(world);
    };

    const hashRun1 = runScenario();
    const hashRun2 = runScenario();
    const hashReloaded = runScenario(60);

    expect(hashRun1).toBe(hashRun2);
    expect(hashReloaded).toBe(hashRun1);
  });

  test("7. Regression: JobKind labels 1:1 (0..34), DESIGNATE wheel scroll, and LOOK cursorStack Z match", () => {
    // 1. Every JobKind (0..34) maps 1:1 to its expected human-readable label.
    const expectedJobLabels: Readonly<Record<JobKind, string>> = {
      [JobKind.NONE]: "Idle",
      [JobKind.MINE]: "Mining",
      [JobKind.SMOOTH]: "Smoothing",
      [JobKind.HAUL]: "Hauling",
      [JobKind.CONSTRUCT]: "Building",
      [JobKind.REACTION]: "Crafting",
      [JobKind.FARM_PLANT]: "Planting",
      [JobKind.FARM_HARVEST]: "Harvesting",
      [JobKind.DRINK]: "Drinking",
      [JobKind.EAT]: "Eating",
      [JobKind.SLEEP]: "Sleeping",
      [JobKind.ATTACK]: "Combat",
      [JobKind.PULL_LEVER]: "Pulling Lever",
      [JobKind.EQUIP_UNIFORM]: "Equipping Uniform",
      [JobKind.RESCUE_PATIENT]: "Rescuing Patient",
      [JobKind.MEDICAL_DIAGNOSE]: "Diagnosing",
      [JobKind.MEDICAL_SUTURE]: "Suturing",
      [JobKind.MEDICAL_SET_FRACTURE]: "Setting Fracture",
      [JobKind.MEDICAL_WASH]: "Washing Wound",
      [JobKind.MEDICAL_CARE_NEEDS]: "Caring for Patient",
      [JobKind.SQUAD_TRAIN]: "Training",
      [JobKind.SQUAD_STATION]: "Stationed",
      [JobKind.SHOP_LUXURY]: "Shopping",
      [JobKind.SOCIALIZE_TAVERN]: "Tavern Visit",
      [JobKind.PRAY_TEMPLE]: "Praying",
      [JobKind.VISIT_GUILDHALL]: "Guild Study",
      [JobKind.STRANGE_MOOD]: "Strange Mood",
      [JobKind.PASTURE_GRAZE]: "Grazing",
      [JobKind.DRAG_TO_SAFETY]: "Dragging to Safety",
      [JobKind.SUPPLY_FEED]: "Supplying",
      [JobKind.SAPPER_BREACH]: "Sapping",
      [JobKind.RETREAT_EDGE]: "Retreating",
      [JobKind.CONSTRUCT_TERRAIN]: "Constructing",
      [JobKind.CHOP_TREE]: "Chopping Tree",
      [JobKind.GATHER_PLANT]: "Gathering Plant",
      [JobKind.SIGN_MANIFEST]: "Appraising Manifest",
      [JobKind.OFFICIATE_FUNERAL]: "Officiating Funeral",
      [JobKind.COUNSEL_CITIZEN]: "Counseling Citizen",
      [JobKind.BLESS_SQUAD]: "Blessing Squad",
    };
    const allJobKinds = Object.values(JobKind);
    expect(allJobKinds.length).toBe(39);
    for (const kind of allJobKinds) {
      expect(formatJobKindLabel(kind)).toBe(expectedJobLabels[kind]);
    }

    // 2. Build a small world to verify mouse WHEEL in DESIGNATE and LOOK Z-mismatch fallback.
    const world = createWorld({
      width: 16,
      height: 16,
      depth: 4,
      seed: 9099,
      raws,
      fillShape: TileShape.FLOOR,
      fillMaterialCode: "GRANITE",
    });
    for (let y = 0; y < 16; y++) {
      for (let x = 0; x < 16; x++) {
        setTileRevealed(world.grid, x, y, 1, true);
        setTileRevealed(world.grid, x, y, 2, true);
      }
    }
    const dwarfZ1 = spawnUnit(world, world.dwarfCreatureTypeId, 5, 5, 1);
    const dwarfZ2 = spawnUnit(world, world.dwarfCreatureTypeId, 5, 5, 2);

    const snapBuf = createDoubleBufferedSnapshot(16, 16);
    // Publish with camZ=1 (so cell.visibleZ === 1) but stale cursorTile at z=2.
    publishSnapshot(snapBuf, createReadonlyWorldView(world), {
      camX: 0,
      camY: 0,
      camZ: 1,
      paused: false,
      cursorTile: { x: 5, y: 5, z: 2 },
    });
    const frame = readSnapshot(snapBuf);
    expect(frame.meta.cursorStack?.z).toBe(2);

    // getLookStackEntries must ignore mismatched cursorStack.z (2 !== cell.visibleZ 1)
    // and fall back to the visible tile on z=1.
    const lookEntries = getLookStackEntries(frame, 5, 5, raws);
    expect(lookEntries.some((e) => e.kind === "UNIT" && e.unit.id === dwarfZ1)).toBe(true);
    expect(lookEntries.some((e) => e.kind === "UNIT" && e.unit.id === dwarfZ2)).toBe(false);

    // 3. Mouse WHEEL in DESIGNATE with open activeList scrolls list without firing chord 'j'.
    const ui = createClientUiState(1, "NORMAL");
    handleKeyInput(ui, { key: "d" }, frame, raws);
    expect(ui.mode).toBe("DESIGNATE");
    expect(ui.activeList).not.toBeNull();
    const initialCursor = ui.activeList?.cursor ?? 0;

    handleMouseInput(ui, { kind: "WHEEL", pixelX: 36, pixelY: 36, deltaY: 1 }, 18, frame, raws);
    expect(ui.mode).toBe("DESIGNATE");
    expect(ui.activeList).not.toBeNull();
    expect(ui.activeList?.cursor).toBe(initialCursor + 1);
    expect(ui.selectedDesignation).not.toBe(DesignationFlag.STAIR_DOWN);

    handleMouseInput(ui, { kind: "WHEEL", pixelX: 36, pixelY: 36, deltaY: -1 }, 18, frame, raws);
    expect(ui.activeList).not.toBeNull();
    expect(ui.activeList?.cursor).toBe(initialCursor);
  });
});
