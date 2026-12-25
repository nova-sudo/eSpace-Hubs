/**
 * What the document says when a goal has no number, and why. Never a 0: a
 * reader takes "0 merged" for a result. Pure.
 *
 *   connect  the tool that holds the number isn't connected
 *   setup    the tracker still has questions to answer
 *   open     the number is worked out on the goal's own page, and that page
 *            hasn't been opened in this browser
 */

export const GAP = Object.freeze({ CONNECT: "connect", SETUP: "setup", OPEN: "open" });

const gap = (kind, value) => ({ value, gap: kind });

/**
 * "GitHub isn't connected", "neither GitHub nor GitLab is connected".
 * @param {{providers: string[], label: string}} missing  `missingConnection()`
 */
export function offText({ providers, label }) {
  if (providers.length === 1) return `${label} isn't connected`;
  if (label.includes(" and ")) return `${label} aren't connected`;
  return `neither ${label.replace(" or ", " nor ")} is connected`;
}

export const notConnectedText = (missing) => `Not measured, ${offText(missing)}`;

/**
 * The reading of an automatic goal that has none, by cause.
 * @param {{missing: object|null, ready: boolean}} facts
 */
export function gapReading({ missing, ready }) {
  if (!ready) return gap(GAP.SETUP, "Not measured, the setup isn't finished");
  if (missing) return { ...gap(GAP.CONNECT, notConnectedText(missing)), missing: missing.label };
  return gap(GAP.OPEN, "Not read yet");
}
