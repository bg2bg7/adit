# Adit — Session Handoff (`HANDOFF.md`)

> **Cap this file at ~80 lines.** Cold-start token rule: read **ONLY** `AGENTS.md`, `docs/00_CONTRACT.md`, `docs/HANDOFF.md`, and `docs/PHASE_7_VERTICAL_STACK.md`. Do **NOT** load `PHASE_1`–`PHASE_6`, `PHASE_8`, or `LONG_TERM_ROADMAP.md`.

---

## Current Status

- **Active Phase:** `Phase 7 (docs/PHASE_7_VERTICAL_STACK.md)` — Ready to start
- **Completed Phases:** Phases 1–6 complete & merged on `main` (Phase 6 merged via `phase-6/tactical-ai`)
- **Schemas:** `SIM_SCHEMA_VERSION = 5` (`ADIT_WORLD_V5`, TLV `SQUADS = 18` extended, `RELATIONS = 21`, `TACTICAL_SIEGE = 22`), `CIV_SCHEMA_VERSION = 2` (`ADCV` / `ADIT_CIV_V2`)
- **Branch Strategy:** Branch `phase-7/...` from `main`; ff-merge into `main` once Exit Gates pass.

## Verified Baseline (`main`)

- [x] `bun run typecheck` — 0 errors (strict-plus TS 5.9.x across 6 workspaces + `scripts/`)
- [x] `bun run lint` — 0 errors / 0 warnings (Biome 2.6.x)
- [x] `bun test` — **62 pass / 0 fail / 1,732 assertions** across 21 files (Phases 1–6 gates + AST boundary tests)
- [x] `bun run bench:fort` — `64x64x64`, 45 dwarves + river, 500 ticks: **1.156 ms/tick avg**, p95 **1.594 ms/tick** (budget `< 4.5 ms/tick`)
- [x] Phase 6 Gate 1 (`tests/tactical-ai.test.ts`) — 10-dwarf `HOLD_LINE` shield/crossbow squad vs 20-goblin steel sapper siege: **~0.21 ms/tick avg** (53.29ms test wall time, budget `< 4.0 ms/tick`), organic `WoundedExtracted`, `SapperBreached`, and `COHESIVE_RETREAT` verified.

## Phase 6 Summary (What Shipped)

- **Raw Items/Buildings/Reactions (`data/raws/*.toml` & `pkg/raws/src/starter.ts`):** `SHIELD`, `CROSSBOW`, `BOLT`, `WARHORN`, `POLEARM`, `FORTIFICATION` (`BARRIER`, sight-transparent), and crafting reactions; branded `RelationId`.
- **Two-Tier Squad Brain (`pkg/sim-core/src/stores/squads.ts`, `tactics.ts`):** 10–50 tick cadence scaled by `skillTactics`, `HOLD_LINE`/`DEFEND_ZONE`/`SKIRMISH`/`PURSUE` leashes (applied on both `STATION` and `KILL`), role-aware formation slots, focus fire, `DragToSafety` (`BUDDY_PAIR` priority), and `SquadRotated` reserve policy.
- **`RelationTable` (`pkg/sim-core/src/tables/relations.ts`):** `UNIT` and `ROLE_IN_ZONE` targets across all 6 primitives (`ESCORT`, `WATCH_AND_ALERT`, `SUPPLY_FEED`, `BUDDY_PAIR`, `CLEAR_BEHIND`, `RELIEVE_SHIFT`), cross-Z `WARHORN` enforcement, auto-cleaned on death/exile and by `auditWorldInvariants`.
- **Sparse Combat Influence & Fog-Fair Sieges (`pkg/sim-core/src/influence.ts`, `tactics.ts`, `pathfinding.ts`, `sim.ts`):** `16x16x16` Danger/Support chunks, 3D Bresenham LOS, per-faction witnessed `hazardMemoryByFaction`, 4-phase Siege Controller (`SCOUT_PROBE` -> `ASSAULT_COUNTERPLAY` -> `OBJECTIVE_RAID` -> `COHESIVE_RETREAT`), `SAPPER_BREACH` (`DIG`/`RAM`), `RETREAT_EDGE` exit, and hazard-weighted A* (milli-tile scaled `hz * 1000`).
- **Persistence, Protocol & UI:** `SIM_SCHEMA_VERSION = 5` (`ADIT_WORLD_V5`), `SetSquadDoctrine`/`AddRelation`/`RemoveRelation`/`ExileUnit` commands, `ReadonlyWorldView.listRelations()`/`listSieges()`, `SNAPSHOT_META_BYTES = 65536`, `r` Relations modal, and `k` Look tether highlight quads.

## Known Pitfalls

- `MECHANISM`, `SWORD`, `CAGE`, armor, `SHIELD`, `CROSSBOW`, `WARHORN`, `POLEARM`, `CRAFT_GOOD`, `FINE_TUNIC`, `ARTIFACT`, `STATUE` have `maxStack = 1`; spawn individually in tests.
- `DRAWBRIDGE` uses `activeState=0` (lowered/`BRIDGE_FLOOR`) and `1` (raised/`BLOCKS_SIGHT`); `FLOODGATE`/`VERTICAL_BARS` use `0` (closed)/`1` (open).
- `loadDiorama.dispatch()` queues commands until `h.runTicks()` runs; do not mix with raw `stepWorld(h.world, [])` without flushing first.
- A* `stepCost` in `pathfinding.ts` is milli-tiles (`1000` ortho, `1414` diagonal); scale `extraTileCost` penalties accordingly.
- When reserving an `ON_TILE` item via `reserveResource(..., ResourceKind.ITEM, id)`, always pair with `removeFreeItemFromIndex` to satisfy `auditWorldInvariants`.
- Keep `typescript` pinned to `^5.9.3` (TS 7.x lacks the JS AST API used by `tests/boundaries.test.ts`).
- `biome.json` sets `complexity.useLiteralKeys: "off"` because `tsconfig.base.json` enables `noPropertyAccessFromIndexSignature: true`.
- `pkg/client-sdl/src/ffi.ts` is the sole allowlisted path for `as unknown as` casts (`bun:ffi` SDL3 bindings).
- Use `bun run` / `./node_modules/.bin/biome` (not `bunx`).
