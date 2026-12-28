/**
 * What the agent hubs' bar shows, picked from the hub's pages (nav-items.js):
 * the icons on each side of the box, and the rest in the menu beside the
 * account. Home is the name at the top. Reviews is left out of the dev hub's
 * navigation on purpose; its page, its links and search still work.
 */

const BAR = {
  dev: ["dashboard", "plan", "evidence", "snapshots"],
  manager: ["dashboard", "approvals", "delegated", "tierpolicies"],
};
const LEFT_OUT = { dev: ["reviews"] };

/** More than this on the bar and a phone has no room for the box. */
const MOST = 4;

/**
 * `pages` is `searchPagesFor(hub, pathname)`. Each page of the `bar` knows its
 * place: `side` (-1 left of the box, 1 right) and `step`, counted from the box.
 * The left half comes first, so the box stays in the middle.
 */
export function agentNavFor(pages, hubId) {
  const listed = pages.filter((p) => p.slot !== "notifications" && p.slot !== "home");
  const slots = BAR[hubId] ?? listed.map((p) => p.slot).filter((s) => s !== "settings").slice(0, MOST);
  const shown = slots.map((slot) => pages.find((p) => p.slot === slot)).filter(Boolean);
  const left = Math.ceil(shown.length / 2);
  const bar = shown.map((p, i) => (i < left ? { ...p, side: -1, step: left - 1 - i } : { ...p, side: 1, step: i - left }));
  const menu = listed.filter((p) => !slots.includes(p.slot) && !LEFT_OUT[hubId]?.includes(p.slot));
  return { bar, menu };
}
