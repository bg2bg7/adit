# Phase 4: Ledger Internal Economy, Stress, Artifacts & Social Zones

**Session Budget:** 1 Antigravity window (~5 hours).
**Prerequisite:** All Phase 3 Exit Gates passing.

---

## 1. Fixed Old-School Internal Economy (Ledger-Based)

Restore the gameplay appeal of classic 40d's internal economy while structurally eliminating coin-hauling death spirals, static-price starvation, make-work exploits, and stockpile looting.

### State & Data Model (Inside `pkg/sim-core`)

- `walletByUnit: Int32Array` (per-unit credit balance).
- `fortressTreasury: number` (central fort reserve).
- `rentByZone: Int32Array` (weekly clearing rent for private bedroom zones).
- `economyPolicy`: `{ enabled: boolean; wageByLaborTier: Record<LaborTier, number>; salesTaxBps: number; rentTaxBps: number; nobleStipend: number; soldierStipend: number }`.
- **Activation:** Opt-in toggle or triggered automatically at configurable fortress milestones (e.g., population >= 25 and basic industry active).

### Four Anti-Trap Rules

1. **Pure Ledger Currency:** All wages, rent, taxes, and domestic purchases settle on `walletByUnit` and `fortressTreasury`. Minting copper/silver/gold coins produces **Vault Reserve** stacks stored in a Treasury zone (backing currency value, paying foreign caravans, and granting morale)—dwarves NEVER haul pocket change to buy a drink.
2. **Free Subsistence, Monetized Comfort & Status:**
   - _Communal Floor (Free):_ Raw staples, basic booze, and shared barracks/dorm beds are always free so skilled cooks/masons never cause starvation or eviction spirals.
   - _Market Tier (Paid):_ Private bedroom suites, prepared roasts, fine clothing, crafts, tavern rounds, and luxury goods cost currency and drive high-tier positive thoughts.
3. **Weekly Vacancy-Adjusted Rent Clearing:**
   - On the weekly tick, vacant private bedrooms automatically reduce rent (e.g., `-10%`, floored at a nominal minimum) until occupied; oversubscribed quality tiers gently tick upward.
4. **Strict Tag Isolation & Stipends:**
   - Domestic shopping jobs (`ShopForLuxury` at a Market zone) are strictly forbidden from reserving items tagged `FOR_EXPORT`, `MELT`, or `MILITARY_STOCK`.
   - Nobles and active soldiers receive a weekly **state stipend** from `fortressTreasury` rather than taking items for free.
   - Expose a clean keyboard `Treasury` screen in `pkg/client-sdl` to inspect wealth distribution, vacancies, and adjust wages/taxes/stipends.

---

## 2. Stress Ledger & Strange Moods

- **Bounded Thought Ledger:** Each dwarf stores a fixed-capacity ring buffer of decaying `ThoughtEvent`s (housing quality, dining, luxury purchase, combat trauma, unmet need) computing a legible mood/stress score.
- **Strange Moods & Artifacts:**
  - Eligible dwarves occasionally claim an unreserved workshop, request 2–3 raw material tags via standard `ReservationTable` rules, and craft a named **Artifact** (masterwork+ quality multiplier).
  - Emits an `ArtifactCreated` `TickEvent` that increases fortress renown (consumed by `civ-core` in Phase 5).

---

## 3. Social Zones & Lightweight Livestock

- **Social Zones (Reuse `Zone` Primitive):**
  - **Tavern:** Serves paid/free rounds, boosts social needs, and acts as the Phase 5 arrival point for travelers, mercenaries, and rumor packets.
  - **Temple:** Worship need satisfaction and stress recovery.
  - **Guildhall:** Periodic skill-sharing aura among same-craft dwarves (especially valuable for 40–60 dwarf forts).
- **Lightweight Grazing Pastures:**
  - Pasture zone type where domesticated animals (sheep, cows, poultry) graze and tick milk, wool, and egg production on a simple daily counter—no complex genetics, vermin, or heavy pathing overhead.

---

## Hard Exit Gates (All Must Pass Before Phase 5)

1. **1-Year Economy Stability Test:** A 1-year headless simulation with the ledger economy enabled shows:
   - Zero coin-hauling jobs generated.
   - Zero starvation caused by food pricing (communal floor holds).
   - Vacant luxury bedrooms converge to affordable rents and fill automatically.
   - Zero `FOR_EXPORT`, `MELT`, or `MILITARY_STOCK` items claimed by domestic shoppers.
2. **Strange Mood Diorama:** A moody dwarf claims a workshop, gathers tagged materials, crafts a named Artifact, emits `ArtifactCreated`, and cleanly releases the workshop.
3. **Invariant & Replay Parity:** All Phase 1–3 tests + `auditWorldInvariants` + binary save/reload hash tests pass with the new economy and zone state included.
