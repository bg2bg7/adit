import { describe, expect, test } from "bun:test";
import {
  auditCivInvariants,
  CivFactionId,
  CivNodeKind,
  deserializeCivWorld,
  generateCivWorld,
  hashCivWorld,
  serializeCivWorld,
  stepCivDay,
} from "@adit/civ-core";
import {
  combineWorldHashes,
  createReadonlyWorldView,
  type SimCommand,
  type SimEvent,
  translateCivEventsToSimCommands,
  translateSimEventsToCivCommands,
} from "@adit/protocol";
import { asNodeId, createStarterRawRegistry, type NodeId } from "@adit/raws";
import {
  auditWorldInvariants,
  deserializeWorld,
  hashWorld,
  loadDiorama,
  serializeWorld,
  stepWorld,
  TICKS_PER_DAY,
  ZoneRole,
} from "@adit/sim-core";

const DAYS_PER_YEAR = 84;
const TOTAL_TICKS = DAYS_PER_YEAR * TICKS_PER_DAY; // 100,800 ticks
const MID_YEAR_TICK = 42 * TICKS_PER_DAY; // 50,400 ticks (Day 42)

function findFirstNodeOfKind(civ: ReturnType<typeof generateCivWorld>, kind: CivNodeKind): NodeId {
  for (let id = 1; id < civ.nodes.nextId; id++) {
    if (civ.nodes.alive[id] === 1 && civ.nodes.kind[id] === kind) {
      return asNodeId(id);
    }
  }
  return civ.fortressNodeId;
}

function runCoupledYear(
  seed: number,
  options: { readonly reloadAtMidYear: boolean },
): { simHash: string; civHash: string; combinedHash: string; day: number; tick: number } {
  const raws = createStarterRawRegistry();
  const h = loadDiorama({
    raws,
    layers: [
      [
        "####################",
        "#..................#",
        "#..................#",
        "#..................#",
        "#..................#",
        "#..................#",
        "#..................#",
        "#..................#",
        "####################",
      ],
    ],
  });
  let sim = h.world;
  let civ = generateCivWorld({ seed, nodeCount: 44 });
  const scoutTarget = findFirstNodeOfKind(civ, CivNodeKind.HUMAN_TOWN);

  // Set up minimal fortress: 8 dwarves, stockpile, TAVERN, TREASURY, CRAFTSDWARF, food & drink.
  const initCmds: SimCommand[] = [];
  for (let i = 0; i < 8; i++) {
    initCmds.push({
      kind: "SpawnDebugEntity",
      entityKind: "DWARF",
      x: 2 + i,
      y: 2,
      z: 0,
    });
  }
  initCmds.push(
    {
      kind: "CreateStockpile",
      x0: 2,
      y0: 5,
      z0: 0,
      x1: 6,
      y1: 6,
      z1: 0,
      presetCode: "ALL",
    },
    {
      kind: "CreateZone",
      role: ZoneRole.TAVERN,
      x0: 8,
      y0: 2,
      z0: 0,
      x1: 12,
      y1: 4,
      z1: 0,
    },
    {
      kind: "CreateZone",
      role: ZoneRole.TREASURY,
      x0: 14,
      y0: 2,
      z0: 0,
      x1: 17,
      y1: 4,
      z1: 0,
    },
    {
      kind: "PlaceBuilding",
      workshopCode: "CRAFTSDWARF",
      x: 10,
      y: 5,
      z: 0,
      width: 3,
      height: 3,
    },
    { kind: "SpawnDebugEntity", entityKind: "DRINK", x: 3, y: 5, z: 0, count: 40 },
    { kind: "SpawnDebugEntity", entityKind: "MEAL", x: 4, y: 5, z: 0, count: 40 },
    { kind: "SpawnDebugEntity", entityKind: "BOULDER", x: 5, y: 5, z: 0, count: 20 },
  );

  let pendingSimCmds: SimCommand[] = initCmds;
  let dailySimEvents: SimEvent[] = [];
  let midYearMatched = false;

  for (let t = 1; t <= TOTAL_TICKS; t++) {
    // Periodic food/drink replenishment so the 100,800-tick run tests coupled determinism rather than starvation.
    if (t % 2400 === 0) {
      pendingSimCmds.push(
        { kind: "SpawnDebugEntity", entityKind: "DRINK", x: 3, y: 5, z: 0, count: 20 },
        { kind: "SpawnDebugEntity", entityKind: "MEAL", x: 4, y: 5, z: 0, count: 20 },
      );
    }
    if (t === 5 * TICKS_PER_DAY) {
      pendingSimCmds.push({
        kind: "DispatchFortExpedition",
        mission: "SCOUT",
        targetNodeId: scoutTarget,
        squadSize: 2,
      });
    }

    const evs = stepWorld(sim, pendingSimCmds);
    pendingSimCmds = [];
    for (const ev of evs) dailySimEvents.push(ev);

    if (t % TICKS_PER_DAY === 0) {
      const day = Math.floor(t / TICKS_PER_DAY);
      const view = createReadonlyWorldView(sim);
      const civCmds = translateSimEventsToCivCommands(dailySimEvents, view, true);
      dailySimEvents = [];

      if (day === 12) {
        civCmds.push({
          kind: "TreatyDecision",
          factionId: CivFactionId.ELF,
          treatyKind: "OPEN_TRADE",
          action: "PROPOSE",
        });
      }

      const civEvs = stepCivDay(civ, civCmds);
      pendingSimCmds.push(...translateCivEventsToSimCommands(civEvs));

      auditWorldInvariants(sim);
      auditCivInvariants(civ);

      if (options.reloadAtMidYear && t === MID_YEAR_TICK) {
        const simBefore = hashWorld(sim);
        const civBefore = hashCivWorld(civ);
        const simBytes = serializeWorld(sim);
        const civBytes = serializeCivWorld(civ);
        sim = deserializeWorld(simBytes, raws);
        civ = deserializeCivWorld(civBytes);
        expect(hashWorld(sim)).toBe(simBefore);
        expect(hashCivWorld(civ)).toBe(civBefore);
        midYearMatched = true;
      }
    }
  }

  if (options.reloadAtMidYear) {
    expect(midYearMatched).toBe(true);
  }
  const simHash = hashWorld(sim);
  const civHash = hashCivWorld(civ);
  return {
    simHash,
    civHash,
    combinedHash: combineWorldHashes(simHash, civHash),
    day: civ.day,
    tick: sim.tick,
  };
}

describe("Phase 5 Gate 3 — 1-year coupled sim-core + civ-core determinism & save/reload parity", () => {
  test("100,800 fort ticks (84 civ days) produce identical combined hashes across replay and mid-year reload", () => {
    const seed = 0x51a0c0de;
    const run1 = runCoupledYear(seed, { reloadAtMidYear: false });
    const run2 = runCoupledYear(seed, { reloadAtMidYear: false });
    const reloaded = runCoupledYear(seed, { reloadAtMidYear: true });

    expect(run1.tick).toBe(TOTAL_TICKS);
    expect(run1.day).toBe(DAYS_PER_YEAR);
    expect(run2.combinedHash).toBe(run1.combinedHash);
    expect(reloaded.combinedHash).toBe(run1.combinedHash);
    expect(reloaded.simHash).toBe(run1.simHash);
    expect(reloaded.civHash).toBe(run1.civHash);
  }, 60000);
});
