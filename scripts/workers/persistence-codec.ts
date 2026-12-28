const ZSTD_MAGIC_0 = 0x41; // 'A'
const ZSTD_MAGIC_1 = 0x44; // 'D'
const ZSTD_MAGIC_2 = 0x49; // 'I'
const ZSTD_MAGIC_3 = 0x5a; // 'Z'

/**
 * Wraps raw Adit binary save bytes in a Zstd-compressed "ADIZ" container:
 *   [0..3]: "ADIZ"
 *   [4..7]: uncompressed byte length (u32 LE)
 *   [8..]:  Zstd-compressed payload
 */
export function compressSaveZstd(rawBytes: Uint8Array): Uint8Array {
  const compressed = Bun.zstdCompressSync(rawBytes);
  const out = new Uint8Array(8 + compressed.byteLength);
  out[0] = ZSTD_MAGIC_0;
  out[1] = ZSTD_MAGIC_1;
  out[2] = ZSTD_MAGIC_2;
  out[3] = ZSTD_MAGIC_3;
  new DataView(out.buffer).setUint32(4, rawBytes.byteLength >>> 0, true);
  out.set(compressed, 8);
  return out;
}

export function decompressSaveZstd(framedBytes: Uint8Array): Uint8Array {
  if (framedBytes.byteLength < 8) {
    throw new Error("Invalid ADIZ save: file too short");
  }
  if (
    framedBytes[0] !== ZSTD_MAGIC_0 ||
    framedBytes[1] !== ZSTD_MAGIC_1 ||
    framedBytes[2] !== ZSTD_MAGIC_2 ||
    framedBytes[3] !== ZSTD_MAGIC_3
  ) {
    throw new Error("Invalid ADIZ save magic header");
  }
  const expectedLen = new DataView(
    framedBytes.buffer,
    framedBytes.byteOffset,
    framedBytes.byteLength,
  ).getUint32(4, true);
  const raw = Bun.zstdDecompressSync(framedBytes.subarray(8));
  if (raw.byteLength !== expectedLen) {
    throw new Error(`ADIZ uncompressed size mismatch (${raw.byteLength} !== ${expectedLen})`);
  }
  return raw;
}
