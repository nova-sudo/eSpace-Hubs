/**
 * What the page tells the agent's logo. A page that is loading or has failed
 * says so here, and the logo (mounted once by the shell) spins with its glow
 * or turns orange. The last page to speak wins; leaving the page clears it.
 */

let status = "rest"; // "rest" | "loading" | "error"
const listeners = new Set();

export function setPageStatus(next) {
  if (next === status) return;
  status = next;
  listeners.forEach((l) => l());
}

export const getPageStatus = () => status;

export function subscribePageStatus(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
