import { describe, expect, test } from "bun:test";
import { createStarterRawRegistry, getMaterialDef } from "@adit/raws";
import {
  auditWorldInvariants,
  generateEmbarkWorld,
  getTileLiquid,
  getTileMaterial,
  getTileShape,
  hashWorld,
  TileShape,
} from "@adit/sim-core";

describe("deterministic seeded embark generator", () => {
  test("same seed produces identical hashWorld and passes invariants with strata, brook, cavern, and ores", () => {
    const raws = createStarterRawRegistry();
    const w1 = generateEmbarkWorld({
      width: 32,
      height: 32,
      depth: 32,
      seed: 0x1337beef,
      raws,
      aquifer: false,
      dwarfCount: 7,
    });
    const w2 = generateEmbarkWorld({
      width: 32,
      height: 32,
      depth: 32,
      seed: 0x1337beef,
      raws,
      aquifer: false,
      dwarfCount: 7,
    });

    expect(hashWorld(w1)).toBe(hashWorld(w2));
    auditWorldInvariants(w1);

    const classesSeen = new Set<string>();
    let liquidTiles = 0;
    let cavernOpen = 0;
    const cavernZ = Math.max(3, Math.floor(32 * 0.28));

    for (let z = 0; z < w1.grid.depth; z++) {
      for (let y = 0; y < w1.grid.height; y++) {
        for (let x = 0; x < w1.grid.width; x++) {
          const shape = getTileShape(w1.grid, x, y, z);
          if (shape !== TileShape.OPEN_SPACE) {
            classesSeen.add(getMaterialDef(raws, getTileMaterial(w1.grid, x, y, z)).materialClass);
          } else if (z === cavernZ + 1) {
            cavernOpen++;
          }
          if (getTileLiquid(w1.grid, x, y, z) > 0) {
            liquidTiles++;
          }
        }
      }
    }

    expect(classesSeen.has("SOIL")).toBe(true);
    expect(classesSeen.has("SEDIMENTARY")).toBe(true);
    expect(classesSeen.has("FLUX")).toBe(true);
    expect(classesSeen.has("IGNEOUS")).toBe(true);
    expect(classesSeen.has("IRON_ORE")).toBe(true);
    expect(liquidTiles).toBeGreaterThan(20);
    expect(cavernOpen).toBeGreaterThan(20);
    // 7 starter dwarves + 2 sheep + 2 poultry + 4 surface wildlife
    expect(w1.units.nextId - 1).toBe(15);
    expect(w1.surfacePlants.size).toBeGreaterThan(10);
    expect(w1.buildings.nextId - 1).toBeGreaterThanOrEqual(1);
  });

  test("aquifer toggle introduces additional wet underground aquifer layer", () => {
    const raws = createStarterRawRegistry();
    const dry = generateEmbarkWorld({
      width: 32,
      height: 32,
      depth: 32,
      seed: 99,
      raws,
      aquifer: false,
    });
    const wet = generateEmbarkWorld({
      width: 32,
      height: 32,
      depth: 32,
      seed: 99,
      raws,
      aquifer: true,
    });
    auditWorldInvariants(wet);
    expect(hashWorld(wet)).not.toBe(hashWorld(dry));

    const countLiquid = (w: typeof dry): number => {
      let n = 0;
      for (let z = 0; z < w.grid.depth; z++) {
        for (let y = 0; y < w.grid.height; y++) {
          for (let x = 0; x < w.grid.width; x++) {
            if (getTileLiquid(w.grid, x, y, z) > 0) n++;
          }
        }
      }
      return n;
    };
    expect(countLiquid(wet)).toBeGreaterThan(countLiquid(dry));
  });
});
