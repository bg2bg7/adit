export interface RawTomlSources {
  readonly materials: string;
  readonly items: string;
  readonly creatures: string;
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
`,
  creatures: `[[creature]]
id = "DWARF"
name = "Dwarf"
glyph = "@"
moveTicks = 3
defaultLabors = ["MINING", "HAULING"]
tags = ["CITIZEN", "DWARF"]
`,
});
