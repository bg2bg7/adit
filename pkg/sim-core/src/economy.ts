import {
  asBuildingId,
  asItemId,
  asItemTypeId,
  asUnitId,
  asWorkshopTypeId,
  asZoneId,
  getItemTypeDef,
  getWorkshopTypeDef,
  type ItemId,
  LABOR_BIT_HAULING,
  LABOR_BIT_MECHANICS,
  LABOR_BIT_MEDICAL,
  LABOR_BIT_METALCRAFT,
  NO_SQUAD,
  NO_UNIT,
  type SquadId,
  type UnitId,
  type ZoneId,
} from "@adit/raws";
import { getTileFlagsAt, TileFlag } from "./grid";
import { garnishWageForFines } from "./justice";
import { recordThought, ThoughtKind } from "./moods";
import { getTileRegion } from "./regions";
import type { SimEvent, WorldState } from "./sim";
import { getI32, getU8, getU16, getU32 } from "./soa/access";
import { BuildingStatus, getBuildingAtTile } from "./stores/buildings";
import { isZoneAlive, ZoneRole } from "./stores/zones";

export const TICKS_PER_DAY = 1200;
export const DAYS_PER_WEEK = 7;
export const TICKS_PER_WEEK = TICKS_PER_DAY * DAYS_PER_WEEK;
export const DAYS_PER_SEASON = 21;
export const TICKS_PER_SEASON = TICKS_PER_DAY * DAYS_PER_SEASON;
export const WEEKS_PER_YEAR = 12;
export const TICKS_PER_YEAR = TICKS_PER_WEEK * WEEKS_PER_YEAR;
export const MIN_BEDROOM_RENT = 5;
export const MAX_BEDROOM_RENT = 500;
export const TAVERN_ROUND_PRICE = 3;

export type LaborTier = "BASIC" | "SKILLED" | "EXPERT";

export const UnitNobleRole = {
  NONE: 0,
  EXPEDITION_LEADER: 1,
  BOOKKEEPER: 2,
  MAYOR: 3,
  PRIEST: 4,
  BROKER: 5,
} as const;
export type UnitNobleRole = (typeof UnitNobleRole)[keyof typeof UnitNobleRole];

export const ItemStockFlag = {
  NONE: 0,
  FOR_EXPORT: 1 << 0,
  MELT: 1 << 1,
  MILITARY_STOCK: 1 << 2,
} as const;

export const RESTRICTED_SHOP_MASK =
  ItemStockFlag.FOR_EXPORT | ItemStockFlag.MELT | ItemStockFlag.MILITARY_STOCK;

export interface EconomyPolicy {
  enabled: boolean;
  autoActivate: boolean;
  autoActivateMinPop: number;
  wageByLaborTier: {
    BASIC: number;
    SKILLED: number;
    EXPERT: number;
  };
  salesTaxBps: number;
  rentTaxBps: number;
  nobleStipend: number;
  soldierStipend: number;
}

export interface EconomyState {
  fortressTreasury: number;
  salesTaxCollected: number;
  rentCollected: number;
  coinHaulJobsCount: number;
  readonly policy: EconomyPolicy;
}

export function createEconomyState(): EconomyState {
  return {
    fortressTreasury: 2000,
    salesTaxCollected: 0,
    rentCollected: 0,
    coinHaulJobsCount: 0,
    policy: {
      enabled: false,
      autoActivate: true,
      autoActivateMinPop: 25,
      wageByLaborTier: {
        BASIC: 4,
        SKILLED: 8,
        EXPERT: 14,
      },
      salesTaxBps: 1000,
      rentTaxBps: 1500,
      nobleStipend: 25,
      soldierStipend: 18,
    },
  };
}

export function computeBedroomBaseRent(world: WorldState, zoneId: ZoneId): number {
  if (!isZoneAlive(world.zones, zoneId)) return MIN_BEDROOM_RENT;
  if (getU8(world.zones.columns.role, zoneId) !== ZoneRole.BEDROOM) return MIN_BEDROOM_RENT;
  const tiles = world.zones.tilesByZone.get(zoneId);
  if (tiles === undefined || tiles.size === 0) return MIN_BEDROOM_RENT;

  let rent = MIN_BEDROOM_RENT + Math.min(12, tiles.size);
  const countedBuildings = new Set<number>();
  for (const tileIdx of tiles) {
    if ((getTileFlagsAt(world.grid, tileIdx) & TileFlag.SMOOTHED) !== 0) {
      rent += 2;
    }
    const bId = getBuildingAtTile(world.buildings, tileIdx);
    if (bId === 0 || countedBuildings.has(bId)) continue;
    countedBuildings.add(bId);
    if (getU8(world.buildings.columns.alive, bId) === 0) continue;
    if (getU8(world.buildings.columns.status, bId) !== BuildingStatus.COMPLETE) continue;
    const wsId = asWorkshopTypeId(getU16(world.buildings.columns.workshopTypeId, bId));
    const code = getWorkshopTypeDef(world.raws, wsId).code;
    if (code === "BED_BUILDING") {
      rent += 8;
    } else if (
      code === "TABLE_BUILDING" ||
      code === "CHAIR_BUILDING" ||
      code === "CHEST_BUILDING"
    ) {
      rent += 5;
    } else if (code === "STATUE_BUILDING" || code === "GLASS_WINDOW_BUILDING") {
      rent += 16;
    }
  }
  return Math.max(MIN_BEDROOM_RENT, Math.min(MAX_BEDROOM_RENT, rent));
}

export function ensureBedroomRentsInitialized(world: WorldState): void {
  const zc = world.zones.columns;
  for (let rawId = 1; rawId < world.zones.nextId; rawId++) {
    const zId = asZoneId(rawId);
    if (getU8(zc.alive, zId) === 0) continue;
    if (getU8(zc.role, zId) !== ZoneRole.BEDROOM) continue;
    if (getI32(zc.rent, zId) <= 0) {
      zc.rent[zId] = computeBedroomBaseRent(world, zId);
    }
  }
}

export function activateEconomy(world: WorldState, events: SimEvent[]): void {
  world.economy.policy.enabled = true;
  ensureBedroomRentsInitialized(world);
  const uc = world.units.columns;
  let citizenCount = 0;
  for (let rawId = 1; rawId < world.units.nextId; rawId++) {
    const uId = asUnitId(rawId);
    if (getU8(uc.alive, uId) === 0 || getU8(uc.faction, uId) !== 0) continue;
    citizenCount++;
    if (getI32(uc.wallet, uId) === 0 && world.economy.fortressTreasury > 0) {
      const grant = Math.min(20, world.economy.fortressTreasury);
      uc.wallet[uId] = grant;
      world.economy.fortressTreasury -= grant;
    }
  }
  events.push({
    kind: "EconomyActivated",
    tick: world.tick,
    citizenCount,
    treasury: world.economy.fortressTreasury,
  });
}

export function checkEconomyAutoActivation(world: WorldState, events: SimEvent[]): void {
  if (world.economy.policy.enabled || !world.economy.policy.autoActivate) return;
  const uc = world.units.columns;
  let citizens = 0;
  for (let rawId = 1; rawId < world.units.nextId; rawId++) {
    if (getU8(uc.alive, rawId) === 1 && getU8(uc.faction, rawId) === 0) {
      citizens++;
    }
  }
  if (citizens < world.economy.policy.autoActivateMinPop) return;

  const bc = world.buildings.columns;
  let workshops = 0;
  for (let rawId = 1; rawId < world.buildings.nextId; rawId++) {
    const bId = asBuildingId(rawId);
    if (getU8(bc.alive, bId) === 0 || getU8(bc.status, bId) !== BuildingStatus.COMPLETE) {
      continue;
    }
    const wsId = asWorkshopTypeId(getU16(bc.workshopTypeId, bId));
    if (getWorkshopTypeDef(world.raws, wsId).kind === "WORKSHOP") {
      workshops++;
      if (workshops >= 2) break;
    }
  }
  if (workshops >= 2) {
    activateEconomy(world, events);
  }
}

export function payJobWage(
  world: WorldState,
  unitId: UnitId,
  laborBit: number,
  skillLevel: number,
): void {
  if (!world.economy.policy.enabled) return;
  const uc = world.units.columns;
  if (getU8(uc.alive, unitId) === 0 || getU8(uc.faction, unitId) !== 0) return;

  let tier: LaborTier = "SKILLED";
  if (laborBit === LABOR_BIT_HAULING || skillLevel < 5) {
    tier = "BASIC";
  } else if (
    skillLevel >= 15 ||
    ((laborBit === LABOR_BIT_METALCRAFT ||
      laborBit === LABOR_BIT_MECHANICS ||
      laborBit === LABOR_BIT_MEDICAL) &&
      skillLevel >= 5)
  ) {
    tier = "EXPERT";
  }

  const targetWage = world.economy.policy.wageByLaborTier[tier];
  const paid = Math.max(0, Math.min(targetWage, world.economy.fortressTreasury));
  if (paid <= 0) return;
  const garnished = garnishWageForFines(world, unitId, paid);
  const netToUnit = Math.max(0, paid - garnished);
  if (netToUnit > 0) {
    uc.wallet[unitId] = getI32(uc.wallet, unitId) + netToUnit;
    world.economy.fortressTreasury -= netToUnit;
  }
}

export function getMarketItemBasePrice(world: WorldState, itemId: ItemId): number {
  const itemTypeId = asItemTypeId(getU16(world.items.columns.itemTypeId, itemId));
  const code = getItemTypeDef(world.raws, itemTypeId).code;
  let base = 15;
  switch (code) {
    case "ROAST":
      base = 10;
      break;
    case "CRAFT_GOOD":
    case "GLASS_GOODS":
      base = 16;
      break;
    case "FINE_TUNIC":
      base = 20;
      break;
    case "CUT_GEM":
      base = 24;
      break;
    default:
      base = 15;
      break;
  }
  const quality = getU8(world.items.columns.quality, itemId);
  return Math.max(1, Math.round(base * (1 + quality * 0.25)));
}

export function getMarketItemPriceBreakdown(
  world: WorldState,
  itemId: ItemId,
): { readonly basePrice: number; readonly tax: number; readonly totalPrice: number } {
  const basePrice = getMarketItemBasePrice(world, itemId);
  const tax = Math.floor((basePrice * world.economy.policy.salesTaxBps) / 10000);
  return { basePrice, tax, totalPrice: basePrice + tax };
}

export function countVaultCoins(world: WorldState): number {
  let total = 0;
  for (let rawId = 1; rawId < world.items.nextId; rawId++) {
    const itemId = asItemId(rawId);
    if (getU8(world.items.columns.alive, itemId) === 0) continue;
    if (asItemTypeId(getU16(world.items.columns.itemTypeId, itemId)) === world.coinItemTypeId) {
      total += getU32(world.items.columns.count, itemId);
    }
  }
  return total;
}

export function stepWeeklyEconomyClearing(world: WorldState, events: SimEvent[]): void {
  if (!world.economy.policy.enabled || world.tick <= 0 || world.tick % TICKS_PER_WEEK !== 0) {
    return;
  }
  ensureBedroomRentsInitialized(world);
  const uc = world.units.columns;
  const zc = world.zones.columns;

  // 1. Weekly state stipends for nobles and active soldiers.
  let stipendsPaid = 0;
  for (let rawId = 1; rawId < world.units.nextId; rawId++) {
    const uId = asUnitId(rawId);
    if (getU8(uc.alive, uId) === 0 || getU8(uc.faction, uId) !== 0) continue;
    let grant = 0;
    if (getU8(uc.nobleRole, uId) > UnitNobleRole.NONE) {
      grant += world.economy.policy.nobleStipend;
    }
    if ((getU16(uc.squadId, uId) as SquadId) !== NO_SQUAD) {
      grant += world.economy.policy.soldierStipend;
    }
    if (grant > 0 && world.economy.fortressTreasury > 0) {
      const paid = Math.min(grant, world.economy.fortressTreasury);
      uc.wallet[uId] = getI32(uc.wallet, uId) + paid;
      world.economy.fortressTreasury -= paid;
      stipendsPaid += paid;
    }
  }

  // 2. Collect rent on occupied private bedroom zones.
  const bedrooms: ZoneId[] = [];
  const ownedZoneByCitizen = new Map<UnitId, ZoneId>();
  let weekRentCollected = 0;

  for (let rawZ = 1; rawZ < world.zones.nextId; rawZ++) {
    const zId = asZoneId(rawZ);
    if (getU8(zc.alive, zId) === 0 || getU8(zc.role, zId) !== ZoneRole.BEDROOM) continue;
    const tiles = world.zones.tilesByZone.get(zId);
    if (tiles === undefined || tiles.size === 0) continue;
    bedrooms.push(zId);

    const owner = asUnitId(getU32(zc.ownerUnitId, zId));
    if (owner === NO_UNIT) continue;
    if (
      owner >= world.units.nextId ||
      getU8(uc.alive, owner) === 0 ||
      getU8(uc.faction, owner) !== 0
    ) {
      zc.ownerUnitId[zId] = NO_UNIT;
      continue;
    }
    const rent = Math.max(MIN_BEDROOM_RENT, getI32(zc.rent, zId));
    const bal = getI32(uc.wallet, owner);
    if (bal >= rent) {
      uc.wallet[owner] = bal - rent;
      world.economy.fortressTreasury += rent;
      world.economy.rentCollected += rent;
      weekRentCollected += rent;
      ownedZoneByCitizen.set(owner, zId);
      const isLux = computeBedroomBaseRent(world, zId) >= 25;
      recordThought(
        world,
        owner,
        isLux ? ThoughtKind.SLEPT_LUXURY_BEDROOM : ThoughtKind.SLEPT_OWN_BEDROOM,
        isLux ? 14 : 8,
        TICKS_PER_WEEK,
      );
    } else {
      zc.ownerUnitId[zId] = NO_UNIT;
      recordThought(world, owner, ThoughtKind.LOST_LEASE, -4, 1600);
    }
  }

  // 3. Vacancy-adjusted rent clearing.
  const vacantRooms: ZoneId[] = [];
  for (const zId of bedrooms) {
    if (asUnitId(getU32(zc.ownerUnitId, zId)) === NO_UNIT) {
      vacantRooms.push(zId);
      const cur = Math.max(MIN_BEDROOM_RENT, getI32(zc.rent, zId));
      const next =
        cur > MIN_BEDROOM_RENT
          ? Math.max(MIN_BEDROOM_RENT, Math.min(cur - 1, Math.floor(cur * 0.9)))
          : MIN_BEDROOM_RENT;
      zc.rent[zId] = next;
    }
  }

  const unhousedCitizens: UnitId[] = [];
  for (let rawId = 1; rawId < world.units.nextId; rawId++) {
    const uId = asUnitId(rawId);
    if (getU8(uc.alive, uId) === 0 || getU8(uc.faction, uId) !== 0) continue;
    if (!ownedZoneByCitizen.has(uId)) {
      unhousedCitizens.push(uId);
    }
  }

  if (vacantRooms.length === 0 && unhousedCitizens.length > 0) {
    for (const zId of bedrooms) {
      const cur = Math.max(MIN_BEDROOM_RENT, getI32(zc.rent, zId));
      zc.rent[zId] = Math.min(MAX_BEDROOM_RENT, cur + Math.max(1, Math.floor(cur * 0.05)));
    }
  }

  // 4. Automatically lease vacant bedrooms (allowing upgrades from lower-base-rent rooms,
  //    then filling any newly vacated modest rooms with unhoused citizens).
  vacantRooms.sort(
    (a, b) => computeBedroomBaseRent(world, b) - computeBedroomBaseRent(world, a) || a - b,
  );
  const allCitizens: UnitId[] = [];
  for (let rawId = 1; rawId < world.units.nextId; rawId++) {
    const uId = asUnitId(rawId);
    if (getU8(uc.alive, uId) === 0 || getU8(uc.faction, uId) !== 0) continue;
    allCitizens.push(uId);
  }
  allCitizens.sort((a, b) => getI32(uc.wallet, b) - getI32(uc.wallet, a) || a - b);

  const movedThisWeek = new Set<UnitId>();
  const newlyVacated: ZoneId[] = [];

  const tryLeaseRoom = (zId: ZoneId, allowUpgrade: boolean): void => {
    if (asUnitId(getU32(zc.ownerUnitId, zId)) !== NO_UNIT) return;
    const tiles = world.zones.tilesByZone.get(zId);
    if (tiles === undefined || tiles.size === 0) return;
    const sampleTile = tiles.values().next().value;
    if (sampleTile === undefined) return;
    const roomRegion = getTileRegion(world.regions, sampleTile);
    const rent = Math.max(MIN_BEDROOM_RENT, getI32(zc.rent, zId));
    const targetBase = computeBedroomBaseRent(world, zId);

    for (const uId of allCitizens) {
      if (movedThisWeek.has(uId)) continue;
      const curZone = ownedZoneByCitizen.get(uId);
      if (curZone !== undefined) {
        if (!allowUpgrade) continue;
        if (computeBedroomBaseRent(world, curZone) >= targetBase) continue;
      }
      const uTile = getU32(uc.tileIndex, uId);
      if (getTileRegion(world.regions, uTile as typeof sampleTile) !== roomRegion) continue;
      const bal = getI32(uc.wallet, uId);
      if (bal < rent) continue;

      if (curZone !== undefined) {
        zc.ownerUnitId[curZone] = NO_UNIT;
        ownedZoneByCitizen.delete(uId);
        newlyVacated.push(curZone);
      }
      zc.ownerUnitId[zId] = uId;
      ownedZoneByCitizen.set(uId, zId);
      movedThisWeek.add(uId);
      uc.wallet[uId] = bal - rent;
      world.economy.fortressTreasury += rent;
      world.economy.rentCollected += rent;
      weekRentCollected += rent;
      const isLux = targetBase >= 25;
      recordThought(
        world,
        uId,
        isLux ? ThoughtKind.SLEPT_LUXURY_BEDROOM : ThoughtKind.SLEPT_OWN_BEDROOM,
        isLux ? 14 : 8,
        TICKS_PER_WEEK,
      );
      break;
    }
  };

  for (const zId of vacantRooms) {
    tryLeaseRoom(zId, true);
  }
  for (const oldZ of newlyVacated) {
    tryLeaseRoom(oldZ, false);
  }
  const occupiedCount = ownedZoneByCitizen.size;

  events.push({
    kind: "EconomyWeeklyCleared",
    tick: world.tick,
    rentCollected: weekRentCollected,
    stipendsPaid,
    occupiedBedrooms: occupiedCount,
    vacantBedrooms: bedrooms.length - occupiedCount,
    treasury: world.economy.fortressTreasury,
  });
}
