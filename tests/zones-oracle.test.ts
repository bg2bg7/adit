import { describe, expect, test } from "bun:test";
import { createStarterRawRegistry, requireMaterialId } from "@adit/raws";
import {
  applyTileGeometryAndUpdateRegions,
  computeReferenceFloodFillRoom,
  createPrng,
  createWorld,
  floodFillRoom,
  isDoorBuildingTile,
  nextInt,
  stepWorld,
  TileShape,
} from "@adit/sim-core";

describe("bounded room flood-fill vs brute-force reference oracle", () => {
  test("150 randomized room topologies with walls, open space, and doors match oracle exactly", () => {
    const raws = createStarterRawRegistry();
    const limestone = requireMaterialId(raws, "LIMESTONE");
    const prng = createPrng(0xabcdef01);

    for (let trial = 0; trial < 150; trial++) {
      const width = 12;
      const height = 12;
      const world = createWorld({
        width,
        height,
        depth: 1,
        seed: trial + 1,
        raws,
        fillShape: TileShape.FLOOR,
        fillMaterialCode: "LIMESTONE",
      });

      const changes: {
        x: number;
        y: number;
        z: number;
        shape: TileShape;
        materialId: typeof limestone;
      }[] = [];

      for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
          const r = nextInt(prng, 100);
          if (r < 28) {
            changes.push({ x, y, z: 0, shape: TileShape.SOLID_WALL, materialId: limestone });
          } else if (r < 34) {
            changes.push({ x, y, z: 0, shape: TileShape.OPEN_SPACE, materialId: limestone });
          }
        }
      }
      applyTileGeometryAndUpdateRegions(world, changes);

      // Place a few random doors on remaining floor tiles.
      const doorCmds = [];
      for (let d = 0; d < 6; d++) {
        doorCmds.push({
          kind: "PlaceBuilding" as const,
          workshopCode: "DOOR_BUILDING",
          x: nextInt(prng, width),
          y: nextInt(prng, height),
          z: 0,
        });
      }
      stepWorld(world, doorCmds);

      const isDoor = (tileIdx: Parameters<typeof isDoorBuildingTile>[2]) =>
        isDoorBuildingTile(world.buildings, raws, tileIdx);

      for (let q = 0; q < 4; q++) {
        const sx = nextInt(prng, width);
        const sy = nextInt(prng, height);
        const actual = floodFillRoom(world.grid, isDoor, sx, sy, 0, width * height + 10);
        const expected = computeReferenceFloodFillRoom(world.grid, isDoor, sx, sy, 0);
        expect(actual).toEqual(expected);
      }
    }
  });

  test("flood-fill stops at maxTiles cap and does not leak diagonally past walls or doors", () => {
    const raws = createStarterRawRegistry();
    const world = createWorld({
      width: 5,
      height: 5,
      depth: 1,
      seed: 42,
      raws,
      fillShape: TileShape.FLOOR,
      fillMaterialCode: "LIMESTONE",
    });
    const limestone = requireMaterialId(raws, "LIMESTONE");
    // Diagonal split: (0,0)-(1,1) isolated from (2,2)-(4,4) by wall at (2,0),(2,1),(1,2),(0,2)
    applyTileGeometryAndUpdateRegions(world, [
      { x: 2, y: 0, z: 0, shape: TileShape.SOLID_WALL, materialId: limestone },
      { x: 2, y: 1, z: 0, shape: TileShape.SOLID_WALL, materialId: limestone },
      { x: 1, y: 2, z: 0, shape: TileShape.SOLID_WALL, materialId: limestone },
      { x: 0, y: 2, z: 0, shape: TileShape.SOLID_WALL, materialId: limestone },
    ]);
    const isDoor = (tileIdx: Parameters<typeof isDoorBuildingTile>[2]) =>
      isDoorBuildingTile(world.buildings, raws, tileIdx);
    const room = floodFillRoom(world.grid, isDoor, 0, 0, 0, 256);
    expect(room.length).toBe(4);

    const capped = floodFillRoom(world.grid, isDoor, 4, 4, 0, 5);
    expect(capped.length).toBe(5);
  });
});
