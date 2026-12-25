"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { ChevronDown } from "lucide-react";
import { Badge, Card, Checkbox, LivingLogo } from "@/components/ui";
import { TIER_LABELS } from "@/features/goal-tiers";
import { useHubLink } from "@/features/hubs";
import { hasPieces } from "@/lib/arrangement";
import { cn } from "@/lib/cn";
import { focusAfterTick } from "./plan-checklist";
import { movedLine } from "./move-action";
import { ActionDate, dateButtonId } from "./action-date";
import { PlanAnswer } from "./plan-answer";
import { dayOf } from "./plan-editor";
import { answerTarget, besideNamed, foldRows, namedActions } from "./plan-fold";
import { buildTimeline, dayLabel, nextLine, progressBlocks, timelineSummary } from "./plan-timeline";
import { planCounts } from "./plan-view";
import { ACTION, useArrangedTimeline } from "./use-arranged-timeline";

const rowId = (id) => `plan-tick-${id}`;
export const DONE_TOGGLE = "plan-done-toggle";
/** Rows that fly in; the rest of a long plan is off screen anyway. */
const FLYING = 20;

/**
 * The saved plan, to work through: a line from the past, through today, to the
 * end of the cycle. `move` is a date the agent suggests; `goals` already has it,
 * `ghost` is the action on its old day, and `late` says the new day is after the
 * goal's own due date. While the agent's answer is about some of the actions
 * (`arrangement`), the time between them is folded away.
 */
export function PlanTimeline({ goals, arrangement, move = null, ghost = null, late = false, hideDone, onTick, onDate, savingDate }) {
  const [said, setSaid] = useState("");
  const focusNext = useRef(null);
  const today = dayOf();
  const rows = buildTimeline(goals, today, { hideDone, ghost });
  const { focus, actions, pieces } = arrangement;
  const beside = useMemo(() => pieces.filter((p) => p.kind !== "plan_action"), [pieces]);
  const answer = hasPieces(arrangement) ? JSON.stringify([focus, actions, pieces.map((p) => p.key)]) : "";
  // One of them that is ticked now stays in view, and doesn't fold away under the pointer.
  // eslint-disable-next-line react-hooks/exhaustive-deps -- what the answer was about when it came
  const atFirst = useMemo(() => namedActions(goals, arrangement), [answer]);
  const named = answer ? new Set([...atFirst, ...namedActions(goals, arrangement)]) : new Set();
  // Folds the person opened, for this answer: the next one folds afresh.
  const [opened, setOpened] = useState({ answer, keys: new Set() });
  const entries = foldRows(rows, named, opened.answer === answer ? opened.keys : new Set(), today);
  const root = useRef(null);
  // The pieces of the answer before this one.
  const known = useRef(new Set());
  useArrangedTimeline(root, { target: answerTarget({ move, focus, pieces, known: known.current, named, rows }), answer, move });
  useEffect(() => {
    known.current = new Set(pieces.map((p) => p.key));
  }, [pieces]);
  const summary = timelineSummary(goals, today);
  const visible = entries.flatMap((e) => (e.kind === "row" ? e.row.actions.map((a) => a.id) : []));

  useEffect(() => {
    if (!focusNext.current) return;
    document.getElementById(focusNext.current)?.focus({ preventScroll: true });
    focusNext.current = null;
  }, [goals]);

  const tick = (a) => {
    // With done actions hidden, a ticked one goes away and takes the focus with it.
    if (hideDone && !a.done && document.activeElement?.id === rowId(a.id)) {
      const next = focusAfterTick(visible, a.id);
      focusNext.current = next ? rowId(next) : DONE_TOGGLE;
    } else if (move?.actionId === a.id && document.activeElement?.id === rowId(a.id)) {
      // Its move is dropped, so its card is drawn anew on the old day.
      focusNext.current = rowId(a.id);
    }
    setSaid(`${a.title}: ${a.done ? "not done" : "done"}`);
    onTick(a.id, !a.done);
  };

  const setDate = (a, to) => {
    // Its card is drawn anew on the new day.
    focusNext.current = dateButtonId(a.id);
    setSaid(to ? `${a.title}: now due ${dayLabel(to, today)}` : `${a.title}: no date`);
    onDate(a.id, a.due ?? null, to);
  };

  const toggle = ({ open, rowKeys }) => {
    const keys = new Set(opened.answer === answer ? opened.keys : []);
    rowKeys.forEach((k) => (open ? keys.delete(k) : keys.add(k)));
    setOpened({ answer, keys });
  };

  const drawRow = (entry, fly, r = entry.row) => (
    <TimelineRow key={r.key} row={r} fly={fly}>
      {r.kind === "today" ? <TodayCard summary={summary} total={planCounts(goals).total} today={today} /> : null}
      {r.actions.length > 0 || r.ghost ? (
        <ul className="flex flex-wrap gap-2.5">
          {r.ghost ? <Ghost title={r.ghost.title} /> : null}
          {r.actions.map((a) => (
            <ActionCard
              key={a.id}
              action={a}
              today={today}
              next={summary.next?.id === a.id}
              dim={besideNamed(entry, a.id, named)}
              move={move?.actionId === a.id ? { ...move, late } : null}
              onTick={() => tick(a)}
              onDate={(to) => setDate(a, to)}
              savingDate={savingDate(a.id)}
            />
          ))}
        </ul>
      ) : r.kind === "end" ? (
        <p className="text-[13px] text-muted-fg">{hideDone ? "Nothing left to do on the last day." : "Nothing is due on the last day."}</p>
      ) : null}
    </TimelineRow>
  );

  return (
    <div ref={root} className="flex flex-col gap-4">
      <p role="status" className="sr-only">{said}</p>
      {focus.length > 0 || beside.length > 0 ? <PlanAnswer goals={goals} focus={focus} pieces={beside} /> : null}
      <Card padding={0}>
        <ol aria-label="Your plan by date" className="px-3 pb-3.5 pt-2.5 sm:px-[22px]">
          {entries.map((e, i) => (e.kind === "fold" ? <Fold key={e.key} fold={e} onToggle={() => toggle(e)} /> : drawRow(e, i < FLYING)))}
        </ol>
      </Card>
    </div>
  );
}

/** A stretch of the plan the answer isn't about, in one line that opens it. */
function Fold({ fold, onToggle }) {
  return (
    <li className="grid grid-cols-[18px_minmax(0,1fr)] gap-x-3 sm:grid-cols-[118px_18px_minmax(0,1fr)]">
      <span aria-hidden="true" className="relative col-start-1 sm:col-start-2">
        <span className={cn("absolute inset-y-0 left-[7px] w-[3px]", fold.past ? "bg-ink" : "bg-track")} />
      </span>
      <div className="col-start-2 min-w-0 py-1 sm:col-start-3">
        <button
          type="button"
          aria-expanded={fold.open}
          onClick={onToggle}
          className="flex min-h-11 w-full items-center justify-between gap-3 rounded-[14px] bg-card-alt px-3.5 py-2 text-left text-[13px] transition-opacity hover:opacity-80"
        >
          <span className={cn("min-w-0 tabular-nums", fold.late > 0 ? "font-semibold text-peach-text" : "text-muted-fg")}>{fold.line}</span>
          <span className="flex shrink-0 items-center gap-1 font-bold text-fg">
            {fold.open ? "Hide" : "Show"}
            <ChevronDown size={15} aria-hidden="true" className={cn("transition-transform motion-reduce:transition-none", fold.open && "rotate-180")} />
          </span>
        </button>
      </div>
    </li>
  );
}

/** Where a suggested move takes an action away from. The moved card says so in words. */
function Ghost({ title }) {
  return (
    <li aria-hidden="true" className="flex min-w-0 max-w-full flex-[1_1_300px] items-center rounded-[16px] px-3.5 py-3 text-[14px] text-muted-fg shadow-[0_0_0_1px_var(--line)]">
      <span className="min-w-0 break-words">{title}</span>
    </li>
  );
}

/** Date · rail · actions. On a phone the date sits above the actions. */
function TimelineRow({ row, fly, children }) {
  const past = row.kind === "past";
  const now = row.kind === "today";
  const dot = now ? "bg-[var(--spark-alert)]" : row.late > 0 ? "bg-peach-text" : past || row.done ? "bg-ink" : "bg-field-line";
  return (
    <li
      data-fly={fly ? "" : undefined}
      aria-current={now ? "date" : undefined}
      className="grid grid-cols-[18px_minmax(0,1fr)] gap-x-3 sm:grid-cols-[118px_18px_minmax(0,1fr)]"
    >
      <h2 className="col-start-2 flex items-baseline gap-2 pt-3 text-[14px] font-extrabold leading-[1.4] sm:col-start-1 sm:row-start-1 sm:block sm:py-3.5 sm:text-right">
        <span className={cn((past || row.done) && !row.late && "text-muted-fg")}>{row.label}</span>
        <span className="text-[12px] font-medium text-muted-fg sm:block">{row.note}</span>
      </h2>
      <span aria-hidden="true" className="relative col-start-1 row-span-2 row-start-1 sm:col-start-2 sm:row-span-1">
        <span className={cn("absolute inset-y-0 left-[7px] w-[3px]", past ? "bg-ink" : "bg-track")} />
        <span className={cn("absolute left-0 top-3.5 h-[17px] w-[17px] rounded-full ring-4 ring-card transition-colors sm:top-4", dot)} />
      </span>
      <div className="col-start-2 flex min-w-0 flex-col justify-center gap-2.5 py-2 sm:col-start-3 sm:row-start-1">{children}</div>
    </li>
  );
}

function TodayCard({ summary, total, today }) {
  const finished = summary.next === null;
  return (
    <div className="flex flex-wrap items-center gap-x-3.5 gap-y-3 rounded-[16px] bg-card-alt px-4 py-3">
      <LivingLogo size={36} />
      <div className="min-w-[180px] flex-[1.4]">
        <div className="text-[14px] font-extrabold tabular-nums">
          {finished ? "Your plan is finished" : `${summary.done} of ${total} ${total === 1 ? "action" : "actions"} done`}
        </div>
        <p className="break-words text-[13px] leading-[1.5] text-muted-fg">
          {finished
            ? "Every action is done. This doesn't change any grade: those still come from what you log on each goal and your manager's review."
            : nextLine(summary, today)}
        </p>
      </div>
      <div aria-hidden="true" className="flex h-3.5 min-w-[120px] flex-1 gap-1">
        {progressBlocks(summary.done, total).map((on, i) => (
          <span key={i} className={cn("min-w-0 flex-1 rounded-[5px] transition-colors duration-300", on ? "bg-ink" : "bg-track")} />
        ))}
      </div>
    </div>
  );
}

/** What isn't part of the card's own click: its box ticks itself, the rest does something else. */
const OWN_CLICK = "[role=checkbox], a, button, input, form";

/**
 * One action. The box is small, so the whole card ticks it. With the row to
 * itself the card is wide, and its date moves to the end of the line.
 * `dim`: only near what the answer is about.
 */
function ActionCard({ action: a, today, next, dim, move, onTick, onDate, savingDate }) {
  const link = useHubLink();
  const late = a.group === "late";
  return (
    <li
      {...{ [ACTION]: a.id }}
      onClick={(e) => {
        if (!e.target.closest(OWN_CLICK)) onTick();
      }}
      className="@container flex min-w-0 max-w-full flex-[1_1_300px] cursor-pointer items-center gap-3 rounded-[16px] bg-card px-3.5 py-3 transition-shadow duration-300"
      style={{ boxShadow: dim ? "none" : move ? "0 0 0 3px var(--spark-sky)" : next ? "0 0 0 2px var(--spark-peach)" : "0 0 0 1px var(--line)" }}
    >
      <Checkbox id={rowId(a.id)} checked={a.done} onChange={onTick} label={`${a.title}, ${a.goal}`} />
      <div className="flex min-w-0 flex-1 flex-col gap-x-5 gap-y-1 @[640px]:flex-row @[640px]:items-center @[640px]:justify-between">
        <div className="min-w-0">
          <div className={cn("break-words text-[14px] font-bold leading-[1.35] transition-colors", dim && "font-medium text-muted-fg", a.done && "text-muted-fg line-through")}>{a.title}</div>
          <p className="mt-0.5 flex flex-wrap items-baseline gap-x-3 text-[13px] leading-[1.5] text-muted-fg">
            <Link href={link(`/goals/${encodeURIComponent(a.goalId)}`)} className="link-target min-w-0 break-words underline decoration-[var(--field-line)] underline-offset-4 hover:text-fg">{a.goal}</Link>
            <span>Aiming for {TIER_LABELS[a.tier]}</span>
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5 text-[13px] text-muted-fg @[640px]:shrink-0 @[640px]:justify-end">
          {move && move.from !== undefined ? <Badge tone="sky">{movedLine(move.from, today)}</Badge> : null}
          {move?.late ? <Badge tone="lemon">After the goal&apos;s due date</Badge> : null}
          {next ? <Badge tone="lemon">Do next</Badge> : null}
          {late ? <Badge tone="peach">Late</Badge> : null}
          {a.done ? (
            a.due ? <span className="tabular-nums">By {dayLabel(a.due, today)}</span> : null
          ) : (
            <ActionDate action={a} today={today} late={late} saving={savingDate} onSave={onDate} />
          )}
        </div>
      </div>
    </li>
  );
}
