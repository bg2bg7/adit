import { describe, expect, test } from "bun:test";
import {
  asBuildingId,
  asWorkshopTypeId,
  createStarterRawRegistry,
  getWorkshopTypeDef,
  MAT_AIR,
  requireMaterialId,
} from "@adit/raws";
import {
  applyTileGeometryAndUpdateRegions,
  auditWorldInvariants,
  BuildingStatus,
  computeReferenceRegionsBfs,
  coordsToIndex,
  createPrng,
  createWorld,
  getTileFlagsAt,
  getTileShapeAt,
  getU8,
  getU16,
  getU32,
  nextInt,
  type SimEvent,
  stepWorld,
  syncBarrierTileFlagsAndRegions,
  TileFlag,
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

function assertBlocksSightMatchesGroundTruth(
  world: ReturnType<typeof createWorld>,
  step: number,
): void {
  const { grid, buildings, raws } = world;
  const bc = buildings.columns;
  const total = grid.width * grid.height * grid.depth;

  for (let rawIdx = 0; rawIdx < total; rawIdx++) {
    const tileIdx = coordsToIndex(
      grid,
      rawIdx % grid.width,
      Math.floor(rawIdx / grid.width) % grid.height,
      Math.floor(rawIdx / (grid.width * grid.height)),
    );
    const shape = getTileShapeAt(grid, tileIdx);
    const flags = getTileFlagsAt(grid, tileIdx);
    const actualBlocksSight = (flags & TileFlag.BLOCKS_SIGHT) !== 0;

    let expectedBlocksSight = shape === TileShape.SOLID_WALL;
    const bId = buildings.buildingByTile.get(tileIdx);
    if (
      bId !== undefined &&
      getU8(bc.alive, bId) === 1 &&
      getU8(bc.status, bId) === BuildingStatus.COMPLETE
    ) {
      const wsDef = getWorkshopTypeDef(raws, asWorkshopTypeId(getU16(bc.workshopTypeId, bId)));
      const activeState = getU8(bc.activeState, bId);
      if (wsDef.code === "FLOODGATE" && activeState === 0) {
        expectedBlocksSight = true;
      } else if (wsDef.code === "DRAWBRIDGE" && activeState === 1) {
        expectedBlocksSight = true;
      } else if (wsDef.isDoor && activeState === 1) {
        expectedBlocksSight = true;
      }
    }

    if (actualBlocksSight !== expectedBlocksSight) {
      throw new Error(
        `Step ${step}, tile ${tileIdx}: BLOCKS_SIGHT mismatch actual=${actualBlocksSight} expected=${expectedBlocksSight} shape=${shape}`,
      );
    }
  }
}

describe("Phase 3 Gate 2: WalkableRegion + BLOCKS_SIGHT bridge/barrier oracle", () => {
  test("200 randomized multi-z terrain + drawbridge/floodgate/bars/door mutations match BFS oracle 100%", () => {
    const raws = createStarterRawRegistry();
    const limestone = requireMaterialId(raws, "LIMESTONE");
    const granite = requireMaterialId(raws, "GRANITE");
    const prng = createPrng(0x3a91c0ffee2026n);

    const world = createWorld({
      width: 20,
      height: 20,
      depth: 5,
      seed: 0x3333,
      raws,
      fillShape: TileShape.FLOOR,
      fillMaterialCode: "LIMESTONE",
    });

    // Carve an OPEN_SPACE chasm down the middle of z=2 so bridges span real chasms.
    const chasmChanges: {
      x: number;
      y: number;
      z: number;
      shape: TileShape;
      materialId: typeof limestone;
    }[] = [];
    for (let y = 0; y < 20; y++) {
      for (let x = 9; x <= 10; x++) {
        chasmChanges.push({ x, y, z: 2, shape: TileShape.OPEN_SPACE, materialId: MAT_AIR });
      }
    }
    applyTileGeometryAndUpdateRegions(world, chasmChanges);

    // Build an initial drawbridge spanning the chasm across the chunk boundary!
    const events: SimEvent[] = [];
    stepWorld(world, [
      { kind: "PlaceBuilding", workshopCode: "DRAWBRIDGE", x: 9, y: 8, z: 2, width: 2, height: 1 },
      { kind: "PlaceBuilding", workshopCode: "DRAWBRIDGE", x: 9, y: 15, z: 2, width: 2, height: 2 },
    ]);
    for (let id = 1; id < world.buildings.nextId; id++) {
      const bId = asBuildingId(id);
      if (getU8(world.buildings.columns.alive, bId) === 1) {
        world.buildings.columns.status[bId] = BuildingStatus.COMPLETE;
        syncBarrierTileFlagsAndRegions(world, bId, events);
      }
    }

    const shapes: readonly TileShape[] = [
      TileShape.SOLID_WALL,
      TileShape.FLOOR,
      TileShape.OPEN_SPACE,
      TileShape.RAMP_UP,
      TileShape.STAIR_UP,
      TileShape.STAIR_DOWN,
      TileShape.STAIR_UP_DOWN,
    ];
    const barrierCodes = ["DRAWBRIDGE", "FLOODGATE", "VERTICAL_BARS", "DOOR_BUILDING"] as const;
    const liveBarrierIds: number[] = [];
    for (let id = 1; id < world.buildings.nextId; id++) {
      if (getU8(world.buildings.columns.alive, id) === 1) liveBarrierIds.push(id);
    }
    expect(liveBarrierIds.length).toBeGreaterThanOrEqual(2);

    const bridgeTestStep = (step: number): void => {
      auditWorldInvariants(world);
      assertBlocksSightMatchesGroundTruth(world, step);
      const oracle = computeReferenceRegionsBfs(world.grid);
      assertRegionPartitionEquivalent(world.regions.regionIdByTile, oracle, step);
    };

    bridgeTestStep(-1);

    for (let step = 0; step < 200; step++) {
      const roll = nextInt(prng, 100);

      if (roll < 30) {
        // Mutate 1..3 terrain tiles that do not hold a building.
        const count = 1 + nextInt(prng, 3);
        const changes: {
          x: number;
          y: number;
          z: number;
          shape: TileShape;
          materialId: typeof limestone;
        }[] = [];
        for (let i = 0; i < count; i++) {
          const x = nextInt(prng, world.grid.width);
          const y = nextInt(prng, world.grid.height);
          const z = nextInt(prng, world.grid.depth);
          const idx = coordsToIndex(world.grid, x, y, z);
          if (world.buildings.buildingByTile.has(idx)) continue;
          const shape = shapes[nextInt(prng, shapes.length)] ?? TileShape.FLOOR;
          const mat =
            shape === TileShape.OPEN_SPACE
              ? MAT_AIR
              : shape === TileShape.SOLID_WALL
                ? granite
                : limestone;
          changes.push({ x, y, z, shape, materialId: mat });
        }
        if (changes.length > 0) {
          applyTileGeometryAndUpdateRegions(world, changes);
        }
      } else if (roll < 60 && liveBarrierIds.length < 24) {
        // Place & complete a random barrier/door/drawbridge (including over OPEN_SPACE).
        const code = barrierCodes[nextInt(prng, barrierCodes.length)] ?? "FLOODGATE";
        const isBridge = code === "DRAWBRIDGE";
        const w = isBridge ? 1 + nextInt(prng, 3) : 1;
        const h = isBridge ? 1 + nextInt(prng, 2) : 1;
        const x = nextInt(prng, world.grid.width - w);
        const y = nextInt(prng, world.grid.height - h);
        const z = nextInt(prng, world.grid.depth);
        const prevNext = world.buildings.nextId;
        stepWorld(world, [
          { kind: "PlaceBuilding", workshopCode: code, x, y, z, width: w, height: h },
        ]);
        if (world.buildings.nextId > prevNext) {
          const bId = asBuildingId(prevNext);
          if (getU8(world.buildings.columns.alive, bId) === 1) {
            world.buildings.columns.status[bId] = BuildingStatus.COMPLETE;
            world.buildings.columns.activeState[bId] = nextInt(prng, 2);
            syncBarrierTileFlagsAndRegions(world, bId, events);
            liveBarrierIds.push(bId);
          }
        }
      } else if (roll < 90 && liveBarrierIds.length > 0) {
        // Toggle a random live barrier/bridge/door.
        const idx = nextInt(prng, liveBarrierIds.length);
        const rawId = liveBarrierIds[idx];
        if (rawId !== undefined) {
          const bId = asBuildingId(rawId);
          const curActive = getU8(world.buildings.columns.activeState, bId) === 1;
          stepWorld(world, [{ kind: "SetBuildingActive", buildingId: bId, active: !curActive }]);
        }
      } else if (liveBarrierIds.length > 2) {
        // Remove a random non-pinned live barrier/bridge/door.
        const idx = 2 + nextInt(prng, liveBarrierIds.length - 2);
        const rawId = liveBarrierIds.splice(idx, 1)[0];
        if (rawId !== undefined) {
          stepWorld(world, [{ kind: "CancelBuilding", buildingId: asBuildingId(rawId) }]);
        }
      }

      bridgeTestStep(step);
    }

    // Also explicitly assert DRAWBRIDGE over OPEN_SPACE lowers (active=false) to walkable floor and raises (active=true) to blocked sight.
    const bridgeId = asBuildingId(1);
    stepWorld(world, [{ kind: "SetBuildingActive", buildingId: bridgeId, active: false }]);
    expect(getTileShapeAt(world.grid, coordsToIndex(world.grid, 9, 8, 2))).toBe(
      TileShape.OPEN_SPACE,
    );
    expect(
      (getTileFlagsAt(world.grid, coordsToIndex(world.grid, 9, 8, 2)) & TileFlag.BRIDGE_FLOOR) !==
        0,
    ).toBe(true);
    expect(
      (getTileFlagsAt(world.grid, coordsToIndex(world.grid, 9, 8, 2)) & TileFlag.BLOCKS_SIGHT) !==
        0,
    ).toBe(false);
    bridgeTestStep(200);

    stepWorld(world, [{ kind: "SetBuildingActive", buildingId: bridgeId, active: true }]);
    expect(
      (getTileFlagsAt(world.grid, coordsToIndex(world.grid, 9, 8, 2)) & TileFlag.BRIDGE_FLOOR) !==
        0,
    ).toBe(false);
    expect(
      (getTileFlagsAt(world.grid, coordsToIndex(world.grid, 9, 8, 2)) & TileFlag.BLOCKS_SIGHT) !==
        0,
    ).toBe(true);
    bridgeTestStep(201);
  });
});
