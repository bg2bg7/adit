import {
  asBuildingId,
  asItemId,
  asItemTypeId,
  asTileIndex,
  asUnitId,
  getItemTypeDef,
  type ItemId,
  NO_SQUAD,
  NO_UNIT,
  type NodeId,
  type SquadId,
  type UnitId,
} from "@adit/raws";
import { UnitNobleRole } from "./economy";
import { indexToX, indexToY, indexToZ } from "./grid";
import { recordThought, ThoughtKind } from "./moods";
import { nextInt } from "./prng";
import type { SimEvent, WorldState } from "./sim";
import { getI32, getU8, getU16, getU32 } from "./soa/access";
import { BuildingStatus } from "./stores/buildings";
import { hasAnyItemReservation } from "./tables/reservation";

export type CovertRole = "NONE" | "SPY" | "THIEF" | "SABOTEUR";

export interface CriminalRecord {
  readonly unitId: UnitId;
  reason: string;
  fineTotal: number;
  finePaid: number;
  garnishBps: number;
  penalHaulsRemaining: number;
  issuedTick: number;
}

export interface InfiltratorEntry {
  readonly unitId: UnitId;
  readonly vipId: number;
  readonly role: Exclude<CovertRole, "NONE">;
  readonly originNodeId: NodeId;
  exposed: boolean;
  readonly arrivedTick: number;
  nextActionTick: number;
}

export interface JusticeState {
  readonly recordsByUnit: Map<UnitId, CriminalRecord>;
  readonly infiltrators: Map<UnitId, InfiltratorEntry>;
  totalFinesCollected: number;
  totalInfiltratorsExposed: number;
}

export function createJusticeState(): JusticeState {
  return {
    recordsByUnit: new Map<UnitId, CriminalRecord>(),
    infiltrators: new Map<UnitId, InfiltratorEntry>(),
    totalFinesCollected: 0,
    totalInfiltratorsExposed: 0,
  };
}

export function applyIssueFine(
  world: WorldState,
  unitId: UnitId,
  amount: number,
  reason: string | undefined,
  penalHauls: number | undefined,
  events: SimEvent[],
): boolean {
  const uc = world.units.columns;
  if (unitId <= NO_UNIT || unitId >= world.units.nextId) return false;
  if (getU8(uc.alive, unitId) === 0) return false;
  if (!Number.isFinite(amount)) return false;
  if (penalHauls !== undefined && !Number.isFinite(penalHauls)) return false;
  const fineAmt = Math.max(0, Math.floor(amount));
  if (fineAmt <= 0) return false;

  const wallet = getI32(uc.wallet, unitId);
  const paidImmediately = Math.max(0, Math.min(wallet, fineAmt));
  if (paidImmediately > 0) {
    uc.wallet[unitId] = wallet - paidImmediately;
    world.economy.fortressTreasury += paidImmediately;
    world.justice.totalFinesCollected += paidImmediately;
  }

  const unpaid = fineAmt - paidImmediately;
  const explicitHauls = penalHauls !== undefined ? Math.max(0, Math.floor(penalHauls)) : 0;
  const autoHauls = unpaid > 0 ? Math.max(1, Math.min(20, Math.ceil(unpaid / 10))) : 0;
  const assignedHauls = Math.max(explicitHauls, autoHauls);
  const fineReason = reason !== undefined && reason.length > 0 ? reason : "Infraction";

  const existing = world.justice.recordsByUnit.get(unitId);
  if (existing !== undefined) {
    existing.fineTotal += fineAmt;
    existing.finePaid += paidImmediately;
    existing.penalHaulsRemaining += assignedHauls;
    existing.reason = fineReason;
    existing.issuedTick = world.tick;
  } else {
    world.justice.recordsByUnit.set(unitId, {
      unitId,
      reason: fineReason,
      fineTotal: fineAmt,
      finePaid: paidImmediately,
      garnishBps: 5000,
      penalHaulsRemaining: assignedHauls,
      issuedTick: world.tick,
    });
  }

  recordThought(world, unitId, ThoughtKind.FINED, -6, 1200);
  events.push({
    kind: "FineIssued",
    tick: world.tick,
    unitId,
    amount: fineAmt,
    paidImmediately,
    garnishedRemaining: unpaid,
    penalHaulsAssigned: assignedHauls,
    reason: fineReason,
  });
  return true;
}

export function garnishWageForFines(world: WorldState, unitId: UnitId, grossWage: number): number {
  if (grossWage <= 0) return 0;
  const rec = world.justice.recordsByUnit.get(unitId);
  if (rec === undefined) return 0;
  const remaining = rec.fineTotal - rec.finePaid;
  if (remaining <= 0) return 0;
  const rawGarnish = Math.max(1, Math.ceil((grossWage * rec.garnishBps) / 10000));
  const garnished = Math.min(remaining, Math.min(grossWage, rawGarnish));
  if (garnished <= 0) return 0;
  rec.finePaid += garnished;
  world.justice.totalFinesCollected += garnished;
  return garnished;
}

export function decrementPenalHaul(world: WorldState, unitId: UnitId): void {
  const rec = world.justice.recordsByUnit.get(unitId);
  if (rec !== undefined && rec.penalHaulsRemaining > 0) {
    rec.penalHaulsRemaining -= 1;
  }
}

export function registerInfiltrator(
  world: WorldState,
  unitId: UnitId,
  vipId: number,
  role: Exclude<CovertRole, "NONE">,
  originNodeId: NodeId,
): void {
  world.justice.infiltrators.set(unitId, {
    unitId,
    vipId,
    role,
    originNodeId,
    exposed: false,
    arrivedTick: world.tick,
    nextActionTick: world.tick + 180,
  });
}

export function stepJustice(world: WorldState, events: SimEvent[]): void {
  if (world.tick <= 0 || world.tick % 40 !== 0) return;
  if (world.justice.infiltrators.size === 0) return;

  const uc = world.units.columns;
  const infiltratorIds = [...world.justice.infiltrators.keys()].sort((a, b) => a - b);

  // Collect active sentries (squad members, Mayor, Expedition Leader).
  const sentries: UnitId[] = [];
  for (let rawId = 1; rawId < world.units.nextId; rawId++) {
    const uId = asUnitId(rawId);
    if (getU8(uc.alive, uId) === 0 || getU8(uc.faction, uId) !== 0) continue;
    const role = getU8(uc.nobleRole, uId) as UnitNobleRole;
    const squadId = getU16(uc.squadId, uId) as SquadId;
    if (
      squadId !== NO_SQUAD ||
      role === UnitNobleRole.MAYOR ||
      role === UnitNobleRole.EXPEDITION_LEADER
    ) {
      sentries.push(uId);
    }
  }

  for (const infId of infiltratorIds) {
    const entry = world.justice.infiltrators.get(infId);
    if (entry === undefined) continue;
    if (infId >= world.units.nextId || getU8(uc.alive, infId) === 0) {
      world.justice.infiltrators.delete(infId);
      continue;
    }
    if (entry.exposed) continue;

    const infTile = asTileIndex(getU32(uc.tileIndex, infId));
    const infX = indexToX(world.grid, infTile);
    const infY = indexToY(world.grid, infTile);
    const infZ = indexToZ(world.grid, infTile);

    // 1. Check nearby sentries for counter-espionage detection.
    let detectedBy: UnitId = NO_UNIT;
    for (const sentryId of sentries) {
      if (sentryId === infId) continue;
      const sTile = asTileIndex(getU32(uc.tileIndex, sentryId));
      if (indexToZ(world.grid, sTile) !== infZ) continue;
      const dist =
        Math.abs(indexToX(world.grid, sTile) - infX) + Math.abs(indexToY(world.grid, sTile) - infY);
      if (dist <= 6) {
        const combatSkill = getU8(uc.skillCombat, sentryId);
        const detectChance = Math.min(80, 25 + combatSkill * 3);
        if (nextInt(world.prng, 100) < detectChance) {
          detectedBy = sentryId;
          break;
        }
      }
    }

    if (detectedBy !== NO_UNIT) {
      entry.exposed = true;
      world.justice.totalInfiltratorsExposed += 1;
      if (entry.role === "SABOTEUR" || entry.role === "THIEF") {
        // Turn hostile so fortress defenders can neutralize them.
        uc.faction[infId] = 1;
      } else {
        // Fine and mark exposed spy.
        applyIssueFine(world, infId, 40, "Espionage", 4, events);
      }
      events.push({
        kind: "InfiltratorExposed",
        tick: world.tick,
        unitId: infId,
        detectorUnitId: detectedBy,
        role: entry.role,
        originNodeId: entry.originNodeId,
      });
      continue;
    }

    // 2. If undetected and ready for covert action, execute role behavior.
    if (world.tick < entry.nextActionTick) continue;
    entry.nextActionTick = world.tick + 600;

    if (entry.role === "SPY") {
      events.push({
        kind: "EspionageOccurred",
        tick: world.tick,
        unitId: infId,
        originNodeId: entry.originNodeId,
        intelKind: "DEFENSES",
      });
    } else if (entry.role === "THIEF") {
      let stolenItem: ItemId = 0 as ItemId;
      for (let rawItem = 1; rawItem < world.items.nextId; rawItem++) {
        const itId = asItemId(rawItem);
        if (getU8(world.items.columns.alive, itId) === 0) continue;
        if (hasAnyItemReservation(world.reservations, itId)) continue;
        const typeId = asItemTypeId(getU16(world.items.columns.itemTypeId, itId));
        const code = getItemTypeDef(world.raws, typeId).code;
        if (code === "ARTIFACT" || code === "CUT_GEM") {
          stolenItem = itId;
          break;
        }
      }
      if (stolenItem !== 0) {
        events.push({
          kind: "EspionageOccurred",
          tick: world.tick,
          unitId: infId,
          originNodeId: entry.originNodeId,
          intelKind: "ARTIFACT_THEFT_ATTEMPT",
        });
      }
    } else if (entry.role === "SABOTEUR") {
      const bc = world.buildings.columns;
      let targetBuilding = 0;
      for (let rawB = 1; rawB < world.buildings.nextId; rawB++) {
        const bId = asBuildingId(rawB);
        if (getU8(bc.alive, bId) === 0 || getU8(bc.status, bId) !== BuildingStatus.COMPLETE) {
          continue;
        }
        targetBuilding = bId;
        break;
      }
      if (targetBuilding > 0) {
        events.push({
          kind: "SabotageOccurred",
          tick: world.tick,
          unitId: infId,
          buildingId: asBuildingId(targetBuilding),
          originNodeId: entry.originNodeId,
        });
      }
    }
  }
}
