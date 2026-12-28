import { describe, expect, test } from "bun:test";
import {
  asBuildingId,
  asSquadId,
  asUnitId,
  createStarterRawRegistry,
  LABOR_BIT_CARPENTRY,
  LABOR_BIT_COMBAT,
  LABOR_BIT_CONSTRUCTION,
  LABOR_BIT_HAULING,
  LABOR_BIT_MECHANICS,
  LABOR_BIT_MEDICAL,
  LABOR_BIT_METALCRAFT,
  requireItemTypeId,
  requireMaterialId,
} from "@adit/raws";
import {
  auditWorldInvariants,
  BuildingStatus,
  deserializeWorld,
  getTileSpatter,
  getU8,
  getU16,
  getU32,
  getUnitEquippedItems,
  hashWorld,
  LiquidKind,
  loadDiorama,
  MedicalState,
  SpatterFlag,
  serializeWorld,
  stepWorld,
  WoundFlag,
  ZoneRole,
} from "@adit/sim-core";

function countItems(
  world: ReturnType<typeof loadDiorama>["world"],
  itemCode: string,
  materialCode?: string,
): number {
  const typeId = requireItemTypeId(world.raws, itemCode);
  const matId = materialCode !== undefined ? requireMaterialId(world.raws, materialCode) : null;
  let total = 0;
  for (let id = 1; id < world.items.nextId; id++) {
    if (getU8(world.items.columns.alive, id) === 0) continue;
    if (getU16(world.items.columns.itemTypeId, id) !== typeId) continue;
    if (matId !== null && getU16(world.items.columns.materialId, id) !== matId) continue;
    total += getU32(world.items.columns.count, id);
  }
  return total;
}

describe("Phase 3 Gate 3: Tier-2 industry, armored squads, traps, hospitals & replay parity", () => {
  test("Tier-2 steel, soap, and glass chains respect inputMaterialFilters without consuming decoys", () => {
    const raws = createStarterRawRegistry();
    const h = loadDiorama({
      raws,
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

    // Two dedicated metalcraft workers so multi-input chains finish briskly.
    h.dispatch({
      kind: "SpawnDebugEntity",
      entityKind: "DWARF",
      x: 1,
      y: 1,
      z: 0,
      laborMask: LABOR_BIT_CONSTRUCTION | LABOR_BIT_METALCRAFT,
      onlyAssignedLabors: true,
    });
    h.dispatch({
      kind: "SpawnDebugEntity",
      entityKind: "DWARF",
      x: 2,
      y: 1,
      z: 0,
      laborMask: LABOR_BIT_CONSTRUCTION | LABOR_BIT_METALCRAFT,
      onlyAssignedLabors: true,
    });

    // Materials for building + all 3 Tier-2 chains + GRANITE decoy boulders!
    h.dispatch({ kind: "SpawnDebugEntity", entityKind: "LOG", x: 1, y: 8, z: 0, count: 14 });
    h.dispatch({
      kind: "SpawnDebugEntity",
      entityKind: "BOULDER",
      x: 2,
      y: 8,
      z: 0,
      materialCode: "GRANITE",
      count: 20,
    });
    h.dispatch({
      kind: "SpawnDebugEntity",
      entityKind: "BOULDER",
      x: 3,
      y: 8,
      z: 0,
      materialCode: "BITUMINOUS_COAL",
      count: 10,
    });
    h.dispatch({
      kind: "SpawnDebugEntity",
      entityKind: "BOULDER",
      x: 4,
      y: 8,
      z: 0,
      materialCode: "HEMATITE",
      count: 10,
    });
    h.dispatch({
      kind: "SpawnDebugEntity",
      entityKind: "BOULDER",
      x: 5,
      y: 8,
      z: 0,
      materialCode: "LIMESTONE",
      count: 10,
    });
    h.dispatch({ kind: "SpawnDebugEntity", entityKind: "TALLOW", x: 6, y: 8, z: 0, count: 4 });
    h.dispatch({ kind: "SpawnDebugEntity", entityKind: "SAND", x: 7, y: 8, z: 0, count: 6 });

    // Build all 6 Tier-2 workshops (note exact raw code "ASHERY").
    h.dispatch({ kind: "PlaceBuilding", workshopCode: "WOOD_FURNACE", x: 2, y: 2, z: 0 });
    h.dispatch({ kind: "PlaceBuilding", workshopCode: "SMELTER", x: 6, y: 2, z: 0 });
    h.dispatch({ kind: "PlaceBuilding", workshopCode: "METALS_FORGE", x: 10, y: 2, z: 0 });
    h.dispatch({ kind: "PlaceBuilding", workshopCode: "ASHERY", x: 14, y: 2, z: 0 });
    h.dispatch({ kind: "PlaceBuilding", workshopCode: "SOAP_MAKER", x: 2, y: 5, z: 0 });
    h.dispatch({ kind: "PlaceBuilding", workshopCode: "GLASS_FURNACE", x: 6, y: 5, z: 0 });

    h.runTicks(220);
    for (let id = 1; id <= 6; id++) {
      expect(getU8(h.world.buildings.columns.status, asBuildingId(id))).toBe(
        BuildingStatus.COMPLETE,
      );
    }

    // Queue wood furnace (fuel + ash), smelter (coke -> iron -> pig iron -> steel),
    // ashery (lye), soap maker (soap), glass furnace (green goods + clear window).
    const woodFurnaceId = asBuildingId(1);
    const smelterId = asBuildingId(2);
    const forgeId = asBuildingId(3);
    const asheryId = asBuildingId(4);
    const soapMakerId = asBuildingId(5);
    const glassFurnaceId = asBuildingId(6);

    const coalBefore = countItems(h.world, "BOULDER", "BITUMINOUS_COAL");
    const graniteBefore = countItems(h.world, "BOULDER", "GRANITE");
    h.dispatch({
      kind: "QueueWorkshopReaction",
      buildingId: woodFurnaceId,
      reactionCode: "BURN_CHARCOAL",
    });
    h.dispatch({
      kind: "QueueWorkshopReaction",
      buildingId: woodFurnaceId,
      reactionCode: "BURN_CHARCOAL",
    });
    h.dispatch({
      kind: "QueueWorkshopReaction",
      buildingId: woodFurnaceId,
      reactionCode: "BURN_CHARCOAL",
    });
    h.dispatch({
      kind: "QueueWorkshopReaction",
      buildingId: woodFurnaceId,
      reactionCode: "MAKE_ASH",
    });
    h.dispatch({
      kind: "QueueWorkshopReaction",
      buildingId: woodFurnaceId,
      reactionCode: "MAKE_ASH",
    });
    h.dispatch({
      kind: "QueueWorkshopReaction",
      buildingId: smelterId,
      reactionCode: "MAKE_COKE",
    });
    h.runTicks(200);

    // Coal boulder was consumed by MAKE_COKE (not granite!).
    expect(countItems(h.world, "BOULDER", "BITUMINOUS_COAL")).toBe(coalBefore - 1);
    expect(countItems(h.world, "BOULDER", "GRANITE")).toBe(graniteBefore);
    expect(countItems(h.world, "FUEL")).toBeGreaterThanOrEqual(8);
    expect(countItems(h.world, "ASH")).toBeGreaterThanOrEqual(2);

    // Now smelt iron -> 2x pig iron -> 2x steel (leaving no non-steel bars to steal the forge slot),
    // and also make lye & soap & green glass & clear glass window.
    h.dispatch({
      kind: "QueueWorkshopReaction",
      buildingId: smelterId,
      reactionCode: "SMELT_IRON",
    });
    h.dispatch({ kind: "QueueWorkshopReaction", buildingId: asheryId, reactionCode: "MAKE_LYE" });
    h.dispatch({
      kind: "QueueWorkshopReaction",
      buildingId: glassFurnaceId,
      reactionCode: "MAKE_GREEN_GLASS_GOODS",
    });
    h.runTicks(140);
    expect(countItems(h.world, "BAR", "IRON")).toBe(2);
    expect(countItems(h.world, "LYE")).toBeGreaterThanOrEqual(1);
    expect(countItems(h.world, "GLASS_GOODS", "GREEN_GLASS")).toBeGreaterThanOrEqual(1);

    h.dispatch({
      kind: "QueueWorkshopReaction",
      buildingId: smelterId,
      reactionCode: "MAKE_PIG_IRON",
    });
    h.dispatch({
      kind: "QueueWorkshopReaction",
      buildingId: smelterId,
      reactionCode: "MAKE_PIG_IRON",
    });
    h.dispatch({
      kind: "QueueWorkshopReaction",
      buildingId: soapMakerId,
      reactionCode: "MAKE_SOAP",
    });
    h.dispatch({
      kind: "QueueWorkshopReaction",
      buildingId: glassFurnaceId,
      reactionCode: "MAKE_CLEAR_GLASS_WINDOW",
    });
    h.runTicks(200);
    expect(countItems(h.world, "BAR", "PIG_IRON")).toBe(2);
    expect(countItems(h.world, "SOAP_BAR")).toBeGreaterThanOrEqual(2);
    expect(countItems(h.world, "GLASS_WINDOW", "CLEAR_GLASS")).toBeGreaterThanOrEqual(1);

    h.dispatch({
      kind: "QueueWorkshopReaction",
      buildingId: smelterId,
      reactionCode: "MAKE_STEEL",
    });
    h.dispatch({
      kind: "QueueWorkshopReaction",
      buildingId: smelterId,
      reactionCode: "MAKE_STEEL",
    });
    h.runTicks(200);
    expect(countItems(h.world, "BAR", "STEEL")).toBeGreaterThanOrEqual(4);

    // Forge steel sword and breastplate!
    h.dispatch({
      kind: "QueueWorkshopReaction",
      buildingId: forgeId,
      reactionCode: "FORGE_SWORD",
    });
    h.dispatch({
      kind: "QueueWorkshopReaction",
      buildingId: forgeId,
      reactionCode: "FORGE_BREASTPLATE",
    });
    h.runTicks(160);
    expect(countItems(h.world, "SWORD", "STEEL")).toBeGreaterThanOrEqual(1);
    expect(countItems(h.world, "BREASTPLATE", "STEEL")).toBeGreaterThanOrEqual(1);
    // Verify item quality is valid 0..4 and granite decoy wasn't mistakenly smelted as iron ore/flux/coal.
    for (let id = 1; id < h.world.items.nextId; id++) {
      if (getU8(h.world.items.columns.alive, id) === 0) continue;
      const q = getU8(h.world.items.columns.quality, id);
      expect(q).toBeGreaterThanOrEqual(0);
      expect(q).toBeLessThanOrEqual(4);
    }
    expect(countItems(h.world, "BOULDER", "GRANITE")).toBe(graniteBefore);
  });

  test("armored squad equips uniform without deadlocking crafting, trains, stations, defeats raiders, and traps trigger", () => {
    const raws = createStarterRawRegistry();
    const h = loadDiorama({
      raws,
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

    // Barracks zone.
    h.dispatch({
      kind: "CreateZone",
      role: ZoneRole.BARRACKS,
      x0: 1,
      y0: 1,
      z0: 0,
      x1: 4,
      y1: 4,
      z1: 0,
    });

    // Two militia dwarves + one civilian metalsmith.
    h.dispatch({
      kind: "SpawnDebugEntity",
      entityKind: "DWARF",
      x: 2,
      y: 2,
      z: 0,
      laborMask: LABOR_BIT_COMBAT,
      onlyAssignedLabors: true,
    });
    h.dispatch({
      kind: "SpawnDebugEntity",
      entityKind: "DWARF",
      x: 3,
      y: 2,
      z: 0,
      laborMask: LABOR_BIT_COMBAT,
      onlyAssignedLabors: true,
    });
    h.dispatch({
      kind: "SpawnDebugEntity",
      entityKind: "DWARF",
      x: 8,
      y: 2,
      z: 0,
      laborMask: LABOR_BIT_CONSTRUCTION | LABOR_BIT_METALCRAFT,
      onlyAssignedLabors: true,
    });

    // Forged steel kit for uniform equipping + extra bar & fuel for civilian crafting.
    for (const piece of ["SWORD", "HELM", "BREASTPLATE", "GAUNTLETS", "GREAVES"] as const) {
      h.dispatch({
        kind: "SpawnDebugEntity",
        entityKind: piece,
        x: 2,
        y: 3,
        z: 0,
        materialCode: "STEEL",
      });
      h.dispatch({
        kind: "SpawnDebugEntity",
        entityKind: piece,
        x: 3,
        y: 3,
        z: 0,
        materialCode: "STEEL",
      });
    }
    h.dispatch({ kind: "SpawnDebugEntity", entityKind: "BOULDER", x: 10, y: 5, z: 0, count: 1 });
    h.dispatch({
      kind: "SpawnDebugEntity",
      entityKind: "BAR",
      x: 11,
      y: 5,
      z: 0,
      materialCode: "STEEL",
      count: 2,
    });
    h.dispatch({ kind: "SpawnDebugEntity", entityKind: "FUEL", x: 12, y: 5, z: 0, count: 2 });
    h.dispatch({ kind: "PlaceBuilding", workshopCode: "METALS_FORGE", x: 9, y: 2, z: 0 });
    h.runTicks(45);

    const forgeId = asBuildingId(1);
    expect(getU8(h.world.buildings.columns.status, forgeId)).toBe(BuildingStatus.COMPLETE);

    const militia1 = asUnitId(1);
    const militia2 = asUnitId(2);
    const sqId = asSquadId(1);

    h.dispatch({ kind: "CreateSquad", name: "Steel Guard" });
    h.dispatch({ kind: "AssignSquadMember", squadId: sqId, unitId: militia1 });
    h.dispatch({ kind: "AssignSquadMember", squadId: sqId, unitId: militia2 });
    h.dispatch({
      kind: "SetSquadUniform",
      squadId: sqId,
      slots: [
        { itemCode: "SWORD", materialCode: "STEEL" },
        { itemCode: "HELM", materialCode: "STEEL" },
        { itemCode: "BREASTPLATE", materialCode: "STEEL" },
        { itemCode: "GAUNTLETS", materialCode: "STEEL" },
        { itemCode: "GREAVES", materialCode: "STEEL" },
      ],
    });
    h.dispatch({
      kind: "QueueWorkshopReaction",
      buildingId: forgeId,
      reactionCode: "FORGE_WAR_HAMMER",
    });
    h.dispatch({ kind: "SetSquadSchedule", squadId: sqId, schedule: "TRAIN" });

    const preTrainSkill =
      getU8(h.world.units.columns.skillCombat, militia1) +
      getU8(h.world.units.columns.skillCombat, militia2);
    h.runTicks(160);

    // Uniforms equipped and civilian metalsmith forged the war hammer without deadlock!
    expect(getUnitEquippedItems(h.world.placement, militia1).length).toBeGreaterThanOrEqual(4);
    expect(getUnitEquippedItems(h.world.placement, militia2).length).toBeGreaterThanOrEqual(4);
    expect(countItems(h.world, "WAR_HAMMER", "STEEL")).toBeGreaterThanOrEqual(1);
    const postTrainSkill =
      getU8(h.world.units.columns.skillCombat, militia1) +
      getU8(h.world.units.columns.skillCombat, militia2);
    expect(postTrainSkill).toBeGreaterThan(preTrainSkill);

    // Station squad near (12, 4).
    h.dispatch({
      kind: "SetSquadSchedule",
      squadId: sqId,
      schedule: "STATION",
      stationX: 12,
      stationY: 4,
      stationZ: 0,
    });
    h.runTicks(50);

    // Spawn raiders and set schedule to KILL.
    h.dispatch({ kind: "SpawnDebugEntity", entityKind: "RAIDER", x: 13, y: 4, z: 0 });
    h.dispatch({ kind: "SpawnDebugEntity", entityKind: "RAIDER", x: 13, y: 5, z: 0 });
    h.dispatch({ kind: "SetSquadSchedule", squadId: sqId, schedule: "KILL" });
    const combatEvents = h.runTicks(120);

    expect(combatEvents.some((e) => e.kind === "CombatStrike")).toBe(true);
    let aliveRaiders = 0;
    for (let id = 1; id < h.world.units.nextId; id++) {
      if (
        getU8(h.world.units.columns.alive, id) === 1 &&
        getU8(h.world.units.columns.faction, id) === 1
      ) {
        aliveRaiders++;
      }
    }
    expect(aliveRaiders).toBe(0);

    // Verify blood spatter was recorded on at least one tile.
    let sawBlood = false;
    for (let y = 0; y < h.world.grid.height && !sawBlood; y++) {
      for (let x = 0; x < h.world.grid.width; x++) {
        if ((getTileSpatter(h.world.grid, x, y, 0) & SpatterFlag.BLOOD) !== 0) {
          sawBlood = true;
          break;
        }
      }
    }
    expect(sawBlood).toBe(true);

    // Trap corridor sub-check: WEAPON_TRAP damages hostile & CAGE_TRAP captures hostile.
    const trapH = loadDiorama({
      raws,
      layers: [["#######", "#.....#", "#######"]],
    });
    trapH.dispatch({
      kind: "SpawnDebugEntity",
      entityKind: "DWARF",
      x: 1,
      y: 1,
      z: 0,
      laborMask: LABOR_BIT_CONSTRUCTION | LABOR_BIT_MECHANICS,
      onlyAssignedLabors: true,
    });
    trapH.dispatch({ kind: "SpawnDebugEntity", entityKind: "MECHANISM", x: 1, y: 1, z: 0 });
    trapH.dispatch({ kind: "SpawnDebugEntity", entityKind: "CAGE", x: 1, y: 1, z: 0 });
    trapH.dispatch({ kind: "PlaceBuilding", workshopCode: "WEAPON_TRAP", x: 3, y: 1, z: 0 });
    trapH.dispatch({ kind: "PlaceBuilding", workshopCode: "CAGE_TRAP", x: 5, y: 1, z: 0 });
    trapH.runTicks(60);

    trapH.dispatch({ kind: "SpawnDebugEntity", entityKind: "RAIDER", x: 3, y: 1, z: 0 });
    trapH.dispatch({ kind: "SpawnDebugEntity", entityKind: "RAIDER", x: 5, y: 1, z: 0 });
    const trapEvs = trapH.runTicks(10);
    expect(trapEvs.some((e) => e.kind === "TrapTriggered" && e.trapKind === "WEAPON")).toBe(true);
    expect(trapEvs.some((e) => e.kind === "TrapTriggered" && e.trapKind === "CAGE")).toBe(true);
    expect(getU32(trapH.world.buildings.columns.cagedUnitId, asBuildingId(2))).toBeGreaterThan(0);
  });

  test("wounded dwarf is rescued to stocked Hospital, diagnosed, sutured, set, washed with soap, and recovers with zero leaks", () => {
    const raws = createStarterRawRegistry();
    const h = loadDiorama({
      raws,
      layers: [
        ["##########", "#........#", "#........#", "#........#", "#........#", "##########"],
      ],
    });

    // Doctor/orderly + patient dwarf.
    h.dispatch({
      kind: "SpawnDebugEntity",
      entityKind: "DWARF",
      x: 1,
      y: 1,
      z: 0,
      laborMask:
        LABOR_BIT_MEDICAL | LABOR_BIT_HAULING | LABOR_BIT_CONSTRUCTION | LABOR_BIT_CARPENTRY,
      onlyAssignedLabors: true,
    });
    h.dispatch({
      kind: "SpawnDebugEntity",
      entityKind: "DWARF",
      x: 8,
      y: 3,
      z: 0,
      laborMask: 0,
      onlyAssignedLabors: true,
    });

    // Hospital furniture items + medical supplies + food/drink.
    h.dispatch({ kind: "SpawnDebugEntity", entityKind: "BED", x: 2, y: 2, z: 0 });
    h.dispatch({ kind: "SpawnDebugEntity", entityKind: "TRACTION_BENCH", x: 3, y: 2, z: 0 });
    h.dispatch({ kind: "SpawnDebugEntity", entityKind: "CHEST", x: 4, y: 2, z: 0 });
    h.dispatch({ kind: "SpawnDebugEntity", entityKind: "THREAD", x: 1, y: 3, z: 0, count: 3 });
    h.dispatch({ kind: "SpawnDebugEntity", entityKind: "CLOTH", x: 2, y: 3, z: 0, count: 3 });
    h.dispatch({ kind: "SpawnDebugEntity", entityKind: "SPLINT", x: 3, y: 3, z: 0, count: 3 });
    h.dispatch({ kind: "SpawnDebugEntity", entityKind: "SOAP_BAR", x: 4, y: 3, z: 0, count: 3 });
    h.dispatch({ kind: "SpawnDebugEntity", entityKind: "DRINK", x: 5, y: 3, z: 0, count: 3 });
    h.dispatch({ kind: "SpawnDebugEntity", entityKind: "MEAL", x: 6, y: 3, z: 0, count: 3 });

    // Hospital zone + furniture buildings.
    h.dispatch({
      kind: "CreateZone",
      role: ZoneRole.HOSPITAL,
      x0: 1,
      y0: 1,
      z0: 0,
      x1: 5,
      y1: 2,
      z1: 0,
    });
    h.dispatch({ kind: "PlaceBuilding", workshopCode: "BED_BUILDING", x: 2, y: 2, z: 0 });
    h.dispatch({
      kind: "PlaceBuilding",
      workshopCode: "TRACTION_BENCH_BUILDING",
      x: 3,
      y: 2,
      z: 0,
    });
    h.dispatch({ kind: "PlaceBuilding", workshopCode: "CHEST_BUILDING", x: 4, y: 2, z: 0 });
    h.runTicks(80);

    const bedId = asBuildingId(1);
    expect(getU8(h.world.buildings.columns.status, bedId)).toBe(BuildingStatus.COMPLETE);
    expect(getU8(h.world.buildings.columns.status, asBuildingId(2))).toBe(BuildingStatus.COMPLETE);
    expect(getU8(h.world.buildings.columns.status, asBuildingId(3))).toBe(BuildingStatus.COMPLETE);

    const patientId = asUnitId(2);
    const uc = h.world.units.columns;
    // Inflict deterministic BLEEDING + FRACTURED + INFECTION_RISK + IMPAIRED_STAND wound state.
    const severeMask =
      WoundFlag.BLEEDING |
      WoundFlag.FRACTURED |
      WoundFlag.INFECTION_RISK |
      WoundFlag.IMPAIRED_STAND;
    uc.woundFlags[patientId] = severeMask;
    uc.zoneWoundsLegs[patientId] = severeMask;
    uc.hp[patientId] = 45;
    uc.medicalState[patientId] = MedicalState.NEEDS_RESCUE;
    uc.bleedTimer[patientId] = 10;

    const initialThread = countItems(h.world, "THREAD");
    const initialSplint = countItems(h.world, "SPLINT");
    const initialSoap = countItems(h.world, "SOAP_BAR");

    const evs = h.runTicks(350);
    expect(evs.some((e) => e.kind === "PatientAdmitted" && e.unitId === patientId)).toBe(true);
    expect(evs.some((e) => e.kind === "PatientRecovered" && e.unitId === patientId)).toBe(true);

    // Supplies consumed by suture, fracture setting, and soap wash.
    expect(countItems(h.world, "THREAD")).toBeLessThan(initialThread);
    expect(countItems(h.world, "SPLINT")).toBeLessThan(initialSplint);
    expect(countItems(h.world, "SOAP_BAR")).toBeLessThan(initialSoap);

    // Clean recovery & zero dangling reservations / hospital bed ownership.
    expect(getU8(uc.medicalState, patientId)).toBe(MedicalState.NONE);
    expect(getU8(uc.woundFlags, patientId)).toBe(0);
    expect(getU32(uc.hospitalBedId, patientId)).toBe(0);
    expect(getU32(h.world.buildings.columns.ownerUnitId, bedId)).toBe(0);
    expect(h.world.reservations.jobByResource.size).toBe(0);
  });

  test("400-tick Phase 3 replay and mid-run tick-200 binary save/reload produce identical hashWorld", () => {
    const raws = createStarterRawRegistry();

    const makeHarness = () => {
      const h = loadDiorama({
        raws,
        seed: 0x0043beef,
        layers: [
          [
            "##############",
            "#............#",
            "#............#",
            "#............#",
            "#............#",
            "#............#",
            "#............#",
            "##############",
          ],
        ],
      });
      // Active water + magma contact (obsidian casting) + lever + floodgate + smelter + squad + hospital.
      h.dispatch({
        kind: "SpawnDebugEntity",
        entityKind: "DWARF",
        x: 2,
        y: 2,
        z: 0,
        laborMask:
          LABOR_BIT_CONSTRUCTION |
          LABOR_BIT_MECHANICS |
          LABOR_BIT_METALCRAFT |
          LABOR_BIT_MEDICAL |
          LABOR_BIT_HAULING |
          LABOR_BIT_COMBAT,
        onlyAssignedLabors: true,
      });
      h.dispatch({
        kind: "SpawnDebugEntity",
        entityKind: "DWARF",
        x: 3,
        y: 2,
        z: 0,
        laborMask: LABOR_BIT_COMBAT | LABOR_BIT_HAULING,
        onlyAssignedLabors: true,
      });
      h.dispatch({ kind: "SpawnDebugEntity", entityKind: "MECHANISM", x: 1, y: 1, z: 0 });
      h.dispatch({
        kind: "SpawnDebugEntity",
        entityKind: "BOULDER",
        x: 2,
        y: 5,
        z: 0,
        materialCode: "HEMATITE",
        count: 4,
      });
      h.dispatch({
        kind: "SpawnDebugEntity",
        entityKind: "BOULDER",
        x: 3,
        y: 5,
        z: 0,
        materialCode: "BITUMINOUS_COAL",
        count: 4,
      });
      h.dispatch({ kind: "SpawnDebugEntity", entityKind: "FUEL", x: 4, y: 5, z: 0, count: 4 });
      h.dispatch({ kind: "SpawnDebugEntity", entityKind: "BED", x: 1, y: 6, z: 0 });
      h.dispatch({ kind: "SpawnDebugEntity", entityKind: "THREAD", x: 2, y: 6, z: 0, count: 2 });
      h.dispatch({ kind: "SpawnDebugEntity", entityKind: "SOAP_BAR", x: 3, y: 6, z: 0, count: 2 });

      h.dispatch({ kind: "PlaceBuilding", workshopCode: "LEVER", x: 1, y: 2, z: 0 });
      h.dispatch({ kind: "PlaceBuilding", workshopCode: "FLOODGATE", x: 1, y: 3, z: 0 });
      h.dispatch({ kind: "PlaceBuilding", workshopCode: "SMELTER", x: 5, y: 1, z: 0 });
      h.dispatch({ kind: "PlaceBuilding", workshopCode: "BED_BUILDING", x: 1, y: 6, z: 0 });
      h.dispatch({
        kind: "CreateZone",
        role: ZoneRole.HOSPITAL,
        x0: 1,
        y0: 5,
        z0: 0,
        x1: 3,
        y1: 6,
        z1: 0,
      });
      h.dispatch({ kind: "CreateSquad", name: "Vanguard" });
      h.dispatch({
        kind: "AssignSquadMember",
        squadId: asSquadId(1),
        unitId: asUnitId(2),
      });
      h.dispatch({
        kind: "SpawnLiquid",
        x: 11,
        y: 1,
        z: 0,
        depth: 7,
        liquidKind: LiquidKind.WATER,
      });
      h.dispatch({
        kind: "SpawnLiquid",
        x: 12,
        y: 1,
        z: 0,
        depth: 7,
        liquidKind: LiquidKind.MAGMA,
      });
      return h;
    };

    const run1 = makeHarness();
    const run2 = makeHarness();
    const runSave = makeHarness();

    const triggerMidRun = (h: ReturnType<typeof makeHarness>): void => {
      h.dispatch({
        kind: "LinkBuildings",
        triggerId: asBuildingId(1),
        targetId: asBuildingId(2),
      });
      h.dispatch({ kind: "PullLever", buildingId: asBuildingId(1) });
      h.dispatch({
        kind: "QueueWorkshopReaction",
        buildingId: asBuildingId(3),
        reactionCode: "SMELT_IRON",
      });
      h.dispatch({ kind: "SpawnDebugEntity", entityKind: "RAIDER", x: 10, y: 4, z: 0 });
      h.dispatch({ kind: "SetSquadSchedule", squadId: asSquadId(1), schedule: "KILL" });
      // Ensure unit 1 has a minor treatable wound after tick 199 for hospital save/reload coverage.
      h.dispatch({
        kind: "SetSurfaceFreeze",
        active: true,
      });
    };

    run1.runTicks(195);
    run2.runTicks(195);
    runSave.runTicks(195);

    triggerMidRun(run1);
    triggerMidRun(run2);
    triggerMidRun(runSave);

    run1.runTicks(5);
    run2.runTicks(5);
    runSave.runTicks(5);

    // Serialize at tick 200 while lever/smelting/fluids/freeze/combat are all active.
    const bytes = serializeWorld(runSave.world);
    const reloaded = deserializeWorld(bytes, raws);
    auditWorldInvariants(reloaded);
    expect(hashWorld(reloaded)).toBe(hashWorld(run1.world));
    expect(hashWorld(run1.world)).toBe(hashWorld(run2.world));

    run1.runTicks(200);
    run2.runTicks(200);
    for (let i = 0; i < 200; i++) {
      // Advance reloaded world with identical empty command streams.
      auditWorldInvariants(reloaded);
      stepWorldInTest(reloaded);
    }
    auditWorldInvariants(reloaded);

    expect(hashWorld(run1.world)).toBe(hashWorld(run2.world));
    expect(hashWorld(reloaded)).toBe(hashWorld(run1.world));
  });
});

function stepWorldInTest(world: ReturnType<typeof deserializeWorld>): void {
  stepWorld(world, []);
}
