/**
 * What the agent hubs' top bar shows, picked from the hub's pages
 * (nav-items.js): the icons in the pill, in order, and the rest in the menu
 * beside the account. Reviews is left out of the dev hub's navigation on
 * purpose; its page, its links and search still work.
 */

const BAR = {
  dev: ["home", "goals", "plan", "evidence", "snapshots"],
  manager: ["home", "dashboard", "approvals", "delegated", "tierpolicies", "sharedgoals"],
};
const LEFT_OUT = { dev: ["reviews"] };

/** A phone has room for this many icons; the ones after them fold into the menu there. */
export const BAR_ON_PHONE = 4;

/**
 * `pages` is `searchPagesFor(hub, pathname)`. A current page without an icon of
 * its own takes the last place in the bar while it is open (`extra`), so the
 * bar always says where you are.
 */
export function agentNavFor(pages, hubId) {
  const listed = pages.filter((p) => p.slot !== "notifications");
  const slots = BAR[hubId] ?? listed.map((p) => p.slot).filter((s) => s !== "settings");
  const bar = slots
    .map((slot) => pages.find((p) => p.slot === slot))
    .filter(Boolean)
    .map((p, i) => ({ ...p, folds: i >= BAR_ON_PHONE }));
  const menu = listed.filter((p) => !slots.includes(p.slot) && !LEFT_OUT[hubId]?.includes(p.slot));
  const current = pages.find((p) => p.active && !slots.includes(p.slot));
  const extra = current && !bar.some((p) => p.active) ? [{ ...current, folds: false, extra: true }] : [];
  return { bar: [...bar, ...extra], menu: [...bar.filter((p) => p.folds), ...menu] };
}
