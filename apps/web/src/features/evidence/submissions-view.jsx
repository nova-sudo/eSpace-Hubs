"use client";

/**
 * Submissions — the main Evidence view: one column per goal, side by side,
 * each with what was sent for its periods and when, the ones that need the
 * person first. Where they stack, the rest are folded. The counter on top is
 * also the filter. Data comes in as props (submissions-model.js); nothing
 * here fetches.
 */

import { Fragment, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Card, Select } from "@/components/ui";
import { cn } from "@/lib/cn";
import { GoalColumn } from "./goal-column";
import { GoalFold } from "./goal-fold";
import { SubmissionDialog } from "./submission-dialog";
import { GOAL_GROUPS, TIMING, countPeriods, goalColumns, periodDates, stripPeriods } from "./submissions-model";

/** Columns past this arrive with their neighbours, not on their own flight. */
const MAX_FLY = 18;

/** A short list is read whole. */
const MIN_TO_FOLD = 4;

const FOLDS = [
  { group: GOAL_GROUPS.DONE, label: "Up to date" },
  { group: GOAL_GROUPS.AUTO, label: "Read automatically" },
];

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export function SubmissionsView({ model, readings, objectives, goalHref, connectHref, starredIds, onStar }) {
  const [objectiveId, setObjectiveId] = useState("");
  const [show, setShow] = useState("all");
  // undefined: not touched yet, so the newest submission stands open.
  const [picked, setPicked] = useState(undefined);
  const [detailId, setDetailId] = useState(null);

  const rowById = useMemo(() => new Map(readings.filter((r) => r.level === "L2").map((r) => [r.goal.id, r])), [readings]);
  const goals = objectiveId ? model.goals.filter((g) => g.objectiveId === objectiveId) : model.goals;
  const columns = goalColumns(goals, show, (id) => ({ status: rowById.get(id)?.status?.status, verdict: rowById.get(id)?.target?.verdict })).filter((c) => rowById.has(c.goal.id));
  // Stacked cards only: a filter names its goals, so nothing folds then.
  const [unfolded, setUnfolded] = useState({});
  const folds = show === "all" && goals.length > MIN_TO_FOLD;
  const openId = picked === undefined ? columns[0]?.rows.find((p) => p.submission)?.id : picked;
  const detail = detailId ? model.goals.flatMap((g) => g.periods).find((p) => p.id === detailId) : null;
  const [scroller, wide] = useOverflowsX(columns.length);

  return (
    <div className="flex flex-col gap-4">
      <Counter goals={goals} show={show} onShow={setShow}>
        {objectives.length > 1 ? (
          <Select
            aria-label="Objective"
            value={objectiveId}
            onChange={(e) => setObjectiveId(e.target.value)}
            className="w-full sm:w-[220px]"
          >
            <option value="">All objectives</option>
            {objectives.map((o) => (
              <option key={o.id} value={o.id}>
                {o.title || "(untitled objective)"}
              </option>
            ))}
          </Select>
        ) : null}
      </Counter>

      {goals.length === 0 ? (
        <Card className="flex flex-col items-center gap-1.5 py-10 text-center">
          <h2 className="m-0 text-[17px] font-bold text-fg">No goals with a tracker under this objective yet.</h2>
          <p className="m-0 max-w-[52ch] text-[13.5px] leading-[1.5] text-muted-fg">
            Give a goal a tracker and its periods start to count as evidence.
          </p>
        </Card>
      ) : columns.length === 0 ? (
        <Card className="py-10 text-center text-[14px] font-semibold text-muted-fg">
          {show === "missing" ? "No period is missing a submission." : "Nothing submitted yet."}
        </Card>
      ) : (
        <div
          ref={scroller}
          role="group"
          aria-label="Goals"
          tabIndex={wide ? 0 : undefined}
          className={cn(
            "grid grid-cols-1 gap-3 sm:grid-cols-2 lg:flex lg:items-stretch",
            // The bleed keeps the cards' shadows and rings inside the scroller, and stops short of the agent's notes.
            wide && "lg:-mx-[var(--notes-gap,2.5rem)] lg:-mt-1 lg:overflow-x-auto lg:px-[var(--notes-gap,2.5rem)] lg:pb-5 lg:pt-1",
          )}
        >
          {columns.map(({ goal, rows, group }, i) => {
            const fold = folds && columns[i - 1]?.group !== group ? FOLDS.find((f) => f.group === group) : null;
            const folded = folds && group !== GOAL_GROUPS.ATTENTION && !unfolded[group];
            return (
              <Fragment key={goal.id}>
                {fold ? (
                  <GoalFold
                    label={fold.label}
                    count={columns.filter((c) => c.group === group).length}
                    open={!folded}
                    onToggle={() => setUnfolded((u) => ({ ...u, [group]: !u[group] }))}
                  />
                ) : null}
                <GoalColumn
                  row={rowById.get(goal.id)}
                  goal={goal}
                  rows={rows}
                  filtered={show !== "all"}
                  href={goalHref(goal.id)}
                  connectHref={connectHref}
                  openId={openId}
                  onOpen={setPicked}
                  onDetail={setDetailId}
                  starredIds={starredIds}
                  onStar={onStar}
                  fly={i < MAX_FLY && !folded}
                  className={folded ? "max-lg:hidden" : undefined}
                />
              </Fragment>
            );
          })}
        </div>
      )}

      <SubmissionDialog
        period={detail}
        goalTitle={detail ? (rowById.get(detail.goalId)?.goal.title ?? "") : ""}
        goalHref={detail ? goalHref(detail.goalId) : ""}
        starredIds={starredIds}
        onStar={onStar}
        onClose={() => setDetailId(null)}
      />
    </div>
  );
}

/**
 * Whether the columns are wider than the page. The row only becomes a scroller
 * then: a scroller clips, and would hide the columns flying in from the logo.
 */
function useOverflowsX(key) {
  const ref = useRef(null);
  const [over, setOver] = useState(false);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    const measure = () => setOver(el.scrollWidth > el.clientWidth + 1);
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [key]);
  return [ref, over];
}

const BAR = {
  [TIMING.IN_TIME]: ["bg-ink", "sent on time"],
  [TIMING.LATE]: ["bg-dim-fg", "sent late"],
  [TIMING.UNKNOWN]: ["bg-lav", "sent, time not recorded"],
  settled: ["bg-track", "nothing to report"],
  missing: ["bg-[var(--spark-alert)]", "nothing submitted"],
};
const barOf = (p) => BAR[p.submission?.timing ?? p.state] ?? BAR.missing;

/** "24 periods submitted of 25 due", one bar per period, and the counts that filter the columns. */
function Counter({ goals, show, onShow, children }) {
  const counts = countPeriods(goals.flatMap((g) => g.periods));
  const strip = stripPeriods(goals);
  const facts = [
    counts.inTime ? `${counts.inTime} sent on time` : null,
    counts.late ? `${counts.late} sent late` : null,
    counts.unknown ? `${counts.unknown} with no send time recorded` : null,
    counts.missing ? `${counts.missing} missing` : null,
    counts.settled ? `${counts.settled} marked nothing to report` : null,
  ].filter(Boolean);
  const filters = [
    { value: TIMING.IN_TIME, n: counts.inTime, label: `${counts.inTime} on time`, tone: "bg-mint text-mint-ink" },
    { value: TIMING.LATE, n: counts.late, label: `${counts.late} sent late`, tone: "bg-lemon text-lemon-ink" },
    {
      value: "missing",
      n: counts.missing,
      label: `${plural(counts.missing, "period")} with nothing`,
      tone: "bg-peach text-peach-ink",
    },
  ].filter((f) => f.n > 0 || f.value === show);
  return (
    <Card data-fly padding={14} className="flex flex-wrap items-center gap-x-4 gap-y-3 sm:px-[18px]">
      <div className="flex items-baseline gap-2">
        <span className="text-[26px] font-extrabold leading-none tracking-[-0.03em] tabular-nums text-fg">
          {counts.due ? counts.sentPeriods : "—"}
        </span>
        <span className="text-[14px] text-muted-fg">
          {counts.due ? `periods submitted of ${counts.due} due` : "Nothing was due yet"}
        </span>
      </div>
      {strip.length ? (
        <div
          role="img"
          aria-label={`The latest ${plural(strip.length, "period")}, oldest first: ${facts.join(", ")}.`}
          className="flex h-3.5 min-w-0 flex-1 basis-[200px] gap-[3px]"
        >
          {strip.map((p) => {
            const [colour, words] = barOf(p);
            return (
              <span
                key={p.id}
                title={`${p.label} (${periodDates(p)}), ${words}`}
                className={cn("min-w-0 flex-1 rounded-[4px]", colour)}
              />
            );
          })}
        </div>
      ) : null}
      {filters.length ? (
        <div role="group" aria-label="Filter by timing" className="flex flex-wrap gap-2">
          {filters.map((f) => (
            <button
              key={f.value}
              type="button"
              aria-pressed={show === f.value}
              onClick={() => onShow(show === f.value ? "all" : f.value)}
              className="group -my-2 inline-flex h-11 items-center"
            >
              <span
                className={cn(
                  "inline-flex h-7 items-center rounded-[var(--radius-pill)] px-3 text-[12px] font-bold group-hover:opacity-80",
                  f.tone,
                  show === f.value && "ring-2 ring-ink",
                )}
              >
                {f.label}
              </span>
            </button>
          ))}
        </div>
      ) : null}
      {children}
    </Card>
  );
}
