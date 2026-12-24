"use client";

/**
 * A goal's saved weeks as a line, brought onto the page by the agent. Every
 * number is a snapshot reading; the agent only picks the goal and the week to
 * point at.
 */

import Link from "next/link";
import { Button, Loader, PieceCard, PieceNote, usePieceLink } from "@/components/ui";
import { useGoalSpecs } from "@/features/goal-specs";
import { useGoals } from "@/features/goals";
import { useHubLink } from "@/features/hubs";
import { plural } from "@/lib/fmt";
import { readingText, weekName } from "./compare-weeks";
import { trendPoints, trendState } from "./trend-points";
import { useSnapshots } from "./use-snapshots";

const SOURCE = "From your snapshots";
const W = 640;
const H = 210;
const LEFT = 34;
const RIGHT = 34;
const TOP = 34;
const BOTTOM = 150;

export function WeeklyTrendPiece({ goalId, markWeek }) {
  const href = useHubLink()("/snapshots");
  const openSnapshots = usePieceLink(href);
  const { snapshots, fetched, error, retry } = useSnapshots();
  const { allGoals, fetched: goalsReady } = useGoals();
  const { getSpec, loading: specsLoading, fetched: specsReady } = useGoalSpecs();
  const goal = (allGoals?.l1s ?? []).flatMap((l1) => l1.l2s ?? []).find((g) => g.id === goalId);
  const spec = getSpec(goalId);

  const state = trendState({ fetched, othersReady: goalsReady && (specsReady || !specsLoading), error, saved: snapshots?.length ?? 0 });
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

  const trend = trendPoints({ snapshots, goalId, spec, markWeek });
  return (
    <PieceCard
      source={SOURCE}
      tone="mint"
      title={`${goal.title}, week by week`}
      action={
        <Button as={Link} href={href} variant="soft" size="sm" onClick={openSnapshots}>
          Open in Snapshots
        </Button>
      }
    >
      {trend.readings < 2 ? (
        <PieceNote>
          {trend.readings === 0 ? "No weeks saved yet." : `${plural(trend.readings, "week")} saved so far. A trend needs two.`}
        </PieceNote>
      ) : (
        <Trend trend={trend} spec={spec} />
      )}
    </PieceCard>
  );
}

function Trend({ trend: { points, target }, spec }) {
  const read = points.filter((p) => p.value !== null);
  const values = [...read.map((p) => p.value), ...(target ? [target.value] : [])];
  const low = Math.min(...values);
  const span = Math.max(...values) - low || 1;
  const last = points.at(-1).x || 1;
  const x = (p) => LEFT + (p.x / last) * (W - LEFT - RIGHT);
  const y = (value) => BOTTOM - ((value - low) / span) * (BOTTOM - TOP);
  const line = points
    .filter((p) => p.value !== null)
    .map((p) => `${p.joins ? "L" : "M"}${x(p).toFixed(1)} ${y(p.value).toFixed(1)}`)
    .join(" ");
  const said = [read[0], points.find((p) => p.marked && p.value !== null), read.at(-1)]
    .filter((p, i, all) => p && all.indexOf(p) === i)
    .map((p) => `${weekName(p.week)}: ${p.text}`)
    .join(", ");
  const restarts = points.filter((p) => p.restart);

  return (
    <div>
      {/* Scrolls on a phone, so the numbers never get too small to read. */}
      <div className="overflow-x-auto">
        <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={said} className="mx-auto block max-h-[260px] w-full min-w-[520px]">
          {target ? (
            <>
              <line x1={LEFT} x2={W - RIGHT} y1={y(target.value)} y2={y(target.value)} stroke="var(--track)" strokeWidth="2" />
              <text x={W - RIGHT} y={H - 4} textAnchor="end" fontSize="12" fill="var(--muted-fg)">
                Line: target {readingText(target.value, spec)}
              </text>
            </>
          ) : null}
          <path d={line} fill="none" stroke="var(--ink)" strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" />
          {points.map((p) => (
            <g key={p.week}>
              {p.value === null ? null : (
                <>
                  <circle cx={x(p)} cy={y(p.value)} r={p.marked ? 7 : 4} fill={p.marked ? "var(--spark-alert)" : "var(--ink)"} />
                  <text
                    x={x(p)}
                    y={y(p.value) - 13}
                    textAnchor="middle"
                    fontSize={p.marked ? 14 : 12}
                    fontWeight="700"
                    fill={p.marked ? "var(--peach-text)" : "var(--fg)"}
                    // Keeps the number readable where a line runs behind it.
                    stroke="var(--card)"
                    strokeWidth="4"
                    paintOrder="stroke"
                  >
                    {p.text}
                  </text>
                </>
              )}
              <text x={x(p)} y={BOTTOM + 28} textAnchor="middle" fontSize="12" fill={p.marked ? "var(--peach-text)" : "var(--muted-fg)"}>
                {p.week.split("-")[0]}
              </text>
            </g>
          ))}
        </svg>
      </div>
      {restarts.map((p) => (
        <p key={p.week} className="mt-1 text-[12.5px] text-muted-fg">
          New {p.restart} in {p.week.split("-")[0]}: the count started over.
        </p>
      ))}
    </div>
  );
}
