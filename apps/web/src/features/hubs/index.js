/**
 * Public API for the frontend hubs feature.
 *
 *   <HubsFetcher />            mount once at root layout; fetches
 *                               /api/v1/hubs/me on session start.
 *   <HubProvider hubSlug={…}>  wraps app/[hub]/layout.jsx; validates
 *                               the URL slug + applies theme.
 *   <HubRedirect />            mount at /page.jsx; dispatches based
 *                               on the user's allowed-hubs count.
 *   <HubPicker hubs primaryHubId />
 *                              full-bleed cards for multi-hub users.
 *                               Mounted by HubRedirect.
 *   <HubSwitcher />            header dropdown to swap hubs mid-session.
 *   <RootGate />               mount at app/page.jsx; redirects a
 *                               signed-out visitor to /login, otherwise
 *                               renders <HubRedirect />.
 *
 *   useAvailableHubs()          reactive — { status, hubs, primaryHubId, … }
 *   useActiveHub()              the hub for the current URL, or null
 *   useActiveHubStrict()        same, throws if missing (hub-page-only)
 *   getValidPick / setActivePick / clearActivePick
 *                              imperative access to the localStorage
 *                              pick store (used by HubRedirect +
 *                              HubSwitcher).
 */

export { hasAgentHome, hasGoalsMap, overviewPath } from "./agent-home.js";
export { HubsFetcher } from "./hubs-fetcher.jsx";
export { HubProvider } from "./hub-provider.jsx";
export { HubRedirect } from "./hub-redirect.jsx";
export { HubPicker } from "./hub-picker.jsx";
export { HubSwitcher } from "./hub-switcher.jsx";
export { RootGate } from "./root-gate.jsx";
export { useAvailableHubs } from "./use-available-hubs.js";
export { useActiveHub, useActiveHubStrict, HubContext } from "./hub-context.js";
export { useHubLink } from "./use-hub-link.js";
export { useHubSlotGuard } from "./use-hub-slot-guard.js";
export { HubSlotGate } from "./hub-slot-gate.jsx";
export { useAllowedProviders } from "./use-allowed-providers.js";
export {
  useQaHubConfig,
  DEFAULT_QA_CONFIG,
} from "./use-qa-hub-config.js";
export { resetHubsStore, refetchHubs } from "./hubs-store.js";
export {
  getActivePick,
  getValidPick,
  setActivePick,
  clearActivePick,
  HUB_PICK_KEY,
} from "./hub-pick-store.js";
