# Adit Roadmap Overview & Post-Phase 8 Horizons (Phases 9–12)

> **Token Hygiene Rule (`AGENTS.md` Section 1):**
> Always load **only** `AGENTS.md`, `docs/00_CONTRACT.md`, `docs/HANDOFF.md`, and the **single active** `docs/PHASE_N_*.md` at session start. Do **not** load future phase specs into implementation sessions unless explicitly editing the contract.

---

## Phase Index

| Phase   | Spec Document                     | Focus                                                                               | Status             |
| :------ | :-------------------------------- | :---------------------------------------------------------------------------------- | :----------------- |
| Phase 1 | `docs/PHASE_1_CORE.md`            | Deterministic voxel core, `Xoroshiro128**`, `WalkableRegion`, mining, raws          | Complete           |
| Phase 2 | `docs/PHASE_2_FORT_AND_UI.md`     | Fortress loop, stockpiles/zones, `buildingplan`, SDL3 `18x18`/`9x18`, IPC           | Complete           |
| Phase 3 | `docs/PHASE_3_ENGINEERING_WAR.md` | Sparse fluids/temp, `LinkTable`, 4-zone armored combat, squads, hospitals           | Complete           |
| Phase 4 | `docs/PHASE_4_SOCIETY_ECONOMY.md` | Ledger economy, stress/thoughts, strange moods, social zones, livestock             | Complete           |
| Phase 5 | `docs/PHASE_5_CIV_WORLD.md`       | 40–80 node `civ-core`, treaties, outposts, rumors, 4-worker IPC, SoundSense         | Complete           |
| Phase 6 | `docs/PHASE_6_TACTICAL_AI.md`     | Squad Brain, `RelationTable`, sparse combat influence maps, fog-fair sieges         | **Planned (Next)** |
| Phase 7 | `docs/PHASE_7_VERTICAL_STACK.md`  | 96-Z vertical stack, Light/Heavy aquifers, self-healing blueprints, breach-and-seal | Planned            |
| Phase 8 | `docs/PHASE_8_GOVERNORS_ARENA.md` | `GovernorPlugin` harness, Hell-invasion bot, `farm.toml`, ASCII timelapse           | Planned            |

---

## Long-Term Roadmap (Post-Phase 8 Horizons)

> **CRITICAL DIRECTIVE FOR AGENTS & SUBAGENTS:**
> The horizons below (Phases 9–12) are **DO NOT IMPLEMENT** during Phases 1–8. They are documented here solely to define **architectural constraints** that must be preserved during Phases 1–8 so none of these future directions require an engine rewrite.

### Horizon A (Phase 9): `Adit-Bench` AI & Co-Evolution Arena

- **Future Scope:** O(1) copy-on-write snapshot branching for tree-search/RL rollouts; a 100-seed held-out unseen-seed gauntlet (scoring scripted bots, LLM JSON-RPC REPL agents, and neural governors); adversarial co-evolution pitting an evolving Siege Controller against fortress governors.
- **Design Constraints on Phases 1–8:**
  - Keep 100% of `sim-core` and `civ-core` state in flat, contiguous, copyable `TypedArray` buffers and plain JSON-serializable structs (no hidden closures, class instances, or module-level mutable singletons).
  - Never couple simulation advancement to wall-clock timers or SDL3 frame events.

### Horizon B (Phase 10): Post-Hell Endgame, Mechanical Power & Deep Politics

- **Future Scope:** Sparse mechanical power graphs (waterwheels, windmills, gears, rollers, minecarts); colonizing Hell as a playable endgame biome exporting Underworld goods to `civ-core`; institutional guild politics, labor strikes, and library research.
- **Design Constraints on Phases 1–8:**
  - Keep `LinkTable` (Phase 3) and `Zone` / `Guildhall` (Phase 4) extensible via discriminated unions rather than hardcoded boolean flags.
  - Ensure Hell (`Z 15 → 0`) uses the exact same `16x16x16` chunk, `WalkableRegion`, and `CavernBreached` machinery as upper layers rather than a special-cased map mode.

### Horizon C (Phase 11): Multi-Fortress & Asynchronous "Longturn" Regional Worlds

- **Future Scope:** Sequential legacy worlds (retiring Fort A as an active NPC hub on the regional graph, embarking Fort B nearby, or rescuing a fallen Fort A's exact saved 3D map); asynchronous multiplayer servers where 4–12 humans and/or AI governors run local 3D forts and sync daily/seasonal `BoundaryEvent` packets; all-AI 50-year regional ant farms.
- **Design Constraints on Phases 1–8:**
  - Strictly isolate `pkg/civ-core` from `pkg/sim-core`—communication MUST happen exclusively through serializable, timestamped `BoundaryEvent` payloads (`pkg/protocol`).
  - Never assume only one player fortress node can exist on the 40–80 node `civ-core` graph; key all fort-specific events by `SettlementId`.

### Horizon D (Phase 12): Selective Native Hot Kernels, Expedition Mode & Multi-Genre Engine

- **Future Scope:** Optional Rust/Zig `bun:ffi` kernels for inner loops (3D A*, sparse fluid solver, combat LOS) operating directly on `SharedArrayBuffer` pointers for 250+ dwarf forts or 50× RL throughput; a focused 5-unit Tactical Expedition Mode reusing the `18x18` renderer and 4-zone combat; total-conversion mod packs (sci-fi asteroid mining, paleolithic cave band, necromancer tower) driven purely by `pkg/raws` and tileset manifests.
- **Design Constraints on Phases 1–8:**
  - Keep `sim-core` hot-loop data layouts (`chunks`, `walkableRegions`, `tileFlags`, `liquidDepth`) in flat `SharedArrayBuffer`-backed `TypedArray`s with documented byte layouts so an FFI kernel can attach without changing game logic.
  - Never hardcode fantasy species, material names, or glyph indices inside `pkg/sim-core` or `pkg/client-sdl`—resolve everything through `pkg/raws` integer IDs and TOML visual manifests.
