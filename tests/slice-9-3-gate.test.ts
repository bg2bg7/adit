import { describe, expect, test } from "bun:test";
import {
  generateCivWorld,
  hashCivWorld,
  listEmbarkSitePreviews,
  previewEmbarkSite,
} from "@adit/civ-core";
import {
  buildFrameGeometry,
  createClientUiState,
  createHeadlessAudioBackend,
  createSdl3AudioBackend,
  createSdl3AudioPlayer,
  createSoundSenseAudioSink,
  createSoundSenseBridge,
  createTilesetManager,
  handleKeyInput,
  parseSoundSenseXml,
  SDL_INIT_AUDIO,
  SDL3_AUDIO_SYMBOLS,
  type Sdl3AudioSymbols,
} from "@adit/client-sdl";
import {
  createDoubleBufferedSnapshot,
  createReadonlyWorldView,
  decodeSnapshotCell,
  publishSnapshot,
  readSnapshot,
} from "@adit/protocol";
import { createStarterRawRegistry, requireCreatureTypeId, requireMaterialId } from "@adit/raws";
import {
  auditWorldInvariants,
  deserializeWorld,
  generateEmbarkWorld,
  hashWorld,
  serializeWorld,
  setTileGeometry,
  setTileRevealed,
  stepWorld,
  TICKS_PER_DAY,
  TICKS_PER_SEASON,
  TileFlag,
  TileShape,
  UnitFaction,
} from "@adit/sim-core";

describe("Phase 9 Slice 9.3: Embark Site Picker, Surface Wildlife, Weather & SDL3 Audio Bridge", () => {
  test("previewEmbarkSite(civ, nodeId) is deterministic and does not mutate civ world hash", () => {
    const civ = generateCivWorld({ seed: 9301, nodeCount: 40 });
    const hashBefore = hashCivWorld(civ);

    const preview1 = previewEmbarkSite(civ, civ.fortressNodeId);
    const preview2 = previewEmbarkSite(civ, civ.fortressNodeId);
    expect(preview1).toEqual(preview2);
    expect(preview1.nodeId).toBe(civ.fortressNodeId);
    expect(preview1.biome.length).toBeGreaterThan(0);
    expect(preview1.elevation).toBeGreaterThan(0);
    expect(["NONE", "BROOK", "RIVER"]).toContain(preview1.waterFeature);
    expect(typeof preview1.aquiferPresence).toBe("boolean");
    expect(Array.isArray(preview1.neighbors)).toBe(true);
    expect(hashCivWorld(civ)).toBe(hashBefore);

    const allSites = listEmbarkSitePreviews(civ);
    expect(allSites.length).toBeGreaterThanOrEqual(40);
    expect(() => previewEmbarkSite(civ, 0 as never)).toThrow(RangeError);
  });

  test("EMBARK_PICKER UI mode preserves NEW_GAME row 4 compatibility and emits START_NEW_GAME with embarkNodeId", () => {
    const raws = createStarterRawRegistry();
    const world = generateEmbarkWorld({
      width: 32,
      height: 32,
      depth: 32,
      seed: 9302,
      raws,
      aquifer: false,
      dwarfCount: 7,
    });
    const snapBuf = createDoubleBufferedSnapshot(24, 16);
    publishSnapshot(snapBuf, createReadonlyWorldView(world), {
      camX: 0,
      camY: 0,
      camZ: 20,
      paused: false,
    });
    const snap = readSnapshot(snapBuf);
    const tileset = createTilesetManager("data/assets").current;

    const ui = createClientUiState(0, "NEW_GAME");
    ui.menuCursor = 5;
    const openRes = handleKeyInput(ui, { key: "Enter" }, snap, raws);
    expect(ui.mode).toBe("EMBARK_PICKER");
    expect(openRes.actions.some((a) => a.kind === "REQUEST_EMBARK_PREVIEW")).toBe(true);

    // Populate sites from civ-core and verify rendering + embark confirm
    const civ = generateCivWorld({ seed: 9302, nodeCount: 40 });
    ui.embarkSites = listEmbarkSitePreviews(civ);
    handleKeyInput(ui, { key: "ArrowDown" }, snap, raws);
    expect(ui.embarkSiteCursor).toBe(1);

    const geom = buildFrameGeometry(snap, ui, tileset, raws);
    expect(geom.uiVertexCount).toBeGreaterThan(0);

    const confirmRes = handleKeyInput(ui, { key: "Enter" }, snap, raws);
    expect(ui.mode).toBe("NORMAL");
    const startAct = confirmRes.actions.find((a) => a.kind === "START_NEW_GAME");
    expect(startAct).toBeDefined();
    if (startAct?.kind === "START_NEW_GAME") {
      expect(startAct.embarkNodeId).toBe(ui.embarkSites[1]?.nodeId);
    }
  });

  test("Surface wildlife (UnitFaction.WILDLIFE) spawns peacefully, wanders, and weather overlays emit finite translucent quads", () => {
    const raws = createStarterRawRegistry();
    expect(requireCreatureTypeId(raws, "DEER")).toBeGreaterThan(0);
    expect(requireCreatureTypeId(raws, "RABBIT")).toBeGreaterThan(0);
    expect(requireCreatureTypeId(raws, "FOX")).toBeGreaterThan(0);

    const world = generateEmbarkWorld({
      width: 48,
      height: 48,
      depth: 32,
      seed: 9303,
      raws,
      aquifer: false,
      dwarfCount: 7,
    });

    // Count spawned wildlife
    let wildlifeCount = 0;
    const wildlifeInitialTiles = new Map<number, number>();
    for (let id = 1; id < world.units.nextId; id++) {
      if (world.units.columns.alive[id] !== 1) continue;
      if (world.units.columns.faction[id] === UnitFaction.WILDLIFE) {
        wildlifeCount++;
        wildlifeInitialTiles.set(id, world.units.columns.tileIndex[id] ?? 0);
      }
    }
    expect(wildlifeCount).toBeGreaterThanOrEqual(3);

    // Step 120 ticks and verify wildlife wanders without breaking invariants
    for (let t = 0; t < 120; t++) {
      stepWorld(world, []);
    }
    let movedCount = 0;
    for (const [id, startTile] of wildlifeInitialTiles) {
      if ((world.units.columns.tileIndex[id] ?? 0) !== startTile) movedCount++;
    }
    expect(movedCount).toBeGreaterThan(0);
    auditWorldInvariants(world);

    // Verify deterministic weather transitions & V9 persistence
    let sawRain = false;
    let sawSnow = false;
    world.tick = TICKS_PER_DAY;
    for (let d = 0; d < 20; d++) {
      world.tick = (d + 1) * TICKS_PER_DAY;
      stepWorld(world, []);
      if (world.weather === "RAIN") sawRain = true;
    }
    for (let d = 0; d < 20; d++) {
      world.tick = TICKS_PER_SEASON * 3 + (d + 1) * TICKS_PER_DAY;
      stepWorld(world, []);
      if (world.weather === "SNOW") sawSnow = true;
    }
    expect(sawRain).toBe(true);
    expect(sawSnow).toBe(true);

    // Save/load parity preserves weather
    world.weather = "SNOW";
    const hashBefore = hashWorld(world);
    const reloaded = deserializeWorld(serializeWorld(world), raws);
    expect(reloaded.weather).toBe("SNOW");
    expect(hashWorld(reloaded)).toBe(hashBefore);

    // Verify weather visual overlays in frame-builder.ts (CLEAR vs RAIN vs SNOW, zero NaNs)
    const snapBuf = createDoubleBufferedSnapshot(24, 16);
    const ui = createClientUiState(0, "NORMAL");
    const tileset = createTilesetManager("data/assets").current;

    // Find revealed surface Z
    const citizenTile = world.units.columns.tileIndex[1] ?? 0;
    const surfaceZ = Math.floor(citizenTile / (world.grid.width * world.grid.height));

    world.weather = "CLEAR";
    publishSnapshot(snapBuf, createReadonlyWorldView(world), {
      camX: 0,
      camY: 0,
      camZ: surfaceZ,
      paused: false,
    });
    const geomClear = buildFrameGeometry(readSnapshot(snapBuf), ui, tileset, raws);

    world.weather = "RAIN";
    publishSnapshot(snapBuf, createReadonlyWorldView(world), {
      camX: 0,
      camY: 0,
      camZ: surfaceZ,
      paused: false,
    });
    const geomRain = buildFrameGeometry(readSnapshot(snapBuf), ui, tileset, raws);

    world.weather = "SNOW";
    publishSnapshot(snapBuf, createReadonlyWorldView(world), {
      camX: 0,
      camY: 0,
      camZ: surfaceZ,
      paused: false,
    });
    const geomSnow = buildFrameGeometry(readSnapshot(snapBuf), ui, tileset, raws);

    expect(geomRain.layerCounts.overlays).toBeGreaterThan(geomClear.layerCounts.overlays);
    expect(geomSnow.layerCounts.overlays).toBeGreaterThan(geomClear.layerCounts.overlays);
    for (let i = 0; i < geomRain.mapVertexCount * 2; i++) {
      expect(Number.isFinite(geomRain.mapPositions[i])).toBe(true);
      expect(Number.isFinite(geomRain.mapUvs[i])).toBe(true);
    }
  });

  test("SDL3 Audio Output Bridge binds all symbols, frees WAV memory in finally, and degrades cleanly headless", () => {
    expect(SDL_INIT_AUDIO).toBe(0x00000010);
    expect(SDL3_AUDIO_SYMBOLS).toContain("SDL_OpenAudioDeviceStream");
    expect(SDL3_AUDIO_SYMBOLS).toContain("SDL_PutAudioStreamData");
    expect(SDL3_AUDIO_SYMBOLS).toContain("SDL_ResumeAudioStreamDevice");
    expect(SDL3_AUDIO_SYMBOLS).toContain("SDL_LoadWAV");
    expect(SDL3_AUDIO_SYMBOLS).toContain("SDL_DestroyAudioStream");
    expect(SDL3_AUDIO_SYMBOLS).toContain("SDL_free");

    // Null symbols degrade safely without throwing
    const unavailable = createSdl3AudioBackend({ symbols: null });
    expect(unavailable.available).toBe(false);
    expect(unavailable.playFile("combat.wav", 100, false)).toBe(false);
    unavailable.destroy();

    // Mock symbols verify full SDL3 stream lifecycle + SDL_free in finally
    const calls: string[] = [];
    const mockSymbols: Sdl3AudioSymbols = {
      SDL_Init: (flags) => {
        calls.push(`SDL_Init:${flags}`);
        return true;
      },
      SDL_LoadWAV: (_path, _spec, _buf, _len) => {
        calls.push("SDL_LoadWAV");
        return true;
      },
      SDL_OpenAudioDeviceStream: () => {
        calls.push("SDL_OpenAudioDeviceStream");
        return 1 as never;
      },
      SDL_PutAudioStreamData: () => {
        calls.push("SDL_PutAudioStreamData");
        return true;
      },
      SDL_ResumeAudioStreamDevice: () => {
        calls.push("SDL_ResumeAudioStreamDevice");
        return true;
      },
      SDL_DestroyAudioStream: () => {
        calls.push("SDL_DestroyAudioStream");
      },
      SDL_free: () => {
        calls.push("SDL_free");
      },
    };
    const player = createSdl3AudioPlayer(mockSymbols);
    expect(player.available).toBe(true);
    // Even when wavLen === 0 (default Uint32Array(1) = 0), SDL_free MUST still be called!
    expect(player.playWav("/tmp/fake.wav")).toBe(false);
    expect(calls).toContain(`SDL_Init:${SDL_INIT_AUDIO}`);
    expect(calls).toContain("SDL_LoadWAV");
    expect(calls).toContain("SDL_free");
    player.destroy();

    // Headless SoundSense bridge + audio sink integration
    const xml = `<sounds><sound logPattern="Cavern breached" channel="alert"><soundFile fileName="breach.wav" volume="90" /></sound></sounds>`;
    const pack = parseSoundSenseXml(xml);
    const headless = createHeadlessAudioBackend();
    const bridge = createSoundSenseBridge(pack, createSoundSenseAudioSink(headless, "/sounds"));
    const emitted = bridge.processEvent(
      {
        kind: "CavernBreached",
        tick: 42,
        tile: 10 as never,
        layer: 1,
        exposedTiles: 8,
        hostilesSpotted: 2,
      },
      42,
    );
    expect(emitted.length).toBe(1);
    expect(headless.played.length).toBe(1);
    expect(headless.played[0]?.filePath).toContain("breach.wav");
    expect(headless.played[0]?.volumePct).toBe(90);
  });

  test("Wave 2 regressions: underground Z-levels emit 0 weather quads across 32/64/96-Z worlds and malformed SoundSense regexes are skipped safely", () => {
    const raws = createStarterRawRegistry();
    const tileset = createTilesetManager("data/assets").current;
    const snapBuf = createDoubleBufferedSnapshot(20, 14);
    const ui = createClientUiState(0, "NORMAL");

    for (const depth of [32, 64, 96] as const) {
      const world = generateEmbarkWorld({
        width: 32,
        height: 32,
        depth,
        seed: 9310 + depth,
        raws,
        aquifer: false,
        dwarfCount: 7,
      });
      const citizenTile = world.units.columns.tileIndex[1] ?? 0;
      const surfaceZ = Math.floor(citizenTile / (world.grid.width * world.grid.height));
      const underZ = Math.max(1, surfaceZ - 10);

      // Underground Z-level must emit identical overlays for CLEAR, RAIN, and SNOW (0 weather quads)
      world.weather = "CLEAR";
      publishSnapshot(snapBuf, createReadonlyWorldView(world), {
        camX: 0,
        camY: 0,
        camZ: underZ,
        paused: false,
      });
      const underClear = buildFrameGeometry(readSnapshot(snapBuf), ui, tileset, raws).layerCounts
        .overlays;

      world.weather = "RAIN";
      publishSnapshot(snapBuf, createReadonlyWorldView(world), {
        camX: 0,
        camY: 0,
        camZ: underZ,
        paused: false,
      });
      const underRain = buildFrameGeometry(readSnapshot(snapBuf), ui, tileset, raws).layerCounts
        .overlays;

      world.weather = "SNOW";
      publishSnapshot(snapBuf, createReadonlyWorldView(world), {
        camX: 0,
        camY: 0,
        camZ: underZ,
        paused: false,
      });
      const underSnow = buildFrameGeometry(readSnapshot(snapBuf), ui, tileset, raws).layerCounts
        .overlays;

      expect(underRain).toBe(underClear);
      expect(underSnow).toBe(underClear);

      // Surface Z-level still emits weather quads for RAIN
      world.weather = "CLEAR";
      publishSnapshot(snapBuf, createReadonlyWorldView(world), {
        camX: 0,
        camY: 0,
        camZ: surfaceZ,
        paused: false,
      });
      const surfClear = buildFrameGeometry(readSnapshot(snapBuf), ui, tileset, raws).layerCounts
        .overlays;

      world.weather = "RAIN";
      publishSnapshot(snapBuf, createReadonlyWorldView(world), {
        camX: 0,
        camY: 0,
        camZ: surfaceZ,
        paused: false,
      });
      const surfRain = buildFrameGeometry(readSnapshot(snapBuf), ui, tileset, raws).layerCounts
        .overlays;
      expect(surfRain).toBeGreaterThan(surfClear);
    }

    // Malformed regex in SoundSense XML must not throw; valid rules in the same pack still trigger
    const xml = `<sounds>
      <sound logPattern="[unclosed(regex" channel="bad"><soundFile fileName="bad.wav" /></sound>
      <sound logPattern="Cavern breached" channel="alert"><soundFile fileName="ok.wav" volume="80" /></sound>
    </sounds>`;
    const pack = parseSoundSenseXml(xml);
    const headless = createHeadlessAudioBackend();
    const bridge = createSoundSenseBridge(pack, createSoundSenseAudioSink(headless, "/sounds"));
    const res = bridge.processLogLine("Cavern breached!", 5);
    expect(res.length).toBe(1);
    expect(headless.played[0]?.filePath).toContain("ok.wav");
  });

  test("Wave 3 regression: 96-Z carved indoor room at surfaceZ-3 and roofed surface tiles emit 0 weather quads while open-sky surface tiles still emit RAIN and SNOW", () => {
    const raws = createStarterRawRegistry();
    const tileset = createTilesetManager("data/assets").current;
    const ui = createClientUiState(0, "NORMAL");

    const world = generateEmbarkWorld({
      width: 32,
      height: 32,
      depth: 96,
      seed: 9396,
      raws,
      aquifer: false,
      dwarfCount: 7,
    });
    const citizenTile = world.units.columns.tileIndex[1] ?? 0;
    const surfaceZ = Math.floor(citizenTile / (world.grid.width * world.grid.height));
    const indoorZ = surfaceZ - 3;
    const hashBeforeSnapshot = hashWorld(world);

    const granite = requireMaterialId(raws, "GRANITE");

    // 1. Carve a 6x6 revealed indoor room at z = surfaceZ - 3 (roofed by solid terrain above)
    for (let y = 14; y < 20; y++) {
      for (let x = 10; x < 16; x++) {
        setTileGeometry(world.grid, x, y, indoorZ, TileShape.FLOOR, granite);
        setTileRevealed(world.grid, x, y, indoorZ, true);
      }
    }

    const snapBuf = createDoubleBufferedSnapshot(20, 14);
    const measureOverlays = (
      camX: number,
      camY: number,
      camZ: number,
      weather: "CLEAR" | "RAIN" | "SNOW",
    ) => {
      world.weather = weather;
      publishSnapshot(snapBuf, createReadonlyWorldView(world), {
        camX,
        camY,
        camZ,
        paused: false,
      });
      const frame = readSnapshot(snapBuf);
      return {
        frame,
        overlays: buildFrameGeometry(frame, ui, tileset, raws).layerCounts.overlays,
      };
    };

    const indoorClear = measureOverlays(6, 10, indoorZ, "CLEAR");
    const indoorRain = measureOverlays(6, 10, indoorZ, "RAIN");
    const indoorSnow = measureOverlays(6, 10, indoorZ, "SNOW");

    expect(indoorRain.overlays).toBe(indoorClear.overlays);
    expect(indoorSnow.overlays).toBe(indoorClear.overlays);
    // Carved indoor cell must NOT have TileFlag.OUTSIDE set in snapshot
    expect(decodeSnapshotCell(indoorRain.frame, 4, 4).tileFlags & TileFlag.OUTSIDE).toBe(0);

    // 2. Open-sky surface tiles emit non-zero RAIN and SNOW weather overlay quads
    const smallSnap = createDoubleBufferedSnapshot(6, 6);
    const measureSmall = (
      camX: number,
      camY: number,
      camZ: number,
      weather: "CLEAR" | "RAIN" | "SNOW",
    ) => {
      world.weather = weather;
      publishSnapshot(smallSnap, createReadonlyWorldView(world), {
        camX,
        camY,
        camZ,
        paused: false,
      });
      const frame = readSnapshot(smallSnap);
      return {
        frame,
        overlays: buildFrameGeometry(frame, ui, tileset, raws).layerCounts.overlays,
      };
    };

    const openClear = measureSmall(10, 14, surfaceZ, "CLEAR");
    const openRain = measureSmall(10, 14, surfaceZ, "RAIN");
    const openSnow = measureSmall(10, 14, surfaceZ, "SNOW");
    expect(openRain.overlays).toBeGreaterThan(openClear.overlays);
    expect(openSnow.overlays).toBeGreaterThan(openClear.overlays);
    expect(decodeSnapshotCell(openRain.frame, 2, 2).tileFlags & TileFlag.OUTSIDE).toBe(
      TileFlag.OUTSIDE,
    );

    // 3. Roofing over those surface tiles (at surfaceZ + 1) eliminates weather overlay quads for them
    for (let y = 14; y < 20; y++) {
      for (let x = 10; x < 16; x++) {
        setTileGeometry(world.grid, x, y, surfaceZ + 1, TileShape.FLOOR, granite);
      }
    }
    const roofedClear = measureSmall(10, 14, surfaceZ, "CLEAR");
    const roofedRain = measureSmall(10, 14, surfaceZ, "RAIN");
    const roofedSnow = measureSmall(10, 14, surfaceZ, "SNOW");
    expect(roofedRain.overlays).toBe(roofedClear.overlays);
    expect(roofedSnow.overlays).toBe(roofedClear.overlays);
    expect(decodeSnapshotCell(roofedRain.frame, 2, 2).tileFlags & TileFlag.OUTSIDE).toBe(0);

    // 4. Verify publishSnapshot itself never mutates WorldState on an untouched world
    const cleanWorld = generateEmbarkWorld({
      width: 32,
      height: 32,
      depth: 96,
      seed: 9396,
      raws,
      aquifer: false,
      dwarfCount: 7,
    });
    expect(hashWorld(cleanWorld)).toBe(hashBeforeSnapshot);
    publishSnapshot(snapBuf, createReadonlyWorldView(cleanWorld), {
      camX: 0,
      camY: 0,
      camZ: surfaceZ,
      paused: false,
    });
    expect(hashWorld(cleanWorld)).toBe(hashBeforeSnapshot);
  });
});
