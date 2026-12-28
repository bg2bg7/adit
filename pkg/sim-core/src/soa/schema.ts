import { assertNever } from "@adit/raws";

export type ColumnDType = "u8" | "u16" | "u32" | "i32";

export interface ColumnSpec<Name extends string = string, DType extends ColumnDType = ColumnDType> {
  readonly name: Name;
  readonly dtype: DType;
}

export type TypedArrayForDType<DType extends ColumnDType> = DType extends "u8"
  ? Uint8Array
  : DType extends "u16"
    ? Uint16Array
    : DType extends "u32"
      ? Uint32Array
      : Int32Array;

export type ColumnsFromSpecs<Specs extends readonly ColumnSpec[]> = {
  [S in Specs[number] as S["name"]]: TypedArrayForDType<S["dtype"]>;
};

export interface Hasher64 {
  state: bigint;
}

const FNV_OFFSET_BASIS_64 = 0xcbf29ce484222325n;
const FNV_PRIME_64 = 0x100000001b3n;
const MASK_64 = 0xffffffffffffffffn;

export function createHasher64(): Hasher64 {
  return { state: FNV_OFFSET_BASIS_64 };
}

export function hashByte(hasher: Hasher64, byte: number): void {
  hasher.state = ((hasher.state ^ BigInt(byte & 0xff)) * FNV_PRIME_64) & MASK_64;
}

export function hashBytes(hasher: Hasher64, bytes: Uint8Array): void {
  let h = hasher.state;
  for (let i = 0; i < bytes.length; i++) {
    const b = bytes[i];
    if (b !== undefined) {
      h = ((h ^ BigInt(b)) * FNV_PRIME_64) & MASK_64;
    }
  }
  hasher.state = h;
}

export function hashU32(hasher: Hasher64, value: number): void {
  const v = value >>> 0;
  hashByte(hasher, v & 0xff);
  hashByte(hasher, (v >>> 8) & 0xff);
  hashByte(hasher, (v >>> 16) & 0xff);
  hashByte(hasher, (v >>> 24) & 0xff);
}

export function hashI32(hasher: Hasher64, value: number): void {
  hashU32(hasher, value | 0);
}

export function hashString(hasher: Hasher64, text: string): void {
  hashU32(hasher, text.length);
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    hashByte(hasher, code & 0xff);
    hashByte(hasher, (code >>> 8) & 0xff);
  }
}

export function finalizeHasher64Hex(hasher: Hasher64): string {
  return hasher.state.toString(16).padStart(16, "0");
}

function bytesPerElement(dtype: ColumnDType): number {
  switch (dtype) {
    case "u8":
      return 1;
    case "u16":
      return 2;
    case "u32":
      return 4;
    case "i32":
      return 4;
    default:
      return assertNever(dtype);
  }
}

export function allocateColumnArray(
  dtype: ColumnDType,
  length: number,
): Uint8Array | Uint16Array | Uint32Array | Int32Array {
  const byteLength = length * bytesPerElement(dtype);
  const sab = new SharedArrayBuffer(byteLength);
  switch (dtype) {
    case "u8":
      return new Uint8Array(sab);
    case "u16":
      return new Uint16Array(sab);
    case "u32":
      return new Uint32Array(sab);
    case "i32":
      return new Int32Array(sab);
    default:
      return assertNever(dtype);
  }
}

export function allocateColumnsFromSpecs<const Specs extends readonly ColumnSpec[]>(
  specs: Specs,
  length: number,
): ColumnsFromSpecs<Specs> {
  const record: Record<string, Uint8Array | Uint16Array | Uint32Array | Int32Array> = {};
  for (const spec of specs) {
    record[spec.name] = allocateColumnArray(spec.dtype, length);
  }
  return record as ColumnsFromSpecs<Specs>;
}

export function growColumnArray<T extends Uint8Array | Uint16Array | Uint32Array | Int32Array>(
  arr: T,
  dtype: ColumnDType,
  newLength: number,
): T {
  const next = allocateColumnArray(dtype, newLength);
  next.set(arr.subarray(0, Math.min(arr.length, newLength)));
  return next as T;
}

export function growColumnsFromSpecs<const Specs extends readonly ColumnSpec[]>(
  specs: Specs,
  columns: ColumnsFromSpecs<Specs>,
  newLength: number,
): ColumnsFromSpecs<Specs> {
  const record: Record<string, Uint8Array | Uint16Array | Uint32Array | Int32Array> = {};
  const source: Readonly<Record<string, Uint8Array | Uint16Array | Uint32Array | Int32Array>> =
    columns;
  for (const spec of specs) {
    const existing = source[spec.name];
    if (existing === undefined) {
      record[spec.name] = allocateColumnArray(spec.dtype, newLength);
    } else {
      record[spec.name] = growColumnArray(existing, spec.dtype, newLength);
    }
  }
  return record as ColumnsFromSpecs<Specs>;
}

export function hashColumnsFromSpecs<const Specs extends readonly ColumnSpec[]>(
  hasher: Hasher64,
  specs: Specs,
  columns: ColumnsFromSpecs<Specs>,
  activeCount: number,
): void {
  const record: Readonly<Record<string, Uint8Array | Uint16Array | Uint32Array | Int32Array>> =
    columns;
  hashU32(hasher, activeCount);
  for (const spec of specs) {
    const arr = record[spec.name];
    if (arr === undefined) {
      throw new Error(`Missing SoA column "${spec.name}" while hashing`);
    }
    hashString(hasher, spec.name);
    const slice = arr.subarray(0, activeCount);
    const view = new Uint8Array(slice.buffer, slice.byteOffset, slice.byteLength);
    hashBytes(hasher, view);
  }
}

export function dtypeTag(dtype: ColumnDType): number {
  switch (dtype) {
    case "u8":
      return 1;
    case "u16":
      return 2;
    case "u32":
      return 3;
    case "i32":
      return 4;
    default:
      return assertNever(dtype);
  }
}

export function getColumnRawBytes<const Specs extends readonly ColumnSpec[]>(
  columns: ColumnsFromSpecs<Specs>,
  spec: ColumnSpec,
  count: number,
): Uint8Array {
  const record: Readonly<Record<string, Uint8Array | Uint16Array | Uint32Array | Int32Array>> =
    columns;
  const arr = record[spec.name];
  if (arr === undefined) {
    throw new Error(`Missing SoA column "${spec.name}" while serializing`);
  }
  const byteLen = count * bytesPerElement(spec.dtype);
  return new Uint8Array(arr.buffer, arr.byteOffset, byteLen);
}

export function copyBytesIntoColumn<const Specs extends readonly ColumnSpec[]>(
  columns: ColumnsFromSpecs<Specs>,
  spec: ColumnSpec,
  src: Uint8Array,
): void {
  const record: Readonly<Record<string, Uint8Array | Uint16Array | Uint32Array | Int32Array>> =
    columns;
  const arr = record[spec.name];
  if (arr === undefined) {
    throw new Error(`Missing SoA column "${spec.name}" while deserializing`);
  }
  const dst = new Uint8Array(arr.buffer, arr.byteOffset, arr.byteLength);
  if (src.byteLength > dst.byteLength) {
    throw new Error(
      `Column "${spec.name}" overflow during deserialization (${src.byteLength} > ${dst.byteLength})`,
    );
  }
  dst.set(src);
}

export function isValidColumnLength(dtype: ColumnDType, byteLength: number): boolean {
  return byteLength % bytesPerElement(dtype) === 0;
}
