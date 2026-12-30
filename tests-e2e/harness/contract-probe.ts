import { type CivEvent, type CivWorldState, stepCivDay } from "@adit/civ-core";
import {
  type CivCommand,
  type Command,
  isCivCommand,
  isSimCommand,
  type SimCommand,
  validateCommand,
} from "@adit/protocol";
import { type SimEvent, stepWorld, type WorldState } from "@adit/sim-core";

export function isObjectLike(value: unknown): value is object {
  return typeof value === "object" && value !== null;
}

export function asRecord(value: unknown): Record<string, unknown> | null {
  if (!isObjectLike(value)) {
    return null;
  }
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(value)) {
    const prop: unknown = Reflect.get(value, key);
    out[key] = prop;
  }
  return out;
}

export function hasProp(target: unknown, key: string): boolean {
  if (!isObjectLike(target)) {
    return false;
  }
  return key in target;
}

export function getProp(target: unknown, key: string): unknown {
  if (!isObjectLike(target)) {
    return undefined;
  }
  if (!(key in target)) {
    return undefined;
  }
  const value: unknown = Reflect.get(target, key);
  return value;
}

export function getNumberProp(target: unknown, key: string): number | undefined {
  const value = getProp(target, key);
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

export function getStringProp(target: unknown, key: string): string | undefined {
  const value = getProp(target, key);
  return typeof value === "string" ? value : undefined;
}

export function getBooleanProp(target: unknown, key: string): boolean | undefined {
  const value = getProp(target, key);
  return typeof value === "boolean" ? value : undefined;
}

export function getArrayProp(target: unknown, key: string): readonly unknown[] | undefined {
  const value = getProp(target, key);
  return Array.isArray(value) ? value : undefined;
}

export function getFunctionProp(
  target: unknown,
  key: string,
): ((...args: unknown[]) => unknown) | undefined {
  const value = getProp(target, key);
  if (typeof value !== "function") {
    return undefined;
  }
  return (...args: unknown[]): unknown => {
    const result: unknown = Reflect.apply(value, target, args);
    return result;
  };
}

export function assertContractEnum(
  enumObj: unknown,
  memberName: string,
  expectedValue?: number | string,
): number | string {
  const value = getProp(enumObj, memberName);
  if (typeof value !== "number" && typeof value !== "string") {
    throw new Error(
      `Contract violation: expected enum member '${memberName}' to exist (number | string), got ${typeof value}`,
    );
  }
  if (expectedValue !== undefined && value !== expectedValue) {
    throw new Error(
      `Contract violation: expected enum member '${memberName}' === ${String(expectedValue)}, got ${String(value)}`,
    );
  }
  return value;
}

export function tryValidateCommand(
  raw: unknown,
):
  | { readonly ok: true; readonly command: Command }
  | { readonly ok: false; readonly error: string } {
  try {
    const command = validateCommand(raw);
    return { ok: true, command };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export function requireValidatedSimCommand(raw: unknown): SimCommand {
  const command = validateCommand(raw);
  if (!isSimCommand(command)) {
    throw new Error(`Expected SimCommand, received CivCommand '${command.kind}'`);
  }
  return command;
}

export function requireValidatedCivCommand(raw: unknown): CivCommand {
  const command = validateCommand(raw);
  if (!isCivCommand(command)) {
    throw new Error(`Expected CivCommand, received SimCommand '${command.kind}'`);
  }
  return command;
}

export function dispatchContractCommand(world: WorldState, raw: unknown): SimEvent[] {
  const command = requireValidatedSimCommand(raw);
  return stepWorld(world, [command]);
}

export function dispatchContractCivCommand(civ: CivWorldState, raw: unknown): CivEvent[] {
  const command = requireValidatedCivCommand(raw);
  return stepCivDay(civ, [command]);
}

export interface TrackTileCoord {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export function makeMinecartRoutePayload(params: {
  readonly loadingBayId: number;
  readonly unloadingBayId: number;
  readonly trackTiles: readonly TrackTileCoord[];
  readonly itemTypeCode: string;
}): {
  readonly kind: "CreateMinecartRoute";
  readonly loadingBayId: number;
  readonly unloadingBayId: number;
  readonly trackTiles: readonly TrackTileCoord[];
  readonly itemTypeCode: string;
} {
  return {
    kind: "CreateMinecartRoute",
    loadingBayId: params.loadingBayId,
    unloadingBayId: params.unloadingBayId,
    trackTiles: params.trackTiles,
    itemTypeCode: params.itemTypeCode,
  };
}
