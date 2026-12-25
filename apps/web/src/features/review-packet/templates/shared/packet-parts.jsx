"use client";

/** The parts every packet template shares, so all four say the same things. */

import { Badge, Card, Label } from "@/components/ui";
import { TIER_LABELS } from "@/features/goal-tiers";
import { cn } from "@/lib/cn";
import { dayLabel } from "../../packet-format";
import { elapsedWindows, WINDOW_WORD, classifyWindow, windowTint } from "./window-state";

/** The person's own words, line breaks kept. A preview shows the start of it. */
export function PacketSummary({ text, preview = false, className }) {
  if (!text) return null;
  return (
    <section className={cn("flex flex-col gap-1.5", className)}>
      <h2 className="m-0 text-[15px] font-bold text-fg">Summary</h2>
      <p
        className={cn(
          "m-0 max-w-[70ch] whitespace-pre-line break-words text-[14px] leading-[1.6] text-fg",
          preview && "line-clamp-4",
        )}
      >
        {text}
      </p>
    </section>
  );
}

/** Proof the person picked by hand. */
export function StarredProof({ items, preview = false, className }) {
  if (!items?.length) return null;
  const shown = preview ? items.slice(0, 2) : items;
  return (
    <section className={cn("flex flex-col gap-2", className)}>
      <h2 className="m-0 text-[15px] font-bold text-fg">Starred proof</h2>
      <ul className="m-0 flex list-none flex-col gap-2 p-0">
        {shown.map((s, i) => (
          <li key={`${s.ref}-${i}`} className="text-[13px] leading-[1.45] text-fg">
            <div className="flex flex-wrap items-baseline gap-x-2">
              {s.ref ? <span className="font-mono text-[12px] font-bold text-muted-fg">{s.ref}</span> : null}
              <span className="min-w-0 break-words font-semibold">{s.title || "(untitled)"}</span>
              {s.date ? <span className="text-[12px] text-muted-fg">{s.date}</span> : null}
            </div>
            {s.impact ? <p className="m-0 mt-0.5 max-w-[70ch] break-words text-muted-fg">{s.impact}</p> : null}
          </li>
        ))}
      </ul>
      {items.length > shown.length ? <Label>and {items.length - shown.length} more</Label> : null}
    </section>
  );
}

/** Goals with no tracker: listed, never scored. */
export function NotYetTracked({ items }) {
  if (!items?.length) return null;
  return (
    <section className="flex flex-col gap-2">
      <h2 className="m-0 text-[15px] font-bold text-fg">Not yet tracked</h2>
      <ul className="m-0 flex list-none flex-col gap-1 p-0">
        {items.map((u) => (
          <li key={u.id} className="flex flex-wrap items-center gap-x-2 text-[13px] text-muted-fg">
            <span className="break-words">{u.title}</span>
            {u.l1Title ? <Badge>{u.l1Title}</Badge> : null}
          </li>
        ))}
      </ul>
    </section>
  );
}

/**
 * A goal's facts: its reading and target, then its logging status and, apart
 * from it, where the number stands. "Up to date" never stands in for a target.
 */
export function GoalFacts({ goal, className }) {
  const reading = goal.reading == null || goal.reading === "" ? null : String(goal.reading);
  const target = goal.target == null || goal.target === "" ? null : String(goal.target);
  const result = goal.targetResult;
  return (
    <div className={cn("mt-0.5 flex flex-col gap-0.5 break-words text-[12.5px] leading-[1.45] text-muted-fg", className)}>
      {reading || target ? (
        <p className="m-0">
          {reading ?? "No reading"}
          {target ? <> · target {target}</> : null}
        </p>
      ) : null}
      {goal.statusLabel ? (
        <p className="m-0">{[goal.statusLabel, goal.statusReason].filter(Boolean).join(" · ")}</p>
      ) : null}
      {result ? (
        <p className="m-0 mt-1 flex flex-wrap items-center gap-x-2 gap-y-1">
          <Badge tone={result.tone}>{result.label}</Badge>
          {result.line ? <span>{result.line}</span> : null}
        </p>
      ) : null}
    </div>
  );
}

/** Dated proof logged against a goal. */
export function EvidenceList({ items, className }) {
  if (!items?.length) return null;
  return (
    <ul className={cn("m-0 flex list-none flex-col gap-1.5 p-0", className)}>
      {items.map((e, i) => (
        <li key={`${e.at}-${i}`} className="flex gap-2 text-[12.5px] leading-[1.45] text-fg">
          <span className="w-[46px] shrink-0 text-muted-fg">{dayLabel(e.at)}</span>
          <span className="min-w-0 break-words">
            {e.link ? (
              <a href={e.link} target="_blank" rel="noreferrer" className="underline underline-offset-2">
                {e.text || e.link}
              </a>
            ) : (
              e.text
            )}
          </span>
        </li>
      ))}
    </ul>
  );
}

export function EvidenceDetails({ items }) {
  if (!items?.length) return null;
  return (
    <details>
      <summary className="cursor-pointer select-none text-[12px] font-semibold text-muted-fg">Evidence ({items.length})</summary>
      <EvidenceList items={items} className="mt-2" />
    </details>
  );
}

/** A goal's own periods so far, oldest first. Periods still to come aren't drawn. */
export function PeriodStrip({ windows }) {
  const list = elapsedWindows(windows);
  if (!list.length) return null;
  return (
    <ul aria-label="Periods" className="m-0 flex list-none flex-wrap gap-1.5 p-0">
      {list.map((w) => {
        const tint = windowTint(w.state);
        const tier = w.verdict?.tier ?? w.verdict ?? null;
        const words = [WINDOW_WORD[classifyWindow(w.state)], tier ? (TIER_LABELS[tier] ?? tier) : null].filter(Boolean).join(", ");
        return (
          <li
            key={w.key}
            title={`${w.label || w.key}: ${words}`}
            className={cn("rounded-[var(--radius-md)] px-2 py-1 text-[11.5px] font-semibold tabular-nums", tint.bg, tint.text)}
          >
            {w.label || w.key}
            <span className="sr-only">: {words}</span>
          </li>
        );
      })}
    </ul>
  );
}

/** Summary and starred proof as one card, for the templates that open on the goals. */
export function PacketIntro({ payload, preview }) {
  if (!payload.summary) return null;
  return (
    <Card>
      <PacketSummary text={payload.summary} preview={preview} />
    </Card>
  );
}

export function PacketOutro({ payload, preview }) {
  const untracked = preview ? [] : payload.untracked;
  if (!payload.starred.length && !untracked.length) return null;
  return (
    <Card className="flex flex-col gap-6">
      <StarredProof items={payload.starred} preview={preview} />
      <NotYetTracked items={untracked} />
    </Card>
  );
}

/** Nothing at all was sent. A packet that left its goals out isn't this. */
export function EmptyPacket() {
  return <Card className="text-[14px] text-muted-fg">There is nothing in this packet yet.</Card>;
}
