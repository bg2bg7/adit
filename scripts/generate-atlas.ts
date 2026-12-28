import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { encodePngRgba, generateCp437Atlas18x18, generateUiFont9x18 } from "@adit/client-sdl";

const outDir = path.resolve(import.meta.dir, "..", "data", "assets");
mkdirSync(outDir, { recursive: true });

const mapAtlas = generateCp437Atlas18x18();
const uiAtlas = generateUiFont9x18();

writeFileSync(
  path.join(outDir, "cp437_18x18.png"),
  encodePngRgba(mapAtlas.width, mapAtlas.height, mapAtlas.rgba),
);
writeFileSync(
  path.join(outDir, "ui_9x18.png"),
  encodePngRgba(uiAtlas.width, uiAtlas.height, uiAtlas.rgba),
);

writeFileSync(
  path.join(outDir, "tileset.toml"),
  `[tileset]
name = "cleanroom-default"
mapAtlas = "cp437_18x18.png"
uiAtlas = "ui_9x18.png"
tileWidth = 18
tileHeight = 18
uiWidth = 9
uiHeight = 18
`,
  "utf8",
);

writeFileSync(
  path.join(outDir, "colors.toml"),
  `[palette]
c0 = [18, 20, 26]
c1 = [48, 92, 168]
c2 = [64, 148, 72]
c3 = [62, 148, 152]
c4 = [168, 56, 52]
c5 = [148, 72, 148]
c6 = [156, 112, 56]
c7 = [186, 188, 192]
c8 = [104, 108, 118]
c9 = [104, 156, 232]
c10 = [112, 212, 112]
c11 = [108, 218, 224]
c12 = [232, 92, 88]
c13 = [222, 122, 222]
c14 = [238, 214, 96]
c15 = [244, 244, 240]
`,
  "utf8",
);

writeFileSync(
  path.join(outDir, "overrides.toml"),
  `[[override]]
entityTag = "DWARF"
glyphCode = 1
colorIndex = 14

[[override]]
entityTag = "RAIDER"
glyphCode = 103
colorIndex = 10
`,
  "utf8",
);

console.log(`Generated clean-room atlases and TOML defaults in ${outDir}`);
