import { describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import {
  buildFrameGeometry,
  composeContactSheetRgba,
  createApngStream,
  createClientUiState,
  createTilesetManager,
  decodeApngInfo,
  decodePngRgba,
  encodeApngRgba,
  encodeTimelapsePng,
  type RgbaImage,
  rasterizeFrameGeometry,
} from "@adit/client-sdl";
import {
  createDoubleBufferedSnapshot,
  createReadonlyWorldView,
  publishSnapshot,
  readSnapshot,
} from "@adit/protocol";
import { computeRawsHash, createStarterRawRegistry } from "@adit/raws";
import {
  LiquidKind,
  loadDiorama,
  setTileLiquid,
  setTilePrioritySeal,
  setTileRevealed,
} from "@adit/sim-core";
import { parseFarmManifest, runArena, serializeFarmManifest } from "../scripts/arena";
import { renderTimelapseFromManifest } from "../scripts/timelapse-cli";

const REPO_ROOT = path.resolve(import.meta.dir, "..");
const ASSETS_DIR = path.join(REPO_ROOT, "data", "assets");
const CLEAR_RGBA = [18, 20, 26, 255] as const;

function makeTempDir(prefix: string): string {
  return mkdtempSync(path.join(REPO_ROOT, prefix));
}

function sha256Hex(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

function pixelAt(img: RgbaImage, x: number, y: number): [number, number, number, number] {
  const off = (y * img.width + x) * 4;
  return [
    img.rgba[off] ?? 0,
    img.rgba[off + 1] ?? 0,
    img.rgba[off + 2] ?? 0,
    img.rgba[off + 3] ?? 0,
  ];
}

function countNonClearPixelsInCell(
  img: RgbaImage,
  cellX: number,
  cellY: number,
  tileW: number,
  tileH: number,
  bg: readonly [number, number, number, number] = CLEAR_RGBA,
): number {
  let count = 0;
  for (let dy = 0; dy < tileH; dy++) {
    for (let dx = 0; dx < tileW; dx++) {
      const [r, g, b, a] = pixelAt(img, cellX * tileW + dx, cellY * tileH + dy);
      if (r !== bg[0] || g !== bg[1] || b !== bg[2] || a !== bg[3]) {
        count += 1;
      }
    }
  }
  return count;
}

function cellContainsColorNear(
  img: RgbaImage,
  cellX: number,
  cellY: number,
  tileW: number,
  tileH: number,
  targetRgb: readonly [number, number, number],
  tolerance = 8,
): boolean {
  for (let dy = 0; dy < tileH; dy++) {
    for (let dx = 0; dx < tileW; dx++) {
      const [r, g, b] = pixelAt(img, cellX * tileW + dx, cellY * tileH + dy);
      if (
        Math.abs(r - targetRgb[0]) <= tolerance &&
        Math.abs(g - targetRgb[1]) <= tolerance &&
        Math.abs(b - targetRgb[2]) <= tolerance
      ) {
        return true;
      }
    }
  }
  return false;
}

function countChangedPixels(a: RgbaImage, b: RgbaImage): number {
  expect(a.width).toBe(b.width);
  expect(a.height).toBe(b.height);
  let changed = 0;
  for (let i = 0; i < a.rgba.byteLength; i += 4) {
    if (
      a.rgba[i] !== b.rgba[i] ||
      a.rgba[i + 1] !== b.rgba[i + 1] ||
      a.rgba[i + 2] !== b.rgba[i + 2] ||
      a.rgba[i + 3] !== b.rgba[i + 3]
    ) {
      changed += 1;
    }
  }
  return changed;
}

function parseChunkTypesAndSeqs(bytes: Uint8Array): {
  types: string[];
  fcTLSeqs: number[];
  fdATSeqs: number[];
  allSeqs: number[];
} {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let offset = 8;
  const types: string[] = [];
  const fcTLSeqs: number[] = [];
  const fdATSeqs: number[] = [];
  const allSeqs: number[] = [];
  while (offset + 8 <= bytes.byteLength) {
    const length = view.getUint32(offset, false);
    const type = String.fromCharCode(
      bytes[offset + 4] ?? 0,
      bytes[offset + 5] ?? 0,
      bytes[offset + 6] ?? 0,
      bytes[offset + 7] ?? 0,
    );
    types.push(type);
    if (type === "fcTL") {
      const seq = view.getUint32(offset + 8, false);
      fcTLSeqs.push(seq);
      allSeqs.push(seq);
    } else if (type === "fdAT") {
      const seq = view.getUint32(offset + 8, false);
      fdATSeqs.push(seq);
      allSeqs.push(seq);
    }
    if (type === "IEND") break;
    offset += 12 + length;
  }
  return { types, fcTLSeqs, fdATSeqs, allSeqs };
}

function makeSolidImage(
  width: number,
  height: number,
  r: number,
  g: number,
  b: number,
  a = 255,
): RgbaImage {
  const rgba = new Uint8Array(width * height * 4);
  for (let i = 0; i < rgba.byteLength; i += 4) {
    rgba[i] = r;
    rgba[i + 1] = g;
    rgba[i + 2] = b;
    rgba[i + 3] = a;
  }
  return { width, height, rgba };
}

describe("Slice 8.2 — Headless 18x18 ASCII timelapse rasterizer, APNG codec, and CLI", () => {
  test("rasterizes multi-Z diorama with walls, floor, dwarf, water, magma, boulder stack, PRIORITY_SEAL, shroud, and sidebar headlessly", () => {
    const raws = createStarterRawRegistry();
    const h = loadDiorama({
      raws,
      layers: [
        ["##########", "#........#", "#........#", "#........#", "#........#", "##########"],
        ["##########", "#........#", "#..____..#", "#........#", "#........#", "##########"],
      ],
    });
    // Dwarf at (1, 1, 1)
    h.dispatch({ kind: "SpawnDebugEntity", entityKind: "DWARF", x: 1, y: 1, z: 1 });
    // Boulder stack at (2, 1, 1)
    h.dispatch({ kind: "SpawnDebugEntity", entityKind: "BOULDER", x: 2, y: 1, z: 1, count: 6 });
    // Water at (3, 3, 1), Magma at (4, 3, 1)
    setTileLiquid(h.world.grid, 3, 3, 1, 5, LiquidKind.WATER);
    setTileLiquid(h.world.grid, 4, 3, 1, 6, LiquidKind.MAGMA);
    // PRIORITY_SEAL marker at (6, 1, 1)
    setTilePrioritySeal(h.world.grid, 6, 1, 1, true);
    // Unrevealed shroud at (8, 4, 1)
    setTileRevealed(h.world.grid, 8, 4, 1, false);
    h.runTicks(1);

    const snapBuf = createDoubleBufferedSnapshot(10, 6);
    publishSnapshot(snapBuf, createReadonlyWorldView(h.world), {
      camX: 0,
      camY: 0,
      camZ: 1,
      paused: false,
    });
    const frame = readSnapshot(snapBuf);
    const ui = createClientUiState(1);
    ui.cursorX = 7;
    ui.cursorY = 4; // Keep cursor away from inspected test cells.
    const tileset = createTilesetManager(ASSETS_DIR).current;
    const geom = buildFrameGeometry(frame, ui, tileset, raws);

    const fullImg = rasterizeFrameGeometry(geom, tileset);
    expect(fullImg.width).toBe(geom.totalWidthPx);
    expect(fullImg.height).toBe(geom.totalHeightPx);
    expect(fullImg.rgba.byteLength).toBe(geom.totalWidthPx * geom.totalHeightPx * 4);

    const mapOnlyImg = rasterizeFrameGeometry(geom, tileset, { includeSidebar: false });
    expect(mapOnlyImg.width).toBe(geom.sidebarX);
    expect(mapOnlyImg.height).toBe(geom.totalHeightPx);
    expect(mapOnlyImg.width).toBeLessThan(fullImg.width);

    // Non-blank output: substantial fraction of pixels differ from clear color [18,20,26,255].
    let nonClearTotal = 0;
    for (let i = 0; i < fullImg.rgba.byteLength; i += 4) {
      if (
        fullImg.rgba[i] !== CLEAR_RGBA[0] ||
        fullImg.rgba[i + 1] !== CLEAR_RGBA[1] ||
        fullImg.rgba[i + 2] !== CLEAR_RGBA[2] ||
        fullImg.rgba[i + 3] !== CLEAR_RGBA[3]
      ) {
        nonClearTotal += 1;
      }
    }
    const totalPixels = fullImg.width * fullImg.height;
    expect(nonClearTotal / totalPixels).toBeGreaterThan(0.05);

    const tw = tileset.tileWidth;
    const th = tileset.tileHeight;

    // Wall cell (0, 0) renders box-drawing wall glyphs.
    expect(countNonClearPixelsInCell(fullImg, 0, 0, tw, th)).toBeGreaterThan(10);
    // Dwarf cell (1, 1) renders yellow smiley (palette 14: [238,214,96]).
    expect(cellContainsColorNear(fullImg, 1, 1, tw, th, [238, 214, 96])).toBe(true);
    // Boulder stack cell (2, 1) renders item + yellow 2x2 stack pip.
    expect(countNonClearPixelsInCell(fullImg, 2, 1, tw, th)).toBeGreaterThan(4);
    expect(cellContainsColorNear(fullImg, 2, 1, tw, th, [238, 214, 96])).toBe(true);
    // Water cell (3, 3) has blue-tinted fluid pixels (palette 9 [104,156,232] over bg [18,20,26] at alpha 190).
    expect(cellContainsColorNear(fullImg, 3, 3, tw, th, [82, 121, 180], 16)).toBe(true);
    // Magma cell (4, 3) has red-tinted fluid pixels (palette 12 [232,92,88] over bg [18,20,26] at alpha 215).
    expect(cellContainsColorNear(fullImg, 4, 3, tw, th, [198, 81, 78], 16)).toBe(true);
    // PRIORITY_SEAL cell (6, 1) has bright magenta border [240,80,140] (alpha 235 over bg).
    expect(cellContainsColorNear(fullImg, 6, 1, tw, th, [223, 75, 131], 14)).toBe(true);
    // Unrevealed shroud cell (8, 4) renders darker than clear color (blended [22,25,34,200] over [8,10,14,255]).
    const shroudPx = pixelAt(fullImg, 8 * tw + 4, 4 * th + 4);
    expect(shroudPx[0]).toBeLessThanOrEqual(22);
    expect(shroudPx[1]).toBeLessThanOrEqual(25);
    expect(shroudPx[2]).toBeLessThanOrEqual(34);
    expect(shroudPx[3]).toBe(255);
    expect(shroudPx[0]).not.toBe(CLEAR_RGBA[0]);

    // Sidebar region (x >= sidebarX) contains rendered UI text pixels.
    let sidebarNonClear = 0;
    for (let y = 0; y < fullImg.height; y++) {
      for (let x = geom.sidebarX; x < fullImg.width; x++) {
        const [r, g, b] = pixelAt(fullImg, x, y);
        if (r !== CLEAR_RGBA[0] || g !== CLEAR_RGBA[1] || b !== CLEAR_RGBA[2]) {
          sidebarNonClear += 1;
        }
      }
    }
    expect(sidebarNonClear).toBeGreaterThan(50);

    // Map-only raster matches the left crop of the full frame byte-for-byte.
    for (let y = 0; y < mapOnlyImg.height; y++) {
      const rowA = mapOnlyImg.rgba.subarray(
        y * mapOnlyImg.width * 4,
        (y + 1) * mapOnlyImg.width * 4,
      );
      const rowB = fullImg.rgba.subarray(
        y * fullImg.width * 4,
        y * fullImg.width * 4 + mapOnlyImg.width * 4,
      );
      expect(rowA).toEqual(rowB);
    }
  });

  test("encodeApngRgba, createApngStream, decodeApngInfo, and decodePngRgba round-trip with valid CRCs and sequence numbers", () => {
    const f0 = makeSolidImage(4, 3, 255, 0, 0, 255);
    const f1 = makeSolidImage(4, 3, 0, 255, 0, 255);
    const f2 = makeSolidImage(4, 3, 0, 0, 255, 255);

    const apng1 = encodeApngRgba([f0, f1, f2], { delayNum: 1, delayDen: 10, numPlays: 0 });
    const apng2 = encodeApngRgba([f0, f1, f2], { delayNum: 1, delayDen: 10, numPlays: 0 });
    // Byte-for-byte deterministic output.
    expect(sha256Hex(apng1)).toBe(sha256Hex(apng2));

    // Streaming encoder matches batch encoder byte-for-byte.
    const stream = createApngStream(4, 3, { delayNum: 1, delayDen: 10, numPlays: 0 });
    stream.appendFrame(f0.rgba);
    stream.appendFrame(f1.rgba);
    stream.appendFrame(f2.rgba);
    const streamed = stream.finish();
    expect(sha256Hex(streamed)).toBe(sha256Hex(apng1));

    // PNG signature check.
    expect(Array.from(apng1.subarray(0, 8))).toEqual([137, 80, 78, 71, 13, 10, 26, 10]);

    // Chunk layout & strictly monotonic sequence numbers (0, 1, 2, 3, 4).
    const structure = parseChunkTypesAndSeqs(apng1);
    expect(structure.types).toEqual([
      "IHDR",
      "acTL",
      "fcTL",
      "IDAT",
      "fcTL",
      "fdAT",
      "fcTL",
      "fdAT",
      "IEND",
    ]);
    expect(structure.fcTLSeqs).toEqual([0, 1, 3]);
    expect(structure.fdATSeqs).toEqual([2, 4]);
    expect(structure.allSeqs).toEqual([0, 1, 2, 3, 4]);

    // decodeApngInfo validates CRCs, acTL, fcTL, fdAT, and frame 0.
    const info = decodeApngInfo(apng1);
    expect(info.width).toBe(4);
    expect(info.height).toBe(3);
    expect(info.hasAcTL).toBe(true);
    expect(info.frameCount).toBe(3);
    expect(info.numPlays).toBe(0);
    expect(info.fcTLCount).toBe(3);
    expect(info.fdATCount).toBe(2);
    expect(info.firstFrame.rgba).toEqual(f0.rgba);

    // Backwards-compatible frame 0 decode via standard decodePngRgba.
    const png0 = decodePngRgba(apng1);
    expect(png0.width).toBe(4);
    expect(png0.height).toBe(3);
    expect(png0.rgba).toEqual(f0.rgba);

    // Corrupted CRC must be rejected.
    const corrupted = new Uint8Array(apng1);
    corrupted[corrupted.byteLength - 1] = (corrupted[corrupted.byteLength - 1] ?? 0) ^ 0xff;
    expect(() => decodeApngInfo(corrupted)).toThrow(/CRC/i);
  });

  test("composeContactSheetRgba and encodeTimelapsePng produce exact grid dimensions and deterministic PNG bytes", () => {
    const f0 = makeSolidImage(4, 2, 200, 10, 10, 255);
    const f1 = makeSolidImage(4, 2, 10, 200, 10, 255);
    const f2 = makeSolidImage(4, 2, 10, 10, 200, 255);

    const sheet = composeContactSheetRgba([f0, f1, f2], 2);
    expect(sheet.width).toBe(8);
    expect(sheet.height).toBe(4);
    expect(pixelAt(sheet, 1, 1)).toEqual([200, 10, 10, 255]); // cell (0,0)
    expect(pixelAt(sheet, 5, 1)).toEqual([10, 200, 10, 255]); // cell (1,0)
    expect(pixelAt(sheet, 1, 3)).toEqual([10, 10, 200, 255]); // cell (0,1)
    expect(pixelAt(sheet, 5, 3)).toEqual([...CLEAR_RGBA]); // unused cell (1,1)

    const bytesA = encodeTimelapsePng([f0, f1, f2], { format: "contact-sheet", contactCols: 2 });
    const bytesB = encodeTimelapsePng([f0, f1, f2], { format: "contact-sheet", contactCols: 2 });
    expect(sha256Hex(bytesA)).toBe(sha256Hex(bytesB));
    const decoded = decodePngRgba(bytesA);
    expect(decoded.width).toBe(8);
    expect(decoded.height).toBe(4);
    expect(decoded.rgba).toEqual(sheet.rgba);

    // Single frame encoded as "png" produces plain PNG (no acTL).
    const singlePng = encodeTimelapsePng([f0], { format: "png" });
    const singleInfo = decodeApngInfo(singlePng);
    expect(singleInfo.hasAcTL).toBe(false);
    expect(singleInfo.frameCount).toBe(1);
    expect(singleInfo.firstFrame.rgba).toEqual(f0.rgba);

    // Multiple frames encoded with default "png" format produce backwards-compatible APNG.
    const multiApng = encodeTimelapsePng([f0, f1], { delayNum: 1, delayDen: 5 });
    const multiInfo = decodeApngInfo(multiApng);
    expect(multiInfo.hasAcTL).toBe(true);
    expect(multiInfo.frameCount).toBe(2);
    expect(decodePngRgba(multiApng).rgba).toEqual(f0.rgba);
  });

  test("end-to-end render-timelapse (direct API and CLI subprocess) is byte-identical across runs with real glyph deltas", () => {
    const tmpDir = makeTempDir(".tmp-timelapse-test-");
    try {
      const raws = createStarterRawRegistry();
      const manifest = parseFarmManifest(
        serializeFarmManifest({
          engine_commit: "test000",
          raws_hash: computeRawsHash(raws),
          world_seed: "12345",
          embark_size: [32, 32, 32],
          governor: "STRIP_MINING_BOOMTOWN",
          stop_tick: 600,
          season_hashes: [],
          dwarf_count: 7,
          macro_interval: 100,
          aquifer: false,
        }),
      );
      const manifestPath = path.join(tmpDir, "farm.toml");
      writeFileSync(manifestPath, serializeFarmManifest(manifest), "utf8");

      // Match arena run finalHash parity!
      const arenaResult = runArena(manifest, { auditInterval: 300 });

      const outApng1 = path.join(tmpDir, "nested", "run1.apng");
      const outApng2 = path.join(tmpDir, "nested", "run2.apng");
      const outSheet1 = path.join(tmpDir, "sheet1.png");
      const outSheet2 = path.join(tmpDir, "sheet2.png");

      // Direct renderTimelapseFromManifest — APNG run 1 & 2.
      const res1 = renderTimelapseFromManifest(manifestPath, {
        z: 24,
        every: 200,
        outPath: outApng1,
        format: "apng",
        cols: 32,
        rows: 20,
        fps: 4,
      });
      const res2 = renderTimelapseFromManifest(manifestPath, {
        z: 24,
        every: 200,
        outPath: outApng2,
        format: "apng",
        cols: 32,
        rows: 20,
        fps: 4,
      });

      expect(res1.finalHash).toBe(arenaResult.finalHash);
      expect(res2.finalHash).toBe(arenaResult.finalHash);
      expect(res1.frameTicks).toEqual([0, 200, 400, 600]);
      expect(res1.frameCount).toBe(4);
      expect(res1.sha256).toBe(res2.sha256);

      const bytes1 = new Uint8Array(readFileSync(outApng1));
      const bytes2 = new Uint8Array(readFileSync(outApng2));
      expect(sha256Hex(bytes1)).toBe(sha256Hex(bytes2));
      expect(res1.sha256).toBe(sha256Hex(bytes1));

      const apngInfo = decodeApngInfo(bytes1);
      expect(apngInfo.hasAcTL).toBe(true);
      expect(apngInfo.frameCount).toBe(4);
      expect(apngInfo.fcTLCount).toBe(4);
      expect(apngInfo.fdATCount).toBe(3);
      expect(apngInfo.width).toBe(32 * 18 + 44 * 9);
      expect(apngInfo.height).toBe(20 * 18);

      // Direct renderTimelapseFromManifest — Contact sheet run 1 & 2 (verifies frame deltas too!).
      const sheetRes1 = renderTimelapseFromManifest(manifestPath, {
        z: 24,
        every: 200,
        outPath: outSheet1,
        format: "contact-sheet",
        cols: 32,
        rows: 20,
        contactCols: 2,
      });
      const sheetRes2 = renderTimelapseFromManifest(manifestPath, {
        z: 24,
        every: 200,
        outPath: outSheet2,
        format: "contact-sheet",
        cols: 32,
        rows: 20,
        contactCols: 2,
      });
      expect(sheetRes1.sha256).toBe(sheetRes2.sha256);
      const sheetBytes1 = new Uint8Array(readFileSync(outSheet1));
      const sheetBytes2 = new Uint8Array(readFileSync(outSheet2));
      expect(sha256Hex(sheetBytes1)).toBe(sha256Hex(sheetBytes2));
      const sheetImg = decodePngRgba(sheetBytes1);
      const fw = 32 * 18 + 44 * 9;
      const fh = 20 * 18;
      expect(sheetImg.width).toBe(fw * 2);
      expect(sheetImg.height).toBe(fh * 2);

      // Extract frame 0 (top-left) and frame 3 (bottom-right) from contact sheet and confirm real rendered deltas.
      const extractCell = (col: number, row: number): RgbaImage => {
        const rgba = new Uint8Array(fw * fh * 4);
        for (let y = 0; y < fh; y++) {
          const srcStart = ((row * fh + y) * sheetImg.width + col * fw) * 4;
          rgba.set(sheetImg.rgba.subarray(srcStart, srcStart + fw * 4), y * fw * 4);
        }
        return { width: fw, height: fh, rgba };
      };
      const frame0 = extractCell(0, 0);
      const frame3 = extractCell(1, 1);
      expect(countChangedPixels(frame0, frame3)).toBeGreaterThan(20);

      // CLI subprocess invocation via `bun run scripts/adit.ts render-timelapse ...`
      const cliOut = path.join(tmpDir, "cli-out.apng");
      const proc = Bun.spawnSync(
        [
          "bun",
          "run",
          path.join(REPO_ROOT, "scripts", "adit.ts"),
          "render-timelapse",
          manifestPath,
          "--z=24",
          "--every=200",
          `--out=${cliOut}`,
          "--cols=32",
          "--rows=20",
          "--fps=4",
        ],
        { cwd: REPO_ROOT, stdout: "pipe", stderr: "pipe" },
      );
      if (proc.exitCode !== 0) {
        throw new Error(`CLI failed: ${new TextDecoder().decode(proc.stderr)}`);
      }
      const cliBytes = new Uint8Array(readFileSync(cliOut));
      expect(sha256Hex(cliBytes)).toBe(res1.sha256);
    } finally {
      rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
