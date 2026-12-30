import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { isSimCommand } from "@adit/protocol";
import { computeRawsHash, createStarterRawRegistry } from "@adit/raws";
import { auditWorldInvariants } from "@adit/sim-core";
import { runArenaCliSubprocess, withTempDir } from "../harness/cli-driver";
import {
  getArrayProp,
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

describe("Tier 4 Scenario 5 — Reproducible Ant-Farm Chronicle, Checkpoint Branching & Minecart Freight", () => {
  test("Full Phase 12 workflow: deterministic farm.toml chronicle + checkpoint branch diff + multi-chunk point-to-point minecart route", () => {
    const raws = createStarterRawRegistry();
    const rawsHash = computeRawsHash(raws);

    // 1. Run adit arena chronicle and adit arena branch on a self-contained farm.toml
    withTempDir("adit-e2e-scen5-", (dir) => {
      const farmPath = path.join(dir, "scen5.toml");
      const chron1 = path.join(dir, "chronicle-1.json");
      const chron2 = path.join(dir, "chronicle-2.json");
      const branchOut = path.join(dir, "branch-bunker.toml");

      writeFileSync(
        farmPath,
        [
          `engine_commit = "test-e2e-scen5"`,
          `raws_hash = "${rawsHash}"`,
          `world_seed = "45005"`,
          `embark_size = [32, 32, 32]`,
          `governor = "STRIP_MINING_BOOMTOWN"`,
          `stop_tick = 300`,
          `season_hashes = []`,
          `dwarf_count = 7`,
          `macro_interval = 100`,
          `aquifer = false`,
          "",
        ].join("\n"),
      );

      const resC1 = runArenaCliSubprocess(["chronicle", farmPath, `--out=${chron1}`]);
      const resC2 = runArenaCliSubprocess(["chronicle", farmPath, `--out=${chron2}`]);
      expect(resC1.exitCode).toBe(0);
      expect(resC2.exitCode).toBe(0);
      expect(existsSync(chron1)).toBe(true);

      const rawC1 = readFileSync(chron1, "utf8");
      const rawC2 = readFileSync(chron2, "utf8");
      expect(rawC1).toBe(rawC2);

      const parsed: unknown = JSON.parse(rawC1);
      expect(
        getArrayProp(parsed, "season_hashes") ?? getArrayProp(parsed, "seasonHashes"),
      ).toBeDefined();
      expect(getArrayProp(parsed, "events") ?? getArrayProp(parsed, "beats")).toBeDefined();

      const resB = runArenaCliSubprocess([
        "branch",
        farmPath,
        "--at-tick=150",
        "--governor=PARANOID_BUNKER",
        `--out=${branchOut}`,
        "--diff",
      ]);
      expect(resB.exitCode).toBe(0);
      expect(existsSync(branchOut)).toBe(true);
      expect(resB.stdout.length).toBeGreaterThan(0);
    });

    // 2. Operate a multi-chunk (22-tile) point-to-point minecart route with single item filter
    const wall = "#".repeat(24);
    const open = `#${".".repeat(22)}#`;
    const h = createTestDiorama({
      raws,
      layers: [[wall, open, open, open, wall]],
    });
    h.dispatch({ kind: "SpawnDebugEntity", entityKind: "DWARF", x: 1, y: 2, z: 0 });
    h.dispatch({ kind: "SpawnDebugEntity", entityKind: "BOULDER", x: 1, y: 1, z: 0, count: 4 });

    const trackTiles: Array<{ readonly x: number; readonly y: number; readonly z: number }> = [];
    for (let x = 1; x <= 21; x++) {
      trackTiles.push({ x, y: 1, z: 0 });
    }
    const routeCmd = tryValidateCommand(
      makeMinecartRoutePayload({
        loadingBayId: 1,
        unloadingBayId: 2,
        trackTiles,
        itemTypeCode: "BOULDER",
      }),
    );
    expect(routeCmd.ok).toBe(true);
    if (routeCmd.ok && isSimCommand(routeCmd.command)) {
      stepAndAuditWorld(h.world, 80, [routeCmd.command]);
    }

    const session = createHeadlessUiSession({ raws, viewCols: 24, viewRows: 5 });
    const frame = session.publish(h.world, { camX: 12, camY: 2, camZ: 0 });
    expect(getProp(frame.meta, "minecartRoutes")).toBeDefined();
    session.renderFrame(frame);

    const parity = verifyWorldSaveLoadParity(h.world, raws, 15);
    expect(parity.diverged).toBe(false);
    auditWorldInvariants(h.world);
  }, 45_000);
});
