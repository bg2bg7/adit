import { describe, expect, test } from "bun:test";
import { createReadonlyWorldView } from "@adit/protocol";
import {
  asBuildingId,
  asSquadId,
  asUnitId,
  createStarterRawRegistry,
  LABOR_BIT_COMBAT,
  LABOR_BIT_HAULING,
  LABOR_BIT_MINING,
  type UnitId,
} from "@adit/raws";
import {
  applyTileGeometryAndUpdateRegions,
  auditWorldInvariants,
  BuildingStatus,
  coordsToIndex,
  createWorld,
  deserializeWorld,
  getFactionHazardAt,
  getTileItemCount,
  getTileMaterial,
  getTileShape,
  getU8,
  getU32,
  hashWorld,
  indexToX,
  indexToY,
  loadDiorama,
  SIM_SCHEMA_VERSION,
  type SimCommand,
  type SimEvent,
  serializeWorld,
  stepWorld,
  TileShape,
  UnitFaction,
  type WorldState,
} from "@adit/sim-core";

function getAliveUnitIdsByFaction(world: WorldState, faction: number): UnitId[] {
  const out: UnitId[] = [];
  for (let rawU = 1; rawU < world.units.nextId; rawU++) {
    if (
      getU8(world.units.columns.alive, rawU) === 1 &&
      getU8(world.units.columns.faction, rawU) === faction
    ) {
      out.push(asUnitId(rawU));
    }
  }
  return out;
}

function getAllEvents(
  world: WorldState,
  ticks: number,
  initialCmds: readonly SimCommand[] = [],
  auditEvery = 0,
): SimEvent[] {
  const all: SimEvent[] = [];
  for (let t = 0; t < ticks; t++) {
    const evs = stepWorld(world, t === 0 ? initialCmds : []);
    for (const e of evs) all.push(e);
    if (auditEvery > 0 && t % auditEvery === 0) {
      auditWorldInvariants(world);
    }
  }
  if (auditEvery > 0) auditWorldInvariants(world);
  return all;
}

function requireMaterialId(world: WorldState, code: string) {
  const id = world.raws.materialIdByCode[code];
  if (id === undefined) throw new Error(`Missing material ${code}`);
  return id;
}

describe("Phase 6 — Tactical Military AI, Agent Relations & Fog-Fair Sieges", () => {
  test("Exit Gate 1: 10-dwarf HOLD_LINE squad defends 2-tile choke point vs 20-goblin sapper siege (< 4 ms/tick)", () => {
    const raws = createStarterRawRegistry();
    const width = 30;
    const height = 16;
    const rows: string[] = [];
    for (let y = 0; y < height; y++) {
      let row = "";
      for (let x = 0; x < width; x++) {
        if (y === 0 || y === height - 1 || x === 0) {
          row += "#";
        } else if (x === 13 && y !== 7 && y !== 8) {
          // Dividing wall at x=13 with 2-tile choke point at y=7,8
          row += "#";
        } else {
          row += ".";
        }
      }
      rows.push(row);
    }

    const h = loadDiorama({ raws, layers: [rows] });
    // Convert flank walls at (13,2..3) and (13,12..13) to soft LOAM so sappers can breach them.
    const loamId = requireMaterialId(h.world, "LOAM");
    const flankEdits = [2, 3, 12, 13].map((y) => ({
      x: 13,
      y,
      z: 0,
      shape: TileShape.SOLID_WALL,
      materialId: loamId,
      naturalFlag: true,
    }));
    applyTileGeometryAndUpdateRegions(h.world, flankEdits);

    // Build two FORTIFICATION firing slits flanking the choke point (13,6) and (13,9) -> carve to floor first.
    applyTileGeometryAndUpdateRegions(h.world, [
      {
        x: 13,
        y: 6,
        z: 0,
        shape: TileShape.FLOOR,
        materialId: getTileMaterial(h.world.grid, 12, 6, 0),
        naturalFlag: false,
      },
      {
        x: 13,
        y: 9,
        z: 0,
        shape: TileShape.FLOOR,
        materialId: getTileMaterial(h.world.grid, 12, 9, 0),
        naturalFlag: false,
      },
    ]);
    // Spawn construction materials next to forts and place fortifications + complete them via prep builders.
    h.dispatch({
      kind: "SpawnDebugEntity",
      entityKind: "BLOCK",
      x: 12,
      y: 6,
      z: 0,
      count: 4,
      materialCode: "LIMESTONE",
    });
    h.dispatch({
      kind: "SpawnDebugEntity",
      entityKind: "BLOCK",
      x: 12,
      y: 9,
      z: 0,
      count: 4,
      materialCode: "LIMESTONE",
    });
    h.dispatch({ kind: "PlaceBuilding", workshopCode: "FORTIFICATION", x: 13, y: 6, z: 0 });
    h.dispatch({ kind: "PlaceBuilding", workshopCode: "FORTIFICATION", x: 13, y: 9, z: 0 });

    // Spawn 4 front-line melee dwarves (with SWORD + SHIELD + BREASTPLATE on their tiles).
    const frontPositions = [
      [12, 7],
      [12, 8],
      [11, 7],
      [11, 8],
    ] as const;
    for (const [x, y] of frontPositions) {
      h.dispatch({
        kind: "SpawnDebugEntity",
        entityKind: "DWARF",
        x,
        y,
        z: 0,
        laborMask: LABOR_BIT_COMBAT,
        onlyAssignedLabors: true,
        combatSkill: 12,
        tacticsSkill: 15,
      });
      h.dispatch({
        kind: "SpawnDebugEntity",
        entityKind: "SWORD",
        x,
        y,
        z: 0,
        materialCode: "STEEL",
        count: 1,
      });
      h.dispatch({
        kind: "SpawnDebugEntity",
        entityKind: "SHIELD",
        x,
        y,
        z: 0,
        materialCode: "STEEL",
        count: 1,
      });
      h.dispatch({
        kind: "SpawnDebugEntity",
        entityKind: "BREASTPLATE",
        x,
        y,
        z: 0,
        materialCode: "IRON",
        count: 1,
      });
    }

    // Spawn 6 rear crossbow dwarves (with CROSSBOW + HELM + loose BOLT stacks).
    const rearPositions = [
      [10, 6],
      [10, 7],
      [10, 8],
      [10, 9],
      [9, 7],
      [9, 8],
    ] as const;
    for (const [x, y] of rearPositions) {
      h.dispatch({
        kind: "SpawnDebugEntity",
        entityKind: "DWARF",
        x,
        y,
        z: 0,
        laborMask: LABOR_BIT_COMBAT,
        onlyAssignedLabors: true,
        combatSkill: 12,
        tacticsSkill: 12,
      });
      h.dispatch({
        kind: "SpawnDebugEntity",
        entityKind: "CROSSBOW",
        x,
        y,
        z: 0,
        materialCode: "OAK_WOOD",
        count: 1,
      });
      h.dispatch({
        kind: "SpawnDebugEntity",
        entityKind: "HELM",
        x,
        y,
        z: 0,
        materialCode: "IRON",
        count: 1,
      });
    }
    h.dispatch({
      kind: "SpawnDebugEntity",
      entityKind: "BOLT",
      x: 10,
      y: 7,
      z: 0,
      materialCode: "IRON",
      count: 40,
    });
    h.dispatch({
      kind: "SpawnDebugEntity",
      entityKind: "BOLT",
      x: 10,
      y: 8,
      z: 0,
      materialCode: "IRON",
      count: 40,
    });
    h.runTicks(1);

    // Complete fortifications directly so we don't wait on mason travel in setup.
    for (let rawB = 1; rawB < h.world.buildings.nextId; rawB++) {
      const bId = asBuildingId(rawB);
      if (getU8(h.world.buildings.columns.alive, bId) === 1) {
        h.world.buildings.columns.status[bId] = BuildingStatus.COMPLETE;
      }
    }

    const dwarves = getAliveUnitIdsByFaction(h.world, UnitFaction.CITIZEN);
    expect(dwarves.length).toBe(10);
    const frontIds = dwarves.slice(0, 4);
    const rearIds = dwarves.slice(4);

    // Stage uniforms via two temporary squads so front gets SWORD+SHIELD+BREASTPLATE and rear gets CROSSBOW+HELM.
    h.dispatch({ kind: "CreateSquad", name: "ShieldLine" });
    h.dispatch({ kind: "CreateSquad", name: "Crossbows" });
    h.runTicks(1);
    const squadIds = [...h.world.squads.entries.keys()].sort((a, b) => a - b);
    const mainSquadId = asSquadId(squadIds[0] ?? 1);
    const rangedSquadId = asSquadId(squadIds[1] ?? 2);

    h.dispatch({
      kind: "SetSquadUniform",
      squadId: mainSquadId,
      slots: [
        { itemCode: "SWORD", materialCode: "STEEL" },
        { itemCode: "SHIELD", materialCode: "STEEL" },
        { itemCode: "BREASTPLATE", materialCode: "IRON" },
      ],
    });
    for (const uId of frontIds) {
      h.dispatch({ kind: "AssignSquadMember", squadId: mainSquadId, unitId: uId });
    }
    h.dispatch({
      kind: "SetSquadUniform",
      squadId: rangedSquadId,
      slots: [
        { itemCode: "CROSSBOW", materialCode: "OAK_WOOD" },
        { itemCode: "HELM", materialCode: "IRON" },
      ],
    });
    for (const uId of rearIds) {
      h.dispatch({ kind: "AssignSquadMember", squadId: rangedSquadId, unitId: uId });
    }
    // Let dwarves equip their assigned gear.
    h.runTicks(30);

    // Consolidate all 10 into mainSquadId as a single HOLD_LINE SHIELD_WALL squad anchored at choke point.
    for (const uId of rearIds) {
      h.dispatch({ kind: "AssignSquadMember", squadId: mainSquadId, unitId: uId });
    }
    h.dispatch({
      kind: "SetSquadSchedule",
      squadId: mainSquadId,
      schedule: "STATION",
      stationX: 12,
      stationY: 7,
      stationZ: 0,
    });
    h.dispatch({
      kind: "SetSquadDoctrine",
      squadId: mainSquadId,
      leash: "HOLD_LINE",
      formation: "SHIELD_WALL",
      facingDx: 1,
      facingDy: 0,
    });
    // Add BUDDY_PAIR relations linking front-liners to rear/allies for DragToSafety priority.
    for (let i = 0; i < frontIds.length; i++) {
      const f = frontIds[i];
      const b = rearIds[i];
      if (f !== undefined && b !== undefined) {
        h.dispatch({
          kind: "AddRelation",
          relationKind: "BUDDY_PAIR",
          actorUnitId: b,
          target: { kind: "UNIT", unitId: f },
        });
      }
    }
    // Add a hospital zone behind the line so extractions target a safe rear area.
    h.dispatch({
      kind: "CreateZone",
      role: 1, // HOSPITAL
      x0: 3,
      y0: 6,
      z0: 0,
      x1: 6,
      y1: 9,
      z1: 0,
    });
    h.runTicks(20);

    // Spawn 20-goblin sapper siege on EAST edge.
    h.dispatch({
      kind: "SpawnRaid",
      count: 20,
      edge: "EAST",
      z: 0,
      objective: "BREACH_FORT",
      sapperCount: 4,
      weaponTier: "STEEL",
      armorCoveragePct: 60,
      supplyIntegrityPct: 90,
    });
    h.runTicks(1);
    expect(getAliveUnitIdsByFaction(h.world, UnitFaction.HOSTILE).length).toBe(20);

    const events: SimEvent[] = [];
    const maxTicks = 450;
    let ticksRun = 0;
    const t0 = performance.now();
    for (let t = 0; t < maxTicks; t++) {
      const evs = stepWorld(h.world, []);
      ticksRun++;
      for (const e of evs) events.push(e);
      if (t % 25 === 0) auditWorldInvariants(h.world);
      if (getAliveUnitIdsByFaction(h.world, UnitFaction.HOSTILE).length === 0) break;
    }
    const elapsedMs = performance.now() - t0;
    const avgMsPerTick = elapsedMs / Math.max(1, ticksRun);
    auditWorldInvariants(h.world);

    const phaseEvents = events.filter((e) => e.kind === "SiegePhaseChanged");
    const extractedEvents = events.filter((e) => e.kind === "WoundedExtracted");
    const aliveDwarves = getAliveUnitIdsByFaction(h.world, UnitFaction.CITIZEN).length;
    const aliveHostiles = getAliveUnitIdsByFaction(h.world, UnitFaction.HOSTILE).length;
    const activeSieges = [...h.world.tactical.sieges.values()];
    const retreating = activeSieges.some((s) => s.phase === "COHESIVE_RETREAT");

    expect(avgMsPerTick).toBeLessThan(4.0);
    expect(phaseEvents.length).toBeGreaterThanOrEqual(1);
    expect(extractedEvents.length).toBeGreaterThanOrEqual(1);
    expect(aliveDwarves).toBeGreaterThanOrEqual(6);
    expect(
      aliveHostiles === 0 ||
        retreating ||
        phaseEvents.some((e) => e.kind === "SiegePhaseChanged" && e.phase === "COHESIVE_RETREAT"),
    ).toBe(true);

    // Compact sapper breach sub-check: 4 sappers in ASSAULT_COUNTERPLAY breach the LOAM flank wall organically.
    const sh = loadDiorama({ raws, layers: [rows] });
    const shLoamId = requireMaterialId(sh.world, "LOAM");
    applyTileGeometryAndUpdateRegions(
      sh.world,
      [2, 3, 12, 13].map((y) => ({
        x: 13,
        y,
        z: 0,
        shape: TileShape.SOLID_WALL,
        materialId: shLoamId,
        naturalFlag: true,
      })),
    );
    sh.dispatch({
      kind: "SpawnDebugEntity",
      entityKind: "DWARF",
      x: 5,
      y: 7,
      z: 0,
      laborMask: LABOR_BIT_COMBAT,
    });
    sh.dispatch({
      kind: "SpawnRaid",
      count: 6,
      edge: "EAST",
      z: 0,
      objective: "BREACH_FORT",
      sapperCount: 3,
      weaponTier: "IRON",
      armorCoveragePct: 50,
      supplyIntegrityPct: 90,
    });
    sh.runTicks(1);
    const sapperEvs = getAllEvents(sh.world, 120, [], 40);
    expect(sapperEvs.some((e) => e.kind === "SapperBreached")).toBe(true);
  });

  test("Exit Gate 2: ESCORT soldier shields fleeing miner, wakes standby squad (UNIT & ROLE_IN_ZONE), and enforces cross-Z warhorn", () => {
    const raws = createStarterRawRegistry();
    // Same-Z cavern diorama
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
    // Miner (non-combatant) at (10,3), Escort at (11,3), 2 standby squad members at (3,2)-(3,4)
    h.dispatch({
      kind: "SpawnDebugEntity",
      entityKind: "DWARF",
      x: 10,
      y: 3,
      z: 0,
      laborMask: LABOR_BIT_MINING,
      onlyAssignedLabors: true,
    });
    h.dispatch({
      kind: "SpawnDebugEntity",
      entityKind: "DWARF",
      x: 11,
      y: 3,
      z: 0,
      laborMask: LABOR_BIT_COMBAT,
      onlyAssignedLabors: true,
      combatSkill: 22,
    });
    h.dispatch({
      kind: "SpawnDebugEntity",
      entityKind: "SWORD",
      x: 11,
      y: 3,
      z: 0,
      materialCode: "STEEL",
      count: 1,
    });
    h.dispatch({
      kind: "SpawnDebugEntity",
      entityKind: "SHIELD",
      x: 11,
      y: 3,
      z: 0,
      materialCode: "STEEL",
      count: 1,
    });
    h.dispatch({
      kind: "SpawnDebugEntity",
      entityKind: "DWARF",
      x: 3,
      y: 2,
      z: 0,
      laborMask: LABOR_BIT_COMBAT,
      onlyAssignedLabors: true,
      combatSkill: 18,
    });
    h.dispatch({
      kind: "SpawnDebugEntity",
      entityKind: "DWARF",
      x: 3,
      y: 4,
      z: 0,
      laborMask: LABOR_BIT_COMBAT,
      onlyAssignedLabors: true,
      combatSkill: 18,
    });
    h.dispatch({ kind: "CreateSquad", name: "Standby" });
    h.runTicks(1);

    const citizens = getAliveUnitIdsByFaction(h.world, UnitFaction.CITIZEN);
    const minerId = citizens[0];
    const escortId = citizens[1];
    const guard1 = citizens[2];
    const guard2 = citizens[3];
    const standbySquadId = asSquadId([...h.world.squads.entries.keys()][0] ?? 1);
    expect(minerId).toBeDefined();
    expect(escortId).toBeDefined();
    expect(guard1).toBeDefined();
    expect(guard2).toBeDefined();
    if (
      minerId === undefined ||
      escortId === undefined ||
      guard1 === undefined ||
      guard2 === undefined
    )
      return;

    h.dispatch({ kind: "AssignSquadMember", squadId: standbySquadId, unitId: guard1 });
    h.dispatch({ kind: "AssignSquadMember", squadId: standbySquadId, unitId: guard2 });
    h.dispatch({ kind: "SetSquadSchedule", squadId: standbySquadId, schedule: "OFF_DUTY" });
    // Add both UNIT and ROLE_IN_ZONE ESCORT orders to verify shift-resilient targeting.
    h.dispatch({
      kind: "AddRelation",
      relationKind: "ESCORT",
      actorUnitId: escortId,
      target: { kind: "UNIT", unitId: minerId },
      leashTiles: 2,
      alertSquadId: standbySquadId,
      alertAction: "RALLY_TO_ACTOR",
    });
    h.dispatch({
      kind: "AddRelation",
      relationKind: "ESCORT",
      actorUnitId: escortId,
      target: { kind: "ROLE_IN_ZONE", laborBit: LABOR_BIT_MINING, zMin: 0, zMax: 0 },
      leashTiles: 2,
      alertSquadId: standbySquadId,
      alertAction: "RALLY_TO_ACTOR",
    });
    h.runTicks(1);
    const minerStartTile = getU32(h.world.units.columns.tileIndex, minerId);
    const minerStartX = indexToX(h.world.grid, minerStartTile as never);

    const evs = getAllEvents(
      h.world,
      120,
      [{ kind: "SpawnDebugEntity", entityKind: "RAIDER", x: 16, y: 3, z: 0 }],
      30,
    );
    expect(evs.some((e) => e.kind === "SquadAlerted")).toBe(true);
    expect(h.world.squads.entries.get(standbySquadId)?.schedule).toBe("KILL");
    expect(getAliveUnitIdsByFaction(h.world, UnitFaction.HOSTILE).length).toBe(0);
    expect(getU8(h.world.units.columns.alive, minerId)).toBe(1);
    const minerEndX = indexToX(
      h.world.grid,
      getU32(h.world.units.columns.tileIndex, minerId) as never,
    );
    // Miner should have fled west away from the raider spawned at x=16.
    expect(minerEndX).toBeLessThanOrEqual(minerStartX);

    // Cross-Z Warhorn sub-test
    const h2 = loadDiorama({
      raws,
      layers: [
        ["############", "#..........#", "#..........#", "#..........#", "############"],
        ["############", "#..........#", "#....<.....#", "#..........#", "############"],
      ],
    });
    h2.dispatch({
      kind: "SpawnDebugEntity",
      entityKind: "DWARF",
      x: 3,
      y: 2,
      z: 0,
      laborMask: LABOR_BIT_COMBAT,
      onlyAssignedLabors: true,
    });
    h2.dispatch({
      kind: "SpawnDebugEntity",
      entityKind: "DWARF",
      x: 2,
      y: 2,
      z: 0,
      laborMask: LABOR_BIT_MINING,
      onlyAssignedLabors: true,
    });
    h2.dispatch({
      kind: "SpawnDebugEntity",
      entityKind: "DWARF",
      x: 5,
      y: 2,
      z: 1,
      laborMask: LABOR_BIT_COMBAT,
      onlyAssignedLabors: true,
    });
    h2.dispatch({ kind: "CreateSquad", name: "UpperGuard" });
    h2.dispatch({ kind: "CreateSquad", name: "HornSquad" });
    h2.runTicks(1);
    const zCitizens = getAliveUnitIdsByFaction(h2.world, UnitFaction.CITIZEN);
    const zEscort = zCitizens[0];
    const zMiner = zCitizens[1];
    const zGuard = zCitizens[2];
    const zSqIds = [...h2.world.squads.entries.keys()].sort((a, b) => a - b);
    const upperSq = asSquadId(zSqIds[0] ?? 1);
    const hornSq = asSquadId(zSqIds[1] ?? 2);
    if (zEscort === undefined || zMiner === undefined || zGuard === undefined) return;

    h2.dispatch({ kind: "AssignSquadMember", squadId: upperSq, unitId: zGuard });
    h2.dispatch({
      kind: "SetSquadSchedule",
      squadId: upperSq,
      schedule: "STATION",
      stationX: 5,
      stationY: 2,
      stationZ: 1,
    });
    h2.dispatch({
      kind: "AddRelation",
      relationKind: "ESCORT",
      actorUnitId: zEscort,
      target: { kind: "UNIT", unitId: zMiner },
      leashTiles: 2,
      alertSquadId: upperSq,
      alertAction: "RALLY_TO_ACTOR",
      requireWarhornCrossZ: true,
    });
    h2.dispatch({ kind: "SpawnDebugEntity", entityKind: "RAIDER", x: 8, y: 2, z: 0 });
    h2.runTicks(1);

    const noHornEvs = getAllEvents(h2.world, 15, [], 15);
    expect(noHornEvs.some((e) => e.kind === "SquadAlerted")).toBe(false);

    // Equip WARHORN on zEscort via HornSquad uniform, then spawn a fresh raider (previous one died).
    h2.dispatch({
      kind: "SpawnDebugEntity",
      entityKind: "WARHORN",
      x: 3,
      y: 2,
      z: 0,
      materialCode: "LIMESTONE",
      count: 1,
    });
    h2.dispatch({ kind: "SetSquadUniform", squadId: hornSq, slots: [{ itemCode: "WARHORN" }] });
    h2.dispatch({ kind: "AssignSquadMember", squadId: hornSq, unitId: zEscort });
    h2.runTicks(5);
    const withHornEvs = getAllEvents(
      h2.world,
      40,
      [{ kind: "SpawnDebugEntity", entityKind: "RAIDER", x: 8, y: 2, z: 0 }],
      20,
    );
    expect(withHornEvs.some((e) => e.kind === "SquadAlerted")).toBe(true);
  });

  test("Exit Gate 3: RelationTable auto-cleanup on death/exile/audit and deterministic V5 replay + save/reload parity", () => {
    const buildScenario = (): WorldState => {
      const raws = createStarterRawRegistry();
      const world = createWorld({ width: 20, height: 14, depth: 1, seed: 0x60a1_c0de_1234n, raws });
      const floorMat = requireMaterialId(world, "LIMESTONE");
      const edits = [];
      for (let y = 1; y < 13; y++) {
        for (let x = 1; x < 19; x++) {
          edits.push({
            x,
            y,
            z: 0,
            shape: TileShape.FLOOR,
            materialId: floorMat,
            naturalFlag: false,
          });
        }
      }
      // Keep east edge walkable for SpawnRaid
      for (let y = 3; y <= 10; y++) {
        edits.push({
          x: 19,
          y,
          z: 0,
          shape: TileShape.FLOOR,
          materialId: floorMat,
          naturalFlag: false,
        });
      }
      applyTileGeometryAndUpdateRegions(world, edits);

      const cmds: SimCommand[] = [];
      for (let i = 0; i < 6; i++) {
        cmds.push({
          kind: "SpawnDebugEntity",
          entityKind: "DWARF",
          x: 3 + i,
          y: 6,
          z: 0,
          laborMask: i === 0 ? LABOR_BIT_MINING : LABOR_BIT_COMBAT | LABOR_BIT_HAULING,
          combatSkill: 14,
          tacticsSkill: 10,
        });
      }
      cmds.push({ kind: "CreateSquad", name: "Alpha" });
      stepWorld(world, cmds);

      const u = getAliveUnitIdsByFaction(world, UnitFaction.CITIZEN);
      const sqId = asSquadId([...world.squads.entries.keys()][0] ?? 1);
      const [u0, u1, u2, u3, u4, u5] = u;
      if (u0 && u1 && u2 && u3 && u4 && u5) {
        stepWorld(world, [
          { kind: "AssignSquadMember", squadId: sqId, unitId: u1 },
          { kind: "AssignSquadMember", squadId: sqId, unitId: u2 },
          {
            kind: "SetSquadSchedule",
            squadId: sqId,
            schedule: "STATION",
            stationX: 8,
            stationY: 6,
            stationZ: 0,
          },
          {
            kind: "SetSquadDoctrine",
            squadId: sqId,
            leash: "DEFEND_ZONE",
            leashRadius: 5,
            formation: "SHIELD_WALL",
            facingDx: 1,
            facingDy: 0,
          },
          // All 6 relation primitives
          {
            kind: "AddRelation",
            relationKind: "ESCORT",
            actorUnitId: u1,
            target: { kind: "UNIT", unitId: u0 },
            leashTiles: 3,
            alertSquadId: sqId,
            alertAction: "RALLY_TO_ACTOR",
          },
          {
            kind: "AddRelation",
            relationKind: "WATCH_AND_ALERT",
            actorUnitId: u2,
            target: { kind: "UNIT", unitId: u0 },
            alertSquadId: sqId,
            alertAction: "HOLD_NEAREST_CHOKE",
            watchX: 9,
            watchY: 6,
            watchZ: 0,
          },
          {
            kind: "AddRelation",
            relationKind: "SUPPLY_FEED",
            actorUnitId: u3,
            target: { kind: "UNIT", unitId: u1 },
            supplyItemCode: "BOLT",
          },
          {
            kind: "AddRelation",
            relationKind: "BUDDY_PAIR",
            actorUnitId: u1,
            target: { kind: "UNIT", unitId: u2 },
          },
          {
            kind: "AddRelation",
            relationKind: "CLEAR_BEHIND",
            actorUnitId: u4,
            target: { kind: "UNIT", unitId: u0 },
            leashTiles: 4,
          },
          {
            kind: "AddRelation",
            relationKind: "RELIEVE_SHIFT",
            actorUnitId: u4,
            target: { kind: "UNIT", unitId: u5 },
            watchX: 7,
            watchY: 5,
            watchZ: 0,
          },
          {
            kind: "SpawnRaid",
            count: 5,
            edge: "EAST",
            z: 0,
            objective: "BREACH_FORT",
            sapperCount: 1,
            weaponTier: "IRON",
            armorCoveragePct: 50,
            supplyIntegrityPct: 80,
          },
        ]);
      }
      return world;
    };

    // Part A: ExileUnit and direct alive=0 audit auto-cleanup.
    const cleanupWorld = buildScenario();
    expect(cleanupWorld.relations.entries.size).toBe(6);
    const cleanupUnits = getAliveUnitIdsByFaction(cleanupWorld, UnitFaction.CITIZEN);
    const exiled = cleanupUnits[5];
    const silentDead = cleanupUnits[3];
    expect(exiled).toBeDefined();
    expect(silentDead).toBeDefined();
    if (exiled !== undefined) {
      stepWorld(cleanupWorld, [{ kind: "ExileUnit", unitId: exiled }]);
      // RELIEVE_SHIFT referenced u5 (exiled)
      expect(cleanupWorld.relations.entries.size).toBe(5);
    }
    if (silentDead !== undefined) {
      // Simulate raw unit removal without going through killUnit; auditWorldInvariants must auto-clean RelationTable.
      const prevJob = getU32(cleanupWorld.units.columns.activeJobId, silentDead);
      if (prevJob !== 0) {
        cleanupWorld.jobs.columns.unitId[prevJob] = 0;
        cleanupWorld.units.columns.activeJobId[silentDead] = 0;
      }
      cleanupWorld.units.columns.alive[silentDead] = 0;
      cleanupWorld.units.columns.status[silentDead] = 0;
      auditWorldInvariants(cleanupWorld);
      // SUPPLY_FEED had actor u3 (silentDead)
      expect(cleanupWorld.relations.entries.size).toBe(4);
      for (const rel of cleanupWorld.relations.entries.values()) {
        expect(rel.actorUnitId).not.toBe(silentDead);
        if (rel.target.kind === "UNIT") {
          expect(rel.target.unitId).not.toBe(silentDead);
        }
      }
      auditWorldInvariants(cleanupWorld);
    }

    // Part B: 400-tick deterministic replay + tick-200 V10 binary save/reload parity.
    expect(SIM_SCHEMA_VERSION).toBe(12);
    const run1 = buildScenario();
    const run2 = buildScenario();

    getAllEvents(run1, 200);
    getAllEvents(run2, 200);
    const hash200a = hashWorld(run1);
    const hash200b = hashWorld(run2);
    expect(hash200a).toBe(hash200b);

    const saved = serializeWorld(run1);
    const reloaded = deserializeWorld(saved, createStarterRawRegistry());
    expect(hashWorld(reloaded)).toBe(hash200a);
    const viewReloaded = createReadonlyWorldView(reloaded);
    expect(viewReloaded.listRelations().length).toBe(
      createReadonlyWorldView(run1).listRelations().length,
    );
    expect(viewReloaded.listSieges().length).toBe(
      createReadonlyWorldView(run1).listSieges().length,
    );

    // Corrupt save throws
    const corrupted = new Uint8Array(saved);
    corrupted[Math.min(12, corrupted.length - 1)] =
      (corrupted[Math.min(12, corrupted.length - 1)] ?? 0) ^ 0xff;
    expect(() => deserializeWorld(corrupted, createStarterRawRegistry())).toThrow();

    getAllEvents(run1, 200);
    getAllEvents(run2, 200);
    getAllEvents(reloaded, 200);
    expect(hashWorld(run1)).toBe(hashWorld(run2));
    expect(hashWorld(reloaded)).toBe(hashWorld(run1));
    auditWorldInvariants(run1);
    auditWorldInvariants(reloaded);
  });

  test("Subsystem: Fog-Fair Hazard Memory records witnessed cage trap and routes raiders around it", () => {
    const raws = createStarterRawRegistry();
    // Two parallel lanes between west edge (x=0..4) and east fort (x=14..18):
    // North lane y=2 (trapped with CAGE_TRAP at x=8,y=2), South lane y=5 (clean).
    const h = loadDiorama({
      raws,
      layers: [
        [
          "####################",
          "#...############...#",
          "#..................#",
          "#...############...#",
          "#...#..........#...#",
          "#..................#",
          "####################",
        ],
      ],
    });
    h.dispatch({ kind: "SpawnDebugEntity", entityKind: "MECHANISM", x: 8, y: 2, z: 0, count: 1 });
    h.dispatch({ kind: "SpawnDebugEntity", entityKind: "CAGE", x: 8, y: 2, z: 0, count: 1 });
    h.dispatch({ kind: "PlaceBuilding", workshopCode: "CAGE_TRAP", x: 8, y: 2, z: 0 });
    h.dispatch({
      kind: "SpawnDebugEntity",
      entityKind: "DWARF",
      x: 16,
      y: 2,
      z: 0,
      laborMask: LABOR_BIT_COMBAT,
    });
    h.runTicks(1);
    for (let rawB = 1; rawB < h.world.buildings.nextId; rawB++) {
      const bId = asBuildingId(rawB);
      if (getU8(h.world.buildings.columns.alive, bId) === 1) {
        h.world.buildings.columns.status[bId] = BuildingStatus.COMPLETE;
      }
    }

    const trapTile = coordsToIndex(h.world.grid, 8, 2, 0);
    // Before triggering, hostile hazard memory must be completely blind (0).
    expect(getFactionHazardAt(h.world.tactical, UnitFaction.HOSTILE, trapTile)).toBe(0);

    // Send a scout into the trap with a surviving same-faction witness within LOS (dist <= 10).
    h.dispatch({ kind: "SpawnDebugEntity", entityKind: "RAIDER", x: 7, y: 2, z: 0 });
    h.dispatch({ kind: "SpawnDebugEntity", entityKind: "RAIDER", x: 5, y: 2, z: 0 });
    h.runTicks(1);
    getAllEvents(h.world, 25, [], 25);
    expect(getFactionHazardAt(h.world.tactical, UnitFaction.HOSTILE, trapTile)).toBeGreaterThan(0);

    // New raider spawned west of trap should route south (y >= 4) around known hazard memory.
    h.dispatch({ kind: "SpawnDebugEntity", entityKind: "RAIDER", x: 2, y: 2, z: 0 });
    h.runTicks(1);
    const raiders = getAliveUnitIdsByFaction(h.world, UnitFaction.HOSTILE);
    const newest = raiders[raiders.length - 1];
    expect(newest).toBeDefined();
    getAllEvents(h.world, 6, [], 6);
    if (newest !== undefined) {
      const path = h.world.units.paths.get(newest);
      if (path !== undefined && path.length > 0) {
        const goesSouth = path.some((t) => indexToY(h.world.grid, t) >= 4);
        const hitsTrap = path.includes(trapTile);
        expect(goesSouth).toBe(true);
        expect(hitsTrap).toBe(false);
      }
    }
  });

  test("Subsystem: RAID_PASTURE targets livestock, SquadRotated rotates fatigued squad, and SUPPLY_FEED/CLEAR_BEHIND/RELIEVE_SHIFT operate", () => {
    const raws = createStarterRawRegistry();
    const h = loadDiorama({
      raws,
      layers: [
        [
          "####################",
          "#...................",
          "#...................",
          "#...................",
          "#...................",
          "#...................",
          "#...................",
          "####################",
        ],
      ],
    });
    h.dispatch({ kind: "SpawnDebugEntity", entityKind: "SHEEP", x: 14, y: 3, z: 0 });
    h.dispatch({
      kind: "SpawnDebugEntity",
      entityKind: "DWARF",
      x: 2,
      y: 3,
      z: 0,
      laborMask: LABOR_BIT_COMBAT,
      onlyAssignedLabors: true,
    });
    h.dispatch({
      kind: "SpawnDebugEntity",
      entityKind: "DWARF",
      x: 2,
      y: 4,
      z: 0,
      laborMask: LABOR_BIT_COMBAT,
      onlyAssignedLabors: true,
    });
    h.dispatch({ kind: "CreateSquad", name: "Active" });
    h.dispatch({ kind: "CreateSquad", name: "Reserve" });
    h.runTicks(1);
    const citizens = getAliveUnitIdsByFaction(h.world, UnitFaction.CITIZEN);
    const c0 = citizens[0];
    const c1 = citizens[1];
    const sqIds = [...h.world.squads.entries.keys()].sort((a, b) => a - b);
    const sActive = asSquadId(sqIds[0] ?? 1);
    const sReserve = asSquadId(sqIds[1] ?? 2);
    if (c0 === undefined || c1 === undefined) return;

    h.dispatch({ kind: "AssignSquadMember", squadId: sActive, unitId: c0 });
    h.dispatch({ kind: "AssignSquadMember", squadId: sReserve, unitId: c1 });
    h.dispatch({
      kind: "SetSquadSchedule",
      squadId: sActive,
      schedule: "STATION",
      stationX: 4,
      stationY: 3,
      stationZ: 0,
    });
    h.dispatch({ kind: "SetSquadSchedule", squadId: sReserve, schedule: "OFF_DUTY" });
    h.dispatch({
      kind: "SetSquadDoctrine",
      squadId: sActive,
      rotateFatigueThreshold: 100,
      reserveSquadId: sReserve,
    });
    h.runTicks(1);
    // Raise fatigue on c0 above threshold -> triggers SquadRotated.
    h.world.units.columns.fatigue[c0] = 260;
    const rotEvs = getAllEvents(h.world, 55, [], 55);
    expect(
      rotEvs.some(
        (e) =>
          e.kind === "SquadRotated" &&
          e.outgoingSquadId === sActive &&
          e.incomingSquadId === sReserve,
      ),
    ).toBe(true);
    expect(h.world.squads.entries.get(sActive)?.schedule).toBe("OFF_DUTY");
    expect(h.world.squads.entries.get(sReserve)?.schedule).toBe("STATION");

    // RAID_PASTURE objective targets SHEEP and transitions to COHESIVE_RETREAT once cleared.
    h.dispatch({
      kind: "SpawnRaid",
      count: 4,
      edge: "EAST",
      z: 0,
      objective: "RAID_PASTURE",
      weaponTier: "IRON",
      supplyIntegrityPct: 90,
    });
    h.runTicks(1);
    const raidEvs = getAllEvents(h.world, 120, [], 40);
    const livestockLeft = getAliveUnitIdsByFaction(h.world, UnitFaction.LIVESTOCK).length;
    expect(livestockLeft).toBe(0);
    expect(
      raidEvs.some((e) => e.kind === "SiegePhaseChanged" && e.phase === "COHESIVE_RETREAT"),
    ).toBe(true);

    // SUPPLY_FEED, CLEAR_BEHIND, and RELIEVE_SHIFT compact verification.
    const h2 = loadDiorama({
      raws,
      layers: [
        ["##############", "#............#", "#............#", "#............#", "##############"],
      ],
    });
    h2.dispatch({
      kind: "SpawnDebugEntity",
      entityKind: "DWARF",
      x: 10,
      y: 2,
      z: 0,
      laborMask: LABOR_BIT_MINING,
      onlyAssignedLabors: true,
    });
    h2.dispatch({
      kind: "SpawnDebugEntity",
      entityKind: "DWARF",
      x: 3,
      y: 2,
      z: 0,
      laborMask: LABOR_BIT_HAULING,
      onlyAssignedLabors: true,
    });
    h2.dispatch({
      kind: "SpawnDebugEntity",
      entityKind: "DWARF",
      x: 5,
      y: 2,
      z: 0,
      laborMask: LABOR_BIT_HAULING,
      onlyAssignedLabors: true,
    });
    h2.dispatch({
      kind: "SpawnDebugEntity",
      entityKind: "BOLT",
      x: 2,
      y: 2,
      z: 0,
      materialCode: "IRON",
      count: 5,
    });
    h2.dispatch({
      kind: "SpawnDebugEntity",
      entityKind: "BOULDER",
      x: 11,
      y: 2,
      z: 0,
      materialCode: "LIMESTONE",
      count: 1,
    });
    h2.runTicks(1);
    const u = getAliveUnitIdsByFaction(h2.world, UnitFaction.CITIZEN);
    const miner = u[0];
    const feeder = u[1];
    const clearer = u[2];
    if (miner === undefined || feeder === undefined || clearer === undefined) return;
    h2.dispatch({
      kind: "AddRelation",
      relationKind: "SUPPLY_FEED",
      actorUnitId: feeder,
      target: { kind: "UNIT", unitId: miner },
      supplyItemCode: "BOLT",
    });
    h2.dispatch({
      kind: "AddRelation",
      relationKind: "CLEAR_BEHIND",
      actorUnitId: clearer,
      target: { kind: "UNIT", unitId: miner },
      leashTiles: 3,
    });
    h2.dispatch({
      kind: "AddRelation",
      relationKind: "RELIEVE_SHIFT",
      actorUnitId: feeder,
      target: { kind: "UNIT", unitId: clearer },
      watchX: 6,
      watchY: 2,
      watchZ: 0,
    });
    h2.runTicks(1);
    const relieveRel = [...h2.world.relations.entries.values()].find(
      (r) => r.kind === "RELIEVE_SHIFT",
    );
    expect(relieveRel?.activeShiftOwner).toBe(feeder);
    // Raise feeder fatigue >= 240 -> RELIEVE_SHIFT hands ownership to clearer.
    h2.world.units.columns.fatigue[feeder] = 260;
    getAllEvents(h2.world, 45, [], 45);
    expect(relieveRel?.activeShiftOwner).toBe(clearer);
    // Confirm boulder at (11,2) was cleared or picked up, and bolt moved from (2,2) toward miner (10,2).
    const boltMoved =
      getTileItemCount(h2.world.placement, coordsToIndex(h2.world.grid, 2, 2, 0)) === 0;
    const boulderMoved =
      getTileItemCount(h2.world.placement, coordsToIndex(h2.world.grid, 11, 2, 0)) === 0;
    expect(boltMoved).toBe(true);
    expect(boulderMoved).toBe(true);
    expect(getTileShape(h2.world.grid, 10, 2, 0)).toBe(TileShape.FLOOR);
  });
});
