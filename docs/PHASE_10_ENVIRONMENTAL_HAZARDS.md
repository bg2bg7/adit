# Phase 10: Sparse Environmental & Physical Hazards

**Prerequisite:** All Phase 9 Exit Gates passing.
**Contract Compliance:** Single-writer deterministic `pkg/sim-core`, plain-data `TypedArray` state, zero unseeded randomness, strict 1×1 unit occupancy, and all UI/AI actions routed through `pkg/protocol` `Command` payloads (see `docs/00_CONTRACT.md`).

**Goal:** Leverage `16×16×16` `ActiveChunkSet` chunks, `ActiveTempSet`, and `WalkableRegion` compartments to add telegraphed, zero-idle-CPU subterranean hazards with architectural counterplay.

---

## 1. Buoyant Mine Gases & Ventilation

- Add a sparse `gasType` + `gasDensity` `Uint8Array` channel ticking strictly inside `ActiveChunkSet` using a data-driven `DIFFUSE_3D` rule:
  - **Firedamp (Methane):** Seeps from coal/sedimentary seams, rises to ceiling pockets, and ignites from forges/sparks into a concussive blast wave.
  - **Chokedamp (CO₂) & Magma Fumes:** Sinks into deep blind shafts and unvented smelters, suffocating dwarves unless vented via chimneys or screw-pump blowers.
  - **Oxygen-Starved Fires:** Sealing a burning room behind airtight doors/floodgates smothers active fires.

---

## 2. Structural Roof Stress & Localized Cave-Ins

- **Event-Driven Span Checking:** Run a small local BFS (radius ~6–8 tiles) _only_ when `TileMined` fires to measure unsupported ceiling span against rock strength (soil/sedimentary requires timber props or masonry pillars; granite/obsidian spans wide vaults).
- **Telegraphed Failure:** Over-spanned ceilings enter a `STRESSED` state, emitting dust/creaking `TickEvent` warnings for 50–150 ticks before dropping a localized rockfall (`HEAD`/`TORSO` wounds). Knocking out load-bearing props can be weaponized tactically by players or enemy sappers.

---

## 3. Acoustics, Hydrostatic Pressure, Spores & Thermal Bleed

- **Event-Driven Acoustics:** Loud mining, blasting, and pumps emit a bounded attenuation wavefront (10–25 tiles through rock) that can wake predators or sappers in adjacent unrevealed caves/caverns before a breach.
- **Hydrostatic Head Pressure:** Track approximate vertical water/magma column height on active fluid chunks. High pressure against weak barriers (soil, wood, unbraced floodgates) triggers a `SEEPING` warning state before rupturing; spring snowmelt can flash-flood unsealed hillside entrances.
- **Compartment-Level Biological Hazards:** Breaching Cavern 1/2 releases buoyant fungal spores (countered by double-door airlocks, dry floors, and soap); corpses/waste in stagnant pools flag that connected fluid body as `FOUL` until boiled, brewed, or pump-filtered.
- **Conductive Thermal Gradients:** Allow `ActiveTempSet` heat to conduct 1–3 tiles through solid walls (creating magma thermal-bleed hazards and enabling geothermal under-floor heating for frozen biomes).

---

## Hard Exit Gates (All Must Pass Before Phase 11)

1. Dormant hazard chunks consume zero CPU ticks.
2. Diorama tests verify: (a) firedamp rises and vents out a chimney without igniting, (b) an over-spanned soil room telegraphs `STRESSED` and collapses unless propped, and (c) an airlock blocks cavern spore drift.
