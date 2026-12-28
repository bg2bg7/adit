import { describe, expect, test } from "bun:test";
import { createReadonlyWorldView } from "@adit/protocol";
import {
  asBuildingId,
  asUnitId,
  asZoneId,
  createStarterRawRegistry,
  LABOR_BIT_CARPENTRY,
  LABOR_BIT_CONSTRUCTION,
  LABOR_BIT_HAULING,
  LABOR_BIT_MASONRY,
  LABOR_BIT_METALCRAFT,
  requireItemTypeId,
} from "@adit/raws";
import {
  auditWorldInvariants,
  BuildingStatus,
  deserializeWorld,
  getI32,
  getU8,
  getU16,
  getU32,
  hashWorld,
  ItemQuality,
  isResourceReserved,
  loadDiorama,
  MoodState,
  ResourceKind,
  recordThought,
  SOCIAL_THRESHOLD,
  serializeWorld,
  stepWorld,
  TAVERN_ROUND_PRICE,
  ThoughtKind,
  TICKS_PER_DAY,
  UnitNobleRole,
  WORSHIP_THRESHOLD,
  ZoneRole,
} from "@adit/sim-core";

function countItemType(world: ReturnType<typeof loadDiorama>["world"], itemCode: string): number {
  const t = requireItemTypeId(world.raws, itemCode);
  let total = 0;
  for (let id = 1; id < world.items.nextId; id++) {
    if (getU8(world.items.columns.alive, id) === 0) continue;
    if (getU16(world.items.columns.itemTypeId, id) === t) {
      total += getU32(world.items.columns.count, id);
    }
  }
  return total;
}

describe("Phase 4 Gates 2 & 3: strange moods, social zones, grazing pastures & V4 replay parity", () => {
  test("Gate 2: moody dwarf claims workshop, reserves tagged items, crafts named Artifact, and releases workshop", () => {
    const raws = createStarterRawRegistry();
    const h = loadDiorama({
      raws,
      seed: 0x12345678n,
      layers: [
        [
          "################",
          "#..............#",
          "#..............#",
          "#..............#",
          "#..............#",
          "#..............#",
          "#..............#",
          "#..............#",
          "################",
        ],
      ],
    });

    h.dispatch({
      kind: "SpawnDebugEntity",
      entityKind: "DWARF",
      x: 2,
      y: 2,
      z: 0,
      laborMask: LABOR_BIT_MASONRY | LABOR_BIT_CONSTRUCTION | LABOR_BIT_HAULING,
      onlyAssignedLabors: true,
    });
    h.dispatch({
      kind: "SpawnDebugEntity",
      entityKind: "DWARF",
      x: 12,
      y: 5,
      z: 0,
      laborMask: LABOR_BIT_MASONRY | LABOR_BIT_CONSTRUCTION,
      onlyAssignedLabors: true,
    });
    h.dispatch({ kind: "SpawnDebugEntity", entityKind: "LOG", x: 1, y: 1, z: 0, count: 2 });
    h.dispatch({ kind: "SpawnDebugEntity", entityKind: "BOULDER", x: 2, y: 5, z: 0, count: 3 });
    h.dispatch({
      kind: "SpawnDebugEntity",
      entityKind: "ROUGH_GEM",
      x: 4,
      y: 5,
      z: 0,
      materialCode: "EMERALD",
      count: 1,
    });
    h.dispatch({
      kind: "SpawnDebugEntity",
      entityKind: "BAR",
      x: 6,
      y: 5,
      z: 0,
      materialCode: "GOLD",
      count: 1,
    });
    h.dispatch({ kind: "PlaceBuilding", workshopCode: "CRAFTSDWARF", x: 5, y: 1, z: 0 });
    h.runTicks(60);

    const wsId = asBuildingId(1);
    expect(getU8(h.world.buildings.columns.status, wsId)).toBe(BuildingStatus.COMPLETE);

    const moodyId = asUnitId(1);
    h.dispatch({
      kind: "TriggerStrangeMood",
      unitId: moodyId,
      materialTags: ["STONE", "GEM", "METAL"],
    });

    let sawCraftingReservation = false;
    let artifactEvent: Extract<
      ReturnType<typeof stepWorld>[number],
      { kind: "ArtifactCreated" }
    > | null = null;

    for (let t = 0; t < 200; t++) {
      const evs = t === 0 ? h.runTicks(1) : stepWorld(h.world, []);
      auditWorldInvariants(h.world);
      if (
        (getU8(h.world.units.columns.moodState, moodyId) as MoodState) ===
          MoodState.CRAFTING_ARTIFACT &&
        isResourceReserved(h.world.reservations, ResourceKind.BUILDING, wsId)
      ) {
        sawCraftingReservation = true;
      }
      for (const e of evs) {
        if (e.kind === "ArtifactCreated") {
          artifactEvent = e;
        }
      }
      if (artifactEvent !== null) break;
    }

    expect(sawCraftingReservation).toBe(true);
    expect(artifactEvent).not.toBeNull();
    expect(artifactEvent?.artifactId).toBe(1);
    expect((artifactEvent?.name ?? "").length).toBeGreaterThan(0);
    expect(artifactEvent?.renownValue).toBe(50);
    expect(h.world.fortressRenown).toBe(50);
    expect(h.world.moods.artifacts.length).toBe(1);

    const artItemId = artifactEvent?.itemId;
    expect(artItemId).toBeDefined();
    if (artItemId !== undefined) {
      expect(getU8(h.world.items.columns.quality, artItemId)).toBe(ItemQuality.ARTIFACT);
      expect(getU16(h.world.items.columns.artifactId, artItemId)).toBe(1);
    }

    const view = createReadonlyWorldView(h.world);
    const thoughts = view.getUnitThoughts(moodyId);
    expect(thoughts.some((th) => th.kind === ThoughtKind.CRAFTED_ARTIFACT)).toBe(true);
    expect(getI32(h.world.units.columns.moodScore, moodyId)).toBeGreaterThan(0);
    expect(getU8(h.world.units.columns.moodState, moodyId)).toBe(MoodState.NONE);
    expect(getU8(h.world.units.columns.hadMood, moodyId)).toBe(1);
    expect(isResourceReserved(h.world.reservations, ResourceKind.BUILDING, wsId)).toBe(false);

    // Dwarf #2 immediately reuses the released workshop for a regular reaction.
    h.dispatch({
      kind: "QueueWorkshopReaction",
      buildingId: wsId,
      reactionCode: "MAKE_STONE_CRAFT",
    });
    h.runTicks(120);
    auditWorldInvariants(h.world);
    expect(countItemType(h.world, "CRAFT_GOOD")).toBe(1);
  });

  test("social zones (Tavern, Temple, Guildhall) and grazing Pasture -> Clothier tunic chain", () => {
    const raws = createStarterRawRegistry();
    const h = loadDiorama({
      raws,
      seed: 0x24681357n,
      layers: [
        [
          "####################",
          "#..................#",
          "#..................#",
          "#..................#",
          "#..................#",
          "#..................#",
          "#..................#",
          "#..................#",
          "#..................#",
          "####################",
        ],
      ],
    });

    // Enable economy so Tavern charges paid round for wealthy dwarf #1 and gives free round to broke dwarf #2.
    h.dispatch({ kind: "SetEconomyPolicy", enabled: true });

    h.dispatch({
      kind: "SpawnDebugEntity",
      entityKind: "DWARF",
      x: 2,
      y: 2,
      z: 0,
      laborMask: LABOR_BIT_MASONRY | LABOR_BIT_CARPENTRY | LABOR_BIT_CONSTRUCTION,
      onlyAssignedLabors: false,
    });
    h.dispatch({
      kind: "SpawnDebugEntity",
      entityKind: "DWARF",
      x: 3,
      y: 2,
      z: 0,
      laborMask: LABOR_BIT_MASONRY | LABOR_BIT_CARPENTRY | LABOR_BIT_CONSTRUCTION,
      onlyAssignedLabors: false,
    });
    h.runTicks(1);
    const d1 = asUnitId(1);
    const d2 = asUnitId(2);
    h.world.units.columns.wallet[d1] = 20;
    h.world.units.columns.wallet[d2] = 0;

    // 1. Temple prayer resets worshipNeed and lowers stress.
    h.dispatch({
      kind: "CreateZone",
      role: ZoneRole.TEMPLE,
      x0: 1,
      y0: 1,
      z0: 0,
      x1: 3,
      y1: 2,
      z1: 0,
    });
    h.world.units.columns.worshipNeed[d1] = WORSHIP_THRESHOLD + 50;
    h.world.units.columns.stress[d1] = 200;
    h.runTicks(40);
    expect(getU16(h.world.units.columns.worshipNeed, d1)).toBeLessThan(20);
    expect(getU16(h.world.units.columns.stress, d1)).toBeLessThan(200);
    const view = createReadonlyWorldView(h.world);
    expect(view.getUnitThoughts(d1).some((th) => th.kind === ThoughtKind.TEMPLE_PRAYER)).toBe(true);

    // 2. Tavern paid round vs free round.
    h.dispatch({
      kind: "CreateZone",
      role: ZoneRole.TAVERN,
      x0: 5,
      y0: 1,
      z0: 0,
      x1: 7,
      y1: 2,
      z1: 0,
    });
    const treasuryBefore = h.world.economy.fortressTreasury;
    h.world.units.columns.socialNeed[d1] = SOCIAL_THRESHOLD + 50;
    h.world.units.columns.socialNeed[d2] = SOCIAL_THRESHOLD + 50;
    h.runTicks(50);
    expect(getU16(h.world.units.columns.socialNeed, d1)).toBeLessThan(20);
    expect(getU16(h.world.units.columns.socialNeed, d2)).toBeLessThan(20);
    expect(h.world.economy.fortressTreasury).toBe(treasuryBefore + TAVERN_ROUND_PRICE);
    expect(getI32(h.world.units.columns.wallet, d1)).toBe(20 - TAVERN_ROUND_PRICE);
    expect(getI32(h.world.units.columns.wallet, d2)).toBe(0);

    // 3. Guildhall shared-craft skill aura at tick % 100 === 0.
    h.dispatch({
      kind: "CreateZone",
      role: ZoneRole.GUILDHALL,
      x0: 9,
      y0: 1,
      z0: 0,
      x1: 11,
      y1: 3,
      z1: 0,
    });
    const skillBefore = getU8(h.world.units.columns.skillMasonry, d1);
    h.runTicks(140);
    expect(getU8(h.world.units.columns.skillMasonry, d1)).toBeGreaterThan(skillBefore);
    expect(view.getUnitThoughts(d1).some((th) => th.kind === ThoughtKind.GUILD_FELLOWSHIP)).toBe(
      true,
    );

    // 4. Grazing Pasture + Sheep/Cow/Poultry -> WOOL_FLEECE / MILK_BUCKET / EGG -> Clothier -> FINE_TUNIC.
    h.dispatch({
      kind: "CreateZone",
      role: ZoneRole.PASTURE,
      x0: 13,
      y0: 1,
      z0: 0,
      x1: 17,
      y1: 3,
      z1: 0,
    });
    h.dispatch({ kind: "SpawnDebugEntity", entityKind: "SHEEP", x: 1, y: 6, z: 0 });
    h.dispatch({ kind: "SpawnDebugEntity", entityKind: "COW", x: 2, y: 6, z: 0 });
    h.dispatch({ kind: "SpawnDebugEntity", entityKind: "POULTRY", x: 3, y: 6, z: 0 });
    h.dispatch({ kind: "SpawnDebugEntity", entityKind: "LOG", x: 5, y: 6, z: 0, count: 4 });
    h.dispatch({ kind: "PlaceBuilding", workshopCode: "CLOTHIER", x: 8, y: 5, z: 0 });
    h.dispatch({
      kind: "AddWorkOrder",
      reactionCode: "SPIN_WOOL_CLOTH",
      batchSize: 1,
      conditions: [{ itemCode: "CLOTH", op: "LT", threshold: 2 }],
    });
    h.dispatch({
      kind: "AddWorkOrder",
      reactionCode: "SEW_FINE_TUNIC",
      batchSize: 1,
      conditions: [{ itemCode: "FINE_TUNIC", op: "LT", threshold: 1 }],
    });

    // Keep citizens fed/rested so they craft promptly after livestock produce.
    h.dispatch({ kind: "SpawnDebugEntity", entityKind: "DRINK", x: 2, y: 4, z: 0, count: 20 });
    h.dispatch({ kind: "SpawnDebugEntity", entityKind: "MEAL", x: 3, y: 4, z: 0, count: 20 });

    h.runTicks(1);
    const steps = TICKS_PER_DAY + 450;
    for (let t = 0; t < steps; t++) {
      stepWorld(h.world, []);
      if (t % 200 === 0) auditWorldInvariants(h.world);
    }
    auditWorldInvariants(h.world);

    expect(countItemType(h.world, "MILK_BUCKET")).toBeGreaterThanOrEqual(1);
    expect(countItemType(h.world, "EGG")).toBeGreaterThanOrEqual(2);
    expect(countItemType(h.world, "FINE_TUNIC")).toBeGreaterThanOrEqual(1);
  });

  test("Gate 3: 400-tick Phase 4 replay and tick-200 ADIT_WORLD_V4 save/reload hash parity", () => {
    const raws = createStarterRawRegistry();

    const buildWorld = () => {
      const h = loadDiorama({
        raws,
        seed: 0xfeedfacecafebeefn,
        floorMaterialCode: "LOAM",
        layers: [
          [
            "####################",
            "#..................#",
            "#..................#",
            "#..................#",
            "#..................#",
            "#..................#",
            "#..................#",
            "#..................#",
            "#..................#",
            "#..................#",
            "####################",
          ],
        ],
      });
      h.dispatch({
        kind: "SpawnDebugEntity",
        entityKind: "DWARF",
        x: 2,
        y: 2,
        z: 0,
        laborMask:
          LABOR_BIT_MASONRY | LABOR_BIT_METALCRAFT | LABOR_BIT_CONSTRUCTION | LABOR_BIT_HAULING,
      });
      h.dispatch({
        kind: "SpawnDebugEntity",
        entityKind: "DWARF",
        x: 3,
        y: 2,
        z: 0,
        laborMask:
          LABOR_BIT_MASONRY | LABOR_BIT_CARPENTRY | LABOR_BIT_CONSTRUCTION | LABOR_BIT_HAULING,
      });
      h.dispatch({
        kind: "AssignNobleRole",
        unitId: asUnitId(1),
        nobleRole: UnitNobleRole.MAYOR,
      });
      h.dispatch({ kind: "SpawnDebugEntity", entityKind: "SHEEP", x: 14, y: 7, z: 0 });
      h.dispatch({ kind: "SpawnDebugEntity", entityKind: "LOG", x: 1, y: 1, z: 0, count: 6 });
      h.dispatch({ kind: "SpawnDebugEntity", entityKind: "BOULDER", x: 2, y: 1, z: 0, count: 4 });
      h.dispatch({
        kind: "SpawnDebugEntity",
        entityKind: "ROUGH_GEM",
        x: 3,
        y: 1,
        z: 0,
        materialCode: "EMERALD",
      });
      h.dispatch({
        kind: "SpawnDebugEntity",
        entityKind: "BAR",
        x: 4,
        y: 1,
        z: 0,
        materialCode: "GOLD",
        count: 2,
      });
      h.dispatch({ kind: "SpawnDebugEntity", entityKind: "FUEL", x: 5, y: 1, z: 0, count: 4 });
      h.dispatch({ kind: "PlaceBuilding", workshopCode: "CRAFTSDWARF", x: 5, y: 2, z: 0 });
      h.dispatch({ kind: "PlaceBuilding", workshopCode: "METALS_FORGE", x: 9, y: 2, z: 0 });
      h.dispatch({
        kind: "CreateZone",
        role: ZoneRole.TREASURY,
        x0: 1,
        y0: 7,
        z0: 0,
        x1: 3,
        y1: 8,
        z1: 0,
      });
      h.dispatch({
        kind: "CreateZone",
        role: ZoneRole.MARKET,
        x0: 5,
        y0: 7,
        z0: 0,
        x1: 7,
        y1: 8,
        z1: 0,
      });
      h.dispatch({
        kind: "CreateZone",
        role: ZoneRole.BEDROOM,
        x0: 9,
        y0: 7,
        z0: 0,
        x1: 11,
        y1: 8,
        z1: 0,
        initialRent: 30,
      });
      h.dispatch({
        kind: "CreateZone",
        role: ZoneRole.PASTURE,
        x0: 13,
        y0: 6,
        z0: 0,
        x1: 17,
        y1: 8,
        z1: 0,
      });
      h.dispatch({ kind: "SetEconomyPolicy", enabled: true });
      h.dispatch({ kind: "SpawnDebugEntity", entityKind: "CRAFT_GOOD", x: 6, y: 7, z: 0 });
      h.runTicks(1);
      recordThought(h.world, asUnitId(1), ThoughtKind.ATE_DINING_HALL, 6, 1200);
      h.world.units.columns.wallet[asUnitId(1)] = 50;
      return h;
    };

    const run1 = buildWorld();
    const run2 = buildWorld();
    let reloaded: ReturnType<typeof deserializeWorld> | null = null;
    let hashAt200 = "";

    for (let t = 0; t < 400; t++) {
      const cmds =
        t === 80
          ? [
              {
                kind: "QueueWorkshopReaction" as const,
                buildingId: asBuildingId(2),
                reactionCode: "MINT_COINS",
              },
              {
                kind: "TriggerStrangeMood" as const,
                unitId: asUnitId(1),
                materialTags: ["STONE", "GEM", "METAL"],
              },
            ]
          : t === 250
            ? [{ kind: "SetZoneRent" as const, zoneId: asZoneId(3), rent: 15 }]
            : [];

      stepWorld(run1.world, cmds);
      stepWorld(run2.world, cmds);
      auditWorldInvariants(run1.world);

      if (t === 199) {
        hashAt200 = hashWorld(run1.world);
        const bytes = serializeWorld(run1.world);
        reloaded = deserializeWorld(bytes, raws);
        expect(hashWorld(reloaded)).toBe(hashAt200);
      } else if (reloaded !== null) {
        stepWorld(reloaded, cmds);
      }
    }

    expect(reloaded).not.toBeNull();
    const h1 = hashWorld(run1.world);
    const h2 = hashWorld(run2.world);
    const hr = reloaded !== null ? hashWorld(reloaded) : "";
    expect(h1).toBe(h2);
    expect(hr).toBe(h1);
    expect(run1.world.moods.artifacts.length).toBeGreaterThanOrEqual(1);
    expect(run1.world.fortressRenown).toBeGreaterThanOrEqual(50);
  });
});
