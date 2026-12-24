/**
 * Slot → nav label + subpath, shared by the header and the agent's page links.
 * The active hub's `pages` map decides which slots actually appear
 * (slots not in `hub.pages` are silently hidden).
 *
 * Order here is the order on screen. Admin slots come after the
 * generic ones; the admin hub's nav reads naturally as
 *   Dashboard · Hubs · Users · Audit · Settings
 *
 * Adding a slot to a hub now means: register it in the shared hub
 * registry (`pages.<slot>`) + add a route file + add an entry here
 * (or below in DEFAULT_LABELS if it needs a label).
 */

import { hasAgentHome, overviewPath } from "@/features/hubs";
import { drillDownsFor } from "./drill-down-nav";
import { isNavHidden, TAB_ALIASES } from "./nav-visibility";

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
  // "checkin" retired — filling now lives on the Goals page via the per-widget
  // cadence stepper. The /checkin routes redirect to Goals for old bookmarks.
  { slot: "goals", subpath: "/goals" },
  { slot: "plan", subpath: "/plan" },
  { slot: "evidence", subpath: "/evidence" },
  { slot: "hub-config", subpath: "/hub-config" },
  { slot: "users", subpath: "/users" },
  { slot: "orgchart", subpath: "/org-chart" },
  { slot: "audit", subpath: "/audit" },
  { slot: "settings", subpath: "/settings" },
];

/**
 * Default labels per slot. Hub-specific overrides live in
 * HUB_SLOT_LABEL_OVERRIDES below — Dev's dashboard reads as
 * "Intelligence"; admin's reads as "Overview"; everyone else falls
 * back to "Dashboard".
 */
const DEFAULT_LABELS = {
  dashboard: "Dashboard",
  goals: "Goals",
  plan: "Plan",
  evidence: "Evidence",
  "hub-config": "Hubs",
  users: "Users",
  orgchart: "Org chart",
  audit: "Audit",
  settings: "Settings",
  employees: "Employees",
  delegated: "Delegated",
  approvals: "Approvals",
  tierpolicies: "Goals & policies",
  sharedgoals: "Shared with me",
};

const HUB_SLOT_LABEL_OVERRIDES = {
  dev: { dashboard: "Intelligence" },
  // Same names as the admin section rail (admin-shell.jsx) — one name per place.
  admin: { dashboard: "Overview", users: "Members", "hub-config": "Hubs & pages", audit: "Audit log" },
  qa: { dashboard: "Overview" },
  manager: { dashboard: "Team" },
};

const labelFor = (slot, hubId) => HUB_SLOT_LABEL_OVERRIDES[hubId]?.[slot] ?? DEFAULT_LABELS[slot] ?? slot;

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
    const label = labelFor(slot, hub?.id);
    if (slot !== "dashboard") {
      const href = `${prefix}${subpath}`;
      return [{ slot, label, href, active: Boolean(pathname?.startsWith(href)) }];
    }
    // The home tab stays lit on its drill-downs (Reviews log, Snapshots) so a
    // user two clicks deep still sees which tab they're in. In the agent's
    // menu the drill-downs have rows of their own.
    const href = `${prefix}${overviewPath(hub?.id)}` || "/";
    const under = [...(agent ? [] : drills.map((d) => d.href)), ...(TAB_ALIASES[hub?.id]?.dashboard ?? []).map((p) => `${prefix}${p}`)];
    return [{ slot, label, href, active: pathname === href || under.some((u) => within(pathname, u)) }];
  });
  if (!agent) return items;

  const extra = drills
    .filter((d) => !items.some((i) => i.slot === d.slot))
    .map((d) => ({ ...d, active: within(pathname, d.href) }));
  const settings = items.filter((i) => i.slot === "settings");
  return [
    { slot: "home", label: "Home", href: prefix, active: pathname === prefix },
    ...items.filter((i) => i.slot !== "settings"),
    ...extra,
    ...settings,
  ];
}

/** `{ label, href }` of one page the agent named, or null when this hub hasn't got it. */
export function pageFor(hub, slot) {
  if (!hub) return null;
  if (slot === "notifications") return { label: "Notifications", href: `/${hub.id}/notifications` };
  return navItemsFor(hub, null).find((i) => i.slot === slot) ?? null;
}
