/**
 * Slot → subpath, shared by the header and the agent's page links.
 * The active hub's `pages` map decides which slots actually appear
 * (slots not in `hub.pages` are silently hidden).
 *
 * Order here is the order on screen. Admin slots come after the
 * generic ones; the admin hub's nav reads naturally as
 *   Dashboard · Hubs · Users · Audit · Settings
 *
 * Adding a slot to a hub now means: register it in the shared hub
 * registry (`pages.<slot>`) + add a route file + add an entry here and its
 * name in page-names.js.
 */

import { hasAgentHome, hasGoalsMap, overviewPath } from "@/features/hubs";
import { DRILL_DOWNS, drillDownsFor } from "./drill-down-nav";
import { isNavHidden, TAB_ALIASES } from "./nav-visibility";
import { pageName } from "./page-names";

const NAV_ITEMS = [
  // The subpath is the hub root, or /overview where the hub opens on the agent.
  { slot: "dashboard" },
  // Manager hub: per-report boards + the delegated-goal queue. Filtered
  // out on hubs whose `pages` map doesn't expose the slot (i.e. every
  // non-manager hub today).
  { slot: "employees", subpath: "/employees" },
  { slot: "delegated", subpath: "/delegated" },
  { slot: "approvals", subpath: "/approvals" },
  { slot: "tierpolicies", subpath: "/tier-policies" },
  { slot: "sharedgoals", subpath: "/shared-goals" },
  // Not on a hub whose home is the goals map (nav-visibility.js).
  { slot: "goals", subpath: "/goals" },
  { slot: "plan", subpath: "/plan" },
  { slot: "evidence", subpath: "/evidence" },
  { slot: "hub-config", subpath: "/hub-config" },
  { slot: "users", subpath: "/users" },
  { slot: "orgchart", subpath: "/org-chart" },
  { slot: "audit", subpath: "/audit" },
  { slot: "settings", subpath: "/settings" },
];

const within = (pathname, href) => pathname === href || Boolean(pathname?.startsWith(`${href}/`));

/**
 * Every page of this hub that navigation may name: `{ slot, label, href, active }[]`.
 * The header of an agent hub picks from it (agent-nav.js); elsewhere it is the header's list.
 */
export function navItemsFor(hub, pathname) {
  // Without an active hub (brief loading window) fall back to root — the
  // redirect at `/` routes the user back to their primary hub.
  const prefix = hub ? `/${hub.id}` : "";
  const agent = hasAgentHome(hub?.id);
  const drills = drillDownsFor(hub).map((d) => ({ slot: d.slot, label: d.label, href: `${prefix}${d.path}` }));

  const items = NAV_ITEMS.flatMap(({ slot, subpath }) => {
    if (hub && (!hub.pages[slot] || isNavHidden(hub.id, slot))) return [];
    const label = pageName(slot, hub?.id);
    const aliases = (TAB_ALIASES[hub?.id]?.[slot] ?? []).map((p) => `${prefix}${p}`);
    if (slot !== "dashboard") {
      const href = `${prefix}${subpath}`;
      return [{ slot, label, href, active: [href, ...aliases].some((u) => within(pathname, u)) }];
    }
    // The home tab stays lit on its drill-downs (Reviews log, Snapshots) so a
    // user two clicks deep still sees which tab they're in. In the agent's
    // menu the drill-downs have rows of their own.
    const href = `${prefix}${overviewPath(hub?.id)}` || "/";
    const under = [...(agent ? [] : drills.map((d) => d.href)), ...aliases];
    return [{ slot, label, href, active: pathname === href || under.some((u) => within(pathname, u)) }];
  });
  if (!agent) return items;

  const extra = drills
    .filter((d) => !items.some((i) => i.slot === d.slot))
    .map((d) => ({ ...d, active: within(pathname, d.href) }));
  const settings = items.filter((i) => i.slot === "settings");
  return [
    { slot: "home", label: pageName("home"), href: prefix, active: pathname === prefix },
    ...items.filter((i) => i.slot !== "settings"),
    ...extra,
    ...settings,
  ];
}

const inbox = (hub, pathname) => {
  const href = `/${hub.id}/notifications`;
  return { slot: "notifications", label: pageName("notifications"), href, active: within(pathname, href) };
};

/** Every page search may open: the ones navigation names, the drill-downs a hub has no row for, and the inbox. */
export function searchPagesFor(hub, pathname) {
  if (!hub) return [];
  const pages = navItemsFor(hub, pathname);
  const drills = DRILL_DOWNS.filter((d) => hub.pages?.[d.slot] && !pages.some((p) => p.slot === d.slot)).map((d) => ({
    slot: d.slot,
    label: d.label,
    href: `/${hub.id}${d.path}`,
    active: within(pathname, `/${hub.id}${d.path}`),
  }));
  return [...pages, ...drills, inbox(hub, pathname)];
}

/** `{ label, href }` of one page the agent named, or null when this hub hasn't got it. */
export function pageFor(hub, slot) {
  if (!hub) return null;
  if (slot === "notifications") return inbox(hub, null);
  // The home is the page of goals there.
  const wanted = slot === "goals" && hasGoalsMap(hub.id) ? "home" : slot;
  return navItemsFor(hub, null).find((i) => i.slot === wanted) ?? null;
}
