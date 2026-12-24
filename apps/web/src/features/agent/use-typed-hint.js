"use client";

import { useEffect } from "react";

/**
 * Types `lines` into the field's placeholder, one after the other, then rests
 * on the first. Written straight to the element, so typing a hint doesn't
 * render the conversation twenty times a second.
 */
export function useTypedHint(ref, lines, on) {
  const key = lines.join("\n");
  useEffect(() => {
    const el = ref.current;
    const all = key.split("\n");
    if (!el || !on) return undefined;
    el.placeholder = all[0];
    if (all.length < 2 || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return undefined;
    let line = 1;
    let at = 0;
    let timer = setTimeout(function step() {
      at += 1;
      el.placeholder = all[line].slice(0, at);
      if (at < all[line].length) {
        timer = setTimeout(step, 45);
        return;
      }
      line += 1;
      at = 0;
      timer = setTimeout(line < all.length ? step : () => (el.placeholder = all[0]), 1600);
    }, 1800);
    return () => {
      clearTimeout(timer);
      el.placeholder = all[0];
    };
  }, [ref, key, on]);
}
