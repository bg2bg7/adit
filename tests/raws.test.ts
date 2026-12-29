import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";
import {
  ALL_LABOR_TAGS,
  compileRawRegistry,
  createStarterRawRegistry,
  getItemTypeDef,
  getMaterialDef,
  getReactionDef,
  getReactionsForWorkshop,
  getWorkshopTypeDef,
  MAT_AIR,
  NO_ITEM_TYPE,
  NUM_LABORS,
  requireCreatureTypeId,
  requireItemTypeId,
  requireMaterialId,
  requireReactionId,
  requireWorkshopTypeId,
  STARTER_RAW_SOURCES,
} from "@adit/raws";

const REPO_ROOT = path.resolve(import.meta.dir, "..");

describe("@adit/raws TOML loader and immutable registry", () => {
  test("data/raws/*.toml on disk match embedded STARTER_RAW_SOURCES and compile identically", () => {
    const materials = readFileSync(path.join(REPO_ROOT, "data/raws/materials.toml"), "utf8");
    const items = readFileSync(path.join(REPO_ROOT, "data/raws/items.toml"), "utf8");
    const creatures = readFileSync(path.join(REPO_ROOT, "data/raws/creatures.toml"), "utf8");
    const workshops = readFileSync(path.join(REPO_ROOT, "data/raws/workshops.toml"), "utf8");
    const reactions = readFileSync(path.join(REPO_ROOT, "data/raws/reactions.toml"), "utf8");

    expect(materials).toBe(STARTER_RAW_SOURCES.materials);
    expect(items).toBe(STARTER_RAW_SOURCES.items);
    expect(creatures).toBe(STARTER_RAW_SOURCES.creatures);
    expect(workshops).toBe(STARTER_RAW_SOURCES.workshops);
    expect(reactions).toBe(STARTER_RAW_SOURCES.reactions);

    const diskRegistry = compileRawRegistry({
      materials,
      items,
      creatures,
      workshops,
      reactions,
    });
    const starter = createStarterRawRegistry();

    expect(diskRegistry).toEqual(starter);
    expect(Object.isFrozen(starter)).toBe(true);
    expect(Object.isFrozen(starter.materialsById)).toBe(true);
    expect(Object.isFrozen(starter.itemTypesById)).toBe(true);
    expect(Object.isFrozen(starter.creatureTypesById)).toBe(true);
    expect(Object.isFrozen(starter.workshopTypesById)).toBe(true);
    expect(Object.isFrozen(starter.reactionsById)).toBe(true);
  });

  test("resolves functional rock classes, tools, stackables, Phase 2 workshops, reactions, and creatures", () => {
    const raws = createStarterRawRegistry();
    expect(raws.materialsById[MAT_AIR]).toBeUndefined();
    expect(NUM_LABORS).toBe(13);
    expect(ALL_LABOR_TAGS.length).toBe(13);

    const limestone = getMaterialDef(raws, requireMaterialId(raws, "LIMESTONE"));
    const obsidian = getMaterialDef(raws, requireMaterialId(raws, "OBSIDIAN"));
    const steel = getMaterialDef(raws, requireMaterialId(raws, "STEEL"));
    const sand = getMaterialDef(raws, requireMaterialId(raws, "SILICA_SAND"));
    const soap = getMaterialDef(raws, requireMaterialId(raws, "SOAP"));
    const loam = getMaterialDef(raws, requireMaterialId(raws, "LOAM"));
    const plumpHelmet = getMaterialDef(raws, requireMaterialId(raws, "PLUMP_HELMET"));
    const wine = getMaterialDef(raws, requireMaterialId(raws, "DWARVEN_WINE"));
    const boulderId = requireItemTypeId(raws, "BOULDER");
    const pick = getItemTypeDef(raws, requireItemTypeId(raws, "PICK"));
    const boulder = getItemTypeDef(raws, boulderId);
    const dwarfId = requireCreatureTypeId(raws, "DWARF");
    const raiderId = requireCreatureTypeId(raws, "GOBLIN_RAIDER");

    expect(limestone.materialClass).toBe("FLUX");
    expect(limestone.mineDropItemTypeId).toBe(boulderId);
    expect(obsidian.materialClass).toBe("OBSIDIAN");
    expect(steel.materialClass).toBe("METAL");
    expect(steel.hardness).toBe(10);
    expect(sand.materialClass).toBe("SAND");
    expect(soap.materialClass).toBe("CHEMICAL");
    expect(loam.mineDropItemTypeId).toBe(NO_ITEM_TYPE);
    expect(plumpHelmet.materialClass).toBe("PLANT");
    expect(wine.materialClass).toBe("DRINK");
    expect(pick.isMiningTool).toBe(true);
    expect(pick.stackable).toBe(false);
    expect(boulder.stackable).toBe(true);
    expect(boulder.maxStack).toBe(100);
    expect(raws.creatureTypesById[dwarfId]?.code).toBe("DWARF");
    expect(raws.creatureTypesById[raiderId]?.code).toBe("GOBLIN_RAIDER");

    const stillId = requireWorkshopTypeId(raws, "STILL");
    const still = getWorkshopTypeDef(raws, stillId);
    expect(still.width).toBe(3);
    expect(still.height).toBe(3);
    expect(still.labor).toBe("BREWING");

    const farmId = requireWorkshopTypeId(raws, "FARM_PLOT");
    expect(getWorkshopTypeDef(raws, farmId).requiresSoilOrMud).toBe(true);

    const axe = getItemTypeDef(raws, requireItemTypeId(raws, "AXE"));
    expect(axe.isWoodcuttingTool).toBe(true);
    expect(axe.stackable).toBe(false);

    const wagon = getWorkshopTypeDef(raws, requireWorkshopTypeId(raws, "EMBARK_WAGON"));
    expect(wagon.kind).toBe("FURNITURE");
    expect(wagon.width).toBe(3);
    expect(wagon.height).toBe(1);
    expect(wagon.blocksMovement).toBe(false);
    expect(wagon.buildItemCount).toBe(4);

    const doorId = requireWorkshopTypeId(raws, "DOOR_BUILDING");
    expect(getWorkshopTypeDef(raws, doorId).isDoor).toBe(true);

    const brew = getReactionDef(raws, requireReactionId(raws, "BREW_DRINK"));
    expect(brew.workshopTypeId).toBe(stillId);
    expect(brew.outputCounts).toEqual([5, 1]);
    expect(brew.outputMaterialCodes).toEqual(["DWARVEN_WINE", "PLUMP_HELMET"]);
    expect(brew.inputMaterialFilters).toEqual(["ANY"]);

    const makeSteel = getReactionDef(raws, requireReactionId(raws, "MAKE_STEEL"));
    expect(makeSteel.inputMaterialFilters).toEqual(["PIG_IRON", "IRON_ORE", "FLUX", "ANY"]);
    expect(makeSteel.outputMaterialCodes).toEqual(["STEEL"]);

    const makeSoap = getReactionDef(raws, requireReactionId(raws, "MAKE_SOAP"));
    expect(makeSoap.outputMaterialCodes).toEqual(["SOAP"]);

    const makeClearGlass = getReactionDef(raws, requireReactionId(raws, "MAKE_CLEAR_GLASS_WINDOW"));
    expect(makeClearGlass.outputMaterialCodes).toEqual(["CLEAR_GLASS"]);

    const emerald = getMaterialDef(raws, requireMaterialId(raws, "EMERALD"));
    const roughGemId = requireItemTypeId(raws, "ROUGH_GEM");
    expect(emerald.materialClass).toBe("GEM");
    expect(emerald.mineDropItemTypeId).toBe(roughGemId);

    const coin = getItemTypeDef(raws, requireItemTypeId(raws, "COIN"));
    expect(coin.maxStack).toBe(500);
    expect(coin.stackable).toBe(true);

    expect(raws.creatureTypesById[requireCreatureTypeId(raws, "SHEEP")]?.code).toBe("SHEEP");
    expect(raws.creatureTypesById[requireCreatureTypeId(raws, "COW")]?.code).toBe("COW");
    expect(raws.creatureTypesById[requireCreatureTypeId(raws, "POULTRY")]?.code).toBe("POULTRY");

    const mintCoins = getReactionDef(raws, requireReactionId(raws, "MINT_COINS"));
    expect(mintCoins.outputCounts).toEqual([50]);
    const cookRoast = getReactionDef(raws, requireReactionId(raws, "COOK_LAVISH_ROAST"));
    expect(cookRoast.outputMaterialCodes).toEqual(["ROAST_MEAT"]);
    const cutGems = getReactionDef(raws, requireReactionId(raws, "CUT_GEMS"));
    expect(cutGems.outputMaterialCodes).toEqual(["INHERIT"]);

    const carpReactions = getReactionsForWorkshop(raws, requireWorkshopTypeId(raws, "CARPENTER"));
    expect(carpReactions.length).toBeGreaterThanOrEqual(4);
  });

  test("rejects malformed TOML, duplicate IDs, unknown references, and invalid maxStack", () => {
    expect(() =>
      compileRawRegistry({
        ...STARTER_RAW_SOURCES,
        materials: STARTER_RAW_SOURCES.materials.replace(
          'mineDropItem = "BOULDER"',
          'mineDropItem = "NOPE"',
        ),
      }),
    ).toThrow(/Unknown mineDropItem/);

    expect(() =>
      compileRawRegistry({
        ...STARTER_RAW_SOURCES,
        items: `${STARTER_RAW_SOURCES.items}\n[[item]]\nid = "PICK"\nname = "Dup"\nstackable = false\nmaxStack = 1\ntags = []\n`,
      }),
    ).toThrow(/Duplicate item id/);

    expect(() =>
      compileRawRegistry({
        ...STARTER_RAW_SOURCES,
        items: STARTER_RAW_SOURCES.items.replace("maxStack = 1", "maxStack = 5"),
      }),
    ).toThrow(/must have maxStack = 1/);

    expect(() =>
      compileRawRegistry({
        ...STARTER_RAW_SOURCES,
        reactions: STARTER_RAW_SOURCES.reactions.replace(
          'workshopCode = "CARPENTER"',
          'workshopCode = "MISSING_WS"',
        ),
      }),
    ).toThrow(/Unknown workshopCode/);

    expect(() =>
      compileRawRegistry({
        ...STARTER_RAW_SOURCES,
        workshops: STARTER_RAW_SOURCES.workshops.replace(
          'labor = "CARPENTRY"',
          'labor = "NOPE_LABOR"',
        ),
      }),
    ).toThrow(/Unknown workshop labor/);
  });
});
