const MASK_64 = (1n << 64n) - 1n;

export interface CivPrngState {
  readonly words: BigUint64Array;
}

function rotl64(x: bigint, k: bigint): bigint {
  return ((x << k) | (x >> (64n - k))) & MASK_64;
}

function splitMix64(state: { value: bigint }): bigint {
  state.value = (state.value + 0x9e3779b97f4a7c15n) & MASK_64;
  let z = state.value;
  z = ((z ^ (z >> 30n)) * 0xbf58476d1ce4e5b9n) & MASK_64;
  z = ((z ^ (z >> 27n)) * 0x94d049bb133111ebn) & MASK_64;
  return (z ^ (z >> 31n)) & MASK_64;
}

export function createCivPrng(seed: number | bigint): CivPrngState {
  const words = new BigUint64Array(new SharedArrayBuffer(16));
  const sm = { value: BigInt.asUintN(64, typeof seed === "bigint" ? seed : BigInt(seed)) };
  let s0 = splitMix64(sm);
  const s1 = splitMix64(sm);
  if (s0 === 0n && s1 === 0n) {
    s0 = 0x9e3779b97f4a7c15n;
  }
  words[0] = s0;
  words[1] = s1;
  return { words };
}

export function cloneCivPrngFromWords(src: BigUint64Array): CivPrngState {
  const words = new BigUint64Array(new SharedArrayBuffer(16));
  words[0] = src[0] ?? 0n;
  words[1] = src[1] ?? 0n;
  return { words };
}

/**
 * Deterministic Xoroshiro128** generator stored strictly inside CivWorldState.
 */
export function civNextU64(prng: CivPrngState): bigint {
  const s0 = prng.words[0] ?? 0n;
  let s1 = prng.words[1] ?? 0n;
  const result = (rotl64((s0 * 5n) & MASK_64, 7n) * 9n) & MASK_64;

  s1 ^= s0;
  prng.words[0] = (rotl64(s0, 24n) ^ s1 ^ ((s1 << 16n) & MASK_64)) & MASK_64;
  prng.words[1] = rotl64(s1, 37n);

  return result;
}

export function civNextU32(prng: CivPrngState): number {
  return Number(civNextU64(prng) >> 32n) >>> 0;
}

export function civNextInt(prng: CivPrngState, maxExclusive: number): number {
  if (!Number.isInteger(maxExclusive) || maxExclusive <= 0) {
    throw new RangeError(`maxExclusive must be a positive integer, got ${maxExclusive}`);
  }
  return civNextU32(prng) % maxExclusive;
}
