import {
  readPointerSlot,
  SDL_BLENDMODE_BLEND,
  SDL_BUTTON_LEFT,
  SDL_BUTTON_RIGHT,
  SDL_EVENT_KEY_DOWN,
  SDL_EVENT_MOUSE_BUTTON_DOWN,
  SDL_EVENT_MOUSE_BUTTON_UP,
  SDL_EVENT_MOUSE_WHEEL,
  SDL_EVENT_QUIT,
  SDL_EVENT_WINDOW_CLOSE_REQUESTED,
  SDL_INIT_VIDEO,
  SDL_KMOD_ALT,
  SDL_KMOD_CTRL,
  SDL_KMOD_SHIFT,
  SDL_LOGICAL_PRESENTATION_LETTERBOX,
  SDL_MOUSEWHEEL_FLIPPED,
  SDL_PIXELFORMAT_ABGR8888,
  SDL_SCALEMODE_NEAREST,
  SDL_TEXTUREACCESS_STATIC,
  SDL_WINDOW_RESIZABLE,
  type Sdl3Symbols,
  toCStringPointer,
  toTypedArrayPointer,
  tryLoadSdl3,
} from "./ffi";
import type { FrameGeometry, LayerQuadCounts } from "./frame-builder";
import type { TilesetPack } from "./tileset";
import type { KeyInputEvent, MouseInputEvent } from "./ui";

export type BackendInputEvent =
  | { readonly kind: "KEY"; readonly event: KeyInputEvent }
  | { readonly kind: "MOUSE"; readonly event: MouseInputEvent }
  | { readonly kind: "QUIT" };

export interface RenderBackend {
  readonly name: string;
  init(title: string, widthPx: number, heightPx: number): boolean;
  uploadAtlas(pack: TilesetPack): void;
  presentFrame(geometry: FrameGeometry): void;
  pollEvents(): readonly BackendInputEvent[];
  toggleFullscreen(): boolean;
  isFullscreen(): boolean;
  destroy(): void;
}

export interface HeadlessBackendState {
  readonly name: "headless";
  initialized: boolean;
  destroyed: boolean;
  fullscreen: boolean;
  frameCount: number;
  lastTextureGeneration: number;
  lastLayerCounts: LayerQuadCounts | null;
  lastGeometry: FrameGeometry | null;
  readonly queuedInputs: BackendInputEvent[];
}

export interface Sdl3MouseDragState {
  leftDown: boolean;
  downX: number;
  downY: number;
}

const INV_255 = 1 / 255;
const DRAG_THRESHOLD_PX = 9;

// SDL3 scancode-based keycodes: SDLK_SCANCODE_MASK = 1 << 30.
const SDLK_RETURN = 0x0d;
const SDLK_ESCAPE = 0x1b;
const SDLK_BACKSPACE = 0x08;
const SDLK_TAB = 0x09;
const SDLK_SPACE = 0x20;
const SDLK_DELETE = 0x7f;
const SDLK_F5 = 0x4000003e;
const SDLK_F11 = 0x40000044;
const SDLK_RIGHT = 0x4000004f;
const SDLK_LEFT = 0x40000050;
const SDLK_DOWN = 0x40000051;
const SDLK_UP = 0x40000052;
const SDLK_KP_ENTER = 0x40000058;

const SHIFTED_SYMBOL_MAP: Readonly<Record<string, string>> = {
  ",": "<",
  ".": ">",
  "/": "?",
  "=": "+",
  "-": "_",
  ";": ":",
  "'": '"',
  "[": "{",
  "]": "}",
  "\\": "|",
  "`": "~",
  "1": "!",
  "2": "@",
  "3": "#",
  "4": "$",
  "5": "%",
  "6": "^",
  "7": "&",
  "8": "*",
  "9": "(",
  "0": ")",
};

/**
 * Converts packed RGBA8 vertex colors (`Uint8Array`, 4 bytes/vertex) into SDL3
 * `SDL_FColor` floats (`Float32Array`, 16 bytes/vertex in `0.0..1.0`).
 */
export function convertRgba8ToFloatColors(
  src: Uint8Array,
  reuse?: Float32Array<ArrayBuffer>,
): Float32Array<ArrayBuffer> {
  const dst =
    reuse !== undefined && reuse.length >= src.length ? reuse : new Float32Array(src.length);
  for (let i = 0; i < src.length; i++) {
    dst[i] = (src[i] ?? 0) * INV_255;
  }
  return dst;
}

/**
 * Maps an SDL3 `SDL_Keycode` + `SDL_Keymod` pair to Adit's `KeyInputEvent`.
 */
export function decodeSdl3Keycode(keycode: number, mod: number): KeyInputEvent | null {
  const shift = (mod & SDL_KMOD_SHIFT) !== 0;
  const ctrl = (mod & SDL_KMOD_CTRL) !== 0;
  const alt = (mod & SDL_KMOD_ALT) !== 0;

  let key: string | null = null;
  switch (keycode) {
    case SDLK_RETURN:
    case SDLK_KP_ENTER:
      key = "Enter";
      break;
    case SDLK_ESCAPE:
      key = "Escape";
      break;
    case SDLK_BACKSPACE:
      key = "Backspace";
      break;
    case SDLK_TAB:
      key = "Tab";
      break;
    case SDLK_SPACE:
      key = " ";
      break;
    case SDLK_DELETE:
      key = "Delete";
      break;
    case SDLK_F5:
      key = "F5";
      break;
    case SDLK_F11:
      key = "F11";
      break;
    case SDLK_RIGHT:
      key = "ArrowRight";
      break;
    case SDLK_LEFT:
      key = "ArrowLeft";
      break;
    case SDLK_DOWN:
      key = "ArrowDown";
      break;
    case SDLK_UP:
      key = "ArrowUp";
      break;
    default:
      if (keycode >= 0x21 && keycode <= 0x7e) {
        const ch = String.fromCharCode(keycode);
        if (shift) {
          if (keycode >= 0x61 && keycode <= 0x7a) {
            key = ch.toUpperCase();
          } else {
            key = SHIFTED_SYMBOL_MAP[ch] ?? ch;
          }
        } else {
          key = ch;
        }
      }
      break;
  }

  if (key === null) return null;
  return {
    key,
    ...(shift ? { shift: true } : {}),
    ...(ctrl ? { ctrl: true } : {}),
    ...(alt ? { alt: true } : {}),
  };
}

/**
 * Decodes a raw 128-byte SDL3 `SDL_Event` union buffer into `BackendInputEvent`s.
 */
export function decodeSdl3Event(
  evBuf: Uint8Array,
  dragState: Sdl3MouseDragState,
): readonly BackendInputEvent[] {
  if (evBuf.byteLength < 44) return [];
  const view = new DataView(evBuf.buffer, evBuf.byteOffset, evBuf.byteLength);
  const type = view.getUint32(0, true);

  if (type === SDL_EVENT_QUIT || type === SDL_EVENT_WINDOW_CLOSE_REQUESTED) {
    return [{ kind: "QUIT" }];
  }

  if (type === SDL_EVENT_KEY_DOWN) {
    // SDL_KeyboardEvent: type(0), reserved(4), timestamp(8), windowID(16), which(20),
    // scancode(24), key(28: u32), mod(32: u16), raw(34: u16), down(36: u8), repeat(37: u8)
    const keycode = view.getUint32(28, true);
    const mod = view.getUint16(32, true);
    const decoded = decodeSdl3Keycode(keycode, mod);
    return decoded !== null ? [{ kind: "KEY", event: decoded }] : [];
  }

  if (type === SDL_EVENT_MOUSE_BUTTON_DOWN) {
    // SDL_MouseButtonEvent: type(0), reserved(4), timestamp(8), windowID(16), which(20),
    // button(24: u8), down(25: u8), clicks(26: u8), padding(27: u8), x(28: f32), y(32: f32)
    const button = view.getUint8(24);
    const pixelX = view.getFloat32(28, true);
    const pixelY = view.getFloat32(32, true);
    if (button === SDL_BUTTON_LEFT) {
      dragState.leftDown = true;
      dragState.downX = pixelX;
      dragState.downY = pixelY;
      return [];
    }
    if (button === SDL_BUTTON_RIGHT) {
      return [{ kind: "MOUSE", event: { kind: "RIGHT_CLICK", pixelX, pixelY } }];
    }
    return [];
  }

  if (type === SDL_EVENT_MOUSE_BUTTON_UP) {
    const button = view.getUint8(24);
    const pixelX = view.getFloat32(28, true);
    const pixelY = view.getFloat32(32, true);
    if (button === SDL_BUTTON_LEFT && dragState.leftDown) {
      dragState.leftDown = false;
      const dx = pixelX - dragState.downX;
      const dy = pixelY - dragState.downY;
      if (Math.abs(dx) >= DRAG_THRESHOLD_PX || Math.abs(dy) >= DRAG_THRESHOLD_PX) {
        return [
          {
            kind: "MOUSE",
            event: { kind: "DRAG_START", pixelX: dragState.downX, pixelY: dragState.downY },
          },
          { kind: "MOUSE", event: { kind: "DRAG_END", pixelX, pixelY } },
        ];
      }
      return [{ kind: "MOUSE", event: { kind: "CLICK", pixelX, pixelY } }];
    }
    return [];
  }

  if (type === SDL_EVENT_MOUSE_WHEEL) {
    // SDL_MouseWheelEvent: type(0), reserved(4), timestamp(8), windowID(16), which(20),
    // x(24: f32), y(28: f32), direction(32: u32), mouse_x(36: f32), mouse_y(40: f32)
    const rawY = view.getFloat32(28, true);
    const direction = view.getUint32(32, true);
    const pixelX = view.getFloat32(36, true);
    const pixelY = view.getFloat32(40, true);
    if (rawY === 0) return [];
    const normalizedY = direction === SDL_MOUSEWHEEL_FLIPPED ? -rawY : rawY;
    // SDL3 wheel.y > 0 is scroll away/up -> Z up ('<', deltaY < 0 in handleMouseInput).
    const deltaY = normalizedY > 0 ? -1 : 1;
    return [{ kind: "MOUSE", event: { kind: "WHEEL", pixelX, pixelY, deltaY } }];
  }

  return [];
}

export function createHeadlessRenderBackend(): RenderBackend & {
  readonly state: HeadlessBackendState;
} {
  const state: HeadlessBackendState = {
    name: "headless",
    initialized: false,
    destroyed: false,
    fullscreen: false,
    frameCount: 0,
    lastTextureGeneration: 0,
    lastLayerCounts: null,
    lastGeometry: null,
    queuedInputs: [],
  };

  return {
    name: "headless",
    state,
    init(): boolean {
      state.initialized = true;
      return true;
    },
    uploadAtlas(pack: TilesetPack): void {
      state.lastTextureGeneration = pack.generation;
    },
    presentFrame(geometry: FrameGeometry): void {
      state.frameCount += 1;
      state.lastLayerCounts = { ...geometry.layerCounts };
      state.lastGeometry = geometry;
    },
    pollEvents(): readonly BackendInputEvent[] {
      return state.queuedInputs.splice(0, state.queuedInputs.length);
    },
    toggleFullscreen(): boolean {
      state.fullscreen = !state.fullscreen;
      return state.fullscreen;
    },
    isFullscreen(): boolean {
      return state.fullscreen;
    },
    destroy(): void {
      state.destroyed = true;
    },
  };
}

export function createSdl3RenderBackend(): RenderBackend | null {
  const sdl: Sdl3Symbols | null = tryLoadSdl3();
  if (sdl === null) return null;

  let windowPtr: ReturnType<typeof readPointerSlot> | null = null;
  let rendererPtr: ReturnType<typeof readPointerSlot> | null = null;
  let mapTex: ReturnType<typeof sdl.SDL_CreateTexture> = null;
  let uiTex: ReturnType<typeof sdl.SDL_CreateTexture> = null;
  let mapFloatColors = new Float32Array(0);
  let uiFloatColors = new Float32Array(0);
  let fullscreen = false;
  const evBuf = new Uint8Array(128);
  const dragState: Sdl3MouseDragState = { leftDown: false, downX: 0, downY: 0 };

  return {
    name: "sdl3",
    init(title: string, widthPx: number, heightPx: number): boolean {
      if (!sdl.SDL_Init(SDL_INIT_VIDEO)) return false;
      const winSlot = new BigUint64Array(1);
      const renSlot = new BigUint64Array(1);
      const cTitle = toCStringPointer(title);
      const ok = sdl.SDL_CreateWindowAndRenderer(
        cTitle.ptr,
        widthPx,
        heightPx,
        SDL_WINDOW_RESIZABLE,
        toTypedArrayPointer(winSlot),
        toTypedArrayPointer(renSlot),
      );
      if (!ok) return false;
      windowPtr = readPointerSlot(winSlot);
      rendererPtr = readPointerSlot(renSlot);
      sdl.SDL_SetRenderLogicalPresentation(
        rendererPtr,
        widthPx,
        heightPx,
        SDL_LOGICAL_PRESENTATION_LETTERBOX,
      );
      return true;
    },
    uploadAtlas(pack: TilesetPack): void {
      if (rendererPtr === null) return;
      if (mapTex !== null) sdl.SDL_DestroyTexture(mapTex);
      if (uiTex !== null) sdl.SDL_DestroyTexture(uiTex);
      mapTex = sdl.SDL_CreateTexture(
        rendererPtr,
        SDL_PIXELFORMAT_ABGR8888,
        SDL_TEXTUREACCESS_STATIC,
        pack.mapAtlas.width,
        pack.mapAtlas.height,
      );
      if (mapTex !== null) {
        sdl.SDL_SetTextureBlendMode(mapTex, SDL_BLENDMODE_BLEND);
        sdl.SDL_SetTextureScaleMode(mapTex, SDL_SCALEMODE_NEAREST);
        sdl.SDL_UpdateTexture(
          mapTex,
          null,
          toTypedArrayPointer(pack.mapAtlas.rgba),
          pack.mapAtlas.width * 4,
        );
      }
      uiTex = sdl.SDL_CreateTexture(
        rendererPtr,
        SDL_PIXELFORMAT_ABGR8888,
        SDL_TEXTUREACCESS_STATIC,
        pack.uiAtlas.width,
        pack.uiAtlas.height,
      );
      if (uiTex !== null) {
        sdl.SDL_SetTextureBlendMode(uiTex, SDL_BLENDMODE_BLEND);
        sdl.SDL_SetTextureScaleMode(uiTex, SDL_SCALEMODE_NEAREST);
        sdl.SDL_UpdateTexture(
          uiTex,
          null,
          toTypedArrayPointer(pack.uiAtlas.rgba),
          pack.uiAtlas.width * 4,
        );
      }
    },
    presentFrame(geometry: FrameGeometry): void {
      if (rendererPtr === null) return;
      sdl.SDL_SetRenderDrawColor(rendererPtr, 18, 20, 26, 255);
      sdl.SDL_RenderClear(rendererPtr);
      if (geometry.mapVertexCount > 0) {
        mapFloatColors = convertRgba8ToFloatColors(geometry.mapColors, mapFloatColors);
        sdl.SDL_RenderGeometryRaw(
          rendererPtr,
          mapTex,
          toTypedArrayPointer(geometry.mapPositions),
          8,
          toTypedArrayPointer(mapFloatColors),
          16,
          toTypedArrayPointer(geometry.mapUvs),
          8,
          geometry.mapVertexCount,
          toTypedArrayPointer(geometry.mapIndices),
          geometry.mapIndexCount,
          4,
        );
      }
      if (geometry.uiVertexCount > 0) {
        uiFloatColors = convertRgba8ToFloatColors(geometry.uiColors, uiFloatColors);
        sdl.SDL_RenderGeometryRaw(
          rendererPtr,
          uiTex,
          toTypedArrayPointer(geometry.uiPositions),
          8,
          toTypedArrayPointer(uiFloatColors),
          16,
          toTypedArrayPointer(geometry.uiUvs),
          8,
          geometry.uiVertexCount,
          toTypedArrayPointer(geometry.uiIndices),
          geometry.uiIndexCount,
          4,
        );
      }
      sdl.SDL_RenderPresent(rendererPtr);
    },
    pollEvents(): readonly BackendInputEvent[] {
      const events: BackendInputEvent[] = [];
      const evPtr = toTypedArrayPointer(evBuf);
      while (sdl.SDL_PollEvent(evPtr)) {
        if (rendererPtr !== null) {
          sdl.SDL_ConvertEventToRenderCoordinates(rendererPtr, evPtr);
        }
        const decoded = decodeSdl3Event(evBuf, dragState);
        for (const ev of decoded) {
          events.push(ev);
        }
      }
      return events;
    },
    toggleFullscreen(): boolean {
      if (windowPtr === null) return fullscreen;
      const next = !fullscreen;
      if (sdl.SDL_SetWindowFullscreen(windowPtr, next)) {
        fullscreen = next;
      }
      return fullscreen;
    },
    isFullscreen(): boolean {
      return fullscreen;
    },
    destroy(): void {
      if (mapTex !== null) sdl.SDL_DestroyTexture(mapTex);
      if (uiTex !== null) sdl.SDL_DestroyTexture(uiTex);
      if (rendererPtr !== null) sdl.SDL_DestroyRenderer(rendererPtr);
      if (windowPtr !== null) sdl.SDL_DestroyWindow(windowPtr);
      sdl.SDL_Quit();
    },
  };
}
