"use client";

import { useState } from "react";
import { Button, Card, Label, SegmentedControl } from "@/components/ui";
import { cn } from "@/lib/cn";
import { fullDate, shortDate, weekRangeFromLabel } from "@/lib/date";
import { plural } from "@/lib/fmt";
import { captureKind, weekName, weeksByYear } from "./compare-weeks";

/** Which side the next tapped week sets. Shown wherever weeks can be tapped. */
export function SideToggle({ pair, side, onSide, onCard = true }) {
  return (
    <SegmentedControl
      as="radiogroup"
      ariaLabel="Which week you are picking"
      onCard={onCard}
      className="[&>button]:min-h-11"
      options={[
        { value: "from", label: `From: ${weekName(pair.from).toLowerCase()}` },
        { value: "to", label: `To: ${weekName(pair.to).toLowerCase()}` },
      ]}
      value={side}
      onChange={onSide}
    />
  );
}

function savedSpan(snapshots) {
  const first = weekRangeFromLabel(snapshots[snapshots.length - 1]?.week);
  const last = weekRangeFromLabel(snapshots[0]?.week);
  if (!first || !last) return "";
  const end = new Date(last.start);
  end.setDate(end.getDate() + 4); // the work week ends on Thursday
  const day = first.start.getFullYear() === end.getFullYear() ? shortDate : fullDate;
  return `, ${day(first.start)} to ${day(end)}`;
}

/** Every saved week as a strip of buttons; the span between the two is lit. */
export function WeekPicker({ snapshots, pair, side, onSide, onPick }) {
  const [allYears, setAllYears] = useState(false);
  const years = weeksByYear(snapshots);
  const hasPick = (y) => y.snapshots.some((s) => s.week === pair.from || s.week === pair.to);
  // Long histories open on this year and whichever year is being compared.
  const shown = years.filter((y, i) => allYears || i === years.length - 1 || hasPick(y));
  const hidden = years.filter((y) => !shown.includes(y));
  const order = snapshots.map((s) => s.week);
  const newest = order.indexOf(pair.newer.week);
  const oldest = order.indexOf(pair.older.week);

  return (
    <Card data-fly className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <SideToggle pair={pair} side={side} onSide={onSide} />
        <span className="min-w-[180px] flex-1 text-[12.5px] text-muted-fg">
          Tap a week to set it. {plural(snapshots.length, "week")}
          {savedSpan(snapshots)}.
        </span>
        <span className="flex flex-wrap gap-x-3.5 gap-y-1 text-[12.5px] text-muted-fg">
          <span className="inline-flex items-center gap-1.5">
            <span aria-hidden="true" className="h-2.5 w-2.5 rounded-[3px] bg-ink" />
            Full week
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span aria-hidden="true" className="h-2.5 w-2.5 rounded-[3px] bg-lav-text" />
            Partial, some numbers unknown
          </span>
        </span>
      </div>
      {hidden.length > 0 ? (
        <Button variant="soft" size="lg" className="self-start" onClick={() => setAllYears(true)}>
          Show {hidden.map((y) => y.year).join(", ")} (
          {plural(hidden.reduce((n, y) => n + y.snapshots.length, 0), "week")})
        </Button>
      ) : null}
      {shown.map((y) => (
        <div key={y.year} role="group" aria-label={`Weeks of ${y.year}`}>
          {years.length > 1 ? <Label className="mb-1.5 block">{y.year}</Label> : null}
          <div className="grid grid-cols-[repeat(auto-fill,minmax(46px,1fr))] gap-[5px]">
            {y.snapshots.map((s) => {
              const i = order.indexOf(s.week);
              const isFrom = s.week === pair.from;
              const isTo = s.week === pair.to;
              const inSpan = i >= newest && i <= oldest;
              const { partial, label } = captureKind(s);
              return (
                <button
                  key={s.week}
                  type="button"
                  aria-pressed={isFrom || isTo}
                  aria-label={`${weekName(s.week, true)}, ${label}${isFrom ? ", the From week" : ""}${isTo ? ", the To week" : ""}`}
                  title={`${s.week} · ${label}`}
                  onClick={() => onPick(s.week)}
                  className={cn(
                    "relative min-h-11 rounded-[11px] text-[12px] font-bold tabular-nums transition-[background-color,color,transform] duration-200 motion-reduce:transition-none",
                    !inSpan ? "bg-card-alt text-muted-fg hover:text-fg" : partial ? "bg-lav text-lav-ink" : "bg-ink text-ink-on",
                    (isFrom || isTo) && "-translate-y-[3px] ring-2 ring-offset-2 ring-offset-card",
                    isTo ? "ring-ink" : isFrom ? "ring-lav-text" : null,
                  )}
                >
                  {weekName(s.week).replace("Week ", "")}
                  {partial && !inSpan ? (
                    <span aria-hidden="true" className="absolute bottom-1.5 left-1/2 h-1 w-1 -translate-x-1/2 rounded-full bg-lav-text" />
                  ) : null}
                </button>
              );
            })}
          </div>
        </div>
      ))}
    </Card>
  );
}
