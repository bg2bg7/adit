import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { createGovernorByArchetype } from "@adit/plugins-std";
import {
  createGovernorRunner,
  createReadonlyWorldView,
  type GovernorArchetype,
  isSimCommand,
  type ReadonlyWorldView,
  type TickEvent,
} from "@adit/protocol";
import { computeRawsHash, createStarterRawRegistry, parseToml } from "@adit/raws";
import {
  auditWorldInvariants,
  generateEmbarkWorld,
  hashWorld,
  type SimCommand,
  stepWorld,
  TICKS_PER_YEAR,
} from "@adit/sim-core";

export const TICKS_PER_SEASON = TICKS_PER_YEAR / 4; // 25200

const VALID_GOVERNORS: ReadonlySet<string> = new Set<GovernorArchetype>([
  "PARANOID_BUNKER",
  "STRIP_MINING_BOOMTOWN",
  "LUXURY_TRADE_HUB",
  "HELL_INVASION",
  "EXTERNAL_POLICY",
]);

const ALLOWED_MANIFEST_KEYS: ReadonlySet<string> = new Set([
  "engine_commit",
  "raws_hash",
  "world_seed",
  "embark_size",
  "governor",
  "stop_tick",
  "season_hashes",
  "dwarf_count",
  "macro_interval",
  "aquifer",
]);

const DEBUG_COMMAND_KINDS: ReadonlySet<string> = new Set([
  "SpawnDebugEntity",
  "SpawnLiquid",
  "SpawnRaid",
  "ConfigureFluidEndpoint",
]);

const HEX16_REGEX = /^[0-9a-f]{16}$/;
const DECIMAL_SEED_REGEX = /^\d+$/;
const HEX_SEED_REGEX = /^0[xX][0-9a-fA-F]+$/;
const MAX_U64_SEED = 0xffffffffffffffffn;
const MAX_EMBARK_WIDTH = 256;
const MAX_EMBARK_HEIGHT = 256;
const MAX_EMBARK_DEPTH = 128;

export interface FarmManifest {
  readonly engine_commit: string;
  readonly raws_hash: string;
  readonly world_seed: string;
  readonly embark_size: readonly [number, number, number];
  readonly governor: GovernorArchetype;
  readonly stop_tick: number;
  readonly season_hashes: readonly string[];
  readonly dwarf_count?: number;
  readonly macro_interval?: number;
  readonly aquifer?: boolean;
}

export interface ArenaMetrics {
  readonly population: number;
  readonly minedTiles: number;
  readonly smoothedFloorTiles: number;
  readonly constructedWallTiles: number;
  readonly totalBuildings: number;
  readonly trapCount: number;
  readonly fortificationCount: number;
  readonly doorCount: number;
  readonly workshopCount: number;
  readonly zoneCount: number;
  readonly zoneRoles: readonly number[];
  readonly squadCount: number;
  readonly stationedSquadCount: number;
  readonly stockpileCount: number;
  readonly economyEnabled: boolean;
  readonly vaultCoinCount: number;
  readonly activeBreaches: number;
  readonly itemCounts: Readonly<Record<string, number>>;
}

export interface ArenaRunOptions {
  readonly allowHashMismatch?: boolean;
  readonly auditInterval?: number;
  readonly macroInterval?: number;
}

export interface ArenaRunResult {
  readonly manifest: FarmManifest;
  readonly finalHash: string;
  readonly seasonTicks: readonly number[];
  readonly commandsEmitted: number;
  readonly debugCommandsBlocked: number;
  readonly durationMs: number;
  readonly metrics: ArenaMetrics;
}

export interface ArenaCompareResult {
  readonly runA: ArenaRunResult;
  readonly runB: ArenaRunResult;
  readonly hashesDiverged: boolean;
  readonly summary: string;
}

function isGovernorArchetype(value: unknown): value is GovernorArchetype {
  return typeof value === "string" && VALID_GOVERNORS.has(value);
}

function isSafePositiveInt(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0;
}

export function parseSeedBigInt(seedText: string): bigint {
  const trimmed = seedText.trim();
  let seed: bigint;
  if (HEX_SEED_REGEX.test(trimmed)) {
    seed = BigInt(trimmed);
  } else if (DECIMAL_SEED_REGEX.test(trimmed)) {
    seed = BigInt(trimmed);
  } else {
    throw new Error(
      `Invalid world_seed "${seedText}": expected unsigned decimal integer or 0x-prefixed hex string`,
    );
  }
  if (seed < 0n || seed > MAX_U64_SEED) {
    throw new Error(`world_seed "${seedText}" out of u64 range (0..${MAX_U64_SEED.toString()})`);
  }
  return seed;
}

/**
 * Parses and strictly validates a flat `farm.toml` manifest using `@adit/raws` `parseToml`.
 * Preserves large `world_seed` integers losslessly as strings.
 */
export function parseFarmManifest(tomlText: string): FarmManifest {
  const doc = parseToml(tomlText);

  for (const key of Object.keys(doc)) {
    if (!ALLOWED_MANIFEST_KEYS.has(key)) {
      throw new Error(`Unknown farm.toml key: "${key}"`);
    }
    const val = doc[key];
    if (val !== undefined && !Array.isArray(val) && typeof val === "object" && val !== null) {
      throw new Error(`farm.toml must be flat; nested table "${key}" is not allowed`);
    }
  }

  const engineCommit = doc["engine_commit"];
  if (typeof engineCommit !== "string" || engineCommit.trim().length === 0) {
    throw new Error("farm.toml requires non-empty string field 'engine_commit'");
  }

  const rawsHash = doc["raws_hash"];
  if (typeof rawsHash !== "string" || !HEX16_REGEX.test(rawsHash)) {
    throw new Error("farm.toml field 'raws_hash' must be a 16-char lowercase hex string");
  }

  const rawSeed = doc["world_seed"];
  let worldSeed: string;
  if (typeof rawSeed === "string") {
    parseSeedBigInt(rawSeed);
    worldSeed = rawSeed.trim();
  } else if (typeof rawSeed === "number" && Number.isSafeInteger(rawSeed) && rawSeed >= 0) {
    worldSeed = String(rawSeed);
  } else {
    throw new Error(
      "farm.toml field 'world_seed' must be an unsigned decimal/hex string or non-negative safe integer",
    );
  }

  const embarkRaw = doc["embark_size"];
  if (!Array.isArray(embarkRaw) || embarkRaw.length !== 3) {
    throw new Error("farm.toml field 'embark_size' must be an array of 3 integers [w, h, d]");
  }
  const ew = embarkRaw[0];
  const eh = embarkRaw[1];
  const ed = embarkRaw[2];
  if (
    !isSafePositiveInt(ew) ||
    !isSafePositiveInt(eh) ||
    !isSafePositiveInt(ed) ||
    ew < 16 ||
    ew > MAX_EMBARK_WIDTH ||
    eh < 16 ||
    eh > MAX_EMBARK_HEIGHT ||
    ed < 16 ||
    ed > MAX_EMBARK_DEPTH
  ) {
    throw new Error(
      `farm.toml 'embark_size' entries must satisfy 16<=w<=${MAX_EMBARK_WIDTH}, 16<=h<=${MAX_EMBARK_HEIGHT}, 16<=d<=${MAX_EMBARK_DEPTH}`,
    );
  }

  const governor = doc["governor"];
  if (!isGovernorArchetype(governor)) {
    throw new Error(`Invalid farm.toml 'governor': ${String(governor)}`);
  }

  const stopTick = doc["stop_tick"];
  if (!isSafePositiveInt(stopTick)) {
    throw new Error("farm.toml field 'stop_tick' must be a positive integer");
  }

  const seasonHashesRaw = doc["season_hashes"];
  if (!Array.isArray(seasonHashesRaw)) {
    throw new Error("farm.toml field 'season_hashes' must be an array of 16-char hex strings");
  }
  const seasonHashes: string[] = [];
  for (let i = 0; i < seasonHashesRaw.length; i++) {
    const h = seasonHashesRaw[i];
    if (typeof h !== "string" || !HEX16_REGEX.test(h)) {
      throw new Error(
        `farm.toml 'season_hashes[${i}]' must be a 16-char lowercase hex string, got ${String(h)}`,
      );
    }
    seasonHashes.push(h);
  }

  const dwarfCount = doc["dwarf_count"];
  if (dwarfCount !== undefined && !isSafePositiveInt(dwarfCount)) {
    throw new Error("farm.toml optional field 'dwarf_count' must be a positive integer");
  }

  const macroInterval = doc["macro_interval"];
  if (macroInterval !== undefined && !isSafePositiveInt(macroInterval)) {
    throw new Error("farm.toml optional field 'macro_interval' must be a positive integer");
  }

  const aquifer = doc["aquifer"];
  if (aquifer !== undefined && typeof aquifer !== "boolean") {
    throw new Error("farm.toml optional field 'aquifer' must be a boolean");
  }

  return {
    engine_commit: engineCommit,
    raws_hash: rawsHash,
    world_seed: worldSeed,
    embark_size: [ew, eh, ed],
    governor,
    stop_tick: stopTick,
    season_hashes: seasonHashes,
    ...(dwarfCount !== undefined ? { dwarf_count: dwarfCount } : {}),
    ...(macroInterval !== undefined ? { macro_interval: macroInterval } : {}),
    ...(aquifer !== undefined ? { aquifer } : {}),
  };
}

function escapeTomlString(value: string): string {
  return value
    .replaceAll("\\", "\\\\")
    .replaceAll('"', '\\"')
    .replaceAll("\n", "\\n")
    .replaceAll("\t", "\\t")
    .replaceAll("\r", "\\r");
}

/**
 * Serializes a `FarmManifest` into flat TOML with single-line homogeneous arrays
 * compatible with `@adit/raws` `parseToml`.
 */
export function serializeFarmManifest(manifest: FarmManifest): string {
  const lines: string[] = [
    `engine_commit = "${escapeTomlString(manifest.engine_commit)}"`,
    `raws_hash = "${escapeTomlString(manifest.raws_hash)}"`,
    `world_seed = "${escapeTomlString(manifest.world_seed)}"`,
    `embark_size = [${manifest.embark_size[0]}, ${manifest.embark_size[1]}, ${manifest.embark_size[2]}]`,
    `governor = "${escapeTomlString(manifest.governor)}"`,
    `stop_tick = ${manifest.stop_tick}`,
    `season_hashes = [${manifest.season_hashes.map((h) => `"${escapeTomlString(h)}"`).join(", ")}]`,
  ];
  if (manifest.dwarf_count !== undefined) {
    lines.push(`dwarf_count = ${manifest.dwarf_count}`);
  }
  if (manifest.macro_interval !== undefined) {
    lines.push(`macro_interval = ${manifest.macro_interval}`);
  }
  if (manifest.aquifer !== undefined) {
    lines.push(`aquifer = ${manifest.aquifer ? "true" : "false"}`);
  }
  return `${lines.join("\n")}\n`;
}

export function getCurrentEngineCommit(): string {
  const repoRoot = path.resolve(import.meta.dir, "..");
  const proc = Bun.spawnSync(["git", "rev-parse", "--short", "HEAD"], {
    cwd: repoRoot,
    stdout: "pipe",
    stderr: "pipe",
  });
  if (proc.exitCode !== 0) return "unknown";
  const commit = new TextDecoder().decode(proc.stdout).trim();
  return commit.length > 0 ? commit : "unknown";
}

function collectArenaMetrics(
  view: ReadonlyWorldView,
  minedTiles: number,
  smoothedFloorTiles: number,
  constructedWallTiles: number,
): ArenaMetrics {
  const units = view.listUnits();
  let population = 0;
  for (const u of units) {
    if (u.faction === 0) population += 1;
  }

  const buildings = view.listBuildings();
  let trapCount = 0;
  let fortificationCount = 0;
  let doorCount = 0;
  let workshopCount = 0;
  for (const b of buildings) {
    if (b.workshopCode === "WEAPON_TRAP" || b.workshopCode === "CAGE_TRAP") trapCount += 1;
    else if (b.workshopCode === "FORTIFICATION") fortificationCount += 1;
    else if (b.workshopCode === "DOOR_BUILDING") doorCount += 1;
    else if (
      b.workshopCode !== "FARM_PLOT" &&
      b.workshopCode !== "BED_BUILDING" &&
      b.workshopCode !== "TABLE_BUILDING" &&
      b.workshopCode !== "CHAIR_BUILDING" &&
      b.workshopCode !== "STATUE_BUILDING"
    ) {
      workshopCount += 1;
    }
  }

  const zones = view.listZones();
  const roleSet = new Set<number>();
  for (const z of zones) roleSet.add(z.role);
  const zoneRoles = [...roleSet].sort((a, b) => a - b);

  const squads = view.listSquads();
  let stationedSquadCount = 0;
  for (const s of squads) {
    if (s.schedule === "STATION") stationedSquadCount += 1;
  }

  const econ = view.getEconomySummary();

  return {
    population,
    minedTiles,
    smoothedFloorTiles,
    constructedWallTiles,
    totalBuildings: buildings.length,
    trapCount,
    fortificationCount,
    doorCount,
    workshopCount,
    zoneCount: zones.length,
    zoneRoles,
    squadCount: squads.length,
    stationedSquadCount,
    stockpileCount: view.listStockpiles().length,
    economyEnabled: econ.enabled,
    vaultCoinCount: econ.vaultCoinCount,
    activeBreaches: view.listBreachObjectives().filter((b) => b.active).length,
    itemCounts: { ...view.getItemStockCounts() },
  };
}

export function runArena(manifest: FarmManifest, options?: ArenaRunOptions): ArenaRunResult {
  const raws = createStarterRawRegistry();
  const currentRawsHash = computeRawsHash(raws);
  if (manifest.raws_hash !== currentRawsHash && options?.allowHashMismatch !== true) {
    throw new Error(
      `raws_hash mismatch: manifest=${manifest.raws_hash}, current=${currentRawsHash} (pass --allow-hash-mismatch to override)`,
    );
  }

  const seed = parseSeedBigInt(manifest.world_seed);
  const [width, height, depth] = manifest.embark_size;
  const auditInterval = options?.auditInterval ?? 2520;
  const macroInterval = options?.macroInterval ?? manifest.macro_interval;

  const world = generateEmbarkWorld({
    width,
    height,
    depth,
    seed,
    raws,
    ...(manifest.dwarf_count !== undefined ? { dwarfCount: manifest.dwarf_count } : {}),
    ...(manifest.aquifer !== undefined ? { aquifer: manifest.aquifer } : {}),
  });

  const governor = createGovernorByArchetype(
    manifest.governor,
    macroInterval !== undefined ? { macroInterval } : undefined,
  );
  const runner = createGovernorRunner(governor);

  const seasonHashes: string[] = [];
  const seasonTicks: number[] = [];
  let commandsEmitted = 0;
  let debugCommandsBlocked = 0;
  let minedTiles = 0;
  let smoothedFloorTiles = 0;
  let constructedWallTiles = 0;
  let prevEvents: TickEvent[] = [];

  const startedAt = performance.now();

  for (let step = 0; step < manifest.stop_tick; step++) {
    const view = createReadonlyWorldView(world);
    const rawCmds = runner.tick(view, prevEvents);
    const simCmds: SimCommand[] = [];
    for (const cmd of rawCmds) {
      if (DEBUG_COMMAND_KINDS.has(cmd.kind)) {
        debugCommandsBlocked += 1;
        continue;
      }
      if (isSimCommand(cmd)) {
        simCmds.push(cmd);
        commandsEmitted += 1;
      }
    }

    const events = stepWorld(world, simCmds);
    prevEvents = events;

    for (const ev of events) {
      if (ev.kind === "TileMined") {
        minedTiles += 1;
      } else if (ev.kind === "TileSmoothed") {
        smoothedFloorTiles += 1;
      } else if (ev.kind === "TerrainConstructed" && ev.constructKind === "WALL") {
        constructedWallTiles += 1;
      }
    }

    const isSeasonBoundary = world.tick > 0 && world.tick % TICKS_PER_SEASON === 0;
    const isFinalTick = step === manifest.stop_tick - 1;
    const shouldAudit =
      world.tick === 1 ||
      isSeasonBoundary ||
      isFinalTick ||
      (auditInterval > 0 && world.tick % auditInterval === 0);

    if (shouldAudit) {
      auditWorldInvariants(world);
    }
    if (isSeasonBoundary) {
      seasonHashes.push(hashWorld(world));
      seasonTicks.push(world.tick);
    }
  }

  const finalHash = hashWorld(world);
  const durationMs = performance.now() - startedAt;
  const finalView = createReadonlyWorldView(world);
  const metrics = collectArenaMetrics(
    finalView,
    minedTiles,
    smoothedFloorTiles,
    constructedWallTiles,
  );

  const updatedManifest: FarmManifest = {
    ...manifest,
    season_hashes: seasonHashes,
  };

  return {
    manifest: updatedManifest,
    finalHash,
    seasonTicks,
    commandsEmitted,
    debugCommandsBlocked,
    durationMs,
    metrics,
  };
}

export function formatArenaRunSummary(result: ArenaRunResult): string {
  const m = result.metrics;
  return [
    `Arena Run: ${result.manifest.governor}`,
    `  seed=${result.manifest.world_seed} size=${result.manifest.embark_size.join("x")} stop_tick=${result.manifest.stop_tick}`,
    `  final_hash=${result.finalHash} seasons=${result.manifest.season_hashes.length} (${result.durationMs.toFixed(1)} ms)`,
    `  season_hashes=[${result.manifest.season_hashes.join(", ")}]`,
    `  pop=${m.population} mined=${m.minedTiles} smoothed=${m.smoothedFloorTiles} walls=${m.constructedWallTiles} buildings=${m.totalBuildings} traps=${m.trapCount} forts=${m.fortificationCount} doors=${m.doorCount} zones=${m.zoneCount} squads=${m.squadCount} econ=${m.economyEnabled ? "on" : "off"} cmds=${result.commandsEmitted}`,
  ].join("\n");
}

export function formatArenaCompareSummary(runA: ArenaRunResult, runB: ArenaRunResult): string {
  const hashesDiverged = runA.finalHash !== runB.finalHash;
  const a = runA.metrics;
  const b = runB.metrics;
  return [
    "Arena Compare:",
    `  A: ${runA.manifest.governor} final_hash=${runA.finalHash} (${runA.durationMs.toFixed(1)} ms)`,
    `     seasons=[${runA.manifest.season_hashes.join(", ")}]`,
    `     pop=${a.population} mined=${a.minedTiles} smoothed=${a.smoothedFloorTiles} walls=${a.constructedWallTiles} forts=${a.fortificationCount} traps=${a.trapCount} squads=${a.squadCount} econ=${a.economyEnabled ? "on" : "off"}`,
    `  B: ${runB.manifest.governor} final_hash=${runB.finalHash} (${runB.durationMs.toFixed(1)} ms)`,
    `     seasons=[${runB.manifest.season_hashes.join(", ")}]`,
    `     pop=${b.population} mined=${b.minedTiles} smoothed=${b.smoothedFloorTiles} walls=${b.constructedWallTiles} forts=${b.fortificationCount} traps=${b.trapCount} squads=${b.squadCount} econ=${b.economyEnabled ? "on" : "off"}`,
    `  status: ${hashesDiverged ? "diverged" : "identical"}`,
  ].join("\n");
}

export function compareArenas(
  farmA: FarmManifest,
  farmB: FarmManifest,
  options?: ArenaRunOptions,
): ArenaCompareResult {
  const runA = runArena(farmA, options);
  const runB = runArena(farmB, options);
  const hashesDiverged = runA.finalHash !== runB.finalHash;
  const summary = formatArenaCompareSummary(runA, runB);
  return {
    runA,
    runB,
    hashesDiverged,
    summary,
  };
}

const POSITIVE_INT_FLAG_REGEX = /^\d+$/;

function parseAuditEveryFlag(args: readonly string[]): number | undefined {
  for (const arg of args) {
    if (arg.startsWith("--audit-every=")) {
      const raw = arg.slice("--audit-every=".length);
      if (!POSITIVE_INT_FLAG_REGEX.test(raw)) {
        throw new Error(`Invalid --audit-every value: "${raw}"`);
      }
      const parsed = Number(raw);
      if (!Number.isSafeInteger(parsed) || parsed < 1) {
        throw new Error(`Invalid --audit-every value: "${raw}"`);
      }
      return parsed;
    }
  }
  return undefined;
}

function parseOutFlag(args: readonly string[]): string | undefined {
  for (const arg of args) {
    if (arg.startsWith("--out=")) {
      const raw = arg.slice("--out=".length).trim();
      if (raw.length === 0) throw new Error("--out requires a non-empty path");
      return raw;
    }
  }
  return undefined;
}

function validateArenaCliFlags(
  args: readonly string[],
  startIndex: number,
  allowWriteAndOut: boolean,
): void {
  for (let i = startIndex; i < args.length; i++) {
    const arg = args[i];
    if (arg === undefined) continue;
    if (!arg.startsWith("--")) {
      throw new Error(`Unexpected arena argument: "${arg}"`);
    }
    if (arg === "--allow-hash-mismatch" || arg.startsWith("--audit-every=")) {
      continue;
    }
    if (allowWriteAndOut && (arg === "--write" || arg.startsWith("--out="))) {
      continue;
    }
    throw new Error(`Unknown arena flag: "${arg}"`);
  }
}

export async function runArenaCli(args: readonly string[]): Promise<void> {
  const sub = args[0];

  if (sub === "run") {
    const manifestPath = args[1];
    if (manifestPath === undefined || manifestPath.startsWith("--")) {
      throw new Error(
        "Usage: adit arena run <farm.toml> [--write] [--out=<path>] [--allow-hash-mismatch] [--audit-every=<n>]",
      );
    }
    validateArenaCliFlags(args, 2, true);
    const allowHashMismatch = args.includes("--allow-hash-mismatch");
    const auditInterval = parseAuditEveryFlag(args);
    const options: ArenaRunOptions = {
      allowHashMismatch,
      ...(auditInterval !== undefined ? { auditInterval } : {}),
    };
    const manifest = parseFarmManifest(readFileSync(manifestPath, "utf8"));
    const result = runArena(manifest, options);
    console.log(formatArenaRunSummary(result));

    const outPath = parseOutFlag(args);
    const shouldWrite = args.includes("--write");
    if (outPath !== undefined) {
      writeFileSync(outPath, serializeFarmManifest(result.manifest), "utf8");
    } else if (shouldWrite) {
      writeFileSync(manifestPath, serializeFarmManifest(result.manifest), "utf8");
    }
    return;
  }

  if (sub === "compare") {
    const pathA = args[1];
    const pathB = args[2];
    if (
      pathA === undefined ||
      pathB === undefined ||
      pathA.startsWith("--") ||
      pathB.startsWith("--")
    ) {
      throw new Error(
        "Usage: adit arena compare <farmA.toml> <farmB.toml> [--allow-hash-mismatch] [--audit-every=<n>]",
      );
    }
    validateArenaCliFlags(args, 3, false);
    const allowHashMismatch = args.includes("--allow-hash-mismatch");
    const auditInterval = parseAuditEveryFlag(args);
    const options: ArenaRunOptions = {
      allowHashMismatch,
      ...(auditInterval !== undefined ? { auditInterval } : {}),
    };
    const farmA = parseFarmManifest(readFileSync(pathA, "utf8"));
    const farmB = parseFarmManifest(readFileSync(pathB, "utf8"));
    const result = compareArenas(farmA, farmB, options);
    console.log(result.summary);
    return;
  }

  throw new Error(`Unknown arena subcommand: ${String(sub)}. Usage: adit arena <run|compare> ...`);
}
