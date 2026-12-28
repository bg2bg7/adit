# Adit — Session Handoff (`HANDOFF.md`)

> **Cap this file at ~80 lines.** Update at the end of every 5-hour Antigravity session so the next session cold-starts cleanly with minimal token burn.

---

## Current Status

- **Active Phase:** `Phase 3 (docs/PHASE_3_ENGINEERING_WAR.md)` — Ready to start
- **Last Completed Milestone:** Phase 2A + 2B complete (`docs/PHASE_2_FORT_AND_UI.md` — all Hard Exit Gates passing)
- **Branch / Commit:** `main` (Phase 2A + 2B committed)

## Passing Checks & Exit Gates

- [x] `bun run typecheck` (strict-plus TS 5.9.x across all 6 workspaces + `scripts/`)
- [x] `bun run lint` (Biome 2.6.x, zero errors/warnings/infos across 82 files)
- [x] `bun test` (30 tests / 11 files, 1,066 assertions: AST boundaries + negative injections, raws parity, 250-mutation 3D BFS oracle, 150-topology room flood-fill oracle, embark generator + aquifer, Phase 2A fortress loop, 1,000-tick replay & save/reload parity, plugins + Unix socket IPC + `adit-ctl`, client-sdl PNG/atlas/compositor/UI/Therapist/mouse, 3-thread worker Zstd autosave stutter & parity)
- [x] `bun run bench:fort` (`64x64x64`, 45 dwarves, 500 ticks: **0.881 ms/tick avg**, p95 **1.274 ms/tick**, budget < 4.0 ms/tick)

## Guardrails & Architectural Seams Established

- **6-Package DAG (unchanged from `00_CONTRACT.md`):** `@adit/raws` -> `@adit/{sim-core,civ-core}` -> `@adit/protocol` (`import type` only, hides `WorldState`) -> `@adit/{plugins-std,client-sdl}`.
- **Phase 2 Raws:** 5 TOML files (`materials`, `items`, `creatures`, `workshops`, `reactions`) byte-synced with `pkg/raws/src/starter.ts`. 9 labors with bitmasks & indices, workshops/farms/furniture, and `GOBLIN_RAIDER`.
- **Phase 2A `sim-core` (`SIM_SCHEMA_VERSION = 2`):** `StockpileStore`, `ZoneStore` (overlapping + bounded 4-connected `floodFillRoom`), unified `BuildingStore` (`buildingplan` auto-suspend/unsuspend), `WorkOrderStore` (`workflow` stock conditions), split-on-pickup/merge-on-drop hauling, hybrid labor + specialist lock, needs preemption, melee raids, generation-stamped flat TypedArray `PathScratch` A*, deterministic `generateEmbarkWorld`.
- **Native DFHack Bus & Plugins:** Expanded `ReadonlyWorldView` + exhaustive `validateCommand`, NDJSON Unix socket JSON-RPC (`pkg/protocol/src/ipc.ts` + `scripts/adit-ctl.ts`), lock-free SPSC `CommandRingBuffer` + `DoubleBufferedSnapshot` (`pkg/protocol/src/worker-bus.ts`), `quickfort` / `autolabor` / `prospect` in `@adit/plugins-std`.
- **Milestone 2B `client-sdl` & Workers:** Pure-TS RGBA PNG codec + clean-room `18x18` CP437 & `9x18` UI atlases in `data/assets/`, external tileset loader (`F5` hot-reload), 5-layer `FrameInstanceBuilder` (15-z depth dim, `1px` cliff contours, `N/7` fluids, `2x2` pips, ghosts, `20x20` Z-Watch PiP), `FilterableList`, 0.47 verbs, `Tab` Therapist matrix, mouse mapping, lazy `libSDL3.so.0` FFI in `pkg/client-sdl/src/ffi.ts` + `HeadlessRenderBackend`, and 3-thread `scripts/workers/{fortress,persistence}-worker.ts` with Zstd `"ADIZ"` saves + `scripts/adit.ts`.

## Intentional Contract Amendments (If Any)

- None.

## Next Concrete Tasks (Start Here Next Session — Phase 3)

1. Read `AGENTS.md`, `docs/00_CONTRACT.md`, `docs/HANDOFF.md`, and `docs/PHASE_3_ENGINEERING_WAR.md` only.
2. Add bounded-radius cellular automata water/magma + pressure solver, bridges/floodgates/levers, and mechanics/traps.
3. Upgrade basic melee raid to 4-zone armored combat, squads, training/patrol orders, and tactical wounds/spatter.
4. Keep `bun run bench:fort` < 4.0 ms/tick and preserve full TLV save/reload + replay hash parity.

## Known Pitfalls / Open Notes

- Keep `typescript` pinned to `^5.9.3` (TS 7.x native binary lacks the JS AST API used by `tests/boundaries.test.ts`).
- `biome.json` sets `complexity.useLiteralKeys: "off"` because `tsconfig.base.json` enables `noPropertyAccessFromIndexSignature: true`.
- `pkg/client-sdl/src/ffi.ts` is the sole allowlisted path for `as unknown as` casts (`bun:ffi` SDL3 bindings). `libSDL3.so.0` is not in Ubuntu 24.04 apt, so VM tests use `HeadlessRenderBackend`.
- In `deserializeWorld`, copy slices into aligned `Uint8Array` buffers before creating `Uint32Array` views (Bun Zstd decompress can return unaligned `byteOffset`).
- `.agents/scripts/stop-verify.sh` runs `bun run check` on every normal turn stop (`NO_TOOL_CALL`).
- Do not copy external DF tileset PNGs or Bay12 raw files into the repo; keep defaults clean-room.
