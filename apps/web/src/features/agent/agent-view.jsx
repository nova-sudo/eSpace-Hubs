"use client";

/**
 * A view the agent composed (`show_view`, apps/api/src/modules/agent/app-tools.ts).
 * It says what things mean; how they look is decided here.
 */

import { ChevronRight } from "lucide-react";
import { Badge, Card } from "@/components/ui";
import { getPieceRenderer } from "@/lib/arrangement";
import { cn } from "@/lib/cn";
import { Chart } from "./blocks/chart";
import { Explore } from "./blocks/explore";
import { GoalBoard } from "./blocks/goal-board";
import { GoalWeights } from "./blocks/goal-weights";
import { GoalYear } from "./blocks/goal-year";
import { ReviewWaits } from "./blocks/review-waits";
import { Table } from "./blocks/table";
import { TeamGrid } from "./blocks/team-grid";
import { TONES } from "./blocks/tones";
import { WhatIf } from "./blocks/what-if";
import { Board, Callout, Grid, Timeline } from "./blocks/written";
import { CardFrame } from "./card-frame";
import { PinButton } from "./pin-button";
import { useViewEdits } from "./use-view-edits";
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

/** Drawn by the manager hub's own component, which only the shell may know. */
function Deliverables({ userId, goalId, goalTitle }) {
  const Piece = getPieceRenderer();
  return Piece ? <Piece piece={{ kind: "deliverables", userId, goalId, goalTitle }} /> : null;
}

/** Parts that go on a card of the view's. */
const ON_CARD = { metrics: Metrics, chart: Chart, explore: Explore, what_if: WhatIf, table: Table, facts: Facts, list: List, grid: Grid, timeline: Timeline };
/** Parts that are cards themselves, or several. */
const OWN_CARD = { callout: Callout, board: Board, goal_board: GoalBoard, goal_year: GoalYear, goal_weights: GoalWeights, review_waits: ReviewWaits, team_grid: TeamGrid, deliverables: Deliverables };

const SPANS = { 2: "@min-[820px]:col-span-2", 3: "@min-[820px]:col-span-3", 4: "@min-[820px]:col-span-4", 6: "@min-[820px]:col-span-6" };

/** One part of a laid-out view, with its own card. */
function Part({ block, id, viewTitle, onSay, disabled, does }) {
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
      <Inner {...block} {...does} onSay={onSay} disabled={disabled} />
    </Card>
  ) : null;
}

/** Side by side on the page itself, under a headline that says what it shows. */
function LaidOut({ id, content, onSay, disabled, edits, actions }) {
  const columns = spans(content.blocks);
  return (
    <section aria-label={content.title} className="@container">
      <header className="mb-4 flex max-w-full flex-wrap items-start justify-between gap-x-4 gap-y-2">
        <div className="min-w-0 flex-1 basis-[200px]">
          <div className="w-fit max-w-full rounded-[var(--radius-md)] bg-bg pr-3">
            <h2 className="text-balance text-[24px] font-extrabold leading-[1.2] tracking-[-0.02em] sm:text-[28px]">{content.title}</h2>
            {content.lead ? <p className="mt-1.5 max-w-[68ch] text-[14.5px] leading-[1.5] text-muted-fg">{content.lead}</p> : null}
          </div>
        </div>
        {actions}
      </header>
      <div className="grid grid-cols-1 items-start gap-4 @min-[820px]:grid-cols-6">
        {content.blocks.map((b, i) => (
          <div key={i} className={cn("min-w-0", SPANS[columns[i]])}>
            <Part block={b} id={`${id}:${i}`} viewTitle={content.title} onSay={onSay} disabled={disabled} does={edits?.(b, i)} />
          </div>
        ))}
      </div>
    </section>
  );
}

/**
 * `onEdit(old, next)`: the person changed a chart in it, and whoever holds the
 * view keeps the new one. `actions` stands beside the title, in place of Pin.
 */
export function AgentView({ id, content, onSay, disabled, onEdit, actions = <PinButton content={content} /> }) {
  const edits = useViewEdits(content, onEdit);
  if (isLaidOut(content.blocks)) return <LaidOut id={id} content={content} onSay={onSay} disabled={disabled} edits={edits} actions={actions} />;
  return (
    <Card padding={24}>
      <div className="flex items-start justify-between gap-3">
        <h2 className="min-w-0 text-[18px] font-bold tracking-[-0.01em]">{content.title}</h2>
        {actions}
      </div>
      {content.lead ? <p className="mt-1 max-w-[68ch] text-[13.5px] leading-[1.5] text-muted-fg">{content.lead}</p> : null}
      <div className="mt-4 flex flex-col gap-6">
        {content.blocks.map((b, i) => {
          const Block = ON_CARD[b.type];
          const title = ownTitle(b.title, content.title);
          return Block ? (
            <section key={i}>
              {title ? <h3 className="mb-2.5 text-[13px] font-bold">{title}</h3> : null}
              <Block {...b} {...edits?.(b, i)} onSay={onSay} disabled={disabled} />
            </section>
          ) : null;
        })}
      </div>
    </Card>
  );
}
