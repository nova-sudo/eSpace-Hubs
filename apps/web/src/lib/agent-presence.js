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

/**
 * A Home state with one card to read (starting, error) asks the centred logo
 * to stand higher, so the logo, its caption and the card sit together in the
 * middle of the page. `LOGO_RAISE` is how far, in px.
 */
export const LOGO_RAISE = 150;
let raised = false;
const raiseListeners = new Set();

export function setLogoRaised(next) {
  if (next === raised) return;
  raised = next;
  raiseListeners.forEach((l) => l());
}

export const getLogoRaised = () => raised;

export function subscribeLogoRaised(listener) {
  raiseListeners.add(listener);
  return () => raiseListeners.delete(listener);
}
