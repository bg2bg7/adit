# Phase 5: 40–80 Node Civilization Layer, Diplomacy, Outposts & LNP Ecosystem

**Session Budget:** 1–2 Antigravity windows (split cleanly at Milestone 5A: `pkg/civ-core` Worker + Boundary Events, and Milestone 5B: `c` Map UI, Treaties, Outposts & LNP Tools).
**Prerequisite:** All Phase 4 Exit Gates passing.

---

## Milestone 5A — `pkg/civ-core` Planar Graph & Deterministic Boundary Bus

### 1. Zero-Overhead Planar Graph Architecture

- Run `pkg/civ-core` on its own dedicated **Macro World Worker**, ticking **once per in-game day** (~1,200 fortress ticks) with seeded `Xoroshiro128**` PRNG.
- **Graph Model (40–80 Nodes):**
  - Nodes: Mountainhomes, human towns, elven groves, goblin pits, ruins, mountain passes, river ports, and the player's fortress (`FortressNode`).
  - Edges: Weighted by travel days, terrain hazard, road upgrade level, and winter impassability.
  - Flat `TypedArray` vectors per node for aggregate counters (`pop`, `garrison`, `ironStock`, `grainStock`, `timberStock`, `unrest`, `priceIndex[commodity]`).
- **Promoted VIP Table (~150–300 Entities World-Wide):**
  - Instantiate full named character structs only for faction rulers, generals, master smiths, high priests, and anyone who visits or departs the player's fortress.
  - When a promoted general leads a siege onto the local map, they materialize with their exact gear, scars, and history; rank-and-file troops spawn procedurally from the faction's current equipment vector.

### 2. Conservation-of-Resources Economy, Logistics & Diplomacy

- **Material-Constrained Sieges & Interdiction:**
  - Hostile nodes must mine/raid ore, smelt weapons, and march army packets along graph edges. Burning a supply camp or cutting a bridge node degrades army gear or forces retreat.
- **Dynamic Regional Price Clearing & Supply Shocks:**
  - Dumping 400 masterwork stone mugs crashes mug prices across connected market nodes; regional famines spike grain prices and trigger refugee waves.
  - Couples with Phase 4's domestic fortress demand (wealthy dwarves wanting silk/exotic booze shapes incoming caravan manifests).
- **Civ-4-Style Inspectable Treaties & ROI AI:**
  - Explicit pacts: `OpenTrade`, `MutualDefense`, `TimberQuota`, `TributeDemand`, `SafePassage`.
  - Faction leaders evaluate treaties and wars using legible ROI utility scores with visible attitude breakdowns (`+4 Supplied Steel During War`, `-6 Felled Sacred Grove`).
- **Physical Rumor Propagation:**
  - Every world event creates a dated rumor packet carried along edges by caravans, scouts, and tavern visitors. The player's knowledge graph stores last-known node state + staleness timestamp.

### 3. Deterministic Boundary Events (`civ-core` <-> `sim-core`)

- Exchange tiny serializable boundary packets at map-edge arrival ticks:
  - `civ -> sim`: `CaravanArrived`, `SiegeSpawned`, `MigrantsDispatched`, `ExpeditionReturned`, `EnvoyTreatyProposed`, `TavernVisitorArrived`, `RumorPacketDelivered`.
  - `sim -> civ`: `CaravanDeparted` (with exported goods), `RaidOutcome`, `ArtifactRenownBoost`, `ExpeditionDispatched`, `OutpostFounded`, `TreatyDecision`, `DomesticDemandSignal`.

---

## Milestone 5B — Regional UI, Outposts & Classic LNP Ecosystem

### 4. Keyboard-First Regional Map (`c` Screen) & Envoy UI

- **ASCII Regional Graph View (`c`):** Renders nodes, roads, terrain edges, and fog-of-war staleness tags (_"Oakenford — Pop ~320, Peaceful [Report: 2 seasons old]"_) inside the `18x18`/`9x18` SDL3 client.
- **Envoy & Treaty Modal:** Displays transparent attitude modifiers, active treaties, and available diplomatic actions.
- **Vassal Outposts & Overworld Engineering:**
  - Dispatch dwarves, tools, and supplies to establish abstract specialized vassal nodes (logging camp, wheat grange, saltworks, canyon watchtower) ticking on the daily macro loop with scheduled supply wagons.
  - Invest stone blocks and labor squads into permanent overworld upgrades: all-weather stone highways (cut travel hazard), canals, and beacon towers (3-day early siege warning + army composition readout).

### 5. Multi-Fort Shared Worlds & LNP-Style Ecosystem Tools

- **Sequential Shared-World Saves:** Save `CivWorldState` independently from local fort voxels so retiring Fort A turns it into an automated trade/steel-export node for Fort B on the same regional graph (keeping the boundary packet schema clean for future async Longturn multiplayer).
- **Live Legends Query:** Query structured world/fort history live via the Persistence/IPC Worker without closing Fortress Mode.
- **SoundSense Event Bridge:** Optional audio adapter subscribing to typed `TickEvent` streams, with a lightweight XML pack loader compatible with classic community SoundSense-style audio definitions.

---

## Hard Exit Gates (Final Release Readiness)

1. **Supply-Shock & Siege-Interdiction Tests:** Headless `civ-core` tests prove (a) flooding a market crashes connected regional prices, and (b) interdicting a goblin pit's iron/charcoal supply degrades its arriving siege equipment vector.
2. **Fog-of-War Staleness Test:** A distant town conquered in `civ-core` remains shown as "Peaceful [Stale]" to the player until a caravan, scout, or tavern visitor physically delivers the rumor packet.
3. **End-to-End Boundary Determinism:** Running `sim-core` + `civ-core` together for 1 full in-game year produces identical combined hashes across replay and mid-year save/reload.
4. **Zero FPS Regression:** Enabling `civ-core` on its dedicated Worker adds **< 0.1 ms** to local fortress tick times and keeps SDL3 UI locked at 60 FPS.
