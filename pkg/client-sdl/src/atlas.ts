import type { RgbaImage } from "./png";

export const ATLAS_GRID_COLS = 16;
export const ATLAS_GRID_ROWS = 16;

// Minimal clean-room 5x7 bitmap font glyphs (each string row is 5 chars: '#' or '.').
const BITMAP_5X7: Readonly<Record<string, readonly string[]>> = {
  " ": [".....", ".....", ".....", ".....", ".....", ".....", "....."],
  "!": ["..#..", "..#..", "..#..", "..#..", "..#..", ".....", "..#.."],
  '"': [".#.#.", ".#.#.", ".....", ".....", ".....", ".....", "....."],
  "#": [".#.#.", "#####", ".#.#.", ".#.#.", "#####", ".#.#.", "....."],
  $: ["..#..", ".####", "#.#..", ".###.", "..#.#", "####.", "..#.."],
  "%": ["##..#", "##.#.", "..#..", ".#...", ".#.##", "#..##", "....."],
  "&": [".##..", "#..#.", ".###.", "#..#.", "#..#.", ".##.#", "....."],
  "'": ["..#..", "..#..", ".....", ".....", ".....", ".....", "....."],
  "(": ["...#.", "..#..", ".#...", ".#...", ".#...", "..#..", "...#."],
  ")": [".#...", "..#..", "...#.", "...#.", "...#.", "..#..", ".#..."],
  "*": [".....", "#.#.#", ".###.", "#####", ".###.", "#.#.#", "....."],
  "+": [".....", "..#..", "..#..", "#####", "..#..", "..#..", "....."],
  ",": [".....", ".....", ".....", ".....", "..#..", "..#..", ".#..."],
  "-": [".....", ".....", ".....", "#####", ".....", ".....", "....."],
  ".": [".....", ".....", ".....", ".....", ".....", ".##..", ".##.."],
  "/": ["....#", "...#.", "...#.", "..#..", ".#...", ".#...", "#...."],
  "0": [".###.", "#..##", "#.#.#", "#.#.#", "##..#", "#...#", ".###."],
  "1": ["..#..", ".##..", "..#..", "..#..", "..#..", "..#..", ".###."],
  "2": [".###.", "#...#", "....#", "..##.", ".#...", "#....", "#####"],
  "3": ["####.", "....#", "....#", ".###.", "....#", "....#", "####."],
  "4": ["...#.", "..##.", ".#.#.", "#..#.", "#####", "...#.", "...#."],
  "5": ["#####", "#....", "####.", "....#", "....#", "#...#", ".###."],
  "6": [".###.", "#....", "####.", "#...#", "#...#", "#...#", ".###."],
  "7": ["#####", "....#", "...#.", "..#..", ".#...", ".#...", ".#..."],
  "8": [".###.", "#...#", "#...#", ".###.", "#...#", "#...#", ".###."],
  "9": [".###.", "#...#", "#...#", ".####", "....#", "....#", ".###."],
  ":": [".....", "..#..", "..#..", ".....", "..#..", "..#..", "....."],
  ";": [".....", "..#..", ".....", ".....", "..#..", "..#..", ".#..."],
  "<": ["...#.", "..#..", ".#...", "#....", ".#...", "..#..", "...#."],
  "=": [".....", ".....", "#####", ".....", "#####", ".....", "....."],
  ">": [".#...", "..#..", "...#.", "....#", "...#.", "..#..", ".#..."],
  "?": [".###.", "#...#", "...#.", "..#..", "..#..", ".....", "..#.."],
  "@": [".###.", "#...#", "#.###", "#.#.#", "#.###", "#....", ".####"],
  A: [".###.", "#...#", "#...#", "#####", "#...#", "#...#", "#...#"],
  B: ["####.", "#...#", "#...#", "####.", "#...#", "#...#", "####."],
  C: [".####", "#....", "#....", "#....", "#....", "#....", ".####"],
  D: ["####.", "#...#", "#...#", "#...#", "#...#", "#...#", "####."],
  E: ["#####", "#....", "#....", "####.", "#....", "#....", "#####"],
  F: ["#####", "#....", "#....", "####.", "#....", "#....", "#...."],
  G: [".####", "#....", "#....", "#..##", "#...#", "#...#", ".####"],
  H: ["#...#", "#...#", "#...#", "#####", "#...#", "#...#", "#...#"],
  I: [".###.", "..#..", "..#..", "..#..", "..#..", "..#..", ".###."],
  J: ["..###", "...#.", "...#.", "...#.", "#..#.", "#..#.", ".##.."],
  K: ["#...#", "#..#.", "#.#..", "##...", "#.#..", "#..#.", "#...#"],
  L: ["#....", "#....", "#....", "#....", "#....", "#....", "#####"],
  M: ["#...#", "##.##", "#.#.#", "#...#", "#...#", "#...#", "#...#"],
  N: ["#...#", "##..#", "#.#.#", "#..##", "#...#", "#...#", "#...#"],
  O: [".###.", "#...#", "#...#", "#...#", "#...#", "#...#", ".###."],
  P: ["####.", "#...#", "#...#", "####.", "#....", "#....", "#...."],
  Q: [".###.", "#...#", "#...#", "#...#", "#.#.#", "#..#.", ".##.#"],
  R: ["####.", "#...#", "#...#", "####.", "#.#..", "#..#.", "#...#"],
  S: [".####", "#....", "#....", ".###.", "....#", "....#", "####."],
  T: ["#####", "..#..", "..#..", "..#..", "..#..", "..#..", "..#.."],
  U: ["#...#", "#...#", "#...#", "#...#", "#...#", "#...#", ".###."],
  V: ["#...#", "#...#", "#...#", "#...#", ".#.#.", ".#.#.", "..#.."],
  W: ["#...#", "#...#", "#...#", "#...#", "#.#.#", "##.##", "#...#"],
  X: ["#...#", "#...#", ".#.#.", "..#..", ".#.#.", "#...#", "#...#"],
  Y: ["#...#", "#...#", ".#.#.", "..#..", "..#..", "..#..", "..#.."],
  Z: ["#####", "....#", "...#.", "..#..", ".#...", "#....", "#####"],
  "[": [".###.", ".#...", ".#...", ".#...", ".#...", ".#...", ".###."],
  "\\": ["#....", ".#...", ".#...", "..#..", "...#.", "...#.", "....#"],
  "]": [".###.", "...#.", "...#.", "...#.", "...#.", "...#.", ".###."],
  "^": ["..#..", ".#.#.", "#...#", ".....", ".....", ".....", "....."],
  _: [".....", ".....", ".....", ".....", ".....", ".....", "#####"],
  "`": [".#...", "..#..", ".....", ".....", ".....", ".....", "....."],
  a: [".....", ".....", ".###.", "....#", ".####", "#...#", ".####"],
  b: ["#....", "#....", "####.", "#...#", "#...#", "#...#", "####."],
  c: [".....", ".....", ".####", "#....", "#....", "#....", ".####"],
  d: ["....#", "....#", ".####", "#...#", "#...#", "#...#", ".####"],
  e: [".....", ".....", ".###.", "#...#", "#####", "#....", ".####"],
  f: ["..##.", ".#..#", ".#...", "###..", ".#...", ".#...", ".#..."],
  g: [".....", ".....", ".####", "#...#", ".####", "....#", "####."],
  h: ["#....", "#....", "####.", "#...#", "#...#", "#...#", "#...#"],
  i: ["..#..", ".....", ".##..", "..#..", "..#..", "..#..", ".###."],
  j: ["...#.", ".....", "..##.", "...#.", "...#.", "#..#.", ".##.."],
  k: ["#....", "#....", "#..#.", "#.#..", "##...", "#.#..", "#..#."],
  l: [".##..", "..#..", "..#..", "..#..", "..#..", "..#..", ".###."],
  m: [".....", ".....", "##.#.", "#.#.#", "#.#.#", "#...#", "#...#"],
  n: [".....", ".....", "####.", "#...#", "#...#", "#...#", "#...#"],
  o: [".....", ".....", ".###.", "#...#", "#...#", "#...#", ".###."],
  p: [".....", ".....", "####.", "#...#", "####.", "#....", "#...."],
  q: [".....", ".....", ".####", "#...#", ".####", "....#", "....#"],
  r: [".....", ".....", "#.##.", "##..#", "#....", "#....", "#...."],
  s: [".....", ".....", ".####", "#....", ".###.", "....#", "####."],
  t: [".#...", ".#...", "####.", ".#...", ".#...", ".#..#", "..##."],
  u: [".....", ".....", "#...#", "#...#", "#...#", "#...#", ".####"],
  v: [".....", ".....", "#...#", "#...#", "#...#", ".#.#.", "..#.."],
  w: [".....", ".....", "#...#", "#...#", "#.#.#", "#.#.#", ".#.#."],
  x: [".....", ".....", "#...#", ".#.#.", "..#..", ".#.#.", "#...#"],
  y: [".....", ".....", "#...#", "#...#", ".####", "....#", "####."],
  z: [".....", ".....", "#####", "...#.", "..#..", ".#...", "#####"],
  "{": ["..##.", ".#...", ".#...", "#....", ".#...", ".#...", "..##."],
  "|": ["..#..", "..#..", "..#..", "..#..", "..#..", "..#..", "..#.."],
  "}": [".##..", "...#.", "...#.", "....#", "...#.", "...#.", ".##.."],
  "~": [".....", ".#.#.", "#.#.#", ".....", ".....", ".....", "....."],
};

function setPx(rgba: Uint8Array, atlasWidth: number, x: number, y: number, alpha = 255): void {
  const idx = (y * atlasWidth + x) * 4;
  rgba[idx] = 255;
  rgba[idx + 1] = 255;
  rgba[idx + 2] = 255;
  rgba[idx + 3] = alpha;
}

function fillCellRect(
  rgba: Uint8Array,
  atlasWidth: number,
  ox: number,
  oy: number,
  rx: number,
  ry: number,
  rw: number,
  rh: number,
  alpha = 255,
): void {
  for (let y = ry; y < ry + rh; y++) {
    for (let x = rx; x < rx + rw; x++) {
      setPx(rgba, atlasWidth, ox + x, oy + y, alpha);
    }
  }
}

function drawBitmapGlyph(
  rgba: Uint8Array,
  atlasWidth: number,
  cellW: number,
  cellH: number,
  ox: number,
  oy: number,
  rows: readonly string[],
): void {
  const scaleX = Math.max(1, Math.floor((cellW - 2) / 5));
  const scaleY = Math.max(1, Math.floor((cellH - 4) / 7));
  const padX = Math.floor((cellW - 5 * scaleX) / 2);
  const padY = Math.floor((cellH - 7 * scaleY) / 2);
  for (let gy = 0; gy < rows.length; gy++) {
    const row = rows[gy] ?? "";
    for (let gx = 0; gx < row.length; gx++) {
      if (row[gx] === "#") {
        fillCellRect(
          rgba,
          atlasWidth,
          ox,
          oy,
          padX + gx * scaleX,
          padY + gy * scaleY,
          scaleX,
          scaleY,
        );
      }
    }
  }
}

function drawSmiley(
  rgba: Uint8Array,
  atlasWidth: number,
  cellW: number,
  cellH: number,
  ox: number,
  oy: number,
  filled: boolean,
): void {
  const cx = cellW / 2;
  const cy = cellH / 2;
  const r = Math.min(cellW, cellH) * 0.39;
  for (let y = 0; y < cellH; y++) {
    for (let x = 0; x < cellW; x++) {
      const dx = x + 0.5 - cx;
      const dy = y + 0.5 - cy;
      const dist = Math.hypot(dx, dy);
      const isEye =
        Math.abs(dy + r * 0.25) < r * 0.16 &&
        (Math.abs(dx + r * 0.32) < r * 0.16 || Math.abs(dx - r * 0.32) < r * 0.16);
      const isSmile =
        dy > r * 0.12 && dist > r * 0.38 && dist < r * 0.58 && Math.abs(dx) < r * 0.52;
      if (filled) {
        if (dist <= r && !isEye && !isSmile) setPx(rgba, atlasWidth, ox + x, oy + y);
      } else {
        if ((dist <= r && dist >= r - 1.5) || isEye || isSmile) {
          setPx(rgba, atlasWidth, ox + x, oy + y);
        }
      }
    }
  }
}

function drawBoxWallMask(
  rgba: Uint8Array,
  atlasWidth: number,
  cellW: number,
  cellH: number,
  ox: number,
  oy: number,
  mask: number, // bit0=N, bit1=E, bit2=S, bit3=W
): void {
  const t = Math.max(2, Math.floor(cellW / 6));
  const mx = Math.floor((cellW - t) / 2);
  const my = Math.floor((cellH - t) / 2);
  fillCellRect(rgba, atlasWidth, ox, oy, mx, my, t, t);
  if ((mask & 1) !== 0) fillCellRect(rgba, atlasWidth, ox, oy, mx, 0, t, my + t);
  if ((mask & 2) !== 0) fillCellRect(rgba, atlasWidth, ox, oy, mx, my, cellW - mx, t);
  if ((mask & 4) !== 0) fillCellRect(rgba, atlasWidth, ox, oy, mx, my, t, cellH - my);
  if ((mask & 8) !== 0) fillCellRect(rgba, atlasWidth, ox, oy, 0, my, mx + t, t);
}

// Map 16 wall connection bitmasks (N|E|S|W) to clean CP437 slots 0xC0..0xCF (for box-drawing walls).
export const WALL_MASK_BASE_GLYPH = 0xc0;

function generateAtlas(cellW: number, cellH: number): RgbaImage {
  const width = ATLAS_GRID_COLS * cellW;
  const height = ATLAS_GRID_ROWS * cellH;
  const rgba = new Uint8Array(width * height * 4);

  for (let code = 0; code < 256; code++) {
    const col = code & 15;
    const row = code >> 4;
    const ox = col * cellW;
    const oy = row * cellH;

    if (code === 0x01) {
      drawSmiley(rgba, width, cellW, cellH, ox, oy, false); // ☺ dwarf outline
    } else if (code === 0x02) {
      drawSmiley(rgba, width, cellW, cellH, ox, oy, true); // ☻ dwarf filled
    } else if (code === 0x1e) {
      // ▲ upward ramp triangle
      for (let y = 3; y < cellH - 3; y++) {
        const span = Math.floor(((y - 2) / (cellH - 5)) * (cellW - 4));
        const sx = Math.floor((cellW - span) / 2);
        fillCellRect(rgba, width, ox, oy, sx, y, Math.max(1, span), 1);
      }
    } else if (code === 0x1f) {
      // ▼ downward ramp triangle
      for (let y = 3; y < cellH - 3; y++) {
        const span = Math.floor(((cellH - 3 - y) / (cellH - 5)) * (cellW - 4));
        const sx = Math.floor((cellW - span) / 2);
        fillCellRect(rgba, width, ox, oy, sx, y, Math.max(1, span), 1);
      }
    } else if (code >= 0x20 && code <= 0x7e) {
      const ch = String.fromCharCode(code);
      const rows = BITMAP_5X7[ch];
      if (rows !== undefined) {
        drawBitmapGlyph(rgba, width, cellW, cellH, ox, oy, rows);
      }
    } else if (code === 0xb0 || code === 0xb1 || code === 0xb2) {
      // Shading blocks (25%, 50%, 75%)
      const alpha = code === 0xb0 ? 70 : code === 0xb1 ? 135 : 200;
      fillCellRect(rgba, width, ox, oy, 0, 0, cellW, cellH, alpha);
    } else if (code === 0xf7) {
      // ≈ water wave
      drawBitmapGlyph(rgba, width, cellW, cellH, ox, oy, [
        ".....",
        ".#.#.",
        "#.#.#",
        ".....",
        ".#.#.",
        "#.#.#",
        ".....",
      ]);
    } else if (code >= WALL_MASK_BASE_GLYPH && code < WALL_MASK_BASE_GLYPH + 16) {
      drawBoxWallMask(rgba, width, cellW, cellH, ox, oy, code - WALL_MASK_BASE_GLYPH);
    } else if (code === 0xdb || code === 0xff) {
      // Solid white quad cell for rects, fluid bars, cliff edges, pips, tints.
      fillCellRect(rgba, width, ox, oy, 0, 0, cellW, cellH, 255);
    }
  }

  return { width, height, rgba };
}

export function generateCp437Atlas18x18(): RgbaImage {
  return generateAtlas(18, 18);
}

export function generateUiFont9x18(): RgbaImage {
  return generateAtlas(9, 18);
}

export function glyphUv(glyphCode: number): readonly [number, number, number, number] {
  const code = glyphCode & 0xff;
  const col = code & 15;
  const row = code >> 4;
  return [
    col / ATLAS_GRID_COLS,
    row / ATLAS_GRID_ROWS,
    (col + 1) / ATLAS_GRID_COLS,
    (row + 1) / ATLAS_GRID_ROWS,
  ];
}
