"use client";

import { useEffect, useRef, useState } from "react";
import {
  Check,
  ChevronRight,
  Download,
  FlaskConical,
  Plus,
  Trash2,
} from "lucide-react";
import {
  Badge,
  Button,
  Card,
  ConfirmDialog,
  Field,
  IconButton,
  Input,
  Label,
  Select,
} from "@/components/ui";
import { goalWeightsOff } from "@espace-devhub/shared/goal-specs";
import { cn } from "@/lib/cn";
import { dueStatus } from "@/lib/date";
import {
  addL1,
  addL2,
  GOAL_CATEGORIES,
  GOAL_PRIORITIES,
  loadTestGoals,
  removeL1,
  removeL2,
  retryGoalsSave,
  updateL1,
  updateL2,
} from "./goals-store";
import { useGoals } from "./use-goals";
import { GoalsImport } from "./goals-import";
import { PastCycles } from "./past-cycles";
import { ArchivedSharedGoals } from "@/features/assigned-goals";

/**
 * L1 / L2 goal tree editor.
 *
 * Mirrors Zoho People's KRA module. A user has many L1 goals; each L1 has
 * N L2 sub-goals. Edits save by themselves (goals-store.js); a new objective
 * or goal is a draft until it has a title, and only then is it saved.
 *
 * We deliberately do NOT capture `status`/`progress` — the AI Analyst
 * classifies each goal and a widget derives progress from the
 * integrations (or via the user answering a per-goal manual widget).
 *
 * Every L2 field the AI sees during classification is set here. Richer
 * data → better widget choices. The rubric + description pair is the
 * single biggest signal the AI uses to pick between an AUTO code metric
 * and a MANUAL counter / milestone / etc.
 */
// The curated test tree is a development aid; it has no business in a
// production toolbar next to real goals.
const SHOW_TEST_GOALS = process.env.NODE_ENV !== "production";

/** `nextStep` is what to do once there are goals, shown right under the count. */
export function GoalsEditor({ nextStep = null }) {
  const { total, weights, editing, fetched, error } = useGoals();
  const { l1s, draftIds, saveState } = editing;
  const [importing, setImporting] = useState(false);
  // { title, body, confirmLabel, run } of the question on screen, or null.
  const [question, setQuestion] = useState(null);
  // The objective or goal just added: its title takes the focus.
  const [added, setAdded] = useState(null);
  const headingRef = useRef(null);

  function addObjective() {
    setAdded(addL1());
  }

  // Replace the entire tree with the curated test set. Always confirmed —
  // even on an empty tree it's a whole-tree write that's easy to misclick.
  function handleLoadTest() {
    setQuestion({
      title: total.l1s > 0 ? "Replace your goals with the test set?" : "Load the test goals?",
      body:
        total.l1s > 0
          ? `Your ${count(total.l1s, "objective")} and ${count(total.l2s, "goal")} move to Past cycles. Their trackers and readings don't carry over.`
          : "Adds 13 goals, one per kind of tracker plus a delegated one and one with setup questions.",
      confirmLabel: total.l1s > 0 ? "Replace goals" : "Load goals",
      run: () => void loadTestGoals(),
    });
  }

  const weightTone =
    weights.total === 100 ? "mint" : weights.total > 100 ? "peach" : "neutral";
  const empty = l1s.length === 0;
  const status = { saveState, error, draftCount: draftIds.length };
  const tools = { ask: setQuestion, added, onAdded: setAdded, status };

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-1.5">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
          <h2
            ref={headingRef}
            tabIndex={-1}
            className="m-0 text-[18px] font-bold tracking-[-0.01em] text-fg outline-none"
          >
            {count(total.l1s, "objective")}, {count(total.l2s, "goal")}
          </h2>
          {empty ? null : (
            <Badge tone={weightTone}>
              {weights.total}% weighted
              {weights.remaining > 0 ? ` · ${weights.remaining}% left` : ""}
            </Badge>
          )}
          <span role="status" className="text-[12.5px] text-muted-fg">
            <SaveNote {...status} />
          </span>
        </div>
        <p className="m-0 max-w-xl text-[13px] leading-[1.5] text-muted-fg">
          An objective is a heading from your plan; the goals under it are what you&apos;re
          measured on. Changes save as you type.
        </p>
      </div>

      {error ? (
        <Card
          tone="peach"
          radius="lg"
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3"
        >
          <span className="min-w-[220px] flex-1 text-[13px] leading-[1.45] text-peach-ink">
            {error.code === "goals_conflict"
              ? "Your last edit wasn't saved: these goals were changed somewhere else. You now see the latest version, so make your edit again."
              : `${
                  !fetched
                    ? "Your goals couldn't be loaded"
                    : saveState === "undone"
                      ? "Your last change wasn't saved, so it was undone"
                      : "Your last change wasn't saved"
                }. ${error.message || "The server didn't respond."}`}
          </span>
          {saveState === "failed" ? (
            <Button size="sm" variant="soft" onClick={() => void retryGoalsSave()}>
              Try again
            </Button>
          ) : null}
        </Card>
      ) : null}

      {nextStep}

      {empty && !fetched ? null : (
        <div className="flex flex-wrap items-center gap-2">
          {empty ? null : (
            <Button variant="soft" size="sm" onClick={addObjective}>
              <Plus size={14} /> Add objective
            </Button>
          )}
          {empty && !importing ? null : (
            <Button
              variant={importing ? "ink" : "soft"}
              size="sm"
              onClick={() => setImporting((v) => !v)}
            >
              <Download size={14} />
              {importing ? "Hide import" : "Import file (Zoho export)"}
            </Button>
          )}
          {SHOW_TEST_GOALS ? (
            <div className="sm:ml-auto">
              <Button variant="soft" size="sm" onClick={handleLoadTest}>
                <FlaskConical size={14} /> Load test goals
              </Button>
            </div>
          ) : null}
        </div>
      )}

      {importing ? <GoalsImport onClose={() => setImporting(false)} /> : null}

      <div className="flex flex-col gap-2.5">
        {l1s.map((l1) => (
          <L1Card key={l1.id} l1={l1} l1s={l1s} draftIds={draftIds} tools={tools} />
        ))}
        {empty && fetched && !importing ? (
          <EmptyHint onAdd={addObjective} onImport={() => setImporting(true)} />
        ) : null}
      </div>

      {/* Archived prior trees (F2 v1) — replace imports freeze the
          outgoing tree here instead of destroying it. */}
      <PastCycles />
      <ArchivedSharedGoals />

      <ConfirmDialog
        open={question !== null}
        title={question?.title}
        body={question?.body}
        confirmLabel={question?.confirmLabel}
        onClose={() => setQuestion(null)}
        onConfirm={() => {
          question.run();
          setQuestion(null);
          // The button that asked may be gone with what it removed.
          headingRef.current?.focus({ preventScroll: true });
        }}
      />
    </div>
  );
}

const count = (n, noun) => `${n} ${noun}${n === 1 ? "" : "s"}`;

/** Whether what is on screen is saved, in words. Shown on top and in the open objective. */
function SaveNote({ saveState, error, draftCount }) {
  if (saveState === "failed" || error) return <span className="font-semibold text-peach-text">Not saved</span>;
  if (saveState === "saving") return "Saving…";
  if (draftCount > 0) return "Untitled items aren't saved yet";
  if (saveState === "saved") {
    return (
      <span className="inline-flex items-center gap-1">
        <Check size={13} aria-hidden="true" /> Saved
      </span>
    );
  }
  return null;
}

const FIRST_STEPS = [
  ["Add an objective", "A heading from your performance plan, such as “Quality”."],
  ["Add the goals under it", "What you are measured on, with its target, due date and achievement levels."],
  ["Set up trackers", "The analyst reads each goal and suggests how to track it. You approve every one."],
];

function EmptyHint({ onAdd, onImport }) {
  return (
    <Card padding={24}>
      <div className="text-[15px] font-bold text-fg">Start with your performance plan</div>
      <ol className="m-0 mt-3 flex list-none flex-col gap-2.5 p-0">
        {FIRST_STEPS.map(([title, body], i) => (
          <li key={title} className="flex gap-3">
            <span
              aria-hidden="true"
              className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-card-alt text-[12px] font-bold tabular-nums"
            >
              {i + 1}
            </span>
            <span className="min-w-0 text-[13px] leading-[1.5]">
              <span className="font-bold text-fg">{title}.</span> <span className="text-muted-fg">{body}</span>
            </span>
          </li>
        ))}
      </ol>
      <div className="mt-5 flex flex-wrap gap-2">
        <Button size="sm" onClick={onAdd}>
          <Plus size={14} /> Add objective
        </Button>
        <Button size="sm" variant="soft" onClick={onImport}>
          <Download size={14} /> Import file (Zoho export)
        </Button>
      </div>
    </Card>
  );
}

/* ────────────────────────────── L1 ────────────────────────────── */

/**
 * One objective. Closed it is a single row, so a six-objective plan reads as
 * six rows; open it shows its own fields and the goals under it. A new
 * objective (no title yet) starts open.
 */
function L1Card({ l1, l1s, draftIds, tools }) {
  const [open, setOpen] = useState(!l1.title);
  const draft = draftIds.includes(l1.id);
  const l2Weight = l1.l2s.reduce((s, l2) => s + (Number(l2.weightage) || 0), 0);
  const goalCount = `${l1.l2s.length} ${l1.l2s.length === 1 ? "goal" : "goals"}`;
  const weightOff = goalWeightsOff(l1, l1s) !== null;
  return (
    <Card padding={0}>
      <div className="flex items-center gap-2 pr-4">
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          className="flex min-w-0 flex-1 items-center gap-3 rounded-[var(--radius-xl)] py-4 pl-4 text-left"
        >
          <ChevronRight
            size={16}
            aria-hidden="true"
            className={cn("shrink-0 text-muted-fg transition-transform", open ? "rotate-90" : "")}
          />
          <span className="flex min-w-0 flex-1 flex-col gap-1 sm:flex-row sm:items-center sm:justify-between sm:gap-3">
            <span className="min-w-0 text-[15px] font-bold leading-[1.35] text-fg">
              {l1.title || "New objective"}
            </span>
            <span className="flex shrink-0 flex-wrap items-center gap-2 text-[12.5px] text-muted-fg">
              {draft ? <Badge tone="lemon">Not saved yet</Badge> : null}
              {goalCount} · {Number(l1.weightage) || 0}% weight
              {weightOff ? <Badge tone="lemon">Goal weights add up to {l2Weight}%</Badge> : null}
            </span>
          </span>
        </button>
        <IconButton
          label={`Remove objective ${l1.title || "(untitled)"}`}
          size="sm"
          onCard
          onClick={() => {
            // Nothing written and never saved: nothing to ask about.
            if (draft && l1.l2s.length === 0) {
              removeL1(l1.id);
              return;
            }
            tools.ask({
              title: `Remove “${l1.title || "New objective"}”?`,
              body: l1.l2s.length
                ? `This also removes the ${count(l1.l2s.length, "goal")} under it: ${listTitles(l1.l2s)}. This can't be undone.`
                : "It has no goals under it. This can't be undone.",
              confirmLabel: "Remove objective",
              run: () => removeL1(l1.id),
            });
          }}
        >
          <Trash2 size={14} />
        </IconButton>
      </div>
      {open ? (
        <L1Form l1={l1} draft={draft} draftIds={draftIds} goalCount={goalCount} l2Weight={l2Weight} tools={tools} />
      ) : null}
    </Card>
  );
}

/** "A", "B" and 3 more — the goals a removal takes with it. */
function listTitles(l2s) {
  const names = l2s.map((l2) => `“${l2.title || "Untitled goal"}”`);
  if (names.length <= 3) return names.join(", ");
  return `${names.slice(0, 2).join(", ")} and ${names.length - 2} more`;
}

/** The title field of an objective or a goal. A new one takes the focus. */
function TitleInput({ isNew, onFocused, ...props }) {
  const ref = useRef(null);
  useEffect(() => {
    if (!isNew) return;
    ref.current?.querySelector("input")?.focus();
    onFocused();
    // Once per added item.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isNew]);
  return (
    <span ref={ref} className="block">
      <Input {...props} />
    </span>
  );
}

function L1Form({ l1, draft, draftIds, goalCount, l2Weight, tools }) {
  return (
    <div className="border-t border-line p-4 sm:p-5">
      <Field
        label="Objective title"
        hint={draft ? "This objective is saved once it has a title." : undefined}
      >
        <TitleInput
          isNew={tools.added === l1.id}
          onFocused={() => tools.onAdded(null)}
          value={l1.title}
          onChange={(e) => updateL1(l1.id, { title: e.target.value })}
          placeholder="Achieve 100% compliance with client-specific uptime SLAs…"
        />
      </Field>

      <div className="mt-2 grid grid-cols-1 gap-3 sm:grid-cols-[1fr_160px_160px]">
        <Field label="Code (optional)">
          <Input
            value={l1.code}
            onChange={(e) => updateL1(l1.id, { code: e.target.value })}
            placeholder="R-L0-3-PSCS-L1-06"
          />
        </Field>
        <Field label="Category">
          <CategorySelect
            value={l1.category}
            onChange={(v) => updateL1(l1.id, { category: v })}
          />
        </Field>
        <Field label="Weight %">
          <Input
            type="number"
            min={0}
            max={100}
            value={l1.weightage}
            onChange={(e) =>
              updateL1(l1.id, { weightage: clampPct(e.target.value) })
            }
          />
        </Field>
      </div>

      <Field
        label="Short description"
        hint="One or two sentences of context."
        className="mt-2"
      >
        <Input
          value={l1.description}
          onChange={(e) => updateL1(l1.id, { description: e.target.value })}
          placeholder="Keep client-facing dev environments recoverable within SLA."
        />
      </Field>

      <Field
        label="Achievement levels"
        hint="What counts as Not achieved, Achieved, Over achieved and Role model. One per line."
        className="mt-2"
      >
        <textarea
          rows={4}
          value={l1.rubric}
          onChange={(e) => updateL1(l1.id, { rubric: e.target.value })}
          placeholder="- Achieved: 100% adherence to all client SLAs AND developer environments restored in ≤ 2 hours…"
          className="w-full resize-y rounded-[var(--radius-lg)] bg-card-alt p-3.5 text-[13.5px] text-fg border border-field-line outline-none placeholder:text-dim-fg focus:ring-2 focus:ring-ink"
        />
      </Field>

      <div className="mt-4 rounded-[var(--radius-lg)] bg-card-alt p-2.5 sm:p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <Label>
            {goalCount} · weights add up to {l2Weight}%
          </Label>
          <span className="flex items-center gap-3 text-[12.5px] text-muted-fg">
            <SaveNote {...tools.status} />
            <Button variant="soft" size="sm" onClick={() => tools.onAdded(addL2(l1.id))}>
              <Plus size={14} /> Add goal
            </Button>
          </span>
        </div>
        <div className="flex flex-col gap-2">
          {l1.l2s.map((l2) => (
            <L2Card key={l2.id} l1Id={l1.id} l2={l2} draft={draftIds.includes(l2.id)} parentDraft={draft} tools={tools} />
          ))}
          {l1.l2s.length === 0 ? (
            <div className="py-2 text-[12px] text-muted-fg">
              No goals yet. Add the specific goals that roll up to this objective.
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}

/* ────────────────────────────── L2 ────────────────────────────── */

/**
 * L2 card. Collapsed by default to a compact row (code + title + weight +
 * priority + due date) so long trees stay scannable. Click the chevron to
 * expand into the full form (description, rubric, start/due, category).
 */
function L2Card({ l1Id, l2, draft, parentDraft, tools }) {
  // Expanded when the card is empty (freshly added) OR if the user toggles it.
  const isEmpty = !l2.title && !l2.rubric && !l2.description;
  const [expanded, setExpanded] = useState(isEmpty);

  return (
    <Card radius="lg" padding={0}>
      <L2Summary
        l2={l2}
        expanded={expanded}
        onToggle={() => setExpanded((v) => !v)}
        onRemove={() => {
          if (isEmpty) {
            removeL2(l1Id, l2.id);
            return;
          }
          tools.ask({
            title: `Remove “${l2.title || "Untitled goal"}”?`,
            body: "The goal leaves your plan, your pages and your reviews. This can't be undone.",
            confirmLabel: "Remove goal",
            run: () => removeL2(l1Id, l2.id),
          });
        }}
      />
      {expanded ? <L2Form l1Id={l1Id} l2={l2} draft={draft} parentDraft={parentDraft} tools={tools} /> : null}
    </Card>
  );
}

function L2Summary({ l2, expanded, onToggle, onRemove }) {
  // Toggle and Remove are siblings: a button can't contain a button.
  return (
    <div className="flex w-full items-center gap-2 pr-3 hover:bg-card-alt">
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={expanded}
        className="flex min-w-0 flex-1 items-center gap-3 py-2 pl-3 text-left"
      >
        <ChevronRight
          size={14}
          aria-hidden="true"
          className={cn("shrink-0 text-muted-fg transition-transform", expanded ? "rotate-90" : "")}
        />
        <span className="flex min-w-0 flex-1 flex-col gap-0.5 sm:flex-row sm:items-center sm:gap-3">
          {l2.code ? (
            <span className="shrink-0 font-mono text-[11px] font-bold text-muted-fg">{l2.code}</span>
          ) : null}
          <span className="min-w-0 flex-1 text-[13px] font-medium leading-[1.4] sm:truncate">
            {l2.title || <span className="text-muted-fg">Untitled goal</span>}
          </span>
        </span>
        <SummaryChips l2={l2} />
      </button>
      <IconButton label={`Remove goal ${l2.title || "(untitled)"}`} size="sm" onCard onClick={onRemove}>
        <Trash2 size={13} />
      </IconButton>
    </div>
  );
}

function SummaryChips({ l2 }) {
  const chips = [];
  if (Number(l2.weightage) > 0) {
    chips.push({ key: "w", label: `${l2.weightage}%`, tone: "neutral" });
  }
  if (l2.priority) {
    chips.push({
      key: "p",
      label: `${l2.priority[0].toUpperCase()}${l2.priority.slice(1)}`,
      // Priority is a fact about the goal, not a state it is in: no tint.
      tone: "neutral",
    });
  }
  if (l2.dueDate) {
    // F4 — the date finally knows what day it is: overdue reads peach,
    // inside a week reads lemon, far-off stays neutral.
    const due = dueStatus(l2.dueDate);
    chips.push({
      key: "d",
      label:
        due?.state === "overdue"
          ? `Overdue ${fmtDate(l2.dueDate)}`
          : `Due ${fmtDate(l2.dueDate)}`,
      tone:
        due?.state === "overdue"
          ? "peach"
          : due?.state === "due_soon"
            ? "lemon"
            : "neutral",
    });
  }
  if (chips.length === 0) return null;
  return (
    <div className="hidden shrink-0 items-center gap-1.5 md:flex">
      {chips.map((c) => (
        <Badge key={c.key} tone={c.tone}>
          {c.label}
        </Badge>
      ))}
    </div>
  );
}

function L2Form({ l1Id, l2, draft, parentDraft, tools }) {
  const patch = (p) => updateL2(l1Id, l2.id, p);
  return (
    <div className="border-t border-line p-3">
      <Field
        label="Goal title"
        hint={
          parentDraft
            ? "This goal is saved once its objective has a title."
            : draft
              ? "One line on what you're accountable for. The goal is saved once it has a title."
              : "One line on what you're accountable for."
        }
      >
        <TitleInput
          isNew={tools.added === l2.id}
          onFocused={() => tools.onAdded(null)}
          value={l2.title}
          onChange={(e) => patch({ title: e.target.value })}
          placeholder="Reduce post-delivery defects to ≤10% per quarter"
        />
      </Field>

      <div className="mt-2 grid grid-cols-1 gap-3 sm:grid-cols-[1fr_1fr_120px]">
        <Field label="Code (optional)">
          <Input
            value={l2.code}
            onChange={(e) => patch({ code: e.target.value })}
            placeholder="R-L0-3-PSCS-L2-06-01"
          />
        </Field>
        <Field label="Category">
          <CategorySelect
            value={l2.category}
            onChange={(v) => patch({ category: v })}
          />
        </Field>
        <Field label="Weight %">
          <Input
            type="number"
            min={0}
            max={100}
            value={l2.weightage}
            onChange={(e) => patch({ weightage: clampPct(e.target.value) })}
          />
        </Field>
      </div>

      <Field
        label="Description"
        hint="Scope, stakeholders and what done looks like. Helps the analyst pick the right tracker."
        className="mt-2"
      >
        <textarea
          rows={2}
          value={l2.description}
          onChange={(e) => patch({ description: e.target.value })}
          placeholder="Defects are tracked on the quality dashboard. Scope is the payments squad only."
          className="w-full resize-y rounded-[var(--radius-lg)] bg-card-alt p-3.5 text-[13.5px] text-fg border border-field-line outline-none placeholder:text-dim-fg focus:ring-2 focus:ring-ink"
        />
      </Field>

      <Field
        label="Achievement levels"
        hint="What counts as Not achieved, Achieved, Over achieved and Role model. One per line. They decide how the goal is tracked and graded."
        className="mt-2"
      >
        <textarea
          rows={3}
          value={l2.rubric}
          onChange={(e) => patch({ rubric: e.target.value })}
          placeholder={
            "- Achieved: ≤10% defects per quarter\n- Over achieved: ≤5%\n- Role model: zero defects + documented RCA cadence"
          }
          className="w-full resize-y rounded-[var(--radius-lg)] bg-card-alt p-3.5 text-[13.5px] text-fg border border-field-line outline-none placeholder:text-dim-fg focus:ring-2 focus:ring-ink"
        />
      </Field>

      <div className="mt-2 grid grid-cols-1 gap-3 sm:grid-cols-[140px_160px_160px]">
        <Field label="Priority">
          <PrioritySelect
            value={l2.priority}
            onChange={(v) => patch({ priority: v })}
          />
        </Field>
        <Field label="Start date">
          <Input
            type="date"
            value={l2.startDate}
            onChange={(e) => patch({ startDate: e.target.value })}
          />
        </Field>
        <Field label="Due date">
          <Input
            type="date"
            value={l2.dueDate}
            onChange={(e) => patch({ dueDate: e.target.value })}
          />
        </Field>
      </div>
    </div>
  );
}

/* ────────────────────────────── shared ────────────────────────────── */

function PrioritySelect({ value, onChange }) {
  return (
    <Select
      tone="default"
      value={value || ""}
      onChange={(e) => onChange(e.target.value)}
      className="w-full"
    >
      {GOAL_PRIORITIES.map((p) => (
        <option key={p.value} value={p.value}>
          {p.label}
        </option>
      ))}
    </Select>
  );
}

function CategorySelect({ value, onChange }) {
  return (
    <Select
      tone="default"
      value={value || ""}
      onChange={(e) => onChange(e.target.value)}
      className="w-full"
    >
      {GOAL_CATEGORIES.map((c) => (
        <option key={c.value} value={c.value}>
          {c.label}
        </option>
      ))}
    </Select>
  );
}

function clampPct(raw) {
  const n = Number(raw);
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(100, Math.round(n)));
}

function fmtDate(iso) {
  if (!iso) return "";
  try {
    return new Date(iso + "T00:00:00Z").toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
    });
  } catch {
    return iso;
  }
}
