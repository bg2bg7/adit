# `@adit/sim-core` Rules (Pure Headless Fortress Simulation)

- **Allowed internal imports:** `@adit/raws` ONLY (root import, no deep subpaths).
- **Forbidden:** `class` declarations/expressions, `Math.random`, `Date`, `performance`, `setTimeout`/`setInterval`/`setImmediate`, `fetch`, `WebSocket`, `Worker`, `Bun`, `process`, `node:*`, `bun:*`, FS/network/sockets, SDL, UI.
- **Conventions:**
  - Plain data + `SharedArrayBuffer`-backed `TypedArray`s only. No class instances, closures, or circular references in `WorldState`.
  - Route ALL randomness through the seeded `Xoroshiro128**` PRNG stored inside `WorldState`.
  - Register new SoA columns via declarative `ColumnSpec` descriptors (`src/soa/schema.ts`) so SAB allocation, `hashWorld`, and TLV binary save/load stay auto-wired.
  - Keep `PlacementTable` and `ReservationTable` bijective; update `auditWorldInvariants` whenever adding new state invariants.
  - Use exhaustive `switch` with `assertNever` on all discriminated unions (`SimCommand`, `SimEvent`, `TileShape`, `JobStep`).
  - No `any`, no `!`, no `as unknown as`, no `@ts-ignore` / `biome-ignore`.
