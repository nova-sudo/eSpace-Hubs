"use client";

import { Card, SegmentedControl } from "@/components/ui";
import { TIER_LABELS } from "@/features/goal-tiers";

const LEAVE_OUT = "";

/** One card per goal: aim for a tier, or leave the goal out of the plan. */
export function ChooseTargets({ rows, choices, onChoose }) {
  return rows.map((row) => {
    const tier = choices[row.goalId] ?? LEAVE_OUT;
    const option = row.options.find((o) => o.tier === tier);
    const titleId = `plan-goal-${row.goalId}`;
    return (
      <Card key={row.goalId} data-fly="">
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <h3 id={titleId} className="min-w-0 break-words text-[15px] font-bold leading-[1.3]">{row.title}</h3>
          <span className="text-[12.5px] text-muted-fg">{row.current ? `Now ${TIER_LABELS[row.current].toLowerCase()}` : row.current === null ? "Not graded yet" : null}</span>
        </div>
        <SegmentedControl
          as="radiogroup"
          aria-labelledby={titleId}
          size="sm"
          onCard
          className="mt-3"
          options={[{ value: LEAVE_OUT, label: "Leave out" }, ...row.options.map((o) => ({ value: o.tier, label: TIER_LABELS[o.tier] }))]}
          value={tier}
          onChange={(value) => onChoose(row.goalId, value || null)}
        />
        <p aria-live="polite" className="mt-3 break-words text-[13px] leading-[1.5] text-muted-fg">
          {!option ? "Not in the plan." : option.criterion ?? "Already in your plan. This goal has reached it, or its tracker no longer describes it."}
        </p>
      </Card>
    );
  });
}
