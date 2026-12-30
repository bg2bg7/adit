import {
  auditCivInvariants,
  type CivCommand,
  type CivEvent,
  type CivWorldState,
  deserializeCivWorld,
  generateCivWorld,
  hashCivWorld,
  serializeCivWorld,
  stepCivDay,
} from "@adit/civ-core";
import { createStarterRawRegistry, type RawRegistry } from "@adit/raws";
import {
  auditWorldInvariants,
  type DioramaHarness,
  type DioramaSpec,
  deserializeWorld,
  type EmbarkOptions,
  generateEmbarkWorld,
  hashWorld,
  loadDiorama,
  type SimCommand,
  type SimEvent,
  serializeWorld,
  stepWorld,
  type WorldState,
} from "@adit/sim-core";

export function createTestRaws(): RawRegistry {
  return createStarterRawRegistry();
}

export function createTestEmbark(
  options: {
    readonly width?: number;
    readonly height?: number;
    readonly depth?: number;
    readonly seed?: number | bigint;
    readonly raws?: RawRegistry;
    readonly aquifer?: boolean;
    readonly dwarfCount?: number;
  } = {},
): { readonly raws: RawRegistry; readonly world: WorldState } {
  const raws = options.raws ?? createStarterRawRegistry();
  const embarkOpts: EmbarkOptions = {
    width: options.width ?? 32,
    height: options.height ?? 32,
    depth: options.depth ?? 32,
    seed: options.seed ?? 101,
    raws,
    ...(options.aquifer !== undefined ? { aquifer: options.aquifer } : {}),
    ...(options.dwarfCount !== undefined ? { dwarfCount: options.dwarfCount } : {}),
  };
  const world = generateEmbarkWorld(embarkOpts);
  auditWorldInvariants(world);
  return { raws, world };
}

const pendingCommandsByWorld = new WeakMap<WorldState, SimCommand[]>();

export function createTestDiorama(spec: DioramaSpec): DioramaHarness {
  const queue: SimCommand[] = [...(spec.commands ?? [])];
  const harness = loadDiorama({ ...spec, commands: [] });
  pendingCommandsByWorld.set(harness.world, queue);
  auditWorldInvariants(harness.world);
  return {
    world: harness.world,
    dispatch(cmd: SimCommand): void {
      queue.push(cmd);
    },
    runTicks(ticks: number): SimEvent[] {
      const allEvents: SimEvent[] = [];
      for (let i = 0; i < ticks; i++) {
        const cmds = i === 0 ? queue.splice(0, queue.length) : [];
        const events = stepWorld(harness.world, cmds);
        auditWorldInvariants(harness.world);
        for (const ev of events) {
          allEvents.push(ev);
        }
      }
      return allEvents;
    },
    asciiSlice(z: number): string[] {
      return harness.asciiSlice(z);
    },
    hash(): string {
      return harness.hash();
    },
  };
}

export function stepAndAuditWorld(
  world: WorldState,
  ticks: number,
  initialCommands: readonly SimCommand[] = [],
  auditEvery = 1,
): SimEvent[] {
  const allEvents: SimEvent[] = [];
  const queued = pendingCommandsByWorld.get(world);
  for (let i = 0; i < ticks; i++) {
    let cmds: readonly SimCommand[] = [];
    if (i === 0) {
      const drained =
        queued !== undefined && queued.length > 0 ? queued.splice(0, queued.length) : [];
      cmds = drained.length > 0 ? [...drained, ...initialCommands] : initialCommands;
    }
    const events = stepWorld(world, cmds);
    for (const ev of events) {
      allEvents.push(ev);
    }
    if (auditEvery > 0 && ((i + 1) % auditEvery === 0 || i === ticks - 1)) {
      auditWorldInvariants(world);
    }
  }
  return allEvents;
}

export function verifyWorldSaveLoadParity(
  world: WorldState,
  raws: RawRegistry,
  followUpTicks = 10,
): { readonly beforeHash: string; readonly afterReloadHash: string; readonly diverged: boolean } {
  auditWorldInvariants(world);
  const beforeHash = hashWorld(world);
  const bytes = serializeWorld(world);
  const reloaded = deserializeWorld(bytes, raws);
  auditWorldInvariants(reloaded);
  const immediateReloadHash = hashWorld(reloaded);
  if (immediateReloadHash !== beforeHash) {
    return { beforeHash, afterReloadHash: immediateReloadHash, diverged: true };
  }
  for (let i = 0; i < followUpTicks; i++) {
    stepWorld(world, []);
    stepWorld(reloaded, []);
  }
  auditWorldInvariants(world);
  auditWorldInvariants(reloaded);
  const postOriginal = hashWorld(world);
  const postReload = hashWorld(reloaded);
  return {
    beforeHash: postOriginal,
    afterReloadHash: postReload,
    diverged: postOriginal !== postReload,
  };
}

export function createTestCivWorld(
  options: {
    readonly seed?: number | bigint;
    readonly nodeCount?: number;
    readonly fortressName?: string;
  } = {},
): CivWorldState {
  const civ = generateCivWorld({
    seed: options.seed ?? 4242,
    ...(options.nodeCount !== undefined ? { nodeCount: options.nodeCount } : {}),
    ...(options.fortressName !== undefined ? { fortressName: options.fortressName } : {}),
  });
  auditCivInvariants(civ);
  return civ;
}

export function stepAndAuditCivDays(
  civ: CivWorldState,
  days: number,
  initialCommands: readonly CivCommand[] = [],
  auditEvery = 1,
): CivEvent[] {
  const allEvents: CivEvent[] = [];
  for (let i = 0; i < days; i++) {
    const cmds = i === 0 ? initialCommands : [];
    const events = stepCivDay(civ, cmds);
    for (const ev of events) {
      allEvents.push(ev);
    }
    if (auditEvery > 0 && ((i + 1) % auditEvery === 0 || i === days - 1)) {
      auditCivInvariants(civ);
    }
  }
  return allEvents;
}

export function verifyCivSaveLoadParity(
  civ: CivWorldState,
  followUpDays = 5,
): { readonly beforeHash: string; readonly afterReloadHash: string; readonly diverged: boolean } {
  auditCivInvariants(civ);
  const beforeHash = hashCivWorld(civ);
  const bytes = serializeCivWorld(civ);
  const reloaded = deserializeCivWorld(bytes);
  auditCivInvariants(reloaded);
  const immediateReloadHash = hashCivWorld(reloaded);
  if (immediateReloadHash !== beforeHash) {
    return { beforeHash, afterReloadHash: immediateReloadHash, diverged: true };
  }
  for (let i = 0; i < followUpDays; i++) {
    stepCivDay(civ, []);
    stepCivDay(reloaded, []);
  }
  auditCivInvariants(civ);
  auditCivInvariants(reloaded);
  const postOriginal = hashCivWorld(civ);
  const postReload = hashCivWorld(reloaded);
  return {
    beforeHash: postOriginal,
    afterReloadHash: postReload,
    diverged: postOriginal !== postReload,
  };
}
