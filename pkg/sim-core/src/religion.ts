import {
  asBuildingId,
  asJobId,
  asSquadId,
  asUnitId,
  asWorkshopTypeId,
  asZoneId,
  getWorkshopTypeDef,
  type JobId,
  NO_JOB,
  NO_SQUAD,
  NO_UNIT,
  type SquadId,
  type TileIndex,
  type UnitId,
} from "@adit/raws";
import { UnitNobleRole } from "./economy";
import { clearUnitThoughtsByKinds, recordThought, ThoughtKind } from "./moods";
import { nextInt, type PrngState } from "./prng";
import { getTileRegion } from "./regions";
import type { SimEvent, WorldState } from "./sim";
import { getI32, getU8, getU16, getU32 } from "./soa/access";
import { BuildingStatus, getBuildingAtTile } from "./stores/buildings";
import { ZoneRole } from "./stores/zones";

export type AspectKind = "FORGE" | "HEARTH" | "STONE" | "VIGIL";

export interface PantheonAspect {
  readonly kind: AspectKind;
  readonly name: string;
  readonly myth: string;
  readonly sacredMaterialCode: string;
  devotionScore: number;
  violationsCount: number;
  lastEvaluatedTick: number;
}

export interface UnburiedDeadEntry {
  readonly unitId: UnitId;
  readonly tileIndex: TileIndex;
  readonly diedAtTick: number;
  buried: boolean;
  penalized: boolean;
  funeralJobId: JobId;
}

export interface ReligionState {
  readonly pantheonName: string;
  readonly aspects: PantheonAspect[];
  templeTreasury: number;
  readonly unburiedDead: Map<UnitId, UnburiedDeadEntry>;
  readonly squadBlessUntilTick: Map<SquadId, number>;
  altarCount: number;
  reliquaryCount: number;
  desecrationCount: number;
  hellCultActive: boolean;
  totalTithesCollected: number;
  totalFuneralsOfficiated: number;
  lastPilgrimPulseTick: number;
}

export const UNBURIED_GRIEF_DELAY_TICKS = 150;

const PANTHEON_NAMES = [
  "The Four Pillars of Deepstone",
  "The Anvil Concord",
  "The Oathbound Quartet",
  "The Hearth-and-Hammer Canon",
] as const;

const ASPECT_TITLES: Record<AspectKind, readonly string[]> = {
  FORGE: ["The Forge", "The Eternal Anvil", "The Bright Hammer"],
  HEARTH: ["The Hearth", "The Warm Kettle", "The Shared Table"],
  STONE: ["The Stone", "The Deep Cairn", "The Silent Vault"],
  VIGIL: ["The Vigil", "The Iron Watch", "The Gatekeeper"],
};

const ASPECT_MYTHS: Record<AspectKind, readonly string[]> = {
  FORGE: [
    "Honors masterworks tempered in honest fire.",
    "Blesses smiths who exalt craft above greed.",
  ],
  HEARTH: [
    "Demands hospitality and a communal floor for all kin.",
    "Sustains halls where bread and ale are shared freely.",
  ],
  STONE: [
    "Requires timely burial so the fallen return to bedrock.",
    "Binds the living to lay every kin to rest with dignity.",
  ],
  VIGIL: [
    "Rewards those who stand watch against the dark.",
    "Fortifies shields raised in defense of the hold.",
  ],
};

const ASPECT_MATERIALS: Record<AspectKind, readonly string[]> = {
  FORGE: ["IRON", "STEEL", "GOLD"],
  HEARTH: ["OAK", "LIMESTONE", "COPPER"],
  STONE: ["GRANITE", "OBSIDIAN", "LIMESTONE"],
  VIGIL: ["STEEL", "IRON", "OBSIDIAN"],
};

export function createReligionState(prng: PrngState): ReligionState {
  const pantheonName =
    PANTHEON_NAMES[nextInt(prng, PANTHEON_NAMES.length)] ?? "The Four Pillars of Deepstone";
  const kinds: readonly AspectKind[] = ["FORGE", "HEARTH", "STONE", "VIGIL"];
  const aspects: PantheonAspect[] = [];

  for (const kind of kinds) {
    const titles = ASPECT_TITLES[kind];
    const myths = ASPECT_MYTHS[kind];
    const mats = ASPECT_MATERIALS[kind];
    aspects.push({
      kind,
      name: titles[nextInt(prng, titles.length)] ?? kind,
      myth: myths[nextInt(prng, myths.length)] ?? "",
      sacredMaterialCode: mats[nextInt(prng, mats.length)] ?? "GRANITE",
      devotionScore: 50,
      violationsCount: 0,
      lastEvaluatedTick: 0,
    });
  }

  return {
    pantheonName,
    aspects,
    templeTreasury: 0,
    unburiedDead: new Map<UnitId, UnburiedDeadEntry>(),
    squadBlessUntilTick: new Map<SquadId, number>(),
    altarCount: 0,
    reliquaryCount: 0,
    desecrationCount: 0,
    hellCultActive: false,
    totalTithesCollected: 0,
    totalFuneralsOfficiated: 0,
    lastPilgrimPulseTick: 0,
  };
}

export function getPantheonAspect(
  religion: ReligionState,
  kind: AspectKind,
): PantheonAspect | undefined {
  for (const a of religion.aspects) {
    if (a.kind === kind) return a;
  }
  return undefined;
}

export function registerUnburiedCitizen(
  world: WorldState,
  unitId: UnitId,
  tileIndex: TileIndex,
): void {
  if (world.religion.unburiedDead.has(unitId)) return;
  world.religion.unburiedDead.set(unitId, {
    unitId,
    tileIndex,
    diedAtTick: world.tick,
    buried: false,
    penalized: false,
    funeralJobId: NO_JOB,
  });
}

export function recountTempleFurniture(world: WorldState): {
  readonly altars: number;
  readonly reliquaries: number;
} {
  let altars = 0;
  let reliquaries = 0;
  const counted = new Set<number>();
  const zc = world.zones.columns;
  const bc = world.buildings.columns;

  for (let rawZ = 1; rawZ < world.zones.nextId; rawZ++) {
    const zId = asZoneId(rawZ);
    if (getU8(zc.alive, zId) === 0 || getU8(zc.role, zId) !== ZoneRole.TEMPLE) continue;
    const tiles = world.zones.tilesByZone.get(zId);
    if (tiles === undefined) continue;
    for (const tileIdx of tiles) {
      const bId = getBuildingAtTile(world.buildings, tileIdx);
      if (bId === 0 || counted.has(bId)) continue;
      counted.add(bId);
      if (getU8(bc.alive, bId) === 0 || getU8(bc.status, bId) !== BuildingStatus.COMPLETE) {
        continue;
      }
      const wsId = asWorkshopTypeId(getU16(bc.workshopTypeId, bId));
      const code = getWorkshopTypeDef(world.raws, wsId).code;
      if (code === "ALTAR") altars++;
      else if (code === "RELIQUARY") reliquaries++;
    }
  }

  world.religion.altarCount = altars;
  world.religion.reliquaryCount = reliquaries;
  return { altars, reliquaries };
}

export function recordForgeHonor(world: WorldState, unitId: UnitId): void {
  const aspect = getPantheonAspect(world.religion, "FORGE");
  if (aspect === undefined) return;
  aspect.devotionScore = Math.min(100, aspect.devotionScore + 5);
  aspect.lastEvaluatedTick = world.tick;
  if (world.religion.altarCount > 0) {
    recordThought(world, unitId, ThoughtKind.HONORED_FORGE, 8, 1600);
  }
}

export function recordHearthHospitality(world: WorldState): void {
  const aspect = getPantheonAspect(world.religion, "HEARTH");
  if (aspect === undefined) return;
  aspect.devotionScore = Math.min(100, aspect.devotionScore + 3);
  aspect.lastEvaluatedTick = world.tick;
}

export function recordVigilDefense(world: WorldState): void {
  const aspect = getPantheonAspect(world.religion, "VIGIL");
  if (aspect === undefined) return;
  aspect.devotionScore = Math.min(100, aspect.devotionScore + 4);
  aspect.lastEvaluatedTick = world.tick;
}

export function collectCitizenTithe(world: WorldState, unitId: UnitId, events: SimEvent[]): number {
  const uc = world.units.columns;
  if (unitId <= NO_UNIT || unitId >= world.units.nextId) return 0;
  if (getU8(uc.alive, unitId) === 0 || getU8(uc.faction, unitId) !== 0) return 0;
  let hasClergyOrAltar = world.religion.altarCount > 0 || world.religion.reliquaryCount > 0;
  if (!hasClergyOrAltar) {
    for (let rawId = 1; rawId < world.units.nextId; rawId++) {
      if (getU8(uc.alive, rawId) === 1 && getU8(uc.nobleRole, rawId) === UnitNobleRole.PRIEST) {
        hasClergyOrAltar = true;
        break;
      }
    }
  }
  if (!hasClergyOrAltar) return 0;
  const wallet = getI32(uc.wallet, unitId);
  if (wallet < 5) return 0;
  const tithe = Math.max(1, Math.min(10, Math.floor(wallet * 0.1)));
  uc.wallet[unitId] = wallet - tithe;
  world.religion.templeTreasury += tithe;
  world.religion.totalTithesCollected += tithe;
  events.push({
    kind: "TitheCollected",
    tick: world.tick,
    unitId,
    amount: tithe,
    templeTreasury: world.religion.templeTreasury,
  });
  return tithe;
}

export function findTempleAnchorTile(world: WorldState, unitRegion: number): TileIndex | undefined {
  const zc = world.zones.columns;
  for (let rawZ = 1; rawZ < world.zones.nextId; rawZ++) {
    const zId = asZoneId(rawZ);
    if (getU8(zc.alive, zId) === 0 || getU8(zc.role, zId) !== ZoneRole.TEMPLE) continue;
    const tiles = world.zones.tilesByZone.get(zId);
    if (tiles === undefined || tiles.size === 0) continue;
    for (const tileIdx of tiles) {
      if (getTileRegion(world.regions, tileIdx) === unitRegion) {
        return tileIdx;
      }
    }
  }
  return undefined;
}

export function completeOfficiateFuneral(
  world: WorldState,
  priestId: UnitId,
  deadUnitId: UnitId,
  events: SimEvent[],
): void {
  const entry = world.religion.unburiedDead.get(deadUnitId);
  if (entry === undefined || entry.buried) return;
  entry.buried = true;
  entry.funeralJobId = NO_JOB;
  world.religion.totalFuneralsOfficiated += 1;

  const stone = getPantheonAspect(world.religion, "STONE");
  if (stone !== undefined) {
    stone.devotionScore = Math.min(100, stone.devotionScore + 6);
    stone.lastEvaluatedTick = world.tick;
  }

  const uc = world.units.columns;
  const griefKinds: readonly ThoughtKind[] = [
    ThoughtKind.GRIEF_FAMILY,
    ThoughtKind.GRIEF_FRIEND,
    ThoughtKind.GRIEF_PARTNER,
    ThoughtKind.UNBURIED_DEAD_TENET,
  ];
  let citizensRelieved = 0;
  for (let rawId = 1; rawId < world.units.nextId; rawId++) {
    const uId = asUnitId(rawId);
    if (getU8(uc.alive, uId) === 0 || getU8(uc.faction, uId) !== 0) continue;
    const cleared = clearUnitThoughtsByKinds(world, uId, griefKinds);
    const curStress = getU16(uc.stress, uId);
    if (cleared > 0 || curStress > 0) {
      uc.stress[uId] = Math.max(0, curStress - 60);
      recordThought(world, uId, ThoughtKind.FUNERAL_PEACE, 8, 1200);
      citizensRelieved++;
    }
  }

  events.push({
    kind: "FuneralOfficiated",
    tick: world.tick,
    priestUnitId: priestId,
    deceasedUnitId: deadUnitId,
    citizensRelieved,
  });
}

export function completeCounselCitizen(
  world: WorldState,
  priestId: UnitId,
  targetUnitId: UnitId,
  events: SimEvent[],
): void {
  const uc = world.units.columns;
  if (targetUnitId <= NO_UNIT || targetUnitId >= world.units.nextId) return;
  if (getU8(uc.alive, targetUnitId) === 0) return;
  const curStress = getU16(uc.stress, targetUnitId);
  const nextStress = Math.max(0, curStress - 150);
  uc.stress[targetUnitId] = nextStress;
  recordThought(world, targetUnitId, ThoughtKind.PRIEST_COUNSELED, 12, 1600);
  events.push({
    kind: "CitizenCounseled",
    tick: world.tick,
    priestUnitId: priestId,
    targetUnitId,
    stressAfter: nextStress,
  });
}

export function completeBlessSquad(
  world: WorldState,
  priestId: UnitId,
  squadId: SquadId,
  events: SimEvent[],
): void {
  if (squadId === NO_SQUAD) return;
  const untilTick = world.tick + 2400;
  world.religion.squadBlessUntilTick.set(squadId, untilTick);

  const uc = world.units.columns;
  let blessedCount = 0;
  for (let rawId = 1; rawId < world.units.nextId; rawId++) {
    const uId = asUnitId(rawId);
    if (getU8(uc.alive, uId) === 0 || getU8(uc.faction, uId) !== 0) continue;
    if ((getU16(uc.squadId, uId) as SquadId) === squadId) {
      recordThought(world, uId, ThoughtKind.SQUAD_BLESSED, 10, 2400);
      blessedCount++;
    }
  }

  const vigil = getPantheonAspect(world.religion, "VIGIL");
  if (vigil !== undefined) {
    vigil.devotionScore = Math.min(100, vigil.devotionScore + 4);
    vigil.lastEvaluatedTick = world.tick;
  }

  events.push({
    kind: "SquadBlessed",
    tick: world.tick,
    priestUnitId: priestId,
    squadId,
    blessedCount,
    untilTick,
  });
}

export function stepReligion(world: WorldState, events: SimEvent[]): void {
  if (world.tick <= 0 || world.tick % 50 !== 0) return;

  const { reliquaries } = recountTempleFurniture(world);
  const uc = world.units.columns;

  // 1. Check Stone tenet: unburied dead trigger stress & mood penalties.
  const stone = getPantheonAspect(world.religion, "STONE");
  const unburiedIds = [...world.religion.unburiedDead.keys()].sort((a, b) => a - b);
  let overdueCount = 0;
  for (const deadId of unburiedIds) {
    const entry = world.religion.unburiedDead.get(deadId);
    if (entry === undefined || entry.buried) continue;
    if (world.tick - entry.diedAtTick >= UNBURIED_GRIEF_DELAY_TICKS) {
      overdueCount++;
      if (!entry.penalized) {
        entry.penalized = true;
        if (stone !== undefined) {
          stone.devotionScore = Math.max(0, stone.devotionScore - 8);
          stone.violationsCount += 1;
          stone.lastEvaluatedTick = world.tick;
        }
        for (let rawId = 1; rawId < world.units.nextId; rawId++) {
          const uId = asUnitId(rawId);
          if (getU8(uc.alive, uId) === 0 || getU8(uc.faction, uId) !== 0) continue;
          const curStress = getU16(uc.stress, uId);
          uc.stress[uId] = Math.min(1000, curStress + 45);
          recordThought(world, uId, ThoughtKind.UNBURIED_DEAD_TENET, -15, 2400);
        }
        events.push({
          kind: "TenetViolated",
          tick: world.tick,
          aspect: "STONE",
          reason: "Unburied kin left without Stone rites",
          affectedUnitId: deadId,
        });
      }
    }
  }

  // Ongoing mild stress pressure while unburied dead remain overdue.
  if (overdueCount > 0 && world.tick % 100 === 0) {
    for (let rawId = 1; rawId < world.units.nextId; rawId++) {
      const uId = asUnitId(rawId);
      if (getU8(uc.alive, uId) === 0 || getU8(uc.faction, uId) !== 0) continue;
      uc.stress[uId] = Math.min(1000, getU16(uc.stress, uId) + 10);
      recordThought(world, uId, ThoughtKind.UNBURIED_DEAD_TENET, -15, 2400);
    }
  }

  // 2. Reliquary renown pulse -> pilgrim attraction signal to civ-core.
  if (reliquaries > 0 && world.tick - world.religion.lastPilgrimPulseTick >= 1200) {
    world.religion.lastPilgrimPulseTick = world.tick;
    events.push({
      kind: "ReliquaryRenown",
      tick: world.tick,
      reliquaryCount: reliquaries,
      artifactCount: world.moods.artifacts.length,
    });
  }

  // 3. Hell-cult / desecration crisis check.
  if (world.religion.hellCultActive && world.tick % 1200 === 0) {
    events.push({
      kind: "ReligiousCrisis",
      tick: world.tick,
      crisisKind: "HELL_CULT",
      severity: 2,
    });
  } else if (world.religion.desecrationCount > 0 && world.tick % 1200 === 0) {
    events.push({
      kind: "ReligiousCrisis",
      tick: world.tick,
      crisisKind: "DESECRATION",
      severity: Math.min(3, world.religion.desecrationCount),
    });
  }

  // 4. Clean up expired squad blessings.
  for (const [sqId, until] of [...world.religion.squadBlessUntilTick.entries()]) {
    if (world.tick >= until) {
      world.religion.squadBlessUntilTick.delete(sqId);
    }
  }
}

export function findUnburiedDeadForFuneral(world: WorldState): UnburiedDeadEntry | undefined {
  const ids = [...world.religion.unburiedDead.keys()].sort((a, b) => a - b);
  for (const id of ids) {
    const entry = world.religion.unburiedDead.get(id);
    if (entry === undefined || entry.buried) continue;
    if (entry.funeralJobId !== NO_JOB) {
      const jc = world.jobs.columns;
      if (entry.funeralJobId < world.jobs.nextId && getU8(jc.status, entry.funeralJobId) === 1) {
        continue;
      }
      entry.funeralJobId = NO_JOB;
    }
    return entry;
  }
  return undefined;
}

export function findStressedCitizenForCounsel(
  world: WorldState,
  priestId: UnitId,
  priestRegion: number,
): UnitId {
  const uc = world.units.columns;
  let worstId: UnitId = NO_UNIT;
  let worstStress = 350;
  for (let rawId = 1; rawId < world.units.nextId; rawId++) {
    const uId = asUnitId(rawId);
    if (uId === priestId) continue;
    if (getU8(uc.alive, uId) === 0 || getU8(uc.faction, uId) !== 0) continue;
    const tileIdx = getU32(uc.tileIndex, uId) as TileIndex;
    if (getTileRegion(world.regions, tileIdx) !== priestRegion) continue;
    const stress = getU16(uc.stress, uId);
    if (stress > worstStress) {
      worstStress = stress;
      worstId = uId;
    }
  }
  return worstId;
}

export function findUnblessedActiveSquad(world: WorldState): SquadId {
  const uc = world.units.columns;
  const seen = new Set<SquadId>();
  for (let rawId = 1; rawId < world.units.nextId; rawId++) {
    const uId = asUnitId(rawId);
    if (getU8(uc.alive, uId) === 0 || getU8(uc.faction, uId) !== 0) continue;
    const sqId = asSquadId(getU16(uc.squadId, uId));
    if (sqId === NO_SQUAD || seen.has(sqId)) continue;
    seen.add(sqId);
    const until = world.religion.squadBlessUntilTick.get(sqId) ?? 0;
    if (until <= world.tick) {
      return sqId;
    }
  }
  return NO_SQUAD;
}

export function isUnitPriest(world: WorldState, unitId: UnitId): boolean {
  return (getU8(world.units.columns.nobleRole, unitId) as UnitNobleRole) === UnitNobleRole.PRIEST;
}

export function markFuneralJobAssigned(world: WorldState, deadUnitId: UnitId, jobId: JobId): void {
  const entry = world.religion.unburiedDead.get(deadUnitId);
  if (entry !== undefined) {
    entry.funeralJobId = asJobId(jobId);
  }
}

export function getTempleSummary(world: WorldState): {
  readonly templeZones: number;
  readonly altars: number;
  readonly reliquaries: number;
} {
  let templeZones = 0;
  const zc = world.zones.columns;
  for (let rawZ = 1; rawZ < world.zones.nextId; rawZ++) {
    const zId = asZoneId(rawZ);
    if (getU8(zc.alive, zId) === 1 && getU8(zc.role, zId) === ZoneRole.TEMPLE) {
      templeZones++;
    }
  }
  const { altars, reliquaries } = recountTempleFurniture(world);
  return { templeZones, altars, reliquaries };
}

export function handleAltarDestroyed(
  world: WorldState,
  buildingId: number,
  events: SimEvent[],
): void {
  const bc = world.buildings.columns;
  const bId = asBuildingId(buildingId);
  if (bId <= 0 || bId >= world.buildings.nextId) return;
  const wsId = asWorkshopTypeId(getU16(bc.workshopTypeId, bId));
  const code = getWorkshopTypeDef(world.raws, wsId).code;
  if (code === "ALTAR" || code === "RELIQUARY") {
    world.religion.desecrationCount += 1;
    events.push({
      kind: "ReligiousCrisis",
      tick: world.tick,
      crisisKind: "DESECRATION",
      severity: Math.min(3, world.religion.desecrationCount),
    });
  }
}
