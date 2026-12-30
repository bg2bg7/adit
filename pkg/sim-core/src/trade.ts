import {
  asItemId,
  asItemTypeId,
  asMaterialId,
  asTileIndex,
  asUnitId,
  asZoneId,
  getItemTypeDef,
  type ItemId,
  type MaterialId,
  NO_UNIT,
  type NodeId,
  type TileIndex,
  type UnitId,
} from "@adit/raws";
import { ItemStockFlag, UnitNobleRole } from "./economy";
import { recordThought, ThoughtKind } from "./moods";
import { getTileRegion } from "./regions";
import type { SimEvent, WorldState } from "./sim";
import { getI32, getU8, getU16, getU32 } from "./soa/access";
import { getStockpileAtTile, isStockpileForExport } from "./stores/stockpiles";
import { ZoneRole } from "./stores/zones";
import { getItemLocationKind, getItemLocationTarget, LocationKind } from "./tables/placement";
import { hasAnyItemReservation } from "./tables/reservation";

export type TradeSettleMode = "CASH" | "CREDIT" | "BARTER";

export interface CaravanOfferItem {
  readonly itemCode: string;
  readonly materialCode: string;
  count: number;
  readonly baseUnitPrice: number;
  readonly isExoticLuxury: boolean;
}

export interface VisitingCaravan {
  readonly caravanId: number;
  readonly factionId: number;
  readonly originNodeId: NodeId;
  readonly packAnimalUnitIds: UnitId[];
  readonly anchorTile: TileIndex;
  readonly arrivedTick: number;
  readonly departAtTick: number;
  readonly treatyModifierBps: number;
  coinBudget: number;
  manifestSigned: boolean;
  brokerUnitId: UnitId;
  readonly inventory: CaravanOfferItem[];
  readonly isPilgrim: boolean;
  settled: boolean;
}

export interface StandingTradePolicyEntry {
  readonly itemClass: string;
  autoExportAbove: number;
  autoImportBelow: number;
  maxImportPrice: number;
  autoApprove: boolean;
}

export interface ImportOrderEntry {
  readonly orderId: number;
  readonly itemCode: string;
  count: number;
  readonly maxUnitPrice: number;
  readonly bonusBps: number;
  readonly createdTick: number;
  fulfilled: boolean;
}

export interface TradeState {
  readonly activeCaravans: VisitingCaravan[];
  readonly policiesByClass: Map<string, StandingTradePolicyEntry>;
  readonly importOrders: ImportOrderEntry[];
  nextImportOrderId: number;
  creditBalance: number;
  totalExportsValue: number;
  totalImportsValue: number;
  totalCaravanSalesTax: number;
  autoSettledContractsCount: number;
}

export function createTradeState(): TradeState {
  return {
    activeCaravans: [],
    policiesByClass: new Map<string, StandingTradePolicyEntry>(),
    importOrders: [],
    nextImportOrderId: 1,
    creditBalance: 0,
    totalExportsValue: 0,
    totalImportsValue: 0,
    totalCaravanSalesTax: 0,
    autoSettledContractsCount: 0,
  };
}

export function getBrokerAppraisalSkill(world: WorldState): {
  readonly brokerUnitId: UnitId;
  readonly appraisalSkill: number;
} {
  const uc = world.units.columns;
  let bestUnit: UnitId = NO_UNIT;
  let bestScore = -1;
  for (let rawId = 1; rawId < world.units.nextId; rawId++) {
    const uId = asUnitId(rawId);
    if (getU8(uc.alive, uId) === 0 || getU8(uc.faction, uId) !== 0) continue;
    const role = getU8(uc.nobleRole, uId) as UnitNobleRole;
    if (
      role === UnitNobleRole.BROKER ||
      role === UnitNobleRole.BOOKKEEPER ||
      role === UnitNobleRole.EXPEDITION_LEADER
    ) {
      const roleBonus =
        role === UnitNobleRole.BROKER ? 10 : role === UnitNobleRole.BOOKKEEPER ? 6 : 3;
      const skill = roleBonus + Math.floor(getU8(uc.skillMasonry, uId) / 3);
      if (skill > bestScore) {
        bestScore = skill;
        bestUnit = uId;
      }
    }
  }
  return {
    brokerUnitId: bestUnit,
    appraisalSkill: Math.max(bestScore, 0),
  };
}

export function getItemTradeBaseValue(world: WorldState, itemId: ItemId): number {
  const ic = world.items.columns;
  const typeId = asItemTypeId(getU16(ic.itemTypeId, itemId));
  const code = getItemTypeDef(world.raws, typeId).code;
  const count = Math.max(1, getU32(ic.count, itemId));
  const quality = getU8(ic.quality, itemId);
  let unitBase = 12;
  switch (code) {
    case "CRAFT_GOOD":
      unitBase = 24;
      break;
    case "CUT_GEM":
      unitBase = 40;
      break;
    case "GLASS_GOODS":
      unitBase = 20;
      break;
    case "FINE_TUNIC":
      unitBase = 26;
      break;
    case "BAR":
      unitBase = 30;
      break;
    case "SWORD":
    case "WAR_HAMMER":
    case "BREASTPLATE":
      unitBase = 55;
      break;
    case "DRINK":
    case "MEAL":
    case "ROAST":
      unitBase = 8;
      break;
    case "BOULDER":
    case "LOG":
    case "BLOCK":
      unitBase = 6;
      break;
    case "ARTIFACT":
      unitBase = 250;
      break;
    default:
      unitBase = 12;
      break;
  }
  const perUnit = Math.max(1, Math.round(unitBase * (1 + quality * 0.25)));
  return perUnit * count;
}

export function computeExportQuote(
  world: WorldState,
  itemId: ItemId,
  treatyModifierBps: number,
  manifestSigned: boolean,
): number {
  const rawVal = getItemTradeBaseValue(world, itemId);
  const { appraisalSkill } = getBrokerAppraisalSkill(world);
  const signedBonusBps = manifestSigned ? 500 : 0;
  const appraisalBps = Math.min(2500, appraisalSkill * 120) + signedBonusBps;
  const multBps = Math.max(5000, treatyModifierBps + appraisalBps);
  return Math.max(1, Math.floor((rawVal * multBps) / 10000));
}

export function computeImportUnitQuote(
  world: WorldState,
  baseUnitPrice: number,
  treatyModifierBps: number,
  manifestSigned: boolean,
): number {
  const { appraisalSkill } = getBrokerAppraisalSkill(world);
  const discountBps = Math.min(2000, appraisalSkill * 80 + (manifestSigned ? 400 : 0));
  const treatyRatio = treatyModifierBps > 0 ? Math.max(8000, 20000 - treatyModifierBps) : 10000;
  const effectiveBps = Math.max(6000, treatyRatio - discountBps);
  return Math.max(1, Math.floor((baseUnitPrice * effectiveBps) / 10000));
}

export function isItemExportEligible(world: WorldState, itemId: ItemId): boolean {
  const ic = world.items.columns;
  if (itemId <= 0 || itemId >= world.items.nextId) return false;
  if (getU8(ic.alive, itemId) === 0) return false;
  if (hasAnyItemReservation(world.reservations, itemId)) return false;
  if ((getU8(ic.stockFlags, itemId) & ItemStockFlag.FOR_EXPORT) !== 0) return true;
  if (getItemLocationKind(world.placement, itemId) === LocationKind.ON_TILE) {
    const spId = getStockpileAtTile(
      world.stockpiles,
      asTileIndex(getItemLocationTarget(world.placement, itemId)),
    );
    if (isStockpileForExport(world.stockpiles, spId)) return true;
  }
  return false;
}

export function listExportEligibleItems(world: WorldState): ItemId[] {
  const out: ItemId[] = [];
  for (let rawId = 1; rawId < world.items.nextId; rawId++) {
    const itemId = asItemId(rawId);
    if (isItemExportEligible(world, itemId)) {
      out.push(itemId);
    }
  }
  return out;
}

export function findTradeZoneAnchorTile(world: WorldState): TileIndex | undefined {
  const zc = world.zones.columns;
  // Prefer TRADE_ZONE (12), fallback to MARKET (7) for backwards compatibility.
  for (const targetRole of [ZoneRole.TRADE_ZONE, ZoneRole.MARKET] as const) {
    for (let rawZ = 1; rawZ < world.zones.nextId; rawZ++) {
      const zId = asZoneId(rawZ);
      if (getU8(zc.alive, zId) === 0 || getU8(zc.role, zId) !== targetRole) continue;
      const tiles = world.zones.tilesByZone.get(zId);
      if (tiles !== undefined && tiles.size > 0) {
        const first = tiles.values().next().value;
        if (first !== undefined) return first;
      }
    }
  }
  return undefined;
}

export function applySetTradePolicy(
  world: WorldState,
  itemClass: string,
  autoExportAbove: number,
  autoImportBelow: number,
  maxImportPrice: number | undefined,
  autoApprove: boolean | undefined,
): void {
  const key = itemClass.trim().toUpperCase();
  if (key.length === 0) return;
  if (!Number.isFinite(autoExportAbove) || !Number.isFinite(autoImportBelow)) return;
  if (maxImportPrice !== undefined && !Number.isFinite(maxImportPrice)) return;
  const existing = world.trade.policiesByClass.get(key);
  const resolvedMaxPrice =
    maxImportPrice !== undefined
      ? Math.max(0, Math.floor(maxImportPrice))
      : (existing?.maxImportPrice ?? 100);
  const resolvedAutoApprove = autoApprove ?? existing?.autoApprove ?? true;

  world.trade.policiesByClass.set(key, {
    itemClass: key,
    autoExportAbove: Math.max(0, Math.floor(autoExportAbove)),
    autoImportBelow: Math.max(0, Math.floor(autoImportBelow)),
    maxImportPrice: resolvedMaxPrice,
    autoApprove: resolvedAutoApprove,
  });
}

export function applyPostImportOrder(
  world: WorldState,
  itemCode: string,
  count: number,
  maxUnitPrice: number,
  bonusBps: number | undefined,
  events: SimEvent[],
): number {
  const code = itemCode.trim().toUpperCase();
  if (
    code.length === 0 ||
    !Number.isFinite(count) ||
    !Number.isFinite(maxUnitPrice) ||
    (bonusBps !== undefined && !Number.isFinite(bonusBps))
  ) {
    return 0;
  }
  const orderId = world.trade.nextImportOrderId++;
  const entry: ImportOrderEntry = {
    orderId,
    itemCode: code,
    count: Math.max(1, Math.floor(count)),
    maxUnitPrice: Math.max(1, Math.floor(maxUnitPrice)),
    bonusBps: Math.max(0, Math.min(10000, Math.floor(bonusBps ?? 1500))),
    createdTick: world.tick,
    fulfilled: false,
  };
  world.trade.importOrders.push(entry);
  events.push({
    kind: "ImportOrderPosted",
    tick: world.tick,
    orderId,
    itemCode: entry.itemCode,
    count: entry.count,
    maxUnitPrice: entry.maxUnitPrice,
    bonusBps: entry.bonusBps,
  });
  return orderId;
}

export function itemMatchesTradeClass(
  world: WorldState,
  itemId: ItemId,
  itemClass: string,
): boolean {
  const ic = world.items.columns;
  const typeId = asItemTypeId(getU16(ic.itemTypeId, itemId));
  const def = getItemTypeDef(world.raws, typeId);
  const cls = itemClass.toUpperCase();
  if (cls === "ALL" || cls === "ANY") return true;
  if (def.code.toUpperCase() === cls) return true;
  if (def.tags.includes(cls)) return true;
  if (cls === "CRAFTS" && (def.code === "CRAFT_GOOD" || def.code === "GLASS_GOODS")) return true;
  if (cls === "GEMS" && (def.code === "CUT_GEM" || def.code === "ROUGH_GEM")) return true;
  if (cls === "METAL" && (def.code === "BAR" || def.tags.includes("METAL"))) return true;
  return false;
}

export function countFortressItemsByClass(world: WorldState, itemClass: string): number {
  let total = 0;
  const ic = world.items.columns;
  for (let rawId = 1; rawId < world.items.nextId; rawId++) {
    const itemId = asItemId(rawId);
    if (getU8(ic.alive, itemId) === 0) continue;
    if (itemMatchesTradeClass(world, itemId, itemClass)) {
      total += Math.max(1, getU32(ic.count, itemId));
    }
  }
  return total;
}

export function executeTradeManifestInternal(
  world: WorldState,
  caravanId: number,
  exportItemIds: readonly ItemId[],
  importOffers: readonly {
    readonly itemCode: string;
    readonly count: number;
    readonly unitPrice?: number;
  }[],
  settleMode: TradeSettleMode,
  spawnItemAtTileFn: (
    itemCode: string,
    materialId: MaterialId,
    tileIdx: TileIndex,
    count: number,
  ) => ItemId,
  destroyItemFn: (itemId: ItemId) => void,
  events: SimEvent[],
): boolean {
  const caravan = world.trade.activeCaravans.find((c) => c.caravanId === caravanId);
  if (caravan === undefined) return false;
  const anchorTile = caravan.anchorTile ?? findTradeZoneAnchorTile(world);
  const treatyBps = caravan.treatyModifierBps;
  const manifestSigned = caravan.manifestSigned;
  const factionId = caravan.factionId;

  // 1. Price and consume valid export items.
  let exportValue = 0;
  let exportedCount = 0;
  let exportedCrafts = 0;
  let exportedWeapons = 0;
  let exportedTimber = 0;
  let exportedIron = 0;
  let exportedLuxury = 0;
  const uniqueExports = new Set<ItemId>();
  for (const itemId of exportItemIds) {
    if (uniqueExports.has(itemId)) continue;
    if (itemId <= 0 || itemId >= world.items.nextId) continue;
    if (getU8(world.items.columns.alive, itemId) === 0) continue;
    if (hasAnyItemReservation(world.reservations, itemId)) continue;
    uniqueExports.add(itemId);
    const quote = computeExportQuote(world, itemId, treatyBps, manifestSigned);
    const cnt = Math.max(1, getU32(world.items.columns.count, itemId));
    const code = getItemTypeDef(
      world.raws,
      asItemTypeId(getU16(world.items.columns.itemTypeId, itemId)),
    ).code;
    if (code === "CRAFT_GOOD" || code === "GLASS_GOODS" || code === "STATUE") {
      exportedCrafts += cnt;
    } else if (code === "SWORD" || code === "WAR_HAMMER") {
      exportedWeapons += cnt;
    } else if (code === "LOG" || code === "BLOCK") {
      exportedTimber += cnt;
    } else if (code === "BAR" || code === "BOULDER") {
      exportedIron += cnt;
    } else {
      exportedLuxury += cnt;
    }
    exportValue += quote;
    exportedCount += cnt;
  }

  // 2. Price imports strictly against remaining caravan inventory stock.
  let importValue = 0;
  let importedCount = 0;
  const remainingByOfferIdx = new Map<number, number>();
  const resolvedImports: Array<{
    readonly offerIdx: number;
    readonly itemCode: string;
    readonly materialCode: string;
    readonly count: number;
    readonly totalCost: number;
  }> = [];

  for (const req of importOffers) {
    if (!Number.isFinite(req.count)) return false;
    if (req.unitPrice !== undefined && (!Number.isFinite(req.unitPrice) || req.unitPrice < 0)) {
      return false;
    }
    let needed = Math.floor(req.count);
    if (needed <= 0) continue;
    const reqCode = req.itemCode.toUpperCase();
    for (let idx = 0; idx < caravan.inventory.length && needed > 0; idx++) {
      const offer = caravan.inventory[idx];
      if (offer === undefined) continue;
      if (offer.itemCode.toUpperCase() !== reqCode) continue;
      const remaining = remainingByOfferIdx.get(idx) ?? offer.count;
      if (remaining <= 0) continue;
      const take = Math.min(remaining, needed);
      if (take <= 0) continue;
      remainingByOfferIdx.set(idx, remaining - take);
      needed -= take;
      const unitBase = req.unitPrice ?? offer.baseUnitPrice;
      const unitQuote = computeImportUnitQuote(world, unitBase, treatyBps, manifestSigned);
      const totalCost = unitQuote * take;
      importValue += totalCost;
      importedCount += take;
      resolvedImports.push({
        offerIdx: idx,
        itemCode: reqCode,
        materialCode: offer.materialCode,
        count: take,
        totalCost,
      });
    }
  }

  // 3. Check affordability for CASH / BARTER / CREDIT.
  const netDelta = exportValue - importValue; // positive => fort receives coins; negative => fort pays
  if (!Number.isFinite(netDelta)) {
    return false;
  }
  if (settleMode === "BARTER" && netDelta < 0) {
    return false;
  }
  if (settleMode === "CASH") {
    if (netDelta < 0 && world.economy.fortressTreasury + netDelta < 0) {
      return false;
    }
    if (netDelta > 0 && netDelta > caravan.coinBudget) {
      return false;
    }
  }

  // 4. Commit exports.
  for (const itemId of uniqueExports) {
    destroyItemFn(itemId);
  }

  // 5. Commit imports onto anchor tile.
  if (anchorTile !== undefined) {
    for (const imp of resolvedImports) {
      const matId = asMaterialId(
        world.raws.materialIdByCode[imp.materialCode] ??
          world.raws.materialIdByCode["IRON"] ??
          world.raws.materialIdByCode["GRANITE"] ??
          1,
      );
      if (world.raws.itemTypeIdByCode[imp.itemCode] !== undefined) {
        spawnItemAtTileFn(imp.itemCode, matId, anchorTile, imp.count);
      }
      const offer = caravan.inventory[imp.offerIdx];
      if (offer !== undefined) {
        offer.count = Math.max(0, offer.count - imp.count);
      }
    }
  }

  // 6. Settle balance.
  if (settleMode === "CREDIT") {
    world.trade.creditBalance += netDelta;
  } else {
    world.economy.fortressTreasury = Math.max(0, world.economy.fortressTreasury + netDelta);
  }
  world.trade.totalExportsValue += exportValue;
  world.trade.totalImportsValue += importValue;
  caravan.settled = true;
  caravan.coinBudget = Math.max(0, caravan.coinBudget - Math.max(0, netDelta));

  events.push({
    kind: "TradeManifestExecuted",
    tick: world.tick,
    caravanId,
    exportedCount,
    importedCount,
    exportValue,
    importValue,
    netDelta,
    settleMode,
  });
  events.push({
    kind: "FortCaravanSettled",
    tick: world.tick,
    caravanId,
    factionId,
    originNodeId: caravan?.originNodeId ?? (0 as NodeId),
    exportedCrafts,
    exportedWeapons,
    exportedTimber,
    exportedIron,
    exportedLuxury,
    exportedValue: exportValue,
    importedValue: importValue,
  });
  return true;
}

export function tryAutoSettleCaravanByPolicies(
  world: WorldState,
  caravan: VisitingCaravan,
  spawnItemAtTileFn: (
    itemCode: string,
    materialId: MaterialId,
    tileIdx: TileIndex,
    count: number,
  ) => ItemId,
  destroyItemFn: (itemId: ItemId) => void,
  events: SimEvent[],
): boolean {
  if (caravan.settled) return false;
  const policies = [...world.trade.policiesByClass.values()].filter((p) => p.autoApprove);
  if (policies.length === 0) return false;

  const exportIds: ItemId[] = [];
  const importReqs: Array<{ readonly itemCode: string; readonly count: number }> = [];

  for (const pol of policies) {
    // Auto-export surplus eligible items.
    const currentStock = countFortressItemsByClass(world, pol.itemClass);
    if (pol.autoExportAbove >= 0 && currentStock > pol.autoExportAbove) {
      let surplus = currentStock - pol.autoExportAbove;
      for (const itemId of listExportEligibleItems(world)) {
        if (surplus <= 0) break;
        if (!itemMatchesTradeClass(world, itemId, pol.itemClass)) continue;
        exportIds.push(itemId);
        surplus -= Math.max(1, getU32(world.items.columns.count, itemId));
      }
    }

    // Auto-import shortage goods offered by this caravan.
    if (pol.autoImportBelow > 0 && currentStock < pol.autoImportBelow) {
      let needed = pol.autoImportBelow - currentStock;
      for (const offer of caravan.inventory) {
        if (needed <= 0 || offer.count <= 0) continue;
        const matches =
          offer.itemCode.toUpperCase() === pol.itemClass ||
          pol.itemClass === "ALL" ||
          pol.itemClass === "ANY";
        if (!matches) continue;
        const unitQuote = computeImportUnitQuote(
          world,
          offer.baseUnitPrice,
          caravan.treatyModifierBps,
          caravan.manifestSigned,
        );
        if (pol.maxImportPrice > 0 && unitQuote > pol.maxImportPrice) continue;
        const buyCount = Math.min(offer.count, needed);
        if (buyCount > 0) {
          importReqs.push({ itemCode: offer.itemCode, count: buyCount });
          needed -= buyCount;
        }
      }
    }
  }

  // Also fulfill any matching standing import orders.
  const pendingOrders: Array<{ readonly order: ImportOrderEntry; readonly qty: number }> = [];
  for (const order of world.trade.importOrders) {
    if (order.fulfilled || order.count <= 0) continue;
    const offer = caravan.inventory.find(
      (o) => o.itemCode.toUpperCase() === order.itemCode && o.count > 0,
    );
    if (offer === undefined) continue;
    const unitQuote = computeImportUnitQuote(
      world,
      offer.baseUnitPrice,
      caravan.treatyModifierBps,
      caravan.manifestSigned,
    );
    if (unitQuote <= order.maxUnitPrice) {
      const qty = Math.min(offer.count, order.count);
      importReqs.push({ itemCode: offer.itemCode, count: qty });
      pendingOrders.push({ order, qty });
    }
  }

  if (exportIds.length === 0 && importReqs.length === 0) return false;

  const ok = executeTradeManifestInternal(
    world,
    caravan.caravanId,
    exportIds,
    importReqs,
    "CASH",
    spawnItemAtTileFn,
    destroyItemFn,
    events,
  );
  if (ok) {
    for (const { order, qty } of pendingOrders) {
      order.count = Math.max(0, order.count - qty);
      if (order.count <= 0) order.fulfilled = true;
    }
    world.trade.autoSettledContractsCount += 1;
  }
  return ok;
}

export function stepTrade(
  world: WorldState,
  spawnItemAtTileFn: (
    itemCode: string,
    materialId: MaterialId,
    tileIdx: TileIndex,
    count: number,
  ) => ItemId,
  destroyItemFn: (itemId: ItemId) => void,
  despawnUnitFn: (unitId: UnitId) => void,
  events: SimEvent[],
): void {
  if (world.tick <= 0 || world.tick % 50 !== 0) return;
  if (world.trade.activeCaravans.length === 0) return;

  const uc = world.units.columns;

  // 1. Auto-settle standing policies & citizen luxury shopping for active caravans.
  for (const caravan of world.trade.activeCaravans) {
    if (!caravan.settled) {
      tryAutoSettleCaravanByPolicies(world, caravan, spawnItemAtTileFn, destroyItemFn, events);
    }

    // Direct citizen luxury shopping at TRADE_ZONE (paying sales tax into fortressTreasury).
    const luxOffer = caravan.inventory.find((o) => o.isExoticLuxury && o.count > 0);
    if (luxOffer !== undefined) {
      const anchorRegion = getTileRegion(world.regions, caravan.anchorTile);
      const basePrice = luxOffer.baseUnitPrice;
      const salesTax = Math.max(
        1,
        Math.floor((basePrice * world.economy.policy.salesTaxBps) / 10000),
      );
      const totalPrice = basePrice + salesTax;

      for (let rawId = 1; rawId < world.units.nextId; rawId++) {
        if (luxOffer.count <= 0) break;
        const uId = asUnitId(rawId);
        if (getU8(uc.alive, uId) === 0 || getU8(uc.faction, uId) !== 0) continue;
        if (getU16(uc.shopCooldown, uId) > 0) continue;
        const uTile = getU32(uc.tileIndex, uId) as TileIndex;
        if (getTileRegion(world.regions, uTile) !== anchorRegion) continue;
        const wallet = getI32(uc.wallet, uId);
        if (wallet < totalPrice + 5) continue;

        uc.wallet[uId] = wallet - totalPrice;
        uc.shopCooldown[uId] = 600;
        world.economy.fortressTreasury += salesTax;
        world.economy.salesTaxCollected += salesTax;
        world.trade.totalCaravanSalesTax += salesTax;
        luxOffer.count -= 1;
        recordThought(world, uId, ThoughtKind.BOUGHT_LUXURY, 12, 1600);
        events.push({
          kind: "CitizenCaravanPurchase",
          tick: world.tick,
          unitId: uId,
          caravanId: caravan.caravanId,
          itemCode: luxOffer.itemCode,
          basePrice,
          salesTax,
        });
        break; // At most one citizen purchase per caravan per 50-tick step
      }
    }
  }

  // 2. Depart expired caravans and cleanly remove their 1x1 pack animals.
  for (let i = world.trade.activeCaravans.length - 1; i >= 0; i--) {
    const caravan = world.trade.activeCaravans[i];
    if (caravan === undefined) continue;
    if (world.tick >= caravan.departAtTick) {
      for (const animalId of caravan.packAnimalUnitIds) {
        if (animalId > 0 && animalId < world.units.nextId && getU8(uc.alive, animalId) === 1) {
          despawnUnitFn(animalId);
        }
      }
      world.trade.activeCaravans.splice(i, 1);
    }
  }
}
