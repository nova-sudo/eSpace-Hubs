"use client";

import { Area, AreaChart, CartesianGrid, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Badge, Card, Label } from "@/components/ui";
import { shortWeekLabel } from "@/lib/date";
import { plural } from "@/lib/fmt";
import { changeDirection, metricValue } from "./compare-weeks";

const stillMotion = () => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const round1 = (n) => Math.round(n * 10) / 10;

/**
 * One headline metric across every saved week, with the two compared weeks
 * marked. Tapping the chart or a week label sets the side being picked.
 * A week that never measured the metric is a gap in the line, not a zero.
 */
export function TrendChart({ snapshots, metric, from, to, onSelect }) {
  // Chart expects oldest → newest
  const series = [...snapshots].reverse().map((s) => ({ week: s.week, value: metricValue(s, metric.id) }));
  const known = series.filter((s) => s.value != null).map((s) => s.value);
  const { unit } = metric;
  const last = known[known.length - 1];
  const delta = known.length > 1 ? round1(last - known[0]) : 0;
  const pct = known[0] ? Math.round((delta / known[0]) * 100) : null;
  const dir = changeDirection(delta, metric.better);
  const avg = known.length ? known.reduce((a, b) => a + b, 0) / known.length : null;
  const fillId = `snapshot-fill-${metric.id}`;
  // Close weeks: the two labels lean away from each other instead of overlapping.
  const gap = series.findIndex((s) => s.week === to) - series.findIndex((s) => s.week === from);
  const lean = Math.abs(gap) < series.length / 5 ? (gap < 0 ? -1 : 1) : 0;
  const marks = [
    { week: from, name: "From", stroke: "var(--lav-text)", lean: -lean },
    { week: to, name: "To", stroke: "var(--ink)", lean },
  ];
  const markOf = (week) => marks.find((m) => m.week === week);

  return (
    <Card data-fly padding={0} className="flex h-full flex-col">
      <div className="flex items-start justify-between gap-3 px-5 pt-4">
        <div>
          <Label as="h3">
            {metric.label} · {plural(series.length, "week")}
          </Label>
          <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="text-[28px] font-extrabold leading-none tracking-[-0.04em] tabular-nums text-fg">
              {last == null ? "—" : `${last}${unit}`}
            </span>
            {delta !== 0 ? (
              <Badge tone={dir > 0 ? "mint" : "peach"}>
                {delta > 0 ? "+" : "−"}
                {Math.abs(delta)}
                {unit}
                {pct != null ? ` (${pct >= 0 ? "+" : "−"}${Math.abs(pct)}%)` : ""} since the first week
              </Badge>
            ) : known.length > 1 ? (
              <span className="text-[12px] font-semibold text-muted-fg">no change since the first week</span>
            ) : null}
          </div>
        </div>
        <div className="shrink-0 text-right">
          <Label>{known.length}-week avg</Label>
          <div className="mt-1 text-[20px] font-extrabold tracking-[-0.03em] text-fg">
            {avg == null ? "—" : `${avg.toFixed(metric.id === "rounds" ? 1 : 0)}${unit}`}
          </div>
        </div>
      </div>

      {known.length === 0 ? (
        <p className="px-5 py-10 text-center text-[13px] text-muted-fg">No saved week has this number yet.</p>
      ) : (
        <div className="relative min-h-[250px] flex-1">
          <div className="absolute inset-x-2 bottom-2 top-3">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart
                data={series}
                margin={{ top: 20, right: 56, left: 56, bottom: 4 }}
                onClick={(state) => {
                  if (state?.activeLabel) onSelect(state.activeLabel);
                }}
                className="cursor-pointer"
              >
                <defs>
                  <linearGradient id={fillId} x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="var(--ink)" stopOpacity={0.12} />
                    <stop offset="100%" stopColor="var(--ink)" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid vertical={false} stroke="var(--line)" />
                <XAxis
                  dataKey="week"
                  interval="preserveStartEnd"
                  minTickGap={8}
                  tickLine={false}
                  axisLine={false}
                  tickMargin={6}
                  tick={({ x, y, payload }) => {
                    const marked = Boolean(markOf(payload.value));
                    return (
                      <text
                        x={x}
                        y={y}
                        dy={12}
                        textAnchor="middle"
                        style={{
                          fontSize: 11,
                          fontWeight: marked ? 700 : 500,
                          fill: marked ? "var(--fg)" : "var(--muted-fg)",
                          cursor: "pointer",
                        }}
                        onClick={(e) => {
                          e.stopPropagation();
                          onSelect(payload.value);
                        }}
                      >
                        {shortWeekLabel(payload.value)}
                      </text>
                    );
                  }}
                />
                <YAxis hide domain={["auto", "auto"]} />
                <Tooltip
                  cursor={{ stroke: "var(--line)", strokeWidth: 1 }}
                  contentStyle={{
                    background: "var(--card)",
                    border: "none",
                    borderRadius: "var(--radius-md)",
                    boxShadow: "var(--shadow-float)",
                    fontSize: 12,
                    padding: "6px 10px",
                    color: "var(--fg)",
                  }}
                  itemStyle={{ color: "var(--fg)" }}
                  labelStyle={{ color: "var(--muted-fg)" }}
                  formatter={(v) => [`${v}${unit}`, metric.label]}
                />
                {marks.map((m) => (
                  <ReferenceLine
                    key={m.name}
                    x={m.week}
                    stroke={m.stroke}
                    strokeOpacity={0.45}
                    strokeWidth={1.5}
                    label={({ viewBox }) => (
                      <text
                        x={viewBox.x + m.lean * 4}
                        y={viewBox.y - 8}
                        textAnchor={m.lean < 0 ? "end" : m.lean > 0 ? "start" : "middle"}
                        style={{ fontSize: 11, fontWeight: 700, fill: m.stroke }}
                      >
                        {m.name} {shortWeekLabel(m.week)}
                      </text>
                    )}
                  />
                ))}
                <Area
                  key={metric.id}
                  type="monotone"
                  dataKey="value"
                  stroke="var(--ink)"
                  strokeWidth={2}
                  isAnimationActive={!stillMotion()}
                  animationDuration={600}
                  fill={`url(#${fillId})`}
                  dot={({ cx, cy, index, value }) => {
                    const mark = markOf(series[index]?.week);
                    // A gap in the line has no point to draw.
                    if (series[index]?.value == null || value == null || cy == null) return <g key={index} />;
                    return mark ? (
                      <g key={index}>
                        <circle cx={cx} cy={cy} r={8} fill="none" stroke={mark.stroke} strokeWidth={1.5} opacity={0.5} />
                        <circle cx={cx} cy={cy} r={4.5} fill={mark.stroke} />
                      </g>
                    ) : (
                      <circle key={index} cx={cx} cy={cy} r={2.5} fill="var(--ink)" />
                    );
                  }}
                  activeDot={{ r: 5, fill: "var(--ink)", strokeWidth: 0 }}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>
      )}
    </Card>
  );
}
