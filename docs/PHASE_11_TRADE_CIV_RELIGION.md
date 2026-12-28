# Phase 11: Revamped Trade Zone, Active `civ-core` Growth & Structured Religion

**Prerequisite:** All Phase 10 Exit Gates passing.
**Contract Compliance:** Single-writer deterministic `pkg/sim-core`, plain-data `TypedArray` state, zero unseeded randomness, strict 1×1 unit occupancy, and all UI/AI actions routed through `pkg/protocol` `Command` payloads (see `docs/00_CONTRACT.md`).

**Goal:** Replace DF's clunky Trade Depot, flat regional trade, and incoherent procedural god soup with an active regional economic meta-game, intelligible orthopraxic faiths, and proportional justice.

---

## 1. Trade Zone & Standing Trade Contracts

- Replace the rigid `5×5` Trade Depot with a flexible **Trade Zone** linked to pre-staged `FOR_EXPORT` stockpiles (zero `q → g` rush hauling). Caravans arrive as `1×1` pack-animal trains.
- **Ledger-Backed Pricing:** Display exact buy/sell quotes derived from `civ-core` node prices, treaty modifiers, and the Broker's _Appraisal_ skill (passive modifier or brief 100-tick `SignManifest` job). Settle net differences in cash (`fortressTreasury`), credit, or barter via a dual-pane `FilterableList` UI (`t`).
- **Standing Trade Policies (`SetTradePolicy`):** Automate auto-export/auto-import thresholds with one-key approval (or atomic `ExecuteTradeManifest` for AI governors).
- **Binding Import Orders & Direct Citizen Shopping:** Post premium import contracts that incentivize neighboring `civ-core` nodes to source specific ores/goods; allow wealthy dwarves to buy exotic luxuries directly from visiting caravans (paying sales tax into `fortressTreasury`).

---

## 2. Tension-Seeded Worldgen & 4-Bucket Civilization Growth

- Replace slow multi-century loregen with `< 200 ms` **tension-seeded regional generation** (depleted Mountainhome, starving frontier mines, lowland breadbaskets, raider-choked passes).
- Give every `civ-core` node four `Int32Array` growth buckets: **Subsistence** (food/booze), **Industry** (picks/timber/ore/bars), **Luxury & Culture** (diverse crafts/gems/glass—with diminishing returns per category to kill rock-mug exploits), and **Infrastructure** (roads/fortifications).
- **True Input-Output Conservation & Active Meta-Game:** Supplying a frontier iron mine with picks and booze genuinely doubles its iron output. Support **Entrepôt / Transit Trade** (tolls on safe paved passes), multi-season **Mine-Sponsorship Contracts**, and **Direct Civic Investment** (upgrading allied walls, militias, or Guildhalls)—feeding back into wealthier/higher-skilled migrant waves and allied relief squads during sieges.

---

## 3. Orthopraxic Religion & Proportional Justice

- **Structured Pantheons (3–5 Core Aspects per Civ):** Replace random deity soup with coherent pillars (e.g., _The Forge_, _The Hearth_, _The Stone_, _The Vigil_); procedural generation varies names, myths, and sacred materials, never structural legibility.
- **Concrete Tenets & Shared Temples:** Each aspect hooks 2–3 enforceable behaviors into `TickEvent` (timely burial, honoring masterworks, hospitality/communal floor). A single **Temple Zone** houses altars for the pantheon (no shrine spam).
- **Functional Clergy & Tithe Economy:** Priests officiate funerals (clearing Stress Ledger grief), counsel stressed dwarves, and bless squads. Devout dwarves tithe from `walletByUnit` into an independent temple treasury. Reliquaries attract `civ-core` pilgrim caravans; desecration or Hell-cults trigger embargoes or crusades.
- **Proportional Justice & Counter-Espionage:** Resolve minor infractions via `walletByUnit` fines, wage garnishment, or penal hauling rather than absurd executions. Allow `civ-core` rivals to slip spies, artifact thieves, or saboteurs into Tavern visitors.

---

## Hard Exit Gates (All Must Pass Before Phase 12)

1. 5-year headless `civ-core` + fort simulation proves: (a) sponsoring a frontier mine visibly increases regional iron supply and upgrades a neighboring node's tier, (b) standing trade contracts execute without human clicks, and (c) unburied dead trigger _The Stone_ stress penalties cleared by a priest's funeral job.
