import { describe, expect, test } from "bun:test";
import { createReadonlyWorldView, validateCommand } from "@adit/protocol";
import { createStarterRawRegistry, requireMaterialId } from "@adit/raws";
import {
  applyTileGeometryAndUpdateRegions,
  auditWorldInvariants,
  createPrng,
  createWorld,
  DesignationFlag,
  deserializeWorld,
  hashWorld,
  nextInt,
  type SimCommand,
  serializeWorld,
  stepWorld,
  TileShape,
} from "@adit/sim-core";

function buildDeterministicTestWorld() {
  const raws = createStarterRawRegistry();
  const limestone = requireMaterialId(raws, "LIMESTONE");
  // 24x24x6 crosses chunk boundary in X and Y.
  const world = createWorld({
    width: 24,
    height: 24,
    depth: 6,
    seed: 0xfeedface,
    raws,
    fillShape: TileShape.SOLID_WALL,
    fillMaterialCode: "GRANITE",
  });

  // Carve a starting cavern on z=3.
  const changes: {
    x: number;
    y: number;
    z: number;
    shape: TileShape;
    materialId: typeof limestone;
  }[] = [];
  for (let y = 4; y <= 19; y++) {
    for (let x = 4; x <= 19; x++) {
      changes.push({ x, y, z: 3, shape: TileShape.FLOOR, materialId: limestone });
    }
  }
  applyTileGeometryAndUpdateRegions(world, changes);
  auditWorldInvariants(world);
  return { world, raws };
}

function generateCommandSchedule(ticks: number): SimCommand[][] {
  const prng = createPrng(0x20261228);
  const schedule: SimCommand[][] = [];
  const designations = [
    DesignationFlag.MINE,
    DesignationFlag.CHANNEL,
    DesignationFlag.STAIR_UP,
    DesignationFlag.STAIR_DOWN,
    DesignationFlag.STAIR_UP_DOWN,
    DesignationFlag.RAMP,
  ] as const;

  for (let t = 0; t < ticks; t++) {
    const cmds: SimCommand[] = [];
    if (t === 0) {
      for (let i = 0; i < 4; i++) {
        cmds.push({ kind: "SpawnDebugEntity", entityKind: "DWARF", x: 6 + i, y: 6, z: 3 });
        cmds.push({ kind: "SpawnDebugEntity", entityKind: "PICK", x: 6 + i, y: 7, z: 3 });
      }
    } else if (t % 25 === 0) {
      const biasCavern = nextInt(prng, 2) === 0;
      const x0 = biasCavern ? 3 + nextInt(prng, 18) : 2 + nextInt(prng, 20);
      const y0 = biasCavern ? 3 + nextInt(prng, 18) : 2 + nextInt(prng, 20);
      const z0 = biasCavern ? 3 : 1 + nextInt(prng, 4);
      const w = nextInt(prng, 2);
      const h = nextInt(prng, 2);
      const mode = nextInt(prng, 5);
      if (mode === 0) {
        cmds.push({
          kind: "CancelDesignation",
          x0,
          y0,
          z0,
          x1: Math.min(23, x0 + w),
          y1: Math.min(23, y0 + h),
          z1: z0,
        });
      } else {
        const desig = designations[nextInt(prng, designations.length)] ?? DesignationFlag.MINE;
        cmds.push({
          kind: "DesignateBox",
          x0,
          y0,
          z0,
          x1: Math.min(23, x0 + w),
          y1: Math.min(23, y0 + h),
          z1: z0,
          designation: desig,
        });
      }
    } else if (t % 120 === 0) {
      cmds.push({
        kind: "SpawnDebugEntity",
        entityKind: "BOULDER",
        x: 5 + nextInt(prng, 14),
        y: 5 + nextInt(prng, 14),
        z: 3,
        materialCode: "LIMESTONE",
        count: 1 + nextInt(prng, 3),
      });
    }
    schedule.push(cmds);
  }
  return schedule;
}

describe("1,000-tick deterministic replay, binary save/reload parity, and protocol seam", () => {
  test("two fresh runs and a tick-500 binary save/reload produce identical hashWorld at tick 1000", () => {
    const schedule = generateCommandSchedule(1000);

    // Run 1 (capture tick-500 snapshot bytes and hashes).
    const r1 = buildDeterministicTestWorld();
    let hash1At500 = "";
    let saveBytesAt500: Uint8Array | undefined;
    let minedFirstHalf = 0;
    let minedSecondHalf = 0;

    for (let t = 0; t < 1000; t++) {
      const cmds = schedule[t] ?? [];
      for (const c of cmds) {
        validateCommand(c); // Also exercises protocol validator on every command.
      }
      const events = stepWorld(r1.world, cmds);
      auditWorldInvariants(r1.world);
      for (const ev of events) {
        if (ev.kind === "TileMined") {
          if (t < 500) minedFirstHalf++;
          else minedSecondHalf++;
        }
      }
      if (t === 499) {
        hash1At500 = hashWorld(r1.world);
        saveBytesAt500 = serializeWorld(r1.world);
      }
    }
    expect(minedFirstHalf).toBeGreaterThan(5);
    expect(minedSecondHalf).toBeGreaterThan(5);
    const hash1At1000 = hashWorld(r1.world);

    // Run 2 (fresh independent execution).
    const r2 = buildDeterministicTestWorld();
    for (let t = 0; t < 1000; t++) {
      stepWorld(r2.world, schedule[t] ?? []);
    }
    const hash2At1000 = hashWorld(r2.world);
    expect(hash2At1000).toBe(hash1At1000);

    // Reload from tick-500 binary save and continue ticks 500..999.
    expect(saveBytesAt500).toBeDefined();
    if (saveBytesAt500 === undefined) return;

    const reloaded = deserializeWorld(saveBytesAt500, r1.raws);
    auditWorldInvariants(reloaded);
    expect(hashWorld(reloaded)).toBe(hash1At500);

    // Verify protocol ReadonlyWorldView reads reloaded state cleanly.
    const view = createReadonlyWorldView(reloaded);
    expect(view.tick).toBe(500);
    expect(view.width).toBe(24);

    for (let t = 500; t < 1000; t++) {
      stepWorld(reloaded, schedule[t] ?? []);
      auditWorldInvariants(reloaded);
    }
    expect(hashWorld(reloaded)).toBe(hash1At1000);

    // Verify corrupted save fails fast.
    const corrupted = new Uint8Array(saveBytesAt500);
    corrupted[corrupted.length - 1] = (corrupted[corrupted.length - 1] ?? 0) ^ 0xff;
    expect(() => deserializeWorld(corrupted, r1.raws)).toThrow();
  });
});
