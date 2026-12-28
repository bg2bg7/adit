import { readFileSync } from "node:fs";
import { parseQuickfortCsv } from "@adit/plugins-std";
import { sendIpcRequest } from "@adit/protocol";

function parseArgs(argv: readonly string[]): { socketPath: string; rest: string[] } {
  let socketPath = "/tmp/adit.sock";
  const rest: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--socket" && i + 1 < argv.length) {
      socketPath = argv[i + 1] ?? socketPath;
      i++;
    } else if (arg !== undefined) {
      rest.push(arg);
    }
  }
  return { socketPath, rest };
}

export async function runAditCtl(argv: readonly string[]): Promise<unknown> {
  const { socketPath, rest } = parseArgs(argv);
  const cmd = rest[0] ?? "status";

  if (cmd === "ping") {
    return sendIpcRequest(socketPath, "ping");
  }
  if (
    cmd === "status" ||
    cmd === "prospect" ||
    cmd === "stocks" ||
    cmd === "units" ||
    cmd === "buildings" ||
    cmd === "zones" ||
    cmd === "stockpiles" ||
    cmd === "workOrders" ||
    cmd === "listIdleUnits" ||
    cmd === "economy" ||
    cmd === "artifacts" ||
    cmd === "civ" ||
    cmd === "legends"
  ) {
    return sendIpcRequest(socketPath, "query", { kind: cmd });
  }
  if (cmd === "save") {
    const filePath = rest[1];
    if (!filePath) throw new Error("Usage: adit-ctl save <path>");
    return sendIpcRequest(socketPath, "save", { path: filePath });
  }
  if (cmd === "designate") {
    const nums = rest.slice(1, 8).map((s) => Number.parseInt(s, 10));
    if (nums.length < 6 || nums.some((n) => !Number.isInteger(n))) {
      throw new Error("Usage: adit-ctl designate x0 y0 z0 x1 y1 z1 [designation=1]");
    }
    return sendIpcRequest(socketPath, "dispatch", {
      kind: "DesignateBox",
      x0: nums[0],
      y0: nums[1],
      z0: nums[2],
      x1: nums[3],
      y1: nums[4],
      z1: nums[5],
      designation: nums[6] ?? 1,
    });
  }
  if (cmd === "quickfort") {
    const filePath = rest[1];
    const x = Number.parseInt(rest[2] ?? "0", 10);
    const y = Number.parseInt(rest[3] ?? "0", 10);
    const z = Number.parseInt(rest[4] ?? "0", 10);
    if (!filePath) throw new Error("Usage: adit-ctl quickfort <file.csv> <x> <y> <z>");
    const csv = readFileSync(filePath, "utf8");
    const parsed = parseQuickfortCsv(csv, x, y, z);
    return sendIpcRequest(socketPath, "dispatch", { commands: parsed.commands });
  }
  throw new Error(`Unknown adit-ctl command: ${cmd}`);
}

if (import.meta.main) {
  const result = await runAditCtl(process.argv.slice(2));
  console.log(JSON.stringify(result, null, 2));
}
