"use client";

import { Clock } from "lucide-react";
import { Button, FreshnessNote } from "@/components/ui";
import { cn } from "@/lib/cn";

/** The capture button with what the person should know before pressing it. */
export function SnapshotNow({ capture, centered = false }) {
  return (
    <div
      className={cn(
        "flex gap-x-4 gap-y-2",
        centered ? "flex-col items-center" : "flex-col items-start sm:flex-row sm:items-center",
      )}
    >
      <div className={cn("flex min-w-0 flex-col gap-1", centered ? "order-2 items-center" : "sm:items-end sm:text-right")}>
        {capture.hint ? (
          <span className="max-w-[420px] text-[12px] leading-[1.4] text-muted-fg">{capture.hint}</span>
        ) : null}
        <FreshnessNote status={capture.prLive} prefix="PR data" />
      </div>
      <Button size="lg" onClick={() => void capture.capture()} disabled={capture.disabled} title={capture.hint || undefined}>
        <Clock size={16} aria-hidden="true" />
        {capture.capturing ? "Capturing…" : "Snapshot now"}
      </Button>
    </div>
  );
}
