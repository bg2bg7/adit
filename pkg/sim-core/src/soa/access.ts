export function getU8(arr: Uint8Array, index: number): number {
  const value = arr[index];
  if (value === undefined) {
    throw new RangeError(`Uint8Array index out of bounds: ${index} (length ${arr.length})`);
  }
  return value;
}

export function getU16(arr: Uint16Array, index: number): number {
  const value = arr[index];
  if (value === undefined) {
    throw new RangeError(`Uint16Array index out of bounds: ${index} (length ${arr.length})`);
  }
  return value;
}

export function getU32(arr: Uint32Array, index: number): number {
  const value = arr[index];
  if (value === undefined) {
    throw new RangeError(`Uint32Array index out of bounds: ${index} (length ${arr.length})`);
  }
  return value;
}

export function getI32(arr: Int32Array, index: number): number {
  const value = arr[index];
  if (value === undefined) {
    throw new RangeError(`Int32Array index out of bounds: ${index} (length ${arr.length})`);
  }
  return value;
}
