import { describe, expect, test } from "bun:test";
import { rmSync, writeFileSync } from "node:fs";
import {
  createAutolaborPlugin,
  parseQuickfortCsv,
  prospectWorld,
  runPluginTickHooks,
} from "@adit/plugins-std";
import { createReadonlyWorldView, sendIpcRequest, startIpcServer } from "@adit/protocol";
import {
  asUnitId,
  createStarterRawRegistry,
  LABOR_BIT_BREWING,
  LABOR_BIT_HAULING,
  LABOR_BIT_MINING,
} from "@adit/raws";
import {
  auditWorldInvariants,
  generateEmbarkWorld,
  getU32,
  loadDiorama,
  stepWorld,
} from "@adit/sim-core";
import { runAditCtl } from "../scripts/adit-ctl";

describe("@adit/plugins-std and local Unix socket IPC", () => {
  test("quickfort parses #dig, #build, #place, and multi-z #> blueprints into Commands and ghosts", () => {
    const raws = createStarterRawRegistry();
    const h = loadDiorama({
      raws,
      floorMaterialCode: "LOAM",
      layers: [
        ["##########", "#........#", "#........#", "#........#", "#........#", "##########"],
        ["##########", "#..####..#", "#........#", "#........#", "#........#", "##########"],
      ],
    });

    const csv = ["#dig", "d,d", "#>", "h", "#build", "b,t", "#place", "p:STONE"].join("\n");

    const parsed = parseQuickfortCsv(csv, 3, 1, 1);
    expect(parsed.ghosts.length).toBe(6);
    expect(parsed.commands.length).toBe(6);
    expect(parsed.ghosts[2]?.z).toBe(0);

    for (const cmd of parsed.commands) {
      if (cmd.kind !== "AdvanceCivDay") {
        h.dispatch(cmd);
      }
    }
    h.runTicks(1);
    expect(h.world.designatedTiles.size).toBeGreaterThanOrEqual(2);
    expect(h.world.stockpiles.tilesByStockpile.size).toBe(1);
    expect(h.world.buildings.nextId - 1).toBe(2);
  });

  test("autolabor balances active job demand while respecting onlyAssignedLabors specialist lock", () => {
    const raws = createStarterRawRegistry();
    const h = loadDiorama({
      raws,
      layers: [["########", "#..##..#", "#..##..#", "#......#", "########"]],
    });

    // Dwarf 1 is specialist-locked to BREWING only.
    h.dispatch({
      kind: "SpawnDebugEntity",
      entityKind: "DWARF",
      x: 1,
      y: 3,
      z: 0,
      laborMask: LABOR_BIT_BREWING,
      onlyAssignedLabors: true,
    });
    // Dwarf 2 is unlocked and currently only has HAULING.
    h.dispatch({
      kind: "SpawnDebugEntity",
      entityKind: "DWARF",
      x: 2,
      y: 3,
      z: 0,
      laborMask: LABOR_BIT_HAULING,
      onlyAssignedLabors: false,
    });
    h.dispatch({
      kind: "DesignateBox",
      x0: 3,
      y0: 1,
      z0: 0,
      x1: 4,
      y1: 2,
      z1: 0,
      designation: 1,
    });
    h.runTicks(1);

    const plugin = createAutolaborPlugin({ tickInterval: 1, minHaulers: 1 });
    const view = createReadonlyWorldView(h.world);
    const cmds = runPluginTickHooks([plugin], view, []);
    expect(cmds.length).toBe(1);

    for (const cmd of cmds) {
      if (cmd.kind !== "AdvanceCivDay") {
        stepWorld(h.world, [cmd]);
      }
    }
    auditWorldInvariants(h.world);

    // Locked dwarf stays BREWING-only.
    expect(getU32(h.world.units.columns.laborMask, asUnitId(1))).toBe(LABOR_BIT_BREWING);
    // Unlocked dwarf gets MINING enabled to meet mining queue demand.
    expect((getU32(h.world.units.columns.laborMask, asUnitId(2)) & LABOR_BIT_MINING) !== 0).toBe(
      true,
    );
  });

  test("prospectWorld summarizes strata, material classes, and ore counts via ReadonlyWorldView", () => {
    const raws = createStarterRawRegistry();
    const world = generateEmbarkWorld({
      width: 24,
      height: 24,
      depth: 24,
      seed: 12345,
      raws,
      aquifer: false,
    });
    const report = prospectWorld(createReadonlyWorldView(world), raws);
    expect(report.totalSolidTiles).toBeGreaterThan(100);
    expect(report.strataByZ.length).toBe(24);
    expect(report.byMaterialClass["SOIL"] ?? 0).toBeGreaterThan(0);
    expect(report.byMaterialClass["IRON_ORE"] ?? 0).toBeGreaterThan(0);
  });

  test("Unix socket JSON-RPC server and adit-ctl CLI round-trip ping, query, dispatch, quickfort, and save", async () => {
    const raws = createStarterRawRegistry();
    const world = generateEmbarkWorld({
      width: 20,
      height: 20,
      depth: 20,
      seed: 77,
      raws,
    });
    const socketPath = `/tmp/adit-ipc-test-${process.pid}-${Date.now()}.sock`;
    const csvPath = `/tmp/adit-qf-test-${process.pid}-${Date.now()}.csv`;
    let savedPath = "";
    writeFileSync(csvPath, "#dig\nd,d\n", "utf8");

    const server = startIpcServer({
      socketPath,
      handlers: {
        onDispatch(cmds) {
          const simCmds = cmds.filter((c) => c.kind !== "AdvanceCivDay");
          stepWorld(world, simCmds);
          return { applied: simCmds.length, tick: world.tick };
        },
        onQuery(kind) {
          const view = createReadonlyWorldView(world);
          if (kind === "status") {
            return {
              tick: view.tick,
              designated: view.getDesignatedCount(),
              units: view.listUnits().length,
            };
          }
          if (kind === "prospect") {
            return prospectWorld(view, raws);
          }
          if (kind === "stocks") {
            return view.getItemStockCounts();
          }
          throw new Error(`Unknown query kind: ${kind}`);
        },
        onSave(filePath) {
          savedPath = filePath;
          return { saved: true, path: filePath };
        },
      },
    });

    try {
      const pong = (await sendIpcRequest(socketPath, "ping")) as { ok: boolean };
      expect(pong.ok).toBe(true);

      const status = (await runAditCtl(["--socket", socketPath, "status"])) as {
        tick: number;
        units: number;
      };
      expect(status.units).toBe(7);

      const stocks = (await runAditCtl(["--socket", socketPath, "stocks"])) as Record<
        string,
        number
      >;
      expect(stocks["DRINK"]).toBe(20);

      const desigRes = (await runAditCtl([
        "--socket",
        socketPath,
        "designate",
        "2",
        "2",
        "5",
        "3",
        "3",
        "5",
        "1",
      ])) as { applied: number };
      expect(desigRes.applied).toBe(1);

      const qfRes = (await runAditCtl([
        "--socket",
        socketPath,
        "quickfort",
        csvPath,
        "4",
        "4",
        "5",
      ])) as { applied: number };
      expect(qfRes.applied).toBe(2);

      const prospect = (await runAditCtl(["--socket", socketPath, "prospect"])) as {
        totalSolidTiles: number;
      };
      expect(prospect.totalSolidTiles).toBeGreaterThan(0);

      const saveRes = (await runAditCtl(["--socket", socketPath, "save", "/tmp/out.adit"])) as {
        saved: boolean;
      };
      expect(saveRes.saved).toBe(true);
      expect(savedPath).toBe("/tmp/out.adit");
    } finally {
      server.stop();
      try {
        rmSync(csvPath, { force: true });
      } catch {
        // Ignore cleanup failure.
      }
    }
  });
});
