"use client";

import { useEffect, useRef, useState } from "react";
import { ChevronDown } from "lucide-react";
import { Card, Checkbox } from "@/components/ui";
import { TIER_LABELS } from "@/features/goal-tiers";
import { cn } from "@/lib/cn";
import { fullDate } from "@/lib/date";
import { focusAfterTick, groupActions } from "./plan-checklist";
import { dayOf } from "./plan-editor";

const rowId = (id) => `plan-tick-${id}`;
const DONE_TOGGLE = "plan-done-toggle";
const DONE_LIST = "plan-done-list";

/** The saved plan, to work through. */
export function PlanChecklist({ goals, onTick }) {
  const [showDone, setShowDone] = useState(false);
  const [said, setSaid] = useState("");
  const focusNext = useRef(null);
  const groups = groupActions(goals, dayOf());
  const finished = groups.every((g) => g.key === "done");
  const visible = groups.filter((g) => g.key !== "done" || showDone).flatMap((g) => g.actions.map((a) => a.id));

  useEffect(() => {
    if (!focusNext.current) return;
    document.getElementById(focusNext.current)?.focus({ preventScroll: true });
    focusNext.current = null;
  }, [goals]);

  const tick = (a) => {
    if (document.activeElement?.id === rowId(a.id)) {
      const next = focusAfterTick(visible, a.id);
      focusNext.current = next ? rowId(next) : DONE_TOGGLE;
    }
    setSaid(`${a.title}: ${a.done ? "not done" : "done"}`);
    onTick(a.id, !a.done);
  };

  return (
    <>
      <p role="status" className="sr-only">{said}</p>
      {finished ? (
        <Card padding={24} className="text-center">
          <h2 className="text-[15px] font-bold">Your plan is finished</h2>
          <p className="mx-auto mt-2 max-w-[420px] text-[13px] leading-[1.5] text-muted-fg">
            Every action is done. This doesn&apos;t change any grade: those still come from what you log on each goal and your manager&apos;s review.
          </p>
        </Card>
      ) : null}
      {groups.map((g) => (
        <Card key={g.key}>
          <h2 className="text-[15px] font-bold leading-[1.3]">
            {g.key === "done" ? (
              <button
                id={DONE_TOGGLE}
                type="button"
                aria-expanded={showDone}
                aria-controls={DONE_LIST}
                onClick={() => setShowDone((v) => !v)}
                className="flex w-full items-center justify-between gap-4 text-left"
              >
                <GroupTitle group={g} />
                <ChevronDown size={16} aria-hidden="true" className={cn("shrink-0 text-muted-fg", showDone && "rotate-180")} />
              </button>
            ) : (
              <GroupTitle group={g} />
            )}
          </h2>
          {g.key !== "done" || showDone ? (
            <ul id={g.key === "done" ? DONE_LIST : undefined} className="mt-3">
              {g.actions.map((a) => (
                <li key={a.id} className="flex items-start gap-3 border-t border-line py-3 last:pb-0">
                  <span className="mt-0.5 inline-flex">
                    <Checkbox id={rowId(a.id)} checked={a.done} onChange={() => tick(a)} label={`${a.title}, ${a.goal}`} />
                  </span>
                  {/* The box is small; the text next to it ticks too. */}
                  <div onClick={() => tick(a)} className="flex min-w-0 flex-1 cursor-pointer flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                    <div className="min-w-0">
                      <div className={cn("break-words text-[14px] leading-[1.4]", a.done && "text-muted-fg")}>{a.title}</div>
                      <div className="mt-0.5 break-words text-[12.5px] text-muted-fg">{a.goal} · {TIER_LABELS[a.tier]}</div>
                    </div>
                    {a.due ? (
                      <span className={cn("text-[12.5px] tabular-nums", g.key === "late" ? "font-semibold text-peach-text" : "text-muted-fg")}>
                        {/* Midnight local time: a bare date would be read as UTC and can show the day before. */}
                        By {fullDate(`${a.due}T00:00:00`)}
                      </span>
                    ) : null}
                  </div>
                </li>
              ))}
            </ul>
          ) : null}
        </Card>
      ))}
    </>
  );
}

function GroupTitle({ group }) {
  return (
    <span>
      {group.label} <span className="font-semibold tabular-nums text-muted-fg">{group.actions.length}</span>
    </span>
  );
}
