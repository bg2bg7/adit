# `@adit/plugins-std` Rules (First-Party Protocol Plugins)

- **Allowed internal imports:** `@adit/protocol` and `@adit/raws` ONLY (root imports, no deep subpaths).
- **Forbidden:** `@adit/sim-core`, `@adit/civ-core`, SDL, direct state mutation.
- **Conventions:**
  - Treat plugins as peer clients of `@adit/protocol`.
  - Plugin hooks subscribe to tick intervals or `TickEvent`s, inspect via `ReadonlyWorldView`, and return serializable `Command[]` so replays stay deterministic.
  - No `any`, no `!`, no `as unknown as`, no `@ts-ignore` / `biome-ignore`.
