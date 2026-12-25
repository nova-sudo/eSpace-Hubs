"use client";

/** The check before a packet is frozen, drawn from `submitChecks`. It never blocks. */

import Link from "next/link";
import { Check } from "lucide-react";

const LINK = "link-target text-left font-bold text-inherit underline underline-offset-2";

/**
 * @param {Array} checks
 * @param {object} hrefs     where each `fix.to` leads
 * @param {(goalId: string) => string} goalHref
 * @param {() => void} onWrite  back to the document, for the summary and the switches
 */
export function SubmitChecklist({ checks, hrefs, goalHref, onWrite }) {
  const done = checks.filter((c) => c.ok);
  const open = checks.filter((c) => !c.ok);
  return (
    <div className="mt-4 flex flex-col gap-2">
      {open.length ? (
        <ul aria-label="Worth fixing first" className="m-0 flex list-none flex-col gap-2 p-0">
          {open.map((c) => (
            <li key={c.id} className="rounded-[var(--radius-lg)] bg-lemon px-3.5 py-3 text-[13px] leading-[1.5] text-lemon-ink">
              {c.text}{" "}
              {c.fix ? (
                c.fix.to === "summary" ? (
                  <button type="button" onClick={onWrite} className={LINK}>
                    {c.fix.label}
                  </button>
                ) : (
                  <Link href={hrefs[c.fix.to]} className={LINK}>
                    {c.fix.label}
                  </Link>
                )
              ) : null}
              {c.goals?.length ? (
                <ul className="m-0 mt-1.5 flex list-none flex-col gap-1 p-0">
                  {c.goals.map((g) => (
                    <li key={g.id}>
                      <Link href={goalHref(g.id)} className={LINK}>
                        {g.title}
                      </Link>
                    </li>
                  ))}
                  {c.more ? <li>and {c.more} more</li> : null}
                </ul>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
      {done.length ? (
        <ul aria-label="Ready" className="m-0 flex list-none flex-col gap-1.5 p-0 text-[13px] text-fg">
          {done.map((c) => (
            <li key={c.id} className="flex items-start gap-2">
              <Check size={15} strokeWidth={2.5} className="mt-0.5 shrink-0 text-mint-text" aria-hidden="true" />
              {c.text}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
