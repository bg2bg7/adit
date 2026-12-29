import { describe, expect, test } from "bun:test";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import {
  buildFrameGeometry,
  convertRgba8ToFloatColors,
  createClientUiState,
  createHeadlessRenderBackend,
  createTilesetManager,
  decodePngRgba,
  decodeSdl3Event,
  decodeSdl3Keycode,
  encodePngRgba,
  getFilteredItems,
  getSdl3LibraryCandidates,
  handleKeyInput,
  handleMouseInput,
  inspectCursorTile,
  loadQuickfortPreview,
  matchTilesetOverride,
  parseSeedString,
  reloadTileset,
  SDL3_REQUIRED_SYMBOLS,
  type Sdl3MouseDragState,
} from "@adit/client-sdl";
import { parseQuickfortCsv } from "@adit/plugins-std";
import {
  createDoubleBufferedSnapshot,
  createReadonlyWorldView,
  publishSnapshot,
  readSnapshot,
} from "@adit/protocol";
import { createStarterRawRegistry, LABOR_BIT_MINING } from "@adit/raws";
import { loadDiorama, SpatterFlag, setTileLiquid, setTileSpatter } from "@adit/sim-core";

const ASSETS_DIR = path.resolve(import.meta.dir, "..", "data", "assets");

describe("@adit/client-sdl clean-room atlases, compositor, UI, and backend", () => {
  test("PNG codec round-trips RGBA data and generated 18x18 / 9x18 atlases are valid", () => {
    const sample = new Uint8Array([
      255, 0, 0, 255, 0, 255, 0, 128, 0, 0, 255, 255, 255, 255, 255, 0,
    ]);
    const encoded = encodePngRgba(2, 2, sample);
    const decoded = decodePngRgba(encoded);
    expect(decoded.width).toBe(2);
    expect(decoded.height).toBe(2);
    expect(decoded.rgba).toEqual(sample);

    const mapAtlas = decodePngRgba(readFileSync(path.join(ASSETS_DIR, "cp437_18x18.png")));
    const uiAtlas = decodePngRgba(readFileSync(path.join(ASSETS_DIR, "ui_9x18.png")));
    expect(mapAtlas.width).toBe(16 * 18);
    expect(mapAtlas.height).toBe(16 * 18);
    expect(uiAtlas.width).toBe(16 * 9);
    expect(uiAtlas.height).toBe(16 * 18);
    expect(SDL3_REQUIRED_SYMBOLS.includes("SDL_RenderGeometryRaw")).toBe(true);
  });

  test("external tileset pack overrides and F5 hot-reload bump generation", () => {
    const tmpDir = `/tmp/adit-tileset-test-${process.pid}-${Date.now()}`;
    mkdirSync(tmpDir, { recursive: true });
    try {
      writeFileSync(
        path.join(tmpDir, "tileset.toml"),
        `[tileset]\nname = "custom-pack"\ntileWidth = 18\ntileHeight = 18\nuiWidth = 9\nuiHeight = 18\n`,
      );
      writeFileSync(path.join(tmpDir, "colors.toml"), `[palette]\nc14 = [255, 100, 0]\n`);
      writeFileSync(
        path.join(tmpDir, "overrides.toml"),
        `[[override]]\nentityTag = "DWARF"\nglyphCode = 2\ncolorIndex = 14\n`,
      );

      const mgr = createTilesetManager(ASSETS_DIR, tmpDir);
      expect(mgr.current.name).toBe("custom-pack");
      expect(mgr.current.generation).toBe(1);
      expect(mgr.current.palette[14]).toEqual([255, 100, 0, 255]);
      expect(matchTilesetOverride(mgr.current, { entityTag: "DWARF" })?.glyphCode).toBe(2);

      // Modify override file and hot-reload.
      writeFileSync(
        path.join(tmpDir, "overrides.toml"),
        `[[override]]\nentityTag = "DWARF"\nglyphCode = 64\ncolorIndex = 10\n`,
      );
      const reloaded = reloadTileset(mgr);
      expect(reloaded.generation).toBe(2);
      expect(matchTilesetOverride(reloaded, { entityTag: "DWARF" })?.glyphCode).toBe(64);
    } finally {
      rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  test("5-layer compositor renders terrain, depth dimming, cliff edges, fluids, pips, ghosts, and Z-Watch PiP", () => {
    const raws = createStarterRawRegistry();
    const h = loadDiorama({
      raws,
      layers: [
        ["##########", "#........#", "#........#", "#........#", "##########"],
        ["##########", "#..____..#", "#..____..#", "#........#", "##########"],
      ],
    });
    h.dispatch({ kind: "SpawnDebugEntity", entityKind: "DWARF", x: 1, y: 1, z: 1 });
    h.dispatch({ kind: "SpawnDebugEntity", entityKind: "BOULDER", x: 1, y: 2, z: 1, count: 5 });
    h.dispatch({
      kind: "CreateStockpile",
      x0: 1,
      y0: 2,
      z0: 1,
      x1: 2,
      y1: 2,
      z1: 1,
      presetCode: "ALL",
    });
    h.dispatch({
      kind: "PlaceBuilding",
      workshopCode: "BED_BUILDING",
      x: 7,
      y: 2,
      z: 1,
    });
    h.dispatch({
      kind: "DesignateBox",
      x0: 0,
      y0: 0,
      z0: 1,
      x1: 1,
      y1: 0,
      z1: 1,
      designation: 1,
    });
    setTileLiquid(h.world.grid, 3, 3, 1, 4);
    setTileSpatter(h.world.grid, 4, 3, 1, SpatterFlag.BLOOD);
    h.runTicks(1);

    const snapBuf = createDoubleBufferedSnapshot(10, 5);
    publishSnapshot(snapBuf, createReadonlyWorldView(h.world), {
      camX: 0,
      camY: 0,
      camZ: 1,
      paused: false,
      zWatches: [{ x: 0, y: 0, z: 0 }],
    });
    const frame = readSnapshot(snapBuf);
    const ui = createClientUiState(1);
    const qf = parseQuickfortCsv("#dig\nd,d\n", 1, 1, 1);
    loadQuickfortPreview(ui, qf.commands, qf.ghosts);

    // Cross-z cursor snap looking down through open space at (3,1) sees z=0 with [Z-1] tag.
    const insp = inspectCursorTile(frame, 3, 1, raws);
    expect(insp.depthOffset).toBe(1);
    expect(insp.depthTag).toBe("[Z-1]");

    const tileset = createTilesetManager(ASSETS_DIR).current;
    const geom = buildFrameGeometry(frame, ui, tileset, raws);
    expect(geom.layerCounts.terrain).toBeGreaterThan(100);
    expect(geom.layerCounts.fluid).toBeGreaterThanOrEqual(2);
    expect(geom.layerCounts.structures).toBeGreaterThanOrEqual(5);
    expect(geom.layerCounts.items).toBeGreaterThanOrEqual(2); // boulder + 2x2 stack pip
    expect(geom.layerCounts.units).toBeGreaterThanOrEqual(2); // dwarf + 1px status bar
    expect(geom.layerCounts.overlays).toBeGreaterThanOrEqual(4); // designations + ghosts + cursor
    expect(geom.layerCounts.zWatch).toBe(20 * 20);

    const backend = createHeadlessRenderBackend();
    expect(backend.init("Adit", geom.totalWidthPx, geom.totalHeightPx)).toBe(true);
    backend.uploadAtlas(tileset);
    backend.presentFrame(geom);
    expect(backend.state.frameCount).toBe(1);
    expect(backend.state.lastTextureGeneration).toBe(1);
  });

  test("FilterableList, 0.47 modal verbs, Therapist batched SetUnitLabor, and mouse mapping work end-to-end", () => {
    const raws = createStarterRawRegistry();
    const h = loadDiorama({
      raws,
      layers: [["########", "#......#", "#......#", "#......#", "########"]],
    });
    h.dispatch({ kind: "SpawnDebugEntity", entityKind: "DWARF", x: 1, y: 1, z: 0 });
    h.runTicks(1);

    const snapBuf = createDoubleBufferedSnapshot(8, 5);
    publishSnapshot(snapBuf, createReadonlyWorldView(h.world), {
      camX: 0,
      camY: 0,
      camZ: 0,
      paused: false,
    });
    const frame = readSnapshot(snapBuf);
    const ui = createClientUiState(0);

    // Open Build list, fuzzy filter for "Still", Esc exits filter, Enter picks workshop, Enter places.
    handleKeyInput(ui, { key: "b" }, frame, raws);
    expect(ui.mode).toBe("BUILD");
    handleKeyInput(ui, { key: "/" }, frame, raws);
    for (const ch of "stl") handleKeyInput(ui, { key: ch }, frame, raws);
    expect(ui.activeList).not.toBeNull();
    if (ui.activeList !== null) {
      expect(getFilteredItems(ui.activeList).some((it) => it.id === "STILL")).toBe(true);
    }
    handleKeyInput(ui, { key: "Escape" }, frame, raws); // exit filter
    handleKeyInput(ui, { key: "Enter" }, frame, raws); // select STILL
    const placeRes = handleKeyInput(ui, { key: "Enter" }, frame, raws); // place at cursor
    expect(placeRes.commands[0]?.kind).toBe("PlaceBuilding");

    // Zone 1-key flood-fill.
    handleKeyInput(ui, { key: "i" }, frame, raws);
    const ffRes = handleKeyInput(ui, { key: "f" }, frame, raws);
    expect(ffRes.commands[0]?.kind).toBe("FloodFillZone");

    // Tab Therapist matrix: toggle MINING off and lock specialist, apply batched SetUnitLabor.
    handleKeyInput(ui, { key: "Tab" }, frame, raws);
    expect(ui.mode).toBe("THERAPIST");
    handleKeyInput(ui, { key: " " }, frame, raws); // toggle col 0 (MINING)
    handleKeyInput(ui, { key: "L", shift: true }, frame, raws); // toggle specialist lock
    const labRes = handleKeyInput(ui, { key: "Enter" }, frame, raws);
    expect(labRes.commands.length).toBe(1);
    const cmd = labRes.commands[0];
    expect(cmd?.kind).toBe("SetUnitLabor");
    if (cmd?.kind === "SetUnitLabor") {
      expect((cmd.updates[0]?.laborMask ?? 0) & LABOR_BIT_MINING).toBe(0);
      expect(cmd.updates[0]?.onlyAssignedLabors).toBe(true);
    }

    // F5 tileset reload action.
    const reloadRes = handleKeyInput(ui, { key: "F5" }, frame, raws);
    expect(reloadRes.actions[0]?.kind).toBe("RELOAD_TILESET");

    // Mouse mapping: wheel changes z-level, click moves cursor & emits Enter in designate mode.
    const wheelRes = handleMouseInput(
      ui,
      { kind: "WHEEL", pixelX: 36, pixelY: 36, deltaY: -1 },
      18,
      frame,
      raws,
    );
    expect(wheelRes.actions[0]?.kind).toBe("MOVE_CAMERA_Z");
    handleKeyInput(ui, { key: "d" }, frame, raws);
    handleKeyInput(ui, { key: "Enter" }, frame, raws); // pick Mine
    handleMouseInput(ui, { kind: "DRAG_START", pixelX: 18, pixelY: 18 }, 18, frame, raws);
    const dragEnd = handleMouseInput(
      ui,
      { kind: "DRAG_END", pixelX: 54, pixelY: 36 },
      18,
      frame,
      raws,
    );
    expect(dragEnd.commands[0]?.kind).toBe("DesignateBox");
  });

  test("RELATIONS modal ('r') emits AddRelation/RemoveRelation and LOOK ('k') renders tether highlights", () => {
    const raws = createStarterRawRegistry();
    const h = loadDiorama({
      raws,
      layers: [["########", "#......#", "#......#", "#......#", "########"]],
    });
    h.dispatch({ kind: "SpawnDebugEntity", entityKind: "DWARF", x: 1, y: 1, z: 0 });
    h.dispatch({ kind: "SpawnDebugEntity", entityKind: "DWARF", x: 5, y: 1, z: 0 });
    h.runTicks(1);

    const view0 = createReadonlyWorldView(h.world);
    const units0 = view0.listUnits();
    const actor = units0[0];
    const target = units0[1];
    expect(actor).toBeDefined();
    expect(target).toBeDefined();
    if (actor === undefined || target === undefined) return;

    h.dispatch({
      kind: "AddRelation",
      relationKind: "ESCORT",
      actorUnitId: actor.id,
      target: { kind: "UNIT", unitId: target.id },
      leashTiles: 3,
    });
    h.runTicks(1);

    const snapBuf = createDoubleBufferedSnapshot(8, 5);
    publishSnapshot(snapBuf, createReadonlyWorldView(h.world), {
      camX: 0,
      camY: 0,
      camZ: 0,
      paused: false,
    });
    const frame = readSnapshot(snapBuf);
    expect(frame.meta.relations.length).toBeGreaterThanOrEqual(1);

    const ui = createClientUiState(0);
    const actorSnap = frame.meta.units.find((u) => u.id === actor.id);
    expect(actorSnap).toBeDefined();
    ui.cursorX = actorSnap?.x ?? 1;
    ui.cursorY = actorSnap?.y ?? 1;
    const tileset = createTilesetManager(ASSETS_DIR).current;

    const normalGeom = buildFrameGeometry(frame, ui, tileset, raws);
    // Enter LOOK mode over the escort unit -> Layer 5 overlays increase from tether highlight quads.
    handleKeyInput(ui, { key: "k" }, frame, raws);
    expect(ui.mode).toBe("LOOK");
    const lookGeom = buildFrameGeometry(frame, ui, tileset, raws);
    expect(lookGeom.layerCounts.overlays).toBeGreaterThan(normalGeom.layerCounts.overlays);

    // Return to NORMAL and open RELATIONS modal with 'r'.
    handleKeyInput(ui, { key: "Escape" }, frame, raws);
    expect(ui.mode).toBe("NORMAL");
    handleKeyInput(ui, { key: "r" }, frame, raws);
    expect(ui.mode).toBe("RELATIONS");

    // Cycle relation kind with 'l', emit AddRelation with 'a', RemoveRelation with 'x', Esc back.
    const prevKindIdx = ui.relationKindIndex;
    handleKeyInput(ui, { key: "l" }, frame, raws);
    expect(ui.relationKindIndex).not.toBe(prevKindIdx);

    const addRes = handleKeyInput(ui, { key: "a" }, frame, raws);
    expect(addRes.commands[0]?.kind).toBe("AddRelation");

    const remRes = handleKeyInput(ui, { key: "x" }, frame, raws);
    expect(remRes.commands[0]?.kind).toBe("RemoveRelation");

    handleKeyInput(ui, { key: "Escape" }, frame, raws);
    expect(ui.mode).toBe("NORMAL");
  });

  test("SDL3 library candidates resolve platform-specific shared library names", () => {
    const winCandidates = getSdl3LibraryCandidates("win32", "/nonexistent", "/nonexistent");
    expect(winCandidates).toContain("SDL3.dll");

    const macCandidates = getSdl3LibraryCandidates("darwin", "/nonexistent", "/nonexistent");
    expect(macCandidates).toContain("libSDL3.0.dylib");

    const linuxCandidates = getSdl3LibraryCandidates("linux", "/nonexistent", "/nonexistent");
    expect(linuxCandidates).toContain("libSDL3.so.0");
  });

  test("convertRgba8ToFloatColors converts packed RGBA8 to normalized SDL_FColor floats and reuses buffers", () => {
    const src = new Uint8Array([0, 255, 128, 64]);
    const out = convertRgba8ToFloatColors(src);
    expect(out.length).toBe(4);
    expect(out[0]).toBeCloseTo(0, 6);
    expect(out[1]).toBeCloseTo(1, 6);
    expect(out[2]).toBeCloseTo(128 / 255, 6);
    expect(out[3]).toBeCloseTo(64 / 255, 6);

    const reused = convertRgba8ToFloatColors(new Uint8Array([255, 0, 255, 0]), out);
    expect(reused).toBe(out);
    expect(reused[0]).toBeCloseTo(1, 6);
    expect(reused[1]).toBeCloseTo(0, 6);
  });

  test("decodeSdl3Keycode and decodeSdl3Event map SDL3 binary events to keyboard, mouse, and quit inputs", () => {
    // Keycode mapping (special keys, shifted letters, shifted symbols).
    expect(decodeSdl3Keycode(0x0d, 0)).toEqual({ key: "Enter" });
    expect(decodeSdl3Keycode(0x1b, 0)).toEqual({ key: "Escape" });
    expect(decodeSdl3Keycode(0x4000003e, 0)).toEqual({ key: "F5" });
    expect(decodeSdl3Keycode(0x40000050, 0)).toEqual({ key: "ArrowLeft" });
    expect(decodeSdl3Keycode(0x6c, 0x0001)).toEqual({ key: "L", shift: true });
    expect(decodeSdl3Keycode(0x2c, 0x0001)).toEqual({ key: "<", shift: true });
    expect(decodeSdl3Keycode(0x2e, 0x0002)).toEqual({ key: ">", shift: true });

    const drag: Sdl3MouseDragState = { leftDown: false, downX: 0, downY: 0 };
    const buf = new Uint8Array(128);
    const view = new DataView(buf.buffer);

    // SDL_EVENT_QUIT (0x100) and SDL_EVENT_WINDOW_CLOSE_REQUESTED (0x203).
    view.setUint32(0, 0x100, true);
    expect(decodeSdl3Event(buf, drag)).toEqual([{ kind: "QUIT" }]);
    view.setUint32(0, 0x203, true);
    expect(decodeSdl3Event(buf, drag)).toEqual([{ kind: "QUIT" }]);

    // SDL_EVENT_KEY_DOWN (0x300): key='d' (0x64), mod=0.
    buf.fill(0);
    view.setUint32(0, 0x300, true);
    view.setUint32(28, 0x64, true);
    view.setUint16(32, 0, true);
    expect(decodeSdl3Event(buf, drag)).toEqual([{ kind: "KEY", event: { key: "d" } }]);

    // Left click (down then up within drag threshold -> CLICK).
    buf.fill(0);
    view.setUint32(0, 0x401, true);
    view.setUint8(24, 1);
    view.setFloat32(28, 36, true);
    view.setFloat32(32, 54, true);
    expect(decodeSdl3Event(buf, drag)).toEqual([]);

    buf.fill(0);
    view.setUint32(0, 0x402, true);
    view.setUint8(24, 1);
    view.setFloat32(28, 38, true);
    view.setFloat32(32, 54, true);
    expect(decodeSdl3Event(buf, drag)).toEqual([
      { kind: "MOUSE", event: { kind: "CLICK", pixelX: 38, pixelY: 54 } },
    ]);

    // Left drag (down then up beyond threshold -> DRAG_START + DRAG_END).
    buf.fill(0);
    view.setUint32(0, 0x401, true);
    view.setUint8(24, 1);
    view.setFloat32(28, 18, true);
    view.setFloat32(32, 18, true);
    expect(decodeSdl3Event(buf, drag)).toEqual([]);

    buf.fill(0);
    view.setUint32(0, 0x402, true);
    view.setUint8(24, 1);
    view.setFloat32(28, 72, true);
    view.setFloat32(32, 54, true);
    expect(decodeSdl3Event(buf, drag)).toEqual([
      { kind: "MOUSE", event: { kind: "DRAG_START", pixelX: 18, pixelY: 18 } },
      { kind: "MOUSE", event: { kind: "DRAG_END", pixelX: 72, pixelY: 54 } },
    ]);

    // Right click -> RIGHT_CLICK.
    buf.fill(0);
    view.setUint32(0, 0x401, true);
    view.setUint8(24, 3);
    view.setFloat32(28, 90, true);
    view.setFloat32(32, 18, true);
    expect(decodeSdl3Event(buf, drag)).toEqual([
      { kind: "MOUSE", event: { kind: "RIGHT_CLICK", pixelX: 90, pixelY: 18 } },
    ]);

    // Mouse wheel up (y=+1 normal -> deltaY=-1) and flipped (y=+1 flipped -> deltaY=+1).
    buf.fill(0);
    view.setUint32(0, 0x403, true);
    view.setFloat32(28, 1, true);
    view.setUint32(32, 0, true);
    view.setFloat32(36, 40, true);
    view.setFloat32(40, 60, true);
    expect(decodeSdl3Event(buf, drag)).toEqual([
      { kind: "MOUSE", event: { kind: "WHEEL", pixelX: 40, pixelY: 60, deltaY: -1 } },
    ]);

    view.setUint32(32, 1, true); // SDL_MOUSEWHEEL_FLIPPED
    expect(decodeSdl3Event(buf, drag)).toEqual([
      { kind: "MOUSE", event: { kind: "WHEEL", pixelX: 40, pixelY: 60, deltaY: 1 } },
    ]);

    // F11 and Alt+Enter keycode decoding for fullscreen.
    expect(decodeSdl3Keycode(0x40000044, 0)).toEqual({ key: "F11" });
    expect(decodeSdl3Keycode(0x0d, 0x0100)).toEqual({ key: "Enter", alt: true });
  });

  test("fullscreen hotkeys, camera edge/fast panning, and main/new/load/pause menus work end-to-end", () => {
    const raws = createStarterRawRegistry();
    const h = loadDiorama({
      raws,
      layers: [Array.from({ length: 16 }, () => "################")],
    });
    h.runTicks(1);

    // Viewport 8x6 inside a 16x16 world so panning has 8x10 range.
    const snapBuf = createDoubleBufferedSnapshot(8, 6);
    publishSnapshot(snapBuf, createReadonlyWorldView(h.world), {
      camX: 0,
      camY: 0,
      camZ: 0,
      paused: false,
    });
    const frame = readSnapshot(snapBuf);
    const tileset = createTilesetManager(ASSETS_DIR).current;

    // 1. Main menu -> New Fortress -> configure seed/depth/aquifer/dwarves -> Embark.
    const ui = createClientUiState(0, "MAIN_MENU");
    expect(buildFrameGeometry(frame, ui, tileset, raws).layerCounts.ui).toBeGreaterThan(20);

    // F11 & Alt+Enter emit TOGGLE_FULLSCREEN even from Main Menu.
    expect(handleKeyInput(ui, { key: "F11" }, frame, raws).actions[0]?.kind).toBe(
      "TOGGLE_FULLSCREEN",
    );
    expect(handleKeyInput(ui, { key: "Enter", alt: true }, frame, raws).actions[0]?.kind).toBe(
      "TOGGLE_FULLSCREEN",
    );
    const headless = createHeadlessRenderBackend();
    expect(headless.isFullscreen()).toBe(false);
    expect(headless.toggleFullscreen()).toBe(true);
    expect(headless.isFullscreen()).toBe(true);

    // Navigate to "New Fortress" (row 1) and open NEW_GAME.
    handleKeyInput(ui, { key: "ArrowDown" }, frame, raws);
    handleKeyInput(ui, { key: "Enter" }, frame, raws);
    expect(ui.mode).toBe("NEW_GAME");
    expect(buildFrameGeometry(frame, ui, tileset, raws).layerCounts.ui).toBeGreaterThan(20);

    // Edit seed, toggle depth to 96, aquifer to ON, dwarves to 14, and embark.
    ui.newGame.seedText = "my-fort";
    expect(parseSeedString("my-fort")).toBeGreaterThan(0);
    handleKeyInput(ui, { key: "ArrowDown" }, frame, raws); // row 1: depth
    handleKeyInput(ui, { key: "ArrowRight" }, frame, raws);
    expect(ui.newGame.depth).toBe(96);
    handleKeyInput(ui, { key: "ArrowDown" }, frame, raws); // row 2: aquifer
    handleKeyInput(ui, { key: " " }, frame, raws);
    expect(ui.newGame.aquifer).toBe(true);
    handleKeyInput(ui, { key: "ArrowDown" }, frame, raws); // row 3: dwarves
    handleKeyInput(ui, { key: "ArrowRight" }, frame, raws);
    expect(ui.newGame.dwarfCount).toBe(14);
    handleKeyInput(ui, { key: "ArrowDown" }, frame, raws); // row 4: Embark
    const embarkRes = handleKeyInput(ui, { key: "Enter" }, frame, raws);
    expect(ui.mode).toBe("NORMAL");
    expect(embarkRes.actions[0]?.kind).toBe("START_NEW_GAME");
    if (embarkRes.actions[0]?.kind === "START_NEW_GAME") {
      expect(embarkRes.actions[0].depth).toBe(96);
      expect(embarkRes.actions[0].aquifer).toBe(true);
      expect(embarkRes.actions[0].dwarfCount).toBe(14);
    }

    // 2. Camera edge panning & Shift+Arrow fast panning.
    ui.cursorX = frame.viewCols - 1;
    const edgePan = handleKeyInput(ui, { key: "ArrowRight" }, frame, raws);
    expect(ui.cameraX).toBe(1);
    expect(edgePan.actions[0]).toEqual({ kind: "MOVE_CAMERA", camX: 1, camY: 0, camZ: 0 });

    const fastPan = handleKeyInput(ui, { key: "ArrowDown", shift: true }, frame, raws);
    expect(ui.cameraY).toBe(8);
    expect(fastPan.actions[0]).toEqual({ kind: "MOVE_CAMERA", camX: 1, camY: 8, camZ: 0 });

    // 3. Pause Menu (Esc from NORMAL) -> Save, and Load screen.
    handleKeyInput(ui, { key: "Escape" }, frame, raws);
    expect(ui.mode).toBe("PAUSE_MENU");
    expect(buildFrameGeometry(frame, ui, tileset, raws).layerCounts.ui).toBeGreaterThan(20);
    handleKeyInput(ui, { key: "ArrowDown" }, frame, raws); // row 1: Save
    const saveRes = handleKeyInput(ui, { key: "Enter" }, frame, raws);
    expect(saveRes.actions[0]?.kind).toBe("REQUEST_SAVE");
    expect(ui.mode).toBe("NORMAL");

    handleKeyInput(ui, { key: "Escape" }, frame, raws);
    ui.saveSlots = [
      {
        name: "fortress-1",
        filePath: "/tmp/fortress-1.adiz",
        modifiedLabel: "2026-12-29",
        sizeKb: 42,
      },
    ];
    handleKeyInput(ui, { key: "ArrowDown" }, frame, raws);
    handleKeyInput(ui, { key: "ArrowDown" }, frame, raws); // row 2: Load
    handleKeyInput(ui, { key: "Enter" }, frame, raws);
    expect(ui.mode).toBe("LOAD_GAME");
    expect(buildFrameGeometry(frame, ui, tileset, raws).layerCounts.ui).toBeGreaterThan(20);
    const loadRes = handleKeyInput(ui, { key: "Enter" }, frame, raws);
    expect(loadRes.actions[0]).toEqual({
      kind: "REQUEST_LOAD",
      filePath: "/tmp/fortress-1.adiz",
      name: "fortress-1",
    });
  });
});
