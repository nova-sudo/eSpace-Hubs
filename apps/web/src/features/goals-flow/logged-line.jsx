"use client";

/** How the cycle stands, in one line under the logo: "72% of what was due is logged". Opens the whole summary. */

import { useState } from "react";
import { useDismiss } from "@/components/ui";
import { GoalsSummary } from "./goals-overview";


export function LoggedLine({ summary }) {
  const [open, setOpen] = useState(false);
  const ref = useDismiss(open, setOpen);
  const { weighted, logged, unmeasured, counts } = summary;
  return (
    <div ref={ref} className="pointer-events-auto relative">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="link-target whitespace-nowrap rounded-[8px] px-1.5 text-[12.5px] leading-[1.4] text-muted-fg underline-offset-4 hover:text-fg hover:underline"
      >
        {weighted == null ? "Nothing due yet" : `${weighted}% of what was due is logged`}
      </button>
      {open ? (
        <div className="absolute left-1/2 top-full z-20 mt-2 w-[min(480px,calc(100vw-32px))] -translate-x-1/2 rounded-[var(--radius-xl)] text-left" style={{ boxShadow: "var(--shadow-float)" }}>
          <GoalsSummary weighted={weighted} logged={logged} unmeasured={unmeasured} counts={counts} />
        </div>
      ) : null}
    </div>
  );
}
