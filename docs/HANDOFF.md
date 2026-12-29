# Adit — Session Handoff (`HANDOFF.md`)

> **Cap this file at ~80 lines.** Cold-start token rule: read **ONLY** `AGENTS.md`, `docs/00_CONTRACT.md`, `docs/HANDOFF.md`, and the single active phase spec. Do **NOT** load future phase specs (Phases 10–12) or unnumbered post-Phase 12 horizons unless explicitly editing the contract.

---

## Current Status

- **Active Phase:** `Phase 8 (docs/PHASE_8_GOVERNORS_ARENA.md)` — **Complete & merged into `main`** + **Windows x64 SDL3 Release CI (`v0.1.0-alpha.2`)** live (resizable/fullscreen, map panning, Main/New/Load/Pause menus, persistent Zstd save/load)
- **Next Ready Slice:** `Phase 9 — Slice 9.0 (docs/PHASE_9_BULK_LOGISTICS_GAME_FEEL.md)` — **Early-Game Playability & DF Muscle-Memory** (ready; Slices 9.1–9.3 deferred / do not implement yet)
- **Completed Phases:** Phases 1–8 complete (`SIM_SCHEMA_VERSION = 6` / `ADIT_WORLD_V6`, `CIV_SCHEMA_VERSION = 2` / `ADIT_CIV_V2`); Phases 9–12 roadmap specs added and post-Phase 12 horizons unnumbered in `docs/LONG_TERM_ROADMAP.md`.
- **Branch Strategy:** `main` is up to date; create `phase-9/early-game-playability` when starting Slice 9.0.

## Verified Baseline (`main` — Phase 8 Complete)

- [x] `bun run typecheck` — 0 errors (strict-plus TS 5.9.x across 6 workspaces + `scripts/`)
- [x] `bun run lint` — 0 errors / 0 warnings (Biome 2.x, 134 files checked)
- [x] `bun test` — **136 pass / 0 fail / 844,042 expect()** across 30 files (Phases 1–8 gates, FoW/APNG/manifest/CLI regressions, AST boundary tests)
- [x] `bun run bench:fort` — `64x64x64`, 45 dwarves + river, 500 ticks: **1.47 ms/tick avg**, p95 **2.012 ms/tick** (budget `< 4.5 ms/tick`)
- [x] `vertical-stack-64x64x96` (`tests/vertical-stack.test.ts`) — 45 dwarves, 220 ticks: **0.047 ms/tick avg**, p95 **0.057 ms/tick** (Hell dormant)
- [x] Phase 8 Exit Gate 1 (`tests/arena-reproducibility.test.ts`) — 1-year (`100,800`-tick) `PARANOID_BUNKER` vs `STRIP_MINING_BOOMTOWN` vs `LUXURY_TRADE_HUB` runs produce 100% reproducible `season_hashes`, divergent trajectories, and zero invariant/debug errors.
- [x] Phase 8 Exit Gate 2 (`tests/hell-invasion.test.ts`) — 3 verified 96-Z seeds (`808`, `202`, `303`, `stop_tick = 25200`, `raws_hash = "de47bf5f119857d5"`) complete all 5 milestones organically with `13/13` walls, `2/2` `FORTIFICATION`s `COMPLETE(4)`, `1/1` `DOOR_BUILDING` `COMPLETE(4)`, `COMPLETE` camp buildings, BFS surface-to-Hell stair continuity, `6/7` live citizens, and steel squad `STATION`ed at `z=1`.

## Phase 8 Summary (Slices 8.0–8.3 + Remediation)

- **Slice 8.0 (`pkg/protocol/src/governor.ts`, `ipc.ts`):** `GovernorPlugin` harness, `GovernorRunner`, `ExternalPolicyAdapter`, fixed-shape finite non-`-0` `Float32Array` observations (`64` fortress, `48` skirmish, `384` civ), and Unix socket IPC `get_observation` (JSON-RPC 2.0 `-32700` parse error code on invalid JSON). Strict FoW in observation extractors: `extractFortressObservation` computes revealed-only item stocks via cycle-guarded `isItemRevealed`, and `extractCivObservation` filters armies to `beaconWarned` and caravans to fortress-bound (`originNodeId`/`targetNodeId === fortressNodeId`).
- **Slice 8.1 (`pkg/plugins-std/src/governors/`, `scripts/arena.ts`):** `PARANOID_BUNKER`, `STRIP_MINING_BOOMTOWN`, `LUXURY_TRADE_HUB` governors; strict flat `farm.toml` manifest parser (`0 <= world_seed <= 2^64-1`, `embark_size` bounded `16..256 x 16..256 x 16..128`); `adit arena run` / `adit arena compare` CLI (strict `/^\d+$/` `--audit-every=<n>`, rejects unknown `--*` flags, `activeBreaches` filters `b.active`).
- **Slice 8.2 (`pkg/client-sdl/src/timelapse.ts`, `png.ts`, `scripts/timelapse-cli.ts`):** Headless `18x18`/`9x18` `FrameGeometry` software rasterizer, contact sheets, deterministic APNG stream encoder (`raw RGBA` discarded immediately; compressed chunks held until `finish()`), hardened `decodeApngInfo` (`IHDR` first, `IEND` required/last, `acTL` before `IDAT`, paired `fcTL`/`fdAT` length + filter byte `0..4`), and `adit render-timelapse`.
- **Slice 8.3 (`pkg/plugins-std/src/governors/hell-invasion.ts`, `data/arena/hell-seed-{1,2,3}.toml`):** Flagship `HELL_INVASION` governor strictly via `@adit/protocol` + `@adit/raws` (zero debug commands/cheats). Includes self-active `HEAVY` aquifer seal check, `needIron` safeguard when `ironOreBoulders === 0`, redundant `SetSquadSchedule`/`SetSquadDoctrine` guards, `CancelBuilding` recovery for orphaned `UNDER_CONSTRUCTION` Hell buildings, safe depleted-vanguard `OFF_DUTY` masonry assist, and `SetCautiousExcavation { enabled: true }` re-enable on `COMPLETE`.

## Transparency Notes & Follow-Ups

- **`HELL_INVASION` prospecting:** `buildColumnPlan` and `emitUpperCaveOreMining` use DFHack-style `ReadonlyWorldView` prospecting (matching `pkg/plugins-std/src/prospect.ts`) to pick a dry/`LIGHT`-only shaft, magma-proof spire, and ore veins rather than blind FoW digging. Future RL-vs-scripted arenas should add a FoW-masked `ReadonlyWorldView` wrapper.
- **IPC worker wiring follow-up:** `scripts/workers/persistence-worker.ts` does not yet forward `get_observation` across `fortress-worker` / `macro-world-worker`; direct `startIpcServer` tests pass.
- **`sim-core` caveat:** If a builder dies mid-`BUILD_WORKSHOP`, `sim-core` leaves the building at `UNDER_CONSTRUCTION(3)` without resetting to `PLANNED_READY(2)` (`HELL_INVASION` recovers via `CancelBuilding` after 1,200 ticks).
- **Manifests (`data/arena/hell-seed-{1,2,3}.toml`):** `808` (`542594ac9b48a72c`), `202` (`1fa5036ad923f488`), `303` (`d8d609d382893343`).

## Known Pitfalls

- `TileFlag` (`tileFlags: u8`) uses all 8 bits; store reveal/aquifer/seal/stratum/ownership exclusively in `tileMeta: u8`.
- `createWorld()` defaults to `REVEALED`; only `generateEmbarkWorld()` (`depth >= 96`) and explicit fixtures clear `REVEALED`.
- `MECHANISM`, `SWORD`, `CAGE`, armor, `SHIELD`, `CROSSBOW`, `WARHORN`, `POLEARM`, `CRAFT_GOOD`, `FINE_TUNIC`, `ARTIFACT`, `STATUE` have `maxStack = 1`; spawn individually in tests.
- When reserving an `ON_TILE` item via `reserveResource(..., ResourceKind.ITEM, id)`, always pair with `removeFreeItemFromIndex`.
- Keep `typescript` pinned to `^5.9.3`; use `bun run` / `./node_modules/.bin/biome` (not `bunx`).
