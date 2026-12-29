import type {
  CivNodeUiEntry,
  CivTreatyKind,
  Command,
  SnapshotCellView,
  SnapshotFrame,
  StockpilePresetCode,
  VassalOutpostKind,
  ZWatchConfig,
} from "@adit/protocol";
import { decodeSnapshotCell, SNAPSHOT_MAX_ZWATCHES, ZWATCH_SIZE } from "@adit/protocol";
import {
  ALL_LABOR_TAGS,
  asBuildingId,
  asRelationId,
  asUnitId,
  asWorkOrderId,
  LABOR_BIT_BY_TAG,
  type RawRegistry,
} from "@adit/raws";

export type UiMode =
  | "MAIN_MENU"
  | "NEW_GAME"
  | "LOAD_GAME"
  | "PAUSE_MENU"
  | "NORMAL"
  | "DESIGNATE"
  | "BUILD"
  | "STOCKPILE"
  | "ZONE"
  | "QUERY"
  | "LOOK"
  | "UNITS"
  | "JOBS"
  | "STOCKS"
  | "QUICKFORT"
  | "THERAPIST"
  | "TREASURY"
  | "CIV_MAP"
  | "RELATIONS";

export const RELATION_KINDS: readonly (
  | "ESCORT"
  | "WATCH_AND_ALERT"
  | "SUPPLY_FEED"
  | "BUDDY_PAIR"
  | "CLEAR_BEHIND"
  | "RELIEVE_SHIFT"
)[] = ["ESCORT", "WATCH_AND_ALERT", "SUPPLY_FEED", "BUDDY_PAIR", "CLEAR_BEHIND", "RELIEVE_SHIFT"];

export type CivSubView = "MAP" | "DIPLOMACY" | "EXPEDITIONS";

export const CIV_TREATY_KINDS: readonly CivTreatyKind[] = [
  "OPEN_TRADE",
  "MUTUAL_DEFENSE",
  "TIMBER_QUOTA",
  "TRIBUTE_DEMAND",
  "SAFE_PASSAGE",
];

export const CIV_OUTPOST_KINDS: readonly VassalOutpostKind[] = [
  "LOGGING",
  "GRANGE",
  "SALTWORKS",
  "WATCHTOWER",
];

export interface FilterableListState {
  readonly title: string;
  readonly items: readonly { readonly id: string; readonly label: string }[];
  cursor: number;
  filtering: boolean;
  filterQuery: string;
}

export interface KeyInputEvent {
  readonly key: string;
  readonly shift?: boolean;
  readonly ctrl?: boolean;
  readonly alt?: boolean;
}

export interface MouseInputEvent {
  readonly kind: "CLICK" | "RIGHT_CLICK" | "WHEEL" | "DRAG_START" | "DRAG_END";
  readonly pixelX: number;
  readonly pixelY: number;
  readonly deltaY?: number;
}

export interface SaveSlotSummary {
  readonly name: string;
  readonly filePath: string;
  readonly modifiedLabel: string;
  readonly sizeKb: number;
}

export interface NewGameConfig {
  seedText: string;
  depth: 64 | 96;
  aquifer: boolean;
  dwarfCount: 7 | 14 | 21;
}

export type UiAction =
  | { readonly kind: "RELOAD_TILESET" }
  | { readonly kind: "TOGGLE_PAUSE" }
  | { readonly kind: "TOGGLE_FULLSCREEN" }
  | { readonly kind: "MOVE_CAMERA_Z"; readonly deltaZ?: number }
  | {
      readonly kind: "MOVE_CAMERA";
      readonly camX: number;
      readonly camY: number;
      readonly camZ: number;
    }
  | { readonly kind: "REQUEST_SAVE"; readonly slotName?: string }
  | { readonly kind: "REQUEST_LOAD"; readonly filePath: string; readonly name: string }
  | { readonly kind: "REFRESH_SAVES" }
  | {
      readonly kind: "START_NEW_GAME";
      readonly seed: number;
      readonly width: number;
      readonly height: number;
      readonly depth: 64 | 96;
      readonly aquifer: boolean;
      readonly dwarfCount: number;
    }
  | { readonly kind: "QUIT" };

export interface GhostOverlayTile {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly token: string;
}

export interface BoxCorner {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export interface TherapistDraft {
  readonly unitId: number;
  laborMask: number;
  onlyAssignedLabors: boolean;
}

export interface ClientUiState {
  mode: UiMode;
  readonly modalStack: UiMode[];
  cursorX: number;
  cursorY: number;
  cameraX: number;
  cameraY: number;
  cameraZ: number;
  showStockpileBorders: boolean;
  activeList: FilterableListState | null;
  pendingBoxStart: BoxCorner | null;
  selectedDesignation: 1 | 2 | 3 | 4 | 5 | 6 | 7 | "CANCEL";
  selectedWorkshopCode: string | null;
  selectedStockpilePreset: StockpilePresetCode;
  selectedZoneRole: 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11;
  quickfortGhosts: readonly GhostOverlayTile[];
  quickfortCommands: readonly Command[];
  zWatches: ZWatchConfig[];
  therapistRow: number;
  therapistCol: number;
  therapistSortBy: "ID" | "SKILL";
  therapistDrafts: Map<number, TherapistDraft>;
  treasuryCursor: number;
  civSubView: CivSubView;
  civNodeCursor: number;
  civFactionCursor: number;
  civTreatyKindIndex: number;
  civOutpostKindIndex: number;
  relationsCursor: number;
  relationKindIndex: number;
  menuCursor: number;
  loadCursor: number;
  newGame: NewGameConfig;
  saveSlots: readonly SaveSlotSummary[];
  hasActiveWorld: boolean;
  paneIndex: number;
  statusMessage: string;
}

export function parseSeedString(raw: string): number {
  const trimmed = raw.trim();
  if (trimmed.length === 0) return 0x0ad17202;
  if (/^0x[0-9a-f]+$/i.test(trimmed)) {
    const parsed = Number.parseInt(trimmed.slice(2), 16) >>> 0;
    return parsed === 0 ? 1 : parsed;
  }
  if (/^\d+$/.test(trimmed)) {
    const parsed = Number.parseInt(trimmed, 10) >>> 0;
    return parsed === 0 ? 1 : parsed;
  }
  let h = 2166136261 >>> 0;
  for (let i = 0; i < trimmed.length; i++) {
    h ^= trimmed.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h === 0 ? 1 : h;
}

export function createClientUiState(cameraZ = 0, initialMode: UiMode = "NORMAL"): ClientUiState {
  return {
    mode: initialMode,
    modalStack: [],
    cursorX: 0,
    cursorY: 0,
    cameraX: 0,
    cameraY: 0,
    cameraZ,
    showStockpileBorders: true,
    activeList: null,
    pendingBoxStart: null,
    selectedDesignation: 1,
    selectedWorkshopCode: null,
    selectedStockpilePreset: "ALL",
    selectedZoneRole: 1,
    quickfortGhosts: [],
    quickfortCommands: [],
    zWatches: [],
    therapistRow: 0,
    therapistCol: 0,
    therapistSortBy: "ID",
    therapistDrafts: new Map(),
    treasuryCursor: 0,
    civSubView: "MAP",
    civNodeCursor: 0,
    civFactionCursor: 0,
    civTreatyKindIndex: 0,
    civOutpostKindIndex: 0,
    relationsCursor: 0,
    relationKindIndex: 0,
    menuCursor: 0,
    loadCursor: 0,
    newGame: {
      seedText: "181498370",
      depth: 64,
      aquifer: false,
      dwarfCount: 7,
    },
    saveSlots: [],
    hasActiveWorld: initialMode === "NORMAL",
    paneIndex: 0,
    statusMessage: "Ready",
  };
}

export function formatCivNodeInspectionBanner(node: CivNodeUiEntry): string {
  const statusLabel =
    node.knownStatus === "PEACEFUL"
      ? "Peaceful"
      : node.knownStatus === "CONQUERED"
        ? "Conquered"
        : node.knownStatus === "FAMINE"
          ? "Famine"
          : node.knownStatus === "SIEGED"
            ? "Sieged"
            : "Boom";
  return `${node.name} (#${node.id}) Status:${statusLabel} Pop:${node.knownPop} ${node.stalenessTag} — ${node.lastHeadline}`;
}

export function getFilteredItems(
  list: FilterableListState,
): readonly { readonly id: string; readonly label: string }[] {
  const q = list.filterQuery.trim().toLowerCase();
  if (q.length === 0) return list.items;
  return list.items.filter((item) => {
    const lower = item.label.toLowerCase();
    // Simple subsequence fuzzy match.
    let qi = 0;
    for (let i = 0; i < lower.length && qi < q.length; i++) {
      if (lower[i] === q[qi]) qi++;
    }
    return qi === q.length;
  });
}

function pushMode(ui: ClientUiState, next: UiMode): void {
  if (ui.mode !== next) {
    ui.modalStack.push(ui.mode);
    ui.mode = next;
  }
}

function popMode(ui: ClientUiState): void {
  ui.pendingBoxStart = null;
  ui.activeList = null;
  ui.mode = ui.modalStack.pop() ?? "NORMAL";
}

function clampCursor(ui: ClientUiState, snapshot: SnapshotFrame): void {
  ui.cursorX = Math.max(0, Math.min(snapshot.viewCols - 1, ui.cursorX));
  ui.cursorY = Math.max(0, Math.min(snapshot.viewRows - 1, ui.cursorY));
}

export interface CursorInspection {
  readonly worldX: number;
  readonly worldY: number;
  readonly visibleZ: number;
  readonly depthOffset: number;
  readonly depthTag: string;
  readonly cell: SnapshotCellView;
  readonly materialName: string;
  readonly summary: string;
}

const STRATUM_LAYER_NAMES: readonly string[] = [
  "SURFACE",
  "AQUIFER",
  "UPPER_CAVES",
  "CAVERN_1",
  "CAVERN_2",
  "MAGMA_SEA",
  "HELL",
];

export function inspectCursorTile(
  snapshot: SnapshotFrame,
  cursorX: number,
  cursorY: number,
  raws: RawRegistry,
): CursorInspection {
  const cx = Math.max(0, Math.min(snapshot.viewCols - 1, cursorX));
  const cy = Math.max(0, Math.min(snapshot.viewRows - 1, cursorY));
  const cell = decodeSnapshotCell(snapshot, cx, cy);
  const worldX = snapshot.meta.camX + cx;
  const worldY = snapshot.meta.camY + cy;
  const depthTag = cell.depthOffset > 0 ? `[Z-${cell.depthOffset}]` : "";
  const revealed = (cell.tileMeta & 0x01) !== 0;
  const aquiferKind = (cell.tileMeta >>> 1) & 0x03;
  const prioritySeal = (cell.tileMeta & 0x08) !== 0;
  const stratum = (cell.tileMeta >>> 4) & 0x07;
  const stratumName = STRATUM_LAYER_NAMES[stratum] ?? "SURFACE";
  const matName = revealed ? (raws.materialsById[cell.materialId]?.name ?? "Air") : "Unrevealed";
  const parts = [`(${worldX},${worldY},${cell.visibleZ})`];
  if (depthTag.length > 0) parts.push(depthTag);
  if (!revealed) {
    parts.push("UNREVEALED");
  } else {
    parts.push(matName);
    if (cell.liquidDepth > 0) parts.push(`L:${cell.liquidDepth}/7`);
    if (cell.topItemCount > 0) {
      const itName = raws.itemTypesById[cell.topItemTypeId]?.name ?? "Item";
      parts.push(`${itName} x${cell.topItemCount}`);
    }
    if (cell.topUnitId > 0) parts.push(`Unit #${cell.topUnitId}`);
    if (aquiferKind === 1) parts.push("AQUIFER:LIGHT");
    else if (aquiferKind === 2) parts.push("AQUIFER:HEAVY");
    if (prioritySeal) parts.push("PRIORITY_SEAL");
    parts.push(`STRATUM:${stratumName}`);
  }
  return {
    worldX,
    worldY,
    visibleZ: cell.visibleZ,
    depthOffset: cell.depthOffset,
    depthTag,
    cell,
    materialName: matName,
    summary: parts.join(" "),
  };
}

function getSortedTherapistUnits(ui: ClientUiState, snapshot: SnapshotFrame) {
  const citizens = snapshot.meta.units.filter((u) => u.faction === 0);
  if (ui.therapistSortBy === "SKILL") {
    const col = ui.therapistCol;
    return [...citizens].sort((a, b) => (b.skills[col] ?? 0) - (a.skills[col] ?? 0) || a.id - b.id);
  }
  return [...citizens].sort((a, b) => a.id - b.id);
}

function initTherapistDrafts(ui: ClientUiState, snapshot: SnapshotFrame): void {
  ui.therapistDrafts.clear();
  for (const u of snapshot.meta.units) {
    if (u.faction !== 0) continue;
    ui.therapistDrafts.set(u.id, {
      unitId: u.id,
      laborMask: u.laborMask,
      onlyAssignedLabors: u.onlyAssignedLabors,
    });
  }
}

export function loadQuickfortPreview(
  ui: ClientUiState,
  commands: readonly Command[],
  ghosts: readonly GhostOverlayTile[],
): void {
  ui.quickfortCommands = commands;
  ui.quickfortGhosts = ghosts;
  pushMode(ui, "QUICKFORT");
  ui.statusMessage = `Quickfort preview (${ghosts.length} tiles) — Enter to apply`;
}

export function formatKeybindHintBar(ui: ClientUiState): string {
  switch (ui.mode) {
    case "MAIN_MENU":
      return "Up/Down:Select Enter:Confirm F11:Fullscreen";
    case "NEW_GAME":
      return "Up/Down:Row Left/Right:Toggle r:RandomSeed Enter:Embark Esc:Back";
    case "LOAD_GAME":
      return "Up/Down:Select Enter:Load Esc:Back";
    case "PAUSE_MENU":
      return "Up/Down:Select Enter:Confirm F11:Fullscreen Esc:Resume";
    case "NORMAL":
      return "Arrows:Pan Shift+Arrows:FastPan </>:Z Space:Pause S:Save F11:Full Esc:Menu";
    case "DESIGNATE":
      return "d:Mine h:Chan u:Up j:Dn i:UD r:Ramp s:Smooth x:Cancel Enter:Corner Esc:Back";
    case "BUILD":
      return "j/k:Sel /:Filter Enter:Place Esc:Back";
    case "STOCKPILE":
      return "j/k:Preset /:Filter Enter:Corner Esc:Back";
    case "ZONE":
      return "j/k:Role f:FloodFill Enter:Corner Esc:Back";
    case "QUERY":
      return "r:Queue p:Pull l:Toggle s:Suspend x:Cancel Esc:Back";
    case "LOOK":
      return "hjkl/Arrows:Move [Z-N] Tethers highlighted Esc:Back";
    case "RELATIONS":
      return "j/k:Sel h/l:Kind a:Add x:Remove Esc:Back";
    case "THERAPIST":
      return "hjkl:Cell Space:Toggle l:Lock s:Sort Enter:Apply Esc:Back";
    case "TREASURY":
      return "j/k:Row Space/Enter:Toggle h/l/-/+:Adjust Esc:Back";
    case "CIV_MAP":
      return "Tab:View m:Map t:Dip v:Exp j/k:Sel 1-4:Kind s:Scout i:Raid x:Cut o:Outpost r:Road n:Canal b:Beacon Esc:Back";
    case "QUICKFORT":
      return "Enter:ApplyBlueprint Esc:Cancel";
    case "UNITS":
    case "JOBS":
    case "STOCKS":
      return "j/k:Sel /:Filter Tab:Pane Enter:Toggle Esc:Back";
  }
}

function makeDesignateList(): FilterableListState {
  return {
    title: "Designate",
    items: [
      { id: "1", label: "d - Mine Wall" },
      { id: "2", label: "h - Channel Down" },
      { id: "3", label: "u - Up Stair" },
      { id: "4", label: "j - Down Stair" },
      { id: "5", label: "i - Up/Down Stair" },
      { id: "6", label: "r - Ramp" },
      { id: "7", label: "s - Smooth Floor" },
      { id: "CANCEL", label: "x - Cancel Designation" },
    ],
    cursor: 0,
    filtering: false,
    filterQuery: "",
  };
}

function makeBuildList(raws: RawRegistry): FilterableListState {
  const items: { id: string; label: string }[] = [];
  for (let i = 1; i < raws.workshopTypesById.length; i++) {
    const ws = raws.workshopTypesById[i];
    if (ws !== undefined) {
      items.push({ id: ws.code, label: `${ws.name} (${ws.width}x${ws.height})` });
    }
  }
  return { title: "Build", items, cursor: 0, filtering: false, filterQuery: "" };
}

function makeStockpileList(): FilterableListState {
  const presets: StockpilePresetCode[] = [
    "ALL",
    "STONE",
    "WOOD",
    "FOOD",
    "DRINK",
    "FURNITURE",
    "TOOLS",
    "BLOCKS",
  ];
  return {
    title: "Stockpile Preset",
    items: presets.map((p) => ({ id: p, label: p })),
    cursor: 0,
    filtering: false,
    filterQuery: "",
  };
}

function makeZoneList(): FilterableListState {
  return {
    title: "Zone Role",
    items: [
      { id: "1", label: "Bedroom" },
      { id: "2", label: "Dining Hall" },
      { id: "3", label: "Meeting Area" },
      { id: "4", label: "Hospital" },
      { id: "5", label: "Barracks" },
      { id: "6", label: "Treasury" },
      { id: "7", label: "Market" },
      { id: "8", label: "Tavern" },
      { id: "9", label: "Temple" },
      { id: "10", label: "Guildhall" },
      { id: "11", label: "Pasture" },
    ],
    cursor: 0,
    filtering: false,
    filterQuery: "",
  };
}

export function handleKeyInput(
  ui: ClientUiState,
  event: KeyInputEvent,
  snapshot: SnapshotFrame,
  raws: RawRegistry,
): { readonly commands: Command[]; readonly actions: UiAction[] } {
  const commands: Command[] = [];
  const actions: UiAction[] = [];
  const key = event.key;

  if (key === "F5") {
    actions.push({ kind: "RELOAD_TILESET" });
    ui.statusMessage = "Reloaded tileset";
    return { commands, actions };
  }

  if (key === "F11" || (key === "Enter" && event.alt === true)) {
    actions.push({ kind: "TOGGLE_FULLSCREEN" });
    return { commands, actions };
  }

  // Main menu modal (5 rows: Continue/Resume, New Fortress, Load Fortress, Fullscreen, Quit).
  if (ui.mode === "MAIN_MENU") {
    const rowCount = 5;
    if (key === "ArrowDown" || key === "j") {
      ui.menuCursor = (ui.menuCursor + 1) % rowCount;
      return { commands, actions };
    }
    if (key === "ArrowUp" || key === "k") {
      ui.menuCursor = (ui.menuCursor - 1 + rowCount) % rowCount;
      return { commands, actions };
    }
    if (key === "Escape" && ui.hasActiveWorld) {
      ui.mode = "NORMAL";
      return { commands, actions };
    }
    if (key === "Enter" || key === " ") {
      if (ui.menuCursor === 0) {
        if (ui.hasActiveWorld) {
          ui.mode = "NORMAL";
        } else {
          const latest = ui.saveSlots[0];
          if (latest !== undefined) {
            actions.push({ kind: "REQUEST_LOAD", filePath: latest.filePath, name: latest.name });
            ui.statusMessage = `Loading ${latest.name}...`;
          } else {
            const seed = parseSeedString(ui.newGame.seedText);
            actions.push({
              kind: "START_NEW_GAME",
              seed,
              width: 64,
              height: 64,
              depth: ui.newGame.depth,
              aquifer: ui.newGame.aquifer,
              dwarfCount: ui.newGame.dwarfCount,
            });
            ui.hasActiveWorld = true;
            ui.mode = "NORMAL";
            ui.statusMessage = `Embarking (seed ${seed})...`;
          }
        }
      } else if (ui.menuCursor === 1) {
        ui.menuCursor = 0;
        pushMode(ui, "NEW_GAME");
      } else if (ui.menuCursor === 2) {
        actions.push({ kind: "REFRESH_SAVES" });
        ui.loadCursor = 0;
        pushMode(ui, "LOAD_GAME");
      } else if (ui.menuCursor === 3) {
        actions.push({ kind: "TOGGLE_FULLSCREEN" });
      } else if (ui.menuCursor === 4) {
        actions.push({ kind: "QUIT" });
      }
      return { commands, actions };
    }
    return { commands, actions };
  }

  // New Fortress worldgen setup screen (5 rows: Seed, Depth, Aquifer, Dwarves, Embark).
  if (ui.mode === "NEW_GAME") {
    const rowCount = 5;
    if (key === "Escape") {
      ui.menuCursor = 1;
      popMode(ui);
      return { commands, actions };
    }
    if (key === "ArrowDown") {
      ui.menuCursor = (ui.menuCursor + 1) % rowCount;
      return { commands, actions };
    }
    if (key === "ArrowUp") {
      ui.menuCursor = (ui.menuCursor - 1 + rowCount) % rowCount;
      return { commands, actions };
    }
    if (ui.menuCursor === 0) {
      if (key === "Backspace") {
        ui.newGame.seedText = ui.newGame.seedText.slice(0, -1);
        return { commands, actions };
      }
      if (key === "r" && event.ctrl === true) {
        const nextSeed =
          (Math.imul(parseSeedString(ui.newGame.seedText), 1664525) + 1013904223) >>> 0;
        ui.newGame.seedText = String(nextSeed === 0 ? 1 : nextSeed);
        return { commands, actions };
      }
      if (key === "Tab") {
        const nextSeed =
          (Math.imul(parseSeedString(ui.newGame.seedText), 1664525) + 1013904223) >>> 0;
        ui.newGame.seedText = String(nextSeed === 0 ? 1 : nextSeed);
        return { commands, actions };
      }
      if (key.length === 1 && ui.newGame.seedText.length < 20) {
        ui.newGame.seedText += key;
        return { commands, actions };
      }
      if (key === "Enter") {
        ui.menuCursor = 4;
        return { commands, actions };
      }
      return { commands, actions };
    }
    if (
      ui.menuCursor === 1 &&
      (key === "ArrowLeft" || key === "ArrowRight" || key === " " || key === "Enter")
    ) {
      ui.newGame.depth = ui.newGame.depth === 64 ? 96 : 64;
      return { commands, actions };
    }
    if (
      ui.menuCursor === 2 &&
      (key === "ArrowLeft" || key === "ArrowRight" || key === " " || key === "Enter")
    ) {
      ui.newGame.aquifer = !ui.newGame.aquifer;
      return { commands, actions };
    }
    if (
      ui.menuCursor === 3 &&
      (key === "ArrowLeft" || key === "ArrowRight" || key === " " || key === "Enter")
    ) {
      const counts: readonly (7 | 14 | 21)[] = [7, 14, 21];
      const idx = counts.indexOf(ui.newGame.dwarfCount);
      const step = key === "ArrowLeft" ? -1 : 1;
      ui.newGame.dwarfCount = counts[(idx + step + counts.length) % counts.length] ?? 7;
      return { commands, actions };
    }
    if (ui.menuCursor === 4 && (key === "Enter" || key === " ")) {
      const seed = parseSeedString(ui.newGame.seedText);
      actions.push({
        kind: "START_NEW_GAME",
        seed,
        width: 64,
        height: 64,
        depth: ui.newGame.depth,
        aquifer: ui.newGame.aquifer,
        dwarfCount: ui.newGame.dwarfCount,
      });
      ui.hasActiveWorld = true;
      ui.modalStack.length = 0;
      ui.mode = "NORMAL";
      ui.statusMessage = `Embarking (seed ${seed})...`;
      return { commands, actions };
    }
    return { commands, actions };
  }

  // Load Saved Fortress screen.
  if (ui.mode === "LOAD_GAME") {
    if (key === "Escape") {
      popMode(ui);
      return { commands, actions };
    }
    if (key === "ArrowDown" || key === "j") {
      ui.loadCursor = Math.min(Math.max(0, ui.saveSlots.length - 1), ui.loadCursor + 1);
      return { commands, actions };
    }
    if (key === "ArrowUp" || key === "k") {
      ui.loadCursor = Math.max(0, ui.loadCursor - 1);
      return { commands, actions };
    }
    if (key === "Enter" || key === " ") {
      const slot = ui.saveSlots[ui.loadCursor];
      if (slot !== undefined) {
        actions.push({ kind: "REQUEST_LOAD", filePath: slot.filePath, name: slot.name });
        ui.statusMessage = `Loading ${slot.name}...`;
      }
      return { commands, actions };
    }
    return { commands, actions };
  }

  // In-game Pause Menu (6 rows: Resume, Save, Load, Fullscreen, Main Menu, Quit).
  if (ui.mode === "PAUSE_MENU") {
    const rowCount = 6;
    if (key === "Escape") {
      popMode(ui);
      return { commands, actions };
    }
    if (key === "ArrowDown" || key === "j") {
      ui.menuCursor = (ui.menuCursor + 1) % rowCount;
      return { commands, actions };
    }
    if (key === "ArrowUp" || key === "k") {
      ui.menuCursor = (ui.menuCursor - 1 + rowCount) % rowCount;
      return { commands, actions };
    }
    if (key === "Enter" || key === " ") {
      if (ui.menuCursor === 0) {
        popMode(ui);
      } else if (ui.menuCursor === 1) {
        actions.push({ kind: "REQUEST_SAVE" });
        popMode(ui);
      } else if (ui.menuCursor === 2) {
        actions.push({ kind: "REFRESH_SAVES" });
        ui.loadCursor = 0;
        pushMode(ui, "LOAD_GAME");
      } else if (ui.menuCursor === 3) {
        actions.push({ kind: "TOGGLE_FULLSCREEN" });
      } else if (ui.menuCursor === 4) {
        actions.push({ kind: "REFRESH_SAVES" });
        ui.modalStack.length = 0;
        ui.menuCursor = 0;
        ui.mode = "MAIN_MENU";
      } else if (ui.menuCursor === 5) {
        actions.push({ kind: "QUIT" });
      }
      return { commands, actions };
    }
    return { commands, actions };
  }

  // Handle Relations standing-orders modal.
  if (ui.mode === "RELATIONS") {
    const rels = snapshot.meta.relations;
    if (key === "Escape") {
      popMode(ui);
      return { commands, actions };
    }
    if (key === "j" || key === "ArrowDown") {
      ui.relationsCursor = Math.min(Math.max(0, rels.length - 1), ui.relationsCursor + 1);
      return { commands, actions };
    }
    if (key === "k" || key === "ArrowUp") {
      ui.relationsCursor = Math.max(0, ui.relationsCursor - 1);
      return { commands, actions };
    }
    if (key === "h" || key === "ArrowLeft") {
      ui.relationKindIndex =
        (ui.relationKindIndex - 1 + RELATION_KINDS.length) % RELATION_KINDS.length;
      return { commands, actions };
    }
    if (key === "l" || key === "ArrowRight") {
      ui.relationKindIndex = (ui.relationKindIndex + 1) % RELATION_KINDS.length;
      return { commands, actions };
    }
    if (key === "a" || key === "Enter") {
      const citizens = snapshot.meta.units.filter((u) => u.faction === 0);
      const cell = decodeSnapshotCell(snapshot, ui.cursorX, ui.cursorY);
      const cursorActor = citizens.find((u) => u.id === cell.topUnitId);
      const actor = cursorActor ?? citizens[0];
      const partner = citizens.find((u) => actor !== undefined && u.id !== actor.id);
      const relKind = RELATION_KINDS[ui.relationKindIndex] ?? "ESCORT";
      if (actor !== undefined) {
        if (partner !== undefined) {
          commands.push({
            kind: "AddRelation",
            relationKind: relKind,
            actorUnitId: asUnitId(actor.id),
            target: { kind: "UNIT", unitId: asUnitId(partner.id) },
            leashTiles: 3,
          });
          ui.statusMessage = `Added ${relKind} #${actor.id} -> #${partner.id}`;
        } else {
          commands.push({
            kind: "AddRelation",
            relationKind: relKind,
            actorUnitId: asUnitId(actor.id),
            target: {
              kind: "ROLE_IN_ZONE",
              laborBit: 1,
              zMin: ui.cameraZ,
              zMax: ui.cameraZ,
            },
            leashTiles: 3,
          });
          ui.statusMessage = `Added ${relKind} #${actor.id} -> ROLE(MINING)`;
        }
      }
      return { commands, actions };
    }
    if (key === "x" || key === "Delete") {
      const sel = rels[Math.min(Math.max(0, ui.relationsCursor), Math.max(0, rels.length - 1))];
      if (sel !== undefined) {
        commands.push({ kind: "RemoveRelation", relationId: asRelationId(sel.id) });
        ui.statusMessage = `Removed relation #${sel.id}`;
      }
      return { commands, actions };
    }
    return { commands, actions };
  }

  // Handle Treasury full-window economy ledger screen.
  if (ui.mode === "TREASURY") {
    const econ = snapshot.meta.economy;
    if (key === "Escape") {
      popMode(ui);
      return { commands, actions };
    }
    if (key === "j" || key === "ArrowDown") {
      ui.treasuryCursor = Math.min(7, ui.treasuryCursor + 1);
      return { commands, actions };
    }
    if (key === "k" || key === "ArrowUp") {
      ui.treasuryCursor = Math.max(0, ui.treasuryCursor - 1);
      return { commands, actions };
    }
    if (ui.treasuryCursor === 0 && (key === " " || key === "Enter")) {
      commands.push({ kind: "SetEconomyPolicy", enabled: !econ.enabled });
      ui.statusMessage = `Economy ${!econ.enabled ? "enabled" : "disabled"}`;
      return { commands, actions };
    }
    const dir =
      key === "h" || key === "ArrowLeft" || key === "-"
        ? -1
        : key === "l" || key === "ArrowRight" || key === "+" || key === "="
          ? 1
          : 0;
    if (dir !== 0 && ui.treasuryCursor >= 1 && ui.treasuryCursor <= 7) {
      switch (ui.treasuryCursor) {
        case 1:
          commands.push({
            kind: "SetEconomyPolicy",
            basicWage: Math.max(1, econ.basicWage + dir),
          });
          break;
        case 2:
          commands.push({
            kind: "SetEconomyPolicy",
            skilledWage: Math.max(1, econ.skilledWage + dir),
          });
          break;
        case 3:
          commands.push({
            kind: "SetEconomyPolicy",
            expertWage: Math.max(1, econ.expertWage + dir),
          });
          break;
        case 4:
          commands.push({
            kind: "SetEconomyPolicy",
            salesTaxBps: Math.max(0, Math.min(5000, econ.salesTaxBps + dir * 100)),
          });
          break;
        case 5:
          commands.push({
            kind: "SetEconomyPolicy",
            rentTaxBps: Math.max(0, Math.min(5000, econ.rentTaxBps + dir * 100)),
          });
          break;
        case 6:
          commands.push({
            kind: "SetEconomyPolicy",
            nobleStipend: Math.max(0, Math.min(500, econ.nobleStipend + dir * 5)),
          });
          break;
        case 7:
          commands.push({
            kind: "SetEconomyPolicy",
            soldierStipend: Math.max(0, Math.min(500, econ.soldierStipend + dir * 5)),
          });
          break;
      }
      return { commands, actions };
    }
    return { commands, actions };
  }

  // Handle Regional Civ Map, Diplomacy & Expeditions screen.
  if (ui.mode === "CIV_MAP") {
    const civ = snapshot.meta.civ;
    if (key === "Escape") {
      popMode(ui);
      return { commands, actions };
    }
    if (key === "Tab") {
      ui.civSubView =
        ui.civSubView === "MAP"
          ? "DIPLOMACY"
          : ui.civSubView === "DIPLOMACY"
            ? "EXPEDITIONS"
            : "MAP";
      return { commands, actions };
    }
    if (key === "m") {
      ui.civSubView = "MAP";
      return { commands, actions };
    }
    if (key === "t") {
      ui.civSubView = "DIPLOMACY";
      return { commands, actions };
    }
    if (key === "v") {
      ui.civSubView = "EXPEDITIONS";
      return { commands, actions };
    }
    if (civ === undefined) {
      return { commands, actions };
    }
    if (ui.civSubView === "DIPLOMACY") {
      const factionCount = Math.max(1, civ.diplomacy.length);
      if (key === "j" || key === "ArrowDown") {
        ui.civFactionCursor = Math.min(factionCount - 1, ui.civFactionCursor + 1);
      } else if (key === "k" || key === "ArrowUp") {
        ui.civFactionCursor = Math.max(0, ui.civFactionCursor - 1);
      } else if (key === "h" || key === "ArrowLeft") {
        ui.civTreatyKindIndex =
          (ui.civTreatyKindIndex - 1 + CIV_TREATY_KINDS.length) % CIV_TREATY_KINDS.length;
      } else if (key === "l" || key === "ArrowRight") {
        ui.civTreatyKindIndex = (ui.civTreatyKindIndex + 1) % CIV_TREATY_KINDS.length;
      } else {
        const fac = civ.diplomacy[Math.min(Math.max(0, ui.civFactionCursor), factionCount - 1)];
        const treatyKind = CIV_TREATY_KINDS[ui.civTreatyKindIndex] ?? "OPEN_TRADE";
        if (fac !== undefined) {
          if (key === "Enter") {
            commands.push({
              kind: "TreatyDecision",
              factionId: fac.factionId,
              treatyKind,
              action: "PROPOSE",
            });
            ui.statusMessage = `Proposed ${treatyKind} to ${fac.factionName}`;
          } else if (key === "y") {
            const prop = fac.proposals[0];
            if (prop !== undefined) {
              commands.push({
                kind: "TreatyDecision",
                factionId: fac.factionId,
                treatyKind: prop.kind,
                action: "ACCEPT",
                proposalId: prop.id,
              });
              ui.statusMessage = `Accepted ${prop.kind} from ${fac.factionName}`;
            }
          } else if (key === "x") {
            const active = fac.treaties[0];
            if (active !== undefined) {
              commands.push({
                kind: "TreatyDecision",
                factionId: fac.factionId,
                treatyKind: active.kind,
                action: "CANCEL",
              });
              ui.statusMessage = `Cancelled ${active.kind} with ${fac.factionName}`;
            }
          }
        }
      }
      return { commands, actions };
    }

    // MAP & EXPEDITIONS node selection + mission dispatch.
    const nodeCount = Math.max(1, civ.nodes.length);
    if (key === "j" || key === "ArrowDown") {
      ui.civNodeCursor = Math.min(nodeCount - 1, ui.civNodeCursor + 1);
      return { commands, actions };
    }
    if (key === "k" || key === "ArrowUp") {
      ui.civNodeCursor = Math.max(0, ui.civNodeCursor - 1);
      return { commands, actions };
    }
    if (key === "1" || key === "2" || key === "3" || key === "4") {
      ui.civOutpostKindIndex = Number.parseInt(key, 10) - 1;
      ui.statusMessage = `Outpost kind: ${CIV_OUTPOST_KINDS[ui.civOutpostKindIndex] ?? "LOGGING"}`;
      return { commands, actions };
    }
    const selNode = civ.nodes[Math.min(Math.max(0, ui.civNodeCursor), nodeCount - 1)];
    if (selNode !== undefined) {
      if (key === "s") {
        commands.push({
          kind: "DispatchFortExpedition",
          mission: "SCOUT",
          targetNodeId: selNode.id,
          squadSize: 2,
        });
        ui.statusMessage = `Dispatched SCOUT to ${selNode.name}`;
      } else if (key === "i") {
        commands.push({
          kind: "DispatchFortExpedition",
          mission: "INTERDICT_SUPPLY",
          targetNodeId: selNode.id,
          squadSize: 3,
        });
        ui.statusMessage = `Dispatched INTERDICT_SUPPLY to ${selNode.name}`;
      } else if (key === "x") {
        const edge = civ.edges.find(
          (e) => e.fromNodeId === selNode.id || e.toNodeId === selNode.id,
        );
        commands.push({
          kind: "DispatchFortExpedition",
          mission: "CUT_BRIDGE",
          targetNodeId: selNode.id,
          ...(edge !== undefined ? { targetEdgeId: edge.id } : {}),
          squadSize: 2,
        });
        ui.statusMessage = `Dispatched CUT_BRIDGE near ${selNode.name}`;
      } else if (key === "o") {
        const outpostKind = CIV_OUTPOST_KINDS[ui.civOutpostKindIndex] ?? "LOGGING";
        commands.push({
          kind: "DispatchFortExpedition",
          mission: "FOUND_OUTPOST",
          targetNodeId: selNode.id,
          squadSize: 3,
          outpostKind,
        });
        ui.statusMessage = `Dispatched FOUND_OUTPOST (${outpostKind}) to ${selNode.name}`;
      } else if (key === "r") {
        const edge = civ.edges.find(
          (e) => e.fromNodeId === selNode.id || e.toNodeId === selNode.id,
        );
        commands.push({
          kind: "DispatchFortExpedition",
          mission: "BUILD_ROAD",
          targetNodeId: selNode.id,
          ...(edge !== undefined ? { targetEdgeId: edge.id } : {}),
          squadSize: 2,
          blocksInvested: 10,
        });
        ui.statusMessage = `Dispatched BUILD_ROAD toward ${selNode.name}`;
      } else if (key === "n") {
        const edge = civ.edges.find(
          (e) => e.fromNodeId === selNode.id || e.toNodeId === selNode.id,
        );
        commands.push({
          kind: "DispatchFortExpedition",
          mission: "BUILD_CANAL",
          targetNodeId: selNode.id,
          ...(edge !== undefined ? { targetEdgeId: edge.id } : {}),
          squadSize: 2,
          blocksInvested: 12,
        });
        ui.statusMessage = `Dispatched BUILD_CANAL toward ${selNode.name}`;
      } else if (key === "b") {
        commands.push({
          kind: "DispatchFortExpedition",
          mission: "BUILD_BEACON",
          targetNodeId: selNode.id,
          squadSize: 2,
          blocksInvested: 8,
        });
        ui.statusMessage = `Dispatched BUILD_BEACON at ${selNode.name}`;
      }
    }
    return { commands, actions };
  }

  // Handle Therapist full-window matrix mode.
  if (ui.mode === "THERAPIST") {
    const rows = getSortedTherapistUnits(ui, snapshot);
    if (key === "Escape" || key === "Tab") {
      popMode(ui);
      return { commands, actions };
    }
    if (key === "j" || key === "ArrowDown") {
      ui.therapistRow = Math.min(Math.max(0, rows.length - 1), ui.therapistRow + 1);
    } else if (key === "k" || key === "ArrowUp") {
      ui.therapistRow = Math.max(0, ui.therapistRow - 1);
    } else if (key === "h" || key === "ArrowLeft") {
      ui.therapistCol = Math.max(0, ui.therapistCol - 1);
    } else if (key === "l" && !event.shift) {
      ui.therapistCol = Math.min(ALL_LABOR_TAGS.length - 1, ui.therapistCol + 1);
    } else if (key === "ArrowRight") {
      ui.therapistCol = Math.min(ALL_LABOR_TAGS.length - 1, ui.therapistCol + 1);
    } else if (key === "L") {
      const unit = rows[ui.therapistRow];
      const draft = unit !== undefined ? ui.therapistDrafts.get(unit.id) : undefined;
      if (draft !== undefined) draft.onlyAssignedLabors = !draft.onlyAssignedLabors;
    } else if (key === "s") {
      ui.therapistSortBy = ui.therapistSortBy === "ID" ? "SKILL" : "ID";
    } else if (key === " ") {
      const unit = rows[ui.therapistRow];
      const tag = ALL_LABOR_TAGS[ui.therapistCol];
      const draft = unit !== undefined ? ui.therapistDrafts.get(unit.id) : undefined;
      if (draft !== undefined && tag !== undefined) {
        draft.laborMask ^= LABOR_BIT_BY_TAG[tag];
      }
    } else if (key === "Enter" || key === "a") {
      const updates: {
        unitId: ReturnType<typeof asUnitId>;
        laborMask: number;
        onlyAssignedLabors: boolean;
      }[] = [];
      for (const u of rows) {
        const draft = ui.therapistDrafts.get(u.id);
        if (
          draft !== undefined &&
          (draft.laborMask !== u.laborMask || draft.onlyAssignedLabors !== u.onlyAssignedLabors)
        ) {
          updates.push({
            unitId: asUnitId(u.id),
            laborMask: draft.laborMask,
            onlyAssignedLabors: draft.onlyAssignedLabors,
          });
        }
      }
      if (updates.length > 0) {
        commands.push({ kind: "SetUnitLabor", updates });
        ui.statusMessage = `Applied labor changes to ${updates.length} dwarf(s)`;
      }
      popMode(ui);
    }
    return { commands, actions };
  }

  // Handle Quickfort preview confirmation.
  if (ui.mode === "QUICKFORT") {
    if (key === "Enter") {
      commands.push(...ui.quickfortCommands);
      ui.quickfortCommands = [];
      ui.quickfortGhosts = [];
      popMode(ui);
      ui.statusMessage = `Applied quickfort (${commands.length} cmds)`;
    } else if (key === "Escape") {
      ui.quickfortCommands = [];
      ui.quickfortGhosts = [];
      popMode(ui);
    }
    return { commands, actions };
  }

  // Handle live fuzzy filter input inside FilterableList.
  if (ui.activeList?.filtering) {
    if (key === "Escape" || key === "Enter") {
      ui.activeList.filtering = false;
      ui.activeList.cursor = 0;
    } else if (key === "Backspace") {
      ui.activeList.filterQuery = ui.activeList.filterQuery.slice(0, -1);
    } else if (key.length === 1) {
      ui.activeList.filterQuery += key;
      ui.activeList.cursor = 0;
    }
    return { commands, actions };
  }

  // Global z-level controls.
  if (key === "<") {
    ui.cameraZ = Math.min(snapshot.meta.worldDepth - 1, ui.cameraZ + 1);
    actions.push({ kind: "MOVE_CAMERA_Z", deltaZ: 1 });
    return { commands, actions };
  }
  if (key === ">") {
    ui.cameraZ = Math.max(0, ui.cameraZ - 1);
    actions.push({ kind: "MOVE_CAMERA_Z", deltaZ: -1 });
    return { commands, actions };
  }

  // Escape pops modal stack, or opens Pause Menu from NORMAL mode.
  if (key === "Escape") {
    if (ui.mode !== "NORMAL") {
      popMode(ui);
    } else {
      ui.menuCursor = 0;
      pushMode(ui, "PAUSE_MENU");
    }
    return { commands, actions };
  }

  // Tab opens Therapist matrix in NORMAL mode, or switches pane inside modals.
  if (key === "Tab") {
    if (ui.mode === "NORMAL") {
      initTherapistDrafts(ui, snapshot);
      pushMode(ui, "THERAPIST");
      ui.therapistRow = 0;
      ui.therapistCol = 0;
    } else {
      ui.paneIndex = (ui.paneIndex + 1) % 2;
    }
    return { commands, actions };
  }

  // Active FilterableList navigation.
  if (ui.activeList !== null) {
    const filtered = getFilteredItems(ui.activeList);
    if (key === "/") {
      ui.activeList.filtering = true;
      return { commands, actions };
    }
    if (key === "j" || key === "ArrowDown") {
      ui.activeList.cursor = Math.min(Math.max(0, filtered.length - 1), ui.activeList.cursor + 1);
      return { commands, actions };
    }
    if (key === "k" || key === "ArrowUp") {
      ui.activeList.cursor = Math.max(0, ui.activeList.cursor - 1);
      return { commands, actions };
    }
    if (
      key === "Enter" &&
      ui.mode !== "DESIGNATE" &&
      ui.mode !== "STOCKPILE" &&
      ui.mode !== "ZONE" &&
      ui.mode !== "BUILD"
    ) {
      const sel = filtered[ui.activeList.cursor];
      if (ui.mode === "JOBS" && sel !== undefined) {
        const wo = snapshot.meta.workOrders.find((w) => String(w.id) === sel.id);
        if (wo !== undefined) {
          commands.push({
            kind: "ToggleWorkOrder",
            workOrderId: asWorkOrderId(wo.id),
            enabled: !wo.enabled,
          });
        }
      }
      return { commands, actions };
    }
  }

  // Movement & camera panning keys (when in NORMAL, LOOK, or box/placement targeting).
  let moveDx = 0;
  let moveDy = 0;
  if (key === "ArrowLeft" || (key === "h" && ui.activeList === null)) {
    moveDx = -1;
  } else if (key === "ArrowRight" || (key === "l" && ui.activeList === null)) {
    moveDx = 1;
  } else if (key === "ArrowUp" || (key === "k" && ui.activeList === null && ui.mode !== "NORMAL")) {
    moveDy = -1;
  } else if (
    key === "ArrowDown" ||
    (key === "j" && ui.activeList === null && ui.mode !== "NORMAL")
  ) {
    moveDy = 1;
  }

  if (moveDx !== 0 || moveDy !== 0) {
    const maxCamX = Math.max(0, snapshot.meta.worldWidth - snapshot.viewCols);
    const maxCamY = Math.max(0, snapshot.meta.worldHeight - snapshot.viewRows);
    const prevCamX = ui.cameraX;
    const prevCamY = ui.cameraY;

    if (event.shift === true) {
      const step = 8;
      ui.cameraX = Math.max(0, Math.min(maxCamX, ui.cameraX + moveDx * step));
      ui.cameraY = Math.max(0, Math.min(maxCamY, ui.cameraY + moveDy * step));
    } else {
      const nextCursorX = ui.cursorX + moveDx;
      const nextCursorY = ui.cursorY + moveDy;
      if (nextCursorX < 0) {
        ui.cameraX = Math.max(0, ui.cameraX - 1);
      } else if (nextCursorX >= snapshot.viewCols) {
        ui.cameraX = Math.min(maxCamX, ui.cameraX + 1);
      } else {
        ui.cursorX = nextCursorX;
      }
      if (nextCursorY < 0) {
        ui.cameraY = Math.max(0, ui.cameraY - 1);
      } else if (nextCursorY >= snapshot.viewRows) {
        ui.cameraY = Math.min(maxCamY, ui.cameraY + 1);
      } else {
        ui.cursorY = nextCursorY;
      }
      clampCursor(ui, snapshot);
    }

    if (ui.cameraX !== prevCamX || ui.cameraY !== prevCamY) {
      actions.push({
        kind: "MOVE_CAMERA",
        camX: ui.cameraX,
        camY: ui.cameraY,
        camZ: ui.cameraZ,
      });
    }
    return { commands, actions };
  }

  // NORMAL mode 0.47 muscle-memory verbs.
  if (ui.mode === "NORMAL") {
    if (key === " ") {
      actions.push({ kind: "TOGGLE_PAUSE" });
    } else if (key === "d") {
      ui.activeList = makeDesignateList();
      pushMode(ui, "DESIGNATE");
    } else if (key === "b") {
      ui.activeList = makeBuildList(raws);
      pushMode(ui, "BUILD");
    } else if (key === "p") {
      ui.activeList = makeStockpileList();
      pushMode(ui, "STOCKPILE");
    } else if (key === "i") {
      ui.activeList = makeZoneList();
      pushMode(ui, "ZONE");
    } else if (key === "q") {
      pushMode(ui, "QUERY");
    } else if (key === "k") {
      pushMode(ui, "LOOK");
    } else if (key === "r") {
      ui.relationsCursor = 0;
      pushMode(ui, "RELATIONS");
    } else if (key === "u") {
      ui.activeList = {
        title: "Units",
        items: snapshot.meta.units.map((u) => ({
          id: String(u.id),
          label: `#${u.id} ${u.faction === 1 ? "Raider" : u.faction === 2 ? "Livestock" : "Dwarf"} HP:${u.hp}/${u.maxHp}`,
        })),
        cursor: 0,
        filtering: false,
        filterQuery: "",
      };
      pushMode(ui, "UNITS");
    } else if (key === "e") {
      ui.treasuryCursor = 0;
      pushMode(ui, "TREASURY");
    } else if (key === "c") {
      ui.civSubView = "MAP";
      ui.civNodeCursor = 0;
      pushMode(ui, "CIV_MAP");
    } else if (key === "j") {
      ui.activeList = {
        title: "Work Orders",
        items: snapshot.meta.workOrders.map((w) => ({
          id: String(w.id),
          label: `[${w.enabled ? "ON" : "OFF"}] ${w.reactionCode} x${w.batchSize}`,
        })),
        cursor: 0,
        filtering: false,
        filterQuery: "",
      };
      pushMode(ui, "JOBS");
    } else if (key === "z") {
      ui.activeList = {
        title: "Stocks",
        items: Object.entries(snapshot.meta.stocks)
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([code, count]) => ({ id: code, label: `${code}: ${count}` })),
        cursor: 0,
        filtering: false,
        filterQuery: "",
      };
      pushMode(ui, "STOCKS");
    } else if (key === "W") {
      const wx = snapshot.meta.camX + ui.cursorX;
      const wy = snapshot.meta.camY + ui.cursorY;
      const existing = ui.zWatches.findIndex((zw) => zw.z === ui.cameraZ);
      if (existing >= 0) {
        ui.zWatches.splice(existing, 1);
      } else {
        if (ui.zWatches.length >= SNAPSHOT_MAX_ZWATCHES) ui.zWatches.shift();
        ui.zWatches.push({
          x: Math.max(0, wx - Math.floor(ZWATCH_SIZE / 2)),
          y: Math.max(0, wy - Math.floor(ZWATCH_SIZE / 2)),
          z: ui.cameraZ,
        });
      }
      ui.statusMessage = `Z-Watch pinned: ${ui.zWatches.length}/${SNAPSHOT_MAX_ZWATCHES}`;
    } else if (key === "S") {
      actions.push({ kind: "REQUEST_SAVE" });
    } else if (key === "Q") {
      pushMode(ui, "QUICKFORT");
    } else if (key === "P") {
      ui.showStockpileBorders = !ui.showStockpileBorders;
    }
    return { commands, actions };
  }

  // Modal confirm / special verbs.
  const worldX = snapshot.meta.camX + ui.cursorX;
  const worldY = snapshot.meta.camY + ui.cursorY;

  if (ui.mode === "DESIGNATE") {
    if (key === "Enter") {
      if (ui.activeList !== null) {
        const sel = getFilteredItems(ui.activeList)[ui.activeList.cursor];
        if (sel !== undefined) {
          ui.selectedDesignation =
            sel.id === "CANCEL"
              ? "CANCEL"
              : (Number.parseInt(sel.id, 10) as 1 | 2 | 3 | 4 | 5 | 6 | 7);
        }
        ui.activeList = null;
      }
      if (ui.pendingBoxStart === null) {
        ui.pendingBoxStart = { x: worldX, y: worldY, z: ui.cameraZ };
        ui.statusMessage = `Corner 1 set at (${worldX},${worldY},${ui.cameraZ})`;
      } else {
        const p0 = ui.pendingBoxStart;
        if (ui.selectedDesignation === "CANCEL") {
          commands.push({
            kind: "CancelDesignation",
            x0: p0.x,
            y0: p0.y,
            z0: p0.z,
            x1: worldX,
            y1: worldY,
            z1: ui.cameraZ,
          });
        } else {
          commands.push({
            kind: "DesignateBox",
            x0: p0.x,
            y0: p0.y,
            z0: p0.z,
            x1: worldX,
            y1: worldY,
            z1: ui.cameraZ,
            designation: ui.selectedDesignation,
          });
        }
        ui.pendingBoxStart = null;
        popMode(ui);
      }
    }
    return { commands, actions };
  }

  if (ui.mode === "BUILD") {
    if (key === "Enter") {
      if (ui.activeList !== null) {
        const sel = getFilteredItems(ui.activeList)[ui.activeList.cursor];
        if (sel !== undefined) ui.selectedWorkshopCode = sel.id;
        ui.activeList = null;
        ui.statusMessage = `Place ${ui.selectedWorkshopCode ?? ""}: Enter to confirm`;
      } else if (ui.selectedWorkshopCode !== null) {
        commands.push({
          kind: "PlaceBuilding",
          workshopCode: ui.selectedWorkshopCode,
          x: worldX,
          y: worldY,
          z: ui.cameraZ,
        });
        popMode(ui);
      }
    }
    return { commands, actions };
  }

  if (ui.mode === "STOCKPILE") {
    if (key === "Enter") {
      if (ui.activeList !== null) {
        const sel = getFilteredItems(ui.activeList)[ui.activeList.cursor];
        if (sel !== undefined) ui.selectedStockpilePreset = sel.id as StockpilePresetCode;
        ui.activeList = null;
      }
      if (ui.pendingBoxStart === null) {
        ui.pendingBoxStart = { x: worldX, y: worldY, z: ui.cameraZ };
      } else {
        const p0 = ui.pendingBoxStart;
        commands.push({
          kind: "CreateStockpile",
          x0: p0.x,
          y0: p0.y,
          z0: p0.z,
          x1: worldX,
          y1: worldY,
          z1: ui.cameraZ,
          presetCode: ui.selectedStockpilePreset,
        });
        ui.pendingBoxStart = null;
        popMode(ui);
      }
    }
    return { commands, actions };
  }

  if (ui.mode === "ZONE") {
    if (key === "f") {
      if (ui.activeList !== null) {
        const sel = getFilteredItems(ui.activeList)[ui.activeList.cursor];
        if (sel !== undefined) {
          ui.selectedZoneRole = Number.parseInt(sel.id, 10) as
            | 1
            | 2
            | 3
            | 4
            | 5
            | 6
            | 7
            | 8
            | 9
            | 10
            | 11;
        }
      }
      commands.push({
        kind: "FloodFillZone",
        role: ui.selectedZoneRole,
        x: worldX,
        y: worldY,
        z: ui.cameraZ,
      });
      popMode(ui);
      return { commands, actions };
    }
    if (key === "Enter") {
      if (ui.activeList !== null) {
        const sel = getFilteredItems(ui.activeList)[ui.activeList.cursor];
        if (sel !== undefined) {
          ui.selectedZoneRole = Number.parseInt(sel.id, 10) as
            | 1
            | 2
            | 3
            | 4
            | 5
            | 6
            | 7
            | 8
            | 9
            | 10
            | 11;
        }
        ui.activeList = null;
      }
      if (ui.pendingBoxStart === null) {
        ui.pendingBoxStart = { x: worldX, y: worldY, z: ui.cameraZ };
      } else {
        const p0 = ui.pendingBoxStart;
        commands.push({
          kind: "CreateZone",
          role: ui.selectedZoneRole,
          x0: p0.x,
          y0: p0.y,
          z0: p0.z,
          x1: worldX,
          y1: worldY,
          z1: ui.cameraZ,
        });
        ui.pendingBoxStart = null;
        popMode(ui);
      }
    }
    return { commands, actions };
  }

  if (ui.mode === "QUERY") {
    const cell = decodeSnapshotCell(snapshot, ui.cursorX, ui.cursorY);
    if (cell.buildingId > 0) {
      if (key === "s") {
        commands.push({
          kind: "ToggleBuildingSuspend",
          buildingId: asBuildingId(cell.buildingId),
          suspended: !cell.buildingUserSuspended,
        });
      } else if (key === "p") {
        commands.push({
          kind: "PullLever",
          buildingId: asBuildingId(cell.buildingId),
        });
      } else if (key === "l") {
        const b = snapshot.meta.buildings.find((it) => it.id === cell.buildingId);
        const currentlyActive = b !== undefined ? b.activeState === 1 : false;
        commands.push({
          kind: "SetBuildingActive",
          buildingId: asBuildingId(cell.buildingId),
          active: !currentlyActive,
        });
      } else if (key === "x") {
        commands.push({
          kind: "CancelBuilding",
          buildingId: asBuildingId(cell.buildingId),
        });
        popMode(ui);
      } else if (key === "r") {
        const b = snapshot.meta.buildings.find((it) => it.id === cell.buildingId);
        const wsId = b !== undefined ? raws.workshopTypeIdByCode[b.workshopCode] : undefined;
        const firstReaction =
          wsId !== undefined
            ? raws.reactionsById.find((r) => r !== undefined && r.workshopTypeId === wsId)
            : undefined;
        if (firstReaction !== undefined) {
          commands.push({
            kind: "QueueWorkshopReaction",
            buildingId: asBuildingId(cell.buildingId),
            reactionCode: firstReaction.code,
          });
        }
      }
    }
    return { commands, actions };
  }

  return { commands, actions };
}

/**
 * Trivial ~30-line mouse adapter mapping clicks, wheel, and drag directly
 * to keyboard cursor positions and modal key actions.
 */
export function handleMouseInput(
  ui: ClientUiState,
  event: MouseInputEvent,
  tileSizePx: number,
  snapshot: SnapshotFrame,
  raws: RawRegistry,
): { readonly commands: Command[]; readonly actions: UiAction[] } {
  const col = Math.floor(event.pixelX / tileSizePx);
  const row = Math.floor(event.pixelY / tileSizePx);
  const inMap = col >= 0 && col < snapshot.viewCols && row >= 0 && row < snapshot.viewRows;

  if (event.kind === "WHEEL") {
    const delta = event.deltaY ?? 0;
    const key = ui.activeList !== null ? (delta > 0 ? "j" : "k") : delta > 0 ? ">" : "<";
    return handleKeyInput(ui, { key }, snapshot, raws);
  }
  if (event.kind === "RIGHT_CLICK") {
    return handleKeyInput(ui, { key: "Escape" }, snapshot, raws);
  }
  if (!inMap) return { commands: [], actions: [] };

  ui.cursorX = col;
  ui.cursorY = row;
  if (event.kind === "DRAG_START") {
    ui.pendingBoxStart = {
      x: snapshot.meta.camX + col,
      y: snapshot.meta.camY + row,
      z: ui.cameraZ,
    };
    return { commands: [], actions: [] };
  }
  if (event.kind === "CLICK" || event.kind === "DRAG_END") {
    return handleKeyInput(ui, { key: "Enter" }, snapshot, raws);
  }
  return { commands: [], actions: [] };
}
