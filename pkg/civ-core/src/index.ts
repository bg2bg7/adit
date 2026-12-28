import type { NodeId } from "@adit/raws";

export const CIV_SCHEMA_VERSION = 1;

export type CivCommand = {
  readonly kind: "AdvanceCivDay";
  readonly dayIndex: number;
};

export type CivEvent = {
  readonly kind: "CivDayAdvanced";
  readonly dayIndex: number;
  readonly nodeCount: number;
};

export interface ReadonlyCivWorldState {
  readonly schemaVersion: number;
  readonly day: number;
  readonly nodeIds: readonly NodeId[];
}
