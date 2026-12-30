import { asItemId, asJobId, type ItemId, type JobId, NO_JOB } from "@adit/raws";

export const ResourceKind = {
  ITEM: 1,
  TILE: 2,
  WORKSHOP_SLOT: 3,
  BUILDING: 4,
  UNIT: 5,
} as const;
export type ResourceKind = (typeof ResourceKind)[keyof typeof ResourceKind];

export type ResourceKey = string;

export interface ResourceRef {
  readonly kind: ResourceKind;
  readonly id: number;
}

export interface PartialReservationEntry {
  readonly jobId: JobId;
  readonly itemId: ItemId;
  readonly count: number;
}

export function makeResourceKey(kind: ResourceKind, id: number): ResourceKey {
  return `${kind}:${id}`;
}

export function parseResourceKey(key: ResourceKey): ResourceRef {
  const sep = key.indexOf(":");
  if (sep === -1) {
    throw new Error(`Invalid resource key: ${key}`);
  }
  const kind = Number.parseInt(key.slice(0, sep), 10) as ResourceKind;
  const id = Number.parseInt(key.slice(sep + 1), 10);
  if (
    (kind !== ResourceKind.ITEM &&
      kind !== ResourceKind.TILE &&
      kind !== ResourceKind.WORKSHOP_SLOT &&
      kind !== ResourceKind.BUILDING &&
      kind !== ResourceKind.UNIT) ||
    !Number.isInteger(id) ||
    id < 0
  ) {
    throw new Error(`Corrupt resource key: ${key}`);
  }
  return { kind, id };
}

export interface ReservationTable {
  readonly jobByResource: Map<ResourceKey, JobId>;
  /** Zero-allocation numeric mirror of jobByResource keyed by `id * 8 + kind`. */
  readonly jobByNumericKey: Map<number, JobId>;
  readonly resourcesByJob: Map<JobId, Set<ResourceKey>>;
  /** Partial item-stack reservations: itemId -> (jobId -> reservedQty). */
  readonly partialItemJobs: Map<ItemId, Map<JobId, number>>;
  /** Reverse index for O(1) job release: jobId -> (itemId -> reservedQty). */
  readonly partialItemsByJob: Map<JobId, Map<ItemId, number>>;
  /** Cached sum of partial reservations per ItemId. */
  readonly itemReservedCount: Map<ItemId, number>;
}

export function createReservationTable(): ReservationTable {
  return {
    jobByResource: new Map<ResourceKey, JobId>(),
    jobByNumericKey: new Map<number, JobId>(),
    resourcesByJob: new Map<JobId, Set<ResourceKey>>(),
    partialItemJobs: new Map<ItemId, Map<JobId, number>>(),
    partialItemsByJob: new Map<JobId, Map<ItemId, number>>(),
    itemReservedCount: new Map<ItemId, number>(),
  };
}

export function getReservingJob(table: ReservationTable, kind: ResourceKind, id: number): JobId {
  return table.jobByNumericKey.get(id * 8 + kind) ?? NO_JOB;
}

export function isResourceReserved(
  table: ReservationTable,
  kind: ResourceKind,
  id: number,
): boolean {
  return table.jobByNumericKey.has(id * 8 + kind);
}

export function getItemReservedCount(table: ReservationTable, itemId: ItemId): number {
  return table.itemReservedCount.get(itemId) ?? 0;
}

export function getPartialReservationCount(
  table: ReservationTable,
  jobId: JobId,
  itemId: ItemId,
): number {
  return table.partialItemsByJob.get(jobId)?.get(itemId) ?? 0;
}

export function isItemFullyReserved(
  table: ReservationTable,
  itemId: ItemId,
  itemCount: number,
): boolean {
  if (isResourceReserved(table, ResourceKind.ITEM, itemId)) return true;
  return getItemReservedCount(table, itemId) >= itemCount;
}

export function getAvailableItemCount(
  table: ReservationTable,
  itemId: ItemId,
  itemCount: number,
): number {
  if (isResourceReserved(table, ResourceKind.ITEM, itemId)) return 0;
  return Math.max(0, itemCount - getItemReservedCount(table, itemId));
}

export function hasAnyItemReservation(table: ReservationTable, itemId: ItemId): boolean {
  return (
    isResourceReserved(table, ResourceKind.ITEM, itemId) || getItemReservedCount(table, itemId) > 0
  );
}

export function getAllReservingJobsForItem(table: ReservationTable, itemId: ItemId): JobId[] {
  const result = new Set<JobId>();
  const exclusive = getReservingJob(table, ResourceKind.ITEM, itemId);
  if (exclusive !== NO_JOB) {
    result.add(exclusive);
  }
  const partial = table.partialItemJobs.get(itemId);
  if (partial !== undefined) {
    for (const jId of partial.keys()) {
      result.add(jId);
    }
  }
  return [...result].sort((a, b) => a - b);
}

export function reserveResource(
  table: ReservationTable,
  jobId: JobId,
  kind: ResourceKind,
  id: number,
): boolean {
  if (jobId === NO_JOB) {
    throw new Error("Cannot reserve a resource for NO_JOB");
  }
  if (kind === ResourceKind.ITEM && (table.itemReservedCount.get(asItemId(id)) ?? 0) > 0) {
    return false;
  }
  const numKey = id * 8 + kind;
  const existing = table.jobByNumericKey.get(numKey);
  if (existing !== undefined) {
    return existing === jobId;
  }
  const key = makeResourceKey(kind, id);
  table.jobByResource.set(key, jobId);
  table.jobByNumericKey.set(numKey, jobId);
  let set = table.resourcesByJob.get(jobId);
  if (set === undefined) {
    set = new Set<ResourceKey>();
    table.resourcesByJob.set(jobId, set);
  }
  set.add(key);
  return true;
}

export function reserveItemPartial(
  table: ReservationTable,
  jobId: JobId,
  itemId: ItemId,
  qty: number,
  totalItemCount: number,
): boolean {
  if (jobId === NO_JOB) {
    throw new Error("Cannot partially reserve an item for NO_JOB");
  }
  if (!Number.isInteger(qty) || qty <= 0) return false;
  if (isResourceReserved(table, ResourceKind.ITEM, itemId)) return false;
  const curTotal = table.itemReservedCount.get(itemId) ?? 0;
  if (curTotal + qty > totalItemCount) return false;

  let itemJobs = table.partialItemJobs.get(itemId);
  if (itemJobs === undefined) {
    itemJobs = new Map<JobId, number>();
    table.partialItemJobs.set(itemId, itemJobs);
  }
  itemJobs.set(jobId, (itemJobs.get(jobId) ?? 0) + qty);

  let jobItems = table.partialItemsByJob.get(jobId);
  if (jobItems === undefined) {
    jobItems = new Map<ItemId, number>();
    table.partialItemsByJob.set(jobId, jobItems);
  }
  jobItems.set(itemId, (jobItems.get(itemId) ?? 0) + qty);

  table.itemReservedCount.set(itemId, curTotal + qty);
  return true;
}

export function releaseItemPartial(
  table: ReservationTable,
  jobId: JobId,
  itemId: ItemId,
  qty?: number,
): number {
  const jobItems = table.partialItemsByJob.get(jobId);
  if (jobItems === undefined) return 0;
  const existing = jobItems.get(itemId);
  if (existing === undefined || existing <= 0) return 0;
  const toRelease = qty === undefined ? existing : Math.min(existing, Math.max(0, qty | 0));
  if (toRelease <= 0) return 0;

  const nextJobQty = existing - toRelease;
  if (nextJobQty <= 0) {
    jobItems.delete(itemId);
    if (jobItems.size === 0) {
      table.partialItemsByJob.delete(jobId);
    }
  } else {
    jobItems.set(itemId, nextJobQty);
  }

  const itemJobs = table.partialItemJobs.get(itemId);
  if (itemJobs !== undefined) {
    if (nextJobQty <= 0) {
      itemJobs.delete(jobId);
      if (itemJobs.size === 0) {
        table.partialItemJobs.delete(itemId);
      }
    } else {
      itemJobs.set(jobId, nextJobQty);
    }
  }

  const curTotal = table.itemReservedCount.get(itemId) ?? 0;
  const nextTotal = curTotal - toRelease;
  if (nextTotal <= 0) {
    table.itemReservedCount.delete(itemId);
  } else {
    table.itemReservedCount.set(itemId, nextTotal);
  }
  return toRelease;
}

export function releaseResource(
  table: ReservationTable,
  jobId: JobId,
  kind: ResourceKind,
  id: number,
): boolean {
  const numKey = id * 8 + kind;
  const owner = table.jobByNumericKey.get(numKey);
  if (owner !== jobId) return false;
  table.jobByNumericKey.delete(numKey);
  const key = makeResourceKey(kind, id);
  table.jobByResource.delete(key);
  const set = table.resourcesByJob.get(jobId);
  if (set !== undefined) {
    set.delete(key);
    if (set.size === 0) {
      table.resourcesByJob.delete(jobId);
    }
  }
  return true;
}

export function releaseAllForJob(table: ReservationTable, jobId: JobId): ResourceRef[] {
  const released: ResourceRef[] = [];
  const set = table.resourcesByJob.get(jobId);
  if (set !== undefined) {
    for (const key of set) {
      const ref = parseResourceKey(key);
      if (table.jobByResource.get(key) === jobId) {
        table.jobByResource.delete(key);
        table.jobByNumericKey.delete(ref.id * 8 + ref.kind);
      }
      released.push(ref);
    }
    table.resourcesByJob.delete(jobId);
  }

  const partialItems = table.partialItemsByJob.get(jobId);
  if (partialItems !== undefined) {
    for (const [itemId, qty] of partialItems) {
      const itemJobs = table.partialItemJobs.get(itemId);
      if (itemJobs !== undefined) {
        itemJobs.delete(jobId);
        if (itemJobs.size === 0) {
          table.partialItemJobs.delete(itemId);
        }
      }
      const curTotal = table.itemReservedCount.get(itemId) ?? 0;
      const nextTotal = curTotal - qty;
      if (nextTotal <= 0) {
        table.itemReservedCount.delete(itemId);
      } else {
        table.itemReservedCount.set(itemId, nextTotal);
      }
      released.push({ kind: ResourceKind.ITEM, id: itemId });
    }
    table.partialItemsByJob.delete(jobId);
  }

  return released;
}

export function getJobReservations(table: ReservationTable, jobId: JobId): ResourceRef[] {
  const set = table.resourcesByJob.get(jobId);
  if (set === undefined) return [];
  return [...set].sort().map(parseResourceKey);
}

export function getAllReservationEntriesSorted(
  table: ReservationTable,
): readonly { readonly jobId: JobId; readonly kind: ResourceKind; readonly id: number }[] {
  const entries: { jobId: JobId; kind: ResourceKind; id: number }[] = [];
  const keys = [...table.jobByResource.keys()].sort();
  for (const key of keys) {
    const jobId = table.jobByResource.get(key);
    if (jobId === undefined) continue;
    const ref = parseResourceKey(key);
    entries.push({ jobId: asJobId(jobId), kind: ref.kind, id: ref.id });
  }
  return entries;
}

export function getAllPartialReservationEntriesSorted(
  table: ReservationTable,
): readonly PartialReservationEntry[] {
  const entries: PartialReservationEntry[] = [];
  const itemIds = [...table.partialItemJobs.keys()].sort((a, b) => a - b);
  for (const itemId of itemIds) {
    const jobMap = table.partialItemJobs.get(itemId);
    if (jobMap === undefined) continue;
    const jobIds = [...jobMap.keys()].sort((a, b) => a - b);
    for (const jobId of jobIds) {
      const count = jobMap.get(jobId);
      if (count === undefined || count <= 0) continue;
      entries.push({ jobId, itemId, count });
    }
  }
  return entries;
}
