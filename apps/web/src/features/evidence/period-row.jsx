"use client";

/**
 * One period in a goal's column: its label, what it was, when it arrived.
 * Opens in place on what was due and what was sent; "Full detail" opens the
 * dialog with every field. Presentation only.
 */

import { useId } from "react";
import Link from "next/link";
import { Paperclip, Star } from "lucide-react";
import { Button } from "@/components/ui";
import { cn } from "@/lib/cn";
import { evidenceFileUrl } from "@/features/goal-widgets";
import { prEvidenceId, prEvidenceItem } from "@/features/github-links";
import { PeriodBadge, dueDay, timingLine } from "./submission-parts";
import { periodDates } from "./submissions-model";

/** The merged pull requests of a period: what can be starred as proof. */
export const starrable = (period) => period.work.prs.filter((pr) => pr.state === "merged" && prEvidenceId(pr));

export function PeriodRow({ period, open, onToggle, onDetail, goalHref, starredIds, onStar, className }) {
  const panelId = useId();
  const { submission: sent, files, work } = period;
  const missing = period.state === "missing";
  const waiting = missing || period.state === "open";
  const prs = starrable(period);
  const starred = prs.length > 0 && prs.every((pr) => starredIds.has(prEvidenceId(pr)));
  const title =
    period.title ||
    sent?.summary ||
    (missing ? "Nothing submitted" : waiting ? "Nothing yet" : period.state === "settled" ? "Nothing to report" : periodDates(period));
  const facts = [
    periodDates(period) !== title ? periodDates(period) : null,
    files.length ? `${files.length} ${files.length === 1 ? "file" : "files"}` : null,
    period.state === "open" && period.deadline ? `due ${dueDay(period.deadline)}` : null,
  ].filter(Boolean);

  function toggleStar() {
    for (const pr of prs) if (starredIds.has(prEvidenceId(pr)) === starred) void onStar(prEvidenceItem(pr));
  }

  return (
    <li
      className={cn(
        "shrink-0 rounded-[var(--radius-lg)] transition-shadow",
        missing ? "bg-peach text-peach-ink" : "bg-card-alt text-fg",
        open && "ring-2 ring-ink",
        className,
      )}
    >
      <div className="flex items-center">
        <button
          type="button"
          aria-expanded={open}
          aria-controls={panelId}
          onClick={onToggle}
          className="flex min-h-[52px] min-w-0 flex-1 items-center gap-2.5 rounded-[var(--radius-lg)] px-3 py-2 text-left"
        >
          {period.label ? (
            <span className={cn("min-w-[34px] shrink-0 font-mono text-[12px]", !missing && "text-muted-fg")}>{period.label}</span>
          ) : null}
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[13.5px] font-bold">{title}</span>
            {facts.length ? (
              <span className={cn("block truncate text-[12px]", !missing && "text-muted-fg")}>{facts.join(", ")}</span>
            ) : null}
          </span>
          <PeriodBadge period={period} short />
        </button>
        {prs.length ? (
          <button
            type="button"
            aria-pressed={starred}
            aria-label={`Star the work linked to ${period.label || title} as proof`}
            title={prs.map((pr) => `!${pr.number}`).join(", ")}
            onClick={toggleStar}
            className="grid h-11 w-11 shrink-0 place-items-center rounded-full hover:bg-card"
          >
            <Star
              size={17}
              aria-hidden="true"
              className={cn("transition-transform", starred ? "fill-lemon-text text-lemon-text" : "scale-[.85] fill-none text-muted-fg")}
            />
          </button>
        ) : null}
      </div>
      <div
        id={panelId}
        inert={!open}
        className={cn(
          "grid transition-[grid-template-rows] duration-300 ease-out motion-reduce:transition-none",
          open ? "grid-rows-[1fr]" : "grid-rows-[0fr]",
        )}
      >
        <div className="min-h-0 overflow-hidden">
          <div className="flex flex-col gap-2 px-3 pb-3 pt-0.5">
            {period.due ? (
              <Part title="What was due" plain={missing}>
                <p className="m-0 line-clamp-3 break-words text-[13.5px] font-bold">{period.due}</p>
              </Part>
            ) : null}
            {sent ? (
              <Part title="What was submitted">
                <p className="m-0 line-clamp-5 break-words text-[13.5px] leading-[1.5]">{sent.summary}</p>
              </Part>
            ) : null}
            <p className={cn("m-0 text-[12px] leading-[1.5]", !missing && "text-muted-fg")}>{timingLine(period)}</p>
            {files.length ? (
              <div className="flex flex-wrap gap-1.5">
                {files.map((f) => (
                  <a
                    key={f.id}
                    href={evidenceFileUrl(f.id)}
                    className="inline-flex min-h-8 max-w-full items-center gap-1.5 rounded-[var(--radius-lg)] bg-card px-2.5 text-[12.5px] font-semibold text-fg hover:underline"
                  >
                    <Paperclip size={12} className="shrink-0 text-muted-fg" aria-hidden="true" />
                    <span className="truncate">{f.name}</span>
                  </a>
                ))}
              </div>
            ) : null}
            <LinkedRefs work={work} />
            <div className="flex flex-wrap gap-2 pt-0.5">
              {waiting ? (
                <Button as={Link} href={goalHref} size="lg" variant="soft" className="bg-card text-fg">
                  Fill this period
                </Button>
              ) : null}
              <Button size="lg" variant="soft" className="bg-card text-fg" onClick={onDetail}>
                Full detail
              </Button>
            </div>
          </div>
        </div>
      </div>
    </li>
  );
}

function Part({ title, plain, children }) {
  return (
    <div>
      <div className={cn("text-[12px] font-bold", !plain && "text-muted-fg")}>{title}</div>
      {children}
    </div>
  );
}

/** "Linked work !302 !303 #51": secondary, one quiet line. */
function LinkedRefs({ work }) {
  const refs = [
    ...work.prs.map((p) => ({ url: p.url, text: `!${p.number}`, title: p.title })),
    ...work.issues.map((i) => ({ url: i.url, text: `#${i.number}`, title: `${i.repo}#${i.number}` })),
  ];
  if (!refs.length) return null;
  return (
    <p className="m-0 flex flex-wrap items-center gap-x-2 text-[12px]">
      Linked work
      {refs.map((r) => (
        <a key={r.url} href={r.url} title={r.title} target="_blank" rel="noreferrer noopener" className="link-target font-mono hover:underline">
          {r.text}
        </a>
      ))}
    </p>
  );
}
