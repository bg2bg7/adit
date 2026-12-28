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

function writeU16Be(buf: Uint8Array, offset: number, val: number): void {
  buf[offset] = (val >>> 8) & 0xff;
  buf[offset + 1] = val & 0xff;
}

function concatChunks(chunks: readonly Uint8Array[]): Uint8Array {
  let totalLen = 0;
  for (const ch of chunks) {
    totalLen += ch.byteLength;
  }
  const out = new Uint8Array(totalLen);
  let offset = 0;
  for (const ch of chunks) {
    out.set(ch, offset);
    offset += ch.byteLength;
  }
  return out;
}

function validatePngDimensions(width: number, height: number): void {
  if (!Number.isInteger(width) || width <= 0 || !Number.isInteger(height) || height <= 0) {
    throw new RangeError(`Invalid PNG dimensions ${width}x${height}`);
  }
}

function makeIhdrChunk(width: number, height: number): Uint8Array {
  const ihdr = new Uint8Array(13);
  writeU32Be(ihdr, 0, width);
  writeU32Be(ihdr, 4, height);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0; // compression
  ihdr[11] = 0; // filter
  ihdr[12] = 0; // interlace
  return makeChunk("IHDR", ihdr);
}

function compressRgbaScanlines(width: number, height: number, rgba: Uint8Array): Uint8Array {
  const expectedBytes = width * height * 4;
  if (rgba.byteLength !== expectedBytes) {
    throw new RangeError(`Expected ${expectedBytes} RGBA bytes, got ${rgba.byteLength}`);
  }
  const rowBytes = width * 4;
  const raw = new Uint8Array((rowBytes + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (rowBytes + 1)] = 0; // filter type None
    raw.set(rgba.subarray(y * rowBytes, (y + 1) * rowBytes), y * (rowBytes + 1) + 1);
  }
  // Fixed deflate level with no timestamps ensures byte-identical deterministic output.
  return new Uint8Array(deflateSync(raw, { level: 6 }));
}

function makeAcTLChunk(numFrames: number, numPlays: number): Uint8Array {
  const data = new Uint8Array(8);
  writeU32Be(data, 0, numFrames);
  writeU32Be(data, 4, numPlays);
  return makeChunk("acTL", data);
}

function makeFcTLChunk(
  sequenceNumber: number,
  width: number,
  height: number,
  delayNum: number,
  delayDen: number,
): Uint8Array {
  const data = new Uint8Array(26);
  writeU32Be(data, 0, sequenceNumber);
  writeU32Be(data, 4, width);
  writeU32Be(data, 8, height);
  writeU32Be(data, 12, 0); // x_offset
  writeU32Be(data, 16, 0); // y_offset
  writeU16Be(data, 20, delayNum);
  writeU16Be(data, 22, delayDen);
  data[24] = 0; // APNG_DISPOSE_OP_NONE
  data[25] = 0; // APNG_BLEND_OP_SOURCE
  return makeChunk("fcTL", data);
}

function makeFdATChunk(sequenceNumber: number, compressed: Uint8Array): Uint8Array {
  const data = new Uint8Array(4 + compressed.byteLength);
  writeU32Be(data, 0, sequenceNumber);
  data.set(compressed, 4);
  return makeChunk("fdAT", data);
}

export interface ApngFrameOptions {
  readonly delayNum?: number;
  readonly delayDen?: number;
  readonly numPlays?: number;
}

export interface ApngDecodedInfo {
  readonly width: number;
  readonly height: number;
  readonly frameCount: number;
  readonly numPlays: number;
  readonly hasAcTL: boolean;
  readonly fcTLCount: number;
  readonly fdATCount: number;
  readonly firstFrame: RgbaImage;
}

export interface ApngStreamEncoder {
  appendFrame(rgba: Uint8Array): void;
  readonly frameCount: number;
  finish(): Uint8Array;
}

function normalizeApngTiming(options?: ApngFrameOptions): {
  delayNum: number;
  delayDen: number;
  numPlays: number;
} {
  const delayNum = options?.delayNum ?? 1;
  const delayDen = options?.delayDen ?? 4;
  const numPlays = options?.numPlays ?? 0;
  if (!Number.isInteger(delayNum) || delayNum < 0 || delayNum > 0xffff) {
    throw new RangeError(`Invalid APNG delayNum: ${delayNum}`);
  }
  if (!Number.isInteger(delayDen) || delayDen < 1 || delayDen > 0xffff) {
    throw new RangeError(`Invalid APNG delayDen: ${delayDen}`);
  }
  if (!Number.isInteger(numPlays) || numPlays < 0 || numPlays > 0xffffffff) {
    throw new RangeError(`Invalid APNG numPlays: ${numPlays}`);
  }
  return { delayNum, delayDen, numPlays };
}

/**
 * Incremental APNG encoder that compresses and discards each raw RGBA frame immediately;
 * compressed chunk buffers are held in memory until `finish()` writes `acTL` ahead of `IDAT`.
 */
export function createApngStream(
  width: number,
  height: number,
  options?: ApngFrameOptions,
): ApngStreamEncoder {
  validatePngDimensions(width, height);
  const { delayNum, delayDen, numPlays } = normalizeApngTiming(options);

  const frameChunks: Uint8Array[] = [];
  let frameCount = 0;
  let nextSeq = 0;
  let finished = false;

  return {
    get frameCount(): number {
      return frameCount;
    },
    appendFrame(rgba: Uint8Array): void {
      if (finished) {
        throw new Error("Cannot append frame after APNG stream finish()");
      }
      const compressed = compressRgbaScanlines(width, height, rgba);
      const fcTLSeq = nextSeq++;
      frameChunks.push(makeFcTLChunk(fcTLSeq, width, height, delayNum, delayDen));
      if (frameCount === 0) {
        frameChunks.push(makeChunk("IDAT", compressed));
      } else {
        const fdATSeq = nextSeq++;
        frameChunks.push(makeFdATChunk(fdATSeq, compressed));
      }
      frameCount += 1;
    },
    finish(): Uint8Array {
      if (finished) {
        throw new Error("APNG stream already finished");
      }
      if (frameCount === 0) {
        throw new Error("Cannot encode APNG with 0 frames");
      }
      finished = true;
      return concatChunks([
        PNG_SIGNATURE,
        makeIhdrChunk(width, height),
        makeAcTLChunk(frameCount, numPlays),
        ...frameChunks,
        makeChunk("IEND", new Uint8Array(0)),
      ]);
    },
  };
}

/**
 * Pure-TS deterministic 8-bit RGBA APNG encoder.
 * Places frame 0 in IDAT for backwards compatibility with standard PNG decoders.
 */
export function encodeApngRgba(
  frames: readonly RgbaImage[],
  options?: ApngFrameOptions,
): Uint8Array {
  const first = frames[0];
  if (first === undefined) {
    throw new Error("Cannot encode APNG with 0 frames");
  }
  const stream = createApngStream(first.width, first.height, options);
  for (let i = 0; i < frames.length; i++) {
    const frame = frames[i];
    if (frame === undefined) continue;
    if (frame.width !== first.width || frame.height !== first.height) {
      throw new RangeError(
        `APNG frame ${i} dimensions ${frame.width}x${frame.height} do not match ${first.width}x${first.height}`,
      );
    }
    stream.appendFrame(frame.rgba);
  }
  return stream.finish();
}

/**
 * Pure-TS 8-bit RGBA PNG encoder (color type 6, filter type 0).
 */
export function encodePngRgba(width: number, height: number, rgba: Uint8Array): Uint8Array {
  validatePngDimensions(width, height);
  const compressed = compressRgbaScanlines(width, height, rgba);
  return concatChunks([
    PNG_SIGNATURE,
    makeIhdrChunk(width, height),
    makeChunk("IDAT", compressed),
    makeChunk("IEND", new Uint8Array(0)),
  ]);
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

/**
 * Parses and validates PNG/APNG framing metadata (signature, chunk CRCs, `acTL`,
 * monotonic `fcTL`/`fdAT` sequence numbers, frame bounds, and zlib payloads) and
 * decodes frame 0 via `decodePngRgba`.
 */
export function decodeApngInfo(bytes: Uint8Array): ApngDecodedInfo {
  if (bytes.byteLength < 8) {
    throw new Error("Invalid APNG: file too short");
  }
  for (let i = 0; i < 8; i++) {
    if (bytes[i] !== PNG_SIGNATURE[i]) {
      throw new Error("Invalid PNG signature");
    }
  }

  let offset = 8;
  let chunkIndex = 0;
  let width = 0;
  let height = 0;
  let sawIhdr = false;
  let sawIend = false;
  let hasAcTL = false;
  let acTLFrames = 0;
  let numPlays = 0;
  let fcTLCount = 0;
  let fdATCount = 0;
  let expectedSeq = 0;
  let sawIdat = false;
  let pendingFcTL: { readonly fw: number; readonly fh: number } | null = null;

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

    if (chunkIndex === 0 && type !== "IHDR") {
      throw new Error(`Invalid PNG: first chunk must be IHDR, got "${type}"`);
    }

    if (type === "IHDR") {
      if (sawIhdr) {
        throw new Error("Duplicate PNG IHDR chunk");
      }
      if (length !== 13) {
        throw new Error(`Invalid IHDR length ${length}`);
      }
      width = readU32Be(chunkData, 0);
      height = readU32Be(chunkData, 4);
      const bitDepth = chunkData[8] ?? 0;
      const colorType = chunkData[9] ?? 0;
      if (bitDepth !== 8 || colorType !== 6) {
        throw new Error(`Unsupported PNG format (bitDepth=${bitDepth}, colorType=${colorType})`);
      }
      sawIhdr = true;
    } else if (type === "acTL") {
      if (hasAcTL) {
        throw new Error("Duplicate APNG acTL chunk");
      }
      if (sawIdat) {
        throw new Error("Invalid APNG: acTL must appear before IDAT");
      }
      if (length !== 8) {
        throw new Error(`Invalid APNG acTL length ${length}`);
      }
      hasAcTL = true;
      acTLFrames = readU32Be(chunkData, 0);
      numPlays = readU32Be(chunkData, 4);
      if (acTLFrames === 0) {
        throw new Error("Invalid APNG acTL: num_frames must be >= 1");
      }
    } else if (type === "fcTL") {
      if (!hasAcTL) {
        throw new Error("Invalid APNG: fcTL chunk present without acTL");
      }
      if (pendingFcTL !== null) {
        throw new Error("Invalid APNG: consecutive fcTL chunks without IDAT/fdAT");
      }
      if (length !== 26) {
        throw new Error(`Invalid APNG fcTL length ${length}`);
      }
      const seq = readU32Be(chunkData, 0);
      if (seq !== expectedSeq) {
        throw new Error(`APNG sequence mismatch in fcTL: expected ${expectedSeq}, got ${seq}`);
      }
      expectedSeq += 1;
      const fw = readU32Be(chunkData, 4);
      const fh = readU32Be(chunkData, 8);
      const xOffset = readU32Be(chunkData, 12);
      const yOffset = readU32Be(chunkData, 16);
      if (fw === 0 || fh === 0 || xOffset + fw > width || yOffset + fh > height) {
        throw new Error(
          `APNG fcTL frame bounds (${fw}x${fh} at ${xOffset},${yOffset}) exceed IHDR`,
        );
      }
      pendingFcTL = { fw, fh };
      fcTLCount += 1;
    } else if (type === "IDAT") {
      if (!sawIdat) {
        pendingFcTL = null;
        sawIdat = true;
      }
    } else if (type === "fdAT") {
      if (!hasAcTL) {
        throw new Error("Invalid APNG: fdAT chunk present without acTL");
      }
      if (!sawIdat) {
        throw new Error("Invalid APNG: fdAT chunk must appear after IDAT");
      }
      if (pendingFcTL === null) {
        throw new Error("Invalid APNG: fdAT chunk must be preceded by fcTL");
      }
      if (length < 4) {
        throw new Error(`Invalid APNG fdAT length ${length}`);
      }
      const seq = readU32Be(chunkData, 0);
      if (seq !== expectedSeq) {
        throw new Error(`APNG sequence mismatch in fdAT: expected ${expectedSeq}, got ${seq}`);
      }
      expectedSeq += 1;
      // Validate zlib stream integrity, exact scanline length, and PNG row filter bytes.
      const inflated = inflateSync(chunkData.subarray(4));
      const stride = pendingFcTL.fw * 4 + 1;
      const expectedBytes = stride * pendingFcTL.fh;
      if (inflated.byteLength !== expectedBytes) {
        throw new Error(
          `Invalid APNG fdAT payload size: expected ${expectedBytes}, got ${inflated.byteLength}`,
        );
      }
      for (let row = 0; row < pendingFcTL.fh; row++) {
        const filter = inflated[row * stride];
        if (filter === undefined || filter > 4) {
          throw new Error(`Invalid APNG fdAT row ${row} filter byte: ${String(filter)}`);
        }
      }
      pendingFcTL = null;
      fdATCount += 1;
    } else if (type === "IEND") {
      if (length !== 0) {
        throw new Error(`Invalid PNG IEND length ${length}`);
      }
      if (dataEnd + 4 !== bytes.byteLength) {
        throw new Error("Invalid PNG: trailing data after IEND");
      }
      sawIend = true;
      break;
    }
    chunkIndex += 1;
    offset = dataEnd + 4;
  }

  if (!sawIhdr || width === 0 || height === 0) {
    throw new Error("Invalid PNG: missing IHDR");
  }
  if (!sawIdat) {
    throw new Error("Invalid PNG: missing IDAT");
  }
  if (!sawIend) {
    throw new Error("Invalid PNG: missing IEND");
  }
  if (pendingFcTL !== null) {
    throw new Error("Invalid APNG: trailing fcTL without IDAT/fdAT");
  }
  if (hasAcTL) {
    if (fcTLCount !== acTLFrames) {
      throw new Error(
        `APNG fcTL count (${fcTLCount}) does not match acTL num_frames (${acTLFrames})`,
      );
    }
    if (fdATCount !== Math.max(0, acTLFrames - 1)) {
      throw new Error(
        `APNG fdAT count (${fdATCount}) does not match expected ${Math.max(0, acTLFrames - 1)}`,
      );
    }
  }

  const firstFrame = decodePngRgba(bytes);
  return {
    width,
    height,
    frameCount: hasAcTL ? acTLFrames : 1,
    numPlays,
    hasAcTL,
    fcTLCount,
    fdATCount,
    firstFrame,
  };
}
