const FNV64_OFFSET = 0xcbf29ce484222325n;
const FNV64_PRIME = 0x100000001b3n;
const MASK_64 = (1n << 64n) - 1n;

export interface CivHasher64 {
  value: bigint;
}

export function createCivHasher64(): CivHasher64 {
  return { value: FNV64_OFFSET };
}

export function civHashBytes(h: CivHasher64, bytes: Uint8Array): void {
  let v = h.value;
  for (let i = 0; i < bytes.byteLength; i++) {
    const b = bytes[i] ?? 0;
    v = ((v ^ BigInt(b)) * FNV64_PRIME) & MASK_64;
  }
  h.value = v;
}

export function civHashU32(h: CivHasher64, n: number): void {
  const u = n >>> 0;
  let v = h.value;
  v = ((v ^ BigInt(u & 0xff)) * FNV64_PRIME) & MASK_64;
  v = ((v ^ BigInt((u >>> 8) & 0xff)) * FNV64_PRIME) & MASK_64;
  v = ((v ^ BigInt((u >>> 16) & 0xff)) * FNV64_PRIME) & MASK_64;
  v = ((v ^ BigInt((u >>> 24) & 0xff)) * FNV64_PRIME) & MASK_64;
  h.value = v;
}

export function civHashI32(h: CivHasher64, n: number): void {
  civHashU32(h, n | 0);
}

export function civHashString(h: CivHasher64, text: string): void {
  civHashU32(h, text.length);
  for (let i = 0; i < text.length; i++) {
    civHashU32(h, text.charCodeAt(i));
  }
}

export function finalizeCivHasher64Hex(h: CivHasher64): string {
  return h.value.toString(16).padStart(16, "0");
}
