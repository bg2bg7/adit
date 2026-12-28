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
