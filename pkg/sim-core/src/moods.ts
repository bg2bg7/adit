import {
  asBuildingId,
  asItemTypeId,
  asMaterialId,
  asTileIndex,
  asUnitId,
  asWorkshopTypeId,
  getItemTypeDef,
  getMaterialDef,
  getWorkshopTypeDef,
  type ItemId,
  type MaterialId,
  type UnitId,
} from "@adit/raws";
import { RESTRICTED_SHOP_MASK, TICKS_PER_DAY } from "./economy";
import { nextInt, type PrngState } from "./prng";
import type { WorldState } from "./sim";
import { getU8, getU16 } from "./soa/access";
import { BuildingStatus } from "./stores/buildings";
import { getStockpileAtTile, isStockpileForExport } from "./stores/stockpiles";
import { getItemLocationKind, getItemLocationTarget, LocationKind } from "./tables/placement";

export const THOUGHT_RING_CAPACITY = 8;

export const ThoughtKind = {
  NONE: 0,
  SLEPT_ON_FLOOR: 1,
  SLEPT_COMMUNAL: 2,
  SLEPT_OWN_BEDROOM: 3,
  SLEPT_LUXURY_BEDROOM: 4,
  ATE_DINING_HALL: 5,
  ATE_LAVISH_ROAST: 6,
  BOUGHT_LUXURY: 7,
  TAVERN_ROUND: 8,
  TEMPLE_PRAYER: 9,
  GUILD_FELLOWSHIP: 10,
  COMBAT_TRAUMA: 11,
  WITNESSED_DEATH: 12,
  UNMET_THIRST: 13,
  UNMET_HUNGER: 14,
  UNMET_FATIGUE: 15,
  CRAFTED_ARTIFACT: 16,
  ADMIRED_TREASURY: 17,
  LOST_LEASE: 18,
  GRIEF_FAMILY: 19,
  GRIEF_FRIEND: 20,
  GRIEF_PARTNER: 21,
  RESCUED_BY_ALLY: 22,
  RESCUED_ALLY: 23,
  SEASONAL_FESTIVAL: 24,
  BONDED_FRIEND: 25,
  SPORE_SICKNESS: 26,
  DRANK_FOUL_WATER: 27,
  CAVE_IN_SHOCK: 28,
  SUFFOCATING: 29,
  UNBURIED_DEAD_TENET: 30,
  FUNERAL_PEACE: 31,
  HONORED_FORGE: 32,
  PRIEST_COUNSELED: 33,
  SQUAD_BLESSED: 34,
  FINED: 35,
} as const;
export type ThoughtKind = (typeof ThoughtKind)[keyof typeof ThoughtKind];

export const MoodState = {
  NONE: 0,
  FELL_MOOD: 1,
  CRAFTING_ARTIFACT: 2,
} as const;
export type MoodState = (typeof MoodState)[keyof typeof MoodState];

export interface ThoughtStore {
  capacity: number;
  kind: Uint8Array;
  delta: Int16Array;
  ticksRemaining: Uint16Array;
  writeCursor: Uint8Array;
}

export interface ArtifactEntry {
  readonly id: number;
  readonly name: string;
  readonly itemId: ItemId;
  readonly creatorUnitId: UnitId;
  readonly materialId: MaterialId;
  readonly createdTick: number;
  readonly renownValue: number;
}

export interface MoodAndArtifactStore {
  readonly requestsByUnit: Map<UnitId, string[]>;
  nextArtifactId: number;
  readonly artifacts: ArtifactEntry[];
}

export function createThoughtStore(initialUnitCapacity = 64): ThoughtStore {
  return {
    capacity: initialUnitCapacity,
    kind: new Uint8Array(initialUnitCapacity * THOUGHT_RING_CAPACITY),
    delta: new Int16Array(initialUnitCapacity * THOUGHT_RING_CAPACITY),
    ticksRemaining: new Uint16Array(initialUnitCapacity * THOUGHT_RING_CAPACITY),
    writeCursor: new Uint8Array(initialUnitCapacity),
  };
}

export function ensureThoughtCapacity(store: ThoughtStore, minUnitCap: number): void {
  if (minUnitCap <= store.capacity) return;
  let nextCap = store.capacity;
  while (nextCap < minUnitCap) nextCap *= 2;

  const nextKind = new Uint8Array(nextCap * THOUGHT_RING_CAPACITY);
  const nextDelta = new Int16Array(nextCap * THOUGHT_RING_CAPACITY);
  const nextTicks = new Uint16Array(nextCap * THOUGHT_RING_CAPACITY);
  const nextCursor = new Uint8Array(nextCap);

  nextKind.set(store.kind);
  nextDelta.set(store.delta);
  nextTicks.set(store.ticksRemaining);
  nextCursor.set(store.writeCursor);

  store.capacity = nextCap;
  store.kind = nextKind;
  store.delta = nextDelta;
  store.ticksRemaining = nextTicks;
  store.writeCursor = nextCursor;
}

export function createMoodAndArtifactStore(): MoodAndArtifactStore {
  return {
    requestsByUnit: new Map<UnitId, string[]>(),
    nextArtifactId: 1,
    artifacts: [],
  };
}

function recomputeMoodScore(world: WorldState, unitId: UnitId): number {
  const base = unitId * THOUGHT_RING_CAPACITY;
  const ts = world.thoughts;
  let sum = 0;
  for (let i = 0; i < THOUGHT_RING_CAPACITY; i++) {
    if ((ts.ticksRemaining[base + i] ?? 0) > 0) {
      sum += ts.delta[base + i] ?? 0;
    }
  }
  world.units.columns.moodScore[unitId] = sum;
  return sum;
}

export function recordThought(
  world: WorldState,
  unitId: UnitId,
  kind: ThoughtKind,
  delta: number,
  durationTicks = 1600,
): void {
  const uc = world.units.columns;
  if (unitId <= 0 || unitId >= world.units.nextId) return;
  if (getU8(uc.alive, unitId) === 0 || getU8(uc.faction, unitId) !== 0) return;

  ensureThoughtCapacity(world.thoughts, unitId + 1);
  const ts = world.thoughts;
  const base = unitId * THOUGHT_RING_CAPACITY;
  const clampedDur = Math.max(1, Math.min(65535, durationTicks | 0));
  const clampedDelta = Math.max(-32768, Math.min(32767, delta | 0));

  for (let i = 0; i < THOUGHT_RING_CAPACITY; i++) {
    if ((ts.kind[base + i] ?? 0) === kind && (ts.ticksRemaining[base + i] ?? 0) > 0) {
      ts.delta[base + i] = clampedDelta;
      ts.ticksRemaining[base + i] = clampedDur;
      recomputeMoodScore(world, unitId);
      return;
    }
  }

  const cursor = ts.writeCursor[unitId] ?? 0;
  ts.kind[base + cursor] = kind;
  ts.delta[base + cursor] = clampedDelta;
  ts.ticksRemaining[base + cursor] = clampedDur;
  ts.writeCursor[unitId] = (cursor + 1) & (THOUGHT_RING_CAPACITY - 1);
  recomputeMoodScore(world, unitId);
}

export function clearUnitThoughtsByKinds(
  world: WorldState,
  unitId: UnitId,
  kinds: readonly ThoughtKind[],
): number {
  if (unitId <= 0 || unitId >= world.units.nextId) return 0;
  if (unitId >= world.thoughts.capacity) return 0;
  const ts = world.thoughts;
  const base = unitId * THOUGHT_RING_CAPACITY;
  let cleared = 0;
  for (let i = 0; i < THOUGHT_RING_CAPACITY; i++) {
    const k = (ts.kind[base + i] ?? 0) as ThoughtKind;
    if ((ts.ticksRemaining[base + i] ?? 0) > 0 && kinds.includes(k)) {
      ts.kind[base + i] = ThoughtKind.NONE;
      ts.delta[base + i] = 0;
      ts.ticksRemaining[base + i] = 0;
      cleared++;
    }
  }
  if (cleared > 0) {
    recomputeMoodScore(world, unitId);
  }
  return cleared;
}

export function stepThoughtsAndStress(world: WorldState): void {
  if (world.tick % 16 !== 0) return;
  const uc = world.units.columns;
  const ts = world.thoughts;

  for (let rawId = 1; rawId < world.units.nextId; rawId++) {
    const uId = asUnitId(rawId);
    if (getU8(uc.alive, uId) === 0 || getU8(uc.faction, uId) !== 0) continue;

    const base = uId * THOUGHT_RING_CAPACITY;
    let sum = 0;
    for (let i = 0; i < THOUGHT_RING_CAPACITY; i++) {
      const rem = ts.ticksRemaining[base + i] ?? 0;
      if (rem === 0) continue;
      if (rem <= 16) {
        ts.ticksRemaining[base + i] = 0;
        ts.kind[base + i] = ThoughtKind.NONE;
        ts.delta[base + i] = 0;
      } else {
        ts.ticksRemaining[base + i] = rem - 16;
        sum += ts.delta[base + i] ?? 0;
      }
    }
    uc.moodScore[uId] = sum;

    const stress = getU16(uc.stress, uId);
    if (sum > 0) {
      uc.stress[uId] = Math.max(0, stress - (1 + Math.floor(sum / 12)));
    } else if (sum < 0) {
      uc.stress[uId] = Math.min(1000, stress + (1 + Math.floor(-sum / 12)));
    }
  }
}

export function itemMatchesMoodTag(world: WorldState, itemId: ItemId, tag: string): boolean {
  if (getU8(world.items.columns.alive, itemId) === 0) return false;
  if ((getU8(world.items.columns.stockFlags, itemId) & RESTRICTED_SHOP_MASK) !== 0) return false;
  if (getItemLocationKind(world.placement, itemId) === LocationKind.ON_TILE) {
    const spId = getStockpileAtTile(
      world.stockpiles,
      asTileIndex(getItemLocationTarget(world.placement, itemId)),
    );
    if (isStockpileForExport(world.stockpiles, spId)) return false;
  }

  const itemTypeId = asItemTypeId(getU16(world.items.columns.itemTypeId, itemId));
  const matId = asMaterialId(getU16(world.items.columns.materialId, itemId));
  const itemDef = getItemTypeDef(world.raws, itemTypeId);
  const matDef = getMaterialDef(world.raws, matId);

  if (itemDef.tags.includes(tag)) return true;
  if (matDef.materialClass === tag || matDef.code === tag) return true;
  if (
    tag === "STONE" &&
    (matDef.materialClass === "IGNEOUS" ||
      matDef.materialClass === "FLUX" ||
      matDef.materialClass === "SEDIMENTARY" ||
      matDef.materialClass === "OBSIDIAN")
  ) {
    return true;
  }
  return false;
}

const DEFAULT_MOOD_TAGS = ["STONE", "WOOD", "METAL", "GEM", "CLOTH", "GLASS"] as const;

export function triggerUnitStrangeMood(
  world: WorldState,
  unitId: UnitId,
  customTags: readonly string[] | undefined,
  cancelActiveJobFn: (unitId: UnitId) => void,
): boolean {
  const uc = world.units.columns;
  if (unitId <= 0 || unitId >= world.units.nextId) return false;
  if (getU8(uc.alive, unitId) === 0 || getU8(uc.faction, unitId) !== 0) return false;
  if ((getU8(uc.moodState, unitId) as MoodState) !== MoodState.NONE) return false;

  cancelActiveJobFn(unitId);

  const tags: string[] = [];
  if (customTags !== undefined && customTags.length > 0) {
    for (let i = 0; i < Math.min(3, customTags.length); i++) {
      const t = customTags[i];
      if (t !== undefined && t.length > 0) tags.push(t);
    }
  }
  if (tags.length === 0) {
    const count = 2 + nextInt(world.prng, 2);
    const pool = [...DEFAULT_MOOD_TAGS];
    for (let i = 0; i < count && pool.length > 0; i++) {
      const idx = nextInt(world.prng, pool.length);
      const picked = pool.splice(idx, 1)[0];
      if (picked !== undefined) tags.push(picked);
    }
  }

  world.moods.requestsByUnit.set(unitId, tags);
  uc.moodState[unitId] = MoodState.FELL_MOOD;
  return true;
}

export function stepOrganicStrangeMoods(
  world: WorldState,
  cancelActiveJobFn: (unitId: UnitId) => void,
): void {
  if (world.tick < TICKS_PER_DAY * 3 || world.tick % TICKS_PER_DAY !== 0) return;
  const uc = world.units.columns;
  const eligible: UnitId[] = [];
  let citizenCount = 0;
  for (let rawId = 1; rawId < world.units.nextId; rawId++) {
    const uId = asUnitId(rawId);
    if (getU8(uc.alive, uId) === 0 || getU8(uc.faction, uId) !== 0) continue;
    citizenCount++;
    if ((getU8(uc.moodState, uId) as MoodState) !== MoodState.NONE) return;
    if (getU8(uc.hadMood, uId) === 0) {
      eligible.push(uId);
    }
  }
  if (citizenCount < 7 || eligible.length === 0) return;
  if (nextInt(world.prng, 4) !== 0) return;

  // Require at least one completed WORKSHOP.
  let hasWorkshop = false;
  const bc = world.buildings.columns;
  for (let rawB = 1; rawB < world.buildings.nextId; rawB++) {
    const bId = asBuildingId(rawB);
    if (getU8(bc.alive, bId) === 0 || getU8(bc.status, bId) !== BuildingStatus.COMPLETE) {
      continue;
    }
    const wsId = asWorkshopTypeId(getU16(bc.workshopTypeId, bId));
    if (getWorkshopTypeDef(world.raws, wsId).kind === "WORKSHOP") {
      hasWorkshop = true;
      break;
    }
  }
  if (!hasWorkshop) return;

  // Pick up to 2 tags currently present in alive unrestricted items.
  const availableTags: string[] = [];
  for (const tag of DEFAULT_MOOD_TAGS) {
    let found = false;
    for (let rawItem = 1; rawItem < world.items.nextId; rawItem++) {
      const itId = rawItem as ItemId;
      if (itemMatchesMoodTag(world, itId, tag)) {
        found = true;
        break;
      }
    }
    if (found) availableTags.push(tag);
  }
  if (availableTags.length < 2) return;

  const chosenTags: string[] = [];
  for (let i = 0; i < 2; i++) {
    const idx = nextInt(world.prng, availableTags.length);
    const t = availableTags.splice(idx, 1)[0];
    if (t !== undefined) chosenTags.push(t);
  }
  const chosenUnit = eligible[nextInt(world.prng, eligible.length)];
  if (chosenUnit !== undefined) {
    triggerUnitStrangeMood(world, chosenUnit, chosenTags, cancelActiveJobFn);
  }
}

const ART_PREFIXES = ["Iron", "Deep", "Bright", "Gilded", "Ashen", "Storm", "Elder", "Hearth"];
const ART_ROOTS = ["Oath", "Anvil", "Crown", "Chalice", "Spire", "Echo", "Crest", "Lantern"];
const ART_TITLES = ["of Dawn", "of the Deep", "of Valor", "of Stone", "of Sparks", "of Memory"];

export function generateArtifactName(prng: PrngState): string {
  const p = ART_PREFIXES[nextInt(prng, ART_PREFIXES.length)] ?? "Deep";
  const r = ART_ROOTS[nextInt(prng, ART_ROOTS.length)] ?? "Anvil";
  const t = ART_TITLES[nextInt(prng, ART_TITLES.length)] ?? "of Stone";
  return `${p}${r.toLowerCase()} ${t}`;
}
