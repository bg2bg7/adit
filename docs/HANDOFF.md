# Adit — Session Handoff (`HANDOFF.md`)

> **Cap this file at ~80 lines.** Cold-start token rule: read **ONLY** `AGENTS.md`, `docs/00_CONTRACT.md`, `docs/HANDOFF.md`, and `docs/PHASE_6_TACTICAL_AI.md`. Do **NOT** load `PHASE_1`–`PHASE_5`, `PHASE_7`, `PHASE_8`, or `LONG_TERM_ROADMAP.md`.

---

## Current Status

- **Active Phase:** `Phase 6 (docs/PHASE_6_TACTICAL_AI.md)` — Ready to start
- **Completed Phases:** Phases 1–5 complete & pushed to `origin/main` (`a3f4eab` + roadmap docs commit)
- **Schemas:** `SIM_SCHEMA_VERSION = 4` (`ADIT_WORLD_V4`, next bump `5` for Phase 6), `CIV_SCHEMA_VERSION = 2` (`ADCV` / `ADIT_CIV_V2`)
- **Branch Strategy:** Branch `phase-6/tactical-ai` from `main`; ff-merge into `main` once Exit Gates pass.

## Verified Baseline (`origin/main`)

- [x] `bun run typecheck` — 0 errors (strict-plus TS 5.9.x across 6 workspaces + `scripts/`)
- [x] `bun run lint` — 0 errors / 0 warnings (Biome 2.6.x across 107 files)
- [x] `bun test` — **56 pass / 0 fail / 1,665 assertions** across 20 files (Phases 1–5 gates + AST boundary tests)
- [x] `bun run bench:fort` — `64x64x64`, 45 dwarves + river, 500 ticks: **1.109 ms/tick avg**, p95 **1.421 ms/tick** (budget `< 4.5 ms/tick`; **Phase 6 Gate 1 requires `< 4 ms/tick`** on 10-dwarf vs 20-goblin sapper siege)

## Exact Extension Seams for Phase 6

- **`pkg/sim-core/src/stores/squads.ts`:** Existing `SquadStore` (`SquadSchedule`: `OFF_DUTY | TRAIN | STATION | KILL`, `stationTile`, `memberIds`, `uniform`). Extend with engagement leashes (`HOLD_LINE`, `DEFEND_ZONE`, `SKIRMISH`, `PURSUE`), formation slots, focus-fire target, and reserve rotation policy.
- **`pkg/sim-core/src/combat.ts`:** 4-zone (`HEAD | TORSO | ARMS | LEGS`) armor/material combat, `WoundFlag` (`BLEEDING`, `FRACTURED`, `INFECTION_RISK`, `IMPAIRED_GRASP`, `IMPAIRED_STAND`), and `MedicalState`. Hook `DragToSafety` extraction onto `BLEEDING | FRACTURED`.
- **`pkg/sim-core/src/tables/`:** Contains `placement.ts`, `reservation.ts`, `links.ts`. Add `relations.ts` (`RelationTable`: `UNIT` and `ROLE_IN_ZONE` targets; 6 primitives `ESCORT`, `WATCH_AND_ALERT`, `SUPPLY_FEED`, `BUDDY_PAIR`, `CLEAR_BEHIND`, `RELIEVE_SHIFT`) and audit/auto-clean on death/exile in `auditWorldInvariants` (`pkg/sim-core/src/sim.ts`).
- **`pkg/sim-core/src/grid.ts` & `regions.ts`:** `16x16x16` chunks, `TileFlag.BLOCKS_SIGHT`, `WalkableRegion`. Reuse for sparse 20-tick combat influence maps (Danger, Support, per-faction witnessed Hazard Memory).
- **`pkg/sim-core/src/persistence.ts`:** Bump `SIM_SCHEMA_VERSION = 5` (`ADIT_WORLD_V5`); append TLV sections (`RELATIONS = 21`, `TACTICAL_SIEGE = 22`) using aligned `Uint8Array` slice copies in `deserializeWorld`.
- **`pkg/sim-core/src/sim.ts` (`MaterializeSiege` + hostile AI):** Consumes `civ-core` `EquipmentVector` (`weaponTier`, `armorCoveragePct`, `supplyIntegrityPct`) + promoted VIP general. Upgrade hostile raiders to the 4-phase Fog-Fair Siege Controller (Scout & Probe, Counter-Play/Sappers/Ramps/Rams, Cohesive Morale & Retreat, Non-Binary Objectives).
- **`pkg/protocol` & `pkg/client-sdl`:** Route all doctrine/relation mutations via validated `Command` payloads, expose read-only snapshots, add `r` Relations modal, and add `k` Look tether highlights.

## Next Concrete Tasks (Phase 6 Order of Work)

1. **6.1 Squad Brain & `DragToSafety`:** Coarse leader-tactics cadence (10–50 ticks), engagement leashes, formation slots, focus fire, wounded extraction, and fatigue/casualty rotation.
2. **6.2 `RelationTable` + UI:** `tables/relations.ts`, `auditWorldInvariants` cleanup, `protocol` commands/snapshots, `r` modal, and `k` tether highlights.
3. **6.3 & 6.4 Influence Maps + 4-Phase Siege Controller:** Active-fighter `16x16x16` Danger/Support/Hazard-Memory layers; Scout & Probe, sapper/ram counter-play, cohesive morale/retreat, non-binary raid targets.
4. **Persistence & Exit Gates:** `ADIT_WORLD_V5` TLV sections + tests for Gate 1 (10v20 sapper choke point `< 4 ms/tick`), Gate 2 (`ESCORT` + alert squad intercept), Gate 3 (`RelationTable` cleanup + replay/save hash parity).

## Known Pitfalls

- `MECHANISM`, `SWORD`, `CAGE`, armor, `CRAFT_GOOD`, `FINE_TUNIC`, `ARTIFACT`, `STATUE` have `maxStack = 1`; spawn individually in tests.
- `DRAWBRIDGE` uses `activeState=0` (lowered/`BRIDGE_FLOOR`) and `1` (raised/`BLOCKS_SIGHT`); `FLOODGATE`/`VERTICAL_BARS` use `0` (closed)/`1` (open).
- `loadDiorama.dispatch()` queues commands until `h.runTicks()` runs; do not mix with raw `stepWorld(h.world, [])` without flushing first.
- Keep `typescript` pinned to `^5.9.3` (TS 7.x lacks the JS AST API used by `tests/boundaries.test.ts`).
- `biome.json` sets `complexity.useLiteralKeys: "off"` because `tsconfig.base.json` enables `noPropertyAccessFromIndexSignature: true`.
- `pkg/client-sdl/src/ffi.ts` is the sole allowlisted path for `as unknown as` casts (`bun:ffi` SDL3 bindings).
- In `deserializeWorld`, copy slices into aligned `Uint8Array` buffers before creating typed-array views.
