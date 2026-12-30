import path from "node:path";
import type { TickEvent } from "@adit/protocol";
import { createSdl3AudioPlayer, type Sdl3AudioSymbols } from "./ffi";

export interface SoundSenseSoundFile {
  readonly fileName: string;
  readonly weight: number;
  readonly volume: number;
}

export interface SoundSenseRule {
  readonly logPattern: string;
  readonly channel: string;
  readonly playbackThreshold: number;
  readonly delayMs: number;
  readonly loop: boolean;
  readonly soundFiles: readonly SoundSenseSoundFile[];
}

export interface SoundSensePack {
  readonly rules: readonly SoundSenseRule[];
}

export interface SoundPlaybackRequest {
  readonly channel: string;
  readonly fileName: string;
  readonly volume: number;
  readonly loop: boolean;
  readonly delayMs: number;
  readonly matchedLine: string;
  readonly tick: number;
}

export type SoundSink = (request: SoundPlaybackRequest) => void;

export interface SoundSenseBridge {
  readonly pack: SoundSensePack;
  readonly emitted: SoundPlaybackRequest[];
  processEvent(event: TickEvent, tick: number): SoundPlaybackRequest[];
  processLogLine(line: string, tick: number): SoundPlaybackRequest[];
}

function readXmlAttr(attrs: string, name: string): string | undefined {
  const re = new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, "i");
  const m = re.exec(attrs);
  return m?.[1] ?? m?.[2];
}

function parseIntAttr(attrs: string, name: string, fallback: number): number {
  const raw = readXmlAttr(attrs, name);
  if (raw === undefined) return fallback;
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function parseBoolAttr(attrs: string, name: string, fallback: boolean): boolean {
  const raw = readXmlAttr(attrs, name);
  if (raw === undefined) return fallback;
  const lower = raw.toLowerCase();
  if (lower === "true" || lower === "1" || lower === "yes") return true;
  if (lower === "false" || lower === "0" || lower === "no") return false;
  return fallback;
}

/**
 * Parses SoundSense-compatible `sound` XML packs into pure declarative rules.
 */
export function parseSoundSenseXml(xmlText: string): SoundSensePack {
  const rules: SoundSenseRule[] = [];
  const soundBlockRe = /<sound\b([^>]*)>([\s\S]*?)<\/sound>/gi;
  let match: RegExpExecArray | null = soundBlockRe.exec(xmlText);
  while (match !== null) {
    const attrs = match[1] ?? "";
    const body = match[2] ?? "";
    const logPattern = readXmlAttr(attrs, "logPattern") ?? "";
    const channel = readXmlAttr(attrs, "channel") ?? "default";
    const playbackThreshold = Math.max(0, parseIntAttr(attrs, "playbackThreshold", 0));
    const delayMs = Math.max(0, parseIntAttr(attrs, "delay", 0));
    const loop = parseBoolAttr(attrs, "loop", false);

    const soundFiles: SoundSenseSoundFile[] = [];
    const fileRe = /<soundFile\b([^>]*?)\/?>/gi;
    let fMatch: RegExpExecArray | null = fileRe.exec(body);
    while (fMatch !== null) {
      const fAttrs = fMatch[1] ?? "";
      const fileName = readXmlAttr(fAttrs, "fileName");
      if (fileName !== undefined && fileName.length > 0) {
        soundFiles.push({
          fileName,
          weight: Math.max(1, parseIntAttr(fAttrs, "weight", 100)),
          volume: Math.max(0, Math.min(200, parseIntAttr(fAttrs, "volume", 100))),
        });
      }
      fMatch = fileRe.exec(body);
    }

    if (logPattern.length > 0 && soundFiles.length > 0) {
      rules.push({
        logPattern,
        channel,
        playbackThreshold,
        delayMs,
        loop,
        soundFiles,
      });
    }
    match = soundBlockRe.exec(xmlText);
  }
  return { rules };
}

/**
 * Formats canonical simulation & civ tick events into SoundSense-matchable log lines.
 */
export function formatTickEventForSoundSense(event: TickEvent): string | null {
  switch (event.kind) {
    case "TileMined":
      return `Miner dug tile at (${event.x},${event.y},${event.z}).`;
    case "CombatStrike":
      return event.blocked
        ? `Combat strike blocked by armor (${event.zone}).`
        : `Combat strike landed on ${event.zone} for ${event.damage} damage.`;
    case "UnitDied":
      return `Unit #${event.unitId} has been struck down!`;
    case "ArtifactCreated":
      return `Artifact created: ${event.name} (renown +${event.renownValue}).`;
    case "SiegeSpawned":
      return `A siege force of ${event.troopCount} approaches under ${event.generalName}!`;
    case "BeaconEarlyWarning":
      return `Signal beacon lit! Siege approaching, ETA ${event.etaDays} days (${event.troopCount} troops).`;
    case "CaravanArrived":
      return event.isVassalWagon
        ? `Vassal supply wagon arrived from node #${event.originNodeId}.`
        : `Merchant caravan arrived from node #${event.originNodeId}.`;
    case "RumorPacketDelivered":
      return `Rumor delivered by ${event.carrier}: ${event.headline}`;
    case "EnvoyTreatyProposed":
      return `Diplomatic envoy ${event.envoyName} proposes treaty ${event.treatyKind}.`;
    case "ObsidianCast":
      return `Magma and water collided, casting obsidian at (${event.x},${event.y},${event.z}).`;
    case "TrapTriggered":
      return `${event.trapKind} trap triggered on unit #${event.victimUnitId}.`;
    case "EconomyActivated":
      return `Fortress coin economy activated for ${event.citizenCount} citizens.`;
    case "CavernBreached":
      return `Cavern breached! ${event.exposedTiles} tiles exposed (${event.hostilesSpotted} hostiles spotted).`;
    case "GasExplosion":
      return `Firedamp explosion rocked (${event.x},${event.y},${event.z})!`;
    case "RoofStressWarning":
      return `Ceiling creaking with dust at (${event.x},${event.y},${event.z}).`;
    case "RoofCollapsed":
      return `Cave-in collapsed at (${event.x},${event.y},${event.z})!`;
    case "BarrierSeeping":
      return `Barrier seeping under pressure at (${event.x},${event.y},${event.z}).`;
    case "BarrierRuptured":
      return `Floodgate or wall ruptured under pressure at (${event.x},${event.y},${event.z})!`;
    case "AcousticAlert":
      return `Subterranean predators stirred by ${event.sourceKind} noise.`;
    case "SporesReleased":
      return `Cavern spores released at (${event.x},${event.y},${event.z}).`;
    default:
      return null;
  }
}

function selectWeightedFile(
  files: readonly SoundSenseSoundFile[],
  counter: number,
): SoundSenseSoundFile | undefined {
  if (files.length === 0) return undefined;
  let totalWeight = 0;
  for (const f of files) totalWeight += Math.max(1, f.weight);
  let target = counter % totalWeight;
  for (const f of files) {
    const w = Math.max(1, f.weight);
    if (target < w) return f;
    target -= w;
  }
  return files[0];
}

/**
 * Deterministic SoundSense bridge: uses a monotonic counter for weighted variant
 * selection and per-channel tick throttling (zero Math.random / Date usage).
 */
export function createSoundSenseBridge(pack: SoundSensePack, sink?: SoundSink): SoundSenseBridge {
  const compiled: { rule: SoundSenseRule; regex: RegExp }[] = [];
  for (const rule of pack.rules) {
    try {
      compiled.push({ rule, regex: new RegExp(rule.logPattern, "i") });
    } catch {
      // Skip malformed regex rules safely instead of crashing audio initialization.
    }
  }
  const lastTickByChannel = new Map<string, number>();
  const emitted: SoundPlaybackRequest[] = [];
  let pickCounter = 0;

  const processLogLine = (line: string, tick: number): SoundPlaybackRequest[] => {
    const triggered: SoundPlaybackRequest[] = [];
    for (const entry of compiled) {
      if (!entry.regex.test(line)) continue;
      const lastTick = lastTickByChannel.get(entry.rule.channel);
      if (
        lastTick !== undefined &&
        tick >= lastTick &&
        tick - lastTick < entry.rule.playbackThreshold
      ) {
        continue;
      }
      const chosen = selectWeightedFile(entry.rule.soundFiles, pickCounter);
      pickCounter += 1;
      if (chosen === undefined) continue;
      const req: SoundPlaybackRequest = {
        channel: entry.rule.channel,
        fileName: chosen.fileName,
        volume: chosen.volume,
        loop: entry.rule.loop,
        delayMs: entry.rule.delayMs,
        matchedLine: line,
        tick,
      };
      lastTickByChannel.set(entry.rule.channel, tick);
      emitted.push(req);
      triggered.push(req);
      if (sink !== undefined) sink(req);
    }
    return triggered;
  };

  return {
    pack,
    emitted,
    processLogLine,
    processEvent(event: TickEvent, tick: number): SoundPlaybackRequest[] {
      const line = formatTickEventForSoundSense(event);
      if (line === null) return [];
      return processLogLine(line, tick);
    },
  };
}

export interface AudioOutputBackend {
  readonly name: "sdl3" | "headless";
  readonly available: boolean;
  playFile(filePath: string, volumePct: number, loop: boolean): boolean;
  destroy(): void;
}

export interface HeadlessAudioBackend extends AudioOutputBackend {
  readonly name: "headless";
  readonly played: {
    readonly filePath: string;
    readonly volumePct: number;
    readonly loop: boolean;
  }[];
}

export function createHeadlessAudioBackend(): HeadlessAudioBackend {
  const played: {
    readonly filePath: string;
    readonly volumePct: number;
    readonly loop: boolean;
  }[] = [];
  return {
    name: "headless",
    available: true,
    played,
    playFile(filePath: string, volumePct: number, loop: boolean): boolean {
      played.push({ filePath, volumePct, loop });
      return true;
    },
    destroy(): void {
      // No-op in headless mode.
    },
  };
}

export function createSdl3AudioBackend(options?: {
  readonly baseDir?: string;
  readonly symbols?: Sdl3AudioSymbols | null;
}): AudioOutputBackend {
  const player = createSdl3AudioPlayer(options?.symbols);
  const baseDir = options?.baseDir;
  return {
    name: "sdl3",
    get available(): boolean {
      return player.available;
    },
    playFile(filePath: string, _volumePct: number, _loop: boolean): boolean {
      if (!player.available || filePath.length === 0) return false;
      try {
        const resolved =
          baseDir !== undefined && !path.isAbsolute(filePath)
            ? path.resolve(baseDir, filePath)
            : filePath;
        return player.playWav(resolved);
      } catch {
        return false;
      }
    },
    destroy(): void {
      player.destroy();
    },
  };
}

export function createSoundSenseAudioSink(
  backend: AudioOutputBackend,
  baseDir?: string,
): SoundSink {
  return (req: SoundPlaybackRequest): void => {
    const targetPath =
      baseDir !== undefined && !path.isAbsolute(req.fileName)
        ? path.resolve(baseDir, req.fileName)
        : req.fileName;
    backend.playFile(targetPath, req.volume, req.loop);
  };
}
