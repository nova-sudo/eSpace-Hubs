"use client";

import { Badge, Card } from "@/components/ui";
import { TIER_LABELS, tierTone } from "@/features/goal-tiers";
import { fullDate } from "@/lib/date";

/** The plan's actions under their goals, to read. */
export function PlanActions({ goals }) {
  return goals.map((g) => (
    <Card key={g.goalId}>
      <div className="flex items-start justify-between gap-4">
        <h2 className="min-w-0 break-words text-[15px] font-bold leading-[1.3]">{g.title}</h2>
        <Badge tone={tierTone(g.tier)} className="shrink-0">{TIER_LABELS[g.tier]}</Badge>
      </div>
      <ul className="mt-3">
        {g.actions.map((a) => (
          <li key={a.id} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-t border-line py-3 last:pb-0">
            <span className="min-w-0 break-words text-[14px]">{a.title}</span>
            <span className="text-[12.5px] tabular-nums text-muted-fg">
              {/* Midnight local time: a bare date would be read as UTC and can show the day before. */}
              {a.done ? "Done" : a.due ? `By ${fullDate(`${a.due}T00:00:00`)}` : "No date"}
            </span>
          </li>
        ))}
      </ul>
    </Card>
  ));
}
