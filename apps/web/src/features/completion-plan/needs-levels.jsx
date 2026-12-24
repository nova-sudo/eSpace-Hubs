"use client";

import Link from "next/link";
import { Card } from "@/components/ui";
import { useHubLink } from "@/features/hubs";

/** Goals the plan can't include until their tracker says what each tier takes. */
export function NeedsLevels({ goals }) {
  const link = useHubLink();
  if (goals.length === 0) return null;
  return (
    <Card data-fly="">
      <h2 className="text-[15px] font-bold leading-[1.3]">Need a tracker with levels</h2>
      <p className="mt-1 text-[13px] text-muted-fg">Until then there is no tier to plan towards.</p>
      <ul className="mt-3 grid gap-x-8 lg:grid-cols-2">
        {goals.map((g) => (
          <li key={g.goalId} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-t border-line py-3">
            <span className="min-w-0 break-words text-[14px] font-semibold">{g.title}</span>
            <Link href={link(`/goals?goal=${encodeURIComponent(g.goalId)}`)} aria-label={`Set up a tracker for ${g.title}`} className="link-target text-[13px] font-bold text-fg underline">
              Set up tracker
            </Link>
          </li>
        ))}
      </ul>
    </Card>
  );
}
