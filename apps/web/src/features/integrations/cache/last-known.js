/** When this page loaded. Anything fetched earlier came from the saved cache. */
const PAGE_LOADED_AT = Date.now();

/**
 * True for a value saved by an earlier visit that has not been refreshed yet.
 * Good enough to look at, with its time beside it. Not good enough to record:
 * a grade or a weekly snapshot would keep the old number after it changed.
 */
export function isLastKnown(fetchedAt, since = PAGE_LOADED_AT) {
  return Number.isFinite(fetchedAt) && fetchedAt < since;
}
