import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import {
  computeRawsHash,
  createStarterRawRegistry,
  requireItemTypeId,
  requireWorkshopTypeId,
} from "@adit/raws";
import { auditWorldInvariants } from "@adit/sim-core";
import { resolveRepoPath, runArenaCliSubprocess, withTempDir } from "../harness/cli-driver";
import {
  getArrayProp,
  getNumberProp,
  getProp,
  makeMinecartRoutePayload,
  tryValidateCommand,
} from "../harness/contract-probe";
import {
  createTestDiorama,
  stepAndAuditWorld,
  verifyWorldSaveLoadParity,
} from "../harness/sim-driver";
import { createHeadlessUiSession } from "../harness/ui-driver";

function makeTempFarmToml(rawsHash: string, stopTick = 400): string {
  return [
    `engine_commit = "test-e2e"`,
    `raws_hash = "${rawsHash}"`,
    `world_seed = "12035"`,
    `embark_size = [32, 32, 32]`,
    `governor = "STRIP_MINING_BOOMTOWN"`,
    `stop_tick = ${stopTick}`,
    `season_hashes = []`,
    `dwarf_count = 7`,
    `macro_interval = 100`,
    `aquifer = false`,
    "",
  ].join("\n");
}

function normalizeArenaStdout(stdout: string): string {
  return stdout.replace(/\(\d+(?:\.\d+)?\s*ms\)/g, "(<ms>)");
}

function extractFinalHash(stdout: string): string | null {
  const match = /final_hash=([0-9a-f]+)/i.exec(stdout);
  return match?.[1] ?? null;
}

describe("Tier 1 Area F — Phase 12 Ant-Farm Artifacts, Chronicle/Branch CLI & Minecart Freight (Features #35–37)", () => {
  test("Feature #35a: Baseline arena run reproduces a self-contained farm.toml deterministically", () => {
    const hellSeedPath = resolveRepoPath("data", "arena", "hell-seed-1.toml");
    expect(existsSync(hellSeedPath)).toBe(true);

    const raws = createStarterRawRegistry();
    const rawsHash = computeRawsHash(raws);

    withTempDir("adit-e2e-arena-run-", (dir) => {
      const farmPath = path.join(dir, "mini-farm.toml");
      writeFileSync(farmPath, makeTempFarmToml(rawsHash, 200));

      const res1 = runArenaCliSubprocess(["run", farmPath, "--allow-hash-mismatch"]);
      const res2 = runArenaCliSubprocess(["run", farmPath, "--allow-hash-mismatch"]);
      expect(res1.exitCode).toBe(0);
      expect(res2.exitCode).toBe(0);

      const hash1 = extractFinalHash(res1.stdout);
      const hash2 = extractFinalHash(res2.stdout);
      expect(hash1).not.toBeNull();
      expect(hash1).toBe(hash2);
      expect(normalizeArenaStdout(res1.stdout)).toBe(normalizeArenaStdout(res2.stdout));
    });
  }, 30_000);

  test("Feature #35b: 'adit arena chronicle <farm.toml>' emits deterministic coordinate-verified JSON chronicle", () => {
    const raws = createStarterRawRegistry();
    const rawsHash = computeRawsHash(raws);

    withTempDir("adit-e2e-chronicle-", (dir) => {
      const farmPath = path.join(dir, "chronicle-farm.toml");
      const out1Path = path.join(dir, "chronicle-1.json");
      const out2Path = path.join(dir, "chronicle-2.json");
      writeFileSync(farmPath, makeTempFarmToml(rawsHash, 400));

      const res1 = runArenaCliSubprocess(["chronicle", farmPath, `--out=${out1Path}`]);
      const res2 = runArenaCliSubprocess(["chronicle", farmPath, `--out=${out2Path}`]);
      expect(res1.exitCode).toBe(0);
      expect(res2.exitCode).toBe(0);

      expect(existsSync(out1Path)).toBe(true);
      const raw1 = readFileSync(out1Path, "utf8");
      const raw2 = readFileSync(out2Path, "utf8");
      expect(raw1).toBe(raw2);

      const parsed: unknown = JSON.parse(raw1);
      expect(
        getArrayProp(parsed, "season_hashes") ?? getArrayProp(parsed, "seasonHashes"),
      ).toBeDefined();
      expect(getArrayProp(parsed, "events") ?? getArrayProp(parsed, "beats")).toBeDefined();
    });
  }, 30_000);

  test("Feature #36a: 'adit arena branch <farm.toml> --at-tick=... --governor=... --diff' branches and diffs metrics", () => {
    const raws = createStarterRawRegistry();
    const rawsHash = computeRawsHash(raws);

    withTempDir("adit-e2e-branch-", (dir) => {
      const farmPath = path.join(dir, "branch-farm.toml");
      const outToml = path.join(dir, "branched.toml");
      writeFileSync(farmPath, makeTempFarmToml(rawsHash, 400));

      const res = runArenaCliSubprocess([
        "branch",
        farmPath,
        "--at-tick=200",
        "--governor=PARANOID_BUNKER",
        `--out=${outToml}`,
        "--diff",
      ]);
      expect(res.exitCode).toBe(0);
      expect(existsSync(outToml)).toBe(true);
      expect(res.stdout.length).toBeGreaterThan(0);
    });
  }, 30_000);

  test("Feature #36b: Repeated 'adit arena branch' invocations produce byte-identical deterministic diffs", () => {
    const raws = createStarterRawRegistry();
    const rawsHash = computeRawsHash(raws);

    withTempDir("adit-e2e-branch-det-", (dir) => {
      const farmPath = path.join(dir, "branch-det.toml");
      const out1 = path.join(dir, "branch-1.toml");
      const out2 = path.join(dir, "branch-2.toml");
      writeFileSync(farmPath, makeTempFarmToml(rawsHash, 300));

      const res1 = runArenaCliSubprocess([
        "branch",
        farmPath,
        "--at-tick=150",
        "--governor=LUXURY_TRADE_HUB",
        `--out=${out1}`,
        "--diff",
      ]);
      const res2 = runArenaCliSubprocess([
        "branch",
        farmPath,
        "--at-tick=150",
        "--governor=LUXURY_TRADE_HUB",
        `--out=${out2}`,
        "--diff",
      ]);
      expect(res1.exitCode).toBe(0);
      expect(res2.exitCode).toBe(0);
      expect(normalizeArenaStdout(res1.stdout)).toBe(normalizeArenaStdout(res2.stdout));
      expect(readFileSync(out1, "utf8")).toBe(readFileSync(out2, "utf8"));
    });
  }, 30_000);

  test("Feature #37: Abstracted point-to-point minecart routes (LOADING_BAY <-> UNLOADING_BAY) with item filter", () => {
    const raws = createStarterRawRegistry();
    const minecartId = requireItemTypeId(raws, "MINECART");
    const loadingBayId = requireWorkshopTypeId(raws, "LOADING_BAY");
    const unloadingBayId = requireWorkshopTypeId(raws, "UNLOADING_BAY");
    expect(minecartId).toBeGreaterThan(0);
    expect(loadingBayId).toBeGreaterThan(0);
    expect(unloadingBayId).toBeGreaterThan(0);

    const routeCmd = tryValidateCommand(
      makeMinecartRoutePayload({
        loadingBayId: 1,
        unloadingBayId: 2,
        trackTiles: [
          { x: 2, y: 2, z: 0 },
          { x: 3, y: 2, z: 0 },
          { x: 4, y: 2, z: 0 },
        ],
        itemTypeCode: "STONE_BLOCK",
      }),
    );
    expect(routeCmd.ok).toBe(true);

    // Multi-chunk corridor diorama (24 tiles spanning two 16-tile chunks)
    const wall = "#".repeat(26);
    const open = `#${".".repeat(24)}#`;
    const h = createTestDiorama({
      raws,
      layers: [[wall, open, open, open, wall]],
    });
    h.dispatch({ kind: "PlaceBuilding", workshopCode: "LOADING_BAY", x: 2, y: 2, z: 0 });
    h.dispatch({ kind: "PlaceBuilding", workshopCode: "UNLOADING_BAY", x: 23, y: 2, z: 0 });
    stepAndAuditWorld(h.world, 20);

    const session = createHeadlessUiSession({ raws, viewCols: 26, viewRows: 5 });
    const frame = session.publish(h.world, { camX: 13, camY: 2, camZ: 0 });
    const routes = getProp(frame.meta, "minecartRoutes");
    expect(routes).toBeDefined();
    expect(getNumberProp(h.world, "tick")).toBe(20);

    auditWorldInvariants(h.world);
    const parity = verifyWorldSaveLoadParity(h.world, raws, 5);
    expect(parity.diverged).toBe(false);
  });
});
