# AGENTS.md — Adit Engineering Guardrails & Subagent Protocol

**Project:** Adit (`adit` / `adit-ctl`) — AGPLv3 open-source, Dwarf Fortress 0.47.05-inspired 3D colony simulation with a native DFHack-style protocol bus, clean-room square ASCII graphics (`18x18` + `9x18`), and a deterministic macro civilization layer.
**Runtime & Stack:** Strict TypeScript on Bun (`bun test`, `bun:ffi` for SDL3), Biome 2.x for linting/formatting.

---

## 1. Session & Context Hygiene (Mandatory)

- **Always read at session start:** `AGENTS.md`, `docs/00_CONTRACT.md`, `docs/HANDOFF.md`, and **only** the single active `docs/PHASE_N_*.md`.
- **Do not load future phase specs** into subagent prompts unless explicitly editing the contract.
- **Do not over-specify or pre-build future phases.** Leave clean extension seams defined in `docs/00_CONTRACT.md`, nothing more.
- **End-of-session requirement:** Update `docs/HANDOFF.md` (keep under 80 lines) before concluding a 5-hour quota window.

---

## 2. Non-Negotiable Compiler & Linter Rules

Every commit and subagent task MUST pass `bun run typecheck`, `bun run lint`, and `bun test`.

### TypeScript (`tsconfig.base.json`)

- `"strict": true`
- `"noUncheckedIndexedAccess": true`
- `"exactOptionalPropertyTypes": true`
- `"noImplicitOverride": true`
- `"noPropertyAccessFromIndexSignature": true`
- `"noFallthroughCasesInSwitch": true`
- Use **branded integer IDs** (`UnitId`, `ItemId`, `JobId`, `MaterialId`, `ZoneId`, `TileIndex`, `NodeId`) for all entity/table references.
- All discriminated unions (`Command`, `TickEvent`, `TileShape`, `JobStep`) MUST have exhaustive `switch` statements with an `assertNever(x)` default branch.

### Biome 2.x (`biome.json`)

- `noExplicitAny`: **error**
- `noNonNullAssertion`: **error** (Never use `!` to bypass `noUncheckedIndexedAccess`.)
- No `as unknown as` type-escape casts except inside dedicated, isolated `bun:ffi` marshaling modules in `pkg/client-sdl` or binary serialization helpers.

### Determinism & Package Boundaries (Enforced by AST Boundary Test)

- Inside `pkg/sim-core` and `pkg/civ-core`: **FORBIDDEN** to call `Math.random`, `Date.now`, `new Date()`, `performance.now`, filesystem APIs, network/sockets, or SDL. Route all randomness through the explicit seeded PRNG (`Xoroshiro128**`) stored inside state.
- Strictly obey the 6-package Directed Acyclic Graph (DAG) in `docs/00_CONTRACT.md`. Lower packages may NEVER import upper packages.
- Neither `pkg/client-sdl` nor `pkg/plugins-std` may mutate `sim-core` or `civ-core` state directly. All mutations go through `pkg/protocol` `Command` payloads.

---

## 3. Verification & Testing Rules

- **No mock-heavy unit tests inside `pkg/sim-core`.** Test real state transitions on real chunk/table structures.
- **Invariant Auditor:** Run `auditWorldInvariants(world)` after every tick in test/debug builds. Never silence or weaken an invariant check to make a test pass.
- **Multi-Z ASCII Dioramas:** Prefer compact, readable ASCII diorama fixtures for spatial, pathing, hauling, fluid, and combat tests.
- **Oracle Differential Tests:** Any incremental optimization (e.g., `WalkableRegion` connected components, flood-fill rooms) MUST have a randomized differential test comparing it against a brute-force reference oracle.
- **Determinism & Save Parity:** Any change to `WorldState` must preserve `hashWorld(run1) === hashWorld(run2)` and mid-run save/reload hash equality.

---

## 4. Licensing & Clean-Room Assets

- Codebase license: **AGPLv3**.
- **Do NOT copy proprietary or unlicensed DF graphics/raw assets** (e.g., CLA PNGs, Phoebus sprites, Bay12 raw files) into the repository. Ship clean-room generated `18x18`/`9x18` CP437 atlases and original TOML raws; support user-installed external packs via runtime config directories.

---

## 5. Standard Check Commands

```bash
bun run typecheck       # tsc --noEmit across all workspaces
bun run lint            # biome check .
bun test                # unit, diorama, oracle, boundary, and replay tests
bun run bench:fort      # 45-dwarf headless tick budget gate (Phase 2+)
```

---

## 6. Git Workflow & Commits

- **Commit at rational intervals** (e.g., after each completed milestone, logical vertical slice, or green verification checkpoint) once `bun run check` passes—do **not** pause to ask for approval before committing.
- **Use feature/phase git branches** (e.g., `phase-3/...` or `feat/...`) when working on multi-step or risky changes, and merge cleanly into `main` once verified.
