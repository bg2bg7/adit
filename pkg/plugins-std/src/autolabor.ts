import type { AditPlugin, Command, ReadonlyWorldView } from "@adit/protocol";
import {
  ALL_LABOR_TAGS,
  LABOR_BIT_BY_TAG,
  LABOR_BIT_COMBAT,
  LABOR_BIT_HAULING,
  LABOR_INDEX_BY_TAG,
} from "@adit/raws";

export interface AutolaborConfig {
  readonly tickInterval?: number;
  readonly minHaulers?: number;
}

/**
 * Deterministic autolabor plugin that balances citizen labor masks based on
 * active job queue demand while strictly respecting specialist locks
 * (unit.onlyAssignedLabors === true).
 */
export function createAutolaborPlugin(config?: AutolaborConfig): AditPlugin {
  const tickInterval = config?.tickInterval ?? 25;
  const minHaulers = config?.minHaulers ?? 1;

  return {
    name: "autolabor",
    tickInterval,
    onTick(view: ReadonlyWorldView): readonly Command[] {
      const summary = view.getJobQueueSummary();
      const citizens = view
        .listUnits()
        .filter((u) => u.faction === 0 && !u.onlyAssignedLabors)
        .sort((a, b) => a.id - b.id);

      if (citizens.length === 0) return [];

      // Collect desired masks starting with base hauling/combat stripped.
      const nextMaskByUnit = new Map<number, number>();
      for (const c of citizens) {
        nextMaskByUnit.set(c.id, c.laborMask & LABOR_BIT_COMBAT);
      }

      // Assign active labors to top-skilled eligible citizens proportional to queue demand.
      for (const tag of ALL_LABOR_TAGS) {
        if (tag === "COMBAT") continue;
        const bit = LABOR_BIT_BY_TAG[tag];
        const skillIdx = LABOR_INDEX_BY_TAG[tag];
        const demand = summary.queuedByLaborBit[String(bit)] ?? 0;
        if (demand <= 0 && !(tag === "HAULING" && minHaulers > 0)) continue;

        const targetWorkers = Math.min(
          citizens.length,
          tag === "HAULING"
            ? Math.max(minHaulers, Math.ceil(demand / 3))
            : Math.max(1, Math.ceil(demand / 2)),
        );

        const ranked = [...citizens].sort((a, b) => {
          const sa = a.skills[skillIdx] ?? 0;
          const sb = b.skills[skillIdx] ?? 0;
          return sb - sa || a.id - b.id;
        });

        for (let i = 0; i < targetWorkers; i++) {
          const unit = ranked[i];
          if (unit === undefined) break;
          const cur = nextMaskByUnit.get(unit.id) ?? 0;
          nextMaskByUnit.set(unit.id, cur | bit);
        }
      }

      // Ensure at least one hauler if requested and no hauling demand was registered yet.
      if (minHaulers > 0 && citizens.length > 0) {
        let haulers = 0;
        for (const c of citizens) {
          if (((nextMaskByUnit.get(c.id) ?? 0) & LABOR_BIT_HAULING) !== 0) haulers++;
        }
        for (let i = 0; i < citizens.length && haulers < minHaulers; i++) {
          const c = citizens[i];
          if (c === undefined) break;
          const cur = nextMaskByUnit.get(c.id) ?? 0;
          if ((cur & LABOR_BIT_HAULING) === 0) {
            nextMaskByUnit.set(c.id, cur | LABOR_BIT_HAULING);
            haulers++;
          }
        }
      }

      const updates: { unitId: (typeof citizens)[number]["id"]; laborMask: number }[] = [];
      for (const c of citizens) {
        const nextMask = nextMaskByUnit.get(c.id) ?? c.laborMask;
        if (nextMask !== c.laborMask) {
          updates.push({ unitId: c.id, laborMask: nextMask });
        }
      }

      if (updates.length === 0) return [];
      return [{ kind: "SetUnitLabor", updates }];
    },
  };
}
