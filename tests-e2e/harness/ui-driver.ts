import path from "node:path";
import {
  buildFrameGeometry,
  type ClientUiState,
  type CursorInspection,
  createClientUiState,
  createHeadlessRenderBackend,
  createSoundSenseBridge,
  createTilesetManager,
  type FrameGeometry,
  type HeadlessBackendState,
  handleKeyInput,
  inspectCursorTile,
  type KeyInputEvent,
  parseSoundSenseXml,
  type RenderBackend,
  type SoundSenseBridge,
  type SoundSink,
  type TilesetManager,
  type UiAction,
  type UiMode,
} from "@adit/client-sdl";
import {
  type AnnouncementEntry,
  type Command,
  createDoubleBufferedSnapshot,
  createReadonlyWorldView,
  type DoubleBufferedSnapshot,
  publishSnapshot,
  readSnapshot,
  type SnapshotFrame,
} from "@adit/protocol";
import type { RawRegistry } from "@adit/raws";
import type { WorldState } from "@adit/sim-core";

const DEFAULT_ASSETS_DIR = path.resolve(import.meta.dir, "..", "..", "data", "assets");

export type HeadlessBackendInstance = RenderBackend & {
  readonly state: HeadlessBackendState;
};

export interface HeadlessUiSession {
  readonly ui: ClientUiState;
  readonly snapshotBuf: DoubleBufferedSnapshot;
  readonly tilesetManager: TilesetManager;
  readonly backend: HeadlessBackendInstance;
  readonly raws: RawRegistry;
  publish(
    world: WorldState,
    opts?: {
      readonly camX?: number;
      readonly camY?: number;
      readonly camZ?: number;
      readonly paused?: boolean;
      readonly cursorTile?: { readonly x: number; readonly y: number; readonly z: number };
      readonly announcements?: readonly AnnouncementEntry[];
    },
  ): SnapshotFrame;
  pressKey(
    event: KeyInputEvent,
    frame: SnapshotFrame,
  ): { readonly commands: Command[]; readonly actions: UiAction[] };
  pressKeys(
    keys: readonly string[],
    frame: SnapshotFrame,
  ): { readonly commands: Command[]; readonly actions: UiAction[] };
  inspectCursor(frame: SnapshotFrame): CursorInspection;
  renderFrame(frame: SnapshotFrame): FrameGeometry;
}

export function createHeadlessUiSession(options: {
  readonly raws: RawRegistry;
  readonly viewCols?: number;
  readonly viewRows?: number;
  readonly cameraZ?: number;
  readonly initialMode?: UiMode;
  readonly assetsDir?: string;
}): HeadlessUiSession {
  const ui = createClientUiState(options.cameraZ ?? 0, options.initialMode ?? "NORMAL");
  const snapshotBuf = createDoubleBufferedSnapshot(options.viewCols ?? 48, options.viewRows ?? 32);
  const tilesetManager = createTilesetManager(options.assetsDir ?? DEFAULT_ASSETS_DIR);
  const backend = createHeadlessRenderBackend();
  backend.init("adit-e2e", 800, 600);
  backend.uploadAtlas(tilesetManager.current);
  const raws = options.raws;

  return {
    ui,
    snapshotBuf,
    tilesetManager,
    backend,
    raws,
    publish(world, opts) {
      const view = createReadonlyWorldView(world);
      const rawCamX = opts?.camX ?? ui.cameraX;
      const rawCamY = opts?.camY ?? ui.cameraY;
      const rawCamZ = opts?.camZ ?? ui.cameraZ;
      const clampedCamX = Math.max(
        0,
        Math.min(Math.max(0, view.width - snapshotBuf.viewCols), rawCamX),
      );
      const clampedCamY = Math.max(
        0,
        Math.min(Math.max(0, view.height - snapshotBuf.viewRows), rawCamY),
      );
      const clampedCamZ = Math.max(0, Math.min(view.depth - 1, rawCamZ));
      const cursorTile = opts?.cursorTile ?? {
        x: clampedCamX + ui.cursorX,
        y: clampedCamY + ui.cursorY,
        z: clampedCamZ,
      };
      publishSnapshot(snapshotBuf, view, {
        camX: rawCamX,
        camY: rawCamY,
        camZ: rawCamZ,
        paused: opts?.paused ?? false,
        cursorTile,
        ...(opts?.announcements !== undefined ? { announcements: opts.announcements } : {}),
      });
      return readSnapshot(snapshotBuf);
    },
    pressKey(event, frame) {
      return handleKeyInput(ui, event, frame, raws);
    },
    pressKeys(keys, frame) {
      const commands: Command[] = [];
      const actions: UiAction[] = [];
      for (const key of keys) {
        const res = handleKeyInput(ui, { key }, frame, raws);
        for (const cmd of res.commands) {
          commands.push(cmd);
        }
        for (const act of res.actions) {
          actions.push(act);
        }
      }
      return { commands, actions };
    },
    inspectCursor(frame) {
      return inspectCursorTile(frame, ui.cursorX, ui.cursorY, raws);
    },
    renderFrame(frame) {
      const geom = buildFrameGeometry(frame, ui, tilesetManager.current, raws);
      backend.presentFrame(geom);
      return geom;
    },
  };
}

export function createTestSoundSenseBridge(xmlText: string, sink?: SoundSink): SoundSenseBridge {
  const pack = parseSoundSenseXml(xmlText);
  return createSoundSenseBridge(pack, sink);
}
