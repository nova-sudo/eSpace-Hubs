"use client";

import { useState } from "react";
import {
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
 * N L2 sub-goals. The tree lives in localStorage — no backend, no auth.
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

export function GoalsEditor() {
  const { goals, total, weights, error } = useGoals();
  const [importing, setImporting] = useState(false);

  // Replace the entire tree with the curated test set. Always confirmed —
  // even on an empty tree it's a whole-tree write that's easy to misclick.
  function handleLoadTest() {
    const hasData = goals.l1s.length > 0;
    if (
      !confirm(
        hasData
          ? "Replace your current goal tree with the test set?\n\n" +
              "13 test L2s will be loaded — one per tracker kind plus a delegated " +
              "and a setup-questions case. Your current tree is archived under Past cycles, " +
              "but its trackers and readings won't carry over."
          : "Load the test set? 13 test L2s will be added — one per tracker kind plus a delegated and a setup-questions case.",
      )
    ) {
      return;
    }
    void loadTestGoals();
  }

  const weightTone =
    weights.total === 100 ? "mint" : weights.total > 100 ? "peach" : "neutral";

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-1.5">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
          <h2 className="m-0 text-[18px] font-bold tracking-[-0.01em] text-fg">
            {total.l1s} {total.l1s === 1 ? "objective" : "objectives"}, {total.l2s}{" "}
            {total.l2s === 1 ? "goal" : "goals"}
          </h2>
          <Badge tone={weightTone}>
            {weights.total}% weighted
            {weights.remaining > 0 ? ` · ${weights.remaining}% left` : ""}
          </Badge>
        </div>
        <p className="m-0 max-w-xl text-[13px] leading-[1.5] text-muted-fg">
          An objective is a heading from your plan; the goals under it are what you&apos;re
          measured on. The rubric and description decide how each one is tracked.
        </p>
      </div>

      {error ? (
        <Card
          tone="peach"
          radius="lg"
          className="flex flex-wrap items-center gap-3"
        >
          <span className="text-[13px] leading-[1.45] text-peach-ink">
            Your last edit didn&apos;t save
            {error.code === "goals_conflict"
              ? " — this tree was changed somewhere else and has been refreshed. Re-apply your edit."
              : ` — ${error.message || "the server didn't respond"}. Re-apply your edit.`}
          </span>
        </Card>
      ) : null}

      <div className="flex flex-wrap items-center gap-2">
        <Button variant="soft" size="sm" onClick={addL1}>
          <Plus size={14} /> Add objective
        </Button>
        <Button
          variant={importing ? "ink" : "soft"}
          size="sm"
          onClick={() => setImporting((v) => !v)}
        >
          <Download size={14} />
          {importing ? "Hide import" : "Import file (Zoho export)"}
        </Button>
        {SHOW_TEST_GOALS ? (
          <div className="sm:ml-auto">
            <Button variant="soft" size="sm" onClick={handleLoadTest}>
              <FlaskConical size={14} /> Load test goals
            </Button>
          </div>
        ) : null}
      </div>

      {importing ? <GoalsImport onClose={() => setImporting(false)} /> : null}

      <div className="flex flex-col gap-2.5">
        {goals.l1s.map((l1) => (
          <L1Card key={l1.id} l1={l1} l1s={goals.l1s} />
        ))}
        {goals.l1s.length === 0 ? <EmptyHint /> : null}
      </div>

      {/* Archived prior trees (F2 v1) — replace imports freeze the
          outgoing tree here instead of destroying it. */}
      <PastCycles />
      <ArchivedSharedGoals />
    </div>
  );
}

function EmptyHint() {
  return (
    <Card className="text-center">
      <div className="text-[15px] font-bold text-fg">No goals yet</div>
      <p className="mt-1 text-[13px] text-muted-fg">
        Add an objective from your performance plan, then the goals under it.
      </p>
      <div className="mt-4 flex justify-center">
        <Button size="sm" onClick={addL1}>
          <Plus size={14} /> Add objective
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
function L1Card({ l1, l1s }) {
  const [open, setOpen] = useState(!l1.title);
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
            if (confirm(`Remove "${l1.title || "untitled"}" and all the goals under it?`)) {
              removeL1(l1.id);
            }
          }}
        >
          <Trash2 size={14} />
        </IconButton>
      </div>
      {open ? <L1Form l1={l1} goalCount={goalCount} l2Weight={l2Weight} /> : null}
    </Card>
  );
}

function L1Form({ l1, goalCount, l2Weight }) {
  return (
    <div className="border-t border-line p-4 sm:p-5">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-[1fr_160px_160px]">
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
        <Field label="Weightage %">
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

      <Field label="Goal statement" className="mt-2">
        <Input
          value={l1.title}
          onChange={(e) => updateL1(l1.id, { title: e.target.value })}
          placeholder="Achieve 100% compliance with client-specific uptime SLAs…"
        />
      </Field>

      <Field
        label="Short description"
        hint="One or two sentences — more context than the title, less detail than the rubric."
        className="mt-2"
      >
        <Input
          value={l1.description}
          onChange={(e) => updateL1(l1.id, { description: e.target.value })}
          placeholder="Keep client-facing dev environments recoverable within SLA."
        />
      </Field>

      <Field
        label="Achievement rubric"
        hint="Not Achieved / Achieved / Over Achieved / Role Model — one per line."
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
        <div className="mb-3 flex items-center justify-between">
          <Label>
            {goalCount} · weights add up to {l2Weight}%
          </Label>
          <Button variant="soft" size="sm" onClick={() => addL2(l1.id)}>
            <Plus size={14} /> Add goal
          </Button>
        </div>
        <div className="flex flex-col gap-2">
          {l1.l2s.map((l2) => (
            <L2Card key={l2.id} l1Id={l1.id} l2={l2} />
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
function L2Card({ l1Id, l2 }) {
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
          if (confirm(`Remove "${l2.title || "untitled"}"?`)) {
            removeL2(l1Id, l2.id);
          }
        }}
      />
      {expanded ? <L2Form l1Id={l1Id} l2={l2} /> : null}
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

function L2Form({ l1Id, l2 }) {
  const patch = (p) => updateL2(l1Id, l2.id, p);
  return (
    <div className="border-t border-line p-3">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-[1fr_1fr_120px]">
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
        <Field label="Weightage %">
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
        label="Title"
        hint="The one-line statement of what you're accountable for."
        className="mt-2"
      >
        <Input
          value={l2.title}
          onChange={(e) => patch({ title: e.target.value })}
          placeholder="Reduce post-delivery defects to ≤10% per quarter"
        />
      </Field>

      <Field
        label="Description"
        hint="Extra context that isn't the rubric — scope, stakeholders, what 'done' looks like in one paragraph."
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
        label="Rubric"
        hint="Not achieved / Achieved / Over / Role-model — one per line."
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
