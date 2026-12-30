import { describe, expect, test } from "bun:test";
import { readFileSync, rmSync } from "node:fs";
import path from "node:path";
import {
  buildFrameGeometry,
  createClientUiState,
  createHeadlessRenderBackend,
  createTilesetManager,
} from "@adit/client-sdl";
import {
  createCommandRingBuffer,
  createDoubleBufferedSnapshot,
  readSnapshot,
  tryPushCommand,
} from "@adit/protocol";
import { createStarterRawRegistry } from "@adit/raws";
import { auditWorldInvariants, deserializeWorld, hashWorld } from "@adit/sim-core";
import { decompressSaveZstd } from "../scripts/workers/persistence-codec";

const REPO_ROOT = path.resolve(import.meta.dir, "..");
const ASSETS_DIR = path.join(REPO_ROOT, "data", "assets");

function waitForMessage<T>(
  worker: Worker,
  predicate: (msg: T) => boolean,
  timeoutMs = 5000,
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

describe("coarse 3-thread worker isolation and Zstd autosave stutter test", () => {
  test("ring-buffer commands, double-buffered snapshots, and Zstd autosave preserve hash parity with no frame stall", async () => {
    const raws = createStarterRawRegistry();
    const tileset = createTilesetManager(ASSETS_DIR).current;
    const backend = createHeadlessRenderBackend();
    const commandRing = createCommandRingBuffer();
    const snapshotBuf = createDoubleBufferedSnapshot(24, 16);
    const savePath = `/tmp/adit-worker-autosave-${process.pid}-${Date.now()}.adiz`;

    const fortUrl = new URL("../scripts/workers/fortress-worker.ts", import.meta.url).href;
    const persistUrl = new URL("../scripts/workers/persistence-worker.ts", import.meta.url).href;
    const fortWorker = new Worker(fortUrl);
    const persistWorker = new Worker(persistUrl);

    try {
      const readyPromise = waitForMessage<{ type: string; camZ: number }>(
        fortWorker,
        (m) => m.type === "READY",
      );
      fortWorker.postMessage({
        type: "INIT",
        seed: 0x0042f00d,
        width: 24,
        height: 24,
        depth: 24,
        aquifer: false,
        dwarfCount: 7,
        commandRingSab: commandRing.sab,
        snapshotSab: snapshotBuf.sab,
        tickIntervalMs: 0, // Manual deterministic stepping in test.
      });
      const ready = await readyPromise;
      expect(ready.type).toBe("READY");

      // Push commands through lock-free SPSC ring buffer.
      expect(
        tryPushCommand(commandRing, {
          kind: "DesignateBox",
          x0: 4,
          y0: 4,
          z0: ready.camZ,
          x1: 6,
          y1: 5,
          z1: ready.camZ,
          designation: 7, // SMOOTH
        }),
      ).toBe(true);
      expect(
        tryPushCommand(commandRing, {
          kind: "CreateStockpile",
          x0: 2,
          y0: 2,
          z0: ready.camZ,
          x1: 4,
          y1: 4,
          z1: ready.camZ,
          presetCode: "ALL",
        }),
      ).toBe(true);

      const steppedPromise = waitForMessage<{ type: string; tick: number; hash: string }>(
        fortWorker,
        (m) => m.type === "STEPPED",
      );
      fortWorker.postMessage({ type: "STEP_ONCE", count: 15 });
      const stepped = await steppedPromise;
      expect(stepped.tick).toBe(15);

      // Verify double-buffered snapshot updated cleanly.
      const frame = readSnapshot(snapshotBuf);
      expect(frame.generation).toBeGreaterThanOrEqual(2);
      expect(frame.meta.tick).toBe(15);
      expect(frame.meta.unitCount).toBe(15);

      // Trigger full Zstd autosave asynchronously while main thread renders frames at 60 Hz pace.
      const savePayloadPromise = waitForMessage<{
        type: string;
        requestId: number;
        filePath: string;
        bytes: Uint8Array;
        hash: string;
        tick: number;
      }>(fortWorker, (m) => m.type === "SAVE_PAYLOAD");
      const saveDonePromise = waitForMessage<{
        type: string;
        requestId: number;
        rawBytes: number;
        compressedBytes: number;
        hash: string;
      }>(persistWorker, (m) => m.type === "SAVE_DONE");

      fortWorker.postMessage({ type: "REQUEST_SAVE", requestId: 1, filePath: savePath });
      void savePayloadPromise.then((payload) => {
        persistWorker.postMessage({
          type: "WRITE_SAVE",
          requestId: payload.requestId,
          filePath: payload.filePath,
          bytes: payload.bytes,
          hash: payload.hash,
          tick: payload.tick,
        });
      });

      const ui = createClientUiState(ready.camZ);
      let maxFrameMs = 0;
      for (let i = 0; i < 6; i++) {
        const t0 = performance.now();
        const snap = readSnapshot(snapshotBuf);
        const geom = buildFrameGeometry(snap, ui, tileset, raws);
        backend.presentFrame(geom);
        const dt = performance.now() - t0;
        if (dt > maxFrameMs) maxFrameMs = dt;
      }
      expect(maxFrameMs).toBeLessThan(16.67);

      const saveDone = await saveDonePromise;
      expect(saveDone.hash).toBe(stepped.hash);
      expect(saveDone.compressedBytes).toBeLessThan(saveDone.rawBytes);

      // Verify Zstd file decompresses & deserializes to identical hashWorld with valid invariants.
      const diskFramed = readFileSync(savePath);
      const rawBytes = decompressSaveZstd(diskFramed);
      const reloaded = deserializeWorld(rawBytes, raws);
      auditWorldInvariants(reloaded);
      expect(hashWorld(reloaded)).toBe(stepped.hash);
    } finally {
      fortWorker.postMessage({ type: "STOP" });
      persistWorker.postMessage({ type: "STOP" });
      fortWorker.terminate();
      persistWorker.terminate();
      try {
        rmSync(savePath, { force: true });
      } catch {
        // Ignore cleanup failure.
      }
    }
  });
});
