import { deflateSync, inflateSync } from "node:zlib";

export interface RgbaImage {
  readonly width: number;
  readonly height: number;
  readonly rgba: Uint8Array;
}

const PNG_SIGNATURE = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);

const CRC32_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let k = 0; k < 8; k++) {
    c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  CRC32_TABLE[i] = c >>> 0;
}

function crc32(bytes: Uint8Array, offset = 0, length = bytes.byteLength - offset): number {
  let c = 0xffffffff;
  for (let i = 0; i < length; i++) {
    const b = bytes[offset + i] ?? 0;
    c = (CRC32_TABLE[(c ^ b) & 0xff] ?? 0) ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function writeU32Be(buf: Uint8Array, offset: number, val: number): void {
  buf[offset] = (val >>> 24) & 0xff;
  buf[offset + 1] = (val >>> 16) & 0xff;
  buf[offset + 2] = (val >>> 8) & 0xff;
  buf[offset + 3] = val & 0xff;
}

function readU32Be(buf: Uint8Array, offset: number): number {
  return (
    (((buf[offset] ?? 0) << 24) |
      ((buf[offset + 1] ?? 0) << 16) |
      ((buf[offset + 2] ?? 0) << 8) |
      (buf[offset + 3] ?? 0)) >>>
    0
  );
}

function makeChunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.byteLength);
  writeU32Be(out, 0, data.byteLength);
  for (let i = 0; i < 4; i++) {
    out[4 + i] = type.charCodeAt(i);
  }
  out.set(data, 8);
  const crc = crc32(out, 4, 4 + data.byteLength);
  writeU32Be(out, 8 + data.byteLength, crc);
  return out;
}

/**
 * Pure-TS 8-bit RGBA PNG encoder (color type 6, filter type 0).
 */
export function encodePngRgba(width: number, height: number, rgba: Uint8Array): Uint8Array {
  if (!Number.isInteger(width) || width <= 0 || !Number.isInteger(height) || height <= 0) {
    throw new RangeError(`Invalid PNG dimensions ${width}x${height}`);
  }
  if (rgba.byteLength !== width * height * 4) {
    throw new RangeError(`Expected ${width * height * 4} RGBA bytes, got ${rgba.byteLength}`);
  }

  const ihdr = new Uint8Array(13);
  writeU32Be(ihdr, 0, width);
  writeU32Be(ihdr, 4, height);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0; // compression
  ihdr[11] = 0; // filter
  ihdr[12] = 0; // interlace

  const rowBytes = width * 4;
  const raw = new Uint8Array((rowBytes + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (rowBytes + 1)] = 0; // filter type None
    raw.set(rgba.subarray(y * rowBytes, (y + 1) * rowBytes), y * (rowBytes + 1) + 1);
  }
  const compressed = new Uint8Array(deflateSync(raw));

  const chunks = [
    PNG_SIGNATURE,
    makeChunk("IHDR", ihdr),
    makeChunk("IDAT", compressed),
    makeChunk("IEND", new Uint8Array(0)),
  ];
  const totalLen = chunks.reduce((acc, ch) => acc + ch.byteLength, 0);
  const out = new Uint8Array(totalLen);
  let offset = 0;
  for (const ch of chunks) {
    out.set(ch, offset);
    offset += ch.byteLength;
  }
  return out;
}

function paethPredictor(a: number, b: number, c: number): number {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
}

/**
 * Pure-TS 8-bit RGBA PNG decoder supporting filter types 0..4.
 */
export function decodePngRgba(bytes: Uint8Array): RgbaImage {
  if (bytes.byteLength < 8) {
    throw new Error("Invalid PNG: file too short");
  }
  for (let i = 0; i < 8; i++) {
    if (bytes[i] !== PNG_SIGNATURE[i]) {
      throw new Error("Invalid PNG signature");
    }
  }

  let offset = 8;
  let width = 0;
  let height = 0;
  const idatParts: Uint8Array[] = [];

  while (offset + 8 <= bytes.byteLength) {
    const length = readU32Be(bytes, offset);
    const type = String.fromCharCode(
      bytes[offset + 4] ?? 0,
      bytes[offset + 5] ?? 0,
      bytes[offset + 6] ?? 0,
      bytes[offset + 7] ?? 0,
    );
    const dataStart = offset + 8;
    const dataEnd = dataStart + length;
    if (dataEnd + 4 > bytes.byteLength) {
      throw new Error(`Truncated PNG chunk "${type}"`);
    }
    const chunkData = bytes.subarray(dataStart, dataEnd);
    const expectedCrc = readU32Be(bytes, dataEnd);
    const actualCrc = crc32(bytes, offset + 4, 4 + length);
    if (expectedCrc !== actualCrc) {
      throw new Error(`PNG CRC mismatch in chunk "${type}"`);
    }

    if (type === "IHDR") {
      width = readU32Be(chunkData, 0);
      height = readU32Be(chunkData, 4);
      const bitDepth = chunkData[8] ?? 0;
      const colorType = chunkData[9] ?? 0;
      if (bitDepth !== 8 || colorType !== 6) {
        throw new Error(`Unsupported PNG format (bitDepth=${bitDepth}, colorType=${colorType})`);
      }
    } else if (type === "IDAT") {
      idatParts.push(chunkData);
    } else if (type === "IEND") {
      break;
    }
    offset = dataEnd + 4;
  }

  if (width === 0 || height === 0) {
    throw new Error("Invalid PNG: missing IHDR");
  }

  const totalIdat = idatParts.reduce((acc, p) => acc + p.byteLength, 0);
  const idat = new Uint8Array(totalIdat);
  let pos = 0;
  for (const p of idatParts) {
    idat.set(p, pos);
    pos += p.byteLength;
  }
  const raw = new Uint8Array(inflateSync(idat));
  const rowBytes = width * 4;
  if (raw.byteLength < (rowBytes + 1) * height) {
    throw new Error("Invalid PNG: decompressed payload too small");
  }

  const rgba = new Uint8Array(width * height * 4);
  const bpp = 4;

  for (let y = 0; y < height; y++) {
    const filter = raw[y * (rowBytes + 1)] ?? 0;
    const srcBase = y * (rowBytes + 1) + 1;
    const dstBase = y * rowBytes;
    const prevBase = (y - 1) * rowBytes;

    for (let x = 0; x < rowBytes; x++) {
      const f = raw[srcBase + x] ?? 0;
      const a = x >= bpp ? (rgba[dstBase + x - bpp] ?? 0) : 0;
      const b = y > 0 ? (rgba[prevBase + x] ?? 0) : 0;
      const c = x >= bpp && y > 0 ? (rgba[prevBase + x - bpp] ?? 0) : 0;
      let val = f;
      if (filter === 1) val = f + a;
      else if (filter === 2) val = f + b;
      else if (filter === 3) val = f + Math.floor((a + b) / 2);
      else if (filter === 4) val = f + paethPredictor(a, b, c);
      else if (filter !== 0) throw new Error(`Unsupported PNG filter type ${filter}`);
      rgba[dstBase + x] = val & 0xff;
    }
  }

  return { width, height, rgba };
}
