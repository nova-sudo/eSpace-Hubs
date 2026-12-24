"use client";

/**
 * What the agent shows on a page that can't be rearranged: over the whole
 * page, under the header. The page beneath keeps its state and its scroll, and
 * can't be reached until the layer is gone.
 */

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { PieceList } from "./agent-pieces";

export function AgentLayer({ open, arrangement }) {
  const pathname = usePathname();
  useEffect(() => {
    const page = document.querySelector("main");
    if (!open || !page) return undefined;
    page.setAttribute("inert", "");
    return () => page.removeAttribute("inert");
  }, [open, pathname]);
  return (
    <section className="agent-layer" data-open={open} inert={!open || undefined} aria-label="What the agent is showing">
      {open ? (
        <div className="mx-auto w-full max-w-[1120px] px-5 pb-[calc(var(--dock-space,200px)+24px)] pt-7 sm:px-8">
          <PieceList arrangement={arrangement} />
        </div>
      ) : null}
    </section>
  );
}
