import { getU32 } from "./soa/access";

export interface PrngState {
  /** SharedArrayBuffer-backed Uint32Array(4) representing [s0_lo, s0_hi, s1_lo, s1_hi]. */
  readonly words: Uint32Array;
}

const MASK_64 = 0xffffffffffffffffn;
const MASK_32 = 0xffffffffn;

function splitMix64(x: bigint): [bigint, bigint] {
  let z = (x + 0x9e3779b97f4a7c15n) & MASK_64;
  z = ((z ^ (z >> 30n)) * 0xbf58476d1ce4e5b9n) & MASK_64;
  z = ((z ^ (z >> 27n)) * 0x94d049bb133111ebn) & MASK_64;
  z = (z ^ (z >> 31n)) & MASK_64;
  return [z, (x + 0x9e3779b97f4a7c15n) & MASK_64];
}

function rotl64(x: bigint, k: bigint): bigint {
  return ((x << k) | (x >> (64n - k))) & MASK_64;
}

function readU64(words: Uint32Array, offset: number): bigint {
  const lo = BigInt(getU32(words, offset));
  const hi = BigInt(getU32(words, offset + 1));
  return (hi << 32n) | lo;
}

function writeU64(words: Uint32Array, offset: number, value: bigint): void {
  words[offset] = Number(value & MASK_32);
  words[offset + 1] = Number((value >> 32n) & MASK_32);
}

export function createPrng(seed: number | bigint): PrngState {
  const sab = new SharedArrayBuffer(16);
  const words = new Uint32Array(sab);
  let state = typeof seed === "bigint" ? seed & MASK_64 : BigInt(seed >>> 0);
  let s0 = 0n;
  let s1 = 0n;
  [s0, state] = splitMix64(state);
  [s1] = splitMix64(state);
  if (s0 === 0n && s1 === 0n) {
    s0 = 0x9e3779b97f4a7c15n;
  }
  writeU64(words, 0, s0);
  writeU64(words, 2, s1);
  return { words };
}

export function clonePrngFromWords(srcWords: Uint32Array): PrngState {
  const sab = new SharedArrayBuffer(16);
  const words = new Uint32Array(sab);
  words.set(srcWords.subarray(0, 4));
  return { words };
}

/** Exact Xoroshiro128** next 64-bit value. */
export function nextU64(prng: PrngState): bigint {
  const s0 = readU64(prng.words, 0);
  let s1 = readU64(prng.words, 2);
  const result = (rotl64((s0 * 5n) & MASK_64, 7n) * 9n) & MASK_64;

  s1 ^= s0;
  const nextS0 = (rotl64(s0, 24n) ^ s1 ^ ((s1 << 16n) & MASK_64)) & MASK_64;
  const nextS1 = rotl64(s1, 37n);

  writeU64(prng.words, 0, nextS0);
  writeU64(prng.words, 2, nextS1);
  return result;
}

export function nextU32(prng: PrngState): number {
  return Number((nextU64(prng) >> 32n) & MASK_32) >>> 0;
}

/** Unbiased integer in [0, bound). */
export function nextInt(prng: PrngState, bound: number): number {
  if (!Number.isInteger(bound) || bound <= 0) {
    throw new RangeError(`PRNG bound must be a positive integer, got ${bound}`);
  }
  if (bound === 1) return 0;
  const limit = Math.floor(0x100000000 / bound) * bound;
  while (true) {
    const r = nextU32(prng);
    if (r < limit) {
      return r % bound;
    }
  }
}
