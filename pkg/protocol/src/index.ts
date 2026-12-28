import type { CivCommand, CivEvent, ReadonlyCivWorldState } from "@adit/civ-core";
import {
  asTileIndex,
  type ItemId,
  type ItemTypeId,
  type RegionId,
  type TileIndex,
  type UnitId,
} from "@adit/raws";
import type {
  DesignationFlag,
  ReadonlyWorldState,
  SimCommand,
  SimEvent,
  TileShape,
} from "@adit/sim-core";

export type Command = SimCommand | CivCommand;
export type TickEvent = SimEvent | CivEvent;

export interface ReadonlyWorldView {
  readonly tick: number;
  readonly width: number;
  readonly height: number;
  readonly depth: number;
  getTileShape(x: number, y: number, z: number): TileShape;
  getTileRegion(x: number, y: number, z: number): RegionId;
  getFreeItemsInRegion(itemTypeId: ItemTypeId, regionId: RegionId): readonly ItemId[];
  listIdleUnits(): readonly UnitId[];
  getTileItemCount(x: number, y: number, z: number): number;
  getDesignatedCount(): number;
}

export interface AditPlugin {
  readonly name: string;
  readonly tickInterval: number;
  onTick?(view: ReadonlyWorldView): readonly Command[];
  onEvent?(event: TickEvent, view: ReadonlyWorldView): readonly Command[];
}

export type ReadonlyCivView = Pick<ReadonlyCivWorldState, "schemaVersion" | "day" | "nodeIds">;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isFiniteInt(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value);
}

function isValidDesignation(value: unknown): value is Exclude<DesignationFlag, 0> {
  return isFiniteInt(value) && value >= 1 && value <= 6;
}

export function validateCommand(raw: unknown): Command {
  if (!isRecord(raw)) {
    throw new Error("Command must be a plain object");
  }
  const kind = raw["kind"];
  if (kind === "DesignateBox") {
    const x0 = raw["x0"];
    const y0 = raw["y0"];
    const z0 = raw["z0"];
    const x1 = raw["x1"];
    const y1 = raw["y1"];
    const z1 = raw["z1"];
    const designation = raw["designation"];
    if (
      !isFiniteInt(x0) ||
      !isFiniteInt(y0) ||
      !isFiniteInt(z0) ||
      !isFiniteInt(x1) ||
      !isFiniteInt(y1) ||
      !isFiniteInt(z1) ||
      !isValidDesignation(designation)
    ) {
      throw new Error("Invalid DesignateBox command payload");
    }
    return { kind: "DesignateBox", x0, y0, z0, x1, y1, z1, designation };
  }
  if (kind === "CancelDesignation") {
    const x0 = raw["x0"];
    const y0 = raw["y0"];
    const z0 = raw["z0"];
    const x1 = raw["x1"];
    const y1 = raw["y1"];
    const z1 = raw["z1"];
    if (
      !isFiniteInt(x0) ||
      !isFiniteInt(y0) ||
      !isFiniteInt(z0) ||
      !isFiniteInt(x1) ||
      !isFiniteInt(y1) ||
      !isFiniteInt(z1)
    ) {
      throw new Error("Invalid CancelDesignation command payload");
    }
    return { kind: "CancelDesignation", x0, y0, z0, x1, y1, z1 };
  }
  if (kind === "SpawnDebugEntity") {
    const entityKind = raw["entityKind"];
    const x = raw["x"];
    const y = raw["y"];
    const z = raw["z"];
    if (
      (entityKind !== "DWARF" && entityKind !== "PICK" && entityKind !== "BOULDER") ||
      !isFiniteInt(x) ||
      !isFiniteInt(y) ||
      !isFiniteInt(z)
    ) {
      throw new Error("Invalid SpawnDebugEntity command payload");
    }
    const materialCode = raw["materialCode"];
    const count = raw["count"];
    const laborMask = raw["laborMask"];
    if (materialCode !== undefined && typeof materialCode !== "string") {
      throw new Error("SpawnDebugEntity.materialCode must be a string");
    }
    if (count !== undefined && (!isFiniteInt(count) || count <= 0)) {
      throw new Error("SpawnDebugEntity.count must be a positive integer");
    }
    if (laborMask !== undefined && (!isFiniteInt(laborMask) || laborMask < 0)) {
      throw new Error("SpawnDebugEntity.laborMask must be a non-negative integer");
    }
    return {
      kind: "SpawnDebugEntity",
      entityKind,
      x,
      y,
      z,
      ...(materialCode !== undefined ? { materialCode } : {}),
      ...(count !== undefined ? { count } : {}),
      ...(laborMask !== undefined ? { laborMask } : {}),
    };
  }
  if (kind === "AdvanceCivDay") {
    const dayIndex = raw["dayIndex"];
    if (!isFiniteInt(dayIndex) || dayIndex < 0) {
      throw new Error("Invalid AdvanceCivDay command payload");
    }
    return { kind: "AdvanceCivDay", dayIndex };
  }
  throw new Error(`Unknown command kind: ${String(kind)}`);
}

export function createReadonlyWorldView(world: ReadonlyWorldState): ReadonlyWorldView {
  const toIdx = (x: number, y: number, z: number): TileIndex =>
    asTileIndex(x + y * world.grid.width + z * world.grid.width * world.grid.height);

  const resolveTile = (x: number, y: number, z: number) => {
    if (
      x < 0 ||
      x >= world.grid.width ||
      y < 0 ||
      y >= world.grid.height ||
      z < 0 ||
      z >= world.grid.depth
    ) {
      throw new RangeError(`Coordinate (${x},${y},${z}) out of bounds`);
    }
    const cx = x >> 4;
    const cy = y >> 4;
    const cz = z >> 4;
    const chunkIdx = cx + cy * world.grid.chunksX + cz * world.grid.chunksX * world.grid.chunksY;
    const chunk = world.grid.chunks[chunkIdx];
    if (chunk === undefined) {
      throw new RangeError(`Missing chunk ${chunkIdx}`);
    }
    const offset = (x & 15) + ((y & 15) << 4) + ((z & 15) << 8);
    return { chunk, offset };
  };

  return Object.freeze({
    get tick() {
      return world.tick;
    },
    width: world.grid.width,
    height: world.grid.height,
    depth: world.grid.depth,
    getTileShape(x: number, y: number, z: number): TileShape {
      const { chunk, offset } = resolveTile(x, y, z);
      const val = chunk.tileShape[offset];
      if (val === undefined) {
        throw new RangeError(`Invalid tile offset ${offset}`);
      }
      return val as TileShape;
    },
    getTileRegion(x: number, y: number, z: number): RegionId {
      const idx = toIdx(x, y, z);
      const rid = world.regions.regionIdByTile[idx];
      if (rid === undefined) {
        throw new RangeError(`Invalid tile index ${idx}`);
      }
      return rid as RegionId;
    },
    getFreeItemsInRegion(itemTypeId: ItemTypeId, regionId: RegionId): readonly ItemId[] {
      const byRegion = world.placement.freeItemsByTypeAndRegion.get(itemTypeId);
      const bucket = byRegion?.get(regionId);
      if (bucket === undefined) return Object.freeze([]);
      return Object.freeze([...bucket].sort((a, b) => a - b));
    },
    listIdleUnits(): readonly UnitId[] {
      const idle: UnitId[] = [];
      for (let id = 1; id < world.units.nextId; id++) {
        if (world.units.columns.alive[id] === 1 && world.units.columns.status[id] === 1) {
          idle.push(id as UnitId);
        }
      }
      return Object.freeze(idle);
    },
    getTileItemCount(x: number, y: number, z: number): number {
      return world.placement.itemsOnTile.get(toIdx(x, y, z))?.length ?? 0;
    },
    getDesignatedCount(): number {
      return world.designatedTiles.size;
    },
  });
}

export type { CivCommand, CivEvent, DesignationFlag, SimCommand, SimEvent, TileShape };
