import { type BuildingId, NO_BUILDING } from "@adit/raws";

export const MECHANICAL_DELAY_TICKS = 3;

export interface PendingToggle {
  readonly targetId: BuildingId;
  readonly executeTick: number;
  /** -1 = toggle current state, 0 = set inactive/closed, 1 = set active/open. */
  readonly desiredState: number;
}

export interface LinkTable {
  readonly linksByTrigger: Map<BuildingId, BuildingId[]>;
  readonly triggersByTarget: Map<BuildingId, BuildingId[]>;
  readonly pendingToggles: PendingToggle[];
}

export function createLinkTable(): LinkTable {
  return {
    linksByTrigger: new Map<BuildingId, BuildingId[]>(),
    triggersByTarget: new Map<BuildingId, BuildingId[]>(),
    pendingToggles: [],
  };
}

function pushUniqueSorted(list: BuildingId[], id: BuildingId): void {
  if (!list.includes(id)) {
    list.push(id);
    list.sort((a, b) => a - b);
  }
}

function removeFromList(map: Map<BuildingId, BuildingId[]>, key: BuildingId, id: BuildingId): void {
  const list = map.get(key);
  if (list === undefined) return;
  const idx = list.indexOf(id);
  if (idx !== -1) list.splice(idx, 1);
  if (list.length === 0) map.delete(key);
}

export function addMechanismLink(
  table: LinkTable,
  triggerId: BuildingId,
  targetId: BuildingId,
): boolean {
  if (triggerId === NO_BUILDING || targetId === NO_BUILDING || triggerId === targetId) {
    return false;
  }
  let targets = table.linksByTrigger.get(triggerId);
  if (targets === undefined) {
    targets = [];
    table.linksByTrigger.set(triggerId, targets);
  }
  pushUniqueSorted(targets, targetId);

  let triggers = table.triggersByTarget.get(targetId);
  if (triggers === undefined) {
    triggers = [];
    table.triggersByTarget.set(targetId, triggers);
  }
  pushUniqueSorted(triggers, triggerId);
  return true;
}

export function removeLinksForBuilding(table: LinkTable, buildingId: BuildingId): void {
  const targets = table.linksByTrigger.get(buildingId);
  if (targets !== undefined) {
    for (const tid of [...targets]) {
      removeFromList(table.triggersByTarget, tid, buildingId);
    }
    table.linksByTrigger.delete(buildingId);
  }
  const triggers = table.triggersByTarget.get(buildingId);
  if (triggers !== undefined) {
    for (const trigId of [...triggers]) {
      removeFromList(table.linksByTrigger, trigId, buildingId);
    }
    table.triggersByTarget.delete(buildingId);
  }
  for (let i = table.pendingToggles.length - 1; i >= 0; i--) {
    if (table.pendingToggles[i]?.targetId === buildingId) {
      table.pendingToggles.splice(i, 1);
    }
  }
}

export function scheduleTargetToggle(
  table: LinkTable,
  targetId: BuildingId,
  executeTick: number,
  desiredState = -1,
): void {
  table.pendingToggles.push({ targetId, executeTick, desiredState });
}
