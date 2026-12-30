import { asNodeId, type NodeId } from "@adit/raws";
import {
  civHashBytes,
  civHashI32,
  civHashString,
  civHashU32,
  createCivHasher64,
  finalizeCivHasher64Hex,
} from "./hash";
import { cloneCivPrngFromWords } from "./prng";
import {
  type ActiveTreaty,
  type ArmyPacket,
  type AttitudeModifier,
  type BeaconWarningRecord,
  type CaravanPacket,
  CIV_SCHEMA_VERSION,
  type CivCommodityCode,
  type CivEdge,
  type CivImportOrder,
  type CivNodeKind,
  type CivTreatyKind,
  type CivVipEntry,
  type CivVipRole,
  type CivWeaponMaterial,
  type CivWorldState,
  type CommodityBundle,
  createCivNodeStore,
  type ExpeditionMission,
  type ExpeditionPacket,
  type MineSponsorshipContract,
  type NodeReportedStatus,
  NUM_CIV_COMMODITIES,
  type PendingEnvoyProposal,
  type PlayerNodeKnowledge,
  type ReadonlyCivWorldState,
  type RumorPacket,
  type VassalOutpostKind,
  type WorldHistoryCategory,
  type WorldHistoryEntry,
} from "./types";

const MAGIC_0 = 0x41; // 'A'
const MAGIC_1 = 0x44; // 'D'
const MAGIC_2 = 0x43; // 'C'
const MAGIC_3 = 0x56; // 'V'

const CivSectionTag = {
  META: 1,
  NODES: 2,
  EDGES: 3,
  VIPS: 4,
  PACKETS: 5,
  DIPLOMACY: 6,
  RUMORS_HISTORY: 7,
  META_GAME: 8,
} as const;

export function hashCivWorld(civ: ReadonlyCivWorldState): string {
  const h = createCivHasher64();
  civHashString(h, "ADIT_CIV_V3");
  civHashU32(h, civ.schemaVersion);
  civHashU32(h, civ.day);
  civHashU32(h, civ.fortressNodeId);

  // If mutable state includes PRNG/counters, hash them too.
  const full = civ as Partial<CivWorldState>;
  if (full.prng !== undefined) {
    const pb = new Uint8Array(
      full.prng.words.buffer,
      full.prng.words.byteOffset,
      full.prng.words.byteLength,
    );
    civHashBytes(h, pb);
  }
  civHashU32(h, full.nextEdgeId ?? 0);
  civHashU32(h, full.nextPacketId ?? 0);
  civHashU32(h, full.nextTreatyId ?? 0);
  civHashU32(h, full.nextModifierId ?? 0);
  civHashU32(h, full.nextProposalId ?? 0);
  civHashU32(h, full.nextRumorId ?? 0);
  civHashU32(h, full.nextHistoryId ?? 0);
  civHashU32(h, full.nextSponsorshipId ?? 0);
  civHashU32(h, full.nextImportOrderId ?? 0);
  civHashI32(h, civ.transitTollRevenue);
  civHashI32(h, civ.religiousStanding.reliquaryCount);
  civHashI32(h, civ.religiousStanding.desecrationCount);
  civHashU32(h, civ.religiousStanding.hellCultActive ? 1 : 0);
  civHashU32(h, civ.religiousStanding.embargoActive ? 1 : 0);

  // Nodes
  const n = civ.nodes;
  civHashU32(h, n.nextId);
  for (let id = 1; id < n.nextId; id++) {
    civHashU32(h, n.alive[id] ?? 0);
    civHashU32(h, n.kind[id] ?? 0);
    civHashU32(h, n.factionId[id] ?? 0);
    civHashI32(h, n.mapX[id] ?? 0);
    civHashI32(h, n.mapY[id] ?? 0);
    civHashI32(h, n.pop[id] ?? 0);
    civHashI32(h, n.garrison[id] ?? 0);
    civHashI32(h, n.ironStock[id] ?? 0);
    civHashI32(h, n.grainStock[id] ?? 0);
    civHashI32(h, n.timberStock[id] ?? 0);
    civHashI32(h, n.coalStock[id] ?? 0);
    civHashI32(h, n.craftsStock[id] ?? 0);
    civHashI32(h, n.luxuryStock[id] ?? 0);
    civHashI32(h, n.weaponStock[id] ?? 0);
    civHashU32(h, n.unrest[id] ?? 0);
    civHashU32(h, n.beaconLevel[id] ?? 0);
    civHashU32(h, n.intact[id] ?? 0);
    civHashI32(h, n.subsistenceBucket[id] ?? 0);
    civHashI32(h, n.industryBucket[id] ?? 0);
    civHashI32(h, n.luxuryCultureBucket[id] ?? 0);
    civHashI32(h, n.infrastructureBucket[id] ?? 0);
    civHashU32(h, n.nodeTier[id] ?? 1);
    civHashString(h, n.names[id] ?? "");
    const pBase = id * NUM_CIV_COMMODITIES;
    for (let c = 0; c < NUM_CIV_COMMODITIES; c++) {
      civHashI32(h, n.priceIndex[pBase + c] ?? 100);
    }
  }

  // Edges
  civHashU32(h, civ.edges.length);
  for (const e of civ.edges) {
    civHashU32(h, e.id);
    civHashU32(h, e.fromNodeId);
    civHashU32(h, e.toNodeId);
    civHashU32(h, e.travelDays);
    civHashU32(h, e.terrainHazard);
    civHashU32(h, e.roadLevel);
    civHashU32(h, e.winterImpassable ? 1 : 0);
    civHashU32(h, e.bridgeCut ? 1 : 0);
    civHashU32(h, e.availabilityMask);
    civHashU32(h, e.transitCost);
  }

  // VIPs
  civHashU32(h, civ.vips.length);
  for (const v of civ.vips) {
    civHashU32(h, v.id);
    civHashString(h, v.name);
    civHashString(h, v.role);
    civHashU32(h, v.factionId);
    civHashU32(h, v.homeNodeId);
    civHashU32(h, v.currentNodeId);
    civHashU32(h, v.alive ? 1 : 0);
    civHashU32(h, v.martialSkill);
    civHashU32(h, v.craftSkill);
    civHashU32(h, v.weaponQuality);
    civHashU32(h, v.armorQuality);
    civHashString(h, v.weaponMaterialCode);
    civHashU32(h, v.scars.length);
    for (const s of v.scars) civHashString(h, s);
    civHashU32(h, v.history.length);
    for (const hi of v.history) civHashString(h, hi);
  }

  // Packets
  const hashBundle = (b: CommodityBundle): void => {
    civHashI32(h, b.IRON);
    civHashI32(h, b.GRAIN);
    civHashI32(h, b.TIMBER);
    civHashI32(h, b.CRAFTS);
    civHashI32(h, b.LUXURY);
    civHashI32(h, b.WEAPONS);
  };
  civHashU32(h, civ.armies.length);
  for (const a of civ.armies) {
    civHashU32(h, a.id);
    civHashU32(h, a.factionId);
    civHashU32(h, a.originNodeId);
    civHashU32(h, a.targetNodeId);
    civHashU32(h, a.currentNodeId);
    civHashU32(h, a.nextNodeId);
    civHashU32(h, a.path.length);
    for (const p of a.path) civHashU32(h, p);
    civHashU32(h, a.daysToNextEdge);
    civHashU32(h, a.troopCount);
    civHashU32(h, a.generalVipId);
    civHashString(h, a.equipment.weaponTier);
    civHashU32(h, a.equipment.armorCoveragePct);
    civHashU32(h, a.equipment.avgQuality);
    civHashU32(h, a.equipment.supplyIntegrityPct);
    civHashU32(h, a.beaconWarned ? 1 : 0);
    civHashU32(h, a.retreating ? 1 : 0);
  }
  civHashU32(h, civ.caravans.length);
  for (const c of civ.caravans) {
    civHashU32(h, c.id);
    civHashU32(h, c.factionId);
    civHashU32(h, c.originNodeId);
    civHashU32(h, c.targetNodeId);
    civHashU32(h, c.currentNodeId);
    civHashU32(h, c.nextNodeId);
    civHashU32(h, c.path.length);
    for (const p of c.path) civHashU32(h, p);
    civHashU32(h, c.daysToNextEdge);
    hashBundle(c.manifest);
    civHashI32(h, c.coinBudget);
    civHashU32(h, c.rumorIds.length);
    for (const r of c.rumorIds) civHashU32(h, r);
    civHashU32(h, c.isVassalWagon ? 1 : 0);
    civHashU32(h, c.isPilgrim === true ? 1 : 0);
  }
  civHashU32(h, civ.expeditions.length);
  for (const ex of civ.expeditions) {
    civHashU32(h, ex.id);
    civHashString(h, ex.mission);
    civHashU32(h, ex.targetNodeId);
    civHashU32(h, ex.targetEdgeId);
    civHashU32(h, ex.squadSize);
    civHashU32(h, ex.blocksInvested);
    civHashU32(h, ex.daysRemaining);
    civHashU32(h, ex.outbound ? 1 : 0);
    civHashString(h, ex.outpostKind ?? "");
    hashBundle(ex.loot);
    civHashU32(h, ex.rumorIds.length);
    for (const r of ex.rumorIds) civHashU32(h, r);
  }

  // Diplomacy
  civHashU32(h, civ.treaties.length);
  for (const t of civ.treaties) {
    civHashU32(h, t.id);
    civHashU32(h, t.factionId);
    civHashString(h, t.kind);
    civHashU32(h, t.signedDay);
    civHashU32(h, t.expiresDay);
    civHashU32(h, t.quotaPerSeason);
    civHashU32(h, t.fulfilledThisSeason);
  }
  civHashU32(h, civ.attitudeModifiers.length);
  for (const m of civ.attitudeModifiers) {
    civHashU32(h, m.id);
    civHashU32(h, m.factionId);
    civHashString(h, m.code);
    civHashString(h, m.label);
    civHashI32(h, m.delta);
    civHashU32(h, m.expiresDay);
  }
  civHashU32(h, civ.pendingProposals.length);
  for (const p of civ.pendingProposals) {
    civHashU32(h, p.id);
    civHashU32(h, p.factionId);
    civHashU32(h, p.envoyVipId);
    civHashString(h, p.kind);
    civHashI32(h, p.roiScore);
    civHashU32(h, p.proposedDay);
  }

  // Rumors, knowledge, history, demand, beacon warnings
  civHashU32(h, civ.rumors.length);
  for (const r of civ.rumors) {
    civHashU32(h, r.id);
    civHashU32(h, r.createdDay);
    civHashU32(h, r.subjectNodeId);
    civHashString(h, r.headline);
    civHashI32(h, r.snapshotPop);
    civHashU32(h, r.snapshotFactionId);
    civHashU32(h, r.snapshotKind);
    civHashU32(h, r.snapshotUnrest);
    civHashString(h, r.snapshotStatus);
  }
  if (full.rumorsAtNode !== undefined) {
    const keys = [...full.rumorsAtNode.keys()].sort((a, b) => a - b);
    civHashU32(h, keys.length);
    for (const k of keys) {
      const list = full.rumorsAtNode.get(k) ?? [];
      civHashU32(h, k);
      civHashU32(h, list.length);
      for (const rid of list) civHashU32(h, rid);
    }
  }
  const knowKeys = [...civ.playerKnowledgeByNode.keys()].sort((a, b) => a - b);
  civHashU32(h, knowKeys.length);
  for (const k of knowKeys) {
    const kn = civ.playerKnowledgeByNode.get(k);
    if (kn === undefined) continue;
    civHashU32(h, kn.nodeId);
    civHashString(h, kn.knownName);
    civHashU32(h, kn.knownFactionId);
    civHashU32(h, kn.knownKind);
    civHashI32(h, kn.knownPop);
    civHashU32(h, kn.knownUnrest);
    civHashString(h, kn.knownStatus);
    civHashU32(h, kn.lastReportDay);
    civHashString(h, kn.lastHeadline);
  }
  civHashU32(h, civ.history.length);
  for (const hi of civ.history) {
    civHashU32(h, hi.id);
    civHashU32(h, hi.day);
    civHashString(h, hi.category);
    civHashU32(h, hi.nodeId);
    civHashU32(h, hi.vipId);
    civHashString(h, hi.summary);
  }
  civHashU32(h, civ.beaconWarnings.length);
  for (const bw of civ.beaconWarnings) {
    civHashU32(h, bw.day);
    civHashU32(h, bw.armyId);
    civHashU32(h, bw.factionId);
    civHashU32(h, bw.etaDays);
    civHashU32(h, bw.troopCount);
    civHashString(h, bw.equipment.weaponTier);
    civHashU32(h, bw.equipment.armorCoveragePct);
    civHashU32(h, bw.equipment.avgQuality);
    civHashU32(h, bw.equipment.supplyIntegrityPct);
  }
  civHashI32(h, civ.domesticDemand.wealthyCitizenCount);
  civHashI32(h, civ.domesticDemand.totalCitizenWealth);
  civHashI32(h, civ.domesticDemand.fortressRenown);
  civHashI32(h, civ.domesticDemand.vaultCoinCount);

  civHashU32(h, civ.mineSponsorships.length);
  for (const sp of civ.mineSponsorships) {
    civHashU32(h, sp.id);
    civHashU32(h, sp.nodeId);
    civHashI32(h, sp.picksRemaining);
    civHashI32(h, sp.drinkRemaining);
    civHashU32(h, sp.expiresDay);
    civHashI32(h, sp.bonusIronProduced);
  }
  civHashU32(h, civ.importOrders.length);
  for (const ord of civ.importOrders) {
    civHashU32(h, ord.id);
    civHashString(h, ord.commodity);
    civHashI32(h, ord.quantityRemaining);
    civHashI32(h, ord.premiumPct);
    civHashU32(h, ord.expiresDay);
  }

  return finalizeCivHasher64Hex(h);
}

interface Writer {
  chunks: Uint8Array[];
  byteLength: number;
}
function createWriter(): Writer {
  return { chunks: [], byteLength: 0 };
}
function writeBytes(w: Writer, bytes: Uint8Array): void {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  w.chunks.push(copy);
  w.byteLength += copy.byteLength;
}
function writeU8(w: Writer, v: number): void {
  writeBytes(w, new Uint8Array([v & 0xff]));
}
function writeU32(w: Writer, v: number): void {
  const buf = new Uint8Array(4);
  new DataView(buf.buffer).setUint32(0, v >>> 0, true);
  writeBytes(w, buf);
}
function writeI32(w: Writer, v: number): void {
  const buf = new Uint8Array(4);
  new DataView(buf.buffer).setInt32(0, v | 0, true);
  writeBytes(w, buf);
}
function writeString(w: Writer, s: string): void {
  const enc = new TextEncoder().encode(s);
  writeU32(w, enc.byteLength);
  writeBytes(w, enc);
}
function finishWriter(w: Writer): Uint8Array {
  const out = new Uint8Array(w.byteLength);
  let off = 0;
  for (const ch of w.chunks) {
    out.set(ch, off);
    off += ch.byteLength;
  }
  return out;
}
function writeTlv(w: Writer, tag: number, build: (inner: Writer) => void): void {
  const inner = createWriter();
  build(inner);
  const payload = finishWriter(inner);
  writeU8(w, tag);
  writeU32(w, payload.byteLength);
  writeBytes(w, payload);
}

interface Reader {
  readonly view: DataView;
  readonly bytes: Uint8Array;
  offset: number;
}
function createReader(bytes: Uint8Array): Reader {
  const aligned = new Uint8Array(bytes.byteLength);
  aligned.set(bytes);
  return {
    view: new DataView(aligned.buffer, aligned.byteOffset, aligned.byteLength),
    bytes: aligned,
    offset: 0,
  };
}
function readU8(r: Reader): number {
  const v = r.view.getUint8(r.offset);
  r.offset += 1;
  return v;
}
function readU32(r: Reader): number {
  const v = r.view.getUint32(r.offset, true);
  r.offset += 4;
  return v;
}
function readI32(r: Reader): number {
  const v = r.view.getInt32(r.offset, true);
  r.offset += 4;
  return v;
}
function readBytes(r: Reader, len: number): Uint8Array {
  const slice = r.bytes.slice(r.offset, r.offset + len);
  r.offset += len;
  return slice;
}
function readString(r: Reader): string {
  const len = readU32(r);
  return new TextDecoder().decode(readBytes(r, len));
}

export function serializeCivWorld(civ: CivWorldState): Uint8Array {
  const hashHex = hashCivWorld(civ);
  const w = createWriter();
  writeU8(w, MAGIC_0);
  writeU8(w, MAGIC_1);
  writeU8(w, MAGIC_2);
  writeU8(w, MAGIC_3);
  writeU32(w, civ.schemaVersion);
  writeBytes(w, new TextEncoder().encode(hashHex));

  writeTlv(w, CivSectionTag.META, (s) => {
    writeU32(s, civ.day);
    writeU32(s, civ.fortressNodeId);
    writeBytes(
      s,
      new Uint8Array(civ.prng.words.buffer, civ.prng.words.byteOffset, civ.prng.words.byteLength),
    );
    writeU32(s, civ.nextEdgeId);
    writeU32(s, civ.nextPacketId);
    writeU32(s, civ.nextTreatyId);
    writeU32(s, civ.nextModifierId);
    writeU32(s, civ.nextProposalId);
    writeU32(s, civ.nextRumorId);
    writeU32(s, civ.nextHistoryId);
    writeU32(s, civ.nextSponsorshipId);
    writeU32(s, civ.nextImportOrderId);
    writeI32(s, civ.transitTollRevenue);
    writeI32(s, civ.religiousStanding.reliquaryCount);
    writeI32(s, civ.religiousStanding.desecrationCount);
    writeU8(s, civ.religiousStanding.hellCultActive ? 1 : 0);
    writeU8(s, civ.religiousStanding.embargoActive ? 1 : 0);
    writeI32(s, civ.domesticDemand.wealthyCitizenCount);
    writeI32(s, civ.domesticDemand.totalCitizenWealth);
    writeI32(s, civ.domesticDemand.fortressRenown);
    writeI32(s, civ.domesticDemand.vaultCoinCount);
  });

  writeTlv(w, CivSectionTag.NODES, (s) => {
    const n = civ.nodes;
    writeU32(s, n.capacity);
    writeU32(s, n.nextId);
    for (let id = 1; id < n.nextId; id++) {
      writeU8(s, n.alive[id] ?? 0);
      writeU8(s, n.kind[id] ?? 0);
      writeU8(s, n.factionId[id] ?? 0);
      writeI32(s, n.mapX[id] ?? 0);
      writeI32(s, n.mapY[id] ?? 0);
      writeI32(s, n.pop[id] ?? 0);
      writeI32(s, n.garrison[id] ?? 0);
      writeI32(s, n.ironStock[id] ?? 0);
      writeI32(s, n.grainStock[id] ?? 0);
      writeI32(s, n.timberStock[id] ?? 0);
      writeI32(s, n.coalStock[id] ?? 0);
      writeI32(s, n.craftsStock[id] ?? 0);
      writeI32(s, n.luxuryStock[id] ?? 0);
      writeI32(s, n.weaponStock[id] ?? 0);
      writeU32(s, n.unrest[id] ?? 0);
      writeU8(s, n.beaconLevel[id] ?? 0);
      writeU8(s, n.intact[id] ?? 0);
      writeI32(s, n.subsistenceBucket[id] ?? 0);
      writeI32(s, n.industryBucket[id] ?? 0);
      writeI32(s, n.luxuryCultureBucket[id] ?? 0);
      writeI32(s, n.infrastructureBucket[id] ?? 0);
      writeU8(s, n.nodeTier[id] ?? 1);
      writeString(s, n.names[id] ?? "");
      const pBase = id * NUM_CIV_COMMODITIES;
      for (let c = 0; c < NUM_CIV_COMMODITIES; c++) {
        writeI32(s, n.priceIndex[pBase + c] ?? 100);
      }
    }
  });

  writeTlv(w, CivSectionTag.EDGES, (s) => {
    writeU32(s, civ.edges.length);
    for (const e of civ.edges) {
      writeU32(s, e.id);
      writeU32(s, e.fromNodeId);
      writeU32(s, e.toNodeId);
      writeU32(s, e.travelDays);
      writeU32(s, e.terrainHazard);
      writeU32(s, e.roadLevel);
      writeU8(s, e.winterImpassable ? 1 : 0);
      writeU8(s, e.bridgeCut ? 1 : 0);
      writeU8(s, e.availabilityMask);
      writeU32(s, e.transitCost);
    }
  });

  writeTlv(w, CivSectionTag.VIPS, (s) => {
    writeU32(s, civ.vips.length);
    for (const v of civ.vips) {
      writeU32(s, v.id);
      writeString(s, v.name);
      writeString(s, v.role);
      writeU32(s, v.factionId);
      writeU32(s, v.homeNodeId);
      writeU32(s, v.currentNodeId);
      writeU8(s, v.alive ? 1 : 0);
      writeU32(s, v.martialSkill);
      writeU32(s, v.craftSkill);
      writeU32(s, v.weaponQuality);
      writeU32(s, v.armorQuality);
      writeString(s, v.weaponMaterialCode);
      writeU32(s, v.scars.length);
      for (const sc of v.scars) writeString(s, sc);
      writeU32(s, v.history.length);
      for (const hi of v.history) writeString(s, hi);
    }
  });

  const writeBundle = (s: Writer, b: CommodityBundle): void => {
    writeI32(s, b.IRON);
    writeI32(s, b.GRAIN);
    writeI32(s, b.TIMBER);
    writeI32(s, b.CRAFTS);
    writeI32(s, b.LUXURY);
    writeI32(s, b.WEAPONS);
  };

  writeTlv(w, CivSectionTag.PACKETS, (s) => {
    writeU32(s, civ.armies.length);
    for (const a of civ.armies) {
      writeU32(s, a.id);
      writeU32(s, a.factionId);
      writeU32(s, a.originNodeId);
      writeU32(s, a.targetNodeId);
      writeU32(s, a.currentNodeId);
      writeU32(s, a.nextNodeId);
      writeU32(s, a.path.length);
      for (const p of a.path) writeU32(s, p);
      writeU32(s, a.daysToNextEdge);
      writeU32(s, a.troopCount);
      writeU32(s, a.generalVipId);
      writeString(s, a.equipment.weaponTier);
      writeU32(s, a.equipment.armorCoveragePct);
      writeU32(s, a.equipment.avgQuality);
      writeU32(s, a.equipment.supplyIntegrityPct);
      writeU8(s, a.beaconWarned ? 1 : 0);
      writeU8(s, a.retreating ? 1 : 0);
    }
    writeU32(s, civ.caravans.length);
    for (const c of civ.caravans) {
      writeU32(s, c.id);
      writeU32(s, c.factionId);
      writeU32(s, c.originNodeId);
      writeU32(s, c.targetNodeId);
      writeU32(s, c.currentNodeId);
      writeU32(s, c.nextNodeId);
      writeU32(s, c.path.length);
      for (const p of c.path) writeU32(s, p);
      writeU32(s, c.daysToNextEdge);
      writeBundle(s, c.manifest);
      writeI32(s, c.coinBudget);
      writeU32(s, c.rumorIds.length);
      for (const r of c.rumorIds) writeU32(s, r);
      writeU8(s, c.isVassalWagon ? 1 : 0);
      writeU8(s, c.isPilgrim === true ? 1 : 0);
    }
    writeU32(s, civ.expeditions.length);
    for (const ex of civ.expeditions) {
      writeU32(s, ex.id);
      writeString(s, ex.mission);
      writeU32(s, ex.targetNodeId);
      writeU32(s, ex.targetEdgeId);
      writeU32(s, ex.squadSize);
      writeU32(s, ex.blocksInvested);
      writeU32(s, ex.daysRemaining);
      writeU8(s, ex.outbound ? 1 : 0);
      writeString(s, ex.outpostKind ?? "");
      writeBundle(s, ex.loot);
      writeU32(s, ex.rumorIds.length);
      for (const r of ex.rumorIds) writeU32(s, r);
    }
  });

  writeTlv(w, CivSectionTag.DIPLOMACY, (s) => {
    writeU32(s, civ.treaties.length);
    for (const t of civ.treaties) {
      writeU32(s, t.id);
      writeU32(s, t.factionId);
      writeString(s, t.kind);
      writeU32(s, t.signedDay);
      writeU32(s, t.expiresDay);
      writeU32(s, t.quotaPerSeason);
      writeU32(s, t.fulfilledThisSeason);
    }
    writeU32(s, civ.attitudeModifiers.length);
    for (const m of civ.attitudeModifiers) {
      writeU32(s, m.id);
      writeU32(s, m.factionId);
      writeString(s, m.code);
      writeString(s, m.label);
      writeI32(s, m.delta);
      writeU32(s, m.expiresDay);
    }
    writeU32(s, civ.pendingProposals.length);
    for (const p of civ.pendingProposals) {
      writeU32(s, p.id);
      writeU32(s, p.factionId);
      writeU32(s, p.envoyVipId);
      writeString(s, p.kind);
      writeI32(s, p.roiScore);
      writeU32(s, p.proposedDay);
    }
  });

  writeTlv(w, CivSectionTag.RUMORS_HISTORY, (s) => {
    writeU32(s, civ.rumors.length);
    for (const r of civ.rumors) {
      writeU32(s, r.id);
      writeU32(s, r.createdDay);
      writeU32(s, r.subjectNodeId);
      writeString(s, r.headline);
      writeI32(s, r.snapshotPop);
      writeU32(s, r.snapshotFactionId);
      writeU32(s, r.snapshotKind);
      writeU32(s, r.snapshotUnrest);
      writeString(s, r.snapshotStatus);
    }
    const keys = [...civ.rumorsAtNode.keys()].sort((a, b) => a - b);
    writeU32(s, keys.length);
    for (const k of keys) {
      const list = civ.rumorsAtNode.get(k) ?? [];
      writeU32(s, k);
      writeU32(s, list.length);
      for (const rid of list) writeU32(s, rid);
    }
    const knowKeys = [...civ.playerKnowledgeByNode.keys()].sort((a, b) => a - b);
    writeU32(s, knowKeys.length);
    for (const k of knowKeys) {
      const kn = civ.playerKnowledgeByNode.get(k);
      if (kn === undefined) continue;
      writeU32(s, kn.nodeId);
      writeString(s, kn.knownName);
      writeU32(s, kn.knownFactionId);
      writeU32(s, kn.knownKind);
      writeI32(s, kn.knownPop);
      writeU32(s, kn.knownUnrest);
      writeString(s, kn.knownStatus);
      writeU32(s, kn.lastReportDay);
      writeString(s, kn.lastHeadline);
    }
    writeU32(s, civ.history.length);
    for (const hi of civ.history) {
      writeU32(s, hi.id);
      writeU32(s, hi.day);
      writeString(s, hi.category);
      writeU32(s, hi.nodeId);
      writeU32(s, hi.vipId);
      writeString(s, hi.summary);
    }
    writeU32(s, civ.beaconWarnings.length);
    for (const bw of civ.beaconWarnings) {
      writeU32(s, bw.day);
      writeU32(s, bw.armyId);
      writeU32(s, bw.factionId);
      writeU32(s, bw.etaDays);
      writeU32(s, bw.troopCount);
      writeString(s, bw.equipment.weaponTier);
      writeU32(s, bw.equipment.armorCoveragePct);
      writeU32(s, bw.equipment.avgQuality);
      writeU32(s, bw.equipment.supplyIntegrityPct);
    }
  });

  writeTlv(w, CivSectionTag.META_GAME, (s) => {
    writeU32(s, civ.mineSponsorships.length);
    for (const sp of civ.mineSponsorships) {
      writeU32(s, sp.id);
      writeU32(s, sp.nodeId);
      writeI32(s, sp.picksRemaining);
      writeI32(s, sp.drinkRemaining);
      writeU32(s, sp.expiresDay);
      writeI32(s, sp.bonusIronProduced);
    }
    writeU32(s, civ.importOrders.length);
    for (const ord of civ.importOrders) {
      writeU32(s, ord.id);
      writeString(s, ord.commodity);
      writeI32(s, ord.quantityRemaining);
      writeI32(s, ord.premiumPct);
      writeU32(s, ord.expiresDay);
    }
  });

  return finishWriter(w);
}

export function deserializeCivWorld(bytes: Uint8Array): CivWorldState {
  const r = createReader(bytes);
  if (
    readU8(r) !== MAGIC_0 ||
    readU8(r) !== MAGIC_1 ||
    readU8(r) !== MAGIC_2 ||
    readU8(r) !== MAGIC_3
  ) {
    throw new Error("Invalid Adit civ save magic header");
  }
  const schemaVersion = readU32(r);
  if (schemaVersion !== CIV_SCHEMA_VERSION) {
    throw new Error(
      `Unsupported Adit civ save schemaVersion ${schemaVersion} (expected ${CIV_SCHEMA_VERSION})`,
    );
  }
  const expectedHashHex = new TextDecoder().decode(readBytes(r, 16));
  const sections = new Map<number, Uint8Array>();
  while (r.offset < r.bytes.byteLength) {
    const tag = readU8(r);
    const len = readU32(r);
    sections.set(tag, readBytes(r, len));
  }

  const requireSec = (tag: number, label: string): Reader => {
    const buf = sections.get(tag);
    if (buf === undefined) throw new Error(`Civ save missing ${label} section`);
    return createReader(buf);
  };

  const mr = requireSec(CivSectionTag.META, "META");
  const day = readU32(mr);
  const fortressNodeId = asNodeId(readU32(mr));
  const prngBytes = readBytes(mr, 16);
  const prngWords = new BigUint64Array(prngBytes.buffer, prngBytes.byteOffset, 2);
  const prng = cloneCivPrngFromWords(prngWords);
  const nextEdgeId = readU32(mr);
  const nextPacketId = readU32(mr);
  const nextTreatyId = readU32(mr);
  const nextModifierId = readU32(mr);
  const nextProposalId = readU32(mr);
  const nextRumorId = readU32(mr);
  const nextHistoryId = readU32(mr);
  const nextSponsorshipId = readU32(mr);
  const nextImportOrderId = readU32(mr);
  const transitTollRevenue = readI32(mr);
  const religiousStanding = {
    reliquaryCount: readI32(mr),
    desecrationCount: readI32(mr),
    hellCultActive: readU8(mr) === 1,
    embargoActive: readU8(mr) === 1,
  };
  const domesticDemand = {
    wealthyCitizenCount: readI32(mr),
    totalCitizenWealth: readI32(mr),
    fortressRenown: readI32(mr),
    vaultCoinCount: readI32(mr),
  };

  const nr = requireSec(CivSectionTag.NODES, "NODES");
  const cap = readU32(nr);
  const nextId = readU32(nr);
  const nodes = createCivNodeStore(Math.max(cap, nextId + 1));
  nodes.nextId = nextId;
  for (let id = 1; id < nextId; id++) {
    nodes.alive[id] = readU8(nr);
    nodes.kind[id] = readU8(nr);
    nodes.factionId[id] = readU8(nr);
    nodes.mapX[id] = readI32(nr);
    nodes.mapY[id] = readI32(nr);
    nodes.pop[id] = readI32(nr);
    nodes.garrison[id] = readI32(nr);
    nodes.ironStock[id] = readI32(nr);
    nodes.grainStock[id] = readI32(nr);
    nodes.timberStock[id] = readI32(nr);
    nodes.coalStock[id] = readI32(nr);
    nodes.craftsStock[id] = readI32(nr);
    nodes.luxuryStock[id] = readI32(nr);
    nodes.weaponStock[id] = readI32(nr);
    nodes.unrest[id] = readU32(nr);
    nodes.beaconLevel[id] = readU8(nr);
    nodes.intact[id] = readU8(nr);
    nodes.subsistenceBucket[id] = readI32(nr);
    nodes.industryBucket[id] = readI32(nr);
    nodes.luxuryCultureBucket[id] = readI32(nr);
    nodes.infrastructureBucket[id] = readI32(nr);
    nodes.nodeTier[id] = readU8(nr);
    nodes.names[id] = readString(nr);
    const pBase = id * NUM_CIV_COMMODITIES;
    for (let c = 0; c < NUM_CIV_COMMODITIES; c++) {
      nodes.priceIndex[pBase + c] = readI32(nr);
    }
  }

  const er = requireSec(CivSectionTag.EDGES, "EDGES");
  const edgeLen = readU32(er);
  const edges: CivEdge[] = [];
  for (let i = 0; i < edgeLen; i++) {
    edges.push({
      id: readU32(er),
      fromNodeId: asNodeId(readU32(er)),
      toNodeId: asNodeId(readU32(er)),
      travelDays: readU32(er),
      terrainHazard: readU32(er),
      roadLevel: readU32(er),
      winterImpassable: readU8(er) === 1,
      bridgeCut: readU8(er) === 1,
      availabilityMask: readU8(er),
      transitCost: readU32(er),
    });
  }

  const vr = requireSec(CivSectionTag.VIPS, "VIPS");
  const vipLen = readU32(vr);
  const vips: CivVipEntry[] = [];
  for (let i = 0; i < vipLen; i++) {
    const id = readU32(vr);
    const name = readString(vr);
    const role = readString(vr) as CivVipRole;
    const factionId = readU32(vr);
    const homeNodeId = asNodeId(readU32(vr));
    const currentNodeId = asNodeId(readU32(vr));
    const alive = readU8(vr) === 1;
    const martialSkill = readU32(vr);
    const craftSkill = readU32(vr);
    const weaponQuality = readU32(vr);
    const armorQuality = readU32(vr);
    const weaponMaterialCode = readString(vr) as CivWeaponMaterial;
    const scarLen = readU32(vr);
    const scars: string[] = [];
    for (let j = 0; j < scarLen; j++) scars.push(readString(vr));
    const histLen = readU32(vr);
    const historyList: string[] = [];
    for (let j = 0; j < histLen; j++) historyList.push(readString(vr));
    vips.push({
      id,
      name,
      role,
      factionId,
      homeNodeId,
      currentNodeId,
      alive,
      martialSkill,
      craftSkill,
      weaponQuality,
      armorQuality,
      weaponMaterialCode,
      scars,
      history: historyList,
    });
  }

  const readBundle = (sr: Reader): CommodityBundle => ({
    IRON: readI32(sr),
    GRAIN: readI32(sr),
    TIMBER: readI32(sr),
    CRAFTS: readI32(sr),
    LUXURY: readI32(sr),
    WEAPONS: readI32(sr),
  });

  const pr = requireSec(CivSectionTag.PACKETS, "PACKETS");
  const armiesLen = readU32(pr);
  const armies: ArmyPacket[] = [];
  for (let i = 0; i < armiesLen; i++) {
    const id = readU32(pr);
    const factionId = readU32(pr);
    const originNodeId = asNodeId(readU32(pr));
    const targetNodeId = asNodeId(readU32(pr));
    const currentNodeId = asNodeId(readU32(pr));
    const nextNodeId = asNodeId(readU32(pr));
    const pLen = readU32(pr);
    const path: NodeId[] = [];
    for (let j = 0; j < pLen; j++) path.push(asNodeId(readU32(pr)));
    armies.push({
      id,
      factionId,
      originNodeId,
      targetNodeId,
      currentNodeId,
      nextNodeId,
      path,
      daysToNextEdge: readU32(pr),
      troopCount: readU32(pr),
      generalVipId: readU32(pr),
      equipment: {
        weaponTier: readString(pr) as "CRUDE" | "IRON" | "STEEL",
        armorCoveragePct: readU32(pr),
        avgQuality: readU32(pr),
        supplyIntegrityPct: readU32(pr),
      },
      beaconWarned: readU8(pr) === 1,
      retreating: readU8(pr) === 1,
    });
  }
  const caravansLen = readU32(pr);
  const caravans: CaravanPacket[] = [];
  for (let i = 0; i < caravansLen; i++) {
    const id = readU32(pr);
    const factionId = readU32(pr);
    const originNodeId = asNodeId(readU32(pr));
    const targetNodeId = asNodeId(readU32(pr));
    const currentNodeId = asNodeId(readU32(pr));
    const nextNodeId = asNodeId(readU32(pr));
    const pLen = readU32(pr);
    const path: NodeId[] = [];
    for (let j = 0; j < pLen; j++) path.push(asNodeId(readU32(pr)));
    const daysToNextEdge = readU32(pr);
    const manifest = readBundle(pr);
    const coinBudget = readI32(pr);
    const rumLen = readU32(pr);
    const rumorIds: number[] = [];
    for (let j = 0; j < rumLen; j++) rumorIds.push(readU32(pr));
    const isVassalWagon = readU8(pr) === 1;
    const isPilgrim = readU8(pr) === 1;
    caravans.push({
      id,
      factionId,
      originNodeId,
      targetNodeId,
      currentNodeId,
      nextNodeId,
      path,
      daysToNextEdge,
      manifest,
      coinBudget,
      rumorIds,
      isVassalWagon,
      ...(isPilgrim ? { isPilgrim: true } : {}),
    });
  }
  const exLen = readU32(pr);
  const expeditions: ExpeditionPacket[] = [];
  for (let i = 0; i < exLen; i++) {
    const id = readU32(pr);
    const mission = readString(pr) as ExpeditionMission;
    const targetNodeId = asNodeId(readU32(pr));
    const targetEdgeId = readU32(pr);
    const squadSize = readU32(pr);
    const blocksInvested = readU32(pr);
    const daysRemaining = readU32(pr);
    const outbound = readU8(pr) === 1;
    const okStr = readString(pr);
    const loot = readBundle(pr);
    const rumLen = readU32(pr);
    const rumorIds: number[] = [];
    for (let j = 0; j < rumLen; j++) rumorIds.push(readU32(pr));
    expeditions.push({
      id,
      mission,
      targetNodeId,
      targetEdgeId,
      squadSize,
      blocksInvested,
      daysRemaining,
      outbound,
      ...(okStr.length > 0 ? { outpostKind: okStr as VassalOutpostKind } : {}),
      loot,
      rumorIds,
    });
  }

  const dr = requireSec(CivSectionTag.DIPLOMACY, "DIPLOMACY");
  const trLen = readU32(dr);
  const treaties: ActiveTreaty[] = [];
  for (let i = 0; i < trLen; i++) {
    treaties.push({
      id: readU32(dr),
      factionId: readU32(dr),
      kind: readString(dr) as CivTreatyKind,
      signedDay: readU32(dr),
      expiresDay: readU32(dr),
      quotaPerSeason: readU32(dr),
      fulfilledThisSeason: readU32(dr),
    });
  }
  const modLen = readU32(dr);
  const attitudeModifiers: AttitudeModifier[] = [];
  for (let i = 0; i < modLen; i++) {
    attitudeModifiers.push({
      id: readU32(dr),
      factionId: readU32(dr),
      code: readString(dr),
      label: readString(dr),
      delta: readI32(dr),
      expiresDay: readU32(dr),
    });
  }
  const propLen = readU32(dr);
  const pendingProposals: PendingEnvoyProposal[] = [];
  for (let i = 0; i < propLen; i++) {
    pendingProposals.push({
      id: readU32(dr),
      factionId: readU32(dr),
      envoyVipId: readU32(dr),
      kind: readString(dr) as CivTreatyKind,
      roiScore: readI32(dr),
      proposedDay: readU32(dr),
    });
  }

  const rr = requireSec(CivSectionTag.RUMORS_HISTORY, "RUMORS_HISTORY");
  const rumLen = readU32(rr);
  const rumors: RumorPacket[] = [];
  for (let i = 0; i < rumLen; i++) {
    rumors.push({
      id: readU32(rr),
      createdDay: readU32(rr),
      subjectNodeId: asNodeId(readU32(rr)),
      headline: readString(rr),
      snapshotPop: readI32(rr),
      snapshotFactionId: readU32(rr),
      snapshotKind: readU32(rr) as CivNodeKind,
      snapshotUnrest: readU32(rr),
      snapshotStatus: readString(rr) as NodeReportedStatus,
    });
  }
  const rnLen = readU32(rr);
  const rumorsAtNode = new Map<NodeId, number[]>();
  for (let i = 0; i < rnLen; i++) {
    const k = asNodeId(readU32(rr));
    const listLen = readU32(rr);
    const list: number[] = [];
    for (let j = 0; j < listLen; j++) list.push(readU32(rr));
    rumorsAtNode.set(k, list);
  }
  const knLen = readU32(rr);
  const playerKnowledgeByNode = new Map<NodeId, PlayerNodeKnowledge>();
  for (let i = 0; i < knLen; i++) {
    const nodeId = asNodeId(readU32(rr));
    playerKnowledgeByNode.set(nodeId, {
      nodeId,
      knownName: readString(rr),
      knownFactionId: readU32(rr),
      knownKind: readU32(rr) as CivNodeKind,
      knownPop: readI32(rr),
      knownUnrest: readU32(rr),
      knownStatus: readString(rr) as NodeReportedStatus,
      lastReportDay: readU32(rr),
      lastHeadline: readString(rr),
    });
  }
  const histLen = readU32(rr);
  const history: WorldHistoryEntry[] = [];
  for (let i = 0; i < histLen; i++) {
    history.push({
      id: readU32(rr),
      day: readU32(rr),
      category: readString(rr) as WorldHistoryCategory,
      nodeId: asNodeId(readU32(rr)),
      vipId: readU32(rr),
      summary: readString(rr),
    });
  }
  const bwLen = readU32(rr);
  const beaconWarnings: BeaconWarningRecord[] = [];
  for (let i = 0; i < bwLen; i++) {
    beaconWarnings.push({
      day: readU32(rr),
      armyId: readU32(rr),
      factionId: readU32(rr),
      etaDays: readU32(rr),
      troopCount: readU32(rr),
      equipment: {
        weaponTier: readString(rr) as "CRUDE" | "IRON" | "STEEL",
        armorCoveragePct: readU32(rr),
        avgQuality: readU32(rr),
        supplyIntegrityPct: readU32(rr),
      },
    });
  }

  const mgr = requireSec(CivSectionTag.META_GAME, "META_GAME");
  const spLen = readU32(mgr);
  const mineSponsorships: MineSponsorshipContract[] = [];
  for (let i = 0; i < spLen; i++) {
    mineSponsorships.push({
      id: readU32(mgr),
      nodeId: asNodeId(readU32(mgr)),
      picksRemaining: readI32(mgr),
      drinkRemaining: readI32(mgr),
      expiresDay: readU32(mgr),
      bonusIronProduced: readI32(mgr),
    });
  }
  const ordLen = readU32(mgr);
  const importOrders: CivImportOrder[] = [];
  for (let i = 0; i < ordLen; i++) {
    importOrders.push({
      id: readU32(mgr),
      commodity: readString(mgr) as CivCommodityCode,
      quantityRemaining: readI32(mgr),
      premiumPct: readI32(mgr),
      expiresDay: readU32(mgr),
    });
  }

  const civ: CivWorldState = {
    schemaVersion,
    day,
    prng,
    fortressNodeId,
    nodes,
    edges,
    vips,
    armies,
    caravans,
    expeditions,
    treaties,
    attitudeModifiers,
    pendingProposals,
    rumors,
    rumorsAtNode,
    playerKnowledgeByNode,
    history,
    beaconWarnings,
    domesticDemand,
    mineSponsorships,
    importOrders,
    religiousStanding,
    transitTollRevenue,
    nextEdgeId,
    nextPacketId,
    nextTreatyId,
    nextModifierId,
    nextProposalId,
    nextRumorId,
    nextHistoryId,
    nextSponsorshipId,
    nextImportOrderId,
  };

  const actualHashHex = hashCivWorld(civ);
  if (actualHashHex !== expectedHashHex) {
    throw new Error(
      `Civ save hash mismatch after deserialization (expected ${expectedHashHex}, got ${actualHashHex})`,
    );
  }
  return civ;
}
