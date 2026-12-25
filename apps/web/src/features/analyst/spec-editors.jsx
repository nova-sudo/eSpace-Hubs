"use client";

/**
 * Shared spec-setup editors.
 *
 * These were born inside the Review pane (where they edit a PENDING,
 * freshly-classified spec before commit). They're extracted here so a
 * SECOND surface — the per-widget "edit setup" modal (goal-widgets) —
 * can reuse the exact same controls to edit a COMMITTED spec in place.
 * One editor, two entry points; no drift.
 *
 * Two layers:
 *   - Low-level pieces (`ScorecardEditor`, `ComponentEditorRow`,
 *     `RepoPicker`, `JobPicker`, `RubricCriteriaEditor`, `patchFilter`,
 *     `defaultSourceFor`, `defaultManualFor`) — take options as props,
 *     no data fetching. The Review pane imports these and feeds its own
 *     repo/job option lists.
 *   - `SpecSetupEditor` — a self-contained wrapper that fetches its own
 *     repo/job options and renders the right editor for a whole spec
 *     (ScorecardEditor for SCORECARD, a target + scope editor for a
 *     single-widget spec). The edit-setup modal uses this.
 */

import { useMemo, useState } from "react";
import { Select, Checkbox, Input, Label } from "@/components/ui";
import { SPEC_KIND_META, SPEC_VARIANTS, ALL_SPEC_KINDS } from "@/features/goal-specs";
import {
  useCombinedMergedSince,
  listReposFromMrs,
  useJenkinsJobs,
  useLabelOptions,
  DEFAULT_ASSISTED_LABELS,
  useJiraTickets,
  parseTicketTypes,
} from "@/features/integrations";
import { isoDaysAgo } from "@/lib/date";
import { EnvironmentsEditor } from "./environments-editor";

/**
 * Apply a `source.filter[key]` change to a spec.source, returning the
 * new source object (or null when filter would become empty). Null /
 * empty value deletes the key; a non-empty value sets it.
 */
export function patchFilter(source, key, value) {
  if (!source) return null;
  if (!value) {
    if (!source.filter) return source;
    const next = { ...source.filter };
    delete next[key];
    return {
      ...source,
      filter: Object.keys(next).length > 0 ? next : null,
    };
  }
  return {
    ...source,
    filter: { ...(source.filter || {}), [key]: value },
  };
}

/**
 * Repo scope chip. Dropdown when we discovered repo names from the
 * user's merged-PR history; free-text input otherwise so the field is
 * never useless. "All repos" is always the first dropdown option and
 * maps to null on the spec (clears the filter).
 */
export function RepoPicker({ value, options, onChange }) {
  const hasOptions = options.length > 0;
  const allOptions = useMemo(() => {
    const out = [...options];
    if (value && !out.includes(value)) out.unshift(value);
    return out;
  }, [options, value]);

  return (
    <div className="flex flex-wrap items-center gap-2 rounded-[var(--radius-lg)] bg-card-alt px-3.5 py-2.5">
      <Label>Repo scope</Label>
      {hasOptions ? (
        <Select
          tone="default"
          size="sm"
          aria-label="Repo scope"
          value={value || ""}
          onChange={(e) => onChange(e.target.value || null)}
        >
          <option value="">All repos</option>
          {allOptions.map((slug) => (
            <option key={slug} value={slug}>
              {slug}
            </option>
          ))}
        </Select>
      ) : (
        <Input
          type="text"
          aria-label="Repo scope"
          value={value || ""}
          onChange={(e) => onChange(e.target.value.trim() || null)}
          placeholder="owner/name (leave empty for all)"
          className="h-9 max-w-[240px]"
        />
      )}
      {value ? (
        <button
          type="button"
          aria-label="Clear repo scope"
          onClick={() => onChange(null)}
          className="text-[12px] font-bold text-fg"
          title="Drop the repo filter — count across every connected repo."
        >
          Clear
        </button>
      ) : null}
    </div>
  );
}

/**
 * Which PR labels a LABEL_SHARE / ASSISTED_SHARE source watches, plus
 * whether it reads a share (%) or a count. Options are the labels seen on
 * the user's merged PRs this year with a count each, so the picker doubles
 * as "what could I track?". Free text covers a label the team is about to
 * adopt. Empty on ASSISTED_SHARE means the assistant defaults; empty on
 * LABEL_SHARE means the widget waits for a `label_select` answer.
 */
export function LabelsPicker({ value, mode, options, assisted, onChange, onChangeMode }) {
  const selected = Array.isArray(value) ? value : [];
  const selectedSet = useMemo(() => new Set(selected), [selected]);
  const unselected = useMemo(
    () => options.filter((o) => !selectedSet.has(o.label)).slice(0, 30),
    [options, selectedSet],
  );

  function add(label) {
    const name = String(label || "").trim().toLowerCase();
    if (!name || selectedSet.has(name) || selected.length >= 10) return;
    onChange([...selected, name]);
  }

  return (
    <div className="flex flex-col gap-2 rounded-[var(--radius-lg)] bg-card-alt px-3.5 py-2.5">
      <div className="flex flex-wrap items-center gap-2">
        <Label>Labels</Label>
        {selected.length > 0 ? (
          selected.map((label) => (
            <button
              key={label}
              type="button"
              onClick={() => onChange(selected.filter((s) => s !== label))}
              className="rounded-[var(--radius-pill)] bg-lav px-2 py-0.5 text-[12px] font-semibold text-lav-ink"
              title={`Stop counting ${label}`}
            >
              {label} ×
            </button>
          ))
        ) : (
          <span className="text-[12px] text-muted-fg">
            {assisted
              ? `Assistant defaults — ${DEFAULT_ASSISTED_LABELS.join(", ")}`
              : "None yet — pick from your PRs or type one."}
          </span>
        )}
        {onChangeMode ? (
          <Select
            tone="default"
            size="sm"
            value={mode === "count" ? "count" : "share"}
            onChange={(e) => onChangeMode(e.target.value)}
            className="ml-auto"
            aria-label="Read as"
          >
            <option value="share">% of merged</option>
            <option value="count">count</option>
          </Select>
        ) : null}
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        {unselected.map(({ label, count }) => (
          <button
            key={label}
            type="button"
            onClick={() => add(label)}
            className="rounded-[var(--radius-pill)] bg-card px-2 py-0.5 text-[12px] text-fg"
            title={`${count} merged PR${count === 1 ? "" : "s"} this year`}
          >
            {label} <span className="text-muted-fg">{count}</span>
          </button>
        ))}
        <Input
          type="text"
          aria-label="Add a label"
          placeholder="type a label, press Enter"
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              add(e.currentTarget.value);
              e.currentTarget.value = "";
            }
          }}
          className="h-8 max-w-[200px]"
        />
      </div>
    </div>
  );
}

/**
 * Which Jira issue type(s) a TICKET_TYPE_SHARE source counts, plus share vs
 * count. Options are the issue types on the user's own Jira queue (so the
 * names match their instance — "Bug", "Defect", "Incident"…); free text
 * covers a type not in the sample. Stored as `filter.ticketType`, comma-
 * separated; empty means Bug.
 */
export function TicketTypePicker({ value, mode, options, onChange, onChangeMode }) {
  const current = parseTicketTypes(value);
  const known = useMemo(() => {
    const out = [...options];
    for (const t of current) if (!out.includes(t)) out.push(t);
    return out;
  }, [options, current]);
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-[var(--radius-lg)] bg-card-alt px-3.5 py-2.5">
      <Label>Ticket type</Label>
      {known.map((t) => {
        const on = current.includes(t);
        return (
          <button
            key={t}
            type="button"
            aria-pressed={on}
            onClick={() => {
              const next = on ? current.filter((x) => x !== t) : [...current, t];
              onChange(next.length > 0 ? next.join(", ") : null);
            }}
            className={`rounded-[var(--radius-pill)] px-2 py-0.5 text-[12px] font-semibold ${
              on ? "bg-lav text-lav-ink" : "bg-card text-fg"
            }`}
          >
            {t}
          </button>
        );
      })}
      <Input
        type="text"
        aria-label="Add a ticket type"
        placeholder="other type, Enter"
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            const t = e.currentTarget.value.trim().toLowerCase();
            if (t && !current.includes(t)) onChange([...current, t].join(", "));
            e.currentTarget.value = "";
          }
        }}
        className="h-8 max-w-[160px]"
      />
      {onChangeMode ? (
        <Select
          tone="default"
          size="sm"
          value={mode === "count" ? "count" : "share"}
          onChange={(e) => onChangeMode(e.target.value)}
          className="ml-auto"
          aria-label="Read as"
        >
          <option value="share">% of merged</option>
          <option value="count">count</option>
        </Select>
      ) : null}
    </div>
  );
}

/** Issue-type names seen on the user's Jira queue, lower-cased, for the picker. */
export function useTicketTypeOptions() {
  const jira = useJiraTickets();
  return useMemo(() => {
    const set = new Set();
    for (const issue of Array.isArray(jira.data?.issues) ? jira.data.issues : []) {
      const name = issue?.fields?.issuetype?.name;
      if (typeof name === "string" && name.trim()) set.add(name.trim().toLowerCase());
    }
    return [...set].sort();
  }, [jira.data]);
}

/** True for the two widgets whose source watches PR labels. */
export function isLabelWidget(widget) {
  return widget === "LABEL_SHARE" || widget === "ASSISTED_SHARE";
}

/** Apply a labels / mode change to a spec.source; empty list drops the key. */
export function patchLabels(source, labels, mode) {
  if (!source) return null;
  const next = { ...source };
  const list = Array.isArray(labels) ? labels : source.labels;
  if (Array.isArray(list) && list.length > 0) next.labels = list;
  else delete next.labels;
  const m = mode === undefined ? source.labelMode : mode;
  if (m === "count") next.labelMode = "count";
  else delete next.labelMode;
  return next;
}

/**
 * Jenkins job picker — required for the three CI/CD AUTO widgets when
 * `source.provider === "jenkins"`. Same UX skeleton as RepoPicker but
 * labelled "Job scope".
 */
export function JobPicker({ value, options, onChange }) {
  const hasOptions = options.length > 0;
  const allOptions = useMemo(() => {
    const out = [...options];
    if (value && !out.includes(value)) out.unshift(value);
    return out;
  }, [options, value]);

  return (
    <div className="flex flex-wrap items-center gap-2 rounded-[var(--radius-lg)] bg-card-alt px-3.5 py-2.5">
      <Label>Job scope</Label>
      {hasOptions ? (
        <Select
          tone="default"
          size="sm"
          aria-label="Job scope"
          value={value || ""}
          onChange={(e) => onChange(e.target.value || null)}
        >
          <option value="">(pick a job)</option>
          {allOptions.map((slug) => (
            <option key={slug} value={slug}>
              {slug}
            </option>
          ))}
        </Select>
      ) : (
        <Input
          type="text"
          aria-label="Job scope"
          value={value || ""}
          onChange={(e) => onChange(e.target.value.trim() || null)}
          placeholder="job-name"
          className="h-9 max-w-[240px]"
        />
      )}
      {value ? (
        <button
          type="button"
          aria-label="Clear job scope"
          onClick={() => onChange(null)}
          className="text-[12px] font-bold text-fg"
          title="Drop the job filter — widget will show 'needs scope' until you pick a job."
        >
          Clear
        </button>
      ) : null}
    </div>
  );
}

// ─── SCORECARD sub-editor ─────────────────────────────────────────

const SCORECARD_COMPONENT_WIDGETS = ALL_SPEC_KINDS.filter(
  (k) => k !== "SCORECARD",
);

const SCORECARD_MAX_COMPONENTS = 3;
const SCORECARD_MIN_COMPONENTS = 2;

/**
 * Per-component editor for a SCORECARD spec. Stacked rows, one per
 * component, each exposing widget kind, weight, target threshold, and
 * (for code-host components) repo scope. Add/remove respect the 2–3 cap.
 */
export function ScorecardEditor({ scorecard, repoOptions = [], jobOptions = [], onChange }) {
  const components = scorecard?.components || [];

  function setComponentAt(index, patch) {
    const next = components.map((c, i) =>
      i === index ? { ...c, ...patch } : c,
    );
    onChange({ ...(scorecard || {}), components: next, aggregate: "weighted" });
  }

  function removeAt(index) {
    if (components.length <= SCORECARD_MIN_COMPONENTS) return;
    const next = components.filter((_, i) => i !== index);
    onChange({ ...(scorecard || {}), components: next, aggregate: "weighted" });
  }

  function addComponent() {
    if (components.length >= SCORECARD_MAX_COMPONENTS) return;
    const evenWeight = Math.round(100 / (components.length + 1));
    const fresh = {
      label: "",
      weight: evenWeight,
      widget: "MERGED_COUNT",
      kind: "auto",
      source: {
        provider: "combined",
        metric: "merged_count",
        window: "30d",
        target: null,
      },
      manual: null,
    };
    onChange({
      ...(scorecard || {}),
      components: [...components, fresh],
      aggregate: "weighted",
    });
  }

  return (
    <div className="flex flex-col gap-2.5 rounded-[var(--radius-lg)] bg-card-alt p-3.5">
      <div className="flex items-center justify-between">
        <Label>
          Scorecard components ({components.length}/{SCORECARD_MAX_COMPONENTS})
        </Label>
        <button
          type="button"
          onClick={addComponent}
          disabled={components.length >= SCORECARD_MAX_COMPONENTS}
          className="text-[12px] font-bold text-fg disabled:opacity-30"
        >
          + Add component
        </button>
      </div>
      {components.map((c, i) => (
        <ComponentEditorRow
          key={i}
          index={i}
          component={c}
          repoOptions={repoOptions}
          jobOptions={jobOptions}
          onPatch={(patch) => setComponentAt(i, patch)}
          onRemove={() => removeAt(i)}
          canRemove={components.length > SCORECARD_MIN_COMPONENTS}
        />
      ))}
    </div>
  );
}

/**
 * One editable row inside the ScorecardEditor. Fields: label, widget
 * dropdown, weight number, target op + value, repo scope, and (for
 * CODE_RUBRIC) an inline criteria editor. Picking a different widget
 * reseeds a sensible default source/manual so the spec stays valid.
 */
export function ComponentEditorRow({
  index,
  component,
  repoOptions = [],
  jobOptions = [],
  onPatch,
  onRemove,
  canRemove,
}) {
  const target =
    component?.source?.target || component?.manual?.target || null;
  const provider = component?.source?.provider;
  const isRestoreTime = component?.widget === "RESTORE_TIME" && Boolean(component.source);
  const supportsRepoScope =
    component?.kind === "auto" &&
    !isRestoreTime &&
    (provider === "github" ||
      provider === "gitlab" ||
      provider === "combined" ||
      provider === "github_actions");
  const currentRepo = component?.source?.filter?.repo || null;
  const onChangeRepo = (next) => {
    onPatch({ source: patchFilter(component.source, "repo", next) });
  };

  function setWidget(widget) {
    const meta = SPEC_KIND_META[widget];
    const variant = meta?.variant || SPEC_VARIANTS.AUTO;
    const patch = { widget, kind: variant };
    if (widget === "CODE_RUBRIC") {
      patch.source = null;
      patch.manual = {
        prompt: "Grade against rubric",
        cadence: "continuous",
        items: [],
      };
    } else if (variant === SPEC_VARIANTS.AUTO) {
      patch.source = defaultSourceFor(widget);
      patch.manual = null;
    } else {
      patch.source = null;
      patch.manual = defaultManualFor(widget);
    }
    onPatch(patch);
  }

  // Every component has the same fields, so each name says which one.
  const name = component.label || SPEC_KIND_META[component.widget]?.label || `component ${index + 1}`;

  function setTarget(op, value) {
    const numeric = Number(value);
    const t = Number.isFinite(numeric) && value !== "" ? { op, value: numeric } : null;
    if (component.kind === SPEC_VARIANTS.AUTO) {
      onPatch({ source: { ...(component.source || {}), target: t } });
    } else {
      onPatch({ manual: { ...(component.manual || {}), target: t } });
    }
  }

  return (
    <div className="flex flex-col gap-2 rounded-[var(--radius-md)] bg-card p-2.5">
      <div className="flex flex-wrap items-center gap-2">
        <Label>#{index + 1}</Label>
        <Input
          type="text"
          value={component.label || ""}
          onChange={(e) => onPatch({ label: e.target.value.slice(0, 24) })}
          placeholder="label"
          aria-label={`Label of component ${index + 1}`}
          className="h-8 flex-1 min-w-[120px]"
        />
        <button
          type="button"
          onClick={onRemove}
          disabled={!canRemove}
          aria-label={`Remove ${name}`}
          className="text-[12px] font-bold text-fg disabled:opacity-30"
          title={
            canRemove
              ? "Remove this component"
              : `Need at least ${SCORECARD_MIN_COMPONENTS} components`
          }
        >
          Remove
        </button>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Select
          tone="default"
          size="sm"
          value={component.widget}
          onChange={(e) => setWidget(e.target.value)}
          aria-label={`Tracker for ${name}`}
        >
          {SCORECARD_COMPONENT_WIDGETS.map((k) => (
            <option key={k} value={k}>
              {SPEC_KIND_META[k]?.label || k}
            </option>
          ))}
        </Select>
        <label className="flex items-center gap-1.5 text-[12px] text-muted-fg">
          Weight
          <Input
            type="number"
            min={0}
            max={100}
            aria-label={`Weight of ${name}, percent`}
            value={component.weight ?? 0}
            onChange={(e) => onPatch({ weight: Number(e.target.value) || 0 })}
            className="h-8 w-16 text-right"
          />
        </label>
        <div role="group" aria-label={`Target of ${name}`} className="flex items-center gap-1.5 text-[12px] text-muted-fg">
          Target
          <Select
            tone="default"
            size="sm"
            aria-label="Target rule"
            value={target?.op || ">="}
            onChange={(e) => setTarget(e.target.value, target?.value ?? "")}
          >
            <option value=">=">≥</option>
            <option value="<=">≤</option>
            <option value="=">=</option>
          </Select>
          <Input
            type="number"
            aria-label="Target value"
            value={target?.value ?? ""}
            onChange={(e) => setTarget(target?.op || ">=", e.target.value)}
            placeholder="value"
            className="h-8 w-20 text-right"
          />
        </div>
      </div>
      {supportsRepoScope ? (
        <RepoPicker value={currentRepo} options={repoOptions} onChange={onChangeRepo} />
      ) : null}
      {isRestoreTime ? (
        <EnvironmentsEditor
          source={component.source}
          repoOptions={repoOptions}
          jobOptions={jobOptions}
          onChange={(source) => onPatch({ source })}
        />
      ) : null}
      {component.widget === "CODE_RUBRIC" ? (
        <RubricCriteriaEditor
          criteria={component.manual?.items || []}
          firstReviewOnly={component.firstReviewOnly === true}
          onPatchCriteria={(items) =>
            onPatch({
              manual: {
                ...(component.manual || {
                  prompt: "Grade against rubric",
                  cadence: "continuous",
                }),
                items,
              },
            })
          }
          onToggleFirstReviewOnly={(next) =>
            onPatch({ firstReviewOnly: next })
          }
        />
      ) : null}
    </div>
  );
}

function toCriteria(text) {
  return text
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean);
}

/**
 * Inline criteria editor used by CODE_RUBRIC scorecard components.
 * One criterion per line; a "first-review only" toggle flips the
 * component's `firstReviewOnly` boolean.
 */
export function RubricCriteriaEditor({
  criteria,
  firstReviewOnly,
  onPatchCriteria,
  onToggleFirstReviewOnly,
}) {
  // What was typed, spaces and new lines included. The saved list is trimmed,
  // so showing that back ate every space and Enter as it was pressed.
  const saved = (criteria || []).join("\n");
  const [text, setText] = useState(saved);
  if (toCriteria(text).join("\n") !== saved) setText(saved);
  return (
    <div className="flex flex-col gap-1.5 border-t border-line pt-2">
      <Label>Rubric criteria — one per line</Label>
      <textarea
        rows={3}
        aria-label="Rubric criteria, one per line"
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          onPatchCriteria(toCriteria(e.target.value));
        }}
        placeholder={"meaningful tests\nno any types\nall branches handled"}
        className="w-full resize-y rounded-[var(--radius-md)] bg-card-alt px-2.5 py-2 text-[13px] text-fg border border-field-line outline-none focus:ring-2 focus:ring-ink"
      />
      <label
        className="flex items-center gap-1.5 text-[12px] text-muted-fg"
        title="Grade each PR against its FIRST review-round comments only."
      >
        <Checkbox
          checked={firstReviewOnly}
          onChange={() => onToggleFirstReviewOnly(!firstReviewOnly)}
          label="Grade first review round only"
        />
        <span>Grade first-review state only</span>
      </label>
    </div>
  );
}

/**
 * Pick a sensible default `source` for a freshly-set AUTO widget.
 * The validator runs the full source check on save; this just gives
 * a starting shape so the spec is valid the moment the widget changes.
 */
export function defaultSourceFor(widget) {
  const window = "30d";
  switch (widget) {
    case "MERGED_COUNT":
      return { provider: "combined", metric: "merged_count", window, target: null };
    case "REVIEW_ROUNDS":
      return { provider: "combined", metric: "avg_rounds", window, target: null };
    case "TURNAROUND":
      return { provider: "combined", metric: "median_turnaround", window, target: null };
    case "LINKAGE":
      return { provider: "combined", metric: "linkage_pct", window, target: null };
    case "TICKET_CYCLE":
      return { provider: "jira", metric: "ticket_cycle_time", window, target: null };
    case "FIRST_PASS_RATE":
      return { provider: "combined", metric: "first_pass_rate", window, target: null };
    case "DEPLOY_FREQUENCY":
      return { provider: "github_actions", metric: "deploy_frequency", window, target: null };
    case "LEAD_TIME":
      return { provider: "github_actions", metric: "lead_time", window, target: null };
    case "BUILD_PASS_RATE":
      return { provider: "github_actions", metric: "build_pass_rate", window, target: null };
    // The three PR-share kinds used to fall through to merged_count, so
    // picking one by hand saved a tracker that counted the wrong thing.
    case "ASSISTED_SHARE":
      return { provider: "combined", metric: "assisted_share", window: "quarter", target: { op: ">=", value: 70 } };
    case "LABEL_SHARE":
      return { provider: "combined", metric: "label_share", window, target: null };
    case "TICKET_TYPE_SHARE":
      return { provider: "combined", metric: "ticket_type_share", window, target: null };
    case "DEFECT_RATE":
      return { provider: "combined", metric: "defect_rate", window: "quarter", target: { op: "<=", value: 10 } };
    case "RESTORE_TIME":
      return { provider: "combined", metric: "restore_time", window: "quarter", target: { op: "<=", value: 120 } };
    default:
      return { provider: "combined", metric: "merged_count", window, target: null };
  }
}

/**
 * Pick a sensible default `manual` for a freshly-set MANUAL widget.
 */
export function defaultManualFor(widget) {
  switch (widget) {
    case "COUNTER":
      return { prompt: "Log a count", cadence: "weekly", target: null };
    case "SCALE":
      return { prompt: "Rate 1–5", cadence: "weekly", target: null };
    case "MILESTONE":
      return { prompt: "Check off milestones", cadence: "milestone", target: null };
    case "DATE_LOG":
      return { prompt: "Log dated events", cadence: "per-incident", target: null };
    case "FREE_TEXT":
      return { prompt: "Reflect", cadence: "weekly", target: null };
    case "BEFORE_AFTER":
      return { prompt: "Baseline vs current", cadence: "quarterly", target: null };
    case "INCIDENT_LOG":
      return { prompt: "Log this incident.", cadence: "per-incident", target: null };
    case "RECURRING_MILESTONE":
      return { prompt: "Tick items this period.", cadence: "quarterly", target: null };
    default:
      return { prompt: "Log a value", cadence: "weekly", target: null };
  }
}

// ─── Single-widget target + scope editor ──────────────────────────

const PERCENT_WIDGETS = new Set([
  "FIRST_PASS_RATE",
  "LINKAGE",
  "BUILD_PASS_RATE",
  "ASSISTED_SHARE",
  "DEFECT_RATE",
  "MILESTONE",
  "RECURRING_MILESTONE",
  "CODE_RUBRIC",
]);
const DAY_WIDGETS = new Set(["TURNAROUND", "TICKET_CYCLE"]);

/** Human unit suffix for a widget's target value. */
function unitForWidget(widget) {
  if (PERCENT_WIDGETS.has(widget)) return "%";
  if (DAY_WIDGETS.has(widget)) return "d";
  if (widget === "LEAD_TIME") return "m";
  if (widget === "RESTORE_TIME") return "minutes";
  return "";
}

/** The active target block on a single-widget spec (source or manual). */
function currentTarget(spec) {
  return spec?.source?.target || spec?.manual?.target || null;
}

/** Return a NEW spec with the target set on whichever block it owns. */
function withTarget(spec, t) {
  if (spec?.source) return { ...spec, source: { ...spec.source, target: t } };
  if (spec?.manual) return { ...spec, manual: { ...spec.manual, target: t } };
  return spec;
}

/**
 * Target op + value editor for a single-widget spec. Clearing the value
 * sets the target to null (no rule — the widget just tracks the number).
 */
export function TargetEditor({ spec, onChange }) {
  const target = currentTarget(spec);
  const unit = unitForWidget(spec?.widget);

  function setTarget(op, value) {
    const numeric = Number(value);
    const t =
      Number.isFinite(numeric) && value !== "" ? { op, value: numeric } : null;
    onChange(withTarget(spec, t));
  }

  return (
    <div className="flex flex-col gap-1.5 rounded-[var(--radius-lg)] bg-card-alt px-3.5 py-2.5">
      <Label>Target {unit ? `(${unit})` : ""}</Label>
      <div className="flex items-center gap-1.5">
        <Select
          tone="default"
          size="sm"
          aria-label="Target rule"
          value={target?.op || ">="}
          onChange={(e) => setTarget(e.target.value, target?.value ?? "")}
        >
          <option value=">=">≥ at least</option>
          <option value="<=">≤ at most</option>
          <option value="=">= exactly</option>
        </Select>
        <Input
          type="number"
          aria-label={`Target value${unit ? ` (${unit})` : ""}`}
          value={target?.value ?? ""}
          onChange={(e) => setTarget(target?.op || ">=", e.target.value)}
          placeholder="value"
          className="h-9 w-24 text-right"
        />
        {target ? (
          <button
            type="button"
            onClick={() => onChange(withTarget(spec, null))}
            className="text-[12px] font-bold text-fg"
            title="Drop the target — just track the number, no rule."
          >
            Clear
          </button>
        ) : null}
      </div>
    </div>
  );
}

/**
 * Self-contained "edit this spec's setup" editor. Fetches its own repo /
 * job option lists and renders the right sub-editor for the whole spec:
 *   - SCORECARD           → per-component weights / targets / scope
 *   - AUTO code/CI widget → target + repo/job scope
 *   - AUTO/MANUAL w/ target→ target
 *   - anything else       → a note pointing at re-analyze / build-your-own
 *
 * `onChange(nextSpec)` receives a full, updated spec on every edit; the
 * caller decides when to persist (Save) and how (saveSpec, replace, …).
 */
export function SpecSetupEditor({ spec, onChange }) {
  const merged90 = useCombinedMergedSince(isoDaysAgo(90));
  const { options: labelOptions } = useLabelOptions();
  const ticketTypeOptions = useTicketTypeOptions();
  const repoOptions = useMemo(
    () => listReposFromMrs(merged90.data || []),
    [merged90.data],
  );
  const { jobs } = useJenkinsJobs();
  const jobOptions = useMemo(
    () =>
      (jobs || [])
        .map((j) => (j && typeof j.name === "string" ? j.name : null))
        .filter(Boolean)
        .sort(),
    [jobs],
  );

  if (!spec) return null;

  // SCORECARD — the full per-component editor (weights + targets + scope).
  if (spec.widget === "SCORECARD") {
    return (
      <ScorecardEditor
        scorecard={spec.scorecard}
        repoOptions={repoOptions}
        jobOptions={jobOptions}
        onChange={(nextScorecard) => {
          // Keep the outer kind in sync with the components (validator
          // cross-check): hybrid if any MANUAL component, else auto.
          const anyManual = (nextScorecard?.components || []).some(
            (c) => c.kind === "manual",
          );
          onChange({
            ...spec,
            scorecard: nextScorecard,
            kind: anyManual ? "hybrid" : "auto",
          });
        }}
      />
    );
  }

  const provider = spec.source?.provider;
  const showEnvironments = Boolean(spec.source) && spec.widget === "RESTORE_TIME";
  const showRepo =
    spec.kind !== "manual" &&
    !showEnvironments &&
    (provider === "github" ||
      provider === "gitlab" ||
      provider === "combined" ||
      provider === "github_actions");
  const showJob = spec.kind !== "manual" && provider === "jenkins";
  const showLabels = spec.kind !== "manual" && Boolean(spec.source) && isLabelWidget(spec.widget);
  const showTicketType =
    spec.kind !== "manual" && Boolean(spec.source) && spec.widget === "TICKET_TYPE_SHARE";
  const hasTargetSlot = Boolean(spec.source || spec.manual);

  if (!hasTargetSlot) {
    return (
      <div className="rounded-[var(--radius-lg)] bg-card-alt px-3.5 py-2.5 text-[13px] leading-[1.5] text-muted-fg">
        This widget has no numeric target or weights to edit. Use{" "}
        <strong className="text-fg">re-analyze</strong> to change how it's tracked, or{" "}
        <strong className="text-fg">edit truths</strong> for rubric criteria.
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-2">
      <TargetEditor spec={spec} onChange={onChange} />
      {showEnvironments ? (
        <EnvironmentsEditor
          source={spec.source}
          repoOptions={repoOptions}
          jobOptions={jobOptions}
          onChange={(source) => onChange({ ...spec, source })}
        />
      ) : null}
      {showRepo ? (
        <RepoPicker
          value={spec.source?.filter?.repo || null}
          options={repoOptions}
          onChange={(repo) =>
            onChange({ ...spec, source: patchFilter(spec.source, "repo", repo) })
          }
        />
      ) : null}
      {showJob ? (
        <JobPicker
          value={spec.source?.filter?.job || null}
          options={jobOptions}
          onChange={(job) =>
            onChange({ ...spec, source: patchFilter(spec.source, "job", job) })
          }
        />
      ) : null}
      {showLabels ? (
        <LabelsPicker
          value={spec.source?.labels || []}
          mode={spec.source?.labelMode}
          options={labelOptions}
          assisted={spec.widget === "ASSISTED_SHARE"}
          onChange={(labels) =>
            onChange({ ...spec, source: patchLabels(spec.source, labels) })
          }
          onChangeMode={(mode) =>
            onChange({ ...spec, source: patchLabels(spec.source, undefined, mode) })
          }
        />
      ) : null}
      {showTicketType ? (
        <TicketTypePicker
          value={spec.source?.filter?.ticketType || null}
          mode={spec.source?.labelMode}
          options={ticketTypeOptions}
          onChange={(ticketType) =>
            onChange({ ...spec, source: patchFilter(spec.source, "ticketType", ticketType) })
          }
          onChangeMode={(mode) =>
            onChange({ ...spec, source: patchLabels(spec.source, undefined, mode) })
          }
        />
      ) : null}
      {spec.widget === "INCIDENT_LOG" ? (
        <TimelinessEditor spec={spec} onChange={onChange} />
      ) : null}
      <EvidenceRequirementEditor spec={spec} onChange={onChange} />
    </div>
  );
}

/**
 * Per-incident timing ceilings.
 *
 * Without these two numbers the timing arithmetic has nothing to compare
 * against, so "write-up within 48 hours" stays a judgement about whether
 * prose exists rather than a subtraction between two instants. Setting the
 * write-up ceiling is also what makes the widget ask for the resolved and
 * published timestamps at all — no ceiling, no fields, no noise.
 *
 * Blank means "don't grade on this", which is the default and leaves every
 * existing incident log exactly as it was.
 */
function TimelinessEditor({ spec, onChange }) {
  const manual = spec.manual || {};

  function patch(key, raw) {
    const n = raw === "" ? undefined : Number(raw);
    const next = { ...manual };
    if (n == null || !Number.isFinite(n) || n <= 0) delete next[key];
    else next[key] = n;
    onChange({ ...spec, manual: next });
  }

  return (
    <div className="flex flex-col gap-2 rounded-[var(--radius-lg)] bg-card-alt px-3.5 py-3">
      <Label>Timing ceilings (optional)</Label>
      <div className="flex min-w-0 flex-wrap items-center gap-2 text-[13px] text-muted-fg">
        <span>Write-up due within</span>
        <Input
          type="number"
          min={1}
          size="sm"
          className="w-20 min-w-0"
          value={manual.writeUpWithinHours ?? ""}
          onChange={(e) => patch("writeUpWithinHours", e.target.value)}
          aria-label="Write-up due within hours"
          placeholder="48"
        />
        <span>hours of resolution</span>
      </div>
      <div className="flex min-w-0 flex-wrap items-center gap-2 text-[13px] text-muted-fg">
        <span>Restore each incident within</span>
        <Input
          type="number"
          min={1}
          size="sm"
          className="w-20 min-w-0"
          value={manual.restoreWithinMinutes ?? ""}
          onChange={(e) => patch("restoreWithinMinutes", e.target.value)}
          aria-label="Restore within minutes"
          placeholder="120"
        />
        <span>minutes</span>
      </div>
      <p className="text-[11.5px] leading-snug text-muted-fg">
        A per-incident ceiling, not a summed budget. Leave blank to skip. An
        incident with no timestamps is reported as unmeasured, never as late.
      </p>
    </div>
  );
}

/**
 * Does this goal expect proof for each period?
 *
 * Off by default and deliberately so: turning it on is what makes a period
 * with no attachment visible as a nagging state instead of a silent hole
 * discovered at review time.
 */
function EvidenceRequirementEditor({ spec, onChange }) {
  const on = spec.evidence?.requiredPerPeriod === true;

  return (
    <div className="flex items-start gap-2.5 rounded-[var(--radius-lg)] bg-card-alt px-3.5 py-3">
      <span className="mt-0.5 shrink-0">
        <Checkbox
          checked={on}
          label="Expect evidence each period"
          onChange={() =>
            onChange({
              ...spec,
              evidence: { ...(spec.evidence || {}), requiredPerPeriod: !on },
            })
          }
        />
      </span>
      <span className="min-w-0">
        <span className="block text-[13px] font-semibold text-fg">
          Expect evidence each period
        </span>
        <span className="mt-0.5 block text-[11.5px] leading-snug text-muted-fg">
          Tracks each period as evidenced, carried over, or missing. A period
          still running is never marked missing.
        </span>
      </span>
    </div>
  );
}
