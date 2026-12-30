import { describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  buildFrameGeometry,
  createClientUiState,
  inspectCursorTile,
  loadTilesetPack,
} from "@adit/client-sdl";
import {
  createDoubleBufferedSnapshot,
  createReadonlyWorldView,
  publishSnapshot,
  readSnapshot,
  validateCommand,
} from "@adit/protocol";
import {
  asBuildingId,
  computeRawsHash,
  createStarterRawRegistry,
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
  deserializeWorld,
  getItemsOnTile,
  hashWorld,
  SIM_SCHEMA_VERSION,
  serializeWorld,
  spawnOrMergeItemOnTile,
  stepWorld,
  TileShape,
} from "@adit/sim-core";
import {
  branchArena,
  chronicleArena,
  type FarmManifest,
  parseFarmManifest,
  runArena,
  serializeFarmManifest,
} from "../scripts/arena";

function createFlatMinecartWorld(seed: number, width = 32, height = 10, depth = 3) {
  const raws = createStarterRawRegistry();
  const world = createWorld({
    width,
    height,
    depth,
    seed,
    raws,
    fillShape: TileShape.FLOOR,
    fillMaterialCode: "GRANITE",
  });
  return { raws, world };
}

function buildCompletedBay(
  world: ReturnType<typeof createWorld>,
  workshopCode: "LOADING_BAY" | "UNLOADING_BAY",
  x: number,
  y: number,
  z: number,
) {
  stepWorld(world, [{ kind: "PlaceBuilding", workshopCode, x, y, z }]);
  const bId = asBuildingId(world.buildings.nextId - 1);
  // Complete bay deterministically for focused logistics testing.
  world.buildings.columns.status[bId] = BuildingStatus.COMPLETE;
  return bId;
}

function countItemsOfTypeAt(
  world: ReturnType<typeof createWorld>,
  itemTypeCode: string,
  x: number,
  y: number,
  z: number,
): number {
  const itemTypeId = requireItemTypeId(world.raws, itemTypeCode);
  const tileIdx = coordsToIndex(world.grid, x, y, z);
  let total = 0;
  for (const itemId of getItemsOnTile(world.placement, tileIdx)) {
    if ((world.items.columns.alive[itemId] ?? 0) !== 1) continue;
    if ((world.items.columns.itemTypeId[itemId] ?? 0) !== itemTypeId) continue;
    total += world.items.columns.count[itemId] ?? 0;
  }
  return total;
}

describe("Phase 12 Exit Gate: Ant-Farm Artifacts, Chronicle/Branch CLI & Minecart Routes", () => {
  test("1. Feature #37: Raws, V12 schema, protocol validation & invalid route rejection", () => {
    const { raws, world } = createFlatMinecartWorld(1201, 24, 8, 2);
    expect(SIM_SCHEMA_VERSION).toBe(12);
    expect(requireItemTypeId(raws, "MINECART")).toBeGreaterThan(0);
    expect(requireWorkshopTypeId(raws, "LOADING_BAY")).toBeGreaterThan(0);
    expect(requireWorkshopTypeId(raws, "UNLOADING_BAY")).toBeGreaterThan(0);
    expect(requireReactionId(raws, "MAKE_MINECART")).toBeGreaterThan(0);

    // Valid protocol command validation
    const validCmd = validateCommand({
      kind: "CreateMinecartRoute",
      loadingBayId: 1,
      unloadingBayId: 2,
      trackTiles: [
        { x: 2, y: 3, z: 1 },
        { x: 3, y: 3, z: 1 },
      ],
      itemTypeCode: "BOULDER",
      powered: true,
    });
    expect(validCmd.kind).toBe("CreateMinecartRoute");

    // Malformed payloads rejected by validateCommand
    expect(() =>
      validateCommand({
        kind: "CreateMinecartRoute",
        loadingBayId: 0,
        unloadingBayId: 2,
        trackTiles: [
          { x: 2, y: 3, z: 1 },
          { x: 3, y: 3, z: 1 },
        ],
        itemTypeCode: "BOULDER",
      }),
    ).toThrow();
    expect(() =>
      validateCommand({
        kind: "CreateMinecartRoute",
        loadingBayId: 1,
        unloadingBayId: 2,
        trackTiles: [{ x: 2, y: 3, z: 1 }],
        itemTypeCode: "BOULDER",
      }),
    ).toThrow();
    expect(() =>
      validateCommand({
        kind: "CreateMinecartRoute",
        loadingBayId: 1,
        unloadingBayId: 2,
        trackTiles: [
          { x: 2.5, y: 3, z: 1 },
          { x: 3, y: 3, z: 1 },
        ],
        itemTypeCode: "BOULDER",
      }),
    ).toThrow();
    expect(() =>
      validateCommand({
        kind: "CreateMinecartRoute",
        loadingBayId: 1,
        unloadingBayId: 2,
        trackTiles: [
          { x: 2, y: 3, z: 1 },
          { x: 3, y: 3, z: 1 },
        ],
        itemTypeCode: "",
      }),
    ).toThrow();

    // Sim-core rejects discontinuous or disconnected routes with zero partial mutation
    const loadBay = buildCompletedBay(world, "LOADING_BAY", 2, 3, 1);
    const unloadBay = buildCompletedBay(world, "UNLOADING_BAY", 8, 3, 1);
    stepWorld(world, [
      {
        kind: "CreateMinecartRoute",
        loadingBayId: loadBay,
        unloadingBayId: unloadBay,
        trackTiles: [
          { x: 2, y: 3, z: 1 },
          { x: 5, y: 3, z: 1 }, // gap!
          { x: 8, y: 3, z: 1 },
        ],
        itemTypeCode: "BOULDER",
      },
    ]);
    expect(world.minecarts.routes.size).toBe(0);
    expect(world.minecarts.nextRouteId).toBe(1);
    auditWorldInvariants(world);
  });

  test("2. Feature #37 Exit Gate: Multi-chunk polyline moves bulk ore/blocks with zero deadlocks, powered speed, overlay & V12 save parity", () => {
    const setupWorld = (powered: boolean) => {
      const { raws, world } = createFlatMinecartWorld(1202, 32, 10, 2);
      const z = 1;
      const y = 4;
      // Loading bay in chunk 0 (x=4), Unloading bay in chunk 1 (x=24) — crosses chunk boundary x=16
      const loadBay = buildCompletedBay(world, "LOADING_BAY", 4, y, z);
      const unloadBay = buildCompletedBay(world, "UNLOADING_BAY", 24, y, z);

      // Spawn a citizen dwarf and a stockpile nearby to prove zero reservation/hauling deadlock
      stepWorld(world, [
        { kind: "SpawnDebugEntity", entityKind: "DWARF", x: 5, y: 2, z },
        {
          kind: "CreateStockpile",
          x0: 25,
          y0: 2,
          z0: z,
          x1: 27,
          y1: 5,
          z1: z,
          presetCode: "STONE",
        },
      ]);

      // Spawn bulk ore (HEMATITE BOULDER) & stone BLOCKs at the loading bay
      const boulderType = requireItemTypeId(raws, "BOULDER");
      const hematiteMat = requireMaterialId(raws, "HEMATITE");
      for (let i = 0; i < 45; i++) {
        spawnOrMergeItemOnTile(world, boulderType, hematiteMat, 1, 4, y, z);
      }

      const trackTiles: { x: number; y: number; z: number }[] = [];
      for (let x = 4; x <= 24; x++) {
        trackTiles.push({ x, y, z });
      }
      const createEvents = stepWorld(world, [
        {
          kind: "CreateMinecartRoute",
          loadingBayId: loadBay,
          unloadingBayId: unloadBay,
          trackTiles,
          itemTypeCode: "BOULDER",
          powered,
        },
      ]);
      expect(createEvents.some((e) => e.kind === "MinecartRouteCreated")).toBe(true);
      return { raws, world, loadBay, unloadBay };
    };

    // Powered route (1 tick/tile) vs unpowered route (2 ticks/tile)
    const fast = setupWorld(true);
    const slow = setupWorld(false);

    let fastFirstDeliveryTick = -1;
    let slowFirstDeliveryTick = -1;
    let midSaveBytes: Uint8Array | null = null;
    let midSaveHash = "";

    for (let t = 0; t < 160; t++) {
      const fEvs = stepWorld(fast.world, []);
      const sEvs = stepWorld(slow.world, []);
      for (const e of fEvs) {
        if (e.kind === "MinecartCargoDelivered" && fastFirstDeliveryTick < 0) {
          fastFirstDeliveryTick = e.tick;
        }
      }
      for (const e of sEvs) {
        if (e.kind === "MinecartCargoDelivered" && slowFirstDeliveryTick < 0) {
          slowFirstDeliveryTick = e.tick;
        }
      }
      if (t === 15) {
        // Mid-transit binary V12 save/reload parity
        midSaveHash = hashWorld(fast.world);
        midSaveBytes = serializeWorld(fast.world);
      }
      if (t % 20 === 0) {
        auditWorldInvariants(fast.world);
        auditWorldInvariants(slow.world);
      }
    }

    expect(fastFirstDeliveryTick).toBeGreaterThan(0);
    expect(slowFirstDeliveryTick).toBeGreaterThan(fastFirstDeliveryTick);

    const fastRoute = createReadonlyWorldView(fast.world).listMinecartRoutes()[0];
    expect(fastRoute).toBeDefined();
    expect(fastRoute?.totalDelivered).toBe(45);
    expect(countItemsOfTypeAt(fast.world, "BOULDER", 4, 4, 1)).toBe(0);
    // All 45 boulders were delivered across chunk boundary without deadlock; audit invariants pass.
    auditWorldInvariants(fast.world);

    // Verify V12 mid-transit save/reload parity + identical continuation
    expect(midSaveBytes).not.toBeNull();
    if (midSaveBytes !== null) {
      const reloaded = deserializeWorld(midSaveBytes, fast.raws);
      expect(hashWorld(reloaded)).toBe(midSaveHash);
      auditWorldInvariants(reloaded);
      for (let t = 16; t < 160; t++) {
        stepWorld(reloaded, []);
      }
      expect(hashWorld(reloaded)).toBe(hashWorld(fast.world));
    }

    // Verify SnapshotMetadata.minecartRoutes + Client-SDL overlay & inspectCursorTile
    const view = createReadonlyWorldView(fast.world);
    const snapBuf = createDoubleBufferedSnapshot(32, 10);
    publishSnapshot(snapBuf, view, { camX: 0, camY: 0, camZ: 1, paused: false });
    const frame = readSnapshot(snapBuf);
    expect(frame.meta.minecartRoutes?.length).toBe(1);
    const ui = createClientUiState(1, "NORMAL");
    ui.cursorX = 10;
    ui.cursorY = 4;
    const tileset = loadTilesetPack("data/tilesets/default", undefined, 1);
    const geom = buildFrameGeometry(frame, ui, tileset, fast.raws);
    expect(geom.layerCounts.overlays).toBeGreaterThan(0);
    const insp = inspectCursorTile(frame, 10, 4, fast.raws);
    expect(insp.summary).toContain("TRACK#1");

    // Bay deconstruction mid-transit flushes cargo onto a safe walkable tile with zero item loss
    const {
      world: flushWorld,
      loadBay: flushLoad,
      unloadBay: flushUnload,
      raws: flushRaws,
    } = setupWorld(true);
    for (let t = 0; t < 8; t++) stepWorld(flushWorld, []);
    const midRoute = createReadonlyWorldView(flushWorld).listMinecartRoutes()[0];
    expect(midRoute?.cargoCount).toBeGreaterThan(0);
    stepWorld(flushWorld, [{ kind: "CancelBuilding", buildingId: flushUnload }]);
    expect(flushWorld.minecarts.routes.size).toBe(0);
    auditWorldInvariants(flushWorld);
    // Count all alive BOULDER items across world — must still be 45 (zero items lost!)
    const boulderId = requireItemTypeId(flushRaws, "BOULDER");
    let aliveBoulders = 0;
    for (let id = 1; id < flushWorld.items.nextId; id++) {
      if ((flushWorld.items.columns.alive[id] ?? 0) !== 1) continue;
      if ((flushWorld.items.columns.itemTypeId[id] ?? 0) !== boulderId) continue;
      aliveBoulders += flushWorld.items.columns.count[id] ?? 0;
    }
    expect(aliveBoulders).toBe(45);
    expect(flushLoad).toBeGreaterThan(0);
  });

  test("3. Feature #35: Self-contained farm.toml flat extensions & deterministic chronicle extraction", () => {
    const rawsHash = computeRawsHash(createStarterRawRegistry());
    const manifest: FarmManifest = {
      engine_commit: "test123",
      raws_hash: rawsHash,
      world_seed: "12345",
      embark_size: [24, 24, 24],
      governor: "PARANOID_BUNKER",
      stop_tick: 120,
      season_hashes: [],
      macro_interval: 40,
      aquifer: false,
      weights_hash: "0123456789abcdef0123456789abcdef",
      branch_at_tick: 60,
      branch_from_governor: "STRIP_MINING_BOOMTOWN",
    };

    const toml = serializeFarmManifest(manifest);
    const parsed = parseFarmManifest(toml);
    expect(parsed).toEqual(manifest);

    // Reject partial branch metadata or invalid weights_hash
    expect(() =>
      parseFarmManifest(toml.replace('branch_from_governor = "STRIP_MINING_BOOMTOWN"\n', "")),
    ).toThrow();
    expect(() =>
      parseFarmManifest(
        toml.replace('weights_hash = "0123456789abcdef0123456789abcdef"', 'weights_hash = "BAD"'),
      ),
    ).toThrow();

    // Deterministic chronicle extraction
    const baseManifest: FarmManifest = {
      engine_commit: "test123",
      raws_hash: rawsHash,
      world_seed: "4242",
      embark_size: [24, 24, 24],
      governor: "PARANOID_BUNKER",
      stop_tick: 200,
      season_hashes: [],
      macro_interval: 50,
      aquifer: false,
    };
    const c1 = chronicleArena(baseManifest, { sampleInterval: 50 });
    const c2 = chronicleArena(baseManifest, { sampleInterval: 50 });
    expect(c1).toEqual(c2);
    expect(c1.schemaVersion).toBe(1);
    expect(c1.seasonHashesVerified).toBe(true);
    expect(c1.deltas.length).toBeGreaterThanOrEqual(4);
    expect(c1.deltas[0]?.tick).toBe(0);
    expect(c1.deltas[c1.deltas.length - 1]?.tick).toBe(200);
    for (const beat of c1.beats) {
      expect(Number.isInteger(beat.x) && beat.x >= 0 && beat.x < 24).toBe(true);
      expect(Number.isInteger(beat.y) && beat.y >= 0 && beat.y < 24).toBe(true);
      expect(Number.isInteger(beat.z) && beat.z >= 0 && beat.z < 24).toBe(true);
      expect(beat.tick).toBeGreaterThanOrEqual(0);
      expect(beat.tick).toBeLessThanOrEqual(200);
    }

    // Mismatched season_hashes fails unless --allow-hash-mismatch
    const badSeasonManifest: FarmManifest = {
      ...baseManifest,
      season_hashes: ["0000000000000000"],
    };
    expect(() => chronicleArena(badSeasonManifest)).toThrow(/season_hashes mismatch/);
    const allowed = chronicleArena(badSeasonManifest, { allowHashMismatch: true });
    expect(allowed.seasonHashesVerified).toBe(false);

    // CLI smoke test for `adit arena chronicle`
    const tmpDir = mkdtempSync(path.join(os.tmpdir(), "adit-p12-chron-"));
    try {
      const farmPath = path.join(tmpDir, "farm.toml");
      const outPath = path.join(tmpDir, "chronicle.json");
      writeFileSync(farmPath, serializeFarmManifest(baseManifest), "utf8");
      const proc = Bun.spawnSync(
        [
          "bun",
          "run",
          "scripts/adit.ts",
          "arena",
          "chronicle",
          farmPath,
          `--out=${outPath}`,
          "--sample-every=50",
        ],
        { cwd: path.resolve(import.meta.dir, ".."), stdout: "pipe", stderr: "pipe" },
      );
      expect(proc.exitCode).toBe(0);
      const written = JSON.parse(readFileSync(outPath, "utf8")) as {
        finalHash: string;
        seasonHashesVerified: boolean;
        deltas: unknown[];
      };
      expect(written.finalHash).toBe(c1.finalHash);
      expect(written.seasonHashesVerified).toBe(true);
      expect(written.deltas.length).toBe(c1.deltas.length);
    } finally {
      rmSync(tmpDir, { recursive: true, force: true });
    }
  }, 20_000);

  test("4. Feature #36: adit arena branch checkpoints, swaps governor, diffs trajectories & reproduces branched farm.toml", () => {
    const rawsHash = computeRawsHash(createStarterRawRegistry());
    const manifest: FarmManifest = {
      engine_commit: "test123",
      raws_hash: rawsHash,
      world_seed: "7777",
      embark_size: [24, 24, 24],
      governor: "PARANOID_BUNKER",
      stop_tick: 240,
      season_hashes: [],
      macro_interval: 40,
      aquifer: false,
    };

    const br = branchArena(manifest, {
      atTick: 80,
      governor: "STRIP_MINING_BOOMTOWN",
      sampleInterval: 40,
    });
    expect(br.atTick).toBe(80);
    expect(br.checkpointHash.length).toBe(16);
    expect(br.hashesDiverged).toBe(true);
    expect(br.diff.survivalCurve.length).toBeGreaterThanOrEqual(4);
    expect(br.diff.wealthCurve.length).toBeGreaterThanOrEqual(4);
    expect(br.branch.manifest.branch_at_tick).toBe(80);
    expect(br.branch.manifest.branch_from_governor).toBe("PARANOID_BUNKER");
    expect(br.branch.manifest.governor).toBe("STRIP_MINING_BOOMTOWN");

    // Replaying the branched manifest via runArena reproduces the exact branch finalHash!
    const replayed = runArena(br.branch.manifest);
    expect(replayed.finalHash).toBe(br.branch.finalHash);

    // CLI smoke test for `adit arena branch` + invalid flag rejection
    const tmpDir = mkdtempSync(path.join(os.tmpdir(), "adit-p12-branch-"));
    try {
      const farmPath = path.join(tmpDir, "farm.toml");
      const outPath = path.join(tmpDir, "branched.toml");
      writeFileSync(farmPath, serializeFarmManifest(manifest), "utf8");
      const okProc = Bun.spawnSync(
        [
          "bun",
          "run",
          "scripts/adit.ts",
          "arena",
          "branch",
          farmPath,
          "--at-tick=80",
          "--governor=STRIP_MINING_BOOMTOWN",
          `--out=${outPath}`,
          "--diff",
        ],
        { cwd: path.resolve(import.meta.dir, ".."), stdout: "pipe", stderr: "pipe" },
      );
      expect(okProc.exitCode).toBe(0);
      const stdout = new TextDecoder().decode(okProc.stdout);
      expect(stdout).toContain("ArchDiff:");
      expect(stdout).toContain("SurvivalCurve");
      expect(stdout).toContain("WealthCurve");
      const outManifest = parseFarmManifest(readFileSync(outPath, "utf8"));
      expect(outManifest.governor).toBe("STRIP_MINING_BOOMTOWN");
      expect(outManifest.branch_at_tick).toBe(80);

      // Invalid --at-tick (> stop_tick) fails with non-zero exit
      const badTickProc = Bun.spawnSync(
        [
          "bun",
          "run",
          "scripts/adit.ts",
          "arena",
          "branch",
          farmPath,
          "--at-tick=99999",
          "--governor=STRIP_MINING_BOOMTOWN",
        ],
        { cwd: path.resolve(import.meta.dir, ".."), stdout: "pipe", stderr: "pipe" },
      );
      expect(badTickProc.exitCode).not.toBe(0);

      // Invalid --governor fails with non-zero exit
      const badGovProc = Bun.spawnSync(
        [
          "bun",
          "run",
          "scripts/adit.ts",
          "arena",
          "branch",
          farmPath,
          "--at-tick=80",
          "--governor=NOT_A_GOV",
        ],
        { cwd: path.resolve(import.meta.dir, ".."), stdout: "pipe", stderr: "pipe" },
      );
      expect(badGovProc.exitCode).not.toBe(0);
    } finally {
      rmSync(tmpDir, { recursive: true, force: true });
    }
  }, 20_000);
});
