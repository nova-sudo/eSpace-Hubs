"use client";

import { useState } from "react";
import Link from "next/link";
import { Button, Card } from "@/components/ui";
import { useHubLink } from "@/features/hubs";

/** Shown before "Show all": enough to start with, without pushing the plan away. */
const FIRST = 4;

/** Goals the plan can't include until their tracker says what each tier takes. */
export function NeedsLevels({ goals }) {
  const link = useHubLink();
  const [all, setAll] = useState(false);
  if (goals.length === 0) return null;
  const long = goals.length > FIRST + 1;
  const shown = long && !all ? goals.slice(0, FIRST) : goals;
  return (
    <Card data-fly="">
      <h2 className="text-[15px] font-bold leading-[1.3]">
        {goals.length === 1 ? "1 goal can't be planned yet" : `${goals.length} goals can't be planned yet`}
      </h2>
      <p className="mt-1 text-[13px] text-muted-fg">Their trackers don&apos;t say what each tier takes, so there is nothing to aim for.</p>
      <ul className="mt-3 grid gap-x-8 lg:grid-cols-2">
        {shown.map((g) => (
          <li key={g.goalId} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-t border-line py-3">
            <span className="min-w-0 break-words text-[14px] font-semibold">{g.title}</span>
            <Link href={link(`/goals/${encodeURIComponent(g.goalId)}`)} aria-label={`Set up levels for ${g.title}`} className="link-target text-[13px] font-bold text-fg underline">
              Set up levels
            </Link>
          </li>
        ))}
      </ul>
      {long ? (
        <Button variant="soft" size="sm" className="mt-2" aria-expanded={all} onClick={() => setAll((v) => !v)}>
          {all ? "Show fewer" : `Show all ${goals.length}`}
        </Button>
      ) : null}
    </Card>
  );
}
