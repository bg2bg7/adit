import {
  asWorkOrderId,
  type ItemTypeId,
  NO_WORK_ORDER,
  type ReactionId,
  type WorkOrderId,
} from "@adit/raws";

export type WorkOrderConditionOp = "LT" | "LTE" | "GT" | "GTE";

export interface WorkOrderCondition {
  readonly itemTypeId: ItemTypeId;
  readonly op: WorkOrderConditionOp;
  readonly threshold: number;
}

export interface WorkOrderEntry {
  readonly id: WorkOrderId;
  alive: boolean;
  enabled: boolean;
  readonly reactionId: ReactionId;
  readonly batchSize: number;
  readonly conditions: readonly WorkOrderCondition[];
}

export interface WorkOrderStore {
  nextId: number;
  readonly entries: Map<WorkOrderId, WorkOrderEntry>;
}

export function createWorkOrderStore(): WorkOrderStore {
  return {
    nextId: 1,
    entries: new Map<WorkOrderId, WorkOrderEntry>(),
  };
}

export function addWorkOrder(
  store: WorkOrderStore,
  reactionId: ReactionId,
  batchSize: number,
  conditions: readonly WorkOrderCondition[],
): WorkOrderId {
  const id = asWorkOrderId(store.nextId++);
  store.entries.set(id, {
    id,
    alive: true,
    enabled: true,
    reactionId,
    batchSize: Math.max(1, batchSize | 0),
    conditions: conditions.map((c) => ({ ...c })),
  });
  return id;
}

export function removeWorkOrder(store: WorkOrderStore, id: WorkOrderId): void {
  if (id === NO_WORK_ORDER) return;
  store.entries.delete(id);
}

export function setWorkOrderEnabled(
  store: WorkOrderStore,
  id: WorkOrderId,
  enabled: boolean,
): void {
  const entry = store.entries.get(id);
  if (entry?.alive) {
    entry.enabled = enabled;
  }
}

export function checkWorkOrderConditions(
  entry: WorkOrderEntry,
  stockCountsByItemType: ReadonlyMap<ItemTypeId, number>,
): boolean {
  for (const cond of entry.conditions) {
    const actual = stockCountsByItemType.get(cond.itemTypeId) ?? 0;
    if (cond.op === "LT" && !(actual < cond.threshold)) return false;
    if (cond.op === "LTE" && !(actual <= cond.threshold)) return false;
    if (cond.op === "GT" && !(actual > cond.threshold)) return false;
    if (cond.op === "GTE" && !(actual >= cond.threshold)) return false;
  }
  return true;
}
