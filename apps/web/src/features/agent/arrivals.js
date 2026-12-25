/**
 * Page links that came in just now and should take the person along. Told by
 * the stream, not read from the conversation: the answer is often over by the
 * time its link is drawn, and one drawn again (picked, or after a reload)
 * must not take them anywhere.
 */

const waiting = new Set();

export function noteArrival(event) {
  if (event.type === "ACTIVITY_SNAPSHOT" && event.activityType === "page" && event.content.go) waiting.add(event.messageId);
}

/** True once per link, for whichever copy of it asks first. */
export const takeArrival = (id) => waiting.delete(id);
