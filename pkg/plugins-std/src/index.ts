import type { AditPlugin, Command, ReadonlyWorldView, TickEvent } from "@adit/protocol";
import { createAutolaborPlugin } from "./autolabor";

export { type AutolaborConfig, createAutolaborPlugin } from "./autolabor";
export {
  createGovernorByArchetype,
  createHellInvasionGovernor,
  createLuxuryTradeHubGovernor,
  createParanoidBunkerGovernor,
  createStripMiningBoomtownGovernor,
  type GovernorOptions,
} from "./governors";
export { queryLiveLegends } from "./legends";
export { type ProspectReport, prospectWorld } from "./prospect";
export {
  compileDeclarativeBlueprint,
  createDeclarativeBlueprintPlugin,
  type DeclarativeBlueprint,
  type DeclarativeBlueprintCell,
  type DeclarativeBlueprintPluginOptions,
  type DeclarativeCellKind,
  parseDeclarativeBlueprintCsv,
  parseQuickfortCsv,
  type QuickfortGhostTile,
  type QuickfortMode,
  type QuickfortParseResult,
} from "./quickfort";

export const STD_PLUGINS: readonly AditPlugin[] = Object.freeze([createAutolaborPlugin()]);

export function runPluginTickHooks(
  plugins: readonly AditPlugin[],
  view: ReadonlyWorldView,
  events: readonly TickEvent[],
): Command[] {
  const out: Command[] = [];
  for (const plugin of plugins) {
    if (
      plugin.onTick !== undefined &&
      plugin.tickInterval > 0 &&
      view.tick % plugin.tickInterval === 0
    ) {
      out.push(...plugin.onTick(view));
    }
    if (plugin.onEvent !== undefined) {
      for (const ev of events) {
        out.push(...plugin.onEvent(ev, view));
      }
    }
  }
  return out;
}
