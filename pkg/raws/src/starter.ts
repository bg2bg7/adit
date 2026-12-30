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

[[material]]
id = "PIG_IRON"
name = "Pig Iron"
materialClass = "METAL"
digTicks = 15
hardness = 6
mineDropItem = "NONE"

[[material]]
id = "STEEL"
name = "Steel"
materialClass = "METAL"
digTicks = 20
hardness = 10
mineDropItem = "NONE"

[[material]]
id = "CHARCOAL"
name = "Charcoal"
materialClass = "COAL"
digTicks = 4
hardness = 1
mineDropItem = "NONE"

[[material]]
id = "COKE"
name = "Coke"
materialClass = "COAL"
digTicks = 5
hardness = 2
mineDropItem = "NONE"

[[material]]
id = "ASH"
name = "Wood Ash"
materialClass = "CHEMICAL"
digTicks = 2
hardness = 1
mineDropItem = "NONE"

[[material]]
id = "LYE"
name = "Lye"
materialClass = "CHEMICAL"
digTicks = 2
hardness = 1
mineDropItem = "NONE"

[[material]]
id = "TALLOW"
name = "Tallow"
materialClass = "FOOD"
digTicks = 2
hardness = 1
mineDropItem = "NONE"

[[material]]
id = "SOAP"
name = "Soap"
materialClass = "CHEMICAL"
digTicks = 2
hardness = 1
mineDropItem = "NONE"

[[material]]
id = "SILICA_SAND"
name = "Silica Sand"
materialClass = "SAND"
digTicks = 4
hardness = 1
mineDropItem = "SAND"

[[material]]
id = "GREEN_GLASS"
name = "Green Glass"
materialClass = "GLASS"
digTicks = 8
hardness = 5
mineDropItem = "NONE"

[[material]]
id = "CLEAR_GLASS"
name = "Clear Glass"
materialClass = "GLASS"
digTicks = 9
hardness = 6
mineDropItem = "NONE"

[[material]]
id = "CAVE_SILK"
name = "Cave Silk"
materialClass = "CLOTH"
digTicks = 2
hardness = 2
mineDropItem = "NONE"

[[material]]
id = "SILVER"
name = "Silver"
materialClass = "METAL"
digTicks = 13
hardness = 5
mineDropItem = "NONE"

[[material]]
id = "GOLD"
name = "Gold"
materialClass = "METAL"
digTicks = 12
hardness = 4
mineDropItem = "NONE"

[[material]]
id = "EMERALD"
name = "Emerald"
materialClass = "GEM"
digTicks = 12
hardness = 8
mineDropItem = "ROUGH_GEM"

[[material]]
id = "MILK"
name = "Milk"
materialClass = "FOOD"
digTicks = 1
hardness = 1
mineDropItem = "NONE"

[[material]]
id = "WOOL"
name = "Wool"
materialClass = "CLOTH"
digTicks = 1
hardness = 1
mineDropItem = "NONE"

[[material]]
id = "EGG_MAT"
name = "Egg"
materialClass = "FOOD"
digTicks = 1
hardness = 1
mineDropItem = "NONE"

[[material]]
id = "ROAST_MEAT"
name = "Roast Meat"
materialClass = "FOOD"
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

[[item]]
id = "FUEL"
name = "Fuel"
stackable = true
maxStack = 100
tags = ["REFINED", "FUEL", "BULK"]

[[item]]
id = "ASH"
name = "Ash"
stackable = true
maxStack = 100
tags = ["REFINED", "ASH"]

[[item]]
id = "LYE"
name = "Lye"
stackable = true
maxStack = 100
tags = ["REFINED", "LYE"]

[[item]]
id = "TALLOW"
name = "Tallow"
stackable = true
maxStack = 100
tags = ["RAW", "TALLOW"]

[[item]]
id = "SOAP_BAR"
name = "Soap Bar"
stackable = true
maxStack = 100
tags = ["REFINED", "SOAP", "MEDICAL_SUPPLY"]

[[item]]
id = "SAND"
name = "Sand"
stackable = true
maxStack = 100
tags = ["RAW", "SAND", "BULK"]

[[item]]
id = "GLASS_GOODS"
name = "Glass Goods"
stackable = true
maxStack = 100
tags = ["REFINED", "GLASS", "GOODS"]

[[item]]
id = "GLASS_WINDOW"
name = "Glass Window"
stackable = false
maxStack = 1
tags = ["FURNITURE", "WINDOW", "GLASS"]

[[item]]
id = "MECHANISM"
name = "Mechanism"
stackable = false
maxStack = 1
tags = ["MECHANISM", "COMPONENT"]

[[item]]
id = "CAGE"
name = "Cage"
stackable = false
maxStack = 1
tags = ["CAGE", "FURNITURE"]

[[item]]
id = "SWORD"
name = "Sword"
stackable = false
maxStack = 1
tags = ["WEAPON", "EDGED", "EQUIPPABLE"]

[[item]]
id = "WAR_HAMMER"
name = "War Hammer"
stackable = false
maxStack = 1
tags = ["WEAPON", "BLUNT", "EQUIPPABLE"]

[[item]]
id = "HELM"
name = "Helm"
stackable = false
maxStack = 1
tags = ["ARMOR", "ARMOR_HEAD", "EQUIPPABLE"]

[[item]]
id = "BREASTPLATE"
name = "Breastplate"
stackable = false
maxStack = 1
tags = ["ARMOR", "ARMOR_TORSO", "EQUIPPABLE"]

[[item]]
id = "GAUNTLETS"
name = "Gauntlets"
stackable = false
maxStack = 1
tags = ["ARMOR", "ARMOR_ARMS", "EQUIPPABLE"]

[[item]]
id = "GREAVES"
name = "Greaves"
stackable = false
maxStack = 1
tags = ["ARMOR", "ARMOR_LEGS", "EQUIPPABLE"]

[[item]]
id = "THREAD"
name = "Thread"
stackable = true
maxStack = 100
tags = ["MEDICAL_SUPPLY", "THREAD"]

[[item]]
id = "CLOTH"
name = "Cloth"
stackable = true
maxStack = 100
tags = ["MEDICAL_SUPPLY", "CLOTH"]

[[item]]
id = "SPLINT"
name = "Splint"
stackable = true
maxStack = 100
tags = ["MEDICAL_SUPPLY", "SPLINT"]

[[item]]
id = "TRACTION_BENCH"
name = "Traction Bench"
stackable = false
maxStack = 1
tags = ["FURNITURE", "TRACTION_BENCH"]

[[item]]
id = "CHEST"
name = "Chest"
stackable = false
maxStack = 1
tags = ["CONTAINER", "FURNITURE", "CHEST"]

[[item]]
id = "COIN"
name = "Coin Stack"
stackable = true
maxStack = 500
tags = ["CURRENCY", "VAULT_RESERVE"]

[[item]]
id = "ROAST"
name = "Lavish Roast"
stackable = true
maxStack = 100
tags = ["CONSUMABLE", "FOOD", "EDIBLE", "LUXURY", "MARKET_GOOD"]

[[item]]
id = "FINE_TUNIC"
name = "Fine Tunic"
stackable = false
maxStack = 1
tags = ["CLOTHING", "LUXURY", "MARKET_GOOD", "EQUIPPABLE"]

[[item]]
id = "CRAFT_GOOD"
name = "Craft Good"
stackable = false
maxStack = 1
tags = ["CRAFT", "LUXURY", "MARKET_GOOD"]

[[item]]
id = "ROUGH_GEM"
name = "Rough Gem"
stackable = true
maxStack = 100
tags = ["RAW", "GEM"]

[[item]]
id = "CUT_GEM"
name = "Cut Gem"
stackable = true
maxStack = 100
tags = ["REFINED", "GEM", "LUXURY", "MARKET_GOOD"]

[[item]]
id = "ARTIFACT"
name = "Artifact"
stackable = false
maxStack = 1
tags = ["ARTIFACT", "LUXURY"]

[[item]]
id = "MILK_BUCKET"
name = "Milk"
stackable = true
maxStack = 100
tags = ["CONSUMABLE", "FOOD", "EDIBLE", "LIVESTOCK_PRODUCT"]

[[item]]
id = "WOOL_FLEECE"
name = "Wool Fleece"
stackable = true
maxStack = 100
tags = ["RAW", "CLOTH", "LIVESTOCK_PRODUCT"]

[[item]]
id = "EGG"
name = "Egg"
stackable = true
maxStack = 100
tags = ["CONSUMABLE", "FOOD", "EDIBLE", "LIVESTOCK_PRODUCT"]

[[item]]
id = "STATUE"
name = "Statue"
stackable = false
maxStack = 1
tags = ["FURNITURE", "STATUE"]

[[item]]
id = "SHIELD"
name = "Shield"
stackable = false
maxStack = 1
tags = ["ARMOR", "SHIELD", "EQUIPPABLE"]

[[item]]
id = "CROSSBOW"
name = "Crossbow"
stackable = false
maxStack = 1
tags = ["WEAPON", "RANGED", "EQUIPPABLE"]

[[item]]
id = "BOLT"
name = "Bolt"
stackable = true
maxStack = 100
tags = ["AMMO", "BOLT"]

[[item]]
id = "WARHORN"
name = "Warhorn"
stackable = false
maxStack = 1
tags = ["TOOL", "WARHORN", "EQUIPPABLE"]

[[item]]
id = "POLEARM"
name = "Polearm"
stackable = false
maxStack = 1
tags = ["WEAPON", "EDGED", "REACH", "EQUIPPABLE"]

[[item]]
id = "AXE"
name = "Axe"
stackable = false
maxStack = 1
tags = ["TOOL", "WOODCUTTING_TOOL", "EQUIPPABLE"]

[[item]]
id = "WHEELBARROW"
name = "Wheelbarrow"
stackable = false
maxStack = 1
tags = ["TOOL", "CART"]
cartCapacity = 15

[[item]]
id = "HANDCART"
name = "Handcart"
stackable = false
maxStack = 1
tags = ["TOOL", "CART"]
cartCapacity = 25

[[item]]
id = "ALTAR"
name = "Altar"
stackable = false
maxStack = 1
tags = ["FURNITURE", "ALTAR", "RELIGIOUS"]

[[item]]
id = "RELIQUARY"
name = "Reliquary"
stackable = false
maxStack = 1
tags = ["FURNITURE", "RELIQUARY", "RELIGIOUS"]

[[item]]
id = "MINECART"
name = "Minecart"
stackable = false
maxStack = 1
tags = ["TOOL", "CART", "MINECART"]
cartCapacity = 30
`,
  creatures: `[[creature]]
id = "DWARF"
name = "Dwarf"
glyph = "@"
moveTicks = 3
defaultLabors = ["MINING", "HAULING", "CARPENTRY", "MASONRY", "BREWING", "FARMING", "COOKING", "CONSTRUCTION", "COMBAT", "MECHANICS", "MEDICAL", "METALCRAFT", "WOODCUTTING"]
tags = ["CITIZEN", "DWARF"]

[[creature]]
id = "GOBLIN_RAIDER"
name = "Goblin Raider"
glyph = "g"
moveTicks = 3
defaultLabors = ["COMBAT"]
tags = ["HOSTILE", "RAIDER"]

[[creature]]
id = "SHEEP"
name = "Sheep"
glyph = "s"
moveTicks = 5
defaultLabors = []
tags = ["LIVESTOCK", "GRAZER", "PRODUCES_WOOL"]

[[creature]]
id = "COW"
name = "Cow"
glyph = "c"
moveTicks = 5
defaultLabors = []
tags = ["LIVESTOCK", "GRAZER", "PRODUCES_MILK"]

[[creature]]
id = "POULTRY"
name = "Poultry"
glyph = "p"
moveTicks = 4
defaultLabors = []
tags = ["LIVESTOCK", "PRODUCES_EGG"]

[[creature]]
id = "CAVE_STALKER"
name = "Cave Stalker"
glyph = "k"
moveTicks = 3
defaultLabors = ["COMBAT"]
tags = ["HOSTILE", "SUBTERRANEAN", "AMBUSH"]

[[creature]]
id = "CAVERN_MEGABEAST"
name = "Cavern Megabeast"
glyph = "M"
moveTicks = 4
defaultLabors = ["COMBAT"]
tags = ["HOSTILE", "SUBTERRANEAN", "MEGABEAST"]

[[creature]]
id = "HELL_DEMON"
name = "Hell Demon"
glyph = "D"
moveTicks = 2
defaultLabors = ["COMBAT"]
tags = ["HOSTILE", "HELL", "DEMON", "MAGMA_IMMUNE"]

[[creature]]
id = "DEER"
name = "Deer"
glyph = "d"
moveTicks = 4
defaultLabors = []
tags = ["WILDLIFE", "GRAZER"]

[[creature]]
id = "RABBIT"
name = "Rabbit"
glyph = "r"
moveTicks = 3
defaultLabors = []
tags = ["WILDLIFE", "GRAZER"]

[[creature]]
id = "FOX"
name = "Fox"
glyph = "f"
moveTicks = 3
defaultLabors = []
tags = ["WILDLIFE"]

[[creature]]
id = "PACK_MULE"
name = "Pack Mule"
glyph = "m"
moveTicks = 4
defaultLabors = []
tags = ["CARAVAN", "PACK_ANIMAL"]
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

[[workshop]]
id = "WOOD_FURNACE"
name = "Wood Furnace"
kind = "WORKSHOP"
width = 3
height = 3
glyph = "W"
buildTicks = 12
buildItemCodes = ["BOULDER", "BLOCK"]
buildItemCount = 1
requiresSoilOrMud = false
requiresSmoothedFloor = false
blocksMovement = false
isDoor = false
labor = "METALCRAFT"

[[workshop]]
id = "SMELTER"
name = "Smelter"
kind = "WORKSHOP"
width = 3
height = 3
glyph = "F"
buildTicks = 14
buildItemCodes = ["BOULDER", "BLOCK"]
buildItemCount = 1
requiresSoilOrMud = false
requiresSmoothedFloor = false
blocksMovement = false
isDoor = false
labor = "METALCRAFT"

[[workshop]]
id = "METALS_FORGE"
name = "Metalsmith's Forge"
kind = "WORKSHOP"
width = 3
height = 3
glyph = "A"
buildTicks = 14
buildItemCodes = ["BOULDER", "BLOCK", "BAR"]
buildItemCount = 1
requiresSoilOrMud = false
requiresSmoothedFloor = false
blocksMovement = false
isDoor = false
labor = "METALCRAFT"

[[workshop]]
id = "ASHERY"
name = "Ashery"
kind = "WORKSHOP"
width = 3
height = 3
glyph = "Y"
buildTicks = 12
buildItemCodes = ["LOG", "BOULDER", "BLOCK"]
buildItemCount = 1
requiresSoilOrMud = false
requiresSmoothedFloor = false
blocksMovement = false
isDoor = false
labor = "METALCRAFT"

[[workshop]]
id = "SOAP_MAKER"
name = "Soap Maker's Workshop"
kind = "WORKSHOP"
width = 3
height = 3
glyph = "O"
buildTicks = 12
buildItemCodes = ["LOG", "BOULDER", "BLOCK"]
buildItemCount = 1
requiresSoilOrMud = false
requiresSmoothedFloor = false
blocksMovement = false
isDoor = false
labor = "METALCRAFT"

[[workshop]]
id = "GLASS_FURNACE"
name = "Glass Furnace"
kind = "WORKSHOP"
width = 3
height = 3
glyph = "G"
buildTicks = 14
buildItemCodes = ["BOULDER", "BLOCK"]
buildItemCount = 1
requiresSoilOrMud = false
requiresSmoothedFloor = false
blocksMovement = false
isDoor = false
labor = "METALCRAFT"

[[workshop]]
id = "MECHANIC_WORKSHOP"
name = "Mechanic's Workshop"
kind = "WORKSHOP"
width = 3
height = 3
glyph = "E"
buildTicks = 12
buildItemCodes = ["BOULDER", "BLOCK"]
buildItemCount = 1
requiresSoilOrMud = false
requiresSmoothedFloor = false
blocksMovement = false
isDoor = false
labor = "MECHANICS"

[[workshop]]
id = "TRACTION_BENCH_BUILDING"
name = "Traction Bench"
kind = "FURNITURE"
width = 1
height = 1
glyph = "t"
buildTicks = 6
buildItemCodes = ["TRACTION_BENCH"]
buildItemCount = 1
requiresSoilOrMud = false
requiresSmoothedFloor = false
blocksMovement = false
isDoor = false
labor = "CONSTRUCTION"

[[workshop]]
id = "CHEST_BUILDING"
name = "Chest"
kind = "FURNITURE"
width = 1
height = 1
glyph = "c"
buildTicks = 5
buildItemCodes = ["CHEST"]
buildItemCount = 1
requiresSoilOrMud = false
requiresSmoothedFloor = false
blocksMovement = false
isDoor = false
labor = "CONSTRUCTION"

[[workshop]]
id = "GLASS_WINDOW_BUILDING"
name = "Glass Window"
kind = "FURNITURE"
width = 1
height = 1
glyph = "w"
buildTicks = 6
buildItemCodes = ["GLASS_WINDOW"]
buildItemCount = 1
requiresSoilOrMud = false
requiresSmoothedFloor = false
blocksMovement = false
isDoor = false
labor = "CONSTRUCTION"

[[workshop]]
id = "LEVER"
name = "Lever"
kind = "TRIGGER"
width = 1
height = 1
glyph = "L"
buildTicks = 6
buildItemCodes = ["MECHANISM"]
buildItemCount = 1
requiresSoilOrMud = false
requiresSmoothedFloor = false
blocksMovement = false
isDoor = false
labor = "MECHANICS"

[[workshop]]
id = "PRESSURE_PLATE"
name = "Pressure Plate"
kind = "TRIGGER"
width = 1
height = 1
glyph = "^"
buildTicks = 6
buildItemCodes = ["MECHANISM"]
buildItemCount = 1
requiresSoilOrMud = false
requiresSmoothedFloor = false
blocksMovement = false
isDoor = false
labor = "MECHANICS"

[[workshop]]
id = "FLOODGATE"
name = "Floodgate"
kind = "BARRIER"
width = 1
height = 1
glyph = "X"
buildTicks = 6
buildItemCodes = ["BOULDER", "BLOCK"]
buildItemCount = 1
requiresSoilOrMud = false
requiresSmoothedFloor = false
blocksMovement = true
isDoor = false
labor = "CONSTRUCTION"

[[workshop]]
id = "DRAWBRIDGE"
name = "Drawbridge"
kind = "BARRIER"
width = 1
height = 1
glyph = "="
buildTicks = 8
buildItemCodes = ["BOULDER", "BLOCK", "LOG"]
buildItemCount = 1
requiresSoilOrMud = false
requiresSmoothedFloor = false
blocksMovement = false
isDoor = false
labor = "CONSTRUCTION"

[[workshop]]
id = "VERTICAL_BARS"
name = "Vertical Bars"
kind = "BARRIER"
width = 1
height = 1
glyph = "|"
buildTicks = 6
buildItemCodes = ["BAR"]
buildItemCount = 1
requiresSoilOrMud = false
requiresSmoothedFloor = false
blocksMovement = true
isDoor = false
labor = "CONSTRUCTION"

[[workshop]]
id = "FLOOR_HATCH"
name = "Floor Hatch"
kind = "BARRIER"
width = 1
height = 1
glyph = "_"
buildTicks = 6
buildItemCodes = ["DOOR", "BLOCK"]
buildItemCount = 1
requiresSoilOrMud = false
requiresSmoothedFloor = false
blocksMovement = false
isDoor = false
labor = "CONSTRUCTION"

[[workshop]]
id = "WEAPON_TRAP"
name = "Weapon Trap"
kind = "TRAP"
width = 1
height = 1
glyph = "%"
buildTicks = 8
buildItemCodes = ["MECHANISM", "SWORD", "WAR_HAMMER"]
buildItemCount = 1
requiresSoilOrMud = false
requiresSmoothedFloor = false
blocksMovement = false
isDoor = false
labor = "MECHANICS"

[[workshop]]
id = "CAGE_TRAP"
name = "Cage Trap"
kind = "TRAP"
width = 1
height = 1
glyph = "&"
buildTicks = 8
buildItemCodes = ["CAGE"]
buildItemCount = 1
requiresSoilOrMud = false
requiresSmoothedFloor = false
blocksMovement = false
isDoor = false
labor = "MECHANICS"

[[workshop]]
id = "SCREW_PUMP"
name = "Screw Pump"
kind = "PUMP"
width = 1
height = 1
glyph = "P"
buildTicks = 10
buildItemCodes = ["BLOCK", "LOG"]
buildItemCount = 1
requiresSoilOrMud = false
requiresSmoothedFloor = false
blocksMovement = false
isDoor = false
labor = "MECHANICS"

[[workshop]]
id = "CRAFTSDWARF"
name = "Craftsdwarf's Workshop"
kind = "WORKSHOP"
width = 3
height = 3
glyph = "R"
buildTicks = 12
buildItemCodes = ["LOG", "BOULDER"]
buildItemCount = 1
requiresSoilOrMud = false
requiresSmoothedFloor = false
blocksMovement = false
isDoor = false
labor = "MASONRY"

[[workshop]]
id = "JEWELER"
name = "Jeweler's Workshop"
kind = "WORKSHOP"
width = 3
height = 3
glyph = "J"
buildTicks = 12
buildItemCodes = ["LOG", "BOULDER"]
buildItemCount = 1
requiresSoilOrMud = false
requiresSmoothedFloor = false
blocksMovement = false
isDoor = false
labor = "METALCRAFT"

[[workshop]]
id = "CLOTHIER"
name = "Clothier's Shop"
kind = "WORKSHOP"
width = 3
height = 3
glyph = "H"
buildTicks = 12
buildItemCodes = ["LOG", "BOULDER"]
buildItemCount = 1
requiresSoilOrMud = false
requiresSmoothedFloor = false
blocksMovement = false
isDoor = false
labor = "CARPENTRY"

[[workshop]]
id = "STATUE_BUILDING"
name = "Statue"
kind = "FURNITURE"
width = 1
height = 1
glyph = "8"
buildTicks = 6
buildItemCodes = ["STATUE"]
buildItemCount = 1
requiresSoilOrMud = false
requiresSmoothedFloor = false
blocksMovement = false
isDoor = false
labor = "CONSTRUCTION"

[[workshop]]
id = "FORTIFICATION"
name = "Fortification"
kind = "BARRIER"
width = 1
height = 1
glyph = "H"
buildTicks = 8
buildItemCodes = ["BLOCK", "BOULDER"]
buildItemCount = 1
requiresSoilOrMud = false
requiresSmoothedFloor = false
blocksMovement = true
isDoor = false
labor = "CONSTRUCTION"

[[workshop]]
id = "EMBARK_WAGON"
name = "Embark Wagon"
kind = "FURNITURE"
width = 3
height = 1
glyph = "W"
buildTicks = 10
buildItemCodes = ["LOG"]
buildItemCount = 4
requiresSoilOrMud = false
requiresSmoothedFloor = false
blocksMovement = false
isDoor = false
labor = "CARPENTRY"

[[workshop]]
id = "CHUTE_INLET"
name = "Chute Inlet"
kind = "LOGISTICS"
width = 1
height = 1
glyph = "v"
buildTicks = 6
buildItemCodes = ["BLOCK", "LOG", "BOULDER"]
buildItemCount = 1
requiresSoilOrMud = false
requiresSmoothedFloor = false
blocksMovement = false
isDoor = false
labor = "CONSTRUCTION"

[[workshop]]
id = "CHUTE_HOPPER"
name = "Chute Hopper"
kind = "LOGISTICS"
width = 1
height = 1
glyph = "u"
buildTicks = 6
buildItemCodes = ["BLOCK", "LOG", "BOULDER"]
buildItemCount = 1
requiresSoilOrMud = false
requiresSmoothedFloor = false
blocksMovement = false
isDoor = false
labor = "CONSTRUCTION"

[[workshop]]
id = "WINCH_HOIST"
name = "Winch Hoist"
kind = "LOGISTICS"
width = 1
height = 1
glyph = "H"
buildTicks = 8
buildItemCodes = ["MECHANISM", "LOG", "BLOCK"]
buildItemCount = 1
requiresSoilOrMud = false
requiresSmoothedFloor = false
blocksMovement = false
isDoor = false
labor = "MECHANICS"

[[workshop]]
id = "TIMBER_PROP"
name = "Timber Prop"
kind = "FURNITURE"
width = 1
height = 1
glyph = "I"
buildTicks = 5
buildItemCodes = ["LOG"]
buildItemCount = 1
requiresSoilOrMud = false
requiresSmoothedFloor = false
blocksMovement = false
isDoor = false
labor = "CARPENTRY"

[[workshop]]
id = "MASONRY_PILLAR"
name = "Masonry Pillar"
kind = "FURNITURE"
width = 1
height = 1
glyph = "O"
buildTicks = 8
buildItemCodes = ["BLOCK", "BOULDER"]
buildItemCount = 1
requiresSoilOrMud = false
requiresSmoothedFloor = false
blocksMovement = true
isDoor = false
labor = "MASONRY"

[[workshop]]
id = "ALTAR"
name = "Altar"
kind = "FURNITURE"
width = 1
height = 1
glyph = "_"
buildTicks = 6
buildItemCodes = ["ALTAR", "BLOCK", "BOULDER"]
buildItemCount = 1
requiresSoilOrMud = false
requiresSmoothedFloor = false
blocksMovement = false
isDoor = false
labor = "CONSTRUCTION"

[[workshop]]
id = "RELIQUARY"
name = "Reliquary"
kind = "FURNITURE"
width = 1
height = 1
glyph = "r"
buildTicks = 8
buildItemCodes = ["RELIQUARY", "STATUE", "BLOCK"]
buildItemCount = 1
requiresSoilOrMud = false
requiresSmoothedFloor = false
blocksMovement = false
isDoor = false
labor = "CONSTRUCTION"

[[workshop]]
id = "LOADING_BAY"
name = "Loading Bay"
kind = "LOGISTICS"
width = 1
height = 1
glyph = "["
buildTicks = 8
buildItemCodes = ["BLOCK", "LOG", "BOULDER"]
buildItemCount = 1
requiresSoilOrMud = false
requiresSmoothedFloor = false
blocksMovement = false
isDoor = false
labor = "MECHANICS"

[[workshop]]
id = "UNLOADING_BAY"
name = "Unloading Bay"
kind = "LOGISTICS"
width = 1
height = 1
glyph = "]"
buildTicks = 8
buildItemCodes = ["BLOCK", "LOG", "BOULDER"]
buildItemCount = 1
requiresSoilOrMud = false
requiresSmoothedFloor = false
blocksMovement = false
isDoor = false
labor = "MECHANICS"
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

[[reaction]]
id = "BURN_CHARCOAL"
name = "Make Charcoal"
workshopCode = "WOOD_FURNACE"
labor = "METALCRAFT"
workTicks = 10
inputItemCodes = ["LOG"]
inputCounts = [1]
outputItemCodes = ["FUEL"]
outputCounts = [2]
outputMaterialCodes = ["CHARCOAL"]
growTicks = 0

[[reaction]]
id = "MAKE_ASH"
name = "Burn Wood Ash"
workshopCode = "WOOD_FURNACE"
labor = "METALCRAFT"
workTicks = 10
inputItemCodes = ["LOG"]
inputCounts = [1]
outputItemCodes = ["ASH"]
outputCounts = [2]
outputMaterialCodes = ["ASH"]
growTicks = 0

[[reaction]]
id = "MAKE_COKE"
name = "Make Coke from Coal"
workshopCode = "SMELTER"
labor = "METALCRAFT"
workTicks = 10
inputItemCodes = ["BOULDER"]
inputCounts = [1]
inputMaterialFilters = ["COAL"]
outputItemCodes = ["FUEL"]
outputCounts = [3]
outputMaterialCodes = ["COKE"]
growTicks = 0

[[reaction]]
id = "SMELT_IRON"
name = "Smelt Iron Ore"
workshopCode = "SMELTER"
labor = "METALCRAFT"
workTicks = 12
inputItemCodes = ["BOULDER", "FUEL"]
inputCounts = [1, 1]
inputMaterialFilters = ["IRON_ORE", "ANY"]
outputItemCodes = ["BAR"]
outputCounts = [2]
outputMaterialCodes = ["IRON"]
growTicks = 0

[[reaction]]
id = "MAKE_PIG_IRON"
name = "Smelt Pig Iron Bars"
workshopCode = "SMELTER"
labor = "METALCRAFT"
workTicks = 14
inputItemCodes = ["BAR", "BOULDER", "FUEL"]
inputCounts = [1, 1, 1]
inputMaterialFilters = ["IRON", "FLUX", "ANY"]
outputItemCodes = ["BAR"]
outputCounts = [1]
outputMaterialCodes = ["PIG_IRON"]
growTicks = 0

[[reaction]]
id = "MAKE_STEEL"
name = "Smelt Steel Bars"
workshopCode = "SMELTER"
labor = "METALCRAFT"
workTicks = 16
inputItemCodes = ["BAR", "BOULDER", "BOULDER", "FUEL"]
inputCounts = [1, 1, 1, 1]
inputMaterialFilters = ["PIG_IRON", "IRON_ORE", "FLUX", "ANY"]
outputItemCodes = ["BAR"]
outputCounts = [2]
outputMaterialCodes = ["STEEL"]
growTicks = 0

[[reaction]]
id = "FORGE_SWORD"
name = "Forge Sword"
workshopCode = "METALS_FORGE"
labor = "METALCRAFT"
workTicks = 14
inputItemCodes = ["BAR", "FUEL"]
inputCounts = [1, 1]
inputMaterialFilters = ["METAL", "ANY"]
outputItemCodes = ["SWORD"]
outputCounts = [1]
outputMaterialCodes = ["INHERIT"]
growTicks = 0

[[reaction]]
id = "FORGE_WAR_HAMMER"
name = "Forge War Hammer"
workshopCode = "METALS_FORGE"
labor = "METALCRAFT"
workTicks = 14
inputItemCodes = ["BAR", "FUEL"]
inputCounts = [1, 1]
inputMaterialFilters = ["METAL", "ANY"]
outputItemCodes = ["WAR_HAMMER"]
outputCounts = [1]
outputMaterialCodes = ["INHERIT"]
growTicks = 0

[[reaction]]
id = "FORGE_HELM"
name = "Forge Helm"
workshopCode = "METALS_FORGE"
labor = "METALCRAFT"
workTicks = 14
inputItemCodes = ["BAR", "FUEL"]
inputCounts = [1, 1]
inputMaterialFilters = ["METAL", "ANY"]
outputItemCodes = ["HELM"]
outputCounts = [1]
outputMaterialCodes = ["INHERIT"]
growTicks = 0

[[reaction]]
id = "FORGE_BREASTPLATE"
name = "Forge Breastplate"
workshopCode = "METALS_FORGE"
labor = "METALCRAFT"
workTicks = 16
inputItemCodes = ["BAR", "FUEL"]
inputCounts = [1, 1]
inputMaterialFilters = ["METAL", "ANY"]
outputItemCodes = ["BREASTPLATE"]
outputCounts = [1]
outputMaterialCodes = ["INHERIT"]
growTicks = 0

[[reaction]]
id = "FORGE_GAUNTLETS"
name = "Forge Gauntlets"
workshopCode = "METALS_FORGE"
labor = "METALCRAFT"
workTicks = 12
inputItemCodes = ["BAR", "FUEL"]
inputCounts = [1, 1]
inputMaterialFilters = ["METAL", "ANY"]
outputItemCodes = ["GAUNTLETS"]
outputCounts = [1]
outputMaterialCodes = ["INHERIT"]
growTicks = 0

[[reaction]]
id = "FORGE_GREAVES"
name = "Forge Greaves"
workshopCode = "METALS_FORGE"
labor = "METALCRAFT"
workTicks = 14
inputItemCodes = ["BAR", "FUEL"]
inputCounts = [1, 1]
inputMaterialFilters = ["METAL", "ANY"]
outputItemCodes = ["GREAVES"]
outputCounts = [1]
outputMaterialCodes = ["INHERIT"]
growTicks = 0

[[reaction]]
id = "MAKE_LYE"
name = "Make Lye from Ash"
workshopCode = "ASHERY"
labor = "METALCRAFT"
workTicks = 10
inputItemCodes = ["ASH"]
inputCounts = [1]
outputItemCodes = ["LYE"]
outputCounts = [1]
outputMaterialCodes = ["LYE"]
growTicks = 0

[[reaction]]
id = "MAKE_SOAP"
name = "Make Soap"
workshopCode = "SOAP_MAKER"
labor = "METALCRAFT"
workTicks = 10
inputItemCodes = ["TALLOW", "LYE"]
inputCounts = [1, 1]
outputItemCodes = ["SOAP_BAR"]
outputCounts = [2]
outputMaterialCodes = ["SOAP"]
growTicks = 0

[[reaction]]
id = "MAKE_GREEN_GLASS_GOODS"
name = "Make Green Glass Goods"
workshopCode = "GLASS_FURNACE"
labor = "METALCRAFT"
workTicks = 12
inputItemCodes = ["SAND", "FUEL"]
inputCounts = [1, 1]
outputItemCodes = ["GLASS_GOODS"]
outputCounts = [2]
outputMaterialCodes = ["GREEN_GLASS"]
growTicks = 0

[[reaction]]
id = "MAKE_GREEN_GLASS_WINDOW"
name = "Make Green Glass Window"
workshopCode = "GLASS_FURNACE"
labor = "METALCRAFT"
workTicks = 14
inputItemCodes = ["SAND", "FUEL"]
inputCounts = [1, 1]
outputItemCodes = ["GLASS_WINDOW"]
outputCounts = [1]
outputMaterialCodes = ["GREEN_GLASS"]
growTicks = 0

[[reaction]]
id = "MAKE_CLEAR_GLASS_GOODS"
name = "Make Clear Glass Goods"
workshopCode = "GLASS_FURNACE"
labor = "METALCRAFT"
workTicks = 14
inputItemCodes = ["SAND", "ASH", "FUEL"]
inputCounts = [1, 1, 1]
outputItemCodes = ["GLASS_GOODS"]
outputCounts = [2]
outputMaterialCodes = ["CLEAR_GLASS"]
growTicks = 0

[[reaction]]
id = "MAKE_CLEAR_GLASS_WINDOW"
name = "Make Clear Glass Window"
workshopCode = "GLASS_FURNACE"
labor = "METALCRAFT"
workTicks = 16
inputItemCodes = ["SAND", "ASH", "FUEL"]
inputCounts = [1, 1, 1]
outputItemCodes = ["GLASS_WINDOW"]
outputCounts = [1]
outputMaterialCodes = ["CLEAR_GLASS"]
growTicks = 0

[[reaction]]
id = "MAKE_MECHANISM"
name = "Construct Rock Mechanism"
workshopCode = "MECHANIC_WORKSHOP"
labor = "MECHANICS"
workTicks = 10
inputItemCodes = ["BOULDER"]
inputCounts = [1]
outputItemCodes = ["MECHANISM"]
outputCounts = [1]
outputMaterialCodes = ["INHERIT"]
growTicks = 0

[[reaction]]
id = "MAKE_TRACTION_BENCH"
name = "Construct Traction Bench"
workshopCode = "MECHANIC_WORKSHOP"
labor = "MECHANICS"
workTicks = 12
inputItemCodes = ["TABLE", "MECHANISM"]
inputCounts = [1, 1]
outputItemCodes = ["TRACTION_BENCH"]
outputCounts = [1]
outputMaterialCodes = ["INHERIT"]
growTicks = 0

[[reaction]]
id = "MAKE_SPLINT"
name = "Construct Wooden Splint"
workshopCode = "CARPENTER"
labor = "CARPENTRY"
workTicks = 8
inputItemCodes = ["LOG"]
inputCounts = [1]
outputItemCodes = ["SPLINT"]
outputCounts = [2]
outputMaterialCodes = ["INHERIT"]
growTicks = 0

[[reaction]]
id = "MAKE_CAGE"
name = "Construct Wooden Cage"
workshopCode = "CARPENTER"
labor = "CARPENTRY"
workTicks = 10
inputItemCodes = ["LOG"]
inputCounts = [1]
outputItemCodes = ["CAGE"]
outputCounts = [1]
outputMaterialCodes = ["INHERIT"]
growTicks = 0

[[reaction]]
id = "MAKE_CHEST"
name = "Construct Wooden Chest"
workshopCode = "CARPENTER"
labor = "CARPENTRY"
workTicks = 10
inputItemCodes = ["LOG"]
inputCounts = [1]
outputItemCodes = ["CHEST"]
outputCounts = [1]
outputMaterialCodes = ["INHERIT"]
growTicks = 0

[[reaction]]
id = "MINT_COINS"
name = "Mint Coins"
workshopCode = "METALS_FORGE"
labor = "METALCRAFT"
workTicks = 12
inputItemCodes = ["BAR", "FUEL"]
inputCounts = [1, 1]
inputMaterialFilters = ["METAL", "ANY"]
outputItemCodes = ["COIN"]
outputCounts = [50]
outputMaterialCodes = ["INHERIT"]
growTicks = 0

[[reaction]]
id = "COOK_LAVISH_ROAST"
name = "Cook Lavish Roast"
workshopCode = "KITCHEN"
labor = "COOKING"
workTicks = 12
inputItemCodes = ["PLANT", "PLANT"]
inputCounts = [1, 1]
outputItemCodes = ["ROAST"]
outputCounts = [2]
outputMaterialCodes = ["ROAST_MEAT"]
growTicks = 0

[[reaction]]
id = "SPIN_WOOL_CLOTH"
name = "Spin Wool Cloth"
workshopCode = "CLOTHIER"
labor = "CARPENTRY"
workTicks = 10
inputItemCodes = ["WOOL_FLEECE"]
inputCounts = [1]
outputItemCodes = ["CLOTH"]
outputCounts = [2]
outputMaterialCodes = ["WOOL"]
growTicks = 0

[[reaction]]
id = "SEW_FINE_TUNIC"
name = "Sew Fine Tunic"
workshopCode = "CLOTHIER"
labor = "CARPENTRY"
workTicks = 12
inputItemCodes = ["CLOTH"]
inputCounts = [1]
outputItemCodes = ["FINE_TUNIC"]
outputCounts = [1]
outputMaterialCodes = ["INHERIT"]
growTicks = 0

[[reaction]]
id = "MAKE_STONE_CRAFT"
name = "Make Stone Craft"
workshopCode = "CRAFTSDWARF"
labor = "MASONRY"
workTicks = 10
inputItemCodes = ["BOULDER"]
inputCounts = [1]
outputItemCodes = ["CRAFT_GOOD"]
outputCounts = [1]
outputMaterialCodes = ["INHERIT"]
growTicks = 0

[[reaction]]
id = "MAKE_STATUE"
name = "Carve Stone Statue"
workshopCode = "MASON"
labor = "MASONRY"
workTicks = 14
inputItemCodes = ["BOULDER"]
inputCounts = [1]
outputItemCodes = ["STATUE"]
outputCounts = [1]
outputMaterialCodes = ["INHERIT"]
growTicks = 0

[[reaction]]
id = "CUT_GEMS"
name = "Cut Rough Gems"
workshopCode = "JEWELER"
labor = "METALCRAFT"
workTicks = 10
inputItemCodes = ["ROUGH_GEM"]
inputCounts = [1]
outputItemCodes = ["CUT_GEM"]
outputCounts = [1]
outputMaterialCodes = ["INHERIT"]
growTicks = 0

[[reaction]]
id = "FORGE_SHIELD"
name = "Forge Shield"
workshopCode = "METALS_FORGE"
labor = "METALCRAFT"
workTicks = 14
inputItemCodes = ["BAR", "FUEL"]
inputCounts = [1, 1]
inputMaterialFilters = ["METAL", "ANY"]
outputItemCodes = ["SHIELD"]
outputCounts = [1]
outputMaterialCodes = ["INHERIT"]
growTicks = 0

[[reaction]]
id = "MAKE_CROSSBOW"
name = "Construct Crossbow"
workshopCode = "CARPENTER"
labor = "CARPENTRY"
workTicks = 12
inputItemCodes = ["LOG"]
inputCounts = [1]
outputItemCodes = ["CROSSBOW"]
outputCounts = [1]
outputMaterialCodes = ["INHERIT"]
growTicks = 0

[[reaction]]
id = "MAKE_BOLTS"
name = "Carve Wooden Bolts"
workshopCode = "CARPENTER"
labor = "CARPENTRY"
workTicks = 8
inputItemCodes = ["LOG"]
inputCounts = [1]
outputItemCodes = ["BOLT"]
outputCounts = [10]
outputMaterialCodes = ["INHERIT"]
growTicks = 0

[[reaction]]
id = "FORGE_POLEARM"
name = "Forge Polearm"
workshopCode = "METALS_FORGE"
labor = "METALCRAFT"
workTicks = 14
inputItemCodes = ["BAR", "FUEL"]
inputCounts = [1, 1]
inputMaterialFilters = ["METAL", "ANY"]
outputItemCodes = ["POLEARM"]
outputCounts = [1]
outputMaterialCodes = ["INHERIT"]
growTicks = 0

[[reaction]]
id = "MAKE_WARHORN"
name = "Carve Warhorn"
workshopCode = "CRAFTSDWARF"
labor = "MASONRY"
workTicks = 10
inputItemCodes = ["BOULDER"]
inputCounts = [1]
outputItemCodes = ["WARHORN"]
outputCounts = [1]
outputMaterialCodes = ["INHERIT"]
growTicks = 0

[[reaction]]
id = "FORGE_AXE"
name = "Forge Axe"
workshopCode = "METALS_FORGE"
labor = "METALCRAFT"
workTicks = 14
inputItemCodes = ["BAR", "FUEL"]
inputCounts = [1, 1]
inputMaterialFilters = ["METAL", "ANY"]
outputItemCodes = ["AXE"]
outputCounts = [1]
outputMaterialCodes = ["INHERIT"]
growTicks = 0

[[reaction]]
id = "MAKE_WHEELBARROW"
name = "Construct Wheelbarrow"
workshopCode = "CARPENTER"
labor = "CARPENTRY"
workTicks = 12
inputItemCodes = ["LOG"]
inputCounts = [1]
outputItemCodes = ["WHEELBARROW"]
outputCounts = [1]
outputMaterialCodes = ["INHERIT"]
growTicks = 0

[[reaction]]
id = "MAKE_HANDCART"
name = "Construct Handcart"
workshopCode = "CARPENTER"
labor = "CARPENTRY"
workTicks = 16
inputItemCodes = ["LOG", "MECHANISM"]
inputCounts = [2, 1]
outputItemCodes = ["HANDCART"]
outputCounts = [1]
outputMaterialCodes = ["INHERIT"]
growTicks = 0

[[reaction]]
id = "MAKE_ALTAR"
name = "Carve Stone Altar"
workshopCode = "MASON"
labor = "MASONRY"
workTicks = 14
inputItemCodes = ["BOULDER"]
inputCounts = [1]
outputItemCodes = ["ALTAR"]
outputCounts = [1]
outputMaterialCodes = ["INHERIT"]
growTicks = 0

[[reaction]]
id = "MAKE_RELIQUARY"
name = "Craft Reliquary"
workshopCode = "CRAFTSDWARF"
labor = "MASONRY"
workTicks = 16
inputItemCodes = ["BLOCK"]
inputCounts = [1]
outputItemCodes = ["RELIQUARY"]
outputCounts = [1]
outputMaterialCodes = ["INHERIT"]
growTicks = 0

[[reaction]]
id = "MAKE_MINECART"
name = "Construct Minecart"
workshopCode = "CARPENTER"
labor = "CARPENTRY"
workTicks = 16
inputItemCodes = ["LOG", "MECHANISM"]
inputCounts = [2, 1]
outputItemCodes = ["MINECART"]
outputCounts = [1]
outputMaterialCodes = ["INHERIT"]
growTicks = 0
`,
});
