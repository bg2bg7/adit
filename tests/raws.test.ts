import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";
import {
  compileRawRegistry,
  createStarterRawRegistry,
  getItemTypeDef,
  getMaterialDef,
  MAT_AIR,
  NO_ITEM_TYPE,
  requireCreatureTypeId,
  requireItemTypeId,
  requireMaterialId,
  STARTER_RAW_SOURCES,
} from "@adit/raws";

const REPO_ROOT = path.resolve(import.meta.dir, "..");

describe("@adit/raws TOML loader and immutable registry", () => {
  test("data/raws/*.toml on disk match embedded STARTER_RAW_SOURCES and compile identically", () => {
    const materials = readFileSync(path.join(REPO_ROOT, "data/raws/materials.toml"), "utf8");
    const items = readFileSync(path.join(REPO_ROOT, "data/raws/items.toml"), "utf8");
    const creatures = readFileSync(path.join(REPO_ROOT, "data/raws/creatures.toml"), "utf8");

    expect(materials).toBe(STARTER_RAW_SOURCES.materials);
    expect(items).toBe(STARTER_RAW_SOURCES.items);
    expect(creatures).toBe(STARTER_RAW_SOURCES.creatures);

    const diskRegistry = compileRawRegistry({ materials, items, creatures });
    const starter = createStarterRawRegistry();

    expect(diskRegistry).toEqual(starter);
    expect(Object.isFrozen(starter)).toBe(true);
    expect(Object.isFrozen(starter.materialsById)).toBe(true);
    expect(Object.isFrozen(starter.itemTypesById)).toBe(true);
    expect(Object.isFrozen(starter.creatureTypesById)).toBe(true);
  });

  test("resolves functional rock classes, tools, stackables, and dwarf", () => {
    const raws = createStarterRawRegistry();
    expect(raws.materialsById[MAT_AIR]).toBeUndefined();

    const limestone = getMaterialDef(raws, requireMaterialId(raws, "LIMESTONE"));
    const obsidian = getMaterialDef(raws, requireMaterialId(raws, "OBSIDIAN"));
    const loam = getMaterialDef(raws, requireMaterialId(raws, "LOAM"));
    const boulderId = requireItemTypeId(raws, "BOULDER");
    const pick = getItemTypeDef(raws, requireItemTypeId(raws, "PICK"));
    const boulder = getItemTypeDef(raws, boulderId);
    const dwarfId = requireCreatureTypeId(raws, "DWARF");

    expect(limestone.materialClass).toBe("FLUX");
    expect(limestone.mineDropItemTypeId).toBe(boulderId);
    expect(obsidian.materialClass).toBe("OBSIDIAN");
    expect(loam.mineDropItemTypeId).toBe(NO_ITEM_TYPE);
    expect(pick.isMiningTool).toBe(true);
    expect(pick.stackable).toBe(false);
    expect(boulder.stackable).toBe(true);
    expect(boulder.maxStack).toBe(100);
    expect(raws.creatureTypesById[dwarfId]?.code).toBe("DWARF");
  });

  test("rejects malformed TOML, duplicate IDs, unknown mineDropItem, and invalid maxStack", () => {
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
  });
});
