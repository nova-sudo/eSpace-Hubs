"use client";

import { useState } from "react";
import { Badge, Button, Card, Label } from "@/components/ui";
import { cn } from "@/lib/cn";
import { fullDate, weekKey } from "@/lib/date";
import { fmtTarget, plural } from "@/lib/fmt";
import { captureKind, weekName } from "./compare-weeks";

const FIRST_ROWS = 10;
const COLS = {
  two: "md:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)_minmax(0,1.2fr)_minmax(0,1fr)]",
  one: "md:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]",
};
const TEXT_TONE = { 1: "text-mint-text", 0: "text-muted-fg", "-1": "text-peach-text" };
const BAR_TONE = { 1: "bg-mint-text", 0: "bg-muted-fg", "-1": "bg-peach-text" };

function WeekHead({ snapshot, withYear, className }) {
  const kind = captureKind(snapshot);
  return (
    <div role="columnheader" className={className}>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <h3 className="text-[20px] font-extrabold tracking-[-0.02em]">{weekName(snapshot.week, withYear)}</h3>
        <Badge tone={kind.partial ? "lav" : kind.auto ? "sky" : "mint"} title={kind.hint}>
          {kind.label}
        </Badge>
      </div>
      <div className="mt-0.5 text-[12.5px] leading-[1.4] text-muted-fg">
        {fullDate(snapshot.capturedAt)}. {kind.short}
        {snapshot.week === weekKey() ? " This week is still in progress." : ""}
      </div>
    </div>
  );
}

function Reading({ side, className }) {
  return (
    <span role="cell" className={cn("min-w-0", className)}>
      <Badge tone={side.tone} title={side.standing || undefined} className="max-w-full whitespace-normal text-left">
        {side.text}
        {side.standing ? <span className="sr-only">, {side.standing}</span> : null}
      </Badge>
    </span>
  );
}

function Change({ change }) {
  return (
    <span role="cell" className="col-span-2 flex min-w-0 items-center gap-2.5 md:col-span-1">
      <span aria-hidden="true" className="h-1.5 w-[72px] shrink-0 overflow-hidden rounded-full bg-track lg:w-[90px]">
        <span
          className={cn("block h-full rounded-full transition-[width] duration-500 motion-reduce:transition-none", BAR_TONE[change.dir])}
          style={{ width: `${change.share * 100}%` }}
        />
      </span>
      <span className={cn("text-[13px] font-bold", TEXT_TONE[change.dir])}>{change.text}</span>
    </span>
  );
}

function Row({ row, two }) {
  const target = fmtTarget(row.target);
  const sub = [row.parent, target ? `Target ${target}${row.cadence ? `, ${row.cadence}` : ""}` : null].filter(Boolean).join(" · ");
  return (
    <div
      data-fly
      role="row"
      className={cn("grid min-h-14 grid-cols-2 items-center gap-x-3.5 gap-y-2 border-t border-line py-2.5", two ? COLS.two : COLS.one)}
    >
      <span role="cell" className="col-span-2 min-w-0 md:col-span-1">
        <span className="block text-[14px] font-semibold leading-[1.35]">{row.title}</span>
        {sub ? <span className="block truncate text-[12px] text-muted-fg" title={sub}>{sub}</span> : null}
      </span>
      {two ? <Reading side={row.a} /> : null}
      {two ? <Reading side={row.b} className="md:order-last" /> : <Reading side={row.b} className="col-span-2 md:col-span-1" />}
      {two ? <Change change={row.change} /> : null}
    </div>
  );
}

/**
 * Every goal's reading in both weeks with what changed between them. With
 * `older` null it reads the one week alone. `footer` is the action row.
 */
export function GoalComparison({ older, newer, comparison, goalsError, onRetryGoals, footer }) {
  const [all, setAll] = useState(false);
  const [showApart, setShowApart] = useState(false);
  const two = Boolean(older);
  const withYear = two && older.week.slice(-4) !== newer.week.slice(-4);
  const { unread, removed } = comparison;
  // Goals without a number on both sides say nothing about change: folded.
  const rows = two ? comparison.rows.filter((r) => r.change.comparable) : comparison.rows;
  const apart = two ? comparison.rows.filter((r) => !r.change.comparable) : [];
  const shown = all ? rows : rows.slice(0, FIRST_ROWS);
  const left = [
    unread > 0
      ? `${plural(unread, "tracked goal")} ${unread === 1 ? "has" : "have"} no reading in ${two ? "either week" : "this week"}.`
      : null,
    removed > 0 ? `${plural(removed, "reading")} ${removed === 1 ? "belongs" : "belong"} to goals no longer in your list.` : null,
  ].filter(Boolean);

  return (
    // overflow-visible: the rows fly in from the logo, outside the card.
    <Card className="overflow-visible px-5 pb-4 pt-2">
      <div role="table" aria-label={two ? "Goal readings in both weeks" : "Goal readings"}>
        <div role="rowgroup">
          <div data-fly role="row" className={cn("grid grid-cols-2 items-start gap-x-3.5 gap-y-2 py-3", two ? COLS.two : COLS.one)}>
            <Label role="columnheader" className="hidden pt-1.5 md:block">Goal</Label>
            {two ? <WeekHead snapshot={older} withYear={withYear} /> : null}
            <WeekHead snapshot={newer} withYear={withYear} className={two ? "md:order-last" : "col-span-2 md:col-span-1"} />
            {two ? <Label role="columnheader" className="hidden pt-1.5 md:block">What changed</Label> : null}
          </div>
        </div>
        <div role="rowgroup">
          {goalsError ? null : [...shown, ...(showApart ? apart : [])].map((row) => <Row key={row.id} row={row} two={two} />)}
        </div>
      </div>

      {goalsError ? (
        <div role="alert" className="flex flex-wrap items-center gap-3 border-t border-line py-3 text-[13px] text-muted-fg">
          <span className="min-w-[200px] flex-1">Couldn&apos;t load your goals, so their readings can&apos;t be named here.</span>
          <Button variant="soft" size="lg" onClick={() => void onRetryGoals()}>Retry</Button>
        </div>
      ) : rows.length === 0 ? (
        <p className="border-t border-line py-4 text-[13px] text-muted-fg">
          {!two
            ? "This week holds no goal readings."
            : apart.length > 0
              ? "No goal can be compared between these two weeks."
              : "Neither week holds goal readings."}
        </p>
      ) : null}
      {!goalsError && (rows.length > FIRST_ROWS || apart.length > 0) ? (
        <div className="mb-2 mt-1 flex flex-wrap gap-2">
          {rows.length > FIRST_ROWS ? (
            <Button variant="soft" size="lg" aria-expanded={all} onClick={() => setAll((v) => !v)}>
              {all ? "Show fewer goals" : `Show all ${rows.length} goals`}
            </Button>
          ) : null}
          {apart.length > 0 ? (
            <Button variant="soft" size="lg" aria-expanded={showApart} onClick={() => setShowApart((v) => !v)}>
              {showApart ? "Hide" : "Show"} {plural(apart.length, "goal")} that can&apos;t be compared
            </Button>
          ) : null}
        </div>
      ) : null}
      {footer || (!goalsError && left.length > 0) ? (
        <div data-fly className="flex flex-col gap-3 border-t border-line pt-3.5 sm:flex-row sm:items-center">
          <span className="min-w-0 flex-1 text-[12.5px] leading-[1.45] text-muted-fg">{goalsError ? null : left.join(" ")}</span>
          {footer}
        </div>
      ) : null}
    </Card>
  );
}
