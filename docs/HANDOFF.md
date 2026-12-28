# Adit — Session Handoff (`HANDOFF.md`)

> **Cap this file at ~80 lines.** Update at the end of every 5-hour Antigravity session so the next session cold-starts cleanly with minimal token burn.

---

## Current Status

- **Active Phase:** **All 5 Phases Complete — Final Release Readiness Passed**
- **Last Completed Milestone:** Phase 5 complete (`docs/PHASE_5_CIV_WORLD.md` — all 4 Hard Exit Gates + 4-worker IPC + tick budget passing)
- **Branch / Commit:** `main` (Phase 5 fast-forward merged from `phase-5/civ-world`)

## Passing Checks & Exit Gates

- [x] `bun run typecheck` (strict-plus TS 5.9.x across all 6 workspaces + `scripts/`)
- [x] `bun run lint` (Biome 2.6.x, zero errors/warnings/infos across 107 files)
- [x] `bun test` (**56 tests / 20 files, 1,665 assertions**: all Phase 1–4 suites + Phase 5 Gate 1 `civ-economy-siege` supply shocks/diffusion/famine/demand/siege interdiction/cut bridges/treaties/outposts/highways/beacons/retirement, Gate 2 `civ-fog-rumors` staleness + scout/caravan/visitor carriers + `CIV_MAP` `c` UI + `queryLiveLegends` + `SoundSense`, Gate 3 `civ-boundary-year` 100,800-tick / 84-day coupled replay & mid-year save/reload hash parity, Gate 4 `civ-worker-fps` `< 0.1 ms` overhead, `< 16.67 ms` 60 FPS `NORMAL`+`CIV_MAP`, 4-worker IPC + `.adiz`/`.adciv` Zstd saves)
- [x] `bun run bench:fort` (`64x64x64`, 45 dwarves + flowing river, 500 ticks: **1.109 ms/tick avg**, p95 **1.421 ms/tick**, budget < 4.5 ms/tick)

## Guardrails & Architectural Seams Established

- **6-Package DAG (unchanged from `00_CONTRACT.md`):** `@adit/raws` -> `@adit/{sim-core,civ-core}` -> `@adit/protocol` (`import type` only, hides `WorldState` & `CivWorldState`) -> `@adit/{plugins-std,client-sdl}`.
- **Phase 5 `@adit/civ-core` (`CIV_SCHEMA_VERSION = 2`, `ADCV` / `ADIT_CIV_V2`):**
  - `prng.ts` (`Xoroshiro128**`), `hash.ts` (64-bit FNV-1a), `types.ts` (40–80 planar nodes in `SharedArrayBuffer` `CivNodeStore`, `CivEdge`, promoted `CivVipEntry`, `EquipmentVector`, `ArmyPacket`, `CaravanPacket`, `ExpeditionPacket`, treaties/modifiers/proposals, `RumorPacket`, `PlayerNodeKnowledge`, `WorldHistoryEntry`, `BeaconWarningRecord`).
  - `generator.ts`: planar `44x24` world (default 56 nodes), `k=3` + spanning-tree connectivity, winter-impassable passes, ~160–220 promoted VIPs, day-0 knowledge & `OPEN_TRADE` with `DWARF`.
  - `sim.ts`: conservation-of-resources production/smelting, degree-normalized regional price diffusion (`applyCivPrices`), supply-shock crashes (`CaravanDeparted`), famine refugees (`triggerRegionalFamine`), domestic demand -> caravan luxury/coinBudget, material-constrained siege gear & interdiction/cut-bridge retreat, Civ-4 ROI treaties (`evaluateTreatyRoi`), vassal outpost supply wagons, all-weather highways/canals/beacons (3-day early warning), physical rumor delivery (`CARAVAN`/`SCOUT`/`VISITOR`), `retireFortressNode` (`RETIRED_FORTRESS`), and `auditCivInvariants`.
  - `persistence.ts`: independent TLV binary format (`ADCV` magic + 16-byte hash + sections `1..7`) with aligned buffer copies.
- **Boundary Bus & `sim-core` (`SIM_SCHEMA_VERSION = 4` unchanged):**
  - Added 6 `SimCommand`s & 6 `SimEvent`s (`SpawnCaravanArrival`, `MaterializeSiege`, `ArriveMigrants`, `ArriveTavernVisitor`, `DispatchFortExpedition`, `ReceiveExpeditionReturn`).
  - Fixed artifact protection across `SpawnCaravanArrival`, `isMarketGoodItem`, and `tryAssignStrangeMood` (`artifactId === 0`), and spawned visiting units in `ZoneRole.TAVERN` on `ArriveTavernVisitor`.
  - `pkg/protocol/src/boundary.ts`: `isSimCommand`/`isCivCommand`, `combineWorldHashes`, `translateCivEventsToSimCommands`, `translateSimEventsToCivCommands`, `ReadonlyCivView`/`createReadonlyCivView`, `buildCivUiSnapshot`, `formatReportStalenessTag`. `SNAPSHOT_META_BYTES = 32768` with optional `civ?: CivUiSnapshot`.
- **4-Worker Topology, UI & LNP Ecosystem:**
  - `scripts/workers/macro-world-worker.ts` owns `CivWorldState` (1 day per 1,200 fort ticks); `fortress-worker.ts` emits `FORT_DAY_BOUNDARY` & serves `economy`/`artifacts`; `scripts/adit.ts` orchestrates all 4 workers + optional `--socket <path>` IPC; `scripts/adit-ctl.ts` supports `legends`, `civ`, `economy`, `artifacts`.
  - `pkg/plugins-std/src/legends.ts` (`queryLiveLegends`), `pkg/client-sdl/src/soundsense.ts` (`parseSoundSenseXml`, `createSoundSenseBridge`), and full-window `CIV_MAP` (`c`) screen (`MAP`/`DIPLOMACY`/`EXPEDITIONS`) with fog-of-war staleness & beacon warning banners.

## Known Pitfalls / Open Notes

- `MECHANISM`, `SWORD`, `CAGE`, armor, `CRAFT_GOOD`, `FINE_TUNIC`, `ARTIFACT`, `STATUE` have `maxStack = 1`; spawn individually in tests.
- `loadDiorama.dispatch()` queues commands until `h.runTicks()` runs; do not mix with raw `stepWorld(h.world, [])` without flushing first.
- Keep `typescript` pinned to `^5.9.3` (TS 7.x lacks the JS AST API used by `tests/boundaries.test.ts`).
- `biome.json` sets `complexity.useLiteralKeys: "off"` because `tsconfig.base.json` enables `noPropertyAccessFromIndexSignature: true`.
- `pkg/client-sdl/src/ffi.ts` is the sole allowlisted path for `as unknown as` casts (`bun:ffi` SDL3 bindings).
- Do not copy external DF tileset PNGs or Bay12 raw files into the repo; keep defaults clean-room.
- Next optional steps (post-Phase 5): push `main` when ready, tag `v0.1.0`, or playtest with external SDL3 window & user SoundSense XML pack.
