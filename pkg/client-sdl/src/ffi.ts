import { dlopen, FFIType, type Pointer, ptr } from "bun:ffi";

export const SDL_INIT_VIDEO = 0x00000020;
export const SDL_PIXELFORMAT_ABGR8888 = 0x16762004;
export const SDL_TEXTUREACCESS_STATIC = 0;

export interface Sdl3Symbols {
  readonly SDL_Init: (flags: number) => boolean;
  readonly SDL_Quit: () => void;
  readonly SDL_CreateWindowAndRenderer: (
    title: Pointer,
    width: number,
    height: number,
    windowFlags: bigint,
    outWindow: Pointer,
    outRenderer: Pointer,
  ) => boolean;
  readonly SDL_CreateTexture: (
    renderer: Pointer,
    format: number,
    access: number,
    w: number,
    h: number,
  ) => Pointer | null;
  readonly SDL_UpdateTexture: (
    texture: Pointer,
    rect: Pointer | null,
    pixels: Pointer,
    pitch: number,
  ) => boolean;
  readonly SDL_SetRenderDrawColor: (
    renderer: Pointer,
    r: number,
    g: number,
    b: number,
    a: number,
  ) => boolean;
  readonly SDL_RenderClear: (renderer: Pointer) => boolean;
  readonly SDL_RenderGeometryRaw: (
    renderer: Pointer,
    texture: Pointer | null,
    xy: Pointer,
    xyStride: number,
    color: Pointer,
    colorStride: number,
    uv: Pointer,
    uvStride: number,
    numVertices: number,
    indices: Pointer,
    numIndices: number,
    sizeIndices: number,
  ) => boolean;
  readonly SDL_RenderPresent: (renderer: Pointer) => boolean;
  readonly SDL_PollEvent: (event: Pointer) => boolean;
  readonly SDL_DestroyTexture: (texture: Pointer) => void;
  readonly SDL_DestroyRenderer: (renderer: Pointer) => void;
  readonly SDL_DestroyWindow: (window: Pointer) => void;
}

export const SDL3_REQUIRED_SYMBOLS: readonly string[] = Object.freeze([
  "SDL_Init",
  "SDL_Quit",
  "SDL_CreateWindowAndRenderer",
  "SDL_CreateTexture",
  "SDL_UpdateTexture",
  "SDL_SetRenderDrawColor",
  "SDL_RenderClear",
  "SDL_RenderGeometryRaw",
  "SDL_RenderPresent",
  "SDL_PollEvent",
  "SDL_DestroyTexture",
  "SDL_DestroyRenderer",
  "SDL_DestroyWindow",
]);

let cachedLibrary: Sdl3Symbols | null | undefined;

export function tryLoadSdl3(): Sdl3Symbols | null {
  if (cachedLibrary !== undefined) return cachedLibrary;
  try {
    const lib = dlopen("libSDL3.so.0", {
      SDL_Init: { args: [FFIType.u32], returns: FFIType.bool },
      SDL_Quit: { args: [], returns: FFIType.void },
      SDL_CreateWindowAndRenderer: {
        args: [FFIType.ptr, FFIType.i32, FFIType.i32, FFIType.u64, FFIType.ptr, FFIType.ptr],
        returns: FFIType.bool,
      },
      SDL_CreateTexture: {
        args: [FFIType.ptr, FFIType.u32, FFIType.i32, FFIType.i32, FFIType.i32],
        returns: FFIType.ptr,
      },
      SDL_UpdateTexture: {
        args: [FFIType.ptr, FFIType.ptr, FFIType.ptr, FFIType.i32],
        returns: FFIType.bool,
      },
      SDL_SetRenderDrawColor: {
        args: [FFIType.ptr, FFIType.u8, FFIType.u8, FFIType.u8, FFIType.u8],
        returns: FFIType.bool,
      },
      SDL_RenderClear: { args: [FFIType.ptr], returns: FFIType.bool },
      SDL_RenderGeometryRaw: {
        args: [
          FFIType.ptr,
          FFIType.ptr,
          FFIType.ptr,
          FFIType.i32,
          FFIType.ptr,
          FFIType.i32,
          FFIType.ptr,
          FFIType.i32,
          FFIType.i32,
          FFIType.ptr,
          FFIType.i32,
          FFIType.i32,
        ],
        returns: FFIType.bool,
      },
      SDL_RenderPresent: { args: [FFIType.ptr], returns: FFIType.bool },
      SDL_PollEvent: { args: [FFIType.ptr], returns: FFIType.bool },
      SDL_DestroyTexture: { args: [FFIType.ptr], returns: FFIType.void },
      SDL_DestroyRenderer: { args: [FFIType.ptr], returns: FFIType.void },
      SDL_DestroyWindow: { args: [FFIType.ptr], returns: FFIType.void },
    });
    cachedLibrary = lib.symbols as unknown as Sdl3Symbols;
    return cachedLibrary;
  } catch {
    cachedLibrary = null;
    return null;
  }
}

export function isSdl3Available(): boolean {
  return tryLoadSdl3() !== null;
}

export function toCStringPointer(text: string): {
  readonly bytes: Uint8Array;
  readonly ptr: Pointer;
} {
  const bytes = new TextEncoder().encode(`${text}\0`);
  return { bytes, ptr: ptr(bytes) };
}

export function toTypedArrayPointer(
  arr: Uint8Array | Float32Array | Uint32Array | BigUint64Array,
): Pointer {
  return ptr(arr);
}

export function readPointerSlot(slot: BigUint64Array): Pointer {
  return Number(slot[0] ?? 0n) as unknown as Pointer;
}
