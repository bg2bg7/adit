import {
  asCreatureTypeId,
  asItemTypeId,
  asMaterialId,
  type CreatureTypeId,
  type ItemTypeId,
  type MaterialId,
  NO_ITEM_TYPE,
} from "./ids";
import { type RawTomlSources, STARTER_RAW_SOURCES } from "./starter";
import { parseToml, type TomlDocument, type TomlTable } from "./toml";

export type MaterialClass =
  | "FLUX"
  | "IGNEOUS"
  | "SEDIMENTARY"
  | "OBSIDIAN"
  | "IRON_ORE"
  | "COAL"
  | "CLAY"
  | "SOIL"
  | "WOOD"
  | "METAL";

export type LaborTag = "MINING" | "HAULING";

export const LABOR_BIT_MINING = 1 << 0;
export const LABOR_BIT_HAULING = 1 << 1;

const VALID_MATERIAL_CLASSES: ReadonlySet<string> = new Set<MaterialClass>([
  "FLUX",
  "IGNEOUS",
  "SEDIMENTARY",
  "OBSIDIAN",
  "IRON_ORE",
  "COAL",
  "CLAY",
  "SOIL",
  "WOOD",
  "METAL",
]);

const LABOR_BITS: Readonly<Record<string, number>> = {
  MINING: LABOR_BIT_MINING,
  HAULING: LABOR_BIT_HAULING,
};

export interface MaterialDef {
  readonly id: MaterialId;
  readonly code: string;
  readonly name: string;
  readonly materialClass: MaterialClass;
  readonly digTicks: number;
  readonly hardness: number;
  readonly mineDropItemTypeId: ItemTypeId;
}

export interface ItemTypeDef {
  readonly id: ItemTypeId;
  readonly code: string;
  readonly name: string;
  readonly stackable: boolean;
  readonly maxStack: number;
  readonly tags: readonly string[];
  readonly isMiningTool: boolean;
}

export interface CreatureTypeDef {
  readonly id: CreatureTypeId;
  readonly code: string;
  readonly name: string;
  readonly glyph: string;
  readonly moveTicks: number;
  readonly defaultLaborMask: number;
  readonly defaultLabors: readonly LaborTag[];
  readonly tags: readonly string[];
}

export interface RawRegistry {
  readonly materialsById: readonly (MaterialDef | undefined)[];
  readonly materialIdByCode: Readonly<Record<string, MaterialId>>;
  readonly itemTypesById: readonly (ItemTypeDef | undefined)[];
  readonly itemTypeIdByCode: Readonly<Record<string, ItemTypeId>>;
  readonly creatureTypesById: readonly (CreatureTypeDef | undefined)[];
  readonly creatureTypeIdByCode: Readonly<Record<string, CreatureTypeId>>;
}

function assertExactKeys(table: TomlTable, allowed: readonly string[], ctx: string): void {
  const allowedSet = new Set(allowed);
  for (const key of Object.keys(table)) {
    if (!allowedSet.has(key)) {
      throw new Error(`Unexpected field "${key}" in ${ctx}`);
    }
  }
  for (const key of allowed) {
    if (!(key in table)) {
      throw new Error(`Missing required field "${key}" in ${ctx}`);
    }
  }
}

function requireString(table: TomlTable, key: string, ctx: string): string {
  const val = table[key];
  if (typeof val !== "string" || val.length === 0) {
    throw new Error(`Field "${key}" in ${ctx} must be a non-empty string`);
  }
  return val;
}

function requirePositiveInt(table: TomlTable, key: string, ctx: string): number {
  const val = table[key];
  if (typeof val !== "number" || !Number.isInteger(val) || val <= 0) {
    throw new Error(`Field "${key}" in ${ctx} must be a positive integer`);
  }
  return val;
}

function requireBoolean(table: TomlTable, key: string, ctx: string): boolean {
  const val = table[key];
  if (typeof val !== "boolean") {
    throw new Error(`Field "${key}" in ${ctx} must be a boolean`);
  }
  return val;
}

function requireStringArray(table: TomlTable, key: string, ctx: string): readonly string[] {
  const val = table[key];
  if (!Array.isArray(val) || !val.every((v): v is string => typeof v === "string")) {
    throw new Error(`Field "${key}" in ${ctx} must be an array of strings`);
  }
  return Object.freeze([...val]);
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function requireTableArray(doc: TomlDocument, section: string, sourceName: string): TomlTable[] {
  const docKeys = Object.keys(doc);
  if (docKeys.length !== 1 || docKeys[0] !== section) {
    throw new Error(
      `${sourceName} must contain only [[${section}]] sections, found [${docKeys.join(", ")}]`,
    );
  }
  const arr = doc[section];
  if (
    !Array.isArray(arr) ||
    arr.length === 0 ||
    !arr.every((el): el is TomlTable => isPlainRecord(el))
  ) {
    throw new Error(`${sourceName} must define at least one [[${section}]] entry`);
  }
  return arr;
}

function isMaterialClass(value: string): value is MaterialClass {
  return VALID_MATERIAL_CLASSES.has(value);
}

export function compileRawRegistry(sources: RawTomlSources): RawRegistry {
  // 1. Parse and validate items first so material mineDropItem references can be checked.
  const itemDoc = parseToml(sources.items);
  const itemTables = requireTableArray(itemDoc, "item", "items.toml");
  const itemTypesById: (ItemTypeDef | undefined)[] = [undefined];
  const itemTypeIdByCode: Record<string, ItemTypeId> = Object.create(null);

  for (let i = 0; i < itemTables.length; i++) {
    const table = itemTables[i];
    if (table === undefined) continue;
    const ctx = `items.toml [[item]] #${i + 1}`;
    assertExactKeys(table, ["id", "name", "stackable", "maxStack", "tags"], ctx);
    const code = requireString(table, "id", ctx);
    if (code in itemTypeIdByCode) {
      throw new Error(`Duplicate item id "${code}" in ${ctx}`);
    }
    const name = requireString(table, "name", ctx);
    const stackable = requireBoolean(table, "stackable", ctx);
    const maxStack = requirePositiveInt(table, "maxStack", ctx);
    if (!stackable && maxStack !== 1) {
      throw new Error(`Non-stackable item "${code}" in ${ctx} must have maxStack = 1`);
    }
    const tags = requireStringArray(table, "tags", ctx);
    const id = asItemTypeId(i + 1);
    const def: ItemTypeDef = Object.freeze({
      id,
      code,
      name,
      stackable,
      maxStack,
      tags,
      isMiningTool: tags.includes("MINING_TOOL"),
    });
    itemTypesById.push(def);
    itemTypeIdByCode[code] = id;
  }

  // 2. Parse and validate materials.
  const matDoc = parseToml(sources.materials);
  const matTables = requireTableArray(matDoc, "material", "materials.toml");
  const materialsById: (MaterialDef | undefined)[] = [undefined];
  const materialIdByCode: Record<string, MaterialId> = Object.create(null);

  for (let i = 0; i < matTables.length; i++) {
    const table = matTables[i];
    if (table === undefined) continue;
    const ctx = `materials.toml [[material]] #${i + 1}`;
    assertExactKeys(
      table,
      ["id", "name", "materialClass", "digTicks", "hardness", "mineDropItem"],
      ctx,
    );
    const code = requireString(table, "id", ctx);
    if (code in materialIdByCode) {
      throw new Error(`Duplicate material id "${code}" in ${ctx}`);
    }
    const name = requireString(table, "name", ctx);
    const classStr = requireString(table, "materialClass", ctx);
    if (!isMaterialClass(classStr)) {
      throw new Error(`Unknown materialClass "${classStr}" in ${ctx}`);
    }
    const digTicks = requirePositiveInt(table, "digTicks", ctx);
    const hardness = requirePositiveInt(table, "hardness", ctx);
    const dropCode = requireString(table, "mineDropItem", ctx);
    let mineDropItemTypeId: ItemTypeId = NO_ITEM_TYPE;
    if (dropCode !== "NONE") {
      const resolved = itemTypeIdByCode[dropCode];
      if (resolved === undefined) {
        throw new Error(`Unknown mineDropItem "${dropCode}" in ${ctx}`);
      }
      mineDropItemTypeId = resolved;
    }
    const id = asMaterialId(i + 1);
    const def: MaterialDef = Object.freeze({
      id,
      code,
      name,
      materialClass: classStr,
      digTicks,
      hardness,
      mineDropItemTypeId,
    });
    materialsById.push(def);
    materialIdByCode[code] = id;
  }

  // 3. Parse and validate creatures.
  const creatureDoc = parseToml(sources.creatures);
  const creatureTables = requireTableArray(creatureDoc, "creature", "creatures.toml");
  const creatureTypesById: (CreatureTypeDef | undefined)[] = [undefined];
  const creatureTypeIdByCode: Record<string, CreatureTypeId> = Object.create(null);

  for (let i = 0; i < creatureTables.length; i++) {
    const table = creatureTables[i];
    if (table === undefined) continue;
    const ctx = `creatures.toml [[creature]] #${i + 1}`;
    assertExactKeys(table, ["id", "name", "glyph", "moveTicks", "defaultLabors", "tags"], ctx);
    const code = requireString(table, "id", ctx);
    if (code in creatureTypeIdByCode) {
      throw new Error(`Duplicate creature id "${code}" in ${ctx}`);
    }
    const name = requireString(table, "name", ctx);
    const glyph = requireString(table, "glyph", ctx);
    const moveTicks = requirePositiveInt(table, "moveTicks", ctx);
    const laborStrs = requireStringArray(table, "defaultLabors", ctx);
    const defaultLabors: LaborTag[] = [];
    let defaultLaborMask = 0;
    for (const labor of laborStrs) {
      const bit = LABOR_BITS[labor];
      if (bit === undefined) {
        throw new Error(`Unknown defaultLabor "${labor}" in ${ctx}`);
      }
      defaultLaborMask |= bit;
      if (labor === "MINING" || labor === "HAULING") {
        defaultLabors.push(labor);
      }
    }
    const tags = requireStringArray(table, "tags", ctx);
    const id = asCreatureTypeId(i + 1);
    const def: CreatureTypeDef = Object.freeze({
      id,
      code,
      name,
      glyph,
      moveTicks,
      defaultLaborMask,
      defaultLabors: Object.freeze(defaultLabors),
      tags,
    });
    creatureTypesById.push(def);
    creatureTypeIdByCode[code] = id;
  }

  return Object.freeze({
    materialsById: Object.freeze(materialsById),
    materialIdByCode: Object.freeze(materialIdByCode),
    itemTypesById: Object.freeze(itemTypesById),
    itemTypeIdByCode: Object.freeze(itemTypeIdByCode),
    creatureTypesById: Object.freeze(creatureTypesById),
    creatureTypeIdByCode: Object.freeze(creatureTypeIdByCode),
  });
}

export function createStarterRawRegistry(): RawRegistry {
  return compileRawRegistry(STARTER_RAW_SOURCES);
}

export function getMaterialDef(raws: RawRegistry, id: MaterialId): MaterialDef {
  const def = raws.materialsById[id];
  if (def === undefined) {
    throw new RangeError(`Unknown MaterialId: ${id}`);
  }
  return def;
}

export function getItemTypeDef(raws: RawRegistry, id: ItemTypeId): ItemTypeDef {
  const def = raws.itemTypesById[id];
  if (def === undefined) {
    throw new RangeError(`Unknown ItemTypeId: ${id}`);
  }
  return def;
}

export function getCreatureTypeDef(raws: RawRegistry, id: CreatureTypeId): CreatureTypeDef {
  const def = raws.creatureTypesById[id];
  if (def === undefined) {
    throw new RangeError(`Unknown CreatureTypeId: ${id}`);
  }
  return def;
}

export function requireMaterialId(raws: RawRegistry, code: string): MaterialId {
  const id = raws.materialIdByCode[code];
  if (id === undefined) {
    throw new Error(`Unknown material code: ${code}`);
  }
  return id;
}

export function requireItemTypeId(raws: RawRegistry, code: string): ItemTypeId {
  const id = raws.itemTypeIdByCode[code];
  if (id === undefined) {
    throw new Error(`Unknown item code: ${code}`);
  }
  return id;
}

export function requireCreatureTypeId(raws: RawRegistry, code: string): CreatureTypeId {
  const id = raws.creatureTypeIdByCode[code];
  if (id === undefined) {
    throw new Error(`Unknown creature code: ${code}`);
  }
  return id;
}
