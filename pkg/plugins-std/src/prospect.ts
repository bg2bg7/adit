import type { ReadonlyWorldView } from "@adit/protocol";
import { MAT_AIR, type RawRegistry } from "@adit/raws";

export interface ProspectReport {
  readonly width: number;
  readonly height: number;
  readonly depth: number;
  readonly totalSolidTiles: number;
  readonly byMaterialClass: Readonly<Record<string, number>>;
  readonly byMaterialCode: Readonly<Record<string, number>>;
  readonly strataByZ: readonly {
    readonly z: number;
    readonly dominantClass: string;
    readonly solidCount: number;
    readonly liquidCount: number;
  }[];
}

/**
 * Inspects embark strata, rock classes, ores, coal, clay, and liquid counts
 * strictly through ReadonlyWorldView.
 */
export function prospectWorld(view: ReadonlyWorldView, raws: RawRegistry): ProspectReport {
  const byMaterialClass: Record<string, number> = {};
  const byMaterialCode: Record<string, number> = {};
  const strataByZ: { z: number; dominantClass: string; solidCount: number; liquidCount: number }[] =
    [];
  let totalSolidTiles = 0;

  for (let z = 0; z < view.depth; z++) {
    const classAtZ: Record<string, number> = {};
    let solidCount = 0;
    let liquidCount = 0;
    for (let y = 0; y < view.height; y++) {
      for (let x = 0; x < view.width; x++) {
        if (view.getTileLiquid(x, y, z) > 0) liquidCount++;
        const shape = view.getTileShape(x, y, z);
        if (shape === 0) continue; // OPEN_SPACE
        const matId = view.getTileMaterial(x, y, z);
        if (matId === MAT_AIR) continue;
        const matDef = raws.materialsById[matId];
        if (matDef === undefined) continue;
        if (shape === 1) {
          solidCount++;
          totalSolidTiles++;
        }
        byMaterialClass[matDef.materialClass] = (byMaterialClass[matDef.materialClass] ?? 0) + 1;
        byMaterialCode[matDef.code] = (byMaterialCode[matDef.code] ?? 0) + 1;
        classAtZ[matDef.materialClass] = (classAtZ[matDef.materialClass] ?? 0) + 1;
      }
    }
    let dominantClass = "AIR";
    let best = 0;
    for (const [cls, count] of Object.entries(classAtZ)) {
      if (count > best) {
        best = count;
        dominantClass = cls;
      }
    }
    strataByZ.push({ z, dominantClass, solidCount, liquidCount });
  }

  return Object.freeze({
    width: view.width,
    height: view.height,
    depth: view.depth,
    totalSolidTiles,
    byMaterialClass: Object.freeze(byMaterialClass),
    byMaterialCode: Object.freeze(byMaterialCode),
    strataByZ: Object.freeze(strataByZ),
  });
}
