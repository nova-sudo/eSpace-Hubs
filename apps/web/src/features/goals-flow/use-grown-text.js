"use client";

import { useLayoutEffect, useState } from "react";

const CARDS = "[data-goal-row], [data-objective], [data-fold]";
/** Past this the cards would be mostly air; the text is then cut as before. */
const MOST = 160;

/**
 * How much taller the map's cards have to be for their text, when it is drawn
 * larger than the design's (a browser's text-only zoom, a reader's own
 * spacing). It only ever grows for one width. `[ref, grow]`: the ref goes on a
 * bit of text beside the cards, watched because their own frames are fixed.
 */
export function useGrownText(width) {
  const [probe, ref] = useState(null);
  const [grown, setGrown] = useState({ width, by: 0 });
  const by = grown.width === width ? grown.by : 0;
  useLayoutEffect(() => {
    if (!probe) return undefined;
    const measure = () => {
      const over = Math.max(0, ...[...probe.parentElement.querySelectorAll(CARDS)].map((el) => el.scrollHeight - el.clientHeight));
      if (over > 1 && by < MOST) setGrown({ width, by: Math.min(MOST, by + over) });
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(probe);
    return () => ro.disconnect();
  });
  return [ref, by];
}
