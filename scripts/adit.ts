import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  buildFrameGeometry,
  createClientUiState,
  createHeadlessRenderBackend,
  createSdl3RenderBackend,
  createTilesetManager,
  getSdl3LibraryCandidates,
  handleKeyInput,
  handleMouseInput,
  reloadTileset,
} from "@adit/client-sdl";
import {
  type CivCommand,
  type CivUiSnapshot,
  type Command,
  createCommandRingBuffer,
  createDoubleBufferedSnapshot,
  isCivCommand,
  isSimCommand,
  readSnapshot,
  type SimCommand,
  tryPushCommand,
} from "@adit/protocol";
import { createStarterRawRegistry } from "@adit/raws";

const IS_COMPILED_BINARY =
  import.meta.url.includes("$bunfs") ||
  import.meta.url.includes("~BUN") ||
  import.meta.url.includes("%7EBUN") ||
  import.meta.dir.includes("$bunfs") ||
  import.meta.dir.includes("~BUN");

function resolveAssetsDir(): string {
  const candidates = [
    path.join(path.dirname(process.execPath), "data", "assets"),
    path.join(process.cwd(), "data", "assets"),
    path.resolve(import.meta.dir, "..", "data", "assets"),
  ];
  for (const dir of candidates) {
    if (existsSync(dir)) return dir;
  }
  return path.resolve(import.meta.dir, "..", "data", "assets");
}

function resolveWorkerSpecifier(name: string): string {
  const besideExe = path.join(path.dirname(process.execPath), "workers", `${name}.js`);
  if (existsSync(besideExe)) return besideExe;
  const ext = IS_COMPILED_BINARY ? "js" : "ts";
  return new URL(`./workers/${name}.${ext}`, import.meta.url).href;
}

function createBundledWorkers(): {
  readonly fortWorker: Worker;
  readonly macroWorker: Worker;
  readonly persistWorker: Worker;
} {
  const fortWorker = new Worker(resolveWorkerSpecifier("fortress-worker"));
  const macroWorker = new Worker(resolveWorkerSpecifier("macro-world-worker"));
  const persistWorker = new Worker(resolveWorkerSpecifier("persistence-worker"));
  for (const [name, worker] of [
    ["fortress-worker", fortWorker],
    ["macro-world-worker", macroWorker],
    ["persistence-worker", persistWorker],
  ] as const) {
    worker.onerror = (err) => {
      console.error(`[adit] ${name} error:`, err.message);
    };
  }
  return { fortWorker, macroWorker, persistWorker };
}

export async function runClientLauncher(args: readonly string[]): Promise<void> {
  const headless = args.includes("--headless") || args.includes("--smoke");
  const maxFramesIdx = args.indexOf("--frames");
  const maxFrames =
    maxFramesIdx >= 0 ? Number.parseInt(args[maxFramesIdx + 1] ?? "10", 10) : headless ? 10 : 0;
  const socketIdx = args.indexOf("--socket");
  const socketPath = socketIdx >= 0 ? args[socketIdx + 1] : undefined;

  const raws = createStarterRawRegistry();
  const tilesetMgr = createTilesetManager(resolveAssetsDir());
  const commandRing = createCommandRingBuffer();
  const snapshotBuf = createDoubleBufferedSnapshot(48, 30);

  let backend = headless ? createHeadlessRenderBackend() : createSdl3RenderBackend();
  if (backend === null) {
    console.error(
      `[adit] SDL3 library not found (tried: ${getSdl3LibraryCandidates().join(", ")}). Falling back to headless backend.`,
    );
    backend = createHeadlessRenderBackend();
  }

  const { fortWorker, macroWorker, persistWorker } = createBundledWorkers();

  const seed = 0x0ad17202;
  let nextReq = 1;
  const pendingIpcRpc = new Map<number, number>(); // worker requestId -> persistWorker rpcId

  fortWorker.onmessage = (
    ev: MessageEvent<{
      type: string;
      requestId?: number;
      filePath?: string;
      bytes?: Uint8Array;
      hash?: string;
      tick?: number;
      dayIndex?: number;
      civCommands?: readonly CivCommand[];
      commands?: readonly CivCommand[];
      result?: unknown;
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
    } else if (msg.type === "FORT_DAY_BOUNDARY") {
      macroWorker.postMessage({
        type: "ADVANCE_DAY",
        dayIndex: msg.dayIndex,
        civCommands: msg.civCommands ?? [],
      });
    } else if (msg.type === "CIV_COMMANDS_EMITTED" && msg.commands !== undefined) {
      macroWorker.postMessage({
        type: "CIV_COMMANDS",
        commands: msg.commands,
      });
    } else if (msg.type === "IPC_QUERY_RESULT" && msg.requestId !== undefined) {
      const rpcId = pendingIpcRpc.get(msg.requestId);
      if (rpcId !== undefined) {
        pendingIpcRpc.delete(msg.requestId);
        persistWorker.postMessage({ type: "IPC_RESPONSE", rpcId, result: msg.result });
      }
    }
  };

  macroWorker.onmessage = (
    ev: MessageEvent<{
      type: string;
      requestId?: number;
      filePath?: string;
      bytes?: Uint8Array;
      hash?: string;
      day?: number;
      civSnapshot?: CivUiSnapshot;
      simCommands?: readonly SimCommand[];
      report?: unknown;
    }>,
  ) => {
    const msg = ev.data;
    if (msg.type === "READY" || msg.type === "CIV_LOAD_DONE") {
      fortWorker.postMessage({
        type: "UPDATE_CIV_SNAPSHOT",
        civSnapshot: msg.civSnapshot,
      });
    } else if (msg.type === "CIV_SNAPSHOT") {
      const rpcId = msg.requestId !== undefined ? pendingIpcRpc.get(msg.requestId) : undefined;
      if (rpcId !== undefined && msg.requestId !== undefined) {
        pendingIpcRpc.delete(msg.requestId);
        persistWorker.postMessage({ type: "IPC_RESPONSE", rpcId, result: msg.civSnapshot });
      } else {
        fortWorker.postMessage({
          type: "UPDATE_CIV_SNAPSHOT",
          civSnapshot: msg.civSnapshot,
        });
      }
    } else if (msg.type === "LEGENDS_RESULT" && msg.requestId !== undefined) {
      const rpcId = pendingIpcRpc.get(msg.requestId);
      if (rpcId !== undefined) {
        pendingIpcRpc.delete(msg.requestId);
        persistWorker.postMessage({ type: "IPC_RESPONSE", rpcId, result: msg.report });
      }
    } else if (msg.type === "DAY_STEPPED" || msg.type === "CIV_COMMANDS_DONE") {
      if (msg.simCommands !== undefined && msg.simCommands.length > 0) {
        fortWorker.postMessage({
          type: "APPLY_BOUNDARY_SIM_COMMANDS",
          commands: msg.simCommands,
        });
      }
      fortWorker.postMessage({
        type: "UPDATE_CIV_SNAPSHOT",
        civSnapshot: msg.civSnapshot,
      });
    } else if (
      msg.type === "CIV_SAVE_PAYLOAD" &&
      msg.bytes !== undefined &&
      msg.filePath !== undefined
    ) {
      persistWorker.postMessage({
        type: "WRITE_SAVE",
        requestId: msg.requestId ?? nextReq++,
        filePath: msg.filePath,
        bytes: msg.bytes,
        hash: msg.hash ?? "",
        tick: msg.day ?? 0,
      });
    }
  };

  persistWorker.onmessage = (
    ev: MessageEvent<{ type: string; rpcId?: number; kind?: string; payload?: unknown }>,
  ) => {
    const msg = ev.data;
    if (msg.type !== "IPC_REQUEST" || msg.rpcId === undefined) return;
    const rpcId = msg.rpcId;
    if (msg.kind === "query") {
      const qKind = String(msg.payload);
      const reqId = nextReq++;
      pendingIpcRpc.set(reqId, rpcId);
      if (qKind === "legends") {
        macroWorker.postMessage({ type: "QUERY_LEGENDS", requestId: reqId });
      } else if (qKind === "civ") {
        macroWorker.postMessage({ type: "QUERY_CIV_SNAPSHOT", requestId: reqId });
      } else {
        fortWorker.postMessage({ type: "IPC_QUERY", requestId: reqId, kind: qKind });
      }
    } else if (msg.kind === "dispatch") {
      const rawCmds = Array.isArray(msg.payload) ? (msg.payload as Command[]) : [];
      const simCmds = rawCmds.filter(isSimCommand);
      const civCmds = rawCmds.filter(isCivCommand);
      if (simCmds.length > 0) {
        fortWorker.postMessage({ type: "IPC_COMMANDS", requestId: nextReq++, commands: simCmds });
      }
      if (civCmds.length > 0) {
        macroWorker.postMessage({ type: "CIV_COMMANDS", requestId: nextReq++, commands: civCmds });
      }
      persistWorker.postMessage({
        type: "IPC_RESPONSE",
        rpcId,
        result: { applied: rawCmds.length },
      });
    } else if (msg.kind === "save") {
      const filePath = String(msg.payload);
      const reqId = nextReq++;
      fortWorker.postMessage({ type: "REQUEST_SAVE", requestId: reqId, filePath });
      macroWorker.postMessage({
        type: "REQUEST_CIV_SAVE",
        requestId: reqId + 1,
        filePath: `${filePath}.adciv`,
      });
      persistWorker.postMessage({
        type: "IPC_RESPONSE",
        rpcId,
        result: { saved: true, path: filePath },
      });
    }
  };

  if (socketPath !== undefined) {
    persistWorker.postMessage({ type: "START_IPC", socketPath });
  }
  macroWorker.postMessage({ type: "INIT", seed });
  fortWorker.postMessage({
    type: "INIT",
    seed,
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
          const reqId = nextReq++;
          fortWorker.postMessage({
            type: "REQUEST_SAVE",
            requestId: reqId,
            filePath: path.join(tmpdir(), "adit-autosave.adiz"),
          });
          macroWorker.postMessage({
            type: "REQUEST_CIV_SAVE",
            requestId: reqId + 1,
            filePath: path.join(tmpdir(), "adit-autosave.adciv"),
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
  macroWorker.postMessage({ type: "STOP" });
  persistWorker.postMessage({ type: "STOP" });
  fortWorker.terminate();
  macroWorker.terminate();
  persistWorker.terminate();
}

if (import.meta.main) {
  const cliArgs = process.argv.slice(2);
  if (cliArgs[0] === "arena") {
    const { runArenaCli } = await import("./arena");
    await runArenaCli(cliArgs.slice(1));
  } else if (cliArgs[0] === "render-timelapse") {
    const { runTimelapseCli } = await import("./timelapse-cli");
    await runTimelapseCli(cliArgs.slice(1));
  } else {
    await runClientLauncher(cliArgs);
  }
}
