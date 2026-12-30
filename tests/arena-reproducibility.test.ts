import { describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import {
  createGovernorByArchetype,
  createLuxuryTradeHubGovernor,
  createParanoidBunkerGovernor,
  createStripMiningBoomtownGovernor,
} from "@adit/plugins-std";
import {
  createGovernorRunner,
  createReadonlyWorldView,
  type GovernorArchetype,
  type GovernorPlugin,
  isSimCommand,
  type TickEvent,
  validateCommand,
} from "@adit/protocol";
import { computeRawsHash, createStarterRawRegistry } from "@adit/raws";
import {
  auditWorldInvariants,
  generateEmbarkWorld,
  stepWorld,
  TICKS_PER_YEAR,
} from "@adit/sim-core";
import {
  compareArenas,
  type FarmManifest,
  getCurrentEngineCommit,
  parseFarmManifest,
  runArena,
  serializeFarmManifest,
} from "../scripts/arena";

const DEBUG_COMMAND_KINDS = new Set([
  "SpawnDebugEntity",
  "SpawnLiquid",
  "SpawnRaid",
  "ConfigureFluidEndpoint",
]);

const TICKS_PER_SEASON = TICKS_PER_YEAR / 4; // 25200
const REPO_ROOT = path.resolve(import.meta.dir, "..");

function assertNoDebugCommands(
  commands: readonly { readonly kind: string }[],
  label: string,
): void {
  for (const cmd of commands) {
    expect(
      DEBUG_COMMAND_KINDS.has(cmd.kind),
      `${label} emitted forbidden debug command "${cmd.kind}"`,
    ).toBe(false);
    validateCommand(cmd);
  }
}

function makeTempDir(prefix: string): string {
  return mkdtempSync(path.join(REPO_ROOT, prefix));
}

describe("farm.toml manifest parsing, serialization, and validation", () => {
  test("round-trips a valid manifest including large lossless world_seed and season_hashes", () => {
    const raws = createStarterRawRegistry();
    const manifest: FarmManifest = {
      engine_commit: "5e89425",
      raws_hash: computeRawsHash(raws),
      world_seed: "18446744073709551615",
      embark_size: [64, 64, 96],
      governor: "PARANOID_BUNKER",
      stop_tick: TICKS_PER_YEAR,
      season_hashes: [
        "0123456789abcdef",
        "fedcba9876543210",
        "0000000000000001",
        "ffffffffffffffff",
      ],
      dwarf_count: 7,
      macro_interval: 250,
      aquifer: true,
    };

    const toml = serializeFarmManifest(manifest);
    const parsed = parseFarmManifest(toml);
    expect(parsed).toEqual(manifest);
  });

  test("accepts integer and hex world_seed values losslessly", () => {
    const raws = createStarterRawRegistry();
    const rawsHash = computeRawsHash(raws);

    const fromInt = parseFarmManifest(
      [
        'engine_commit = "5e89425"',
        `raws_hash = "${rawsHash}"`,
        "world_seed = 42",
        "embark_size = [64, 64, 64]",
        'governor = "STRIP_MINING_BOOMTOWN"',
        "stop_tick = 25200",
        "season_hashes = []",
      ].join("\n"),
    );
    expect(fromInt.world_seed).toBe("42");

    const fromHex = parseFarmManifest(
      [
        'engine_commit = "5e89425"',
        `raws_hash = "${rawsHash}"`,
        'world_seed = "0x0ad17202"',
        "embark_size = [64, 64, 96]",
        'governor = "LUXURY_TRADE_HUB"',
        "stop_tick = 25200",
        "season_hashes = []",
      ].join("\n"),
    );
    expect(fromHex.world_seed).toBe("0x0ad17202");
  });

  test("rejects invalid governor, bad embark_size, malformed hashes, bad stop_tick, and unknown keys", () => {
    const raws = createStarterRawRegistry();
    const rawsHash = computeRawsHash(raws);
    const base = (overrides: Record<string, string>): string => {
      const fields: Record<string, string> = {
        engine_commit: '"5e89425"',
        raws_hash: `"${rawsHash}"`,
        world_seed: '"42"',
        embark_size: "[64, 64, 64]",
        governor: '"PARANOID_BUNKER"',
        stop_tick: "100800",
        season_hashes: "[]",
        ...overrides,
      };
      return Object.entries(fields)
        .map(([k, v]) => `${k} = ${v}`)
        .join("\n");
    };

    expect(() => parseFarmManifest(base({ governor: '"NOT_A_GOVERNOR"' }))).toThrow();
    expect(() => parseFarmManifest(base({ embark_size: "[64, 64]" }))).toThrow();
    expect(() => parseFarmManifest(base({ embark_size: "[0, 64, 64]" }))).toThrow();
    expect(() => parseFarmManifest(base({ embark_size: "[8, 64, 64]" }))).toThrow();
    expect(() => parseFarmManifest(base({ embark_size: "[257, 64, 64]" }))).toThrow();
    expect(() => parseFarmManifest(base({ embark_size: "[64, 257, 64]" }))).toThrow();
    expect(() => parseFarmManifest(base({ embark_size: "[64, 64, 129]" }))).toThrow();
    expect(() => parseFarmManifest(base({ embark_size: "[999999, 999999, 999999]" }))).toThrow();
    expect(() => parseFarmManifest(base({ raws_hash: '"not-hex"' }))).toThrow();
    expect(() => parseFarmManifest(base({ raws_hash: '"1234"' }))).toThrow();
    expect(() => parseFarmManifest(base({ season_hashes: '["BADHASH"]' }))).toThrow();
    expect(() => parseFarmManifest(base({ stop_tick: "0" }))).toThrow();
    expect(() => parseFarmManifest(base({ world_seed: '"not-a-seed"' }))).toThrow();
    expect(() => parseFarmManifest(base({ world_seed: '"-1"' }))).toThrow();
    expect(() => parseFarmManifest(base({ world_seed: "-1" }))).toThrow();
    expect(() => parseFarmManifest(base({ world_seed: '"+42"' }))).toThrow();
    expect(() => parseFarmManifest(base({ world_seed: '"18446744073709551616"' }))).toThrow();
    expect(() => parseFarmManifest(base({ world_seed: '"0x10000000000000000"' }))).toThrow();
    expect(() => parseFarmManifest(base({ unknown_key: '"oops"' }))).toThrow();
    expect(() => parseFarmManifest(`${base({})}\n[nested]\nfoo = "bar"\n`)).toThrow();
  });

  test("runArena rejects raws_hash mismatch unless allowHashMismatch is true", () => {
    const manifest: FarmManifest = {
      engine_commit: getCurrentEngineCommit(),
      raws_hash: "0000000000000000",
      world_seed: "42",
      embark_size: [64, 64, 64],
      governor: "PARANOID_BUNKER",
      stop_tick: 250,
      season_hashes: [],
    };
    expect(() => runArena(manifest)).toThrow(/raws_hash/i);
    const allowed = runArena(manifest, { allowHashMismatch: true });
    expect(allowed.finalHash).toMatch(/^[0-9a-f]{16}$/);
  });
});

describe("scripted archetype governors emit valid non-debug commands", () => {
  const cases: readonly {
    readonly name: GovernorArchetype;
    readonly make: () => GovernorPlugin;
  }[] = [
    { name: "PARANOID_BUNKER", make: () => createParanoidBunkerGovernor() },
    { name: "STRIP_MINING_BOOMTOWN", make: () => createStripMiningBoomtownGovernor() },
    { name: "LUXURY_TRADE_HUB", make: () => createLuxuryTradeHubGovernor() },
  ];

  for (const c of cases) {
    test(`${c.name} implements GovernorPlugin and passes validateCommand via GovernorRunner`, () => {
      const raws = createStarterRawRegistry();
      const world = generateEmbarkWorld({
        width: 64,
        height: 64,
        depth: 64,
        seed: 777n,
        raws,
        aquifer: false,
      });
      const gov = c.make();
      expect(gov.archetype).toBe(c.name);
      expect(gov.macroInterval).toBeGreaterThanOrEqual(100);
      expect(gov.macroInterval).toBeLessThanOrEqual(500);

      const runner = createGovernorRunner(gov);
      let totalCommands = 0;
      let prevEvents: TickEvent[] = [];

      for (let t = 0; t <= gov.macroInterval * 4; t++) {
        const view = createReadonlyWorldView(world);
        const cmds = runner.tick(view, prevEvents);
        assertNoDebugCommands(cmds, c.name);
        totalCommands += cmds.length;
        prevEvents = stepWorld(world, cmds.filter(isSimCommand));
        if (t % 50 === 0 || t === gov.macroInterval * 4) {
          auditWorldInvariants(world);
        }
      }

      expect(totalCommands).toBeGreaterThan(0);
      expect(runner.getStats().macroTickCount).toBeGreaterThanOrEqual(4);
      runner.reset();
      expect(runner.getStats().macroTickCount).toBe(0);
    });
  }

  test("createGovernorByArchetype resolves Slice 8.1 archetypes and guards unimplemented ones", () => {
    expect(createGovernorByArchetype("PARANOID_BUNKER").archetype).toBe("PARANOID_BUNKER");
    expect(createGovernorByArchetype("STRIP_MINING_BOOMTOWN").archetype).toBe(
      "STRIP_MINING_BOOMTOWN",
    );
    expect(createGovernorByArchetype("LUXURY_TRADE_HUB").archetype).toBe("LUXURY_TRADE_HUB");
    expect(() => createGovernorByArchetype("EXTERNAL_POLICY")).toThrow();
    expect(createGovernorByArchetype("HELL_INVASION").archetype).toBe("HELL_INVASION");
  });
});

describe("Phase 8 Exit Gate 1 — reproducible 1-year governor arena", () => {
  test("PARANOID_BUNKER vs STRIP_MINING_BOOMTOWN vs LUXURY_TRADE_HUB run 1 full year (100800 ticks) deterministically with divergent trajectories", () => {
    const raws = createStarterRawRegistry();
    const baseManifest = {
      engine_commit: getCurrentEngineCommit(),
      raws_hash: computeRawsHash(raws),
      world_seed: "0x0ad17202",
      embark_size: [64, 64, 64] as const,
      stop_tick: TICKS_PER_YEAR,
      season_hashes: [] as readonly string[],
      aquifer: false,
    };

    const bunkerManifest: FarmManifest = {
      ...baseManifest,
      governor: "PARANOID_BUNKER",
    };
    const miningManifest: FarmManifest = {
      ...baseManifest,
      governor: "STRIP_MINING_BOOMTOWN",
    };
    const luxuryManifest: FarmManifest = {
      ...baseManifest,
      governor: "LUXURY_TRADE_HUB",
    };

    const comparison1 = compareArenas(bunkerManifest, miningManifest, { auditInterval: 2520 });
    const bunkerRun2 = runArena(bunkerManifest, { auditInterval: 2520 });
    const miningRun2 = runArena(miningManifest, { auditInterval: 2520 });
    const luxuryRun1 = runArena(luxuryManifest, { auditInterval: 2520 });
    const luxuryRun2 = runArena(luxuryManifest, { auditInterval: 2520 });

    // All 4 season hashes captured at 25200, 50400, 75600, 100800.
    expect(comparison1.runA.seasonTicks).toEqual([
      TICKS_PER_SEASON,
      TICKS_PER_SEASON * 2,
      TICKS_PER_SEASON * 3,
      TICKS_PER_YEAR,
    ]);
    expect(comparison1.runA.manifest.season_hashes.length).toBe(4);
    expect(comparison1.runB.manifest.season_hashes.length).toBe(4);
    expect(luxuryRun1.manifest.season_hashes.length).toBe(4);

    // 100% reproducible season_hashes & final hashes across repeated runs.
    expect(bunkerRun2.manifest.season_hashes).toEqual(comparison1.runA.manifest.season_hashes);
    expect(bunkerRun2.finalHash).toBe(comparison1.runA.finalHash);
    expect(miningRun2.manifest.season_hashes).toEqual(comparison1.runB.manifest.season_hashes);
    expect(miningRun2.finalHash).toBe(comparison1.runB.finalHash);
    expect(luxuryRun2.manifest.season_hashes).toEqual(luxuryRun1.manifest.season_hashes);
    expect(luxuryRun2.finalHash).toBe(luxuryRun1.finalHash);

    // Distinct final hashes across all 3 archetypes.
    expect(comparison1.runA.finalHash).not.toBe(comparison1.runB.finalHash);
    expect(comparison1.runA.finalHash).not.toBe(luxuryRun1.finalHash);
    expect(comparison1.runB.finalHash).not.toBe(luxuryRun1.finalHash);
    expect(comparison1.hashesDiverged).toBe(true);

    // Zero debug commands emitted.
    expect(comparison1.runA.debugCommandsBlocked).toBe(0);
    expect(comparison1.runB.debugCommandsBlocked).toBe(0);
    expect(luxuryRun1.debugCommandsBlocked).toBe(0);

    // Genuinely divergent fortress trajectories:
    const mBunker = comparison1.runA.metrics;
    const mMining = comparison1.runB.metrics;
    const mLuxury = luxuryRun1.metrics;

    // Bunker builds defenses (walls/doors/fortifications/traps/barracks/squad).
    expect(
      mBunker.constructedWallTiles +
        mBunker.fortificationCount +
        mBunker.trapCount +
        mBunker.doorCount,
    ).toBeGreaterThan(0);
    expect(mBunker.squadCount).toBeGreaterThan(0);
    expect(mBunker.zoneRoles).toContain(5); // BARRACKS

    // Strip-mining boomtown digs substantially more terrain than bunker or luxury hub.
    expect(mMining.minedTiles).toBeGreaterThan(mBunker.minedTiles);
    expect(mMining.minedTiles).toBeGreaterThan(mLuxury.minedTiles);

    // Luxury trade hub smooths floors, opens civic/trade zones, enables economy.
    expect(mLuxury.smoothedFloorTiles).toBeGreaterThan(0);
    expect(mLuxury.economyEnabled).toBe(true);
    expect(mLuxury.zoneRoles).toContain(7); // MARKET
    expect(mLuxury.zoneRoles).toContain(8); // TAVERN
    expect(mLuxury.zoneRoles).toContain(9); // TEMPLE
    expect(mLuxury.zoneRoles).toContain(10); // GUILDHALL
  }, 300_000);

  test("96-Z vertical stack embark compatibility smoke run", () => {
    const raws = createStarterRawRegistry();
    const manifest: FarmManifest = {
      engine_commit: getCurrentEngineCommit(),
      raws_hash: computeRawsHash(raws),
      world_seed: "12345",
      embark_size: [64, 64, 96],
      governor: "PARANOID_BUNKER",
      stop_tick: 1500,
      season_hashes: [],
      aquifer: true,
    };

    const run1 = runArena(manifest, { auditInterval: 100 });
    const run2 = runArena(manifest, { auditInterval: 100 });
    expect(run1.finalHash).toBe(run2.finalHash);
    expect(run1.metrics.population).toBeGreaterThan(0);
    expect(run1.commandsEmitted).toBeGreaterThan(0);
  });

  test("CLI smoke: `bun run scripts/adit.ts arena run` and `arena compare`", () => {
    const tempDir = makeTempDir(".adit-arena-test-");
    try {
      const raws = createStarterRawRegistry();
      const base: FarmManifest = {
        engine_commit: getCurrentEngineCommit(),
        raws_hash: computeRawsHash(raws),
        world_seed: "99",
        embark_size: [64, 64, 64],
        governor: "PARANOID_BUNKER",
        stop_tick: 600,
        season_hashes: [],
        aquifer: false,
      };
      const farmAPath = path.join(tempDir, "farmA.toml");
      const farmBPath = path.join(tempDir, "farmB.toml");
      const outPath = path.join(tempDir, "farmA-out.toml");

      writeFileSync(farmAPath, serializeFarmManifest(base), "utf8");
      writeFileSync(
        farmBPath,
        serializeFarmManifest({ ...base, governor: "STRIP_MINING_BOOMTOWN" }),
        "utf8",
      );

      const runProc = Bun.spawnSync(
        ["bun", "run", "scripts/adit.ts", "arena", "run", farmAPath, `--out=${outPath}`],
        { cwd: REPO_ROOT, stdout: "pipe", stderr: "pipe" },
      );
      expect(runProc.exitCode).toBe(0);
      const written = parseFarmManifest(readFileSync(outPath, "utf8"));
      expect(written.governor).toBe("PARANOID_BUNKER");
      expect(written.world_seed).toBe("99");

      const compareProc = Bun.spawnSync(
        ["bun", "run", "scripts/adit.ts", "arena", "compare", farmAPath, farmBPath],
        { cwd: REPO_ROOT, stdout: "pipe", stderr: "pipe" },
      );
      expect(compareProc.exitCode).toBe(0);
      const stdout = new TextDecoder().decode(compareProc.stdout);
      expect(stdout).toContain("PARANOID_BUNKER");
      expect(stdout).toContain("STRIP_MINING_BOOMTOWN");
      expect(stdout).toContain("diverged");

      // Invalid --audit-every values and unknown --* flags must exit non-zero.
      for (const badFlag of [
        "--audit-every=10abc",
        "--audit-every=10.5",
        "--audit-every=0",
        "--bogus",
      ]) {
        const badProc = Bun.spawnSync(
          ["bun", "run", "scripts/adit.ts", "arena", "run", farmAPath, badFlag],
          { cwd: REPO_ROOT, stdout: "pipe", stderr: "pipe" },
        );
        expect(badProc.exitCode, `Expected non-zero exit for ${badFlag}`).not.toBe(0);
      }
    } finally {
      rmSync(tempDir, { recursive: true, force: true });
    }
  }, 20_000);
});
