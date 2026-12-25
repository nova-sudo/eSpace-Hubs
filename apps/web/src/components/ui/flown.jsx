"use client";

import { useLayoutEffect, useRef } from "react";
import { flyParts } from "@/lib/fly-out";

/** Comes out of the agent's logo when it is first shown, like every part of a page. */
export function Flown({ children, className }) {
  const ref = useRef(null);
  useLayoutEffect(() => {
    flyParts(ref.current, 1);
  }, []);
  return (
    <div ref={ref} className={className}>
      <div data-fly="" className="rounded-[var(--radius-xl)]">
        {children}
      </div>
    </div>
  );
}
