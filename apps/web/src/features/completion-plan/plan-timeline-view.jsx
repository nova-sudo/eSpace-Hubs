"use client";

import { useEffect, useRef, useState } from "react";
import { Badge, Card, Checkbox, LivingLogo } from "@/components/ui";
import { TIER_LABELS, tierTone } from "@/features/goal-tiers";
import { cn } from "@/lib/cn";
import { focusAfterTick } from "./plan-checklist";
import { movedLine } from "./move-action";
import { dayOf } from "./plan-editor";
import { buildTimeline, dayLabel, nextLine, progressBlocks, timelineSummary } from "./plan-timeline";
import { planCounts } from "./plan-view";

const rowId = (id) => `plan-tick-${id}`;
export const DONE_TOGGLE = "plan-done-toggle";
/** Rows that fly in; the rest of a long plan is off screen anyway. */
const FLYING = 20;

/**
 * The saved plan, to work through: a line from the past, through today, to the
 * end of the cycle. `move` is a date the agent suggests; `goals` already has it.
 */
export function PlanTimeline({ goals, move = null, hideDone, onTick }) {
  const [said, setSaid] = useState("");
  const focusNext = useRef(null);
  const today = dayOf();
  const rows = buildTimeline(goals, today, { hideDone });
  const summary = timelineSummary(goals, today);
  const visible = rows.flatMap((r) => r.actions.map((a) => a.id));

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
    }
    setSaid(`${a.title}: ${a.done ? "not done" : "done"}`);
    onTick(a.id, !a.done);
  };

  return (
    <>
      <p role="status" className="sr-only">{said}</p>
      <Card padding={0}>
        <ol aria-label="Your plan by date" className="px-3 pb-3.5 pt-2.5 sm:px-[22px]">
          {rows.map((r, i) => (
            <TimelineRow key={r.key} row={r} fly={i < FLYING}>
              {r.kind === "today" ? <TodayCard summary={summary} total={planCounts(goals).total} today={today} /> : null}
              {r.actions.length > 0 ? (
                <ul className="flex flex-wrap gap-2.5">
                  {r.actions.map((a) => (
                    <ActionCard key={a.id} action={a} today={today} next={summary.next?.id === a.id} move={move?.actionId === a.id ? move : null} onTick={() => tick(a)} />
                  ))}
                </ul>
              ) : r.kind === "end" ? (
                <p className="text-[13px] text-muted-fg">{hideDone ? "Nothing left to do on the last day." : "Nothing is due on the last day."}</p>
              ) : null}
            </TimelineRow>
          ))}
        </ol>
      </Card>
    </>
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

/** One action. The box is small, so the whole card ticks it. */
function ActionCard({ action: a, today, next, move, onTick }) {
  const late = a.group === "late";
  const card = useRef(null);
  const to = move?.to;
  useEffect(() => {
    if (to) card.current?.scrollIntoView({ block: "center" });
  }, [to]);
  return (
    <li
      ref={card}
      onClick={(e) => {
        if (!e.target.closest("[role=checkbox]")) onTick(); // the box ticks itself
      }}
      className="flex min-w-0 max-w-full flex-[1_1_250px] cursor-pointer items-center gap-3 rounded-[16px] bg-card px-3.5 py-3 transition-shadow duration-300 sm:max-w-[380px]"
      style={{ boxShadow: move ? "0 0 0 3px var(--spark-sky)" : next ? "0 0 0 2px var(--spark-peach)" : "0 0 0 1px var(--line)" }}
    >
      <Checkbox id={rowId(a.id)} checked={a.done} onChange={onTick} label={`${a.title}, ${a.goal}`} />
      <div className="min-w-0 flex-1">
        <div className={cn("break-words text-[14px] font-bold leading-[1.35] transition-colors", a.done && "text-muted-fg line-through")}>{a.title}</div>
        <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[12.5px] text-muted-fg">
          <Badge tone={tierTone(a.tier)} className="max-w-full whitespace-normal rounded-[12px]">
            <span className="min-w-0 break-words">{a.goal}</span>
          </Badge>
          {move && move.from !== undefined ? <Badge tone="sky">{movedLine(move.from, today)}</Badge> : null}
          {next ? <Badge tone="lemon">Do next</Badge> : null}
          {late ? <Badge tone="peach">Late</Badge> : null}
          <span className={cn("tabular-nums", late && "font-semibold text-peach-text")}>
            {TIER_LABELS[a.tier]}{a.due ? ` · By ${dayLabel(a.due, today)}` : ""}
          </span>
        </div>
      </div>
    </li>
  );
}
