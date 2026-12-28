import type { GovernorArchetype, GovernorPlugin } from "@adit/protocol";
import { createHellInvasionGovernor } from "./hell-invasion";
import { createLuxuryTradeHubGovernor } from "./luxury-trade-hub";
import { createParanoidBunkerGovernor } from "./paranoid-bunker";
import type { GovernorOptions } from "./shared";
import { createStripMiningBoomtownGovernor } from "./strip-mining-boomtown";

export { createHellInvasionGovernor } from "./hell-invasion";
export { createLuxuryTradeHubGovernor } from "./luxury-trade-hub";
export { createParanoidBunkerGovernor } from "./paranoid-bunker";
export type { GovernorOptions } from "./shared";
export { createStripMiningBoomtownGovernor } from "./strip-mining-boomtown";

function assertNever(value: never): never {
  throw new Error(`Unsupported governor archetype: ${String(value)}`);
}

/**
 * Factory resolving scripted governor archetypes by name.
 * `EXTERNAL_POLICY` requires an adapter via `createExternalPolicyGovernor`.
 */
export function createGovernorByArchetype(
  archetype: GovernorArchetype,
  options?: GovernorOptions,
): GovernorPlugin {
  switch (archetype) {
    case "PARANOID_BUNKER":
      return createParanoidBunkerGovernor(options);
    case "STRIP_MINING_BOOMTOWN":
      return createStripMiningBoomtownGovernor(options);
    case "LUXURY_TRADE_HUB":
      return createLuxuryTradeHubGovernor(options);
    case "HELL_INVASION":
      return createHellInvasionGovernor(options);
    case "EXTERNAL_POLICY":
      throw new Error(
        "EXTERNAL_POLICY requires an ExternalPolicyAdapter via createExternalPolicyGovernor()",
      );
    default:
      return assertNever(archetype);
  }
}
