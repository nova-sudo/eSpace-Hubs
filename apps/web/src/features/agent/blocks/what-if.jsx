"use client";

/**
 * Where a goal lands at a pace the person sets with a slider. The maths is
 * the shared what-if.js, the same the agent's words come from.
 */

import { useState } from "react";
import { levelReached } from "@espace-devhub/shared/goal-specs";
import { cn } from "@/lib/cn";
import { whatIfGeometry } from "./what-if-geometry";
import { FOCUS } from "./tones";

const day = (ms) => new Date(ms).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });

export function WhatIf({ onPace, disabled: _disabled, ...block }) {
  const { goal, unit, have, start, now, end, every, pace, per: saved, most, limit, levels } = block;
  const [per, setPer] = useState(saved);
  const g = whatIfGeometry(block, per);
  const reached = levelReached(g.total, levels, limit);
  const amount = (n) => (unit === "%" ? `${n}%` : `${n.toLocaleString()}${unit ? ` ${unit}` : ""}`);
  const lastDay = day(end - 86_400_000);
  const where = reached ? reached.name : limit ? "over the limit" : `below ${levels[0].name}`;
  const set = (n) => {
    setPer(n);
    onPace?.(n);
  };
  return (
    <div>
      <p className="mb-4 text-[14.5px] leading-[1.5]" aria-live="polite">
        At <span className="font-extrabold tabular-nums">{per.toLocaleString()} a {every}</span> you end at{" "}
        <span className="font-extrabold tabular-nums">{amount(g.total)}</span> on {lastDay}: <span className="font-extrabold">{where}</span>.
      </p>
      <div aria-hidden="true" className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-2">
        <div className="relative h-[190px] border-b border-line">
          <span className="absolute inset-y-0 bg-card-alt" style={{ left: `${g.now}%`, right: 0 }} />
          {g.levels.map((l) => (
            <span key={l.name} className="absolute inset-x-0 border-t border-muted-fg" style={{ top: `${l.y}%`, opacity: reached?.name === l.name ? 1 : 0.4 }} />
          ))}
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 h-full w-full">
            <path d={g.past} fill="none" stroke="var(--ink)" strokeWidth="2.5" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
            <path d={g.ahead} fill="none" stroke="var(--series-1)" strokeWidth="2.5" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
          </svg>
          <span className="absolute size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-ink shadow-[0_0_0_2px_var(--card)]" style={{ left: `${g.now}%`, top: `${g.have}%` }} />
          <span className="absolute whitespace-nowrap px-1 text-[11.5px] font-bold tabular-nums" style={{ ...(g.now < 60 ? { left: `calc(${g.now}% + 4px)` } : { right: `calc(${100 - g.now}% + 4px)` }), top: `min(calc(${g.have}% + 8px), calc(100% - 20px))` }}>
            {amount(have)} now
          </span>
          {g.end === null ? null : <span className="absolute right-0 size-2.5 -translate-y-1/2 translate-x-1/2 rounded-full shadow-[0_0_0_2px_var(--card)]" style={{ top: `${g.end}%`, background: "var(--series-1)" }} />}
        </div>
        <div className="relative text-[11.5px] leading-none">
          {g.levels.map((l) => (
            <span key={l.name} className={cn("block h-0 whitespace-nowrap pl-1", reached?.name === l.name ? "font-bold" : "text-muted-fg")}>
              <span className="invisible font-bold">{l.name} {l.value.toLocaleString()}</span>
              <span className="absolute left-1 -translate-y-1/2" style={{ top: `${l.label}%` }}>{l.name} <span className="tabular-nums">{l.value.toLocaleString()}</span></span>
            </span>
          ))}
        </div>
        <div className="mt-1.5 flex justify-between text-[11.5px] text-muted-fg">
          <span>{day(start)}</span>
          <span>{lastDay}</span>
        </div>
      </div>
      <label className="mt-5 block">
        <span className="mb-1 flex justify-between gap-3 text-[13px]">
          <span className="font-bold">From now on, a {every}</span>
          <span className="tabular-nums text-muted-fg">so far {pace.toLocaleString()}</span>
        </span>
        <input
          type="range"
          min={0}
          max={most}
          step={most > 50 ? 1 : most > 10 ? 0.5 : 0.1}
          value={per}
          aria-label={`${goal}: pace a ${every}`}
          aria-valuetext={`${per} a ${every}, ends at ${amount(g.total)}, ${where}`}
          onChange={(e) => setPer(Number(e.target.value))}
          onPointerUp={() => onPace?.(per)}
          onKeyUp={() => onPace?.(per)}
          className={cn("h-8 w-full cursor-pointer accent-ink max-sm:h-[44px]", FOCUS)}
        />
      </label>
      {limit ? null : (
        <div className="mt-2 flex flex-wrap gap-2">
          {levels.map((l) =>
            l.per === null || l.per > most ? (
              <span key={l.name} className="flex min-h-9 items-center rounded-full bg-card-alt px-3.5 text-[13px] text-muted-fg">{l.name}: out of reach</span>
            ) : l.per === 0 ? (
              <span key={l.name} className="flex min-h-9 items-center rounded-full bg-mint px-3.5 text-[13px] font-semibold text-mint-ink">{l.name}: reached</span>
            ) : (
              <button key={l.name} type="button" onClick={() => set(l.per)} className={cn("min-h-9 rounded-full bg-card-alt px-3.5 text-[13px] font-semibold tabular-nums hover:opacity-80 max-sm:min-h-[44px]", FOCUS)}>
                {l.name}: {l.per.toLocaleString()} a {every}
              </button>
            ),
          )}
        </div>
      )}
    </div>
  );
}
