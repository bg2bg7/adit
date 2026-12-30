import { asNodeId, type NodeId } from "@adit/raws";
import { civNextInt, createCivPrng } from "./prng";
import {
  CIV_MAP_HEIGHT,
  CIV_MAP_WIDTH,
  CIV_PRICE_PAR,
  CIV_SCHEMA_VERSION,
  CivCommodityIndex,
  type CivEdge,
  CivFactionId,
  CivNodeKind,
  CivSeasonBit,
  type CivVipEntry,
  type CivVipRole,
  type CivWeaponMaterial,
  type CivWorldState,
  createCivNodeStore,
  NUM_CIV_COMMODITIES,
  type PlayerNodeKnowledge,
  type WorldHistoryEntry,
} from "./types";

const DWARF_NAMES = [
  "Anvilguard",
  "Deepdelve",
  "Copperhold",
  "Stonehelm",
  "Ironpeak",
  "Granitehall",
  "Hammerdeep",
  "Flintspire",
];
const HUMAN_NAMES = [
  "Oakenford",
  "Alderbrook",
  "Redbridge",
  "Millwatch",
  "Westmere",
  "Sunvale",
  "Highcross",
  "Briarport",
  "Thornwick",
  "Clearwater",
  "Saltmarsh",
  "Kingsfield",
];
const ELF_NAMES = [
  "Sylvanreach",
  "Mossglade",
  "Larkwhisper",
  "Fernhollow",
  "Dewcanopy",
  "Brambleveil",
  "Starleaf",
  "Greenbow",
];
const GOBLIN_NAMES = [
  "Gnarlpit",
  "Ashcrack",
  "Sootmaw",
  "Rustfang",
  "Skullditch",
  "Slagmire",
  "Dreadhole",
  "Blightspit",
];
const PASS_NAMES = [
  "Frostgap",
  "Windspire Pass",
  "Greyfang Col",
  "Shattered Gate",
  "Cloudnotch",
  "Stormridge",
  "Ironstep",
];
const RUIN_NAMES = [
  "Old Vault",
  "Sunken Keep",
  "Broken Cairn",
  "Ashen Spire",
  "Hollow Crypt",
  "Mossy Watch",
  "Fallen Arch",
  "Silent Mine",
];

const VIP_FIRST = [
  "Thrain",
  "Brog",
  "Kael",
  "Elda",
  "Vorn",
  "Mera",
  "Dorn",
  "Sable",
  "Grim",
  "Tala",
  "Korin",
  "Nera",
  "Zog",
  "Lira",
  "Ulg",
  "Hald",
];
const VIP_LAST = [
  "Ironfist",
  "Oakenbough",
  "Blackblade",
  "Redhelm",
  "Flintbrow",
  "Mossmantle",
  "Ashborn",
  "Stoneward",
  "Goldvein",
  "Grimjaw",
  "Brighteye",
  "Deepstep",
];
const SCAR_POOL = [
  "cheek slash",
  "burned left forearm",
  "notched ear",
  "shattered collarbone",
  "arrow scar across shoulder",
  "missing fingertip",
];

function pickName(pool: readonly string[], idx: number, suffixIndex: number): string {
  const base = pool[idx % pool.length] ?? "Site";
  return suffixIndex === 0 ? base : `${base} ${suffixIndex + 1}`;
}

export function generateCivWorld(options: {
  readonly seed: number | bigint;
  readonly nodeCount?: number;
  readonly fortressName?: string;
}): CivWorldState {
  const prng = createCivPrng(options.seed);
  const count = Math.max(40, Math.min(80, Math.floor(options.nodeCount ?? 56)));
  const nodes = createCivNodeStore(count + 8);

  const usedCoords = new Set<string>();
  const reserveCoord = (prefX: number, prefY: number): { x: number; y: number } => {
    for (let attempt = 0; attempt < 120; attempt++) {
      const spread = attempt < 30 ? 3 : 7;
      const x = Math.max(
        2,
        Math.min(CIV_MAP_WIDTH - 3, prefX + civNextInt(prng, spread * 2 + 1) - spread),
      );
      const y = Math.max(
        1,
        Math.min(CIV_MAP_HEIGHT - 2, prefY + civNextInt(prng, spread * 2 + 1) - spread),
      );
      const key = `${x},${y}`;
      if (!usedCoords.has(key)) {
        usedCoords.add(key);
        return { x, y };
      }
    }
    for (let y = 1; y < CIV_MAP_HEIGHT - 1; y++) {
      for (let x = 2; x < CIV_MAP_WIDTH - 2; x++) {
        const key = `${x},${y}`;
        if (!usedCoords.has(key)) {
          usedCoords.add(key);
          return { x, y };
        }
      }
    }
    return { x: 2, y: 1 };
  };

  const addNode = (
    kind: CivNodeKind,
    factionId: number,
    name: string,
    x: number,
    y: number,
  ): NodeId => {
    const id = asNodeId(nodes.nextId++);
    nodes.alive[id] = 1;
    nodes.kind[id] = kind;
    nodes.factionId[id] = factionId;
    nodes.mapX[id] = x;
    nodes.mapY[id] = y;
    nodes.intact[id] = 1;
    nodes.beaconLevel[id] = kind === CivNodeKind.FORTRESS ? 1 : 0;
    nodes.names[id] = name;

    const pBase = id * NUM_CIV_COMMODITIES;
    for (let c = 0; c < NUM_CIV_COMMODITIES; c++) {
      nodes.priceIndex[pBase + c] = CIV_PRICE_PAR;
    }

    switch (kind) {
      case CivNodeKind.FORTRESS:
        nodes.pop[id] = 45;
        nodes.garrison[id] = 12;
        nodes.ironStock[id] = 80;
        nodes.grainStock[id] = 120;
        nodes.timberStock[id] = 100;
        nodes.coalStock[id] = 60;
        nodes.craftsStock[id] = 50;
        nodes.luxuryStock[id] = 20;
        nodes.weaponStock[id] = 20;
        nodes.unrest[id] = 20;
        break;
      case CivNodeKind.MOUNTAINHOME:
      case CivNodeKind.RETIRED_FORTRESS:
        nodes.pop[id] = 420 + civNextInt(prng, 280);
        nodes.garrison[id] = 65 + civNextInt(prng, 35);
        nodes.ironStock[id] = 140 + civNextInt(prng, 80);
        nodes.grainStock[id] = 160 + civNextInt(prng, 60);
        nodes.timberStock[id] = 80 + civNextInt(prng, 40);
        nodes.coalStock[id] = 100 + civNextInt(prng, 50);
        nodes.craftsStock[id] = 90 + civNextInt(prng, 50);
        nodes.luxuryStock[id] = 50 + civNextInt(prng, 40);
        nodes.weaponStock[id] = 75 + civNextInt(prng, 40);
        nodes.unrest[id] = 30 + civNextInt(prng, 60);
        break;
      case CivNodeKind.HUMAN_TOWN:
      case CivNodeKind.RIVER_PORT:
        // Lowland breadbasket archetype: abundant grain & subsistence, scarce iron/weapons.
        nodes.pop[id] = 260 + civNextInt(prng, 240);
        nodes.garrison[id] = 35 + civNextInt(prng, 30);
        nodes.ironStock[id] = 18 + civNextInt(prng, 20);
        nodes.grainStock[id] = 260 + civNextInt(prng, 110);
        nodes.timberStock[id] = 90 + civNextInt(prng, 60);
        nodes.coalStock[id] = 25 + civNextInt(prng, 20);
        nodes.craftsStock[id] = 70 + civNextInt(prng, 40);
        nodes.luxuryStock[id] = 60 + civNextInt(prng, 40);
        nodes.weaponStock[id] = 15 + civNextInt(prng, 15);
        nodes.unrest[id] = 40 + civNextInt(prng, 80);
        break;
      case CivNodeKind.ELVEN_GROVE:
        nodes.pop[id] = 180 + civNextInt(prng, 160);
        nodes.garrison[id] = 30 + civNextInt(prng, 25);
        nodes.ironStock[id] = 10 + civNextInt(prng, 15);
        nodes.grainStock[id] = 140 + civNextInt(prng, 60);
        nodes.timberStock[id] = 240 + civNextInt(prng, 120);
        nodes.coalStock[id] = 10 + civNextInt(prng, 10);
        nodes.craftsStock[id] = 60 + civNextInt(prng, 40);
        nodes.luxuryStock[id] = 110 + civNextInt(prng, 60);
        nodes.weaponStock[id] = 20 + civNextInt(prng, 15);
        nodes.unrest[id] = 20 + civNextInt(prng, 50);
        break;
      case CivNodeKind.GOBLIN_PIT:
        nodes.pop[id] = 240 + civNextInt(prng, 200);
        nodes.garrison[id] = 55 + civNextInt(prng, 40);
        nodes.ironStock[id] = 85 + civNextInt(prng, 45);
        nodes.grainStock[id] = 95 + civNextInt(prng, 40);
        nodes.timberStock[id] = 65 + civNextInt(prng, 35);
        nodes.coalStock[id] = 75 + civNextInt(prng, 35);
        nodes.craftsStock[id] = 20 + civNextInt(prng, 15);
        nodes.luxuryStock[id] = 15 + civNextInt(prng, 15);
        nodes.weaponStock[id] = 55 + civNextInt(prng, 30);
        nodes.unrest[id] = 180 + civNextInt(prng, 160);
        break;
      case CivNodeKind.MOUNTAIN_PASS:
        nodes.pop[id] = 15 + civNextInt(prng, 25);
        nodes.garrison[id] = 8 + civNextInt(prng, 10);
        nodes.ironStock[id] = 25 + civNextInt(prng, 25);
        nodes.grainStock[id] = 20 + civNextInt(prng, 15);
        nodes.timberStock[id] = 15 + civNextInt(prng, 15);
        nodes.coalStock[id] = 20 + civNextInt(prng, 15);
        nodes.craftsStock[id] = 5;
        nodes.luxuryStock[id] = 5;
        nodes.weaponStock[id] = 10;
        nodes.unrest[id] = 50;
        break;
      case CivNodeKind.RUIN:
        nodes.pop[id] = 0;
        nodes.garrison[id] = 0;
        nodes.ironStock[id] = 35 + civNextInt(prng, 30);
        nodes.grainStock[id] = 0;
        nodes.timberStock[id] = 20 + civNextInt(prng, 20);
        nodes.coalStock[id] = 15;
        nodes.craftsStock[id] = 15;
        nodes.luxuryStock[id] = 25;
        nodes.weaponStock[id] = 5;
        nodes.unrest[id] = 0;
        break;
      case CivNodeKind.VASSAL_LOGGING:
      case CivNodeKind.VASSAL_GRANGE:
      case CivNodeKind.VASSAL_SALTWORKS:
      case CivNodeKind.VASSAL_WATCHTOWER:
        nodes.pop[id] = 24;
        nodes.garrison[id] = kind === CivNodeKind.VASSAL_WATCHTOWER ? 14 : 6;
        nodes.ironStock[id] = 20;
        nodes.grainStock[id] = 40;
        nodes.timberStock[id] = 40;
        nodes.coalStock[id] = 15;
        nodes.craftsStock[id] = 10;
        nodes.luxuryStock[id] = 10;
        nodes.weaponStock[id] = 8;
        nodes.beaconLevel[id] = kind === CivNodeKind.VASSAL_WATCHTOWER ? 1 : 0;
        break;
    }

    // Derive initial 4-bucket civilization growth scores deterministically from stocks & population.
    nodes.subsistenceBucket[id] = Math.max(0, nodes.grainStock[id] ?? 0);
    nodes.industryBucket[id] = Math.max(
      0,
      Math.floor(
        ((nodes.ironStock[id] ?? 0) + (nodes.coalStock[id] ?? 0) + (nodes.timberStock[id] ?? 0)) *
          0.6,
      ),
    );
    nodes.luxuryCultureBucket[id] = Math.max(
      0,
      (nodes.craftsStock[id] ?? 0) + (nodes.luxuryStock[id] ?? 0),
    );
    nodes.infrastructureBucket[id] = Math.max(
      0,
      Math.floor((nodes.pop[id] ?? 0) * 0.25) +
        (nodes.garrison[id] ?? 0) * 2 +
        (nodes.beaconLevel[id] ?? 0) * 40,
    );
    const totalBuckets =
      (nodes.subsistenceBucket[id] ?? 0) +
      (nodes.industryBucket[id] ?? 0) +
      (nodes.luxuryCultureBucket[id] ?? 0) +
      (nodes.infrastructureBucket[id] ?? 0);
    nodes.nodeTier[id] =
      totalBuckets >= 3200
        ? 5
        : totalBuckets >= 1800
          ? 4
          : totalBuckets >= 950
            ? 3
            : totalBuckets >= 450
              ? 2
              : 1;
    return id;
  };

  // Place player fortress near center (22, 12).
  usedCoords.add("22,12");
  const fortressNodeId = addNode(
    CivNodeKind.FORTRESS,
    CivFactionId.DWARF,
    options.fortressName ?? "Aditkeep",
    22,
    12,
  );

  // Plan balanced node distribution totaling `count`.
  const remaining = count - 1;
  const plan: { kind: CivNodeKind; faction: number; pool: readonly string[]; zone: number }[] = [];
  const pushMany = (
    n: number,
    kind: CivNodeKind,
    faction: number,
    pool: readonly string[],
    zone: number,
  ): void => {
    for (let i = 0; i < n; i++) plan.push({ kind, faction, pool, zone });
  };
  pushMany(6, CivNodeKind.MOUNTAINHOME, CivFactionId.DWARF, DWARF_NAMES, 0);
  pushMany(10, CivNodeKind.HUMAN_TOWN, CivFactionId.HUMAN, HUMAN_NAMES, 1);
  pushMany(5, CivNodeKind.RIVER_PORT, CivFactionId.HUMAN, HUMAN_NAMES, 1);
  pushMany(8, CivNodeKind.ELVEN_GROVE, CivFactionId.ELF, ELF_NAMES, 2);
  pushMany(8, CivNodeKind.GOBLIN_PIT, CivFactionId.GOBLIN, GOBLIN_NAMES, 3);
  pushMany(7, CivNodeKind.MOUNTAIN_PASS, CivFactionId.NEUTRAL, PASS_NAMES, 4);
  const ruinsLeft = Math.max(4, remaining - plan.length);
  pushMany(ruinsLeft, CivNodeKind.RUIN, CivFactionId.NEUTRAL, RUIN_NAMES, 4);

  const kindCounter = new Map<CivNodeKind, number>();
  for (let i = 0; i < Math.min(remaining, plan.length); i++) {
    const spec = plan[i];
    if (spec === undefined) continue;
    const seen = kindCounter.get(spec.kind) ?? 0;
    kindCounter.set(spec.kind, seen + 1);
    let prefX = 22;
    let prefY = 12;
    if (spec.zone === 0) {
      // Dwarven mountainhomes west/northwest.
      prefX = 10 + civNextInt(prng, 14);
      prefY = 4 + civNextInt(prng, 10);
    } else if (spec.zone === 1) {
      // Human towns / ports central-south & east.
      prefX = 12 + civNextInt(prng, 24);
      prefY = 13 + civNextInt(prng, 9);
    } else if (spec.zone === 2) {
      // Elven groves northeast.
      prefX = 26 + civNextInt(prng, 14);
      prefY = 3 + civNextInt(prng, 9);
    } else if (spec.zone === 3) {
      // Goblin pits far northwest/far east fringes.
      prefX = i % 2 === 0 ? 4 + civNextInt(prng, 8) : 32 + civNextInt(prng, 8);
      prefY = 3 + civNextInt(prng, 16);
    } else {
      // Passes and ruins scattered across entire map.
      prefX = 4 + civNextInt(prng, CIV_MAP_WIDTH - 8);
      prefY = 2 + civNextInt(prng, CIV_MAP_HEIGHT - 4);
    }
    const pos = reserveCoord(prefX, prefY);
    const name = pickName(spec.pool, seen, Math.floor(seen / spec.pool.length));
    const nid = addNode(spec.kind, spec.faction, name, pos.x, pos.y);
    // Tension-seeded regional archetypes for Mountainhomes (fast, < 1ms, PRNG-neutral).
    if (spec.kind === CivNodeKind.MOUNTAINHOME) {
      if (seen < 2) {
        // Depleted Mountainhome: high pop/tier/culture, depleted iron/coal, high iron price.
        nodes.pop[nid] = Math.max(560, nodes.pop[nid] ?? 560);
        nodes.ironStock[nid] = 16;
        nodes.coalStock[nid] = 14;
        nodes.craftsStock[nid] = Math.max(150, nodes.craftsStock[nid] ?? 150);
        nodes.luxuryStock[nid] = Math.max(95, nodes.luxuryStock[nid] ?? 95);
        nodes.subsistenceBucket[nid] = 260;
        nodes.industryBucket[nid] = 140;
        nodes.luxuryCultureBucket[nid] = 420;
        nodes.infrastructureBucket[nid] = 320;
        nodes.nodeTier[nid] = 3;
        nodes.priceIndex[nid * NUM_CIV_COMMODITIES + CivCommodityIndex.IRON] = 210;
      } else if (seen < 4) {
        // Starving Frontier Mine: rich iron potential, low grain/subsistence, high unrest, Tier 1.
        nodes.pop[nid] = 160;
        nodes.ironStock[nid] = Math.max(110, nodes.ironStock[nid] ?? 110);
        nodes.grainStock[nid] = 12;
        nodes.unrest[nid] = 260;
        nodes.subsistenceBucket[nid] = 55;
        nodes.industryBucket[nid] = 95;
        nodes.luxuryCultureBucket[nid] = 30;
        nodes.infrastructureBucket[nid] = 50;
        nodes.nodeTier[nid] = 1;
        nodes.priceIndex[nid * NUM_CIV_COMMODITIES + CivCommodityIndex.GRAIN] = 220;
      }
    }
  }

  // Planar k-nearest neighbor graph + spanning tree connectivity guarantee.
  const edges: CivEdge[] = [];
  let nextEdgeId = 1;
  const edgeKeys = new Set<string>();
  const totalNodes = nodes.nextId - 1;

  const distSq = (a: number, b: number): number => {
    const dx = (nodes.mapX[a] ?? 0) - (nodes.mapX[b] ?? 0);
    const dy = (nodes.mapY[a] ?? 0) - (nodes.mapY[b] ?? 0);
    return dx * dx + dy * dy;
  };

  const addEdge = (a: number, b: number): void => {
    if (a === b) return;
    const lo = Math.min(a, b);
    const hi = Math.max(a, b);
    const key = `${lo}:${hi}`;
    if (edgeKeys.has(key)) return;
    edgeKeys.add(key);
    const d = Math.sqrt(distSq(lo, hi));
    const travelDays = Math.max(1, Math.min(5, Math.round(d / 4.2)));
    const aKind = nodes.kind[lo] ?? 0;
    const bKind = nodes.kind[hi] ?? 0;
    const isPass = aKind === CivNodeKind.MOUNTAIN_PASS || bKind === CivNodeKind.MOUNTAIN_PASS;
    const isRaiderPass =
      isPass && (aKind === CivNodeKind.GOBLIN_PIT || bKind === CivNodeKind.GOBLIN_PIT);
    const isPort = aKind === CivNodeKind.RIVER_PORT && bKind === CivNodeKind.RIVER_PORT;
    const availabilityMask = isPass
      ? CivSeasonBit.SPRING | CivSeasonBit.SUMMER | CivSeasonBit.AUTUMN
      : CivSeasonBit.ALL;
    const transitCost = Math.max(
      1,
      isRaiderPass ? travelDays + 2 : isPass ? travelDays + 1 : travelDays,
    );
    edges.push({
      id: nextEdgeId++,
      fromNodeId: asNodeId(lo),
      toNodeId: asNodeId(hi),
      travelDays,
      terrainHazard: isRaiderPass
        ? 70 + civNextInt(prng, 16)
        : isPass
          ? 55 + civNextInt(prng, 20)
          : 12 + civNextInt(prng, 25),
      roadLevel: isPort ? 3 : civNextInt(prng, 3) === 0 ? 1 : 0,
      winterImpassable: isPass,
      bridgeCut: false,
      availabilityMask,
      transitCost,
    });
  };

  // k=3 nearest neighbors.
  for (let a = 1; a <= totalNodes; a++) {
    const cand: { id: number; d: number }[] = [];
    for (let b = 1; b <= totalNodes; b++) {
      if (a !== b) cand.push({ id: b, d: distSq(a, b) });
    }
    cand.sort((u, v) => u.d - v.d || u.id - v.id);
    for (let k = 0; k < Math.min(3, cand.length); k++) {
      const target = cand[k];
      if (target !== undefined) addEdge(a, target.id);
    }
  }

  // Ensure single connected component via BFS + stitching closest pair.
  const findComp = (start: number): Set<number> => {
    const seen = new Set<number>([start]);
    const queue = [start];
    while (queue.length > 0) {
      const cur = queue.shift();
      if (cur === undefined) break;
      for (const e of edges) {
        if (e.fromNodeId === cur && !seen.has(e.toNodeId)) {
          seen.add(e.toNodeId);
          queue.push(e.toNodeId);
        } else if (e.toNodeId === cur && !seen.has(e.fromNodeId)) {
          seen.add(e.fromNodeId);
          queue.push(e.fromNodeId);
        }
      }
    }
    return seen;
  };
  let comp = findComp(1);
  while (comp.size < totalNodes) {
    let bestA = 1;
    let bestB = 2;
    let bestD = Number.POSITIVE_INFINITY;
    for (let b = 1; b <= totalNodes; b++) {
      if (comp.has(b)) continue;
      for (const a of comp) {
        const d = distSq(a, b);
        if (d < bestD) {
          bestD = d;
          bestA = a;
          bestB = b;
        }
      }
    }
    addEdge(bestA, bestB);
    comp = findComp(1);
  }

  // Populate promoted VIP table (~160-220 named figures).
  const vips: CivVipEntry[] = [];
  let nextVipId = 1;
  const rolesPerSettled: readonly CivVipRole[] = [
    "RULER",
    "GENERAL",
    "MASTER_SMITH",
    "HIGH_PRIEST",
    "ENVOY",
    "TRAVELER",
  ];
  for (let id = 1; id <= totalNodes; id++) {
    const kind = nodes.kind[id] ?? 0;
    const factionId = nodes.factionId[id] ?? CivFactionId.NEUTRAL;
    if (kind === CivNodeKind.RUIN || kind === CivNodeKind.MOUNTAIN_PASS) continue;
    const roleCount = kind === CivNodeKind.FORTRESS ? 2 : kind === CivNodeKind.MOUNTAINHOME ? 6 : 5;
    for (let r = 0; r < roleCount; r++) {
      const role = rolesPerSettled[r] ?? "HERO";
      const first = VIP_FIRST[civNextInt(prng, VIP_FIRST.length)] ?? "Thrain";
      const last = VIP_LAST[civNextInt(prng, VIP_LAST.length)] ?? "Ironfist";
      const weaponMat: CivWeaponMaterial =
        factionId === CivFactionId.DWARF
          ? "STEEL"
          : factionId === CivFactionId.GOBLIN
            ? "IRON"
            : civNextInt(prng, 3) === 0
              ? "STEEL"
              : "IRON";
      const scars: string[] = [];
      if (role === "GENERAL" && civNextInt(prng, 2) === 0) {
        const sc = SCAR_POOL[civNextInt(prng, SCAR_POOL.length)];
        if (sc !== undefined) scars.push(sc);
      }
      vips.push({
        id: nextVipId++,
        name: `${first} ${last}`,
        role,
        factionId,
        homeNodeId: asNodeId(id),
        currentNodeId: asNodeId(id),
        alive: true,
        martialSkill: role === "GENERAL" ? 8 + civNextInt(prng, 10) : 2 + civNextInt(prng, 6),
        craftSkill: role === "MASTER_SMITH" ? 12 + civNextInt(prng, 8) : 2 + civNextInt(prng, 6),
        weaponQuality: role === "GENERAL" || role === "HERO" ? 3 + civNextInt(prng, 3) : 1,
        armorQuality: role === "GENERAL" ? 2 + civNextInt(prng, 3) : 1,
        weaponMaterialCode: weaponMat,
        scars,
        history: [`Born at ${nodes.names[id] ?? "Unknown"}`],
      });
    }
  }

  // Initialize player knowledge at day 0.
  const playerKnowledgeByNode = new Map<NodeId, PlayerNodeKnowledge>();
  const rumorsAtNode = new Map<NodeId, number[]>();
  const history: WorldHistoryEntry[] = [];
  let nextHistoryId = 1;

  for (let id = 1; id <= totalNodes; id++) {
    const nid = asNodeId(id);
    rumorsAtNode.set(nid, []);
    playerKnowledgeByNode.set(nid, {
      nodeId: nid,
      knownName: nodes.names[id] ?? `Node ${id}`,
      knownFactionId: nodes.factionId[id] ?? CivFactionId.NEUTRAL,
      knownKind: (nodes.kind[id] ?? CivNodeKind.RUIN) as CivNodeKind,
      knownPop: nodes.pop[id] ?? 0,
      knownUnrest: nodes.unrest[id] ?? 0,
      knownStatus: "PEACEFUL",
      lastReportDay: 0,
      lastHeadline: `${nodes.names[id] ?? "Hold"} stands peaceful.`,
    });
  }

  history.push({
    id: nextHistoryId++,
    day: 0,
    category: "FOUNDING",
    nodeId: fortressNodeId,
    vipId: 0,
    summary: `${options.fortressName ?? "Aditkeep"} established on the central frontier.`,
  });

  // Initial diplomatic attitude modifiers.
  const attitudeModifiers = [
    {
      id: 1,
      factionId: CivFactionId.DWARF,
      code: "KINSHIP",
      label: "Dwarven Kinship",
      delta: 12,
      expiresDay: 99999,
    },
    {
      id: 2,
      factionId: CivFactionId.HUMAN,
      code: "TRADE_HISTORY",
      label: "Frontier Trade Tradition",
      delta: 5,
      expiresDay: 99999,
    },
    {
      id: 3,
      factionId: CivFactionId.ELF,
      code: "FOREST_CAUTION",
      label: "Wary of Woodcutters",
      delta: -2,
      expiresDay: 99999,
    },
    {
      id: 4,
      factionId: CivFactionId.GOBLIN,
      code: "BLOOD_FEUD",
      label: "Ancient Mountain Feud",
      delta: -15,
      expiresDay: 99999,
    },
  ];

  // Start with OpenTrade with the Mountainhome faction.
  const treaties = [
    {
      id: 1,
      factionId: CivFactionId.DWARF,
      kind: "OPEN_TRADE" as const,
      signedDay: 0,
      expiresDay: 840,
      quotaPerSeason: 0,
      fulfilledThisSeason: 0,
    },
  ];

  return {
    schemaVersion: CIV_SCHEMA_VERSION,
    day: 0,
    prng,
    fortressNodeId,
    nodes,
    edges,
    vips,
    armies: [],
    caravans: [],
    expeditions: [],
    treaties,
    attitudeModifiers,
    pendingProposals: [],
    rumors: [],
    rumorsAtNode,
    playerKnowledgeByNode,
    history,
    beaconWarnings: [],
    domesticDemand: {
      wealthyCitizenCount: 0,
      totalCitizenWealth: 0,
      fortressRenown: 0,
      vaultCoinCount: 0,
    },
    mineSponsorships: [],
    importOrders: [],
    religiousStanding: {
      reliquaryCount: 0,
      desecrationCount: 0,
      hellCultActive: false,
      embargoActive: false,
    },
    transitTollRevenue: 0,
    nextEdgeId,
    nextPacketId: 1,
    nextTreatyId: 2,
    nextModifierId: 5,
    nextProposalId: 1,
    nextRumorId: 1,
    nextHistoryId,
    nextSponsorshipId: 1,
    nextImportOrderId: 1,
  };
}
