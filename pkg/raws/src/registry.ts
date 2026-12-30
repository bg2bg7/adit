import {
  asCreatureTypeId,
  asItemTypeId,
  asMaterialId,
  asReactionId,
  asWorkshopTypeId,
  type CreatureTypeId,
  type ItemTypeId,
  type MaterialId,
  NO_ITEM_TYPE,
  type ReactionId,
  type WorkshopTypeId,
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
  | "METAL"
  | "PLANT"
  | "DRINK"
  | "FOOD"
  | "SAND"
  | "GLASS"
  | "CHEMICAL"
  | "CLOTH"
  | "GEM";

export type LaborTag =
  | "MINING"
  | "HAULING"
  | "CARPENTRY"
  | "MASONRY"
  | "BREWING"
  | "FARMING"
  | "COOKING"
  | "CONSTRUCTION"
  | "COMBAT"
  | "MECHANICS"
  | "MEDICAL"
  | "METALCRAFT"
  | "WOODCUTTING";

export const LABOR_BIT_MINING = 1 << 0;
export const LABOR_BIT_HAULING = 1 << 1;
export const LABOR_BIT_CARPENTRY = 1 << 2;
export const LABOR_BIT_MASONRY = 1 << 3;
export const LABOR_BIT_BREWING = 1 << 4;
export const LABOR_BIT_FARMING = 1 << 5;
export const LABOR_BIT_COOKING = 1 << 6;
export const LABOR_BIT_CONSTRUCTION = 1 << 7;
export const LABOR_BIT_COMBAT = 1 << 8;
export const LABOR_BIT_MECHANICS = 1 << 9;
export const LABOR_BIT_MEDICAL = 1 << 10;
export const LABOR_BIT_METALCRAFT = 1 << 11;
export const LABOR_BIT_WOODCUTTING = 1 << 12;

export const ALL_LABOR_TAGS: readonly LaborTag[] = Object.freeze([
  "MINING",
  "HAULING",
  "CARPENTRY",
  "MASONRY",
  "BREWING",
  "FARMING",
  "COOKING",
  "CONSTRUCTION",
  "COMBAT",
  "MECHANICS",
  "MEDICAL",
  "METALCRAFT",
  "WOODCUTTING",
]);

export const NUM_LABORS = ALL_LABOR_TAGS.length;

export const LABOR_BIT_BY_TAG: Readonly<Record<LaborTag, number>> = Object.freeze({
  MINING: LABOR_BIT_MINING,
  HAULING: LABOR_BIT_HAULING,
  CARPENTRY: LABOR_BIT_CARPENTRY,
  MASONRY: LABOR_BIT_MASONRY,
  BREWING: LABOR_BIT_BREWING,
  FARMING: LABOR_BIT_FARMING,
  COOKING: LABOR_BIT_COOKING,
  CONSTRUCTION: LABOR_BIT_CONSTRUCTION,
  COMBAT: LABOR_BIT_COMBAT,
  MECHANICS: LABOR_BIT_MECHANICS,
  MEDICAL: LABOR_BIT_MEDICAL,
  METALCRAFT: LABOR_BIT_METALCRAFT,
  WOODCUTTING: LABOR_BIT_WOODCUTTING,
});

export const LABOR_INDEX_BY_TAG: Readonly<Record<LaborTag, number>> = Object.freeze({
  MINING: 0,
  HAULING: 1,
  CARPENTRY: 2,
  MASONRY: 3,
  BREWING: 4,
  FARMING: 5,
  COOKING: 6,
  CONSTRUCTION: 7,
  COMBAT: 8,
  MECHANICS: 9,
  MEDICAL: 10,
  METALCRAFT: 11,
  WOODCUTTING: 12,
});

export type WorkshopKind =
  "WORKSHOP" | "FARM_PLOT" | "FURNITURE" | "TRIGGER" | "BARRIER" | "TRAP" | "PUMP" | "LOGISTICS";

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
  "PLANT",
  "DRINK",
  "FOOD",
  "SAND",
  "GLASS",
  "CHEMICAL",
  "CLOTH",
  "GEM",
]);

const VALID_LABOR_TAGS: ReadonlySet<string> = new Set<LaborTag>(ALL_LABOR_TAGS);
const VALID_WORKSHOP_KINDS: ReadonlySet<string> = new Set<WorkshopKind>([
  "WORKSHOP",
  "FARM_PLOT",
  "FURNITURE",
  "TRIGGER",
  "BARRIER",
  "TRAP",
  "PUMP",
  "LOGISTICS",
]);

function isLaborTag(value: string): value is LaborTag {
  return VALID_LABOR_TAGS.has(value);
}

function isWorkshopKind(value: string): value is WorkshopKind {
  return VALID_WORKSHOP_KINDS.has(value);
}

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
  readonly isWoodcuttingTool: boolean;
  readonly isCart: boolean;
  readonly cartCapacity: number;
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

export interface WorkshopTypeDef {
  readonly id: WorkshopTypeId;
  readonly code: string;
  readonly name: string;
  readonly kind: WorkshopKind;
  readonly width: number;
  readonly height: number;
  readonly glyph: string;
  readonly buildTicks: number;
  readonly buildItemTypeIds: readonly ItemTypeId[];
  readonly buildItemCount: number;
  readonly requiresSoilOrMud: boolean;
  readonly requiresSmoothedFloor: boolean;
  readonly blocksMovement: boolean;
  readonly isDoor: boolean;
  readonly labor: LaborTag;
  readonly laborBit: number;
}

export interface ReactionDef {
  readonly id: ReactionId;
  readonly code: string;
  readonly name: string;
  readonly workshopTypeId: WorkshopTypeId;
  readonly labor: LaborTag;
  readonly laborBit: number;
  readonly workTicks: number;
  readonly inputItemTypeIds: readonly ItemTypeId[];
  readonly inputCounts: readonly number[];
  readonly inputMaterialFilters: readonly string[];
  readonly outputItemTypeIds: readonly ItemTypeId[];
  readonly outputCounts: readonly number[];
  readonly outputMaterialCodes: readonly string[];
  readonly growTicks: number;
}

export interface RawRegistry {
  readonly materialsById: readonly (MaterialDef | undefined)[];
  readonly materialIdByCode: Readonly<Record<string, MaterialId>>;
  readonly itemTypesById: readonly (ItemTypeDef | undefined)[];
  readonly itemTypeIdByCode: Readonly<Record<string, ItemTypeId>>;
  readonly creatureTypesById: readonly (CreatureTypeDef | undefined)[];
  readonly creatureTypeIdByCode: Readonly<Record<string, CreatureTypeId>>;
  readonly workshopTypesById: readonly (WorkshopTypeDef | undefined)[];
  readonly workshopTypeIdByCode: Readonly<Record<string, WorkshopTypeId>>;
  readonly reactionsById: readonly (ReactionDef | undefined)[];
  readonly reactionIdByCode: Readonly<Record<string, ReactionId>>;
}

function assertExactKeys(table: TomlTable, allowed: readonly string[], ctx: string): void {
  assertKeys(table, allowed, [], ctx);
}

function assertKeys(
  table: TomlTable,
  required: readonly string[],
  optional: readonly string[],
  ctx: string,
): void {
  const allowedSet = new Set([...required, ...optional]);
  for (const key of Object.keys(table)) {
    if (!allowedSet.has(key)) {
      throw new Error(`Unexpected field "${key}" in ${ctx}`);
    }
  }
  for (const key of required) {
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

function requireNonNegativeInt(table: TomlTable, key: string, ctx: string): number {
  const val = table[key];
  if (typeof val !== "number" || !Number.isInteger(val) || val < 0) {
    throw new Error(`Field "${key}" in ${ctx} must be a non-negative integer`);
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

function requirePositiveIntArray(table: TomlTable, key: string, ctx: string): readonly number[] {
  const val = table[key];
  if (
    !Array.isArray(val) ||
    !val.every((v): v is number => typeof v === "number" && Number.isInteger(v) && v > 0)
  ) {
    throw new Error(`Field "${key}" in ${ctx} must be an array of positive integers`);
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
  // 1. Parse and validate items first so material/workshop/reaction references can be checked.
  const itemDoc = parseToml(sources.items);
  const itemTables = requireTableArray(itemDoc, "item", "items.toml");
  const itemTypesById: (ItemTypeDef | undefined)[] = [undefined];
  const itemTypeIdByCode: Record<string, ItemTypeId> = Object.create(null);

  for (let i = 0; i < itemTables.length; i++) {
    const table = itemTables[i];
    if (table === undefined) continue;
    const ctx = `items.toml [[item]] #${i + 1}`;
    assertKeys(table, ["id", "name", "stackable", "maxStack", "tags"], ["cartCapacity"], ctx);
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
    const cartCapacity =
      "cartCapacity" in table ? requireNonNegativeInt(table, "cartCapacity", ctx) : 0;
    const isCart = tags.includes("CART");
    if (isCart && cartCapacity <= 0) {
      throw new Error(`Cart item "${code}" in ${ctx} must have positive cartCapacity`);
    }
    const id = asItemTypeId(i + 1);
    const def: ItemTypeDef = Object.freeze({
      id,
      code,
      name,
      stackable,
      maxStack,
      tags,
      isMiningTool: tags.includes("MINING_TOOL"),
      isWoodcuttingTool: tags.includes("WOODCUTTING_TOOL"),
      isCart,
      cartCapacity,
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
      if (!isLaborTag(labor)) {
        throw new Error(`Unknown defaultLabor "${labor}" in ${ctx}`);
      }
      defaultLaborMask |= LABOR_BIT_BY_TAG[labor];
      defaultLabors.push(labor);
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

  // 4. Parse and validate workshops / farm plots / furniture buildings.
  const wsDoc = parseToml(sources.workshops);
  const wsTables = requireTableArray(wsDoc, "workshop", "workshops.toml");
  const workshopTypesById: (WorkshopTypeDef | undefined)[] = [undefined];
  const workshopTypeIdByCode: Record<string, WorkshopTypeId> = Object.create(null);

  for (let i = 0; i < wsTables.length; i++) {
    const table = wsTables[i];
    if (table === undefined) continue;
    const ctx = `workshops.toml [[workshop]] #${i + 1}`;
    assertExactKeys(
      table,
      [
        "id",
        "name",
        "kind",
        "width",
        "height",
        "glyph",
        "buildTicks",
        "buildItemCodes",
        "buildItemCount",
        "requiresSoilOrMud",
        "requiresSmoothedFloor",
        "blocksMovement",
        "isDoor",
        "labor",
      ],
      ctx,
    );
    const code = requireString(table, "id", ctx);
    if (code in workshopTypeIdByCode) {
      throw new Error(`Duplicate workshop id "${code}" in ${ctx}`);
    }
    const name = requireString(table, "name", ctx);
    const kindStr = requireString(table, "kind", ctx);
    if (!isWorkshopKind(kindStr)) {
      throw new Error(`Unknown workshop kind "${kindStr}" in ${ctx}`);
    }
    const width = requirePositiveInt(table, "width", ctx);
    const height = requirePositiveInt(table, "height", ctx);
    const glyph = requireString(table, "glyph", ctx);
    const buildTicks = requirePositiveInt(table, "buildTicks", ctx);
    const buildItemCodes = requireStringArray(table, "buildItemCodes", ctx);
    const buildItemCount = requireNonNegativeInt(table, "buildItemCount", ctx);
    if (buildItemCount > 0 && buildItemCodes.length === 0) {
      throw new Error(
        `Workshop "${code}" requires ${buildItemCount} items but buildItemCodes is empty`,
      );
    }
    const buildItemTypeIds: ItemTypeId[] = [];
    for (const itemCode of buildItemCodes) {
      const resolved = itemTypeIdByCode[itemCode];
      if (resolved === undefined) {
        throw new Error(`Unknown buildItemCode "${itemCode}" in ${ctx}`);
      }
      buildItemTypeIds.push(resolved);
    }
    const requiresSoilOrMud = requireBoolean(table, "requiresSoilOrMud", ctx);
    const requiresSmoothedFloor = requireBoolean(table, "requiresSmoothedFloor", ctx);
    const blocksMovement = requireBoolean(table, "blocksMovement", ctx);
    const isDoor = requireBoolean(table, "isDoor", ctx);
    const laborStr = requireString(table, "labor", ctx);
    if (!isLaborTag(laborStr)) {
      throw new Error(`Unknown workshop labor "${laborStr}" in ${ctx}`);
    }
    const id = asWorkshopTypeId(i + 1);
    const def: WorkshopTypeDef = Object.freeze({
      id,
      code,
      name,
      kind: kindStr,
      width,
      height,
      glyph,
      buildTicks,
      buildItemTypeIds: Object.freeze(buildItemTypeIds),
      buildItemCount,
      requiresSoilOrMud,
      requiresSmoothedFloor,
      blocksMovement,
      isDoor,
      labor: laborStr,
      laborBit: LABOR_BIT_BY_TAG[laborStr],
    });
    workshopTypesById.push(def);
    workshopTypeIdByCode[code] = id;
  }

  // 5. Parse and validate reactions.
  const reactDoc = parseToml(sources.reactions);
  const reactTables = requireTableArray(reactDoc, "reaction", "reactions.toml");
  const reactionsById: (ReactionDef | undefined)[] = [undefined];
  const reactionIdByCode: Record<string, ReactionId> = Object.create(null);

  for (let i = 0; i < reactTables.length; i++) {
    const table = reactTables[i];
    if (table === undefined) continue;
    const ctx = `reactions.toml [[reaction]] #${i + 1}`;
    assertKeys(
      table,
      [
        "id",
        "name",
        "workshopCode",
        "labor",
        "workTicks",
        "inputItemCodes",
        "inputCounts",
        "outputItemCodes",
        "outputCounts",
        "outputMaterialCodes",
        "growTicks",
      ],
      ["inputMaterialFilters"],
      ctx,
    );
    const code = requireString(table, "id", ctx);
    if (code in reactionIdByCode) {
      throw new Error(`Duplicate reaction id "${code}" in ${ctx}`);
    }
    const name = requireString(table, "name", ctx);
    const workshopCode = requireString(table, "workshopCode", ctx);
    const workshopTypeId = workshopTypeIdByCode[workshopCode];
    if (workshopTypeId === undefined) {
      throw new Error(`Unknown workshopCode "${workshopCode}" in ${ctx}`);
    }
    const laborStr = requireString(table, "labor", ctx);
    if (!isLaborTag(laborStr)) {
      throw new Error(`Unknown reaction labor "${laborStr}" in ${ctx}`);
    }
    const workTicks = requirePositiveInt(table, "workTicks", ctx);
    const inputItemCodes = requireStringArray(table, "inputItemCodes", ctx);
    const inputCounts = requirePositiveIntArray(table, "inputCounts", ctx);
    if (inputItemCodes.length !== inputCounts.length) {
      throw new Error(`Reaction "${code}" inputItemCodes and inputCounts length mismatch`);
    }
    const inputItemTypeIds: ItemTypeId[] = [];
    for (const ic of inputItemCodes) {
      const resolved = itemTypeIdByCode[ic];
      if (resolved === undefined) {
        throw new Error(`Unknown inputItemCode "${ic}" in ${ctx}`);
      }
      inputItemTypeIds.push(resolved);
    }

    let inputMaterialFilters: readonly string[];
    if ("inputMaterialFilters" in table) {
      inputMaterialFilters = requireStringArray(table, "inputMaterialFilters", ctx);
      if (inputMaterialFilters.length !== inputItemCodes.length) {
        throw new Error(
          `Reaction "${code}" inputMaterialFilters and inputItemCodes length mismatch`,
        );
      }
      for (const mf of inputMaterialFilters) {
        if (mf !== "ANY" && !isMaterialClass(mf) && !(mf in materialIdByCode)) {
          throw new Error(`Unknown inputMaterialFilter "${mf}" in ${ctx}`);
        }
      }
    } else {
      inputMaterialFilters = Object.freeze(inputItemCodes.map(() => "ANY"));
    }

    const outputItemCodes = requireStringArray(table, "outputItemCodes", ctx);
    const outputCounts = requirePositiveIntArray(table, "outputCounts", ctx);
    const outputMaterialCodes = requireStringArray(table, "outputMaterialCodes", ctx);
    if (
      outputItemCodes.length !== outputCounts.length ||
      outputItemCodes.length !== outputMaterialCodes.length
    ) {
      throw new Error(
        `Reaction "${code}" outputItemCodes, outputCounts, and outputMaterialCodes length mismatch`,
      );
    }
    const outputItemTypeIds: ItemTypeId[] = [];
    for (const oc of outputItemCodes) {
      const resolved = itemTypeIdByCode[oc];
      if (resolved === undefined) {
        throw new Error(`Unknown outputItemCode "${oc}" in ${ctx}`);
      }
      outputItemTypeIds.push(resolved);
    }
    for (const mc of outputMaterialCodes) {
      if (mc !== "INHERIT" && !(mc in materialIdByCode)) {
        throw new Error(`Unknown outputMaterialCode "${mc}" in ${ctx}`);
      }
    }
    const growTicks = requireNonNegativeInt(table, "growTicks", ctx);

    const id = asReactionId(i + 1);
    const def: ReactionDef = Object.freeze({
      id,
      code,
      name,
      workshopTypeId,
      labor: laborStr,
      laborBit: LABOR_BIT_BY_TAG[laborStr],
      workTicks,
      inputItemTypeIds: Object.freeze(inputItemTypeIds),
      inputCounts,
      inputMaterialFilters,
      outputItemTypeIds: Object.freeze(outputItemTypeIds),
      outputCounts,
      outputMaterialCodes,
      growTicks,
    });
    reactionsById.push(def);
    reactionIdByCode[code] = id;
  }

  return Object.freeze({
    materialsById: Object.freeze(materialsById),
    materialIdByCode: Object.freeze(materialIdByCode),
    itemTypesById: Object.freeze(itemTypesById),
    itemTypeIdByCode: Object.freeze(itemTypeIdByCode),
    creatureTypesById: Object.freeze(creatureTypesById),
    creatureTypeIdByCode: Object.freeze(creatureTypeIdByCode),
    workshopTypesById: Object.freeze(workshopTypesById),
    workshopTypeIdByCode: Object.freeze(workshopTypeIdByCode),
    reactionsById: Object.freeze(reactionsById),
    reactionIdByCode: Object.freeze(reactionIdByCode),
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

export function getWorkshopTypeDef(raws: RawRegistry, id: WorkshopTypeId): WorkshopTypeDef {
  const def = raws.workshopTypesById[id];
  if (def === undefined) {
    throw new RangeError(`Unknown WorkshopTypeId: ${id}`);
  }
  return def;
}

export function getReactionDef(raws: RawRegistry, id: ReactionId): ReactionDef {
  const def = raws.reactionsById[id];
  if (def === undefined) {
    throw new RangeError(`Unknown ReactionId: ${id}`);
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

export function requireWorkshopTypeId(raws: RawRegistry, code: string): WorkshopTypeId {
  const id = raws.workshopTypeIdByCode[code];
  if (id === undefined) {
    throw new Error(`Unknown workshop code: ${code}`);
  }
  return id;
}

export function requireReactionId(raws: RawRegistry, code: string): ReactionId {
  const id = raws.reactionIdByCode[code];
  if (id === undefined) {
    throw new Error(`Unknown reaction code: ${code}`);
  }
  return id;
}

export function getReactionsForWorkshop(
  raws: RawRegistry,
  workshopTypeId: WorkshopTypeId,
): readonly ReactionDef[] {
  const out: ReactionDef[] = [];
  for (let i = 1; i < raws.reactionsById.length; i++) {
    const def = raws.reactionsById[i];
    if (def !== undefined && def.workshopTypeId === workshopTypeId) {
      out.push(def);
    }
  }
  return Object.freeze(out);
}

const FNV_OFFSET_BASIS_64 = 0xcbf29ce484222325n;
const FNV_PRIME_64 = 0x100000001b3n;
const MASK_64 = 0xffffffffffffffffn;

/**
 * Computes a deterministic 16-char lowercase hex FNV-1a 64-bit digest over a compiled RawRegistry.
 * Self-contained pure BigInt implementation (zero internal imports or Node crypto).
 */
export function computeRawsHash(raws: RawRegistry): string {
  let h = FNV_OFFSET_BASIS_64;

  const mixByte = (byte: number): void => {
    h = ((h ^ BigInt(byte & 0xff)) * FNV_PRIME_64) & MASK_64;
  };
  const mixU32 = (value: number): void => {
    const v = value >>> 0;
    mixByte(v & 0xff);
    mixByte((v >>> 8) & 0xff);
    mixByte((v >>> 16) & 0xff);
    mixByte((v >>> 24) & 0xff);
  };
  const mixBool = (value: boolean): void => {
    mixByte(value ? 1 : 0);
  };
  const mixString = (text: string): void => {
    mixU32(text.length);
    for (let i = 0; i < text.length; i++) {
      const code = text.charCodeAt(i);
      mixByte(code & 0xff);
      mixByte((code >>> 8) & 0xff);
    }
  };
  const mixStringList = (list: readonly string[]): void => {
    mixU32(list.length);
    for (const s of list) mixString(s);
  };
  const mixNumberList = (list: readonly number[]): void => {
    mixU32(list.length);
    for (const n of list) mixU32(n);
  };

  mixString("ADIT_RAWS_V1");

  mixU32(raws.materialsById.length);
  for (let i = 1; i < raws.materialsById.length; i++) {
    const m = raws.materialsById[i];
    if (m === undefined) continue;
    mixU32(m.id);
    mixString(m.code);
    mixString(m.name);
    mixString(m.materialClass);
    mixU32(m.digTicks);
    mixU32(m.hardness);
    mixU32(m.mineDropItemTypeId);
  }

  mixU32(raws.itemTypesById.length);
  for (let i = 1; i < raws.itemTypesById.length; i++) {
    const it = raws.itemTypesById[i];
    if (it === undefined) continue;
    mixU32(it.id);
    mixString(it.code);
    mixString(it.name);
    mixBool(it.stackable);
    mixU32(it.maxStack);
    mixStringList(it.tags);
    mixBool(it.isMiningTool);
    mixBool(it.isWoodcuttingTool);
    mixBool(it.isCart);
    mixU32(it.cartCapacity);
  }

  mixU32(raws.creatureTypesById.length);
  for (let i = 1; i < raws.creatureTypesById.length; i++) {
    const c = raws.creatureTypesById[i];
    if (c === undefined) continue;
    mixU32(c.id);
    mixString(c.code);
    mixString(c.name);
    mixString(c.glyph);
    mixU32(c.moveTicks);
    mixU32(c.defaultLaborMask);
    mixStringList(c.defaultLabors);
    mixStringList(c.tags);
  }

  mixU32(raws.workshopTypesById.length);
  for (let i = 1; i < raws.workshopTypesById.length; i++) {
    const w = raws.workshopTypesById[i];
    if (w === undefined) continue;
    mixU32(w.id);
    mixString(w.code);
    mixString(w.name);
    mixString(w.kind);
    mixU32(w.width);
    mixU32(w.height);
    mixString(w.glyph);
    mixU32(w.buildTicks);
    mixNumberList(w.buildItemTypeIds);
    mixU32(w.buildItemCount);
    mixBool(w.requiresSoilOrMud);
    mixBool(w.requiresSmoothedFloor);
    mixBool(w.blocksMovement);
    mixBool(w.isDoor);
    mixString(w.labor);
    mixU32(w.laborBit);
  }

  mixU32(raws.reactionsById.length);
  for (let i = 1; i < raws.reactionsById.length; i++) {
    const r = raws.reactionsById[i];
    if (r === undefined) continue;
    mixU32(r.id);
    mixString(r.code);
    mixString(r.name);
    mixU32(r.workshopTypeId);
    mixString(r.labor);
    mixU32(r.laborBit);
    mixU32(r.workTicks);
    mixNumberList(r.inputItemTypeIds);
    mixNumberList(r.inputCounts);
    mixStringList(r.inputMaterialFilters);
    mixNumberList(r.outputItemTypeIds);
    mixNumberList(r.outputCounts);
    mixStringList(r.outputMaterialCodes);
    mixU32(r.growTicks);
  }

  return h.toString(16).padStart(16, "0");
}
