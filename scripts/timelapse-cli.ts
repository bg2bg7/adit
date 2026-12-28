import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import {
  buildFrameGeometry,
  composeContactSheetRgba,
  createApngStream,
  createClientUiState,
  createTilesetManager,
  encodePngRgba,
  type RgbaImage,
  rasterizeFrameGeometry,
} from "@adit/client-sdl";
import { createGovernorByArchetype } from "@adit/plugins-std";
import {
  createDoubleBufferedSnapshot,
  createGovernorRunner,
  createReadonlyWorldView,
  isSimCommand,
  publishSnapshot,
  readSnapshot,
  type TickEvent,
} from "@adit/protocol";
import { computeRawsHash, createStarterRawRegistry } from "@adit/raws";
import { generateEmbarkWorld, hashWorld, type SimCommand, stepWorld } from "@adit/sim-core";
import { type FarmManifest, parseFarmManifest, parseSeedBigInt } from "./arena";

const REPO_ROOT = path.resolve(import.meta.dir, "..");
const ASSETS_DIR = path.join(REPO_ROOT, "data", "assets");

const DEBUG_COMMAND_KINDS: ReadonlySet<string> = new Set([
  "SpawnDebugEntity",
  "SpawnLiquid",
  "SpawnRaid",
  "ConfigureFluidEndpoint",
]);

export type TimelapseOutputFormat = "apng" | "contact-sheet";

export interface TimelapseCliOptions {
  readonly z: number;
  readonly every: number;
  readonly outPath: string;
  readonly format?: TimelapseOutputFormat;
  readonly cols?: number;
  readonly rows?: number;
  readonly camX?: number;
  readonly camY?: number;
  readonly includeSidebar?: boolean;
  readonly fps?: number;
  readonly contactCols?: number;
  readonly allowHashMismatch?: boolean;
}

export interface TimelapseRenderResult {
  readonly manifest: FarmManifest;
  readonly outPath: string;
  readonly format: TimelapseOutputFormat;
  readonly width: number;
  readonly height: number;
  readonly frameCount: number;
  readonly frameTicks: readonly number[];
  readonly finalHash: string;
  readonly byteLength: number;
  readonly sha256: string;
  readonly durationMs: number;
}

function clampInt(val: number, min: number, max: number): number {
  if (val < min) return min;
  if (val > max) return max;
  return val;
}

function sha256Hex(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

function resolveOutputFormat(
  outPath: string,
  explicit: TimelapseOutputFormat | undefined,
): TimelapseOutputFormat {
  if (explicit !== undefined) return explicit;
  if (outPath.toLowerCase().endsWith(".apng")) return "apng";
  return "apng";
}

/**
 * Replays a `farm.toml` manifest headlessly using the exact governor/stepping order of
 * `scripts/arena.ts`, rasterizing `18x18` ASCII frames through `@adit/client-sdl` with zero SDL3 FFI.
 */
export function renderTimelapseFromManifest(
  manifestPath: string,
  options: TimelapseCliOptions,
): TimelapseRenderResult {
  const manifest = parseFarmManifest(readFileSync(manifestPath, "utf8"));
  const raws = createStarterRawRegistry();
  const currentRawsHash = computeRawsHash(raws);
  if (manifest.raws_hash !== currentRawsHash && options.allowHashMismatch !== true) {
    throw new Error(
      `raws_hash mismatch: manifest=${manifest.raws_hash}, current=${currentRawsHash} (pass --allow-hash-mismatch to override)`,
    );
  }

  const [width, height, depth] = manifest.embark_size;
  if (!Number.isInteger(options.z) || options.z < 0 || options.z >= depth) {
    throw new RangeError(
      `--z=${options.z} is out of bounds for depth ${depth} (valid 0..${depth - 1})`,
    );
  }
  if (!Number.isInteger(options.every) || options.every <= 0) {
    throw new RangeError(`--every=${options.every} must be a positive integer`);
  }

  const fps = options.fps ?? 4;
  if (!Number.isInteger(fps) || fps < 1 || fps > 0xffff) {
    throw new RangeError(`--fps=${fps} must be an integer between 1 and 65535`);
  }

  const viewCols = Math.min(width, options.cols ?? 64);
  const viewRows = Math.min(height, options.rows ?? 40);
  if (
    !Number.isInteger(viewCols) ||
    viewCols <= 0 ||
    !Number.isInteger(viewRows) ||
    viewRows <= 0
  ) {
    throw new RangeError(`Invalid viewport dimensions ${viewCols}x${viewRows}`);
  }

  const defaultCamX = Math.max(0, Math.floor((width - viewCols) / 2));
  const defaultCamY = Math.max(0, Math.floor(height * 0.62 - viewRows / 2));
  const camX = clampInt(options.camX ?? defaultCamX, 0, Math.max(0, width - viewCols));
  const camY = clampInt(options.camY ?? defaultCamY, 0, Math.max(0, height - viewRows));
  const camZ = options.z;
  const includeSidebar = options.includeSidebar ?? true;
  const format = resolveOutputFormat(options.outPath, options.format);

  const seed = parseSeedBigInt(manifest.world_seed);
  const world = generateEmbarkWorld({
    width,
    height,
    depth,
    seed,
    raws,
    ...(manifest.dwarf_count !== undefined ? { dwarfCount: manifest.dwarf_count } : {}),
    ...(manifest.aquifer !== undefined ? { aquifer: manifest.aquifer } : {}),
  });

  const governor = createGovernorByArchetype(
    manifest.governor,
    manifest.macro_interval !== undefined ? { macroInterval: manifest.macro_interval } : undefined,
  );
  const runner = createGovernorRunner(governor);
  const tileset = createTilesetManager(ASSETS_DIR).current;
  const snapBuf = createDoubleBufferedSnapshot(viewCols, viewRows);
  const ui = createClientUiState(camZ);

  const frameTicks: number[] = [];
  const sheetFrames: RgbaImage[] = [];
  let apngStream: ReturnType<typeof createApngStream> | undefined;
  let frameW = 0;
  let frameH = 0;
  let lastCapturedTick = -1;

  const captureFrame = (tick: number): void => {
    const view = createReadonlyWorldView(world);
    publishSnapshot(snapBuf, view, {
      camX,
      camY,
      camZ,
      paused: false,
    });
    const snapshot = readSnapshot(snapBuf);
    const geom = buildFrameGeometry(snapshot, ui, tileset, raws);
    const img = rasterizeFrameGeometry(geom, tileset, { includeSidebar });
    frameW = img.width;
    frameH = img.height;
    frameTicks.push(tick);
    lastCapturedTick = tick;

    if (format === "apng") {
      if (apngStream === undefined) {
        apngStream = createApngStream(img.width, img.height, {
          delayNum: 1,
          delayDen: fps,
          numPlays: 0,
        });
      }
      apngStream.appendFrame(img.rgba);
    } else {
      sheetFrames.push(img);
    }
  };

  const startedAt = performance.now();
  captureFrame(0);

  let prevEvents: TickEvent[] = [];
  for (let step = 0; step < manifest.stop_tick; step++) {
    const view = createReadonlyWorldView(world);
    const rawCmds = runner.tick(view, prevEvents);
    const simCmds: SimCommand[] = [];
    for (const cmd of rawCmds) {
      if (DEBUG_COMMAND_KINDS.has(cmd.kind)) {
        continue;
      }
      if (isSimCommand(cmd)) {
        simCmds.push(cmd);
      }
    }

    prevEvents = stepWorld(world, simCmds);

    const isFinal = step === manifest.stop_tick - 1;
    if (world.tick % options.every === 0 || (isFinal && world.tick !== lastCapturedTick)) {
      captureFrame(world.tick);
    }
  }

  let outputBytes: Uint8Array;
  let outW = frameW;
  let outH = frameH;
  if (format === "apng") {
    if (apngStream === undefined) {
      throw new Error("No frames were captured for APNG export");
    }
    outputBytes = apngStream.finish();
  } else {
    const sheet = composeContactSheetRgba(sheetFrames, options.contactCols);
    outW = sheet.width;
    outH = sheet.height;
    outputBytes = encodePngRgba(sheet.width, sheet.height, sheet.rgba);
  }

  const finalHash = hashWorld(world);
  const sha256 = sha256Hex(outputBytes);
  const outDir = path.dirname(path.resolve(options.outPath));
  mkdirSync(outDir, { recursive: true });
  writeFileSync(options.outPath, outputBytes);
  const durationMs = performance.now() - startedAt;

  return {
    manifest,
    outPath: options.outPath,
    format,
    width: outW,
    height: outH,
    frameCount: frameTicks.length,
    frameTicks,
    finalHash,
    byteLength: outputBytes.byteLength,
    sha256,
    durationMs,
  };
}

function parseIntFlagValue(name: string, raw: string): number {
  if (!/^[+-]?\d+$/.test(raw.trim())) {
    throw new Error(`Invalid integer for --${name}: "${raw}"`);
  }
  const parsed = Number.parseInt(raw.trim(), 10);
  if (!Number.isSafeInteger(parsed)) {
    throw new Error(`Out-of-range integer for --${name}: "${raw}"`);
  }
  return parsed;
}

function usageError(): Error {
  return new Error(
    "Usage: adit render-timelapse <farm.toml> --z=<level> --every=<ticks> --out=<file> [--format=apng|contact-sheet] [--cols=<n>] [--rows=<n>] [--cam-x=<n>] [--cam-y=<n>] [--no-sidebar] [--fps=<n>] [--contact-cols=<n>] [--allow-hash-mismatch]",
  );
}

export async function runTimelapseCli(args: readonly string[]): Promise<void> {
  let manifestPath: string | undefined;
  let z: number | undefined;
  let every: number | undefined;
  let outPath: string | undefined;
  let format: TimelapseOutputFormat | undefined;
  let cols: number | undefined;
  let rows: number | undefined;
  let camX: number | undefined;
  let camY: number | undefined;
  let includeSidebar = true;
  let fps: number | undefined;
  let contactCols: number | undefined;
  let allowHashMismatch = false;

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === undefined) continue;

    if (!arg.startsWith("--")) {
      if (manifestPath === undefined) {
        manifestPath = arg;
        continue;
      }
      throw new Error(`Unexpected positional argument: "${arg}". ${usageError().message}`);
    }

    if (arg === "--no-sidebar") {
      includeSidebar = false;
      continue;
    }
    if (arg === "--allow-hash-mismatch") {
      allowHashMismatch = true;
      continue;
    }

    const eqIdx = arg.indexOf("=");
    let key: string;
    let value: string | undefined;
    if (eqIdx >= 0) {
      key = arg.slice(2, eqIdx);
      value = arg.slice(eqIdx + 1);
    } else {
      key = arg.slice(2);
      value = args[i + 1];
      i += 1;
    }

    if (value === undefined || value.trim().length === 0) {
      throw new Error(`Flag --${key} requires a value`);
    }

    switch (key) {
      case "z":
        z = parseIntFlagValue("z", value);
        break;
      case "every":
        every = parseIntFlagValue("every", value);
        break;
      case "out":
        outPath = value.trim();
        break;
      case "format":
        if (value === "apng" || value === "contact-sheet") {
          format = value;
        } else {
          throw new Error(`Invalid --format "${value}": expected "apng" or "contact-sheet"`);
        }
        break;
      case "cols":
        cols = parseIntFlagValue("cols", value);
        break;
      case "rows":
        rows = parseIntFlagValue("rows", value);
        break;
      case "cam-x":
        camX = parseIntFlagValue("cam-x", value);
        break;
      case "cam-y":
        camY = parseIntFlagValue("cam-y", value);
        break;
      case "fps":
        fps = parseIntFlagValue("fps", value);
        break;
      case "contact-cols":
        contactCols = parseIntFlagValue("contact-cols", value);
        break;
      default:
        throw new Error(`Unknown flag: --${key}. ${usageError().message}`);
    }
  }

  if (
    manifestPath === undefined ||
    z === undefined ||
    every === undefined ||
    outPath === undefined
  ) {
    throw usageError();
  }

  const result = renderTimelapseFromManifest(manifestPath, {
    z,
    every,
    outPath,
    includeSidebar,
    allowHashMismatch,
    ...(format !== undefined ? { format } : {}),
    ...(cols !== undefined ? { cols } : {}),
    ...(rows !== undefined ? { rows } : {}),
    ...(camX !== undefined ? { camX } : {}),
    ...(camY !== undefined ? { camY } : {}),
    ...(fps !== undefined ? { fps } : {}),
    ...(contactCols !== undefined ? { contactCols } : {}),
  });

  console.log(
    [
      `Timelapse Export: ${result.manifest.governor}`,
      `  out=${result.outPath} format=${result.format} size=${result.width}x${result.height} frames=${result.frameCount}`,
      `  ticks=[${result.frameTicks.join(", ")}]`,
      `  bytes=${result.byteLength} sha256=${result.sha256} final_hash=${result.finalHash} (${result.durationMs.toFixed(1)} ms)`,
    ].join("\n"),
  );
}
