/**
 * The words on the provenance chip (provenance-chip.jsx): what the number is
 * made of, how far back it goes, and how fresh it is. Pure; the formatted
 * times come in ready-made.
 */

const UNIT_WORDS = {
  MRs: ["merged PR", "merged PRs"],
  tickets: ["ticket", "tickets"],
  builds: ["build", "builds"],
  deploys: ["deploy", "deploys"],
};

/** Are rows missing from this number, rather than just out of its sight? */
export function isPartial(provenance) {
  return Boolean(provenance?.truncated && !provenance.complete);
}

/**
 * Nothing was read and nothing can be: the feed answers "0 rows" or nothing
 * at all, and "loading" next to "Connect GitHub in Settings" never ended.
 * Rows still on screen from before a disconnect keep their own line.
 */
export function readsNothing(provenance, { connected }) {
  return !connected && !(provenance?.sample > 0);
}

export function provenanceParts(provenance, { refreshing = false, asOf, updated, limitedUntil } = {}) {
  const { sample, unit, window, error } = provenance;
  const parts = [];
  if (sample == null) {
    parts.push(error ? (limitedUntil ? "rate limited" : "no data") : "loading");
  } else {
    if (isPartial(provenance)) parts.push("Partial data");
    const words = UNIT_WORDS[unit] || [unit, unit];
    parts.push([sample, sample === 1 ? words[0] : words[1]].filter((x) => x != null).join(" "));
  }
  if (window) parts.push(window);
  if (refreshing && sample != null) parts.push([asOf, "updating…"].filter(Boolean).join(", "));
  else if (limitedUntil) parts.push(`rate limited until ${limitedUntil}`);
  else if (error) parts.push("last refresh failed");
  else if (updated) parts.push(`updated ${updated}`);
  return parts;
}
