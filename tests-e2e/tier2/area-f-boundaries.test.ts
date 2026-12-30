import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { createReadonlyWorldView, isSimCommand } from "@adit/protocol";
import { computeRawsHash, createStarterRawRegistry } from "@adit/raws";
import { auditWorldInvariants } from "@adit/sim-core";
import { runArenaCliSubprocess, withTempDir } from "../harness/cli-driver";
import { makeMinecartRoutePayload, tryValidateCommand } from "../harness/contract-probe";
import { createTestDiorama, stepAndAuditWorld } from "../harness/sim-driver";

function makeTempFarmToml(rawsHash: string, stopTick = 200): string {
  return [
    `engine_commit = "test-e2e-t2"`,
    `raws_hash = "${rawsHash}"`,
    `world_seed = "12201"`,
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

describe("Tier 2 Area F — Boundary & Corner Cases (Phase 12 Ant-Farm Artifacts & Minecart Freight)", () => {
  test("Boundary F1: 'adit arena chronicle' rejects missing file, corrupted farm.toml, and mismatched raws_hash with non-zero exit", () => {
    withTempDir("adit-e2e-chron-err-", (dir) => {
      // 1. Missing file
      const missingRes = runArenaCliSubprocess([
        "chronicle",
        path.join(dir, "does-not-exist.toml"),
      ]);
      expect(missingRes.exitCode).not.toBe(0);
      expect(missingRes.stderr).not.toContain("Unknown arena subcommand");
      expect(missingRes.stderr + missingRes.stdout).toMatch(
        /not found|enoent|no such file|missing|cannot read/i,
      );

      // 2. Corrupted TOML
      const corruptPath = path.join(dir, "corrupt.toml");
      writeFileSync(corruptPath, "[[[ not valid toml ===\nworld_seed = ???\n");
      const corruptRes = runArenaCliSubprocess(["chronicle", corruptPath]);
      expect(corruptRes.exitCode).not.toBe(0);
      expect(corruptRes.stderr).not.toContain("Unknown arena subcommand");
      expect(corruptRes.stderr + corruptRes.stdout).toMatch(/parse|toml|invalid|syntax/i);

      // 3. Mismatched raws_hash
      const mismatchPath = path.join(dir, "mismatch.toml");
      writeFileSync(mismatchPath, makeTempFarmToml("00000000deadbeef", 100));
      const mismatchRes = runArenaCliSubprocess(["chronicle", mismatchPath]);
      expect(mismatchRes.exitCode).not.toBe(0);
      expect(mismatchRes.stderr).not.toContain("Unknown arena subcommand");
      expect(mismatchRes.stderr + mismatchRes.stdout).toMatch(/raws_hash|hash|mismatch/i);
    });
  }, 30_000);

  test("Boundary F2: 'adit arena branch' rejects invalid --at-tick (negative, 0, > stop_tick) and unknown --governor", () => {
    const raws = createStarterRawRegistry();
    const rawsHash = computeRawsHash(raws);

    withTempDir("adit-e2e-branch-err-", (dir) => {
      const farmPath = path.join(dir, "valid-farm.toml");
      writeFileSync(farmPath, makeTempFarmToml(rawsHash, 200));

      for (const badTick of ["-5", "0", "9999"]) {
        const res = runArenaCliSubprocess([
          "branch",
          farmPath,
          `--at-tick=${badTick}`,
          "--governor=PARANOID_BUNKER",
        ]);
        expect(res.exitCode).not.toBe(0);
        expect(res.stderr).not.toContain("Unknown arena subcommand");
        expect(res.stderr + res.stdout).toMatch(/at-tick|tick|range|invalid/i);
      }

      const badGov = runArenaCliSubprocess([
        "branch",
        farmPath,
        "--at-tick=100",
        "--governor=NONEXISTENT_GOVERNOR_XYZ",
      ]);
      expect(badGov.exitCode).not.toBe(0);
      expect(badGov.stderr).not.toContain("Unknown arena subcommand");
      expect(badGov.stderr + badGov.stdout).toMatch(/governor|unknown|invalid/i);
    });
  }, 30_000);

  test("Boundary F3: Minecart route with broken/non-contiguous track polyline is rejected or never teleports items", () => {
    // Non-contiguous polyline: gap between (2,1,0) and (5,1,0)
    const brokenRoute = tryValidateCommand(
      makeMinecartRoutePayload({
        loadingBayId: 1,
        unloadingBayId: 2,
        trackTiles: [
          { x: 1, y: 1, z: 0 },
          { x: 2, y: 1, z: 0 },
          { x: 5, y: 1, z: 0 },
          { x: 6, y: 1, z: 0 },
        ],
        itemTypeCode: "BOULDER",
      }),
    );
    // Also test a valid contiguous route command so this test cannot vacuously pass on unimplemented commands!
    const validRoute = tryValidateCommand(
      makeMinecartRoutePayload({
        loadingBayId: 1,
        unloadingBayId: 2,
        trackTiles: [
          { x: 1, y: 1, z: 0 },
          { x: 2, y: 1, z: 0 },
          { x: 3, y: 1, z: 0 },
          { x: 4, y: 1, z: 0 },
        ],
        itemTypeCode: "BOULDER",
      }),
    );
    expect(validRoute.ok).toBe(true);
    expect(brokenRoute.ok).toBe(false);
  });

  test("Boundary F4: Minecart item filter prevents non-matching items from being loaded onto the cart", () => {
    const raws = createStarterRawRegistry();

    const h = createTestDiorama({
      raws,
      layers: [["##########", "#........#", "#........#", "##########"]],
    });
    h.dispatch({ kind: "SpawnDebugEntity", entityKind: "DWARF", x: 1, y: 2, z: 0 });
    // Spawn a LOG (not BOULDER) at the loading bay
    h.dispatch({ kind: "SpawnDebugEntity", entityKind: "LOG", x: 1, y: 1, z: 0, count: 2 });

    const routeCmd = tryValidateCommand(
      makeMinecartRoutePayload({
        loadingBayId: 1,
        unloadingBayId: 2,
        trackTiles: [
          { x: 1, y: 1, z: 0 },
          { x: 2, y: 1, z: 0 },
          { x: 3, y: 1, z: 0 },
          { x: 4, y: 1, z: 0 },
          { x: 5, y: 1, z: 0 },
          { x: 6, y: 1, z: 0 },
          { x: 7, y: 1, z: 0 },
        ],
        itemTypeCode: "BOULDER",
      }),
    );
    expect(routeCmd.ok).toBe(true);
    if (routeCmd.ok && isSimCommand(routeCmd.command)) {
      stepAndAuditWorld(h.world, 40, [routeCmd.command]);
    }

    // The non-matching WOOD_LOG must NOT be transported to the unloading bay (x=7)
    const view = createReadonlyWorldView(h.world);
    expect(view.getTileItems(7, 1, 0).length).toBe(0);
    auditWorldInvariants(h.world);
  });

  test("Boundary F5: 'adit arena chronicle' strict determinism produces byte-identical JSON across repeated runs", () => {
    const raws = createStarterRawRegistry();
    const rawsHash = computeRawsHash(raws);

    withTempDir("adit-e2e-chron-det-", (dir) => {
      const farmPath = path.join(dir, "det-farm.toml");
      const outA = path.join(dir, "chron-a.json");
      const outB = path.join(dir, "chron-b.json");
      writeFileSync(farmPath, makeTempFarmToml(rawsHash, 200));

      const resA = runArenaCliSubprocess(["chronicle", farmPath, `--out=${outA}`]);
      const resB = runArenaCliSubprocess(["chronicle", farmPath, `--out=${outB}`]);
      expect(resA.exitCode).toBe(0);
      expect(resB.exitCode).toBe(0);
      expect(existsSync(outA)).toBe(true);
      expect(existsSync(outB)).toBe(true);
      expect(readFileSync(outA, "utf8")).toBe(readFileSync(outB, "utf8"));
    });
  }, 30_000);
});
