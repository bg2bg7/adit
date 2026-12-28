# Phase 1: Workspace Guardrails, 3D Voxels, Mining & Save Parity

**Session Budget:** 1 Antigravity window (~5 hours).
**Scope:** Headless foundation only. No SDL3, no stockpiles/workshops, no civilization layer.

---

## 1. Monorepo Scaffold & Automated Guardrails

- Initialize Bun workspace monorepo with all 6 package directories (`pkg/raws`, `pkg/sim-core`, `pkg/civ-core`, `pkg/protocol`, `pkg/plugins-std`, `pkg/client-sdl`). Stub `civ-core`, `plugins-std`, and `client-sdl` with minimal valid exports.
- Configure `tsconfig.base.json` with all strict-plus flags from `AGENTS.md` and `biome.json` with `noExplicitAny` and `noNonNullAssertion` as errors.
- Implement a fast **AST / import boundary test** in `tests/boundaries.test.ts` that parses workspace imports and fails CI if:
  - Any package violates the 6-package DAG.
  - `pkg/sim-core` or `pkg/civ-core` references `Math.random`, `Date`, `performance.now`, `fs`, `node:fs`, or SDL.
- Define branded integer ID helpers (`UnitId`, `ItemId`, `JobId`, `MaterialId`, `ZoneId`, `TileIndex`) and `assertNever(x: never): never`.

---

## 2. `pkg/raws` — TOML Schema & Flat Registry

- Author minimal starter TOML raw definitions under `data/raws/`:
  - `materials.toml`: ~8 functional rock classes (Flux, Igneous, Sedimentary, Obsidian, Iron Ore, Coal, Clay, Soil) + basic wood/metals (`IRON`, `COPPER`, `BRONZE`, `WOOD`).
  - `items.toml`: `PICK`, `BOULDER`, `LOG`, `BAR`, `BLOCK`.
  - `creatures.toml`: `DWARF` with base movement speed and labor tags.
- Validate TOML at load time using a strict schema validator and compile into an immutable, integer-indexed `RawRegistry`.

---

## 3. `pkg/sim-core` — 3D Voxels, Regions & Mining Loop

- **Chunked SoA Grid:** Partition maps into `16x16x16` chunks backed by `SharedArrayBuffer`-allocated `TypedArray` columns:
  - `materialId` (`Uint16Array`)
  - `tileShape` (`Uint8Array`: `SOLID_WALL`, `FLOOR`, `OPEN_SPACE`, `RAMP_UP`, `STAIR_UP`, `STAIR_DOWN`, `STAIR_UP_DOWN`)
  - `liquidDepth` (`Uint8Array`, 0–7, reserved for Phase 3)
  - `designationFlags` (`Uint8Array`: `MINE`, `CHANNEL`, `STAIR_UP`, `STAIR_DOWN`, `STAIR_UP_DOWN`, `RAMP`)
  - `tileFlags` (`Uint8Array`: bitmask including `blocksSight`, `natural`, `smoothed`, `outside`)
  - `spatterFlag` (`Uint8Array`: `NONE | MUD | BLOOD | VOMIT`)
- **Incremental `WalkableRegion` Index:**
  - Maintain connected-component `regionId`s across 3D walkability transitions (adjacent floors, stairs, valid ramp-up/down links).
  - Update incrementally when tiles are mined, channeled, or constructed.
  - Index loose items by `(itemType, regionId)` for O(1) reachability pre-checks before A*.
- _*3D A* Pathfinding:_* Deterministic tie-breaking A* operating on chunk walkability + `regionId` pre-filter.
- **Bijective Relational Tables:**
  - `PlacementTable` (tile / container / unit exclusivity).
  - `ReservationTable` (`JobId <-> ResourceId` reciprocity).
- **Minimal Mining State Machine:**
  - Seeded `Xoroshiro128**` PRNG inside `WorldState`.
  - Units with `MINING` labor reserve an available reachable `PICK`, path to it, equip it, path adjacent to a designated tile, work for N ticks, update voxel geometry (including channeling down a z-level and dropping a fungible `BOULDER` stack), and cleanly release reservations on completion or cancellation.
- **Protocol Seam (`pkg/protocol`):** Define initial `Command` union (`DesignateBox`, `CancelDesignation`, `SpawnDebugEntity`), `TickEvent` union (`TileMined`, `JobCompleted`, `JobCancelled`), and `ReadonlyWorldView`.

---

## 4. Invariants, Dioramas & Binary Save/Load

- **`auditWorldInvariants(world)`:** Assert `PlacementTable` bijection, `ReservationTable` reciprocity, zero dead/idle unit reservations, solid-wall fluid/ramp validity, and fungible stack `count > 0`.
- **Multi-Z ASCII Diorama Harness:** Implement `loadDiorama(...)` test helper supporting stacked z-level ASCII slices, entity/item spawns, `dispatch(cmd)`, and `runTicks(n)` (automatically running `auditWorldInvariants` every tick).
- **Binary Save/Load & Deterministic Hash:** Implement `hashWorld(world)` (FNV-1a / xxHash over canonical buffers) and binary serialize/deserialize with magic bytes + `schemaVersion`.

---

## 5. Hard Exit Gates (All Must Pass Before Phase 2)

1. `bun run typecheck` and `bun run lint` pass with zero warnings/errors.
2. Boundary test rejects injected illegal imports and `Math.random` inside `sim-core`.
3. **Oracle Differential Test:** 200+ randomized dig/wall mutations on a multi-z test grid prove incremental `WalkableRegion` matches a brute-force 3D BFS reference oracle 100%.
4. **Mining Diorama Suite:** Multi-z dioramas pass for horizontal mining, stair carving, ramp traversal, channeling into open space, tool acquisition, and job cancellation with zero reservation leaks.
5. **Deterministic Replay & Save Parity:** 1,000-tick randomized valid command sequence yields identical `hashWorld` across two fresh runs, AND saving at tick 500, reloading, and stepping to tick 1,000 yields the exact same hash.
