/**
 * What the agent hubs' top bar shows, picked from the hub's pages
 * (nav-items.js): the icons in the pill, in order, and the rest in the menu
 * beside the account. Reviews is left out of the dev hub's navigation on
 * purpose; its page, its links and search still work.
 */

const BAR = {
  dev: ["home", "plan", "evidence", "snapshots"],
  manager: ["home", "dashboard", "approvals", "delegated", "tierpolicies", "sharedgoals"],
};
const LEFT_OUT = { dev: ["reviews"] };

/** The goals live on the dev hub's home, so a goal's own page keeps Home lit. */
const UNDER_HOME = { dev: ["goals"] };

/** A phone has room for this many icons; the ones after them fold into the menu there. */
export const BAR_ON_PHONE = 4;

/** `pages` is `navItemsFor(hub, pathname)`. */
export function agentNavFor(pages, hubId) {
  const slots = BAR[hubId] ?? pages.map((p) => p.slot).filter((s) => s !== "settings");
  const under = pages.some((p) => p.active && UNDER_HOME[hubId]?.includes(p.slot));
  const bar = slots
    .map((slot) => pages.find((p) => p.slot === slot))
    .filter(Boolean)
    .map((p, i) => ({ ...p, active: p.active || (p.slot === "home" && under), folds: i >= BAR_ON_PHONE }));
  const menu = pages.filter((p) => !slots.includes(p.slot) && !LEFT_OUT[hubId]?.includes(p.slot));
  return { bar, menu: [...bar.filter((p) => p.folds), ...menu] };
}
