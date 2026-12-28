import { asJobId, type JobId, NO_JOB } from "@adit/raws";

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
  readonly resourcesByJob: Map<JobId, Set<ResourceKey>>;
}

export function createReservationTable(): ReservationTable {
  return {
    jobByResource: new Map<ResourceKey, JobId>(),
    resourcesByJob: new Map<JobId, Set<ResourceKey>>(),
  };
}

export function getReservingJob(table: ReservationTable, kind: ResourceKind, id: number): JobId {
  return table.jobByResource.get(makeResourceKey(kind, id)) ?? NO_JOB;
}

export function isResourceReserved(
  table: ReservationTable,
  kind: ResourceKind,
  id: number,
): boolean {
  return table.jobByResource.has(makeResourceKey(kind, id));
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
  const key = makeResourceKey(kind, id);
  const existing = table.jobByResource.get(key);
  if (existing !== undefined) {
    return existing === jobId;
  }
  table.jobByResource.set(key, jobId);
  let set = table.resourcesByJob.get(jobId);
  if (set === undefined) {
    set = new Set<ResourceKey>();
    table.resourcesByJob.set(jobId, set);
  }
  set.add(key);
  return true;
}

export function releaseResource(
  table: ReservationTable,
  jobId: JobId,
  kind: ResourceKind,
  id: number,
): boolean {
  const key = makeResourceKey(kind, id);
  const owner = table.jobByResource.get(key);
  if (owner !== jobId) return false;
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
  const set = table.resourcesByJob.get(jobId);
  if (set === undefined) return [];
  const released: ResourceRef[] = [];
  for (const key of set) {
    if (table.jobByResource.get(key) === jobId) {
      table.jobByResource.delete(key);
    }
    released.push(parseResourceKey(key));
  }
  table.resourcesByJob.delete(jobId);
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
