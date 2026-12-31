"use client";

/** What someone handed in for one period, drawn as a cover. */

import Link from "next/link";
import { Badge } from "@/components/ui";
import { cn } from "@/lib/cn";
import { FileCover } from "./file-view";
import { coverFile, periodBadge, periodMeta, saidIn, titleOf } from "./model";

export function Cover({ period, userId, className }) {
  const file = coverFile(period.files);
  const said = saidIn(period);
  const empty = period.state === "missing" || period.state === "open";
  return (
    <span
      className={cn(
        "flex overflow-hidden rounded-[var(--radius-lg)]",
        period.state === "missing" ? "bg-peach text-peach-ink" : period.state === "started" ? "bg-lemon text-lemon-ink" : empty ? "bg-card-alt text-muted-fg" : "bg-sky text-sky-ink",
        className,
      )}
    >
      {file ? (
        <FileCover file={file} userId={userId} />
      ) : (
        <span className={cn("m-auto line-clamp-5 px-5 text-[13px] leading-[1.5]", empty ? "text-center font-bold" : "font-semibold")}>
          {period.state === "missing" ? "Nothing handed in" : period.state === "open" ? "Not handed in yet" : (said ?? "Marked as done")}
        </span>
      )}
    </span>
  );
}

/** One period as a cover; a press opens it on the deliverables page. */
export function Tile({ period, userId, href }) {
  const badge = periodBadge(period);
  return (
    <Link href={href} scroll className="group flex min-w-0 flex-col gap-2.5 rounded-[var(--radius-xl)] bg-card p-2.5 pb-3.5" style={{ boxShadow: "var(--shadow-card)" }}>
      <Cover period={period} userId={userId} className="aspect-[4/3] transition-opacity group-hover:opacity-90" />
      <span className="flex min-w-0 flex-1 flex-col gap-1 px-1.5">
        <span className="line-clamp-2 text-[14px] font-bold leading-[1.35] text-fg">{titleOf(period)}</span>
        <span className="text-[12px] text-muted-fg">{periodMeta(period)}</span>
        {badge ? <Badge tone={badge.tone} className="mt-1 self-start">{badge.label}</Badge> : null}
      </span>
    </Link>
  );
}
