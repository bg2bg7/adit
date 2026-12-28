import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { createGovernorByArchetype, createHellInvasionGovernor } from "@adit/plugins-std";
import {
  createGovernorRunner,
  createReadonlyWorldView,
  isSimCommand,
  type TickEvent,
  validateCommand,
} from "@adit/protocol";
import { computeRawsHash, createStarterRawRegistry, getMaterialDef } from "@adit/raws";
import {
  auditWorldInvariants,
  generateEmbarkWorld,
  hashWorld,
  indexToZ,
  LocationKind,
  type SimCommand,
  StratumLayer,
  stepWorld,
  TileShape,
} from "@adit/sim-core";
import { parseFarmManifest, parseSeedBigInt, TICKS_PER_SEASON } from "../scripts/arena";

const DEBUG_COMMAND_KINDS = new Set([
  "SpawnDebugEntity",
  "SpawnLiquid",
  "SpawnRaid",
  "ConfigureFluidEndpoint",
]);

const WEAPON_ITEM_CODES = new Set(["SWORD", "WAR_HAMMER", "POLEARM"]);
const ARMOR_ITEM_CODES = new Set(["HELM", "BREASTPLATE", "GAUNTLETS", "GREAVES", "SHIELD"]);

const REPO_ROOT = path.resolve(import.meta.dir, "..");
const MANIFEST_PATHS = [
  path.join(REPO_ROOT, "data/arena/hell-seed-1.toml"),
  path.join(REPO_ROOT, "data/arena/hell-seed-2.toml"),
  path.join(REPO_ROOT, "data/arena/hell-seed-3.toml"),
] as const;

interface HellRunReport {
  readonly finalHash: string;
  readonly seasonHashes: readonly string[];
  readonly commandsEmitted: number;
  readonly milestoneTicks: {
    campAndFood: number | null;
    aquiferPierced: number | null;
    steelEquipped: number | null;
    hellBreached: number | null;
    hellBeachhead: number | null;
  };
  readonly hellBreachLayers: readonly number[];
  readonly hasSteelWeaponEquipped: boolean;
  readonly hasSteelArmorEquipped: boolean;
  readonly hellWallCount: number;
  readonly hellFortificationCount: number;
  readonly hellDoorCount: number;
  readonly hellStairReachedZ: number | null;
  readonly stationedSquadAtHellZ: number | null;
  readonly liveCitizenCount: number;
}

function hasConstructedHellBeachhead(
  worldView: ReturnType<typeof createReadonlyWorldView>,
  constructedWallsAtHell: ReadonlySet<string>,
): {
  wallCount: number;
  fortificationCount: number;
  doorCount: number;
  minStairZ: number | null;
  stationedHellZ: number | null;
} {
  let minStairZ: number | null = null;
  const maxHellZ = 15;
  for (let z = 0; z <= maxHellZ; z++) {
    for (let y = 0; y < worldView.height; y++) {
      for (let x = 0; x < worldView.width; x++) {
        if (!worldView.isTileRevealed(x, y, z)) continue;
        const shape = worldView.getTileShape(x, y, z);
        if (
          shape === TileShape.STAIR_UP_DOWN ||
          shape === TileShape.STAIR_UP ||
          shape === TileShape.STAIR_DOWN
        ) {
          if (minStairZ === null || z < minStairZ) minStairZ = z;
        }
      }
    }
  }

  let fortificationCount = 0;
  let doorCount = 0;
  for (const b of worldView.listBuildings()) {
    if (b.originZ <= maxHellZ) {
      if (b.workshopCode === "FORTIFICATION") fortificationCount += 1;
      else if (b.workshopCode === "DOOR_BUILDING") doorCount += 1;
    }
  }

  let stationedHellZ: number | null = null;
  for (const sq of worldView.listSquads()) {
    if (sq.schedule === "STATION" && sq.stationTile !== null) {
      const sz = Math.floor(sq.stationTile / (worldView.width * worldView.height));
      if (sz <= maxHellZ) {
        stationedHellZ = stationedHellZ === null ? sz : Math.min(stationedHellZ, sz);
      }
    }
  }

  return {
    wallCount: constructedWallsAtHell.size,
    fortificationCount,
    doorCount,
    minStairZ,
    stationedHellZ,
  };
}

function executeHellInvasionRun(
  worldSeed: string,
  embarkSize: readonly [number, number, number],
  stopTick: number,
  options?: {
    readonly dwarfCount?: number;
    readonly macroInterval?: number;
    readonly auditInterval?: number;
  },
): HellRunReport {
  const raws = createStarterRawRegistry();
  const [width, height, depth] = embarkSize;
  const world = generateEmbarkWorld({
    width,
    height,
    depth,
    seed: parseSeedBigInt(worldSeed),
    raws,
    aquifer: true,
    ...(options?.dwarfCount !== undefined ? { dwarfCount: options.dwarfCount } : {}),
  });

  const gov = createHellInvasionGovernor(
    options?.macroInterval !== undefined ? { macroInterval: options.macroInterval } : undefined,
  );
  expect(gov.archetype).toBe("HELL_INVASION");
  const runner = createGovernorRunner(gov);

  const auditInterval = options?.auditInterval ?? 1000;
  const seasonHashes: string[] = [];
  const hellBreachLayers: number[] = [];
  const constructedWallsAtHell = new Set<string>();
  const milestoneTicks: HellRunReport["milestoneTicks"] = {
    campAndFood: null,
    aquiferPierced: null,
    steelEquipped: null,
    hellBreached: null,
    hellBeachhead: null,
  };

  let commandsEmitted = 0;
  let prevEvents: TickEvent[] = [];
  let hasSteelWeaponEquipped = false;
  let hasSteelArmorEquipped = false;
  let aquiferPierced = false;
  let magmaReached = false;
  let hellBreached = false;

  for (let step = 0; step < stopTick; step++) {
    const view = createReadonlyWorldView(world);
    const cmds = runner.tick(view, prevEvents);
    const simCmds: SimCommand[] = [];
    for (const cmd of cmds) {
      expect(
        DEBUG_COMMAND_KINDS.has(cmd.kind),
        `HELL_INVASION emitted forbidden debug command "${cmd.kind}"`,
      ).toBe(false);
      validateCommand(cmd);
      if (isSimCommand(cmd)) {
        simCmds.push(cmd);
        commandsEmitted += 1;
      }
    }

    const events = stepWorld(world, simCmds);
    prevEvents = events;

    for (const ev of events) {
      if (ev.kind === "CavernBreached") {
        if (ev.layer === StratumLayer.HELL) {
          hellBreached = true;
          hellBreachLayers.push(ev.layer);
          if (milestoneTicks.hellBreached === null) {
            milestoneTicks.hellBreached = world.tick;
            auditWorldInvariants(world);
          }
        }
      } else if (ev.kind === "TerrainConstructed" && ev.constructKind === "WALL") {
        const tz = indexToZ(world.grid, ev.tileIndex);
        if (tz <= 15) {
          constructedWallsAtHell.add(`${ev.x},${ev.y},${ev.z}`);
        }
      }
    }

    const isSeasonBoundary = world.tick > 0 && world.tick % TICKS_PER_SEASON === 0;
    const isFinalTick = step === stopTick - 1;
    const checkMilestones = isFinalTick || isSeasonBoundary || world.tick % 200 === 0;

    if (checkMilestones) {
      const checkView = createReadonlyWorldView(world);

      if (milestoneTicks.campAndFood === null) {
        const buildings = checkView.listBuildings();
        const hasFarm = buildings.some((b) => b.workshopCode === "FARM_PLOT");
        const hasStill = buildings.some((b) => b.workshopCode === "STILL");
        const hasKitchen = buildings.some((b) => b.workshopCode === "KITCHEN");
        const stocks = checkView.getItemStockCounts();
        const hasFoodDrink =
          (stocks["DRINK"] ?? 0) > 0 && ((stocks["PLANT"] ?? 0) > 0 || (stocks["MEAL"] ?? 0) > 0);
        if (hasFarm && hasStill && hasKitchen && hasFoodDrink) {
          milestoneTicks.campAndFood = world.tick;
          auditWorldInvariants(world);
        }
      }

      if (!aquiferPierced) {
        outerAq: for (let z = 75; z >= 48; z--) {
          for (let y = 0; y < checkView.height; y++) {
            for (let x = 0; x < checkView.width; x++) {
              if (checkView.isTileRevealed(x, y, z)) {
                aquiferPierced = true;
                milestoneTicks.aquiferPierced = world.tick;
                auditWorldInvariants(world);
                break outerAq;
              }
            }
          }
        }
      }

      if (!magmaReached) {
        outerMg: for (let z = 23; z >= 16; z--) {
          for (let y = 0; y < checkView.height; y++) {
            for (let x = 0; x < checkView.width; x++) {
              if (checkView.isTileRevealed(x, y, z)) {
                magmaReached = true;
                break outerMg;
              }
            }
          }
        }
      }

      if (milestoneTicks.steelEquipped === null) {
        const memberIds = new Set<number>();
        for (const sq of checkView.listSquads()) {
          for (const mId of sq.memberIds) memberIds.add(mId);
        }
        let sawWeapon = false;
        let sawArmor = false;
        for (const item of checkView.listItems()) {
          if (item.locationKind !== LocationKind.EQUIPPED_BY_UNIT) continue;
          if (!memberIds.has(item.locationTarget)) continue;
          const matCode = getMaterialDef(checkView.raws, item.materialId).code;
          if (matCode !== "STEEL") continue;
          if (WEAPON_ITEM_CODES.has(item.itemCode)) sawWeapon = true;
          if (ARMOR_ITEM_CODES.has(item.itemCode)) sawArmor = true;
        }
        if (sawWeapon && sawArmor) {
          hasSteelWeaponEquipped = true;
          hasSteelArmorEquipped = true;
          milestoneTicks.steelEquipped = world.tick;
          auditWorldInvariants(world);
        }
      }

      if (hellBreached && magmaReached && milestoneTicks.hellBeachhead === null) {
        const bh = hasConstructedHellBeachhead(checkView, constructedWallsAtHell);
        if (
          bh.minStairZ !== null &&
          bh.minStairZ <= 15 &&
          bh.wallCount >= 1 &&
          bh.fortificationCount >= 1 &&
          bh.stationedHellZ !== null &&
          bh.stationedHellZ <= 15
        ) {
          milestoneTicks.hellBeachhead = world.tick;
          auditWorldInvariants(world);
        }
      }
    }

    const shouldAudit =
      world.tick === 1 ||
      isSeasonBoundary ||
      isFinalTick ||
      (auditInterval > 0 && world.tick % auditInterval === 0);
    if (shouldAudit) {
      auditWorldInvariants(world);
    }
    if (isSeasonBoundary) {
      seasonHashes.push(hashWorld(world));
    }
  }

  const finalView = createReadonlyWorldView(world);
  const bh = hasConstructedHellBeachhead(finalView, constructedWallsAtHell);
  const liveCitizenCount = finalView.listUnits().filter((u) => u.faction === 0).length;

  return {
    finalHash: hashWorld(world),
    seasonHashes,
    commandsEmitted,
    milestoneTicks,
    hellBreachLayers,
    hasSteelWeaponEquipped,
    hasSteelArmorEquipped,
    hellWallCount: bh.wallCount,
    hellFortificationCount: bh.fortificationCount,
    hellDoorCount: bh.doorCount,
    hellStairReachedZ: bh.minStairZ,
    stationedSquadAtHellZ: bh.stationedHellZ,
    liveCitizenCount,
  };
}

describe("HELL_INVASION governor unit checks", () => {
  test("createHellInvasionGovernor and createGovernorByArchetype wire HELL_INVASION with valid non-debug commands", () => {
    const raws = createStarterRawRegistry();
    const world = generateEmbarkWorld({
      width: 64,
      height: 64,
      depth: 96,
      seed: 101n,
      raws,
      aquifer: true,
    });
    const direct = createHellInvasionGovernor();
    const factory = createGovernorByArchetype("HELL_INVASION");
    expect(direct.archetype).toBe("HELL_INVASION");
    expect(factory.archetype).toBe("HELL_INVASION");
    expect(direct.macroInterval).toBeGreaterThanOrEqual(100);
    expect(direct.macroInterval).toBeLessThanOrEqual(500);

    const runner = createGovernorRunner(factory);
    let totalCommands = 0;
    let prevEvents: TickEvent[] = [];
    for (let t = 0; t <= factory.macroInterval * 3; t++) {
      const view = createReadonlyWorldView(world);
      const cmds = runner.tick(view, prevEvents);
      for (const cmd of cmds) {
        expect(DEBUG_COMMAND_KINDS.has(cmd.kind)).toBe(false);
        validateCommand(cmd);
      }
      totalCommands += cmds.length;
      prevEvents = stepWorld(world, cmds.filter(isSimCommand));
      if (t % 100 === 0) auditWorldInvariants(world);
    }
    expect(totalCommands).toBeGreaterThan(0);
    runner.reset();
    expect(runner.getStats().macroTickCount).toBe(0);
  });
});

describe("Phase 8 Exit Gate 2 — start-to-Hell reference runs (3 verified 96-Z seeds)", () => {
  const currentRawsHash = computeRawsHash(createStarterRawRegistry());

  for (const manifestPath of MANIFEST_PATHS) {
    const label = path.basename(manifestPath);
    test(`${label} completes all 5 organic milestones deterministically with zero cheats`, () => {
      expect(existsSync(manifestPath), `Missing manifest: ${manifestPath}`).toBe(true);
      const manifest = parseFarmManifest(readFileSync(manifestPath, "utf8"));
      expect(manifest.governor).toBe("HELL_INVASION");
      expect(manifest.embark_size).toEqual([64, 64, 96]);
      expect(manifest.raws_hash).toBe(currentRawsHash);

      const run1 = executeHellInvasionRun(
        manifest.world_seed,
        manifest.embark_size,
        manifest.stop_tick,
        {
          ...(manifest.dwarf_count !== undefined ? { dwarfCount: manifest.dwarf_count } : {}),
          ...(manifest.macro_interval !== undefined
            ? { macroInterval: manifest.macro_interval }
            : {}),
          auditInterval: 1000,
        },
      );

      // 1. Dry surface camp + food/drink loop.
      expect(run1.milestoneTicks.campAndFood).not.toBeNull();
      // 2. Aquifer pierced without flood wipe.
      expect(run1.milestoneTicks.aquiferPierced).not.toBeNull();
      expect(run1.liveCitizenCount).toBeGreaterThan(0);
      // 3. Steel military forged & equipped.
      expect(run1.hasSteelWeaponEquipped).toBe(true);
      expect(run1.hasSteelArmorEquipped).toBe(true);
      expect(run1.milestoneTicks.steelEquipped).not.toBeNull();
      // 4. Shallow magma reached & spire breached into Hell (StratumLayer.HELL === 6).
      expect(run1.milestoneTicks.hellBreached).not.toBeNull();
      expect(run1.hellBreachLayers).toContain(StratumLayer.HELL);
      // 5. Fortified beachhead established in Hell (z <= 15).
      expect(run1.milestoneTicks.hellBeachhead).not.toBeNull();
      expect(run1.hellStairReachedZ).not.toBeNull();
      expect(run1.hellStairReachedZ ?? 99).toBeLessThanOrEqual(15);
      expect(run1.hellWallCount).toBeGreaterThanOrEqual(4);
      expect(run1.hellFortificationCount).toBeGreaterThanOrEqual(2);
      expect(run1.hellDoorCount).toBeGreaterThanOrEqual(1);
      expect(run1.stationedSquadAtHellZ).not.toBeNull();
      expect(run1.stationedSquadAtHellZ ?? 99).toBeLessThanOrEqual(15);

      // Deterministic season_hashes & full replay hash parity.
      expect(run1.seasonHashes).toEqual(manifest.season_hashes);
      const run2 = executeHellInvasionRun(
        manifest.world_seed,
        manifest.embark_size,
        manifest.stop_tick,
        {
          ...(manifest.dwarf_count !== undefined ? { dwarfCount: manifest.dwarf_count } : {}),
          ...(manifest.macro_interval !== undefined
            ? { macroInterval: manifest.macro_interval }
            : {}),
          auditInterval: 2500,
        },
      );
      expect(run2.seasonHashes).toEqual(run1.seasonHashes);
      expect(run2.finalHash).toBe(run1.finalHash);
    }, 300_000);
  }
});
