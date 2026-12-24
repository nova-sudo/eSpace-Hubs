"use client";

import { useCallback, useLayoutEffect, useState } from "react";

/** The shell draws the logo at the viewport's centre, this far below its middle. */
const LOGO_DROP = 30;

const same = (a, b) => a && a.width === b.width && a.height === b.height && a.cy === b.cy;

/**
 * The size of the map's stage and where the agent's logo is on it
 * (`cx`, `cy`, in the stage's own coordinates). The logo belongs to the shell
 * and stays at the centre of the viewport, so the stage measures itself
 * against that. `[ref, stage]`; `stage` is null until it has been measured.
 */
export function useStage() {
  const [el, ref] = useState(null);
  const [stage, setStage] = useState(null);

  const measure = useCallback(() => {
    if (!el) return;
    const next = {
      width: el.clientWidth,
      height: el.clientHeight,
      cx: el.clientWidth / 2,
      // Where the stage sits before any scrolling: a page scrolled away from
      // under the logo sends it to the corner, and it comes back to this spot.
      cy: Math.round(window.innerHeight / 2 + LOGO_DROP - el.getBoundingClientRect().top - window.scrollY),
    };
    setStage((prev) => (same(prev, next) ? prev : next));
  }, [el]);

  useLayoutEffect(() => {
    if (!el) return undefined;
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    window.addEventListener("resize", measure);
    return () => {
      ro.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [el, measure]);

  return [ref, stage];
}
