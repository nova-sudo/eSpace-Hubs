"use client";

import { useMemo, useState } from "react";
import { Minus, Plus } from "lucide-react";
import { Button, IconButton, Input, Label } from "@/components/ui";
import { WidgetShell } from "../widget-shell";
import {
  buildCycleWindows,
  cadencePeriodWord,
  cadenceWindowLabel,
  composedCycleBounds,
  readGoalEntries,
  thisPeriod,
  useGoalInputs,
} from "@/features/goal-inputs";
import { SavedNote, canRemoveEntries, useRemoval, useSaveEntry } from "@/features/goal-editors";
import { aimWords, counterHistory, tidy } from "../counter-history";

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
const WEEKS = 8;

/** "Today" / "This week" / "This quarter" — the shared period words, capitalised. */
function thisPeriodTitle(cadence) {
  if (cadence === "daily") return "Today";
  const phrase = thisPeriod(cadencePeriodWord(cadence));
  return phrase.charAt(0).toUpperCase() + phrase.slice(1);
}

/**
 * Manual "counter" widget. The headline is what is logged in the period the
 * buttons write into, next to its target; earlier periods get one line
 * (counter-history.js) once there are any.
 */
export function CounterWidget({ spec, goal, variant = "light", className, onRetry }) {
  const { entries } = useGoalInputs(goal?.id);

  const total = useMemo(
    () =>
      entries.reduce((sum, e) => {
        const n = Number(e.value);
        return Number.isFinite(n) ? sum + n : sum;
      }, 0),
    [entries],
  );

  const cadence = spec.manual?.cadence || "weekly";
  const target = spec.manual?.target;
  // The window the buttons write into — THIS week/month/quarter — so the
  // big number is what you've logged here, not a lifetime sum that never
  // resets. Non-bucketing cadences (per-incident, continuous) have no such
  // window and keep the lifetime total.
  const cyc = useMemo(
    () => buildCycleWindows({ entries, cadence, now: Date.now(), ...composedCycleBounds(spec) }),
    [entries, cadence, spec],
  );
  const current = useMemo(() => {
    if (cyc.mode === "pip" || cyc.currentIndex < 0) return null;
    const w = cyc.windows[cyc.currentIndex];
    const inWindow = entries.filter(
      (e) => e.ts >= w.start && e.ts < w.end && Number.isFinite(Number(e.value)),
    );
    return {
      window: w,
      entries: inWindow,
      total: inWindow.reduce((s, e) => s + Number(e.value), 0),
    };
  }, [entries, cyc]);

  const weekly = useMemo(() => weeklyTotals(entries, WEEKS), [entries]);
  const maxW = Math.max(...weekly, 1);
  const promptCopy = spec.manual?.prompt || "Log a count";
  const unit = spec.manual?.unit || "";
  // With no open period the big number is already the all-time total.
  const history = current
    ? counterHistory({ windows: cyc.windows, entries, target, unit, words: cadenceWindowLabel(cadence) })
    : null;
  const bigNumber = current ? current.total : total;
  const windowWord = current ? `${thisPeriodTitle(cadence)} (${current.window.label})` : "All time";
  const targetText = target ? ` / ${aimWords(target.op, target.value)}` : "";
  const { save, note, saving } = useSaveEntry(goal?.id);
  const { fallbackRef, removeEntry } = useRemoval(goal?.id);
  const [typed, setTyped] = useState("");
  // Confirm what the tap did, counted when the server has it: "Saved · W40
  // now 3 / 3+ h".
  const confirmAdd = (n, opts) => {
    const w = current?.window;
    void save(n, {
      saved: () => {
        const now = readGoalEntries(goal?.id)
          .filter((e) => Number.isFinite(Number(e.value)) && (!w || (e.ts >= w.start && e.ts < w.end)))
          .reduce((sum, e) => sum + Number(e.value), 0);
        return `Saved · ${w ? `${w.label} now` : "Total now"} ${tidy(now)}${targetText}${unit ? ` ${unit}` : ""}`;
      },
      ...opts,
    });
  };
  const addTyped = () => {
    const n = Number(String(typed).replace(",", "."));
    if (!Number.isFinite(n) || n <= 0) return;
    confirmAdd(tidy(n), {
      failed: "Not saved. Your amount is still here.",
      onSaved: () => setTyped((now) => (now === typed ? "" : now)),
    });
  };
  // "−" removes the last entry logged in this window — a −1 entry would
  // still mark the window as logged (at 0), which isn't what undo means.
  // Cadences with no window (per-incident, continuous, or a cycle that has
  // ended) fall back to the last numeric entry overall — otherwise an
  // over-count there could never be taken back from the widget.
  const lastEntry = useMemo(() => {
    if (current) return current.entries[current.entries.length - 1] ?? null;
    let last = null;
    for (const e of entries) {
      if (!Number.isFinite(Number(e.value))) continue;
      if (!last || e.ts >= last.ts) last = e;
    }
    return last;
  }, [current, entries]);

  const undoLast = () => {
    if (!lastEntry) return;
    removeEntry(lastEntry, `+${tidy(Number(lastEntry.value) || 0)}`);
  };

  return (
    <WidgetShell
      spec={spec}
      variant={variant}
      label={`Counter · ${cadence.charAt(0).toUpperCase()}${cadence.slice(1)}`}
      title={goal?.title || spec.title}
      onRetry={onRetry}
      className={className}
    >
      <div className="flex h-full flex-col justify-between gap-3">
        <Label>{promptCopy}</Label>
        <WeeklyBars data={weekly} max={maxW} />
        <div className="flex items-center gap-2">
          <IconButton
            label={current ? "Remove the last entry logged in this window" : "Remove the last entry logged"}
            size="md"
            onCard
            onClick={undoLast}
            disabled={!lastEntry || !canRemoveEntries(goal?.id)}
          >
            <Minus size={16} />
          </IconButton>
          <div className="flex flex-1 flex-col items-center gap-0.5">
            <span className="text-[11.5px] font-semibold text-muted-fg">{windowWord}</span>
            <span className="flex items-baseline gap-1">
              <span className="text-[40px] font-extrabold leading-none tracking-[-0.03em] tabular-nums text-fg">
                {tidy(bigNumber)}
              </span>
              {targetText ? (
                <span className="text-[13px] tabular-nums text-muted-fg">{targetText}</span>
              ) : null}
              {unit ? <span className="text-[13px] text-muted-fg">{unit}</span> : null}
            </span>
          </div>
          <IconButton ref={fallbackRef} label="Add one" size="md" onCard onClick={() => confirmAdd(1)}>
            <Plus size={16} />
          </IconButton>
          <IconButton label="Add five" size="md" onCard onClick={() => confirmAdd(5)}>
            <span className="text-[13px] font-extrabold tabular-nums">+5</span>
          </IconButton>
        </div>
        {/* Typed amounts — hours come in halves ("1.5 h"), which +1/+5 can't say. */}
        <form
          className="flex items-center gap-1.5"
          onSubmit={(e) => {
            e.preventDefault();
            addTyped();
          }}
        >
          <Input
            type="number"
            inputMode="decimal"
            min="0"
            step="any"
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            placeholder={unit ? `Amount (${unit})` : "Amount"}
            aria-label={unit ? `Amount to add, in ${unit}` : "Amount to add"}
            className="min-w-0 flex-1"
          />
          <Button
            size="sm"
            variant="soft"
            type="submit"
            className="shrink-0"
            disabled={saving || !(Number(String(typed).replace(",", ".")) > 0)}
          >
            Add
          </Button>
        </form>
        <SavedNote note={note} />
        {history ? <p className="text-[12.5px] text-muted-fg">{history}</p> : null}
      </div>
    </WidgetShell>
  );
}

function weeklyTotals(entries, weeks) {
  const out = new Array(weeks).fill(0);
  const now = Date.now();
  for (const e of entries) {
    const idx = weeks - 1 - Math.floor((now - e.ts) / WEEK_MS);
    if (idx >= 0 && idx < weeks) {
      const n = Number(e.value);
      if (Number.isFinite(n)) out[idx] += n;
    }
  }
  return out;
}

function WeeklyBars({ data, max }) {
  const lastIdx = data.length - 1;
  return (
    <div
      role="img"
      aria-label={`Last ${data.length} weeks: ${data.map(tidy).join(", ")}`}
      className="flex items-end gap-1"
      style={{ height: 28 }}
    >
      {data.map((v, i) => {
        const h = Math.max(2, (Math.abs(v) / max) * 26);
        const isLast = i === lastIdx;
        return (
          <span
            key={i}
            className={`flex-1 rounded-t-[3px] ${isLast ? "bg-lav" : "bg-track"}`}
            style={{ height: h }}
          />
        );
      })}
    </div>
  );
}
