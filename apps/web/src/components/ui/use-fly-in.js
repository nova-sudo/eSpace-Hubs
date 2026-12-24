"use client";

import { useLayoutEffect, useRef } from "react";
import { flyParts } from "@/lib/fly-out";

/**
 * Plays the fly-out once the page's content is on screen. Put the returned ref
 * on the page's root, mark its parts with `data-fly`, and pass `ready` as true
 * when the real content (not the loading state) has rendered. `key` replays it,
 * for a page that swaps its whole content in place.
 */
export function useFlyIn(ready = true, key = "") {
  const ref = useRef(null);
  useLayoutEffect(() => {
    if (ready && ref.current) flyParts(ref.current, 1);
  }, [ready, key]);
  return ref;
}
