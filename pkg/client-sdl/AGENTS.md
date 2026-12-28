# `@adit/client-sdl` Rules (SDL3 Dual-Grid Client)

- **Allowed internal imports:** `@adit/protocol` and `@adit/raws` ONLY (root imports, no deep subpaths).
- **Forbidden:** `@adit/sim-core`, `@adit/civ-core`, direct state mutation.
- **Conventions:**
  - Consume simulation state exclusively through `@adit/protocol` snapshots/`ReadonlyWorldView` and emit player actions exclusively as `Command` payloads.
  - Maintain the `18x18` square map grid + `9x18` rectangular UI font dual-grid contract.
  - Any `bun:ffi` double-cast (`as unknown as`) is strictly restricted to `pkg/client-sdl/src/ffi.ts`.
  - No `any`, no `!`, no `@ts-ignore` / `biome-ignore`.
