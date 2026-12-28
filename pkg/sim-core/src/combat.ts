import {
  asItemTypeId,
  asMaterialId,
  asTileIndex,
  getItemTypeDef,
  getMaterialDef,
  type MaterialId,
  type UnitId,
} from "@adit/raws";
import { indexToX, indexToY, indexToZ, SpatterFlag, setTileSpatter } from "./grid";
import { recordThought, ThoughtKind } from "./moods";
import { nextInt } from "./prng";
import type { SimEvent, WorldState } from "./sim";
import { getU8, getU16, getU32 } from "./soa/access";
import { getUnitEquippedItems } from "./tables/placement";

export const HitZone = {
  HEAD: 0,
  TORSO: 1,
  ARMS: 2,
  LEGS: 3,
} as const;
export type HitZone = (typeof HitZone)[keyof typeof HitZone];

export const WoundFlag = {
  NONE: 0,
  BLEEDING: 1 << 0,
  FRACTURED: 1 << 1,
  INFECTION_RISK: 1 << 2,
  IMPAIRED_GRASP: 1 << 3,
  IMPAIRED_STAND: 1 << 4,
} as const;
export type WoundFlag = number;

export const MedicalState = {
  NONE: 0,
  NEEDS_RESCUE: 1,
  RESTING_UNDX: 2,
  DIAGNOSED: 3,
  RECOVERING: 4,
} as const;
export type MedicalState = (typeof MedicalState)[keyof typeof MedicalState];

export const ItemQuality = {
  STANDARD: 0,
  WELL_CRAFTED: 1,
  FINELY_CRAFTED: 2,
  EXCEPTIONAL: 3,
  MASTERWORK: 4,
  ARTIFACT: 5,
} as const;
export type ItemQuality = (typeof ItemQuality)[keyof typeof ItemQuality];

function armorTagForZone(zone: HitZone): string {
  switch (zone) {
    case HitZone.HEAD:
      return "ARMOR_HEAD";
    case HitZone.TORSO:
      return "ARMOR_TORSO";
    case HitZone.ARMS:
      return "ARMOR_ARMS";
    case HitZone.LEGS:
      return "ARMOR_LEGS";
  }
}

export function getZoneWoundMask(world: WorldState, unitId: UnitId, zone: HitZone): number {
  const uc = world.units.columns;
  switch (zone) {
    case HitZone.HEAD:
      return getU8(uc.zoneWoundsHead, unitId);
    case HitZone.TORSO:
      return getU8(uc.zoneWoundsTorso, unitId);
    case HitZone.ARMS:
      return getU8(uc.zoneWoundsArms, unitId);
    case HitZone.LEGS:
      return getU8(uc.zoneWoundsLegs, unitId);
  }
}

export function addZoneWoundFlags(
  world: WorldState,
  unitId: UnitId,
  zone: HitZone,
  flags: number,
): void {
  const uc = world.units.columns;
  uc.woundFlags[unitId] = getU8(uc.woundFlags, unitId) | flags;
  switch (zone) {
    case HitZone.HEAD:
      uc.zoneWoundsHead[unitId] = getU8(uc.zoneWoundsHead, unitId) | flags;
      break;
    case HitZone.TORSO:
      uc.zoneWoundsTorso[unitId] = getU8(uc.zoneWoundsTorso, unitId) | flags;
      break;
    case HitZone.ARMS:
      uc.zoneWoundsArms[unitId] = getU8(uc.zoneWoundsArms, unitId) | flags;
      break;
    case HitZone.LEGS:
      uc.zoneWoundsLegs[unitId] = getU8(uc.zoneWoundsLegs, unitId) | flags;
      break;
  }
}

export function rollCraftedItemQuality(world: WorldState, skill: number): ItemQuality {
  const roll = nextInt(world.prng, 100) + skill * 2;
  if (roll >= 115) return ItemQuality.MASTERWORK;
  if (roll >= 95) return ItemQuality.EXCEPTIONAL;
  if (roll >= 75) return ItemQuality.FINELY_CRAFTED;
  if (roll >= 50) return ItemQuality.WELL_CRAFTED;
  return ItemQuality.STANDARD;
}

export interface StrikeOptions {
  readonly isRanged?: boolean;
  readonly highGround?: boolean;
  readonly hasBolts?: boolean;
}

export function resolveCombatStrike(
  world: WorldState,
  attackerId: UnitId | null,
  defenderId: UnitId,
  events: SimEvent[],
  callbacks: {
    readonly killUnit: (world: WorldState, unitId: UnitId, events: SimEvent[]) => void;
    readonly cancelActiveJob: (world: WorldState, unitId: UnitId, events: SimEvent[]) => void;
  },
  overrideTrapMaterialId?: MaterialId,
  options?: StrikeOptions,
): void {
  const uc = world.units.columns;
  if (getU8(uc.alive, defenderId) === 0) return;

  // 1. Weighted PRNG roll for hit zone (HEAD 15%, TORSO 45%, ARMS 20%, LEGS 20%).
  const zoneRoll = nextInt(world.prng, 100);
  const zone: HitZone =
    zoneRoll < 15
      ? HitZone.HEAD
      : zoneRoll < 60
        ? HitZone.TORSO
        : zoneRoll < 80
          ? HitZone.ARMS
          : HitZone.LEGS;

  // 2. Determine weapon power, hardness, edged/blunt, and quality bonus.
  let weaponHardness = 3;
  let edged = false;
  let qualityBonus = 0;
  let skill = 0;
  let isHostileAttacker = false;
  const isRanged = options?.isRanged === true;

  if (overrideTrapMaterialId !== undefined) {
    weaponHardness = getMaterialDef(world.raws, overrideTrapMaterialId).hardness;
    edged = true;
    qualityBonus = 2;
    skill = 10;
  } else if (attackerId !== null) {
    isHostileAttacker = getU8(uc.faction, attackerId) === 1;
    skill = getU8(uc.skillCombat, attackerId);
    const equipped = getUnitEquippedItems(world.placement, attackerId);
    const preferredTag = isRanged ? "RANGED" : "WEAPON";
    for (const itemId of equipped) {
      if (getU8(world.items.columns.alive, itemId) === 0) continue;
      const itDef = getItemTypeDef(
        world.raws,
        asItemTypeId(getU16(world.items.columns.itemTypeId, itemId)),
      );
      if (itDef.tags.includes(preferredTag)) {
        const matDef = getMaterialDef(
          world.raws,
          asMaterialId(getU16(world.items.columns.materialId, itemId)),
        );
        weaponHardness = Math.max(weaponHardness, matDef.hardness);
        edged = isRanged ? options?.hasBolts === true : itDef.tags.includes("EDGED");
        qualityBonus = getU8(world.items.columns.quality, itemId);
        break;
      }
    }
    if (isRanged) {
      if (options?.hasBolts === true) {
        weaponHardness = Math.max(weaponHardness, 5);
        edged = true;
      }
      if (options?.highGround === true) {
        qualityBonus += 2;
      }
    }
  }

  // 3. Evaluate defender armor in the struck zone + shield mitigation.
  const armorTag = armorTagForZone(zone);
  let armorHardness = 0;
  let armorQuality = 0;
  let shieldBonus = 0;
  const defEquipped = getUnitEquippedItems(world.placement, defenderId);
  for (const itemId of defEquipped) {
    if (getU8(world.items.columns.alive, itemId) === 0) continue;
    const itDef = getItemTypeDef(
      world.raws,
      asItemTypeId(getU16(world.items.columns.itemTypeId, itemId)),
    );
    if (itDef.tags.includes(armorTag)) {
      const matDef = getMaterialDef(
        world.raws,
        asMaterialId(getU16(world.items.columns.materialId, itemId)),
      );
      armorHardness = Math.max(armorHardness, matDef.hardness);
      armorQuality = Math.max(armorQuality, getU8(world.items.columns.quality, itemId));
    } else if (itDef.tags.includes("SHIELD")) {
      const matDef = getMaterialDef(
        world.raws,
        asMaterialId(getU16(world.items.columns.materialId, itemId)),
      );
      shieldBonus = Math.max(shieldBonus, Math.floor(matDef.hardness * 0.8 + 2));
    }
  }

  const baseAttack =
    (isHostileAttacker ? 8 + nextInt(world.prng, 4) : 10) +
    Math.floor(skill / 4) +
    weaponHardness * 2 +
    qualityBonus +
    (isRanged && options?.highGround === true ? 3 : 0);
  const mitigation = Math.floor(armorHardness * 1.8 + armorQuality * 1.5) + shieldBonus;
  const rawDamage = Math.max(2, baseAttack - mitigation);
  const effectiveArmor = armorHardness + Math.floor(shieldBonus / 2);
  const penetrated = effectiveArmor === 0 || weaponHardness + qualityBonus > effectiveArmor;

  let appliedWounds = WoundFlag.NONE;
  if (penetrated || rawDamage >= 12) {
    if (edged) {
      appliedWounds |= WoundFlag.BLEEDING | WoundFlag.INFECTION_RISK;
    }
    if (!edged && rawDamage >= 10) {
      appliedWounds |= WoundFlag.FRACTURED;
    }
    if (zone === HitZone.ARMS && rawDamage >= 10) {
      appliedWounds |= WoundFlag.FRACTURED | WoundFlag.IMPAIRED_GRASP;
    }
    if (zone === HitZone.LEGS && rawDamage >= 10) {
      appliedWounds |= WoundFlag.FRACTURED | WoundFlag.IMPAIRED_STAND;
    }
  }

  const defTile = asTileIndex(getU32(uc.tileIndex, defenderId));
  if ((appliedWounds & WoundFlag.BLEEDING) !== 0) {
    setTileSpatter(
      world.grid,
      indexToX(world.grid, defTile),
      indexToY(world.grid, defTile),
      indexToZ(world.grid, defTile),
      SpatterFlag.BLOOD,
    );
  }

  const curHp = getU16(uc.hp, defenderId);
  const lethal = rawDamage >= curHp;
  if (appliedWounds !== WoundFlag.NONE) {
    addZoneWoundFlags(world, defenderId, zone, appliedWounds);
  }

  events.push({
    kind: "CombatStrike",
    tick: world.tick,
    attackerId: attackerId ?? (0 as UnitId),
    defenderId,
    zone,
    damage: Math.min(curHp, rawDamage),
    woundsApplied: appliedWounds,
    blocked: !penetrated,
  });

  if (lethal) {
    callbacks.killUnit(world, defenderId, events);
    return;
  }

  uc.hp[defenderId] = curHp - rawDamage;
  if (getU8(uc.faction, defenderId) === 0 && rawDamage > 0) {
    recordThought(world, defenderId, ThoughtKind.COMBAT_TRAUMA, -10, 1600);
  }
  if (
    getU8(uc.faction, defenderId) === 0 &&
    (appliedWounds & (WoundFlag.BLEEDING | WoundFlag.FRACTURED | WoundFlag.INFECTION_RISK)) !== 0 &&
    getU8(uc.medicalState, defenderId) === MedicalState.NONE
  ) {
    uc.medicalState[defenderId] = MedicalState.NEEDS_RESCUE;
    if ((appliedWounds & WoundFlag.IMPAIRED_STAND) !== 0) {
      callbacks.cancelActiveJob(world, defenderId, events);
    }
  }
}
