# Adit — Session Handoff (`HANDOFF.md`)

> **Cap this file at ~80 lines.** Update at the end of every 5-hour Antigravity session so the next session cold-starts cleanly with minimal token burn.

---

## Current Status

- **Active Phase:** `Phase 2A (docs/PHASE_2_FORT_AND_UI.md)` — Ready to start
- **Last Completed Milestone:** Phase 1 complete (`docs/PHASE_1_CORE.md` — all 5 Hard Exit Gates passing)
- **Branch / Commit:** `main` (pushed to `origin`)

## Passing Checks & Exit Gates

- [x] `bun run typecheck` (strict-plus TS 5.9.x across all 6 workspaces)
- [x] `bun run lint` (Biome 2.6.x, zero errors/warnings/infos)
- [x] `bun test` (13 tests / 5 files: AST boundaries + negative injections, raws parity, 260-mutation 3D BFS oracle, multi-z mining/channeling dioramas, 1,000-tick replay & tick-500 binary save/reload parity)
- [ ] `bun run bench:fort` (Phase 2+: target < 4.0 ms/tick)

## Guardrails & Architectural Seams Established

- **6-Package DAG (unchanged from `00_CONTRACT.md`):** `@adit/raws` -> `@adit/{sim-core,civ-core}` -> `@adit/protocol` (`import type` only, hides `WorldState`) -> `@adit/{plugins-std,client-sdl}`.
- **Defense-in-Depth:** `tests/boundaries.test.ts` (TS AST DAG/determinism/plain-data/no-cast/no-suppression checks), per-package `pkg/*/AGENTS.md`, `.agents/hooks.json` `Stop` gate, `.githooks/pre-commit`, and `.github/workflows/ci.yml`.
- **Declarative SoA Schema:** `pkg/sim-core/src/soa/schema.ts` `ColumnSpec` descriptors drive `SharedArrayBuffer` allocation, `hashWorld`, and TLV binary save/load automatically.
- **Core Tables:** `PlacementTable` (bijective + O(1) free-item `(itemTypeId, regionId)` index), `ReservationTable` (reciprocal `JobId <-> ResourceId`), `RegionIndex` (incremental multi-frontier BFS splits + merges).
- **Binary Saves:** `"ADIT"` magic + `schemaVersion: u32` + 64-bit FNV-1a hash + TLV column sections (verified against tick-500 reload + corruption rejection).

## Intentional Contract Amendments (If Any)

- None.

## Next Concrete Tasks (Start Here Next Session — Phase 2A)

1. Read `AGENTS.md`, `docs/00_CONTRACT.md`, `docs/HANDOFF.md`, and `docs/PHASE_2_FORT_AND_UI.md` only.
2. Add Phase 2 TOML raws (`workshops.toml`, `reactions.toml`, plants/booze/furniture) in `data/raws/` & `pkg/raws`.
3. Extend `pkg/sim-core` via `ColumnSpec` for tile-set stockpiles, workshops/reactions, `workflow` work orders, zones (with room flood-fill oracle test), auto-suspended `buildingplan`, hybrid labor + needs, and seeded embark terrain generator.
4. Implement `pkg/plugins-std` (`quickfort`, `autolabor`, `prospect`) strictly against `@adit/protocol`, plus Unix socket JSON-RPC IPC + `adit-ctl` CLI.
5. Add `bun run bench:fort` (`64x64x64`, 45 dwarves, 150 active jobs, 500 ticks, target < 4.0 ms/tick).

## Known Pitfalls / Open Notes

- Keep `typescript` pinned to `^5.9.3` (TS 7.x native binary lacks the JS AST API used by `tests/boundaries.test.ts`).
- `biome.json` sets `complexity.useLiteralKeys: "off"` because `tsconfig.base.json` enables `noPropertyAccessFromIndexSignature: true`.
- `pkg/client-sdl/src/ffi.ts` is the sole allowlisted path for `as unknown as` casts when adding Phase 2B `bun:ffi` SDL3 bindings.
- Note: `.agents/scripts/stop-verify.sh` runs `bun run check` on every normal turn stop (`NO_TOOL_CALL`).
- Do not copy external DF tileset PNGs or Bay12 raw files into the repo; keep defaults clean-room.
