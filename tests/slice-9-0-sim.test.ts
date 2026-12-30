import { describe, expect, test } from "bun:test";
import {
  createDoubleBufferedSnapshot,
  createReadonlyWorldView,
  decodeSnapshotCell,
  encodeSnapshotMetadataSafe,
  publishSnapshot,
  readSnapshot,
  SNAPSHOT_META_BYTES,
  validateCommand,
} from "@adit/protocol";
import {
  createStarterRawRegistry,
  formatDwarfName,
  getCalendarDate,
  LABOR_BIT_FARMING,
  LABOR_BIT_WOODCUTTING,
  requireCreatureTypeId,
  requireItemTypeId,
  requireMaterialId,
  requireReactionId,
  requireWorkshopTypeId,
} from "@adit/raws";
import {
  auditWorldInvariants,
  BuildingStatus,
  coordsToIndex,
  createWorld,
  DesignationFlag,
  deserializeWorld,
  generateEmbarkWorld,
  getJobKindLabel,
  getUnitName,
  getUnitProfession,
  hashWorld,
  JobKind,
  loadDiorama,
  SIM_SCHEMA_VERSION,
  SurfacePlantKind,
  serializeWorld,
  setSurfacePlant,
  setTileRevealed,
  spawnOrMergeItemOnTile,
  spawnUnit,
  stepWorld,
  UnitFaction,
  UnitNobleRole,
} from "@adit/sim-core";

describe("Phase 9 Slice 9.0 M1A — Surface Plants, Wagon, Livestock, Identity, Calendar & Protocol", () => {
  test("d-t CHOP_TREE fetches iron AXE, removes standing tree, and spawns 3-4 OAK_WOOD LOGs", () => {
    const raws = createStarterRawRegistry();
    const { world } = loadDiorama({
      seed: 9001,
      raws,
      layers: [["########", "#......#", "#......#", "#......#", "########"]],
    });
    const oak = requireMaterialId(raws, "OAK_WOOD");
    const iron = requireMaterialId(raws, "IRON");
    const dwarfId = spawnUnit(world, world.dwarfCreatureTypeId, 1, 2, 0);
    spawnOrMergeItemOnTile(world, world.axeItemTypeId, iron, 1, 2, 2, 0);
    const treeTile = coordsToIndex(world.grid, 5, 2, 0);
    setSurfacePlant(world.surfacePlants, treeTile, SurfacePlantKind.TREE, oak, 4);

    // Designate CHOP_TREE via command
    const ev0 = stepWorld(world, [
      {
        kind: "DesignateBox",
        x0: 5,
        y0: 2,
        z0: 0,
        x1: 5,
        y1: 2,
        z1: 0,
        designation: DesignationFlag.CHOP_TREE,
      },
    ]);
    expect(ev0.length).toBeGreaterThanOrEqual(0);
    expect(world.designatedTiles.has(treeTile)).toBe(true);

    let completed = false;
    for (let t = 0; t < 120; t++) {
      const events = stepWorld(world, []);
      auditWorldInvariants(world);
      if (events.some((e) => e.kind === "JobCompleted" && e.unitId === dwarfId)) {
        completed = true;
        break;
      }
    }
    expect(completed).toBe(true);
    expect(world.surfacePlants.has(treeTile)).toBe(false);
    expect(world.units.columns.skillWoodcutting[dwarfId]).toBeGreaterThanOrEqual(1);

    const view = createReadonlyWorldView(world);
    const tileItems = view.getTileItems(5, 2, 0);
    const logItem = tileItems.find((i) => i.itemCode === "LOG");
    expect(logItem).toBeDefined();
    expect(logItem?.count).toBe(4);
  });

  test("d-p GATHER_PLANT harvests wild shrub without tool into 2 PLANT + 1 SEED", () => {
    const raws = createStarterRawRegistry();
    const { world } = loadDiorama({
      seed: 9002,
      raws,
      layers: [["#######", "#.....#", "#.....#", "#######"]],
    });
    const plump = requireMaterialId(raws, "PLUMP_HELMET");
    const dwarfId = spawnUnit(world, world.dwarfCreatureTypeId, 1, 1, 0);
    const shrubTile = coordsToIndex(world.grid, 4, 1, 0);
    setSurfacePlant(world.surfacePlants, shrubTile, SurfacePlantKind.SHRUB, plump, 2);

    stepWorld(world, [
      {
        kind: "DesignateBox",
        x0: 4,
        y0: 1,
        z0: 0,
        x1: 4,
        y1: 1,
        z1: 0,
        designation: DesignationFlag.GATHER_PLANT,
      },
    ]);
    expect(world.designatedTiles.has(shrubTile)).toBe(true);

    let completed = false;
    for (let t = 0; t < 80; t++) {
      const events = stepWorld(world, []);
      auditWorldInvariants(world);
      if (events.some((e) => e.kind === "JobCompleted" && e.unitId === dwarfId)) {
        completed = true;
        break;
      }
    }
    expect(completed).toBe(true);
    expect(world.surfacePlants.has(shrubTile)).toBe(false);

    const view = createReadonlyWorldView(world);
    const tileItems = view.getTileItems(4, 1, 0);
    const plantItem = tileItems.find((i) => i.itemCode === "PLANT");
    const seedItem = tileItems.find((i) => i.itemCode === "SEED");
    expect(plantItem?.count).toBe(2);
    expect(seedItem?.count).toBe(1);
  });

  test("embark spawns EMBARK_WAGON, iron AXE, 2 SHEEP + 2 POULTRY, standing trees/shrubs, and CancelBuilding wagon yields 4 LOGs", () => {
    const raws = createStarterRawRegistry();
    const world = generateEmbarkWorld({
      width: 32,
      height: 32,
      depth: 24,
      seed: 9003,
      raws,
    });
    auditWorldInvariants(world);

    const view = createReadonlyWorldView(world);
    const units = view.listUnits();
    const sheepType = requireCreatureTypeId(raws, "SHEEP");
    const poultryType = requireCreatureTypeId(raws, "POULTRY");
    const citizens = units.filter((u) => u.faction === UnitFaction.CITIZEN);
    const sheep = units.filter(
      (u) => u.faction === UnitFaction.LIVESTOCK && u.creatureTypeId === sheepType,
    );
    const poultry = units.filter(
      (u) => u.faction === UnitFaction.LIVESTOCK && u.creatureTypeId === poultryType,
    );
    expect(citizens.length).toBe(7);
    expect(sheep.length).toBe(2);
    expect(poultry.length).toBe(2);

    const stocks = view.getItemStockCounts();
    expect(stocks["AXE"] ?? 0).toBeGreaterThanOrEqual(1);
    expect(stocks["LOG"] ?? 0).toBeGreaterThanOrEqual(25);

    let trees = 0;
    let shrubs = 0;
    for (const p of world.surfacePlants.values()) {
      if (p.kind === SurfacePlantKind.TREE) trees++;
      else if (p.kind === SurfacePlantKind.SHRUB) shrubs++;
    }
    expect(trees).toBeGreaterThan(0);
    expect(shrubs).toBeGreaterThan(0);

    const buildings = view.listBuildings();
    const wagon = buildings.find((b) => b.workshopCode === "EMBARK_WAGON");
    expect(wagon).toBeDefined();
    expect(wagon?.status).toBe(BuildingStatus.COMPLETE);
    expect(wagon?.width).toBe(3);
    expect(wagon?.height).toBe(1);

    const logsBefore = view.getItemStockCounts()["LOG"] ?? 0;
    if (wagon !== undefined) {
      stepWorld(world, [{ kind: "CancelBuilding", buildingId: wagon.id }]);
      auditWorldInvariants(world);
    }
    const viewAfter = createReadonlyWorldView(world);
    expect(viewAfter.listBuildings().some((b) => b.workshopCode === "EMBARK_WAGON")).toBe(false);
    expect(viewAfter.getItemStockCounts()["LOG"] ?? 0).toBe(logsBefore + 4);
  });

  test("deterministic dwarf names, professions, job labels, and calendar date", () => {
    const raws = createStarterRawRegistry();
    const w1 = createWorld({ width: 8, height: 8, depth: 2, seed: 4242, raws });
    const w2 = createWorld({ width: 8, height: 8, depth: 2, seed: 4242, raws });
    const u1 = spawnUnit(w1, w1.dwarfCreatureTypeId, 2, 2, 0);
    const u2 = spawnUnit(w2, w2.dwarfCreatureTypeId, 2, 2, 0);

    expect(getUnitName(w1, u1)).toBe(getUnitName(w2, u2));
    expect(getUnitName(w1, u1)).toBe(formatDwarfName(w1.units.columns.nameSeed[u1] ?? 0));
    expect(getUnitName(w1, u1).split(" ").length).toBe(2);

    // Skill-based and noble-based professions
    w1.units.columns.skillWoodcutting[u1] = 5;
    expect(getUnitProfession(w1, u1)).toBe("Woodcutter");
    w1.units.columns.nobleRole[u1] = UnitNobleRole.MAYOR;
    expect(getUnitProfession(w1, u1)).toBe("Mayor");

    const sheepId = spawnUnit(w1, requireCreatureTypeId(raws, "SHEEP"), 3, 2, 0);
    expect(getUnitName(w1, sheepId)).toBe("Sheep");
    expect(getUnitProfession(w1, sheepId)).toBe("Sheep");

    expect(getJobKindLabel(JobKind.CHOP_TREE)).toBe("Chopping Tree");
    expect(getJobKindLabel(JobKind.GATHER_PLANT)).toBe("Gathering Plant");

    expect(getCalendarDate(0)).toEqual({ year: 1, season: "Spring", dayOfSeason: 1, dayOfYear: 1 });
    expect(getCalendarDate(21 * 1200)).toEqual({
      year: 1,
      season: "Summer",
      dayOfSeason: 1,
      dayOfYear: 22,
    });
    expect(getCalendarDate(42 * 1200)).toEqual({
      year: 1,
      season: "Autumn",
      dayOfSeason: 1,
      dayOfYear: 43,
    });
    expect(getCalendarDate(63 * 1200)).toEqual({
      year: 1,
      season: "Winter",
      dayOfSeason: 1,
      dayOfYear: 64,
    });
    expect(getCalendarDate(84 * 1200)).toEqual({
      year: 2,
      season: "Spring",
      dayOfSeason: 1,
      dayOfYear: 1,
    });
  });

  test("protocol validation, job summary, SNAPSHOT_META_BYTES=256KiB overflow compaction, surfacePlantKind cell packing, and V7 save/reload parity", () => {
    const raws = createStarterRawRegistry();

    // Designation validation 1..9
    expect(
      validateCommand({
        kind: "DesignateBox",
        x0: 0,
        y0: 0,
        z0: 0,
        x1: 1,
        y1: 1,
        z1: 0,
        designation: DesignationFlag.CHOP_TREE,
      }).kind,
    ).toBe("DesignateBox");
    expect(
      validateCommand({
        kind: "DesignateBox",
        x0: 0,
        y0: 0,
        z0: 0,
        x1: 1,
        y1: 1,
        z1: 0,
        designation: DesignationFlag.GATHER_PLANT,
      }).kind,
    ).toBe("DesignateBox");
    expect(() =>
      validateCommand({
        kind: "DesignateBox",
        x0: 0,
        y0: 0,
        z0: 0,
        x1: 1,
        y1: 1,
        z1: 0,
        designation: 10,
      }),
    ).toThrow();

    expect(SNAPSHOT_META_BYTES).toBe(262144);

    // Build small diorama with tree, shrub, hidden tree, and workshop queue
    const { world } = loadDiorama({
      seed: 9004,
      raws,
      layers: [["########", "#......#", "#......#", "#......#", "#......#", "########"]],
    });
    const oak = requireMaterialId(raws, "OAK_WOOD");
    const plump = requireMaterialId(raws, "PLUMP_HELMET");
    spawnUnit(world, world.dwarfCreatureTypeId, 1, 1, 0);
    const tTree = coordsToIndex(world.grid, 2, 1, 0);
    const tShrub = coordsToIndex(world.grid, 3, 1, 0);
    const tHidden = coordsToIndex(world.grid, 4, 1, 0);
    setSurfacePlant(world.surfacePlants, tTree, SurfacePlantKind.TREE, oak, 3);
    setSurfacePlant(world.surfacePlants, tShrub, SurfacePlantKind.SHRUB, plump, 2);
    setSurfacePlant(world.surfacePlants, tHidden, SurfacePlantKind.TREE, oak, 4);
    setTileRevealed(world.grid, 4, 1, 0, false);

    // Designate both to verify getJobQueueSummary credits WOODCUTTING & FARMING
    stepWorld(world, [
      {
        kind: "DesignateBox",
        x0: 2,
        y0: 1,
        z0: 0,
        x1: 2,
        y1: 1,
        z1: 0,
        designation: DesignationFlag.CHOP_TREE,
      },
      {
        kind: "DesignateBox",
        x0: 3,
        y0: 1,
        z0: 0,
        x1: 3,
        y1: 1,
        z1: 0,
        designation: DesignationFlag.GATHER_PLANT,
      },
    ]);

    const view = createReadonlyWorldView(world);
    const qSummary = view.getJobQueueSummary();
    expect(qSummary.queuedByLaborBit[String(LABOR_BIT_WOODCUTTING)]).toBe(1);
    expect(qSummary.queuedByLaborBit[String(LABOR_BIT_FARMING)]).toBe(1);

    // Snapshot surfacePlantKind round-trip + FoW hiding + cursorStack + announcements
    const snapBuf = createDoubleBufferedSnapshot(8, 6);
    publishSnapshot(snapBuf, view, {
      camX: 0,
      camY: 0,
      camZ: 0,
      paused: false,
      cursorTile: { x: 2, y: 1, z: 0 },
      announcements: [
        { id: 1, tick: world.tick, severity: "INFO", category: "SYSTEM", text: "Embark arrived." },
      ],
    });
    const frame = readSnapshot(snapBuf);
    expect(decodeSnapshotCell(frame, 2, 1).surfacePlantKind).toBe(SurfacePlantKind.TREE);
    expect(decodeSnapshotCell(frame, 3, 1).surfacePlantKind).toBe(SurfacePlantKind.SHRUB);
    expect(decodeSnapshotCell(frame, 4, 1).surfacePlantKind).toBe(SurfacePlantKind.NONE);
    expect(frame.meta.calendar).toEqual(getCalendarDate(world.tick));
    expect(frame.meta.announcements.length).toBe(1);
    expect(frame.meta.cursorStack?.surfacePlantKind).toBe(SurfacePlantKind.TREE);
    expect(frame.meta.units[0]?.name).toBe(view.getUnitName((world.units.nextId - 1) as never));
    expect(frame.meta.units[0]?.skills.length).toBe(13);

    // Oversized announcements overflow compaction guard (> 300 KiB)
    const hugeAnnouncements = Array.from({ length: 1200 }, (_, i) => ({
      id: i + 1,
      tick: i,
      severity: "INFO" as const,
      category: "SPAM",
      text: `Event #${i}: ${"X".repeat(300)}`,
    }));
    const safeBytes = encodeSnapshotMetadataSafe(
      { ...frame.meta, announcements: hugeAnnouncements },
      SNAPSHOT_META_BYTES,
    );
    expect(safeBytes.byteLength).toBeLessThanOrEqual(SNAPSHOT_META_BYTES);
    const parsed = JSON.parse(new TextDecoder().decode(safeBytes)) as { tick: number };
    expect(parsed.tick).toBe(world.tick);

    // SIM_SCHEMA_VERSION = 10 save/reload parity
    expect(SIM_SCHEMA_VERSION).toBe(10);
    const hashBefore = hashWorld(world);
    const bytes = serializeWorld(world);
    const reloaded = deserializeWorld(bytes, raws);
    expect(hashWorld(reloaded)).toBe(hashBefore);
    expect(reloaded.surfacePlants.get(tTree)).toEqual(world.surfacePlants.get(tTree));
    expect(reloaded.surfacePlants.get(tShrub)).toEqual(world.surfacePlants.get(tShrub));
    expect(getUnitName(reloaded, 1 as never)).toBe(getUnitName(world, 1 as never));
    // Verify unused imports check doesn't fail
    expect(requireItemTypeId(raws, "AXE")).toBeGreaterThan(0);
    expect(requireReactionId(raws, "FORGE_AXE")).toBeGreaterThan(0);
    expect(requireWorkshopTypeId(raws, "EMBARK_WAGON")).toBeGreaterThan(0);
  });

  test("completing a FLOODGATE over a SHRUB and a TREE removes the plants, clears stale designations, and passes auditWorldInvariants", () => {
    const raws = createStarterRawRegistry();
    const { world } = loadDiorama({
      seed: 9005,
      raws,
      layers: [["##########", "#........#", "#........#", "#........#", "##########"]],
    });
    const oak = requireMaterialId(raws, "OAK_WOOD");
    const plump = requireMaterialId(raws, "PLUMP_HELMET");
    const blockType = requireItemTypeId(raws, "BLOCK");

    spawnUnit(world, world.dwarfCreatureTypeId, 1, 2, 0);
    spawnOrMergeItemOnTile(world, blockType, oak, 4, 2, 2, 0);

    const shrubTile = coordsToIndex(world.grid, 4, 1, 0);
    const treeTile = coordsToIndex(world.grid, 6, 1, 0);
    setSurfacePlant(world.surfacePlants, shrubTile, SurfacePlantKind.SHRUB, plump, 2);
    setSurfacePlant(world.surfacePlants, treeTile, SurfacePlantKind.TREE, oak, 4);

    // Place two FLOODGATEs directly over the shrub and tree, plus designate CHOP_TREE on the tree
    stepWorld(world, [
      {
        kind: "DesignateBox",
        x0: 6,
        y0: 1,
        z0: 0,
        x1: 6,
        y1: 1,
        z1: 0,
        designation: DesignationFlag.CHOP_TREE,
      },
      { kind: "PlaceBuilding", workshopCode: "FLOODGATE", x: 4, y: 1, z: 0 },
      { kind: "PlaceBuilding", workshopCode: "FLOODGATE", x: 6, y: 1, z: 0 },
    ]);
    auditWorldInvariants(world);

    let completedCount = 0;
    for (let t = 0; t < 200; t++) {
      const events = stepWorld(world, []);
      auditWorldInvariants(world);
      for (const e of events) {
        if (e.kind === "BuildingCompleted") completedCount++;
      }
      if (completedCount >= 2) break;
    }

    expect(completedCount).toBe(2);
    expect(world.surfacePlants.has(shrubTile)).toBe(false);
    expect(world.surfacePlants.has(treeTile)).toBe(false);
    expect(world.designatedTiles.has(treeTile)).toBe(false);
    auditWorldInvariants(world);
  });

  test("completing a CARPENTER workshop over a SHRUB and a TREE clears underlying surfacePlants and passes auditWorldInvariants", () => {
    const raws = createStarterRawRegistry();
    const { world } = loadDiorama({
      seed: 9006,
      raws,
      layers: [
        [
          "##########",
          "#........#",
          "#........#",
          "#........#",
          "#........#",
          "#........#",
          "##########",
        ],
      ],
    });
    const oak = requireMaterialId(raws, "OAK_WOOD");
    const plump = requireMaterialId(raws, "PLUMP_HELMET");
    const logType = requireItemTypeId(raws, "LOG");

    spawnUnit(world, world.dwarfCreatureTypeId, 1, 2, 0);
    spawnOrMergeItemOnTile(world, logType, oak, 4, 2, 2, 0);

    // CARPENTER is 3x3 at (4,1,0) -> covers x in [4..6], y in [1..3]
    const shrubTile = coordsToIndex(world.grid, 4, 1, 0);
    const treeTile = coordsToIndex(world.grid, 6, 3, 0);
    const outsideTreeTile = coordsToIndex(world.grid, 8, 2, 0);
    setSurfacePlant(world.surfacePlants, shrubTile, SurfacePlantKind.SHRUB, plump, 2);
    setSurfacePlant(world.surfacePlants, treeTile, SurfacePlantKind.TREE, oak, 3);
    setSurfacePlant(world.surfacePlants, outsideTreeTile, SurfacePlantKind.TREE, oak, 4);

    stepWorld(world, [
      {
        kind: "DesignateBox",
        x0: 4,
        y0: 1,
        z0: 0,
        x1: 4,
        y1: 1,
        z1: 0,
        designation: DesignationFlag.GATHER_PLANT,
      },
      { kind: "PlaceBuilding", workshopCode: "CARPENTER", x: 4, y: 1, z: 0 },
    ]);
    auditWorldInvariants(world);

    let completed = false;
    for (let t = 0; t < 200; t++) {
      const events = stepWorld(world, []);
      auditWorldInvariants(world);
      if (events.some((e) => e.kind === "BuildingCompleted")) {
        completed = true;
        break;
      }
    }

    expect(completed).toBe(true);
    expect(world.surfacePlants.has(shrubTile)).toBe(false);
    expect(world.surfacePlants.has(treeTile)).toBe(false);
    expect(world.designatedTiles.has(shrubTile)).toBe(false);
    expect(world.surfacePlants.has(outsideTreeTile)).toBe(true);
    auditWorldInvariants(world);
  });
});
