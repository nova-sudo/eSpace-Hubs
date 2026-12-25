"use client";

/**
 * A view the agent composed (`show_view`, apps/api/src/modules/agent/app-tools.ts).
 * It says what things mean; how they look is decided here.
 */

import { ChevronRight } from "lucide-react";
import { Badge, Card } from "@/components/ui";
import { cn } from "@/lib/cn";
import { ownTitle } from "./view-titles";

const TONES = {
  good: { badge: "mint", text: "text-mint-text", word: "On pace" },
  info: { badge: "sky", text: "text-sky-text", word: "Note" },
  waiting: { badge: "lemon", text: "text-lemon-text", word: "Waiting" },
  behind: { badge: "peach", text: "text-peach-text", word: "Behind" },
};

function Metrics({ items }) {
  return (
    <dl className="grid grid-cols-[repeat(auto-fit,minmax(130px,1fr))] gap-x-5 gap-y-4">
      {items.map((m, i) => (
        <div key={i}>
          <dt className="text-[12px] font-semibold text-muted-fg">{m.label}</dt>
          <dd className={cn("mt-1 text-[30px] font-extrabold leading-none tracking-[-0.03em] tabular-nums", TONES[m.tone]?.text)}>
            {m.value}
          </dd>
          {m.note ? <dd className="mt-1.5 text-[12.5px] text-muted-fg">{m.note}</dd> : null}
        </div>
      ))}
    </dl>
  );
}

function Bars({ items, unit }) {
  const max = Math.max(...items.map((b) => b.value), 1);
  return (
    <ul className="flex flex-col gap-3">
      {items.map((b, i) => (
        <li key={i}>
          <div className="flex items-baseline justify-between gap-3 text-[13.5px]">
            <span className="min-w-0">{b.label}</span>
            <span className={cn("shrink-0 font-bold tabular-nums", TONES[b.tone]?.text)}>
              {b.value.toLocaleString()}
              {unit ? ` ${unit}` : ""}
            </span>
          </div>
          <div aria-hidden="true" className="mt-1.5 h-2 rounded-full bg-track">
            <div
              className={cn("h-full rounded-full", b.tone === "behind" ? "bg-peach-text" : "bg-ink")}
              style={{ width: `${(b.value / max) * 100}%` }}
            />
          </div>
        </li>
      ))}
    </ul>
  );
}

const LABELS = 6;

/** Something over time. One series, so the columns are ink; every value is on hover and in the table. */
function Chart({ title, points }) {
  const max = Math.max(...points.map((p) => p.value), 1);
  const direct = points.length <= 12;
  const step = Math.ceil(points.length / LABELS);
  const last = points.length - 1;
  return (
    <figure className="m-0">
      <div aria-hidden="true">
        <div className="flex h-[170px] items-end gap-0.5 border-b border-line">
          {points.map((p, i) => (
            <span key={i} title={`${p.label}: ${p.value.toLocaleString()}`} className="group flex h-full min-w-0 flex-1 flex-col items-center justify-end">
              {direct || i === last ? (
                <span className="mb-1 whitespace-nowrap text-[11.5px] font-bold leading-none tabular-nums">{p.value.toLocaleString()}</span>
              ) : null}
              {p.value > 0 ? (
                <span
                  className="min-h-0.5 w-full max-w-6 rounded-t-[4px] bg-ink transition-opacity group-hover:opacity-70"
                  style={{ height: `${(p.value / max) * 100}%` }}
                />
              ) : null}
            </span>
          ))}
        </div>
        <div className="mt-1.5 flex gap-0.5">
          {points.map((p, i) => (
            <span key={i} className="flex h-4 min-w-0 flex-1 justify-center whitespace-nowrap text-[11.5px] text-muted-fg">
              {(last - i) % step === 0 ? p.label : ""}
            </span>
          ))}
        </div>
      </div>
      <table className="sr-only">
        <caption>{title ?? "Values over time"}</caption>
        <tbody>
          {points.map((p, i) => (
            <tr key={i}>
              <th scope="row">{p.label}</th>
              <td>{p.value.toLocaleString()}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </figure>
  );
}

function Table({ columns, rows }) {
  return (
    <div className="-mx-6 overflow-x-auto px-6" tabIndex={0} role="group" aria-label="Table">
      <table className="w-full text-left text-[13.5px]">
        <thead>
          <tr>
            {columns.map((c, i) => (
              <th key={i} scope="col" className="pb-2 pr-4 text-[12px] font-semibold text-muted-fg last:pr-0">
                {c}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i} className="border-t border-line">
              {columns.map((_, j) => (
                <td key={j} className={cn("py-2.5 pr-4 align-top last:pr-0", j === 0 && "font-semibold")}>
                  {r[j] ?? ""}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Facts({ items }) {
  return (
    <dl className="flex flex-col">
      {items.map((f, i) => (
        <div key={i} className="flex flex-wrap justify-between gap-x-4 gap-y-0.5 border-t border-line py-2.5 text-[13.5px] first:border-0">
          <dt className="text-muted-fg">{f.label}</dt>
          <dd className="font-semibold">{f.value}</dd>
        </div>
      ))}
    </dl>
  );
}

function List({ items, onSay, disabled }) {
  return (
    <ul className="flex flex-col">
      {items.map((it, i) => {
        const tone = TONES[it.tone];
        const row = (
          <>
            <span className="min-w-0 flex-1">
              <span className="block text-[14.5px] font-bold">{it.title}</span>
              {it.detail ? <span className="mt-0.5 block text-[13px] text-muted-fg">{it.detail}</span> : null}
            </span>
            {tone ? <Badge tone={tone.badge}>{tone.word}</Badge> : null}
          </>
        );
        return (
          <li key={i} className="border-t border-line first:border-0">
            {it.ask ? (
              <button
                type="button"
                disabled={disabled}
                onClick={() => onSay(it.ask)}
                className="flex min-h-11 w-full items-center gap-3 rounded-[var(--radius-md)] py-2.5 text-left hover:opacity-80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink"
              >
                {row}
                <ChevronRight size={16} aria-hidden="true" className="shrink-0 text-muted-fg" />
              </button>
            ) : (
              <div className="flex min-h-11 items-center gap-3 py-2.5">{row}</div>
            )}
          </li>
        );
      })}
    </ul>
  );
}

const BLOCKS = { metrics: Metrics, bars: Bars, chart: Chart, table: Table, facts: Facts, list: List };

export function AgentView({ content, onSay, disabled }) {
  return (
    <Card padding={24}>
      <h2 className="text-[18px] font-bold tracking-[-0.01em]">{content.title}</h2>
      <div className="mt-4 flex flex-col gap-6">
        {content.blocks.map((b, i) => {
          const Block = BLOCKS[b.type];
          const title = ownTitle(b.title, content.title);
          return Block ? (
            <section key={i}>
              {title ? <h3 className="mb-2.5 text-[13px] font-bold">{title}</h3> : null}
              <Block {...b} onSay={onSay} disabled={disabled} />
            </section>
          ) : null;
        })}
      </div>
    </Card>
  );
}
