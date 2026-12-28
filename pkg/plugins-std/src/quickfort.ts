import type {
  AditPlugin,
  Command,
  ReadonlyWorldView,
  StockpilePresetCode,
  TickEvent,
} from "@adit/protocol";

export type QuickfortMode = "DIG" | "BUILD" | "PLACE";

export interface QuickfortGhostTile {
  readonly mode: QuickfortMode;
  readonly token: string;
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export interface QuickfortParseResult {
  readonly mode: QuickfortMode;
  readonly commands: Command[];
  readonly ghosts: QuickfortGhostTile[];
}

const DIG_TOKEN_MAP: Readonly<Record<string, 1 | 2 | 3 | 4 | 5 | 6 | 7>> = {
  d: 1, // MINE
  h: 2, // CHANNEL
  u: 3, // STAIR_UP
  j: 4, // STAIR_DOWN
  i: 5, // STAIR_UP_DOWN
  r: 6, // RAMP
  s: 7, // SMOOTH
};

const BUILD_TOKEN_MAP: Readonly<Record<string, string>> = {
  "w:CARPENTER": "CARPENTER",
  "w:MASON": "MASON",
  "w:STILL": "STILL",
  "w:KITCHEN": "KITCHEN",
  b: "BED_BUILDING",
  t: "TABLE_BUILDING",
  c: "CHAIR_BUILDING",
  d: "DOOR_BUILDING",
  p: "FARM_PLOT",
};

const PLACE_PRESET_MAP: Readonly<Record<string, StockpilePresetCode>> = {
  "p:ALL": "ALL",
  "p:STONE": "STONE",
  "p:WOOD": "WOOD",
  "p:FOOD": "FOOD",
  "p:DRINK": "DRINK",
  "p:FURNITURE": "FURNITURE",
  "p:TOOLS": "TOOLS",
  "p:BLOCKS": "BLOCKS",
};

function splitCsvRow(line: string): string[] {
  return line.split(",").map((cell) => cell.trim());
}

/**
 * Parses classic DF 0.47 quickfort CSV blueprints (#dig, #build, #place) with
 * optional multi-z transitions (#> down one z, #< up one z) into Command[]
 * and ghost-overlay coordinates for preview rendering.
 */
export function parseQuickfortCsv(
  csvText: string,
  originX: number,
  originY: number,
  originZ: number,
): QuickfortParseResult {
  const lines = csvText.split(/\r?\n/);
  let mode: QuickfortMode = "DIG";
  let curZ = originZ;
  let rowIdx = 0;

  const commands: Command[] = [];
  const ghosts: QuickfortGhostTile[] = [];

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (trimmed.length === 0) continue;

    if (trimmed.startsWith("#dig")) {
      mode = "DIG";
      rowIdx = 0;
      continue;
    }
    if (trimmed.startsWith("#build")) {
      mode = "BUILD";
      rowIdx = 0;
      continue;
    }
    if (trimmed.startsWith("#place")) {
      mode = "PLACE";
      rowIdx = 0;
      continue;
    }
    if (trimmed === "#>" || trimmed.startsWith("#>")) {
      curZ -= 1;
      rowIdx = 0;
      continue;
    }
    if (trimmed === "#<" || trimmed.startsWith("#<")) {
      curZ += 1;
      rowIdx = 0;
      continue;
    }
    if (trimmed.startsWith("#")) {
      continue;
    }

    const cells = splitCsvRow(rawLine);
    for (let colIdx = 0; colIdx < cells.length; colIdx++) {
      const token = cells[colIdx];
      if (token === undefined || token.length === 0 || token === "`" || token === ".") {
        continue;
      }
      const x = originX + colIdx;
      const y = originY + rowIdx;
      const z = curZ;

      if (mode === "DIG") {
        const desig = DIG_TOKEN_MAP[token];
        if (desig !== undefined) {
          commands.push({
            kind: "DesignateBox",
            x0: x,
            y0: y,
            z0: z,
            x1: x,
            y1: y,
            z1: z,
            designation: desig,
          });
          ghosts.push({ mode, token, x, y, z });
        }
      } else if (mode === "BUILD") {
        const wsCode = BUILD_TOKEN_MAP[token];
        if (wsCode !== undefined) {
          commands.push({ kind: "PlaceBuilding", workshopCode: wsCode, x, y, z });
          ghosts.push({ mode, token, x, y, z });
        }
      } else if (mode === "PLACE") {
        const preset = PLACE_PRESET_MAP[token];
        if (preset !== undefined) {
          commands.push({
            kind: "CreateStockpile",
            x0: x,
            y0: y,
            z0: z,
            x1: x,
            y1: y,
            z1: z,
            presetCode: preset,
          });
          ghosts.push({ mode, token, x, y, z });
        }
      }
    }
    rowIdx += 1;
  }

  return { mode, commands, ghosts };
}

export type DeclarativeCellKind = "WANT_OPEN" | "WANT_WALL" | "WANT_STAIR" | "WANT_DOOR";

export interface DeclarativeBlueprintCell {
  readonly kind: DeclarativeCellKind;
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export interface DeclarativeBlueprint {
  readonly name: string;
  readonly cells: readonly DeclarativeBlueprintCell[];
}

const DECLARATIVE_TOKEN_MAP: Readonly<Record<string, DeclarativeCellKind>> = {
  WANT_OPEN: "WANT_OPEN",
  open: "WANT_OPEN",
  O: "WANT_OPEN",
  WANT_WALL: "WANT_WALL",
  wall: "WANT_WALL",
  W: "WANT_WALL",
  "#": "WANT_WALL",
  WANT_STAIR: "WANT_STAIR",
  stair: "WANT_STAIR",
  X: "WANT_STAIR",
  WANT_DOOR: "WANT_DOOR",
  door: "WANT_DOOR",
  D: "WANT_DOOR",
  "+": "WANT_DOOR",
};

/**
 * Parses declarative target-state CSV blueprints (`#declarative`) with multi-Z
 * transitions (`#>` down one Z, `#<` up one Z). Empty / `.` / `` ` `` cells are ignored.
 */
export function parseDeclarativeBlueprintCsv(
  csvText: string,
  originX: number,
  originY: number,
  originZ: number,
  name = "declarative",
): DeclarativeBlueprint {
  const lines = csvText.split(/\r?\n/);
  let curZ = originZ;
  let rowIdx = 0;
  const cells: DeclarativeBlueprintCell[] = [];

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (trimmed.length === 0) continue;
    if (trimmed.startsWith("#>")) {
      curZ -= 1;
      rowIdx = 0;
      continue;
    }
    if (trimmed.startsWith("#<")) {
      curZ += 1;
      rowIdx = 0;
      continue;
    }
    if (trimmed.startsWith("#")) {
      continue;
    }

    const row = splitCsvRow(rawLine);
    for (let colIdx = 0; colIdx < row.length; colIdx++) {
      const token = row[colIdx];
      if (token === undefined || token.length === 0 || token === "`" || token === ".") {
        continue;
      }
      const kind = DECLARATIVE_TOKEN_MAP[token];
      if (kind !== undefined) {
        cells.push({ kind, x: originX + colIdx, y: originY + rowIdx, z: curZ });
      }
    }
    rowIdx += 1;
  }

  return { name, cells };
}

function inViewBounds(view: ReadonlyWorldView, x: number, y: number, z: number): boolean {
  return x >= 0 && x < view.width && y >= 0 && y < view.height && z >= 0 && z < view.depth;
}

function shouldTagWallPrioritySeal(
  view: ReadonlyWorldView,
  x: number,
  y: number,
  z: number,
  wildRegions: ReadonlySet<number>,
): boolean {
  if (view.isTileAdjacentToActiveAquifer(x, y, z)) return true;

  for (let dz = -1; dz <= 1; dz++) {
    const nz = z + dz;
    if (nz < 0 || nz >= view.depth) continue;
    for (let dy = -1; dy <= 1; dy++) {
      const ny = y + dy;
      if (ny < 0 || ny >= view.height) continue;
      for (let dx = -1; dx <= 1; dx++) {
        if (dx === 0 && dy === 0 && dz === 0) continue;
        if (dz !== 0 && (dx !== 0 || dy !== 0)) continue;
        const nx = x + dx;
        if (nx < 0 || nx >= view.width) continue;
        if (view.getTileAquifer(nx, ny, nz) !== 0) return true;
        const nShape = view.getTileShape(nx, ny, nz);
        if (nShape === 1) continue; // SOLID_WALL (non-aquifer)
        if (!view.isTileRevealed(nx, ny, nz)) return true;
        const nOwned = view.isTileFortOwned(nx, ny, nz);
        if (!nOwned && view.getTileStratumLayer(nx, ny, nz) !== 0) return true;
        const nRegion = view.getTileRegion(nx, ny, nz);
        if (nRegion !== 0 && !nOwned && wildRegions.has(nRegion)) return true;
      }
    }
  }
  return false;
}

/**
 * Reconciles a declarative blueprint's target tile states against a ReadonlyWorldView
 * and emits only missing mining, construction, or door placement commands.
 */
export function compileDeclarativeBlueprint(
  blueprint: DeclarativeBlueprint,
  view: ReadonlyWorldView,
): Command[] {
  const out: Command[] = [];
  const wildRegions = new Set<number>();
  for (const breach of view.listBreachObjectives()) {
    if (!breach.active) continue;
    const wx = breach.wildSeedTile % view.width;
    const wy = Math.floor(breach.wildSeedTile / view.width) % view.height;
    const wz = Math.floor(breach.wildSeedTile / (view.width * view.height));
    if (inViewBounds(view, wx, wy, wz)) {
      const rid = view.getTileRegion(wx, wy, wz);
      if (rid !== 0) wildRegions.add(rid);
    }
  }

  for (const cell of blueprint.cells) {
    const { x, y, z, kind } = cell;
    if (!inViewBounds(view, x, y, z)) continue;

    const shape = view.getTileShape(x, y, z);
    const desig = view.getTileDesignation(x, y, z);
    const plan = view.getConstructionPlan(x, y, z);

    if (kind === "WANT_OPEN") {
      if (shape === 1) {
        // SOLID_WALL -> MINE
        if (desig !== 1) {
          out.push({
            kind: "DesignateBox",
            x0: x,
            y0: y,
            z0: z,
            x1: x,
            y1: y,
            z1: z,
            designation: 1,
          });
        }
      } else if (shape === 0) {
        // OPEN_SPACE -> Construct FLOOR
        if (plan?.kind !== "FLOOR") {
          out.push({ kind: "DesignateConstruct", x, y, z, constructKind: "FLOOR" });
        }
      }
    } else if (kind === "WANT_WALL") {
      if (shape === 1) continue; // Already SOLID_WALL
      const prioritySeal = shouldTagWallPrioritySeal(view, x, y, z, wildRegions);
      if (plan?.kind === "WALL" && plan.prioritySeal === prioritySeal) continue;
      out.push({
        kind: "DesignateConstruct",
        x,
        y,
        z,
        constructKind: "WALL",
        ...(prioritySeal ? { prioritySeal: true } : {}),
      });
    } else if (kind === "WANT_STAIR") {
      if (shape === 6) continue; // Already STAIR_UP_DOWN
      if (shape === 1) {
        if (desig !== 5) {
          out.push({
            kind: "DesignateBox",
            x0: x,
            y0: y,
            z0: z,
            x1: x,
            y1: y,
            z1: z,
            designation: 5,
          });
        }
      } else if (plan?.kind !== "STAIR_UP_DOWN") {
        out.push({ kind: "DesignateConstruct", x, y, z, constructKind: "STAIR_UP_DOWN" });
      }
    } else if (kind === "WANT_DOOR") {
      if (view.getTileBuildingId(x, y, z) !== 0) continue;
      if (shape === 1) {
        if (desig !== 1) {
          out.push({
            kind: "DesignateBox",
            x0: x,
            y0: y,
            z0: z,
            x1: x,
            y1: y,
            z1: z,
            designation: 1,
          });
        }
      } else if (shape === 0) {
        if (plan?.kind !== "FLOOR") {
          out.push({ kind: "DesignateConstruct", x, y, z, constructKind: "FLOOR" });
        }
      } else {
        out.push({ kind: "PlaceBuilding", workshopCode: "DOOR_BUILDING", x, y, z });
      }
    }
  }

  return out;
}

export interface DeclarativeBlueprintPluginOptions {
  readonly name?: string;
  readonly tickInterval?: number;
}

/**
 * Creates a deterministic, self-healing AditPlugin that reconciles a declarative
 * blueprint strictly through ReadonlyWorldView -> Command[].
 */
export function createDeclarativeBlueprintPlugin(
  blueprint: DeclarativeBlueprint,
  options: DeclarativeBlueprintPluginOptions = {},
): AditPlugin {
  return {
    name: options.name ?? `declarative:${blueprint.name}`,
    tickInterval: options.tickInterval ?? 5,
    onTick(view: ReadonlyWorldView): readonly Command[] {
      return compileDeclarativeBlueprint(blueprint, view);
    },
    onEvent(event: TickEvent, view: ReadonlyWorldView): readonly Command[] {
      if (
        event.kind === "CavernBreached" ||
        event.kind === "TileMined" ||
        event.kind === "TerrainConstructed" ||
        event.kind === "SapperBreached"
      ) {
        return compileDeclarativeBlueprint(blueprint, view);
      }
      return [];
    },
  };
}
