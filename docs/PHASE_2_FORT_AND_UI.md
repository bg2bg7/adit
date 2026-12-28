# Phase 2: Playable Minimum Viable Fortress, Native DFHack & SDL3 Client

**Session Budget:** 1–2 Antigravity windows (split cleanly at Milestone 2A: Headless Fort + Plugins, and Milestone 2B: SDL3 Client + Worker Bus).
**Prerequisite:** All Phase 1 Exit Gates passing.

---

## Milestone 2A — Headless Fortress Loop & Native DFHack Plugins

### 1. Logistics, Workshops & v50+ QoL in `pkg/sim-core`

- **Resizable Stockpiles:** Stored as editable tile sets (`Zone`-backed or dedicated `StockpileStore`) with material/item filter presets and copy/paste commands. Support native fungible item stacking on stockpile tiles.
- **Workshops & Reactions:** Compile `workshops.toml` and `reactions.toml` (Carpenter, Mason, Still, Farm Plot, Butcher/Kitchen basics).
- **Native `workflow` Work Orders:** Built-in job manager supporting stock-level conditions (e.g., _"brew drink if drinks < 30 and brewable plants > 10"_), evaluated on a periodic tick interval.
- **Decoupled Zones & Auto-Suspended Building Plans:**
  - Paint Bedroom, Dining, and Meeting zones directly (with a 1-key bounded room flood-fill command).
  - Support `buildingplan` placement (reserve/wait for craftable furniture or smoothed floors) and automatic suspension/unsuspension when prerequisites block construction.
- **Hybrid Labor & Basic Needs:**
  - Skill-prioritized job matching with "everyone helps by default" + per-dwarf specialist lock (`onlyAssignedLabors`).
  - Physiological needs: thirst (booze/water), hunger (plants/food), sleep (bedroom zone or floor).
  - Basic melee combat & simple edge-spawning raid test event (upgraded to 4-zone armored combat in Phase 3).
- **Local Embark Terrain Generator:** Deterministic seeded generator creating a compact `64x64x64` or `96x96x128` embark with layered rock strata, surface soil/trees, a surface brook, 1 subterranean cavern layer, and an optional aquifer toggle.

### 2. First-Party DFHack Plugins (`pkg/plugins-std`) & IPC

- Build strictly against `pkg/protocol` (zero private `sim-core` imports):
  - `quickfort`: Parses classic 0.47 `#dig`, `#build`, and `#place` `.csv` blueprint grids into `Command[]` and exposes ghost-overlay preview coordinates.
  - `autolabor`: Periodic tick hook balancing dwarf labor assignments based on active job queues.
  - `prospect`: Query helper summarizing embark strata and ore counts.
- **Local IPC Server:** Unix domain socket JSON-RPC server (and minimal `adit-ctl` CLI) allowing external scripts to dispatch `Command`s and run `ReadonlyWorldView` queries.

---

## Milestone 2B — SDL3 Dual-Grid Renderer, Keyboard UX & Worker Bus

### 3. Clean-Room Graphics & `pkg/client-sdl` Architecture

- **Dual-Grid Layout:** `18x18` square map atlas paired with a `9x18` rectangular UI text font (exact `1:2` aspect alignment for crisp integer scaling at 1080p/4K).
- **Clean-Room Default Atlas:** Include a small build/generator script producing a CC0/AGPLv3 `18x18` CP437 atlas (`☺`/`☻` dwarves, crisp letter creatures, box-drawing walls) plus `9x18` UI font.
- **Drop-In External Tilesets:** Load optional user packs from `~/.local/share/adit/tilesets/` via `tileset.toml` + `colors.toml` + optional `overrides.toml` (mapping `(entity_tag, profession, material_class, wall_bitmask)` to RGBA PNG sprites). Hot-reload on `F5`.
- **5-Layer Cell Compositing (Zero Blinking Tiles):**
  1. Terrain base + dimmed floor/smoothed motif.
  2. Fractional `N/7` vertical fluid fill + surface spatter tint.
  3. Structures, workshops, doors, toggleable stockpile borders.
  4. Top loose item + `2x2` corner pip for multi-item stacks or active `JobId` reservation.
  5. Units + 1px status indicator + translucent designation/`quickfort` ghost overlays.
- **Native Multi-Z Upgrades:**
  - Depth dimming through open air (up to 15 z-levels below camera) with `1px` dark cliff-occlusion contour edges where neighbors drop to lower z-levels.
  - Interactive cross-z cursor snap (inspecting tiles visible below open space with `[Z-N]` tag) + 3D box preview.
  - Toggleable Picture-in-Picture (`20x20`) live ASCII Z-Watch viewports pinned in the sidebar.
- **SDL3 Backend Split:** Separate a pure `FrameInstanceBuilder` (flat typed quad/instance buffer) from a thin SDL3 draw backend (`SDL_Renderer` + `SDL_RenderGeometryRaw` for Day-1 bring-up, preserving a clean seam to swap in `SDL_GPU` instanced batching later).

### 4. Keyboard-First Modal UI & Trivial Mouse Support

- **Universal `FilterableList` Widget:** `j`/`k` (or arrows) navigate, `/` live fuzzy-filter, `Tab` switch panes, `Enter` confirm, `Esc` pop modal stack.
- **0.47 Muscle-Memory Verbs:** `d` designate, `b` build, `p` stockpile, `i` zone, `q` query, `k` look, `u` units, `j` jobs/manager, `z` stocks, plus a live keybind hint bar at the bottom of the `9x18` sidebar.
- **Built-In Therapist Matrix:** Pressing `Tab` toggles a full-window `9x18` sortable dwarf-by-labor spreadsheet dispatching batched `SetUnitLabor` commands.
- **Trivial Mouse Support (~30 Lines):** Map clicks move the keyboard cursor and emit `Enter`/`Esc`; scroll wheel emits `<`/`>` (z-level) on the map or `j`/`k` in lists; click-drag in box-select sets box corners.

### 5. Coarse Worker Isolation

- Move `sim-core` + in-process plugins onto the dedicated **Fortress Worker**.
- Connect Main Thread (`client-sdl`) via a double-buffered `SharedArrayBuffer` visible-slice/UI snapshot and a lock-free `Command` ring buffer.
- Move Zstd autosave + IPC socket onto the **Persistence / IPC Worker** so autosaves cause zero UI frame stutter.

---

## Hard Exit Gates (All Must Pass Before Phase 3)

1. **Playable MVP Fort:** Player can embark, dig, haul to stockpiles, brew booze, farm, craft beds/tables, assign zones, and run `quickfort` + `autolabor` strictly via keyboard in the SDL3 client at locked 60 FPS.
2. **Protocol Purity:** `quickfort` and `autolabor` pass headless diorama tests using only `pkg/protocol` (verified by boundary test).
3. **45-Dwarf Tick Budget Gate (`bun run bench:fort`):** Headless benchmark (`64x64x64` map, 45 dwarves, 150 active hauling/mining/crafting jobs, 500 ticks) averages **< 4.0 ms/tick**.
4. **Autosave Stutter Test:** Triggering a full binary Zstd save from the Persistence Worker does not drop main-thread UI frame pacing or break replay hash parity.
