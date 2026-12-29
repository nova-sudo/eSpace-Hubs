"use client";

/**
 * A chart the agent put together (`explore`): the server counts, this draws.
 * Numbers that count different things get a plot each, one under the other
 * over the same axis. The person changes the time, the grouping, the form and
 * the filters here, and presses a place on the chart to see what is behind it;
 * none of that calls the agent. Reachable with the arrow keys and Enter.
 */

import { useMemo, useRef, useState } from "react";
import { ExternalLink, X } from "lucide-react";
import { Button, IconButton, Loader, Select } from "@/components/ui";
import { cn } from "@/lib/cn";
import { panelGeometry, slotsFor } from "./explore-geometry";
import { behind, byOptions, filtersOf, formOptions, rangeOf, rangeOptions, withBy, withFilter, withRange } from "./explore-options";
import { FOCUS } from "./tones";

const LABELS = 6;
/** Bars this few can each carry their number. */
const DIRECT = 12;
const LISTED = 8;

const say = (v, unit) => (v === null ? "nothing" : `${v.toLocaleString()}${unit === "%" ? "%" : ""}`);
/** One series is ink, and so is this year beside the year before (`slots` null); several take the chart colours, and what is left over is grey. */
const colourOf = (s, several, slots, i) => (!several || (slots === null && i === 0) ? "var(--ink)" : slots === null ? "var(--muted-fg)" : s.other || !slots.get(s.name) ? "var(--muted-fg)" : `var(--series-${slots.get(s.name)})`);

function Swatch({ colour, line }) {
  return <span aria-hidden="true" className={cn("inline-block shrink-0", line ? "h-[3px] w-4 rounded-full" : "size-2.5 rounded-[3px]")} style={{ background: colour }} />;
}

function Pick({ label, value, options, onChange, disabled }) {
  return (
    <Select size="sm" aria-label={label} value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)} className="max-w-[190px] max-sm:h-[44px]">
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </Select>
  );
}

function Controls({ block, busy, onAsk, onForm }) {
  const { ask } = block;
  const by = byOptions(ask);
  const forms = formOptions(block);
  return (
    <div className="mb-4 flex flex-wrap items-center gap-2">
      <Pick label="Time" value={rangeOf(ask)} options={rangeOptions(ask)} disabled={busy} onChange={(v) => v && onAsk(withRange(ask, v))} />
      <Pick label="Grouped by" value={ask.by ?? ""} options={by} disabled={busy} onChange={(v) => v && onAsk(withBy(ask, v))} />
      {filtersOf(block).map((f) => (
        <Pick key={f.field} label={`Filter by ${f.field}`} value={f.value} options={f.options} disabled={busy} onChange={(v) => onAsk(withFilter(ask, f.field, v))} />
      ))}
      {forms.length > 1 && !block.problem ? <Pick label="Drawn as" value={block.form} options={forms} disabled={busy} onChange={onForm} /> : null}
      {busy ? <Loader size="xs" label="Counting again" /> : null}
    </div>
  );
}

/** The names of the series, with what each came to last. */
function Legend({ panel, colours, line, overTime, labels }) {
  return (
    <ul className="mb-2 flex flex-wrap gap-x-4 gap-y-1 text-[12.5px]">
      {panel.series.map((s, i) => {
        const last = overTime ? s.values.findLastIndex((v) => v !== null) : -1;
        return (
          <li key={i} className="flex min-w-0 items-center gap-1.5">
            <Swatch colour={colours[i]} line={line} />
            <span className="min-w-0 truncate font-semibold">{s.name}</span>
            {last >= 0 ? (
              <span className="shrink-0 tabular-nums text-muted-fg">
                {say(s.values[last], panel.unit)} in {labels[last]}
              </span>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}

function Target({ s, at }) {
  return at === null ? null : (
    <span className="absolute inset-x-0 h-0.5 bg-muted-fg shadow-[0_0_0_1px_var(--card)]" style={{ bottom: `calc(${at}% - 1px)` }}>
      <span className="absolute bottom-1 left-1 whitespace-nowrap rounded-[4px] bg-card px-1 text-[11.5px] font-semibold leading-none text-muted-fg">{s.target.text}</span>
    </span>
  );
}

function Plot({ form, labels, panel, colours, at, picked }) {
  const g = useMemo(() => panelGeometry({ form, labels, series: panel.series }), [form, labels, panel]);
  const drawn = form === "line" || form === "area";
  const direct = !drawn && panel.series.length === 1 && labels.length <= DIRECT;
  // Room all the numbers need side by side. Where the plot is narrower, none shows.
  const room = direct ? labels.length * Math.max(...panel.series[0].values.map((v) => 7 * say(v, panel.unit).length + 6)) : 0;
  const thin = labels.length * panel.series.length > 60;
  return (
    <div className="relative ml-9 h-[160px] border-b border-line [container-type:inline-size]">
      {g.ticks.map((t) => (
        <span key={t.value} aria-hidden="true" className="absolute inset-x-0 border-t border-line" style={{ bottom: `${t.at}%` }}>
          <span className="absolute right-full mr-2 -translate-y-1/2 whitespace-nowrap text-[11.5px] tabular-nums text-muted-fg">{t.value.toLocaleString()}</span>
        </span>
      ))}
      <div className="absolute inset-0 flex">
        {labels.map((l, x) => (
          <span key={x} className={cn("relative h-full min-w-0 flex-1", (at === x || picked === x) && "bg-card-alt")}>
            {g.empty[x] ? <span className={cn("absolute inset-y-0 left-1/2 w-full -translate-x-1/2 bg-track opacity-60", !drawn && "max-w-6 rounded-t-[4px]")} /> : null}
          </span>
        ))}
      </div>
      {drawn ? (
        <>
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 h-full w-full overflow-visible">
            {g.series.map((s, i) => (
              <g key={i}>
                {form === "area" ? <path d={s.area} fill={colours[i]} opacity="0.1" /> : null}
                <path d={s.line} fill="none" stroke={colours[i]} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
              </g>
            ))}
          </svg>
          {g.series.map((s, i) => {
            const last = s.heights.findLastIndex((h) => h !== null);
            return s.heights.map((h, x) =>
              h !== null && (s.alone[x] || x === last || x === at || x === picked) ? (
                <span
                  key={`${i}:${x}`}
                  className="absolute size-2 -translate-x-1/2 translate-y-1/2 rounded-full shadow-[0_0_0_2px_var(--card)]"
                  style={{ left: `${((x + 0.5) / labels.length) * 100}%`, bottom: `${h}%`, background: colours[i] }}
                />
              ) : null,
            );
          })}
        </>
      ) : (
        <div className="absolute inset-0 flex">
          {labels.map((_, x) => (
            <span key={x} className="relative flex h-full min-w-0 flex-1 justify-center">
              <span className={cn("flex h-full items-end justify-center", thin ? "w-full px-px" : "w-[84%] gap-0.5")}>
              {g.series.map((s, i) =>
                form === "stacked" ? (
                  s.heights[x] ? (
                    <span
                      key={i}
                      className={cn("absolute left-1/2 w-[70%] max-w-7 -translate-x-1/2 shadow-[inset_0_-2px_0_var(--card)]", g.series.slice(i + 1).every((o) => !o.heights[x]) && "rounded-t-[4px]")}
                      style={{ bottom: `${s.from[x]}%`, height: `${s.heights[x]}%`, background: colours[i] }}
                    />
                  ) : null
                ) : (
                  <span key={i} className="relative w-full max-w-6 rounded-t-[4px]" style={{ height: `${s.heights[x] ?? 0}%`, background: colours[i] }}>
                    {direct && panel.series[i].values[x] !== null ? (
                      <span
                        className="absolute bottom-full left-1/2 mb-1 -translate-x-1/2 overflow-hidden whitespace-nowrap rounded-[4px] bg-card px-0.5 text-[11.5px] font-bold leading-none tabular-nums"
                        style={{ maxHeight: `clamp(0px, (100cqw - ${room}px) * 999, 1em)` }}
                      >
                        {say(panel.series[i].values[x], panel.unit)}
                      </span>
                    ) : null}
                  </span>
                ),
              )}
              </span>
            </span>
          ))}
        </div>
      )}
      {panel.series.map((s, i) => (
        <Target key={i} s={s} at={g.series[i].target} />
      ))}
    </div>
  );
}

/** Horizontal bars: the form for groups, whose names need the room. */
function Rows({ labels, panel, colours, at, picked, onAt, onPick }) {
  const g = useMemo(() => panelGeometry({ form: "rows", labels, series: panel.series }), [labels, panel]);
  return (
    <div aria-hidden="true" className="grid grid-cols-[minmax(0,max-content)_minmax(0,1fr)] gap-x-3" onPointerLeave={() => onAt(null)}>
      {labels.map((l, x) => (
        <div key={x} onPointerEnter={() => onAt(x)} onClick={() => onPick(x)} className={cn("col-span-2 grid cursor-pointer grid-cols-subgrid items-center rounded-[6px] px-1 py-1", (at === x || picked === x) && "bg-card-alt")}>
          <span className="max-w-[220px] truncate text-[12.5px] text-muted-fg max-sm:max-w-[120px]" title={l}>{l}</span>
          <span className="flex flex-col gap-0.5">
            {panel.series.map((s, i) => (
              <span key={i} className="flex items-center gap-2">
                <span className="block min-w-0 flex-1">
                  <span className={cn("block rounded-r-[4px]", panel.series.length > 1 ? "h-3" : "h-5")} style={{ width: `${g.series[i].heights[x] ?? 0}%`, background: colours[i] }} />
                </span>
                <span className="w-14 shrink-0 text-right text-[12px] font-bold tabular-nums">{s.values[x] === null ? "" : say(s.values[x], panel.unit)}</span>
              </span>
            ))}
          </span>
        </div>
      ))}
    </div>
  );
}

function Reading({ x, labels, panels, colours, line }) {
  const left = ((x + 0.5) / labels.length) * 100;
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute top-0 z-[2] w-max max-w-[260px] rounded-[var(--radius-md)] bg-card px-3 py-2 text-[12.5px] shadow-[var(--shadow-float),0_0_0_1px_var(--line)]"
      style={left < 50 ? { left: `calc(${left}% + 26px)` } : { right: `calc(${100 - left}% + 26px)` }}
    >
      <p className="mb-1 font-bold">{labels[x]}</p>
      {panels.flatMap((p, k) =>
        p.series.map((s, i) => (
          <p key={`${k}:${i}`} className="flex items-center gap-2">
            <Swatch colour={colours[k][i]} line={line} />
            <span className="min-w-0 truncate text-muted-fg">{s.name}</span>
            <span className="ml-auto pl-2 font-bold tabular-nums">{say(s.values[x], p.unit)}</span>
          </p>
        )),
      )}
    </div>
  );
}

const isWeb = (url) => /^https?:\/\//.test(url ?? "");

function Behind({ groups, label, more, onClose }) {
  const [all, setAll] = useState(false);
  const total = groups.reduce((n, g) => n + g.items.length, 0);
  let left = all ? Infinity : LISTED;
  return (
    <section aria-label={`Behind ${label}`} className="mt-4 rounded-[var(--radius-lg)] bg-card-alt p-4">
      <div className="mb-2 flex items-center justify-between gap-3">
        <h4 className="min-w-0 truncate text-[13.5px] font-bold">
          {label}: {total === 0 ? "nothing listed" : `${total} ${total === 1 ? "entry" : "entries"}`}
        </h4>
        <IconButton label="Close the list" size="sm" onClick={onClose}>
          <X size={14} />
        </IconButton>
      </div>
      {groups.map((g) => {
        const shown = g.items.slice(0, Math.max(0, left));
        left -= shown.length;
        return shown.length ? (
          <div key={g.name} className="mt-2 first-of-type:mt-0">
            {groups.length > 1 ? <p className="text-[12.5px] font-semibold text-muted-fg">{g.name}</p> : null}
            <ul>
              {shown.map((it, i) => (
                <li key={i} className="flex gap-x-3 border-t border-line py-2 text-[13px] first:border-0">
                  <span className="w-[84px] shrink-0 tabular-nums text-muted-fg">{it.when}</span>
                  <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
                    {isWeb(it.url) ? (
                      <a href={it.url} target="_blank" rel="noopener noreferrer" className={cn("rounded-[4px] font-semibold underline-offset-2 hover:underline", FOCUS)}>
                        {it.title}
                        <ExternalLink size={12} aria-hidden="true" className="ml-1 inline-block align-[-1px] text-muted-fg" />
                        <span className="sr-only"> (opens in a new tab)</span>
                      </a>
                    ) : (
                      <span className="font-semibold">{it.title}</span>
                    )}
                    {it.sub ? <span className="block text-[12.5px] text-muted-fg">{it.sub}</span> : null}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        ) : null;
      })}
      {total > LISTED ? (
        <Button variant="ghost" size="sm" className="-ml-3 mt-2 max-sm:h-[44px]" aria-expanded={all} onClick={() => setAll((v) => !v)}>
          {all ? "Show fewer" : `Show all ${total}`}
        </Button>
      ) : null}
      {more > 0 ? <p className="mt-2 text-[12.5px] text-muted-fg">Only the newest of this chart are listed; {more.toLocaleString()} older ones aren&apos;t. A shorter time lists them all.</p> : null}
    </section>
  );
}

function Numbers({ title, labels, panels, open }) {
  const series = panels.flatMap((p) => p.series.map((s) => ({ ...s, unit: p.unit })));
  return (
    <div className={open ? "mt-3 overflow-x-auto" : "sr-only"}>
      <table className="w-full text-left text-[13px]">
        <caption className="sr-only">{title ?? "The numbers in this chart"}</caption>
        <thead>
          <tr>
            <td />
            {series.map((s, i) => (
              <th key={i} scope="col" className="pb-2 pr-4 text-[12px] font-semibold text-muted-fg">
                {s.name}, {s.unit}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {labels.map((l, x) => (
            <tr key={x} className="border-t border-line">
              <th scope="row" className="py-1.5 pr-4 font-semibold">{l}</th>
              {series.map((s, i) => (
                <td key={i} className="py-1.5 pr-4 tabular-nums">{s.values[x] === null ? "" : say(s.values[x], s.unit)}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function Explore({ onSay: _onSay, onAsk, onForm, title, ...block }) {
  const { form, labels, panels, more, notes, problem } = block;
  const [at, setAt] = useState(null);
  const [picked, setPicked] = useState(null);
  const [table, setTable] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(null);
  const slots = useRef(new Map());
  slots.current = slotsFor(slots.current, panels.flatMap((p) => p.series.filter((s) => !s.other).map((s) => s.name)));
  const colours = panels.map((p) => p.series.map((s, i) => colourOf(s, p.series.length > 1, block.ask.compare ? null : slots.current, i)));
  const line = form === "line" || form === "area";
  const step = Math.ceil(labels.length / LABELS);
  const several = panels.length > 1;
  const overTime = !["repo", "label", "type", "status"].includes(block.ask.by);

  async function ask(next) {
    setBusy(true);
    setFailed(null);
    setAt(null);
    setPicked(null);
    setFailed(await onAsk(next));
    setBusy(false);
  }
  const pick = (x) => setPicked((was) => (was === x ? null : x));
  const onKeyDown = (e) => {
    const from = at ?? picked ?? -1;
    const to = { ArrowRight: from + 1, ArrowDown: from + 1, ArrowLeft: from < 0 ? labels.length - 1 : from - 1, ArrowUp: from < 0 ? labels.length - 1 : from - 1, Home: 0, End: labels.length - 1 }[e.key];
    if (to !== undefined) {
      e.preventDefault();
      setAt(Math.min(labels.length - 1, Math.max(0, to)));
    } else if ((e.key === "Enter" || e.key === " ") && at !== null) {
      e.preventDefault();
      pick(at);
    } else if (e.key === "Escape" && picked !== null) {
      e.preventDefault();
      setPicked(null);
    }
  };
  const shaded = labels.some((_, x) => panels.some((p) => p.series.every((s) => s.values[x] === null)));
  const lines = [shaded && form !== "rows" ? "Shaded: no number there." : null, ...notes].filter(Boolean);

  return (
    <figure className="m-0" aria-busy={busy}>
      {onAsk ? <Controls block={block} busy={busy} onAsk={ask} onForm={onForm} /> : null}
      {failed ? <p role="alert" className="mb-3 text-[13px] font-semibold text-peach-text">{failed}</p> : null}
      {problem ? (
        <p role="status" className="rounded-[var(--radius-lg)] bg-card-alt px-4 py-6 text-center text-[13.5px] text-muted-fg">{problem}</p>
      ) : (
        <>
          <div
            role="group"
            tabIndex={0}
            aria-label={`${title ?? "Chart"}. Arrow keys read it, Enter shows what is behind a place.`}
            onKeyDown={onKeyDown}
            onBlur={() => setAt(null)}
            className={cn("rounded-[8px] transition-opacity", FOCUS, busy && "opacity-50")}
          >
            <p aria-live="polite" className="sr-only">
              {at === null ? "" : `${labels[at]}: ${panels.flatMap((p) => p.series.map((s) => `${s.name} ${say(s.values[at], p.unit)}`)).join(", ")}`}
            </p>
            {panels.map((p, k) => (
              <div key={k} className={k ? "mt-5" : undefined}>
                <p className="mb-2 text-[12.5px] text-muted-fg">
                  {several && p.series.length === 1 ? <span className="font-bold text-fg">{p.series[0].name} </span> : null}
                  <span className="inline-block first-letter:uppercase">{several && p.series.length === 1 ? `(${p.unit})` : p.unit === "%" ? "Percent" : p.unit}</span>
                </p>
                {p.series.length > 1 ? <Legend panel={p} colours={colours[k]} line={line} overTime={overTime} labels={labels} /> : null}
                {form === "rows" ? (
                  <Rows labels={labels} panel={p} colours={colours[k]} at={at} picked={picked} onAt={setAt} onPick={pick} />
                ) : (
                  <div className="relative pt-3" onPointerLeave={() => setAt(null)}>
                    <Plot form={form} labels={labels} panel={p} colours={colours[k]} at={at} picked={picked} />
                    <div aria-hidden="true" className="absolute inset-0 left-9 flex">
                      {labels.map((_, x) => (
                        <span key={x} className="h-full min-w-0 flex-1 cursor-pointer" onPointerEnter={() => setAt(x)} onClick={() => pick(x)} />
                      ))}
                      {k === 0 && at !== null ? <Reading x={at} labels={labels} panels={panels} colours={colours} line={line} /> : null}
                    </div>
                  </div>
                )}
              </div>
            ))}
            {form === "rows" ? null : (
              <div aria-hidden="true" className="ml-9 mt-1.5 flex">
                {labels.map((l, x) => (
                  <span key={x} className="flex h-4 min-w-0 flex-1 justify-center whitespace-nowrap text-[11.5px] text-muted-fg">
                    {overTime ? ((labels.length - 1 - x) % step === 0 ? l : "") : <span className="min-w-0 truncate px-0.5" title={l}>{l}</span>}
                  </span>
                ))}
              </div>
            )}
          </div>
          {picked !== null && picked < labels.length ? <Behind key={picked} groups={behind(block, picked)} label={labels[picked]} more={more} onClose={() => setPicked(null)} /> : null}
          <div className="mt-2.5 flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
            <figcaption className="min-w-0 max-w-[70ch] flex-1 pt-1.5 text-[12.5px] text-muted-fg">{lines.join(" ")}</figcaption>
            <Button variant="ghost" size="sm" className="-mr-3 shrink-0 max-sm:h-[44px]" aria-expanded={table} onClick={() => setTable((v) => !v)}>
              {table ? "Hide numbers" : "Show numbers"}
            </Button>
          </div>
          <Numbers title={title} labels={labels} panels={panels} open={table} />
        </>
      )}
    </figure>
  );
}
