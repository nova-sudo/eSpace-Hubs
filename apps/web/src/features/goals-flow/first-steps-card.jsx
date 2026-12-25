"use client";

/** A new user's first steps (first-steps.js): what is done, and the next thing to do. */

import Link from "next/link";
import { Check, X } from "lucide-react";
import { Button, Card, IconButton } from "@/components/ui";
import { cn } from "@/lib/cn";
import { useTodoTarget } from "./use-home-todo";

const VERB = { goals: "Add goals", trackers: "Set up", tools: "Connect", entry: "Log it" };

/** The steps in a row across the top of Home, or `stacked` in a card of their own. */
export function FirstSteps({ steps, stacked = false }) {
  const next = steps.find((s) => !s.done && s.to)?.key;
  return (
    <ol className={cn("grid w-full gap-x-6 gap-y-3 text-left", !stacked && "[grid-template-columns:repeat(auto-fit,minmax(min(100%,210px),1fr))]")}>
      {steps.map((s, i) => (
        <Step key={s.key} step={s} n={i + 1} next={s.key === next} />
      ))}
    </ol>
  );
}

function Step({ step: s, n, next }) {
  return (
    <li className="flex min-w-0 items-start gap-2.5" aria-current={next ? "step" : undefined}>
      <span
        aria-hidden="true"
        className={cn("grid h-6 w-6 shrink-0 place-items-center rounded-full text-[12px] font-bold", s.done ? "bg-mint text-mint-ink" : next ? "bg-ink text-ink-on" : "bg-card-alt text-muted-fg")}
      >
        {s.done ? <Check size={13} /> : n}
      </span>
      <div className="min-w-0 flex-1">
        <p className={cn("text-[13.5px] font-bold leading-[1.75]", s.done ? "text-muted-fg" : "text-fg")}>
          {s.title}
          {s.done ? <span className="sr-only">, done</span> : null}
        </p>
        {s.done ? null : <p className="text-[12.5px] leading-[1.45] text-muted-fg">{s.detail}</p>}
      </div>
      {s.done || !s.to ? null : <Go step={s} next={next} />}
    </li>
  );
}

function Go({ step: s, next }) {
  const target = useTodoTarget()(s.to);
  return (
    <Button {...(target.href ? { as: Link } : { type: "button" })} {...target} size="sm" variant={next ? "ink" : "soft"} className="shrink-0 pointer-coarse:h-11" aria-label={`${s.to.proposals ? "Review" : VERB[s.key]}: ${s.title}`}>
      {s.to.proposals ? "Review" : VERB[s.key]}
    </Button>
  );
}

export function FirstStepsCard({ steps, onHide }) {
  const done = steps.filter((s) => s.done).length;
  return (
    <Card data-fly="" padding={16}>
      <div className="mb-2 flex items-center justify-between gap-3">
        <h2 className="text-[14px] font-extrabold text-fg">
          Get set up <span className="font-medium tabular-nums text-muted-fg">{done} of {steps.length} done</span>
        </h2>
        {onHide ? (
          <IconButton label="Hide these steps" onCard onClick={onHide}><X size={15} aria-hidden="true" /></IconButton>
        ) : null}
      </div>
      <FirstSteps steps={steps} />
    </Card>
  );
}
