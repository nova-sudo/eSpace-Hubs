/**
 * What each page is called: in the bar, the menu, search and the browser's
 * tab. One name per page. No React and no imports, because the routes (server)
 * read it for their titles as the shell (browser) does for its links.
 */

const NAMES = {
  home: "Home",
  dashboard: "Overview",
  goals: "Goals",
  plan: "Plan",
  evidence: "Evidence",
  reviews: "Reviews log",
  snapshots: "Snapshots",
  notifications: "Notifications",
  packets: "Review packet",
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

const HUB_NAMES = {
  // Same names as the admin section rail (admin-shell.jsx).
  admin: { users: "Members", "hub-config": "Hubs & pages", audit: "Audit log" },
  manager: { dashboard: "Team" },
};

export const pageName = (slot, hubId) => HUB_NAMES[hubId]?.[slot] ?? NAMES[slot] ?? slot;

/**
 * The browser title of a hub page: `export const generateMetadata = titled("plan")`.
 * The root layout adds "· eSpace Hubs".
 */
export const titled = (slot) =>
  async function generateMetadata({ params }) {
    return { title: pageName(slot, (await params)?.hub) };
  };
