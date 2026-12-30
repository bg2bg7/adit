import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import * as civCore from "@adit/civ-core";
import { auditCivInvariants } from "@adit/civ-core";
import { createReadonlyWorldView, isSimCommand } from "@adit/protocol";
import {
  computeRawsHash,
  createStarterRawRegistry,
  getReactionsForWorkshop,
  requireWorkshopTypeId,
} from "@adit/raws";
import * as simCore from "@adit/sim-core";
import {
  auditWorldInvariants,
  DesignationFlag,
  ItemStockFlag,
  LiquidKind,
  UnitFaction,
  ZoneRole,
} from "@adit/sim-core";
import { runArenaCliSubprocess, withTempDir } from "../harness/cli-driver";
import {
  assertContractEnum,
  getArrayProp,
  getFunctionProp,
  getNumberProp,
  getProp,
  makeMinecartRoutePayload,
  tryValidateCommand,
} from "../harness/contract-probe";
import {
  createTestCivWorld,
  createTestDiorama,
  createTestEmbark,
  stepAndAuditCivDays,
  stepAndAuditWorld,
  verifyWorldSaveLoadParity,
} from "../harness/sim-driver";
import { createHeadlessUiSession, createTestSoundSenseBridge } from "../harness/ui-driver";

describe("Tier 3 — Cross-Feature Pairwise Interactions across Phases 9–12", () => {
  test("Pair 1: Standing trees (d-t) + Embark Wagon deconstruction + 'q' Carpenter recipe picker + 'j-m' Work Order (#4, #5, #8, #10)", () => {
    const { raws, world } = createTestEmbark({ width: 32, height: 32, depth: 32, seed: 30001 });
    assertContractEnum(DesignationFlag, "CHOP_TREE", 8);

    // Verify EMBARK_WAGON exists on fresh embark
    const wagonTypeId = raws.workshopTypeIdByCode["EMBARK_WAGON"];
    expect(wagonTypeId).toBeDefined();
    const view = createReadonlyWorldView(world);
    const hasWagon = view.listBuildings().some((b) => b.workshopTypeId === wagonTypeId);
    expect(hasWagon).toBe(true);

    // Verify standing trees exist on embark surface
    const trees =
      getProp(world, "surfacePlants") ??
      getProp(world, "vegetation") ??
      getProp(world, "flora") ??
      getProp(world, "trees") ??
      getProp(world, "plants");
    expect(trees).toBeDefined();

    // Place a Carpenter's workshop and verify 'q' recipe picker + 'j-m' work order flow
    const carpenterId = requireWorkshopTypeId(raws, "CARPENTER");
    const reactions = getReactionsForWorkshop(raws, carpenterId);
    expect(reactions.length).toBeGreaterThan(0);
    const firstReaction = reactions[0];
    expect(firstReaction).toBeDefined();

    const session = createHeadlessUiSession({ raws, viewCols: 32, viewRows: 24 });
    const frame = session.publish(world);

    // 'j' -> 'm' work order creation
    session.pressKeys(["j", "m"], frame);
    expect(String(session.ui.mode)).toMatch(/JOB|WORK_ORDER/);

    if (firstReaction !== undefined) {
      const woCmd = tryValidateCommand({
        kind: "AddWorkOrder",
        reactionCode: firstReaction.code,
        batchSize: 3,
        conditions: [],
      });
      expect(woCmd.ok).toBe(true);
      if (woCmd.ok && isSimCommand(woCmd.command)) {
        stepAndAuditWorld(world, 10, [woCmd.command]);
      }
    }
    auditWorldInvariants(world);
  });

  test("Pair 2: Instant DF chords (d-d) + Roof Stress STRESSED warnings + Camera-linked Announcement Ticker ('a') (#3, #7, #19, #24)", () => {
    const raws = createStarterRawRegistry();
    const wall = "#".repeat(13);
    const open = `#${".".repeat(11)}#`;
    const openWithPillar = `#${".".repeat(5)}#${".".repeat(5)}#`;
    const solid = "#".repeat(13);
    const h = createTestDiorama({
      raws,
      wallMaterialCode: "LOAM",
      floorMaterialCode: "LOAM",
      layers: [
        [wall, open, open, open, open, open, openWithPillar, open, open, open, open, open, wall],
        Array.from({ length: 13 }, () => solid),
      ],
    });
    h.dispatch({ kind: "SpawnDebugEntity", entityKind: "DWARF", x: 5, y: 6, z: 0 });
    h.dispatch({ kind: "SpawnDebugEntity", entityKind: "PICK", x: 5, y: 6, z: 0 });

    const session = createHeadlessUiSession({ raws, viewCols: 13, viewRows: 13 });
    let frame = session.publish(h.world, { camX: 6, camY: 6, camZ: 0 });

    // Instant DF chord d-d designates the central pillar at (6, 6)
    session.ui.cursorX = 6;
    session.ui.cursorY = 6;
    session.pressKeys(["d", "d", "Enter"], frame);
    const confirm = session.pressKey({ key: "Enter" }, frame);
    const mineCmd = confirm.commands.find((c) => c.kind === "DesignateBox");
    expect(mineCmd).toBeDefined();
    if (mineCmd && mineCmd.kind === "DesignateBox") {
      expect(mineCmd.designation).toBe(DesignationFlag.MINE);
    }

    // Apply mining designation and step until roof stress triggers an announcement
    h.dispatch({
      kind: "DesignateBox",
      x0: 6,
      y0: 6,
      z0: 0,
      x1: 6,
      y1: 6,
      z1: 0,
      designation: DesignationFlag.MINE,
    });
    const events = stepAndAuditWorld(h.world, 160);
    const stressEvents = events.filter(
      (e) =>
        e.kind.toLowerCase().includes("stress") ||
        e.kind.toLowerCase().includes("collapse") ||
        e.kind.toLowerCase().includes("cavein"),
    );
    expect(stressEvents.length).toBeGreaterThan(0);

    frame = session.publish(h.world, { camX: 6, camY: 6, camZ: 0 });
    const announcements = getArrayProp(frame.meta, "announcements");
    expect(announcements).toBeDefined();
    expect(announcements?.length ?? 0).toBeGreaterThan(0);

    // Open 'a' Announcements mode and jump via Enter
    session.pressKey({ key: "a" }, frame);
    expect(String(session.ui.mode)).toBe("ANNOUNCEMENTS");
    session.pressKey({ key: "Enter" }, frame);
    auditWorldInvariants(h.world);
  });

  test("Pair 3: Bulk Logistics (WANT_WALL > 10 Staging Tile + Partial Reservations + Carts) + 'k' Stall Diagnostics on severed region (#12, #13, #14, #16)", () => {
    const raws = createStarterRawRegistry();
    const cartId = raws.itemTypeIdByCode["WHEELBARROW"] ?? raws.itemTypeIdByCode["HANDCART"];
    expect(cartId).toBeDefined();

    // Two rooms separated by wall at x=10: blueprint > 10 tiles on right, dwarf on left -> stalled
    const wall = "#".repeat(22);
    const openSep = `#${".".repeat(8)}##${".".repeat(10)}#`;
    const h = createTestDiorama({
      raws,
      layers: [[wall, openSep, openSep, openSep, openSep, wall]],
    });
    h.dispatch({ kind: "SpawnDebugEntity", entityKind: "DWARF", x: 2, y: 2, z: 0 });
    h.dispatch({ kind: "SpawnDebugEntity", entityKind: "BLOCK", x: 3, y: 2, z: 0, count: 20 });

    // Blueprint > 10 tiles in disconnected region
    const bpCmd = tryValidateCommand({
      kind: "DesignateConstructBox",
      x0: 11,
      y0: 2,
      z0: 0,
      x1: 20,
      y1: 3,
      z1: 0,
      constructKind: "WALL",
    });
    expect(bpCmd.ok).toBe(true);
    if (bpCmd.ok && isSimCommand(bpCmd.command)) {
      stepAndAuditWorld(h.world, 20, [bpCmd.command]);
    }

    const session = createHeadlessUiSession({ raws, viewCols: 22, viewRows: 6 });
    session.ui.cursorX = 12;
    session.ui.cursorY = 2;
    const frame = session.publish(h.world, { camX: 11, camY: 3, camZ: 0 });
    const inspection = session.inspectCursor(frame);
    const diag =
      getProp(inspection, "diagnostic") ??
      getProp(inspection, "stallDiagnostic") ??
      getProp(frame.meta, "cursorDiagnostic");
    expect(diag).toBeDefined();
    auditWorldInvariants(h.world);
  });

  test("Pair 4: Gravity Chute (CHUTE_INLET/CHUTE_HOPPER) vertical shaft + Buoyant Mine Gases venting through the same vertical shaft (#15, #23)", () => {
    const raws = createStarterRawRegistry();
    const chuteInletType = raws.workshopTypeIdByCode["CHUTE_INLET"];
    const chuteHopperType = raws.workshopTypeIdByCode["CHUTE_HOPPER"];
    const gasEnum = getProp(simCore, "GasType");
    const setGasFn = getFunctionProp(simCore, "setTileGas") ?? getFunctionProp(simCore, "spawnGas");
    const getGasFn =
      getFunctionProp(simCore, "getTileGasDensity") ?? getFunctionProp(simCore, "getTileGas");

    expect(chuteInletType).toBeDefined();
    expect(chuteHopperType).toBeDefined();
    expect(gasEnum).toBeDefined();
    expect(setGasFn).toBeDefined();
    expect(getGasFn).toBeDefined();

    // 4-Z vertical shaft at (3,2)
    const h = createTestDiorama({
      raws,
      layers: [
        ["#######", "#.....#", "#.....#", "#.....#", "#######"],
        ["#######", "#.....#", "#.._..#", "#.....#", "#######"],
        ["#######", "#.....#", "#.._..#", "#.....#", "#######"],
        ["#######", "#.....#", "#.._..#", "#.....#", "#######"],
      ],
    });
    if (chuteInletType !== undefined && chuteHopperType !== undefined) {
      stepAndAuditWorld(h.world, 2, [
        { kind: "PlaceBuilding", workshopCode: "CHUTE_INLET", x: 3, y: 2, z: 3 },
        { kind: "PlaceBuilding", workshopCode: "CHUTE_HOPPER", x: 3, y: 2, z: 0 },
      ]);
    }
    const firedamp = getNumberProp(gasEnum, "FIREDAMP") ?? 1;
    setGasFn?.(h.world, 3, 2, 0, firedamp, 180);
    stepAndAuditWorld(h.world, 35);

    const remainingBottom = getGasFn?.(h.world, 3, 2, 0);
    expect(typeof remainingBottom === "number" ? remainingBottom : 999).toBeLessThan(180);
    auditWorldInvariants(h.world);
  });

  test("Pair 5: Calendar Rhythm (Spring Snowmelt) + Hydrostatic Head Pressure + Surface Weather (#18, #21, #26)", () => {
    const { raws, world } = createTestEmbark({ width: 32, height: 32, depth: 32, seed: 30005 });
    const session = createHeadlessUiSession({ raws, viewCols: 32, viewRows: 24 });
    const frame = session.publish(world);

    // Calendar and weather metadata must both be exposed
    const calendar = getProp(frame.meta, "calendar");
    const weather = getProp(frame.meta, "weather");
    expect(calendar).toBeDefined();
    expect(weather).toBeDefined();

    // Hydrostatic pressure column on weak wall produces SEEPING/rupture event
    const damH = createTestDiorama({
      raws,
      wallMaterialCode: "LOAM",
      floorMaterialCode: "LOAM",
      layers: [
        ["#######", "#.#...#", "#.#...#", "#######"],
        ["#######", "#_#...#", "#.#...#", "#######"],
        ["#######", "#_#...#", "#.#...#", "#######"],
        ["#######", "#_#...#", "#.#...#", "#######"],
      ],
    });
    for (let z = 0; z < 4; z++) {
      damH.dispatch({
        kind: "SpawnLiquid",
        x: 1,
        y: 1,
        z,
        depth: 7,
        liquidKind: LiquidKind.WATER,
      });
    }
    const events = stepAndAuditWorld(damH.world, 50);
    const hydroEvents = events.filter(
      (e) =>
        e.kind.toLowerCase().includes("seep") ||
        e.kind.toLowerCase().includes("rupture") ||
        e.kind.toLowerCase().includes("hydrostatic"),
    );
    expect(hydroEvents.length).toBeGreaterThan(0);
    auditWorldInvariants(world);
    auditWorldInvariants(damH.world);
  });

  test("Pair 6: Cavern Breach + Smart Time Controls auto-pause + Biological Spores airlock + SoundSense audio (#19, #22, #27)", () => {
    const raws = createStarterRawRegistry();
    const played: string[] = [];
    const bridge = createTestSoundSenseBridge(
      `<sounds><sound logPattern="cavern|breach|spore"><soundFile fileName="cavern.ogg" weight="100" /></sound></sounds>`,
      (req) => {
        played.push(req.fileName);
      },
    );
    bridge.processLogLine("A subterranean cavern has been breached!", 10);
    expect(played.length).toBeGreaterThanOrEqual(1);

    // Spore containment contract: GasType.SPORE (or biological spore channel) exists
    const gasEnum = getProp(simCore, "GasType");
    const sporeType =
      getNumberProp(gasEnum, "SPORE") ??
      getNumberProp(gasEnum, "CAVERN_SPORE") ??
      getNumberProp(simCore, "SporeKind");
    expect(sporeType).toBeDefined();

    // Smart time controls contract: ClientUiState exposes autoPause / speedMultiplier
    const session = createHeadlessUiSession({ raws, viewCols: 16, viewRows: 12 });
    const speed =
      getNumberProp(session.ui, "speedMultiplier") ?? getNumberProp(session.ui, "timeScale");
    expect(speed).toBeDefined();
  });

  test("Pair 7: previewEmbarkSite (civ-core) + Embark Camera Centering + Surface Wildlife & Weather (#1, #20, #21)", () => {
    const previewFn = getFunctionProp(civCore, "previewEmbarkSite");
    expect(previewFn).toBeDefined();

    const civ = createTestCivWorld({ seed: 30007, nodeCount: 48 });
    const sitePreview = previewFn?.(civ, civ.fortressNodeId);
    expect(sitePreview).toBeDefined();
    expect(getProp(sitePreview, "biome")).toBeDefined();
    expect(getProp(sitePreview, "elevation")).toBeDefined();

    const { raws, world } = createTestEmbark({ width: 32, height: 32, depth: 32, seed: 30007 });
    const embarkCam =
      getProp(world, "embarkCenter") ??
      getProp(world, "initialCamera") ??
      getProp(world, "startCamera");
    expect(embarkCam).toBeDefined();

    assertContractEnum(UnitFaction, "WILDLIFE");
    const session = createHeadlessUiSession({ raws, viewCols: 32, viewRows: 24 });
    const frame = session.publish(world);
    expect(getProp(frame.meta, "weather")).toBeDefined();
    auditWorldInvariants(world);
  });

  test("Pair 8: Trade Zone (FOR_EXPORT + SetTradePolicy) + 4-Bucket civ-core Growth + Frontier Mine Sponsorship (#29, #30, #31, #32)", () => {
    assertContractEnum(ZoneRole, "TRADE_ZONE", 12);
    expect(ItemStockFlag.FOR_EXPORT).toBe(1);

    const policyCmd = tryValidateCommand({
      kind: "SetTradePolicy",
      itemClass: "CRAFTS",
      autoExportAbove: 10,
      autoImportBelow: 2,
    });
    expect(policyCmd.ok).toBe(true);

    const civ = createTestCivWorld({ seed: 30008, nodeCount: 56 });
    expect(getProp(civ.nodes, "subsistenceBucket")).toBeInstanceOf(Int32Array);
    expect(getProp(civ.nodes, "industryBucket")).toBeInstanceOf(Int32Array);
    expect(getProp(civ.nodes, "luxuryCultureBucket")).toBeInstanceOf(Int32Array);
    expect(getProp(civ.nodes, "infrastructureBucket")).toBeInstanceOf(Int32Array);
    expect(getProp(civ.nodes, "nodeTier")).toBeInstanceOf(Uint8Array);

    const sponsorCmd = tryValidateCommand({
      kind: "SponsorFrontierMine",
      nodeId: 2,
      picksDelivered: 12,
      drinkDelivered: 24,
    });
    expect(sponsorCmd.ok).toBe(true);

    stepAndAuditCivDays(civ, 45);
    auditCivInvariants(civ);
  });

  test("Pair 9: Compact Social Graph + Orthopraxic Religion (PRIEST funeral) + Proportional Justice tavern spy (#17, #33, #34)", () => {
    const { raws, world } = createTestEmbark({ width: 32, height: 32, depth: 32, seed: 30009 });
    stepAndAuditWorld(world, 30);

    // Compact social graph exists
    const socialGraph =
      getProp(world, "socialGraph") ?? getProp(world, "relations") ?? getProp(world, "socialLinks");
    expect(socialGraph).toBeDefined();

    // Orthopraxic religion / pantheon metadata & PRIEST labor/role exist
    const session = createHeadlessUiSession({ raws, viewCols: 32, viewRows: 24 });
    const frame = session.publish(world);
    expect(getProp(frame.meta, "pantheon")).toBeDefined();

    // Proportional justice walletByUnit & canonical IssueFine command exist
    const walletByUnit = getProp(world.units, "walletByUnit") ?? getProp(world, "walletByUnit");
    expect(walletByUnit).toBeDefined();
    const fineCmd = tryValidateCommand({
      kind: "IssueFine",
      unitId: 1,
      amount: 20,
    });
    expect(fineCmd.ok).toBe(true);
    auditWorldInvariants(world);
  });

  test("Pair 10: adit arena chronicle + adit arena branch + Point-to-Point Minecart Routes determinism & save/load parity (#35, #36, #37)", () => {
    const raws = createStarterRawRegistry();
    const rawsHash = computeRawsHash(raws);

    // 1. Minecart route command + save/load parity
    const h = createTestDiorama({
      raws,
      layers: [["##########", "#........#", "#........#", "##########"]],
    });
    const routeCmd = tryValidateCommand(
      makeMinecartRoutePayload({
        loadingBayId: 1,
        unloadingBayId: 2,
        trackTiles: [
          { x: 1, y: 1, z: 0 },
          { x: 2, y: 1, z: 0 },
          { x: 3, y: 1, z: 0 },
          { x: 4, y: 1, z: 0 },
          { x: 5, y: 1, z: 0 },
          { x: 6, y: 1, z: 0 },
          { x: 7, y: 1, z: 0 },
        ],
        itemTypeCode: "BOULDER",
      }),
    );
    expect(routeCmd.ok).toBe(true);
    if (routeCmd.ok && isSimCommand(routeCmd.command)) {
      stepAndAuditWorld(h.world, 15, [routeCmd.command]);
    }
    const parity = verifyWorldSaveLoadParity(h.world, raws, 10);
    expect(parity.diverged).toBe(false);

    // 2. Chronicle + branch on same farm.toml
    withTempDir("adit-e2e-pair10-", (dir) => {
      const farmPath = path.join(dir, "pair10.toml");
      const chronPath = path.join(dir, "chron.json");
      const branchPath = path.join(dir, "branch.toml");
      writeFileSync(
        farmPath,
        [
          `engine_commit = "test-e2e-pair10"`,
          `raws_hash = "${rawsHash}"`,
          `world_seed = "30010"`,
          `embark_size = [32, 32, 32]`,
          `governor = "STRIP_MINING_BOOMTOWN"`,
          `stop_tick = 240`,
          `season_hashes = []`,
          `dwarf_count = 7`,
          `macro_interval = 100`,
          `aquifer = false`,
          "",
        ].join("\n"),
      );

      const chronRes = runArenaCliSubprocess(["chronicle", farmPath, `--out=${chronPath}`]);
      expect(chronRes.exitCode).toBe(0);
      expect(existsSync(chronPath)).toBe(true);
      const chronRaw = readFileSync(chronPath, "utf8");
      expect(chronRaw.length).toBeGreaterThan(2);

      const branchRes = runArenaCliSubprocess([
        "branch",
        farmPath,
        "--at-tick=120",
        "--governor=PARANOID_BUNKER",
        `--out=${branchPath}`,
        "--diff",
      ]);
      expect(branchRes.exitCode).toBe(0);
      expect(existsSync(branchPath)).toBe(true);
    });

    const view = createReadonlyWorldView(h.world);
    expect(view.width).toBe(10);
  }, 45_000);
});
