import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";
import {
  CELL_STRIDE_U32,
  createDoubleBufferedSnapshot,
  createReadonlyWorldView,
  decodeSnapshotCell,
  publishSnapshot,
  readSnapshot,
} from "@adit/protocol";
import {
  asBuildingId,
  asRegionId,
  asSquadId,
  compileRawRegistry,
  computeRawsHash,
  createStarterRawRegistry,
  getCreatureTypeDef,
  requireCreatureTypeId,
  requireWorkshopTypeId,
  STARTER_RAW_SOURCES,
} from "@adit/raws";
import {
  AquiferKind,
  auditWorldInvariants,
  type BreachObjective,
  CHUNK_COLUMN_SPECS,
  coordsToIndex,
  createWorld,
  deserializeWorld,
  getTileAquifer,
  getTileAquiferAt,
  getTileFlags,
  getTileMeta,
  getTileMetaAt,
  getTileStratumLayer,
  getTileStratumLayerAt,
  hashWorld,
  isTileFortOwned,
  isTileFortOwnedAt,
  isTilePrioritySeal,
  isTilePrioritySealAt,
  isTileRevealed,
  isTileRevealedAt,
  SIM_SCHEMA_VERSION,
  StratumLayer,
  serializeWorld,
  setTileAquifer,
  setTileAquiferAt,
  setTileFlagsAt,
  setTileFortOwned,
  setTileFortOwnedAt,
  setTileGeometry,
  setTileMetaAt,
  setTilePrioritySeal,
  setTilePrioritySealAt,
  setTileRevealed,
  setTileRevealedAt,
  setTileStratumLayer,
  setTileStratumLayerAt,
  spawnUnit,
  TileFlag,
  TileMetaFlag,
  TileShape,
  UnitFaction,
} from "@adit/sim-core";

const REPO_ROOT = path.resolve(import.meta.dir, "..");

function parseTlvTags(bytes: Uint8Array): number[] {
  // Header: 4-byte magic ("ADIT") + 4-byte schemaVersion + 16-byte hash hex = 24 bytes
  const tags: number[] = [];
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let offset = 24;
  while (offset < bytes.byteLength) {
    const tag = bytes[offset];
    if (tag === undefined) break;
    const len = view.getUint32(offset + 1, true);
    tags.push(tag);
    offset += 5 + len;
  }
  return tags;
}

describe("Phase 7 Slice 7.0: tileMeta, subterranean raws, computeRawsHash, and V6 schema", () => {
  test("CHUNK_COLUMN_SPECS includes tileMeta u8 and createWorld defaults to REVEALED only", () => {
    const hasTileMeta = CHUNK_COLUMN_SPECS.some((s) => s.name === "tileMeta" && s.dtype === "u8");
    expect(hasTileMeta).toBe(true);

    const raws = createStarterRawRegistry();
    const world = createWorld({ width: 8, height: 8, depth: 4, seed: 42, raws });
    for (let z = 0; z < world.grid.depth; z++) {
      for (let y = 0; y < world.grid.height; y++) {
        for (let x = 0; x < world.grid.width; x++) {
          expect(getTileMeta(world.grid, x, y, z)).toBe(TileMetaFlag.REVEALED);
          expect(isTileRevealed(world.grid, x, y, z)).toBe(true);
          expect(getTileAquifer(world.grid, x, y, z)).toBe(AquiferKind.NONE);
          expect(isTilePrioritySeal(world.grid, x, y, z)).toBe(false);
          expect(getTileStratumLayer(world.grid, x, y, z)).toBe(StratumLayer.SURFACE);
          expect(isTileFortOwned(world.grid, x, y, z)).toBe(false);
        }
      }
    }
    auditWorldInvariants(world);
  });

  test("tileMeta bitfield fields round-trip independently without clobbering TileFlag or neighbors", () => {
    const raws = createStarterRawRegistry();
    const world = createWorld({ width: 8, height: 8, depth: 4, seed: 7, raws });
    const g = world.grid;
    const idx = coordsToIndex(g, 3, 4, 2);

    // Set all 8 TileFlag bits to verify tileMeta never overwrites them.
    setTileFlagsAt(g, idx, 0xff);
    expect(getTileFlags(g, 3, 4, 2)).toBe(0xff);

    const aquifers: readonly AquiferKind[] = [
      AquiferKind.NONE,
      AquiferKind.LIGHT,
      AquiferKind.HEAVY,
    ];
    const layers: readonly StratumLayer[] = [
      StratumLayer.SURFACE,
      StratumLayer.AQUIFER,
      StratumLayer.UPPER_CAVES,
      StratumLayer.CAVERN_1,
      StratumLayer.CAVERN_2,
      StratumLayer.MAGMA_SEA,
      StratumLayer.HELL,
    ];

    for (const revealed of [false, true]) {
      for (const aq of aquifers) {
        for (const seal of [false, true]) {
          for (const layer of layers) {
            for (const owned of [false, true]) {
              setTileRevealed(g, 3, 4, 2, revealed);
              setTileAquifer(g, 3, 4, 2, aq);
              setTilePrioritySeal(g, 3, 4, 2, seal);
              setTileStratumLayer(g, 3, 4, 2, layer);
              setTileFortOwned(g, 3, 4, 2, owned);

              expect(isTileRevealed(g, 3, 4, 2)).toBe(revealed);
              expect(isTileRevealedAt(g, idx)).toBe(revealed);
              expect(getTileAquifer(g, 3, 4, 2)).toBe(aq);
              expect(getTileAquiferAt(g, idx)).toBe(aq);
              expect(isTilePrioritySeal(g, 3, 4, 2)).toBe(seal);
              expect(isTilePrioritySealAt(g, idx)).toBe(seal);
              expect(getTileStratumLayer(g, 3, 4, 2)).toBe(layer);
              expect(getTileStratumLayerAt(g, idx)).toBe(layer);
              expect(isTileFortOwned(g, 3, 4, 2)).toBe(owned);
              expect(isTileFortOwnedAt(g, idx)).toBe(owned);
              expect(getTileFlags(g, 3, 4, 2)).toBe(0xff);
            }
          }
        }
      }
    }

    // Verify *At setters independently update only their target bits.
    const idx2 = coordsToIndex(g, 1, 2, 1);
    setTileMetaAt(g, idx2, 0);
    setTileAquiferAt(g, idx2, AquiferKind.HEAVY);
    setTileStratumLayerAt(g, idx2, StratumLayer.HELL);
    setTilePrioritySealAt(g, idx2, true);
    setTileFortOwnedAt(g, idx2, true);
    setTileRevealedAt(g, idx2, true);
    expect(getTileMetaAt(g, idx2)).toBe(
      TileMetaFlag.REVEALED |
        (AquiferKind.HEAVY << 1) |
        TileMetaFlag.PRIORITY_SEAL |
        (StratumLayer.HELL << 4) |
        TileMetaFlag.FORT_OWNED,
    );

    // Adjacent tile stays untouched at default REVEALED.
    expect(getTileMeta(g, 2, 2, 1)).toBe(TileMetaFlag.REVEALED);
    // Keep TileFlag intact on idx and valid shape flags for auditor.
    setTileFlagsAt(g, idx, TileFlag.BLOCKS_SIGHT | TileFlag.NATURAL);
    auditWorldInvariants(world);
  });

  test("subterranean and Hell creatures exist with disk/embedded TOML byte-for-byte parity", () => {
    const creaturesDisk = readFileSync(path.join(REPO_ROOT, "data/raws/creatures.toml"), "utf8");
    expect(creaturesDisk).toBe(STARTER_RAW_SOURCES.creatures);

    const raws = createStarterRawRegistry();
    const stalker = getCreatureTypeDef(raws, requireCreatureTypeId(raws, "CAVE_STALKER"));
    const megabeast = getCreatureTypeDef(raws, requireCreatureTypeId(raws, "CAVERN_MEGABEAST"));
    const demon = getCreatureTypeDef(raws, requireCreatureTypeId(raws, "HELL_DEMON"));

    expect(stalker.tags).toContain("HOSTILE");
    expect(stalker.tags).toContain("SUBTERRANEAN");
    expect(megabeast.tags).toContain("HOSTILE");
    expect(megabeast.tags).toContain("MEGABEAST");
    expect(demon.tags).toContain("HOSTILE");
    expect(demon.tags).toContain("HELL");
    expect(demon.moveTicks).toBeGreaterThan(0);
  });

  test("computeRawsHash is deterministic and sensitive to creature/item/material changes", () => {
    const raws1 = createStarterRawRegistry();
    const raws2 = createStarterRawRegistry();
    const h1 = computeRawsHash(raws1);
    const h2 = computeRawsHash(raws2);

    expect(h1).toMatch(/^[0-9a-f]{16}$/);
    expect(h1).toBe(h2);

    const modCreature = compileRawRegistry({
      ...STARTER_RAW_SOURCES,
      creatures: STARTER_RAW_SOURCES.creatures.replace(
        'name = "Cave Stalker"',
        'name = "Stalker X"',
      ),
    });
    expect(computeRawsHash(modCreature)).not.toBe(h1);

    const modItem = compileRawRegistry({
      ...STARTER_RAW_SOURCES,
      items: STARTER_RAW_SOURCES.items.replace("maxStack = 100", "maxStack = 99"),
    });
    expect(computeRawsHash(modItem)).not.toBe(h1);

    const modMaterial = compileRawRegistry({
      ...STARTER_RAW_SOURCES,
      materials: STARTER_RAW_SOURCES.materials.replace("hardness = 10", "hardness = 11"),
    });
    expect(computeRawsHash(modMaterial)).not.toBe(h1);
  });

  test("SnapshotCellView word 7 round-trips hpPct, buildingFlags, visibleZ (0..255), and tileMeta (0..255)", () => {
    expect(CELL_STRIDE_U32).toBe(8);
    const raws = createStarterRawRegistry();
    // Depth 256 exercises visibleZ = 255 and confirms narrowing from 0xffff -> 0xff.
    const world = createWorld({
      width: 4,
      height: 4,
      depth: 256,
      seed: 123,
      raws,
      fillShape: TileShape.FLOOR,
    });
    const zHigh = 255;
    const zMid = 137;
    const idxHigh = coordsToIndex(world.grid, 1, 1, zHigh);
    const idxMid = coordsToIndex(world.grid, 2, 1, zHigh);
    const idxEmpty = coordsToIndex(world.grid, 0, 0, zHigh);

    // Full 0xff tileMeta on (1,1,255) — if visibleZ were still 0xffff, visibleZ would be corrupted.
    setTileMetaAt(world.grid, idxHigh, 0xff);
    // Valid full-field pattern on (2,1,255): REVEALED=1, AquiferKind=HEAVY(2), PRIORITY_SEAL=1, StratumLayer=HELL(6), FORT_OWNED=1 => 0xed.
    setTileMetaAt(world.grid, idxMid, 0xed);
    // Zero tileMeta on (0,0,255).
    setTileMetaAt(world.grid, idxEmpty, 0x00);

    // Put a dwarf with 60% HP on (1,1,255).
    const uId = spawnUnit(world, world.dwarfCreatureTypeId, 1, 1, zHigh, undefined, {
      faction: UnitFaction.CITIZEN,
      hp: 100,
    });
    world.units.columns.hp[uId] = 60;

    // Put a suspended farm building on (1,1,255) to exercise buildingFlags bits 0..1.
    const farmTypeId = requireWorkshopTypeId(raws, "FARM_PLOT");
    const bId = world.buildings.nextId++;
    world.buildings.columns.alive[bId] = 1;
    world.buildings.columns.workshopTypeId[bId] = farmTypeId;
    world.buildings.columns.originX[bId] = 1;
    world.buildings.columns.originY[bId] = 1;
    world.buildings.columns.originZ[bId] = zHigh;
    world.buildings.columns.width[bId] = 1;
    world.buildings.columns.height[bId] = 1;
    world.buildings.columns.status[bId] = 4;
    world.buildings.columns.cropReady[bId] = 1;
    world.buildings.columns.userSuspended[bId] = 1;
    world.buildings.buildingByTile.set(idxHigh, asBuildingId(bId));

    // Also verify look-down visibility at zMid: open space on zMid + 1 looking down to zMid.
    setTileGeometry(
      world.grid,
      3,
      2,
      zMid + 1,
      TileShape.OPEN_SPACE,
      world.obsidianMaterialId,
      true,
    );
    const idxLookDown = coordsToIndex(world.grid, 3, 2, zMid);
    // 0b11010011: REVEALED=1, AquiferKind=LIGHT(1), PRIORITY_SEAL=0, StratumLayer=MAGMA_SEA(5), FORT_OWNED=1
    setTileMetaAt(world.grid, idxLookDown, 0b11010011);

    setTileGeometry(
      world.grid,
      2,
      2,
      zMid + 1,
      TileShape.OPEN_SPACE,
      world.obsidianMaterialId,
      true,
    );
    const idxLookDownHidden = coordsToIndex(world.grid, 2, 2, zMid);
    // 0b11010010: REVEALED=0, AquiferKind=LIGHT(1), PRIORITY_SEAL=0, StratumLayer=MAGMA_SEA(5), FORT_OWNED=1
    setTileMetaAt(world.grid, idxLookDownHidden, 0b11010010);

    const view = createReadonlyWorldView(world);
    expect(view.isTileRevealed(1, 1, zHigh)).toBe(true);
    expect(view.isTileRevealed(2, 1, zHigh)).toBe(true);
    expect(view.getTileAquifer(2, 1, zHigh)).toBe(AquiferKind.HEAVY);
    expect(view.getTileStratumLayer(2, 1, zHigh)).toBe(StratumLayer.HELL);
    expect(view.isTileRevealed(0, 0, zHigh)).toBe(false);
    expect(view.getTileAquifer(0, 0, zHigh)).toBe(AquiferKind.NONE);
    expect(view.getTileStratumLayer(0, 0, zHigh)).toBe(StratumLayer.SURFACE);
    expect(view.isTileRevealed(3, 2, zMid)).toBe(true);
    expect(view.getTileAquifer(3, 2, zMid)).toBe(AquiferKind.LIGHT);
    expect(view.getTileStratumLayer(3, 2, zMid)).toBe(StratumLayer.MAGMA_SEA);
    expect(view.isTileRevealed(2, 2, zMid)).toBe(false);
    expect(view.getTileAquifer(2, 2, zMid)).toBe(AquiferKind.LIGHT);
    expect(view.getTileStratumLayer(2, 2, zMid)).toBe(StratumLayer.MAGMA_SEA);

    const snap = createDoubleBufferedSnapshot(4, 4);
    publishSnapshot(snap, view, { camX: 0, camY: 0, camZ: zHigh, paused: false });
    const frameHigh = readSnapshot(snap);

    const cHigh = decodeSnapshotCell(frameHigh, 1, 1);
    expect(cHigh.visibleZ).toBe(zHigh);
    expect(cHigh.tileMeta).toBe(0xff);
    expect(cHigh.topUnitHpPct).toBe(60);
    expect(cHigh.buildingCropReady).toBe(true);
    expect(cHigh.buildingUserSuspended).toBe(true);

    const cMid = decodeSnapshotCell(frameHigh, 2, 1);
    expect(cMid.visibleZ).toBe(zHigh);
    expect(cMid.tileMeta).toBe(0xed);

    const cEmpty = decodeSnapshotCell(frameHigh, 0, 0);
    expect(cEmpty.visibleZ).toBe(zHigh);
    expect(cEmpty.tileMeta).toBe(0x00);

    publishSnapshot(snap, view, { camX: 0, camY: 0, camZ: zMid + 1, paused: false });
    const frameLook = readSnapshot(snap);
    const cLook = decodeSnapshotCell(frameLook, 3, 2);
    expect(cLook.visibleZ).toBe(zMid);
    expect(cLook.tileMeta).toBe(0b11010011);

    const cLookHidden = decodeSnapshotCell(frameLook, 2, 2);
    expect(cLookHidden.visibleZ).toBe(zMid);
    expect(cLookHidden.tileMeta).toBe(0x00);
  });

  test("SIM_SCHEMA_VERSION is 10, V6/V7/V8/V9/V10 TLV sections round-trip with hash parity, and old saves are rejected", () => {
    expect(SIM_SCHEMA_VERSION).toBe(12);

    const raws = createStarterRawRegistry();
    const world = createWorld({ width: 8, height: 8, depth: 4, seed: 999, raws });
    const t1 = coordsToIndex(world.grid, 1, 2, 1);
    const t2 = coordsToIndex(world.grid, 4, 5, 2);
    const t3 = coordsToIndex(world.grid, 6, 1, 3);

    setTileRevealedAt(world.grid, t1, false);
    setTileAquiferAt(world.grid, t1, AquiferKind.LIGHT);
    setTileStratumLayerAt(world.grid, t1, StratumLayer.AQUIFER);
    setTilePrioritySealAt(world.grid, t2, true);
    setTileAquiferAt(world.grid, t2, AquiferKind.HEAVY);
    setTileStratumLayerAt(world.grid, t2, StratumLayer.HELL);
    setTileFortOwnedAt(world.grid, t3, true);
    setTileStratumLayerAt(world.grid, t3, StratumLayer.CAVERN_2);

    world.constructions.set(t1, { kind: "WALL", prioritySeal: true });
    world.constructions.set(t2, { kind: "STAIR_UP_DOWN", prioritySeal: false });
    world.activeAquiferTiles.add(t1);
    world.activeAquiferTiles.add(t2);

    const breach1: BreachObjective = {
      id: 1,
      tile: t1,
      layer: StratumLayer.UPPER_CAVES,
      fortRegionId: asRegionId(3),
      wildSeedTile: t2,
      squadId: asSquadId(2),
      active: true,
    };
    const breach2: BreachObjective = {
      id: 2,
      tile: t3,
      layer: StratumLayer.HELL,
      fortRegionId: asRegionId(7),
      wildSeedTile: t1,
      squadId: null,
      active: false,
    };
    world.tactical.nextBreachId = 3;
    world.tactical.breachObjectives.set(1, breach1);
    world.tactical.breachObjectives.set(2, breach2);

    const hashBefore = hashWorld(world);
    const bytes = serializeWorld(world);
    const tags = parseTlvTags(bytes);
    expect(tags).toContain(23);
    expect(tags).toContain(24);
    expect(tags).toContain(25);
    expect(tags).toContain(27);
    expect(tags).toContain(28);
    expect(tags).toContain(29);
    expect(tags).toContain(30);
    expect(tags).toContain(31);
    expect(tags).toContain(32);

    const reloaded = deserializeWorld(bytes, raws);
    expect(reloaded.schemaVersion).toBe(12);
    expect(hashWorld(reloaded)).toBe(hashBefore);

    expect(getTileMetaAt(reloaded.grid, t1)).toBe(getTileMetaAt(world.grid, t1));
    expect(getTileMetaAt(reloaded.grid, t2)).toBe(getTileMetaAt(world.grid, t2));
    expect(getTileMetaAt(reloaded.grid, t3)).toBe(getTileMetaAt(world.grid, t3));
    expect(reloaded.constructions.get(t1)).toEqual({ kind: "WALL", prioritySeal: true });
    expect(reloaded.constructions.get(t2)).toEqual({ kind: "STAIR_UP_DOWN", prioritySeal: false });
    expect(reloaded.activeAquiferTiles.has(t1)).toBe(true);
    expect(reloaded.activeAquiferTiles.has(t2)).toBe(true);
    expect(reloaded.tactical.nextBreachId).toBe(3);
    expect(reloaded.tactical.breachObjectives.get(1)).toEqual(breach1);
    expect(reloaded.tactical.breachObjectives.get(2)).toEqual(breach2);

    // Changing any of the new stores changes the deterministic world hash.
    reloaded.constructions.set(t3, { kind: "FLOOR", prioritySeal: false });
    expect(hashWorld(reloaded)).not.toBe(hashBefore);

    // Reject schemaVersion 5 and 7 save headers.
    const v5Bytes = new Uint8Array(bytes);
    new DataView(v5Bytes.buffer, v5Bytes.byteOffset, v5Bytes.byteLength).setUint32(4, 5, true);
    expect(() => deserializeWorld(v5Bytes, raws)).toThrow(/schemaVersion 5/i);
    const v7Bytes = new Uint8Array(bytes);
    new DataView(v7Bytes.buffer, v7Bytes.byteOffset, v7Bytes.byteLength).setUint32(4, 7, true);
    expect(() => deserializeWorld(v7Bytes, raws)).toThrow(/schemaVersion 7/i);
  });

  test("TLV 23/24/25 decoders enforce section-local bounds and reject trailing bytes", () => {
    const raws = createStarterRawRegistry();
    const world = createWorld({
      width: 8,
      height: 8,
      depth: 2,
      seed: 6009,
      raws,
      fillShape: TileShape.FLOOR,
      fillMaterialCode: "GRANITE",
    });
    const t1 = coordsToIndex(world.grid, 1, 1, 0);
    world.constructions.set(t1, { kind: "WALL", prioritySeal: true });
    world.activeAquiferTiles.add(t1);
    world.tactical.nextBreachId = 2;
    world.tactical.breachObjectives.set(1, {
      id: 1,
      tile: t1,
      layer: StratumLayer.UPPER_CAVES,
      fortRegionId: asRegionId(1),
      wildSeedTile: t1,
      squadId: null,
      active: true,
    });
    const baseBytes = serializeWorld(world);

    // Helper: append a trailing byte to the payload of a given TLV tag and update section length.
    const appendTrailingByteToTag = (src: Uint8Array, targetTag: number): Uint8Array => {
      const dv = new DataView(src.buffer, src.byteOffset, src.byteLength);
      let off = 24;
      while (off + 5 <= src.byteLength) {
        const tag = src[off] ?? 0;
        const len = dv.getUint32(off + 1, true);
        if (tag === targetTag) {
          const out = new Uint8Array(src.byteLength + 1);
          out.set(src.subarray(0, off + 5 + len), 0);
          out[off + 5 + len] = 0;
          out.set(src.subarray(off + 5 + len), off + 5 + len + 1);
          new DataView(out.buffer).setUint32(off + 1, len + 1, true);
          return out;
        }
        off += 5 + len;
      }
      throw new Error(`Tag ${targetTag} not found`);
    };

    for (const tag of [23, 24, 25]) {
      const corrupted = appendTrailingByteToTag(baseBytes, tag);
      expect(() => deserializeWorld(corrupted, raws)).toThrow(/trailing bytes/i);
    }

    // Mutate tileIndex inside TLV 24 (AQUIFERS) to be out of bounds.
    const mutateAquiferOob = (src: Uint8Array): Uint8Array => {
      const out = new Uint8Array(src);
      const dv = new DataView(out.buffer, out.byteOffset, out.byteLength);
      let off = 24;
      while (off + 5 <= out.byteLength) {
        const tag = out[off] ?? 0;
        const len = dv.getUint32(off + 1, true);
        if (tag === 24) {
          dv.setUint32(off + 5 + 4, world.grid.tileCount + 10, true);
          return out;
        }
        off += 5 + len;
      }
      throw new Error("Tag 24 not found");
    };
    expect(() => deserializeWorld(mutateAquiferOob(baseBytes), raws)).toThrow(/out of bounds/i);
  });
});
