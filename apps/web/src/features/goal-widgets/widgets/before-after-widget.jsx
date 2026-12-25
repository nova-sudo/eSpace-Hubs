"use client";

import { useMemo, useRef } from "react";
import { ArrowRight } from "lucide-react";
import { Badge, Button, Input, Label } from "@/components/ui";
import { WidgetShell } from "../widget-shell";
import { useGoalInputs } from "@/features/goal-inputs";
import {
  SavedNote,
  savedEntries,
  useDraftFlush,
  useSaveEntry,
  useStoredDraft,
} from "@/features/goal-editors";

const pairKey = (d) => `${d.baseline}|${d.current}`;
const text = (v) => (v != null && v !== "" ? String(v) : "");
const number = (t) => (t.trim() !== "" && Number.isFinite(Number(t)) ? Number(t) : null);

/**
 * Before / after snapshot. Two numbers: baseline (set once) and current
 * (updated over time). Displays the delta + arrow direction.
 *
 * Data model: latest entry is { baseline, current } (either may be null
 * until both are set).
 */
export function BeforeAfterWidget({ spec, goal, variant = "light", className, onRetry }) {
  const { entries } = useGoalInputs(goal?.id);
  const { save, note, saving } = useSaveEntry(goal?.id);
  const stored = useMemo(() => savedEntries(entries).at(-1)?.value || {}, [entries]);
  const { draft, setDraft, dirty, discard, settle } = useStoredDraft({
    goalId: goal?.id,
    initial: { baseline: text(stored.baseline), current: text(stored.current) },
    keyOf: pairKey,
  });
  const { baseline, current } = draft;
  const baselineRef = useRef(null);

  const delta =
    isFiniteNumber(stored.current) && isFiniteNumber(stored.baseline)
      ? stored.current - stored.baseline
      : null;
  const target = spec.manual?.target;
  const unitWords = spec.manual?.unit ? ` (${spec.manual.unit})` : "";
  const goodDirection = !target || target.op === ">=" ? delta > 0 : delta < 0;

  // One number is enough to save: the baseline is often known months before
  // there is anything to compare it with. A blank field keeps what was saved.
  function submit() {
    const b = number(baseline) ?? stored.baseline ?? null;
    const c = number(current) ?? stored.current ?? null;
    if (b == null && c == null) return { ok: false };
    if (saving) return { ok: false };
    const saved = save({ baseline: b, current: c }, {
      failed: "Not saved. Your numbers are still here.",
      onSaved: () => settle(draft, { baseline: text(b), current: text(c) }),
    });
    return { ok: true, saved };
  }

  useDraftFlush({ dirty, flush: submit, focus: () => baselineRef.current?.focus(), discard });

  return (
    <WidgetShell
      spec={spec}
      variant={variant}
      label="Before / after"
      title={goal?.title || spec.title}
      onRetry={onRetry}
      className={className}
    >
      <div className="flex h-full flex-col justify-between gap-3">
        <div className="flex items-end gap-3">
          <Tile label="Baseline" value={stored.baseline} unit={spec.manual?.unit} />
          <ArrowRight size={18} className="mb-1 shrink-0 text-dim-fg" aria-hidden="true" />
          <Tile label="Current" value={stored.current} unit={spec.manual?.unit} emphasis />
          {delta != null ? (
            <Badge tone={delta === 0 ? "neutral" : goodDirection ? "mint" : "peach"}>
              {delta > 0 ? "+" : ""}
              {Math.round(delta * 100) / 100}
            </Badge>
          ) : null}
        </div>

        <Label>{spec.manual?.prompt || "Compare starting point to now"}</Label>

        {/* Two number inputs + Save button. `min-w-0` on the row + each
            input shrinks below the input's intrinsic width on narrow tiles
            (the spinner-arrow chrome is non-zero). */}
        <div className="flex min-w-0 items-center gap-1.5">
          <Input
            ref={baselineRef}
            type="number"
            step="any"
            placeholder="Baseline"
            aria-label={`Baseline${unitWords}`}
            value={baseline}
            onChange={(e) => setDraft((d) => ({ ...d, baseline: e.target.value }))}
            className="min-w-0 flex-1"
          />
          <Input
            type="number"
            step="any"
            placeholder="Current"
            aria-label={`Current${unitWords}`}
            value={current}
            onChange={(e) => setDraft((d) => ({ ...d, current: e.target.value }))}
            className="min-w-0 flex-1"
          />
          <Button size="sm" className="shrink-0" onClick={submit} disabled={!dirty || saving}>
            Save
          </Button>
        </div>
        <SavedNote note={note} />
      </div>
    </WidgetShell>
  );
}

function Tile({ label, value, unit, emphasis }) {
  return (
    <div className="flex flex-col">
      <Label>{label}</Label>
      <span
        className={
          emphasis
            ? "text-[36px] font-extrabold leading-none tracking-[-0.03em] tabular-nums text-fg"
            : "text-[28px] font-extrabold leading-none tracking-[-0.03em] tabular-nums text-fg"
        }
        style={{ opacity: value == null || value === "" ? 0.4 : 1 }}
      >
        {value == null || value === "" ? "—" : value}
      </span>
      {unit ? <span className="text-[12.5px] text-muted-fg">{unit}</span> : null}
    </div>
  );
}

function isFiniteNumber(v) {
  return typeof v === "number" && Number.isFinite(v);
}
