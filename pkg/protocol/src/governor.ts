import { computeRawsHash } from "@adit/raws";
import type { ReadonlyCivView } from "./boundary";
import type {
  AditPlugin,
  Command,
  ItemSnapshot,
  ReadonlyWorldView,
  TickEvent,
  UnitSnapshot,
} from "./index";
import { validateCommand } from "./index";

export type GovernorArchetype =
  | "PARANOID_BUNKER"
  | "STRIP_MINING_BOOMTOWN"
  | "LUXURY_TRADE_HUB"
  | "HELL_INVASION"
  | "EXTERNAL_POLICY";

export type ObservationKind = "fortress" | "skirmish" | "civ";

export const FORTRESS_OBS_DIM = 64;
export const SKIRMISH_OBS_DIM = 48;
export const CIV_GLOBAL_OBS_FEATURES = 24;
export const CIV_MAX_OBS_NODES = 60;
export const CIV_NODE_OBS_FEATURES = 6;
export const CIV_OBS_DIM = CIV_GLOBAL_OBS_FEATURES + CIV_MAX_OBS_NODES * CIV_NODE_OBS_FEATURES;

/** Default macro decision interval in simulation ticks (within 100..500 range). */
export const DEFAULT_GOVERNOR_MACRO_INTERVAL = 200;

// Numeric constants mirrored from @adit/sim-core (protocol may only type-import sim-core).
const UNIT_STATUS_IDLE = 1;
const UNIT_FACTION_CITIZEN = 0;
const UNIT_FACTION_HOSTILE = 1;
const UNIT_FACTION_LIVESTOCK = 2;
const STRATUM_AQUIFER = 1;
const STRATUM_UPPER_CAVES = 2;
const STRATUM_CAVERN_1 = 3;
const STRATUM_CAVERN_2 = 4;
const STRATUM_MAGMA_SEA = 5;
const STRATUM_HELL = 6;
const BUILDING_STATUS_PLANNED_SUSPENDED = 1;
const BUILDING_STATUS_PLANNED_READY = 2;
const BUILDING_STATUS_COMPLETE = 4;
const TICKS_PER_YEAR = 100_800;
const NEED_MAX = 1000;
const LOCATION_ON_TILE = 1;
const LOCATION_IN_CONTAINER = 2;
const LOCATION_HELD_BY_UNIT = 3;
const LOCATION_EQUIPPED_BY_UNIT = 4;

const FORTRESS_STOCK_CODES: readonly string[] = [
  "DRINK",
  "MEAL",
  "ROAST",
  "PLANT",
  "SEED",
  "LOG",
  "BOULDER",
  "BLOCK",
  "BAR",
  "FUEL",
  "PICK",
  "BED",
  "DOOR",
  "COIN",
  "CRAFT_GOOD",
  "CUT_GEM",
  "MECHANISM",
  "SPLINT",
  "SOAP_BAR",
];

const MILITARY_WEAPON_CODES: readonly string[] = [
  "SWORD",
  "WAR_HAMMER",
  "POLEARM",
  "CROSSBOW",
  "SHIELD",
];

const MILITARY_ARMOR_CODES: readonly string[] = ["HELM", "BREASTPLATE", "GAUNTLETS", "GREAVES"];

const CIV_DIPLOMACY_FACTIONS: readonly number[] = [1, 2, 3, 4];

export interface ObservationPayload {
  readonly kind: ObservationKind;
  readonly dim: number;
  readonly tick: number;
  readonly rawsHash?: string;
  readonly values: readonly number[];
}

export interface GovernorTickContext {
  readonly view: ReadonlyWorldView;
  readonly civView?: ReadonlyCivView;
  readonly observation: Float32Array;
  readonly skirmishObservation?: Float32Array;
  readonly civObservation?: Float32Array;
}

export interface GovernorPlugin extends AditPlugin {
  readonly archetype: GovernorArchetype;
  readonly macroInterval: number;
  readonly version?: string;
  onMacroTick?(context: GovernorTickContext): readonly Command[];
  reset?(): void;
}

export interface GovernorRunnerOptions {
  readonly macroInterval?: number;
  readonly includeSkirmishObs?: boolean;
  readonly includeCivObs?: boolean;
}

export interface GovernorRunnerStats {
  readonly macroTickCount: number;
  readonly commandsEmitted: number;
  readonly lastMacroTick: number;
}

export interface GovernorRunner {
  readonly governor: GovernorPlugin;
  readonly macroInterval: number;
  tick(view: ReadonlyWorldView, events: readonly TickEvent[], civView?: ReadonlyCivView): Command[];
  reset(): void;
  getStats(): GovernorRunnerStats;
}

export interface PolicyInferenceRequest {
  readonly kind: ObservationKind;
  readonly tick: number;
  readonly dim: number;
  readonly observation: Float32Array;
  readonly rawsHash: string;
}

export interface PolicyInferenceResult {
  readonly commands: readonly Command[];
}

/** In-process ONNX/WASM-ready external policy hook. */
export interface ExternalPolicyAdapter {
  readonly name: string;
  readonly observationKind?: ObservationKind;
  readonly version?: string;
  infer(request: PolicyInferenceRequest): PolicyInferenceResult | Promise<PolicyInferenceResult>;
  reset?(): void;
}

export interface SyncExternalPolicyAdapter extends ExternalPolicyAdapter {
  infer(request: PolicyInferenceRequest): PolicyInferenceResult;
}

function assertNever(value: never): never {
  throw new Error(`Unexpected variant: ${String(value)}`);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function cleanFloat(value: number): number {
  if (!Number.isFinite(value) || value === 0) return 0;
  return value;
}

function normRatio(numerator: number, denominator: number): number {
  if (!Number.isFinite(numerator) || !Number.isFinite(denominator) || denominator <= 0) {
    return 0;
  }
  return cleanFloat(Math.max(0, Math.min(1, numerator / denominator)));
}

function logNorm(value: number, scale: number): number {
  if (!Number.isFinite(value) || !Number.isFinite(scale) || value <= 0 || scale <= 0) {
    return 0;
  }
  return cleanFloat(Math.max(0, Math.min(1, Math.log1p(value) / Math.log1p(scale))));
}

function clampSigned(value: number, scale: number): number {
  if (!Number.isFinite(value) || !Number.isFinite(scale) || scale <= 0) return 0;
  return cleanFloat(Math.max(-1, Math.min(1, value / scale)));
}

function validateMacroInterval(interval: number): number {
  if (!Number.isInteger(interval) || interval <= 0) {
    throw new Error(`macroInterval must be a positive integer, got ${String(interval)}`);
  }
  return interval;
}

export function isObservationKind(value: unknown): value is ObservationKind {
  return value === "fortress" || value === "skirmish" || value === "civ";
}

export function getObservationDim(kind: ObservationKind): number {
  switch (kind) {
    case "fortress":
      return FORTRESS_OBS_DIM;
    case "skirmish":
      return SKIRMISH_OBS_DIM;
    case "civ":
      return CIV_OBS_DIM;
    default:
      return assertNever(kind);
  }
}

function isTileIndexRevealed(view: ReadonlyWorldView, tileIdx: number): boolean {
  const w = view.width;
  const h = view.height;
  if (w <= 0 || h <= 0 || view.depth <= 0 || tileIdx < 0) return false;
  const area = w * h;
  const z = Math.floor(tileIdx / area);
  const rem = tileIdx - z * area;
  const y = Math.floor(rem / w);
  const x = rem - y * w;
  if (z < 0 || z >= view.depth || y < 0 || y >= h || x < 0 || x >= w) return false;
  return view.isTileRevealed(x, y, z);
}

function isItemRevealed(
  view: ReadonlyWorldView,
  item: ItemSnapshot,
  itemsById: ReadonlyMap<number, ItemSnapshot>,
  unitsById: ReadonlyMap<number, UnitSnapshot>,
  visited: Set<number>,
): boolean {
  if (visited.has(item.id)) return false;
  visited.add(item.id);
  switch (item.locationKind) {
    case LOCATION_ON_TILE:
      return isTileIndexRevealed(view, item.locationTarget);
    case LOCATION_HELD_BY_UNIT:
    case LOCATION_EQUIPPED_BY_UNIT: {
      const owner = unitsById.get(item.locationTarget);
      if (owner === undefined) return false;
      return view.isTileRevealed(owner.x, owner.y, owner.z);
    }
    case LOCATION_IN_CONTAINER: {
      const container = itemsById.get(item.locationTarget);
      if (container === undefined) return false;
      return isItemRevealed(view, container, itemsById, unitsById, visited);
    }
    default:
      return false;
  }
}

function setObs(out: Float32Array, index: number, value: number): void {
  out[index] = cleanFloat(value);
}

/**
 * Extracts a fixed-shape 64-float fortress observation strictly respecting Fog-of-War:
 * unit/stratum/item/breach statistics filter on `view.isTileRevealed`, and the function runs
 * in O(U + B + I) without scanning the 3D voxel grid.
 */
export function extractFortressObservation(view: ReadonlyWorldView): Float32Array {
  const out = new Float32Array(FORTRESS_OBS_DIM);

  setObs(out, 0, normRatio(view.tick % TICKS_PER_YEAR, TICKS_PER_YEAR));
  setObs(out, 1, logNorm(view.tick, 1_000_000));
  setObs(out, 2, normRatio(view.depth, 128));

  const units = view.listUnits();
  let citizenCount = 0;
  let idleCitizens = 0;
  let hostileCount = 0;
  let livestockCount = 0;
  let sumHpRatio = 0;
  let sumThirst = 0;
  let sumHunger = 0;
  let sumFatigue = 0;
  let sumMoodScore = 0;
  let sumStress = 0;
  let woundedCount = 0;
  let medicalActiveCount = 0;
  let moodActiveCount = 0;
  let minCitizenZ = view.depth;
  let inAquifer = 0;
  let inCaverns = 0;
  let inMagma = 0;
  let inHell = 0;

  for (const u of units) {
    if (!view.isTileRevealed(u.x, u.y, u.z)) continue;
    if (u.faction === UNIT_FACTION_CITIZEN) {
      citizenCount += 1;
      if (u.status === UNIT_STATUS_IDLE) idleCitizens += 1;
      sumHpRatio += normRatio(u.hp, Math.max(1, u.maxHp));
      sumThirst += Math.max(0, u.thirst);
      sumHunger += Math.max(0, u.hunger);
      sumFatigue += Math.max(0, u.fatigue);
      sumMoodScore += u.moodScore;
      sumStress += Math.max(0, u.stress);
      if (u.woundFlags !== 0) woundedCount += 1;
      if (u.medicalState !== 0) medicalActiveCount += 1;
      if (u.moodState !== 0) moodActiveCount += 1;
      if (u.z < minCitizenZ) minCitizenZ = u.z;
      const stratum = view.getTileStratumLayer(u.x, u.y, u.z);
      if (stratum === STRATUM_AQUIFER) inAquifer += 1;
      else if (
        stratum === STRATUM_UPPER_CAVES ||
        stratum === STRATUM_CAVERN_1 ||
        stratum === STRATUM_CAVERN_2
      ) {
        inCaverns += 1;
      } else if (stratum === STRATUM_MAGMA_SEA) inMagma += 1;
      else if (stratum === STRATUM_HELL) inHell += 1;
    } else if (u.faction === UNIT_FACTION_HOSTILE) {
      hostileCount += 1;
    } else if (u.faction === UNIT_FACTION_LIVESTOCK) {
      livestockCount += 1;
    }
  }

  setObs(out, 3, logNorm(citizenCount, 100));
  setObs(out, 4, normRatio(idleCitizens, citizenCount));
  setObs(out, 5, logNorm(hostileCount, 50));
  setObs(out, 6, logNorm(livestockCount, 50));
  setObs(out, 7, normRatio(sumHpRatio, citizenCount));
  setObs(out, 8, normRatio(sumThirst, citizenCount * NEED_MAX));
  setObs(out, 9, normRatio(sumHunger, citizenCount * NEED_MAX));
  setObs(out, 10, normRatio(sumFatigue, citizenCount * NEED_MAX));
  setObs(out, 11, citizenCount > 0 ? clampSigned(sumMoodScore / citizenCount, 100) : 0);
  setObs(out, 12, normRatio(sumStress, citizenCount * 100));
  setObs(out, 13, normRatio(woundedCount, citizenCount));
  setObs(out, 14, normRatio(medicalActiveCount, citizenCount));
  setObs(out, 15, logNorm(moodActiveCount, 10));
  setObs(
    out,
    16,
    citizenCount > 0 ? normRatio(view.depth - 1 - minCitizenZ, Math.max(1, view.depth - 1)) : 0,
  );
  setObs(out, 17, normRatio(inAquifer, citizenCount));
  setObs(out, 18, normRatio(inCaverns, citizenCount));
  setObs(out, 19, normRatio(inMagma, citizenCount));
  setObs(out, 20, normRatio(inHell, citizenCount));

  const unitsById = new Map<number, UnitSnapshot>();
  for (const u of units) {
    unitsById.set(u.id, u);
  }
  const items = view.listItems();
  const itemsById = new Map<number, ItemSnapshot>();
  for (const it of items) {
    itemsById.set(it.id, it);
  }
  const stocks: Record<string, number> = {};
  for (const it of items) {
    if (!isItemRevealed(view, it, itemsById, unitsById, new Set<number>())) continue;
    stocks[it.itemCode] = (stocks[it.itemCode] ?? 0) + it.count;
  }
  for (let i = 0; i < FORTRESS_STOCK_CODES.length; i++) {
    const code = FORTRESS_STOCK_CODES[i];
    if (code !== undefined) {
      setObs(out, 21 + i, logNorm(stocks[code] ?? 0, 500));
    }
  }

  let weaponCount = 0;
  for (const code of MILITARY_WEAPON_CODES) weaponCount += stocks[code] ?? 0;
  let armorCount = 0;
  for (const code of MILITARY_ARMOR_CODES) armorCount += stocks[code] ?? 0;
  setObs(out, 40, logNorm(weaponCount, 50));
  setObs(out, 41, logNorm(armorCount, 80));

  let completeBuildings = 0;
  let plannedReadyBuildings = 0;
  let suspendedBuildings = 0;
  for (const b of view.listBuildings()) {
    if (b.status === BUILDING_STATUS_COMPLETE) completeBuildings += 1;
    else if (b.status === BUILDING_STATUS_PLANNED_READY) plannedReadyBuildings += 1;
    else if (b.status === BUILDING_STATUS_PLANNED_SUSPENDED || b.userSuspended) {
      suspendedBuildings += 1;
    }
  }
  setObs(out, 42, logNorm(completeBuildings, 100));
  setObs(out, 43, logNorm(plannedReadyBuildings, 50));
  setObs(out, 44, logNorm(suspendedBuildings, 50));

  setObs(out, 45, logNorm(view.listStockpiles().length, 32));
  setObs(out, 46, logNorm(view.listZones().length, 64));

  let enabledWorkOrders = 0;
  for (const wo of view.listWorkOrders()) {
    if (wo.enabled) enabledWorkOrders += 1;
  }
  setObs(out, 47, logNorm(enabledWorkOrders, 32));

  setObs(out, 48, logNorm(view.getDesignatedCount(), 500));
  const jobs = view.getJobQueueSummary();
  setObs(out, 49, logNorm(jobs.pendingMining, 200));
  setObs(out, 50, logNorm(jobs.pendingSmoothing, 200));
  setObs(out, 51, logNorm(jobs.unhauledItemCount, 500));

  setObs(out, 52, logNorm(view.getActiveFluidChunkCount(), 64));
  setObs(out, 53, logNorm(view.getActiveTempTileCount(), 256));
  setObs(out, 54, logNorm(view.getActiveAquiferTileCount(), 64));

  let activeRevealedBreaches = 0;
  for (const b of view.listBreachObjectives()) {
    if (b.active && isTileIndexRevealed(view, b.tile)) {
      activeRevealedBreaches += 1;
    }
  }
  setObs(out, 55, logNorm(activeRevealedBreaches, 16));

  const squads = view.listSquads();
  let alertedSquads = 0;
  for (const s of squads) {
    if (s.alerted) alertedSquads += 1;
  }
  setObs(out, 56, logNorm(squads.length, 16));
  setObs(out, 57, normRatio(alertedSquads, squads.length));
  setObs(out, 58, logNorm(view.listRelations().length, 64));
  setObs(out, 59, logNorm(view.listSieges().length, 8));

  const econ = view.getEconomySummary();
  setObs(out, 60, logNorm(econ.fortressTreasury, 10_000));
  setObs(out, 61, logNorm(econ.fortressRenown, 10_000));
  setObs(out, 62, econ.enabled ? 1 : 0);
  setObs(out, 63, logNorm(view.listArtifacts().length, 20));

  return out;
}

function computeCentroidAndSpread(
  units: readonly UnitSnapshot[],
  width: number,
  height: number,
  depth: number,
): { readonly cx: number; readonly cy: number; readonly cz: number; readonly spread: number } {
  if (units.length === 0) return { cx: 0, cy: 0, cz: 0, spread: 0 };
  let sx = 0;
  let sy = 0;
  let sz = 0;
  for (const u of units) {
    sx += u.x;
    sy += u.y;
    sz += u.z;
  }
  const cx = sx / units.length;
  const cy = sy / units.length;
  const cz = sz / units.length;
  let distSum = 0;
  for (const u of units) {
    distSum += Math.hypot(u.x - cx, u.y - cy, u.z - cz);
  }
  const maxSpan = Math.max(1, Math.hypot(width, height, depth));
  return { cx, cy, cz, spread: normRatio(distSum / units.length, maxSpan) };
}

function weaponTierToScore(tier: "CRUDE" | "IRON" | "STEEL"): number {
  switch (tier) {
    case "CRUDE":
      return 0;
    case "IRON":
      return 0.5;
    case "STEEL":
      return 1;
    default:
      return assertNever(tier);
  }
}

function siegePhaseToScore(
  phase: "SCOUT_PROBE" | "ASSAULT_COUNTERPLAY" | "OBJECTIVE_RAID" | "COHESIVE_RETREAT",
): number {
  switch (phase) {
    case "SCOUT_PROBE":
      return 0.25;
    case "ASSAULT_COUNTERPLAY":
      return 0.5;
    case "OBJECTIVE_RAID":
      return 0.75;
    case "COHESIVE_RETREAT":
      return 1;
    default:
      return assertNever(phase);
  }
}

/**
 * Extracts a fixed-shape 48-float skirmish arena observation vector strictly filtered by
 * `view.isTileRevealed` and sorted deterministically by unit ID / distance.
 */
export function extractSkirmishObservation(view: ReadonlyWorldView): Float32Array {
  const out = new Float32Array(SKIRMISH_OBS_DIM);
  const w = Math.max(1, view.width);
  const h = Math.max(1, view.height);
  const d = Math.max(1, view.depth);

  setObs(out, 0, logNorm(view.tick, 100_000));

  const citizens: UnitSnapshot[] = [];
  const hostiles: UnitSnapshot[] = [];
  let livestockCount = 0;
  for (const u of view.listUnits()) {
    if (!view.isTileRevealed(u.x, u.y, u.z)) continue;
    if (u.faction === UNIT_FACTION_CITIZEN) citizens.push(u);
    else if (u.faction === UNIT_FACTION_HOSTILE) hostiles.push(u);
    else if (u.faction === UNIT_FACTION_LIVESTOCK) livestockCount += 1;
  }
  citizens.sort((a, b) => a.id - b.id);
  hostiles.sort((a, b) => a.id - b.id);

  let citizenHp = 0;
  let citizenMaxHp = 0;
  let sumFatigue = 0;
  let sumStress = 0;
  let woundedCount = 0;
  let medicalActiveCount = 0;
  for (const c of citizens) {
    citizenHp += Math.max(0, c.hp);
    citizenMaxHp += Math.max(1, c.maxHp);
    sumFatigue += Math.max(0, c.fatigue);
    sumStress += Math.max(0, c.stress);
    if (c.woundFlags !== 0) woundedCount += 1;
    if (c.medicalState !== 0) medicalActiveCount += 1;
  }

  let hostileHp = 0;
  let hostileMaxHp = 0;
  for (const hUnit of hostiles) {
    hostileHp += Math.max(0, hUnit.hp);
    hostileMaxHp += Math.max(1, hUnit.maxHp);
  }

  setObs(out, 1, logNorm(citizens.length, 64));
  setObs(out, 2, logNorm(hostiles.length, 64));
  setObs(out, 3, logNorm(livestockCount, 64));
  setObs(out, 4, normRatio(citizenHp, citizenMaxHp));
  setObs(out, 5, normRatio(hostileHp, hostileMaxHp));
  setObs(out, 6, normRatio(sumFatigue, citizens.length * NEED_MAX));
  setObs(out, 7, normRatio(sumStress, citizens.length * 100));
  setObs(out, 8, normRatio(woundedCount, citizens.length));
  setObs(out, 9, normRatio(medicalActiveCount, citizens.length));
  setObs(out, 10, normRatio(citizens.length, citizens.length + hostiles.length));

  const squads = view.listSquads();
  let alerted = 0;
  let stationOrKill = 0;
  let totalSquadMembers = 0;
  let holdLine = 0;
  let defendZone = 0;
  let skirmish = 0;
  let pursue = 0;
  for (const s of squads) {
    if (s.alerted) alerted += 1;
    if (s.schedule === "STATION" || s.schedule === "KILL") stationOrKill += 1;
    totalSquadMembers += s.memberIds.length;
    switch (s.leash) {
      case "HOLD_LINE":
        holdLine += 1;
        break;
      case "DEFEND_ZONE":
        defendZone += 1;
        break;
      case "SKIRMISH":
        skirmish += 1;
        break;
      case "PURSUE":
        pursue += 1;
        break;
      default:
        assertNever(s.leash);
    }
  }
  setObs(out, 11, logNorm(squads.length, 8));
  setObs(out, 12, normRatio(alerted, squads.length));
  setObs(out, 13, normRatio(stationOrKill, squads.length));
  setObs(out, 14, logNorm(totalSquadMembers, 40));
  setObs(out, 15, normRatio(holdLine, squads.length));
  setObs(out, 16, normRatio(defendZone, squads.length));
  setObs(out, 17, normRatio(skirmish, squads.length));
  setObs(out, 18, normRatio(pursue, squads.length));

  let activeRevealedBreaches = 0;
  let maxBreachLayer = 0;
  for (const b of view.listBreachObjectives()) {
    if (b.active && isTileIndexRevealed(view, b.tile)) {
      activeRevealedBreaches += 1;
      if (b.layer > maxBreachLayer) maxBreachLayer = b.layer;
    }
  }
  setObs(out, 19, logNorm(activeRevealedBreaches, 8));
  setObs(out, 20, normRatio(maxBreachLayer, STRATUM_HELL));
  setObs(out, 21, logNorm(view.listRelations().length, 32));

  const sieges = view.listSieges();
  let sumMorale = 0;
  let totalCasualties = 0;
  let totalInitial = 0;
  let totalSappers = 0;
  let totalMembers = 0;
  let maxWeaponTier = 0;
  let maxPhase = 0;
  for (const sg of sieges) {
    sumMorale += Math.max(0, sg.morale);
    totalCasualties += Math.max(0, sg.casualties);
    totalInitial += Math.max(0, sg.initialStrength);
    totalSappers += Math.max(0, sg.sapperCount);
    totalMembers += Math.max(0, sg.memberCount);
    const wt = weaponTierToScore(sg.weaponTier);
    if (wt > maxWeaponTier) maxWeaponTier = wt;
    const ph = siegePhaseToScore(sg.phase);
    if (ph > maxPhase) maxPhase = ph;
  }
  setObs(out, 22, logNorm(sieges.length, 8));
  setObs(out, 23, normRatio(sumMorale, sieges.length * 100));
  setObs(out, 24, normRatio(totalCasualties, totalInitial));
  setObs(out, 25, normRatio(totalSappers, totalMembers));
  setObs(out, 26, maxWeaponTier);
  setObs(out, 27, maxPhase);

  const citCentroid = computeCentroidAndSpread(citizens, w, h, d);
  setObs(out, 28, citizens.length > 0 ? normRatio(citCentroid.cx, w) : 0);
  setObs(out, 29, citizens.length > 0 ? normRatio(citCentroid.cy, h) : 0);
  setObs(out, 30, citizens.length > 0 ? normRatio(citCentroid.cz, d) : 0);
  setObs(out, 31, citCentroid.spread);

  const hosCentroid = computeCentroidAndSpread(hostiles, w, h, d);
  setObs(out, 32, hostiles.length > 0 ? normRatio(hosCentroid.cx, w) : 0);
  setObs(out, 33, hostiles.length > 0 ? normRatio(hosCentroid.cy, h) : 0);
  setObs(out, 34, hostiles.length > 0 ? normRatio(hosCentroid.cz, d) : 0);
  setObs(out, 35, hosCentroid.spread);

  if (hostiles.length > 0) {
    const refX = citizens.length > 0 ? citCentroid.cx : 0;
    const refY = citizens.length > 0 ? citCentroid.cy : 0;
    const refZ = citizens.length > 0 ? citCentroid.cz : 0;
    const nearest = [...hostiles].sort((a, b) => {
      const da = (a.x - refX) ** 2 + (a.y - refY) ** 2 + (a.z - refZ) ** 2;
      const db = (b.x - refX) ** 2 + (b.y - refY) ** 2 + (b.z - refZ) ** 2;
      if (da !== db) return da - db;
      return a.id - b.id;
    });
    for (let i = 0; i < 4; i++) {
      const hUnit = nearest[i];
      if (hUnit === undefined) break;
      const base = 36 + i * 3;
      setObs(out, base + 0, clampSigned(hUnit.x - refX, w));
      setObs(out, base + 1, clampSigned(hUnit.y - refY, h));
      setObs(out, base + 2, normRatio(hUnit.hp, Math.max(1, hUnit.maxHp)));
    }
  }

  return out;
}

/**
 * Extracts a fixed-shape 384-float civ diplomacy observation (24 global + 60 x 6 per-node).
 * Strict Fog-of-War: non-fortress node fields come exclusively from `getNodeKnowledge(nodeId)`;
 * undelivered rumors and omniscient world history entries are never exposed.
 */
export function extractCivObservation(civView: ReadonlyCivView): Float32Array {
  const out = new Float32Array(CIV_OBS_DIM);
  const day = civView.day;

  setObs(out, 0, logNorm(day, 3650));
  switch (civView.season) {
    case "SPRING":
      setObs(out, 1, 1);
      break;
    case "SUMMER":
      setObs(out, 2, 1);
      break;
    case "AUTUMN":
      setObs(out, 3, 1);
      break;
    case "WINTER":
      setObs(out, 4, 1);
      break;
    default:
      assertNever(civView.season);
  }

  const attitudes = civView.listAttitudeModifiers();
  const treaties = civView.listTreaties();
  const proposals = civView.listPendingProposals();

  for (let i = 0; i < CIV_DIPLOMACY_FACTIONS.length; i++) {
    const fid = CIV_DIPLOMACY_FACTIONS[i];
    if (fid === undefined) continue;
    let attitude = 0;
    for (const m of attitudes) {
      if (m.factionId === fid && m.expiresDay >= day) attitude += m.delta;
    }
    let factionTreaties = 0;
    for (const t of treaties) {
      if (t.factionId === fid) factionTreaties += 1;
    }
    let factionProposals = 0;
    for (const p of proposals) {
      if (p.factionId === fid) factionProposals += 1;
    }
    const base = 5 + i * 3;
    setObs(out, base + 0, clampSigned(attitude, 100));
    setObs(out, base + 1, logNorm(factionTreaties, 8));
    setObs(out, base + 2, logNorm(factionProposals, 8));
  }

  const sortedNodes = [...civView.listNodes()].sort((a, b) => a.id - b.id);
  let reportedNodeCount = 0;
  for (let slot = 0; slot < Math.min(CIV_MAX_OBS_NODES, sortedNodes.length); slot++) {
    const n = sortedNodes[slot];
    if (n === undefined) continue;
    const isFortress = n.id === civView.fortressNodeId;
    const k = isFortress ? null : civView.getNodeKnowledge(n.id);
    const hasKnowledge = isFortress || k !== null;
    if (hasKnowledge) reportedNodeCount += 1;

    const base = CIV_GLOBAL_OBS_FEATURES + slot * CIV_NODE_OBS_FEATURES;
    setObs(out, base + 0, 1);
    setObs(out, base + 1, hasKnowledge ? 1 : 0);
    if (isFortress) {
      setObs(out, base + 2, normRatio(n.factionId, 5));
      setObs(out, base + 3, normRatio(n.kind, 13));
      setObs(out, base + 4, logNorm(n.pop, 10_000));
      setObs(out, base + 5, normRatio(n.unrest, 1000));
    } else if (k !== null) {
      setObs(out, base + 2, normRatio(k.knownFactionId, 5));
      setObs(out, base + 3, normRatio(k.knownKind, 13));
      setObs(out, base + 4, logNorm(k.knownPop, 10_000));
      setObs(out, base + 5, normRatio(k.knownUnrest, 1000));
    }
  }

  const fortressNodeId = civView.fortressNodeId;
  const visibleArmies = civView.listArmies().filter((a) => a.beaconWarned).length;
  const visibleCaravans = civView
    .listCaravans()
    .filter((c) => c.originNodeId === fortressNodeId || c.targetNodeId === fortressNodeId).length;
  setObs(out, 17, logNorm(visibleArmies, 20));
  setObs(out, 18, logNorm(visibleCaravans, 20));
  setObs(out, 19, logNorm(civView.listExpeditions().length, 20));
  setObs(out, 20, logNorm(reportedNodeCount, CIV_MAX_OBS_NODES));
  setObs(out, 21, logNorm(civView.listBeaconWarnings().length, 20));
  setObs(out, 22, logNorm(civView.getDomesticDemand().fortressRenown, 10_000));
  setObs(out, 23, logNorm(treaties.length, 16));

  return out;
}

export function encodeObservationPayload(
  kind: ObservationKind,
  tick: number,
  obs: Float32Array,
  rawsHash?: string,
): ObservationPayload {
  const expectedDim = getObservationDim(kind);
  if (!(obs instanceof Float32Array)) {
    throw new Error("Observation must be a Float32Array");
  }
  if (obs.length !== expectedDim) {
    throw new Error(
      `Observation dim mismatch for "${kind}": expected ${expectedDim}, got ${obs.length}`,
    );
  }
  if (!Number.isFinite(tick) || tick < 0) {
    throw new Error(`Observation tick must be a finite non-negative number, got ${String(tick)}`);
  }
  const values: number[] = new Array<number>(expectedDim);
  for (let i = 0; i < expectedDim; i++) {
    const v = obs[i];
    if (v === undefined || !Number.isFinite(v)) {
      throw new Error(`Observation value at index ${i} is not finite`);
    }
    values[i] = cleanFloat(v);
  }
  return {
    kind,
    dim: expectedDim,
    tick,
    ...(rawsHash !== undefined ? { rawsHash } : {}),
    values,
  };
}

export function decodeObservationPayload(raw: unknown): Float32Array {
  if (!isRecord(raw)) {
    throw new Error("ObservationPayload must be a plain object");
  }
  const kind = raw["kind"];
  if (!isObservationKind(kind)) {
    throw new Error(`Invalid observation kind: ${String(kind)}`);
  }
  const expectedDim = getObservationDim(kind);
  const dim = raw["dim"];
  if (dim !== expectedDim) {
    throw new Error(
      `ObservationPayload dim mismatch for "${kind}": expected ${expectedDim}, got ${String(dim)}`,
    );
  }
  const tick = raw["tick"];
  if (typeof tick !== "number" || !Number.isFinite(tick) || tick < 0) {
    throw new Error(`Invalid ObservationPayload tick: ${String(tick)}`);
  }
  const rawsHash = raw["rawsHash"];
  if (rawsHash !== undefined && typeof rawsHash !== "string") {
    throw new Error("ObservationPayload rawsHash must be a string when present");
  }
  const values = raw["values"];
  if (!Array.isArray(values)) {
    throw new Error("ObservationPayload values must be a JSON array");
  }
  if (values.length !== expectedDim) {
    throw new Error(
      `ObservationPayload values length mismatch for "${kind}": expected ${expectedDim}, got ${values.length}`,
    );
  }
  const out = new Float32Array(expectedDim);
  for (let i = 0; i < expectedDim; i++) {
    const v = values[i];
    if (typeof v !== "number" || !Number.isFinite(v)) {
      throw new Error(`ObservationPayload value at index ${i} must be a finite number`);
    }
    out[i] = cleanFloat(v);
  }
  return out;
}

function validateEmittedCommands(rawCommands: readonly Command[]): Command[] {
  const validated: Command[] = [];
  for (const cmd of rawCommands) {
    validated.push(validateCommand(cmd));
  }
  return validated;
}

export function createGovernorRunner(
  governor: GovernorPlugin,
  options?: GovernorRunnerOptions,
): GovernorRunner {
  const macroInterval = validateMacroInterval(options?.macroInterval ?? governor.macroInterval);
  const includeSkirmishObs = options?.includeSkirmishObs ?? false;
  const includeCivObs = options?.includeCivObs ?? true;

  let macroTickCount = 0;
  let commandsEmitted = 0;
  let lastMacroTick = -1;

  return {
    governor,
    macroInterval,
    tick(
      view: ReadonlyWorldView,
      events: readonly TickEvent[],
      civView?: ReadonlyCivView,
    ): Command[] {
      const emitted: Command[] = [];

      if (governor.onEvent !== undefined) {
        for (const ev of events) {
          const evCmds = governor.onEvent(ev, view);
          const valid = validateEmittedCommands(evCmds);
          for (const c of valid) emitted.push(c);
        }
      }

      if (view.tick % macroInterval === 0) {
        let macroCmds: readonly Command[] = [];
        if (governor.onMacroTick !== undefined) {
          const observation = extractFortressObservation(view);
          const skirmishObservation = includeSkirmishObs
            ? extractSkirmishObservation(view)
            : undefined;
          const civObservation =
            civView !== undefined && includeCivObs ? extractCivObservation(civView) : undefined;
          const ctx: GovernorTickContext = {
            view,
            observation,
            ...(civView !== undefined ? { civView } : {}),
            ...(skirmishObservation !== undefined ? { skirmishObservation } : {}),
            ...(civObservation !== undefined ? { civObservation } : {}),
          };
          macroCmds = governor.onMacroTick(ctx);
        } else if (governor.onTick !== undefined) {
          macroCmds = governor.onTick(view);
        }
        const valid = validateEmittedCommands(macroCmds);
        for (const c of valid) emitted.push(c);
        macroTickCount += 1;
        lastMacroTick = view.tick;
      }

      commandsEmitted += emitted.length;
      return emitted;
    },
    reset(): void {
      macroTickCount = 0;
      commandsEmitted = 0;
      lastMacroTick = -1;
      governor.reset?.();
    },
    getStats(): GovernorRunnerStats {
      return {
        macroTickCount,
        commandsEmitted,
        lastMacroTick,
      };
    },
  };
}

function selectObservationForKind(
  kind: ObservationKind,
  view: ReadonlyWorldView,
  civView?: ReadonlyCivView,
  precomputed?: {
    readonly fortress?: Float32Array;
    readonly skirmish?: Float32Array;
    readonly civ?: Float32Array;
  },
): Float32Array {
  switch (kind) {
    case "fortress":
      return precomputed?.fortress ?? extractFortressObservation(view);
    case "skirmish":
      return precomputed?.skirmish ?? extractSkirmishObservation(view);
    case "civ":
      if (precomputed?.civ !== undefined) return precomputed.civ;
      if (civView === undefined) {
        throw new Error('EXTERNAL_POLICY with observationKind "civ" requires civView');
      }
      return extractCivObservation(civView);
    default:
      return assertNever(kind);
  }
}

export function createExternalPolicyGovernor(
  adapter: SyncExternalPolicyAdapter,
  options?: { readonly macroInterval?: number },
): GovernorPlugin {
  const macroInterval = validateMacroInterval(
    options?.macroInterval ?? DEFAULT_GOVERNOR_MACRO_INTERVAL,
  );
  const kind: ObservationKind = adapter.observationKind ?? "fortress";

  return {
    name: adapter.name,
    archetype: "EXTERNAL_POLICY",
    tickInterval: macroInterval,
    macroInterval,
    ...(adapter.version !== undefined ? { version: adapter.version } : {}),
    onMacroTick(ctx: GovernorTickContext): readonly Command[] {
      const precomputed: {
        readonly fortress?: Float32Array;
        readonly skirmish?: Float32Array;
        readonly civ?: Float32Array;
      } = {
        fortress: ctx.observation,
        ...(ctx.skirmishObservation !== undefined ? { skirmish: ctx.skirmishObservation } : {}),
        ...(ctx.civObservation !== undefined ? { civ: ctx.civObservation } : {}),
      };
      const observation = selectObservationForKind(kind, ctx.view, ctx.civView, precomputed);
      const req: PolicyInferenceRequest = {
        kind,
        tick: ctx.view.tick,
        dim: observation.length,
        observation,
        rawsHash: computeRawsHash(ctx.view.raws),
      };
      const result = adapter.infer(req);
      return validateEmittedCommands(result.commands);
    },
    reset(): void {
      adapter.reset?.();
    },
  };
}

export async function stepExternalPolicyAsync(
  adapter: ExternalPolicyAdapter,
  view: ReadonlyWorldView,
  civView?: ReadonlyCivView,
): Promise<Command[]> {
  const kind: ObservationKind = adapter.observationKind ?? "fortress";
  const observation = selectObservationForKind(kind, view, civView);
  const req: PolicyInferenceRequest = {
    kind,
    tick: view.tick,
    dim: observation.length,
    observation,
    rawsHash: computeRawsHash(view.raws),
  };
  const result = await adapter.infer(req);
  return validateEmittedCommands(result.commands);
}
