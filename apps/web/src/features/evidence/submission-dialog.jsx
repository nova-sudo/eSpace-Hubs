"use client";

/** One period in full: what was due, what was sent, its files, its timing, the work linked to it. */

import Link from "next/link";
import { Check, Circle, ExternalLink, Paperclip } from "lucide-react";
import { Button, Label } from "@/components/ui";
import { LinkedPrs, prEvidenceId, prEvidenceItem } from "@/features/github-links";
import { evidenceFileUrl } from "@/features/goal-widgets";
import { fullDate, shortDate } from "@/lib/date";
import { EvidenceDialog } from "./evidence-dialog";
import { PeriodBadge, timingLine } from "./submission-parts";
import { periodDates } from "./submissions-model";

const iso = (ts) => new Date(ts).toISOString();

export function SubmissionDialog({ period, goalTitle, goalHref, starredIds, onStar, onClose }) {
  if (!period) return null;
  const { submission: sent, files, work } = period;
  const heading = [period.label, period.title || goalTitle].filter(Boolean).join(" · ");
  const canFill = period.state === "missing" || period.state === "open";
  // A link to a pull request or issue that is already listed says it twice.
  const listed = new Set([...work.prs, ...work.issues].map((w) => w.url));
  const links = (sent?.links ?? []).filter((u) => !listed.has(u));
  const edited = sent?.submittedAt != null && sent.lastSavedAt - sent.submittedAt > 60_000;
  return (
    <EvidenceDialog open title={heading} onClose={onClose} wide>
      <div className="mt-2 flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto">
        <div className="flex flex-col gap-1.5">
          <div className="flex flex-wrap items-center gap-2 text-[12.5px] text-muted-fg">
            <PeriodBadge period={period} />
            {periodDates(period)}
          </div>
          <p className="m-0 text-[13.5px] leading-[1.5] text-fg">{timingLine(period)}</p>
          {edited ? <p className="m-0 text-[12.5px] text-muted-fg">Last edited {fullDate(iso(sent.lastSavedAt))}</p> : null}
          {sent?.fromGithub ? <p className="m-0 text-[12.5px] text-muted-fg">Logged from a closed GitHub issue.</p> : null}
          {period.title ? <p className="m-0 text-[12.5px] text-muted-fg">Goal: {goalTitle}</p> : null}
        </div>

        {period.due ? (
          <Block title="What was due">
            <p className="m-0 text-[13.5px] leading-[1.55] text-fg">{period.due}</p>
          </Block>
        ) : null}

        {sent ? (
          <Block title="What was sent">
            {sent.rows.length ? (
              <ul className="m-0 flex list-none flex-col gap-2 p-0">
                {sent.rows.map((r, i) => (
                  <SentRow key={i} r={r} />
                ))}
              </ul>
            ) : null}
            {sent.notes.map((n) => (
              <p key={n} className="m-0 mt-2 whitespace-pre-wrap break-words text-[13.5px] leading-[1.55] text-fg">{n}</p>
            ))}
            {!sent.rows.length && !sent.notes.length ? (
              <p className="m-0 text-[13.5px] text-muted-fg">{sent.summary}</p>
            ) : null}
          </Block>
        ) : null}

        <Block title={`Files (${files.length})`}>
          {files.length ? (
            <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
              {files.map((f) => (
                <li key={f.id}>
                  <a
                    href={evidenceFileUrl(f.id)}
                    className="flex min-h-[44px] items-center gap-2 rounded-[var(--radius-lg)] bg-card-alt px-3 text-[13px] font-semibold text-fg hover:underline"
                  >
                    <Paperclip size={14} className="shrink-0 text-muted-fg" aria-hidden="true" />
                    <span className="min-w-0 flex-1 truncate">{f.name}</span>
                    {f.uploadedAt ? <span className="shrink-0 text-[12px] font-normal text-muted-fg">Added {shortDate(f.uploadedAt)}</span> : null}
                  </a>
                </li>
              ))}
            </ul>
          ) : (
            <p className="m-0 text-[13px] text-muted-fg">No files attached.</p>
          )}
        </Block>

        {work.prs.length || work.issues.length || links.length ? (
          <Block title="Linked work">
            <LinkedPrs
              prs={work.prs}
              isStarred={(pr) => starredIds.has(prEvidenceId(pr))}
              onStar={(pr) => {
                const item = prEvidenceItem(pr);
                return item ? onStar(item) : undefined;
              }}
            />
            <ul className="m-0 mt-1.5 flex list-none flex-col gap-0.5 p-0">
              {work.issues.map((i) => (
                <OutLink key={i.url} href={i.url}>{`${i.repo}#${i.number}`}</OutLink>
              ))}
              {links.map((u) => (
                <OutLink key={u} href={u}>{u}</OutLink>
              ))}
            </ul>
          </Block>
        ) : null}
      </div>
      <div className="mt-4 flex flex-wrap justify-end gap-2.5">
        <Button as={Link} href={goalHref} size="lg" variant={canFill ? "ink" : "soft"}>
          {canFill ? "Fill this period" : "Open goal"}
        </Button>
        <Button size="lg" variant={canFill ? "soft" : "ink"} onClick={onClose}>
          Close
        </Button>
      </div>
    </EvidenceDialog>
  );
}

function Block({ title, children }) {
  return (
    <section>
      <Label as="h3" className="m-0 mb-2 block">{title}</Label>
      {children}
    </section>
  );
}

function SentRow({ r }) {
  const Mark = r.done ? Check : Circle;
  return (
    <li className="rounded-[var(--radius-lg)] bg-card-alt px-3 py-2.5 text-[13.5px] leading-[1.5]">
      <div className="flex items-start gap-2">
        {r.done !== null ? (
          <Mark size={14} className="mt-1 shrink-0 text-muted-fg" aria-label={r.done ? "Done" : "Not done"} />
        ) : null}
        <div className="min-w-0 flex-1">
          {r.label || r.team ? (
            <div className={r.done !== null ? "text-fg" : "text-[12.5px] text-muted-fg"}>
              {r.label}
              {r.team ? <span className="ml-1.5 text-[12px] text-muted-fg">Team plan</span> : null}
            </div>
          ) : null}
          {r.value ? <div className="whitespace-pre-wrap break-words text-fg">{r.value}</div> : null}
          {r.evidence ? <div className="whitespace-pre-wrap break-words text-[12.5px] text-muted-fg">{r.evidence}</div> : null}
        </div>
        {r.at ? <span className="shrink-0 text-[12px] text-muted-fg">{shortDate(iso(r.at))}</span> : null}
      </div>
    </li>
  );
}

function OutLink({ href, children }) {
  return (
    <li>
      <a
        href={href}
        target="_blank"
        rel="noreferrer noopener"
        className="link-target inline-flex max-w-full items-center gap-1.5 font-mono text-[12px] text-fg hover:underline"
      >
        <span className="truncate">{children}</span>
        <ExternalLink size={12} className="shrink-0" aria-hidden="true" />
      </a>
    </li>
  );
}
