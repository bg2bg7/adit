import { unlinkSync } from "node:fs";
import type { ObservationKind, ObservationPayload } from "./governor";
import { isObservationKind } from "./governor";
import type { Command } from "./index";
import { validateCommand } from "./index";

export interface JsonRpcRequest {
  readonly jsonrpc: "2.0";
  readonly id: number;
  readonly method: string;
  readonly params?: unknown;
}

export interface JsonRpcResponse {
  readonly jsonrpc: "2.0";
  readonly id: number;
  readonly result?: unknown;
  readonly error?: { readonly code: number; readonly message: string };
}

export interface IpcServerHandlers {
  onDispatch(commands: readonly Command[]): Promise<unknown> | unknown;
  onQuery(queryKind: string, params: unknown): Promise<unknown> | unknown;
  onSave(filePath: string): Promise<unknown> | unknown;
  onGetObservation?(
    kind: ObservationKind,
    params: unknown,
  ): Promise<ObservationPayload> | ObservationPayload;
}

export interface IpcServerHandle {
  readonly socketPath: string;
  stop(): void;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Starts a local NDJSON Unix domain socket JSON-RPC 2.0 server.
 * Methods: "ping", "dispatch", "query", "save", "get_observation".
 */
export function startIpcServer(options: {
  readonly socketPath: string;
  readonly handlers: IpcServerHandlers;
}): IpcServerHandle {
  const { socketPath, handlers } = options;
  try {
    unlinkSync(socketPath);
  } catch {
    // Ignore missing socket file.
  }

  const buffers = new WeakMap<object, string>();
  const decoder = new TextDecoder();

  const handleLine = async (
    socket: { write(data: string): number },
    line: string,
  ): Promise<void> => {
    const trimmed = line.trim();
    if (trimmed.length === 0) return;
    let id = 0;
    try {
      let parsed: unknown;
      try {
        parsed = JSON.parse(trimmed);
      } catch (parseErr) {
        const resp: JsonRpcResponse = {
          jsonrpc: "2.0",
          id: 0,
          error: {
            code: -32700,
            message: parseErr instanceof Error ? parseErr.message : String(parseErr),
          },
        };
        socket.write(`${JSON.stringify(resp)}\n`);
        return;
      }
      if (
        !isRecord(parsed) ||
        parsed["jsonrpc"] !== "2.0" ||
        typeof parsed["method"] !== "string"
      ) {
        const resp: JsonRpcResponse = {
          jsonrpc: "2.0",
          id: 0,
          error: { code: -32600, message: "Invalid JSON-RPC request" },
        };
        socket.write(`${JSON.stringify(resp)}\n`);
        return;
      }
      id = typeof parsed["id"] === "number" ? parsed["id"] : 0;
      const method = parsed["method"];
      const params = parsed["params"];

      let result: unknown;
      if (method === "ping") {
        result = { ok: true };
      } else if (method === "dispatch") {
        const cmdArray = Array.isArray(params)
          ? params
          : isRecord(params) && Array.isArray(params["commands"])
            ? params["commands"]
            : [params];
        const validated = cmdArray.map((c) => validateCommand(c));
        result = await handlers.onDispatch(validated);
      } else if (method === "query") {
        const kind =
          isRecord(params) && typeof params["kind"] === "string" ? params["kind"] : "status";
        result = await handlers.onQuery(kind, params);
      } else if (method === "save") {
        const filePath =
          isRecord(params) && typeof params["path"] === "string" ? params["path"] : "";
        if (filePath.length === 0) {
          throw new Error("save requires a non-empty params.path");
        }
        result = await handlers.onSave(filePath);
      } else if (method === "get_observation") {
        if (handlers.onGetObservation === undefined) {
          const resp: JsonRpcResponse = {
            jsonrpc: "2.0",
            id,
            error: { code: -32601, message: "Method not found: get_observation" },
          };
          socket.write(`${JSON.stringify(resp)}\n`);
          return;
        }
        const rawKind = isRecord(params) && "kind" in params ? params["kind"] : "fortress";
        if (!isObservationKind(rawKind)) {
          throw new Error(`Invalid observation kind: ${String(rawKind)}`);
        }
        result = await handlers.onGetObservation(rawKind, params);
      } else {
        const resp: JsonRpcResponse = {
          jsonrpc: "2.0",
          id,
          error: { code: -32601, message: `Method not found: ${method}` },
        };
        socket.write(`${JSON.stringify(resp)}\n`);
        return;
      }

      const resp: JsonRpcResponse = { jsonrpc: "2.0", id, result };
      socket.write(`${JSON.stringify(resp)}\n`);
    } catch (err) {
      const resp: JsonRpcResponse = {
        jsonrpc: "2.0",
        id,
        error: { code: -32000, message: err instanceof Error ? err.message : String(err) },
      };
      socket.write(`${JSON.stringify(resp)}\n`);
    }
  };

  const server = Bun.listen({
    unix: socketPath,
    socket: {
      open(socket) {
        buffers.set(socket, "");
      },
      data(socket, chunk) {
        const prev = buffers.get(socket) ?? "";
        const next = prev + decoder.decode(chunk);
        const lines = next.split("\n");
        const tail = lines.pop() ?? "";
        buffers.set(socket, tail);
        for (const line of lines) {
          void handleLine(socket, line);
        }
      },
      close(socket) {
        buffers.delete(socket);
      },
      error() {
        // Ignore transient client disconnects.
      },
    },
  });

  return {
    socketPath,
    stop(): void {
      server.stop(true);
      try {
        unlinkSync(socketPath);
      } catch {
        // Ignore if already removed.
      }
    },
  };
}

export async function sendIpcRequest(
  socketPath: string,
  method: string,
  params?: unknown,
  timeoutMs = 5000,
): Promise<unknown> {
  const reqId = 1;
  const req: JsonRpcRequest = {
    jsonrpc: "2.0",
    id: reqId,
    method,
    ...(params !== undefined ? { params } : {}),
  };
  const payload = `${JSON.stringify(req)}\n`;
  const decoder = new TextDecoder();

  return new Promise<unknown>((resolve, reject) => {
    let settled = false;
    let buf = "";
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        reject(new Error(`IPC request "${method}" timed out after ${timeoutMs}ms`));
      }
    }, timeoutMs);

    void Bun.connect({
      unix: socketPath,
      socket: {
        open(socket) {
          socket.write(payload);
        },
        data(socket, chunk) {
          if (settled) return;
          buf += decoder.decode(chunk);
          const nl = buf.indexOf("\n");
          if (nl === -1) return;
          const line = buf.slice(0, nl);
          settled = true;
          clearTimeout(timer);
          socket.end();
          try {
            const parsed: unknown = JSON.parse(line);
            if (!isRecord(parsed)) {
              reject(new Error("Invalid JSON-RPC response"));
              return;
            }
            const err = parsed["error"];
            if (isRecord(err) && typeof err["message"] === "string") {
              reject(new Error(err["message"]));
              return;
            }
            resolve(parsed["result"]);
          } catch (e) {
            reject(e instanceof Error ? e : new Error(String(e)));
          }
        },
        error(_socket, err) {
          if (!settled) {
            settled = true;
            clearTimeout(timer);
            reject(err);
          }
        },
        close() {
          if (!settled) {
            settled = true;
            clearTimeout(timer);
            reject(new Error("IPC connection closed before response"));
          }
        },
      },
    }).catch((err: unknown) => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        reject(err instanceof Error ? err : new Error(String(err)));
      }
    });
  });
}
