"use client";

/**
 * Compact inline editors for the weekly check-in page.
 *
 * Each editor renders the "what did you do for this goal THIS week"
 * input shape, scoped to the active week's [start, end) window. Writes
 * go through `useSaveEntry().save(value, { ts })` with `ts` set
 * to the mid-week timestamp of the active week — so re-runs of the
 * snapshot capture bucket the entry under the right `cadenceWindow`.
 *
 * One file, multiple editors. Each is small (~30 lines); a separate
 * file per editor would be more ceremony than code. When any of them
 * grows past ~60 lines we'll split.
 *
 * Editors covered in PR #1:
 *   - CounterEditor          (number; sum of entries this week)
 *   - ScaleEditor            (1–5 pills; latest entry this week)
 *   - MilestoneEditor        (checklist; latest checklist snapshot)
 *   - DateLogEditor          (count + add a day of this week)
 *   - FreeTextEditor         (textarea note for this week)
 *   - BeforeAfterEditor      (baseline + current pair)
 *
 * Read-only displays:
 *   - AutoReadout            (auto-widget metric from integration data)
 *   - UnsupportedStub        (incident / recurring / rubric / scorecard
 *                             for now — full editors in a later PR)
 */

import { recurringPeriodKey } from "@espace-devhub/shared/goal-specs";
import { opLabel } from "@/lib/fmt";
import { useMemo, useRef, useState } from "react";
import { Minus, Plus, Check, ArrowRight } from "lucide-react";
import { Select, Input, Button, Field, Label, Badge, ItemEvidence } from "@/components/ui";
import { thisPeriod, useGoalInputs } from "@/features/goal-inputs";
import { useGoalContext, resolveMilestoneItems } from "@/features/goal-context";
import { useTierFillFeedback } from "@/features/goal-tiers";
import { midWeekTs } from "@/lib/date";
import { cn } from "@/lib/cn";
import { useDraftFlush } from "./draft-flush-context.jsx";
import { useStoredDraft, windowSlot } from "./use-stored-draft";
import { savedEntries, useSaveEntry } from "./use-save-entry";
import { SavedNote } from "./saved-note";
import { RemoveButton, canRemoveEntries, useRemoval } from "./remove-entry";
import { dayEntry, dayOfEntry, todayDay, tsAfter } from "./entry-day";

/* ─────────────────────── Counter ─────────────────────── */

export function CounterEditor({ goal, spec, weekStart, weekEnd, activeLabel, writeTs, periodWord }) {
  const { entries } = useGoalInputs(goal?.id);
  const { save, note } = useSaveEntry(goal?.id);
  const { fallbackRef, removeEntry } = useRemoval(goal?.id);
  const { captureBefore, settleAfter } = useTierFillFeedback(goal?.id);
  const inWindow = useMemo(
    () => numericEntriesInWindow(entries, weekStart, weekEnd),
    [entries, weekStart, weekEnd],
  );
  const weekTotal = useMemo(
    () => inWindow.reduce((sum, e) => sum + Number(e.value), 0),
    [inWindow],
  );
  const target = spec.manual?.target;
  const unit = spec.manual?.unit || "";

  const add = (delta) => {
    const ts = writeTs ?? midWeekTs(activeLabel);
    if (ts == null) return;
    // F9 G1.1 — explicit-fill bracket: rapid +1 bursts collapse to one
    // re-grade via the orchestrator's trailing debounce.
    captureBefore();
    void save(delta, { ts, saved: `Saved · ${delta} added` });
    settleAfter();
  };

  // "−" takes back the last thing logged in THIS window rather than writing
  // a −1 entry — a −1 entry still marks the window as logged (at 0), which
  // is not what "undo my click" means.
  const undoLast = () => {
    const last = inWindow[inWindow.length - 1];
    if (!last) return;
    captureBefore();
    removeEntry(last, `+${formatNumber(Number(last.value))}`);
    settleAfter();
  };

  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="text-[11.5px] text-muted-fg">
        {activeLabel ? `${activeLabel}:` : `${capitalizeFirst(thisPeriod(periodWord))}:`}
      </span>
      <ValueChip
        value={weekTotal}
        unit={unit}
        target={target}
        suffix={target ? `${opLabel(target.op)} ${target.value}` : null}
      />
      <StepButton
        onClick={undoLast}
        aria-label={`Remove the last entry logged ${thisPeriod(periodWord)}`}
        title={inWindow.length ? "Remove the last entry logged here" : "Nothing logged here yet"}
        disabled={inWindow.length === 0 || !canRemoveEntries(goal?.id)}
      >
        <Minus size={12} />
      </StepButton>
      <StepButton ref={fallbackRef} onClick={() => add(+1)} aria-label="Add 1" primary>
        <Plus size={12} />
      </StepButton>
      <StepButton onClick={() => add(+5)} aria-label="Add 5">
        +5
      </StepButton>
      <SavedNote note={note} />
    </div>
  );
}

/* ─────────────────────── Scale (1–5) ─────────────────────── */

const SCALE_ANCHORS = { 1: "lowest", 5: "highest" };

export function ScaleEditor({ goal, weekStart, weekEnd, activeLabel, writeTs, periodWord }) {
  const { entries } = useGoalInputs(goal?.id);
  const { save, note } = useSaveEntry(goal?.id);
  const { captureBefore, settleAfter } = useTierFillFeedback(goal?.id);
  const latest = useMemo(() => {
    const inWindow = entries.filter(
      (e) =>
        e.ts >= weekStart.getTime() &&
        e.ts < weekEnd.getTime() &&
        Number.isFinite(Number(e.value)),
    );
    return inWindow[inWindow.length - 1] ?? null;
  }, [entries, weekStart, weekEnd]);
  const currentValue = latest ? Number(latest.value) : null;

  const pick = (n) => {
    const ts = writeTs ?? midWeekTs(activeLabel);
    if (ts == null) return;
    // F9 G1.1 — explicit-fill bracket.
    captureBefore();
    void save(n, { ts: tsAfter(ts, latest), saved: `Saved · ${n} of 5` });
    settleAfter();
  };

  return (
    <div
      className="flex items-center gap-1"
      role="group"
      aria-label={`Rating for ${thisPeriod(periodWord)}, 1 lowest to 5 highest`}
    >
      {[1, 2, 3, 4, 5].map((n) => (
        <button
          key={n}
          type="button"
          onClick={() => pick(n)}
          aria-pressed={currentValue === n}
          aria-label={SCALE_ANCHORS[n] ? `${n} — ${SCALE_ANCHORS[n]}` : String(n)}
          title={SCALE_ANCHORS[n] ? `${n} — ${SCALE_ANCHORS[n]}` : undefined}
          className={cn(
            "h-7 w-7 rounded-[var(--radius-pill)] text-[12px] font-bold transition-colors",
            currentValue === n
              ? "bg-ink text-ink-on"
              : "bg-card-alt text-muted-fg hover:text-fg",
          )}
        >
          {n}
        </button>
      ))}
      <SavedNote note={note} className="ml-1.5" />
    </div>
  );
}

/* ─────────────────────── Milestone (checklist) ─────────────────────── */

export function MilestoneEditor({ goal, spec, weekStart, weekEnd, activeLabel, writeTs, periodWord }) {
  const { entries } = useGoalInputs(goal?.id);
  const { save, note } = useSaveEntry(goal?.id);
  const { answers: contextAnswers } = useGoalContext(goal?.id);
  // Resolve the SAME way the Goals-page MilestoneWidget does (shared resolver:
  // edited entry → context answers → AI seed) so the two surfaces never show
  // different lists. We bound to this week's snapshot for historical accuracy;
  // for the live (current) week the latest entry is the same one Goals reads.
  const latest = useMemo(
    () => entries.filter((e) => e.ts <= weekEnd.getTime()).at(-1),
    [entries, weekEnd],
  );
  const items = useMemo(
    () => resolveMilestoneItems(latest?.value?.items, spec, contextAnswers, { reseedOnEmpty: true }),
    [latest, spec, contextAnswers],
  );

  const write = (next) => {
    const ts = writeTs ?? midWeekTs(activeLabel);
    if (ts == null) return;
    void save({ items: next }, { ts: tsAfter(ts, latest) });
  };
  const toggle = (id) =>
    write(items.map((it) => (it.id === id ? { ...it, done: !it.done } : it)));
  const setEvidence = (id, text) =>
    write(
      items.map((it) =>
        it.id === id ? { ...it, evidence: text || undefined } : it,
      ),
    );

  const done = items.filter((i) => i.done).length;
  const total = items.length;
  const pct = total > 0 ? Math.round((done / total) * 100) : 0;

  return (
    <div className="flex w-full flex-col gap-1.5">
      <div className="flex items-center justify-between text-[11.5px] text-muted-fg">
        <span>
          {done} / {total} done · {pct}%
        </span>
        {weekStart && <span className="text-muted-fg">as of the end of {thisPeriod(periodWord)}</span>}
      </div>
      <div className="flex flex-col gap-1.5">
        {items.map((it) => (
          <div key={it.id} className="flex flex-col gap-0.5">
            <button
              type="button"
              onClick={() => toggle(it.id)}
              aria-pressed={Boolean(it.done)}
              className={cn(
                "flex w-fit items-center gap-1 rounded-[var(--radius-pill)] px-2.5 py-1 text-[12px] font-semibold transition-colors",
                it.done ? "bg-mint text-mint-ink" : "bg-card-alt text-muted-fg hover:text-fg",
              )}
            >
              {it.done && <Check size={11} />}
              {it.label}
            </button>
            <div className="pl-1">
              <ItemEvidence
                value={it.evidence}
                variant="dark"
                onSave={(t) => setEvidence(it.id, t)}
              />
            </div>
          </div>
        ))}
      </div>
      <SavedNote note={note} />
    </div>
  );
}

/* ─────────────────────── Free-text ─────────────────────── */

export function FreeTextEditor({ goal, weekStart, weekEnd, activeLabel, writeTs, periodWord }) {
  const { entries } = useGoalInputs(goal?.id);
  const { save: saveEntry, note, saving } = useSaveEntry(goal?.id);
  // Only what the server has: seeding from the optimistic row made a failed
  // save look like the note had never been typed.
  const latest = useMemo(
    () =>
      savedEntries(entries)
        .filter((e) => e.ts >= weekStart.getTime() && e.ts < weekEnd.getTime())
        .at(-1),
    [entries, weekStart, weekEnd],
  );
  const initial = typeof latest?.value === "string" ? latest.value : "";
  const hasSaved = latest != null;

  const { draft, setDraft, dirty, discard, settle } = useStoredDraft({
    goalId: goal?.id,
    slot: windowSlot(weekStart),
    initial,
  });
  const textareaRef = useRef(null);

  // `ok` tells the host's Save that the note went out, `saved` whether the
  // server took it. Refused, the draft stays stored for this window.
  const save = () => {
    const ts = writeTs ?? midWeekTs(activeLabel);
    if (ts == null) return { ok: false };
    if (saving) return { ok: false };
    const saved = saveEntry(draft, {
      ts: tsAfter(ts, latest),
      failed: "Not saved. Your note is still here.",
      onSaved: () => settle(draft, draft),
    });
    return { ok: true, saved };
  };

  // Under the stepper's panel the host's Save/Back handle this draft; the
  // inner button would be a second control for the same intent.
  const hosted = useDraftFlush({ dirty, flush: save, focus: () => textareaRef.current?.focus(), discard });

  return (
    <div className="flex w-full flex-col gap-1.5">
      <textarea
        ref={textareaRef}
        data-draft-registered=""
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        rows={2}
        maxLength={500}
        placeholder={`Note for ${thisPeriod(periodWord)}…`}
        aria-label={`Note for ${thisPeriod(periodWord)}`}
        className="w-full resize-none rounded-[var(--radius-lg)] bg-card-alt p-3 text-[13px] text-fg border border-field-line outline-none placeholder:text-dim-fg focus:ring-2 focus:ring-ink"
      />
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11.5px] text-muted-fg">
          {draft.length} / 500
          {dirty && !saving ? <span> · not saved yet</span> : null}
        </span>
        <SavedNote note={note} className="flex-1" />
        {hosted ? null : (
          // Saving an empty note is allowed: it is how a note gets cleared.
          <Button size="sm" variant={dirty ? "ink" : "soft"} onClick={save} disabled={!dirty || saving}>
            {dirty ? "Save note" : hasSaved ? "Saved" : "Nothing to save"}
          </Button>
        )}
      </div>
    </div>
  );
}

/* ─────────────────────── Date-log ─────────────────────── */

export function DateLogEditor({ goal, weekStart, weekEnd, periodWord, writeTs }) {
  const { entries } = useGoalInputs(goal?.id);
  const { captureBefore, settleAfter } = useTierFillFeedback(goal?.id);
  const { save, note, say } = useSaveEntry(goal?.id);
  const weekCount = useMemo(
    () =>
      entries.filter(
        (e) => e.ts >= weekStart.getTime() && e.ts < weekEnd.getTime(),
      ).length,
    [entries, weekStart, weekEnd],
  );

  // The days this window covers, up to today.
  const min = utcDay(weekStart.getTime());
  const lastDay = utcDay(weekEnd.getTime() - 1);
  const today = todayDay();
  const max = lastDay < today ? lastDay : today;
  const [day, setDay] = useState(() => {
    const middle = utcDay(writeTs ?? weekStart.getTime());
    return middle > max ? max : middle;
  });

  const add = () => {
    const entry = dayEntry(day, { min, max, taken: entries.map((e) => e.ts) });
    if (entry.error) {
      say({ kind: "failed", text: entry.error });
      return;
    }
    // F9 G1.1 — explicit-fill bracket.
    captureBefore();
    void save(entry.value, { ts: entry.ts });
    settleAfter();
  };

  return (
    <div className="flex flex-wrap items-center gap-2">
      <ValueChip value={weekCount} unit={weekCount === 1 ? "log" : "logs"} />
      <Input
        type="date"
        value={day}
        min={min}
        max={max}
        onChange={(e) => setDay(e.target.value)}
        aria-label={`Date to log, in ${thisPeriod(periodWord)}`}
        className="h-9 w-[150px] px-2 text-[12.5px]"
      />
      <Button size="sm" variant="soft" onClick={add}>
        <Plus size={12} />
        Log
      </Button>
      <SavedNote note={note} />
    </div>
  );
}

const utcDay = (ms) => dayOfEntry({ ts: ms });

/* ─────────────────────── Before-after ─────────────────────── */

const beforeAfterKey = (v) => `${v.baseline}|${v.current}`;

export function BeforeAfterEditor({ goal, weekStart, weekEnd, activeLabel, writeTs }) {
  const { entries } = useGoalInputs(goal?.id);
  const { save: saveEntry, note, saving } = useSaveEntry(goal?.id);
  const latest = useMemo(
    () => savedEntries(entries).filter((e) => e.ts <= weekEnd.getTime()).at(-1),
    [entries, weekEnd],
  );
  const initial = useMemo(() => {
    const b = Number(latest?.value?.baseline);
    const c = Number(latest?.value?.current);
    return {
      baseline: Number.isFinite(b) ? String(b) : "",
      current: Number.isFinite(c) ? String(c) : "",
    };
  }, [latest]);

  const { draft, setDraft, dirty, discard, settle } = useStoredDraft({
    goalId: goal?.id,
    slot: windowSlot(weekStart),
    initial,
    keyOf: beforeAfterKey,
  });
  const [error, setError] = useState(null);
  const baselineRef = useRef(null);
  const currentRef = useRef(null);

  // Returns `{ ok }` — a pair missing a number is NOT saved, and the host's
  // Save must keep the panel (and this draft) open when that happens.
  const save = () => {
    const ts = writeTs ?? midWeekTs(activeLabel);
    if (ts == null) return { ok: false };
    const baseline = Number(draft.baseline);
    const current = Number(draft.current);
    if (draft.baseline === "" || draft.current === "" || !Number.isFinite(baseline) || !Number.isFinite(current)) {
      setError("Both numbers are needed.");
      return { ok: false };
    }
    setError(null);
    if (saving) return { ok: false };
    const saved = saveEntry({ baseline, current }, {
      ts: tsAfter(ts, latest),
      failed: "Not saved. Your numbers are still here.",
      onSaved: () => settle(draft, { baseline: String(baseline), current: String(current) }),
    });
    return { ok: true, saved };
  };

  // Focus the first number that's missing — that is the one the error means.
  const focusFirstInvalid = () => {
    const baselineOk = draft.baseline !== "" && Number.isFinite(Number(draft.baseline));
    (baselineOk ? currentRef : baselineRef).current?.focus();
  };

  const hosted = useDraftFlush({ dirty, flush: save, focus: focusFirstInvalid, discard });

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <NumberField
        value={draft.baseline}
        onChange={(v) => setDraft((d) => ({ ...d, baseline: v }))}
        label="Baseline"
        inputRef={baselineRef}
      />
      <ArrowRight size={12} className="shrink-0 text-muted-fg" aria-hidden="true" />
      <NumberField
        value={draft.current}
        onChange={(v) => setDraft((d) => ({ ...d, current: v }))}
        label="Current"
        inputRef={currentRef}
      />
      {hosted ? (
        dirty && !saving ? <span className="text-[11.5px] text-muted-fg">not saved yet</span> : null
      ) : (
        <Button size="sm" variant="ink" onClick={save} disabled={!dirty || saving}>
          Save
        </Button>
      )}
      <SavedNote note={error ? { kind: "failed", text: error } : note} className="basis-full" />
    </div>
  );
}

/* ─────────────────────── Incident log ─────────────────────── */

/**
 * INCIDENT_LOG editor — one entry per incident, stored as
 *   { severity, downtime, link? }
 *
 * The check-in single-week view shows ONLY the incidents logged in
 * the active week. A "Log incident" inline form below the list lets
 * the user add a new one with ts = mid-week of the active week.
 *
 * Severity scale matches the dashboard widget: P1 (critical) → P4
 * (minor). The classifier doesn't enforce a specific severity scale
 * so we adopt the most common one.
 */
const SEVERITIES = [
  { id: "P1", label: "P1 · critical" },
  { id: "P2", label: "P2 · major" },
  { id: "P3", label: "P3 · minor" },
  { id: "P4", label: "P4 · low" },
];

const EMPTY_INCIDENT = Object.freeze({ severity: "P2", downtime: "", link: "" });
const incidentKey = (d) => `${d.downtime}|${d.link}`;

export function IncidentLogEditor({ goal, spec, weekStart, weekEnd, activeLabel, writeTs, periodWord }) {
  const { entries } = useGoalInputs(goal?.id);
  const { save, note, say, saving } = useSaveEntry(goal?.id);
  const { listRef, fallbackRef, removeEntry } = useRemoval(goal?.id);
  const inWindow = useMemo(
    () =>
      (entries || []).filter(
        (e) =>
          e.ts >= weekStart.getTime() &&
          e.ts < weekEnd.getTime() &&
          e.value &&
          typeof e.value === "object",
      ),
    [entries, weekStart, weekEnd],
  );

  const totalDowntime = inWindow.reduce(
    (sum, e) => sum + (Number(e.value?.downtime) || 0),
    0,
  );

  // Mode mirrors the dashboard widget: time-words → duration (minutes
  // required), anything else → count (each Log = +1 event, minutes
  // optional). Keeps the check-in UX honest with how the goal-spec
  // wants the budget to be measured.
  const unit = spec?.manual?.unit || "minutes";
  const isCountMode = inferIncidentEditorMode(unit) === "count";
  const noun = isCountMode ? singularUnit(unit) : "incident";

  const { draft, setDraft, dirty, discard, settle } = useStoredDraft({
    goalId: goal?.id,
    slot: windowSlot(weekStart),
    initial: EMPTY_INCIDENT,
    keyOf: incidentKey,
  });
  const { severity, downtime, link } = draft;
  const set = (patch) => setDraft((d) => ({ ...d, ...patch }));

  const trimmedDowntime = downtime.trim();
  const minutesValue =
    trimmedDowntime === "" ? null : Number(trimmedDowntime);
  // Count mode: blank duration is fine. Duration mode: blank is invalid.
  const canLog =
    trimmedDowntime === ""
      ? isCountMode
      : Number.isFinite(minutesValue) && minutesValue >= 0;

  const log = () => {
    if (!canLog) {
      say({ kind: "failed", text: "Add the minutes first." });
      return { ok: false };
    }
    const ts = writeTs ?? midWeekTs(activeLabel);
    if (ts == null) return { ok: false };
    if (saving) return { ok: false };
    const saved = save(
      {
        severity,
        ...(Number.isFinite(minutesValue) && minutesValue >= 0
          ? { downtime: minutesValue }
          : {}),
        ...(link.trim() ? { link: link.trim() } : {}),
      },
      {
        ts,
        failed: "Not saved. What you typed is still here.",
        onSaved: () => settle(draft, { ...EMPTY_INCIDENT, severity }),
      },
    );
    return { ok: true, saved };
  };

  // A half-typed incident goes out with the host's Save. The Log button
  // stays either way: one window can hold several.
  useDraftFlush({ dirty, flush: log, focus: () => fallbackRef.current?.focus(), discard });

  return (
    <div className="flex w-full max-w-[420px] flex-col gap-2">
      <div className="flex items-baseline justify-between text-[11.5px] text-muted-fg">
        <span>
          {inWindow.length} {noun}
          {inWindow.length === 1 ? "" : "s"} {thisPeriod(periodWord)}
        </span>
        {totalDowntime > 0 && <span>{totalDowntime} min in total</span>}
      </div>

      {inWindow.length > 0 && (
        <ul ref={listRef} className="flex flex-col gap-1 rounded-[var(--radius-lg)] bg-card-alt p-1.5">
          {inWindow.map((e, i) => (
            <li
              key={e.id || `${e.ts}-${i}`}
              className="flex items-center justify-between gap-2 text-[11.5px]"
            >
              <span className="flex items-center gap-1.5">
                <Badge tone="neutral">{e.value.severity || "P?"}</Badge>
                <span className="text-fg">{e.value.downtime ?? 0}m</span>
                {e.value.link && (
                  <a
                    href={e.value.link}
                    target="_blank"
                    rel="noreferrer"
                    className="truncate font-bold text-fg underline"
                  >
                    link
                  </a>
                )}
              </span>
              {canRemoveEntries(goal?.id) ? (
                <RemoveButton
                  what={`the ${e.value.severity || ""} ${noun}${Number.isFinite(e.value.downtime) ? ` of ${e.value.downtime} min` : ""}`}
                  onClick={() => removeEntry(e, capitalizeFirst(noun), i)}
                />
              ) : null}
            </li>
          ))}
        </ul>
      )}

      <div className="grid grid-cols-2 gap-2">
        <Field label="Severity">
          <Select
            value={severity}
            onChange={(ev) => set({ severity: ev.target.value })}
            size="sm"
            aria-label="Severity"
            className="w-full"
          >
            {SEVERITIES.map((s) => (
              <option key={s.id} value={s.id}>
                {s.label}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={isCountMode ? "Minutes (optional)" : "Minutes down"}>
          <Input
            ref={fallbackRef}
            type="number"
            min={0}
            value={downtime}
            onChange={(ev) => set({ downtime: ev.target.value })}
            className="h-9 px-2 text-[12.5px]"
          />
        </Field>
        <Field label="Link (optional)" className="col-span-2">
          <Input
            type="url"
            value={link}
            onChange={(ev) => set({ link: ev.target.value })}
            placeholder="https://…"
            className="h-9 px-2 text-[12.5px]"
          />
        </Field>
      </div>
      <div className="flex items-center justify-between gap-2">
        <SavedNote note={note} />
        <Button size="sm" onClick={log} disabled={!canLog || saving}>
          Log
        </Button>
      </div>
    </div>
  );
}

/* ─────────────────────── Recurring milestone ─────────────────────── */

/**
 * RECURRING_MILESTONE editor — a checklist that RESETS each period
 * (e.g. quarterly DR drills). Storage shape: one entry per period,
 *   { periodKey, items: [{id, label, done}] }
 *
 * Important: the editor scopes to the PERIOD the active week falls
 * in, NOT the active week itself. A quarterly milestone toggled in
 * W17 reflects in W18, W19, ... up to the quarter boundary — they
 * all share the same period entry. The write uses `ts = midWeekTs`
 * of the active week so the entry lives on a known weekday.
 */
export function RecurringMilestoneEditor({ goal, spec, activeLabel, writeTs }) {
  // (periodWord is not needed here — the cadence word comes from the spec.)
  const { entries } = useGoalInputs(goal?.id);
  const { save, note } = useSaveEntry(goal?.id);
  const { answers: contextAnswers } = useGoalContext(goal?.id);
  const cadence = spec.manual?.cadence || "quarterly";

  // Resolve the active period's key (e.g. "2026-Q2") from the explicit
  // write timestamp (the selected stepper window) or the active-label week.
  const activePeriodKey = useMemo(() => {
    const ts = writeTs ?? midWeekTs(activeLabel);
    return ts == null ? "all" : recurringPeriodKey(ts, cadence);
  }, [activeLabel, cadence, writeTs]);

  // Resolve identically to the Goals-page RecurringMilestoneWidget (shared
  // resolver: this period's entry → context answers → AI seed) so check-in and
  // Goals never disagree. An emptied period stays empty (no reseedOnEmpty).
  const latest = useMemo(
    () => (entries || []).filter((e) => e?.value?.periodKey === activePeriodKey).at(-1),
    [entries, activePeriodKey],
  );
  const items = useMemo(
    () => resolveMilestoneItems(latest?.value?.items, spec, contextAnswers),
    [latest, spec, contextAnswers],
  );

  const done = items.filter((i) => i.done).length;
  const total = items.length;
  const pct = total > 0 ? Math.round((done / total) * 100) : 0;

  const write = (next) => {
    const ts = writeTs ?? midWeekTs(activeLabel);
    if (ts == null) return;
    void save({ periodKey: activePeriodKey, items: next }, { ts: tsAfter(ts, latest) });
  };
  const toggle = (id) =>
    write(items.map((it) => (it.id === id ? { ...it, done: !it.done } : it)));
  const setEvidence = (id, text) =>
    write(
      items.map((it) =>
        it.id === id ? { ...it, evidence: text || undefined } : it,
      ),
    );

  return (
    <div className="flex w-full flex-col gap-1.5">
      <div className="flex items-baseline justify-between text-[11.5px] text-muted-fg">
        <span>
          {done} / {total} this {cadenceWord(cadence)} · {pct}%
        </span>
        <span className="text-muted-fg">{activePeriodKey}</span>
      </div>
      <div className="flex flex-col gap-1.5">
        {items.length === 0 ? (
          <span className="text-[11.5px] text-muted-fg">
            No checklist items yet — add them under the goal&apos;s &ldquo;Edit setup&rdquo; first.
          </span>
        ) : (
          items.map((it) => (
            <div key={it.id} className="flex flex-col gap-0.5">
              <button
                type="button"
                onClick={() => toggle(it.id)}
                aria-pressed={Boolean(it.done)}
                className={cn(
                  "flex w-fit items-center gap-1 rounded-[var(--radius-pill)] px-2.5 py-1 text-[12px] font-semibold transition-colors",
                  it.done ? "bg-mint text-mint-ink" : "bg-card-alt text-muted-fg hover:text-fg",
                )}
              >
                {it.done && <Check size={11} />}
                {it.label}
              </button>
              <div className="pl-1">
                <ItemEvidence
                  value={it.evidence}
                  variant="dark"
                  onSave={(t) => setEvidence(it.id, t)}
                />
              </div>
            </div>
          ))
        )}
      </div>
      <SavedNote note={note} />
    </div>
  );
}

/* ─────────────────────── Read-only: auto widgets ─────────────────────── */

export function AutoReadout({ value, unit, target, hint }) {
  return (
    <div className="flex items-center gap-2">
      <ValueChip value={value} unit={unit} target={target} suffix={target ? `${opLabel(target.op)} ${target.value}` : null} />
      {hint && <span className="text-[11.5px] text-muted-fg">{hint}</span>}
    </div>
  );
}

/* ─────────────────────── Stub for not-yet-supported kinds ─────────────────────── */

export function UnsupportedStub({ message }) {
  return (
    <div className="rounded-[var(--radius-lg)] bg-card-alt px-3 py-2 text-[12px] text-muted-fg">
      {/* Honest copy (audit #238): no inline editor is planned for these
          kinds — composed trackers fill per-period on their own widget,
          which is a design decision, not a pending feature. */}
      {message || "This tracker fills on its own goal widget — open the goal to log."}
    </div>
  );
}

/* ─────────────────────── primitives ─────────────────────── */

function StepButton({ onClick, children, primary, ref, ...rest }) {
  return (
    <button
      ref={ref}
      type="button"
      onClick={onClick}
      className={cn(
        "flex h-8 min-w-8 items-center justify-center rounded-[var(--radius-pill)] px-2 text-[12px] font-bold transition-colors disabled:cursor-not-allowed disabled:opacity-40",
        primary ? "bg-ink text-ink-on hover:opacity-90" : "bg-card-alt text-muted-fg hover:text-fg",
      )}
      {...rest}
    >
      {children}
    </button>
  );
}

function NumberField({ value, onChange, label, inputRef }) {
  return (
    <label className="flex items-center gap-1.5">
      <Label className="shrink-0">{label}</Label>
      <Input
        ref={inputRef}
        type="number"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="h-9 w-16 px-2 text-[12.5px]"
      />
    </label>
  );
}

function ValueChip({ value, unit, target, suffix }) {
  const numeric = Number(value);
  const display = Number.isFinite(numeric)
    ? formatNumber(numeric)
    : value == null
    ? "—"
    : String(value);
  const meetsTarget = evalMet(numeric, target);
  const toneClass =
    meetsTarget === true
      ? "bg-mint text-mint-ink"
      : meetsTarget === false
        ? "bg-peach text-peach-ink"
        : "bg-card-alt text-fg";
  return (
    <div className={cn("flex items-baseline gap-1 rounded-[var(--radius-lg)] px-2.5 py-1.5", toneClass)}>
      <span className="text-[13px] font-extrabold tabular-nums">{display}</span>
      {unit && <span className="text-[11px]">{unit}</span>}
      {suffix && <span className="text-[11px]">/ {suffix}</span>}
    </div>
  );
}

/* ─────── helpers ─────── */

/** Numeric-valued entries inside [start, end), in store (ts-ascending) order. */
function numericEntriesInWindow(entries, start, end) {
  if (!Array.isArray(entries)) return [];
  const s = start.getTime();
  const e = end.getTime();
  return entries.filter(
    (entry) => entry.ts >= s && entry.ts < e && Number.isFinite(Number(entry.value)),
  );
}

function capitalizeFirst(s) {
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : s;
}

function evalMet(value, target) {
  if (!target || target.value == null || !Number.isFinite(Number(value))) {
    return null;
  }
  const v = Number(value);
  if (target.op === ">=") return v >= target.value;
  if (target.op === "<=") return v <= target.value;
  if (target.op === "=") return Math.abs(v - target.value) < 0.01 * Math.abs(target.value || 1);
  return null;
}

function formatNumber(n) {
  if (Math.abs(n) >= 1000) return n.toLocaleString();
  if (Number.isInteger(n)) return String(n);
  return n.toFixed(2).replace(/\.?0+$/, "");
}



function cadenceWord(cadence) {
  switch (cadence) {
    case "daily":     return "day";
    case "weekly":    return "week";
    case "biweekly":  return "fortnight";
    case "monthly":   return "month";
    case "quarterly": return "quarter";
    case "yearly":    return "year";
    default:          return "period";
  }
}

/**
 * Mode inference for the IncidentLogEditor — mirrors `inferMode` in
 * the dashboard widget. If you grow either set, sync both files (and
 * the evidence resolver in features/evidence/goal-readings.js).
 */
const INCIDENT_EDITOR_DURATION_UNITS = new Set([
  "minute",
  "minutes",
  "min",
  "mins",
  "m",
  "hour",
  "hours",
  "hr",
  "hrs",
  "h",
  "second",
  "seconds",
  "sec",
  "secs",
  "s",
]);

function inferIncidentEditorMode(unit) {
  if (typeof unit !== "string") return "duration";
  const u = unit.toLowerCase().trim();
  if (INCIDENT_EDITOR_DURATION_UNITS.has(u)) return "duration";
  return "count";
}

function singularUnit(unit) {
  if (typeof unit !== "string" || !unit.trim()) return "incident";
  const u = unit.trim();
  if (/ies$/i.test(u)) return `${u.slice(0, -3)}y`;
  if (/s$/i.test(u)) return u.slice(0, -1);
  return u;
}
