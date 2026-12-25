"use client";

import { useState } from "react";
import { Badge, Button, Card, Label } from "@/components/ui";
import { cn } from "@/lib/cn";
import { fullDate } from "@/lib/date";
import { plural } from "@/lib/fmt";
import { captureKind, metricValue } from "./compare-weeks";

const FIRST_WEEKS = 12;
// Fixed-min columns inside a horizontal scroller: nothing is clipped at
// 390px, the Source badge has room, and the week key never wraps.
const COLS =
  "minmax(150px,auto) minmax(116px,auto) 112px 72px 72px 92px 72px 72px minmax(160px,1fr)";
const HEADERS = ["Week", "Source", "Date", "Merged", "Reviews", "Turnaround", "Linked", "Rounds", "Note · goals"];

/** Every saved week with its numbers. Tapping one sets the side being picked. */
export function SnapshotTable({ snapshots, pair, onPick }) {
  const [all, setAll] = useState(false);
  const shown = all ? snapshots : snapshots.slice(0, FIRST_WEEKS);
  return (
    <Card data-fly padding={0} className="overflow-hidden">
      <div className="overflow-x-auto">
        <div role="table" aria-label="All snapshots" className="min-w-[940px]">
          <div role="rowgroup">
            <div role="row" className="grid border-b border-line px-3.5 py-2.5" style={{ gridTemplateColumns: COLS }}>
              {HEADERS.map((h) => (
                <Label key={h} role="columnheader">
                  {h}
                </Label>
              ))}
            </div>
          </div>
          <div role="rowgroup">
            {shown.map((s) => (
              <Row key={s.week} snapshot={s} isFrom={s.week === pair.from} isTo={s.week === pair.to} onPick={onPick} />
            ))}
          </div>
        </div>
      </div>
      {snapshots.length > FIRST_WEEKS ? (
        <div className="border-t border-line p-3">
          <Button variant="soft" size="lg" aria-expanded={all} onClick={() => setAll((v) => !v)}>
            {all ? "Show fewer weeks" : `Show all ${snapshots.length} weeks`}
          </Button>
        </div>
      ) : null}
    </Card>
  );
}

function Row({ snapshot: s, isFrom, isTo, onPick }) {
  const selected = isFrom || isTo;
  const goalsCount = Object.keys(s.goalReadings || {}).length;
  const kind = captureKind(s);
  const metric = (id, suffix = "") => {
    const v = metricValue(s, id);
    return v == null ? "—" : `${v}${suffix}`;
  };
  return (
    <div
      role="row"
      aria-current={selected ? "true" : undefined}
      onClick={() => onPick(s.week)}
      className={cn(
        "relative grid min-h-11 w-full cursor-pointer items-center border-t border-line px-3.5 text-left text-[13px] first:border-t-0",
        selected ? "bg-card-alt" : "hover:bg-card-alt",
      )}
      style={{ gridTemplateColumns: COLS }}
    >
      {selected ? (
        <span
          aria-hidden
          className={cn("absolute inset-y-1.5 left-0 w-[3px] rounded-[var(--radius-pill)]", isTo ? "bg-ink" : "bg-lav-text")}
        />
      ) : null}
      <span role="cell" className="flex items-center gap-2">
        <button
          type="button"
          aria-pressed={selected}
          aria-label={`Week ${s.week}, captured ${fullDate(s.capturedAt)}${isFrom ? ", the From week" : ""}${isTo ? ", the To week" : ""}`}
          onClick={(e) => {
            e.stopPropagation();
            onPick(s.week);
          }}
          className="min-h-11 whitespace-nowrap rounded-[var(--radius-md)] font-mono font-bold text-fg"
        >
          {s.week}
        </button>
        {selected ? <Badge tone={isTo ? "ink" : "lav"}>{isTo ? "To" : "From"}</Badge> : null}
      </span>
      <span role="cell" className="whitespace-nowrap">
        {kind.auto || kind.partial ? (
          <Badge tone={kind.partial ? "lav" : "sky"} title={kind.hint}>
            {kind.label}
          </Badge>
        ) : (
          <span title={kind.hint} className="text-muted-fg">
            {kind.label}
          </span>
        )}
      </span>
      <span role="cell" className="whitespace-nowrap text-muted-fg">
        {fullDate(s.capturedAt)}
      </span>
      <span role="cell" className="font-bold tabular-nums">{metric("merged")}</span>
      <span role="cell" className="font-bold tabular-nums">{metric("reviews")}</span>
      <span role="cell" className="tabular-nums">{metric("turnaround", "h")}</span>
      <span role="cell" className="tabular-nums">{metric("linkage", "%")}</span>
      <span role="cell" className="tabular-nums">{metric("rounds")}</span>
      <span role="cell" className="truncate text-muted-fg" title={s.note || undefined}>
        {s.note || "—"}
        {goalsCount > 0 ? <span className="ml-2">· {plural(goalsCount, "goal")}</span> : null}
      </span>
    </div>
  );
}
