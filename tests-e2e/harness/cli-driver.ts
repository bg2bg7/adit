import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";

const REPO_ROOT = path.resolve(import.meta.dir, "..", "..");

export interface CliRunResult {
  readonly exitCode: number;
  readonly stdout: string;
  readonly stderr: string;
}

export function runAditCli(args: readonly string[], cwd = REPO_ROOT): CliRunResult {
  const proc = Bun.spawnSync(["bun", "run", "scripts/adit.ts", ...args], {
    cwd,
    stdout: "pipe",
    stderr: "pipe",
  });
  return {
    exitCode: proc.exitCode ?? -1,
    stdout: new TextDecoder().decode(proc.stdout),
    stderr: new TextDecoder().decode(proc.stderr),
  };
}

export function runArenaCliSubprocess(args: readonly string[], cwd = REPO_ROOT): CliRunResult {
  return runAditCli(["arena", ...args], cwd);
}

export function withTempDir<T>(prefix: string, fn: (dir: string) => T): T {
  const dir = mkdtempSync(path.join(os.tmpdir(), prefix));
  try {
    return fn(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

export function resolveRepoPath(...segments: readonly string[]): string {
  return path.resolve(REPO_ROOT, ...segments);
}
