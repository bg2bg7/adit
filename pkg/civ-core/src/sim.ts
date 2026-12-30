import { asNodeId, assertNever, type NodeId } from "@adit/raws";
import { civNextInt } from "./prng";
import {
  type ArmyPacket,
  CIV_PRICE_MAX,
  CIV_PRICE_MIN,
  CIV_PRICE_PAR,
  type CivCommand,
  CivCommodityIndex,
  type CivEdge,
  type CivEspionageRole,
  type CivEvent,
  CivFactionId,
  CivNodeKind,
  type CivNodeStore,
  type CivSeason,
  CivSeasonBit,
  type CivTreatyKind,
  type CivVipEntry,
  type CivWorldState,
  createEmptyBundle,
  type EmbarkBiome,
  type EmbarkSiteNeighbor,
  type EmbarkSitePreview,
  type EmbarkWaterFeature,
  type EquipmentVector,
  getSeasonForDay,
  type LuxuryBasketItem,
  type NodeReportedStatus,
  NUM_CIV_COMMODITIES,
  type ReadonlyCivWorldState,
  seasonToBit,
  type TreatyRoiBreakdown,
  type VassalOutpostKind,
  type WorldHistoryCategory,
} from "./types";

/**
 * Deterministic integer harmonic diminishing returns per luxury category.
 * Prevents single-category rock-mug flooding while rewarding diverse baskets.
 */
export function computeLuxuryCultureGain(items: readonly LuxuryBasketItem[]): number {
  const seenByCategory = new Map<string, number>();
  let total = 0;
  for (const item of items) {
    if (!Number.isFinite(item.value) || item.value <= 0) continue;
    const seen = seenByCategory.get(item.category) ?? 0;
    total += Math.floor(item.value / (seen + 1));
    seenByCategory.set(item.category, seen + 1);
  }
  return total;
}

export function recomputeNodeTier(nodes: CivNodeStore, id: number): number {
  const sub = Math.max(0, nodes.subsistenceBucket[id] ?? 0);
  const ind = Math.max(0, nodes.industryBucket[id] ?? 0);
  const lux = Math.max(0, nodes.luxuryCultureBucket[id] ?? 0);
  const inf = Math.max(0, nodes.infrastructureBucket[id] ?? 0);
  const total = sub + ind + lux + inf;
  const tier = total >= 3200 ? 5 : total >= 1800 ? 4 : total >= 950 ? 3 : total >= 450 ? 2 : 1;
  nodes.nodeTier[id] = tier;
  return tier;
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function addAttitudeModifier(
  civ: CivWorldState,
  factionId: number,
  code: string,
  label: string,
  delta: number,
  durationDays = 84,
): void {
  const existing = civ.attitudeModifiers.find((m) => m.factionId === factionId && m.code === code);
  if (existing !== undefined) {
    civ.attitudeModifiers.splice(civ.attitudeModifiers.indexOf(existing), 1);
  }
  civ.attitudeModifiers.push({
    id: civ.nextModifierId++,
    factionId,
    code,
    label,
    delta,
    expiresDay: civ.day + durationDays,
  });
}

export function getFactionAttitude(civ: ReadonlyCivWorldState, factionId: number): number {
  let sum = 0;
  for (const m of civ.attitudeModifiers) {
    if (m.factionId === factionId && m.expiresDay >= civ.day) {
      sum += m.delta;
    }
  }
  return sum;
}

export function evaluateTreatyRoi(
  civ: ReadonlyCivWorldState,
  factionId: number,
  treatyKind: CivTreatyKind,
): TreatyRoiBreakdown {
  const attitudeSum = getFactionAttitude(civ, factionId);
  const renownFactor = Math.min(12, Math.floor(civ.domesticDemand.fortressRenown / 40));
  let tradeComplementarity = 4;
  let militaryBalance = 0;
  let quotaBurden = 0;

  switch (treatyKind) {
    case "OPEN_TRADE":
      tradeComplementarity = factionId === CivFactionId.GOBLIN ? -10 : 12;
      break;
    case "MUTUAL_DEFENSE":
      tradeComplementarity = 4;
      militaryBalance =
        factionId === CivFactionId.DWARF ? 8 : factionId === CivFactionId.GOBLIN ? -20 : 3;
      break;
    case "TIMBER_QUOTA":
      tradeComplementarity = factionId === CivFactionId.ELF ? 10 : 2;
      quotaBurden = factionId === CivFactionId.ELF ? -2 : -5;
      break;
    case "TRIBUTE_DEMAND":
      tradeComplementarity = -6;
      militaryBalance = factionId === CivFactionId.GOBLIN ? 8 : -8;
      quotaBurden = -10;
      break;
    case "SAFE_PASSAGE":
      tradeComplementarity = 8;
      militaryBalance = factionId === CivFactionId.GOBLIN ? -4 : 4;
      break;
    default:
      assertNever(treatyKind);
  }

  const roiScore =
    attitudeSum + tradeComplementarity + renownFactor + militaryBalance + quotaBurden;
  return {
    roiScore,
    accept: roiScore >= 10,
    attitudeSum,
    tradeComplementarity,
    renownFactor,
    militaryBalance,
    quotaBurden,
  };
}

export function getEdgeBetween(
  civ: ReadonlyCivWorldState,
  a: NodeId,
  b: NodeId,
): CivEdge | undefined {
  for (const e of civ.edges) {
    if ((e.fromNodeId === a && e.toNodeId === b) || (e.fromNodeId === b && e.toNodeId === a)) {
      return e;
    }
  }
  return undefined;
}

export function getEffectiveEdgeTravelDays(edge: CivEdge): number {
  const base = Math.max(1, edge.transitCost > 0 ? edge.transitCost : edge.travelDays);
  if (edge.roadLevel >= 2) {
    return Math.max(1, base - 1);
  }
  return base;
}

export function isEdgePassable(edge: CivEdge, season: CivSeason, ignoreWinter: boolean): boolean {
  if (edge.bridgeCut || edge.availabilityMask === 0) return false;
  const bit = seasonToBit(season);
  if (season === "WINTER") {
    if (ignoreWinter) return true;
    if (edge.roadLevel >= 2) {
      return (edge.availabilityMask & bit) !== 0 || !edge.winterImpassable;
    }
    if (edge.winterImpassable) return false;
  }
  return (edge.availabilityMask & bit) !== 0;
}

/**
 * Shortest-travel-days Dijkstra pathfinding over the planar node graph.
 */
export function findCivGraphPath(
  civ: ReadonlyCivWorldState,
  fromNodeId: NodeId,
  toNodeId: NodeId,
  season: CivSeason,
  ignoreWinter = false,
): NodeId[] | null {
  if (fromNodeId === toNodeId) return [];
  const total = civ.nodes.nextId;
  const dist = new Int32Array(total).fill(0x3fffffff);
  const prev = new Int32Array(total).fill(0);
  const visited = new Uint8Array(total);
  dist[fromNodeId] = 0;

  for (let step = 1; step < total; step++) {
    let best = 0;
    let bestD = 0x3fffffff;
    for (let id = 1; id < total; id++) {
      if (visited[id] === 0 && (dist[id] ?? 0x3fffffff) < bestD) {
        bestD = dist[id] ?? 0x3fffffff;
        best = id;
      }
    }
    if (best === 0 || best === toNodeId) break;
    visited[best] = 1;

    for (const e of civ.edges) {
      if (!isEdgePassable(e, season, ignoreWinter)) continue;
      let neighbor = 0;
      if (e.fromNodeId === best) neighbor = e.toNodeId;
      else if (e.toNodeId === best) neighbor = e.fromNodeId;
      else continue;
      const nd = bestD + getEffectiveEdgeTravelDays(e);
      if (nd < (dist[neighbor] ?? 0x3fffffff)) {
        dist[neighbor] = nd;
        prev[neighbor] = best;
      }
    }
  }

  if ((dist[toNodeId] ?? 0x3fffffff) >= 0x3fffffff) return null;
  const path: NodeId[] = [];
  let cur: number = toNodeId;
  while (cur !== 0 && cur !== fromNodeId) {
    path.push(asNodeId(cur));
    cur = prev[cur] ?? 0;
  }
  path.reverse();
  return path;
}

export function computeFactionEquipmentVector(
  civ: ReadonlyCivWorldState,
  originNodeId: NodeId,
  troopCount: number,
  supplyDisrupted: boolean,
): EquipmentVector {
  const n = civ.nodes;
  const intact = (n.intact[originNodeId] ?? 1) === 1;
  const iron = n.ironStock[originNodeId] ?? 0;
  const coal = n.coalStock[originNodeId] ?? 0;
  const weapons = n.weaponStock[originNodeId] ?? 0;

  if (!intact || supplyDisrupted || iron < 10 || coal < 10) {
    return {
      weaponTier: "CRUDE",
      armorCoveragePct: intact && !supplyDisrupted ? 20 : 10,
      avgQuality: 0,
      supplyIntegrityPct: supplyDisrupted ? 20 : intact ? 30 : 15,
    };
  }

  const ratio = Math.min(1, weapons / Math.max(1, troopCount));
  if (ratio >= 0.9 && iron >= 60 && coal >= 45) {
    return {
      weaponTier: n.factionId[originNodeId] === CivFactionId.DWARF ? "STEEL" : "IRON",
      armorCoveragePct: n.factionId[originNodeId] === CivFactionId.DWARF ? 90 : 75,
      avgQuality: n.factionId[originNodeId] === CivFactionId.DWARF ? 3 : 2,
      supplyIntegrityPct: 95,
    };
  }
  if (ratio >= 0.5 && iron >= 25 && coal >= 20) {
    return {
      weaponTier: "IRON",
      armorCoveragePct: 55,
      avgQuality: 1,
      supplyIntegrityPct: 75,
    };
  }
  return {
    weaponTier: "CRUDE",
    armorCoveragePct: 20,
    avgQuality: 0,
    supplyIntegrityPct: 40,
  };
}

function appendHistory(
  civ: CivWorldState,
  category: WorldHistoryCategory,
  nodeId: NodeId,
  vipId: number,
  summary: string,
): void {
  civ.history.push({
    id: civ.nextHistoryId++,
    day: civ.day,
    category,
    nodeId,
    vipId,
    summary,
  });
}

function isObservedByBeacon(civ: ReadonlyCivWorldState, nodeId: NodeId): boolean {
  if (nodeId === civ.fortressNodeId) return true;
  if ((civ.nodes.beaconLevel[nodeId] ?? 0) >= 1) return true;
  return false;
}

export function spawnNodeRumor(
  civ: CivWorldState,
  subjectNodeId: NodeId,
  status: NodeReportedStatus,
  headline: string,
  category: WorldHistoryCategory,
  vipId = 0,
): number {
  const n = civ.nodes;
  const rId = civ.nextRumorId++;
  const rumor = {
    id: rId,
    createdDay: civ.day,
    subjectNodeId,
    headline,
    snapshotPop: n.pop[subjectNodeId] ?? 0,
    snapshotFactionId: n.factionId[subjectNodeId] ?? CivFactionId.NEUTRAL,
    snapshotKind: (n.kind[subjectNodeId] ?? CivNodeKind.RUIN) as CivNodeKind,
    snapshotUnrest: n.unrest[subjectNodeId] ?? 0,
    snapshotStatus: status,
  };
  civ.rumors.push(rumor);
  let atNode = civ.rumorsAtNode.get(subjectNodeId);
  if (atNode === undefined) {
    atNode = [];
    civ.rumorsAtNode.set(subjectNodeId, atNode);
  }
  atNode.push(rId);
  appendHistory(civ, category, subjectNodeId, vipId, headline);

  // Only immediately update player knowledge for the fortress itself or beacon-observed nodes.
  if (isObservedByBeacon(civ, subjectNodeId)) {
    civ.playerKnowledgeByNode.set(subjectNodeId, {
      nodeId: subjectNodeId,
      knownName: n.names[subjectNodeId] ?? `Node ${subjectNodeId}`,
      knownFactionId: rumor.snapshotFactionId,
      knownKind: rumor.snapshotKind,
      knownPop: rumor.snapshotPop,
      knownUnrest: rumor.snapshotUnrest,
      knownStatus: rumor.snapshotStatus,
      lastReportDay: civ.day,
      lastHeadline: headline,
    });
  }
  return rId;
}

function deliverRumorsToFortress(
  civ: CivWorldState,
  rumorIds: readonly number[],
  carrier: "CARAVAN" | "SCOUT" | "VISITOR",
  events: CivEvent[],
): void {
  const delivered = new Set<number>();
  for (const rid of rumorIds) {
    if (delivered.has(rid)) continue;
    delivered.add(rid);
    const rumor = civ.rumors.find((r) => r.id === rid);
    if (rumor === undefined) continue;
    const prev = civ.playerKnowledgeByNode.get(rumor.subjectNodeId);
    if (prev === undefined || rumor.createdDay >= prev.lastReportDay) {
      civ.playerKnowledgeByNode.set(rumor.subjectNodeId, {
        nodeId: rumor.subjectNodeId,
        knownName: civ.nodes.names[rumor.subjectNodeId] ?? `Node ${rumor.subjectNodeId}`,
        knownFactionId: rumor.snapshotFactionId,
        knownKind: rumor.snapshotKind,
        knownPop: rumor.snapshotPop,
        knownUnrest: rumor.snapshotUnrest,
        knownStatus: rumor.snapshotStatus,
        lastReportDay: civ.day,
        lastHeadline: rumor.headline,
      });
    }
    events.push({
      kind: "RumorPacketDelivered",
      day: civ.day,
      rumorId: rumor.id,
      carrier,
      subjectNodeId: rumor.subjectNodeId,
      headline: rumor.headline,
    });
  }
}

export function conquerNode(
  civ: CivWorldState,
  targetNodeId: NodeId,
  newFactionId: number,
  conquerorGeneralVipId = 0,
): number {
  const n = civ.nodes;
  n.factionId[targetNodeId] = newFactionId;
  n.garrison[targetNodeId] = Math.max(10, Math.floor((n.garrison[targetNodeId] ?? 20) * 0.6));
  n.pop[targetNodeId] = Math.max(40, Math.floor((n.pop[targetNodeId] ?? 100) * 0.8));
  n.unrest[targetNodeId] = 650;
  const name = n.names[targetNodeId] ?? `Node ${targetNodeId}`;
  const facLabel =
    newFactionId === CivFactionId.GOBLIN
      ? "Goblin raiders"
      : newFactionId === CivFactionId.DWARF
        ? "Dwarven hosts"
        : newFactionId === CivFactionId.HUMAN
          ? "Human levies"
          : "Elven wardens";
  return spawnNodeRumor(
    civ,
    targetNodeId,
    "CONQUERED",
    `${name} was conquered by ${facLabel}!`,
    "CONQUEST",
    conquerorGeneralVipId,
  );
}

export function triggerRegionalFamine(
  civ: CivWorldState,
  nodeId: NodeId,
  events?: CivEvent[],
): number {
  const n = civ.nodes;
  n.grainStock[nodeId] = Math.min(n.grainStock[nodeId] ?? 0, 5);
  n.unrest[nodeId] = Math.min(1000, (n.unrest[nodeId] ?? 0) + 250);
  const pBase = nodeId * NUM_CIV_COMMODITIES;
  n.priceIndex[pBase + CivCommodityIndex.GRAIN] = 280;
  const name = n.names[nodeId] ?? `Node ${nodeId}`;
  const rid = spawnNodeRumor(civ, nodeId, "FAMINE", `Severe grain famine grips ${name}!`, "FAMINE");
  if (events !== undefined) {
    events.push({
      kind: "MigrantsDispatched",
      day: civ.day,
      count: 3,
      originNodeId: nodeId,
      reason: "REFUGEE_FAMINE",
    });
  }
  return rid;
}

export function retireFortressNode(
  civ: CivWorldState,
  options: { readonly nextSiteNodeId?: NodeId; readonly nextFortName: string },
): NodeId {
  const oldFort = civ.fortressNodeId;
  const n = civ.nodes;

  let nextSite = options.nextSiteNodeId;
  if (nextSite !== undefined) {
    if (
      !Number.isInteger(nextSite) ||
      nextSite <= 0 ||
      nextSite >= n.nextId ||
      n.alive[nextSite] !== 1 ||
      nextSite === oldFort
    ) {
      throw new RangeError(`Invalid nextSiteNodeId for retireFortressNode: ${String(nextSite)}`);
    }
  } else {
    for (let id = 1; id < n.nextId; id++) {
      if (id === oldFort || n.alive[id] !== 1) continue;
      if (n.kind[id] === CivNodeKind.RUIN || n.kind[id] === CivNodeKind.MOUNTAIN_PASS) {
        nextSite = asNodeId(id);
        break;
      }
    }
  }
  if (nextSite === undefined) {
    throw new Error("No eligible site available to found successor fortress");
  }

  n.kind[oldFort] = CivNodeKind.RETIRED_FORTRESS;
  n.factionId[oldFort] = CivFactionId.DWARF;
  n.ironStock[oldFort] = Math.max(n.ironStock[oldFort] ?? 0, 120);
  n.weaponStock[oldFort] = Math.max(n.weaponStock[oldFort] ?? 0, 60);
  n.craftsStock[oldFort] = Math.max(n.craftsStock[oldFort] ?? 0, 80);

  n.kind[nextSite] = CivNodeKind.FORTRESS;
  n.factionId[nextSite] = CivFactionId.DWARF;
  n.beaconLevel[nextSite] = 1;
  n.names[nextSite] = options.nextFortName;
  civ.fortressNodeId = nextSite;

  civ.playerKnowledgeByNode.set(nextSite, {
    nodeId: nextSite,
    knownName: options.nextFortName,
    knownFactionId: CivFactionId.DWARF,
    knownKind: CivNodeKind.FORTRESS,
    knownPop: n.pop[nextSite] ?? 7,
    knownUnrest: 0,
    knownStatus: "PEACEFUL",
    lastReportDay: civ.day,
    lastHeadline: `${options.nextFortName} settled as the new bastion.`,
  });

  appendHistory(
    civ,
    "RETIREMENT",
    oldFort,
    0,
    `${n.names[oldFort] ?? "Former Hold"} retired to supply ${options.nextFortName}.`,
  );
  return nextSite;
}

function outpostKindToNodeKind(kind: VassalOutpostKind): CivNodeKind {
  switch (kind) {
    case "LOGGING":
      return CivNodeKind.VASSAL_LOGGING;
    case "GRANGE":
      return CivNodeKind.VASSAL_GRANGE;
    case "SALTWORKS":
      return CivNodeKind.VASSAL_SALTWORKS;
    case "WATCHTOWER":
      return CivNodeKind.VASSAL_WATCHTOWER;
    default:
      assertNever(kind);
  }
}

export function applyCivPrices(civ: CivWorldState): void {
  const n = civ.nodes;
  const total = n.nextId;

  // 1. Local equilibrium target price from conserved stock vs population demand.
  for (let id = 1; id < total; id++) {
    if (n.alive[id] === 0) continue;
    const popFactor = Math.max(10, Math.floor((n.pop[id] ?? 10) / 4));
    const stocks = [
      n.ironStock[id] ?? 0,
      n.grainStock[id] ?? 0,
      n.timberStock[id] ?? 0,
      n.craftsStock[id] ?? 0,
      n.luxuryStock[id] ?? 0,
      n.weaponStock[id] ?? 0,
    ];
    const pBase = id * NUM_CIV_COMMODITIES;
    for (let c = 0; c < NUM_CIV_COMMODITIES; c++) {
      const stock = stocks[c] ?? 0;
      const desired = Math.max(20, popFactor * (c === CivCommodityIndex.GRAIN ? 2 : 1));
      const ratio = stock / desired;
      const target = clamp(
        Math.round(CIV_PRICE_PAR / Math.max(0.2, ratio)),
        CIV_PRICE_MIN,
        CIV_PRICE_MAX,
      );
      const cur = n.priceIndex[pBase + c] ?? CIV_PRICE_PAR;
      // Smoothly converge toward equilibrium while keeping immediate shock visibility.
      n.priceIndex[pBase + c] = clamp(
        Math.round(cur * 0.45 + target * 0.55),
        CIV_PRICE_MIN,
        CIV_PRICE_MAX,
      );
    }
  }

  // 2. Degree-normalized regional price diffusion along passable non-cut graph edges.
  const degree = new Int32Array(total);
  const deltaSum = new Float64Array(n.priceIndex.length);
  for (const e of civ.edges) {
    if (e.bridgeCut) continue;
    degree[e.fromNodeId] = (degree[e.fromNodeId] ?? 0) + 1;
    degree[e.toNodeId] = (degree[e.toNodeId] ?? 0) + 1;
    const weight = e.roadLevel >= 3 ? 0.45 : e.roadLevel >= 2 ? 0.36 : 0.28;
    const baseA = e.fromNodeId * NUM_CIV_COMMODITIES;
    const baseB = e.toNodeId * NUM_CIV_COMMODITIES;
    for (let c = 0; c < NUM_CIV_COMMODITIES; c++) {
      const pA = n.priceIndex[baseA + c] ?? CIV_PRICE_PAR;
      const pB = n.priceIndex[baseB + c] ?? CIV_PRICE_PAR;
      const diff = (pB - pA) * weight;
      deltaSum[baseA + c] = (deltaSum[baseA + c] ?? 0) + diff;
      deltaSum[baseB + c] = (deltaSum[baseB + c] ?? 0) - diff;
    }
  }
  for (let id = 1; id < total; id++) {
    if (n.alive[id] === 0) continue;
    const deg = degree[id] ?? 0;
    if (deg <= 0) continue;
    const pBase = id * NUM_CIV_COMMODITIES;
    for (let c = 0; c < NUM_CIV_COMMODITIES; c++) {
      const cur = n.priceIndex[pBase + c] ?? CIV_PRICE_PAR;
      const avgDelta = (deltaSum[pBase + c] ?? 0) / deg;
      n.priceIndex[pBase + c] = clamp(Math.round(cur + avgDelta), CIV_PRICE_MIN, CIV_PRICE_MAX);
    }
  }
}

function findGeneralForNode(civ: CivWorldState, nodeId: NodeId): CivVipEntry | undefined {
  return (
    civ.vips.find((v) => v.alive && v.homeNodeId === nodeId && v.role === "GENERAL") ??
    civ.vips.find(
      (v) => v.alive && v.factionId === (civ.nodes.factionId[nodeId] ?? 0) && v.role === "GENERAL",
    )
  );
}

function launchArmyPacket(
  civ: CivWorldState,
  originNodeId: NodeId,
  targetNodeId: NodeId,
  troopCount: number,
  season: CivSeason,
): ArmyPacket | null {
  const path = findCivGraphPath(civ, originNodeId, targetNodeId, season, false);
  if (path === null || path.length === 0) return null;
  const firstHop = path[0];
  if (firstHop === undefined) return null;
  const edge = getEdgeBetween(civ, originNodeId, firstHop);
  const general = findGeneralForNode(civ, originNodeId);
  const equipment = computeFactionEquipmentVector(civ, originNodeId, troopCount, false);

  // Consume real conserved weapons when fielding troops.
  civ.nodes.weaponStock[originNodeId] = Math.max(
    0,
    (civ.nodes.weaponStock[originNodeId] ?? 0) - troopCount,
  );

  const packet: ArmyPacket = {
    id: civ.nextPacketId++,
    factionId: civ.nodes.factionId[originNodeId] ?? CivFactionId.GOBLIN,
    originNodeId,
    targetNodeId,
    currentNodeId: originNodeId,
    nextNodeId: firstHop,
    path,
    daysToNextEdge: edge !== undefined ? getEffectiveEdgeTravelDays(edge) : 2,
    troopCount,
    generalVipId: general?.id ?? 0,
    equipment,
    beaconWarned: false,
    retreating: false,
  };
  civ.armies.push(packet);
  return packet;
}

function computeRemainingEtaDays(
  civ: ReadonlyCivWorldState,
  path: readonly NodeId[],
  from: NodeId,
  firstRem: number,
): number {
  let eta = firstRem;
  let prev = from;
  for (let i = 1; i < path.length; i++) {
    const next = path[i];
    if (next === undefined) break;
    const edge = getEdgeBetween(civ, prev, next);
    eta += edge !== undefined ? getEffectiveEdgeTravelDays(edge) : 2;
    prev = next;
  }
  return eta;
}

const MAX_I32 = 0x7fffffff;

function safeNonNegInt(value: number | undefined): number {
  if (value === undefined || !Number.isFinite(value)) return 0;
  return Math.max(0, Math.floor(value));
}

function saturateAddI32(current: number | undefined, delta: number): number {
  const base = current ?? 0;
  if (!Number.isFinite(delta) || delta <= 0) return base;
  const sum = base + Math.floor(delta);
  return Math.min(sum, MAX_I32);
}

export function applyCivCommand(civ: CivWorldState, cmd: CivCommand, _events: CivEvent[]): void {
  const n = civ.nodes;
  switch (cmd.kind) {
    case "AdvanceCivDay":
      break;

    case "CaravanDeparted": {
      const target = cmd.targetNodeId;
      if (target <= 0 || target >= n.nextId || n.alive[target] === 0) break;
      const g = cmd.exportedGoods;
      const ironAmt = safeNonNegInt(g.IRON);
      const grainAmt = safeNonNegInt(g.GRAIN);
      const timberAmt = safeNonNegInt(g.TIMBER);
      const craftsAmt = safeNonNegInt(g.CRAFTS);
      const luxuryAmt = safeNonNegInt(g.LUXURY);
      const weaponsAmt = safeNonNegInt(g.WEAPONS);

      n.ironStock[target] = saturateAddI32(n.ironStock[target], ironAmt);
      n.grainStock[target] = saturateAddI32(n.grainStock[target], grainAmt);
      n.timberStock[target] = saturateAddI32(n.timberStock[target], timberAmt);
      n.craftsStock[target] = saturateAddI32(n.craftsStock[target], craftsAmt);
      n.luxuryStock[target] = saturateAddI32(n.luxuryStock[target], luxuryAmt);
      n.weaponStock[target] = saturateAddI32(n.weaponStock[target], weaponsAmt);

      // Immediate local supply-shock adjustment for huge dumps (e.g. 400 masterwork mugs).
      const pBase = target * NUM_CIV_COMMODITIES;
      const adjustImmediate = (idx: number, dumped: number, stock: number): void => {
        if (dumped <= 0) return;
        const popFactor = Math.max(10, Math.floor((n.pop[target] ?? 10) / 4));
        const ratio = stock / Math.max(20, popFactor);
        n.priceIndex[pBase + idx] = clamp(
          Math.round(CIV_PRICE_PAR / Math.max(0.2, ratio)),
          CIV_PRICE_MIN,
          CIV_PRICE_MAX,
        );
      };
      adjustImmediate(CivCommodityIndex.IRON, ironAmt, n.ironStock[target] ?? 0);
      adjustImmediate(CivCommodityIndex.GRAIN, grainAmt, n.grainStock[target] ?? 0);
      adjustImmediate(CivCommodityIndex.TIMBER, timberAmt, n.timberStock[target] ?? 0);
      adjustImmediate(CivCommodityIndex.CRAFTS, craftsAmt, n.craftsStock[target] ?? 0);
      adjustImmediate(CivCommodityIndex.LUXURY, luxuryAmt, n.luxuryStock[target] ?? 0);
      adjustImmediate(CivCommodityIndex.WEAPONS, weaponsAmt, n.weaponStock[target] ?? 0);

      if (weaponsAmt >= 5 || ironAmt >= 10) {
        addAttitudeModifier(civ, cmd.factionId, "SUPPLIED_STEEL", "Supplied Steel & Arms", 4, 168);
      }
      if (timberAmt > 0) {
        for (const t of civ.treaties) {
          if (t.factionId === cmd.factionId && t.kind === "TIMBER_QUOTA") {
            t.fulfilledThisSeason += timberAmt;
          }
        }
      }

      // Credit 4-bucket civilization growth with harmonic diminishing returns on luxury/crafts.
      if (grainAmt > 0) {
        n.subsistenceBucket[target] = saturateAddI32(n.subsistenceBucket[target], grainAmt * 4);
      }
      const indDelivered = ironAmt + timberAmt + weaponsAmt;
      if (indDelivered > 0) {
        n.industryBucket[target] = saturateAddI32(n.industryBucket[target], indDelivered * 5);
      }
      const luxBasket: LuxuryBasketItem[] = [];
      const craftChunks = Math.min(20, Math.floor(craftsAmt / 5));
      for (let ci = 0; ci < craftChunks; ci++) {
        luxBasket.push({ category: "CRAFTS", value: 15 });
      }
      const luxChunks = Math.min(20, Math.floor(luxuryAmt / 2));
      for (let li = 0; li < luxChunks; li++) {
        luxBasket.push({ category: "LUXURY", value: 20 });
      }
      if (luxBasket.length > 0) {
        n.luxuryCultureBucket[target] = saturateAddI32(
          n.luxuryCultureBucket[target],
          computeLuxuryCultureGain(luxBasket),
        );
      }
      recomputeNodeTier(n, target);

      appendHistory(
        civ,
        "TRADE",
        target,
        0,
        `Caravan traded ${cmd.importedValue} cr goods at ${n.names[target] ?? "town"}.`,
      );
      break;
    }

    case "RaidOutcome": {
      if (cmd.generalSlainVipId !== undefined && cmd.generalSlainVipId > 0) {
        const vip = civ.vips.find((v) => v.id === cmd.generalSlainVipId);
        if (vip !== undefined) {
          vip.alive = false;
          vip.history.push(`Slain assaulting fortress on day ${civ.day}`);
        }
      }
      if (cmd.raidersKilled > 0) {
        addAttitudeModifier(civ, cmd.factionId, "REPELLED_RAID", "Repelled Border Raid", -3, 84);
      }
      appendHistory(
        civ,
        "SIEGE",
        civ.fortressNodeId,
        cmd.generalSlainVipId ?? 0,
        `Raid ended: ${cmd.raidersKilled} raiders fell, ${cmd.citizensLost} citizens lost.`,
      );
      break;
    }

    case "ArtifactRenownBoost": {
      civ.domesticDemand.fortressRenown = Math.max(
        civ.domesticDemand.fortressRenown,
        cmd.totalRenown,
      );
      addAttitudeModifier(
        civ,
        CivFactionId.DWARF,
        "ARTIFACT_PRESTIGE",
        `Renown of ${cmd.artifactName}`,
        3,
        168,
      );
      appendHistory(
        civ,
        "ARTIFACT",
        civ.fortressNodeId,
        0,
        `Artifact ${cmd.artifactName} raised fortress renown to ${cmd.totalRenown}.`,
      );
      break;
    }

    case "ExpeditionDispatched": {
      const target = cmd.targetNodeId;
      if (!Number.isInteger(target) || target <= 0 || target >= n.nextId || n.alive[target] !== 1) {
        break;
      }
      const season = getSeasonForDay(civ.day);
      const path = findCivGraphPath(civ, civ.fortressNodeId, target, season, true);
      let travel = 3;
      if (path !== null && path.length > 0) {
        travel = computeRemainingEtaDays(civ, path, civ.fortressNodeId, 0);
        const firstHop = path[0];
        if (firstHop !== undefined) {
          const e = getEdgeBetween(civ, civ.fortressNodeId, firstHop);
          if (e !== undefined) travel += getEffectiveEdgeTravelDays(e);
        }
      }
      civ.expeditions.push({
        id: civ.nextPacketId++,
        mission: cmd.mission,
        targetNodeId: target,
        targetEdgeId: cmd.targetEdgeId ?? 0,
        squadSize: Math.max(1, safeNonNegInt(cmd.squadSize)),
        blocksInvested: safeNonNegInt(cmd.blocksInvested),
        daysRemaining: Math.max(1, Math.min(8, travel)),
        outbound: true,
        ...(cmd.outpostKind !== undefined ? { outpostKind: cmd.outpostKind } : {}),
        loot: createEmptyBundle(),
        rumorIds: [],
      });
      break;
    }

    case "OutpostFounded": {
      const target = cmd.targetNodeId;
      if (target <= 0 || target >= n.nextId || n.alive[target] === 0) break;
      const nk = outpostKindToNodeKind(cmd.outpostKind);
      n.kind[target] = nk;
      n.factionId[target] = CivFactionId.DWARF;
      n.pop[target] = Math.max(n.pop[target] ?? 0, cmd.assignedWorkers * 4);
      n.intact[target] = 1;
      n.beaconLevel[target] = cmd.outpostKind === "WATCHTOWER" ? 1 : 0;
      appendHistory(
        civ,
        "OUTPOST",
        target,
        0,
        `Founded ${cmd.outpostKind} vassal outpost at ${n.names[target] ?? "frontier"}.`,
      );
      break;
    }

    case "TreatyDecision": {
      if (cmd.action === "CANCEL") {
        const idx = civ.treaties.findIndex(
          (t) => t.factionId === cmd.factionId && t.kind === cmd.treatyKind,
        );
        if (idx >= 0) civ.treaties.splice(idx, 1);
        addAttitudeModifier(civ, cmd.factionId, "BROKEN_TREATY", "Cancelled Treaty", -5, 84);
        break;
      }
      if (cmd.action === "REJECT") {
        if (cmd.proposalId !== undefined) {
          const idx = civ.pendingProposals.findIndex((p) => p.id === cmd.proposalId);
          if (idx >= 0) civ.pendingProposals.splice(idx, 1);
        }
        addAttitudeModifier(
          civ,
          cmd.factionId,
          "REJECTED_ENVOY",
          "Rejected Envoy Proposal",
          -2,
          42,
        );
        break;
      }
      const accept =
        cmd.action === "ACCEPT" || evaluateTreatyRoi(civ, cmd.factionId, cmd.treatyKind).accept;
      if (cmd.proposalId !== undefined) {
        const idx = civ.pendingProposals.findIndex((p) => p.id === cmd.proposalId);
        if (idx >= 0) civ.pendingProposals.splice(idx, 1);
      }
      if (accept) {
        const existing = civ.treaties.find(
          (t) => t.factionId === cmd.factionId && t.kind === cmd.treatyKind,
        );
        if (existing === undefined) {
          civ.treaties.push({
            id: civ.nextTreatyId++,
            factionId: cmd.factionId,
            kind: cmd.treatyKind,
            signedDay: civ.day,
            expiresDay: civ.day + 168,
            quotaPerSeason: cmd.treatyKind === "TIMBER_QUOTA" ? 15 : 0,
            fulfilledThisSeason: 0,
          });
        }
        addAttitudeModifier(
          civ,
          cmd.factionId,
          `TREATY_${cmd.treatyKind}`,
          `Honored ${cmd.treatyKind}`,
          4,
          168,
        );
        appendHistory(
          civ,
          "TREATY",
          civ.fortressNodeId,
          0,
          `Signed ${cmd.treatyKind} pact with faction #${cmd.factionId}.`,
        );
      }
      break;
    }

    case "DomesticDemandSignal": {
      civ.domesticDemand.wealthyCitizenCount = cmd.wealthyCitizenCount;
      civ.domesticDemand.totalCitizenWealth = cmd.totalCitizenWealth;
      civ.domesticDemand.fortressRenown = cmd.fortressRenown;
      civ.domesticDemand.vaultCoinCount = cmd.vaultCoinCount;
      break;
    }

    case "SponsorFrontierMine": {
      const target = cmd.nodeId;
      if (target <= 0 || target >= n.nextId || n.alive[target] === 0) break;
      if (!Number.isFinite(cmd.picksDelivered) || !Number.isFinite(cmd.drinkDelivered)) break;
      const picks = Math.max(0, Math.floor(cmd.picksDelivered));
      const drink = Math.max(0, Math.floor(cmd.drinkDelivered));
      if (picks === 0 && drink === 0) break;

      const existing = civ.mineSponsorships.find((s) => s.nodeId === target);
      if (existing !== undefined) {
        existing.picksRemaining += picks;
        existing.drinkRemaining += drink;
        existing.expiresDay = Math.max(existing.expiresDay, civ.day + 168);
      } else {
        civ.mineSponsorships.push({
          id: civ.nextSponsorshipId++,
          nodeId: target,
          picksRemaining: picks,
          drinkRemaining: drink,
          expiresDay: civ.day + 168,
          bonusIronProduced: 0,
        });
      }

      n.grainStock[target] = saturateAddI32(n.grainStock[target], drink * 2);
      n.unrest[target] = Math.max(0, (n.unrest[target] ?? 0) - Math.min(120, (picks + drink) * 5));
      n.subsistenceBucket[target] = saturateAddI32(n.subsistenceBucket[target], drink * 12);
      n.industryBucket[target] = saturateAddI32(n.industryBucket[target], picks * 20);
      const prevTier = n.nodeTier[target] ?? 1;
      const newTier = recomputeNodeTier(n, target);
      if (newTier > prevTier) {
        n.pop[target] = saturateAddI32(n.pop[target], 25);
        n.garrison[target] = saturateAddI32(n.garrison[target], 5);
      }

      const fac = n.factionId[target] ?? CivFactionId.DWARF;
      addAttitudeModifier(civ, fac, "MINE_SPONSORSHIP", "Sponsored Frontier Mine", 5, 168);
      appendHistory(
        civ,
        "TRADE",
        target,
        0,
        `Sponsored frontier mine at ${n.names[target] ?? "outpost"} (${picks} picks, ${drink} drink).`,
      );
      break;
    }

    case "InvestCivicProject": {
      const target = cmd.nodeId;
      if (target <= 0 || target >= n.nextId || n.alive[target] === 0) break;
      if (!Number.isFinite(cmd.amount)) break;
      const amount = Math.max(0, Math.floor(cmd.amount));
      if (amount <= 0) break;

      const prevTier = n.nodeTier[target] ?? 1;
      switch (cmd.targetBucket) {
        case "SUBSISTENCE":
          n.subsistenceBucket[target] = saturateAddI32(n.subsistenceBucket[target], amount);
          n.grainStock[target] = saturateAddI32(n.grainStock[target], Math.floor(amount / 10));
          break;
        case "INDUSTRY":
          n.industryBucket[target] = saturateAddI32(n.industryBucket[target], amount);
          n.ironStock[target] = saturateAddI32(n.ironStock[target], Math.floor(amount / 15));
          break;
        case "LUXURY_CULTURE":
          n.luxuryCultureBucket[target] = saturateAddI32(
            n.luxuryCultureBucket[target],
            computeLuxuryCultureGain([{ category: "CIVIC_PATRONAGE", value: amount }]),
          );
          break;
        case "INFRASTRUCTURE":
          n.infrastructureBucket[target] = saturateAddI32(n.infrastructureBucket[target], amount);
          n.garrison[target] = saturateAddI32(
            n.garrison[target],
            Math.max(1, Math.floor(amount / 25)),
          );
          break;
        default:
          assertNever(cmd.targetBucket);
      }

      const newTier = recomputeNodeTier(n, target);
      if (newTier > prevTier) {
        n.pop[target] = saturateAddI32(n.pop[target], 25);
        n.garrison[target] = saturateAddI32(n.garrison[target], 5);
        appendHistory(
          civ,
          "FOUNDING",
          target,
          0,
          `${n.names[target] ?? "Settlement"} grew to Tier ${newTier} after civic investment.`,
        );
      }
      const fac = n.factionId[target] ?? CivFactionId.DWARF;
      addAttitudeModifier(civ, fac, "CIVIC_INVESTMENT", "Civic Project Investment", 4, 168);
      appendHistory(
        civ,
        "TRADE",
        target,
        0,
        `Invested ${amount} into ${cmd.targetBucket} at ${n.names[target] ?? "settlement"}.`,
      );
      break;
    }

    case "PostCivImportOrder": {
      if (!Number.isFinite(cmd.quantity) || !Number.isFinite(cmd.premiumPct)) break;
      const qty = Math.max(0, Math.floor(cmd.quantity));
      if (qty <= 0) break;
      civ.importOrders.push({
        id: civ.nextImportOrderId++,
        commodity: cmd.commodity,
        quantityRemaining: qty,
        premiumPct: clamp(Math.floor(cmd.premiumPct), 0, 200),
        expiresDay: civ.day + 84,
      });
      break;
    }

    case "ReligiousStandingSignal": {
      if (!Number.isFinite(cmd.reliquaryCount) || !Number.isFinite(cmd.desecrationCount)) break;
      civ.religiousStanding.reliquaryCount = Math.max(0, Math.floor(cmd.reliquaryCount));
      civ.religiousStanding.desecrationCount = Math.max(0, Math.floor(cmd.desecrationCount));
      civ.religiousStanding.hellCultActive = cmd.hellCultActive;
      if (civ.religiousStanding.desecrationCount > 0 || civ.religiousStanding.hellCultActive) {
        civ.religiousStanding.embargoActive = true;
        for (const fac of [CivFactionId.DWARF, CivFactionId.HUMAN, CivFactionId.ELF]) {
          addAttitudeModifier(
            civ,
            fac,
            "RELIGIOUS_DESECRATION",
            "Temple Desecration / Hell Cult",
            -15,
            168,
          );
        }
        for (let ti = civ.treaties.length - 1; ti >= 0; ti--) {
          const t = civ.treaties[ti];
          if (t !== undefined && t.kind === "OPEN_TRADE") {
            civ.treaties.splice(ti, 1);
          }
        }
      } else {
        civ.religiousStanding.embargoActive = false;
      }
      break;
    }

    default:
      assertNever(cmd);
  }
}

export function stepCivDay(civ: CivWorldState, commands: readonly CivCommand[]): CivEvent[] {
  const events: CivEvent[] = [];
  for (const cmd of commands) {
    applyCivCommand(civ, cmd, events);
  }

  const season = getSeasonForDay(civ.day);
  const n = civ.nodes;
  const totalNodes = n.nextId;

  // Prune expired attitude modifiers & treaties.
  for (let i = civ.attitudeModifiers.length - 1; i >= 0; i--) {
    const m = civ.attitudeModifiers[i];
    if (m !== undefined && m.expiresDay < civ.day) civ.attitudeModifiers.splice(i, 1);
  }
  for (let i = civ.treaties.length - 1; i >= 0; i--) {
    const t = civ.treaties[i];
    if (t !== undefined && t.expiresDay < civ.day) civ.treaties.splice(i, 1);
  }

  // 1. Daily conservation-of-resources production & consumption across all nodes.
  for (let id = 1; id < totalNodes; id++) {
    if (n.alive[id] === 0) continue;
    const kind = n.kind[id] as CivNodeKind;
    const intact = (n.intact[id] ?? 1) === 1;
    if (!intact) continue;

    switch (kind) {
      case CivNodeKind.GOBLIN_PIT: {
        // Mine small iron, burn timber -> coal, smelt iron+coal -> weapons.
        n.ironStock[id] = (n.ironStock[id] ?? 0) + 2;
        if ((n.timberStock[id] ?? 0) >= 2) {
          n.timberStock[id] = (n.timberStock[id] ?? 0) - 2;
          n.coalStock[id] = (n.coalStock[id] ?? 0) + 2;
        }
        if ((n.ironStock[id] ?? 0) >= 3 && (n.coalStock[id] ?? 0) >= 2) {
          n.ironStock[id] = (n.ironStock[id] ?? 0) - 3;
          n.coalStock[id] = (n.coalStock[id] ?? 0) - 2;
          n.weaponStock[id] = (n.weaponStock[id] ?? 0) + 2;
        }
        break;
      }
      case CivNodeKind.HUMAN_TOWN:
      case CivNodeKind.RIVER_PORT: {
        n.grainStock[id] = (n.grainStock[id] ?? 0) + (season === "WINTER" ? 1 : 4);
        n.craftsStock[id] = Math.max(0, (n.craftsStock[id] ?? 0) - 1);
        n.luxuryStock[id] = Math.max(0, (n.luxuryStock[id] ?? 0) - (civ.day % 3 === 0 ? 1 : 0));
        break;
      }
      case CivNodeKind.ELVEN_GROVE: {
        n.timberStock[id] = (n.timberStock[id] ?? 0) + 4;
        n.luxuryStock[id] = (n.luxuryStock[id] ?? 0) + 2;
        break;
      }
      case CivNodeKind.MOUNTAINHOME:
      case CivNodeKind.RETIRED_FORTRESS: {
        n.ironStock[id] = (n.ironStock[id] ?? 0) + 3;
        n.coalStock[id] = (n.coalStock[id] ?? 0) + 2;
        n.craftsStock[id] = (n.craftsStock[id] ?? 0) + 2;
        if ((n.ironStock[id] ?? 0) >= 2 && (n.coalStock[id] ?? 0) >= 1) {
          n.ironStock[id] = (n.ironStock[id] ?? 0) - 2;
          n.coalStock[id] = (n.coalStock[id] ?? 0) - 1;
          n.weaponStock[id] = (n.weaponStock[id] ?? 0) + 1;
        }
        // Retired player fortresses automatically send steel/weapon/craft caravans.
        if (kind === CivNodeKind.RETIRED_FORTRESS && civ.day > 0 && civ.day % 14 === 0) {
          const nid = asNodeId(id);
          const path = findCivGraphPath(civ, nid, civ.fortressNodeId, season, false);
          if (path !== null && path.length > 0 && path[0] !== undefined) {
            const edge = getEdgeBetween(civ, nid, path[0]);
            civ.caravans.push({
              id: civ.nextPacketId++,
              factionId: CivFactionId.DWARF,
              originNodeId: nid,
              targetNodeId: civ.fortressNodeId,
              currentNodeId: nid,
              nextNodeId: path[0],
              path,
              daysToNextEdge: edge !== undefined ? getEffectiveEdgeTravelDays(edge) : 2,
              manifest: { IRON: 4, GRAIN: 0, TIMBER: 0, CRAFTS: 3, LUXURY: 1, WEAPONS: 2 },
              coinBudget: 120,
              rumorIds: [...(civ.rumorsAtNode.get(nid) ?? [])],
              isVassalWagon: false,
            });
          }
        }
        break;
      }
      case CivNodeKind.VASSAL_LOGGING:
        n.timberStock[id] = (n.timberStock[id] ?? 0) + 3;
        break;
      case CivNodeKind.VASSAL_GRANGE:
        n.grainStock[id] = (n.grainStock[id] ?? 0) + 5;
        break;
      case CivNodeKind.VASSAL_SALTWORKS:
        n.luxuryStock[id] = (n.luxuryStock[id] ?? 0) + 2;
        n.grainStock[id] = (n.grainStock[id] ?? 0) + 1;
        break;
      case CivNodeKind.VASSAL_WATCHTOWER:
        n.beaconLevel[id] = 1;
        break;
      case CivNodeKind.FORTRESS:
      case CivNodeKind.RUIN:
      case CivNodeKind.MOUNTAIN_PASS:
        break;
    }

    // Weekly vassal outpost supply wagons.
    if (
      (kind === CivNodeKind.VASSAL_LOGGING ||
        kind === CivNodeKind.VASSAL_GRANGE ||
        kind === CivNodeKind.VASSAL_SALTWORKS) &&
      civ.day > 0 &&
      civ.day % 7 === 0
    ) {
      const nid = asNodeId(id);
      const path = findCivGraphPath(civ, nid, civ.fortressNodeId, season, false);
      if (path !== null && path.length > 0 && path[0] !== undefined) {
        const edge = getEdgeBetween(civ, nid, path[0]);
        civ.caravans.push({
          id: civ.nextPacketId++,
          factionId: CivFactionId.DWARF,
          originNodeId: nid,
          targetNodeId: civ.fortressNodeId,
          currentNodeId: nid,
          nextNodeId: path[0],
          path,
          daysToNextEdge: edge !== undefined ? getEffectiveEdgeTravelDays(edge) : 1,
          manifest: {
            IRON: 0,
            GRAIN: kind === CivNodeKind.VASSAL_GRANGE ? 8 : 0,
            TIMBER: kind === CivNodeKind.VASSAL_LOGGING ? 6 : 0,
            CRAFTS: 0,
            LUXURY: kind === CivNodeKind.VASSAL_SALTWORKS ? 2 : 0,
            WEAPONS: 0,
          },
          coinBudget: 0,
          rumorIds: [...(civ.rumorsAtNode.get(nid) ?? [])],
          isVassalWagon: true,
        });
      }
    }
  }

  // 1b. Active mine sponsorships (true input-output conservation: picks + drink double daily iron output).
  for (let si = civ.mineSponsorships.length - 1; si >= 0; si--) {
    const sp = civ.mineSponsorships[si];
    if (sp === undefined) continue;
    if (
      sp.expiresDay < civ.day ||
      (sp.picksRemaining <= 0 && sp.drinkRemaining <= 0) ||
      n.alive[sp.nodeId] !== 1
    ) {
      civ.mineSponsorships.splice(si, 1);
      continue;
    }
    if ((n.intact[sp.nodeId] ?? 1) === 1) {
      const nid = sp.nodeId;
      const bonusIron = 4;
      n.ironStock[nid] = saturateAddI32(n.ironStock[nid], bonusIron);
      sp.bonusIronProduced += bonusIron;
      n.industryBucket[nid] = saturateAddI32(n.industryBucket[nid], 10);
      n.subsistenceBucket[nid] = saturateAddI32(n.subsistenceBucket[nid], 6);
      if (civ.day % 7 === 0) {
        if (sp.picksRemaining > 0) sp.picksRemaining -= 1;
        if (sp.drinkRemaining > 0) sp.drinkRemaining -= 1;
        n.unrest[nid] = Math.max(0, (n.unrest[nid] ?? 0) - 5);
      }
      const prevTier = n.nodeTier[nid] ?? 1;
      const newTier = recomputeNodeTier(n, nid);
      if (newTier > prevTier) {
        n.pop[nid] = saturateAddI32(n.pop[nid], 25);
        n.garrison[nid] = saturateAddI32(n.garrison[nid], 5);
        appendHistory(
          civ,
          "FOUNDING",
          nid,
          0,
          `${n.names[nid] ?? "Frontier Mine"} grew to Tier ${newTier} under mine sponsorship.`,
        );
      }
    }
  }

  // 1c. Weekly 4-bucket organic growth & nodeTier recomputation.
  if (civ.day > 0 && civ.day % 7 === 0) {
    const pavedIncident = new Uint8Array(totalNodes);
    for (const e of civ.edges) {
      if (!e.bridgeCut && e.roadLevel >= 2) {
        pavedIncident[e.fromNodeId] = (pavedIncident[e.fromNodeId] ?? 0) + 1;
        pavedIncident[e.toNodeId] = (pavedIncident[e.toNodeId] ?? 0) + 1;
      }
    }
    for (let id = 1; id < totalNodes; id++) {
      if (n.alive[id] !== 1 || (n.intact[id] ?? 1) !== 1) continue;
      if ((n.grainStock[id] ?? 0) >= 40) {
        n.subsistenceBucket[id] = saturateAddI32(n.subsistenceBucket[id], 3);
      }
      if ((n.ironStock[id] ?? 0) >= 30 || (n.timberStock[id] ?? 0) >= 40) {
        n.industryBucket[id] = saturateAddI32(n.industryBucket[id], 3);
      }
      const luxItems: LuxuryBasketItem[] = [];
      if ((n.craftsStock[id] ?? 0) >= 20) luxItems.push({ category: "CRAFTS", value: 3 });
      if ((n.luxuryStock[id] ?? 0) >= 15) luxItems.push({ category: "LUXURY", value: 4 });
      if (luxItems.length > 0) {
        n.luxuryCultureBucket[id] = saturateAddI32(
          n.luxuryCultureBucket[id],
          computeLuxuryCultureGain(luxItems),
        );
      }
      const infGain = (pavedIncident[id] ?? 0) * 3 + (n.beaconLevel[id] ?? 0) * 2;
      if (infGain > 0) {
        n.infrastructureBucket[id] = saturateAddI32(n.infrastructureBucket[id], infGain);
      }
      const prevTier = n.nodeTier[id] ?? 1;
      const newTier = recomputeNodeTier(n, id);
      if (newTier > prevTier) {
        n.pop[id] = saturateAddI32(n.pop[id], 20);
        n.garrison[id] = saturateAddI32(n.garrison[id], 4);
        appendHistory(
          civ,
          "FOUNDING",
          asNodeId(id),
          0,
          `${n.names[id] ?? "Settlement"} reached Tier ${newTier}.`,
        );
      }
    }
  }

  // 2. Dynamic regional price clearing & diffusion.
  applyCivPrices(civ);

  const isPlayerControlledNode = (nid: NodeId): boolean => {
    if (nid === civ.fortressNodeId) return true;
    const k = n.kind[nid] ?? 0;
    return (
      k === CivNodeKind.VASSAL_LOGGING ||
      k === CivNodeKind.VASSAL_GRANGE ||
      k === CivNodeKind.VASSAL_SALTWORKS ||
      k === CivNodeKind.VASSAL_WATCHTOWER
    );
  };

  // 3. Advance caravans, collect entrepôt transit tolls, & pick up/deliver physical rumors.
  for (let i = civ.caravans.length - 1; i >= 0; i--) {
    const c = civ.caravans[i];
    if (c === undefined) continue;
    const edge = getEdgeBetween(civ, c.currentNodeId, c.nextNodeId);
    if (edge !== undefined && !isEdgePassable(edge, season, false)) {
      continue;
    }
    c.daysToNextEdge -= 1;
    if (c.daysToNextEdge > 0) continue;

    if (
      !c.isVassalWagon &&
      edge !== undefined &&
      edge.roadLevel >= 2 &&
      (isPlayerControlledNode(edge.fromNodeId) || isPlayerControlledNode(edge.toNodeId))
    ) {
      const toll = edge.roadLevel >= 3 ? 12 : 6;
      civ.transitTollRevenue += toll;
      events.push({
        kind: "TransitTollCollected",
        day: civ.day,
        caravanId: c.id,
        edgeId: edge.id,
        amount: toll,
      });
    }

    c.currentNodeId = c.nextNodeId;
    c.path.shift();
    const localRumors = civ.rumorsAtNode.get(c.currentNodeId);
    if (localRumors !== undefined) {
      for (const rid of localRumors) {
        if (!c.rumorIds.includes(rid)) c.rumorIds.push(rid);
      }
    }

    if (c.currentNodeId === c.targetNodeId || c.path.length === 0) {
      if (c.targetNodeId === civ.fortressNodeId) {
        deliverRumorsToFortress(civ, c.rumorIds, "CARAVAN", events);
        events.push({
          kind: "CaravanArrived",
          day: civ.day,
          caravanId: c.id,
          factionId: c.factionId,
          originNodeId: c.originNodeId,
          manifest: c.manifest,
          coinBudget: c.coinBudget,
          isVassalWagon: c.isVassalWagon,
          ...(c.isPilgrim === true ? { isPilgrim: true } : {}),
        });
      }
      civ.caravans.splice(i, 1);
      continue;
    }
    const nextHop = c.path[0];
    if (nextHop !== undefined) {
      c.nextNodeId = nextHop;
      const ne = getEdgeBetween(civ, c.currentNodeId, nextHop);
      c.daysToNextEdge = ne !== undefined ? getEffectiveEdgeTravelDays(ne) : 2;
    }
  }

  // 4. Advance armies & check bridge interdiction + 3-day beacon early warnings.
  for (let i = civ.armies.length - 1; i >= 0; i--) {
    const a = civ.armies[i];
    if (a === undefined) continue;
    const edge = getEdgeBetween(civ, a.currentNodeId, a.nextNodeId);
    if (edge?.bridgeCut) {
      a.equipment = {
        ...a.equipment,
        weaponTier: "CRUDE",
        armorCoveragePct: Math.min(a.equipment.armorCoveragePct, 20),
        supplyIntegrityPct: Math.min(a.equipment.supplyIntegrityPct, 20),
      };
      a.retreating = true;
      civ.armies.splice(i, 1);
      continue;
    }
    if (edge !== undefined && !isEdgePassable(edge, season, false)) {
      a.equipment = {
        ...a.equipment,
        supplyIntegrityPct: Math.max(10, a.equipment.supplyIntegrityPct - 10),
      };
      continue;
    }

    a.daysToNextEdge -= 1;

    // Check 3-day beacon early warning.
    if (!a.beaconWarned && a.targetNodeId === civ.fortressNodeId) {
      const eta = computeRemainingEtaDays(
        civ,
        a.path,
        a.currentNodeId,
        Math.max(1, a.daysToNextEdge),
      );
      const hasBeaconWatch =
        (n.beaconLevel[civ.fortressNodeId] ?? 0) >= 1 &&
        (eta <= 3 ||
          (n.beaconLevel[a.currentNodeId] ?? 0) >= 1 ||
          (n.beaconLevel[a.nextNodeId] ?? 0) >= 1);
      if (hasBeaconWatch && eta <= 3) {
        a.beaconWarned = true;
        civ.beaconWarnings.push({
          day: civ.day,
          armyId: a.id,
          factionId: a.factionId,
          etaDays: eta,
          troopCount: a.troopCount,
          equipment: a.equipment,
        });
        events.push({
          kind: "BeaconEarlyWarning",
          day: civ.day,
          armyId: a.id,
          factionId: a.factionId,
          etaDays: eta,
          troopCount: a.troopCount,
          equipment: a.equipment,
        });
      }
    }

    if (a.daysToNextEdge > 0) continue;
    a.currentNodeId = a.nextNodeId;
    a.path.shift();
    if (a.currentNodeId === a.targetNodeId || a.path.length === 0) {
      if (a.targetNodeId === civ.fortressNodeId) {
        // Allied MUTUAL_DEFENSE relief from developed (Tier >= 3, infrastructure >= 400) allies.
        if (a.factionId === CivFactionId.GOBLIN && a.troopCount > 2) {
          for (const tr of civ.treaties) {
            if (tr.kind !== "MUTUAL_DEFENSE") continue;
            let allyNode = 0;
            for (let id = 1; id < totalNodes; id++) {
              if (id === civ.fortressNodeId) continue;
              if (
                n.alive[id] === 1 &&
                n.intact[id] === 1 &&
                n.factionId[id] === tr.factionId &&
                (n.nodeTier[id] ?? 1) >= 3 &&
                (n.infrastructureBucket[id] ?? 0) >= 400 &&
                (n.garrison[id] ?? 0) >= 20
              ) {
                allyNode = id;
                break;
              }
            }
            if (allyNode > 0) {
              const removed = Math.min(a.troopCount - 1, Math.max(1, Math.floor(a.troopCount / 3)));
              a.troopCount -= removed;
              events.push({
                kind: "AlliedReliefDispatched",
                day: civ.day,
                allyNodeId: asNodeId(allyNode),
                allyFactionId: tr.factionId,
                targetArmyId: a.id,
                hostileTroopsRemoved: removed,
              });
              appendHistory(
                civ,
                "SIEGE",
                asNodeId(allyNode),
                0,
                `Allied relief from ${n.names[allyNode] ?? "ally"} intercepted ${removed} raiders.`,
              );
              break;
            }
          }
        }
        const gen = civ.vips.find((v) => v.id === a.generalVipId);
        const eq = computeFactionEquipmentVector(
          civ,
          a.originNodeId,
          a.troopCount,
          a.equipment.supplyIntegrityPct <= 30,
        );
        events.push({
          kind: "SiegeSpawned",
          day: civ.day,
          armyId: a.id,
          factionId: a.factionId,
          originNodeId: a.originNodeId,
          generalVipId: gen?.id ?? 0,
          generalName: gen?.name ?? "Raider Warlord",
          generalMartialSkill: gen?.martialSkill ?? 6,
          generalWeaponMaterial:
            eq.weaponTier === "CRUDE" ? "COPPER" : (gen?.weaponMaterialCode ?? "IRON"),
          generalWeaponQuality: eq.weaponTier === "CRUDE" ? 0 : (gen?.weaponQuality ?? 2),
          generalArmorQuality: eq.weaponTier === "CRUDE" ? 0 : (gen?.armorQuality ?? 1),
          generalScars: gen?.scars ?? [],
          troopCount: a.troopCount,
          equipment: eq,
        });
      } else {
        // Inter-AI siege resolution.
        conquerNode(civ, a.targetNodeId, a.factionId, a.generalVipId);
      }
      civ.armies.splice(i, 1);
      continue;
    }
    const nextHop = a.path[0];
    if (nextHop !== undefined) {
      a.nextNodeId = nextHop;
      const ne = getEdgeBetween(civ, a.currentNodeId, nextHop);
      a.daysToNextEdge = ne !== undefined ? getEffectiveEdgeTravelDays(ne) : 2;
    }
  }

  // 5. Advance player expeditions.
  for (let i = civ.expeditions.length - 1; i >= 0; i--) {
    const ex = civ.expeditions[i];
    if (ex === undefined) continue;
    ex.daysRemaining -= 1;
    if (ex.daysRemaining > 0) continue;

    if (ex.outbound) {
      const target = ex.targetNodeId;
      switch (ex.mission) {
        case "INTERDICT_SUPPLY":
          n.intact[target] = 0;
          n.ironStock[target] = Math.floor((n.ironStock[target] ?? 0) * 0.15);
          n.coalStock[target] = Math.floor((n.coalStock[target] ?? 0) * 0.15);
          n.weaponStock[target] = Math.floor((n.weaponStock[target] ?? 0) * 0.15);
          ex.loot.IRON = 6;
          ex.loot.WEAPONS = 2;
          for (const a of civ.armies) {
            if (a.originNodeId === target) {
              a.equipment = {
                weaponTier: "CRUDE",
                armorCoveragePct: 15,
                avgQuality: 0,
                supplyIntegrityPct: 20,
              };
            }
          }
          spawnNodeRumor(
            civ,
            target,
            "SIEGED",
            `Supply camp at ${n.names[target] ?? "pit"} was razed!`,
            "SIEGE",
          );
          break;
        case "CUT_BRIDGE":
          for (const e of civ.edges) {
            if (
              (ex.targetEdgeId > 0 && e.id === ex.targetEdgeId) ||
              (ex.targetEdgeId === 0 && (e.fromNodeId === target || e.toNodeId === target))
            ) {
              e.bridgeCut = true;
              e.availabilityMask = 0;
            }
          }
          break;
        case "SCOUT": {
          const rid = spawnNodeRumor(
            civ,
            target,
            (n.unrest[target] ?? 0) >= 500 ? "CONQUERED" : "PEACEFUL",
            `Scouts surveyed ${n.names[target] ?? "site"}.`,
            "FOUNDING",
          );
          ex.rumorIds.push(rid);
          const local = civ.rumorsAtNode.get(target);
          if (local !== undefined) {
            for (const r of local) {
              if (!ex.rumorIds.includes(r)) ex.rumorIds.push(r);
            }
          }
          break;
        }
        case "FOUND_OUTPOST": {
          const ok: VassalOutpostKind = ex.outpostKind ?? "LOGGING";
          n.kind[target] = outpostKindToNodeKind(ok);
          n.factionId[target] = CivFactionId.DWARF;
          n.beaconLevel[target] = ok === "WATCHTOWER" ? 1 : 0;
          appendHistory(
            civ,
            "OUTPOST",
            target,
            0,
            `Expedition founded ${ok} outpost at ${n.names[target] ?? "frontier"}.`,
          );
          break;
        }
        case "BUILD_ROAD":
          for (const e of civ.edges) {
            if (
              (ex.targetEdgeId > 0 && e.id === ex.targetEdgeId) ||
              (ex.targetEdgeId === 0 && (e.fromNodeId === target || e.toNodeId === target))
            ) {
              e.roadLevel = 2;
              e.winterImpassable = false;
              e.terrainHazard = Math.max(5, Math.floor(e.terrainHazard * 0.25));
              e.bridgeCut = false;
              e.availabilityMask = CivSeasonBit.ALL;
              e.transitCost = Math.max(1, e.transitCost - 1);
            }
          }
          break;
        case "BUILD_CANAL":
          for (const e of civ.edges) {
            if (
              (ex.targetEdgeId > 0 && e.id === ex.targetEdgeId) ||
              (ex.targetEdgeId === 0 && (e.fromNodeId === target || e.toNodeId === target))
            ) {
              e.roadLevel = 3;
              e.winterImpassable = false;
              e.bridgeCut = false;
              e.availabilityMask = CivSeasonBit.ALL;
              e.transitCost = Math.max(1, e.transitCost - 1);
            }
          }
          break;
        case "BUILD_BEACON":
          n.beaconLevel[target] = 1;
          break;
        default:
          assertNever(ex.mission);
      }
      ex.outbound = false;
      ex.daysRemaining = 2;
    } else {
      deliverRumorsToFortress(civ, ex.rumorIds, "SCOUT", events);
      events.push({
        kind: "ExpeditionReturned",
        day: civ.day,
        expeditionId: ex.id,
        mission: ex.mission,
        targetNodeId: ex.targetNodeId,
        squadSize: ex.squadSize,
        success: true,
        loot: ex.loot,
      });
      civ.expeditions.splice(i, 1);
    }
  }

  // Prune expired/completed import orders.
  for (let oi = civ.importOrders.length - 1; oi >= 0; oi--) {
    const ord = civ.importOrders[oi];
    if (ord !== undefined && (ord.expiresDay < civ.day || ord.quantityRemaining <= 0)) {
      civ.importOrders.splice(oi, 1);
    }
  }

  // 6. Periodic deterministic macro dispatches (caravans, tavern visitors, envoys, migrants, raids).
  if (
    civ.day > 0 &&
    civ.day % 14 === 0 &&
    season !== "WINTER" &&
    !civ.religiousStanding.embargoActive
  ) {
    for (const t of civ.treaties) {
      if (t.kind !== "OPEN_TRADE") continue;
      let origin = 0;
      for (let id = 1; id < totalNodes; id++) {
        if (id === civ.fortressNodeId) continue;
        if (n.alive[id] === 1 && n.factionId[id] === t.factionId && n.intact[id] === 1) {
          origin = id;
          break;
        }
      }
      if (origin === 0) continue;
      const oid = asNodeId(origin);
      const path = findCivGraphPath(civ, oid, civ.fortressNodeId, season, false);
      if (path === null || path.length === 0 || path[0] === undefined) continue;
      const edge = getEdgeBetween(civ, oid, path[0]);
      const bulkMult = edge !== undefined && edge.roadLevel >= 3 ? 2 : 1;
      const wealthyBoost = Math.min(4, Math.floor(civ.domesticDemand.wealthyCitizenCount / 3));
      const manifest = {
        IRON: 2 * bulkMult,
        GRAIN: 4 * bulkMult,
        TIMBER: 3 * bulkMult,
        CRAFTS: 1,
        LUXURY: (1 + wealthyBoost) * bulkMult,
        WEAPONS: 0,
      };
      for (const ord of civ.importOrders) {
        if (ord.quantityRemaining <= 0) continue;
        const fill = Math.min(ord.quantityRemaining, 6);
        manifest[ord.commodity] += fill;
        ord.quantityRemaining -= fill;
      }
      civ.caravans.push({
        id: civ.nextPacketId++,
        factionId: t.factionId,
        originNodeId: oid,
        targetNodeId: civ.fortressNodeId,
        currentNodeId: oid,
        nextNodeId: path[0],
        path,
        daysToNextEdge: edge !== undefined ? getEffectiveEdgeTravelDays(edge) : 2,
        manifest,
        coinBudget: 150 + civ.domesticDemand.totalCitizenWealth,
        rumorIds: [...(civ.rumorsAtNode.get(oid) ?? [])],
        isVassalWagon: false,
      });
    }
  }

  if (civ.day > 0 && civ.day % 10 === 0) {
    // Dispatch a tavern visitor carrying the latest rumor (and occasional rival espionage agent).
    const travelers = civ.vips.filter(
      (v) => v.alive && (v.role === "TRAVELER" || v.role === "HERO"),
    );
    const vis = travelers[civNextInt(civ.prng, Math.max(1, travelers.length))];
    if (vis !== undefined && civ.rumors.length > 0) {
      const latestRumor = civ.rumors[civ.rumors.length - 1];
      if (latestRumor !== undefined) {
        deliverRumorsToFortress(civ, [latestRumor.id], "VISITOR", events);
      }
      let espionageRole: CivEspionageRole = "NONE";
      let hostileFactionId: number | undefined;
      if (civNextInt(civ.prng, 4) === 0) {
        for (const rivalFac of [CivFactionId.GOBLIN, CivFactionId.HUMAN, CivFactionId.ELF]) {
          if (getFactionAttitude(civ, rivalFac) < -5) {
            const roleRoll = civNextInt(civ.prng, 3);
            espionageRole = roleRoll === 0 ? "SPY" : roleRoll === 1 ? "THIEF" : "SABOTEUR";
            hostileFactionId = rivalFac;
            break;
          }
        }
      }
      events.push({
        kind: "TavernVisitorArrived",
        day: civ.day,
        vipId: vis.id,
        visitorName: vis.name,
        role: vis.role,
        originNodeId: vis.homeNodeId,
        espionageRole,
        ...(hostileFactionId !== undefined ? { hostileFactionId } : {}),
      });
    }
  }

  if (civ.day > 0 && civ.day % 18 === 0) {
    const fac = civNextInt(civ.prng, 2) === 0 ? CivFactionId.HUMAN : CivFactionId.ELF;
    const hasOpen = civ.treaties.some((t) => t.factionId === fac && t.kind === "OPEN_TRADE");
    if (!hasOpen && !civ.religiousStanding.embargoActive) {
      const roi = evaluateTreatyRoi(civ, fac, "OPEN_TRADE");
      const envoy = civ.vips.find((v) => v.alive && v.factionId === fac && v.role === "ENVOY");
      const prop = {
        id: civ.nextProposalId++,
        factionId: fac,
        envoyVipId: envoy?.id ?? 0,
        kind: "OPEN_TRADE" as const,
        roiScore: roi.roiScore,
        proposedDay: civ.day,
      };
      civ.pendingProposals.push(prop);
      events.push({
        kind: "EnvoyTreatyProposed",
        day: civ.day,
        proposalId: prop.id,
        factionId: fac,
        envoyVipId: prop.envoyVipId,
        envoyName: envoy?.name ?? "Envoy",
        treatyKind: "OPEN_TRADE",
        roiScore: roi.roiScore,
      });
    }
  }

  if (civ.day > 0 && civ.day % 21 === 0) {
    let bestAllyNode = civ.fortressNodeId;
    let bestTier = 1;
    for (let id = 1; id < totalNodes; id++) {
      if (id === civ.fortressNodeId) continue;
      if (n.alive[id] === 1 && n.intact[id] === 1 && n.factionId[id] === CivFactionId.DWARF) {
        const tier = n.nodeTier[id] ?? 1;
        if (tier > bestTier) {
          bestTier = tier;
          bestAllyNode = asNodeId(id);
        }
      }
    }
    const startingCoin = bestTier >= 3 ? (bestTier - 2) * 35 : undefined;
    const avgSkillBonus = bestTier >= 3 ? bestTier - 2 : undefined;
    events.push({
      kind: "MigrantsDispatched",
      day: civ.day,
      count: civ.domesticDemand.fortressRenown >= 50 ? 2 : 1,
      originNodeId: bestAllyNode,
      reason: "RENOWN",
      ...(startingCoin !== undefined ? { startingCoin } : {}),
      ...(avgSkillBonus !== undefined ? { avgSkillBonus } : {}),
    });

    // Reliquary pilgrim caravans.
    if (
      civ.religiousStanding.reliquaryCount > 0 &&
      !civ.religiousStanding.embargoActive &&
      season !== "WINTER"
    ) {
      let origin = 0;
      for (let id = 1; id < totalNodes; id++) {
        if (id === civ.fortressNodeId) continue;
        if (
          n.alive[id] === 1 &&
          n.intact[id] === 1 &&
          (n.factionId[id] === CivFactionId.DWARF || n.factionId[id] === CivFactionId.HUMAN)
        ) {
          origin = id;
          break;
        }
      }
      if (origin > 0) {
        const oid = asNodeId(origin);
        const path = findCivGraphPath(civ, oid, civ.fortressNodeId, season, false);
        if (path !== null && path.length > 0 && path[0] !== undefined) {
          const edge = getEdgeBetween(civ, oid, path[0]);
          civ.caravans.push({
            id: civ.nextPacketId++,
            factionId: n.factionId[origin] ?? CivFactionId.DWARF,
            originNodeId: oid,
            targetNodeId: civ.fortressNodeId,
            currentNodeId: oid,
            nextNodeId: path[0],
            path,
            daysToNextEdge: edge !== undefined ? getEffectiveEdgeTravelDays(edge) : 2,
            manifest: {
              IRON: 0,
              GRAIN: 2,
              TIMBER: 0,
              CRAFTS: 2,
              LUXURY: Math.min(8, 2 + civ.religiousStanding.reliquaryCount),
              WEAPONS: 0,
            },
            coinBudget: 120 + civ.religiousStanding.reliquaryCount * 40,
            rumorIds: [...(civ.rumorsAtNode.get(oid) ?? [])],
            isVassalWagon: false,
            isPilgrim: true,
          });
        }
      }
    }

    // Hell-cult crusade dispatch.
    if (civ.religiousStanding.hellCultActive) {
      const hasCrusade = civ.armies.some(
        (a) => a.targetNodeId === civ.fortressNodeId && a.factionId === CivFactionId.HUMAN,
      );
      if (!hasCrusade) {
        for (let id = 1; id < totalNodes; id++) {
          if (
            n.alive[id] === 1 &&
            n.intact[id] === 1 &&
            n.kind[id] === CivNodeKind.HUMAN_TOWN &&
            (n.weaponStock[id] ?? 0) >= 6
          ) {
            launchArmyPacket(civ, asNodeId(id), civ.fortressNodeId, 6, season);
            break;
          }
        }
      }
    }
  }

  if (civ.day > 0 && civ.day % 28 === 0) {
    for (let id = 1; id < totalNodes; id++) {
      if (
        n.alive[id] === 1 &&
        n.kind[id] === CivNodeKind.GOBLIN_PIT &&
        n.intact[id] === 1 &&
        (n.weaponStock[id] ?? 0) >= 6
      ) {
        launchArmyPacket(civ, asNodeId(id), civ.fortressNodeId, 4, season);
        break;
      }
    }
  }

  civ.day += 1;
  events.push({
    kind: "CivDayAdvanced",
    dayIndex: civ.day,
    nodeCount: totalNodes - 1,
  });
  return events;
}

export function launchSiegeFromNode(
  civ: CivWorldState,
  originNodeId: NodeId,
  targetNodeId: NodeId,
  troopCount: number,
): ArmyPacket | null {
  return launchArmyPacket(civ, originNodeId, targetNodeId, troopCount, getSeasonForDay(civ.day));
}

export function auditCivInvariants(civ: ReadonlyCivWorldState): void {
  const n = civ.nodes;
  const nodeCount = n.nextId - 1;
  if (nodeCount < 40 || nodeCount > 80) {
    throw new Error(`Civ invariant failed: nodeCount=${nodeCount} outside 40..80`);
  }
  if (
    civ.fortressNodeId <= 0 ||
    civ.fortressNodeId >= n.nextId ||
    n.alive[civ.fortressNodeId] !== 1 ||
    n.kind[civ.fortressNodeId] !== CivNodeKind.FORTRESS
  ) {
    throw new Error(`Civ invariant failed: invalid fortressNodeId=${civ.fortressNodeId}`);
  }
  for (let id = 1; id < n.nextId; id++) {
    if (n.alive[id] !== 1) continue;
    if (
      (n.ironStock[id] ?? 0) < 0 ||
      (n.grainStock[id] ?? 0) < 0 ||
      (n.timberStock[id] ?? 0) < 0 ||
      (n.coalStock[id] ?? 0) < 0 ||
      (n.craftsStock[id] ?? 0) < 0 ||
      (n.luxuryStock[id] ?? 0) < 0 ||
      (n.weaponStock[id] ?? 0) < 0
    ) {
      throw new Error(`Civ invariant failed: negative stock at node ${id}`);
    }
    if (
      (n.subsistenceBucket[id] ?? 0) < 0 ||
      (n.industryBucket[id] ?? 0) < 0 ||
      (n.luxuryCultureBucket[id] ?? 0) < 0 ||
      (n.infrastructureBucket[id] ?? 0) < 0
    ) {
      throw new Error(`Civ invariant failed: negative growth bucket at node ${id}`);
    }
    const tier = n.nodeTier[id] ?? 0;
    if (tier < 1 || tier > 5) {
      throw new Error(`Civ invariant failed: nodeTier=${tier} out of bounds 1..5 at node ${id}`);
    }
    const pBase = id * NUM_CIV_COMMODITIES;
    for (let c = 0; c < NUM_CIV_COMMODITIES; c++) {
      const p = n.priceIndex[pBase + c] ?? 0;
      if (p < CIV_PRICE_MIN || p > CIV_PRICE_MAX) {
        throw new Error(`Civ invariant failed: priceIndex=${p} out of bounds at node ${id}`);
      }
    }
  }
  for (const e of civ.edges) {
    if (n.alive[e.fromNodeId] !== 1 || n.alive[e.toNodeId] !== 1) {
      throw new Error(`Civ invariant failed: edge ${e.id} references dead node`);
    }
    if (
      !Number.isInteger(e.availabilityMask) ||
      e.availabilityMask < 0 ||
      e.availabilityMask > CivSeasonBit.ALL
    ) {
      throw new Error(
        `Civ invariant failed: edge ${e.id} availabilityMask=${e.availabilityMask} out of bounds 0..15`,
      );
    }
    if (!Number.isFinite(e.transitCost) || e.transitCost <= 0) {
      throw new Error(
        `Civ invariant failed: edge ${e.id} transitCost=${e.transitCost} must be > 0`,
      );
    }
  }
  if (civ.transitTollRevenue < 0) {
    throw new Error(`Civ invariant failed: negative transitTollRevenue=${civ.transitTollRevenue}`);
  }
  for (const sp of civ.mineSponsorships) {
    if (
      n.alive[sp.nodeId] !== 1 ||
      sp.picksRemaining < 0 ||
      sp.drinkRemaining < 0 ||
      sp.bonusIronProduced < 0
    ) {
      throw new Error(`Civ invariant failed: invalid mine sponsorship ${sp.id}`);
    }
  }
  for (const v of civ.vips) {
    if (n.alive[v.homeNodeId] !== 1 || n.alive[v.currentNodeId] !== 1) {
      throw new Error(`Civ invariant failed: VIP ${v.id} references dead node`);
    }
  }
  for (const [nid, kn] of civ.playerKnowledgeByNode) {
    if (kn.lastReportDay > civ.day) {
      throw new Error(
        `Civ invariant failed: knowledge at node ${nid} from future day ${kn.lastReportDay} > ${civ.day}`,
      );
    }
  }
}

function hashSiteCoords(nodeId: number, x: number, y: number, kind: number): number {
  let h =
    (Math.imul(nodeId + 1, 374761393) +
      Math.imul(x + 17, 668265263) +
      Math.imul(y + 31, 1274126177) +
      Math.imul(kind + 7, 2246822519)) |
    0;
  h = Math.imul(h ^ (h >>> 13), 1274126177) | 0;
  return (h ^ (h >>> 16)) >>> 0;
}

function civFactionLabel(factionId: number): string {
  switch (factionId) {
    case CivFactionId.DWARF:
      return "DWARF";
    case CivFactionId.HUMAN:
      return "HUMAN";
    case CivFactionId.ELF:
      return "ELF";
    case CivFactionId.GOBLIN:
      return "GOBLIN";
    default:
      return "NEUTRAL";
  }
}

function deriveEmbarkBiome(kind: CivNodeKind, h: number): EmbarkBiome {
  switch (kind) {
    case CivNodeKind.FORTRESS:
    case CivNodeKind.MOUNTAINHOME:
    case CivNodeKind.RETIRED_FORTRESS:
      return "ALPINE_MOUNTAIN";
    case CivNodeKind.MOUNTAIN_PASS:
    case CivNodeKind.VASSAL_WATCHTOWER:
      return "HIGHLAND_PASS";
    case CivNodeKind.ELVEN_GROVE:
    case CivNodeKind.VASSAL_LOGGING:
      return "TEMPERATE_FOREST";
    case CivNodeKind.RIVER_PORT:
    case CivNodeKind.VASSAL_SALTWORKS:
      return "RIVER_VALLEY";
    case CivNodeKind.GOBLIN_PIT:
      return "BADLANDS";
    case CivNodeKind.RUIN:
      return "RUINED_FRONTIER";
    case CivNodeKind.HUMAN_TOWN:
    case CivNodeKind.VASSAL_GRANGE:
      return (h & 1) === 0 ? "ROLLING_HILLS" : "RIVER_VALLEY";
    default:
      return "ROLLING_HILLS";
  }
}

function deriveEmbarkElevation(biome: EmbarkBiome, h: number): number {
  const offset = (h >>> 4) % 45;
  switch (biome) {
    case "ALPINE_MOUNTAIN":
      return 160 + offset;
    case "HIGHLAND_PASS":
      return 125 + offset;
    case "BADLANDS":
      return 85 + offset;
    case "RUINED_FRONTIER":
      return 70 + offset;
    case "ROLLING_HILLS":
      return 60 + offset;
    case "TEMPERATE_FOREST":
      return 45 + offset;
    case "RIVER_VALLEY":
      return 20 + (offset % 25);
    default:
      return assertNever(biome);
  }
}

function deriveEmbarkWaterFeature(
  kind: CivNodeKind,
  biome: EmbarkBiome,
  h: number,
): EmbarkWaterFeature {
  if (kind === CivNodeKind.RIVER_PORT || biome === "RIVER_VALLEY") {
    return "RIVER";
  }
  const roll = (h >>> 12) % 4;
  if (biome === "TEMPERATE_FOREST" || biome === "ROLLING_HILLS") {
    return roll === 0 ? "RIVER" : roll <= 2 ? "BROOK" : "NONE";
  }
  if (biome === "ALPINE_MOUNTAIN" || biome === "HIGHLAND_PASS") {
    return roll <= 1 ? "BROOK" : "NONE";
  }
  return roll === 0 ? "BROOK" : "NONE";
}

function deriveAquiferPresence(biome: EmbarkBiome, h: number): boolean {
  const roll = (h >>> 16) % 5;
  if (biome === "RIVER_VALLEY") return roll < 3;
  if (biome === "TEMPERATE_FOREST" || biome === "ROLLING_HILLS") return roll < 2;
  return roll === 0;
}

export function previewEmbarkSite(civ: ReadonlyCivWorldState, nodeId: NodeId): EmbarkSitePreview {
  const n = civ.nodes;
  if (nodeId <= 0 || nodeId >= n.nextId || n.alive[nodeId] !== 1) {
    throw new RangeError(`Invalid or inactive civ nodeId for embark preview: ${nodeId}`);
  }
  const kind = (n.kind[nodeId] ?? CivNodeKind.RUIN) as CivNodeKind;
  const mapX = n.mapX[nodeId] ?? 0;
  const mapY = n.mapY[nodeId] ?? 0;
  const factionId = n.factionId[nodeId] ?? CivFactionId.NEUTRAL;
  const name = n.names[nodeId] ?? `Site #${nodeId}`;

  const h = hashSiteCoords(nodeId, mapX, mapY, kind);
  const biome = deriveEmbarkBiome(kind, h);
  const elevation = deriveEmbarkElevation(biome, h);
  const waterFeature = deriveEmbarkWaterFeature(kind, biome, h);
  const aquiferPresence = deriveAquiferPresence(biome, h);
  const suggestedSeed = h === 0 ? 1 : h;

  const neighborMap = new Map<NodeId, EmbarkSiteNeighbor>();
  for (const e of civ.edges) {
    let otherId: NodeId | null = null;
    if (e.fromNodeId === nodeId) {
      otherId = e.toNodeId;
    } else if (e.toNodeId === nodeId) {
      otherId = e.fromNodeId;
    }
    if (otherId === null || n.alive[otherId] !== 1) continue;
    const travelDays = getEffectiveEdgeTravelDays(e);
    const existing = neighborMap.get(otherId);
    if (existing !== undefined && existing.travelDays <= travelDays) continue;
    const oFaction = n.factionId[otherId] ?? CivFactionId.NEUTRAL;
    const oKind = (n.kind[otherId] ?? CivNodeKind.RUIN) as CivNodeKind;
    neighborMap.set(otherId, {
      nodeId: otherId,
      name: n.names[otherId] ?? `Site #${otherId}`,
      factionId: oFaction,
      factionName: civFactionLabel(oFaction),
      kind: oKind,
      travelDays,
    });
  }

  const neighbors = Array.from(neighborMap.values()).sort((a, b) => a.nodeId - b.nodeId);

  return {
    nodeId,
    name,
    mapX,
    mapY,
    kind,
    factionId,
    factionName: civFactionLabel(factionId),
    biome,
    elevation,
    waterFeature,
    aquiferPresence,
    neighbors,
    suggestedSeed,
  };
}

export function listEmbarkSitePreviews(civ: ReadonlyCivWorldState): readonly EmbarkSitePreview[] {
  const out: EmbarkSitePreview[] = [];
  for (let id = 1; id < civ.nodes.nextId; id++) {
    if (civ.nodes.alive[id] !== 1) continue;
    out.push(previewEmbarkSite(civ, asNodeId(id)));
  }
  return out;
}
