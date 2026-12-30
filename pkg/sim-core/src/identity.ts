import {
  asCreatureTypeId,
  assertNever,
  type CalendarDate,
  type CalendarSeason,
  formatDwarfName,
  getCalendarDate,
  getCreatureTypeDef,
  LABOR_BIT_BREWING,
  LABOR_BIT_CARPENTRY,
  LABOR_BIT_COMBAT,
  LABOR_BIT_CONSTRUCTION,
  LABOR_BIT_COOKING,
  LABOR_BIT_FARMING,
  LABOR_BIT_HAULING,
  LABOR_BIT_MASONRY,
  LABOR_BIT_MECHANICS,
  LABOR_BIT_MEDICAL,
  LABOR_BIT_METALCRAFT,
  LABOR_BIT_MINING,
  LABOR_BIT_WOODCUTTING,
  NO_UNIT,
  type UnitId,
} from "@adit/raws";
import { UnitNobleRole } from "./economy";
import { JobKind, type ReadonlyWorldState, UnitFaction } from "./sim";
import { getU8, getU16, getU32 } from "./soa/access";

export { type CalendarDate, type CalendarSeason, getCalendarDate };

/**
 * Returns the deterministic display name for a unit:
 * - Citizens get a seeded clean-room dwarven full name derived from `nameSeed`.
 * - Non-citizens (livestock, hostiles) get their creature definition name.
 */
export function getUnitName(world: ReadonlyWorldState, unitId: UnitId): string {
  if (unitId <= NO_UNIT || unitId >= world.units.nextId) {
    return "Unknown";
  }
  const uc = world.units.columns;
  const faction = getU8(uc.faction, unitId) as UnitFaction;
  if (faction !== UnitFaction.CITIZEN) {
    const ctId = asCreatureTypeId(getU16(uc.creatureTypeId, unitId));
    return getCreatureTypeDef(world.raws, ctId).name;
  }
  const seed = getU32(uc.nameSeed, unitId);
  return formatDwarfName(seed);
}

/**
 * Derives a human-readable profession or title for a unit from its noble role,
 * highest non-zero skill, or enabled labor mask.
 */
export function getUnitProfession(world: ReadonlyWorldState, unitId: UnitId): string {
  if (unitId <= NO_UNIT || unitId >= world.units.nextId) {
    return "Unknown";
  }
  const uc = world.units.columns;
  const faction = getU8(uc.faction, unitId) as UnitFaction;
  if (faction !== UnitFaction.CITIZEN) {
    const ctId = asCreatureTypeId(getU16(uc.creatureTypeId, unitId));
    return getCreatureTypeDef(world.raws, ctId).name;
  }

  const nobleRole = getU8(uc.nobleRole, unitId) as UnitNobleRole;
  if (nobleRole === UnitNobleRole.MAYOR) return "Mayor";
  if (nobleRole === UnitNobleRole.BOOKKEEPER) return "Bookkeeper";
  if (nobleRole === UnitNobleRole.EXPEDITION_LEADER) return "Expedition Leader";
  if (nobleRole === UnitNobleRole.PRIEST) return "Priest";
  if (nobleRole === UnitNobleRole.BROKER) return "Broker";

  const skillEntries: readonly (readonly [number, string])[] = [
    [getU8(uc.skillMining, unitId), "Miner"],
    [getU8(uc.skillWoodcutting, unitId), "Woodcutter"],
    [getU8(uc.skillCarpentry, unitId), "Carpenter"],
    [getU8(uc.skillMasonry, unitId), "Mason"],
    [getU8(uc.skillBrewing, unitId), "Brewer"],
    [getU8(uc.skillFarming, unitId), "Planter"],
    [getU8(uc.skillCooking, unitId), "Cook"],
    [getU8(uc.skillConstruction, unitId), "Architect"],
    [getU8(uc.skillCombat, unitId), "Soldier"],
    [getU8(uc.skillMechanics, unitId), "Mechanic"],
    [getU8(uc.skillMedical, unitId), "Doctor"],
    [getU8(uc.skillMetalcraft, unitId), "Metalsmith"],
    [getU8(uc.skillHauling, unitId), "Hauler"],
  ];

  let bestSkill = 0;
  let bestLabel = "";
  for (const [val, label] of skillEntries) {
    if (val > bestSkill) {
      bestSkill = val;
      bestLabel = label;
    }
  }
  if (bestSkill > 0 && bestLabel.length > 0) {
    return bestLabel;
  }

  const mask = getU32(uc.laborMask, unitId);
  if ((mask & LABOR_BIT_MINING) !== 0) return "Miner";
  if ((mask & LABOR_BIT_WOODCUTTING) !== 0) return "Woodcutter";
  if ((mask & LABOR_BIT_CARPENTRY) !== 0) return "Carpenter";
  if ((mask & LABOR_BIT_MASONRY) !== 0) return "Mason";
  if ((mask & LABOR_BIT_FARMING) !== 0) return "Planter";
  if ((mask & LABOR_BIT_BREWING) !== 0) return "Brewer";
  if ((mask & LABOR_BIT_COOKING) !== 0) return "Cook";
  if ((mask & LABOR_BIT_METALCRAFT) !== 0) return "Metalsmith";
  if ((mask & LABOR_BIT_CONSTRUCTION) !== 0) return "Architect";
  if ((mask & LABOR_BIT_MECHANICS) !== 0) return "Mechanic";
  if ((mask & LABOR_BIT_MEDICAL) !== 0) return "Doctor";
  if ((mask & LABOR_BIT_COMBAT) !== 0) return "Soldier";
  if ((mask & LABOR_BIT_HAULING) !== 0) return "Hauler";
  return "Peasant";
}

/** Exhaustive human-readable label for every JobKind. */
export function getJobKindLabel(kind: JobKind): string {
  switch (kind) {
    case JobKind.NONE:
      return "Idle";
    case JobKind.MINE:
      return "Mining";
    case JobKind.SMOOTH:
      return "Smoothing";
    case JobKind.HAUL:
      return "Hauling";
    case JobKind.CONSTRUCT:
      return "Building";
    case JobKind.REACTION:
      return "Crafting";
    case JobKind.FARM_PLANT:
      return "Planting";
    case JobKind.FARM_HARVEST:
      return "Harvesting";
    case JobKind.DRINK:
      return "Drinking";
    case JobKind.EAT:
      return "Eating";
    case JobKind.SLEEP:
      return "Sleeping";
    case JobKind.ATTACK:
      return "Fighting";
    case JobKind.PULL_LEVER:
      return "Pulling Lever";
    case JobKind.EQUIP_UNIFORM:
      return "Equipping";
    case JobKind.RESCUE_PATIENT:
      return "Rescuing";
    case JobKind.MEDICAL_DIAGNOSE:
      return "Diagnosing";
    case JobKind.MEDICAL_SUTURE:
      return "Suturing";
    case JobKind.MEDICAL_SET_FRACTURE:
      return "Setting Bone";
    case JobKind.MEDICAL_WASH:
      return "Washing Wound";
    case JobKind.MEDICAL_CARE_NEEDS:
      return "Tending Patient";
    case JobKind.SQUAD_TRAIN:
      return "Training";
    case JobKind.SQUAD_STATION:
      return "On Guard";
    case JobKind.SHOP_LUXURY:
      return "Shopping";
    case JobKind.SOCIALIZE_TAVERN:
      return "Socializing";
    case JobKind.PRAY_TEMPLE:
      return "Praying";
    case JobKind.VISIT_GUILDHALL:
      return "Studying";
    case JobKind.STRANGE_MOOD:
      return "Strange Mood";
    case JobKind.PASTURE_GRAZE:
      return "Grazing";
    case JobKind.DRAG_TO_SAFETY:
      return "Dragging Wounded";
    case JobKind.SUPPLY_FEED:
      return "Supplying";
    case JobKind.SAPPER_BREACH:
      return "Breaching";
    case JobKind.RETREAT_EDGE:
      return "Retreating";
    case JobKind.CONSTRUCT_TERRAIN:
      return "Constructing";
    case JobKind.CHOP_TREE:
      return "Chopping Tree";
    case JobKind.GATHER_PLANT:
      return "Gathering Plant";
    case JobKind.SIGN_MANIFEST:
      return "Appraising Manifest";
    case JobKind.OFFICIATE_FUNERAL:
      return "Officiating Funeral";
    case JobKind.COUNSEL_CITIZEN:
      return "Counseling Citizen";
    case JobKind.BLESS_SQUAD:
      return "Blessing Squad";
    default:
      return assertNever(kind);
  }
}
