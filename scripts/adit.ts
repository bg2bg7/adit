import path from "node:path";
import {
  buildFrameGeometry,
  createClientUiState,
  createHeadlessRenderBackend,
  createSdl3RenderBackend,
  createTilesetManager,
  handleKeyInput,
  handleMouseInput,
  reloadTileset,
} from "@adit/client-sdl";
import {
  createCommandRingBuffer,
  createDoubleBufferedSnapshot,
  readSnapshot,
  tryPushCommand,
} from "@adit/protocol";
import { createStarterRawRegistry } from "@adit/raws";

const REPO_ROOT = path.resolve(import.meta.dir, "..");
const ASSETS_DIR = path.join(REPO_ROOT, "data", "assets");

export async function runClientLauncher(args: readonly string[]): Promise<void> {
  const headless = args.includes("--headless") || args.includes("--smoke");
  const maxFramesIdx = args.indexOf("--frames");
  const maxFrames =
    maxFramesIdx >= 0 ? Number.parseInt(args[maxFramesIdx + 1] ?? "10", 10) : headless ? 10 : 0;

  const raws = createStarterRawRegistry();
  const tilesetMgr = createTilesetManager(ASSETS_DIR);
  const commandRing = createCommandRingBuffer();
  const snapshotBuf = createDoubleBufferedSnapshot(48, 30);

  const backend = headless
    ? createHeadlessRenderBackend()
    : (createSdl3RenderBackend() ?? createHeadlessRenderBackend());

  const fortWorker = new Worker(new URL("./workers/fortress-worker.ts", import.meta.url).href);
  const persistWorker = new Worker(
    new URL("./workers/persistence-worker.ts", import.meta.url).href,
  );

  let nextReq = 1;
  fortWorker.onmessage = (
    ev: MessageEvent<{
      type: string;
      requestId?: number;
      filePath?: string;
      bytes?: Uint8Array;
      hash?: string;
      tick?: number;
    }>,
  ) => {
    const msg = ev.data;
    if (msg.type === "SAVE_PAYLOAD" && msg.bytes !== undefined && msg.filePath !== undefined) {
      persistWorker.postMessage({
        type: "WRITE_SAVE",
        requestId: msg.requestId ?? nextReq++,
        filePath: msg.filePath,
        bytes: msg.bytes,
        hash: msg.hash ?? "",
        tick: msg.tick ?? 0,
      });
    }
  };

  fortWorker.postMessage({
    type: "INIT",
    seed: 0x0ad17202,
    width: 64,
    height: 64,
    depth: 64,
    aquifer: false,
    dwarfCount: 7,
    commandRingSab: commandRing.sab,
    snapshotSab: snapshotBuf.sab,
    tickIntervalMs: 25,
  });

  const initialFrame = readSnapshot(snapshotBuf);
  const ui = createClientUiState(initialFrame.meta.camZ);
  const initialGeom = buildFrameGeometry(initialFrame, ui, tilesetMgr.current, raws);
  backend.init("Adit", initialGeom.totalWidthPx, initialGeom.totalHeightPx);
  backend.uploadAtlas(tilesetMgr.current);

  let frames = 0;
  let running = true;
  while (running && (maxFrames === 0 || frames < maxFrames)) {
    const snapshot = readSnapshot(snapshotBuf);
    const events = backend.pollEvents();
    for (const ev of events) {
      if (ev.kind === "QUIT") {
        running = false;
        break;
      }
      const res =
        ev.kind === "KEY"
          ? handleKeyInput(ui, ev.event, snapshot, raws)
          : handleMouseInput(ui, ev.event, tilesetMgr.current.tileWidth, snapshot, raws);
      for (const cmd of res.commands) {
        tryPushCommand(commandRing, cmd);
      }
      for (const act of res.actions) {
        if (act.kind === "RELOAD_TILESET") {
          backend.uploadAtlas(reloadTileset(tilesetMgr));
        } else if (act.kind === "MOVE_CAMERA_Z") {
          fortWorker.postMessage({ type: "SET_CAMERA", camZ: ui.cameraZ, zWatches: ui.zWatches });
        } else if (act.kind === "TOGGLE_PAUSE") {
          fortWorker.postMessage({ type: "SET_PAUSED", paused: !snapshot.meta.paused });
        } else if (act.kind === "REQUEST_SAVE") {
          fortWorker.postMessage({
            type: "REQUEST_SAVE",
            requestId: nextReq++,
            filePath: "/tmp/adit-autosave.adiz",
          });
        } else if (act.kind === "QUIT") {
          running = false;
        }
      }
    }

    const geom = buildFrameGeometry(snapshot, ui, tilesetMgr.current, raws);
    backend.presentFrame(geom);
    frames += 1;
    await Bun.sleep(16);
  }

  backend.destroy();
  fortWorker.postMessage({ type: "STOP" });
  persistWorker.postMessage({ type: "STOP" });
  fortWorker.terminate();
  persistWorker.terminate();
}

if (import.meta.main) {
  await runClientLauncher(process.argv.slice(2));
}
