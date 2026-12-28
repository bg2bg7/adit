import type { Command, StockpilePresetCode } from "@adit/protocol";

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
