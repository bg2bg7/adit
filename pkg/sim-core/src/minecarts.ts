import {
  asItemTypeId,
  asMaterialId,
  asWorkshopTypeId,
  type BuildingId,
  getItemTypeDef,
  type ItemId,
  type ItemTypeId,
  type MaterialId,
  NO_ITEM,
  NO_WORKSHOP_TYPE,
  type TileIndex,
} from "@adit/raws";
import {
  coordsToIndex,
  getTileShapeAt,
  inBounds,
  indexToX,
  indexToY,
  indexToZ,
  isTileWalkableAt,
  TileShape,
} from "./grid";
import type { SimEvent, WorldState } from "./sim";
import { getU8, getU16, getU32 } from "./soa/access";
import { BuildingStatus, getBuildingCenterTile, isBuildingAlive } from "./stores/buildings";
import { getItemsOnTile } from "./tables/placement";
import { hasAnyItemReservation } from "./tables/reservation";

export type MinecartPhase = "LOADING" | "TO_UNLOAD" | "UNLOADING" | "TO_LOAD";

export const DEFAULT_MINECART_CAPACITY = 30;
export const UNPOWERED_TICKS_PER_TILE = 2;
export const POWERED_TICKS_PER_TILE = 1;

export interface MinecartCargoEntry {
  readonly itemTypeId: ItemTypeId;
  readonly materialId: MaterialId;
  readonly count: number;
  readonly quality: number;
  readonly stockFlags: number;
}

export interface MinecartRoute {
  readonly routeId: number;
  readonly loadingBayId: BuildingId;
  readonly unloadingBayId: BuildingId;
  readonly itemTypeId: ItemTypeId;
  readonly itemTypeCode: string;
  readonly trackTiles: readonly TileIndex[];
  readonly powered: boolean;
  readonly ticksPerTile: number;
  readonly cartCapacity: number;
  readonly cartItemId: ItemId;
  cursorIndex: number;
  phase: MinecartPhase;
  tickCooldown: number;
  cargo: MinecartCargoEntry[];
  totalDelivered: number;
}

export interface MinecartState {
  nextRouteId: number;
  readonly routes: Map<number, MinecartRoute>;
}

export interface CreateMinecartRouteParams {
  readonly loadingBayId: BuildingId;
  readonly unloadingBayId: BuildingId;
  readonly trackTiles: readonly { readonly x: number; readonly y: number; readonly z: number }[];
  readonly itemTypeCode: string;
  readonly powered?: boolean | undefined;
  readonly cartItemId?: ItemId | undefined;
}

export interface MinecartItemCallbacks {
  readonly consumeItem: (world: WorldState, itemId: ItemId, amount: number) => void;
  readonly spawnOrMergeItemOnTile: (
    world: WorldState,
    itemTypeId: ItemTypeId,
    materialId: MaterialId,
    count: number,
    x: number,
    y: number,
    z: number,
    quality?: number,
    stockFlags?: number,
  ) => ItemId;
}

export function createMinecartState(): MinecartState {
  return {
    nextRouteId: 1,
    routes: new Map<number, MinecartRoute>(),
  };
}

export function encodeMinecartPhase(phase: MinecartPhase): number {
  switch (phase) {
    case "LOADING":
      return 0;
    case "TO_UNLOAD":
      return 1;
    case "UNLOADING":
      return 2;
    case "TO_LOAD":
      return 3;
  }
}

export function decodeMinecartPhase(code: number): MinecartPhase {
  switch (code) {
    case 0:
      return "LOADING";
    case 1:
      return "TO_UNLOAD";
    case 2:
      return "UNLOADING";
    case 3:
      return "TO_LOAD";
    default:
      throw new Error(`Invalid minecart phase code: ${code}`);
  }
}

function isTrackStepContinuous(world: WorldState, fromIdx: TileIndex, toIdx: TileIndex): boolean {
  const fx = indexToX(world.grid, fromIdx);
  const fy = indexToY(world.grid, fromIdx);
  const fz = indexToZ(world.grid, fromIdx);
  const tx = indexToX(world.grid, toIdx);
  const ty = indexToY(world.grid, toIdx);
  const tz = indexToZ(world.grid, toIdx);
  const dx = Math.abs(tx - fx);
  const dy = Math.abs(ty - fy);
  const dz = tz - fz;

  if (dz === 0) {
    return dx + dy === 1;
  }
  if (Math.abs(dz) !== 1 || dx + dy > 1) {
    return false;
  }
  const fromShape = getTileShapeAt(world.grid, fromIdx);
  const toShape = getTileShapeAt(world.grid, toIdx);
  if (dz === 1) {
    if (dx + dy === 0) {
      const canAscendStair =
        fromShape === TileShape.STAIR_UP || fromShape === TileShape.STAIR_UP_DOWN;
      const canReceiveStair =
        toShape === TileShape.STAIR_DOWN || toShape === TileShape.STAIR_UP_DOWN;
      return canAscendStair && canReceiveStair;
    }
    return dx + dy === 1 && fromShape === TileShape.RAMP_UP;
  }
  if (dx + dy === 0) {
    const canDescendStair =
      fromShape === TileShape.STAIR_DOWN || fromShape === TileShape.STAIR_UP_DOWN;
    const canReceiveStair = toShape === TileShape.STAIR_UP || toShape === TileShape.STAIR_UP_DOWN;
    return canDescendStair && canReceiveStair;
  }
  return dx + dy === 1 && toShape === TileShape.RAMP_UP;
}

function isEndpointConnectedToBay(
  world: WorldState,
  endpointTile: TileIndex,
  bayTile: TileIndex,
): boolean {
  const ex = indexToX(world.grid, endpointTile);
  const ey = indexToY(world.grid, endpointTile);
  const ez = indexToZ(world.grid, endpointTile);
  const bx = indexToX(world.grid, bayTile);
  const by = indexToY(world.grid, bayTile);
  const bz = indexToZ(world.grid, bayTile);
  return ez === bz && Math.abs(ex - bx) + Math.abs(ey - by) <= 1;
}

export function createMinecartRoute(
  world: WorldState,
  params: CreateMinecartRouteParams,
  events: SimEvent[],
): number | null {
  if (params.loadingBayId === params.unloadingBayId) return null;
  if (
    !isBuildingAlive(world.buildings, params.loadingBayId) ||
    !isBuildingAlive(world.buildings, params.unloadingBayId)
  ) {
    return null;
  }
  const loadWsType = asWorkshopTypeId(
    getU16(world.buildings.columns.workshopTypeId, params.loadingBayId),
  );
  const unloadWsType = asWorkshopTypeId(
    getU16(world.buildings.columns.workshopTypeId, params.unloadingBayId),
  );
  if (
    world.loadingBayWorkshopTypeId !== NO_WORKSHOP_TYPE &&
    loadWsType !== world.loadingBayWorkshopTypeId
  ) {
    return null;
  }
  if (
    world.unloadingBayWorkshopTypeId !== NO_WORKSHOP_TYPE &&
    unloadWsType !== world.unloadingBayWorkshopTypeId
  ) {
    return null;
  }

  const itemTypeId = world.raws.itemTypeIdByCode[params.itemTypeCode];
  if (itemTypeId === undefined) return null;

  if (params.trackTiles.length < 2) return null;

  const trackTileIndices: TileIndex[] = [];
  for (const pt of params.trackTiles) {
    if (!Number.isInteger(pt.x) || !Number.isInteger(pt.y) || !Number.isInteger(pt.z)) {
      return null;
    }
    if (!inBounds(world.grid, pt.x, pt.y, pt.z)) {
      return null;
    }
    const idx = coordsToIndex(world.grid, pt.x, pt.y, pt.z);
    if (!isTileWalkableAt(world.grid, idx)) {
      return null;
    }
    if (trackTileIndices.length > 0) {
      const prevIdx = trackTileIndices[trackTileIndices.length - 1];
      if (prevIdx === undefined || !isTrackStepContinuous(world, prevIdx, idx)) {
        return null;
      }
    }
    trackTileIndices.push(idx);
  }

  const firstTrack = trackTileIndices[0];
  const lastTrack = trackTileIndices[trackTileIndices.length - 1];
  if (firstTrack === undefined || lastTrack === undefined) return null;

  const loadingCenter = getBuildingCenterTile(world.buildings, world.grid, params.loadingBayId);
  const unloadingCenter = getBuildingCenterTile(world.buildings, world.grid, params.unloadingBayId);
  if (!isEndpointConnectedToBay(world, firstTrack, loadingCenter)) return null;
  if (!isEndpointConnectedToBay(world, lastTrack, unloadingCenter)) return null;

  let cartItemId: ItemId = NO_ITEM;
  let cartCapacity = DEFAULT_MINECART_CAPACITY;
  if (params.cartItemId !== undefined && params.cartItemId !== NO_ITEM) {
    if (
      params.cartItemId <= NO_ITEM ||
      params.cartItemId >= world.items.nextId ||
      getU8(world.items.columns.alive, params.cartItemId) === 0
    ) {
      return null;
    }
    if (hasAnyItemReservation(world.reservations, params.cartItemId)) {
      return null;
    }
    for (const existing of world.minecarts.routes.values()) {
      if (existing.cartItemId === params.cartItemId) {
        return null;
      }
    }
    const cartTypeId = asItemTypeId(getU16(world.items.columns.itemTypeId, params.cartItemId));
    const cartDef = getItemTypeDef(world.raws, cartTypeId);
    if (!cartDef.isCart) {
      return null;
    }
    cartItemId = params.cartItemId;
    if (cartDef.cartCapacity > 0) {
      cartCapacity = cartDef.cartCapacity;
    }
  }

  const powered = params.powered === true;
  const ticksPerTile = powered ? POWERED_TICKS_PER_TILE : UNPOWERED_TICKS_PER_TILE;
  const routeId = world.minecarts.nextRouteId++;
  const route: MinecartRoute = {
    routeId,
    loadingBayId: params.loadingBayId,
    unloadingBayId: params.unloadingBayId,
    itemTypeId,
    itemTypeCode: params.itemTypeCode,
    trackTiles: trackTileIndices,
    powered,
    ticksPerTile,
    cartCapacity,
    cartItemId,
    cursorIndex: 0,
    phase: "LOADING",
    tickCooldown: 0,
    cargo: [],
    totalDelivered: 0,
  };
  world.minecarts.routes.set(routeId, route);
  events.push({
    kind: "MinecartRouteCreated",
    tick: world.tick,
    routeId,
    loadingBayId: params.loadingBayId,
    unloadingBayId: params.unloadingBayId,
    itemTypeCode: params.itemTypeCode,
    trackLength: trackTileIndices.length,
    powered,
  });
  return routeId;
}

function getRouteCargoCount(route: MinecartRoute): number {
  let total = 0;
  for (const entry of route.cargo) {
    total += entry.count;
  }
  return total;
}

function addRouteCargo(route: MinecartRoute, entry: MinecartCargoEntry): void {
  for (let i = 0; i < route.cargo.length; i++) {
    const cur = route.cargo[i];
    if (
      cur !== undefined &&
      cur.itemTypeId === entry.itemTypeId &&
      cur.materialId === entry.materialId &&
      cur.quality === entry.quality &&
      cur.stockFlags === entry.stockFlags
    ) {
      route.cargo[i] = {
        itemTypeId: cur.itemTypeId,
        materialId: cur.materialId,
        count: cur.count + entry.count,
        quality: cur.quality,
        stockFlags: cur.stockFlags,
      };
      return;
    }
  }
  route.cargo.push(entry);
}

function findSafeFlushTile(world: WorldState, route: MinecartRoute): TileIndex | null {
  const curTile = route.trackTiles[route.cursorIndex];
  if (curTile !== undefined && isTileWalkableAt(world.grid, curTile)) {
    return curTile;
  }
  if (isBuildingAlive(world.buildings, route.loadingBayId)) {
    const loadTile = getBuildingCenterTile(world.buildings, world.grid, route.loadingBayId);
    if (isTileWalkableAt(world.grid, loadTile)) return loadTile;
  }
  if (isBuildingAlive(world.buildings, route.unloadingBayId)) {
    const unloadTile = getBuildingCenterTile(world.buildings, world.grid, route.unloadingBayId);
    if (isTileWalkableAt(world.grid, unloadTile)) return unloadTile;
  }
  for (const tile of route.trackTiles) {
    if (isTileWalkableAt(world.grid, tile)) return tile;
  }
  return null;
}

function flushMinecartCargo(
  world: WorldState,
  route: MinecartRoute,
  callbacks: MinecartItemCallbacks,
): void {
  if (route.cargo.length === 0) return;
  const targetTile = findSafeFlushTile(world, route);
  if (targetTile !== null) {
    const tx = indexToX(world.grid, targetTile);
    const ty = indexToY(world.grid, targetTile);
    const tz = indexToZ(world.grid, targetTile);
    for (const entry of route.cargo) {
      if (entry.count <= 0) continue;
      callbacks.spawnOrMergeItemOnTile(
        world,
        entry.itemTypeId,
        entry.materialId,
        entry.count,
        tx,
        ty,
        tz,
        entry.quality,
        entry.stockFlags,
      );
    }
  }
  route.cargo = [];
}

export function removeMinecartRoute(
  world: WorldState,
  routeId: number,
  events: SimEvent[],
  callbacks: MinecartItemCallbacks,
): boolean {
  const route = world.minecarts.routes.get(routeId);
  if (route === undefined) return false;
  flushMinecartCargo(world, route, callbacks);
  world.minecarts.routes.delete(routeId);
  events.push({
    kind: "MinecartRouteRemoved",
    tick: world.tick,
    routeId,
    loadingBayId: route.loadingBayId,
    unloadingBayId: route.unloadingBayId,
  });
  return true;
}

export function cleanupMinecartRoutesForBuilding(
  world: WorldState,
  buildingId: BuildingId,
  events: SimEvent[],
  callbacks: MinecartItemCallbacks,
): void {
  if (world.minecarts.routes.size === 0) return;
  const affected: number[] = [];
  for (const [routeId, route] of world.minecarts.routes) {
    if (route.loadingBayId === buildingId || route.unloadingBayId === buildingId) {
      affected.push(routeId);
    }
  }
  for (const routeId of affected) {
    removeMinecartRoute(world, routeId, events, callbacks);
  }
}

export function isItemProtectedByMinecartLoadingBay(
  world: WorldState,
  tileIndex: TileIndex,
  itemTypeId: ItemTypeId,
): boolean {
  if (world.minecarts.routes.size === 0) return false;
  for (const route of world.minecarts.routes.values()) {
    if (route.itemTypeId !== itemTypeId) continue;
    if (!isBuildingAlive(world.buildings, route.loadingBayId)) continue;
    const loadTile = getBuildingCenterTile(world.buildings, world.grid, route.loadingBayId);
    if (tileIndex === loadTile) return true;
    if (route.trackTiles[0] === tileIndex) return true;
  }
  return false;
}

function loadFromTile(
  world: WorldState,
  route: MinecartRoute,
  tileIdx: TileIndex,
  callbacks: MinecartItemCallbacks,
): void {
  let remainingCap = route.cartCapacity - getRouteCargoCount(route);
  if (remainingCap <= 0) return;
  const items = [...getItemsOnTile(world.placement, tileIdx)];
  for (const itemId of items) {
    if (remainingCap <= 0) break;
    if (getU8(world.items.columns.alive, itemId) === 0) continue;
    if (hasAnyItemReservation(world.reservations, itemId)) continue;
    const itType = asItemTypeId(getU16(world.items.columns.itemTypeId, itemId));
    if (itType !== route.itemTypeId) continue;
    const curCount = getU32(world.items.columns.count, itemId);
    if (curCount <= 0) continue;
    const take = Math.min(curCount, remainingCap);
    const materialId = asMaterialId(getU16(world.items.columns.materialId, itemId));
    const quality = getU8(world.items.columns.quality, itemId);
    const stockFlags = getU8(world.items.columns.stockFlags, itemId);
    callbacks.consumeItem(world, itemId, take);
    addRouteCargo(route, {
      itemTypeId: itType,
      materialId,
      count: take,
      quality,
      stockFlags,
    });
    remainingCap -= take;
  }
}

export function stepMinecartRoutes(
  world: WorldState,
  events: SimEvent[],
  callbacks: MinecartItemCallbacks,
): void {
  if (world.minecarts.routes.size === 0) return;

  const bc = world.buildings.columns;
  const toRemove: number[] = [];

  for (const [routeId, route] of world.minecarts.routes) {
    if (
      !isBuildingAlive(world.buildings, route.loadingBayId) ||
      !isBuildingAlive(world.buildings, route.unloadingBayId)
    ) {
      toRemove.push(routeId);
      continue;
    }
    if (
      getU8(bc.status, route.loadingBayId) !== BuildingStatus.COMPLETE ||
      getU8(bc.status, route.unloadingBayId) !== BuildingStatus.COMPLETE
    ) {
      continue;
    }

    if (route.tickCooldown > 0) {
      route.tickCooldown--;
      continue;
    }

    switch (route.phase) {
      case "LOADING": {
        const loadCenter = getBuildingCenterTile(world.buildings, world.grid, route.loadingBayId);
        loadFromTile(world, route, loadCenter, callbacks);
        const firstTrack = route.trackTiles[0];
        if (firstTrack !== undefined && firstTrack !== loadCenter) {
          loadFromTile(world, route, firstTrack, callbacks);
        }
        if (getRouteCargoCount(route) > 0) {
          route.phase = "TO_UNLOAD";
          route.tickCooldown = Math.max(0, route.ticksPerTile - 1);
        }
        break;
      }

      case "TO_UNLOAD": {
        const lastIndex = route.trackTiles.length - 1;
        if (route.cursorIndex < lastIndex) {
          const nextTile = route.trackTiles[route.cursorIndex + 1];
          if (nextTile !== undefined && isTileWalkableAt(world.grid, nextTile)) {
            route.cursorIndex++;
            if (route.cursorIndex >= lastIndex) {
              route.phase = "UNLOADING";
              route.tickCooldown = 0;
            } else {
              route.tickCooldown = Math.max(0, route.ticksPerTile - 1);
            }
          }
        } else {
          route.phase = "UNLOADING";
          route.tickCooldown = 0;
        }
        break;
      }

      case "UNLOADING": {
        const unloadCenter = getBuildingCenterTile(
          world.buildings,
          world.grid,
          route.unloadingBayId,
        );
        const ux = indexToX(world.grid, unloadCenter);
        const uy = indexToY(world.grid, unloadCenter);
        const uz = indexToZ(world.grid, unloadCenter);
        let delivered = 0;
        for (const entry of route.cargo) {
          if (entry.count <= 0) continue;
          callbacks.spawnOrMergeItemOnTile(
            world,
            entry.itemTypeId,
            entry.materialId,
            entry.count,
            ux,
            uy,
            uz,
            entry.quality,
            entry.stockFlags,
          );
          delivered += entry.count;
        }
        route.cargo = [];
        if (delivered > 0) {
          route.totalDelivered += delivered;
          events.push({
            kind: "MinecartCargoDelivered",
            tick: world.tick,
            routeId: route.routeId,
            loadingBayId: route.loadingBayId,
            unloadingBayId: route.unloadingBayId,
            itemTypeCode: route.itemTypeCode,
            count: delivered,
            x: ux,
            y: uy,
            z: uz,
          });
        }
        route.phase = "TO_LOAD";
        route.tickCooldown = Math.max(0, route.ticksPerTile - 1);
        break;
      }

      case "TO_LOAD": {
        if (route.cursorIndex > 0) {
          const prevTile = route.trackTiles[route.cursorIndex - 1];
          if (prevTile !== undefined && isTileWalkableAt(world.grid, prevTile)) {
            route.cursorIndex--;
            if (route.cursorIndex <= 0) {
              route.cursorIndex = 0;
              route.phase = "LOADING";
              route.tickCooldown = 0;
            } else {
              route.tickCooldown = Math.max(0, route.ticksPerTile - 1);
            }
          }
        } else {
          route.phase = "LOADING";
          route.tickCooldown = 0;
        }
        break;
      }
    }
  }

  for (const routeId of toRemove) {
    removeMinecartRoute(world, routeId, events, callbacks);
  }
}
