import type { CalendarDate, SnapshotCellView, SnapshotFrame } from "@adit/protocol";
import { decodeSnapshotCell, ZWATCH_SIZE } from "@adit/protocol";
import { ALL_LABOR_TAGS, LABOR_BIT_BY_TAG, type RawRegistry } from "@adit/raws";
import { glyphUv, WALL_MASK_BASE_GLYPH } from "./atlas";
import { matchTilesetOverride, type RgbaColor, type TilesetPack } from "./tileset";
import {
  CIV_OUTPOST_KINDS,
  CIV_TREATY_KINDS,
  type ClientUiState,
  formatAnnouncementLine,
  formatCivNodeInspectionBanner,
  formatEmbarkSiteNeighbor,
  formatKeybindHintBar,
  formatSpeedBadge,
  formatStallDiagnosticLines,
  formatUnitDetailLines,
  getCursorStallDiagnostic,
  getFilteredItems,
  getLookStackEntries,
  inspectCursorTile,
  RELATION_KINDS,
} from "./ui";

function weatherParticleHash(col: number, row: number, phase: number): number {
  let h =
    Math.imul((col + 374761393) | 0, 668265263) ^ Math.imul((row + 1274126177) | 0, 2246822519);
  h = Math.imul(h ^ Math.imul(phase | 0, 3266489917), 668265263);
  return (h ^ (h >>> 16)) >>> 0;
}

export interface LayerQuadCounts {
  terrain: number;
  fluid: number;
  structures: number;
  items: number;
  units: number;
  overlays: number;
  ui: number;
  zWatch: number;
}

export interface FrameGeometry {
  readonly mapPositions: Float32Array;
  readonly mapUvs: Float32Array;
  readonly mapColors: Uint8Array;
  readonly mapIndices: Uint32Array;
  readonly mapVertexCount: number;
  readonly mapIndexCount: number;
  readonly uiPositions: Float32Array;
  readonly uiUvs: Float32Array;
  readonly uiColors: Uint8Array;
  readonly uiIndices: Uint32Array;
  readonly uiVertexCount: number;
  readonly uiIndexCount: number;
  readonly sidebarX: number;
  readonly totalWidthPx: number;
  readonly totalHeightPx: number;
  readonly layerCounts: LayerQuadCounts;
  readonly buildFootprintValid?: boolean;
}

export interface CoreStockSummary {
  readonly drink: number;
  readonly food: number;
  readonly wood: number;
  readonly stone: number;
}

export function summarizeCoreStocks(stocks: Readonly<Record<string, number>>): CoreStockSummary {
  const drink = stocks["DRINK"] ?? 0;
  const food =
    (stocks["PLANT"] ?? 0) +
    (stocks["MEAL"] ?? 0) +
    (stocks["EGG"] ?? 0) +
    (stocks["ROAST"] ?? 0) +
    (stocks["MILK_BUCKET"] ?? 0);
  const wood = stocks["LOG"] ?? 0;
  const stone = (stocks["BOULDER"] ?? 0) + (stocks["BLOCK"] ?? 0);
  return { drink, food, wood, stone };
}

export function formatCalendarHeader(cal: CalendarDate): string {
  return `Y${cal.year} ${cal.season} D${cal.dayOfSeason}`;
}

export interface BuildFootprintTile {
  readonly col: number;
  readonly row: number;
  readonly worldX: number;
  readonly worldY: number;
  readonly valid: boolean;
}

export interface BuildFootprintGhost {
  readonly workshopCode: string;
  readonly width: number;
  readonly height: number;
  readonly allValid: boolean;
  readonly tiles: readonly BuildFootprintTile[];
}

export function computeBuildFootprintGhost(
  snapshot: SnapshotFrame,
  cursorX: number,
  cursorY: number,
  workshopCode: string,
  raws: RawRegistry,
): BuildFootprintGhost | null {
  const wsId = raws.workshopTypeIdByCode[workshopCode];
  if (wsId === undefined) return null;
  const wsDef = raws.workshopTypesById[wsId];
  if (wsDef === undefined) return null;

  const tiles: BuildFootprintTile[] = [];
  let allValid = true;
  for (let dy = 0; dy < wsDef.height; dy++) {
    for (let dx = 0; dx < wsDef.width; dx++) {
      const col = cursorX + dx;
      const row = cursorY + dy;
      const worldX = snapshot.meta.camX + col;
      const worldY = snapshot.meta.camY + row;
      let valid = false;
      if (
        col >= 0 &&
        col < snapshot.viewCols &&
        row >= 0 &&
        row < snapshot.viewRows &&
        worldX >= 0 &&
        worldX < snapshot.meta.worldWidth &&
        worldY >= 0 &&
        worldY < snapshot.meta.worldHeight
      ) {
        const cell = decodeSnapshotCell(snapshot, col, row);
        const revealed = (cell.tileMeta & 0x01) !== 0;
        const onCamZ = cell.depthOffset === 0;
        const walkable =
          (cell.tileFlags & 0x20) === 0 &&
          ((cell.shape >= 2 && cell.shape <= 6) ||
            (cell.shape === 0 && (cell.tileFlags & 0x80) !== 0));
        const openOk = wsDef.code === "DRAWBRIDGE" && cell.shape === 0;
        valid =
          revealed &&
          onCamZ &&
          (walkable || openOk) &&
          cell.buildingId === 0 &&
          cell.liquidDepth < 4;
      }
      if (!valid) allValid = false;
      tiles.push({ col, row, worldX, worldY, valid });
    }
  }
  return {
    workshopCode: wsDef.code,
    width: wsDef.width,
    height: wsDef.height,
    allValid,
    tiles,
  };
}

interface QuadBatch {
  positions: number[];
  uvs: number[];
  colors: number[];
  indices: number[];
  quadCount: number;
}

function createBatch(): QuadBatch {
  return { positions: [], uvs: [], colors: [], indices: [], quadCount: 0 };
}

function pushQuad(
  batch: QuadBatch,
  x: number,
  y: number,
  w: number,
  h: number,
  glyphCode: number,
  r: number,
  g: number,
  b: number,
  a: number,
): void {
  const [u0, v0, u1, v1] = glyphUv(glyphCode);
  const vBase = batch.quadCount * 4;
  batch.positions.push(x, y, x + w, y, x + w, y + h, x, y + h);
  batch.uvs.push(u0, v0, u1, v0, u1, v1, u0, v1);
  for (let i = 0; i < 4; i++) {
    batch.colors.push(r & 0xff, g & 0xff, b & 0xff, a & 0xff);
  }
  batch.indices.push(vBase, vBase + 1, vBase + 2, vBase, vBase + 2, vBase + 3);
  batch.quadCount += 1;
}

function pushSolidRect(
  batch: QuadBatch,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
  g: number,
  b: number,
  a: number,
): void {
  pushQuad(batch, x, y, w, h, 0xff, r, g, b, a);
}

function drawText(
  batch: QuadBatch,
  text: string,
  x: number,
  y: number,
  cellW: number,
  cellH: number,
  color: RgbaColor,
): void {
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code >= 0x20 && code <= 0x7e) {
      pushQuad(batch, x + i * cellW, y, cellW, cellH, code, color[0], color[1], color[2], color[3]);
    }
  }
}

function pal(pack: TilesetPack, index: number): RgbaColor {
  return pack.palette[index] ?? [200, 200, 200, 255];
}

function dimColor(color: RgbaColor, depthOffset: number): RgbaColor {
  if (depthOffset <= 0) return color;
  // Smooth falloff across 1..15 z-levels below camera.
  const factor = Math.max(0.22, 1 - depthOffset * 0.052);
  return [
    Math.round(color[0] * factor),
    Math.round(color[1] * factor),
    Math.round(color[2] * factor),
    color[3],
  ];
}

function materialColor(pack: TilesetPack, matClass: string | undefined): RgbaColor {
  switch (matClass) {
    case "SOIL":
      return pal(pack, 6);
    case "FLUX":
      return pal(pack, 15);
    case "SEDIMENTARY":
      return pal(pack, 14);
    case "OBSIDIAN":
      return pal(pack, 8);
    case "IRON_ORE":
      return pal(pack, 12);
    case "COAL":
      return pal(pack, 8);
    case "WOOD":
      return pal(pack, 6);
    case "PLANT":
      return pal(pack, 10);
    case "DRINK":
      return pal(pack, 13);
    case "FOOD":
      return pal(pack, 14);
    case "GEM":
      return pal(pack, 11);
    default:
      return pal(pack, 7);
  }
}

function terrainGlyphForCell(cell: SnapshotCellView, wallMask: number): number {
  switch (cell.shape) {
    case 0:
      return 0x20; // OPEN_SPACE
    case 1:
      return WALL_MASK_BASE_GLYPH + (wallMask & 0x0f); // Box-drawing wall
    case 2:
      return (cell.tileFlags & 4) !== 0 ? 0x2b : 0x2e; // '+' smoothed / '.' floor
    case 3:
      return 0x1e; // ▲ ramp up
    case 4:
      return 0x3c; // '<' up stair
    case 5:
      return 0x3e; // '>' down stair
    case 6:
      return 0x58; // 'X' up/down stair
    default:
      return 0x2e;
  }
}

function computeWallBitmask(snapshot: SnapshotFrame, col: number, row: number): number {
  let mask = 0;
  const isWall = (c: number, r: number): boolean => {
    if (c < 0 || c >= snapshot.viewCols || r < 0 || r >= snapshot.viewRows) return false;
    return (snapshot.cells[(r * snapshot.viewCols + c) * 8] ?? 0) % 256 === 1;
  };
  if (isWall(col, row - 1)) mask |= 1;
  if (isWall(col + 1, row)) mask |= 2;
  if (isWall(col, row + 1)) mask |= 4;
  if (isWall(col - 1, row)) mask |= 8;
  return mask;
}

export const SIDEBAR_UI_COLS = 44;

/**
 * Pure 5-layer FrameInstanceBuilder producing flat typed quad/index buffers
 * ready for SDL_RenderGeometryRaw (or HeadlessRenderBackend inspection).
 */
export function buildFrameGeometry(
  snapshot: SnapshotFrame,
  ui: ClientUiState,
  tileset: TilesetPack,
  raws: RawRegistry,
): FrameGeometry {
  const tw = tileset.tileWidth;
  const th = tileset.tileHeight;
  const uw = tileset.uiWidth;
  const uh = tileset.uiHeight;

  const mapWidthPx = snapshot.viewCols * tw;
  const mapHeightPx = snapshot.viewRows * th;
  const sidebarWidthPx = SIDEBAR_UI_COLS * uw;
  const totalWidthPx = mapWidthPx + sidebarWidthPx;
  const totalHeightPx = mapHeightPx;

  const mapBatch = createBatch();
  const uiBatch = createBatch();
  const layerCounts: LayerQuadCounts = {
    terrain: 0,
    fluid: 0,
    structures: 0,
    items: 0,
    units: 0,
    overlays: 0,
    ui: 0,
    zWatch: 0,
  };

  // Pre-index quickfort ghosts on the visible camera z.
  const ghostByCoord = new Map<string, string>();
  for (const g of ui.quickfortGhosts) {
    if (g.z === snapshot.meta.camZ) {
      ghostByCoord.set(`${g.x},${g.y}`, g.token);
    }
  }

  for (let row = 0; row < snapshot.viewRows; row++) {
    for (let col = 0; col < snapshot.viewCols; col++) {
      const cell = decodeSnapshotCell(snapshot, col, row);
      const px = col * tw;
      const py = row * th;
      const wx = snapshot.meta.camX + col;
      const wy = snapshot.meta.camY + row;
      const matDef = raws.materialsById[cell.materialId];

      // --- Layer 1: Unrevealed shroud early-out (hides terrain, fluid, items, and units) ---
      if ((cell.tileMeta & 0x01) === 0) {
        pushSolidRect(mapBatch, px, py, tw, th, 8, 10, 14, 255);
        pushQuad(mapBatch, px, py, tw, th, 0xb2, 22, 25, 34, 255);
        layerCounts.terrain += 2;
        continue;
      }

      // --- Layer 1: Terrain base + smoothed motif + 15-z depth dimming + 1px cliff contour ---
      const wallMask = cell.shape === 1 ? computeWallBitmask(snapshot, col, row) : 0;
      const baseColor = dimColor(materialColor(tileset, matDef?.materialClass), cell.depthOffset);
      const bgColor = dimColor(pal(tileset, 0), cell.depthOffset);
      pushSolidRect(mapBatch, px, py, tw, th, bgColor[0], bgColor[1], bgColor[2], 255);
      const tGlyph = terrainGlyphForCell(cell, wallMask);
      pushQuad(mapBatch, px, py, tw, th, tGlyph, baseColor[0], baseColor[1], baseColor[2], 255);
      layerCounts.terrain += 2;

      if (cell.cliffMask !== 0) {
        if ((cell.cliffMask & 1) !== 0) {
          pushSolidRect(mapBatch, px, py, tw, 1, 8, 8, 12, 220);
          layerCounts.terrain += 1;
        }
        if ((cell.cliffMask & 2) !== 0) {
          pushSolidRect(mapBatch, px + tw - 1, py, 1, th, 8, 8, 12, 220);
          layerCounts.terrain += 1;
        }
        if ((cell.cliffMask & 4) !== 0) {
          pushSolidRect(mapBatch, px, py + th - 1, tw, 1, 8, 8, 12, 220);
          layerCounts.terrain += 1;
        }
        if ((cell.cliffMask & 8) !== 0) {
          pushSolidRect(mapBatch, px, py, 1, th, 8, 8, 12, 220);
          layerCounts.terrain += 1;
        }
      }

      // --- Layer 2: Fractional N/7 vertical fluid fill + aquifer indicator + surface spatter tint ---
      const aquiferKind = (cell.tileMeta >>> 1) & 0x03;
      if (aquiferKind > 0) {
        const aqColor = pal(tileset, aquiferKind === 2 ? 9 : 11);
        pushQuad(
          mapBatch,
          px,
          py,
          tw,
          th,
          0xf7,
          aqColor[0],
          aqColor[1],
          aqColor[2],
          aquiferKind === 2 ? 220 : 145,
        );
        layerCounts.fluid += 1;
      }
      if (cell.liquidDepth > 0) {
        const fillH = Math.max(2, Math.round((th * Math.min(7, cell.liquidDepth)) / 7));
        const isMagma = cell.liquidKind === 2;
        const isFoul = !isMagma && (cell.hazardFlags & 0x04) !== 0;
        const fluidColor: RgbaColor = isFoul
          ? dimColor([92, 138, 52, 200], cell.depthOffset)
          : dimColor(pal(tileset, isMagma ? 12 : 9), cell.depthOffset);
        pushSolidRect(
          mapBatch,
          px,
          py + th - fillH,
          tw,
          fillH,
          fluidColor[0],
          fluidColor[1],
          fluidColor[2],
          isMagma ? 215 : isFoul ? 205 : 190,
        );
        layerCounts.fluid += 1;
      }
      if (cell.spatterFlag > 0) {
        const sc: RgbaColor =
          cell.spatterFlag === 2
            ? [176, 36, 36, 95] // BLOOD
            : cell.spatterFlag === 3
              ? [136, 152, 48, 95] // VOMIT
              : [120, 88, 52, 85]; // MUD
        pushSolidRect(mapBatch, px + 2, py + 2, tw - 4, th - 4, sc[0], sc[1], sc[2], sc[3]);
        layerCounts.fluid += 1;
      }

      // --- Layer 3: Structures, workshops, doors, stockpile borders, zone tints ---
      if (cell.zoneRole > 0) {
        const zc: RgbaColor =
          cell.zoneRole === 1
            ? [80, 120, 210, 50]
            : cell.zoneRole === 2
              ? [210, 180, 70, 50]
              : cell.zoneRole === 4
                ? [220, 220, 235, 65] // HOSPITAL
                : cell.zoneRole === 5
                  ? [195, 75, 75, 55] // BARRACKS
                  : cell.zoneRole === 6
                    ? [235, 195, 55, 65] // TREASURY
                    : cell.zoneRole === 7
                      ? [65, 195, 205, 55] // MARKET
                      : cell.zoneRole === 8
                        ? [215, 135, 55, 55] // TAVERN
                        : cell.zoneRole === 9
                          ? [165, 110, 225, 55] // TEMPLE
                          : cell.zoneRole === 10
                            ? [85, 185, 155, 55] // GUILDHALL
                            : cell.zoneRole === 11
                              ? [95, 205, 85, 50] // PASTURE
                              : cell.zoneRole === 12
                                ? [225, 185, 70, 60] // TRADE_ZONE
                                : [70, 190, 110, 50];
        pushSolidRect(mapBatch, px, py, tw, th, zc[0], zc[1], zc[2], zc[3]);
        layerCounts.structures += 1;
      }
      if (ui.showStockpileBorders && cell.stockpileId > 0) {
        const spCol = pal(tileset, 11);
        pushSolidRect(mapBatch, px, py, tw, 1, spCol[0], spCol[1], spCol[2], 150);
        pushSolidRect(mapBatch, px, py + th - 1, tw, 1, spCol[0], spCol[1], spCol[2], 150);
        layerCounts.structures += 2;
      }
      if (cell.buildingId > 0) {
        const wsDef = raws.workshopTypesById[cell.workshopTypeId];
        const bGlyph = wsDef !== undefined ? wsDef.glyph.charCodeAt(0) : 0x23;
        const bColor =
          cell.buildingStatus === 1
            ? pal(tileset, 8) // suspended
            : cell.buildingStatus === 4
              ? pal(tileset, 14) // complete
              : pal(tileset, 10); // ready / constructing
        pushQuad(mapBatch, px, py, tw, th, bGlyph, bColor[0], bColor[1], bColor[2], 255);
        layerCounts.structures += 1;
      } else if (cell.surfacePlantKind > 0 && cell.topUnitId === 0) {
        const isTree = cell.surfacePlantKind === 1;
        const override = matchTilesetOverride(tileset, { entityTag: isTree ? "TREE" : "SHRUB" });
        const pGlyph = override?.glyphCode ?? (isTree ? 0x54 : 0x22);
        const pColor = dimColor(
          override?.colorIndex !== undefined
            ? pal(tileset, override.colorIndex)
            : pal(tileset, isTree ? 2 : 10),
          cell.depthOffset,
        );
        pushQuad(mapBatch, px, py, tw, th, pGlyph, pColor[0], pColor[1], pColor[2], 255);
        layerCounts.structures += 1;
      }

      // --- Layer 4: Top loose item + 2x2 corner pip (stack count > 1 or reserved) ---
      if (cell.topItemTypeId > 0 && cell.topItemCount > 0) {
        const itemDef = raws.itemTypesById[cell.topItemTypeId];
        const glyph = itemDef !== undefined ? itemDef.code.charCodeAt(0) : 0x2a;
        const ic = dimColor(pal(tileset, 15), cell.depthOffset);
        pushQuad(mapBatch, px, py, tw, th, glyph, ic[0], ic[1], ic[2], 255);
        layerCounts.items += 1;
        if (cell.topItemCount > 1 || cell.topItemReserved) {
          const pipColor = cell.topItemReserved ? pal(tileset, 11) : pal(tileset, 14);
          pushSolidRect(
            mapBatch,
            px + tw - 3,
            py + 1,
            2,
            2,
            pipColor[0],
            pipColor[1],
            pipColor[2],
            255,
          );
          layerCounts.items += 1;
        }
      }

      // --- Layer 5: Units + 1px status indicator + designations + quickfort ghosts ---
      if (cell.topUnitId > 0) {
        const creatureDef = raws.creatureTypesById[cell.topUnitCreatureTypeId];
        const entityTag =
          cell.topUnitFaction === 1
            ? "RAIDER"
            : cell.topUnitFaction === 2
              ? (creatureDef?.code ?? "LIVESTOCK")
              : "DWARF";
        const override = matchTilesetOverride(tileset, { entityTag });
        const uGlyph =
          override?.glyphCode ??
          (cell.topUnitFaction === 1
            ? 0x67
            : cell.topUnitFaction === 2
              ? (creatureDef?.glyph.charCodeAt(0) ?? 0x73)
              : 0x01);
        const uColor =
          override?.colorIndex !== undefined
            ? pal(tileset, override.colorIndex)
            : pal(tileset, cell.topUnitFaction === 1 ? 10 : cell.topUnitFaction === 2 ? 15 : 14);
        pushQuad(mapBatch, px, py, tw, th, uGlyph, uColor[0], uColor[1], uColor[2], 255);
        // 1px status indicator bar along top edge (green working, yellow idle, red hostile/hurt).
        const sColor =
          cell.topUnitFaction === 1
            ? pal(tileset, 12)
            : cell.topUnitStatus === 2
              ? pal(tileset, 10)
              : pal(tileset, 14);
        const barW = Math.max(2, Math.round((tw * Math.max(10, cell.topUnitHpPct)) / 100));
        pushSolidRect(mapBatch, px, py, barW, 1, sColor[0], sColor[1], sColor[2], 255);
        layerCounts.units += 2;
      }

      if (cell.designationFlag > 0) {
        const dc = pal(tileset, 14);
        pushQuad(mapBatch, px, py, tw, th, 0xb0, dc[0], dc[1], dc[2], 120);
        layerCounts.overlays += 1;
      }

      if ((cell.tileMeta & 0x08) !== 0) {
        // PRIORITY_SEAL marker (red/magenta outline + hatch overlay).
        pushQuad(mapBatch, px, py, tw, th, 0xb1, 228, 68, 148, 125);
        pushSolidRect(mapBatch, px, py, tw, 1, 240, 80, 140, 235);
        pushSolidRect(mapBatch, px, py + th - 1, tw, 1, 240, 80, 140, 235);
        layerCounts.overlays += 3;
      }

      const ghostToken = ghostByCoord.get(`${wx},${wy}`);
      if (ghostToken !== undefined) {
        const gc = pal(tileset, 11);
        pushQuad(mapBatch, px, py, tw, th, 0xb1, gc[0], gc[1], gc[2], 110);
        pushQuad(mapBatch, px, py, tw, th, ghostToken.charCodeAt(0), gc[0], gc[1], gc[2], 230);
        layerCounts.overlays += 2;
      }
    }
  }

  // Active cavern breach indicators (red/orange frame).
  const activeBreaches = (snapshot.meta.breaches ?? []).filter((b) => b.active);
  for (const b of activeBreaches) {
    if (b.z !== snapshot.meta.camZ) continue;
    const col = b.x - snapshot.meta.camX;
    const row = b.y - snapshot.meta.camY;
    if (col < 0 || col >= snapshot.viewCols || row < 0 || row >= snapshot.viewRows) continue;
    const bx = col * tw;
    const by = row * th;
    pushSolidRect(mapBatch, bx, by, tw, 2, 255, 92, 42, 245);
    pushSolidRect(mapBatch, bx, by + th - 2, tw, 2, 255, 92, 42, 245);
    pushSolidRect(mapBatch, bx, by, 2, th, 255, 92, 42, 245);
    pushSolidRect(mapBatch, bx + tw - 2, by, 2, th, 255, 92, 42, 245);
    layerCounts.overlays += 4;
  }

  // 3D Box selection preview overlay.
  if (ui.pendingBoxStart !== null) {
    const wx1 = snapshot.meta.camX + ui.cursorX;
    const wy1 = snapshot.meta.camY + ui.cursorY;
    const minX = Math.max(snapshot.meta.camX, Math.min(ui.pendingBoxStart.x, wx1));
    const maxX = Math.min(
      snapshot.meta.camX + snapshot.viewCols - 1,
      Math.max(ui.pendingBoxStart.x, wx1),
    );
    const minY = Math.max(snapshot.meta.camY, Math.min(ui.pendingBoxStart.y, wy1));
    const maxY = Math.min(
      snapshot.meta.camY + snapshot.viewRows - 1,
      Math.max(ui.pendingBoxStart.y, wy1),
    );
    const bx = (minX - snapshot.meta.camX) * tw;
    const by = (minY - snapshot.meta.camY) * th;
    const bw = (maxX - minX + 1) * tw;
    const bh = (maxY - minY + 1) * th;
    pushSolidRect(mapBatch, bx, by, bw, bh, 238, 214, 96, 65);
    layerCounts.overlays += 1;
  }

  // BUILD mode green/red footprint validity ghost.
  let buildFootprintValid: boolean | undefined;
  const ghostWorkshopCode =
    ui.mode === "BUILD"
      ? (ui.selectedWorkshopCode ??
        (ui.activeList !== null
          ? (getFilteredItems(ui.activeList)[ui.activeList.cursor]?.id ?? null)
          : null))
      : null;
  if (ghostWorkshopCode !== null) {
    const ghost = computeBuildFootprintGhost(
      snapshot,
      ui.cursorX,
      ui.cursorY,
      ghostWorkshopCode,
      raws,
    );
    if (ghost !== null) {
      buildFootprintValid = ghost.allValid;
      const wsId = raws.workshopTypeIdByCode[ghost.workshopCode];
      const wsDef = wsId !== undefined ? raws.workshopTypesById[wsId] : undefined;
      const wsGlyph = wsDef !== undefined ? wsDef.glyph.charCodeAt(0) : 0x23;
      for (const tile of ghost.tiles) {
        if (
          tile.col < 0 ||
          tile.col >= snapshot.viewCols ||
          tile.row < 0 ||
          tile.row >= snapshot.viewRows
        ) {
          continue;
        }
        const gx = tile.col * tw;
        const gy = tile.row * th;
        if (tile.valid) {
          pushSolidRect(mapBatch, gx, gy, tw, th, 64, 212, 96, 95);
          pushQuad(mapBatch, gx, gy, tw, th, wsGlyph, 140, 255, 160, 220);
        } else {
          pushSolidRect(mapBatch, gx, gy, tw, th, 228, 64, 64, 115);
          pushQuad(mapBatch, gx, gy, tw, th, 0x58, 255, 128, 128, 230);
        }
        layerCounts.overlays += 2;
      }
    }
  }

  // Deterministic seasonal weather visual overlay on revealed, sky-exposed, non-solid tiles.
  const weather = snapshot.meta.weather ?? "CLEAR";
  if (weather === "RAIN" || weather === "SNOW") {
    let hasSkyExposedTile = false;
    for (let row = 0; row < snapshot.viewRows && !hasSkyExposedTile; row++) {
      for (let col = 0; col < snapshot.viewCols; col++) {
        const cell = decodeSnapshotCell(snapshot, col, row);
        if ((cell.tileMeta & 0x01) !== 0 && (cell.tileFlags & 0x08) !== 0 && cell.shape !== 1) {
          hasSkyExposedTile = true;
          break;
        }
      }
    }
    if (hasSkyExposedTile) {
      const safeTw = Math.max(4, tw);
      const safeTh = Math.max(8, th);
      if (weather === "RAIN") {
        pushSolidRect(mapBatch, 0, 0, mapWidthPx, mapHeightPx, 48, 86, 148, 36);
      } else {
        pushSolidRect(mapBatch, 0, 0, mapWidthPx, mapHeightPx, 200, 220, 245, 32);
      }
      layerCounts.overlays += 1;
      const phase = weather === "RAIN" ? snapshot.meta.tick >>> 0 : snapshot.meta.tick >>> 2;
      for (let row = 0; row < snapshot.viewRows; row++) {
        for (let col = 0; col < snapshot.viewCols; col++) {
          const cell = decodeSnapshotCell(snapshot, col, row);
          if ((cell.tileMeta & 0x01) === 0 || (cell.tileFlags & 0x08) === 0 || cell.shape === 1) {
            continue;
          }
          const h = weatherParticleHash(
            col + snapshot.meta.camX,
            row + snapshot.meta.camY + phase,
            phase,
          );
          if ((h & 0x07) !== 0) continue;
          if (weather === "RAIN") {
            const ox = (h >>> 3) % Math.max(1, safeTw - 2);
            const oy = (h >>> 8) % Math.max(1, safeTh - 6);
            pushSolidRect(mapBatch, col * tw + ox, row * th + oy, 2, 6, 110, 175, 245, 140);
          } else {
            const ox = (h >>> 3) % Math.max(1, safeTw - 3);
            const oy = (h >>> 8) % Math.max(1, safeTh - 3);
            pushSolidRect(mapBatch, col * tw + ox, row * th + oy, 3, 3, 235, 245, 255, 165);
          }
          layerCounts.overlays += 1;
        }
      }
    }
  }

  // Phase 10: Revealed-only environmental & physical hazard overlays (gas, spores, roof stress, seeping, thermal bleed).
  for (let row = 0; row < snapshot.viewRows; row++) {
    for (let col = 0; col < snapshot.viewCols; col++) {
      const cell = decodeSnapshotCell(snapshot, col, row);
      if ((cell.tileMeta & 0x01) === 0) continue;
      if (cell.gasType === 0 && cell.hazardFlags === 0) continue;
      const px = col * tw;
      const py = row * th;

      if (cell.gasType > 0) {
        const alpha = 60 + Math.min(3, cell.gasDensityLevel) * 25;
        const gc: RgbaColor =
          cell.gasType === 1
            ? [235, 195, 65, alpha] // FIREDAMP
            : cell.gasType === 2
              ? [125, 110, 145, alpha] // CHOKEDAMP
              : cell.gasType === 3
                ? [230, 95, 50, alpha] // MAGMA_FUME
                : [165, 95, 225, alpha]; // SPORES
        pushQuad(mapBatch, px, py, tw, th, 0x7e, gc[0], gc[1], gc[2], gc[3]);
        layerCounts.overlays += 1;
      }
      if ((cell.hazardFlags & 0x01) !== 0) {
        // ROOF_STRESSED warning dust/crack overlay
        pushQuad(mapBatch, px, py, tw, th, 0x21, 235, 185, 75, 190);
        layerCounts.overlays += 1;
      }
      if ((cell.hazardFlags & 0x02) !== 0) {
        // BARRIER_SEEPING overlay
        pushQuad(mapBatch, px, py, tw, th, 0xf7, 80, 180, 255, 200);
        layerCounts.overlays += 1;
      }
      if ((cell.hazardFlags & 0x08) !== 0) {
        // THERMAL_HOT conductive bleed
        pushSolidRect(mapBatch, px, py, tw, th, 245, 96, 48, 72);
        layerCounts.overlays += 1;
      } else if ((cell.hazardFlags & 0x10) !== 0) {
        // THERMAL_WARM geothermal heating
        pushSolidRect(mapBatch, px, py, tw, th, 235, 160, 72, 42);
        layerCounts.overlays += 1;
      }
    }
  }

  // Phase 12: Minecart track polylines and active cart glyphs (revealed-only on camZ).
  const minecartRoutes = snapshot.meta.minecartRoutes;
  if (minecartRoutes !== undefined && minecartRoutes.length > 0) {
    for (const route of minecartRoutes) {
      const railColor: RgbaColor = route.powered ? [242, 198, 72, 220] : [164, 178, 196, 200];
      for (const pt of route.trackTiles) {
        if (pt.z !== snapshot.meta.camZ) continue;
        const col = pt.x - snapshot.meta.camX;
        const row = pt.y - snapshot.meta.camY;
        if (col < 0 || col >= snapshot.viewCols || row < 0 || row >= snapshot.viewRows) continue;
        const cell = decodeSnapshotCell(snapshot, col, row);
        if ((cell.tileMeta & 0x01) === 0) continue;
        pushQuad(
          mapBatch,
          col * tw,
          row * th,
          tw,
          th,
          0x3d,
          railColor[0],
          railColor[1],
          railColor[2],
          railColor[3],
        );
        layerCounts.overlays += 1;
      }
      if (route.cartZ === snapshot.meta.camZ) {
        const cCol = route.cartX - snapshot.meta.camX;
        const cRow = route.cartY - snapshot.meta.camY;
        if (cCol >= 0 && cCol < snapshot.viewCols && cRow >= 0 && cRow < snapshot.viewRows) {
          const cell = decodeSnapshotCell(snapshot, cCol, cRow);
          if ((cell.tileMeta & 0x01) !== 0) {
            const cartColor: RgbaColor =
              route.cargoCount > 0 ? [255, 222, 82, 255] : [96, 228, 245, 255];
            pushQuad(
              mapBatch,
              cCol * tw,
              cRow * th,
              tw,
              th,
              0xfe,
              cartColor[0],
              cartColor[1],
              cartColor[2],
              cartColor[3],
            );
            layerCounts.overlays += 1;
          }
        }
      }
    }
  }

  // Cursor highlight frame.
  const cx = ui.cursorX * tw;
  const cy = ui.cursorY * th;
  pushSolidRect(mapBatch, cx, cy, tw, 2, 238, 214, 96, 255);
  pushSolidRect(mapBatch, cx, cy + th - 2, tw, 2, 238, 214, 96, 255);
  layerCounts.overlays += 2;

  // Announcement / actor highlight box.
  if (
    (ui.highlightedEntityId !== null || ui.highlightedTile !== null) &&
    (ui.highlightUntilTick === 0 || snapshot.meta.tick <= ui.highlightUntilTick)
  ) {
    let hx: number | null = null;
    let hy: number | null = null;
    let hz: number | null = null;
    if (ui.highlightedEntityId !== null) {
      const targetUnit = snapshot.meta.units.find((u) => u.id === ui.highlightedEntityId);
      if (targetUnit !== undefined) {
        hx = targetUnit.x;
        hy = targetUnit.y;
        hz = targetUnit.z;
      } else {
        const targetBldg = snapshot.meta.buildings.find((b) => b.id === ui.highlightedEntityId);
        if (targetBldg !== undefined) {
          hx = targetBldg.originX;
          hy = targetBldg.originY;
          hz = targetBldg.originZ;
        }
      }
    }
    if (hx === null && ui.highlightedTile !== null) {
      hx = ui.highlightedTile.x;
      hy = ui.highlightedTile.y;
      hz = ui.highlightedTile.z;
    }
    if (hx !== null && hy !== null && hz === snapshot.meta.camZ) {
      const hCol = hx - snapshot.meta.camX;
      const hRow = hy - snapshot.meta.camY;
      if (hCol >= 0 && hCol < snapshot.viewCols && hRow >= 0 && hRow < snapshot.viewRows) {
        const px = hCol * tw;
        const py = hRow * th;
        pushSolidRect(mapBatch, px, py, tw, 2, 80, 255, 255, 255);
        pushSolidRect(mapBatch, px, py + th - 2, tw, 2, 80, 255, 255, 255);
        pushSolidRect(mapBatch, px, py, 2, th, 80, 255, 255, 255);
        pushSolidRect(mapBatch, px + tw - 2, py, 2, th, 80, 255, 255, 255);
        layerCounts.overlays += 4;
      }
    }
  }

  // LOOK mode tether highlight overlays linking cursor unit to relations & squad stations.
  const lookTetherSummaries: string[] = [];
  if (ui.mode === "LOOK") {
    const cursorInsp = inspectCursorTile(snapshot, ui.cursorX, ui.cursorY, raws);
    const cursorRevealed = (cursorInsp.cell.tileMeta & 0x01) !== 0;
    const focusUnitId = cursorRevealed ? cursorInsp.cell.topUnitId : 0;
    if (focusUnitId > 0) {
      const unitById = new Map<number, (typeof snapshot.meta.units)[number]>();
      for (const u of snapshot.meta.units) unitById.set(u.id, u);
      const drawTetherTo = (tx: number, ty: number, tz: number, color: RgbaColor): void => {
        if (tz !== snapshot.meta.camZ) return;
        const fx = cursorInsp.worldX;
        const fy = cursorInsp.worldY;
        const steps = Math.max(1, Math.max(Math.abs(tx - fx), Math.abs(ty - fy)));
        for (let s = 1; s <= steps; s++) {
          const sx = Math.round(fx + ((tx - fx) * s) / steps) - snapshot.meta.camX;
          const sy = Math.round(fy + ((ty - fy) * s) / steps) - snapshot.meta.camY;
          if (sx < 0 || sx >= snapshot.viewCols || sy < 0 || sy >= snapshot.viewRows) continue;
          const isEnd = s === steps;
          pushSolidRect(
            mapBatch,
            sx * tw + (isEnd ? 1 : Math.floor(tw / 2) - 2),
            sy * th + (isEnd ? 1 : Math.floor(th / 2) - 2),
            isEnd ? tw - 2 : 4,
            isEnd ? th - 2 : 4,
            color[0],
            color[1],
            color[2],
            isEnd ? 115 : 220,
          );
          layerCounts.overlays += 1;
        }
      };

      for (const rel of snapshot.meta.relations) {
        if (
          rel.actorUnitId !== focusUnitId &&
          !(rel.targetKind === "UNIT" && rel.targetUnitId === focusUnitId)
        ) {
          continue;
        }
        if (rel.targetKind === "UNIT") {
          const otherId = rel.actorUnitId === focusUnitId ? rel.targetUnitId : rel.actorUnitId;
          const other = unitById.get(otherId);
          if (other !== undefined) {
            drawTetherTo(other.x, other.y, other.z, [80, 220, 240, 255]);
          }
          lookTetherSummaries.push(`${rel.kind}: #${rel.actorUnitId}->#${rel.targetUnitId}`);
        } else {
          lookTetherSummaries.push(`${rel.kind}: #${rel.actorUnitId}->ROLE`);
        }
        if (rel.watchX !== null && rel.watchY !== null && rel.watchZ !== null) {
          drawTetherTo(rel.watchX, rel.watchY, rel.watchZ, [240, 200, 70, 255]);
        }
      }
      for (const sq of snapshot.meta.squads) {
        if (!sq.memberIds.includes(focusUnitId)) continue;
        if (sq.stationX !== null && sq.stationY !== null && sq.stationZ !== null) {
          drawTetherTo(sq.stationX, sq.stationY, sq.stationZ, [120, 240, 120, 255]);
          lookTetherSummaries.push(`Squad ${sq.name} (${sq.leash})`);
        }
      }
    }
  }

  // --- Right 9x18 UI Sidebar (or full-window Therapist / Treasury / Civ / Relations modal) ---
  const bg = pal(tileset, 0);
  const fg = pal(tileset, 15);
  const dim = pal(tileset, 7);
  const hi = pal(tileset, 14);
  const cyan = pal(tileset, 11);

  if (ui.mode === "MAIN_MENU") {
    pushSolidRect(uiBatch, 0, 0, totalWidthPx, totalHeightPx, bg[0], bg[1], bg[2], 252);
    const mLine = (rowIdx: number, text: string, color: RgbaColor = fg, col = 6): void => {
      if (uh * (rowIdx + 1) > totalHeightPx - uh) return;
      drawText(uiBatch, text, uw * col, uh * rowIdx, uw, uh, color);
    };
    mLine(2, "================================================", hi);
    mLine(3, "       A D I T   -   3D Colony Simulation       ", hi);
    mLine(4, "================================================", hi);
    mLine(5, "  Clean-room CP437 18x18 / 9x18  |  SDL3 Engine ", cyan);

    const latest = ui.saveSlots[0];
    const firstLabel = ui.hasActiveWorld
      ? "Resume Active Fortress"
      : latest !== undefined
        ? `Continue Latest (${latest.name})`
        : "Quick Embark (Default Seed)";
    const items = [
      firstLabel,
      "New Fortress (Worldgen Options)",
      `Load Saved Fortress (${ui.saveSlots.length} found)`,
      "Toggle Fullscreen (F11 / Alt+Enter)",
      "Quit",
    ];
    for (let i = 0; i < items.length; i++) {
      const selected = i === ui.menuCursor;
      mLine(8 + i * 2, `${selected ? ">>" : "  "} ${items[i] ?? ""}`, selected ? hi : fg, 8);
    }

    mLine(20, "Controls:", cyan);
    mLine(21, "  Arrows / hjkl : Move cursor & pan map edge", dim);
    mLine(22, "  Shift+Arrows  : Fast pan camera (8 tiles)", dim);
    mLine(23, "  < / > / Wheel : Go up / down Z-levels", dim);
    mLine(24, "  Space / S     : Pause / Quick Save", dim);
    mLine(25, "  F11 / Alt+Ent : Toggle Fullscreen  |  Esc: Menu", dim);
    if (ui.statusMessage.length > 0 && ui.statusMessage !== "Ready") {
      mLine(27, `Status: ${ui.statusMessage}`, hi);
    }
    drawText(uiBatch, formatKeybindHintBar(ui), uw * 2, totalHeightPx - uh - 2, uw, uh, cyan);
    layerCounts.ui = uiBatch.quadCount;
  } else if (ui.mode === "NEW_GAME") {
    pushSolidRect(uiBatch, 0, 0, totalWidthPx, totalHeightPx, bg[0], bg[1], bg[2], 252);
    const nLine = (rowIdx: number, text: string, color: RgbaColor = fg, col = 6): void => {
      if (uh * (rowIdx + 1) > totalHeightPx - uh) return;
      drawText(uiBatch, text, uw * col, uh * rowIdx, uw, uh, color);
    };
    nLine(2, "NEW FORTRESS  -  WORLDGEN & EMBARK SETUP", hi);
    nLine(3, "------------------------------------------------", dim);
    const rows = [
      `World Seed   : [${ui.newGame.seedText}_]  (Tab: Randomize, Type: Edit)`,
      `Map Depth    : < ${ui.newGame.depth === 96 ? "64x64x96 (96-Z Stack: Caverns + Magma + Hell)" : "64x64x64 (Classic Compact Embark)"} >`,
      `Aquifer      : < ${ui.newGame.aquifer ? "ON (Light/Heavy Aquifer Layer)" : "OFF (Dry Strata)"} >`,
      `Dwarves      : < ${ui.newGame.dwarfCount} Starting Citizens >`,
      "[ EMBARK NOW ]",
      "[ CHOOSE EMBARK SITE (World Map) ]",
    ];
    for (let i = 0; i < rows.length; i++) {
      const selected = i === ui.menuCursor;
      nLine(6 + i * 2, `${selected ? ">>" : "  "} ${rows[i] ?? ""}`, selected ? hi : fg, 6);
    }
    nLine(19, "Worldgen Summary:", cyan);
    nLine(20, "  - Generates 40-node regional civ graph + deterministic 3D embark", dim);
    nLine(21, "  - Strata: Soil, Sedimentary, Flux, Igneous, Ores, Brook, Caverns", dim);
    nLine(22, "  - 96-Z mode adds sealed Aquifer, 2 Caverns, Magma Sea, & Hell", dim);
    drawText(uiBatch, formatKeybindHintBar(ui), uw * 2, totalHeightPx - uh - 2, uw, uh, cyan);
    layerCounts.ui = uiBatch.quadCount;
  } else if (ui.mode === "EMBARK_PICKER") {
    pushSolidRect(uiBatch, 0, 0, totalWidthPx, totalHeightPx, bg[0], bg[1], bg[2], 252);
    const eLine = (rowIdx: number, text: string, color: RgbaColor = fg, col = 4): void => {
      if (uh * (rowIdx + 1) > totalHeightPx - uh) return;
      drawText(uiBatch, text, uw * col, uh * rowIdx, uw, uh, color);
    };
    eLine(2, `EMBARK SITE PICKER  (Seed: ${ui.newGame.seedText})`, hi);
    eLine(3, "--------------------------------------------------------------", dim);
    if (ui.embarkSites.length === 0) {
      eLine(6, "  Loading regional world-map sites...", dim);
    } else {
      const maxVisible = 12;
      const startIdx = Math.max(
        0,
        Math.min(
          ui.embarkSiteCursor - Math.floor(maxVisible / 2),
          Math.max(0, ui.embarkSites.length - maxVisible),
        ),
      );
      for (let i = 0; i < Math.min(maxVisible, ui.embarkSites.length - startIdx); i++) {
        const idx = startIdx + i;
        const s = ui.embarkSites[idx];
        if (s === undefined) continue;
        const selected = idx === ui.embarkSiteCursor;
        eLine(
          5 + i,
          `${selected ? ">>" : "  "} #${s.nodeId} ${s.name.padEnd(20, " ")} [${s.biome}] Elev:${s.elevation} Water:${s.waterFeature}`,
          selected ? hi : fg,
        );
      }
      const sel = ui.embarkSites[ui.embarkSiteCursor];
      if (sel !== undefined) {
        eLine(
          19,
          `Selected Site: ${sel.name} (#${sel.nodeId})  Coords:(${sel.mapX},${sel.mapY})`,
          cyan,
        );
        eLine(20, `  Biome     : ${sel.biome}    Elevation: ${sel.elevation}m`, fg);
        eLine(
          21,
          `  Water     : ${sel.waterFeature}    Aquifer: ${sel.aquiferPresence ? "PRESENT" : "NONE"}`,
          fg,
        );
        const neighborText =
          sel.neighbors.length > 0
            ? sel.neighbors.slice(0, 4).map(formatEmbarkSiteNeighbor).join(", ")
            : "None";
        eLine(22, `  Neighbors : ${neighborText}`, dim);
      }
    }
    drawText(uiBatch, formatKeybindHintBar(ui), uw * 2, totalHeightPx - uh - 2, uw, uh, cyan);
    layerCounts.ui = uiBatch.quadCount;
  } else if (ui.mode === "LOAD_GAME") {
    pushSolidRect(uiBatch, 0, 0, totalWidthPx, totalHeightPx, bg[0], bg[1], bg[2], 248);
    const lLine = (rowIdx: number, text: string, color: RgbaColor = fg, col = 6): void => {
      if (uh * (rowIdx + 1) > totalHeightPx - uh) return;
      drawText(uiBatch, text, uw * col, uh * rowIdx, uw, uh, color);
    };
    lLine(2, "LOAD SAVED FORTRESS", hi);
    lLine(3, "------------------------------------------------", dim);
    if (ui.saveSlots.length === 0) {
      lLine(6, "  (No saved fortresses found yet. Press S in-game to save.)", dim);
    } else {
      for (let i = 0; i < Math.min(ui.saveSlots.length, 18); i++) {
        const slot = ui.saveSlots[i];
        if (slot === undefined) continue;
        const selected = i === ui.loadCursor;
        lLine(
          5 + i,
          `${selected ? ">>" : "  "} ${slot.name.padEnd(28, " ")} ${slot.modifiedLabel}  (${slot.sizeKb} KB)`,
          selected ? hi : fg,
          6,
        );
      }
    }
    drawText(uiBatch, formatKeybindHintBar(ui), uw * 2, totalHeightPx - uh - 2, uw, uh, cyan);
    layerCounts.ui = uiBatch.quadCount;
  } else if (ui.mode === "PAUSE_MENU") {
    pushSolidRect(uiBatch, 0, 0, totalWidthPx, totalHeightPx, bg[0], bg[1], bg[2], 220);
    const pLine = (rowIdx: number, text: string, color: RgbaColor = fg, col = 10): void => {
      if (uh * (rowIdx + 1) > totalHeightPx - uh) return;
      drawText(uiBatch, text, uw * col, uh * rowIdx, uw, uh, color);
    };
    pLine(4, "===========  PAUSED  ===========", hi);
    const pItems = [
      "Resume Fortress",
      "Save Fortress",
      "Load Fortress",
      "Toggle Fullscreen (F11)",
      "Return to Main Menu",
      "Quit Adit",
    ];
    for (let i = 0; i < pItems.length; i++) {
      const selected = i === ui.menuCursor;
      pLine(7 + i * 2, `${selected ? ">>" : "  "} ${pItems[i] ?? ""}`, selected ? hi : fg, 12);
    }
    pLine(21, `Status: ${ui.statusMessage}`, dim, 10);
    drawText(uiBatch, formatKeybindHintBar(ui), uw * 2, totalHeightPx - uh - 2, uw, uh, cyan);
    layerCounts.ui = uiBatch.quadCount;
  } else if (ui.mode === "RELATIONS") {
    pushSolidRect(uiBatch, 0, 0, totalWidthPx, totalHeightPx, bg[0], bg[1], bg[2], 246);
    const rLine = (rowIdx: number, text: string, color: RgbaColor = fg): void => {
      if (uh * (rowIdx + 1) > totalHeightPx - uh) return;
      drawText(uiBatch, text, uw * 2, uh * rowIdx, uw, uh, color);
    };
    const selKind = RELATION_KINDS[ui.relationKindIndex] ?? "ESCORT";
    rLine(1, "ADIT STANDING AGENT RELATIONS", hi);
    rLine(2, `Add Kind (h/l): [${selKind}]   (a:Add  x:Remove  j/k:Select)`, cyan);
    if (snapshot.meta.relations.length === 0) {
      rLine(4, "  (No active standing relations)", dim);
    } else {
      for (let i = 0; i < Math.min(snapshot.meta.relations.length, 24); i++) {
        const rel = snapshot.meta.relations[i];
        if (rel === undefined) continue;
        const selected = i === ui.relationsCursor;
        const targetLabel =
          rel.targetKind === "UNIT"
            ? `Unit #${rel.targetUnitId}`
            : `ROLE(bits=${rel.targetLaborBit}, Z:${rel.targetZMin}..${rel.targetZMax})`;
        const sqPart = rel.alertSquadId > 0 ? ` Squad:#${rel.alertSquadId}` : "";
        rLine(
          4 + i,
          `${selected ? ">" : " "} #${rel.id} ${rel.kind} Actor:#${rel.actorUnitId} -> ${targetLabel} [Leash:${rel.leashTiles}${sqPart}]`,
          selected ? hi : fg,
        );
      }
    }
    drawText(uiBatch, formatKeybindHintBar(ui), uw, totalHeightPx - uh - 2, uw, uh, cyan);
    layerCounts.ui = uiBatch.quadCount;
  } else if (ui.mode === "THERAPIST") {
    pushSolidRect(uiBatch, 0, 0, totalWidthPx, totalHeightPx, bg[0], bg[1], bg[2], 245);
    drawText(
      uiBatch,
      `ADIT THERAPIST MATRIX  Sort:${ui.therapistSortBy}  (Enter:Apply L:Lock Space:Toggle)`,
      uw,
      uh * 0.5,
      uw,
      uh,
      hi,
    );
    const header = `UNIT   LK ${ALL_LABOR_TAGS.map((t) => t.slice(0, 3)).join(" ")}`;
    drawText(uiBatch, header, uw, uh * 2, uw, uh, cyan);
    const citizens = snapshot.meta.units.filter((u) => u.faction === 0);
    const sorted =
      ui.therapistSortBy === "SKILL"
        ? [...citizens].sort(
            (a, b) =>
              (b.skills[ui.therapistCol] ?? 0) - (a.skills[ui.therapistCol] ?? 0) || a.id - b.id,
          )
        : [...citizens].sort((a, b) => a.id - b.id);
    const maxRows = Math.min(sorted.length, Math.floor((totalHeightPx - uh * 5) / uh));
    for (let r = 0; r < maxRows; r++) {
      const u = sorted[r];
      if (u === undefined) continue;
      const draft = ui.therapistDrafts.get(u.id);
      const mask = draft?.laborMask ?? u.laborMask;
      const lock = (draft?.onlyAssignedLabors ?? u.onlyAssignedLabors) ? "*" : " ";
      const cells = ALL_LABOR_TAGS.map((tag, cIdx) => {
        const on = (mask & LABOR_BIT_BY_TAG[tag]) !== 0;
        const mark = on ? "[X]" : "[ ]";
        return r === ui.therapistRow && cIdx === ui.therapistCol ? `>${mark.slice(1, 2)}<` : mark;
      }).join(" ");
      drawText(
        uiBatch,
        `#${String(u.id).padEnd(4)} ${lock}  ${cells}`,
        uw,
        uh * (3 + r),
        uw,
        uh,
        r === ui.therapistRow ? hi : fg,
      );
    }
    drawText(uiBatch, formatKeybindHintBar(ui), uw, totalHeightPx - uh - 2, uw, uh, cyan);
    layerCounts.ui = uiBatch.quadCount;
  } else if (ui.mode === "TREASURY") {
    pushSolidRect(uiBatch, 0, 0, totalWidthPx, totalHeightPx, bg[0], bg[1], bg[2], 245);
    const econ = snapshot.meta.economy;
    const tLine = (rowIdx: number, text: string, color: RgbaColor = fg): void => {
      drawText(uiBatch, text, uw * 2, uh * rowIdx, uw, uh, color);
    };
    tLine(1, "ADIT FORTRESS TREASURY & ECONOMY LEDGER", hi);
    tLine(
      3,
      `Treasury: ${econ.fortressTreasury} cr   Vault Coins: ${econ.vaultCoinCount}   Renown: ${econ.fortressRenown}   Artifacts: ${snapshot.meta.artifactCount}`,
      cyan,
    );
    tLine(
      4,
      `Sales Tax Collected: ${econ.salesTaxCollected} cr   Rent Collected: ${econ.rentCollected} cr   Coin-Haul Jobs: ${econ.coinHaulJobsCount}`,
      fg,
    );
    tLine(
      5,
      `Citizen Wealth: total=${econ.totalCitizenWealth} cr  min=${econ.minWallet}  median=${econ.medianWallet}  max=${econ.maxWallet}  zero-wallet=${econ.zeroWalletCount}`,
      fg,
    );
    tLine(
      6,
      `Private Bedrooms: ${econ.occupiedBedrooms}/${econ.totalBedrooms} occupied (${econ.vacantBedrooms} vacant)   Avg Weekly Rent: ${econ.avgBedroomRent} cr`,
      fg,
    );
    const policyRows: readonly string[] = [
      `Economy Active:      [${econ.enabled ? "ENABLED" : "DISABLED"}]  (Auto >= ${econ.autoActivateMinPop} pop: ${econ.autoActivate ? "ON" : "OFF"})`,
      `Basic Labor Wage:    ${econ.basicWage} cr / job`,
      `Skilled Labor Wage:  ${econ.skilledWage} cr / job`,
      `Expert Labor Wage:   ${econ.expertWage} cr / job`,
      `Market Sales Tax:    ${(econ.salesTaxBps / 100).toFixed(1)}% (${econ.salesTaxBps} bps)`,
      `Bedroom Rent Tax:    ${(econ.rentTaxBps / 100).toFixed(1)}% (${econ.rentTaxBps} bps)`,
      `Noble Stipend:       ${econ.nobleStipend} cr / week`,
      `Soldier Stipend:     ${econ.soldierStipend} cr / week`,
    ];
    tLine(8, "--- POLICY CONTROLS ---", hi);
    for (let r = 0; r < policyRows.length; r++) {
      const label = policyRows[r];
      if (label === undefined) continue;
      const selected = r === ui.treasuryCursor;
      tLine(9 + r, `${selected ? ">" : " "} ${label}`, selected ? hi : fg);
    }
    drawText(uiBatch, formatKeybindHintBar(ui), uw, totalHeightPx - uh - 2, uw, uh, cyan);
    layerCounts.ui = uiBatch.quadCount;
  } else if (ui.mode === "CIV_MAP") {
    pushSolidRect(uiBatch, 0, 0, totalWidthPx, totalHeightPx, bg[0], bg[1], bg[2], 248);
    const civ = snapshot.meta.civ;
    const cLine = (rowIdx: number, text: string, color: RgbaColor = fg): void => {
      if (uh * (rowIdx + 1) > totalHeightPx - uh) return;
      drawText(uiBatch, text, uw * 2, uh * rowIdx, uw, uh, color);
    };
    const maxCols = Math.max(40, Math.floor(totalWidthPx / uw) - 4);
    if (civ === undefined) {
      cLine(1, "ADIT REGIONAL WORLD MAP  [Offline / Initializing]", hi);
      cLine(3, "Waiting for macro-world-worker snapshot...", dim);
    } else {
      cLine(
        1,
        `ADIT REGIONAL MAP  Day:${civ.day} (${civ.season})  View:${ui.civSubView}  Caravans:${civ.caravanCount} Armies:${civ.armyCount} Rumors:${civ.rumorCount}`,
        hi,
      );
      const latestWarn = civ.beaconWarnings[civ.beaconWarnings.length - 1];
      if (latestWarn !== undefined) {
        cLine(
          2,
          `[BEACON WARNING] Siege #${latestWarn.armyId} Faction:${latestWarn.factionId} ETA:${latestWarn.etaDays}d Troops:${latestWarn.troopCount} Gear:${latestWarn.weaponTier} Armor:${latestWarn.armorCoveragePct}%`,
          pal(tileset, 12),
        );
      }

      if (ui.civSubView === "MAP") {
        // Draw compact ASCII node/edge graph on a 44x16 projection.
        const mapW = 44;
        const mapH = 16;
        const grid: string[][] = [];
        for (let y = 0; y < mapH; y++) {
          grid.push(new Array<string>(mapW).fill(" "));
        }
        const project = (mx: number, my: number): { x: number; y: number } => ({
          x: Math.max(0, Math.min(mapW - 1, Math.floor((mx / 44) * mapW))),
          y: Math.max(0, Math.min(mapH - 1, Math.floor((my / 24) * mapH))),
        });
        const byId = new Map<number, (typeof civ.nodes)[number]>();
        for (const n of civ.nodes) byId.set(n.id, n);

        // Plot edges using dots/dashes/X for cut bridges.
        for (const e of civ.edges) {
          const a = byId.get(e.fromNodeId);
          const b = byId.get(e.toNodeId);
          if (a === undefined || b === undefined) continue;
          const pa = project(a.mapX, a.mapY);
          const pb = project(b.mapX, b.mapY);
          const steps = Math.max(Math.abs(pb.x - pa.x), Math.abs(pb.y - pa.y));
          for (let s = 1; s < steps; s++) {
            const px = Math.round(pa.x + ((pb.x - pa.x) * s) / steps);
            const py = Math.round(pa.y + ((pb.y - pa.y) * s) / steps);
            const row = grid[py];
            if (row !== undefined && row[px] === " ") {
              row[px] = e.bridgeCut ? "x" : e.roadLevel > 0 ? "=" : e.winterImpassable ? "~" : ".";
            }
          }
        }
        // Plot node glyphs.
        const selNode = civ.nodes[Math.min(Math.max(0, ui.civNodeCursor), civ.nodes.length - 1)];
        for (const n of civ.nodes) {
          const p = project(n.mapX, n.mapY);
          const row = grid[p.y];
          if (row === undefined) continue;
          if (selNode !== undefined && n.id === selNode.id) {
            row[p.x] = "@";
          } else if (n.id === civ.fortressNodeId) {
            row[p.x] = "*";
          } else if (n.knownKind === 5) {
            row[p.x] = "G";
          } else if (n.knownKind === 4) {
            row[p.x] = "E";
          } else if (n.knownKind === 3) {
            row[p.x] = "H";
          } else if (n.knownKind === 2) {
            row[p.x] = "M";
          } else if (n.knownKind >= 9 && n.knownKind <= 12) {
            row[p.x] = "V";
          } else if (n.knownKind === 6) {
            row[p.x] = "r";
          } else {
            row[p.x] = "o";
          }
        }

        const startRow = latestWarn !== undefined ? 4 : 3;
        cLine(startRow, `+${"-".repeat(mapW)}+`, dim);
        for (let y = 0; y < mapH; y++) {
          const rowText = (grid[y] ?? []).join("");
          cLine(startRow + 1 + y, `|${rowText}|`, fg);
        }
        cLine(startRow + 1 + mapH, `+${"-".repeat(mapW)}+`, dim);

        if (selNode !== undefined) {
          const banner = formatCivNodeInspectionBanner(selNode).slice(0, maxCols);
          cLine(startRow + mapH + 2, banner, selNode.stalenessDays > 0 ? hi : cyan);
          const p = selNode.prices;
          cLine(
            startRow + mapH + 3,
            `Prices: IRON:${p.IRON} GRAIN:${p.GRAIN} TIMBER:${p.TIMBER} CRAFTS:${p.CRAFTS} LUXURY:${p.LUXURY} WEAPONS:${p.WEAPONS}  Beacon:${selNode.beaconLevel}`,
            fg,
          );
          cLine(
            startRow + mapH + 4,
            `OutpostKind[1-4]: ${CIV_OUTPOST_KINDS[ui.civOutpostKindIndex] ?? "LOGGING"}  (s:Scout i:Interdict x:CutBridge o:Outpost r:Road n:Canal b:Beacon)`,
            dim,
          );
        }
      } else if (ui.civSubView === "DIPLOMACY") {
        const treatyKind = CIV_TREATY_KINDS[ui.civTreatyKindIndex] ?? "OPEN_TRADE";
        cLine(
          3,
          `--- DIPLOMACY  Selected Treaty: [${treatyKind}] (h/l:Cycle Enter:Propose y:Accept x:Cancel) ---`,
          hi,
        );
        for (let fi = 0; fi < civ.diplomacy.length; fi++) {
          const d = civ.diplomacy[fi];
          if (d === undefined) continue;
          const selected = fi === ui.civFactionCursor;
          cLine(
            5 + fi * 3,
            `${selected ? ">" : " "} ${d.factionName.padEnd(7)} Attitude:${d.attitude >= 0 ? "+" : ""}${d.attitude}  Treaties:${d.treaties.map((t) => t.kind).join(",") || "none"}  Proposals:${d.proposals.length}`,
            selected ? hi : fg,
          );
          const modSummary = d.modifiers
            .map((m) => `${m.label}(${m.delta >= 0 ? "+" : ""}${m.delta})`)
            .join(" ");
          cLine(6 + fi * 3, `   Modifiers: ${modSummary || "none"}`.slice(0, maxCols), dim);
        }
      } else {
        cLine(3, "--- ACTIVE EXPEDITIONS & RECENT WORLD HISTORY ---", hi);
        if (civ.expeditions.length === 0) {
          cLine(4, "  (No active expeditions)", dim);
        } else {
          for (let i = 0; i < Math.min(civ.expeditions.length, 6); i++) {
            const ex = civ.expeditions[i];
            if (ex === undefined) continue;
            cLine(
              4 + i,
              `  #${ex.id} ${ex.mission} -> Node #${ex.targetNodeId} Squad:${ex.squadSize} ${ex.outbound ? "OUT" : "RET"} ETA:${ex.daysRemaining}d`,
              fg,
            );
          }
        }
        cLine(11, "--- RECENT HISTORY ---", hi);
        for (let i = 0; i < Math.min(civ.recentHistory.length, 8); i++) {
          const h = civ.recentHistory[i];
          if (h === undefined) continue;
          cLine(12 + i, `  D${h.day} [${h.category}] ${h.summary}`.slice(0, maxCols), dim);
        }
      }
    }
    drawText(uiBatch, formatKeybindHintBar(ui), uw, totalHeightPx - uh - 2, uw, uh, cyan);
    layerCounts.ui = uiBatch.quadCount;
  } else if (ui.mode === "ANNOUNCEMENTS") {
    pushSolidRect(uiBatch, 0, 0, totalWidthPx, totalHeightPx, bg[0], bg[1], bg[2], 246);
    const maxCols = Math.max(40, Math.floor(totalWidthPx / uw) - 2);
    const aLine = (rowIdx: number, text: string, color: RgbaColor = fg): void => {
      if (uh * (rowIdx + 1) > totalHeightPx - uh * 2) return;
      drawText(uiBatch, text.slice(0, maxCols), uw, uh * rowIdx, uw, uh, color);
    };
    aLine(
      0,
      `ANNOUNCEMENTS LOG  (${snapshot.meta.announcements.length} entries)  ${formatCalendarHeader(snapshot.meta.calendar)}`,
      hi,
    );
    const sevById = new Map<string, "INFO" | "WARN" | "ALERT">();
    for (const entry of snapshot.meta.announcements) {
      sevById.set(String(entry.id), entry.severity);
    }
    const startRow = 2;
    if (ui.activeList !== null) {
      if (ui.activeList.filtering || ui.activeList.filterQuery.length > 0) {
        aLine(1, `Filter: /${ui.activeList.filterQuery}`, cyan);
      }
      const filtered = getFilteredItems(ui.activeList);
      if (filtered.length === 0) {
        aLine(startRow, "(No announcements yet)", dim);
      } else {
        const maxRows = Math.max(4, Math.floor((totalHeightPx - uh * 4) / uh));
        const offset = Math.max(0, ui.activeList.cursor - maxRows + 1);
        for (let i = 0; i < Math.min(filtered.length - offset, maxRows); i++) {
          const item = filtered[offset + i];
          if (item === undefined) continue;
          const selected = offset + i === ui.activeList.cursor;
          const sev = sevById.get(item.id) ?? "INFO";
          const col = selected
            ? hi
            : sev === "ALERT"
              ? pal(tileset, 12)
              : sev === "WARN"
                ? pal(tileset, 14)
                : fg;
          aLine(startRow + i, `${selected ? ">" : " "} [${sev}] ${item.label}`, col);
        }
      }
    } else {
      const reversed = [...snapshot.meta.announcements].reverse();
      if (reversed.length === 0) {
        aLine(startRow, "(No announcements yet)", dim);
      } else {
        for (let i = 0; i < reversed.length; i++) {
          const entry = reversed[i];
          if (entry === undefined) continue;
          const col =
            entry.severity === "ALERT"
              ? pal(tileset, 12)
              : entry.severity === "WARN"
                ? pal(tileset, 14)
                : fg;
          aLine(startRow + i, `  [${entry.severity}] ${formatAnnouncementLine(entry)}`, col);
        }
      }
    }
    drawText(uiBatch, formatKeybindHintBar(ui), uw, totalHeightPx - uh - 2, uw, uh, cyan);
    layerCounts.ui = uiBatch.quadCount;
  } else if (ui.mode === "TRADE") {
    pushSolidRect(uiBatch, 0, 0, totalWidthPx, totalHeightPx, 16, 18, 26, 255);
    const ledger = snapshot.meta.tradeLedger;
    const halfX = Math.floor(totalWidthPx / 2);
    const tLine = (x: number, row: number, text: string, color: RgbaColor = fg): void => {
      const y = row * uh;
      if (y + uh * 2 > totalHeightPx) return;
      drawText(uiBatch, text, x, y, uw, uh, color);
    };
    tLine(
      uw,
      0,
      `TRADE ZONE LEDGER  Treasury:${ledger?.treasury ?? 0}c  Credit:${ledger?.creditBalance ?? 0}c  Appraisal:${ledger?.brokerAppraisalSkill ?? 0}  Mode:${ui.tradeSettleMode}`,
      hi,
    );
    tLine(
      uw,
      2,
      `${ui.paneIndex === 0 ? "> " : "  "}EXPORTS (FOR_EXPORT Stockpiles)`,
      ui.paneIndex === 0 ? cyan : dim,
    );
    tLine(
      halfX + uw,
      2,
      `${ui.paneIndex === 1 ? "> " : "  "}CARAVAN OFFERS (${ledger?.activeCaravans.length ?? 0} active)`,
      ui.paneIndex === 1 ? cyan : dim,
    );
    const leftItems = ui.tradeExportList !== null ? getFilteredItems(ui.tradeExportList) : [];
    for (let i = 0; i < Math.min(20, leftItems.length); i++) {
      const it = leftItems[i];
      if (it === undefined) continue;
      const marked = ui.tradeSelectedExportIds.has(Number.parseInt(it.id, 10)) ? "[x]" : "[ ]";
      const cur = ui.paneIndex === 0 && ui.tradeExportList?.cursor === i;
      tLine(uw, 4 + i, `${cur ? ">" : " "} ${marked} ${it.label}`, cur ? hi : fg);
    }
    const rightItems = ui.tradeImportList !== null ? getFilteredItems(ui.tradeImportList) : [];
    for (let i = 0; i < Math.min(20, rightItems.length); i++) {
      const it = rightItems[i];
      if (it === undefined) continue;
      const marked = ui.tradeSelectedImportCodes.has(it.id) ? "[x]" : "[ ]";
      const cur = ui.paneIndex === 1 && ui.tradeImportList?.cursor === i;
      tLine(halfX + uw, 4 + i, `${cur ? ">" : " "} ${marked} ${it.label}`, cur ? hi : fg);
    }
    drawText(uiBatch, formatKeybindHintBar(ui), uw, totalHeightPx - uh - 2, uw, uh, cyan);
    layerCounts.ui = uiBatch.quadCount;
  } else {
    pushSolidRect(uiBatch, mapWidthPx, 0, sidebarWidthPx, totalHeightPx, 20, 22, 30, 255);
    const sx = mapWidthPx + uw;
    const hasTicker = snapshot.meta.announcements.length > 0 && snapshot.meta.zWatches.length === 0;
    const tickerTopY = totalHeightPx - uh * 5 - 2;
    const maxLineBottomY = hasTicker ? tickerTopY : totalHeightPx - uh * 2;
    let rowY = 0;
    const line = (text: string, color: RgbaColor = fg): void => {
      if (rowY + uh > maxLineBottomY) return;
      drawText(uiBatch, text.slice(0, SIDEBAR_UI_COLS - 2), sx, rowY, uw, uh, color);
      rowY += uh;
    };

    const coreStocks = summarizeCoreStocks(snapshot.meta.stocks);
    const weatherTag = weather === "RAIN" ? "[RAIN]" : weather === "SNOW" ? "[SNOW]" : "";
    const speedBadge = formatSpeedBadge(ui, snapshot.meta.paused);
    line(
      `ADIT ${formatCalendarHeader(snapshot.meta.calendar)}${weatherTag ? ` ${weatherTag}` : ""} Z:${snapshot.meta.camZ}`,
      hi,
    );
    line(
      `T:${snapshot.meta.tick} U:${snapshot.meta.unitCount} Idle:${snapshot.meta.idleUnitCount} ${speedBadge}`,
      snapshot.meta.paused ? hi : dim,
    );
    const autoPauseReason = snapshot.meta.autoPausedReason ?? ui.autoPausedReason;
    if (snapshot.meta.paused && autoPauseReason !== null && autoPauseReason !== undefined) {
      line(`Auto-Pause: ${autoPauseReason}`, [255, 112, 72, 255]);
    }
    line(
      `Drk:${coreStocks.drink} Fd:${coreStocks.food} Wd:${coreStocks.wood} Stn:${coreStocks.stone}`,
      fg,
    );
    line(`Mode:${ui.mode}  Desig:${snapshot.meta.designatedCount}`, cyan);
    if (activeBreaches.length > 0) {
      line(`Breaches: ${activeBreaches.length} ACTIVE`, [255, 96, 64, 255]);
    }
    const haz = snapshot.meta.hazardSummary;
    if (
      haz !== undefined &&
      (haz.activeGasTiles > 0 ||
        haz.stressedRoofTiles > 0 ||
        haz.seepingTiles > 0 ||
        haz.foulLiquidTiles > 0)
    ) {
      line(
        `Hazards: Gas:${haz.activeGasTiles} Str:${haz.stressedRoofTiles} Seep:${haz.seepingTiles} Foul:${haz.foulLiquidTiles}`,
        [255, 148, 64, 255],
      );
    }
    if (minecartRoutes !== undefined && minecartRoutes.length > 0) {
      let totalDeliv = 0;
      for (const r of minecartRoutes) {
        totalDeliv += r.totalDelivered;
      }
      line(`Freight: ${minecartRoutes.length} routes (${totalDeliv} deliv)`, cyan);
    }

    const insp = inspectCursorTile(snapshot, ui.cursorX, ui.cursorY, raws);
    line(`Look: ${insp.summary}`, fg);
    for (const ts of lookTetherSummaries.slice(0, 4)) {
      line(`  Tether: ${ts}`, cyan);
    }
    line(`Msg: ${ui.statusMessage}`, dim);
    rowY += Math.floor(uh / 2);

    if (ui.mode === "QUERY" && insp.cell.buildingId > 0) {
      const b = snapshot.meta.buildings.find((it) => it.id === insp.cell.buildingId);
      if (b !== undefined) {
        const wsId = raws.workshopTypeIdByCode[b.workshopCode];
        const wsName =
          wsId !== undefined
            ? (raws.workshopTypesById[wsId]?.name ?? b.workshopCode)
            : b.workshopCode;
        line(`--- ${wsName} (${b.userSuspended ? "SUSP" : "ACTIVE"}) ---`, hi);
        if (b.queuedReactions.length === 0) {
          line("  Queue: (empty - press a/r)", dim);
        } else {
          for (let qi = 0; qi < Math.min(b.queuedReactions.length, 6); qi++) {
            const qr = b.queuedReactions[qi];
            if (qr === undefined) continue;
            const flags = `${qr.repeat ? " [R]" : ""}${qr.workOrderId > 0 ? ` WO#${qr.workOrderId}` : ""}`;
            line(`  ${qi + 1}. ${qr.reactionCode}${flags}`, fg);
          }
        }
      }
    }

    if (ui.mode === "JOBS") {
      line(
        ui.jobsCreatingOrder
          ? `New Order Batch: x${ui.workOrderBatchSize} (+/-)`
          : `Work Orders (m:New  Batch:x${ui.workOrderBatchSize})`,
        cyan,
      );
    }

    if (ui.mode === "LOOK") {
      const stallDiag = getCursorStallDiagnostic(snapshot);
      if (stallDiag !== null) {
        for (const dl of formatStallDiagnosticLines(stallDiag, SIDEBAR_UI_COLS - 2)) {
          line(dl, pal(tileset, 12));
        }
      }
      const stack = getLookStackEntries(snapshot, ui.cursorX, ui.cursorY, raws);
      if (stack.length > 0) {
        const idx = ((ui.lookStackIndex % stack.length) + stack.length) % stack.length;
        const entry = stack[idx];
        line(`Stack [${idx + 1}/${stack.length}] (Tab/,/.:Cycle)`, hi);
        if (entry !== undefined) {
          if (entry.kind === "UNIT") {
            for (const dl of formatUnitDetailLines(entry.unit)) {
              line(dl, fg);
            }
          } else if (entry.kind === "BUILDING") {
            line(
              `Bldg: ${entry.building.workshopCode} (${entry.building.userSuspended ? "SUSP" : "ACTIVE"}) Q:${entry.building.queueLength}`,
              fg,
            );
          } else if (entry.kind === "ITEM") {
            line(
              `Item: ${entry.item.itemCode} x${entry.item.count} Q:${entry.item.quality}${entry.item.reserved ? " [RES]" : ""}`,
              fg,
            );
          } else {
            line(`Flora: ${entry.label}`, pal(tileset, 10));
          }
        }
      }
    }

    if (ui.activeList !== null) {
      line(`--- ${ui.activeList.title} ---`, hi);
      if (ui.activeList.filtering || ui.activeList.filterQuery.length > 0) {
        line(`/${ui.activeList.filterQuery}`, cyan);
      }
      const filtered = getFilteredItems(ui.activeList);
      const maxVisible = ui.mode === "UNITS" ? 6 : 10;
      for (let i = 0; i < Math.min(filtered.length, maxVisible); i++) {
        const item = filtered[i];
        if (item === undefined) continue;
        const selected = i === ui.activeList.cursor;
        line(`${selected ? ">" : " "} ${item.label}`, selected ? hi : fg);
      }
    }

    if (ui.mode === "UNITS") {
      const targetId = ui.selectedUnitId ?? snapshot.meta.units[0]?.id ?? null;
      const focused =
        targetId !== null ? snapshot.meta.units.find((u) => u.id === targetId) : undefined;
      if (focused !== undefined) {
        line("--- Unit Details ---", cyan);
        for (const dl of formatUnitDetailLines(focused)) {
          line(dl, fg);
        }
      }
    }

    // Z-Watch PiP viewports (up to 2 x 20x20 ASCII inside sidebar).
    const zWatchStartRow = Math.max(rowY + uh, totalHeightPx - (ZWATCH_SIZE * 10 + uh * 3));
    for (let wi = 0; wi < snapshot.meta.zWatches.length; wi++) {
      const zw = snapshot.meta.zWatches[wi];
      const zCells = snapshot.zWatchCells[wi];
      if (zw === undefined || zCells === undefined) continue;
      const pipX = sx + wi * (ZWATCH_SIZE * 9 + 8);
      drawText(uiBatch, `Z-Watch Z:${zw.z}`, pipX, zWatchStartRow - uh, uw, uh, cyan);
      for (let ry = 0; ry < ZWATCH_SIZE; ry++) {
        for (let rx = 0; rx < ZWATCH_SIZE; rx++) {
          const w0 = zCells[(ry * ZWATCH_SIZE + rx) * 2] ?? 0;
          const w1 = zCells[(ry * ZWATCH_SIZE + rx) * 2 + 1] ?? 0;
          const zRevealed = (w0 & 0x20000) !== 0;
          if (!zRevealed) {
            pushQuad(uiBatch, pipX + rx * 6, zWatchStartRow + ry * 8, 6, 8, 0xb2, 22, 25, 34, 255);
            layerCounts.zWatch += 1;
            continue;
          }
          const shape = w0 & 0xff;
          const liquid = (w0 >>> 8) & 0x0f;
          const liquidKind = (w0 >>> 12) & 0x0f;
          const unitId = w1 & 0xffff;
          const ch =
            unitId > 0 ? 0x40 : liquid > 0 ? 0x7e : shape === 1 ? 0x23 : shape === 0 ? 0x20 : 0x2e;
          const c =
            unitId > 0
              ? hi
              : liquid > 0
                ? liquidKind === 2
                  ? pal(tileset, 12)
                  : pal(tileset, 9)
                : dim;
          pushQuad(
            uiBatch,
            pipX + rx * 6,
            zWatchStartRow + ry * 8,
            6,
            8,
            ch,
            c[0],
            c[1],
            c[2],
            255,
          );
          layerCounts.zWatch += 1;
        }
      }
    }

    // 3-line scrolling Announcement ticker above keybind bar.
    if (hasTicker) {
      drawText(
        uiBatch,
        (ui.tickerFocused
          ? "--- TICKER [Up/Dn Ent:Jump] ---"
          : "--- Announcements (a:Log T:Focus) ---"
        ).slice(0, SIDEBAR_UI_COLS - 2),
        sx,
        tickerTopY,
        uw,
        uh,
        ui.tickerFocused ? hi : dim,
      );
      const recent = snapshot.meta.announcements.slice(-3);
      for (let ai = 0; ai < recent.length; ai++) {
        const entry = recent[ai];
        if (entry === undefined) continue;
        const isSelected = ui.tickerFocused && ai === recent.length - 1 - ui.tickerCursor;
        const col = isSelected
          ? hi
          : entry.severity === "ALERT"
            ? pal(tileset, 12)
            : entry.severity === "WARN"
              ? pal(tileset, 14)
              : fg;
        const prefix = isSelected ? "> " : "";
        drawText(
          uiBatch,
          `${prefix}${entry.text}`.slice(0, SIDEBAR_UI_COLS - 2),
          sx,
          tickerTopY + uh * (ai + 1),
          uw,
          uh,
          col,
        );
      }
    }

    // Bottom keybind hint bar.
    drawText(
      uiBatch,
      formatKeybindHintBar(ui).slice(0, SIDEBAR_UI_COLS - 2),
      sx,
      totalHeightPx - uh - 2,
      uw,
      uh,
      cyan,
    );
    layerCounts.ui = uiBatch.quadCount - layerCounts.zWatch;
  }

  return {
    mapPositions: new Float32Array(mapBatch.positions),
    mapUvs: new Float32Array(mapBatch.uvs),
    mapColors: new Uint8Array(mapBatch.colors),
    mapIndices: new Uint32Array(mapBatch.indices),
    mapVertexCount: mapBatch.quadCount * 4,
    mapIndexCount: mapBatch.indices.length,
    uiPositions: new Float32Array(uiBatch.positions),
    uiUvs: new Float32Array(uiBatch.uvs),
    uiColors: new Uint8Array(uiBatch.colors),
    uiIndices: new Uint32Array(uiBatch.indices),
    uiVertexCount: uiBatch.quadCount * 4,
    uiIndexCount: uiBatch.indices.length,
    sidebarX: mapWidthPx,
    totalWidthPx,
    totalHeightPx,
    layerCounts,
    ...(buildFootprintValid !== undefined ? { buildFootprintValid } : {}),
  };
}
