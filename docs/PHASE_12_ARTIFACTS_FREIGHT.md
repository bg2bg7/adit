# Phase 12: Reproducible Ant-Farm Artifacts & Abstracted Freight

**Prerequisite:** All Phase 11 Exit Gates passing.
**Contract Compliance:** Single-writer deterministic `pkg/sim-core`, plain-data `TypedArray` state, zero unseeded randomness, strict 1×1 unit occupancy, and all UI/AI actions routed through `pkg/protocol` `Command` payloads (see `docs/00_CONTRACT.md`).

**Goal:** Polish the shareable, deterministic ant-farm artifact format (including structured chronicle extraction and branching) and add optional high-throughput underground freight.

---

## 1. Reproducible Ant-Farm Artifacts & Chronicle Export

- **Self-Contained `farm.toml` Artifacts:** Treat any autonomous fortress run as a portable, reproducible artifact pinned by `engine_commit`, `raws_hash`, `world_seed`, `embark_size`, `governor` (script entry + optional weights hash), `stop_tick`, and `season_hashes`.
- **Deterministic Chronicle Extraction:** Provide a headless CLI pass (`adit arena chronicle farm.toml`) that scores `TickEvent`s (`CavernBreached`, `ArtifactCreated`, `UnitDied`, `SiegeSpawned`, `BreachSealed`, `RentCleared`) plus periodic wealth/population deltas to emit a compact, verifiable JSON chronicle of major beats with exact `(tick, x, y, z)` coordinates and `UnitId`s.
- **Branching & Side-by-Side Comparison:** Support branching any `farm.toml` at an arbitrary checkpoint tick to swap governors or policies (`adit arena branch farm.toml --at-tick=<t> --governor=<entry>`) and diffing survival curves, wealth, and architectural metrics deterministically.

---

## 2. Abstracted Point-to-Point Minecart Routes (Optional Endgame Freight)

- Designate a continuous track polyline between a **Loading Bay** and **Unloading Bay**, assign a cart, and set a single item filter.
- Move carts deterministically along the validated graph polyline at a fixed speed (or powered roller speed) with zero momentum/derailment physics—making high-throughput underground freight trivial for both players and AI governors.

---

## Hard Exit Gates (Final Phase 12 Readiness)

1. `adit arena chronicle farm.toml` deterministically reproduces a verified Hell-invasion `farm.toml` run with identical `season_hashes` and outputs a valid, coordinate-verified JSON event chronicle.
2. Point-to-point minecart route test moves bulk ore/blocks across a multi-chunk polyline with zero pathing or reservation deadlocks.
