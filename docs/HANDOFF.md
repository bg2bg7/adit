# Adit — Session Handoff (`HANDOFF.md`)

> **Cap this file at ~80 lines.** Update at the end of every 5-hour Antigravity session so the next session cold-starts cleanly with minimal token burn.

---

## Current Status

- **Active Phase:** `Phase 5 (docs/PHASE_5_CIV_WORLD.md)` — Ready to start
- **Last Completed Milestone:** Phase 4 complete (`docs/PHASE_4_SOCIETY_ECONOMY.md` — all 3 Hard Exit Gates + tick budget passing)
- **Branch / Commit:** `main` (Phase 4 merged from `phase-4/society-economy`)

## Passing Checks & Exit Gates

- [x] `bun run typecheck` (strict-plus TS 5.9.x across all 6 workspaces + `scripts/`)
- [x] `bun run lint` (Biome 2.6.x, zero errors/warnings/infos across 93 files)
- [x] `bun test` (47 tests / 16 files, 1,556 assertions: all Phase 1–3 suites + Phase 4 Gate 1 `economy-year` 100,800-tick 1-year stability/auto-activation/Treasury UI, Gate 2 `society-moods` strange mood diorama & social/pasture chains, Gate 3 400-tick replay & tick-200 `ADIT_WORLD_V4` save/reload parity)
- [x] `bun run bench:fort` (`64x64x64`, 45 dwarves + flowing underground river across 4 chunks, 500 ticks: **1.301 ms/tick avg**, p95 **2.175 ms/tick**, budget < 4.5 ms/tick)

## Guardrails & Architectural Seams Established

- **6-Package DAG (unchanged from `00_CONTRACT.md`):** `@adit/raws` -> `@adit/{sim-core,civ-core}` -> `@adit/protocol` (`import type` only, hides `WorldState`) -> `@adit/{plugins-std,client-sdl}`.
- **Phase 4 Raws & Registry:** Added `"GEM"` `MaterialClass`; appended 11 items (`COIN`, `ROAST`, `FINE_TUNIC`, `CRAFT_GOOD`, `ROUGH_GEM`, `CUT_GEM`, `ARTIFACT`, `MILK_BUCKET`, `WOOL_FLEECE`, `EGG`, `STATUE`), 7 materials (`SILVER`, `GOLD`, `EMERALD`, `MILK`, `WOOL`, `EGG_MAT`, `ROAST_MEAT`), 3 livestock creatures (`SHEEP`, `COW`, `POULTRY`), 4 workshops/furniture (`CRAFTSDWARF`, `JEWELER`, `CLOTHIER`, `STATUE_BUILDING`), and 7 reactions (`MINT_COINS`, `COOK_LAVISH_ROAST`, `SPIN_WOOL_CLOTH`, `SEW_FINE_TUNIC`, `MAKE_STONE_CRAFT`, `MAKE_STATUE`, `CUT_GEMS`). Kept 12 labors. Byte-synced with `pkg/raws/src/starter.ts`.
- **Phase 4 `sim-core` (`SIM_SCHEMA_VERSION = 4`, `ADIT_WORLD_V4`):**
  - **Ledger Internal Economy (`economy.ts`, `sim.ts`):** Pure ledger currency (`wallet`, `fortressTreasury`, `zones.columns.rent`), milestone auto-activation (`autoActivateMinPop: 25` + 2 workshops), 4 anti-trap rules: zero coin-hauling (`COIN` vault reserves minted straight to `ZoneRole.TREASURY`), free communal food/drink/barracks floor vs paid market tier (with 10-credit rent buffer in `SHOP_LUXURY`), weekly vacancy-adjusted rent clearing with luxury upgrade pass & evictions/re-leasing, strict `FOR_EXPORT`/`MELT`/`MILITARY_STOCK` isolation, and weekly noble/soldier stipends.
  - **Thoughts & Strange Moods (`moods.ts`, `combat.ts`):** Fixed-capacity 8-slot decaying thought ring buffer (`ThoughtKind`), stress & mood tracking (`COMBAT_TRAUMA`, `WITNESSED_DEATH`, dining/housing/luxury/tavern/temple/guild/artifact thoughts), strange mood artifact crafting (`ItemQuality.ARTIFACT = 5`, named `ArtifactEntry`, `ArtifactCreated`, `fortressRenown`) using standard `ReservationTable` rules.
  - **Social Zones & Livestock (`zones.ts`, `sim.ts`):** Extended `ZoneRole` `6..11` (`TREASURY`, `MARKET`, `TAVERN`, `TEMPLE`, `GUILDHALL`, `PASTURE`). Tavern serves paid/free rounds; Temple relieves worship/stress; Guildhall shares craft skill aura every 100 ticks; `UnitFaction.LIVESTOCK` grazes in `PASTURE` and produces `WOOL_FLEECE`/`MILK_BUCKET`/`EGG` daily.
  - **Persistence, Protocol & SDL3 Client:** TLV sections `ECONOMY=19`, `THOUGHTS_AND_MOODS=20`; `protocol` adds `EconomySnapshot`/`ArtifactSnapshot`/`ThoughtSnapshot`, 5 new commands (`SetEconomyPolicy`, `SetZoneRent`, `SetItemStockFlags`, `AssignNobleRole`, `TriggerStrangeMood`), `initialRent`, 14 debug kinds, and zone roles `1..11`; `worker-bus` carries `economy` & `artifactCount`; `client-sdl` adds full-window `TREASURY` screen (`e`), zone tints `6..11`, and livestock rendering.

## Intentional Contract Amendments (If Any)

- None.

## Next Concrete Tasks (Start Here Next Session — Phase 5)

1. Read `AGENTS.md`, `docs/00_CONTRACT.md`, `docs/HANDOFF.md`, and `docs/PHASE_5_CIV_WORLD.md` only.
2. Connect Phase 4's `fortressRenown`, `ZoneRole.TAVERN` arrival point, `COIN` Vault Reserves, and `FOR_EXPORT` tags to `civ-core` macro civilization layer strictly through `pkg/protocol`.
3. Preserve `SIM_SCHEMA_VERSION` TLV save/reload + deterministic replay parity and `bun run bench:fort` budget.

## Known Pitfalls / Open Notes

- `MECHANISM`, `SWORD`, `CAGE`, armor, `CRAFT_GOOD`, `FINE_TUNIC`, `ARTIFACT`, `STATUE` have `maxStack = 1`; spawn individually in tests.
- `DRAWBRIDGE` uses `activeState=0` (lowered/`BRIDGE_FLOOR`) and `1` (raised/`BLOCKS_SIGHT`); `FLOODGATE`/`VERTICAL_BARS` use `0` (closed)/`1` (open); `DOOR_BUILDING` uses `0` (unlocked)/`1` (locked).
- `loadDiorama.dispatch()` queues commands until `h.runTicks()` runs; do not mix with raw `stepWorld(h.world, [])` without flushing first.
- Keep `typescript` pinned to `^5.9.3` (TS 7.x lacks the JS AST API used by `tests/boundaries.test.ts`).
- `biome.json` sets `complexity.useLiteralKeys: "off"` because `tsconfig.base.json` enables `noPropertyAccessFromIndexSignature: true`.
- `pkg/client-sdl/src/ffi.ts` is the sole allowlisted path for `as unknown as` casts (`bun:ffi` SDL3 bindings).
- In `deserializeWorld`, copy slices into aligned `Uint8Array` buffers before creating typed-array views.
- `.agents/scripts/stop-verify.sh` runs `bun run check` on every normal turn stop (`NO_TOOL_CALL`).
- Do not copy external DF tileset PNGs or Bay12 raw files into the repo; keep defaults clean-room.
