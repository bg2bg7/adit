# `@adit/raws` Rules (Leaf Package)

- **Allowed internal imports:** NONE. This is the leaf of the 6-package DAG.
- **Forbidden:** State mutation, filesystem writes, `node:*`, `bun:*`, SDL, sockets, timers, `Math.random`, `Date`, `performance.now`.
- **Conventions:**
  - Define and export branded integer IDs (`MaterialId`, `ItemTypeId`, `CreatureTypeId`, `UnitId`, `ItemId`, `JobId`, `ZoneId`, `TileIndex`, `NodeId`, `RegionId`) and `assertNever`.
  - All compiled registries and definitions MUST be immutable (`Object.freeze`) and integer-indexed (`0` reserved as `MAT_AIR` / `NO_*` sentinel).
  - Keep TOML parsing pure TypeScript (no runtime FS calls inside `pkg/raws`).
  - No `any`, no `!`, no `as unknown as`, no `@ts-ignore` / `biome-ignore`.
