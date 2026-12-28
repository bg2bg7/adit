import type { AditPlugin, Command, ReadonlyWorldView, TickEvent } from "@adit/protocol";

export const STD_PLUGINS: readonly AditPlugin[] = Object.freeze([]);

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
