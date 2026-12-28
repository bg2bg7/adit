# Adit — Session Handoff (`HANDOFF.md`)

> **Cap this file at ~80 lines.** Cold-start token rule: read **ONLY** `AGENTS.md`, `docs/00_CONTRACT.md`, `docs/HANDOFF.md`, and `docs/PHASE_8_GOVERNORS_ARENA.md`. Do **NOT** load `PHASE_1`–`PHASE_7` or `LONG_TERM_ROADMAP.md`.

---

## Current Status

- **Active Phase:** `Phase 8 (docs/PHASE_8_GOVERNORS_ARENA.md)` — Ready to start
- **Completed Phases:** Phases 1–7 complete & merged into `main` (`phase-7/vertical-stack` Slices 7.0–7.4 + Exit Gates 1–3 passing)
- **Schemas:** `SIM_SCHEMA_VERSION = 6` (`ADIT_WORLD_V6`, TLV `CONSTRUCTIONS = 23`, `AQUIFERS = 24`, `BREACH_OBJECTIVES = 25`), `CIV_SCHEMA_VERSION = 2` (`ADCV` / `ADIT_CIV_V2`)
- **Branch Strategy:** Phase 7 merged into `main` (`--no-ff`); branch `phase-8/governors-arena` from `main` next.

## Verified Baseline (`main` — Phase 7 Complete)

- [x] `bun run typecheck` — 0 errors (strict-plus TS 5.9.x across 6 workspaces + `scripts/`)
- [x] `bun run lint` — 0 errors / 0 warnings (Biome 2.6.x, 120 files checked)
- [x] `bun test` — **107 pass / 0 fail / 836,586 expect()** across 26 files (Phases 1–7 gates + Wave 1 regressions + AST boundary tests)
- [x] `bun run bench:fort` — `64x64x64`, 45 dwarves + river, 500 ticks: **1.353 ms/tick avg**, p95 **1.78 ms/tick** (budget `< 4.5 ms/tick`)
- [x] Phase 7 Exit Gate 1 (`tests/aquifers.test.ts`) — Light Aquifer shaft seeps slowly, `PRIORITY_SEAL` preempts mining, seals cleanly, and auto-sleeps; Heavy Aquifer refill/pump/drain & smoothing seal verified.
- [x] Phase 7 Exit Gate 2 (`tests/breach-and-seal.test.ts`) — Upper-Cave Breach-and-Seal diorama triggers `CavernBreached`, safety interlock suspends adjacent mines, deploys `BREACH_GUARD` `HOLD_LINE` squad, declarative plugin emits `PRIORITY_SEAL` wall, soldier steps back for mason, `BreachSealed` stands squad down, oracle & V6 save parity pass.
- [x] Phase 7 Exit Gate 3 (`tests/vertical-stack.test.ts`) — 96-Z embark (`64x64x96`, 45 dwarves, 220 ticks): **0.029 ms/tick avg**, p95 **0.054 ms/tick**; unbreached Hell executes zero AI/fluid/temp ticks.

## Phase 7 Summary (What Shipped)

- **Slice 7.0 (`tileMeta`, Raws & V6 Schema):** Dedicated `tileMeta: u8` chunk column (`REVEALED`, `AquiferKind`, `PRIORITY_SEAL`, `StratumLayer`, `FORT_OWNED`); `CAVE_STALKER`, `CAVERN_MEGABEAST`, `HELL_DEMON` + `computeRawsHash(raws)`; `tileMeta` packed into `SnapshotCellView` word 7 bits 24–31 (`CELL_STRIDE_U32 = 8`); `SIM_SCHEMA_VERSION = 6` (`ADIT_WORLD_V6`) with TLV sections `23/24/25`.
- **Slice 7.1 (Terrain Constructions & `PRIORITY_SEAL`):** `DesignateConstruct`/`DesignateConstructBox`/`CancelConstruct`, `JobKind.CONSTRUCT_TERRAIN = 32` (`WALL`/`FLOOR`/`STAIR_*`) consuming `BLOCK`/`BOULDER`/`LOG` from adjacent walkable tiles, `PRIORITY_SEAL` hard preemption, region-oracle parity.
- **Slice 7.2 (Light & Heavy Aquifers):** `activeAquiferTiles`, `stepAquifers()` (Light slow seep vs Heavy rapid refill), `wakeAdjacentAquifers()`, wall smoothing seals `LIGHT` (not `HEAVY`) aquifers, screw-pump dewatering/drainage.
- **Slice 7.3 (96-Z Vertical Stack & Zero-Tick Hell Dormancy):** 7-band `generateEmbarkWorld()` for `depth >= 96` (`Z 95..80` Surface -> `79..76` Aquifer -> `75..48` Upper Caves clamped `<= 73` & `< 12`-tile pockets filtered -> `47..36` Cavern 1 -> `35..24` Cavern 2 -> `23..16` Magma Sea -> `15..0` dormant Hell); `depth < 96` preserved for `bench:fort`. Unrevealed AI/fluid/temp/influence/tactics loops gated on `REVEALED`.
- **Slice 7.4 (Declarative Blueprints, Breach-and-Seal & Client-SDL):** `parseDeclarativeBlueprintCsv`, `compileDeclarativeBlueprint`, `createDeclarativeBlueprintPlugin` (`WANT_OPEN`/`WANT_WALL`/`WANT_STAIR`/`WANT_DOOR`, auto `PRIORITY_SEAL`, zero spam; `parseQuickfortCsv` intact); BFS cavity reveal, `CavernBreached`/`BreachSealed` events, `SetCautiousExcavation` interlock, `BREACH_GUARD` `HOLD_LINE` deployment + mason 1-tile step-back yield + auto-stand-down; `ReadonlyWorldView` & `SnapshotMetadata.breaches` extensions; `worker-bus.ts` zeroes `tileMeta` bits 0–7 on unrevealed snapshot cells (`visibleZ` retained, breaking on first unrevealed tile); `client-sdl` shroud early-out, aquifer glyph, `PRIORITY_SEAL` & breach highlights, and `inspectCursorTile` metadata.

## Known Pitfalls

- `TileFlag` (`tileFlags: u8`) uses all 8 bits; store reveal/aquifer/seal/stratum/ownership exclusively in `tileMeta: u8`.
- `createWorld()` defaults to `REVEALED`; only `generateEmbarkWorld()` (`depth >= 96`) and explicit fixtures clear `REVEALED`.
- `MECHANISM`, `SWORD`, `CAGE`, armor, `SHIELD`, `CROSSBOW`, `WARHORN`, `POLEARM`, `CRAFT_GOOD`, `FINE_TUNIC`, `ARTIFACT`, `STATUE` have `maxStack = 1`; spawn individually in tests.
- `loadDiorama.dispatch()` queues commands until `h.runTicks()` runs; do not mix with raw `stepWorld` without flushing.
- When reserving an `ON_TILE` item via `reserveResource(..., ResourceKind.ITEM, id)`, always pair with `removeFreeItemFromIndex` to satisfy `auditWorldInvariants`.
- `BreachObjective.fortSeedTile` is optional for V6 `tile-meta-v6.test.ts` struct parity; `cautiousExcavation` defaults to `true`.
- Keep `typescript` pinned to `^5.9.3`; use `bun run` / `./node_modules/.bin/biome` (not `bunx`).
