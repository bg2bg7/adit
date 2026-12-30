import { dlopen, FFIType, type Pointer, ptr } from "bun:ffi";
import { existsSync } from "node:fs";
import path from "node:path";

export const SDL_INIT_VIDEO = 0x00000020;
export const SDL_WINDOW_RESIZABLE = 0x0000000000000020n;
export const SDL_PIXELFORMAT_ABGR8888 = 0x16762004;
export const SDL_TEXTUREACCESS_STATIC = 0;
export const SDL_BLENDMODE_BLEND = 0x00000001;
export const SDL_SCALEMODE_NEAREST = 0;
export const SDL_LOGICAL_PRESENTATION_LETTERBOX = 2;

export const SDL_EVENT_QUIT = 0x100;
export const SDL_EVENT_WINDOW_CLOSE_REQUESTED = 0x203;
export const SDL_EVENT_KEY_DOWN = 0x300;
export const SDL_EVENT_MOUSE_BUTTON_DOWN = 0x401;
export const SDL_EVENT_MOUSE_BUTTON_UP = 0x402;
export const SDL_EVENT_MOUSE_WHEEL = 0x403;

export const SDL_BUTTON_LEFT = 1;
export const SDL_BUTTON_RIGHT = 3;

export const SDL_MOUSEWHEEL_FLIPPED = 1;

export const SDL_KMOD_SHIFT = 0x0003;
export const SDL_KMOD_CTRL = 0x00c0;
export const SDL_KMOD_ALT = 0x0300;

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
  readonly SDL_SetWindowFullscreen: (window: Pointer, fullscreen: boolean) => boolean;
  readonly SDL_SetRenderLogicalPresentation: (
    renderer: Pointer,
    w: number,
    h: number,
    mode: number,
  ) => boolean;
  readonly SDL_ConvertEventToRenderCoordinates: (renderer: Pointer, event: Pointer) => boolean;
  readonly SDL_CreateTexture: (
    renderer: Pointer,
    format: number,
    access: number,
    w: number,
    h: number,
  ) => Pointer | null;
  readonly SDL_SetTextureBlendMode: (texture: Pointer, blendMode: number) => boolean;
  readonly SDL_SetTextureScaleMode: (texture: Pointer, scaleMode: number) => boolean;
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
  "SDL_SetWindowFullscreen",
  "SDL_SetRenderLogicalPresentation",
  "SDL_ConvertEventToRenderCoordinates",
  "SDL_CreateTexture",
  "SDL_SetTextureBlendMode",
  "SDL_SetTextureScaleMode",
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

const SDL3_FFI_SPEC = {
  SDL_Init: { args: [FFIType.u32], returns: FFIType.bool },
  SDL_Quit: { args: [], returns: FFIType.void },
  SDL_CreateWindowAndRenderer: {
    args: [FFIType.ptr, FFIType.i32, FFIType.i32, FFIType.u64, FFIType.ptr, FFIType.ptr],
    returns: FFIType.bool,
  },
  SDL_SetWindowFullscreen: {
    args: [FFIType.ptr, FFIType.bool],
    returns: FFIType.bool,
  },
  SDL_SetRenderLogicalPresentation: {
    args: [FFIType.ptr, FFIType.i32, FFIType.i32, FFIType.i32],
    returns: FFIType.bool,
  },
  SDL_ConvertEventToRenderCoordinates: {
    args: [FFIType.ptr, FFIType.ptr],
    returns: FFIType.bool,
  },
  SDL_CreateTexture: {
    args: [FFIType.ptr, FFIType.u32, FFIType.i32, FFIType.i32, FFIType.i32],
    returns: FFIType.ptr,
  },
  SDL_SetTextureBlendMode: {
    args: [FFIType.ptr, FFIType.u32],
    returns: FFIType.bool,
  },
  SDL_SetTextureScaleMode: {
    args: [FFIType.ptr, FFIType.i32],
    returns: FFIType.bool,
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
} as const;

export function getSdl3LibraryCandidates(
  platform: NodeJS.Platform = process.platform,
  execDir: string = path.dirname(process.execPath),
  cwd: string = process.cwd(),
): readonly string[] {
  const envOverride = process.env["ADIT_SDL3_PATH"];
  const candidates: string[] = [];
  if (envOverride !== undefined && envOverride.length > 0) {
    candidates.push(envOverride);
  }
  const names =
    platform === "win32"
      ? ["SDL3.dll"]
      : platform === "darwin"
        ? ["libSDL3.0.dylib", "libSDL3.dylib"]
        : ["libSDL3.so.0", "libSDL3.so"];

  for (const name of names) {
    const nearExec = path.join(execDir, name);
    if (existsSync(nearExec)) candidates.push(nearExec);
    const nearCwd = path.join(cwd, name);
    if (nearCwd !== nearExec && existsSync(nearCwd)) candidates.push(nearCwd);
  }
  for (const name of names) {
    candidates.push(name);
  }
  return candidates;
}

let cachedLibrary: Sdl3Symbols | null | undefined;

export function tryLoadSdl3(): Sdl3Symbols | null {
  if (cachedLibrary !== undefined) return cachedLibrary;
  for (const candidate of getSdl3LibraryCandidates()) {
    try {
      const lib = dlopen(candidate, SDL3_FFI_SPEC);
      cachedLibrary = lib.symbols as unknown as Sdl3Symbols;
      return cachedLibrary;
    } catch {
      // Try next library candidate.
    }
  }
  cachedLibrary = null;
  return null;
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

export const SDL_INIT_AUDIO = 0x00000010;
export const SDL_AUDIO_DEVICE_DEFAULT_PLAYBACK = 0xffffffff;

export interface Sdl3AudioSymbols {
  readonly SDL_Init: (flags: number) => boolean;
  readonly SDL_OpenAudioDeviceStream: (
    devid: number,
    spec: Pointer | null,
    callback: Pointer | null,
    userdata: Pointer | null,
  ) => Pointer | null;
  readonly SDL_PutAudioStreamData: (stream: Pointer, buf: Pointer, len: number) => boolean;
  readonly SDL_ResumeAudioStreamDevice: (stream: Pointer) => boolean;
  readonly SDL_LoadWAV: (
    path: Pointer,
    spec: Pointer,
    audioBuf: Pointer,
    audioLen: Pointer,
  ) => boolean;
  readonly SDL_DestroyAudioStream: (stream: Pointer) => void;
  readonly SDL_free: (mem: Pointer) => void;
}

export const SDL3_AUDIO_SYMBOLS: readonly string[] = Object.freeze([
  "SDL_OpenAudioDeviceStream",
  "SDL_PutAudioStreamData",
  "SDL_ResumeAudioStreamDevice",
  "SDL_LoadWAV",
  "SDL_DestroyAudioStream",
  "SDL_free",
]);

const SDL3_AUDIO_FFI_SPEC = {
  SDL_Init: { args: [FFIType.u32], returns: FFIType.bool },
  SDL_OpenAudioDeviceStream: {
    args: [FFIType.u32, FFIType.ptr, FFIType.ptr, FFIType.ptr],
    returns: FFIType.ptr,
  },
  SDL_PutAudioStreamData: {
    args: [FFIType.ptr, FFIType.ptr, FFIType.i32],
    returns: FFIType.bool,
  },
  SDL_ResumeAudioStreamDevice: {
    args: [FFIType.ptr],
    returns: FFIType.bool,
  },
  SDL_LoadWAV: {
    args: [FFIType.ptr, FFIType.ptr, FFIType.ptr, FFIType.ptr],
    returns: FFIType.bool,
  },
  SDL_DestroyAudioStream: {
    args: [FFIType.ptr],
    returns: FFIType.void,
  },
  SDL_free: {
    args: [FFIType.ptr],
    returns: FFIType.void,
  },
} as const;

let cachedAudioLibrary: Sdl3AudioSymbols | null | undefined;

export function tryLoadSdl3Audio(): Sdl3AudioSymbols | null {
  if (cachedAudioLibrary !== undefined) return cachedAudioLibrary;
  for (const candidate of getSdl3LibraryCandidates()) {
    try {
      const lib = dlopen(candidate, SDL3_AUDIO_FFI_SPEC);
      cachedAudioLibrary = lib.symbols as unknown as Sdl3AudioSymbols;
      return cachedAudioLibrary;
    } catch {
      // Try next library candidate.
    }
  }
  cachedAudioLibrary = null;
  return null;
}

export interface Sdl3AudioPlayer {
  readonly available: boolean;
  playWav(filePath: string): boolean;
  destroy(): void;
}

export function createSdl3AudioPlayer(overrideSymbols?: Sdl3AudioSymbols | null): Sdl3AudioPlayer {
  const symbols = overrideSymbols !== undefined ? overrideSymbols : tryLoadSdl3Audio();
  let initialized = false;
  let stream: Pointer | null = null;
  let activeFormat = 0;
  let activeChannels = 0;
  let activeFreq = 0;

  return {
    get available(): boolean {
      return symbols !== null;
    },
    playWav(filePath: string): boolean {
      if (symbols === null || filePath.length === 0) return false;
      if (overrideSymbols === undefined && !existsSync(filePath)) return false;
      if (!initialized) {
        if (!symbols.SDL_Init(SDL_INIT_AUDIO)) {
          return false;
        }
        initialized = true;
      }

      const pathCstr = toCStringPointer(filePath);
      const spec = new Uint32Array(3); // SDL_AudioSpec: { format, channels, freq }
      const bufSlot = new BigUint64Array(1);
      const lenSlot = new Uint32Array(1);

      const loaded = symbols.SDL_LoadWAV(
        pathCstr.ptr,
        toTypedArrayPointer(spec),
        toTypedArrayPointer(bufSlot),
        toTypedArrayPointer(lenSlot),
      );
      if (!loaded) return false;

      const wavPtr = readPointerSlot(bufSlot);
      const wavLen = lenSlot[0] ?? 0;
      try {
        if (wavLen <= 0) return false;
        const fmt = spec[0] ?? 0;
        const ch = spec[1] ?? 0;
        const freq = spec[2] ?? 0;
        if (
          stream === null ||
          fmt !== activeFormat ||
          ch !== activeChannels ||
          freq !== activeFreq
        ) {
          if (stream !== null) {
            symbols.SDL_DestroyAudioStream(stream);
            stream = null;
          }
          const opened = symbols.SDL_OpenAudioDeviceStream(
            SDL_AUDIO_DEVICE_DEFAULT_PLAYBACK,
            toTypedArrayPointer(spec),
            null,
            null,
          );
          if (opened === null) return false;
          stream = opened;
          activeFormat = fmt;
          activeChannels = ch;
          activeFreq = freq;
        }
        if (!symbols.SDL_PutAudioStreamData(stream, wavPtr, wavLen)) return false;
        return symbols.SDL_ResumeAudioStreamDevice(stream);
      } finally {
        symbols.SDL_free(wavPtr);
      }
    },
    destroy(): void {
      if (symbols !== null && stream !== null) {
        symbols.SDL_DestroyAudioStream(stream);
        stream = null;
      }
      activeFormat = 0;
      activeChannels = 0;
      activeFreq = 0;
    },
  };
}
