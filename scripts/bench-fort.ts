import { asBuildingId, createStarterRawRegistry, requireMaterialId } from "@adit/raws";
import {
  applyTileGeometryAndUpdateRegions,
  auditWorldInvariants,
  DesignationFlag,
  generateEmbarkWorld,
  LiquidKind,
  type SimCommand,
  stepWorld,
  TileShape,
  ZoneRole,
} from "@adit/sim-core";

const TICKS = 500;
const BUDGET_MS_PER_TICK = 4.5;

const raws = createStarterRawRegistry();
const world = generateEmbarkWorld({
  width: 64,
  height: 64,
  depth: 64,
  seed: 0x0045d00f,
  raws,
  aquifer: false,
  dwarfCount: 45,
});

const surfaceZ = Math.max(8, Math.min(60, Math.floor(64 * 0.72)));
const cx = 32;
const cy = Math.floor(64 * 0.62);

// Carve one flowing underground river channel crossing all 4 X-chunks at riverZ = 8.
const riverZ = 8;
const limestoneMat = requireMaterialId(raws, "LIMESTONE");
const riverTiles: {
  x: number;
  y: number;
  z: number;
  shape: TileShape;
  materialId: typeof limestoneMat;
  naturalFlag: boolean;
}[] = [];
for (let y = 20; y <= 21; y++) {
  for (let x = 0; x < 64; x++) {
    riverTiles.push({
      x,
      y,
      z: riverZ,
      shape: TileShape.FLOOR,
      materialId: limestoneMat,
      naturalFlag: true,
    });
  }
}
applyTileGeometryAndUpdateRegions(world, riverTiles);

// Seed ~150 active mining/hauling/crafting jobs on the 64x64x64 embark + active underground river.
const setupCmds: SimCommand[] = [];
for (let y = 20; y <= 21; y++) {
  for (let x = 0; x < 63; x++) {
    setupCmds.push({
      kind: "SpawnLiquid",
      x,
      y,
      z: riverZ,
      depth: 5,
      liquidKind: LiquidKind.WATER,
    });
  }
  setupCmds.push({
    kind: "ConfigureFluidEndpoint",
    x: 0,
    y,
    z: riverZ,
    mode: "SOURCE",
    liquidKind: LiquidKind.WATER,
  });
  setupCmds.push({
    kind: "ConfigureFluidEndpoint",
    x: 63,
    y,
    z: riverZ,
    mode: "DRAIN",
  });
}
// Extra picks & materials for 45 dwarves.
for (let i = 0; i < 20; i++) {
  setupCmds.push({
    kind: "SpawnDebugEntity",
    entityKind: "PICK",
    x: cx - 5 + (i % 10),
    y: cy - 3 + Math.floor(i / 10),
    z: surfaceZ,
  });
}
for (let i = 0; i < 60; i++) {
  setupCmds.push({
    kind: "SpawnDebugEntity",
    entityKind: i % 2 === 0 ? "BOULDER" : "LOG",
    x: cx - 10 + (i % 20),
    y: cy + 4 + Math.floor(i / 20),
    z: surfaceZ,
    count: 5,
  });
}
setupCmds.push({
  kind: "SpawnDebugEntity",
  entityKind: "PLANT",
  x: cx,
  y: cy + 2,
  z: surfaceZ,
  count: 80,
});
setupCmds.push({
  kind: "SpawnDebugEntity",
  entityKind: "SEED",
  x: cx + 1,
  y: cy + 2,
  z: surfaceZ,
  count: 40,
});

// Stockpiles & zones.
setupCmds.push({
  kind: "CreateStockpile",
  x0: cx - 12,
  y0: cy - 10,
  z0: surfaceZ,
  x1: cx - 5,
  y1: cy - 5,
  z1: surfaceZ,
  presetCode: "ALL",
});
setupCmds.push({
  kind: "CreateZone",
  role: ZoneRole.MEETING,
  x0: cx - 4,
  y0: cy - 4,
  z0: surfaceZ,
  x1: cx + 4,
  y1: cy + 4,
  z1: surfaceZ,
});
setupCmds.push({
  kind: "CreateZone",
  role: ZoneRole.BEDROOM,
  x0: cx + 6,
  y0: cy - 8,
  z0: surfaceZ,
  x1: cx + 12,
  y1: cy - 4,
  z1: surfaceZ,
});

// 60 surface smoothing designations + underground mining box (~40 tiles).
setupCmds.push({
  kind: "DesignateBox",
  x0: cx - 10,
  y0: cy - 2,
  z0: surfaceZ,
  x1: cx + 9,
  y1: cy,
  z1: surfaceZ,
  designation: DesignationFlag.SMOOTH,
});
setupCmds.push({
  kind: "DesignateBox",
  x0: cx - 4,
  y0: cy - 4,
  z0: surfaceZ - 1,
  x1: cx + 3,
  y1: cy + 2,
  z1: surfaceZ - 1,
  designation: DesignationFlag.MINE,
});

// Workshops + Farm Plot + work orders.
setupCmds.push({
  kind: "PlaceBuilding",
  workshopCode: "CARPENTER",
  x: cx + 6,
  y: cy + 2,
  z: surfaceZ,
});
setupCmds.push({
  kind: "PlaceBuilding",
  workshopCode: "MASON",
  x: cx + 10,
  y: cy + 2,
  z: surfaceZ,
});
setupCmds.push({ kind: "PlaceBuilding", workshopCode: "STILL", x: cx + 6, y: cy + 6, z: surfaceZ });
setupCmds.push({
  kind: "PlaceBuilding",
  workshopCode: "KITCHEN",
  x: cx + 10,
  y: cy + 6,
  z: surfaceZ,
});
setupCmds.push({
  kind: "PlaceBuilding",
  workshopCode: "FARM_PLOT",
  x: cx + 14,
  y: cy + 2,
  z: surfaceZ,
  width: 3,
  height: 3,
});

stepWorld(world, setupCmds);

// Queue crafting reactions & work orders.
const queueCmds: SimCommand[] = [
  {
    kind: "QueueWorkshopReaction",
    buildingId: asBuildingId(1),
    reactionCode: "MAKE_BED",
    repeat: true,
  },
  {
    kind: "QueueWorkshopReaction",
    buildingId: asBuildingId(2),
    reactionCode: "MAKE_BLOCKS",
    repeat: true,
  },
  {
    kind: "QueueWorkshopReaction",
    buildingId: asBuildingId(3),
    reactionCode: "BREW_DRINK",
    repeat: true,
  },
  {
    kind: "QueueWorkshopReaction",
    buildingId: asBuildingId(4),
    reactionCode: "COOK_MEAL",
    repeat: true,
  },
  {
    kind: "QueueWorkshopReaction",
    buildingId: asBuildingId(5),
    reactionCode: "PLANT_CROPS",
    repeat: true,
  },
  {
    kind: "AddWorkOrder",
    reactionCode: "MAKE_BLOCKS",
    batchSize: 5,
    conditions: [{ itemCode: "BOULDER", op: "GT", threshold: 10 }],
  },
];
stepWorld(world, queueCmds);

const samples: number[] = [];
const tStartAll = performance.now();
for (let i = 0; i < TICKS; i++) {
  const t0 = performance.now();
  stepWorld(world, []);
  samples.push(performance.now() - t0);
}
const totalMs = performance.now() - tStartAll;
const avgMs = totalMs / TICKS;
const sorted = [...samples].sort((a, b) => a - b);
const p95Ms = sorted[Math.floor(sorted.length * 0.95)] ?? 0;

auditWorldInvariants(world);

console.log(
  JSON.stringify(
    {
      map: "64x64x64",
      dwarves: 45,
      ticks: TICKS,
      totalMs: Number(totalMs.toFixed(2)),
      avgMsPerTick: Number(avgMs.toFixed(3)),
      p95MsPerTick: Number(p95Ms.toFixed(3)),
      budgetMsPerTick: BUDGET_MS_PER_TICK,
      pass: avgMs < BUDGET_MS_PER_TICK,
    },
    null,
    2,
  ),
);

if (avgMs >= BUDGET_MS_PER_TICK) {
  process.exit(1);
}
