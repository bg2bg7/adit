# `@adit/protocol` Rules (Native DFHack Bus Seam)

- **Allowed internal imports:** `@adit/raws` (value/type), plus **type-only** imports (`import type` / `export type`) from `@adit/sim-core` and `@adit/civ-core`.
- **Forbidden:** Value imports or value re-exports from `@adit/sim-core` or `@adit/civ-core`; re-exporting `WorldState`, `CivWorldState`, `stepWorld`, or `stepCiv`; SDL; mutating simulation state directly.
- **Conventions:**
  - All mutations MUST flow through validated, serializable `Command` payloads routed to the deterministic tick queue.
  - All reads MUST flow through immutable `ReadonlyWorldView` query interfaces.
  - Keep runtime validation (`validateCommand`) in strict sync with the `Command` union.
  - No `any`, no `!`, no `as unknown as`, no `@ts-ignore` / `biome-ignore`.
