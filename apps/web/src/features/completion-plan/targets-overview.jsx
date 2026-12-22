"use client";

import { Badge, Card } from "@/components/ui";
import { TIER_LABELS, tierTone } from "@/features/goal-tiers";

/** What each goal can still aim for, and what every tier takes. */
export function TargetsOverview({ candidates }) {
  return (
    <>
      <h2 className="text-[18px] font-bold tracking-[-0.01em]">Where each goal can end</h2>
      {candidates.map((c) => (
        <Card key={c.goalId}>
          <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
            <h3 className="min-w-0 break-words text-[15px] font-bold leading-[1.3]">{c.title}</h3>
            <span className="text-[12.5px] text-muted-fg">{c.current ? `Now ${TIER_LABELS[c.current].toLowerCase()}` : "Not graded yet"}</span>
          </div>
          <ul className="mt-3">
            {c.targets.map((t) => (
              <li key={t.tier} className="flex flex-col items-start gap-2 border-t border-line py-3 last:pb-0 sm:flex-row sm:gap-4">
                <Badge tone={tierTone(t.tier)} className="shrink-0">{TIER_LABELS[t.tier]}</Badge>
                <span className="min-w-0 break-words text-[13px] leading-[1.5]">{t.criterion}</span>
              </li>
            ))}
          </ul>
        </Card>
      ))}
    </>
  );
}
