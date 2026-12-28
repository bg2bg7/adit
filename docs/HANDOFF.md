# Adit — Session Handoff (`HANDOFF.md`)

> **Cap this file at ~80 lines.** Update at the end of every 5-hour Antigravity session so the next session cold-starts cleanly with minimal token burn.

---

## Current Status

- **Active Phase:** `Phase 4 (docs/PHASE_4_SOCIETY_ECONOMY.md)` — Ready to start
- **Last Completed Milestone:** Phase 3 complete (`docs/PHASE_3_ENGINEERING_WAR.md` — all 4 Hard Exit Gates passing)
- **Branch / Commit:** `main` (Phase 3 merged from `phase-3/engineering-war`)

## Passing Checks & Exit Gates

- [x] `bun run typecheck` (strict-plus TS 5.9.x across all 6 workspaces + `scripts/`)
- [x] `bun run lint` (Biome 2.6.x, zero errors/warnings/infos across 89 files)
- [x] `bun test` (41 tests / 14 files, 1,423 assertions: all Phase 1–2 suites + Phase 3 Gate 1 `fluids-mechanisms`, Gate 2 `bridges-oracle`, Gate 3 `combat-hospital` incl. 400-tick replay & tick-200 save/reload parity)
- [x] `bun run bench:fort` (`64x64x64`, 45 dwarves + flowing underground river across 4 chunks, 500 ticks: **1.071 ms/tick avg**, p95 **1.464 ms/tick**, budget < 4.5 ms/tick)

## Guardrails & Architectural Seams Established

- **6-Package DAG (unchanged from `00_CONTRACT.md`):** `@adit/raws` -> `@adit/{sim-core,civ-core}` -> `@adit/protocol` (`import type` only, hides `WorldState`) -> `@adit/{plugins-std,client-sdl}`.
- **Phase 3 Raws & Labors:** 5 TOML files byte-synced with `pkg/raws/src/starter.ts`. 12 labors (added `MECHANICS`, `MEDICAL`, `METALCRAFT`), `SquadId`, `inputMaterialFilters` on `ReactionDef`, Tier-2 Steel (`BURN_CHARCOAL`, `MAKE_COKE`, `SMELT_IRON`, `MAKE_PIG_IRON`, `MAKE_STEEL`, `FORGE_*`), Soap (`MAKE_ASH`, `MAKE_LYE`, `MAKE_SOAP`), Glass (`MAKE_GREEN_GLASS_*`, `MAKE_CLEAR_GLASS_*`), triggers/barriers/traps/pump, and hospital furniture/supplies.
- **Phase 3 `sim-core` (`SIM_SCHEMA_VERSION = 3`, `ADIT_WORLD_V3`):**
  - **Fluids & Temp (`fluids.ts`, `grid.ts`):** `LiquidKind` (`WATER=1`, `MAGMA=2`), sparse `ActiveChunkSet` (0–7 equalization, magma odd-tick viscosity, bounded-64 U-bend water pressure, depth-1 evaporation, 6-neighbor obsidian casting, `SCREW_PUMP` multi-z lifting, `SOURCE`/`DRAIN` endpoints), event-driven `ActiveTempSet` (`TEMP_FREEZE=900..TEMP_MAGMA=2500`, flammable item burning, `SetSurfaceFreeze` wake on freeze/unfreeze).
  - **Mechanisms & Barriers (`tables/links.ts`, `buildings.ts`, `regions.ts`):** `LinkTable` (`TriggerId -> TargetId[]`, `MECHANICAL_DELAY_TICKS = 3`), `LEVER` pull job, `PRESSURE_PLATE` (unit weight / fluid depth / hostile-only), `WEAPON_TRAP` & `CAGE_TRAP`, `DRAWBRIDGE` (`activeState=0` lowered `BRIDGE_FLOOR`, `1` raised `BLOCKS_SIGHT`), `FLOODGATE` (`0` closed), `VERTICAL_BARS` (move-only), `DOOR_BUILDING` (`1` locked), `FLOOR_HATCH` (blocks downward drain).
  - **Combat, Squads & Hospitals (`combat.ts`, `stores/squads.ts`, `zones.ts`, `sim.ts`):** 4-zone armored combat (`HEAD/TORSO/ARMS/LEGS`, `WoundFlag`, `ItemQuality`, blood spatter), `SquadStore` (`OFF_DUTY/TRAIN/STATION/KILL`, uniform equip via `ReservationTable`), `ZoneRole.HOSPITAL` (`4`) & `BARRACKS` (`5`), rescue/diagnose/suture/set/wash/care-needs medical loop with clean recovery and zero dangling reservations.
  - **Persistence & Protocol:** TLV sections `FLUIDS_AND_TEMP=16`, `LINKS=17`, `SQUADS=18`; `jobs.extraInputs`; `protocol` validates all 11 new commands & 23 debug kinds; `worker-bus` packs `liquidDepth`/`liquidKind` nibbles into word 1 & Z-Watch; `client-sdl` renders magma vs water `N/7` fill, Hospital/Barracks zone tints, and `QUERY` `p`/`l` verbs.

## Intentional Contract Amendments (If Any)

- None.

## Next Concrete Tasks (Start Here Next Session — Phase 4)

1. Read `AGENTS.md`, `docs/00_CONTRACT.md`, `docs/HANDOFF.md`, and `docs/PHASE_4_SOCIETY_ECONOMY.md` only.
2. Implement Phase 4 features strictly within the existing DAG and `Command`/`TickEvent` protocol seam.
3. Preserve `SIM_SCHEMA_VERSION` TLV save/reload + deterministic replay parity and `bun run bench:fort` budget.

## Known Pitfalls / Open Notes

- `MECHANISM`, `SWORD`, `CAGE`, and armor have `maxStack = 1`; spawn them one call per item in tests.
- `DRAWBRIDGE` uses `activeState=0` (lowered/`BRIDGE_FLOOR`) and `1` (raised/`BLOCKS_SIGHT`); `FLOODGATE`/`VERTICAL_BARS` use `0` (closed) and `1` (open); `DOOR_BUILDING` uses `0` (unlocked) and `1` (locked).
- Keep `typescript` pinned to `^5.9.3` (TS 7.x lacks the JS AST API used by `tests/boundaries.test.ts`).
- `biome.json` sets `complexity.useLiteralKeys: "off"` because `tsconfig.base.json` enables `noPropertyAccessFromIndexSignature: true`.
- `pkg/client-sdl/src/ffi.ts` is the sole allowlisted path for `as unknown as` casts (`bun:ffi` SDL3 bindings).
- In `deserializeWorld`, copy slices into aligned `Uint8Array` buffers before creating `Uint32Array` views (Bun Zstd decompress can return unaligned `byteOffset`).
- `.agents/scripts/stop-verify.sh` runs `bun run check` on every normal turn stop (`NO_TOOL_CALL`).
- Do not copy external DF tileset PNGs or Bay12 raw files into the repo; keep defaults clean-room.
