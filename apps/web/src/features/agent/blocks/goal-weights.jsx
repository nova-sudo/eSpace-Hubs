"use client";

/** What each goal is worth, as one bar over the names. The list says everything the bar shows. */

import { Card } from "@/components/ui";
import { cn } from "@/lib/cn";
import { GoalLink } from "./goal-link";
import { PLAIN_FILL, TONES } from "./tones";

/** Narrower than this a part of the bar can't hold its number. */
const NAMED_FROM = 7;
/** On a narrow card only these can. */
const NAMED_ALWAYS = 18;

export function GoalWeights({ objectives, problem }) {
  const goals = objectives.flatMap((o) => o.goals).filter((g) => g.share > 0);
  const many = objectives.filter((o) => o.goals.length > 0).length > 1;
  return (
    <div className="@container">
      <Card padding={24}>
        <div aria-hidden="true" className="flex h-[64px] gap-[2px] overflow-hidden rounded-[var(--radius-md)]">
          {goals.map((g) => (
            <span
              key={g.id}
              title={`${g.title}: ${g.share}%, ${g.label}`}
              className={cn("flex min-w-[4px] items-end overflow-hidden p-2.5 text-[15px] font-extrabold leading-none tabular-nums", TONES[g.tone]?.fill ?? PLAIN_FILL)}
              style={{ flex: `${g.share} 1 0` }}
            >
              {g.share >= NAMED_FROM ? <span className={g.share < NAMED_ALWAYS ? "hidden @min-[560px]:inline" : undefined}>{g.share}%</span> : null}
            </span>
          ))}
        </div>
        {problem ? <p className="mt-3 text-[13px] font-semibold text-peach-text">{problem}</p> : null}
        <div className="mt-5 grid gap-x-8 gap-y-5 @min-[640px]:grid-cols-2">
          {objectives.filter((o) => o.goals.length > 0).map((o) => (
            <div key={o.id}>
              {many ? <h4 className="mb-1.5 text-[13px] font-bold">{o.title}</h4> : null}
              <ul>
                {[...o.goals].sort((a, b) => b.share - a.share).map((g) => (
                  <li key={g.id} className="flex items-baseline gap-3 border-t border-line py-2 text-[13.5px] first:border-0">
                    <span className="w-[44px] shrink-0 font-extrabold tabular-nums">{g.share}%</span>
                    <GoalLink id={g.id} className="min-w-0 flex-1 font-semibold leading-[1.4]">
                      {g.title}
                    </GoalLink>
                    <span className={cn("shrink-0 text-[12.5px] font-semibold", TONES[g.tone]?.text ?? "text-muted-fg")}>{g.label}</span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </Card>
    </div>
  );
}
