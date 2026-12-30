# Adit — Session Handoff (`HANDOFF.md`)

> **Cap this file at ~80 lines.** Cold-start token rule: read **ONLY** `AGENTS.md`, `docs/00_CONTRACT.md`, `docs/HANDOFF.md`, and the single active phase spec.

---

## Current Status

- **Roadmap Status:** **Phases 1–12 Complete** (all 37/37 features from `PROJECT.md` implemented and verified, including E2E Tiers 1–4 + Tier 5 Adversarial Hardening).
- **Schema Versions:** `SIM_SCHEMA_VERSION = 12` (`ADIT` binary TLV with mandatory `EMBARK_AND_ANNOUNCEMENTS` section 33 hashed into `hashWorld()`), `CIV_SCHEMA_VERSION = 3` (`ADCV` binary TLV with 4 growth buckets + `nodeTier` + `CivEdge` `availabilityMask`/`transitCost`).
- **Next Horizons:** Post-Phase 12 horizons are documented in `docs/LONG_TERM_ROADMAP.md` (Horizons A–D); all forward-compatibility guardrails in `docs/00_CONTRACT.md §6` remain intact.

## Verified Baseline (Phases 1–12 + Tier 5 Hardening)

- [x] `bun run typecheck` — 0 errors (strict-plus TS 5.9.x across 6 workspaces + `scripts/` + `tests-e2e/`)
- [x] `bun run lint` (`biome check .`) — 0 errors / 0 warnings (184 files checked)
- [x] `bun run bench:fort` — **1.16–1.42 ms/tick** (`pass: true`, budget `< 4.5 ms/tick`, 3 consecutive isolated 45-dwarf 64×64×64 500-tick runs)
- [x] `bun test tests/` — **194 pass / 0 fail** across 38 files (179 fast tests + 11 `arena-reproducibility` 1-year 100,800-tick tests + 4 `hell-invasion` 96-Z tests)
- [x] `bun test tests-e2e/` — **97 pass / 0 fail** across 19 files (86/86 opaque-box E2E Tiers 1–4 + 11/11 Tier 5 Adversarial Hardening regression suite)
- [x] `data/arena/hell-seed-{1,2,3}.toml` — all 3 verified 96-Z seeds (`808` -> `cfdfb26aaaba84c0`, `202` -> `d80a4e7c6ba0a2dc`, `303` -> `6b68791fe3aaa788`, `raws_hash = "151ea89b6c50f0b8"`) pass all 5 organic milestones with zero cheats.

## Phases 9–12 Summary

- **Phase 9 (`Slice 9.0–9.3` — Early-Game Playability, Bulk Logistics & Game Feel):** Embark camera centering, sidebar calendar/stocks HUD, structured camera-linked announcement ticker & `a` log, `q` recipe picker, `j-m` work orders, `BUILD` 3×3 footprint ghost, instant DF `d-*` chords (`CHOP_TREE=8`, `GATHER_PLANT=9`), standing trees/shrubs, embark wagon + starter livestock, `SNAPSHOT_META_BYTES = 262144`, partial stack reservations, wheelbarrows/handcarts, staging tiles & `DesiredCount`, gravity chutes & winch hoists, `k` stall diagnostics, compact social graph, calendar rhythm, smart time controls, `EMBARK_PICKER` (`previewEmbarkSite`), surface wildlife/weather, and SDL3 audio stream bridge.
- **Phase 10 (Sparse Environmental & Physical Hazards):** Sparse `ActiveChunkSet` gas diffusion (buffered single-tick transfers for Firedamp, Chokedamp, Magma Fumes, Spores; airtight barriers & chimney venting), structural roof stress BFS & cave-ins, event-driven acoustics wavefront, hydrostatic head pressure (`SEEPING` -> rupture with per-barrier thresholds), `FOUL` stagnant pools (auto-pruned when dried), and 1–3 tile conductive thermal gradients.
- **Phase 11 (Trade Zone, Active `civ-core` Growth, Religion & Justice):** `ZoneRole.TRADE_ZONE=12`, `StockpileFlag.FOR_EXPORT`, 1×1 pack-animal caravans, dual-pane `TRADE` (`t`) UI, atomic `ExecuteTradeManifest` (inventory-capped & `CASH` `coinBudget`-capped), tension-seeded worldgen, 4-bucket `Int32Array` growth (saturating) + `nodeTier`, mine sponsorship & civic investment, orthopraxic religion/clergy/tithes, proportional justice (`IssueFine`), and tavern spies.
- **Phase 12 (Ant-Farm Artifacts, Chronicle/Branch CLI & Minecart Freight):** Flat `farm.toml` extensions, `adit arena chronicle` & `adit arena branch` (supporting nested branched manifests + pre-sim CLI flag validation), and abstracted point-to-point minecart routes (`LOADING_BAY` ↔ `UNLOADING_BAY`, unique cart assignment, strictly aligned vertical stair transitions).
- **Tier 5 Adversarial Hardening & Hot-Loop Optimization:** Closed 19 security/correctness/stability findings (`tests-e2e/tier5/adversarial-hardening.test.ts`), and eliminated hot-loop allocations/redundant pathfinds in `sim-core` (`assignJobs` mining region pre-check, deferred tool pathfinding, zero-alloc top-K selection, monotonic haul negative cache, numeric `ReservationTable` lookup mirror, zero-alloc `VoxelGrid` accessors, and direct chunk/TypedArray `stepFluids` + U-bend BFS) with 100% bit-for-bit `hashWorld` parity.

## Known Pitfalls & Guardrails

- `TileFlag` (8/8 bits) and `tileMeta` (8/8 bits) are FULL; store new per-tile data in dedicated sparse stores or lazy per-chunk arrays.
- `data/raws/*.toml` MUST stay byte-identical to `STARTER_RAW_SOURCES` in `pkg/raws/src/starter.ts`.
- Never use `Math.random`, `Date.now`, `performance.now`, FS, sockets, or SDL inside `pkg/sim-core` or `pkg/civ-core`.
- Keep `typescript` pinned to `^5.9.3`; use `bun run` / `./node_modules/.bin/biome` (not `bunx`).
