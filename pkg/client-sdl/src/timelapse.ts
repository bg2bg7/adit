import type { FrameGeometry } from "./frame-builder";
import { createApngStream, encodeApngRgba, encodePngRgba, type RgbaImage } from "./png";
import type { RgbaColor, TilesetPack } from "./tileset";

const DEFAULT_CLEAR_COLOR: RgbaColor = [18, 20, 26, 255];

export interface RasterizeOptions {
  readonly includeSidebar?: boolean;
  readonly clearColor?: RgbaColor;
}

export interface TimelapseEncodeOptions {
  readonly format?: "png" | "apng" | "contact-sheet";
  readonly delayNum?: number;
  readonly delayDen?: number;
  readonly numPlays?: number;
  readonly contactCols?: number;
}

function fillImageColor(rgba: Uint8Array, color: RgbaColor): void {
  const r = color[0] & 0xff;
  const g = color[1] & 0xff;
  const b = color[2] & 0xff;
  const a = color[3] & 0xff;
  for (let i = 0; i < rgba.byteLength; i += 4) {
    rgba[i] = r;
    rgba[i + 1] = g;
    rgba[i + 2] = b;
    rgba[i + 3] = a;
  }
}

function clampInt(val: number, min: number, max: number): number {
  if (val < min) return min;
  if (val > max) return max;
  return val;
}

function rasterizeBatch(
  dst: Uint8Array,
  dstW: number,
  dstH: number,
  positions: Float32Array,
  uvs: Float32Array,
  colors: Uint8Array,
  indices: Uint32Array,
  indexCount: number,
  atlas: RgbaImage,
): void {
  const atlasW = atlas.width;
  const atlasH = atlas.height;
  const atlasRgba = atlas.rgba;

  for (let i = 0; i + 5 < indexCount; i += 6) {
    const v0 = indices[i] ?? 0;
    const v1 = indices[i + 1] ?? 0;
    const v2 = indices[i + 2] ?? 0;
    const v3 = indices[i + 5] ?? 0;

    const p0x = positions[v0 * 2] ?? 0;
    const p0y = positions[v0 * 2 + 1] ?? 0;
    const p1x = positions[v1 * 2] ?? 0;
    const p1y = positions[v1 * 2 + 1] ?? 0;
    const p2x = positions[v2 * 2] ?? 0;
    const p2y = positions[v2 * 2 + 1] ?? 0;
    const p3x = positions[v3 * 2] ?? 0;
    const p3y = positions[v3 * 2 + 1] ?? 0;

    const x0 = Math.min(p0x, p1x, p2x, p3x);
    const x1 = Math.max(p0x, p1x, p2x, p3x);
    const y0 = Math.min(p0y, p1y, p2y, p3y);
    const y1 = Math.max(p0y, p1y, p2y, p3y);

    const quadW = x1 - x0;
    const quadH = y1 - y0;
    if (quadW <= 0 || quadH <= 0) continue;

    const startX = Math.max(0, Math.floor(x0));
    const endX = Math.min(dstW, Math.ceil(x1));
    const startY = Math.max(0, Math.floor(y0));
    const endY = Math.min(dstH, Math.ceil(y1));
    if (startX >= endX || startY >= endY) continue;

    const cBase = v0 * 4;
    const vr = colors[cBase] ?? 255;
    const vg = colors[cBase + 1] ?? 255;
    const vb = colors[cBase + 2] ?? 255;
    const va = colors[cBase + 3] ?? 255;
    if (va === 0) continue;

    const u0 = uvs[v0 * 2] ?? 0;
    const v0t = uvs[v0 * 2 + 1] ?? 0;
    const u1 = uvs[v2 * 2] ?? 0;
    const v1t = uvs[v2 * 2 + 1] ?? 0;
    const du = u1 - u0;
    const dv = v1t - v0t;

    const invQuadW = 1 / quadW;
    const invQuadH = 1 / quadH;

    for (let py = startY; py < endY; py++) {
      const ty = (py + 0.5 - y0) * invQuadH;
      const sy = clampInt(Math.floor((v0t + ty * dv) * atlasH), 0, atlasH - 1);
      const atlasRowOff = sy * atlasW * 4;
      const dstRowOff = py * dstW * 4;

      for (let px = startX; px < endX; px++) {
        const tx = (px + 0.5 - x0) * invQuadW;
        const sx = clampInt(Math.floor((u0 + tx * du) * atlasW), 0, atlasW - 1);
        const texOff = atlasRowOff + sx * 4;

        const ta = atlasRgba[texOff + 3] ?? 0;
        if (ta === 0) continue;

        const sa = Math.floor((ta * va + 127) / 255);
        if (sa === 0) continue;

        const tr = atlasRgba[texOff] ?? 0;
        const tg = atlasRgba[texOff + 1] ?? 0;
        const tb = atlasRgba[texOff + 2] ?? 0;

        const sr = Math.floor((tr * vr + 127) / 255);
        const sg = Math.floor((tg * vg + 127) / 255);
        const sb = Math.floor((tb * vb + 127) / 255);

        const dstOff = dstRowOff + px * 4;
        if (sa === 255) {
          dst[dstOff] = sr;
          dst[dstOff + 1] = sg;
          dst[dstOff + 2] = sb;
          dst[dstOff + 3] = 255;
        } else {
          const da = dst[dstOff + 3] ?? 255;
          const invA = 255 - sa;
          const dr = dst[dstOff] ?? 0;
          const dg = dst[dstOff + 1] ?? 0;
          const db = dst[dstOff + 2] ?? 0;
          if (da === 255) {
            dst[dstOff] = Math.floor((sr * sa + dr * invA + 127) / 255);
            dst[dstOff + 1] = Math.floor((sg * sa + dg * invA + 127) / 255);
            dst[dstOff + 2] = Math.floor((sb * sa + db * invA + 127) / 255);
            dst[dstOff + 3] = 255;
          } else {
            const dstContribA = Math.floor((da * invA + 127) / 255);
            const outA = sa + dstContribA;
            if (outA > 0) {
              const half = Math.floor(outA / 2);
              dst[dstOff] = Math.floor((sr * sa + dr * dstContribA + half) / outA);
              dst[dstOff + 1] = Math.floor((sg * sa + dg * dstContribA + half) / outA);
              dst[dstOff + 2] = Math.floor((sb * sa + db * dstContribA + half) / outA);
              dst[dstOff + 3] = outA;
            }
          }
        }
      }
    }
  }
}

/**
 * Pure software rasterizer for `FrameGeometry` matching the SDL3 compositor draw order
 * (`map` batch with `mapAtlas`, then optional `ui` batch with `uiAtlas`) with zero FFI calls.
 */
export function rasterizeFrameGeometry(
  geometry: FrameGeometry,
  tileset: TilesetPack,
  options?: RasterizeOptions,
): RgbaImage {
  const includeSidebar = options?.includeSidebar ?? true;
  const width = includeSidebar ? geometry.totalWidthPx : geometry.sidebarX;
  const height = geometry.totalHeightPx;
  if (!Number.isInteger(width) || width <= 0 || !Number.isInteger(height) || height <= 0) {
    throw new RangeError(`Invalid frame raster dimensions ${width}x${height}`);
  }

  const rgba = new Uint8Array(width * height * 4);
  fillImageColor(rgba, options?.clearColor ?? DEFAULT_CLEAR_COLOR);

  rasterizeBatch(
    rgba,
    width,
    height,
    geometry.mapPositions,
    geometry.mapUvs,
    geometry.mapColors,
    geometry.mapIndices,
    geometry.mapIndexCount,
    tileset.mapAtlas,
  );

  if (includeSidebar) {
    rasterizeBatch(
      rgba,
      width,
      height,
      geometry.uiPositions,
      geometry.uiUvs,
      geometry.uiColors,
      geometry.uiIndices,
      geometry.uiIndexCount,
      tileset.uiAtlas,
    );
  }

  return { width, height, rgba };
}

/**
 * Stitches equal-sized RGBA frames left-to-right, top-to-bottom into a single contact sheet.
 */
export function composeContactSheetRgba(frames: readonly RgbaImage[], cols?: number): RgbaImage {
  const first = frames[0];
  if (first === undefined) {
    throw new Error("Cannot compose contact sheet with 0 frames");
  }
  const fw = first.width;
  const fh = first.height;
  const expectedBytes = fw * fh * 4;
  for (let i = 0; i < frames.length; i++) {
    const frame = frames[i];
    if (frame === undefined) continue;
    if (frame.width !== fw || frame.height !== fh || frame.rgba.byteLength !== expectedBytes) {
      throw new RangeError(
        `Contact sheet frame ${i} (${frame.width}x${frame.height}) does not match ${fw}x${fh}`,
      );
    }
  }

  const sheetCols = cols ?? Math.ceil(Math.sqrt(frames.length));
  if (!Number.isInteger(sheetCols) || sheetCols <= 0) {
    throw new RangeError(`Invalid contact sheet column count: ${sheetCols}`);
  }
  const sheetRows = Math.ceil(frames.length / sheetCols);
  const sheetW = sheetCols * fw;
  const sheetH = sheetRows * fh;
  const rgba = new Uint8Array(sheetW * sheetH * 4);
  fillImageColor(rgba, DEFAULT_CLEAR_COLOR);

  const frameRowBytes = fw * 4;
  const sheetRowBytes = sheetW * 4;
  for (let i = 0; i < frames.length; i++) {
    const frame = frames[i];
    if (frame === undefined) continue;
    const col = i % sheetCols;
    const row = Math.floor(i / sheetCols);
    const dstXBytes = col * frameRowBytes;
    const dstYBase = row * fh;
    for (let y = 0; y < fh; y++) {
      const srcStart = y * frameRowBytes;
      const dstStart = (dstYBase + y) * sheetRowBytes + dstXBytes;
      rgba.set(frame.rgba.subarray(srcStart, srcStart + frameRowBytes), dstStart);
    }
  }

  return { width: sheetW, height: sheetH, rgba };
}

/**
 * Encodes one or more RGBA timelapse frames as PNG, APNG, or a static contact-sheet PNG.
 * Multi-frame `"png"` defaults to backwards-compatible APNG (frame 0 stored in `IDAT`).
 */
export function encodeTimelapsePng(
  frames: readonly RgbaImage[],
  options?: TimelapseEncodeOptions,
): Uint8Array {
  const first = frames[0];
  if (first === undefined) {
    throw new Error("Cannot encode timelapse with 0 frames");
  }
  const format = options?.format ?? "png";
  if (format === "contact-sheet") {
    const sheet = composeContactSheetRgba(frames, options?.contactCols);
    return encodePngRgba(sheet.width, sheet.height, sheet.rgba);
  }
  const apngOpts = {
    ...(options?.delayNum !== undefined ? { delayNum: options.delayNum } : {}),
    ...(options?.delayDen !== undefined ? { delayDen: options.delayDen } : {}),
    ...(options?.numPlays !== undefined ? { numPlays: options.numPlays } : {}),
  };
  if (format === "apng") {
    return encodeApngRgba(frames, apngOpts);
  }
  if (frames.length === 1) {
    return encodePngRgba(first.width, first.height, first.rgba);
  }
  return encodeApngRgba(frames, apngOpts);
}

export { createApngStream };
