# `@adit/civ-core` Rules (Pure Headless Civilization Simulation)

- **Allowed internal imports:** `@adit/raws` ONLY (root import, no deep subpaths).
- **Forbidden:** `@adit/sim-core`, `class` declarations/expressions, `Math.random`, `Date`, `performance`, `setTimeout`/`setInterval`/`setImmediate`, `fetch`, `WebSocket`, `Worker`, `Bun`, `process`, `node:*`, `bun:*`, FS/network/sockets, SDL, UI.
- **Conventions:**
  - Plain data + `SharedArrayBuffer`-backed `TypedArray`s only. No class instances, closures, or circular references in `CivWorldState`.
  - Route ALL randomness through a seeded `Xoroshiro128**` PRNG stored inside state.
  - Exchange only small serializable boundary packets with `sim-core` via `@adit/protocol`.
  - No `any`, no `!`, no `as unknown as`, no `@ts-ignore` / `biome-ignore`.
