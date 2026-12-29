import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";
import { type Command, type IpcServerHandle, startIpcServer } from "@adit/protocol";
import { compressSaveZstd, decompressSaveZstd } from "./persistence-codec";

export type PersistenceWorkerInboundMsg =
  | {
      readonly type: "WRITE_SAVE";
      readonly requestId: number;
      readonly filePath: string;
      readonly bytes: Uint8Array;
      readonly hash: string;
      readonly tick: number;
    }
  | { readonly type: "LOAD_SAVE"; readonly requestId: number; readonly filePath: string }
  | { readonly type: "START_IPC"; readonly socketPath: string }
  | { readonly type: "IPC_RESPONSE"; readonly rpcId: number; readonly result: unknown }
  | { readonly type: "STOP" };

declare const self: Worker;

let ipcServer: IpcServerHandle | null = null;
let nextRpcId = 1;
const pendingRpc = new Map<number, (val: unknown) => void>();

function askCoordinator(kind: string, payload: unknown): Promise<unknown> {
  const rpcId = nextRpcId++;
  return new Promise((resolve) => {
    pendingRpc.set(rpcId, resolve);
    self.postMessage({ type: "IPC_REQUEST", rpcId, kind, payload });
  });
}

self.onmessage = (event: MessageEvent<PersistenceWorkerInboundMsg>) => {
  const msg = event.data;

  if (msg.type === "WRITE_SAVE") {
    mkdirSync(path.dirname(msg.filePath), { recursive: true });
    const compressed = compressSaveZstd(msg.bytes);
    const tmpPath = `${msg.filePath}.tmp`;
    writeFileSync(tmpPath, compressed);
    renameSync(tmpPath, msg.filePath);
    self.postMessage({
      type: "SAVE_DONE",
      requestId: msg.requestId,
      filePath: msg.filePath,
      rawBytes: msg.bytes.byteLength,
      compressedBytes: compressed.byteLength,
      hash: msg.hash,
      tick: msg.tick,
    });
    return;
  }

  if (msg.type === "LOAD_SAVE") {
    try {
      const framed = readFileSync(msg.filePath);
      const raw = decompressSaveZstd(framed);
      self.postMessage({
        type: "LOAD_RESULT",
        requestId: msg.requestId,
        filePath: msg.filePath,
        bytes: raw,
      });
    } catch (err) {
      self.postMessage({
        type: "LOAD_ERROR",
        requestId: msg.requestId,
        filePath: msg.filePath,
        error: err instanceof Error ? err.message : String(err),
      });
    }
    return;
  }

  if (msg.type === "START_IPC") {
    ipcServer?.stop();
    ipcServer = startIpcServer({
      socketPath: msg.socketPath,
      handlers: {
        onDispatch(commands: readonly Command[]) {
          return askCoordinator("dispatch", commands);
        },
        onQuery(queryKind: string) {
          return askCoordinator("query", queryKind);
        },
        onSave(filePath: string) {
          return askCoordinator("save", filePath);
        },
      },
    });
    self.postMessage({ type: "IPC_STARTED", socketPath: msg.socketPath });
    return;
  }

  if (msg.type === "IPC_RESPONSE") {
    const resolve = pendingRpc.get(msg.rpcId);
    if (resolve !== undefined) {
      pendingRpc.delete(msg.rpcId);
      resolve(msg.result);
    }
    return;
  }

  if (msg.type === "STOP") {
    ipcServer?.stop();
    ipcServer = null;
    self.postMessage({ type: "STOPPED" });
  }
};
