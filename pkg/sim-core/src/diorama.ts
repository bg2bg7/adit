import { MAT_AIR, type RawRegistry, requireMaterialId } from "@adit/raws";
import { getTileShape, TileShape } from "./grid";
import { hashWorld } from "./persistence";
import {
  applyTileGeometryAndUpdateRegions,
  auditWorldInvariants,
  createWorld,
  type SimCommand,
  type SimEvent,
  stepWorld,
  type WorldState,
} from "./sim";

export interface DioramaSpec {
  readonly raws: RawRegistry;
  readonly seed?: number | bigint;
  /** Stacked z-level slices, indexed by z = 0..depth-1. Row 0 is y = 0. */
  readonly layers: readonly (readonly string[])[];
  readonly wallMaterialCode?: string;
  readonly floorMaterialCode?: string;
  readonly commands?: readonly SimCommand[];
}

export interface DioramaHarness {
  readonly world: WorldState;
  dispatch(cmd: SimCommand): void;
  runTicks(ticks: number): SimEvent[];
  asciiSlice(z: number): string[];
  hash(): string;
}

function charToShape(ch: string): TileShape {
  switch (ch) {
    case "#":
      return TileShape.SOLID_WALL;
    case ".":
      return TileShape.FLOOR;
    case "_":
    case " ":
      return TileShape.OPEN_SPACE;
    case "/":
      return TileShape.RAMP_UP;
    case "<":
      return TileShape.STAIR_UP;
    case ">":
      return TileShape.STAIR_DOWN;
    case "X":
      return TileShape.STAIR_UP_DOWN;
    default:
      throw new Error(`Unknown diorama ASCII tile character: "${ch}"`);
  }
}

function shapeToChar(shape: TileShape): string {
  switch (shape) {
    case TileShape.SOLID_WALL:
      return "#";
    case TileShape.FLOOR:
      return ".";
    case TileShape.OPEN_SPACE:
      return "_";
    case TileShape.RAMP_UP:
      return "/";
    case TileShape.STAIR_UP:
      return "<";
    case TileShape.STAIR_DOWN:
      return ">";
    case TileShape.STAIR_UP_DOWN:
      return "X";
  }
}

export function loadDiorama(spec: DioramaSpec): DioramaHarness {
  const depth = spec.layers.length;
  if (depth === 0) {
    throw new Error("Diorama must specify at least one z-level layer");
  }
  const firstLayer = spec.layers[0];
  if (firstLayer === undefined || firstLayer.length === 0) {
    throw new Error("Diorama layer 0 must contain at least one row");
  }
  const height = firstLayer.length;
  const firstRow = firstLayer[0];
  if (firstRow === undefined || firstRow.length === 0) {
    throw new Error("Diorama rows must be non-empty");
  }
  const width = firstRow.length;

  const wallMat = requireMaterialId(spec.raws, spec.wallMaterialCode ?? "GRANITE");
  const floorMat = requireMaterialId(spec.raws, spec.floorMaterialCode ?? "LIMESTONE");

  const world = createWorld({
    width,
    height,
    depth,
    seed: spec.seed ?? 1,
    raws: spec.raws,
    fillShape: TileShape.SOLID_WALL,
    fillMaterialCode: spec.wallMaterialCode ?? "GRANITE",
  });

  const changes: {
    x: number;
    y: number;
    z: number;
    shape: TileShape;
    materialId: typeof wallMat;
    naturalFlag: boolean;
  }[] = [];

  for (let z = 0; z < depth; z++) {
    const layer = spec.layers[z];
    if (layer === undefined || layer.length !== height) {
      throw new Error(`Diorama layer ${z} height mismatch`);
    }
    for (let y = 0; y < height; y++) {
      const row = layer[y];
      if (row === undefined || row.length !== width) {
        throw new Error(`Diorama layer ${z} row ${y} width mismatch`);
      }
      for (let x = 0; x < width; x++) {
        const ch = row[x] ?? "#";
        const shape = charToShape(ch);
        const mat =
          shape === TileShape.OPEN_SPACE
            ? MAT_AIR
            : shape === TileShape.SOLID_WALL
              ? wallMat
              : floorMat;
        changes.push({ x, y, z, shape, materialId: mat, naturalFlag: true });
      }
    }
  }

  applyTileGeometryAndUpdateRegions(world, changes);
  const pendingCommands: SimCommand[] = [...(spec.commands ?? [])];
  auditWorldInvariants(world);

  return {
    world,
    dispatch(cmd: SimCommand): void {
      pendingCommands.push(cmd);
    },
    runTicks(ticks: number): SimEvent[] {
      const allEvents: SimEvent[] = [];
      for (let i = 0; i < ticks; i++) {
        const cmds = i === 0 ? pendingCommands.splice(0, pendingCommands.length) : [];
        const events = stepWorld(world, cmds);
        auditWorldInvariants(world);
        allEvents.push(...events);
      }
      return allEvents;
    },
    asciiSlice(z: number): string[] {
      const rows: string[] = [];
      for (let y = 0; y < world.grid.height; y++) {
        let row = "";
        for (let x = 0; x < world.grid.width; x++) {
          row += shapeToChar(getTileShape(world.grid, x, y, z));
        }
        rows.push(row);
      }
      return rows;
    },
    hash(): string {
      return hashWorld(world);
    },
  };
}
