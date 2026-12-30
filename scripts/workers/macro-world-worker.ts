import {
  applyCivCommand,
  type CivCommand,
  type CivEvent,
  CivFactionId,
  CivNodeKind,
  type CivWorldState,
  deserializeCivWorld,
  generateCivWorld,
  hashCivWorld,
  listEmbarkSitePreviews,
  serializeCivWorld,
  stepCivDay,
} from "@adit/civ-core";
import { queryLiveLegends } from "@adit/plugins-std";
import {
  buildCivUiSnapshot,
  createReadonlyCivView,
  type LegendsQueryFilter,
  translateCivEventsToSimCommands,
} from "@adit/protocol";
import type { NodeId } from "@adit/raws";

export type MacroWorldInboundMsg =
  | {
      readonly type: "INIT";
      readonly seed: number;
      readonly nodeCount?: number;
      readonly embarkNodeId?: NodeId;
    }
  | {
      readonly type: "PREVIEW_EMBARK_WORLD";
      readonly requestId: number;
      readonly seed: number;
      readonly nodeCount?: number;
    }
  | {
      readonly type: "ADVANCE_DAY";
      readonly dayIndex?: number;
      readonly civCommands?: readonly CivCommand[];
    }
  | {
      readonly type: "CIV_COMMANDS";
      readonly requestId?: number;
      readonly commands: readonly CivCommand[];
    }
  | {
      readonly type: "QUERY_LEGENDS";
      readonly requestId: number;
      readonly filter?: LegendsQueryFilter;
    }
  | { readonly type: "QUERY_CIV_SNAPSHOT"; readonly requestId?: number }
  | { readonly type: "REQUEST_CIV_SAVE"; readonly requestId: number; readonly filePath: string }
  | { readonly type: "LOAD_CIV_BYTES"; readonly requestId: number; readonly bytes: Uint8Array }
  | { readonly type: "STOP" };

declare const self: Worker;

let civ: CivWorldState | null = null;

function makeSnapshot() {
  if (civ === null) return undefined;
  return buildCivUiSnapshot(createReadonlyCivView(civ));
}

self.onmessage = (event: MessageEvent<MacroWorldInboundMsg>) => {
  const msg = event.data;

  if (msg.type === "PREVIEW_EMBARK_WORLD") {
    const preview = generateCivWorld({
      seed: msg.seed,
      ...(msg.nodeCount !== undefined ? { nodeCount: msg.nodeCount } : {}),
    });
    self.postMessage({
      type: "EMBARK_PREVIEW_READY",
      requestId: msg.requestId,
      seed: msg.seed,
      fortressNodeId: preview.fortressNodeId,
      sites: listEmbarkSitePreviews(preview),
    });
    return;
  }

  if (msg.type === "INIT") {
    civ = generateCivWorld({
      seed: msg.seed,
      ...(msg.nodeCount !== undefined ? { nodeCount: msg.nodeCount } : {}),
    });
    if (
      msg.embarkNodeId !== undefined &&
      msg.embarkNodeId > 0 &&
      msg.embarkNodeId < civ.nodes.nextId &&
      civ.nodes.alive[msg.embarkNodeId] === 1 &&
      msg.embarkNodeId !== civ.fortressNodeId
    ) {
      const target = msg.embarkNodeId;
      civ.fortressNodeId = target;
      civ.nodes.kind[target] = CivNodeKind.FORTRESS;
      civ.nodes.factionId[target] = CivFactionId.DWARF;
      civ.nodes.beaconLevel[target] = 1;
      civ.playerKnowledgeByNode.set(target, {
        nodeId: target,
        knownName: civ.nodes.names[target] ?? `Site #${target}`,
        knownFactionId: CivFactionId.DWARF,
        knownKind: CivNodeKind.FORTRESS,
        knownPop: civ.nodes.pop[target] ?? 7,
        knownUnrest: civ.nodes.unrest[target] ?? 0,
        knownStatus: "PEACEFUL",
        lastReportDay: civ.day,
        lastHeadline: "Fortress embarked",
      });
    }
    self.postMessage({
      type: "READY",
      day: civ.day,
      hash: hashCivWorld(civ),
      civSnapshot: makeSnapshot(),
    });
    return;
  }

  if (msg.type === "ADVANCE_DAY" && civ !== null) {
    const cmds = (msg.civCommands ?? []).filter((c) => c.kind !== "AdvanceCivDay");
    const events = stepCivDay(civ, cmds);
    if (msg.dayIndex !== undefined) {
      while (civ.day < msg.dayIndex) {
        events.push(...stepCivDay(civ, []));
      }
    }
    const simCommands = translateCivEventsToSimCommands(events);
    self.postMessage({
      type: "DAY_STEPPED",
      day: civ.day,
      hash: hashCivWorld(civ),
      civEvents: events,
      simCommands,
      civSnapshot: makeSnapshot(),
    });
    return;
  }

  if (msg.type === "CIV_COMMANDS" && civ !== null) {
    const events: CivEvent[] = [];
    for (const cmd of msg.commands) {
      if (cmd.kind === "AdvanceCivDay") {
        events.push(...stepCivDay(civ, []));
      } else {
        applyCivCommand(civ, cmd, events);
      }
    }
    const simCommands = translateCivEventsToSimCommands(events);
    self.postMessage({
      type: "CIV_COMMANDS_DONE",
      requestId: msg.requestId,
      day: civ.day,
      hash: hashCivWorld(civ),
      civEvents: events,
      simCommands,
      civSnapshot: makeSnapshot(),
    });
    return;
  }

  if (msg.type === "QUERY_LEGENDS" && civ !== null) {
    const report = queryLiveLegends(createReadonlyCivView(civ), msg.filter);
    self.postMessage({
      type: "LEGENDS_RESULT",
      requestId: msg.requestId,
      report,
    });
    return;
  }

  if (msg.type === "QUERY_CIV_SNAPSHOT" && civ !== null) {
    self.postMessage({
      type: "CIV_SNAPSHOT",
      requestId: msg.requestId,
      day: civ.day,
      hash: hashCivWorld(civ),
      civSnapshot: makeSnapshot(),
    });
    return;
  }

  if (msg.type === "REQUEST_CIV_SAVE" && civ !== null) {
    const bytes = serializeCivWorld(civ);
    const hash = hashCivWorld(civ);
    self.postMessage({
      type: "CIV_SAVE_PAYLOAD",
      requestId: msg.requestId,
      filePath: msg.filePath,
      bytes,
      hash,
      tick: civ.day,
    });
    return;
  }

  if (msg.type === "LOAD_CIV_BYTES") {
    civ = deserializeCivWorld(msg.bytes);
    self.postMessage({
      type: "CIV_LOAD_DONE",
      requestId: msg.requestId,
      day: civ.day,
      hash: hashCivWorld(civ),
      civSnapshot: makeSnapshot(),
    });
    return;
  }

  if (msg.type === "STOP") {
    self.postMessage({ type: "STOPPED" });
  }
};
