import { existsSync, readdirSync, statSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import {
  buildFrameGeometry,
  createClientUiState,
  createHeadlessRenderBackend,
  createSdl3RenderBackend,
  createTilesetManager,
  evaluateSmartTimePolicy,
  getSdl3LibraryCandidates,
  handleKeyInput,
  handleMouseInput,
  reloadTileset,
  type SaveSlotSummary,
} from "@adit/client-sdl";
import {
  type CivCommand,
  type CivUiSnapshot,
  type Command,
  createCommandRingBuffer,
  createDoubleBufferedSnapshot,
  type EmbarkSitePreview,
  isCivCommand,
  isSimCommand,
  readSnapshot,
  type SimCommand,
  tryPushCommand,
} from "@adit/protocol";
import { asNodeId, createStarterRawRegistry } from "@adit/raws";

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

function resolveSaveDir(): string {
  const override = process.env["ADIT_SAVE_DIR"];
  if (override !== undefined && override.length > 0) return override;
  if (process.platform === "win32") {
    const appData = process.env["APPDATA"] ?? homedir();
    return path.join(appData, "Adit", "saves");
  }
  return path.join(homedir(), ".local", "share", "adit", "saves");
}

function formatModifiedTimestamp(ms: number): string {
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function listSaveSlots(saveDir: string): readonly SaveSlotSummary[] {
  if (!existsSync(saveDir)) return [];
  const entries: { readonly slot: SaveSlotSummary; readonly mtimeMs: number }[] = [];
  for (const file of readdirSync(saveDir)) {
    if (!file.endsWith(".adiz")) continue;
    const fullPath = path.join(saveDir, file);
    try {
      const st = statSync(fullPath);
      if (!st.isFile()) continue;
      entries.push({
        mtimeMs: st.mtimeMs,
        slot: {
          name: file.slice(0, -".adiz".length),
          filePath: fullPath,
          modifiedLabel: formatModifiedTimestamp(st.mtimeMs),
          sizeKb: Math.max(1, Math.round(st.size / 1024)),
        },
      });
    } catch {
      // Skip unreadable entries.
    }
  }
  entries.sort((a, b) => b.mtimeMs - a.mtimeMs);
  return entries.map((e) => e.slot);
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

  const saveDir = resolveSaveDir();
  let currentSeed = 0x0ad17202;
  let currentSaveName = `fortress-${currentSeed.toString(16)}`;
  let nextReq = 1;
  const pendingIpcRpc = new Map<number, number>(); // worker requestId -> persistWorker rpcId
  const pendingLoads = new Map<number, { readonly kind: "FORT" | "CIV"; readonly name: string }>();

  const initialFrame = readSnapshot(snapshotBuf);
  const ui = createClientUiState(initialFrame.meta.camZ, headless ? "NORMAL" : "MAIN_MENU");
  ui.saveSlots = listSaveSlots(saveDir);
  let awaitingWorkerReady = true;
  let lastSentCursorX = -1;
  let lastSentCursorY = -1;
  let lastSentCursorZ = -1;

  const sendCameraAndCursor = (camX: number, camY: number, camZ: number): void => {
    const cursorWorldX = camX + ui.cursorX;
    const cursorWorldY = camY + ui.cursorY;
    const cursorWorldZ = camZ;
    lastSentCursorX = cursorWorldX;
    lastSentCursorY = cursorWorldY;
    lastSentCursorZ = cursorWorldZ;
    fortWorker.postMessage({
      type: "SET_CAMERA",
      camX,
      camY,
      camZ,
      zWatches: ui.zWatches,
      cursorWorldX,
      cursorWorldY,
      cursorWorldZ,
    });
  };

  fortWorker.onmessage = (
    ev: MessageEvent<{
      type: string;
      requestId?: number;
      filePath?: string;
      bytes?: Uint8Array;
      hash?: string;
      tick?: number;
      camX?: number;
      camY?: number;
      camZ?: number;
      cursorWorldX?: number;
      cursorWorldY?: number;
      cursorWorldZ?: number;
      dayIndex?: number;
      civCommands?: readonly CivCommand[];
      commands?: readonly CivCommand[];
      result?: unknown;
    }>,
  ) => {
    const msg = ev.data;
    if (msg.type === "READY" || msg.type === "LOAD_DONE") {
      if (msg.camX !== undefined) ui.cameraX = msg.camX;
      if (msg.camY !== undefined) ui.cameraY = msg.camY;
      if (msg.camZ !== undefined) ui.cameraZ = msg.camZ;
      const targetWorldX = msg.cursorWorldX ?? ui.cameraX + Math.floor(snapshotBuf.viewCols / 2);
      const targetWorldY = msg.cursorWorldY ?? ui.cameraY + Math.floor(snapshotBuf.viewRows / 2);
      ui.cursorX = Math.max(0, Math.min(snapshotBuf.viewCols - 1, targetWorldX - ui.cameraX));
      ui.cursorY = Math.max(0, Math.min(snapshotBuf.viewRows - 1, targetWorldY - ui.cameraY));
      lastSentCursorX = ui.cameraX + ui.cursorX;
      lastSentCursorY = ui.cameraY + ui.cursorY;
      lastSentCursorZ = ui.cameraZ;
      awaitingWorkerReady = false;
      if (msg.type === "LOAD_DONE") {
        ui.hasActiveWorld = true;
        ui.modalStack.length = 0;
        ui.mode = "NORMAL";
        ui.statusMessage = `Loaded ${currentSaveName} (tick ${msg.tick ?? 0})`;
      } else if (ui.hasActiveWorld) {
        ui.statusMessage = `Ready (seed ${currentSeed})`;
      }
    } else if (
      msg.type === "SAVE_PAYLOAD" &&
      msg.bytes !== undefined &&
      msg.filePath !== undefined
    ) {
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
      seed?: number;
      fortressNodeId?: number;
      sites?: readonly EmbarkSitePreview[];
    }>,
  ) => {
    const msg = ev.data;
    if (msg.type === "EMBARK_PREVIEW_READY") {
      ui.embarkSites = msg.sites ?? [];
      const defaultIdx =
        msg.fortressNodeId !== undefined
          ? ui.embarkSites.findIndex((s) => s.nodeId === msg.fortressNodeId)
          : -1;
      ui.embarkSiteCursor = Math.max(defaultIdx, 0);
      ui.statusMessage = `Loaded ${ui.embarkSites.length} embark sites (seed ${msg.seed ?? currentSeed})`;
    } else if (msg.type === "READY" || msg.type === "CIV_LOAD_DONE") {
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
    ev: MessageEvent<{
      type: string;
      rpcId?: number;
      requestId?: number;
      kind?: string;
      payload?: unknown;
      filePath?: string;
      bytes?: Uint8Array;
      tick?: number;
      error?: string;
    }>,
  ) => {
    const msg = ev.data;
    if (msg.type === "SAVE_DONE" && msg.filePath !== undefined) {
      if (msg.filePath.endsWith(".adiz")) {
        ui.saveSlots = listSaveSlots(saveDir);
        ui.statusMessage = `Saved ${path.basename(msg.filePath, ".adiz")} (tick ${msg.tick ?? 0})`;
      }
      return;
    }
    if (msg.type === "LOAD_RESULT" && msg.requestId !== undefined && msg.bytes !== undefined) {
      const pending = pendingLoads.get(msg.requestId);
      if (pending !== undefined) {
        pendingLoads.delete(msg.requestId);
        if (pending.kind === "FORT") {
          currentSaveName = pending.name;
          awaitingWorkerReady = true;
          fortWorker.postMessage({
            type: "LOAD_BYTES",
            requestId: msg.requestId,
            bytes: msg.bytes,
          });
          fortWorker.postMessage({ type: "SET_PAUSED", paused: false });
        } else {
          macroWorker.postMessage({
            type: "LOAD_CIV_BYTES",
            requestId: msg.requestId,
            bytes: msg.bytes,
          });
        }
      }
      return;
    }
    if (msg.type === "LOAD_ERROR" && msg.requestId !== undefined) {
      const pending = pendingLoads.get(msg.requestId);
      pendingLoads.delete(msg.requestId);
      if (pending?.kind === "FORT") {
        ui.statusMessage = `Load failed: ${msg.error ?? "unknown error"}`;
      }
      return;
    }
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
  macroWorker.postMessage({ type: "INIT", seed: currentSeed });
  fortWorker.postMessage({
    type: "INIT",
    seed: currentSeed,
    width: 64,
    height: 64,
    depth: 64,
    aquifer: false,
    dwarfCount: 7,
    commandRingSab: commandRing.sab,
    snapshotSab: snapshotBuf.sab,
    tickIntervalMs: 25,
  });
  if (!headless) {
    fortWorker.postMessage({ type: "SET_PAUSED", paused: true });
  }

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
        } else if (act.kind === "TOGGLE_FULLSCREEN") {
          const isFs = backend.toggleFullscreen();
          ui.statusMessage = isFs ? "Fullscreen ON (F11 to exit)" : "Windowed mode";
        } else if (act.kind === "MOVE_CAMERA_Z") {
          sendCameraAndCursor(ui.cameraX, ui.cameraY, ui.cameraZ);
        } else if (act.kind === "MOVE_CAMERA") {
          sendCameraAndCursor(act.camX, act.camY, act.camZ);
        } else if (act.kind === "MOVE_CURSOR") {
          sendCameraAndCursor(ui.cameraX, ui.cameraY, ui.cameraZ);
        } else if (act.kind === "TOGGLE_PAUSE") {
          fortWorker.postMessage({ type: "SET_PAUSED", paused: !snapshot.meta.paused });
        } else if (act.kind === "SET_PAUSED") {
          fortWorker.postMessage({ type: "SET_PAUSED", paused: act.paused });
        } else if (act.kind === "STEP_TICK") {
          fortWorker.postMessage({ type: "SET_PAUSED", paused: true });
          fortWorker.postMessage({ type: "STEP_ONCE", count: 1 });
        } else if (act.kind === "SET_SPEED") {
          fortWorker.postMessage({ type: "SET_SPEED", speedMultiplier: act.speedMultiplier });
        } else if (act.kind === "REQUEST_EMBARK_PREVIEW") {
          macroWorker.postMessage({
            type: "PREVIEW_EMBARK_WORLD",
            requestId: nextReq++,
            seed: act.seed,
          });
        } else if (act.kind === "START_NEW_GAME") {
          currentSeed = act.seed;
          currentSaveName = `fortress-${currentSeed.toString(16)}`;
          awaitingWorkerReady = true;
          ui.cameraX = 0;
          ui.cameraY = 0;
          ui.cursorX = 0;
          ui.cursorY = 0;
          macroWorker.postMessage({
            type: "INIT",
            seed: act.seed,
            ...(act.embarkNodeId !== undefined ? { embarkNodeId: asNodeId(act.embarkNodeId) } : {}),
          });
          fortWorker.postMessage({
            type: "INIT",
            seed: act.seed,
            width: act.width,
            height: act.height,
            depth: act.depth,
            aquifer: act.aquifer,
            dwarfCount: act.dwarfCount,
            commandRingSab: commandRing.sab,
            snapshotSab: snapshotBuf.sab,
            tickIntervalMs: 25,
          });
        } else if (act.kind === "REFRESH_SAVES") {
          ui.saveSlots = listSaveSlots(saveDir);
        } else if (act.kind === "REQUEST_SAVE") {
          const slotName = act.slotName ?? currentSaveName;
          const basePath = path.join(saveDir, slotName);
          const reqId = nextReq++;
          fortWorker.postMessage({
            type: "REQUEST_SAVE",
            requestId: reqId,
            filePath: `${basePath}.adiz`,
          });
          macroWorker.postMessage({
            type: "REQUEST_CIV_SAVE",
            requestId: reqId + 1,
            filePath: `${basePath}.adciv`,
          });
          ui.statusMessage = `Saving ${slotName}...`;
        } else if (act.kind === "REQUEST_LOAD") {
          const fortReq = nextReq++;
          pendingLoads.set(fortReq, { kind: "FORT", name: act.name });
          persistWorker.postMessage({
            type: "LOAD_SAVE",
            requestId: fortReq,
            filePath: act.filePath,
          });
          const civPath = `${act.filePath.replace(/\.adiz$/, "")}.adciv`;
          if (existsSync(civPath)) {
            const civReq = nextReq++;
            pendingLoads.set(civReq, { kind: "CIV", name: act.name });
            persistWorker.postMessage({
              type: "LOAD_SAVE",
              requestId: civReq,
              filePath: civPath,
            });
          }
        } else if (act.kind === "QUIT") {
          running = false;
        }
      }
    }

    if (
      !awaitingWorkerReady &&
      (ui.cameraX + ui.cursorX !== lastSentCursorX ||
        ui.cameraY + ui.cursorY !== lastSentCursorY ||
        ui.cameraZ !== lastSentCursorZ)
    ) {
      sendCameraAndCursor(ui.cameraX, ui.cameraY, ui.cameraZ);
    }

    if (ui.hasActiveWorld && ui.mode !== "MAIN_MENU" && !awaitingWorkerReady) {
      for (const pAct of evaluateSmartTimePolicy(ui, snapshot)) {
        if (pAct.kind === "SET_PAUSED") {
          fortWorker.postMessage({ type: "SET_PAUSED", paused: pAct.paused });
        } else if (pAct.kind === "SET_SPEED") {
          fortWorker.postMessage({ type: "SET_SPEED", speedMultiplier: pAct.speedMultiplier });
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
