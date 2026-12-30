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
import {
  asItemId,
  asTileIndex,
  asUnitId,
  computeRawsHash,
  createStarterRawRegistry,
  parseToml,
} from "@adit/raws";
import {
  auditWorldInvariants,
  countVaultCoins,
  deserializeWorld,
  generateEmbarkWorld,
  getMarketItemBasePrice,
  hashWorld,
  indexToX,
  indexToY,
  indexToZ,
  type SimCommand,
  type SimEvent,
  serializeWorld,
  stepWorld,
  TICKS_PER_YEAR,
  type WorldState,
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
  "weights_hash",
  "branch_at_tick",
  "branch_from_governor",
]);

const DEBUG_COMMAND_KINDS: ReadonlySet<string> = new Set([
  "SpawnDebugEntity",
  "SpawnLiquid",
  "SpawnRaid",
  "ConfigureFluidEndpoint",
]);

const HEX16_REGEX = /^[0-9a-f]{16}$/;
const WEIGHTS_HASH_REGEX = /^[0-9a-f]{16,64}$/;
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
  readonly weights_hash?: string;
  readonly branch_at_tick?: number;
  readonly branch_from_governor?: GovernorArchetype;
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

export interface ChronicleBeat {
  readonly tick: number;
  readonly kind: string;
  readonly score: number;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly unitId?: number;
  readonly summary: string;
  readonly details?: Readonly<Record<string, number | string | boolean>>;
}

export interface ChronicleSample {
  readonly tick: number;
  readonly population: number;
  readonly populationDelta: number;
  readonly wealth: number;
  readonly wealthDelta: number;
  readonly treasury: number;
  readonly renown: number;
}

export interface ArenaChronicle {
  readonly schemaVersion: 1;
  readonly engineCommit: string;
  readonly rawsHash: string;
  readonly worldSeed: string;
  readonly embarkSize: readonly [number, number, number];
  readonly governor: GovernorArchetype;
  readonly stopTick: number;
  readonly finalHash: string;
  readonly seasonHashes: readonly string[];
  readonly seasonTicks: readonly number[];
  readonly seasonHashesVerified: boolean;
  readonly beats: readonly ChronicleBeat[];
  readonly deltas: readonly ChronicleSample[];
  readonly metrics: ArenaMetrics & { readonly wealth: number };
}

export interface ArenaChronicleOptions extends ArenaRunOptions {
  readonly sampleInterval?: number;
}

export interface ArenaBranchOptions extends ArenaRunOptions {
  readonly atTick: number;
  readonly governor: GovernorArchetype;
  readonly sampleInterval?: number;
}

export interface ArenaBranchSurvivalPoint {
  readonly tick: number;
  readonly baselinePop: number;
  readonly branchPop: number;
  readonly popDelta: number;
}

export interface ArenaBranchWealthPoint {
  readonly tick: number;
  readonly baselineWealth: number;
  readonly branchWealth: number;
  readonly wealthDelta: number;
}

export interface ArenaBranchArchitectureDiff {
  readonly minedTilesDelta: number;
  readonly smoothedFloorTilesDelta: number;
  readonly constructedWallTilesDelta: number;
  readonly totalBuildingsDelta: number;
  readonly trapCountDelta: number;
  readonly fortificationCountDelta: number;
  readonly doorCountDelta: number;
  readonly workshopCountDelta: number;
  readonly zoneCountDelta: number;
}

export interface ArenaBranchDiff {
  readonly survivalCurve: readonly ArenaBranchSurvivalPoint[];
  readonly wealthCurve: readonly ArenaBranchWealthPoint[];
  readonly architecture: ArenaBranchArchitectureDiff;
  readonly finalPopulationDelta: number;
  readonly finalWealthDelta: number;
  readonly hashesDiverged: boolean;
}

export interface ArenaBranchResult {
  readonly baseline: ArenaRunResult & { readonly wealth: number };
  readonly branch: ArenaRunResult & { readonly wealth: number };
  readonly atTick: number;
  readonly checkpointHash: string;
  readonly hashesDiverged: boolean;
  readonly diff: ArenaBranchDiff;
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

  const weightsHash = doc["weights_hash"];
  if (
    weightsHash !== undefined &&
    (typeof weightsHash !== "string" || !WEIGHTS_HASH_REGEX.test(weightsHash))
  ) {
    throw new Error(
      "farm.toml optional field 'weights_hash' must be a 16-64 char lowercase hex string",
    );
  }

  const branchAtTick = doc["branch_at_tick"];
  if (branchAtTick !== undefined && (!isSafePositiveInt(branchAtTick) || branchAtTick > stopTick)) {
    throw new Error(
      `farm.toml optional field 'branch_at_tick' must be an integer in 1..${stopTick}`,
    );
  }

  const branchFromGovernor = doc["branch_from_governor"];
  if (branchFromGovernor !== undefined && !isGovernorArchetype(branchFromGovernor)) {
    throw new Error(
      `Invalid farm.toml optional field 'branch_from_governor': ${String(branchFromGovernor)}`,
    );
  }

  if ((branchAtTick !== undefined) !== (branchFromGovernor !== undefined)) {
    throw new Error(
      "farm.toml fields 'branch_at_tick' and 'branch_from_governor' must be specified together",
    );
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
    ...(weightsHash !== undefined ? { weights_hash: weightsHash } : {}),
    ...(branchAtTick !== undefined ? { branch_at_tick: branchAtTick } : {}),
    ...(branchFromGovernor !== undefined ? { branch_from_governor: branchFromGovernor } : {}),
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
  if (manifest.weights_hash !== undefined) {
    lines.push(`weights_hash = "${escapeTomlString(manifest.weights_hash)}"`);
  }
  if (manifest.branch_at_tick !== undefined) {
    lines.push(`branch_at_tick = ${manifest.branch_at_tick}`);
  }
  if (manifest.branch_from_governor !== undefined) {
    lines.push(`branch_from_governor = "${escapeTomlString(manifest.branch_from_governor)}"`);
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

function countCitizenPopulation(world: WorldState): number {
  let pop = 0;
  const uc = world.units.columns;
  for (let rawId = 1; rawId < world.units.nextId; rawId++) {
    if ((uc.alive[rawId] ?? 0) === 1 && (uc.faction[rawId] ?? 0) === 0) {
      pop += 1;
    }
  }
  return pop;
}

export function computeFortressWealth(world: WorldState): number {
  let total = world.economy.fortressTreasury + countVaultCoins(world) + world.fortressRenown * 10;
  const uc = world.units.columns;
  for (let rawId = 1; rawId < world.units.nextId; rawId++) {
    if ((uc.alive[rawId] ?? 0) === 1 && (uc.faction[rawId] ?? 0) === 0) {
      total += uc.wallet[rawId] ?? 0;
    }
  }
  const ic = world.items.columns;
  for (let rawId = 1; rawId < world.items.nextId; rawId++) {
    if ((ic.alive[rawId] ?? 0) !== 1) continue;
    const itemId = asItemId(rawId);
    if ((ic.itemTypeId[rawId] ?? 0) === world.coinItemTypeId) continue;
    const cnt = ic.count[rawId] ?? 0;
    if (cnt <= 0) continue;
    total += getMarketItemBasePrice(world, itemId) * cnt;
  }
  return total;
}

function clampCoord(val: number, maxExclusive: number): number {
  if (!Number.isFinite(val)) return 0;
  return Math.max(0, Math.min(maxExclusive - 1, Math.trunc(val)));
}

function getFortressCentroid(world: WorldState): { x: number; y: number; z: number } {
  const uc = world.units.columns;
  let sumX = 0;
  let sumY = 0;
  let sumZ = 0;
  let count = 0;
  for (let rawId = 1; rawId < world.units.nextId; rawId++) {
    if ((uc.alive[rawId] ?? 0) === 1 && (uc.faction[rawId] ?? 0) === 0) {
      const tile = uc.tileIndex[rawId];
      if (tile !== undefined && tile < world.grid.tileCount) {
        const tileIdx = asTileIndex(tile);
        sumX += indexToX(world.grid, tileIdx);
        sumY += indexToY(world.grid, tileIdx);
        sumZ += indexToZ(world.grid, tileIdx);
        count += 1;
      }
    }
  }
  if (count > 0) {
    return {
      x: clampCoord(Math.floor(sumX / count), world.grid.width),
      y: clampCoord(Math.floor(sumY / count), world.grid.height),
      z: clampCoord(Math.floor(sumZ / count), world.grid.depth),
    };
  }
  return {
    x: clampCoord(Math.floor(world.grid.width / 2), world.grid.width),
    y: clampCoord(Math.floor(world.grid.height / 2), world.grid.height),
    z: clampCoord(Math.floor(world.grid.depth / 2), world.grid.depth),
  };
}

function resolveUnitCoords(
  world: WorldState,
  unitId: number,
): { readonly x: number; readonly y: number; readonly z: number } {
  if (unitId > 0 && unitId < world.units.nextId) {
    const tile = world.units.columns.tileIndex[asUnitId(unitId)];
    if (tile !== undefined && tile < world.grid.tileCount) {
      const tileIdx = asTileIndex(tile);
      return {
        x: clampCoord(indexToX(world.grid, tileIdx), world.grid.width),
        y: clampCoord(indexToY(world.grid, tileIdx), world.grid.height),
        z: clampCoord(indexToZ(world.grid, tileIdx), world.grid.depth),
      };
    }
  }
  return getFortressCentroid(world);
}

function scoreSimEventForChronicle(world: WorldState, ev: SimEvent): ChronicleBeat | null {
  switch (ev.kind) {
    case "CavernBreached": {
      const x = clampCoord(indexToX(world.grid, ev.tile), world.grid.width);
      const y = clampCoord(indexToY(world.grid, ev.tile), world.grid.height);
      const z = clampCoord(indexToZ(world.grid, ev.tile), world.grid.depth);
      return {
        tick: ev.tick,
        kind: ev.kind,
        score: 100,
        x,
        y,
        z,
        summary: `Cavern layer ${ev.layer} breached (${ev.exposedTiles} tiles, ${ev.hostilesSpotted} hostiles)`,
        details: {
          layer: ev.layer,
          exposedTiles: ev.exposedTiles,
          hostilesSpotted: ev.hostilesSpotted,
        },
      };
    }
    case "BreachSealed": {
      const x = clampCoord(indexToX(world.grid, ev.tile), world.grid.width);
      const y = clampCoord(indexToY(world.grid, ev.tile), world.grid.height);
      const z = clampCoord(indexToZ(world.grid, ev.tile), world.grid.depth);
      return {
        tick: ev.tick,
        kind: ev.kind,
        score: 85,
        x,
        y,
        z,
        summary: `Breach #${ev.breachId} sealed on layer ${ev.layer}`,
        details: { breachId: ev.breachId, layer: ev.layer },
      };
    }
    case "ArtifactCreated": {
      const pos = resolveUnitCoords(world, ev.creatorUnitId);
      return {
        tick: ev.tick,
        kind: ev.kind,
        score: 95,
        x: pos.x,
        y: pos.y,
        z: pos.z,
        unitId: ev.creatorUnitId,
        summary: `Artifact "${ev.name}" created (+${ev.renownValue} renown)`,
        details: {
          artifactId: ev.artifactId,
          renownValue: ev.renownValue,
          totalRenown: ev.totalRenown,
        },
      };
    }
    case "UnitDied": {
      const pos = resolveUnitCoords(world, ev.unitId);
      return {
        tick: ev.tick,
        kind: ev.kind,
        score: 80,
        x: pos.x,
        y: pos.y,
        z: pos.z,
        unitId: ev.unitId,
        summary: `Unit #${ev.unitId} died (faction ${ev.faction})`,
        details: { faction: ev.faction },
      };
    }
    case "SiegeMaterialized": {
      const pos = resolveUnitCoords(world, ev.generalUnitId);
      return {
        tick: ev.tick,
        kind: ev.kind,
        score: 90,
        x: pos.x,
        y: pos.y,
        z: pos.z,
        unitId: ev.generalUnitId,
        summary: `Siege army #${ev.armyId} arrived (${ev.troopCount} troops, tier ${ev.weaponTier})`,
        details: {
          armyId: ev.armyId,
          factionId: ev.factionId,
          troopCount: ev.troopCount,
          weaponTier: ev.weaponTier,
        },
      };
    }
    case "SapperBreached":
      return {
        tick: ev.tick,
        kind: ev.kind,
        score: 75,
        x: clampCoord(ev.x, world.grid.width),
        y: clampCoord(ev.y, world.grid.height),
        z: clampCoord(ev.z, world.grid.depth),
        unitId: ev.sapperUnitId,
        summary: `Sapper #${ev.sapperUnitId} breached defense`,
      };
    case "EconomyActivated": {
      const pos = getFortressCentroid(world);
      return {
        tick: ev.tick,
        kind: ev.kind,
        score: 60,
        x: pos.x,
        y: pos.y,
        z: pos.z,
        summary: `Fortress economy activated (citizens: ${ev.citizenCount}, treasury: ${ev.treasury}c)`,
        details: { citizenCount: ev.citizenCount, treasury: ev.treasury },
      };
    }
    case "EconomyWeeklyCleared": {
      const pos = getFortressCentroid(world);
      return {
        tick: ev.tick,
        kind: ev.kind,
        score: 40,
        x: pos.x,
        y: pos.y,
        z: pos.z,
        summary: `Weekly rent cleared (+${ev.rentCollected}c rent, treasury ${ev.treasury}c)`,
        details: {
          rentCollected: ev.rentCollected,
          stipendsPaid: ev.stipendsPaid,
          occupiedBedrooms: ev.occupiedBedrooms,
          treasury: ev.treasury,
        },
      };
    }
    case "QuarterlyAudit": {
      const pos = getFortressCentroid(world);
      return {
        tick: ev.tick,
        kind: ev.kind,
        score: 55,
        x: pos.x,
        y: pos.y,
        z: pos.z,
        summary: `Quarterly audit (${ev.season} Y${ev.year}): treasury ${ev.treasury}c, rent ${ev.rentCollected}c`,
        details: {
          year: ev.year,
          season: ev.season,
          treasury: ev.treasury,
          rentCollected: ev.rentCollected,
          salesTaxCollected: ev.salesTaxCollected,
          vaultCoins: ev.vaultCoins,
        },
      };
    }
    case "RoofCollapsed":
      return {
        tick: ev.tick,
        kind: ev.kind,
        score: 70,
        x: clampCoord(ev.x, world.grid.width),
        y: clampCoord(ev.y, world.grid.height),
        z: clampCoord(ev.z, world.grid.depth),
        summary: `Roof collapsed at (${ev.x},${ev.y},${ev.z})`,
      };
    case "GasExplosion":
      return {
        tick: ev.tick,
        kind: ev.kind,
        score: 75,
        x: clampCoord(ev.x, world.grid.width),
        y: clampCoord(ev.y, world.grid.height),
        z: clampCoord(ev.z, world.grid.depth),
        summary: `Firedamp gas explosion at (${ev.x},${ev.y},${ev.z})`,
      };
    case "BarrierRuptured":
      return {
        tick: ev.tick,
        kind: ev.kind,
        score: 70,
        x: clampCoord(ev.x, world.grid.width),
        y: clampCoord(ev.y, world.grid.height),
        z: clampCoord(ev.z, world.grid.depth),
        summary: `Hydrostatic barrier ruptured at (${ev.x},${ev.y},${ev.z})`,
      };
    case "SporesReleased":
      return {
        tick: ev.tick,
        kind: ev.kind,
        score: 65,
        x: clampCoord(ev.x, world.grid.width),
        y: clampCoord(ev.y, world.grid.height),
        z: clampCoord(ev.z, world.grid.depth),
        summary: `Cavern spores released at (${ev.x},${ev.y},${ev.z})`,
      };
    case "FortCaravanSettled": {
      const pos = getFortressCentroid(world);
      return {
        tick: ev.tick,
        kind: ev.kind,
        score: 50,
        x: pos.x,
        y: pos.y,
        z: pos.z,
        summary: `Caravan #${ev.caravanId} settled (exports ${ev.exportedValue}c, imports ${ev.importedValue}c)`,
        details: {
          caravanId: ev.caravanId,
          exportedValue: ev.exportedValue,
          importedValue: ev.importedValue,
        },
      };
    }
    case "MigrantsArrived": {
      const pos = getFortressCentroid(world);
      return {
        tick: ev.tick,
        kind: ev.kind,
        score: 50,
        x: pos.x,
        y: pos.y,
        z: pos.z,
        summary: `${ev.count} migrants arrived`,
        details: { count: ev.count },
      };
    }
    case "ReligiousCrisis": {
      const pos = getFortressCentroid(world);
      return {
        tick: ev.tick,
        kind: ev.kind,
        score: 65,
        x: pos.x,
        y: pos.y,
        z: pos.z,
        summary: `Religious crisis: ${ev.crisisKind} (severity ${ev.severity})`,
        details: { crisisKind: ev.crisisKind, severity: ev.severity },
      };
    }
    case "InfiltratorExposed": {
      const pos = resolveUnitCoords(world, ev.unitId);
      return {
        tick: ev.tick,
        kind: ev.kind,
        score: 70,
        x: pos.x,
        y: pos.y,
        z: pos.z,
        unitId: ev.unitId,
        summary: `Infiltrator #${ev.unitId} (${ev.role}) exposed by #${ev.detectorUnitId}`,
      };
    }
    case "SabotageOccurred": {
      const pos = resolveUnitCoords(world, ev.unitId);
      return {
        tick: ev.tick,
        kind: ev.kind,
        score: 70,
        x: pos.x,
        y: pos.y,
        z: pos.z,
        unitId: ev.unitId,
        summary: `Saboteur #${ev.unitId} struck building #${ev.buildingId}`,
      };
    }
    case "MinecartRouteCreated": {
      const pos = getFortressCentroid(world);
      return {
        tick: ev.tick,
        kind: ev.kind,
        score: 45,
        x: pos.x,
        y: pos.y,
        z: pos.z,
        summary: `Minecart route #${ev.routeId} created (${ev.itemTypeCode}, ${ev.trackLength} tiles)`,
        details: {
          routeId: ev.routeId,
          itemTypeCode: ev.itemTypeCode,
          trackLength: ev.trackLength,
          powered: ev.powered,
        },
      };
    }
    case "MinecartCargoDelivered":
      return {
        tick: ev.tick,
        kind: ev.kind,
        score: 30,
        x: clampCoord(ev.x, world.grid.width),
        y: clampCoord(ev.y, world.grid.height),
        z: clampCoord(ev.z, world.grid.depth),
        summary: `Minecart route #${ev.routeId} delivered ${ev.count} ${ev.itemTypeCode}`,
        details: {
          routeId: ev.routeId,
          itemTypeCode: ev.itemTypeCode,
          count: ev.count,
        },
      };
    default:
      return null;
  }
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

  const hasBranch =
    manifest.branch_at_tick !== undefined &&
    manifest.branch_from_governor !== undefined &&
    manifest.branch_at_tick > 0;
  const initialArchetype = hasBranch
    ? (manifest.branch_from_governor as GovernorArchetype)
    : manifest.governor;
  let runner = createGovernorRunner(
    createGovernorByArchetype(
      initialArchetype,
      macroInterval !== undefined ? { macroInterval } : undefined,
    ),
  );
  let branchSwapped = !hasBranch;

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
    if (
      !branchSwapped &&
      manifest.branch_at_tick !== undefined &&
      world.tick === manifest.branch_at_tick
    ) {
      runner = createGovernorRunner(
        createGovernorByArchetype(
          manifest.governor,
          macroInterval !== undefined ? { macroInterval } : undefined,
        ),
      );
      branchSwapped = true;
    }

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

export function chronicleArena(
  manifest: FarmManifest,
  options?: ArenaChronicleOptions,
): ArenaChronicle {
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
  const sampleInterval =
    options?.sampleInterval ?? Math.min(2520, Math.max(1, Math.floor(manifest.stop_tick / 4)));

  const world = generateEmbarkWorld({
    width,
    height,
    depth,
    seed,
    raws,
    ...(manifest.dwarf_count !== undefined ? { dwarfCount: manifest.dwarf_count } : {}),
    ...(manifest.aquifer !== undefined ? { aquifer: manifest.aquifer } : {}),
  });

  const hasBranch =
    manifest.branch_at_tick !== undefined &&
    manifest.branch_from_governor !== undefined &&
    manifest.branch_at_tick > 0;
  const initialArchetype = hasBranch
    ? (manifest.branch_from_governor as GovernorArchetype)
    : manifest.governor;
  let runner = createGovernorRunner(
    createGovernorByArchetype(
      initialArchetype,
      macroInterval !== undefined ? { macroInterval } : undefined,
    ),
  );
  let branchSwapped = !hasBranch;

  const seasonHashes: string[] = [];
  const seasonTicks: number[] = [];
  const beats: ChronicleBeat[] = [];
  const deltas: ChronicleSample[] = [];
  let minedTiles = 0;
  let smoothedFloorTiles = 0;
  let constructedWallTiles = 0;
  let prevEvents: TickEvent[] = [];

  let prevPop = countCitizenPopulation(world);
  let prevWealth = computeFortressWealth(world);
  deltas.push({
    tick: 0,
    population: prevPop,
    populationDelta: 0,
    wealth: prevWealth,
    wealthDelta: 0,
    treasury: world.economy.fortressTreasury,
    renown: world.fortressRenown,
  });

  for (let step = 0; step < manifest.stop_tick; step++) {
    if (
      !branchSwapped &&
      manifest.branch_at_tick !== undefined &&
      world.tick === manifest.branch_at_tick
    ) {
      runner = createGovernorRunner(
        createGovernorByArchetype(
          manifest.governor,
          macroInterval !== undefined ? { macroInterval } : undefined,
        ),
      );
      branchSwapped = true;
    }

    const view = createReadonlyWorldView(world);
    const rawCmds = runner.tick(view, prevEvents);
    const simCmds: SimCommand[] = [];
    for (const cmd of rawCmds) {
      if (DEBUG_COMMAND_KINDS.has(cmd.kind)) continue;
      if (isSimCommand(cmd)) {
        simCmds.push(cmd);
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
      const beat = scoreSimEventForChronicle(world, ev);
      if (beat !== null) {
        beats.push(beat);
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

    const shouldSample = (sampleInterval > 0 && world.tick % sampleInterval === 0) || isFinalTick;
    if (shouldSample) {
      const lastSample = deltas[deltas.length - 1];
      if (lastSample === undefined || lastSample.tick !== world.tick) {
        const pop = countCitizenPopulation(world);
        const wealth = computeFortressWealth(world);
        deltas.push({
          tick: world.tick,
          population: pop,
          populationDelta: pop - prevPop,
          wealth,
          wealthDelta: wealth - prevWealth,
          treasury: world.economy.fortressTreasury,
          renown: world.fortressRenown,
        });
        prevPop = pop;
        prevWealth = wealth;
      }
    }
  }

  let seasonHashesVerified = true;
  if (manifest.season_hashes.length > 0) {
    seasonHashesVerified =
      seasonHashes.length === manifest.season_hashes.length &&
      seasonHashes.every((h, idx) => h === manifest.season_hashes[idx]);
    if (!seasonHashesVerified && options?.allowHashMismatch !== true) {
      throw new Error(
        `season_hashes mismatch: expected=[${manifest.season_hashes.join(",")}], actual=[${seasonHashes.join(",")}] (pass --allow-hash-mismatch to override)`,
      );
    }
  }

  const finalHash = hashWorld(world);
  const finalWealth = computeFortressWealth(world);
  const finalView = createReadonlyWorldView(world);
  const metrics = collectArenaMetrics(
    finalView,
    minedTiles,
    smoothedFloorTiles,
    constructedWallTiles,
  );

  return {
    schemaVersion: 1,
    engineCommit: manifest.engine_commit,
    rawsHash: currentRawsHash,
    worldSeed: manifest.world_seed,
    embarkSize: manifest.embark_size,
    governor: manifest.governor,
    stopTick: manifest.stop_tick,
    finalHash,
    seasonHashes,
    seasonTicks,
    seasonHashesVerified,
    beats,
    deltas,
    metrics: {
      ...metrics,
      wealth: finalWealth,
    },
  };
}

export function formatArenaBranchSummary(result: ArenaBranchResult, includeDiff: boolean): string {
  const base = result.baseline;
  const br = result.branch;
  const lines = [
    `Arena Branch @ tick ${result.atTick} (checkpoint=${result.checkpointHash}):`,
    `  Baseline: ${base.manifest.governor} final_hash=${base.finalHash} pop=${base.metrics.population} wealth=${base.wealth} mined=${base.metrics.minedTiles} buildings=${base.metrics.totalBuildings}`,
    `  Branch:   ${br.manifest.governor} final_hash=${br.finalHash} pop=${br.metrics.population} wealth=${br.wealth} mined=${br.metrics.minedTiles} buildings=${br.metrics.totalBuildings}`,
    `  Status:   ${result.hashesDiverged ? "diverged" : "identical"} (popDelta=${result.diff.finalPopulationDelta}, wealthDelta=${result.diff.finalWealthDelta})`,
  ];
  if (includeDiff) {
    const a = result.diff.architecture;
    lines.push(
      `  ArchDiff: mined=${a.minedTilesDelta} smoothed=${a.smoothedFloorTilesDelta} walls=${a.constructedWallTilesDelta} buildings=${a.totalBuildingsDelta} traps=${a.trapCountDelta} forts=${a.fortificationCountDelta} doors=${a.doorCountDelta} workshops=${a.workshopCountDelta} zones=${a.zoneCountDelta}`,
    );
    lines.push(
      `  SurvivalCurve (${result.diff.survivalCurve.length} pts): ${result.diff.survivalCurve.map((p) => `t${p.tick}:${p.baselinePop}->${p.branchPop}`).join(", ")}`,
    );
    lines.push(
      `  WealthCurve (${result.diff.wealthCurve.length} pts): ${result.diff.wealthCurve.map((p) => `t${p.tick}:${p.baselineWealth}->${p.branchWealth}`).join(", ")}`,
    );
  }
  return lines.join("\n");
}

export function branchArena(
  manifest: FarmManifest,
  options: ArenaBranchOptions,
): ArenaBranchResult {
  if (!isSafePositiveInt(options.atTick) || options.atTick > manifest.stop_tick) {
    throw new Error(
      `Invalid --at-tick=${options.atTick}: must be an integer in 1..${manifest.stop_tick}`,
    );
  }
  if (!isGovernorArchetype(options.governor) || options.governor === "EXTERNAL_POLICY") {
    throw new Error(`Invalid --governor="${String(options.governor)}"`);
  }

  const raws = createStarterRawRegistry();
  const currentRawsHash = computeRawsHash(raws);
  if (manifest.raws_hash !== currentRawsHash && options.allowHashMismatch !== true) {
    throw new Error(
      `raws_hash mismatch: manifest=${manifest.raws_hash}, current=${currentRawsHash} (pass --allow-hash-mismatch to override)`,
    );
  }

  const seed = parseSeedBigInt(manifest.world_seed);
  const [width, height, depth] = manifest.embark_size;
  const auditInterval = options.auditInterval ?? 2520;
  const macroInterval = options.macroInterval ?? manifest.macro_interval;
  const sampleInterval =
    options.sampleInterval ?? Math.min(2520, Math.max(1, Math.floor(manifest.stop_tick / 4)));

  const baseWorld = generateEmbarkWorld({
    width,
    height,
    depth,
    seed,
    raws,
    ...(manifest.dwarf_count !== undefined ? { dwarfCount: manifest.dwarf_count } : {}),
    ...(manifest.aquifer !== undefined ? { aquifer: manifest.aquifer } : {}),
  });

  const hasManifestBranch =
    manifest.branch_at_tick !== undefined &&
    manifest.branch_from_governor !== undefined &&
    manifest.branch_at_tick > 0;
  const initialBaseArchetype = hasManifestBranch
    ? (manifest.branch_from_governor as GovernorArchetype)
    : manifest.governor;
  let baseRunner = createGovernorRunner(
    createGovernorByArchetype(
      initialBaseArchetype,
      macroInterval !== undefined ? { macroInterval } : undefined,
    ),
  );
  let baseBranchSwapped = !hasManifestBranch;

  const startedAt = performance.now();
  const baseSeasonHashes: string[] = [];
  const baseSeasonTicks: number[] = [];
  let baseCommands = 0;
  let baseDebugBlocked = 0;
  let baseMined = 0;
  let baseSmoothed = 0;
  let baseWalls = 0;
  let basePrevEvents: TickEvent[] = [];

  const basePopByTick = new Map<number, number>();
  const baseWealthByTick = new Map<number, number>();
  const branchPopByTick = new Map<number, number>();
  const branchWealthByTick = new Map<number, number>();

  const recordSample = (
    w: WorldState,
    popMap: Map<number, number>,
    wealthMap: Map<number, number>,
  ): void => {
    popMap.set(w.tick, countCitizenPopulation(w));
    wealthMap.set(w.tick, computeFortressWealth(w));
  };

  recordSample(baseWorld, basePopByTick, baseWealthByTick);

  // Phase 1: Run baseline up to options.atTick
  for (let step = 0; step < options.atTick; step++) {
    if (
      !baseBranchSwapped &&
      manifest.branch_at_tick !== undefined &&
      baseWorld.tick >= manifest.branch_at_tick
    ) {
      baseRunner = createGovernorRunner(
        createGovernorByArchetype(
          manifest.governor,
          macroInterval !== undefined ? { macroInterval } : undefined,
        ),
      );
      baseBranchSwapped = true;
    }
    const view = createReadonlyWorldView(baseWorld);
    const rawCmds = baseRunner.tick(view, basePrevEvents);
    const simCmds: SimCommand[] = [];
    for (const cmd of rawCmds) {
      if (DEBUG_COMMAND_KINDS.has(cmd.kind)) {
        baseDebugBlocked += 1;
        continue;
      }
      if (isSimCommand(cmd)) {
        simCmds.push(cmd);
        baseCommands += 1;
      }
    }
    const events = stepWorld(baseWorld, simCmds);
    basePrevEvents = events;
    for (const ev of events) {
      if (ev.kind === "TileMined") baseMined += 1;
      else if (ev.kind === "TileSmoothed") baseSmoothed += 1;
      else if (ev.kind === "TerrainConstructed" && ev.constructKind === "WALL") baseWalls += 1;
    }

    const isSeasonBoundary = baseWorld.tick > 0 && baseWorld.tick % TICKS_PER_SEASON === 0;
    const shouldAudit =
      baseWorld.tick === 1 ||
      isSeasonBoundary ||
      (auditInterval > 0 && baseWorld.tick % auditInterval === 0);
    if (shouldAudit) auditWorldInvariants(baseWorld);
    if (isSeasonBoundary) {
      baseSeasonHashes.push(hashWorld(baseWorld));
      baseSeasonTicks.push(baseWorld.tick);
    }
    if (sampleInterval > 0 && baseWorld.tick % sampleInterval === 0) {
      recordSample(baseWorld, basePopByTick, baseWealthByTick);
    }
  }

  // Checkpoint via binary serialization & verify hash parity
  auditWorldInvariants(baseWorld);
  const checkpointBytes = serializeWorld(baseWorld);
  const checkpointHash = hashWorld(baseWorld);
  const branchWorld = deserializeWorld(checkpointBytes, raws);
  if (hashWorld(branchWorld) !== checkpointHash) {
    throw new Error("Checkpoint deserializeWorld hash mismatch during arena branch");
  }

  for (const [t, p] of basePopByTick) branchPopByTick.set(t, p);
  for (const [t, w] of baseWealthByTick) branchWealthByTick.set(t, w);
  recordSample(baseWorld, basePopByTick, baseWealthByTick);
  recordSample(branchWorld, branchPopByTick, branchWealthByTick);

  // Copy prefix counters for branch
  const branchSeasonHashes = [...baseSeasonHashes];
  const branchSeasonTicks = [...baseSeasonTicks];
  let branchCommands = baseCommands;
  let branchDebugBlocked = baseDebugBlocked;
  let branchMined = baseMined;
  let branchSmoothed = baseSmoothed;
  let branchWalls = baseWalls;
  let branchPrevEvents: TickEvent[] = [...basePrevEvents];

  const branchRunner = createGovernorRunner(
    createGovernorByArchetype(
      options.governor,
      macroInterval !== undefined ? { macroInterval } : undefined,
    ),
  );

  // Phase 2: Continue baseline from atTick to stop_tick
  for (let step = options.atTick; step < manifest.stop_tick; step++) {
    if (
      !baseBranchSwapped &&
      manifest.branch_at_tick !== undefined &&
      baseWorld.tick >= manifest.branch_at_tick
    ) {
      baseRunner = createGovernorRunner(
        createGovernorByArchetype(
          manifest.governor,
          macroInterval !== undefined ? { macroInterval } : undefined,
        ),
      );
      baseBranchSwapped = true;
    }
    const view = createReadonlyWorldView(baseWorld);
    const rawCmds = baseRunner.tick(view, basePrevEvents);
    const simCmds: SimCommand[] = [];
    for (const cmd of rawCmds) {
      if (DEBUG_COMMAND_KINDS.has(cmd.kind)) {
        baseDebugBlocked += 1;
        continue;
      }
      if (isSimCommand(cmd)) {
        simCmds.push(cmd);
        baseCommands += 1;
      }
    }
    const events = stepWorld(baseWorld, simCmds);
    basePrevEvents = events;
    for (const ev of events) {
      if (ev.kind === "TileMined") baseMined += 1;
      else if (ev.kind === "TileSmoothed") baseSmoothed += 1;
      else if (ev.kind === "TerrainConstructed" && ev.constructKind === "WALL") baseWalls += 1;
    }
    const isSeasonBoundary = baseWorld.tick > 0 && baseWorld.tick % TICKS_PER_SEASON === 0;
    const isFinalTick = step === manifest.stop_tick - 1;
    const shouldAudit =
      baseWorld.tick === 1 ||
      isSeasonBoundary ||
      isFinalTick ||
      (auditInterval > 0 && baseWorld.tick % auditInterval === 0);
    if (shouldAudit) auditWorldInvariants(baseWorld);
    if (isSeasonBoundary) {
      baseSeasonHashes.push(hashWorld(baseWorld));
      baseSeasonTicks.push(baseWorld.tick);
    }
    if ((sampleInterval > 0 && baseWorld.tick % sampleInterval === 0) || isFinalTick) {
      recordSample(baseWorld, basePopByTick, baseWealthByTick);
    }
  }

  // Phase 3: Run branch from atTick to stop_tick
  for (let step = options.atTick; step < manifest.stop_tick; step++) {
    const view = createReadonlyWorldView(branchWorld);
    const rawCmds = branchRunner.tick(view, branchPrevEvents);
    const simCmds: SimCommand[] = [];
    for (const cmd of rawCmds) {
      if (DEBUG_COMMAND_KINDS.has(cmd.kind)) {
        branchDebugBlocked += 1;
        continue;
      }
      if (isSimCommand(cmd)) {
        simCmds.push(cmd);
        branchCommands += 1;
      }
    }
    const events = stepWorld(branchWorld, simCmds);
    branchPrevEvents = events;
    for (const ev of events) {
      if (ev.kind === "TileMined") branchMined += 1;
      else if (ev.kind === "TileSmoothed") branchSmoothed += 1;
      else if (ev.kind === "TerrainConstructed" && ev.constructKind === "WALL") branchWalls += 1;
    }
    const isSeasonBoundary = branchWorld.tick > 0 && branchWorld.tick % TICKS_PER_SEASON === 0;
    const isFinalTick = step === manifest.stop_tick - 1;
    const shouldAudit =
      branchWorld.tick === 1 ||
      isSeasonBoundary ||
      isFinalTick ||
      (auditInterval > 0 && branchWorld.tick % auditInterval === 0);
    if (shouldAudit) auditWorldInvariants(branchWorld);
    if (isSeasonBoundary) {
      branchSeasonHashes.push(hashWorld(branchWorld));
      branchSeasonTicks.push(branchWorld.tick);
    }
    if ((sampleInterval > 0 && branchWorld.tick % sampleInterval === 0) || isFinalTick) {
      recordSample(branchWorld, branchPopByTick, branchWealthByTick);
    }
  }

  const durationMs = performance.now() - startedAt;
  const baseFinalHash = hashWorld(baseWorld);
  const branchFinalHash = hashWorld(branchWorld);
  const baseWealth = computeFortressWealth(baseWorld);
  const branchWealth = computeFortressWealth(branchWorld);

  const baseMetrics = collectArenaMetrics(
    createReadonlyWorldView(baseWorld),
    baseMined,
    baseSmoothed,
    baseWalls,
  );
  const branchMetrics = collectArenaMetrics(
    createReadonlyWorldView(branchWorld),
    branchMined,
    branchSmoothed,
    branchWalls,
  );

  const sampleTicks = [...new Set([...basePopByTick.keys(), ...branchPopByTick.keys()])].sort(
    (a, b) => a - b,
  );
  const survivalCurve: ArenaBranchSurvivalPoint[] = sampleTicks.map((t) => {
    const bp = basePopByTick.get(t) ?? baseMetrics.population;
    const brp = branchPopByTick.get(t) ?? branchMetrics.population;
    return { tick: t, baselinePop: bp, branchPop: brp, popDelta: brp - bp };
  });
  const wealthCurve: ArenaBranchWealthPoint[] = sampleTicks.map((t) => {
    const bw = baseWealthByTick.get(t) ?? baseWealth;
    const brw = branchWealthByTick.get(t) ?? branchWealth;
    return { tick: t, baselineWealth: bw, branchWealth: brw, wealthDelta: brw - bw };
  });

  const hashesDiverged = baseFinalHash !== branchFinalHash;
  const diff: ArenaBranchDiff = {
    survivalCurve,
    wealthCurve,
    architecture: {
      minedTilesDelta: branchMetrics.minedTiles - baseMetrics.minedTiles,
      smoothedFloorTilesDelta: branchMetrics.smoothedFloorTiles - baseMetrics.smoothedFloorTiles,
      constructedWallTilesDelta:
        branchMetrics.constructedWallTiles - baseMetrics.constructedWallTiles,
      totalBuildingsDelta: branchMetrics.totalBuildings - baseMetrics.totalBuildings,
      trapCountDelta: branchMetrics.trapCount - baseMetrics.trapCount,
      fortificationCountDelta: branchMetrics.fortificationCount - baseMetrics.fortificationCount,
      doorCountDelta: branchMetrics.doorCount - baseMetrics.doorCount,
      workshopCountDelta: branchMetrics.workshopCount - baseMetrics.workshopCount,
      zoneCountDelta: branchMetrics.zoneCount - baseMetrics.zoneCount,
    },
    finalPopulationDelta: branchMetrics.population - baseMetrics.population,
    finalWealthDelta: branchWealth - baseWealth,
    hashesDiverged,
  };

  const baselineResult: ArenaRunResult & { readonly wealth: number } = {
    manifest: { ...manifest, season_hashes: baseSeasonHashes },
    finalHash: baseFinalHash,
    seasonTicks: baseSeasonTicks,
    commandsEmitted: baseCommands,
    debugCommandsBlocked: baseDebugBlocked,
    durationMs,
    metrics: baseMetrics,
    wealth: baseWealth,
  };
  const branchResult: ArenaRunResult & { readonly wealth: number } = {
    manifest: {
      ...manifest,
      governor: options.governor,
      season_hashes: branchSeasonHashes,
      branch_at_tick: options.atTick,
      branch_from_governor: manifest.governor,
    },
    finalHash: branchFinalHash,
    seasonTicks: branchSeasonTicks,
    commandsEmitted: branchCommands,
    debugCommandsBlocked: branchDebugBlocked,
    durationMs,
    metrics: branchMetrics,
    wealth: branchWealth,
  };

  const partial: ArenaBranchResult = {
    baseline: baselineResult,
    branch: branchResult,
    atTick: options.atTick,
    checkpointHash,
    hashesDiverged,
    diff,
    summary: "",
  };
  return {
    ...partial,
    summary: formatArenaBranchSummary(partial, true),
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

function parsePositiveIntFlag(args: readonly string[], prefix: string): number | undefined {
  for (const arg of args) {
    if (arg.startsWith(prefix)) {
      const raw = arg.slice(prefix.length);
      if (!POSITIVE_INT_FLAG_REGEX.test(raw)) {
        throw new Error(`Invalid ${prefix.slice(0, -1)} value: "${raw}"`);
      }
      const parsed = Number(raw);
      if (!Number.isSafeInteger(parsed) || parsed < 1) {
        throw new Error(`Invalid ${prefix.slice(0, -1)} value: "${raw}"`);
      }
      return parsed;
    }
  }
  return undefined;
}

function parseAuditEveryFlag(args: readonly string[]): number | undefined {
  return parsePositiveIntFlag(args, "--audit-every=");
}

function parseSampleEveryFlag(args: readonly string[]): number | undefined {
  return parsePositiveIntFlag(args, "--sample-every=");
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

function parseGovernorFlag(args: readonly string[]): GovernorArchetype | undefined {
  for (const arg of args) {
    if (arg.startsWith("--governor=")) {
      const raw = arg.slice("--governor=".length).trim();
      if (!isGovernorArchetype(raw) || raw === "EXTERNAL_POLICY") {
        throw new Error(`Invalid --governor value: "${raw}"`);
      }
      return raw;
    }
  }
  return undefined;
}

type ArenaSubcommand = "run" | "compare" | "chronicle" | "branch";

function validateArenaCliFlags(
  args: readonly string[],
  startIndex: number,
  subcommand: ArenaSubcommand,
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
    if (subcommand === "run" && (arg === "--write" || arg.startsWith("--out="))) {
      continue;
    }
    if (
      subcommand === "chronicle" &&
      (arg.startsWith("--out=") || arg.startsWith("--sample-every="))
    ) {
      continue;
    }
    if (
      subcommand === "branch" &&
      (arg.startsWith("--at-tick=") ||
        arg.startsWith("--governor=") ||
        arg.startsWith("--out=") ||
        arg.startsWith("--sample-every=") ||
        arg === "--diff")
    ) {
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
    validateArenaCliFlags(args, 2, "run");
    const allowHashMismatch = args.includes("--allow-hash-mismatch");
    const auditInterval = parseAuditEveryFlag(args);
    const outPath = parseOutFlag(args);
    const shouldWrite = args.includes("--write");
    const options: ArenaRunOptions = {
      allowHashMismatch,
      ...(auditInterval !== undefined ? { auditInterval } : {}),
    };
    const manifest = parseFarmManifest(readFileSync(manifestPath, "utf8"));
    const result = runArena(manifest, options);
    console.log(formatArenaRunSummary(result));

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
    validateArenaCliFlags(args, 3, "compare");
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

  if (sub === "chronicle") {
    const manifestPath = args[1];
    if (manifestPath === undefined || manifestPath.startsWith("--")) {
      throw new Error(
        "Usage: adit arena chronicle <farm.toml> [--out=<path.json>] [--allow-hash-mismatch] [--audit-every=<n>] [--sample-every=<n>]",
      );
    }
    validateArenaCliFlags(args, 2, "chronicle");
    const allowHashMismatch = args.includes("--allow-hash-mismatch");
    const auditInterval = parseAuditEveryFlag(args);
    const sampleInterval = parseSampleEveryFlag(args);
    const outPath = parseOutFlag(args);
    const manifest = parseFarmManifest(readFileSync(manifestPath, "utf8"));
    const chronicle = chronicleArena(manifest, {
      allowHashMismatch,
      ...(auditInterval !== undefined ? { auditInterval } : {}),
      ...(sampleInterval !== undefined ? { sampleInterval } : {}),
    });
    const jsonText = `${JSON.stringify(chronicle, null, 2)}\n`;
    if (outPath !== undefined) {
      writeFileSync(outPath, jsonText, "utf8");
      console.log(
        `Chronicle written to ${outPath} (beats=${chronicle.beats.length}, verified=${chronicle.seasonHashesVerified}, final_hash=${chronicle.finalHash})`,
      );
    } else {
      console.log(jsonText.trimEnd());
    }
    return;
  }

  if (sub === "branch") {
    const manifestPath = args[1];
    if (manifestPath === undefined || manifestPath.startsWith("--")) {
      throw new Error(
        "Usage: adit arena branch <farm.toml> --at-tick=<t> --governor=<entry> [--out=<path.toml>] [--diff] [--allow-hash-mismatch] [--audit-every=<n>]",
      );
    }
    validateArenaCliFlags(args, 2, "branch");
    const atTick = parsePositiveIntFlag(args, "--at-tick=");
    const governor = parseGovernorFlag(args);
    if (atTick === undefined || governor === undefined) {
      throw new Error("adit arena branch requires both --at-tick=<t> and --governor=<entry>");
    }
    const allowHashMismatch = args.includes("--allow-hash-mismatch");
    const auditInterval = parseAuditEveryFlag(args);
    const sampleInterval = parseSampleEveryFlag(args);
    const outPath = parseOutFlag(args);
    const showDiff = args.includes("--diff");

    const manifest = parseFarmManifest(readFileSync(manifestPath, "utf8"));
    const result = branchArena(manifest, {
      atTick,
      governor,
      allowHashMismatch,
      ...(auditInterval !== undefined ? { auditInterval } : {}),
      ...(sampleInterval !== undefined ? { sampleInterval } : {}),
    });

    if (outPath !== undefined) {
      writeFileSync(outPath, serializeFarmManifest(result.branch.manifest), "utf8");
    }
    console.log(formatArenaBranchSummary(result, showDiff));
    return;
  }

  throw new Error(
    `Unknown arena subcommand: ${String(sub)}. Usage: adit arena <run|compare|chronicle|branch> ...`,
  );
}
