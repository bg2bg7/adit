import type {
  Command,
  SnapshotCellView,
  SnapshotFrame,
  StockpilePresetCode,
  ZWatchConfig,
} from "@adit/protocol";
import { decodeSnapshotCell, SNAPSHOT_MAX_ZWATCHES, ZWATCH_SIZE } from "@adit/protocol";
import {
  ALL_LABOR_TAGS,
  asBuildingId,
  asUnitId,
  asWorkOrderId,
  LABOR_BIT_BY_TAG,
  type RawRegistry,
} from "@adit/raws";

export type UiMode =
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
  | "TREASURY";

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
}

export interface MouseInputEvent {
  readonly kind: "CLICK" | "RIGHT_CLICK" | "WHEEL" | "DRAG_START" | "DRAG_END";
  readonly pixelX: number;
  readonly pixelY: number;
  readonly deltaY?: number;
}

export interface UiAction {
  readonly kind: "RELOAD_TILESET" | "TOGGLE_PAUSE" | "MOVE_CAMERA_Z" | "REQUEST_SAVE" | "QUIT";
  readonly deltaZ?: number;
}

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
  paneIndex: number;
  statusMessage: string;
}

export function createClientUiState(cameraZ = 0): ClientUiState {
  return {
    mode: "NORMAL",
    modalStack: [],
    cursorX: 0,
    cursorY: 0,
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
    paneIndex: 0,
    statusMessage: "Ready",
  };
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
  const matName = raws.materialsById[cell.materialId]?.name ?? "Air";
  const parts = [`(${worldX},${worldY},${cell.visibleZ})`];
  if (depthTag.length > 0) parts.push(depthTag);
  parts.push(matName);
  if (cell.liquidDepth > 0) parts.push(`L:${cell.liquidDepth}/7`);
  if (cell.topItemCount > 0) {
    const itName = raws.itemTypesById[cell.topItemTypeId]?.name ?? "Item";
    parts.push(`${itName} x${cell.topItemCount}`);
  }
  if (cell.topUnitId > 0) parts.push(`Unit #${cell.topUnitId}`);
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
    case "NORMAL":
      return "d:Dig b:Build p:Stock i:Zone q:Query k:Look u:Units e:Econ j:Jobs z:Stocks W:ZWatch Tab:Therapist";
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
      return "hjkl/Arrows:Move [Z-N] cross-z Esc:Back";
    case "THERAPIST":
      return "hjkl:Cell Space:Toggle l:Lock s:Sort Enter:Apply Esc:Back";
    case "TREASURY":
      return "j/k:Row Space/Enter:Toggle h/l/-/+:Adjust Esc:Back";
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

  // Escape pops modal stack.
  if (key === "Escape") {
    if (ui.mode !== "NORMAL") popMode(ui);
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

  // Movement keys (when in NORMAL, LOOK, or box/placement targeting).
  if (key === "ArrowLeft" || (key === "h" && ui.activeList === null)) {
    ui.cursorX -= 1;
    clampCursor(ui, snapshot);
    return { commands, actions };
  }
  if (key === "ArrowRight" || (key === "l" && ui.activeList === null)) {
    ui.cursorX += 1;
    clampCursor(ui, snapshot);
    return { commands, actions };
  }
  if (key === "ArrowUp" || (key === "k" && ui.activeList === null && ui.mode !== "NORMAL")) {
    ui.cursorY -= 1;
    clampCursor(ui, snapshot);
    return { commands, actions };
  }
  if (key === "ArrowDown" || (key === "j" && ui.activeList === null && ui.mode !== "NORMAL")) {
    ui.cursorY += 1;
    clampCursor(ui, snapshot);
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
