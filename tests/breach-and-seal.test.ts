import { describe, expect, test } from "bun:test";
import path from "node:path";
import {
  buildFrameGeometry,
  createClientUiState,
  createTilesetManager,
  inspectCursorTile,
} from "@adit/client-sdl";
import {
  compileDeclarativeBlueprint,
  createDeclarativeBlueprintPlugin,
  type DeclarativeBlueprint,
  parseDeclarativeBlueprintCsv,
  parseQuickfortCsv,
  runPluginTickHooks,
} from "@adit/plugins-std";
import {
  type Command,
  createDoubleBufferedSnapshot,
  createReadonlyWorldView,
  decodeSnapshotCell,
  publishSnapshot,
  readSnapshot,
  type TickEvent,
  validateCommand,
} from "@adit/protocol";
import {
  asTileIndex,
  createStarterRawRegistry,
  LABOR_BIT_COMBAT,
  LABOR_BIT_MASONRY,
  LABOR_BIT_MINING,
  NO_REGION,
  requireCreatureTypeId,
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
  getTileDesignation,
  getTileRegion,
  getTileShape,
  getU8,
  getU32,
  hashWorld,
  isTileRevealed,
  isUnitAlive,
  LiquidKind,
  loadDiorama,
  type SimCommand,
  StratumLayer,
  serializeWorld,
  setTileAquifer,
  setTileFortOwned,
  setTileLiquid,
  setTilePrioritySeal,
  setTileRevealed,
  setTileStratumLayer,
  spawnUnit,
  stepWorld,
  TileShape,
  UnitFaction,
} from "@adit/sim-core";

const ASSETS_DIR = path.resolve(import.meta.dir, "../assets");

function assertRegionPartitionMatchesOracle(world: ReturnType<typeof loadDiorama>["world"]): void {
  const oracle = computeReferenceRegionsBfs(world.grid);
  const actual = world.regions.regionIdByTile;
  expect(actual.length).toBe(oracle.length);
  const actualToOracle = new Map<number, number>();
  const oracleToActual = new Map<number, number>();
  for (let i = 0; i < actual.length; i++) {
    const a = actual[i] ?? 0;
    const o = oracle[i] ?? 0;
    if (a === 0 || o === 0) {
      expect(a).toBe(0);
      expect(o).toBe(0);
      continue;
    }
    const prevO = actualToOracle.get(a);
    if (prevO === undefined) actualToOracle.set(a, o);
    else expect(prevO).toBe(o);
    const prevA = oracleToActual.get(o);
    if (prevA === undefined) oracleToActual.set(o, a);
    else expect(prevA).toBe(a);
  }
}

describe("Phase 7 Slice 7.4: Declarative Blueprints, Breach-and-Seal Loop & Client-SDL Rendering", () => {
  test("declarative quickfort compiles WANT_OPEN, WANT_WALL, WANT_STAIR, WANT_DOOR without command spam", () => {
    const raws = createStarterRawRegistry();
    const h = loadDiorama({
      raws,
      seed: 7401,
      layers: [
        ["##########", "#...._..##", "#..#...###", "#......_.#", "##########"],
        ["##########", "#.#.._...#", "#..#.....#", "#........#", "##########"],
      ],
    });
    const grid = h.world.grid;
    const w = grid.width;

    // Mark (2,1,1) as an active aquifer wall next to (3,1,1) WANT_WALL target floor.
    setTileAquifer(grid, 2, 1, 1, AquiferKind.LIGHT);
    const aqIdx = coordsToIndex(grid, 2, 1, 1);
    h.world.activeAquiferTiles.add(aqIdx);

    // Mark (8,3,0) as a wild/unowned subterranean cave floor next to (7,3,0) WANT_WALL open space.
    setTileStratumLayer(grid, 8, 3, 0, StratumLayer.UPPER_CAVES);
    setTileFortOwned(grid, 8, 3, 0, false);

    // Mark (1,1,0) and (2,1,0) as FORT_OWNED.
    setTileFortOwned(grid, 1, 1, 0, true);
    setTileFortOwned(grid, 2, 1, 0, true);

    const blueprint: DeclarativeBlueprint = {
      name: "test-room",
      cells: [
        // WANT_OPEN on solid wall -> MINE
        { kind: "WANT_OPEN", x: 3, y: 2, z: 0 },
        // WANT_OPEN on OPEN_SPACE -> Construct FLOOR
        { kind: "WANT_OPEN", x: 5, y: 1, z: 0 },
        // WANT_OPEN on FLOOR -> no-op
        { kind: "WANT_OPEN", x: 2, y: 1, z: 0 },
        // WANT_WALL on solid wall -> no-op
        { kind: "WANT_WALL", x: 0, y: 0, z: 0 },
        // WANT_WALL on FLOOR adjacent to active aquifer wall (2,1,1) -> PRIORITY_SEAL
        { kind: "WANT_WALL", x: 3, y: 1, z: 1 },
        // WANT_WALL on OPEN_SPACE adjacent to wild subterranean cave (8,3,0) -> PRIORITY_SEAL
        { kind: "WANT_WALL", x: 7, y: 3, z: 0 },
        // WANT_WALL on ordinary interior FORT_OWNED floor -> normal WALL (not prioritySeal)
        { kind: "WANT_WALL", x: 1, y: 1, z: 0 },
        // WANT_STAIR on solid wall -> Designate STAIR_UP_DOWN (5)
        { kind: "WANT_STAIR", x: 8, y: 2, z: 0 },
        // WANT_STAIR on OPEN_SPACE -> Construct STAIR_UP_DOWN
        { kind: "WANT_STAIR", x: 5, y: 1, z: 1 },
        // WANT_DOOR on solid wall -> MINE
        { kind: "WANT_DOOR", x: 7, y: 2, z: 0 },
        // WANT_DOOR on FLOOR -> PlaceBuilding DOOR_BUILDING
        { kind: "WANT_DOOR", x: 4, y: 1, z: 0 },
      ],
    };

    const view1 = createReadonlyWorldView(h.world);
    const cmds1 = compileDeclarativeBlueprint(blueprint, view1);

    // Verify each expected command.
    expect(cmds1).toContainEqual({
      kind: "DesignateBox",
      x0: 3,
      y0: 2,
      z0: 0,
      x1: 3,
      y1: 2,
      z1: 0,
      designation: DesignationFlag.MINE,
    });
    expect(cmds1).toContainEqual({
      kind: "DesignateConstruct",
      x: 5,
      y: 1,
      z: 0,
      constructKind: "FLOOR",
    });
    // No command for already-FLOOR WANT_OPEN at (2,1,0) or already-SOLID_WALL WANT_WALL at (0,0,0).
    expect(cmds1.some((c) => "x" in c && c.x === 2 && c.y === 1 && c.z === 0)).toBe(false);
    expect(cmds1.some((c) => "x" in c && c.x === 0 && c.y === 0 && c.z === 0)).toBe(false);

    // PRIORITY_SEAL wall next to active aquifer wall.
    expect(cmds1).toContainEqual({
      kind: "DesignateConstruct",
      x: 3,
      y: 1,
      z: 1,
      constructKind: "WALL",
      prioritySeal: true,
    });
    // PRIORITY_SEAL wall next to wild subterranean cave.
    expect(cmds1).toContainEqual({
      kind: "DesignateConstruct",
      x: 7,
      y: 3,
      z: 0,
      constructKind: "WALL",
      prioritySeal: true,
    });
    // Normal interior wall.
    const interiorWallCmd = cmds1.find(
      (c) => c.kind === "DesignateConstruct" && c.x === 1 && c.y === 1 && c.z === 0,
    );
    expect(interiorWallCmd).toEqual({
      kind: "DesignateConstruct",
      x: 1,
      y: 1,
      z: 0,
      constructKind: "WALL",
    });
    // STAIR on solid wall -> MINE STAIR_UP_DOWN
    expect(cmds1).toContainEqual({
      kind: "DesignateBox",
      x0: 8,
      y0: 2,
      z0: 0,
      x1: 8,
      y1: 2,
      z1: 0,
      designation: DesignationFlag.STAIR_UP_DOWN,
    });
    // STAIR on OPEN_SPACE -> Construct STAIR_UP_DOWN
    expect(cmds1).toContainEqual({
      kind: "DesignateConstruct",
      x: 5,
      y: 1,
      z: 1,
      constructKind: "STAIR_UP_DOWN",
    });
    // DOOR on solid wall -> MINE
    expect(cmds1).toContainEqual({
      kind: "DesignateBox",
      x0: 7,
      y0: 2,
      z0: 0,
      x1: 7,
      y1: 2,
      z1: 0,
      designation: DesignationFlag.MINE,
    });
    // DOOR on FLOOR -> PlaceBuilding DOOR_BUILDING
    expect(cmds1).toContainEqual({
      kind: "PlaceBuilding",
      workshopCode: "DOOR_BUILDING",
      x: 4,
      y: 1,
      z: 0,
    });

    // Apply all commands once and verify re-compilation emits zero duplicate spam!
    stepWorld(h.world, cmds1 as SimCommand[]);
    auditWorldInvariants(h.world);
    expect(w).toBe(10);

    const view2 = createReadonlyWorldView(h.world);
    const cmds2 = compileDeclarativeBlueprint(blueprint, view2);
    // Door at (4,1,0) is now placed (buildingId !== 0), designations and constructions match.
    expect(cmds2).toEqual([]);

    // Also verify declarative CSV parser + backward-compatible parseQuickfortCsv.
    const parsedDecl = parseDeclarativeBlueprintCsv(
      "#declarative\nW,O,X,D\n.,#,`,.\n#>\nW,W,O,O\n",
      10,
      20,
      5,
      "csv-room",
    );
    expect(parsedDecl.name).toBe("csv-room");
    expect(parsedDecl.cells.length).toBe(9);
    expect(parsedDecl.cells[0]).toEqual({ kind: "WANT_WALL", x: 10, y: 20, z: 5 });
    expect(parsedDecl.cells[1]).toEqual({ kind: "WANT_OPEN", x: 11, y: 20, z: 5 });
    expect(parsedDecl.cells[2]).toEqual({ kind: "WANT_STAIR", x: 12, y: 20, z: 5 });
    expect(parsedDecl.cells[3]).toEqual({ kind: "WANT_DOOR", x: 13, y: 20, z: 5 });
    expect(parsedDecl.cells[5]).toEqual({ kind: "WANT_WALL", x: 10, y: 20, z: 4 });

    const classic = parseQuickfortCsv("#dig\nd,d\n", 1, 2, 3);
    expect(classic.mode).toBe("DIG");
    expect(classic.commands.length).toBe(2);

    // Verify plugin hook runs strictly through ReadonlyWorldView -> Command[].
    const plugin = createDeclarativeBlueprintPlugin(blueprint, { tickInterval: 1 });
    const hookCmds = runPluginTickHooks([plugin], view2, []);
    expect(hookCmds).toEqual([]);
  });

  test("Exit Gate 2: Upper-Cave Breach-and-Seal diorama triggers CavernBreached, safety interlock, BREACH_GUARD HOLD_LINE, mason step-back, PRIORITY_SEAL wall, BreachSealed, stand-down, oracle & V6 save parity", () => {
    const raws = createStarterRawRegistry();
    // Single-Z layout (18x9):
    // Left side (x=1..6): Fortress hall (FORT_OWNED, REVEALED, SURFACE).
    // Rock wall seam at x=7 separating fortress from cave (with 1-tile thin wall at (7,4,0)).
    // Right side (x=8..16): Unrevealed UPPER_CAVES pocket with a CAVE_STALKER at (13,4,0).
    const rockMat = requireMaterialId(raws, "GRANITE");
    const h2 = loadDiorama({
      raws,
      seed: 7402,
      layers: [
        [
          "##################",
          "#......###.......#",
          "#......###.......#",
          "#......###.......#",
          "#......#.........#",
          "#......###.......#",
          "#......###.......#",
          "#......###.......#",
          "##################",
        ],
      ],
    });
    const g = h2.world.grid;
    for (let y = 1; y <= 7; y++) {
      for (let x = 1; x <= 6; x++) {
        setTileFortOwned(g, x, y, 0, true);
        setTileRevealed(g, x, y, 0, true);
        setTileStratumLayer(g, x, y, 0, StratumLayer.SURFACE);
      }
    }
    // Unrevealed upper cave starts at x=8 (x=8,y=4 is floor pocket; x=9,y=4 is floor throat into x=10..16 room).
    for (let y = 0; y <= 8; y++) {
      for (let x = 8; x <= 17; x++) {
        setTileRevealed(g, x, y, 0, false);
        setTileStratumLayer(g, x, y, 0, StratumLayer.UPPER_CAVES);
      }
    }
    // Also tag the breach wall (7,4,0) as UPPER_CAVES? Leave it revealed surface wall facing unrevealed cave at (8,4,0).
    setTileStratumLayer(g, 7, 4, 0, StratumLayer.UPPER_CAVES);

    // Confirm initial separation against brute-force oracle.
    assertRegionPartitionMatchesOracle(h2.world);
    const fortRegionInit = getTileRegion(h2.world.regions, coordsToIndex(g, 3, 4, 0));
    const caveRegionInit = getTileRegion(h2.world.regions, coordsToIndex(g, 13, 4, 0));
    expect(fortRegionInit).not.toBe(caveRegionInit);

    // Spawn a hostile CAVE_STALKER inside the unrevealed cave pocket (dormant until revealed!).
    const stalkerTypeId = requireCreatureTypeId(raws, "CAVE_STALKER");
    const stalkerId = spawnUnit(h2.world, stalkerTypeId, 13, 4, 0, LABOR_BIT_COMBAT, {
      faction: UnitFaction.HOSTILE,
    });
    expect(isTileRevealed(g, 13, 4, 0)).toBe(false);

    // Spawn a miner at (5,4,0) with a PICK, a mason at (4,2,0) with BLOCKs, and 2 soldiers at (3,3,0) & (3,5,0).
    const minerId = spawnUnit(h2.world, h2.world.dwarfCreatureTypeId, 5, 4, 0, LABOR_BIT_MINING, {
      onlyAssignedLabors: true,
    });
    const masonId = spawnUnit(h2.world, h2.world.dwarfCreatureTypeId, 4, 2, 0, LABOR_BIT_MASONRY, {
      onlyAssignedLabors: true,
    });
    const soldier1 = spawnUnit(h2.world, h2.world.dwarfCreatureTypeId, 3, 3, 0, LABOR_BIT_COMBAT, {
      onlyAssignedLabors: true,
    });
    const soldier2 = spawnUnit(h2.world, h2.world.dwarfCreatureTypeId, 3, 5, 0, LABOR_BIT_COMBAT, {
      onlyAssignedLabors: true,
    });
    expect(rockMat).toBeGreaterThan(0);

    // Boost masonry skill slightly so mason seals quickly, and give miner a pick + mason blocks.
    h2.world.units.columns.skillMasonry[masonId] = 20;
    h2.world.units.columns.skillMining[minerId] = 20;
    h2.dispatch({ kind: "SpawnDebugEntity", entityKind: "PICK", x: 5, y: 4, z: 0, count: 1 });
    h2.dispatch({
      kind: "SpawnDebugEntity",
      entityKind: "BLOCK",
      x: 4,
      y: 2,
      z: 0,
      materialCode: "GRANITE",
      count: 6,
    });

    // Create a fortress squad (initially OFF_DUTY) and assign both soldiers.
    h2.dispatch({ kind: "CreateSquad", name: "Breach Guard" });
    h2.runTicks(1);
    const squad = [...h2.world.squads.entries.values()][0];
    expect(squad).toBeDefined();
    if (squad === undefined) throw new Error("Missing squad");
    h2.dispatch({ kind: "AssignSquadMember", squadId: squad.id, unitId: soldier1 });
    h2.dispatch({ kind: "AssignSquadMember", squadId: squad.id, unitId: soldier2 });
    h2.runTicks(1);
    expect(squad.memberIds.length).toBe(2);
    expect(squad.schedule).toBe("OFF_DUTY");

    // Designate the breach wall (7,4,0) AND an adjacent safety-interlock wall (7,3,0) and (7,5,0) for mining!
    // Once (7,4,0) is mined, the safety interlock must auto-suspend (7,3,0) and (7,5,0).
    h2.dispatch({
      kind: "DesignateBox",
      x0: 7,
      y0: 3,
      z0: 0,
      x1: 7,
      y1: 5,
      z1: 0,
      designation: DesignationFlag.MINE,
    });
    h2.runTicks(1);
    expect(getTileDesignation(g, 7, 3, 0)).toBe(DesignationFlag.MINE);
    expect(getTileDesignation(g, 7, 4, 0)).toBe(DesignationFlag.MINE);
    expect(getTileDesignation(g, 7, 5, 0)).toBe(DesignationFlag.MINE);

    // Declarative blueprint defines the fortress eastern boundary at x=7 as WANT_WALL.
    // While (7,4,0) is solid rock, no construction is emitted.
    // The instant mining breaches (7,4,0), the plugin reacts to CavernBreached and emits PRIORITY_SEAL WALL!
    const boundaryBlueprint: DeclarativeBlueprint = {
      name: "east-boundary",
      cells: [
        { kind: "WANT_WALL", x: 7, y: 3, z: 0 },
        { kind: "WANT_WALL", x: 7, y: 4, z: 0 },
        { kind: "WANT_WALL", x: 7, y: 5, z: 0 },
      ],
    };
    const blueprintPlugin = createDeclarativeBlueprintPlugin(boundaryBlueprint, {
      tickInterval: 5,
    });

    let breachEvent: Extract<TickEvent, { kind: "CavernBreached" }> | null = null;
    let sealedEvent: Extract<TickEvent, { kind: "BreachSealed" }> | null = null;
    let sawBreachGuardDeployed = false;
    let sawAlertedOnBreachTick = false;
    let sawPrioritySealConstruct = false;
    let sawMidRunSaveParity = false;
    let sawSoldierSteppedBack = false;
    let soldierPlacedAtWorkTile = false;
    const masonWorkTile = coordsToIndex(g, 6, 4, 0);
    const breachTargetTile = coordsToIndex(g, 7, 4, 0);
    const workDistToTarget = 1;
    let pendingPluginCmds: Command[] = [];

    for (let t = 0; t < 200; t++) {
      const evs = stepWorld(h2.world, pendingPluginCmds as SimCommand[]);
      pendingPluginCmds = [];
      auditWorldInvariants(h2.world);

      if (soldierPlacedAtWorkTile && breachEvent !== null && sealedEvent === null) {
        const sTile = getU32(h2.world.units.columns.tileIndex, soldier1);
        const sx = sTile % g.width;
        const sy = Math.floor(sTile / g.width) % g.height;
        const distFromTarget = Math.abs(sx - 7) + Math.abs(sy - 4);
        if (
          sTile !== masonWorkTile &&
          sTile !== breachTargetTile &&
          distFromTarget > workDistToTarget
        ) {
          sawSoldierSteppedBack = true;
        }
      }

      // Run declarative plugin strictly through ReadonlyWorldView -> Command[].
      const view = createReadonlyWorldView(h2.world);
      const emitted = runPluginTickHooks([blueprintPlugin], view, evs);
      if (emitted.length > 0) {
        if (
          emitted.some(
            (c) =>
              c.kind === "DesignateConstruct" &&
              c.x === 7 &&
              c.y === 4 &&
              c.z === 0 &&
              c.constructKind === "WALL" &&
              c.prioritySeal === true,
          )
        ) {
          sawPrioritySealConstruct = true;
        }
        pendingPluginCmds.push(...emitted);
      }

      for (const ev of evs) {
        if (ev.kind === "CavernBreached" && breachEvent === null) {
          breachEvent = ev;
          expect(ev.hostilesSpotted).toBeGreaterThanOrEqual(1);
          expect(ev.exposedTiles).toBeGreaterThan(5);
          expect(ev.layer).toBe(StratumLayer.UPPER_CAVES);
          expect(isTileRevealed(g, 13, 4, 0)).toBe(true);
          expect(isUnitAlive(h2.world, stalkerId)).toBe(true);

          // Safety interlock must have suspended adjacent mining designations (7,3,0) and (7,5,0)!
          expect(getTileDesignation(g, 7, 3, 0)).toBe(DesignationFlag.NONE);
          expect(getTileDesignation(g, 7, 5, 0)).toBe(DesignationFlag.NONE);

          // Squad must be deployed as BREACH_GUARD in HOLD_LINE mode, alerted!
          expect(squad.schedule).toBe("KILL");
          expect(squad.leash).toBe("HOLD_LINE");
          expect(squad.stationTile).toBe(ev.tile);
          expect(squad.alerted).toBe(true);
          sawBreachGuardDeployed = true;
          sawAlertedOnBreachTick = true;

          // Oracle check right after breach merge!
          assertRegionPartitionMatchesOracle(h2.world);

          // Place soldier1 directly on mason's work tile (6,4,0) once breached,
          // to verify step-back yield when mason arrives!
          h2.world.units.columns.tileIndex[soldier1] = masonWorkTile;
          h2.world.units.paths.delete(soldier1);
          soldierPlacedAtWorkTile = true;
        }
        if (ev.kind === "BreachSealed" && sealedEvent === null) {
          sealedEvent = ev;
          assertRegionPartitionMatchesOracle(h2.world);
        }
      }

      // Mid-run V6 save/reload parity while breach is active!
      if (breachEvent !== null && sealedEvent === null && !sawMidRunSaveParity) {
        const hashBefore = hashWorld(h2.world);
        const bytes = serializeWorld(h2.world);
        const reloaded = deserializeWorld(bytes, raws);
        expect(hashWorld(reloaded)).toBe(hashBefore);
        auditWorldInvariants(reloaded);
        sawMidRunSaveParity = true;
      }

      if (sealedEvent !== null) break;
    }

    expect(breachEvent).not.toBeNull();
    expect(sawBreachGuardDeployed).toBe(true);
    expect(sawAlertedOnBreachTick).toBe(true);
    expect(sawPrioritySealConstruct).toBe(true);
    expect(sawMidRunSaveParity).toBe(true);
    expect(sawSoldierSteppedBack).toBe(true);
    expect(sealedEvent).not.toBeNull();

    // Verify breach wall is rebuilt as SOLID_WALL, breach objective deactivated, squad stood down!
    expect(getTileShape(g, 7, 4, 0)).toBe(TileShape.SOLID_WALL);
    const activeBreaches = [...h2.world.tactical.breachObjectives.values()].filter((b) => b.active);
    expect(activeBreaches.length).toBe(0);
    expect(squad.schedule).toBe("OFF_DUTY");
    expect(squad.alerted).toBe(false);

    // Final region split check vs brute-force oracle.
    const fortRegionEnd = getTileRegion(h2.world.regions, coordsToIndex(g, 3, 4, 0));
    const caveRegionEnd = getTileRegion(h2.world.regions, coordsToIndex(g, 13, 4, 0));
    expect(fortRegionEnd).not.toBe(caveRegionEnd);
    assertRegionPartitionMatchesOracle(h2.world);

    // Soldier1 must still be alive (stepped back cleanly, never crushed inside the sealed wall!).
    expect(isUnitAlive(h2.world, soldier1)).toBe(true);
    expect(getU32(h2.world.units.columns.tileIndex, soldier1)).not.toBe(coordsToIndex(g, 7, 4, 0));
    expect(getU8(h2.world.units.columns.alive, soldier1)).toBe(1);
    auditWorldInvariants(h2.world);
  });

  test("SetCautiousExcavation validates through protocol, controls empty-cave auto-suspend, and round-trips V6 save", () => {
    const validated = validateCommand({ kind: "SetCautiousExcavation", enabled: false });
    expect(validated).toEqual({ kind: "SetCautiousExcavation", enabled: false });
    expect(() => validateCommand({ kind: "SetCautiousExcavation", enabled: "yes" })).toThrow();

    const raws = createStarterRawRegistry();
    const h = loadDiorama({
      raws,
      seed: 7403,
      layers: [["############", "#....#.....#", "#....#.....#", "#....#.....#", "############"]],
    });
    const g = h.world.grid;
    for (let y = 0; y <= 4; y++) {
      for (let x = 6; x <= 11; x++) {
        setTileRevealed(g, x, y, 0, false);
        setTileStratumLayer(g, x, y, 0, StratumLayer.UPPER_CAVES);
      }
    }
    expect(h.world.tactical.cautiousExcavation).toBe(true);
    h.dispatch({ kind: "SetCautiousExcavation", enabled: false });
    h.runTicks(1);
    expect(h.world.tactical.cautiousExcavation).toBe(false);

    // Verify V6 save/reload preserves cautiousExcavation === false and hash equality.
    const before = hashWorld(h.world);
    const reloaded = deserializeWorld(serializeWorld(h.world), raws);
    expect(reloaded.tactical.cautiousExcavation).toBe(false);
    expect(hashWorld(reloaded)).toBe(before);

    // Mine (5,2,0) into empty unrevealed UPPER_CAVES with cautiousExcavation === false:
    // CavernBreached still fires, but adjacent mine designation (5,1,0) stays active!
    const miner = spawnUnit(h.world, h.world.dwarfCreatureTypeId, 4, 2, 0, LABOR_BIT_MINING, {
      onlyAssignedLabors: true,
    });
    h.world.units.columns.skillMining[miner] = 20;
    h.dispatch({ kind: "SpawnDebugEntity", entityKind: "PICK", x: 4, y: 2, z: 0, count: 1 });
    h.dispatch({
      kind: "DesignateBox",
      x0: 5,
      y0: 1,
      z0: 0,
      x1: 5,
      y1: 2,
      z1: 0,
      designation: DesignationFlag.MINE,
    });
    let sawBreach = false;
    for (let t = 0; t < 50; t++) {
      const evs = h.runTicks(1);
      for (const ev of evs) {
        if (ev.kind === "CavernBreached") {
          sawBreach = true;
          expect(ev.hostilesSpotted).toBe(0);
          expect(getTileDesignation(g, 5, 1, 0)).toBe(DesignationFlag.MINE);
        }
      }
      if (sawBreach) break;
    }
    expect(sawBreach).toBe(true);
  });

  test("client-sdl renders unrevealed shroud, aquifer indicator, PRIORITY_SEAL overlay, breach highlight, and cursor metadata", () => {
    const raws = createStarterRawRegistry();
    const h = loadDiorama({
      raws,
      seed: 7404,
      layers: [["######", "#....#", "#.##.#", "#....#", "######"]],
    });
    const g = h.world.grid;
    const tileset = createTilesetManager(ASSETS_DIR).current;
    const ui = createClientUiState(1);

    // Spawn a dwarf and a hostile on (1,1,0) and (4,1,0) to verify shroud hides units beneath unrevealed tiles!
    spawnUnit(h.world, h.world.dwarfCreatureTypeId, 1, 1, 0, LABOR_BIT_COMBAT);
    spawnUnit(h.world, requireCreatureTypeId(raws, "CAVE_STALKER"), 4, 1, 0, LABOR_BIT_COMBAT, {
      faction: UnitFaction.HOSTILE,
    });

    // Baseline: all tiles revealed.
    const viewRev = createReadonlyWorldView(h.world);
    const snapBuf = createDoubleBufferedSnapshot(6, 5);
    publishSnapshot(snapBuf, viewRev, { camX: 0, camY: 0, camZ: 0, paused: false });
    const frameRev = readSnapshot(snapBuf);
    const geomRev = buildFrameGeometry(frameRev, ui, tileset, raws);

    // Now set (4,1,0) unrevealed HELL, (2,2,0) revealed LIGHT aquifer, (3,2,0) revealed HEAVY aquifer,
    // (2,1,0) PRIORITY_SEAL construction wall, and add an active breach objective at (3,1,0).
    setTileRevealed(g, 4, 1, 0, false);
    setTileStratumLayer(g, 4, 1, 0, StratumLayer.HELL);
    setTileAquifer(g, 2, 2, 0, AquiferKind.LIGHT);
    setTileAquifer(g, 3, 2, 0, AquiferKind.HEAVY);
    stepWorld(h.world, [
      { kind: "DesignateConstruct", x: 2, y: 1, z: 0, constructKind: "WALL", prioritySeal: true },
    ]);
    h.world.tactical.breachObjectives.set(1, {
      id: 1,
      tile: asTileIndex(coordsToIndex(g, 3, 1, 0)),
      layer: StratumLayer.UPPER_CAVES,
      fortRegionId: getTileRegion(h.world.regions, coordsToIndex(g, 1, 1, 0)),
      fortSeedTile: asTileIndex(coordsToIndex(g, 1, 1, 0)),
      wildSeedTile: asTileIndex(coordsToIndex(g, 4, 1, 0)),
      squadId: null,
      active: true,
    });

    const view = createReadonlyWorldView(h.world);
    publishSnapshot(snapBuf, view, { camX: 0, camY: 0, camZ: 0, paused: false });
    const frame = readSnapshot(snapBuf);
    expect(frame.meta.breaches?.length).toBe(1);
    expect(frame.meta.breaches?.[0]).toEqual({
      id: 1,
      x: 3,
      y: 1,
      z: 0,
      layer: StratumLayer.UPPER_CAVES,
      active: true,
    });

    const geom = buildFrameGeometry(frame, ui, tileset, raws);
    // Unrevealed tile hides the hostile unit at (4,1,0) -> fewer unit quads than baseline!
    expect(geom.layerCounts.units).toBeLessThan(geomRev.layerCounts.units);
    // Aquifer indicators add fluid quads!
    expect(geom.layerCounts.fluid).toBeGreaterThan(geomRev.layerCounts.fluid);
    // PRIORITY_SEAL + active breach highlight add overlay quads!
    expect(geom.layerCounts.overlays).toBeGreaterThan(geomRev.layerCounts.overlays);

    // Cursor inspection metadata strings:
    const inspShroud = inspectCursorTile(frame, 4, 1, raws);
    expect(inspShroud.summary).toContain("UNREVEALED");
    expect(inspShroud.summary).not.toContain("STRATUM:");
    expect(inspShroud.summary).not.toContain("AQUIFER");
    expect(inspShroud.summary).not.toContain("PRIORITY_SEAL");
    expect(inspShroud.summary).not.toContain("Unit #");

    const inspLight = inspectCursorTile(frame, 2, 2, raws);
    expect(inspLight.summary).toContain("AQUIFER:LIGHT");

    const inspHeavy = inspectCursorTile(frame, 3, 2, raws);
    expect(inspHeavy.summary).toContain("AQUIFER:HEAVY");

    const inspSeal = inspectCursorTile(frame, 2, 1, raws);
    expect(inspSeal.summary).toContain("PRIORITY_SEAL");
  });

  test("BREACH_GUARD soldier steps 1 walkable tile back cleanly when PRIORITY_SEAL mason arrives", () => {
    const raws = createStarterRawRegistry();
    const h = loadDiorama({
      raws,
      seed: 7405,
      layers: [["##########", "#........#", "#........#", "#........#", "##########"]],
    });
    const g = h.world.grid;
    const breachTile = coordsToIndex(g, 5, 2, 0);
    const workTile = coordsToIndex(g, 4, 2, 0);
    const fortSeed = coordsToIndex(g, 2, 2, 0);
    const wildSeed = coordsToIndex(g, 8, 2, 0);

    const mason = spawnUnit(h.world, h.world.dwarfCreatureTypeId, 3, 2, 0, LABOR_BIT_MASONRY, {
      onlyAssignedLabors: true,
    });
    const soldier = spawnUnit(h.world, h.world.dwarfCreatureTypeId, 4, 2, 0, LABOR_BIT_COMBAT, {
      onlyAssignedLabors: true,
    });
    h.world.units.columns.skillMasonry[mason] = 20;
    h.dispatch({
      kind: "SpawnDebugEntity",
      entityKind: "BLOCK",
      x: 3,
      y: 2,
      z: 0,
      materialCode: "GRANITE",
      count: 2,
    });
    h.dispatch({ kind: "CreateSquad", name: "Guard" });
    h.runTicks(1);
    const squad = [...h.world.squads.entries.values()][0];
    expect(squad).toBeDefined();
    if (squad === undefined) throw new Error("Missing squad");
    h.dispatch({ kind: "AssignSquadMember", squadId: squad.id, unitId: soldier });
    h.runTicks(1);

    squad.schedule = "KILL";
    squad.leash = "HOLD_LINE";
    squad.stationTile = workTile;
    h.world.tactical.breachObjectives.set(1, {
      id: 1,
      tile: breachTile,
      layer: StratumLayer.UPPER_CAVES,
      fortRegionId: getTileRegion(h.world.regions, fortSeed),
      fortSeedTile: fortSeed,
      wildSeedTile: wildSeed,
      squadId: squad.id,
      active: true,
    });
    h.dispatch({
      kind: "DesignateConstruct",
      x: 5,
      y: 2,
      z: 0,
      constructKind: "WALL",
      prioritySeal: true,
    });

    let yielded = false;
    for (let t = 0; t < 40; t++) {
      h.runTicks(1);
      const sTile = getU32(h.world.units.columns.tileIndex, soldier);
      if (sTile !== workTile) {
        yielded = true;
        // Must have stepped exactly 1 tile away (Chebyshev distance 1).
        const sx = sTile % g.width;
        const sy = Math.floor(sTile / g.width) % g.height;
        expect(Math.max(Math.abs(sx - 4), Math.abs(sy - 2))).toBe(1);
        break;
      }
    }
    expect(yielded).toBe(true);
    expect(isUnitAlive(h.world, soldier)).toBe(true);
    auditWorldInvariants(h.world);
  });

  test("double-cave breach creates separate objectives so sealing Cave A keeps squad deployed for Cave B", () => {
    const raws = createStarterRawRegistry();
    const stalkerType = requireCreatureTypeId(raws, "CAVE_STALKER");
    const granite = requireMaterialId(raws, "GRANITE");
    const h2 = loadDiorama({
      raws,
      seed: 7451,
      layers: [
        [
          "###########",
          "#...#.#...#",
          "#...#.#...#",
          "#####.#####",
          "#.........#",
          "#.........#",
          "###########",
        ],
      ],
    });
    const g2 = h2.world.grid;
    // Set Cave A (x=1..3,y=1..2) & Cave B (x=7..9,y=1..2) unrevealed UPPER_CAVES; open corner walls at (4,2) & (6,2)
    // and keep solid wall at (5,2,0) touching both caves when mined.
    applyTileGeometryAndUpdateRegions(h2.world, [
      { x: 4, y: 2, z: 0, shape: TileShape.FLOOR, materialId: granite, naturalFlag: true },
      { x: 6, y: 2, z: 0, shape: TileShape.FLOOR, materialId: granite, naturalFlag: true },
      { x: 5, y: 2, z: 0, shape: TileShape.SOLID_WALL, materialId: granite, naturalFlag: true },
      { x: 5, y: 1, z: 0, shape: TileShape.SOLID_WALL, materialId: granite, naturalFlag: true },
      { x: 5, y: 3, z: 0, shape: TileShape.FLOOR, materialId: granite, naturalFlag: true },
    ]);
    for (let y = 1; y <= 2; y++) {
      for (let x = 1; x <= 4; x++) {
        setTileRevealed(g2, x, y, 0, false);
        setTileStratumLayer(g2, x, y, 0, StratumLayer.UPPER_CAVES);
      }
      for (let x = 6; x <= 9; x++) {
        setTileRevealed(g2, x, y, 0, false);
        setTileStratumLayer(g2, x, y, 0, StratumLayer.UPPER_CAVES);
      }
    }
    setTileRevealed(g2, 5, 2, 0, true);

    spawnUnit(h2.world, stalkerType, 2, 1, 0);
    spawnUnit(h2.world, stalkerType, 8, 1, 0);
    const miner = spawnUnit(h2.world, h2.world.dwarfCreatureTypeId, 5, 3, 0, LABOR_BIT_MINING, {
      onlyAssignedLabors: true,
    });
    const soldier = spawnUnit(h2.world, h2.world.dwarfCreatureTypeId, 4, 4, 0, LABOR_BIT_COMBAT, {
      onlyAssignedLabors: true,
    });
    h2.world.units.columns.skillMining[miner] = 20;
    h2.dispatch({ kind: "SpawnDebugEntity", entityKind: "PICK", x: 5, y: 3, z: 0, count: 1 });
    h2.dispatch({ kind: "CreateSquad", name: "Double Breach Guard" });
    h2.runTicks(1);
    const squad = [...h2.world.squads.entries.values()][0];
    if (squad === undefined) throw new Error("Missing squad");
    h2.dispatch({ kind: "AssignSquadMember", squadId: squad.id, unitId: soldier });
    h2.dispatch({
      kind: "DesignateBox",
      x0: 5,
      y0: 2,
      z0: 0,
      x1: 5,
      y1: 2,
      z1: 0,
      designation: DesignationFlag.MINE,
    });

    let breached = false;
    for (let t = 0; t < 80; t++) {
      const evs = stepWorld(h2.world, t === 0 ? [] : []);
      if (t === 0) {
        h2.runTicks(1);
        continue;
      }
      auditWorldInvariants(h2.world);
      if (evs.some((e) => e.kind === "CavernBreached")) {
        breached = true;
        break;
      }
    }
    expect(breached).toBe(true);
    expect(squad.schedule).toBe("KILL");
    const activeAfterBreach = [...h2.world.tactical.breachObjectives.values()].filter(
      (b) => b.active,
    );
    expect(activeAfterBreach.length).toBe(2);

    // Seal ONLY Cave A at (4,2,0), leaving Cave B (and its live hostile!) connected to fort!
    applyTileGeometryAndUpdateRegions(h2.world, [
      { x: 4, y: 2, z: 0, shape: TileShape.SOLID_WALL, materialId: granite, naturalFlag: false },
    ]);
    stepWorld(h2.world, []);
    auditWorldInvariants(h2.world);

    const activeAfterCaveA = [...h2.world.tactical.breachObjectives.values()].filter(
      (b) => b.active,
    );
    expect(activeAfterCaveA.length).toBe(1);
    expect(squad.schedule).toBe("KILL");

    // Now seal Cave B at (6,2,0) -> final BreachSealed emits and squad stands down to OFF_DUTY!
    applyTileGeometryAndUpdateRegions(h2.world, [
      { x: 6, y: 2, z: 0, shape: TileShape.SOLID_WALL, materialId: granite, naturalFlag: false },
    ]);
    const finalEvs = stepWorld(h2.world, []);
    expect(finalEvs.some((e) => e.kind === "BreachSealed")).toBe(true);
    expect([...h2.world.tactical.breachObjectives.values()].filter((b) => b.active).length).toBe(0);
    expect(squad.schedule).toBe("OFF_DUTY");
    auditWorldInvariants(h2.world);
  });

  test("fortSeedTile === breachTile fallback seals cleanly when breachTile is walled off", () => {
    const raws = createStarterRawRegistry();
    const granite = requireMaterialId(raws, "GRANITE");
    const h = loadDiorama({
      raws,
      seed: 7455,
      layers: [["#####", "#...#", "#...#", "#...#", "#####"]],
    });
    const g = h.world.grid;
    const breachTile = asTileIndex(coordsToIndex(g, 2, 2, 0));
    const wildTile = asTileIndex(coordsToIndex(g, 3, 2, 0));
    const reg = getTileRegion(h.world.regions, breachTile);
    h.world.tactical.nextBreachId = 2;
    h.world.tactical.breachObjectives.set(1, {
      id: 1,
      tile: breachTile,
      layer: StratumLayer.UPPER_CAVES,
      fortRegionId: reg,
      fortSeedTile: breachTile,
      wildSeedTile: wildTile,
      squadId: null,
      active: true,
    });

    applyTileGeometryAndUpdateRegions(h.world, [
      { x: 2, y: 2, z: 0, shape: TileShape.SOLID_WALL, materialId: granite, naturalFlag: false },
    ]);
    const evs = stepWorld(h.world, []);
    expect(evs.some((e) => e.kind === "BreachSealed" && e.breachId === 1)).toBe(true);
    expect(h.world.tactical.breachObjectives.get(1)?.active).toBe(false);
    auditWorldInvariants(h.world);
  });

  test("walling over wildSeedTile on a 2-tile breach does not prematurely emit BreachSealed", () => {
    const raws = createStarterRawRegistry();
    const granite = requireMaterialId(raws, "GRANITE");
    const h = loadDiorama({
      raws,
      seed: 7458,
      layers: [["########", "#..#...#", "#..#...#", "#..#...#", "########"]],
    });
    const g = h.world.grid;
    // Open a 2-tile doorway at (3,1,0) and (3,2,0).
    applyTileGeometryAndUpdateRegions(h.world, [
      { x: 3, y: 1, z: 0, shape: TileShape.FLOOR, materialId: granite, naturalFlag: false },
      { x: 3, y: 2, z: 0, shape: TileShape.FLOOR, materialId: granite, naturalFlag: false },
    ]);
    for (let y = 1; y <= 3; y++) {
      for (let x = 4; x <= 6; x++) {
        setTileFortOwned(g, x, y, 0, false);
      }
      for (let x = 1; x <= 2; x++) {
        setTileFortOwned(g, x, y, 0, true);
      }
    }
    const fortTile = asTileIndex(coordsToIndex(g, 1, 2, 0));
    const breachTile = asTileIndex(coordsToIndex(g, 3, 1, 0));
    const doorwayWildTile = asTileIndex(coordsToIndex(g, 4, 1, 0));
    const reg = getTileRegion(h.world.regions, fortTile);
    h.world.tactical.nextBreachId = 2;
    h.world.tactical.breachObjectives.set(1, {
      id: 1,
      tile: breachTile,
      layer: StratumLayer.UPPER_CAVES,
      fortRegionId: reg,
      fortSeedTile: fortTile,
      wildSeedTile: doorwayWildTile,
      squadId: null,
      active: true,
    });

    // Wall over ONLY wildSeedTile (4,1,0) while (4,2,0) & (3,2,0) keep the cave connected to the fort!
    applyTileGeometryAndUpdateRegions(h.world, [
      { x: 4, y: 1, z: 0, shape: TileShape.SOLID_WALL, materialId: granite, naturalFlag: false },
    ]);
    const evs = stepWorld(h.world, []);
    expect(evs.some((e) => e.kind === "BreachSealed")).toBe(false);
    expect(h.world.tactical.breachObjectives.get(1)?.active).toBe(true);
    auditWorldInvariants(h.world);
  });

  test("fog-of-war masks raw snapshot cells, meta.units, Z-Watch PiP, LOOK tethers, and inspectCursorTile", () => {
    const raws = createStarterRawRegistry();
    const demonType = requireCreatureTypeId(raws, "HELL_DEMON");
    const tileset = createTilesetManager(ASSETS_DIR).current;

    const makeWorld = (withDemonAndMagma: boolean) => {
      const h = loadDiorama({
        raws,
        seed: 7460,
        layers: [["########", "#......#", "#......#", "#......#", "########"]],
      });
      const g = h.world.grid;
      setTileRevealed(g, 4, 2, 0, false);
      setTileAquifer(g, 4, 2, 0, AquiferKind.HEAVY);
      setTilePrioritySeal(g, 4, 2, 0, true);
      setTileStratumLayer(g, 4, 2, 0, StratumLayer.HELL);
      if (withDemonAndMagma) {
        setTileLiquid(g, 4, 2, 0, 7, LiquidKind.MAGMA);
        spawnUnit(h.world, demonType, 4, 2, 0);
      }
      return h.world;
    };

    const wEmpty = makeWorld(false);
    const wHidden = makeWorld(true);
    const snapBuf = createDoubleBufferedSnapshot(8, 5);
    const ui = createClientUiState(0);
    ui.mode = "LOOK";
    ui.cursorX = 4;
    ui.cursorY = 2;

    publishSnapshot(snapBuf, createReadonlyWorldView(wEmpty), {
      camX: 0,
      camY: 0,
      camZ: 0,
      paused: false,
      zWatches: [{ x: 0, y: 0, z: 0 }],
    });
    const frameEmpty = readSnapshot(snapBuf);
    const geomEmpty = buildFrameGeometry(frameEmpty, ui, tileset, raws);

    publishSnapshot(snapBuf, createReadonlyWorldView(wHidden), {
      camX: 0,
      camY: 0,
      camZ: 0,
      paused: false,
      zWatches: [{ x: 0, y: 0, z: 0 }],
    });
    const frameHidden = readSnapshot(snapBuf);
    const geomHidden = buildFrameGeometry(frameHidden, ui, tileset, raws);

    // Raw cell words 0..7 must be zeroed for unrevealed tile (4,2,0) (visibleZ === 0 on camZ === 0).
    const base = (2 * 8 + 4) * 8;
    for (let w = 0; w < 8; w++) {
      expect(frameHidden.cells[base + w]).toBe(0);
    }
    const cell = decodeSnapshotCell(frameHidden, 4, 2);
    expect(cell.tileMeta).toBe(0);
    expect(cell.shape).toBe(0);
    expect(cell.liquidDepth).toBe(0);
    expect(cell.topUnitId).toBe(0);

    // meta.units and unitCount must exclude unrevealed HELL_DEMON.
    expect(frameHidden.meta.unitCount).toBe(0);
    expect(frameHidden.meta.units.length).toBe(0);

    // Z-Watch PiP must zero out unrevealed cell (4,2,0) and produce byte-identical UI buffers.
    const zwIdx = (2 * 20 + 4) * 2;
    expect(frameHidden.zWatchCells[0]?.[zwIdx]).toBe(0);
    expect(frameHidden.zWatchCells[0]?.[zwIdx + 1]).toBe(0);
    expect(geomHidden.uiVertexCount).toBe(geomEmpty.uiVertexCount);
    expect(geomHidden.uiColors.subarray(0, geomHidden.uiVertexCount * 4)).toEqual(
      geomEmpty.uiColors.subarray(0, geomEmpty.uiVertexCount * 4),
    );
    expect(geomHidden.uiUvs.subarray(0, geomHidden.uiVertexCount * 2)).toEqual(
      geomEmpty.uiUvs.subarray(0, geomEmpty.uiVertexCount * 2),
    );
    // Main map + LOOK tether must also be byte-identical with/without hidden HELL_DEMON + MAGMA.
    expect(geomHidden.mapVertexCount).toBe(geomEmpty.mapVertexCount);
    expect(geomHidden.mapColors.subarray(0, geomHidden.mapVertexCount * 4)).toEqual(
      geomEmpty.mapColors.subarray(0, geomEmpty.mapVertexCount * 4),
    );

    // inspectCursorTile must not leak AQUIFER, PRIORITY_SEAL, STRATUM, or Unit info.
    const insp = inspectCursorTile(frameHidden, 4, 2, raws);
    expect(insp.summary).toContain("UNREVEALED");
    expect(insp.summary).not.toContain("AQUIFER");
    expect(insp.summary).not.toContain("PRIORITY_SEAL");
    expect(insp.summary).not.toContain("STRATUM:");
    expect(insp.summary).not.toContain("Unit #");
    expect(insp.summary).not.toContain("L:");
  });

  test("compileDeclarativeBlueprint tags OPEN_SPACE WANT_WALL prioritySeal symmetrically in all 4 directions", () => {
    const raws = createStarterRawRegistry();
    const granite = requireMaterialId(raws, "GRANITE");

    const checkHorizontal = (wildSide: "left" | "right"): boolean => {
      const h = loadDiorama({
        raws,
        seed: 7470,
        layers: [["#####", "#...#", "#####"]],
      });
      const g = h.world.grid;
      applyTileGeometryAndUpdateRegions(h.world, [
        { x: 2, y: 1, z: 0, shape: TileShape.OPEN_SPACE, materialId: granite, naturalFlag: false },
      ]);
      // Make (1,1,0) and (3,1,0) distinct walkable regions separated by OPEN_SPACE (2,1,0).
      const fortX = wildSide === "left" ? 3 : 1;
      const wildX = wildSide === "left" ? 1 : 3;
      setTileFortOwned(g, fortX, 1, 0, true);
      setTileFortOwned(g, wildX, 1, 0, false);
      expect(getTileRegion(h.world.regions, coordsToIndex(g, fortX, 1, 0))).not.toBe(
        getTileRegion(h.world.regions, coordsToIndex(g, wildX, 1, 0)),
      );
      const bp: DeclarativeBlueprint = {
        name: `open-space-h-${wildSide}`,
        cells: [{ x: 2, y: 1, z: 0, kind: "WANT_WALL" }],
      };
      const cmds = compileDeclarativeBlueprint(bp, createReadonlyWorldView(h.world));
      expect(cmds.length).toBe(1);
      const cmd = cmds[0];
      return cmd?.kind === "DesignateConstruct" && cmd.prioritySeal === true;
    };

    const checkVertical = (wildSide: "top" | "bottom"): boolean => {
      const h = loadDiorama({
        raws,
        seed: 7471,
        layers: [["###", "#.#", "#.#", "#.#", "###"]],
      });
      const g = h.world.grid;
      applyTileGeometryAndUpdateRegions(h.world, [
        { x: 1, y: 2, z: 0, shape: TileShape.OPEN_SPACE, materialId: granite, naturalFlag: false },
      ]);
      const fortY = wildSide === "top" ? 3 : 1;
      const wildY = wildSide === "top" ? 1 : 3;
      setTileFortOwned(g, 1, fortY, 0, true);
      setTileFortOwned(g, 1, wildY, 0, false);
      expect(getTileRegion(h.world.regions, coordsToIndex(g, 1, fortY, 0))).not.toBe(
        getTileRegion(h.world.regions, coordsToIndex(g, 1, wildY, 0)),
      );
      const bp: DeclarativeBlueprint = {
        name: `open-space-v-${wildSide}`,
        cells: [{ x: 1, y: 2, z: 0, kind: "WANT_WALL" }],
      };
      const cmds = compileDeclarativeBlueprint(bp, createReadonlyWorldView(h.world));
      expect(cmds.length).toBe(1);
      const cmd = cmds[0];
      return cmd?.kind === "DesignateConstruct" && cmd.prioritySeal === true;
    };

    expect(checkHorizontal("right")).toBe(true);
    expect(checkHorizontal("left")).toBe(true);
    expect(checkVertical("bottom")).toBe(true);
    expect(checkVertical("top")).toBe(true);

    // Enclosed FORT_OWNED OPEN_SPACE room must NOT falsely tag prioritySeal.
    const hEnclosed = loadDiorama({
      raws,
      seed: 7472,
      layers: [["#####", "#...#", "#####"]],
    });
    const ge = hEnclosed.world.grid;
    applyTileGeometryAndUpdateRegions(hEnclosed.world, [
      { x: 2, y: 1, z: 0, shape: TileShape.OPEN_SPACE, materialId: granite, naturalFlag: false },
    ]);
    setTileFortOwned(ge, 1, 1, 0, true);
    setTileFortOwned(ge, 3, 1, 0, true);
    const cmdsEnclosed = compileDeclarativeBlueprint(
      { name: "enclosed-open-space", cells: [{ x: 2, y: 1, z: 0, kind: "WANT_WALL" }] },
      createReadonlyWorldView(hEnclosed.world),
    );
    expect(cmdsEnclosed.length).toBe(1);
    expect(cmdsEnclosed[0]?.kind === "DesignateConstruct" && cmdsEnclosed[0].prioritySeal).toBe(
      undefined,
    );
  });

  test("compileDeclarativeBlueprint tags WANT_WALL above active HEAVY aquifer at z - 1 as prioritySeal", () => {
    const raws = createStarterRawRegistry();
    const granite = requireMaterialId(raws, "GRANITE");
    const h = loadDiorama({
      raws,
      seed: 7473,
      layers: [
        ["###", "###", "###"],
        ["###", "#.#", "###"],
      ],
    });
    const g = h.world.grid;
    // Place an active HEAVY aquifer wall directly below (1,1,1) at (1,1,0).
    setTileAquifer(g, 1, 1, 0, AquiferKind.HEAVY);
    setTileFortOwned(g, 1, 1, 1, true);
    h.world.activeAquiferTiles.add(asTileIndex(coordsToIndex(g, 1, 1, 0)));

    const cmdsHeavy = compileDeclarativeBlueprint(
      { name: "above-heavy-aq", cells: [{ x: 1, y: 1, z: 1, kind: "WANT_WALL" }] },
      createReadonlyWorldView(h.world),
    );
    expect(cmdsHeavy.length).toBe(1);
    expect(cmdsHeavy[0]).toEqual({
      kind: "DesignateConstruct",
      x: 1,
      y: 1,
      z: 1,
      constructKind: "WALL",
      prioritySeal: true,
    });

    // By contrast, a non-HEAVY (LIGHT) aquifer directly below must not falsely trigger prioritySeal.
    setTileAquifer(g, 1, 1, 0, AquiferKind.LIGHT);
    const cmdsLight = compileDeclarativeBlueprint(
      { name: "above-light-aq", cells: [{ x: 1, y: 1, z: 1, kind: "WANT_WALL" }] },
      createReadonlyWorldView(h.world),
    );
    expect(cmdsLight.length).toBe(1);
    expect(cmdsLight[0]?.kind === "DesignateConstruct" && cmdsLight[0].prioritySeal).toBe(
      undefined,
    );

    // Ensure no mutation/invariant regressions.
    applyTileGeometryAndUpdateRegions(h.world, [
      { x: 1, y: 1, z: 1, shape: TileShape.FLOOR, materialId: granite, naturalFlag: false },
    ]);
    auditWorldInvariants(h.world);
  });

  test("fortSeedTile === breachTile fallback does NOT emit BreachSealed when breachTile is OPEN_SPACE", () => {
    const raws = createStarterRawRegistry();
    const granite = requireMaterialId(raws, "GRANITE");
    const h = loadDiorama({
      raws,
      seed: 7474,
      layers: [
        ["#####", "#...#", "#...#", "#...#", "#####"],
        ["#####", "#...#", "#...#", "#...#", "#####"],
      ],
    });
    const g = h.world.grid;
    applyTileGeometryAndUpdateRegions(h.world, [
      { x: 2, y: 2, z: 1, shape: TileShape.OPEN_SPACE, materialId: granite, naturalFlag: false },
      { x: 1, y: 2, z: 0, shape: TileShape.STAIR_UP_DOWN, materialId: granite, naturalFlag: false },
      { x: 1, y: 2, z: 1, shape: TileShape.STAIR_UP_DOWN, materialId: granite, naturalFlag: false },
    ]);
    const breachTile = asTileIndex(coordsToIndex(g, 2, 2, 1));
    const wildTile = asTileIndex(coordsToIndex(g, 2, 2, 0));
    const sharedReg = getTileRegion(h.world.regions, wildTile);
    expect(sharedReg).toBe(getTileRegion(h.world.regions, coordsToIndex(g, 1, 2, 1)));

    // Case 1: OPEN_SPACE breachTile with shared fort/wild region must remain active.
    h.world.tactical.nextBreachId = 2;
    h.world.tactical.breachObjectives.set(1, {
      id: 1,
      tile: breachTile,
      layer: StratumLayer.HELL,
      fortRegionId: sharedReg,
      fortSeedTile: breachTile,
      wildSeedTile: wildTile,
      squadId: null,
      active: true,
    });
    let evs = stepWorld(h.world, []);
    expect(evs.some((e) => e.kind === "BreachSealed")).toBe(false);
    expect(h.world.tactical.breachObjectives.get(1)?.active).toBe(true);

    // Case 2: Even when fortRegionId is NO_REGION, OPEN_SPACE breachTile must NOT trigger SOLID_WALL fallback.
    const obj = h.world.tactical.breachObjectives.get(1);
    if (obj === undefined) throw new Error("Missing breach objective 1");
    h.world.tactical.breachObjectives.set(1, { ...obj, fortRegionId: NO_REGION });
    evs = stepWorld(h.world, []);
    expect(evs.some((e) => e.kind === "BreachSealed")).toBe(false);
    expect(h.world.tactical.breachObjectives.get(1)?.active).toBe(true);

    // Case 3: Once breachTile becomes SOLID_WALL, fallback seals cleanly.
    applyTileGeometryAndUpdateRegions(h.world, [
      { x: 2, y: 2, z: 1, shape: TileShape.SOLID_WALL, materialId: granite, naturalFlag: false },
    ]);
    evs = stepWorld(h.world, []);
    expect(evs.some((e) => e.kind === "BreachSealed" && e.breachId === 1)).toBe(true);
    expect(h.world.tactical.breachObjectives.get(1)?.active).toBe(false);
    auditWorldInvariants(h.world);
  });
});
