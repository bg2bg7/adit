import { describe, expect, test } from "bun:test";
import { unlinkSync } from "node:fs";
import { join } from "node:path";
import {
  CivFactionId,
  CivNodeKind,
  conquerNode,
  generateCivWorld,
  launchSiegeFromNode,
  triggerRegionalFamine,
} from "@adit/civ-core";
import {
  CIV_GLOBAL_OBS_FEATURES,
  CIV_NODE_OBS_FEATURES,
  CIV_OBS_DIM,
  type Command,
  createExternalPolicyGovernor,
  createGovernorRunner,
  createReadonlyCivView,
  createReadonlyWorldView,
  decodeObservationPayload,
  type ExternalPolicyAdapter,
  encodeObservationPayload,
  extractCivObservation,
  extractFortressObservation,
  extractSkirmishObservation,
  FORTRESS_OBS_DIM,
  type GovernorPlugin,
  getObservationDim,
  isSimCommand,
  type ObservationKind,
  type ObservationPayload,
  SKIRMISH_OBS_DIM,
  type SyncExternalPolicyAdapter,
  sendIpcRequest,
  startIpcServer,
  stepExternalPolicyAsync,
} from "@adit/protocol";
import {
  asItemTypeId,
  asJobId,
  asMaterialId,
  asNodeId,
  asRegionId,
  asSquadId,
  asTileIndex,
  asUnitId,
  computeRawsHash,
  createStarterRawRegistry,
} from "@adit/raws";
import {
  AquiferKind,
  applyTileGeometryAndUpdateRegions,
  auditWorldInvariants,
  coordsToIndex,
  createWorld,
  generateEmbarkWorld,
  isTileRevealed,
  LiquidKind,
  StratumLayer,
  setTileAquifer,
  setTileGeometry,
  setTileLiquid,
  setTileRevealed,
  setTileStratumLayer,
  spawnOrMergeItemOnTile,
  spawnUnit,
  stepWorld,
  TileShape,
  wakeAdjacentAquifers,
} from "@adit/sim-core";

function assertFiniteNoNegZero(vec: Float32Array, expectedDim: number): void {
  expect(vec).toBeInstanceOf(Float32Array);
  expect(vec.length).toBe(expectedDim);
  for (let i = 0; i < vec.length; i++) {
    const v = vec[i];
    expect(v).toBeDefined();
    expect(Number.isFinite(v)).toBe(true);
    expect(Object.is(v, -0)).toBe(false);
  }
}

function floatBits(vec: Float32Array): Uint32Array {
  return new Uint32Array(vec.buffer.slice(vec.byteOffset, vec.byteOffset + vec.byteLength));
}

function expectBitIdentical(a: Float32Array, b: Float32Array): void {
  expect(a.length).toBe(b.length);
  expect(Array.from(floatBits(a))).toEqual(Array.from(floatBits(b)));
}

function findUnrevealedWalkableTile(
  world: ReturnType<typeof generateEmbarkWorld>,
  maxZ: number,
  minZ = 0,
): { x: number; y: number; z: number } {
  for (let z = maxZ; z >= minZ; z--) {
    for (let y = 1; y < world.grid.height - 1; y++) {
      for (let x = 1; x < world.grid.width - 1; x++) {
        if (!isTileRevealed(world.grid, x, y, z)) {
          return { x, y, z };
        }
      }
    }
  }
  throw new Error(`No unrevealed tile found in Z ${minZ}..${maxZ}`);
}

function findRevealedSurfaceWalkable(world: ReturnType<typeof generateEmbarkWorld>): {
  x: number;
  y: number;
  z: number;
} {
  const units = createReadonlyWorldView(world).listUnits();
  const first = units.find((u) => isTileRevealed(world.grid, u.x, u.y, u.z));
  if (first !== undefined) {
    return { x: first.x, y: first.y, z: first.z };
  }
  throw new Error("Expected at least one revealed unit on embark");
}

function pickNonBeaconNodes(
  civ: ReturnType<typeof generateCivWorld>,
): readonly [ReturnType<typeof asNodeId>, ReturnType<typeof asNodeId>] {
  const found: ReturnType<typeof asNodeId>[] = [];
  for (let id = 1; id < civ.nodes.nextId; id++) {
    if (civ.nodes.alive[id] !== 1) continue;
    const nodeId = asNodeId(id);
    if (nodeId === civ.fortressNodeId) continue;
    if ((civ.nodes.beaconLevel[id] ?? 0) >= 1) continue;
    found.push(nodeId);
    if (found.length === 2 && found[0] !== undefined && found[1] !== undefined) {
      return [found[0], found[1]];
    }
  }
  throw new Error("Expected at least two non-beacon non-fortress nodes");
}

function createNoopGovernor(
  macroInterval: number,
  hooks?: {
    readonly onMacro?: (tick: number) => readonly Command[];
    readonly onEv?: (kind: string) => readonly Command[];
    readonly onReset?: () => void;
    readonly useOnTickOnly?: boolean;
  },
): GovernorPlugin {
  const base: GovernorPlugin = {
    name: "test-governor",
    archetype: "PARANOID_BUNKER",
    tickInterval: macroInterval,
    macroInterval,
    onEvent(ev) {
      return hooks?.onEv?.(ev.kind) ?? [];
    },
    reset() {
      hooks?.onReset?.();
    },
  };
  if (hooks?.useOnTickOnly === true) {
    return {
      ...base,
      onTick(view) {
        return hooks?.onMacro?.(view.tick) ?? [];
      },
    };
  }
  return {
    ...base,
    onMacroTick(ctx) {
      return hooks?.onMacro?.(ctx.view.tick) ?? [];
    },
  };
}

describe("Slice 8.0 GovernorProtocol & Observation Vectors", () => {
  test("exports exact fixed dimensions and produces finite non-negative-zero Float32Arrays", () => {
    expect(FORTRESS_OBS_DIM).toBe(64);
    expect(SKIRMISH_OBS_DIM).toBe(48);
    expect(CIV_OBS_DIM).toBe(384);
    expect(getObservationDim("fortress")).toBe(64);
    expect(getObservationDim("skirmish")).toBe(48);
    expect(getObservationDim("civ")).toBe(384);

    const raws = createStarterRawRegistry();
    const world = generateEmbarkWorld({
      width: 64,
      height: 64,
      depth: 96,
      seed: 101,
      raws,
    });
    const view = createReadonlyWorldView(world);
    const fortObs = extractFortressObservation(view);
    const skirmishObs = extractSkirmishObservation(view);

    assertFiniteNoNegZero(fortObs, FORTRESS_OBS_DIM);
    assertFiniteNoNegZero(skirmishObs, SKIRMISH_OBS_DIM);

    const civ = generateCivWorld({ seed: 202, nodeCount: 60 });
    const civView = createReadonlyCivView(civ);
    const civObs = extractCivObservation(civView);
    assertFiniteNoNegZero(civObs, CIV_OBS_DIM);
  });

  test("extractors are strictly deterministic (bit-identical across identical seeds)", () => {
    const raws = createStarterRawRegistry();
    const w1 = generateEmbarkWorld({ width: 64, height: 64, depth: 96, seed: 4242, raws });
    const w2 = generateEmbarkWorld({ width: 64, height: 64, depth: 96, seed: 4242, raws });
    const v1 = createReadonlyWorldView(w1);
    const v2 = createReadonlyWorldView(w2);

    expectBitIdentical(extractFortressObservation(v1), extractFortressObservation(v2));
    expectBitIdentical(extractSkirmishObservation(v1), extractSkirmishObservation(v2));

    const c1 = generateCivWorld({ seed: 9001, nodeCount: 60 });
    const c2 = generateCivWorld({ seed: 9001, nodeCount: 60 });
    expectBitIdentical(
      extractCivObservation(createReadonlyCivView(c1)),
      extractCivObservation(createReadonlyCivView(c2)),
    );
  });

  test("Fog-of-War isolation: unrevealed fortress tiles/hostiles and unreported civ events do not leak", () => {
    const raws = createStarterRawRegistry();
    const world = generateEmbarkWorld({
      width: 64,
      height: 64,
      depth: 96,
      seed: 777,
      raws,
    });
    const view = createReadonlyWorldView(world);
    const beforeFort = extractFortressObservation(view);
    const beforeSkirmish = extractSkirmishObservation(view);

    // Mutate unrevealed Hell tiles and spawn unrevealed HELL_DEMON & CAVE_STALKER units.
    const graniteId = raws.materialIdByCode["GRANITE"];
    if (graniteId === undefined) throw new Error("Missing GRANITE material");
    const hidden = findUnrevealedWalkableTile(world, 15, 2);
    setTileGeometry(
      world.grid,
      hidden.x,
      hidden.y,
      hidden.z,
      TileShape.FLOOR,
      asMaterialId(graniteId),
    );
    setTileLiquid(world.grid, hidden.x, hidden.y, hidden.z, 5, LiquidKind.MAGMA);
    setTileRevealed(world.grid, hidden.x, hidden.y, hidden.z, false);

    const demonId = raws.creatureTypeIdByCode["HELL_DEMON"];
    const stalkerId = raws.creatureTypeIdByCode["CAVE_STALKER"];
    expect(demonId).toBeDefined();
    expect(stalkerId).toBeDefined();
    if (demonId !== undefined && stalkerId !== undefined) {
      spawnUnit(world, demonId, hidden.x, hidden.y, hidden.z);
      spawnUnit(world, stalkerId, hidden.x, hidden.y, hidden.z);
    }

    // Also confirm unrevealed breach objective does not leak.
    world.tactical.breachObjectives.set(99, {
      id: 99,
      tile: coordsToIndex(world.grid, hidden.x, hidden.y, hidden.z),
      layer: StratumLayer.HELL,
      fortRegionId: asRegionId(1),
      wildSeedTile: coordsToIndex(world.grid, hidden.x, hidden.y, hidden.z),
      squadId: asSquadId(0),
      active: true,
    });

    const afterFort = extractFortressObservation(view);
    const afterSkirmish = extractSkirmishObservation(view);
    expectBitIdentical(beforeFort, afterFort);
    expectBitIdentical(beforeSkirmish, afterSkirmish);

    // Civ FoW: silent conquest and famine on a stale-reported non-beacon node must not leak.
    const civ = generateCivWorld({ seed: 303, nodeCount: 60 });
    const [staleNode, unreportedNode] = pickNonBeaconNodes(civ);
    civ.playerKnowledgeByNode.delete(unreportedNode);
    const beforeCiv = extractCivObservation(createReadonlyCivView(civ));

    // Confirm unreported node fields 2..5 are strictly zero (presence=1, hasKnowledge=0).
    const sortedIds = [...createReadonlyCivView(civ).nodeIds].sort((a, b) => a - b);
    const unreportedSlot = sortedIds.indexOf(unreportedNode);
    expect(unreportedSlot).toBeGreaterThanOrEqual(0);
    const uBase = CIV_GLOBAL_OBS_FEATURES + unreportedSlot * CIV_NODE_OBS_FEATURES;
    expect(beforeCiv[uBase + 0]).toBe(1);
    expect(beforeCiv[uBase + 1]).toBe(0);
    expect(beforeCiv[uBase + 2]).toBe(0);
    expect(beforeCiv[uBase + 3]).toBe(0);
    expect(beforeCiv[uBase + 4]).toBe(0);
    expect(beforeCiv[uBase + 5]).toBe(0);

    conquerNode(civ, staleNode, CivFactionId.GOBLIN);
    triggerRegionalFamine(civ, staleNode);
    conquerNode(civ, unreportedNode, CivFactionId.GOBLIN);
    triggerRegionalFamine(civ, unreportedNode);

    const afterSilentCiv = extractCivObservation(createReadonlyCivView(civ));
    expectBitIdentical(beforeCiv, afterSilentCiv);

    // Once playerKnowledgeByNode is updated, the observation must reflect the report.
    civ.playerKnowledgeByNode.set(unreportedNode, {
      nodeId: unreportedNode,
      knownName: civ.nodes.names[unreportedNode] ?? "Target",
      knownFactionId: CivFactionId.GOBLIN,
      knownKind: (civ.nodes.kind[unreportedNode] ?? CivNodeKind.RUIN) as CivNodeKind,
      knownPop: civ.nodes.pop[unreportedNode] ?? 100,
      knownUnrest: civ.nodes.unrest[unreportedNode] ?? 650,
      knownStatus: "FAMINE",
      lastReportDay: civ.day,
      lastHeadline: "Report arrived",
    });
    const afterReportCiv = extractCivObservation(createReadonlyCivView(civ));
    expect(Array.from(floatBits(afterReportCiv))).not.toEqual(Array.from(floatBits(beforeCiv)));
  });

  test("Fog-of-War regressions: unspotted armies/caravans and unrevealed Hell items stay masked", () => {
    const raws = createStarterRawRegistry();

    // 1. Real launchSiegeFromNode with beaconWarned: false leaves civ obs bit-identical.
    const civ = generateCivWorld({ seed: 999n, nodeCount: 60 });
    civ.nodes.beaconLevel[civ.fortressNodeId] = 0;
    const [originNode, targetNode] = pickNonBeaconNodes(civ);
    civ.playerKnowledgeByNode.delete(originNode);
    const beforeCiv = extractCivObservation(createReadonlyCivView(civ));
    const launched = launchSiegeFromNode(civ, originNode, targetNode, 10);
    expect(launched).not.toBeNull();
    if (launched !== null) {
      launched.beaconWarned = false;
    }
    const afterUnspottedArmy = extractCivObservation(createReadonlyCivView(civ));
    expectBitIdentical(beforeCiv, afterUnspottedArmy);

    // Foreign caravan (neither origin nor target is fortressNodeId) must not leak into obs[18].
    civ.caravans.push({
      id: 901,
      factionId: CivFactionId.HUMAN,
      originNodeId: originNode,
      targetNodeId: targetNode,
      currentNodeId: originNode,
      nextNodeId: targetNode,
      path: [targetNode],
      daysToNextEdge: 1,
      manifest: { IRON: 0, GRAIN: 0, TIMBER: 0, CRAFTS: 0, LUXURY: 0, WEAPONS: 0 },
      coinBudget: 100,
      rumorIds: [],
      isVassalWagon: false,
    });
    expectBitIdentical(beforeCiv, extractCivObservation(createReadonlyCivView(civ)));

    // Fortress-bound caravan IS visible in obs[18], and beaconWarned army IS visible in obs[17].
    civ.caravans.push({
      id: 902,
      factionId: CivFactionId.HUMAN,
      originNodeId: originNode,
      targetNodeId: civ.fortressNodeId,
      currentNodeId: originNode,
      nextNodeId: civ.fortressNodeId,
      path: [civ.fortressNodeId],
      daysToNextEdge: 1,
      manifest: { IRON: 0, GRAIN: 0, TIMBER: 0, CRAFTS: 0, LUXURY: 0, WEAPONS: 0 },
      coinBudget: 100,
      rumorIds: [],
      isVassalWagon: false,
    });
    const withVisibleCaravan = extractCivObservation(createReadonlyCivView(civ));
    expect(withVisibleCaravan[18]).toBeGreaterThan(beforeCiv[18] ?? 0);
    if (launched !== null) {
      launched.beaconWarned = true;
    }
    const withWarnedArmy = extractCivObservation(createReadonlyCivView(civ));
    expect(withWarnedArmy[17]).toBeGreaterThan(beforeCiv[17] ?? 0);

    // 2. Spawning ON_TILE BOULDER/SWORD/COIN in unrevealed Hell (z=4) leaves fort obs bit-identical.
    const world = generateEmbarkWorld({
      width: 64,
      height: 64,
      depth: 96,
      seed: 42n,
      raws,
      aquifer: true,
    });
    const view = createReadonlyWorldView(world);
    const hidden = findUnrevealedWalkableTile(world, 4, 4);
    const beforeFort = extractFortressObservation(view);
    const boulderType = raws.itemTypeIdByCode["BOULDER"];
    const swordType = raws.itemTypeIdByCode["SWORD"];
    const coinType = raws.itemTypeIdByCode["COIN"];
    const graniteMat = raws.materialIdByCode["GRANITE"];
    const ironMat = raws.materialIdByCode["IRON"];
    const goldMat = raws.materialIdByCode["GOLD"];
    expect(boulderType).toBeDefined();
    expect(swordType).toBeDefined();
    expect(coinType).toBeDefined();
    expect(graniteMat).toBeDefined();
    expect(ironMat).toBeDefined();
    expect(goldMat).toBeDefined();

    if (
      boulderType !== undefined &&
      swordType !== undefined &&
      coinType !== undefined &&
      graniteMat !== undefined &&
      ironMat !== undefined &&
      goldMat !== undefined
    ) {
      setTileGeometry(
        world.grid,
        hidden.x,
        hidden.y,
        hidden.z,
        TileShape.FLOOR,
        asMaterialId(graniteMat),
      );
      setTileRevealed(world.grid, hidden.x, hidden.y, hidden.z, false);
      spawnOrMergeItemOnTile(
        world,
        asItemTypeId(boulderType),
        asMaterialId(graniteMat),
        25,
        hidden.x,
        hidden.y,
        hidden.z,
      );
      spawnOrMergeItemOnTile(
        world,
        asItemTypeId(swordType),
        asMaterialId(ironMat),
        1,
        hidden.x,
        hidden.y,
        hidden.z,
      );
      spawnOrMergeItemOnTile(
        world,
        asItemTypeId(coinType),
        asMaterialId(goldMat),
        100,
        hidden.x,
        hidden.y,
        hidden.z,
      );
      expect(view.isTileRevealed(hidden.x, hidden.y, hidden.z)).toBe(false);
      expectBitIdentical(beforeFort, extractFortressObservation(view));

      // Revealed surface items MUST still increment obs[21..41].
      const surface = findRevealedSurfaceWalkable(world);
      spawnOrMergeItemOnTile(
        world,
        asItemTypeId(boulderType),
        asMaterialId(graniteMat),
        12,
        surface.x,
        surface.y,
        surface.z,
      );
      spawnOrMergeItemOnTile(
        world,
        asItemTypeId(swordType),
        asMaterialId(ironMat),
        1,
        surface.x,
        surface.y,
        surface.z,
      );
      spawnOrMergeItemOnTile(
        world,
        asItemTypeId(coinType),
        asMaterialId(goldMat),
        50,
        surface.x,
        surface.y,
        surface.z,
      );
      const afterSurfaceItems = extractFortressObservation(view);
      expect(afterSurfaceItems[27]).toBeGreaterThan(beforeFort[27] ?? 0); // BOULDER
      expect(afterSurfaceItems[34]).toBeGreaterThan(beforeFort[34] ?? 0); // COIN
      expect(afterSurfaceItems[40]).toBeGreaterThan(beforeFort[40] ?? 0); // weapons
    }
  });

  test("signal sensitivity: fortress, skirmish, and civ vectors respond to real state mutations", () => {
    const raws = createStarterRawRegistry();
    const world = createWorld({
      width: 24,
      height: 24,
      depth: 12,
      seed: 55,
      raws,
      fillShape: TileShape.FLOOR,
      fillMaterialCode: "GRANITE",
    });
    const view = createReadonlyWorldView(world);
    const dwarfType = raws.creatureTypeIdByCode["DWARF"];
    const goblinType = raws.creatureTypeIdByCode["GOBLIN_RAIDER"];
    const drinkType = raws.itemTypeIdByCode["DRINK"];
    const plumpMat = raws.materialIdByCode["PLUMP_HELMET"];
    expect(dwarfType).toBeDefined();
    expect(goblinType).toBeDefined();
    expect(drinkType).toBeDefined();
    expect(plumpMat).toBeDefined();

    const baseFort = extractFortressObservation(view);
    const baseSkirmish = extractSkirmishObservation(view);

    // Spawn revealed dwarf in HELL stratum layer.
    if (dwarfType !== undefined) {
      setTileStratumLayer(world.grid, 4, 4, 2, StratumLayer.HELL);
      spawnUnit(world, dwarfType, 4, 4, 2);
    }
    // Spawn DRINK stack.
    if (drinkType !== undefined && plumpMat !== undefined) {
      spawnOrMergeItemOnTile(world, asItemTypeId(drinkType), asMaterialId(plumpMat), 25, 5, 5, 2);
    }
    // Spawn active aquifer + wake it (updating WalkableRegion via applyTileGeometryAndUpdateRegions).
    const graniteMat = raws.materialIdByCode["GRANITE"];
    if (graniteMat === undefined) throw new Error("Missing GRANITE material");
    applyTileGeometryAndUpdateRegions(world, [
      { x: 8, y: 8, z: 3, shape: TileShape.SOLID_WALL, materialId: asMaterialId(graniteMat) },
      { x: 9, y: 8, z: 3, shape: TileShape.FLOOR, materialId: asMaterialId(graniteMat) },
    ]);
    setTileAquifer(world.grid, 8, 8, 3, AquiferKind.LIGHT);
    wakeAdjacentAquifers(world, 9, 8, 3);

    // Add construction designation + HOLD_LINE squad.
    stepWorld(world, [
      { kind: "DesignateConstruct", x: 10, y: 10, z: 2, constructKind: "WALL", prioritySeal: true },
      { kind: "CreateSquad", name: "Shieldwall" },
      { kind: "SetSquadDoctrine", squadId: asSquadId(1), leash: "HOLD_LINE" },
    ]);

    // Spawn revealed hostile.
    if (goblinType !== undefined) {
      spawnUnit(world, goblinType, 12, 6, 2);
    }

    auditWorldInvariants(world);
    expect(view.getActiveAquiferTileCount()).toBeGreaterThan(0);
    expect(view.getConstructionPlanCount()).toBe(1);

    const nextFort = extractFortressObservation(view);
    const nextSkirmish = extractSkirmishObservation(view);

    expect(nextFort[3]).toBeGreaterThan(baseFort[3] ?? 0); // revealed citizens
    expect(nextFort[5]).toBeGreaterThan(baseFort[5] ?? 0); // revealed hostiles
    expect(nextFort[20]).toBeGreaterThan(0); // citizens in HELL
    expect(nextFort[21]).toBeGreaterThan(baseFort[21] ?? 0); // DRINK stock
    expect(nextFort[54]).toBeGreaterThan(0); // active aquifer tiles
    expect(nextFort[56]).toBeGreaterThan(baseFort[56] ?? 0); // squad count

    expect(nextSkirmish[1]).toBeGreaterThan(baseSkirmish[1] ?? 0); // citizens
    expect(nextSkirmish[2]).toBeGreaterThan(baseSkirmish[2] ?? 0); // hostiles
    expect(nextSkirmish[15]).toBeGreaterThan(0); // HOLD_LINE ratio
    expect(nextSkirmish[36]).not.toBe(0); // nearest hostile relX

    // Civ treaty/proposal sensitivity.
    const civ = generateCivWorld({ seed: 606, nodeCount: 60 });
    const baseCiv = extractCivObservation(createReadonlyCivView(civ));
    civ.pendingProposals.push({
      id: 1,
      factionId: CivFactionId.HUMAN,
      envoyVipId: 1,
      kind: "OPEN_TRADE",
      roiScore: 10,
      proposedDay: civ.day,
    });
    const nextCiv = extractCivObservation(createReadonlyCivView(civ));
    expect(Array.from(floatBits(nextCiv))).not.toEqual(Array.from(floatBits(baseCiv)));
  });

  test("GovernorRunner respects macroInterval (100/250/500), forwards events, validates commands, and resets", () => {
    const raws = createStarterRawRegistry();
    const world = createWorld({
      width: 16,
      height: 16,
      depth: 8,
      seed: 12,
      raws,
      fillShape: TileShape.FLOOR,
      fillMaterialCode: "GRANITE",
    });
    const view = createReadonlyWorldView(world);

    for (const interval of [100, 250, 500]) {
      const firedTicks: number[] = [];
      const seenEvents: string[] = [];
      let resetCount = 0;

      const gov = createNoopGovernor(interval, {
        onMacro(t) {
          firedTicks.push(t);
          return [{ kind: "SetCautiousExcavation", enabled: true }];
        },
        onEv(kind) {
          seenEvents.push(kind);
          return [{ kind: "SetCautiousExcavation", enabled: false }];
        },
        onReset() {
          resetCount += 1;
        },
      });
      const runner = createGovernorRunner(gov, {
        includeSkirmishObs: true,
      });
      expect(runner.macroInterval).toBe(interval);
      expect(runner.getStats()).toEqual({
        macroTickCount: 0,
        commandsEmitted: 0,
        lastMacroTick: -1,
      });

      const ticks = [0, 1, interval - 1, interval, interval + 1, interval * 2];
      for (const t of ticks) {
        world.tick = t;
        const cmds = runner.tick(
          view,
          t === 1
            ? [
                {
                  kind: "JobCancelled",
                  tick: t,
                  jobId: asJobId(1),
                  unitId: asUnitId(1),
                  targetTile: asTileIndex(0),
                  reason: "DESIGNATION_CANCELLED",
                },
              ]
            : [],
        );
        if (t % interval === 0) {
          expect(cmds.length).toBe(1);
          expect(cmds[0]?.kind).toBe("SetCautiousExcavation");
        } else if (t === 1) {
          expect(cmds.length).toBe(1);
          expect(seenEvents).toEqual(["JobCancelled"]);
        } else {
          expect(cmds.length).toBe(0);
        }
      }

      expect(firedTicks).toEqual([0, interval, interval * 2]);
      expect(runner.getStats()).toEqual({
        macroTickCount: 3,
        commandsEmitted: 4,
        lastMacroTick: interval * 2,
      });

      runner.reset();
      expect(resetCount).toBe(1);
      expect(runner.getStats()).toEqual({
        macroTickCount: 0,
        commandsEmitted: 0,
        lastMacroTick: -1,
      });
    }

    // Fallback to onTick when onMacroTick is absent.
    const onTickCalls: number[] = [];
    const fallbackRunner = createGovernorRunner(
      createNoopGovernor(100, {
        useOnTickOnly: true,
        onMacro(t) {
          onTickCalls.push(t);
          return [];
        },
      }),
    );
    world.tick = 100;
    fallbackRunner.tick(view, []);
    expect(onTickCalls).toEqual([100]);

    // Invalid command emitted by buggy governor MUST be rejected by validateCommand.
    const badRunner = createGovernorRunner(
      createNoopGovernor(100, {
        onMacro() {
          const malformed: Command = JSON.parse('{"kind":"NotARealCommand"}');
          return [malformed];
        },
      }),
    );
    world.tick = 100;
    expect(() => badRunner.tick(view, [])).toThrow();

    // Invalid macroInterval must throw.
    expect(() => createGovernorRunner(createNoopGovernor(0))).toThrow();
    expect(() => createGovernorRunner(createNoopGovernor(-50))).toThrow();
    expect(() => createGovernorRunner(createNoopGovernor(12.5))).toThrow();
  });

  test("ExternalPolicyAdapter works sync and async with rawsHash verification and invariants", async () => {
    const raws = createStarterRawRegistry();
    const expectedHash = computeRawsHash(raws);
    const world = generateEmbarkWorld({ width: 64, height: 64, depth: 96, seed: 888, raws });
    const view = createReadonlyWorldView(world);
    const surface = findRevealedSurfaceWalkable(world);

    let syncResetCalled = false;
    const seenSyncRequests: { kind: ObservationKind; dim: number; hash: string; tick: number }[] =
      [];
    const syncAdapter: SyncExternalPolicyAdapter = {
      name: "mock-sync-onnx",
      observationKind: "fortress",
      version: "1.0.0",
      infer(req) {
        assertFiniteNoNegZero(req.observation, FORTRESS_OBS_DIM);
        seenSyncRequests.push({
          kind: req.kind,
          dim: req.dim,
          hash: req.rawsHash,
          tick: req.tick,
        });
        return {
          commands: [
            { kind: "SetCautiousExcavation", enabled: true },
            {
              kind: "DesignateConstruct",
              x: surface.x,
              y: surface.y,
              z: surface.z,
              constructKind: "FLOOR",
            },
          ],
        };
      },
      reset() {
        syncResetCalled = true;
      },
    };

    const gov = createExternalPolicyGovernor(syncAdapter, { macroInterval: 100 });
    expect(gov.archetype).toBe("EXTERNAL_POLICY");
    expect(gov.version).toBe("1.0.0");

    const runner = createGovernorRunner(gov);
    const cmds = runner.tick(view, []);
    expect(seenSyncRequests).toEqual([
      { kind: "fortress", dim: FORTRESS_OBS_DIM, hash: expectedHash, tick: 0 },
    ]);
    expect(cmds.length).toBe(2);
    stepWorld(world, cmds.filter(isSimCommand));
    auditWorldInvariants(world);

    runner.reset();
    expect(syncResetCalled).toBe(true);

    // Async adapter on skirmish observation.
    const asyncAdapter: ExternalPolicyAdapter = {
      name: "mock-async-wasm",
      observationKind: "skirmish",
      async infer(req) {
        assertFiniteNoNegZero(req.observation, SKIRMISH_OBS_DIM);
        expect(req.rawsHash).toBe(expectedHash);
        await Promise.resolve();
        return {
          commands: [{ kind: "CreateSquad", name: "PolicyGuard" }],
        };
      },
    };
    const asyncCmds = await stepExternalPolicyAsync(asyncAdapter, view);
    expect(asyncCmds.length).toBe(1);
    stepWorld(world, asyncCmds.filter(isSimCommand));
    auditWorldInvariants(world);
    expect(view.listSquads().some((s) => s.name === "PolicyGuard")).toBe(true);

    // Async adapter on civ observation.
    const civ = generateCivWorld({ seed: 1234, nodeCount: 60 });
    const civView = createReadonlyCivView(civ);
    const civAdapter: ExternalPolicyAdapter = {
      name: "mock-civ-rl",
      observationKind: "civ",
      async infer(req) {
        assertFiniteNoNegZero(req.observation, CIV_OBS_DIM);
        return { commands: [] };
      },
    };
    expect(await stepExternalPolicyAsync(civAdapter, view, civView)).toEqual([]);
  });

  test("encodeObservationPayload/decodeObservationPayload validate JSON array shape and reject malformed input", () => {
    const obs = extractFortressObservation(
      createReadonlyWorldView(
        createWorld({
          width: 16,
          height: 16,
          depth: 8,
          seed: 7,
          raws: createStarterRawRegistry(),
          fillShape: TileShape.FLOOR,
          fillMaterialCode: "GRANITE",
        }),
      ),
    );
    const payload = encodeObservationPayload("fortress", 12, obs, "deadbeef01234567");
    expect(Array.isArray(payload.values)).toBe(true);
    expect(payload.values.length).toBe(FORTRESS_OBS_DIM);
    expect(payload.rawsHash).toBe("deadbeef01234567");

    const roundTrip = decodeObservationPayload(JSON.parse(JSON.stringify(payload)));
    expectBitIdentical(obs, roundTrip);

    // Reject keyed object (simulates JSON.stringify(new Float32Array(...))).
    const keyedValues = Object.fromEntries(Array.from(obs).map((v, i) => [String(i), v]));
    expect(() =>
      decodeObservationPayload({
        kind: "fortress",
        dim: FORTRESS_OBS_DIM,
        tick: 0,
        values: keyedValues,
      }),
    ).toThrow();

    // Reject wrong dimension / non-finite / invalid kind.
    expect(() =>
      decodeObservationPayload({
        kind: "fortress",
        dim: 10,
        tick: 0,
        values: new Array(10).fill(0),
      }),
    ).toThrow();
    expect(() =>
      decodeObservationPayload({
        kind: "skirmish",
        dim: SKIRMISH_OBS_DIM,
        tick: 0,
        values: [Number.NaN, ...new Array(SKIRMISH_OBS_DIM - 1).fill(0)],
      }),
    ).toThrow();
    expect(() =>
      decodeObservationPayload({ kind: "bogus", dim: 1, tick: 0, values: [0] }),
    ).toThrow();
  });

  test("Unix socket IPC get_observation returns JSON array ObservationPayload, handles errors, and works with dispatch", async () => {
    const raws = createStarterRawRegistry();
    const rawsHash = computeRawsHash(raws);
    const world = generateEmbarkWorld({ width: 64, height: 64, depth: 96, seed: 5150, raws });
    const civ = generateCivWorld({ seed: 6160, nodeCount: 60 });
    const socketPath = join(import.meta.dir, `.adit-gov-ipc-${process.pid}-${Date.now()}.sock`);
    const noObsSocket = join(import.meta.dir, `.adit-gov-noobs-${process.pid}-${Date.now()}.sock`);

    const server = startIpcServer({
      socketPath,
      handlers: {
        onDispatch(cmds) {
          const simCmds = cmds.filter(isSimCommand);
          stepWorld(world, simCmds);
          auditWorldInvariants(world);
          return { applied: simCmds.length, tick: world.tick };
        },
        onQuery() {
          return { tick: world.tick };
        },
        onSave(path) {
          return { saved: true, path };
        },
        onGetObservation(kind) {
          const view = createReadonlyWorldView(world);
          if (kind === "fortress") {
            return encodeObservationPayload(
              kind,
              view.tick,
              extractFortressObservation(view),
              rawsHash,
            );
          }
          if (kind === "skirmish") {
            return encodeObservationPayload(
              kind,
              view.tick,
              extractSkirmishObservation(view),
              rawsHash,
            );
          }
          const civView = createReadonlyCivView(civ);
          return encodeObservationPayload(
            kind,
            civView.day,
            extractCivObservation(civView),
            rawsHash,
          );
        },
      },
    });

    const serverWithoutObs = startIpcServer({
      socketPath: noObsSocket,
      handlers: {
        onDispatch() {
          return { applied: 0 };
        },
        onQuery() {
          return {};
        },
        onSave(path) {
          return { saved: true, path };
        },
      },
    });

    try {
      for (const kind of ["fortress", "skirmish", "civ"] as const) {
        const res = (await sendIpcRequest(socketPath, "get_observation", {
          kind,
        })) as ObservationPayload;
        expect(res.kind).toBe(kind);
        expect(res.dim).toBe(getObservationDim(kind));
        expect(Array.isArray(res.values)).toBe(true);
        expect(res.values.length).toBe(getObservationDim(kind));
        expect(res.rawsHash).toBe(rawsHash);
        const decoded = decodeObservationPayload(res);
        assertFiniteNoNegZero(decoded, getObservationDim(kind));
      }

      // Invalid kind rejected.
      await expect(
        sendIpcRequest(socketPath, "get_observation", { kind: "invalid" }),
      ).rejects.toThrow();

      // Dispatch works alongside get_observation.
      const beforeTick = world.tick;
      const disp = (await sendIpcRequest(socketPath, "dispatch", [
        { kind: "CreateSquad", name: "IpcSquad" },
      ])) as { applied: number; tick: number };
      expect(disp.applied).toBe(1);
      expect(disp.tick).toBe(beforeTick + 1);
      const afterObs = decodeObservationPayload(
        await sendIpcRequest(socketPath, "get_observation", { kind: "fortress" }),
      );
      expect(afterObs[56]).toBeGreaterThan(0); // squad count updated

      // Missing onGetObservation returns -32601 Method not found.
      await expect(
        sendIpcRequest(noObsSocket, "get_observation", { kind: "fortress" }),
      ).rejects.toThrow(/Method not found/);

      // Malformed JSON returns standard JSON-RPC 2.0 parse error code -32700.
      const parseErrorResp = await new Promise<{ error?: { code?: number } }>((resolve, reject) => {
        let buf = "";
        void Bun.connect({
          unix: socketPath,
          socket: {
            open(socket) {
              socket.write("{invalid json\n");
            },
            data(socket, chunk) {
              buf += new TextDecoder().decode(chunk);
              const nl = buf.indexOf("\n");
              if (nl === -1) return;
              socket.end();
              resolve(JSON.parse(buf.slice(0, nl)) as { error?: { code?: number } });
            },
            error(_socket, err) {
              reject(err);
            },
          },
        });
      });
      expect(parseErrorResp.error?.code).toBe(-32700);
    } finally {
      server.stop();
      serverWithoutObs.stop();
      for (const p of [socketPath, noObsSocket]) {
        try {
          unlinkSync(p);
        } catch {
          // Ignore if already removed by server.stop().
        }
      }
    }
  });
});
