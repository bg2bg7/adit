# Phase 9: Early-Game Playability, Bulk Logistics & Core "Game Feel"

**Prerequisite:** All Phase 8 Exit Gates passing (plus Windows x64 SDL3 release build `v0.1.0-alpha.2`).
**Contract Compliance:** Single-writer deterministic `pkg/sim-core`, plain-data `TypedArray` state, zero unseeded randomness, strict 1×1 unit occupancy, and all UI/AI actions routed through `pkg/protocol` `Command` payloads (see `docs/00_CONTRACT.md`).

**Goal:** Close the early-game Dwarf Fortress playability gaps first (**Slice 9.0 — Ready**), then eliminate hauling micro-bottlenecks and add high-signal diagnostics, social clarity, and camera/time UX (**Slices 9.1–9.3 — Deferred / Do Not Implement Yet**).

---

## Slice 9.0 — Early-Game Playability & DF Muscle-Memory (**READY — NEXT TO IMPLEMENT**)

1. **Embark Camera & At-a-Glance HUD:**
   - Center the initial fortress camera (`camX`, `camY`, `camZ`) on the embark crew (`centerX, centerY, baseSurfaceZ`) so the starting dwarves and supplies are immediately on-screen.
   - Add **Calendar (`Season, Day, Year`)** and quick-glance **Drink / Food / Wood / Stone** stock counters to the `9×18` sidebar.
   - Add a **scrolling Announcement ticker** and full **`a` (Announcements)** log for strikes, job cancellations, thirst/hunger warnings, migrants, caravans, and breaches.
2. **Workshop Recipe Picker (`q`), Work Order Creator (`j`), & Building Placement Ghosts:**
   - Upgrade `QUERY` (`q`) to display the workshop’s active job queue and let the player choose any valid reaction for that workshop (e.g., Bed, Door, Table, Chair, Barrel, Bin, Pick, Axe) instead of auto-queuing only the first reaction.
   - Add **Create Work Order (`j-m`)** inside the `JOBS` screen so players can queue recurring/batched orders from the UI.
   - Render a live green/red **`3×3` footprint validity ghost** under the cursor in `BUILD` mode before confirming placement.
3. **Instant DF Designation Chords & Woodcutting (`d-t`):**
   - Support direct single-key chords in `DESIGNATE` mode (`d-d` Mine, `d-h` Channel, `d-u` Up Stair, `d-j` Down Stair, `d-i` Up/Down Stair, `d-r` Ramp, `d-s` Smooth, `d-x` Cancel) in addition to list navigation.
   - Replace loose starter surface logs in `embark.ts` with **choppable standing trees**, a **`d-t` Chop Trees** designation + woodcutting labor/axe support, and **`d-p` Gather Plants** for wild surface shrubs.
4. **Dwarf Identity, Live Task Status & Tile Stack Inspection (`u` / `k`):**
   - Generate deterministic seeded dwarf names and visible professions/titles.
   - Expose each dwarf’s **current job/action**, **hunger/thirst/sleep/stress bars**, and **recent thoughts/moods** in `u` (Units) and `k` (Look).
   - Allow cycling through multiple items, units, and buildings sharing the same tile in `k` (Look).
5. **Embark Wagon & Starter Livestock:**
   - Spawn a deconstructable wooden **Embark Wagon** at the starting clearing alongside starter pasture livestock (`SHEEP`, `POULTRY`) from existing `creatures.toml` raws.

---

## Slice 9.1 — Bulk Material Logistics (**DEFERRED — DO NOT IMPLEMENT YET**)

- **Quantity-Based Stack Hauling:** Haulers reserve and split off a weight-budgeted slice of a fungible `(materialId, itemType, count)` stack (e.g., 4–6 stone blocks or 1 boulder per trip) and merge on drop.
- **Non-Blocking Partial Reservations:** Track `reservedCount` per stack in `ReservationTable` so multiple masons and haulers can draw from the same 50-block stockpile tile simultaneously without canceling jobs.
- **General-Purpose Wheelbarrows & Handcarts:** Treat carts as standard reservable tools (not stockpile-locked furniture). Any bulk haul exceeding a distance threshold (e.g., 15 tiles) can reserve an idle cart for batch pickup (15–25 blocks or 3 boulders) and multi-drop.
- **Auto-Generated Construction Staging Tiles:** Stamping a declarative `WANT_WALL`/`WANT_OPEN` blueprint with `> 10` construction tiles automatically places a temporary **Staging Tile** at its entry. Haulers/carts bulk-deliver blocks there; skilled masons stay on-site. Leftover blocks revert to normal stock upon completion.
- **First-Class Vertical Logistics (96-Z Stack):**
  - **Gravity Chutes (Downward):** `1×1` Chute Inlet + open vertical shaft + Receiving Hopper for instant, zero-injury downward bulk transfer.
  - **Winch Hoists / Dumbwaiters (Upward):** `1×1` vertical shaft with a crank at the top; loads a crate of ~20 blocks and raises it across Z-levels in ~30 ticks.
- **Declarative Stock Targets (`DesiredCount`):** Allow stockpiles and Staging Tiles to declare a pull threshold (e.g., _"Keep 30 stone blocks here"_) topped up automatically via distance-weighted local-first hauling.

---

## Slice 9.2 — High-Signal "Game Feel" Systems (**DEFERRED — DO NOT IMPLEMENT YET**)

- **Deterministic "Why Is This Stalled?" Diagnostics:** Hovering any stalled job, workshop, or blueprint tile in `k` (Look) mode prints a single deterministic root cause from `WalkableRegion`/`ReservationTable` (e.g., `[STALLED: No reachable IRON_BAR in Region #4 (12 exist in unlinked Region #9)]`).
- **Compact High-Signal Social Graph:** Cap each dwarf to immediate family, 2–4 close friends, 1–2 rivals, and active `RelationTable` partners (`BUDDY_PAIR`, squadmates) so grief and rescues are meaningful without N² relationship bloat.
- **Calendar Rhythm:** Anchor each year with Seasonal Festivals (1-day Tavern/Temple stress-clearing gathering), spring snowmelt flow spikes, autumn trade-contract settlements, and quarterly treasury/rent audits.
- **Camera-Linked Event Ticker & Smart Time Controls:** Every entry in the `9×18` sidebar event ticker carries `(x, y, z, entityId)`; pressing `Enter` snaps the camera and highlights the actor. Support rule-based speed policies (e.g., hard pause on hostile `CavernBreached`, `0.25×` speed in squad combat, deduplicated job-cancel counters).

---

## Slice 9.3 — First-Hour Atmosphere & Embark Polish (**DEFERRED — DO NOT IMPLEMENT YET**)

- **Interactive World-Map Embark Site Picker:** Preview the generated `civ-core` regional graph before embarking and pick a site by biome, elevation, brook/river, aquifer presence, and neighboring factions.
- **Surface Wildlife & Weather:** Wandering neutral surface fauna plus lightweight seasonal rain/snow visual overlays.
- **SDL3 Audio Output Bridge:** Wire the existing `SoundSense` XML rule engine (`pkg/client-sdl/src/soundsense.ts`) to an SDL3 audio stream for playback of user-provided sound packs.

---

## Hard Exit Gates (All Must Pass Before Phase 10)

1. **Slice 9.0 Gate:** Fresh embark centers on the starting crew + wagon + livestock, displays Season/Day + core stocks + announcements, supports `d-d`/`d-t` chords and tree chopping, lets players pick workshop recipes (`q`) and add work orders (`j`), and shows dwarf names/jobs/needs in `u` and `k` with full determinism and save/reload parity.
2. **Slice 9.1 Gate:** Bulk-hauling benchmark proves a 100-tile `WANT_WALL` fortification builds ≥ 3× faster via Staging Tiles + carts + Winch Hoists with zero `ReservationTable` deadlocks.
3. **Slice 9.2 Gate:** `k` (Look) diagnostics accurately report unreachable-region, missing-input, and reserved-stock stalls in headless tests.
