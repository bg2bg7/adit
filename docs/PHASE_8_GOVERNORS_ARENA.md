# Phase 8: Autonomous Governors, Hell-Invasion Bot & Reproducible Ant Farms

**Session Budget:** 1–2 Antigravity windows.
**Prerequisite:** All Phase 7 Exit Gates passing.
**Contract Compliance:** Single-writer deterministic `pkg/sim-core`, plain-data `TypedArray` state, zero unseeded randomness, all UI/AI actions routed through `pkg/protocol` `Command` payloads.

**Goal:** Turn Adit's deterministic `pkg/protocol` bus into a zero-friction arena for scripted governors, hybrid neural/RL policies, and shareable reproducible "dwarf ant farm" timelapses—culminating in a reference scripted agent capable of beating the game by invading Hell.

---

## 1. Autonomous Governor Plugin Harness

- Define a `GovernorPlugin` interface inside `pkg/protocol` identical to a player/DFHack client, ticking at configurable macro intervals (e.g., every 100–500 ticks) to emit high-level `Command[]` (blueprint stamps, work-order adjustments, `RelationTable` escorts, Phase 4 wage/tax policy, squad doctrines, caravan trades).
- Support both **pure scripted governors** (distinct fortress archetypes: _Paranoid Bunker_, _Strip-Mining Boomtown_, _Luxury Trade Hub_) and **external neural/RL policies** via the local IPC JSON-RPC socket or in-process ONNX/WASM inference.
- Expose compact, flat `Float32Array` observation vectors for bounded RL/neuroevolution sub-environments (Phase 6 squad skirmish arena, Phase 5 60-node `civ-core` diplomacy tournaments).

---

## 2. The "Hell-Invasion" Reference Scripted Agent

- Build a flagship scripted `GovernorPlugin` that plays Adit end-to-end strictly through `pkg/protocol` (zero cheats or direct state reads):
  1. Establishes a dry surface/hillside starter camp and food/booze loop.
  2. Pierces the aquifer band and expands downward via declarative self-healing blueprints paired with `ESCORT` + `BREACH_GUARD` squads.
  3. Reaches the shallow magma sea, stands up a steel-armored military, breaches a spire into Hell (`Z 15 → 0`), and establishes a fortified beachhead.

---

## 3. Reproducible Ant Farm Manifest (`farm.toml`) & Timelapse Renderer

- Support a lightweight declarative manifest to reproduce, share, and branch any autonomous fortress run (`engine_commit`, `raws_hash`, `world_seed`, `embark_size`, `governor`, `stop_tick`, `season_hashes`).
- Provide CLI runners (`adit arena run farm.toml`, `adit arena compare farmA.toml farmB.toml`) and a headless ASCII timelapse exporter (`adit render-timelapse farm.toml --z=<level> --every=<ticks> --out=<file>`) reusing `pkg/client-sdl`'s `FrameInstanceBuilder`.

---

## Hard Exit Gates (Final Expansion Readiness)

1. **Reproducible Governor Arena:** Two distinct autonomous governors run for 1 in-game year on the same seed via `adit arena compare` with 100% reproducible `season_hashes` and clean `18x18` ASCII timelapse export.
2. **Start-to-Hell Reference Run:** The flagship scripted governor completes a full start-to-Hell invasion run on at least 3 verified reference seeds headlessly.
