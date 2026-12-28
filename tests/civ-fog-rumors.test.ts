import { describe, expect, test } from "bun:test";
import path from "node:path";
import {
  type CivEvent,
  CivFactionId,
  CivNodeKind,
  conquerNode,
  deserializeCivWorld,
  generateCivWorld,
  serializeCivWorld,
  stepCivDay,
} from "@adit/civ-core";
import {
  buildFrameGeometry,
  createClientUiState,
  createSoundSenseBridge,
  createTilesetManager,
  formatCivNodeInspectionBanner,
  handleKeyInput,
  parseSoundSenseXml,
} from "@adit/client-sdl";
import { queryLiveLegends } from "@adit/plugins-std";
import {
  buildCivUiSnapshot,
  createDoubleBufferedSnapshot,
  createReadonlyCivView,
  createReadonlyWorldView,
  publishSnapshot,
  readSnapshot,
  translateCivEventsToSimCommands,
} from "@adit/protocol";
import { asNodeId, createStarterRawRegistry, type NodeId } from "@adit/raws";
import { auditWorldInvariants, loadDiorama, stepWorld, ZoneRole } from "@adit/sim-core";

const REPO_ROOT = path.resolve(import.meta.dir, "..");
const ASSETS_DIR = path.join(REPO_ROOT, "data", "assets");

function findDistantHumanTown(civ: ReturnType<typeof generateCivWorld>): NodeId {
  for (let id = 1; id < civ.nodes.nextId; id++) {
    if (
      civ.nodes.alive[id] === 1 &&
      id !== civ.fortressNodeId &&
      civ.nodes.kind[id] === CivNodeKind.HUMAN_TOWN &&
      civ.nodes.beaconLevel[id] === 0
    ) {
      return asNodeId(id);
    }
  }
  throw new Error("No distant human town found");
}

describe("Phase 5 Gate 2 — Fog-of-war staleness, rumor carriers, regional UI, live Legends, and SoundSense", () => {
  test("conquered distant town remains Peaceful [Stale] until scout, caravan, or tavern visitor delivers rumor packet", () => {
    const civ = generateCivWorld({ seed: 0x51a02, nodeCount: 52 });
    const distantId = findDistantHumanTown(civ);

    // Advance 5 days first and verify short staleness tag format.
    for (let d = 0; d < 5; d++) stepCivDay(civ, []);
    const earlySnap = buildCivUiSnapshot(createReadonlyCivView(civ));
    const earlyNode = earlySnap.nodes.find((n) => n.id === distantId);
    expect(earlyNode?.stalenessTag).toBe("[Report: 5d old, Stale]");

    // Advance to day 25 (past 1 season = 21 days) and conquer distant town.
    while (civ.day < 25) stepCivDay(civ, []);
    const rumorId = conquerNode(civ, distantId, CivFactionId.GOBLIN);
    expect(rumorId).toBeGreaterThan(0);

    // Ground truth changed, but player knowledge MUST still say Peaceful [Report: 1 season old].
    expect(civ.nodes.factionId[distantId]).toBe(CivFactionId.GOBLIN);
    const snapBefore = buildCivUiSnapshot(createReadonlyCivView(civ));
    const staleNode = snapBefore.nodes.find((n) => n.id === distantId);
    expect(staleNode).toBeDefined();
    if (staleNode === undefined) return;
    expect(staleNode.knownStatus).toBe("PEACEFUL");
    expect(staleNode.knownFactionId).toBe(CivFactionId.HUMAN);
    expect(staleNode.stalenessDays).toBeGreaterThanOrEqual(21);
    const banner = formatCivNodeInspectionBanner(staleNode);
    expect(banner).toContain("Status:Peaceful");
    expect(banner).toContain("[Report: 1 season old]");

    const baseBytes = serializeCivWorld(civ);

    // Carrier 1: Scout expedition.
    const civScout = deserializeCivWorld(baseBytes);
    stepCivDay(civScout, [
      { kind: "ExpeditionDispatched", mission: "SCOUT", targetNodeId: distantId, squadSize: 2 },
    ]);
    let scoutDelivered = false;
    for (let d = 0; d < 25 && !scoutDelivered; d++) {
      const evs = stepCivDay(civScout, []);
      if (
        evs.some(
          (e) =>
            e.kind === "RumorPacketDelivered" &&
            e.carrier === "SCOUT" &&
            e.subjectNodeId === distantId,
        )
      ) {
        scoutDelivered = true;
      }
    }
    expect(scoutDelivered).toBe(true);
    const scoutSnap = buildCivUiSnapshot(createReadonlyCivView(civScout));
    const scoutNode = scoutSnap.nodes.find((n) => n.id === distantId);
    expect(scoutNode?.knownStatus).toBe("CONQUERED");
    expect(scoutNode?.knownFactionId).toBe(CivFactionId.GOBLIN);

    // Carrier 2: Caravan carrying physical rumor packet.
    const civCaravan = deserializeCivWorld(baseBytes);
    civCaravan.caravans.push({
      id: civCaravan.nextPacketId++,
      factionId: CivFactionId.HUMAN,
      originNodeId: distantId,
      targetNodeId: civCaravan.fortressNodeId,
      currentNodeId: distantId,
      nextNodeId: civCaravan.fortressNodeId,
      path: [civCaravan.fortressNodeId],
      daysToNextEdge: 1,
      manifest: { IRON: 1, GRAIN: 1, TIMBER: 1, CRAFTS: 1, LUXURY: 0, WEAPONS: 0 },
      coinBudget: 50,
      rumorIds: [...(civCaravan.rumorsAtNode.get(distantId) ?? [])],
      isVassalWagon: false,
    });
    const caravanEvs = stepCivDay(civCaravan, []);
    expect(
      caravanEvs.some(
        (e) =>
          e.kind === "RumorPacketDelivered" &&
          e.carrier === "CARAVAN" &&
          e.subjectNodeId === distantId,
      ),
    ).toBe(true);
    const caravanSnap = buildCivUiSnapshot(createReadonlyCivView(civCaravan));
    expect(caravanSnap.nodes.find((n) => n.id === distantId)?.knownStatus).toBe("CONQUERED");

    // Carrier 3: Tavern visitor arriving on day % 10 === 0 + sim-core Tavern spawn.
    const civVisitor = deserializeCivWorld(baseBytes);
    let visEv: Extract<CivEvent, { kind: "TavernVisitorArrived" }> | undefined;
    let visRumorDelivered = false;
    for (let d = 0; d < 12; d++) {
      const evs = stepCivDay(civVisitor, []);
      if (
        evs.some(
          (e) =>
            e.kind === "RumorPacketDelivered" &&
            e.carrier === "VISITOR" &&
            e.subjectNodeId === distantId,
        )
      ) {
        visRumorDelivered = true;
      }
      visEv =
        visEv ??
        evs.find(
          (e): e is Extract<CivEvent, { kind: "TavernVisitorArrived" }> =>
            e.kind === "TavernVisitorArrived",
        );
      if (visRumorDelivered && visEv !== undefined) break;
    }
    expect(visRumorDelivered).toBe(true);
    expect(visEv).toBeDefined();
    expect(
      buildCivUiSnapshot(createReadonlyCivView(civVisitor)).nodes.find((n) => n.id === distantId)
        ?.knownStatus,
    ).toBe("CONQUERED");

    if (visEv !== undefined) {
      const raws = createStarterRawRegistry();
      const h = loadDiorama({
        raws,
        layers: [["########", "#......#", "#......#", "#......#", "########"]],
      });
      h.dispatch({
        kind: "CreateZone",
        role: ZoneRole.TAVERN,
        x0: 2,
        y0: 1,
        z0: 0,
        x1: 5,
        y1: 2,
        z1: 0,
      });
      h.runTicks(1);
      const simCmds = translateCivEventsToSimCommands([visEv]);
      const evs = stepWorld(h.world, simCmds);
      auditWorldInvariants(h.world);
      expect(evs.some((e) => e.kind === "VisitorArrived")).toBe(true);
      expect(h.world.units.nextId - 1).toBe(1);
    }
  });

  test("SDL3 CIV_MAP ('c') renders graph, diplomacy, and expeditions and emits mission/treaty commands", () => {
    const raws = createStarterRawRegistry();
    const tileset = createTilesetManager(ASSETS_DIR).current;
    const h = loadDiorama({
      raws,
      layers: [["########", "#......#", "#......#", "########"]],
    });
    const civ = generateCivWorld({ seed: 0x51a03, nodeCount: 44 });
    const civSnap = buildCivUiSnapshot(createReadonlyCivView(civ));
    const buf = createDoubleBufferedSnapshot(16, 12);
    publishSnapshot(buf, createReadonlyWorldView(h.world), {
      camX: 0,
      camY: 0,
      camZ: 0,
      paused: false,
      civ: civSnap,
    });
    const frame = readSnapshot(buf);
    const ui = createClientUiState(0);

    // Open CIV_MAP via 'c'.
    handleKeyInput(ui, { key: "c" }, frame, raws);
    expect(ui.mode).toBe("CIV_MAP");
    expect(ui.civSubView).toBe("MAP");

    const mapGeom = buildFrameGeometry(frame, ui, tileset, raws);
    expect(mapGeom.uiVertexCount).toBeGreaterThan(0);

    // Navigate nodes, pick outpost kind 3 (SALTWORKS), dispatch scout/interdict/outpost/road/beacon.
    handleKeyInput(ui, { key: "j" }, frame, raws);
    expect(ui.civNodeCursor).toBe(1);
    handleKeyInput(ui, { key: "3" }, frame, raws);
    expect(ui.civOutpostKindIndex).toBe(2);

    const scoutRes = handleKeyInput(ui, { key: "s" }, frame, raws);
    expect(scoutRes.commands[0]?.kind).toBe("DispatchFortExpedition");
    const interdictRes = handleKeyInput(ui, { key: "i" }, frame, raws);
    expect(interdictRes.commands[0]?.kind).toBe("DispatchFortExpedition");
    const outpostRes = handleKeyInput(ui, { key: "o" }, frame, raws);
    expect(outpostRes.commands[0]?.kind).toBe("DispatchFortExpedition");
    const roadRes = handleKeyInput(ui, { key: "r" }, frame, raws);
    expect(roadRes.commands[0]?.kind).toBe("DispatchFortExpedition");
    const beaconRes = handleKeyInput(ui, { key: "b" }, frame, raws);
    expect(beaconRes.commands[0]?.kind).toBe("DispatchFortExpedition");

    // Switch to DIPLOMACY via Tab, render, and propose treaty with Enter.
    handleKeyInput(ui, { key: "Tab" }, frame, raws);
    expect(ui.civSubView).toBe("DIPLOMACY");
    const dipGeom = buildFrameGeometry(frame, ui, tileset, raws);
    expect(dipGeom.uiVertexCount).toBeGreaterThan(0);
    const treatyRes = handleKeyInput(ui, { key: "Enter" }, frame, raws);
    expect(treatyRes.commands[0]?.kind).toBe("TreatyDecision");

    // Switch to EXPEDITIONS via Tab and render.
    handleKeyInput(ui, { key: "Tab" }, frame, raws);
    expect(ui.civSubView).toBe("EXPEDITIONS");
    const expGeom = buildFrameGeometry(frame, ui, tileset, raws);
    expect(expGeom.uiVertexCount).toBeGreaterThan(0);
  });

  test("queryLiveLegends filters history without mutation; SoundSense bridge selects deterministically and throttles", () => {
    const civ = generateCivWorld({ seed: 0x51a04, nodeCount: 44 });
    const distantId = findDistantHumanTown(civ);
    conquerNode(civ, distantId, CivFactionId.GOBLIN);

    const view = createReadonlyCivView(civ);
    const report = queryLiveLegends(view, { category: "CONQUEST" });
    expect(report.history.length).toBeGreaterThanOrEqual(1);
    expect(report.history.every((e) => e.category === "CONQUEST")).toBe(true);
    expect(report.vips.length).toBeGreaterThan(0);
    expect(report.rumors.length).toBeGreaterThanOrEqual(1);

    const xml = `
      <sounds>
        <sound logPattern="siege force|beacon lit" channel="alert" playbackThreshold="10" delay="0" loop="false">
          <soundFile fileName="horn_a.ogg" weight="50" volume="100" />
          <soundFile fileName="horn_b.ogg" weight="50" volume="90" />
        </sound>
        <sound logPattern="Artifact created" channel="fanfare" playbackThreshold="5" delay="0" loop="false">
          <soundFile fileName="artifact.ogg" weight="100" volume="110" />
        </sound>
      </sounds>
    `;
    const pack = parseSoundSenseXml(xml);
    expect(pack.rules.length).toBe(2);

    const bridge1 = createSoundSenseBridge(pack);
    const bridge2 = createSoundSenseBridge(pack);
    const events: { ev: Parameters<typeof bridge1.processEvent>[0]; tick: number }[] = [
      {
        tick: 10,
        ev: {
          kind: "BeaconEarlyWarning",
          day: 1,
          armyId: 1,
          factionId: 4,
          etaDays: 3,
          troopCount: 6,
          equipment: {
            weaponTier: "IRON",
            armorCoveragePct: 60,
            avgQuality: 1,
            supplyIntegrityPct: 80,
          },
        },
      },
      // Throttled (only 4 ticks after tick 10 on channel "alert", threshold 10).
      {
        tick: 14,
        ev: {
          kind: "SiegeSpawned",
          day: 1,
          armyId: 1,
          factionId: 4,
          originNodeId: asNodeId(2),
          generalVipId: 1,
          generalName: "Ulg",
          generalMartialSkill: 8,
          generalWeaponMaterial: "IRON",
          generalWeaponQuality: 2,
          generalArmorQuality: 1,
          generalScars: [],
          troopCount: 6,
          equipment: {
            weaponTier: "IRON",
            armorCoveragePct: 60,
            avgQuality: 1,
            supplyIntegrityPct: 80,
          },
        },
      },
      // Allowed (15 ticks later).
      {
        tick: 25,
        ev: {
          kind: "SiegeSpawned",
          day: 2,
          armyId: 2,
          factionId: 4,
          originNodeId: asNodeId(2),
          generalVipId: 2,
          generalName: "Zog",
          generalMartialSkill: 7,
          generalWeaponMaterial: "COPPER",
          generalWeaponQuality: 0,
          generalArmorQuality: 0,
          generalScars: [],
          troopCount: 4,
          equipment: {
            weaponTier: "CRUDE",
            armorCoveragePct: 20,
            avgQuality: 0,
            supplyIntegrityPct: 30,
          },
        },
      },
      {
        tick: 26,
        ev: {
          kind: "ArtifactCreated",
          tick: 26,
          artifactId: 1,
          itemId: 1 as never,
          creatorUnitId: 1 as never,
          name: "The Iron Mug",
          renownValue: 50,
          totalRenown: 50,
        },
      },
    ];

    for (const item of events) {
      bridge1.processEvent(item.ev, item.tick);
      bridge2.processEvent(item.ev, item.tick);
    }
    expect(bridge1.emitted.length).toBe(3); // alert #1, alert #2 (throttled #1 skipped), fanfare
    expect(bridge1.emitted.map((r) => r.fileName)).toEqual(bridge2.emitted.map((r) => r.fileName));
  });
});
