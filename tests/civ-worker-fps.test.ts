import { describe, expect, test } from "bun:test";
import { readFileSync, rmSync } from "node:fs";
import path from "node:path";
import { auditCivInvariants, deserializeCivWorld, hashCivWorld } from "@adit/civ-core";
import {
  buildFrameGeometry,
  createClientUiState,
  createHeadlessRenderBackend,
  createTilesetManager,
  handleKeyInput,
} from "@adit/client-sdl";
import {
  type CivCommand,
  type CivUiSnapshot,
  createCommandRingBuffer,
  createDoubleBufferedSnapshot,
  readSnapshot,
  type SimCommand,
} from "@adit/protocol";
import { createStarterRawRegistry } from "@adit/raws";
import {
  auditWorldInvariants,
  deserializeWorld,
  generateEmbarkWorld,
  hashWorld,
  stepWorld,
} from "@adit/sim-core";
import { runAditCtl } from "../scripts/adit-ctl";
import { decompressSaveZstd } from "../scripts/workers/persistence-codec";

const REPO_ROOT = path.resolve(import.meta.dir, "..");
const ASSETS_DIR = path.join(REPO_ROOT, "data", "assets");

function waitForMessage<T>(
  worker: Worker,
  predicate: (msg: T) => boolean,
  timeoutMs = 10000,
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      worker.removeEventListener("message", onMsg);
      reject(new Error(`Timed out waiting for worker message after ${timeoutMs}ms`));
    }, timeoutMs);
    const onMsg = (ev: MessageEvent<T>) => {
      if (predicate(ev.data)) {
        clearTimeout(timer);
        worker.removeEventListener("message", onMsg);
        resolve(ev.data);
      }
    };
    worker.addEventListener("message", onMsg);
  });
}

describe("Phase 5 Gate 4 — Dedicated macro-world worker isolation, < 0.1 ms overhead, 60 FPS, and 4-worker IPC", () => {
  test("enabling macro-world-worker adds < 0.1 ms/tick overhead and keeps NORMAL + CIV_MAP rendering < 16.67 ms", async () => {
    const raws = createStarterRawRegistry();
    const tileset = createTilesetManager(ASSETS_DIR).current;
    const backend = createHeadlessRenderBackend();
    const macroUrl = new URL("../scripts/workers/macro-world-worker.ts", import.meta.url).href;
    const macroWorker = new Worker(macroUrl);

    try {
      const readyPromise = waitForMessage<{ type: string; civSnapshot: CivUiSnapshot }>(
        macroWorker,
        (m) => m.type === "READY",
      );
      macroWorker.postMessage({ type: "INIT", seed: 0x51a07, nodeCount: 56 });
      const ready = await readyPromise;

      const worldSolo = generateEmbarkWorld({
        width: 28,
        height: 28,
        depth: 24,
        seed: 0x51a08,
        raws,
        aquifer: false,
        dwarfCount: 7,
      });
      const worldCoupled = generateEmbarkWorld({
        width: 28,
        height: 28,
        depth: 24,
        seed: 0x51a08,
        raws,
        aquifer: false,
        dwarfCount: 7,
      });

      // Warm up JIT.
      for (let i = 0; i < 200; i++) {
        stepWorld(worldSolo, []);
        stepWorld(worldCoupled, []);
      }

      const t0 = performance.now();
      for (let i = 0; i < 1200; i++) {
        stepWorld(worldSolo, []);
      }
      const soloAvgMs = (performance.now() - t0) / 1200;

      const daySteppedPromise = waitForMessage<{ type: string; day: number }>(
        macroWorker,
        (m) => m.type === "DAY_STEPPED",
      );
      const t1 = performance.now();
      for (let i = 0; i < 1200; i++) {
        stepWorld(worldCoupled, []);
        if (i === 1199) {
          macroWorker.postMessage({ type: "ADVANCE_DAY", dayIndex: 1, civCommands: [] });
        }
      }
      const coupledAvgMs = (performance.now() - t1) / 1200;
      const stepped = await daySteppedPromise;
      expect(stepped.day).toBe(1);
      expect(coupledAvgMs - soloAvgMs).toBeLessThan(0.1);

      // Measure headless SDL3 frame rendering in NORMAL and CIV_MAP modes.
      const snapshotBuf = createDoubleBufferedSnapshot(28, 20);
      const fortUrl = new URL("../scripts/workers/fortress-worker.ts", import.meta.url).href;
      const fortWorker = new Worker(fortUrl);
      const commandRing = createCommandRingBuffer();
      try {
        const fortReady = waitForMessage<{ type: string; camZ: number }>(
          fortWorker,
          (m) => m.type === "READY",
        );
        fortWorker.postMessage({
          type: "INIT",
          seed: 0x51a08,
          width: 28,
          height: 28,
          depth: 24,
          aquifer: false,
          dwarfCount: 7,
          commandRingSab: commandRing.sab,
          snapshotSab: snapshotBuf.sab,
          tickIntervalMs: 0,
        });
        const fr = await fortReady;
        const snapUpdated = waitForMessage<{ type: string }>(
          fortWorker,
          (m) => m.type === "STEPPED",
        );
        fortWorker.postMessage({ type: "UPDATE_CIV_SNAPSHOT", civSnapshot: ready.civSnapshot });
        fortWorker.postMessage({ type: "STEP_ONCE", count: 1 });
        await snapUpdated;

        const ui = createClientUiState(fr.camZ);
        let maxFrameMs = 0;
        for (let f = 0; f < 6; f++) {
          const ft0 = performance.now();
          const snap = readSnapshot(snapshotBuf);
          const geom = buildFrameGeometry(snap, ui, tileset, raws);
          backend.presentFrame(geom);
          const dt = performance.now() - ft0;
          if (dt > maxFrameMs) maxFrameMs = dt;
        }
        const snap = readSnapshot(snapshotBuf);
        handleKeyInput(ui, { key: "c" }, snap, raws);
        for (let f = 0; f < 6; f++) {
          const ft0 = performance.now();
          const geom = buildFrameGeometry(snap, ui, tileset, raws);
          backend.presentFrame(geom);
          const dt = performance.now() - ft0;
          if (dt > maxFrameMs) maxFrameMs = dt;
        }
        expect(maxFrameMs).toBeLessThan(16.67);
      } finally {
        fortWorker.postMessage({ type: "STOP" });
        fortWorker.terminate();
      }
    } finally {
      macroWorker.postMessage({ type: "STOP" });
      macroWorker.terminate();
    }
  });

  test("4-worker topology round-trips FORT_DAY_BOUNDARY, live IPC legends/civ/economy, and Zstd .adiz/.adciv save/reload", async () => {
    const raws = createStarterRawRegistry();
    const commandRing = createCommandRingBuffer();
    const snapshotBuf = createDoubleBufferedSnapshot(24, 16);
    const socketPath = `/tmp/adit-4w-ipc-${process.pid}-${Date.now()}.sock`;
    const fortSavePath = `/tmp/adit-4w-fort-${process.pid}-${Date.now()}.adiz`;
    const civSavePath = `/tmp/adit-4w-civ-${process.pid}-${Date.now()}.adciv`;

    const fortWorker = new Worker(
      new URL("../scripts/workers/fortress-worker.ts", import.meta.url).href,
    );
    const macroWorker = new Worker(
      new URL("../scripts/workers/macro-world-worker.ts", import.meta.url).href,
    );
    const persistWorker = new Worker(
      new URL("../scripts/workers/persistence-worker.ts", import.meta.url).href,
    );

    const pendingIpc = new Map<number, number>();
    let nextReq = 1;
    let latestFortHash = "";
    let latestCivHash = "";

    const daySynced = new Promise<void>((resolve) => {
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
          result?: unknown;
        }>,
      ) => {
        const msg = ev.data;
        if (msg.type === "FORT_DAY_BOUNDARY") {
          macroWorker.postMessage({
            type: "ADVANCE_DAY",
            dayIndex: msg.dayIndex,
            civCommands: msg.civCommands ?? [],
          });
        } else if (msg.type === "STEPPED" && msg.hash !== undefined) {
          latestFortHash = msg.hash;
        } else if (
          msg.type === "SAVE_PAYLOAD" &&
          msg.bytes !== undefined &&
          msg.filePath !== undefined
        ) {
          latestFortHash = msg.hash ?? latestFortHash;
          persistWorker.postMessage({
            type: "WRITE_SAVE",
            requestId: msg.requestId ?? nextReq++,
            filePath: msg.filePath,
            bytes: msg.bytes,
            hash: msg.hash ?? "",
            tick: msg.tick ?? 0,
          });
        } else if (msg.type === "IPC_QUERY_RESULT" && msg.requestId !== undefined) {
          const rpcId = pendingIpc.get(msg.requestId);
          if (rpcId !== undefined) {
            pendingIpc.delete(msg.requestId);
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
        if (msg.type === "READY") {
          latestCivHash = msg.hash ?? "";
          fortWorker.postMessage({ type: "UPDATE_CIV_SNAPSHOT", civSnapshot: msg.civSnapshot });
        } else if (msg.type === "DAY_STEPPED") {
          latestCivHash = msg.hash ?? "";
          if (msg.simCommands !== undefined && msg.simCommands.length > 0) {
            fortWorker.postMessage({
              type: "APPLY_BOUNDARY_SIM_COMMANDS",
              commands: msg.simCommands,
            });
          }
          fortWorker.postMessage({ type: "UPDATE_CIV_SNAPSHOT", civSnapshot: msg.civSnapshot });
          resolve();
        } else if (msg.type === "CIV_SNAPSHOT" && msg.requestId !== undefined) {
          const rpcId = pendingIpc.get(msg.requestId);
          if (rpcId !== undefined) {
            pendingIpc.delete(msg.requestId);
            persistWorker.postMessage({ type: "IPC_RESPONSE", rpcId, result: msg.civSnapshot });
          }
        } else if (msg.type === "LEGENDS_RESULT" && msg.requestId !== undefined) {
          const rpcId = pendingIpc.get(msg.requestId);
          if (rpcId !== undefined) {
            pendingIpc.delete(msg.requestId);
            persistWorker.postMessage({ type: "IPC_RESPONSE", rpcId, result: msg.report });
          }
        } else if (
          msg.type === "CIV_SAVE_PAYLOAD" &&
          msg.bytes !== undefined &&
          msg.filePath !== undefined
        ) {
          latestCivHash = msg.hash ?? latestCivHash;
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
    });

    persistWorker.onmessage = (
      ev: MessageEvent<{ type: string; rpcId?: number; kind?: string; payload?: unknown }>,
    ) => {
      const msg = ev.data;
      if (msg.type !== "IPC_REQUEST" || msg.rpcId === undefined) return;
      const reqId = nextReq++;
      pendingIpc.set(reqId, msg.rpcId);
      if (msg.kind === "query") {
        const q = String(msg.payload);
        if (q === "legends") macroWorker.postMessage({ type: "QUERY_LEGENDS", requestId: reqId });
        else if (q === "civ") {
          macroWorker.postMessage({ type: "QUERY_CIV_SNAPSHOT", requestId: reqId });
        } else fortWorker.postMessage({ type: "IPC_QUERY", requestId: reqId, kind: q });
      }
    };

    try {
      const ipcStarted = waitForMessage<{ type: string }>(
        persistWorker,
        (m) => m.type === "IPC_STARTED",
      );
      const macroReady = waitForMessage<{ type: string }>(macroWorker, (m) => m.type === "READY");
      const fortReady = waitForMessage<{ type: string }>(fortWorker, (m) => m.type === "READY");

      persistWorker.postMessage({ type: "START_IPC", socketPath });
      macroWorker.postMessage({ type: "INIT", seed: 0x44445555, nodeCount: 44 });
      fortWorker.postMessage({
        type: "INIT",
        seed: 0x44445555,
        width: 24,
        height: 24,
        depth: 20,
        aquifer: false,
        dwarfCount: 7,
        commandRingSab: commandRing.sab,
        snapshotSab: snapshotBuf.sab,
        tickIntervalMs: 0,
      });
      await Promise.all([ipcStarted, macroReady, fortReady]);

      const stepped = waitForMessage<{ type: string; tick: number }>(
        fortWorker,
        (m) => m.type === "STEPPED",
      );
      fortWorker.postMessage({ type: "STEP_ONCE", count: 1200 });
      await Promise.all([stepped, daySynced]);
      await Bun.sleep(20);

      const snap = readSnapshot(snapshotBuf);
      expect(snap.meta.civ?.day).toBe(1);

      const legends = (await runAditCtl(["--socket", socketPath, "legends"])) as {
        day: number;
        nodeCount: number;
      };
      expect(legends.day).toBe(1);
      expect(legends.nodeCount).toBe(44);

      const civQuery = (await runAditCtl(["--socket", socketPath, "civ"])) as { day: number };
      expect(civQuery.day).toBe(1);

      const econQuery = (await runAditCtl(["--socket", socketPath, "economy"])) as {
        fortressTreasury: number;
      };
      expect(typeof econQuery.fortressTreasury).toBe("number");

      const fortSaveDone = waitForMessage<{ type: string; requestId: number }>(
        persistWorker,
        (m) => m.type === "SAVE_DONE" && m.requestId === 901,
      );
      const civSaveDone = waitForMessage<{ type: string; requestId: number }>(
        persistWorker,
        (m) => m.type === "SAVE_DONE" && m.requestId === 902,
      );
      fortWorker.postMessage({ type: "REQUEST_SAVE", requestId: 901, filePath: fortSavePath });
      macroWorker.postMessage({ type: "REQUEST_CIV_SAVE", requestId: 902, filePath: civSavePath });
      await Promise.all([fortSaveDone, civSaveDone]);

      const fortReloaded = deserializeWorld(decompressSaveZstd(readFileSync(fortSavePath)), raws);
      const civReloaded = deserializeCivWorld(decompressSaveZstd(readFileSync(civSavePath)));
      auditWorldInvariants(fortReloaded);
      auditCivInvariants(civReloaded);
      expect(hashWorld(fortReloaded)).toBe(latestFortHash);
      expect(hashCivWorld(civReloaded)).toBe(latestCivHash);
    } finally {
      fortWorker.postMessage({ type: "STOP" });
      macroWorker.postMessage({ type: "STOP" });
      persistWorker.postMessage({ type: "STOP" });
      fortWorker.terminate();
      macroWorker.terminate();
      persistWorker.terminate();
      for (const p of [socketPath, fortSavePath, civSavePath]) {
        try {
          rmSync(p, { force: true });
        } catch {
          // Ignore cleanup errors.
        }
      }
    }
  });
});
