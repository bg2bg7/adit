# Adit — Permanent Architectural Contract (`00_CONTRACT.md`)

This document defines the immutable cross-phase boundaries for **Adit**. All active development phases (Phases 1–12) and post-Phase 12 horizons (`docs/LONG_TERM_ROADMAP.md`) build on these invariants.

---

## 1. Design Envelope & Core Defaults

- **Target Scale:** Compact embarks (`64x64x64` to `96x96x128`, ~1.18M voxels) with **40–60 dwarves** as the primary optimization target.
- **Aesthetic:** Opinionated square ASCII default (`18x18` CLA-inspired map grid + `9x18` rectangular UI text font), with optional data-driven graphical tile overrides loaded from user directories.
- **Control Philosophy:** Keyboard-only first-class UX with trivial mouse-to-cursor/key mapping.
- **Masterwork & Post-0.47 QoL Defaults (Baked into Core):**
  1. **Consolidated Raws:** ~8 functional rock classes (Flux, Igneous, Sedimentary, Obsidian, plus distinct ores) rather than 50+ redundant stone types.
  2. **Native Fungible Stacks:** Raw materials (boulders, logs, bars, blocks, seeds, booze) stack by `(materialId, itemType)` as one item entity with a `count` field.
  3. **Single Cavern Layer (Phases 1–6 MVP) -> Compact 96-Z Progression Stack (Phase 7+):** Phases 1–6 use one subterranean cavern layer; Phase 7 expands verticality to a 6-chunk 96-Z stack (Surface -> Aquifer -> Upper Caves -> 2 Caverns -> Shallow Magma -> dormant Hell) gated by `tileFlags.isRevealed` so unbreached layers consume zero CPU ticks.
  4. **Abstracted Vermin & Lightweight Spatter:** Vermin are spoilage/cat counters, not pathing entities. Surface spatter is at most a single decaying `uint8` tile flag (`NONE | MUD | BLOOD | VOMIT`); no per-item or per-body-part contaminant bloat.
  5. **Clean Wear:** Omit clothing wear in MVP; if added later, tattered items auto-unclaim and recycle cleanly.
  6. **v50+ Ergonomics:** Zones decoupled from furniture (with room flood-fill), auto-suspended building plans (`buildingplan` / `suspendmanager` behavior), resizable tile-set stockpiles, native `workflow` stock-condition work orders, and hybrid labor (skill-prioritized defaults + specialist lock + built-in `Tab` Therapist matrix).

---

## 2. Six-Package Workspace DAG

```text
pkg/raws  (leaf: TOML schemas -> immutable flat integer registries)
   ▲
   ├── pkg/sim-core   (pure headless 3D fortress state machine)
   ├── pkg/civ-core   (pure headless 40-80 node regional graph)
   │       ▲
   │       └── pkg/protocol  (Native DFHack seam: Commands, Events, ReadonlyViews, IPC)
   │               ▲
   │               ├── pkg/plugins-std  (quickfort, autolabor, prospect, etc.)
   │               └── pkg/client-sdl   (SDL3 dual-grid renderer, modal keyboard UI)
```

| Package           | Responsibility                                                                                              | Allowed Internal Imports                                 | Forbidden                                                     |
| ----------------- | ----------------------------------------------------------------------------------------------------------- | -------------------------------------------------------- | ------------------------------------------------------------- |
| `pkg/raws`        | TOML schema validation & compilation into immutable flat registries                                         | None                                                     | State, SDL, FS writes                                         |
| `pkg/sim-core`    | 3D chunks, SoA entities, pathing, fluids, needs, combat, economy, `step(world, cmds)`                       | `pkg/raws`                                               | `Math.random`, `Date`, FS, sockets, SDL, UI                   |
| `pkg/civ-core`    | Planar world graph, daily economy/siege/treaty/rumor sim, promoted VIPs                                     | `pkg/raws`                                               | `Math.random`, `Date`, FS, sockets, SDL, `sim-core` internals |
| `pkg/protocol`    | `Command` & `TickEvent` unions, `ReadonlyWorldView` queries, plugin hook runner, local Unix socket JSON-RPC | `pkg/raws`, read-only types from `sim-core` & `civ-core` | SDL, direct mutation of sim stores                            |
| `pkg/plugins-std` | First-party DFHack tools strictly consuming `pkg/protocol`                                                  | `pkg/protocol`, `pkg/raws`                               | Private `sim-core`/`civ-core` internals, SDL                  |
| `pkg/client-sdl`  | SDL3 window, `18x18`+`9x18` renderer, modal keyboard UI, audio event bridge                                 | `pkg/protocol`, `pkg/raws`                               | Private `sim-core`/`civ-core` internals                       |

---

## 3. The Native DFHack Bus (`pkg/protocol`)

Treat `pkg/client-sdl`, in-process `pkg/plugins-std`, and external CLI tools (`adit-ctl` over Unix socket JSON-RPC) as **peer clients** of one protocol:

- **Mutations via `Command` only:** Every action (`DesignateMineBox`, `AddWorkOrder`, `SetUnitLabor`, `ApplyBlueprint`, `SetTreasuryPolicy`, `ProposeTreaty`, etc.) is a validated, serializable `Command` routed into the deterministic tick input queue.
- **Inspection via `ReadonlyWorldView`:** Queries (`findFreeItemsByTag`, `prospectStrata`, `listIdleUnits`, `getRegionKnowledge`) expose read-only snapshots/views.
- **Deterministic Plugin Hooks:** In-process plugins subscribe to tick intervals (e.g., every 50 ticks) or typed `TickEvent` emissions and return `Command[]` that enter the standard command log—preserving deterministic replays.

---

## 4. Plain-Data State, Invariants & Serialization

- **Plain Data Only:** `WorldState` and `CivWorldState` contain only plain structs and `TypedArray` buffers (backed by `SharedArrayBuffer` where shared with renderers/workers). No class instances, closures, or circular references.
- **Bijective Relational Tables:**
  - `PlacementTable`: Every item exists in **exactly one** location (on a tile, inside a container, or held/equipped by a unit).
  - `ReservationTable`: Bidirectional mapping (`JobId <-> ResourceId`) for tools, materials, tiles, and workshop slots. Dead/cancelled units hold zero reservations.
  - `RelationTable` (Phase 6+): Persistent standing coordination orders (`ESCORT`, `WATCH_AND_ALERT`, `SUPPLY_FEED`, `BUDDY_PAIR`, `CLEAR_BEHIND`, `RELIEVE_SHIFT`) between units, zone-roles, and squads; auto-cleaned on death/exile and verified by `auditWorldInvariants(world)`.
- **Post-Tick Invariant Auditor:** `auditWorldInvariants(world)` verifies spatial bijection, reservation reciprocity, and voxel consistency (solid walls hold 0 liquid depth; ramp tops match upper-z flags).
- **Binary Save Header:** All save files start with a magic header + `schemaVersion: uint32` + compressed binary payload (e.g., MessagePack/custom binary + Zstd) + deterministic world hash.

---

## 5. Coarse Multi-Threading Contract (4 Dedicated Threads)

Do **not** introduce fine-grained intra-tick locks or shared-memory mutation inside `sim-core`. Use coarse pipeline isolation:

1. **Main Thread (`client-sdl`):** 60 Hz SDL3 draw loop + modal keyboard input. Reads double-buffered `SharedArrayBuffer` snapshots; pushes player `Command`s into a lock-free ring buffer.
2. **Fortress Worker (`sim-core`):** Single writer to authoritative `WorldState` + in-process plugin hooks; publishes render/UI snapshots at tick end.
3. **Macro World Worker (`civ-core`):** Runs once per in-game day (~1,200 fort ticks); exchanges small deterministic boundary events (`CaravanArrived`, `SiegeSpawned`, `MigrantsDispatched`, `ExpeditionReturned`, `EnvoyTreatyProposed`) via `postMessage`.
4. **Persistence / IPC Worker:** Handles Zstd autosave compression, world/embark generation, Legends queries, and external Unix socket JSON-RPC with zero frame stutter.

---

## 6. Forward-Compatibility Guardrails (Phases 9–12 & Post-Phase 12 Horizons)

Enforce these constraints during Phases 9–12 without loading `docs/LONG_TERM_ROADMAP.md`:

1. **O(1) Snapshot Branching Ready (Horizon A):** Keep 100% of `sim-core` and `civ-core` state in flat, contiguous, copyable `TypedArray` buffers and plain JSON-serializable structs; never couple tick advancement to wall-clock timers or SDL3 frames.
2. **Unified Chunk & Discriminated-Union Extensibility (Horizon B):** Keep `LinkTable`, `RelationTable`, and `Zone` extensible via discriminated unions; Hell (`Z 15 → 0`) and caverns must use standard `16x16x16` chunks, `WalkableRegion`, and breach events—no special-cased map modes.
3. **Multi-Fort Boundary Isolation (Horizon C):** `sim-core` and `civ-core` communicate exclusively via timestamped serializable `pkg/protocol` boundary payloads keyed by node/`SettlementId` (never assume only one fortress node exists).
4. **FFI-Ready SAB Layouts & Pure Raw IDs (Horizon D):** Keep hot-loop arrays (`chunks`, `regions`, `tileFlags`, `liquidDepth`) in `SharedArrayBuffer`-backed `TypedArray`s and resolve all creatures, materials, items, and glyphs via `pkg/raws` integer IDs and TOML manifests.
5. **Strict 1×1 Unit Occupancy:** Keep all creatures, pack animals, and megabeasts strictly `1×1` in `PlacementTable` and `WalkableRegion`; no 2×2 units or 3×3 wagons (express scale via high mass/knockback and `3×3` AoE attacks).
6. **Genre-Agnostic Seams (Zero Premature Abstraction):** Keep `tileFlags` physical (`blocksSight`, `blocksMovement`, `airtight`, `conductsPower`), represent `civ-core` seasonal edge passability as generic `availabilityMask` + `transitCost`, and support an optional `canMove3D` capability bit in A\*.
7. **Module Extraction Protocol (Multi-Game Monorepo Expansion):** Sibling packages under `games/*` may never import each other; extract into `engine/*` or `sim/*` only when a second game needs it (after `/plan` and `/grill-me`); require byte-for-byte golden replay world-hash parity preserving per-subsystem `Xoroshiro128**` PRNG streams, branded integer ID tie-breaking, and integer/fixed-point math order.
