"use client";

/**
 * A goal's saved weeks as a line, brought onto the page by the agent. Every
 * number is a snapshot reading; the agent only picks the goal and the week to
 * point at.
 */

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import Link from "next/link";
import { Button, Card, Loader, PieceCard, PieceNote, useArrangement, usePieceLink } from "@/components/ui";
import { useGoalSpecs } from "@/features/goal-specs";
import { useGoals } from "@/features/goals";
import { useHubLink } from "@/features/hubs";
import { readingText, weekName } from "./compare-weeks";
import { TREND_H, trendGeometry } from "./trend-geometry";
import { emptyTrend, trendPoints, trendState } from "./trend-points";
import { useSnapshots } from "./use-snapshots";

const SOURCE = "From your snapshots";

/** `onGoal(goalId | null)` says which goal the drawn line belongs to, null while there is none. */
export function WeeklyTrendPiece({ goalId, markWeek, onGoal }) {
  const link = useHubLink();
  const { focus } = useArrangement();
  const { snapshots, fetched, error, retry } = useSnapshots();
  const { allGoals, fetched: goalsReady } = useGoals();
  const { getSpec, loading: specsLoading, fetched: specsReady } = useGoalSpecs();
  const goal = (allGoals?.l1s ?? []).flatMap((l1) => l1.l2s ?? []).find((g) => g.id === goalId);
  const spec = getSpec(goalId);
  const saved = snapshots?.length ?? 0;

  const state = trendState({ fetched, othersReady: goalsReady && (specsReady || !specsLoading), error, saved });
  const trend = state === "ready" && goal ? trendPoints({ snapshots, goalId, spec, markWeek }) : null;
  const empty = trend && emptyTrend(trend, saved);
  const drawn = Boolean(trend) && !empty;
  useEffect(() => onGoal?.(drawn ? goalId : null), [onGoal, drawn, goalId]);

  if (state !== "ready") {
    return (
      <PieceCard source={SOURCE}>
        {state === "failed" ? (
          <PieceNote action={<Button variant="soft" size="sm" onClick={() => void retry()}>Try again</Button>}>
            <span role="alert">Couldn&apos;t load your snapshots.</span>
          </PieceNote>
        ) : (
          <PieceNote><Loader label="Loading your snapshots" /></PieceNote>
        )}
      </PieceCard>
    );
  }
  if (!goal) {
    return (
      <PieceCard source={SOURCE}>
        <PieceNote>This goal is no longer there.</PieceNote>
      </PieceCard>
    );
  }
  if (empty) {
    return (
      <Card padding={20} role="group" aria-label="No weekly trend yet">
        <h2 className="text-[17px] font-extrabold leading-[1.3] tracking-[-0.01em]">No weekly trend yet</h2>
        <p className="mb-3 mt-1 text-[13.5px] leading-[1.5] text-muted-fg">{empty.text}</p>
        {empty.next === "goal" ? (
          <PageButton href={link(`/goals/${encodeURIComponent(goalId)}`)}>Open the goal</PageButton>
        ) : (
          <PageButton href={link("/snapshots")}>Go to Snapshots</PageButton>
        )}
      </Card>
    );
  }
  return (
    <PieceCard
      source={SOURCE}
      tone="mint"
      // Its goal's card beside it already says the name.
      title={focus.includes(goalId) ? "Week by week" : `${goal.title}, week by week`}
      action={
        <PageButton href={link("/snapshots")} aria-label="Open in Snapshots">
          <span>
            Open<span className="max-sm:hidden"> in Snapshots</span>
          </span>
        </PageButton>
      }
    >
      <Trend trend={trend} spec={spec} />
    </PieceCard>
  );
}

function PageButton({ href, ...props }) {
  const open = usePieceLink(href);
  return <Button as={Link} href={href} variant="soft" size="sm" onClick={open} {...props} />;
}

function Trend({ trend, spec }) {
  const box = useRef(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const el = box.current;
    const ro = new ResizeObserver(() => setWidth(el.clientWidth));
    ro.observe(el);
    setWidth(el.clientWidth);
    return () => ro.disconnect();
  }, []);

  const { points, target } = trend;
  const targetText = target ? readingText(target.value, spec) : null;
  const g = width > 0 ? trendGeometry({ points, target, targetText, width }) : null;
  const said = points.map((p) => `${weekName(p.week)}: ${p.text ?? "no reading"}`).join(", ");
  const restarts = points.filter((p) => p.restart);

  return (
    <div>
      <div ref={box} style={{ height: TREND_H }}>
        {g ? <Drawing g={g} width={width} label={`${target ? `Target ${targetText}. ` : ""}${said}`} /> : null}
      </div>
      {g?.explainShade ? <p className="mt-1 text-[12.5px] text-muted-fg">Shaded weeks have no reading.</p> : null}
      {restarts.map((p) => (
        <p key={p.week} className="mt-1 text-[12.5px] text-muted-fg">
          New {p.restart} in {p.week.split("-")[0]}: the count started over.
        </p>
      ))}
    </div>
  );
}

function Drawing({ g, width, label }) {
  const { target } = g;
  return (
    <svg width={width} height={TREND_H} role="img" aria-label={label} className="block" fontSize="12">
      {g.gaps.map((s) => (
        <g key={s.x} fill="var(--muted-fg)" fontSize="11.5" textAnchor="middle">
          <rect x={s.x} y={g.shade.y} width={s.w} height={g.shade.h} rx="10" fill="var(--card-alt)" />
          {s.named ? (
            <>
              <text x={s.middle} y={s.nameY[0]}>No</text>
              <text x={s.middle} y={s.nameY[1]}>reading</text>
            </>
          ) : null}
        </g>
      ))}
      {target ? (
        <>
          <line x1={target.x1} x2={target.x2} y1={target.y} y2={target.y} stroke="var(--muted-fg)" strokeOpacity="0.55" strokeWidth="1.5" />
          {target.lines.map((line, i) => (
            <text key={line} x={target.labelX} y={target.y + 4 + (i - (target.lines.length - 1) / 2) * 14} fill="var(--muted-fg)">
              {line}
            </text>
          ))}
        </>
      ) : null}
      <path d={g.line} fill="none" stroke="var(--ink)" strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" />
      {g.dots.map((d) => (
        <g key={d.week}>
          <circle cx={d.x} cy={d.y} r={d.marked ? 7 : 4} fill={d.marked ? "var(--spark-alert)" : "var(--ink)"} />
          {d.shown ? (
            <text
              x={d.x}
              y={d.labelY}
              textAnchor="middle"
              fontSize={d.marked ? 14 : 12}
              fontWeight="700"
              fill={d.marked ? "var(--peach-text)" : "var(--fg)"}
              // Keeps the number readable where the line runs close by.
              stroke="var(--card)"
              strokeWidth="4"
              paintOrder="stroke"
            >
              {d.text}
            </text>
          ) : null}
        </g>
      ))}
      {g.weeks.map((w) =>
        w.shown ? (
          <text key={w.x} x={w.x} y={g.weekY} textAnchor="middle" fontWeight={w.marked ? 700 : 500} fill={w.marked ? "var(--peach-text)" : "var(--muted-fg)"}>
            {w.text}
          </text>
        ) : null,
      )}
    </svg>
  );
}
