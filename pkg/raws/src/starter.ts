export interface RawTomlSources {
  readonly materials: string;
  readonly items: string;
  readonly creatures: string;
  readonly workshops: string;
  readonly reactions: string;
}

export const STARTER_RAW_SOURCES: RawTomlSources = Object.freeze({
  materials: `[[material]]
id = "LIMESTONE"
name = "Limestone"
materialClass = "FLUX"
digTicks = 8
hardness = 3
mineDropItem = "BOULDER"

[[material]]
id = "GRANITE"
name = "Granite"
materialClass = "IGNEOUS"
digTicks = 10
hardness = 4
mineDropItem = "BOULDER"

[[material]]
id = "SANDSTONE"
name = "Sandstone"
materialClass = "SEDIMENTARY"
digTicks = 7
hardness = 2
mineDropItem = "BOULDER"

[[material]]
id = "OBSIDIAN"
name = "Obsidian"
materialClass = "OBSIDIAN"
digTicks = 12
hardness = 5
mineDropItem = "BOULDER"

[[material]]
id = "HEMATITE"
name = "Hematite"
materialClass = "IRON_ORE"
digTicks = 11
hardness = 4
mineDropItem = "BOULDER"

[[material]]
id = "BITUMINOUS_COAL"
name = "Bituminous Coal"
materialClass = "COAL"
digTicks = 7
hardness = 2
mineDropItem = "BOULDER"

[[material]]
id = "FIRE_CLAY"
name = "Fire Clay"
materialClass = "CLAY"
digTicks = 5
hardness = 1
mineDropItem = "BOULDER"

[[material]]
id = "LOAM"
name = "Loam"
materialClass = "SOIL"
digTicks = 4
hardness = 1
mineDropItem = "NONE"

[[material]]
id = "OAK_WOOD"
name = "Oak Wood"
materialClass = "WOOD"
digTicks = 5
hardness = 2
mineDropItem = "NONE"

[[material]]
id = "COPPER"
name = "Copper"
materialClass = "METAL"
digTicks = 12
hardness = 5
mineDropItem = "NONE"

[[material]]
id = "BRONZE"
name = "Bronze"
materialClass = "METAL"
digTicks = 14
hardness = 6
mineDropItem = "NONE"

[[material]]
id = "IRON"
name = "Iron"
materialClass = "METAL"
digTicks = 16
hardness = 7
mineDropItem = "NONE"

[[material]]
id = "PLUMP_HELMET"
name = "Plump Helmet"
materialClass = "PLANT"
digTicks = 1
hardness = 1
mineDropItem = "NONE"

[[material]]
id = "DWARVEN_WINE"
name = "Dwarven Wine"
materialClass = "DRINK"
digTicks = 1
hardness = 1
mineDropItem = "NONE"

[[material]]
id = "MUSHROOM_STEW"
name = "Mushroom Stew"
materialClass = "FOOD"
digTicks = 1
hardness = 1
mineDropItem = "NONE"

[[material]]
id = "WATER"
name = "Water"
materialClass = "DRINK"
digTicks = 1
hardness = 1
mineDropItem = "NONE"
`,
  items: `[[item]]
id = "PICK"
name = "Pick"
stackable = false
maxStack = 1
tags = ["TOOL", "MINING_TOOL", "EQUIPPABLE"]

[[item]]
id = "BOULDER"
name = "Boulder"
stackable = true
maxStack = 100
tags = ["RAW", "STONE", "BULK"]

[[item]]
id = "LOG"
name = "Log"
stackable = true
maxStack = 100
tags = ["RAW", "WOOD", "BULK"]

[[item]]
id = "BAR"
name = "Bar"
stackable = true
maxStack = 100
tags = ["REFINED", "METAL", "BULK"]

[[item]]
id = "BLOCK"
name = "Block"
stackable = true
maxStack = 100
tags = ["REFINED", "CONSTRUCTION", "BULK"]

[[item]]
id = "PLANT"
name = "Plant"
stackable = true
maxStack = 100
tags = ["RAW", "PLANT", "BREWABLE", "EDIBLE"]

[[item]]
id = "SEED"
name = "Seed"
stackable = true
maxStack = 100
tags = ["RAW", "SEED"]

[[item]]
id = "DRINK"
name = "Drink"
stackable = true
maxStack = 100
tags = ["CONSUMABLE", "DRINK", "BOOZE"]

[[item]]
id = "MEAL"
name = "Meal"
stackable = true
maxStack = 100
tags = ["CONSUMABLE", "FOOD", "EDIBLE"]

[[item]]
id = "BED"
name = "Bed"
stackable = false
maxStack = 1
tags = ["FURNITURE", "BED"]

[[item]]
id = "TABLE"
name = "Table"
stackable = false
maxStack = 1
tags = ["FURNITURE", "TABLE"]

[[item]]
id = "CHAIR"
name = "Chair"
stackable = false
maxStack = 1
tags = ["FURNITURE", "CHAIR"]

[[item]]
id = "DOOR"
name = "Door"
stackable = false
maxStack = 1
tags = ["FURNITURE", "DOOR"]

[[item]]
id = "BARREL"
name = "Barrel"
stackable = false
maxStack = 1
tags = ["CONTAINER", "FURNITURE"]
`,
  creatures: `[[creature]]
id = "DWARF"
name = "Dwarf"
glyph = "@"
moveTicks = 3
defaultLabors = ["MINING", "HAULING", "CARPENTRY", "MASONRY", "BREWING", "FARMING", "COOKING", "CONSTRUCTION", "COMBAT"]
tags = ["CITIZEN", "DWARF"]

[[creature]]
id = "GOBLIN_RAIDER"
name = "Goblin Raider"
glyph = "g"
moveTicks = 3
defaultLabors = ["COMBAT"]
tags = ["HOSTILE", "RAIDER"]
`,
  workshops: `[[workshop]]
id = "CARPENTER"
name = "Carpenter's Workshop"
kind = "WORKSHOP"
width = 3
height = 3
glyph = "C"
buildTicks = 12
buildItemCodes = ["LOG", "BOULDER"]
buildItemCount = 1
requiresSoilOrMud = false
requiresSmoothedFloor = false
blocksMovement = false
isDoor = false
labor = "CARPENTRY"

[[workshop]]
id = "MASON"
name = "Mason's Workshop"
kind = "WORKSHOP"
width = 3
height = 3
glyph = "M"
buildTicks = 12
buildItemCodes = ["BOULDER"]
buildItemCount = 1
requiresSoilOrMud = false
requiresSmoothedFloor = false
blocksMovement = false
isDoor = false
labor = "MASONRY"

[[workshop]]
id = "STILL"
name = "Still"
kind = "WORKSHOP"
width = 3
height = 3
glyph = "S"
buildTicks = 12
buildItemCodes = ["LOG", "BOULDER"]
buildItemCount = 1
requiresSoilOrMud = false
requiresSmoothedFloor = false
blocksMovement = false
isDoor = false
labor = "BREWING"

[[workshop]]
id = "KITCHEN"
name = "Kitchen"
kind = "WORKSHOP"
width = 3
height = 3
glyph = "K"
buildTicks = 12
buildItemCodes = ["BOULDER", "LOG"]
buildItemCount = 1
requiresSoilOrMud = false
requiresSmoothedFloor = false
blocksMovement = false
isDoor = false
labor = "COOKING"

[[workshop]]
id = "FARM_PLOT"
name = "Farm Plot"
kind = "FARM_PLOT"
width = 1
height = 1
glyph = "="
buildTicks = 8
buildItemCodes = []
buildItemCount = 0
requiresSoilOrMud = true
requiresSmoothedFloor = false
blocksMovement = false
isDoor = false
labor = "FARMING"

[[workshop]]
id = "BED_BUILDING"
name = "Bed"
kind = "FURNITURE"
width = 1
height = 1
glyph = "b"
buildTicks = 6
buildItemCodes = ["BED"]
buildItemCount = 1
requiresSoilOrMud = false
requiresSmoothedFloor = false
blocksMovement = false
isDoor = false
labor = "CONSTRUCTION"

[[workshop]]
id = "TABLE_BUILDING"
name = "Table"
kind = "FURNITURE"
width = 1
height = 1
glyph = "T"
buildTicks = 6
buildItemCodes = ["TABLE"]
buildItemCount = 1
requiresSoilOrMud = false
requiresSmoothedFloor = false
blocksMovement = false
isDoor = false
labor = "CONSTRUCTION"

[[workshop]]
id = "CHAIR_BUILDING"
name = "Chair"
kind = "FURNITURE"
width = 1
height = 1
glyph = "h"
buildTicks = 6
buildItemCodes = ["CHAIR"]
buildItemCount = 1
requiresSoilOrMud = false
requiresSmoothedFloor = false
blocksMovement = false
isDoor = false
labor = "CONSTRUCTION"

[[workshop]]
id = "DOOR_BUILDING"
name = "Door"
kind = "FURNITURE"
width = 1
height = 1
glyph = "+"
buildTicks = 6
buildItemCodes = ["DOOR"]
buildItemCount = 1
requiresSoilOrMud = false
requiresSmoothedFloor = false
blocksMovement = false
isDoor = true
labor = "CONSTRUCTION"
`,
  reactions: `[[reaction]]
id = "MAKE_BED"
name = "Construct Bed"
workshopCode = "CARPENTER"
labor = "CARPENTRY"
workTicks = 12
inputItemCodes = ["LOG"]
inputCounts = [1]
outputItemCodes = ["BED"]
outputCounts = [1]
outputMaterialCodes = ["INHERIT"]
growTicks = 0

[[reaction]]
id = "MAKE_TABLE"
name = "Construct Wooden Table"
workshopCode = "CARPENTER"
labor = "CARPENTRY"
workTicks = 10
inputItemCodes = ["LOG"]
inputCounts = [1]
outputItemCodes = ["TABLE"]
outputCounts = [1]
outputMaterialCodes = ["INHERIT"]
growTicks = 0

[[reaction]]
id = "MAKE_CHAIR"
name = "Construct Wooden Chair"
workshopCode = "CARPENTER"
labor = "CARPENTRY"
workTicks = 10
inputItemCodes = ["LOG"]
inputCounts = [1]
outputItemCodes = ["CHAIR"]
outputCounts = [1]
outputMaterialCodes = ["INHERIT"]
growTicks = 0

[[reaction]]
id = "MAKE_DOOR"
name = "Construct Wooden Door"
workshopCode = "CARPENTER"
labor = "CARPENTRY"
workTicks = 10
inputItemCodes = ["LOG"]
inputCounts = [1]
outputItemCodes = ["DOOR"]
outputCounts = [1]
outputMaterialCodes = ["INHERIT"]
growTicks = 0

[[reaction]]
id = "MAKE_BARREL"
name = "Construct Barrel"
workshopCode = "CARPENTER"
labor = "CARPENTRY"
workTicks = 10
inputItemCodes = ["LOG"]
inputCounts = [1]
outputItemCodes = ["BARREL"]
outputCounts = [1]
outputMaterialCodes = ["INHERIT"]
growTicks = 0

[[reaction]]
id = "MAKE_BLOCKS"
name = "Make Stone Blocks"
workshopCode = "MASON"
labor = "MASONRY"
workTicks = 10
inputItemCodes = ["BOULDER"]
inputCounts = [1]
outputItemCodes = ["BLOCK"]
outputCounts = [4]
outputMaterialCodes = ["INHERIT"]
growTicks = 0

[[reaction]]
id = "MAKE_STONE_TABLE"
name = "Construct Stone Table"
workshopCode = "MASON"
labor = "MASONRY"
workTicks = 12
inputItemCodes = ["BOULDER"]
inputCounts = [1]
outputItemCodes = ["TABLE"]
outputCounts = [1]
outputMaterialCodes = ["INHERIT"]
growTicks = 0

[[reaction]]
id = "MAKE_STONE_DOOR"
name = "Construct Stone Door"
workshopCode = "MASON"
labor = "MASONRY"
workTicks = 12
inputItemCodes = ["BOULDER"]
inputCounts = [1]
outputItemCodes = ["DOOR"]
outputCounts = [1]
outputMaterialCodes = ["INHERIT"]
growTicks = 0

[[reaction]]
id = "BREW_DRINK"
name = "Brew Drink from Plant"
workshopCode = "STILL"
labor = "BREWING"
workTicks = 10
inputItemCodes = ["PLANT"]
inputCounts = [1]
outputItemCodes = ["DRINK", "SEED"]
outputCounts = [5, 1]
outputMaterialCodes = ["DWARVEN_WINE", "PLUMP_HELMET"]
growTicks = 0

[[reaction]]
id = "COOK_MEAL"
name = "Prepare Simple Meal"
workshopCode = "KITCHEN"
labor = "COOKING"
workTicks = 10
inputItemCodes = ["PLANT"]
inputCounts = [1]
outputItemCodes = ["MEAL"]
outputCounts = [2]
outputMaterialCodes = ["MUSHROOM_STEW"]
growTicks = 0

[[reaction]]
id = "PLANT_CROPS"
name = "Plant Plump Helmets"
workshopCode = "FARM_PLOT"
labor = "FARMING"
workTicks = 8
inputItemCodes = ["SEED"]
inputCounts = [1]
outputItemCodes = ["PLANT", "SEED"]
outputCounts = [3, 1]
outputMaterialCodes = ["PLUMP_HELMET", "PLUMP_HELMET"]
growTicks = 60
`,
});
