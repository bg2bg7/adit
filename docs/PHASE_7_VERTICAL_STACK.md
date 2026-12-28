# Phase 7: The 96-Z Vertical Stack, Aquifers, Declarative Blueprints & Breach-and-Seal

**Session Budget:** 1–2 Antigravity windows.
**Prerequisite:** All Phase 6 Exit Gates passing.
**Contract Compliance:** Single-writer deterministic `pkg/sim-core`, plain-data `TypedArray` state, zero unseeded randomness, all UI/AI actions routed through `pkg/protocol` `Command` payloads.

**Goal:** Overhaul embark verticality into a dense, dangerous 96-Z-level progression stack (surface -> aquifer -> Minecraft-style upper caves -> 2 caverns -> shallow magma -> Hell) paired with self-healing modular blueprints and automated breach defense.

---

## 1. Compact 96-Z-Level Stack (6 Chunks Tall)

| Z-Band        | Layer                   | Generation & Mechanics                                                                                                                                                                     |
| :------------ | :---------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Z 95 → 80** | **Surface & Hills**     | 2D heightmap, brook, trees, pastures; starter camp zone.                                                                                                                                   |
| **Z 79 → 76** | **Aquifer Water Table** | 2–4 Z-level soil-to-stone transition band gating deep expansion.                                                                                                                           |
| **Z 75 → 48** | **Upper Crust & Caves** | 3D Perlin worms ("spaghetti") + small 3D noise pockets ("cheese") with exposed ore veins and small ambush packs. Filter out isolated pockets `< 12` tiles to prevent region fragmentation. |
| **Z 47 → 36** | **Cavern Layer 1**      | Broad open cavern, fungal floor, subterranean timber, shallow pools.                                                                                                                       |
| **Z 35 → 24** | **Cavern Layer 2**      | Deeper jagged mineral cavern, chasms, rare ores, megabeasts.                                                                                                                               |
| **Z 23 → 16** | **Shallow Magma Sea**   | 4–6 Z magma basin pierced by high-value ore spires.                                                                                                                                        |
| **Z 15 → 0**  | **Hell (Underworld)**   | Vaulted expanse sealed beneath the magma crust; **100% dormant** until breached.                                                                                                           |

- **Unrevealed Dormancy (`tileFlags.isRevealed`):** Unrevealed caves, caverns, and Hell perform zero AI, fluid, or lighting ticks until exposed by mining or scout LOS.

---

## 2. First-Class Light & Heavy Aquifers

- Store a 2-bit aquifer flag (`AQUIFER_NONE | AQUIFER_LIGHT | AQUIFER_HEAVY`) in chunk tile flags.
- **Dormant Until Breached:** Aquifer tiles enter `ActiveChunkSet` only when adjacent to an exposed `FLOOR` or `OPEN_SPACE` tile, and auto-sleep once sealed by constructed walls/smoothed stone or when adjacent tiles reach `liquidDepth == 7`.
- **Light vs. Heavy:** Light aquifers seep `+1` depth slowly (40–80 ticks), allowing masonry sealing; Heavy aquifers refill rapidly toward depth `7`, requiring active screw-pump shafts, cave-in plugs, or intentional drainage into lower dry caves.
- **Worldgen Guardrail:** Clamp upper Minecraft-style caves at least 2 Z-levels below the aquifer band (except rare intentional cenotes) so aquifers do not flood the cave network on Tick 1.

---

## 3. Declarative "Self-Healing" Modular Blueprints

- Upgrade `pkg/plugins-std/quickfort` (and blueprint compiler) to support target-state cells:
  - `WANT_OPEN`: Emit `DesignateMine` on solid rock; emit `DesignateConstructFloor` over open cave drop-offs.
  - `WANT_WALL`: No-op on solid rock; emit `DesignateConstructWall` if a cave or aquifer chewed through the boundary.
  - `WANT_STAIR` / `WANT_DOOR`: Mine if solid, construct if open air.
- **Perimeter-First Priority:** Automatically tag any `WANT_WALL` tile adjacent to an unowned/wild `WalkableRegion` or active aquifer wall as `PRIORITY_SEAL` so masons close breaches before interior work resumes.

---

## 4. The "Breach-and-Seal" Tactical Loop

1. **Breach Event:** When mining merges a fortress `WalkableRegion` with a newly revealed cave, cavern, or Hell layer, emit `CavernBreached { tile, layer, exposedTiles, hostilesSpotted }`.
2. **Safety Interlock:** If `hostilesSpotted > 0` (or Cautious Excavation is active), auto-suspend adjacent mining jobs in that blueprint/room.
3. **Squad Deployment:** Create a `BREACH_GUARD` objective anchored to the breach tile; the nearest squad deploys in `HOLD_LINE` mode while masons haul blocks and build `PRIORITY_SEAL` walls (squadmates step 1 tile back when a mason arrives on their tile).
4. **Auto-Stand-Down:** Once the final wall splits the `WalkableRegion` back off from the wild cave, emit `BreachSealed` and stand the squad down.

---

## Hard Exit Gates (All Must Pass Before Phase 8)

1. **Light Aquifer Auto-Seal Diorama:** A Light Aquifer shaft auto-seals via a declarative blueprint without flooding.
2. **Upper-Cave Breach-and-Seal Diorama:** Stamping a `WANT_OPEN`/`WANT_WALL` room across an occupied Minecraft-style upper cave triggers `CavernBreached`, deploys a `HOLD_LINE` squad, constructs the missing masonry walls, and emits `BreachSealed`.
3. **Zero-Tick Hell Dormancy & Budget:** Unbreached Hell chunks consume zero CPU ticks, and `bun run bench:fort` stays within budget.
