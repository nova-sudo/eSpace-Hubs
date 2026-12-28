"use client";

/** Parts whose words and values the agent wrote: a callout, a board, a grid and a timeline. */

import { ChevronRight } from "lucide-react";
import { Badge, Button, Card } from "@/components/ui";
import { cn } from "@/lib/cn";
import { FOCUS, PLAIN_FILL, TONES } from "./tones";

/** A row that says something to the agent when pressed, or just a row. */
function Row({ ask, onSay, disabled, className, children }) {
  if (!ask) return <div className={className}>{children}</div>;
  return (
    <button type="button" disabled={disabled} onClick={() => onSay(ask)} className={cn("w-full rounded-[var(--radius-md)] text-left hover:opacity-80", FOCUS, className)}>
      {children}
      <ChevronRight size={16} aria-hidden="true" className="mt-0.5 shrink-0 text-muted-fg" />
    </button>
  );
}

export function Callout({ title, detail, tone, when, actions = [], onSay, disabled }) {
  return (
    <Card padding={24}>
      {when ? (
        <Badge tone={TONES[tone]?.badge ?? "neutral"} className="mb-3">
          {when}
        </Badge>
      ) : null}
      <h3 className="text-balance text-[21px] font-extrabold leading-[1.25] tracking-[-0.015em]">{title}</h3>
      {detail ? <p className="mt-2 max-w-[60ch] text-[14px] leading-[1.55] text-muted-fg">{detail}</p> : null}
      {actions.length ? (
        <div className="mt-5 flex flex-wrap gap-2">
          {actions.map((a, i) => (
            <Button key={i} size="sm" variant={i === 0 ? "ink" : "soft"} className="max-sm:h-[44px]" disabled={disabled} onClick={() => onSay(a.ask)}>
              {a.label}
            </Button>
          ))}
        </div>
      ) : null}
    </Card>
  );
}

const COLUMNS = { 2: "@min-[480px]:grid-cols-2", 3: "@min-[680px]:grid-cols-3", 4: "@min-[480px]:grid-cols-2 @min-[900px]:grid-cols-4" };

export function Board({ columns, onSay, disabled }) {
  return (
    <div className="@container">
      <div className={cn("grid grid-cols-1 items-start gap-4", COLUMNS[columns.length])}>
        {columns.map((c, i) => (
          <Card key={i} padding={20}>
            <h4 className="text-[16px] font-extrabold leading-tight tracking-[-0.01em]">{c.title}</h4>
            {c.note ? <p className="mt-0.5 text-[12.5px] text-muted-fg">{c.note}</p> : null}
            <ul className="mt-3">
              {c.items.map((it, j) => (
                <li key={j} className="border-t border-line first:border-0">
                  <Row ask={it.ask} onSay={onSay} disabled={disabled} className="flex items-start gap-3 py-3">
                    <span className="min-w-0 flex-1">
                      <span className="block text-[14px] font-bold leading-[1.35]">{it.title}</span>
                      {it.value ? <span className={cn("mt-1 block text-[21px] font-extrabold leading-tight tracking-[-0.02em] tabular-nums", TONES[it.tone]?.text)}>{it.value}</span> : null}
                      {it.detail ? <span className="mt-1 block text-[13px] leading-[1.45] text-muted-fg">{it.detail}</span> : null}
                      {it.tone && !it.value ? <Badge tone={TONES[it.tone].badge} className="mt-2">{TONES[it.tone].word}</Badge> : null}
                    </span>
                  </Row>
                </li>
              ))}
              {c.items.length === 0 ? <li className="py-2 text-[13px] text-muted-fg">Nothing here</li> : null}
            </ul>
          </Card>
        ))}
      </div>
    </div>
  );
}

export function Grid({ title, columns, rows }) {
  return (
    <div className="-mx-6 overflow-x-auto px-6 pb-1" tabIndex={0} role="group" aria-label={title ?? "Grid"}>
      <table className="w-full border-separate border-spacing-[3px] text-left" style={{ minWidth: 130 + columns.length * 46 }}>
        <thead>
          <tr>
            <td />
            {columns.map((c, i) => (
              <th key={i} scope="col" className="pb-1 text-center text-[11.5px] font-semibold text-muted-fg">
                {c}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>
              <th scope="row" className="min-w-[130px] pr-3 text-[13px] font-semibold leading-[1.3]">{r.label}</th>
              {columns.map((_, j) => {
                const c = r.cells[j];
                const tone = TONES[c?.tone];
                return (
                  <td key={j} title={c?.detail} className={cn("h-9 rounded-[8px] px-1 text-center text-[12px] font-bold tabular-nums", tone?.fill ?? PLAIN_FILL)}>
                    {c?.text}
                    {tone || c?.detail ? <span className="sr-only"> {[tone?.word, c.detail].filter(Boolean).join(", ")}</span> : null}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function Timeline({ items, onSay, disabled }) {
  return (
    <ol>
      {items.map((it, i) => (
        <li key={i} className="relative pl-7">
          {i < items.length - 1 ? <span aria-hidden="true" className="absolute bottom-[-14px] left-[5px] top-[24px] w-[2px] bg-track opacity-60" /> : null}
          <span
            aria-hidden="true"
            className={cn("absolute left-0 top-[14px] h-3 w-3 rounded-full", TONES[it.tone]?.fill ?? "bg-track")}
            style={it.tone ? { boxShadow: `inset 0 0 0 1.5px var(--${TONES[it.tone].badge}-text)` } : undefined}
          />
          <Row ask={it.ask} onSay={onSay} disabled={disabled} className="flex items-start gap-3 py-2.5">
            <span className="min-w-0 flex-1">
              <span className={cn("block text-[12.5px] font-bold", TONES[it.tone]?.text ?? "text-muted-fg")}>{it.when}</span>
              <span className="mt-0.5 block text-[14px] font-bold leading-[1.4]">{it.title}</span>
              {it.detail ? <span className="mt-0.5 block text-[13px] leading-[1.45] text-muted-fg">{it.detail}</span> : null}
            </span>
          </Row>
        </li>
      ))}
    </ol>
  );
}
