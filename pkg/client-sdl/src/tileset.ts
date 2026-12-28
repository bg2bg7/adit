import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { parseToml } from "@adit/raws";
import { generateCp437Atlas18x18, generateUiFont9x18 } from "./atlas";
import { decodePngRgba, type RgbaImage } from "./png";

export type RgbaColor = readonly [number, number, number, number];

export interface TilesetOverrideRule {
  readonly entityTag?: string;
  readonly profession?: string;
  readonly materialClass?: string;
  readonly wallBitmask?: number;
  readonly glyphCode: number;
  readonly colorIndex?: number;
}

export interface TilesetPack {
  readonly name: string;
  readonly sourceDir: string;
  readonly generation: number;
  readonly mapAtlas: RgbaImage;
  readonly uiAtlas: RgbaImage;
  readonly tileWidth: number;
  readonly tileHeight: number;
  readonly uiWidth: number;
  readonly uiHeight: number;
  readonly palette: readonly RgbaColor[];
  readonly overrides: readonly TilesetOverrideRule[];
}

export interface TilesetManager {
  readonly defaultDir: string;
  readonly userPackDir: string | undefined;
  current: TilesetPack;
}

const DEFAULT_PALETTE: readonly RgbaColor[] = [
  [18, 20, 26, 255], // 0 black / bg
  [48, 92, 168, 255], // 1 blue
  [64, 148, 72, 255], // 2 green
  [62, 148, 152, 255], // 3 cyan
  [168, 56, 52, 255], // 4 red
  [148, 72, 148, 255], // 5 magenta
  [156, 112, 56, 255], // 6 brown
  [186, 188, 192, 255], // 7 light gray
  [104, 108, 118, 255], // 8 dark gray
  [104, 156, 232, 255], // 9 bright blue
  [112, 212, 112, 255], // 10 bright green
  [108, 218, 224, 255], // 11 bright cyan
  [232, 92, 88, 255], // 12 bright red
  [222, 122, 222, 255], // 13 bright magenta
  [238, 214, 96, 255], // 14 yellow
  [244, 244, 240, 255], // 15 white
];

function parseColorRgb(val: unknown): RgbaColor | null {
  if (!Array.isArray(val) || val.length < 3) return null;
  const r = val[0];
  const g = val[1];
  const b = val[2];
  const a = val[3] ?? 255;
  if (
    typeof r !== "number" ||
    typeof g !== "number" ||
    typeof b !== "number" ||
    typeof a !== "number"
  ) {
    return null;
  }
  return [
    Math.max(0, Math.min(255, r | 0)),
    Math.max(0, Math.min(255, g | 0)),
    Math.max(0, Math.min(255, b | 0)),
    Math.max(0, Math.min(255, a | 0)),
  ];
}

function loadPalette(dir: string): readonly RgbaColor[] {
  const colorsPath = path.join(dir, "colors.toml");
  if (!existsSync(colorsPath)) return DEFAULT_PALETTE;
  const doc = parseToml(readFileSync(colorsPath, "utf8"));
  const table = doc["palette"];
  if (typeof table !== "object" || table === null || Array.isArray(table)) {
    return DEFAULT_PALETTE;
  }
  const palette: RgbaColor[] = [...DEFAULT_PALETTE];
  for (let i = 0; i < 16; i++) {
    const parsed = parseColorRgb(table[`c${i}`]);
    if (parsed !== null) palette[i] = parsed;
  }
  return palette;
}

function loadOverrides(dir: string): readonly TilesetOverrideRule[] {
  const overridesPath = path.join(dir, "overrides.toml");
  if (!existsSync(overridesPath)) return [];
  const doc = parseToml(readFileSync(overridesPath, "utf8"));
  const arr = doc["override"];
  if (!Array.isArray(arr)) return [];
  const rules: TilesetOverrideRule[] = [];
  for (const entry of arr) {
    if (typeof entry !== "object" || entry === null || Array.isArray(entry)) continue;
    const glyphCode = entry["glyphCode"];
    if (typeof glyphCode !== "number" || !Number.isInteger(glyphCode)) continue;
    const entityTag = typeof entry["entityTag"] === "string" ? entry["entityTag"] : undefined;
    const profession = typeof entry["profession"] === "string" ? entry["profession"] : undefined;
    const materialClass =
      typeof entry["materialClass"] === "string" ? entry["materialClass"] : undefined;
    const wallBitmask =
      typeof entry["wallBitmask"] === "number" && Number.isInteger(entry["wallBitmask"])
        ? entry["wallBitmask"]
        : undefined;
    const colorIndex =
      typeof entry["colorIndex"] === "number" && Number.isInteger(entry["colorIndex"])
        ? entry["colorIndex"]
        : undefined;
    rules.push({
      glyphCode,
      ...(entityTag !== undefined ? { entityTag } : {}),
      ...(profession !== undefined ? { profession } : {}),
      ...(materialClass !== undefined ? { materialClass } : {}),
      ...(wallBitmask !== undefined ? { wallBitmask } : {}),
      ...(colorIndex !== undefined ? { colorIndex } : {}),
    });
  }
  return rules;
}

export function resolveUserTilesetDir(packName: string): string {
  return path.join(homedir(), ".local", "share", "adit", "tilesets", packName);
}

export function loadTilesetPack(
  defaultDir: string,
  userPackDir: string | undefined,
  generation: number,
): TilesetPack {
  const activeDir = userPackDir !== undefined && existsSync(userPackDir) ? userPackDir : defaultDir;
  let name = "cleanroom-default";
  let mapFile = "cp437_18x18.png";
  let uiFile = "ui_9x18.png";
  let tileWidth = 18;
  let tileHeight = 18;
  let uiWidth = 9;
  let uiHeight = 18;

  const metaPath = path.join(activeDir, "tileset.toml");
  if (existsSync(metaPath)) {
    const doc = parseToml(readFileSync(metaPath, "utf8"));
    const meta = doc["tileset"];
    if (typeof meta === "object" && meta !== null && !Array.isArray(meta)) {
      if (typeof meta["name"] === "string") name = meta["name"];
      if (typeof meta["mapAtlas"] === "string") mapFile = meta["mapAtlas"];
      if (typeof meta["uiAtlas"] === "string") uiFile = meta["uiAtlas"];
      if (typeof meta["tileWidth"] === "number") tileWidth = meta["tileWidth"];
      if (typeof meta["tileHeight"] === "number") tileHeight = meta["tileHeight"];
      if (typeof meta["uiWidth"] === "number") uiWidth = meta["uiWidth"];
      if (typeof meta["uiHeight"] === "number") uiHeight = meta["uiHeight"];
    }
  }

  const mapPath = path.join(activeDir, mapFile);
  const uiPath = path.join(activeDir, uiFile);
  const fallbackMapPath = path.join(defaultDir, "cp437_18x18.png");
  const fallbackUiPath = path.join(defaultDir, "ui_9x18.png");

  const mapAtlas = existsSync(mapPath)
    ? decodePngRgba(readFileSync(mapPath))
    : existsSync(fallbackMapPath)
      ? decodePngRgba(readFileSync(fallbackMapPath))
      : generateCp437Atlas18x18();

  const uiAtlas = existsSync(uiPath)
    ? decodePngRgba(readFileSync(uiPath))
    : existsSync(fallbackUiPath)
      ? decodePngRgba(readFileSync(fallbackUiPath))
      : generateUiFont9x18();

  return {
    name,
    sourceDir: activeDir,
    generation,
    mapAtlas,
    uiAtlas,
    tileWidth,
    tileHeight,
    uiWidth,
    uiHeight,
    palette: loadPalette(activeDir),
    overrides: loadOverrides(activeDir),
  };
}

export function createTilesetManager(defaultDir: string, userPackDir?: string): TilesetManager {
  return {
    defaultDir,
    userPackDir,
    current: loadTilesetPack(defaultDir, userPackDir, 1),
  };
}

export function reloadTileset(manager: TilesetManager): TilesetPack {
  manager.current = loadTilesetPack(
    manager.defaultDir,
    manager.userPackDir,
    manager.current.generation + 1,
  );
  return manager.current;
}

export function matchTilesetOverride(
  pack: TilesetPack,
  query: {
    readonly entityTag?: string;
    readonly profession?: string;
    readonly materialClass?: string;
    readonly wallBitmask?: number;
  },
): TilesetOverrideRule | undefined {
  for (const rule of pack.overrides) {
    if (rule.entityTag !== undefined && rule.entityTag !== query.entityTag) continue;
    if (rule.profession !== undefined && rule.profession !== query.profession) continue;
    if (rule.materialClass !== undefined && rule.materialClass !== query.materialClass) continue;
    if (rule.wallBitmask !== undefined && rule.wallBitmask !== query.wallBitmask) continue;
    return rule;
  }
  return undefined;
}
