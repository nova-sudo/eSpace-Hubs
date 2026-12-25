"use client";

import { useLayoutEffect, useRef } from "react";
import { flyParts, riseIn } from "@/lib/fly-out";

/**
 * Home's parts fly out of the logo once they are on screen. Put the returned
 * ref on the page's root, mark its parts with `data-fly`, and pass `ready` as
 * true when the real content (not the loading state) has rendered.
 */
export function useFlyIn(ready = true) {
  const ref = useRef(null);
  useLayoutEffect(() => {
    if (ready && ref.current) flyParts(ref.current, 1);
  }, [ready]);
  return ref;
}

/** Every other page rises as a whole. `key` replays it, for a page that swaps its whole content in place. */
export function useRiseIn(ready = true, key = "") {
  const ref = useRef(null);
  useLayoutEffect(() => {
    if (ready) riseIn(ref.current);
  }, [ready, key]);
  return ref;
}
