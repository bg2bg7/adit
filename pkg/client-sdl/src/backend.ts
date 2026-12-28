import {
  readPointerSlot,
  SDL_INIT_VIDEO,
  SDL_PIXELFORMAT_ABGR8888,
  SDL_TEXTUREACCESS_STATIC,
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
  destroy(): void;
}

export interface HeadlessBackendState {
  readonly name: "headless";
  initialized: boolean;
  destroyed: boolean;
  frameCount: number;
  lastTextureGeneration: number;
  lastLayerCounts: LayerQuadCounts | null;
  lastGeometry: FrameGeometry | null;
  readonly queuedInputs: BackendInputEvent[];
}

export function createHeadlessRenderBackend(): RenderBackend & {
  readonly state: HeadlessBackendState;
} {
  const state: HeadlessBackendState = {
    name: "headless",
    initialized: false,
    destroyed: false,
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
        0n,
        toTypedArrayPointer(winSlot),
        toTypedArrayPointer(renSlot),
      );
      if (!ok) return false;
      windowPtr = readPointerSlot(winSlot);
      rendererPtr = readPointerSlot(renSlot);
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
        sdl.SDL_RenderGeometryRaw(
          rendererPtr,
          mapTex,
          toTypedArrayPointer(geometry.mapPositions),
          8,
          toTypedArrayPointer(geometry.mapColors),
          4,
          toTypedArrayPointer(geometry.mapUvs),
          8,
          geometry.mapVertexCount,
          toTypedArrayPointer(geometry.mapIndices),
          geometry.mapIndexCount,
          4,
        );
      }
      if (geometry.uiVertexCount > 0) {
        sdl.SDL_RenderGeometryRaw(
          rendererPtr,
          uiTex,
          toTypedArrayPointer(geometry.uiPositions),
          8,
          toTypedArrayPointer(geometry.uiColors),
          4,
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
      const evBuf = new Uint8Array(128);
      const events: BackendInputEvent[] = [];
      while (sdl.SDL_PollEvent(toTypedArrayPointer(evBuf))) {
        const type = new DataView(evBuf.buffer).getUint32(0, true);
        if (type === 0x100) {
          // SDL_EVENT_QUIT
          events.push({ kind: "QUIT" });
        }
      }
      return events;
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
