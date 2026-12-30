import { asUnitId, NO_SQUAD, NO_UNIT, type SquadId, type UnitId } from "@adit/raws";
import type { ReadonlyWorldState, WorldState } from "./sim";
import { getU8, getU16, getU32 } from "./soa/access";
import { getRelationsForActor } from "./tables/relations";

export const MAX_SOCIAL_FAMILY = 2;
export const MAX_SOCIAL_FRIENDS = 4;
export const MAX_SOCIAL_RIVALS = 2;

export interface SocialStore {
  capacity: number;
  family: Uint32Array;
  friends: Uint32Array;
  friendStrength: Uint8Array;
  rivals: Uint32Array;
}

export interface UnitSocialSnapshot {
  readonly family: readonly UnitId[];
  readonly friends: readonly UnitId[];
  readonly rivals: readonly UnitId[];
  readonly partners: readonly UnitId[];
}

export function createSocialStore(initialUnitCapacity = 64): SocialStore {
  return {
    capacity: initialUnitCapacity,
    family: new Uint32Array(initialUnitCapacity * MAX_SOCIAL_FAMILY),
    friends: new Uint32Array(initialUnitCapacity * MAX_SOCIAL_FRIENDS),
    friendStrength: new Uint8Array(initialUnitCapacity * MAX_SOCIAL_FRIENDS),
    rivals: new Uint32Array(initialUnitCapacity * MAX_SOCIAL_RIVALS),
  };
}

export function ensureSocialCapacity(store: SocialStore, minUnitCap: number): void {
  if (minUnitCap <= store.capacity) return;
  let nextCap = store.capacity;
  while (nextCap < minUnitCap) nextCap *= 2;

  const nextFamily = new Uint32Array(nextCap * MAX_SOCIAL_FAMILY);
  const nextFriends = new Uint32Array(nextCap * MAX_SOCIAL_FRIENDS);
  const nextFriendStrength = new Uint8Array(nextCap * MAX_SOCIAL_FRIENDS);
  const nextRivals = new Uint32Array(nextCap * MAX_SOCIAL_RIVALS);

  nextFamily.set(store.family);
  nextFriends.set(store.friends);
  nextFriendStrength.set(store.friendStrength);
  nextRivals.set(store.rivals);

  store.capacity = nextCap;
  store.family = nextFamily;
  store.friends = nextFriends;
  store.friendStrength = nextFriendStrength;
  store.rivals = nextRivals;
}

function isAliveCitizen(world: ReadonlyWorldState, unitId: UnitId): boolean {
  if (unitId <= NO_UNIT || unitId >= world.units.nextId) return false;
  return (
    getU8(world.units.columns.alive, unitId) === 1 &&
    getU8(world.units.columns.faction, unitId) === 0
  );
}

function removeSlotEntry(arr: Uint32Array, unitId: UnitId, stride: number, targetId: UnitId): void {
  const base = unitId * stride;
  for (let i = 0; i < stride; i++) {
    if (getU32(arr, base + i) === targetId) {
      arr[base + i] = NO_UNIT;
    }
  }
}

function removeFriendSlotEntry(store: SocialStore, unitId: UnitId, targetId: UnitId): void {
  const base = unitId * MAX_SOCIAL_FRIENDS;
  for (let i = 0; i < MAX_SOCIAL_FRIENDS; i++) {
    if (getU32(store.friends, base + i) === targetId) {
      store.friends[base + i] = NO_UNIT;
      store.friendStrength[base + i] = 0;
    }
  }
}

function insertFamilyOneWay(store: SocialStore, unitId: UnitId, targetId: UnitId): boolean {
  removeSlotEntry(store.rivals, unitId, MAX_SOCIAL_RIVALS, targetId);
  const base = unitId * MAX_SOCIAL_FAMILY;
  let emptySlot = -1;
  for (let i = 0; i < MAX_SOCIAL_FAMILY; i++) {
    const existing = getU32(store.family, base + i);
    if (existing === targetId) return true;
    if (existing === NO_UNIT && emptySlot === -1) emptySlot = i;
  }
  if (emptySlot === -1) return false;
  store.family[base + emptySlot] = targetId;
  return true;
}

function insertFriendOneWay(
  store: SocialStore,
  unitId: UnitId,
  targetId: UnitId,
  strengthDelta: number,
): boolean {
  removeSlotEntry(store.rivals, unitId, MAX_SOCIAL_RIVALS, targetId);
  const base = unitId * MAX_SOCIAL_FRIENDS;
  const clampedDelta = Math.max(1, Math.min(100, Math.floor(strengthDelta)));
  let emptySlot = -1;
  let weakestSlot = -1;
  let weakestStrength = 101;
  for (let i = 0; i < MAX_SOCIAL_FRIENDS; i++) {
    const existing = getU32(store.friends, base + i);
    if (existing === targetId) {
      const prev = getU8(store.friendStrength, base + i);
      store.friendStrength[base + i] = Math.min(100, prev + clampedDelta);
      return true;
    }
    if (existing === NO_UNIT && emptySlot === -1) {
      emptySlot = i;
    } else if (existing !== NO_UNIT) {
      const str = getU8(store.friendStrength, base + i);
      if (str < weakestStrength) {
        weakestStrength = str;
        weakestSlot = i;
      }
    }
  }
  if (emptySlot !== -1) {
    store.friends[base + emptySlot] = targetId;
    store.friendStrength[base + emptySlot] = clampedDelta;
    return true;
  }
  if (weakestSlot !== -1 && clampedDelta > weakestStrength) {
    const displaced = asUnitId(getU32(store.friends, base + weakestSlot));
    store.friends[base + weakestSlot] = targetId;
    store.friendStrength[base + weakestSlot] = clampedDelta;
    if (displaced > NO_UNIT) {
      removeFriendSlotEntry(store, displaced, unitId);
    }
    return true;
  }
  return false;
}

function insertRivalOneWay(store: SocialStore, unitId: UnitId, targetId: UnitId): boolean {
  removeFriendSlotEntry(store, unitId, targetId);
  const base = unitId * MAX_SOCIAL_RIVALS;
  let emptySlot = -1;
  for (let i = 0; i < MAX_SOCIAL_RIVALS; i++) {
    const existing = getU32(store.rivals, base + i);
    if (existing === targetId) return true;
    if (existing === NO_UNIT && emptySlot === -1) emptySlot = i;
  }
  if (emptySlot === -1) {
    const displaced = asUnitId(getU32(store.rivals, base));
    store.rivals[base] = targetId;
    if (displaced > NO_UNIT) {
      removeSlotEntry(store.rivals, displaced, MAX_SOCIAL_RIVALS, unitId);
    }
    return true;
  }
  store.rivals[base + emptySlot] = targetId;
  return true;
}

function canInsertFamilyOneWay(store: SocialStore, unitId: UnitId, targetId: UnitId): boolean {
  const base = unitId * MAX_SOCIAL_FAMILY;
  for (let i = 0; i < MAX_SOCIAL_FAMILY; i++) {
    const existing = getU32(store.family, base + i);
    if (existing === targetId || existing === NO_UNIT) return true;
  }
  return false;
}

function canInsertFriendOneWay(
  store: SocialStore,
  unitId: UnitId,
  targetId: UnitId,
  clampedDelta: number,
): boolean {
  const base = unitId * MAX_SOCIAL_FRIENDS;
  let weakestStrength = 101;
  for (let i = 0; i < MAX_SOCIAL_FRIENDS; i++) {
    const existing = getU32(store.friends, base + i);
    if (existing === targetId || existing === NO_UNIT) return true;
    const str = getU8(store.friendStrength, base + i);
    if (str < weakestStrength) weakestStrength = str;
  }
  return clampedDelta > weakestStrength;
}

export function addFamilyBond(world: WorldState, a: UnitId, b: UnitId): boolean {
  if (a === b || !isAliveCitizen(world, a) || !isAliveCitizen(world, b)) return false;
  ensureSocialCapacity(world.social, Math.max(a, b) + 1);
  if (!canInsertFamilyOneWay(world.social, a, b) || !canInsertFamilyOneWay(world.social, b, a)) {
    return false;
  }
  const okA = insertFamilyOneWay(world.social, a, b);
  if (!okA) return false;
  const okB = insertFamilyOneWay(world.social, b, a);
  if (!okB) {
    removeSlotEntry(world.social.family, a, MAX_SOCIAL_FAMILY, b);
    return false;
  }
  return true;
}

export function addFriendBond(
  world: WorldState,
  a: UnitId,
  b: UnitId,
  strengthDelta = 15,
): boolean {
  if (a === b || !isAliveCitizen(world, a) || !isAliveCitizen(world, b)) return false;
  if (!Number.isFinite(strengthDelta)) return false;
  ensureSocialCapacity(world.social, Math.max(a, b) + 1);
  const clampedDelta = Math.max(1, Math.min(100, Math.floor(strengthDelta)));
  if (
    !canInsertFriendOneWay(world.social, a, b, clampedDelta) ||
    !canInsertFriendOneWay(world.social, b, a, clampedDelta)
  ) {
    return false;
  }
  const okA = insertFriendOneWay(world.social, a, b, clampedDelta);
  if (!okA) return false;
  const okB = insertFriendOneWay(world.social, b, a, clampedDelta);
  if (!okB) {
    removeFriendSlotEntry(world.social, a, b);
    return false;
  }
  return true;
}

export function addRivalBond(world: WorldState, a: UnitId, b: UnitId): boolean {
  if (a === b || !isAliveCitizen(world, a) || !isAliveCitizen(world, b)) return false;
  ensureSocialCapacity(world.social, Math.max(a, b) + 1);
  const okA = insertRivalOneWay(world.social, a, b);
  const okB = insertRivalOneWay(world.social, b, a);
  return okA && okB;
}

export function removeUnitFromSocialGraph(world: WorldState, unitId: UnitId): void {
  const store = world.social;
  if (unitId > NO_UNIT && unitId < store.capacity) {
    const fBase = unitId * MAX_SOCIAL_FAMILY;
    for (let i = 0; i < MAX_SOCIAL_FAMILY; i++) store.family[fBase + i] = NO_UNIT;
    const frBase = unitId * MAX_SOCIAL_FRIENDS;
    for (let i = 0; i < MAX_SOCIAL_FRIENDS; i++) {
      store.friends[frBase + i] = NO_UNIT;
      store.friendStrength[frBase + i] = 0;
    }
    const rBase = unitId * MAX_SOCIAL_RIVALS;
    for (let i = 0; i < MAX_SOCIAL_RIVALS; i++) store.rivals[rBase + i] = NO_UNIT;
  }
  const limit = Math.min(world.units.nextId, store.capacity);
  for (let rawId = 1; rawId < limit; rawId++) {
    const other = asUnitId(rawId);
    if (other === unitId) continue;
    removeSlotEntry(store.family, other, MAX_SOCIAL_FAMILY, unitId);
    removeFriendSlotEntry(store, other, unitId);
    removeSlotEntry(store.rivals, other, MAX_SOCIAL_RIVALS, unitId);
  }
}

export function getUnitSocialBonds(world: ReadonlyWorldState, unitId: UnitId): UnitSocialSnapshot {
  const family: UnitId[] = [];
  const friends: UnitId[] = [];
  const rivals: UnitId[] = [];
  const partnerSet = new Set<UnitId>();

  if (unitId > NO_UNIT && unitId < world.social.capacity) {
    const fBase = unitId * MAX_SOCIAL_FAMILY;
    for (let i = 0; i < MAX_SOCIAL_FAMILY; i++) {
      const id = asUnitId(getU32(world.social.family, fBase + i));
      if (id > NO_UNIT && isAliveCitizen(world, id)) family.push(id);
    }
    const frBase = unitId * MAX_SOCIAL_FRIENDS;
    for (let i = 0; i < MAX_SOCIAL_FRIENDS; i++) {
      const id = asUnitId(getU32(world.social.friends, frBase + i));
      if (id > NO_UNIT && isAliveCitizen(world, id)) friends.push(id);
    }
    const rBase = unitId * MAX_SOCIAL_RIVALS;
    for (let i = 0; i < MAX_SOCIAL_RIVALS; i++) {
      const id = asUnitId(getU32(world.social.rivals, rBase + i));
      if (id > NO_UNIT && isAliveCitizen(world, id)) rivals.push(id);
    }
  }

  for (const rel of getRelationsForActor(world.relations, unitId)) {
    if (rel.kind !== "BUDDY_PAIR" && rel.kind !== "ESCORT") continue;
    if (rel.target.kind !== "UNIT") continue;
    const other = rel.target.unitId;
    if (other !== unitId && isAliveCitizen(world, other)) {
      partnerSet.add(other);
    }
  }

  if (unitId > NO_UNIT && unitId < world.units.nextId) {
    const squadId = getU16(world.units.columns.squadId, unitId) as SquadId;
    if (squadId !== NO_SQUAD) {
      const squad = world.squads.entries.get(squadId);
      if (squad !== undefined) {
        for (const memberId of squad.memberIds) {
          if (memberId !== unitId && isAliveCitizen(world, memberId)) {
            partnerSet.add(memberId);
          }
        }
      }
    }
  }

  family.sort((a, b) => a - b);
  friends.sort((a, b) => a - b);
  rivals.sort((a, b) => a - b);
  const partners = Array.from(partnerSet).sort((a, b) => a - b);

  return { family, friends, rivals, partners };
}

/**
 * Deterministically seed initial family/friend ties for an embark crew.
 * Uses zero PRNG calls so embark terrain/supply generation remains unaffected.
 */
export function seedEmbarkSocialBonds(world: WorldState, citizenIds: readonly UnitId[]): void {
  const alive = citizenIds.filter((id) => isAliveCitizen(world, id));
  if (alive.length < 2) return;
  const first = alive[0];
  const second = alive[1];
  if (first !== undefined && second !== undefined) {
    addFamilyBond(world, first, second);
  }
  for (let i = 0; i < alive.length - 1; i++) {
    const a = alive[i];
    const b = alive[i + 1];
    if (a !== undefined && b !== undefined) {
      addFriendBond(world, a, b, 20);
    }
  }
  if (alive.length >= 4) {
    const a = alive[0];
    const b = alive[2];
    if (a !== undefined && b !== undefined) {
      addFriendBond(world, a, b, 15);
    }
  }
}
