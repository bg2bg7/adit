# Phase 6: Tactical Military AI, Agent Relations & Fog-Fair Sieges

**Session Budget:** 1–2 Antigravity windows.
**Prerequisite:** All Phase 5 Exit Gates passing.
**Contract Compliance:** Single-writer deterministic `pkg/sim-core`, plain-data `TypedArray` state, zero unseeded randomness, all UI/AI actions routed through `pkg/protocol` `Command` payloads.

**Goal:** Replace naive per-unit aggro and blind trap-corridor marching with a two-tier tactical AI and composable agent-to-agent coordination primitives for both human players and AI governors.

---

## 1. Two-Tier Command ("Squad Brain")

- **Squad Tactical Controller:** Runs at a coarse cadence (every 10–50 sim ticks, scaled by the squad leader's _Military Tactics_ skill) and assigns tethered roles to squad members.
- **Explicit Engagement Leashes:**
  - `HOLD_LINE` (0-tile leash): Hold assigned formation tile; only strike adjacent foes or fire ranged weapons.
  - `DEFEND_ZONE` (e.g., 4-tile leash): Counter-charge threats inside the perimeter, then snap back to formation.
  - `SKIRMISH` / `PURSUE`: Kite melee foes or chase routing units.
- **Role-Aware Formation Slots & Focus Fire:** Project local formations anchored to waypoints/choke points (heavy melee front, polearms/ranged rear, wounded rotated back). Assign coordinated focus-fire targets to maximize enemy firepower removed per unit time.
- **Doctrine-Driven Dwarves:**
  - **Automated Wounded Extraction:** When a squadmate suffers a `BLEEDING` or `FRACTURED` wound, the nearest unengaged ally triggers a `DragToSafety` micro-task behind the shield line.
  - **Fatigue & Casualty Rotation:** Support squad reserve policies (e.g., rotate out when stamina drops or multiple squadmates are wounded).

---

## 2. First-Class `RelationTable` (Agent Coordination Primitives)

- Centralize persistent standing orders between units, roles, and squads in a compact `RelationTable` inside `pkg/sim-core/src/tables/relations.ts` (validated and auto-cleaned on death/exile by `auditWorldInvariants`), exposed identically via `pkg/protocol` commands and the keyboard UI (`r` Relations modal + `k` Look tether highlights).
- **Shift-Resilient Targets:** Support both `{ kind: "UNIT", unitId }` and `{ kind: "ROLE_IN_ZONE", labor, zMin, zMax }` targets so escorts and haulers automatically hand off when dwarves rotate shifts.
- **Core Composable Primitives:**
  - `ESCORT`: Soldier stays within `leashTiles` of a miner/mason/noble, switches to `DEFEND_ZONE` around the principal on contact, and optionally wakes an `alertSquad` (with optional physical warhorn requirement for cross-Z alerts).
  - `WATCH_AND_ALERT`: Sentry triggers `RALLY_TO_ACTOR`, `HOLD_NEAREST_CHOKE`, or `SOUND_BURROW_ALARM` for a linked squad upon spotting hostiles, breaches, or wounded allies.
  - `SUPPLY_FEED`: Dedicated hauler feeds stone blocks, bolts, or bandages directly to an active mason or fortification squad.
  - `BUDDY_PAIR`: Mutual `DragToSafety` extraction priority between two soldiers.
  - `CLEAR_BEHIND`: Hauler trails an active miner/woodcutter to clear debris immediately.
  - `RELIEVE_SHIFT`: Automatic fatigue handoff between two units holding a post or lever.

---

## 3. Sparse Combat Influence Maps

- Compute a combat-only tactical grid strictly over `16x16x16` chunks containing active fighters every ~20 ticks:
  - **Danger Layer:** Enemy melee reach and ranged LOS arcs (reusing `TileFlag.BLOCKS_SIGHT`).
  - **Support Layer:** Allied melee reach and friendly firing lanes.
  - **Per-Faction Hazard Memory:** Records tiles where a faction has _actually witnessed_ an ally hit by a trap, drawbridge, or fortification firing slit.
- **Tactical Outcomes:** Ranged units naturally step back from approaching melee and favor fortifications/high ground; melee units avoid suiciding solo into heavily outnumbered 1-tile choke points.

---

## 4. Fog-Fair, Objective-Driven Siege Controller

- **4-Phase Siege Loop:**
  1. **Scout & Probe:** Advance fast skirmishers; the main host only updates its Hazard Memory from surviving scouts or lost-contact tiles.
  2. **Counter-Play & Siege Tools:** Avoid known killboxes; depending on `civ-core` tech/equipment vectors, deploy shield-wall advances, sappers (digging through soil/outer walls), ladders/ramps, or battering rams.
  3. **Cohesive Morale & Fighting Retreats:** Track squad morale (leader survival, casualty rate, wounds); broken squads retreat cohesively toward map edges with loot/VIPs rather than scattering deeper into the fort.
  4. **Non-Binary Objectives:** Support raids targeting surface pastures, trade depots, specific promoted VIPs, or caravan blockades so sealing the front bridge carries a strategic cost.

---

## Hard Exit Gates (All Must Pass Before Phase 7)

1. **Choke-Point Siege Diorama:** A 10-dwarf `HOLD_LINE` shield-and-crossbow squad holds a 2-tile choke point, extracts wounded allies via `DragToSafety`, and defeats or forces a cohesive retreat from a 20-goblin sapper siege within **`< 4 ms/tick`**.
2. **Escort & Alert Diorama:** An `ESCORT` soldier guarding a cavern miner detects a hostile, shields the fleeing miner, and wakes a standby squad to intercept.
3. **Invariant, Replay & Save Parity:** `auditWorldInvariants` auto-cleans `RelationTable` entries on death/exile, and deterministic replay + TLV save/reload (`SIM_SCHEMA_VERSION = 5`) produce identical `hashWorld` values.
