# Phase 9: Bulk Logistics Overhaul & Core "Game Feel"

**Prerequisite:** All Phase 8 Exit Gates passing.
**Contract Compliance:** Single-writer deterministic `pkg/sim-core`, plain-data `TypedArray` state, zero unseeded randomness, strict 1×1 unit occupancy, and all UI/AI actions routed through `pkg/protocol` `Command` payloads (see `docs/00_CONTRACT.md`).

**Goal:** Eliminate Dwarf Fortress's hauling micro-bottlenecks (no quantum stockpile exploits needed) and add high-signal diagnostics, social clarity, and camera/time UX.

---

## 1. Bulk Material Logistics

- **Quantity-Based Stack Hauling:** Haulers reserve and split off a weight-budgeted slice of a fungible `(materialId, itemType, count)` stack (e.g., 4–6 stone blocks or 1 boulder per trip) and merge on drop.
- **Non-Blocking Partial Reservations:** Track `reservedCount` per stack in `ReservationTable` so multiple masons and haulers can draw from the same 50-block stockpile tile simultaneously without canceling jobs.
- **General-Purpose Wheelbarrows & Handcarts:** Treat carts as standard reservable tools (not stockpile-locked furniture). Any bulk haul exceeding a distance threshold (e.g., 15 tiles) can reserve an idle cart for batch pickup (15–25 blocks or 3 boulders) and multi-drop.
- **Auto-Generated Construction Staging Tiles:** Stamping a declarative `WANT_WALL`/`WANT_OPEN` blueprint with `> 10` construction tiles automatically places a temporary **Staging Tile** at its entry. Haulers/carts bulk-deliver blocks there; skilled masons stay on-site. Leftover blocks revert to normal stock upon completion.
- **First-Class Vertical Logistics (96-Z Stack):**
  - **Gravity Chutes (Downward):** `1×1` Chute Inlet + open vertical shaft + Receiving Hopper for instant, zero-injury downward bulk transfer.
  - **Winch Hoists / Dumbwaiters (Upward):** `1×1` vertical shaft with a crank at the top; loads a crate of ~20 blocks and raises it across Z-levels in ~30 ticks.
- **Declarative Stock Targets (`DesiredCount`):** Allow stockpiles and Staging Tiles to declare a pull threshold (e.g., _"Keep 30 stone blocks here"_) topped up automatically via distance-weighted local-first hauling.

---

## 2. High-Signal "Game Feel" Systems

- **Deterministic "Why Is This Stalled?" Diagnostics:** Hovering any stalled job, workshop, or blueprint tile in `k` (Look) mode prints a single deterministic root cause from `WalkableRegion`/`ReservationTable` (e.g., `[STALLED: No reachable IRON_BAR in Region #4 (12 exist in unlinked Region #9)]`).
- **Compact High-Signal Social Graph:** Cap each dwarf to immediate family, 2–4 close friends, 1–2 rivals, and active `RelationTable` partners (`BUDDY_PAIR`, squadmates) so grief and rescues are meaningful without N² relationship bloat.
- **Calendar Rhythm:** Anchor each year with Seasonal Festivals (1-day Tavern/Temple stress-clearing gathering), spring snowmelt flow spikes, autumn trade-contract settlements, and quarterly treasury/rent audits.
- **Camera-Linked Event Ticker & Smart Time Controls:** Every entry in the `9×18` sidebar event ticker carries `(x, y, z, entityId)`; pressing `Enter` snaps the camera and highlights the actor. Support rule-based speed policies (e.g., hard pause on hostile `CavernBreached`, `0.25×` speed in squad combat, deduplicated job-cancel counters).

---

## Hard Exit Gates (All Must Pass Before Phase 10)

1. Bulk-hauling benchmark proves a 100-tile `WANT_WALL` fortification builds ≥ 3× faster via Staging Tiles + carts + Winch Hoists with zero `ReservationTable` deadlocks.
2. `k` (Look) diagnostics accurately report unreachable-region, missing-input, and reserved-stock stalls in headless tests.
