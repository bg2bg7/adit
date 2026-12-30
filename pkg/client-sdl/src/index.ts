import type { ReadonlyWorldView } from "@adit/protocol";

export const MAP_TILE_WIDTH_PX = 18;
export const MAP_TILE_HEIGHT_PX = 18;
export const UI_FONT_WIDTH_PX = 9;
export const UI_FONT_HEIGHT_PX = 18;

export interface ClientViewportConfig {
  readonly viewCols: number;
  readonly viewRows: number;
  readonly cameraZ: number;
  readonly tileSizePx: typeof MAP_TILE_WIDTH_PX;
  readonly uiFontWidthPx: typeof UI_FONT_WIDTH_PX;
  readonly uiFontHeightPx: typeof UI_FONT_HEIGHT_PX;
}

export function describeViewport(view: ReadonlyWorldView, cameraZ: number): ClientViewportConfig {
  return {
    viewCols: Math.min(view.width, 64),
    viewRows: Math.min(view.height, 40),
    cameraZ: Math.max(0, Math.min(view.depth - 1, cameraZ)),
    tileSizePx: MAP_TILE_WIDTH_PX,
    uiFontWidthPx: UI_FONT_WIDTH_PX,
    uiFontHeightPx: UI_FONT_HEIGHT_PX,
  };
}

export {
  ATLAS_GRID_COLS,
  ATLAS_GRID_ROWS,
  generateCp437Atlas18x18,
  generateUiFont9x18,
  glyphUv,
  WALL_MASK_BASE_GLYPH,
} from "./atlas";
export {
  type BackendInputEvent,
  convertRgba8ToFloatColors,
  createHeadlessRenderBackend,
  createSdl3RenderBackend,
  decodeSdl3Event,
  decodeSdl3Keycode,
  type HeadlessBackendState,
  type RenderBackend,
  type Sdl3MouseDragState,
} from "./backend";
export {
  createSdl3AudioPlayer,
  getSdl3LibraryCandidates,
  isSdl3Available,
  SDL_AUDIO_DEVICE_DEFAULT_PLAYBACK,
  SDL_INIT_AUDIO,
  SDL3_AUDIO_SYMBOLS,
  SDL3_REQUIRED_SYMBOLS,
  type Sdl3AudioPlayer,
  type Sdl3AudioSymbols,
  tryLoadSdl3Audio,
} from "./ffi";
export {
  type BuildFootprintGhost,
  type BuildFootprintTile,
  buildFrameGeometry,
  type CoreStockSummary,
  computeBuildFootprintGhost,
  type FrameGeometry,
  formatCalendarHeader,
  type LayerQuadCounts,
  SIDEBAR_UI_COLS,
  summarizeCoreStocks,
} from "./frame-builder";
export {
  type ApngDecodedInfo,
  type ApngFrameOptions,
  type ApngStreamEncoder,
  createApngStream,
  decodeApngInfo,
  decodePngRgba,
  encodeApngRgba,
  encodePngRgba,
  type RgbaImage,
} from "./png";
export {
  type AudioOutputBackend,
  createHeadlessAudioBackend,
  createSdl3AudioBackend,
  createSoundSenseAudioSink,
  createSoundSenseBridge,
  formatTickEventForSoundSense,
  type HeadlessAudioBackend,
  parseSoundSenseXml,
  type SoundPlaybackRequest,
  type SoundSenseBridge,
  type SoundSensePack,
  type SoundSenseRule,
  type SoundSenseSoundFile,
  type SoundSink,
} from "./soundsense";
export {
  createTilesetManager,
  loadTilesetPack,
  matchTilesetOverride,
  type RgbaColor,
  reloadTileset,
  resolveUserTilesetDir,
  type TilesetManager,
  type TilesetOverrideRule,
  type TilesetPack,
} from "./tileset";
export {
  composeContactSheetRgba,
  encodeTimelapsePng,
  type RasterizeOptions,
  rasterizeFrameGeometry,
  type TimelapseEncodeOptions,
} from "./timelapse";
export {
  type BoxCorner,
  type CivSubView,
  type ClientUiState,
  type CursorInspection,
  createClientUiState,
  evaluateSmartTimePolicy,
  type FilterableListState,
  formatAnnouncementLine,
  formatCivNodeInspectionBanner,
  formatEmbarkSiteNeighbor,
  formatJobKindLabel,
  formatKeybindHintBar,
  formatMoodStateLabel,
  formatNeedsBar,
  formatSpeedBadge,
  formatStallDiagnosticLines,
  formatThoughtKindLabel,
  formatUnitDetailLines,
  type GhostOverlayTile,
  getCursorStallDiagnostic,
  getFilteredItems,
  getLookStackEntries,
  handleKeyInput,
  handleMouseInput,
  inspectCursorTile,
  type KeyInputEvent,
  type LookStackEntry,
  loadQuickfortPreview,
  type MouseInputEvent,
  type NewGameConfig,
  parseSeedString,
  type SaveSlotSummary,
  SIM_SPEED_MULTIPLIERS,
  type SimSpeedMultiplier,
  type SmartTimePolicyConfig,
  type TherapistDraft,
  type UiAction,
  type UiMode,
} from "./ui";
