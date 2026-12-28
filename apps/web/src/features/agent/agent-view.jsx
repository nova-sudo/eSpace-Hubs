"use client";

/**
 * A view the agent composed (`show_view`, apps/api/src/modules/agent/app-tools.ts).
 * It says what things mean; how they look is decided here.
 */

import { ChevronRight } from "lucide-react";
import { Badge, Card } from "@/components/ui";
import { cn } from "@/lib/cn";
import { GoalBoard } from "./blocks/goal-board";
import { GoalWeights } from "./blocks/goal-weights";
import { GoalYear } from "./blocks/goal-year";
import { ReviewWaits } from "./blocks/review-waits";
import { TeamGrid } from "./blocks/team-grid";
import { TONES } from "./blocks/tones";
import { Board, Callout, Grid, Timeline } from "./blocks/written";
import { CardFrame } from "./card-frame";
import { isLaidOut, spans } from "./view-layout";
import { ownTitle } from "./view-titles";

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

const LABELS = 6;

/**
 * Something over time, filled in by the server. One series, so the columns are
 * ink and the target is a named line. A shaded column is a period with nothing
 * saved, which isn't a zero.
 */
function Chart({ title, points, current, target, note }) {
  const known = points.filter((p) => p.value !== null);
  const max = Math.max(...known.map((p) => p.value), target?.value ?? 0, 1);
  const direct = points.length <= 12;
  const step = Math.ceil(points.length / LABELS);
  const last = points.length - 1;
  const newest = points.lastIndexOf(known.at(-1));
  const gaps = known.length < points.length;
  return (
    <figure className="m-0">
      {current ? (
        <div className="mb-4 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <p>
            <span className="text-[24px] font-extrabold leading-none tracking-[-0.02em] tabular-nums">{current.text}</span>{" "}
            <span className="text-[12.5px] text-muted-fg">in {current.at}</span>
          </p>
          {target ? (
            <p className="flex items-center gap-2 text-[12.5px] font-semibold text-muted-fg">
              <span aria-hidden="true" className="h-0.5 w-5 rounded-full bg-muted-fg" />
              {target.text}
            </p>
          ) : null}
        </div>
      ) : null}
      <div aria-hidden="true">
        {/* The room above is for the number on the tallest column. */}
        <div className="relative h-[170px] border-b border-line pt-5">
          <div className="relative flex h-full items-end gap-0.5">
            {points.map((p, i) => (
              <span key={i} title={`${p.label}: ${p.value === null ? "nothing saved" : p.value.toLocaleString()}`} className="group relative flex h-full min-w-0 flex-1 items-end justify-center">
                {p.value === null ? (
                  <span className="h-full w-full max-w-6 rounded-t-[4px] bg-track opacity-60" />
                ) : (
                  <>
                    <span
                      className="w-full max-w-6 rounded-t-[4px] bg-ink transition-opacity group-hover:opacity-70"
                      style={{ height: `${(p.value / max) * 100}%` }}
                    />
                    {direct || i === newest ? (
                      <span
                        className="absolute left-1/2 z-[1] mb-1 -translate-x-1/2 whitespace-nowrap rounded-[4px] bg-card px-1 text-[11.5px] font-bold leading-none tabular-nums"
                        style={{ bottom: `${(p.value / max) * 100}%` }}
                      >
                        {p.value.toLocaleString()}
                      </span>
                    ) : null}
                  </>
                )}
              </span>
            ))}
            {target ? (
              <span className="absolute inset-x-0 h-0.5 bg-muted-fg shadow-[0_0_0_1px_var(--card)]" style={{ bottom: `calc(${(target.value / max) * 100}% - 1px)` }} />
            ) : null}
          </div>
        </div>
        <div className="mt-1.5 flex gap-0.5">
          {points.map((p, i) => (
            <span key={i} className="flex h-4 min-w-0 flex-1 justify-center whitespace-nowrap text-[11.5px] text-muted-fg">
              {(last - i) % step === 0 ? p.label : ""}
            </span>
          ))}
        </div>
      </div>
      {gaps || note ? (
        <figcaption className="mt-2.5 text-[12.5px] text-muted-fg">{[gaps ? "Shaded: nothing saved." : null, note].filter(Boolean).join(" ")}</figcaption>
      ) : null}
      <table className="sr-only">
        <caption>{`${title ?? "Values over time"}${target ? `. ${target.text}` : ""}`}</caption>
        <tbody>
          {points.map((p, i) => (
            <tr key={i}>
              <th scope="row">{p.label}</th>
              <td>{p.value === null ? "Nothing saved" : p.value.toLocaleString()}</td>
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

/** Parts that go on a card of the view's. */
const ON_CARD = { metrics: Metrics, chart: Chart, table: Table, facts: Facts, list: List, grid: Grid, timeline: Timeline };
/** Parts that are cards themselves, or several. */
const OWN_CARD = { callout: Callout, board: Board, goal_board: GoalBoard, goal_year: GoalYear, goal_weights: GoalWeights, review_waits: ReviewWaits, team_grid: TeamGrid };

const SPANS = { 2: "@min-[820px]:col-span-2", 3: "@min-[820px]:col-span-3", 4: "@min-[820px]:col-span-4", 6: "@min-[820px]:col-span-6" };

/** One part of a laid-out view, with its own card. */
function Part({ block, id, viewTitle, onSay, disabled }) {
  const title = ownTitle(block.title, viewTitle);
  const Own = OWN_CARD[block.type];
  if (Own) {
    return (
      <>
        {/* The callout's title is what it says. */}
        {title && block.type !== "callout" ? <h3 className="mb-2.5 w-fit rounded-[8px] bg-bg text-[15px] font-bold">{title}</h3> : null}
        <Own {...block} id={id} onSay={onSay} disabled={disabled} />
      </>
    );
  }
  if (block.type === "card") {
    return (
      <>
        {title ? <h3 className="mb-2.5 w-fit rounded-[8px] bg-bg text-[15px] font-bold">{title}</h3> : null}
        <CardFrame id={id} content={block.content} onSay={onSay} />
      </>
    );
  }
  const Inner = ON_CARD[block.type];
  return Inner ? (
    <Card padding={24}>
      {title ? <h3 className="mb-3.5 text-[15px] font-bold">{title}</h3> : null}
      <Inner {...block} onSay={onSay} disabled={disabled} />
    </Card>
  ) : null;
}

/** Side by side on the page itself, under a headline that says what it shows. */
function LaidOut({ id, content, onSay, disabled }) {
  const columns = spans(content.blocks);
  return (
    <section aria-label={content.title} className="@container">
      <header className="mb-4 w-fit max-w-full rounded-[var(--radius-md)] bg-bg pr-3">
        <h2 className="text-balance text-[24px] font-extrabold leading-[1.2] tracking-[-0.02em] sm:text-[28px]">{content.title}</h2>
        {content.lead ? <p className="mt-1.5 max-w-[68ch] text-[14.5px] leading-[1.5] text-muted-fg">{content.lead}</p> : null}
      </header>
      <div className="grid grid-cols-1 items-start gap-4 @min-[820px]:grid-cols-6">
        {content.blocks.map((b, i) => (
          <div key={i} className={cn("min-w-0", SPANS[columns[i]])}>
            <Part block={b} id={`${id}:${i}`} viewTitle={content.title} onSay={onSay} disabled={disabled} />
          </div>
        ))}
      </div>
    </section>
  );
}

export function AgentView({ id, content, onSay, disabled }) {
  if (isLaidOut(content.blocks)) return <LaidOut id={id} content={content} onSay={onSay} disabled={disabled} />;
  return (
    <Card padding={24}>
      <h2 className="text-[18px] font-bold tracking-[-0.01em]">{content.title}</h2>
      {content.lead ? <p className="mt-1 max-w-[68ch] text-[13.5px] leading-[1.5] text-muted-fg">{content.lead}</p> : null}
      <div className="mt-4 flex flex-col gap-6">
        {content.blocks.map((b, i) => {
          const Block = ON_CARD[b.type];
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
