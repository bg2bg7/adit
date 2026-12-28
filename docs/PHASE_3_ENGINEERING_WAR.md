# Phase 3: Fluids, Temperature, Mechanisms, Armored Combat & Hospitals

**Session Budget:** 1 Antigravity window (~5 hours).
**Prerequisite:** All Phase 2 Exit Gates passing.

---

## 1. Sparse Cellular Automata: Water, Magma & Temperature

- **0–7 Fluids on `ActiveChunkSet`:**
  - Implement water and magma flow (levels 0–7), basic U-bend pressure propagation, evaporation of depth-1 water, obsidian casting when water meets magma, and screw pumps.
  - Only chunks registered in `ActiveChunkSet` tick fluids; settled water/magma sleeps at zero CPU cost.
  - Wire fractional `N/7` fluid depth straight into Layer 2 of the SDL3 cell compositor.
- **Event-Driven `ActiveTempSet`:**
  - Avoid vanilla DF's per-item temperature jitter. Only tiles adjacent to magma, fire, or surface seasonal freeze-lines tick temperature.
  - Loose items inherit their host tile's temperature unless actively burning or melting.

---

## 2. Levers, Links & Traps

- **`LinkTable` (`TriggerId -> TargetId[]`):**
  - Support levers and pressure plates (configurable for unit weight / fluid depth) linked to drawbridges, floodgates, vertical bars, hatches, and weapon/cage traps.
  - Pulling a lever creates a standard job; upon completion, linked targets toggle after a deterministic mechanical delay and immediately update `tileFlags.blocksSight` and `WalkableRegion` connectivity.

---

## 3. 4-Zone Armored Combat, Military Squads & Hospitals

- **4-Zone Combat Model (Lethal Without Tissue Bloat):**
  - Track four hit zones per creature: `HEAD`, `TORSO`, `ARMS`, `LEGS`.
  - Resolve hits using weapon material hardness/edge vs. armor layer coverage and material tier.
  - Apply compact wound flags (`BLEEDING`, `FRACTURED`, `INFECTION_RISK`, `IMPAIRED_GRASP`, `IMPAIRED_STAND`) and emit `CombatEvent`s.
- **Military Squads & Uniforms:**
  - Create squads, assign schedules (`OFF_DUTY`, `TRAIN`, `STATION`, `KILL`), and equip material/item-type uniforms via the `ReservationTable` without deadlocking civilian crafting.
- **Hospital Loop:**
  - Hospital zone type + traction bench/bed/chest stocking (thread, cloth, splints, soap).
  - Medical labor jobs: diagnose, suture bleeding, set fractures, wash wounds with soap to clear `INFECTION_RISK`, and bring food/water to bedridden patients.

---

## 4. Tier-2 Industry Chains

- Add TOML raws and reactions for:
  - **Steel Chain:** Flux + fuel (charcoal/coke) + iron ore -> pig iron -> steel bars -> masterwork weapons/armor.
  - **Soap Chain:** Tallow + lye (from wood ash) -> soap bars (consumed by hospitals).
  - **Glass Chain:** Sand + fuel -> green/clear glass goods and windows.

---

## Hard Exit Gates (All Must Pass Before Phase 4)

1. **Fluid & Pump Dioramas:** Multi-z dioramas verify water/magma equalization, pump lifting across z-levels, floodgate sealing via lever, obsidian formation, and `ActiveChunkSet` returning to 0 active chunks once settled.
2. **WalkableRegion + Bridge Oracle Test:** Raising/lowering bridges and locking floodgates updates `WalkableRegion` and `blocksSight` in 100% agreement with the BFS oracle.
3. **Combat & Hospital Diorama:** An armored squad defeats an invader raid; a wounded dwarf (`BLEEDING` + `FRACTURED`) is carried to a stocked Hospital zone, sutured, washed with soap, and recovers cleanly with zero dangling reservations.
4. **Tick Budget Re-Check:** `bun run bench:fort` (updated with one flowing underground river) stays under **< 4.5 ms/tick**.
