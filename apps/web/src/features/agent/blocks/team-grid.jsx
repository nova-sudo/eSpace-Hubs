"use client";

/** A manager's people: each one's goals as blocks sized by weight, coloured by grade, and what waits on the manager. */

import Link from "next/link";
import { Avatar, Button, Card, usePieceLink } from "@/components/ui";
import { useHubLink } from "@/features/hubs";
import { cn } from "@/lib/cn";
import { PLAIN_FILL } from "./tones";

const TIER = {
  not_achieved: "bg-peach text-peach-ink",
  achieved: "bg-mint text-mint-ink",
  over_achieved: "bg-sky text-sky-ink",
  role_model: "bg-lav text-lav-ink",
};

function Person({ person }) {
  const href = useHubLink()(`/employees/${person.id}`);
  const open = usePieceLink(href);
  const weighed = person.goals.some((g) => g.share > 0);
  return (
    <li className="grid items-center gap-x-5 gap-y-3 border-t border-line py-4 first:border-0 first:pt-0 last:pb-0 @min-[760px]:grid-cols-[180px_minmax(0,1fr)_190px]">
      <div className="flex min-w-0 items-center gap-3">
        <Avatar name={person.name} size={36} />
        <div className="min-w-0">
          <h4 className="truncate text-[14px] font-bold">{person.name}</h4>
          {person.role ? <p className="truncate text-[12.5px] text-muted-fg">{person.role}</p> : null}
        </div>
      </div>
      {person.goals.length ? (
        <ul className="flex h-[48px] gap-[2px] overflow-hidden rounded-[var(--radius-md)]">
          {person.goals.map((g) => (
            <li
              key={g.id}
              title={`${g.title}: ${g.label}${weighed ? `, ${g.share}%` : ""}`}
              className={cn("flex min-w-[6px] flex-col justify-center overflow-hidden px-2 text-[11.5px] leading-[1.3]", TIER[g.tier] ?? PLAIN_FILL)}
              style={{ flex: `${weighed ? g.share : 1} 1 0` }}
            >
              <span className="truncate font-bold">{g.title}</span>
              <span className="truncate">{g.label}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-[13px] text-muted-fg">No goals yet</p>
      )}
      <div className="flex items-center justify-between gap-3">
        <p className={cn("text-[13px] leading-[1.4]", person.waiting.length ? "font-semibold text-peach-text" : "text-muted-fg")}>
          {person.waiting.length ? person.waiting.join(", ") : "Nothing waits on you"}
        </p>
        <Button as={Link} href={href} onClick={open} size="sm" variant="soft" className="max-sm:h-[44px]" aria-label={`Open ${person.name}`}>
          Open
        </Button>
      </div>
    </li>
  );
}

export function TeamGrid({ people }) {
  return (
    <div className="@container">
      <Card padding={24}>
        <ul>
          {people.map((p) => (
            <Person key={p.id} person={p} />
          ))}
        </ul>
      </Card>
    </div>
  );
}
