"use client";

import { useLayoutEffect, useRef } from "react";
import { setAnswerPlace } from "@/lib/arrangement";
import { cn } from "@/lib/cn";
import { riseIn } from "@/lib/fly-out";

/**
 * The ONE page width. Every hub page renders inside <PageContainer>; no
 * page sets its own max-width, mx-auto or side gutter.
 *
 *   gutter  16px phones · 40px from sm up (outside the content box)
 *   width   max-w-page → --page-max (1440px), centred
 *   rhythm  pt-7 top · pb-16 bottom, more where the agent's bar stands over
 *           the page's end (`--page-end`, globals.css), so nothing ends up under it
 *
 * The shell header and footer use <PageWidth> — the same gutter + width
 * without the vertical rhythm — so page edges line up with the header's.
 * The page also makes room for the agent. The shell draws its sticky notes and
 * what it made into the two slots above the content (agent-presence.jsx), and
 * says with `--notes-left/-right/-top` how much of the sides or the top the
 * notes take. With nothing from the agent the slots are empty.
 *
 * Long paragraphs cap themselves at a readable measure (max-w-[70ch]);
 * tables, boards, grids and cards use the full container width.
 */
export function PageWidth({ as: Tag = "div", className, innerClassName, children, ...rest }) {
  return (
    <Tag className={cn("px-4 sm:px-10", className)} {...rest}>
      <div className={cn("mx-auto w-full max-w-page", innerClassName)}>{children}</div>
    </Tag>
  );
}

const GUTTERS =
  "pl-[max(1rem,var(--notes-left,0px))] pr-[max(1rem,var(--notes-right,0px))] sm:pl-[max(2.5rem,var(--notes-left,0px))] sm:pr-[max(2.5rem,var(--notes-right,0px))] transition-[padding] duration-500 ease-[cubic-bezier(0.16,1,0.3,1)] motion-reduce:transition-none";

export function PageContainer({ as: Tag = "main", className, innerClassName, children, ...rest }) {
  // The content rises, not the container: fixed things in the slots stay put.
  const content = useRef(null);
  useLayoutEffect(() => riseIn(content.current), []);
  return (
    <Tag data-page-container="" className={cn("relative z-[2] pb-[var(--page-end,4rem)] pt-7", GUTTERS, className)} {...rest}>
      <div ref={setAnswerPlace} data-agent-place="" className="mx-auto w-full max-w-page pt-[var(--notes-top,0px)]">
        {/* First in the page, so first for the keyboard: the notes, then the pieces, then the page. */}
        <div data-notes-slot="" />
        <div data-pieces-slot="" />
      </div>
      <div ref={content} className={cn("mx-auto w-full max-w-page", innerClassName)}>{children}</div>
    </Tag>
  );
}
