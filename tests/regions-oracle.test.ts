import { describe, expect, test } from "bun:test";
import {
  asTileIndex,
  createStarterRawRegistry,
  MAT_AIR,
  requireItemTypeId,
  requireMaterialId,
} from "@adit/raws";
import {
  applyTileGeometryAndUpdateRegions,
  auditWorldInvariants,
  computeReferenceRegionsBfs,
  coordsToIndex,
  createPrng,
  createWorld,
  getFreeItemsInRegion,
  getTileRegion,
  getU32,
  nextInt,
  spawnOrMergeItemOnTile,
  TileShape,
} from "@adit/sim-core";

function assertRegionPartitionEquivalent(
  actual: Uint32Array,
  expected: Uint32Array,
  step: number,
): void {
  expect(actual.length).toBe(expected.length);
  const actualToExpected = new Map<number, number>();
  const expectedToActual = new Map<number, number>();

  for (let i = 0; i < actual.length; i++) {
    const a = getU32(actual, i);
    const e = getU32(expected, i);
    if ((a === 0) !== (e === 0)) {
      throw new Error(`Step ${step}, tile ${i}: walkability mismatch actual=${a} expected=${e}`);
    }
    if (a === 0) continue;

    const mappedE = actualToExpected.get(a);
    if (mappedE === undefined) {
      actualToExpected.set(a, e);
    } else if (mappedE !== e) {
      throw new Error(
        `Step ${step}, tile ${i}: incremental region ${a} spans multiple BFS regions (${mappedE} vs ${e})`,
      );
    }

    const mappedA = expectedToActual.get(e);
    if (mappedA === undefined) {
      expectedToActual.set(e, a);
    } else if (mappedA !== a) {
      throw new Error(
        `Step ${step}, tile ${i}: BFS region ${e} split across multiple incremental regions (${mappedA} vs ${a})`,
      );
    }
  }
}

describe("incremental WalkableRegion vs brute-force 3D BFS oracle", () => {
  test("250 randomized multi-z dig/wall/stair/ramp/open mutations crossing chunk boundaries", () => {
    const raws = createStarterRawRegistry();
    const granite = requireMaterialId(raws, "GRANITE");
    const limestone = requireMaterialId(raws, "LIMESTONE");
    const pickType = requireItemTypeId(raws, "PICK");

    // 20x20x6 crosses the 16x16x16 chunk boundary in both X and Y.
    const world = createWorld({
      width: 20,
      height: 20,
      depth: 6,
      seed: 0x12345678,
      raws,
      fillShape: TileShape.FLOOR,
      fillMaterialCode: "LIMESTONE",
    });

    const prng = createPrng(0xdeadbeefcafebaben);
    const shapes: readonly TileShape[] = [
      TileShape.SOLID_WALL,
      TileShape.FLOOR,
      TileShape.OPEN_SPACE,
      TileShape.RAMP_UP,
      TileShape.STAIR_UP,
      TileShape.STAIR_DOWN,
      TileShape.STAIR_UP_DOWN,
    ];

    // Seed a few picks to verify loose-item region indexing stays accurate across splits/merges.
    spawnOrMergeItemOnTile(world, pickType, granite, 1, 2, 2, 2);
    spawnOrMergeItemOnTile(world, pickType, granite, 1, 17, 17, 2);
    spawnOrMergeItemOnTile(world, pickType, granite, 1, 10, 10, 4);

    for (let step = 0; step < 260; step++) {
      const batchSize = 1 + nextInt(prng, 3);
      const changes: {
        x: number;
        y: number;
        z: number;
        shape: TileShape;
        materialId: typeof granite;
      }[] = [];

      for (let b = 0; b < batchSize; b++) {
        const x = nextInt(prng, world.grid.width);
        const y = nextInt(prng, world.grid.height);
        const z = nextInt(prng, world.grid.depth);
        // Never overwrite the 3 seeded pick tiles with non-supporting shapes during random oracle test.
        if (
          (x === 2 && y === 2 && z === 2) ||
          (x === 17 && y === 17 && z === 2) ||
          (x === 10 && y === 10 && z === 4)
        ) {
          continue;
        }
        const shape = shapes[nextInt(prng, shapes.length)] ?? TileShape.FLOOR;
        const mat =
          shape === TileShape.OPEN_SPACE
            ? MAT_AIR
            : shape === TileShape.SOLID_WALL
              ? granite
              : limestone;
        changes.push({ x, y, z, shape, materialId: mat });
      }

      if (changes.length === 0) continue;
      applyTileGeometryAndUpdateRegions(world, changes);

      const oracle = computeReferenceRegionsBfs(world.grid);
      assertRegionPartitionEquivalent(world.regions.regionIdByTile, oracle, step);

      // Verify invariant auditor (includes freeItemsByTypeAndRegion exact check) every 10 mutations and at end.
      if (step % 10 === 0 || step === 259) {
        auditWorldInvariants(world);
      }
    }

    // Confirm seeded pick at (2,2,2) is indexed under its exact current regionId.
    const pickIdx = coordsToIndex(world.grid, 2, 2, 2);
    const pickRegion = getTileRegion(world.regions, pickIdx);
    const freeInRegion = getFreeItemsInRegion(world.placement, pickType, pickRegion);
    expect(freeInRegion.length).toBeGreaterThanOrEqual(1);
    expect(getTileRegion(world.regions, asTileIndex(pickIdx))).toBe(pickRegion);
  });
});
