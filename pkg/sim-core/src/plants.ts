import type { MaterialId, TileIndex } from "@adit/raws";

export const SurfacePlantKind = {
  NONE: 0,
  TREE: 1,
  SHRUB: 2,
} as const;
export type SurfacePlantKind = (typeof SurfacePlantKind)[keyof typeof SurfacePlantKind];

export interface SurfacePlantEntry {
  readonly kind: Exclude<SurfacePlantKind, typeof SurfacePlantKind.NONE>;
  readonly materialId: MaterialId;
  /** Wood log count for TREE (3..4) or plant harvest count for SHRUB (2). */
  readonly yieldCount: number;
}

export function setSurfacePlant(
  surfacePlants: Map<TileIndex, SurfacePlantEntry>,
  tileIdx: TileIndex,
  kind: Exclude<SurfacePlantKind, typeof SurfacePlantKind.NONE>,
  materialId: MaterialId,
  yieldCount: number,
): void {
  const clamped = Math.max(1, Math.min(255, Math.floor(yieldCount)));
  surfacePlants.set(tileIdx, { kind, materialId, yieldCount: clamped });
}

export function removeSurfacePlant(
  surfacePlants: Map<TileIndex, SurfacePlantEntry>,
  tileIdx: TileIndex,
): SurfacePlantEntry | undefined {
  const existing = surfacePlants.get(tileIdx);
  if (existing !== undefined) {
    surfacePlants.delete(tileIdx);
  }
  return existing;
}

export function getSurfacePlantAt(
  surfacePlants: ReadonlyMap<TileIndex, SurfacePlantEntry>,
  tileIdx: TileIndex,
): SurfacePlantEntry | undefined {
  return surfacePlants.get(tileIdx);
}

export function getSurfacePlantKindAt(
  surfacePlants: ReadonlyMap<TileIndex, SurfacePlantEntry>,
  tileIdx: TileIndex,
): SurfacePlantKind {
  const existing = surfacePlants.get(tileIdx);
  return existing !== undefined ? existing.kind : SurfacePlantKind.NONE;
}
