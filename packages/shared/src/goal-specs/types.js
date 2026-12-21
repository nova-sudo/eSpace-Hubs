/**
 * Domain vocabulary for classified goal specs — single source of truth.
 *
 * Lives in @espace-devhub/shared because both the web frontend (JS) and
 * the API (TS) classifier need the same constants and the cadence
 * normaliser. Previously duplicated as
 *   apps/web/src/features/goal-specs/types.js
 *   apps/api/src/modules/ai/classifier/spec-types.ts
 * and the two drifted whenever one side added a synonym. M7.9d hoists
 * the source up here and re-exports from the original homes for
 * backward-compatible imports.
 *
 * No React, no Node-only APIs — safe in any environment.
 */

export const SPEC_KINDS = Object.freeze({
  // Auto
  MERGED_COUNT: "MERGED_COUNT",
  REVIEW_ROUNDS: "REVIEW_ROUNDS",
  TURNAROUND: "TURNAROUND",
  LINKAGE: "LINKAGE",
  TICKET_CYCLE: "TICKET_CYCLE",
  // Phase D2: % of merged PRs that pass first review cleanly
  // (user_notes_count <= 1 — at most one reviewer comment before
  // merge). The "clean pass through review" metric. Distinct from
  // REVIEW_ROUNDS (which averages noise per PR) — this one is the
  // PR-level "% that didn't ping-pong" rate.
  FIRST_PASS_RATE: "FIRST_PASS_RATE",
  ASSISTED_SHARE: "ASSISTED_SHARE",
  // Any label, not just an assistant's. "% of my merged PRs labelled
  // `bug`" / "how many carried `hotfix`" — the label is the whole
  // integration, chosen per spec (`source.labels`) from the labels
  // actually seen on the user's pull requests. ASSISTED_SHARE is this
  // widget with the assistant labels pre-filled.
  LABEL_SHARE: "LABEL_SHARE",
  // The ticket route to the same question: merged PRs whose referenced
  // Jira key resolves to a given issue type (Bug by default). For teams
  // that don't label PRs but do link tickets — which is most of them.
  // `source.filter.ticketType` names the type(s); the widget hydrates
  // issue types from Jira for the keys it finds in PR titles/branches.
  TICKET_TYPE_SHARE: "TICKET_TYPE_SHARE",
  // Post-delivery defects: merged PRs (by anyone) that repair a PR this
  // person merged, over the PRs they merged this quarter. Unlike the two
  // shares above it charges a defect to whoever's work broke, not to
  // whoever fixed it.
  DEFECT_RATE: "DEFECT_RATE",
  // How long a dev environment stays broken: first failed deploy to the end
  // of the next good one, over the environments named in
  // `source.environments` (see environments.js).
  RESTORE_TIME: "RESTORE_TIME",
  // Phase D3: CI/CD delivery widgets. Each is an AUTO widget that
  // reads from a single Jenkins job (`source.filter.job`) OR a
  // single GitHub Actions repo (`source.filter.repo`). Driven by
  // unified `BuildEvent[]` normalisation across the two providers.
  DEPLOY_FREQUENCY: "DEPLOY_FREQUENCY",
  LEAD_TIME: "LEAD_TIME",
  BUILD_PASS_RATE: "BUILD_PASS_RATE",
  // Hybrid: AI-graded — auto-pull PRs, scored against the user's
  // rubric (captured via spec.context). Lives in the auto row because
  // the user supplies the rubric once; grading is automatic thereafter.
  CODE_RUBRIC: "CODE_RUBRIC",
  // Manual
  COUNTER: "COUNTER",
  SCALE: "SCALE",
  MILESTONE: "MILESTONE",
  DATE_LOG: "DATE_LOG",
  FREE_TEXT: "FREE_TEXT",
  BEFORE_AFTER: "BEFORE_AFTER",
  // Phase D1: incident-stream + period-reset milestone. Both are
  // pure-manual widgets that piggy-back on the goal-inputs store —
  // INCIDENT_LOG appends one entry per incident (with severity +
  // downtime minutes + optional post-mortem link); RECURRING_MILESTONE
  // appends a fresh checklist snapshot per cadence period and tracks
  // streak-of-complete-periods.
  INCIDENT_LOG: "INCIDENT_LOG",
  RECURRING_MILESTONE: "RECURRING_MILESTONE",
  // Phase E: composite scorecard. Hosts 2-3 component sub-specs and
  // produces a single weighted-aggregate score. The spec doesn't
  // carry source/manual at the top level (components own those).
  // Variant is "auto" when every component is AUTO, "hybrid" when
  // any component is MANUAL.
  SCORECARD: "SCORECARD",
  // Phase G: the GENERATIVE widget. The classifier (or a human) emits a
  // declarative field schema (`spec.fields[]`) drawn from a fixed
  // primitive vocabulary, and one interpreter component renders ANY
  // combination at runtime. No code is generated or executed — the
  // "new widget type" is DATA. This is how a goal can grow exactly the
  // inputs it needs (a measured number here, a checklist there, an
  // evidence link) without a hand-written component per shape, while the
  // grader still reads structured data. See docs/generative-widget.md.
  COMPOSED: "COMPOSED",
});

/**
 * Field-primitive vocabulary for COMPOSED widgets. The classifier may ONLY
 * emit fields of these kinds — a bounded, gradeable set of inputs, so a
 * generated widget can never produce something the interpreter can't render
 * or the grader can't read. Each maps to a small, already-trusted control.
 *
 *   checkbox — boolean "done"          value: boolean
 *   counter  — running integer count   value: number   (optional unit/target)
 *   scale    — 1–5 rating              value: number 1..5
 *   number   — a measured value        value: number   (optional unit/target)
 *   text     — short free text         value: string
 *   date     — a date                  value: string (YYYY-MM-DD)
 *   select   — one of fixed options    value: string   (requires options[])
 *   link     — a URL / resource        value: string (url)  — first-class evidence
 */
export const COMPOSED_FIELD_KINDS = Object.freeze([
  "checkbox",
  "counter",
  "scale",
  "number",
  "text",
  "date",
  "select",
  "link",
]);

/**
 * A period's narrative context — what a document SAID this period is for, as
 * opposed to what the user has to log. Display-only, and deliberately so: it
 * never reaches the grader, so carrying a plan's full prose can't change what
 * a tier means or what any existing spec grades to.
 *
 * It exists because the tracker was throwing the plan away. A period could
 * hold `label`, `dueAt`, `prompt` and its fields — so "Week 1 — AI
 * orientation" was structurally the ENTIRE surviving record of a week whose
 * source document listed a focus, three activities and four named artifacts.
 * Six months later nobody could reconstruct what that week asked for.
 *
 *   focus        — the period's theme, one line ("AI orientation")
 *   activities   — what happens during it, in the document's own order
 *   deliverables — what must EXIST at the end, each with its own format and
 *                  acceptance criteria (see SpecDeliverable)
 */
export const DETAIL_MAX_ACTIVITIES = 12;
export const DETAIL_MAX_DELIVERABLES = 8;

/**
 * Qualitative content a plan carries that is real, actionable, and not
 * trackable as a field — a risks-and-mitigations table being the case that
 * forced this. Before it existed, such a table had two possible fates: a
 * `text` field asking the user to retype it every period, or silence.
 *
 * `risk` earns `likelihood`/`impact`/`mitigation`; a plain `note` is a
 * caveat, a constraint, or a piece of guidance worth keeping next to the work.
 */
export const SPEC_NOTE_KINDS = Object.freeze(["note", "risk"]);

/** Qualitative bands for a risk. Ordered low → high; the UI colours on this. */
export const SPEC_NOTE_LEVELS = Object.freeze(["low", "medium", "high"]);

export const NOTES_MAX = 12;

export const ALL_SPEC_KINDS = Object.freeze(Object.values(SPEC_KINDS));

export const SOURCE_METRICS = Object.freeze({
  MERGED_COUNT: "merged_count",
  AVG_ROUNDS: "avg_rounds",
  MEDIAN_TURNAROUND: "median_turnaround",
  LINKAGE_PCT: "linkage_pct",
  TICKET_CYCLE_TIME: "ticket_cycle_time",
  FIRST_PASS_RATE: "first_pass_rate",
  ASSISTED_SHARE: "assisted_share",
  LABEL_SHARE: "label_share",
  TICKET_TYPE_SHARE: "ticket_type_share",
  DEFECT_RATE: "defect_rate",
  RESTORE_TIME: "restore_time",
  DEPLOY_FREQUENCY: "deploy_frequency",
  LEAD_TIME: "lead_time",
  BUILD_PASS_RATE: "build_pass_rate",
});

export const ALL_SOURCE_METRICS = Object.freeze(Object.values(SOURCE_METRICS));

export const SPEC_VARIANTS = Object.freeze({
  AUTO: "auto",
  MANUAL: "manual",
  HYBRID: "hybrid",
});

export const ALL_SPEC_VARIANTS = Object.freeze(Object.values(SPEC_VARIANTS));

export const SOURCE_PROVIDERS = Object.freeze({
  GITHUB: "github",
  GITLAB: "gitlab",
  JIRA: "jira",
  COMBINED: "combined",
  // Phase D3: CI/CD providers. JENKINS reads via the existing
  // Jenkins basic-auth proxy; GITHUB_ACTIONS reuses the GitHub OAuth
  // token (the `repo` scope already grants `/actions/runs` read).
  // The classifier picks one of these for spec.source.provider on
  // DEPLOY_FREQUENCY / LEAD_TIME / BUILD_PASS_RATE widgets.
  JENKINS: "jenkins",
  GITHUB_ACTIONS: "github_actions",
});

export const ALL_SOURCE_PROVIDERS = Object.freeze(Object.values(SOURCE_PROVIDERS));

export const SOURCE_WINDOWS = Object.freeze(["30d", "90d", "quarter"]);

/**
 * How a label-based source reads its matches.
 *   share — % of merged PRs in the window carrying any watched label
 *   count — how many merged PRs carried one (the number, not the ratio)
 */
export const LABEL_MODES = Object.freeze(["share", "count"]);

/** Cap on `source.labels` — a spec watching more than this is a search, not a goal. */
export const MAX_SOURCE_LABELS = 10;

export const MANUAL_CADENCES = Object.freeze([
  "daily",
  "weekly",
  "biweekly",
  "monthly",
  "quarterly",
  "per-incident",
  "milestone",
  "continuous",
]);

/**
 * Synonyms → canonical cadence. Keys are lower-cased, trimmed, and
 * whitespace-replaced-with-hyphens; normalizeCadence does the same
 * normalisation on its input before lookup.
 *
 * Adding a new synonym: one entry here. No other touch points.
 */
const CADENCE_SYNONYMS = Object.freeze({
  // daily
  "day": "daily",
  "daily": "daily",
  "every-day": "daily",
  "per-day": "daily",
  // weekly
  "week": "weekly",
  "weekly": "weekly",
  "per-week": "weekly",
  // biweekly
  "biweekly": "biweekly",
  "bi-weekly": "biweekly",
  "fortnightly": "biweekly",
  "every-two-weeks": "biweekly",
  "every-2-weeks": "biweekly",
  // monthly
  "month": "monthly",
  "monthly": "monthly",
  "per-month": "monthly",
  // quarterly
  "quarter": "quarterly",
  "quarterly": "quarterly",
  "per-quarter": "quarterly",
  "qtr": "quarterly",
  // per-incident
  "per-incident": "per-incident",
  "incident": "per-incident",
  "on-incident": "per-incident",
  "per-event": "per-incident",
  "event": "per-incident",
  "as-needed": "per-incident",
  "ad-hoc": "per-incident",
  // milestone
  "milestone": "milestone",
  "one-time": "milestone",
  "once": "milestone",
  "on-completion": "milestone",
  "final": "milestone",
  // continuous
  "continuous": "continuous",
  "ongoing": "continuous",
  "always": "continuous",
  "constantly": "continuous",
  "realtime": "continuous",
  "real-time": "continuous",
  "live": "continuous",
});

/**
 * Coerce any cadence-ish string into a canonical value from
 * MANUAL_CADENCES. Returns null if the input doesn't map to anything
 * recognised. Lets the classifier tolerate AI near-misses ("ongoing",
 * "per incident") rather than rejecting whole specs over vocab drift.
 */
export function normalizeCadence(raw) {
  if (typeof raw !== "string") return null;
  const key = raw.trim().toLowerCase().replace(/\s+/g, "-");
  return CADENCE_SYNONYMS[key] ?? null;
}

/**
 * The cadence a spec buckets on, wherever the spec keeps it. MANUAL-family
 * widgets carry it at `manual.cadence`; COMPOSED carries it at
 * `composed.cadence` (it has no `manual` block). Callers that bucket or
 * label windows must use this instead of reading `manual.cadence` directly,
 * or COMPOSED goals silently fall back to weekly.
 */
export function specCadence(spec) {
  return spec?.manual?.cadence ?? spec?.composed?.cadence ?? null;
}

/**
 * Core of `resolvePeriodContent` / `resolveNestedPeriodContent` — resolve
 * window `windowIndex` of one `composed`-shaped block against its own
 * `periods[]`, falling back to `baseFields`/the block's own `prompt` when the
 * window has no authored period (or none at all).
 *
 * Split out so the TOP-level entry point (`spec.fields` as the fallback) and
 * the NESTED entry point (`composed.fields` as the fallback — see
 * `validateComposed`'s depth>0 handling) share one resolution rule instead of
 * two copies that could drift.
 */
function resolveWindowContent(baseFields, composedBlock, windowIndex) {
  const basePrompt = composedBlock?.prompt ?? null;
  const periods = composedBlock?.periods;
  const period =
    Array.isArray(periods) &&
    Number.isInteger(windowIndex) &&
    windowIndex >= 0 &&
    windowIndex < periods.length
      ? periods[windowIndex]
      : null;

  if (!period) {
    return {
      label: null,
      prompt: basePrompt,
      dueAt: null,
      fields: baseFields,
      authored: false,
      // No authored period at this window → nothing to nest into either.
      nested: null,
      // Detail and notes are per-period only. A window with no authored period
      // has no plan text of its own to show; the block's own `notes` are the
      // PLAN's (rendered once at widget level), not this window's, so they
      // deliberately don't leak in here.
      detail: null,
      notes: [],
    };
  }

  return {
    label: period.label ?? null,
    prompt: period.prompt ?? basePrompt,
    dueAt: period.dueAt ?? null,
    // A period with no field override asks for the same things as every other
    // period — only its prompt/label differ.
    fields:
      Array.isArray(period.fields) && period.fields.length > 0
        ? period.fields
        : baseFields,
    authored: true,
    // A period may itself frame a whole second cadence (a quarter containing
    // weeks, each with their own form) — see validatePeriod's `nested`. Passed
    // through as-is (or null); the caller decides whether/how to recurse into
    // it (composed-widget.jsx and cadence-stepper.jsx both do, via
    // resolveNestedPeriodContent).
    nested: period.nested ?? null,
    // What the source document said this period was FOR — never merged with a
    // block-level fallback, because a neighbouring week's focus is worse than
    // no focus at all.
    detail: period.detail ?? null,
    notes: Array.isArray(period.notes) ? period.notes : [],
  };
}

/**
 * What a given cycle window should ask for.
 *
 * A COMPOSED spec may carry `composed.periods[]` — an ordered list annotating
 * the cycle windows the goal's cadence produces, one entry per window. This
 * merges the entry at `windowIndex` over the widget-level defaults, so a period
 * can override just its prompt, just its fields, or both, and a mostly-uniform
 * plan with two special weeks stays short.
 *
 * Positional lookup is the whole point: window i is period i. That keeps ONE
 * notion of "which period is this" — the window key the stepper, the compliance
 * math and the grader already agree on — instead of a parallel key space that
 * could drift out of alignment with the calendar.
 *
 * Returns the flat spec content unchanged when there are no authored periods,
 * so every pre-existing COMPOSED spec behaves exactly as before. A window past
 * the end of the list (a plan shorter than its cycle) also falls back, rather
 * than rendering an empty form.
 */
export function resolvePeriodContent(spec, windowIndex) {
  const baseFields = Array.isArray(spec?.fields) ? spec.fields : [];
  return resolveWindowContent(baseFields, spec?.composed, windowIndex);
}

/**
 * Same resolution as `resolvePeriodContent`, but for a NESTED cadence block
 * (`period.nested`) rather than the top-level spec — used to recurse into
 * however many nesting levels a spec actually authors. The fallback field set
 * is the nested block's own `composed.fields` (there's no `spec.fields`
 * equivalent once you're inside a nested block), which is exactly what
 * `validateComposed` stores it for at depth > 0.
 */
export function resolveNestedPeriodContent(nestedComposed, windowIndex) {
  const baseFields = Array.isArray(nestedComposed?.fields) ? nestedComposed.fields : [];
  return resolveWindowContent(baseFields, nestedComposed, windowIndex);
}

/**
 * The path segment that names the MANAGEMENT half of a plan. It is a string
 * because that half is not a window of the top-level cadence at all — it's a
 * second composed block hanging off `composed.management`, so there is no
 * index that could address it.
 */
export const MANAGEMENT_PATH_SEGMENT = "management";

/**
 * Resolve the content at a WINDOW PATH — the address of the exact form a
 * client is rendering, top level down.
 *
 * Why an address at all: a spec's fields don't all live in `spec.fields`. A
 * period can redefine them (`composed.periods[i].fields`), a nested cadence
 * has its own set, and the management half has a whole second tree. Field ids
 * are only unique WITHIN one of those lists — `validateField` hands out `f1`,
 * `f2` … per list — so "find field f1 in this spec" has no single answer, and
 * anything that searches the tree by id alone is picking one at random.
 *
 * The path is positional, which is the same rule the rest of the system
 * already uses: window i is period i (see `resolvePeriodContent`). A segment
 * is a window index at that level, except a leading "management", which steps
 * into the management block before its own index. So:
 *
 *   [3]                       → window 3 of the top-level cadence
 *   [0, 2]                    → week 2 inside quarter 0
 *   ["management", 1]         → window 1 of the management plan
 *
 * Returns null for a path the spec can't honour (a nested step where nothing
 * is nested, a non-integer segment) rather than falling back to a neighbour:
 * the caller asked about a specific form, and the wrong form's answer is
 * worse than no answer.
 */
export function resolveContentAtPath(spec, path) {
  if (!Array.isArray(path) || path.length === 0) return null;

  let index = 0;
  let content;
  if (path[0] === MANAGEMENT_PATH_SEGMENT) {
    const management = spec?.composed?.management;
    if (!management) return null;
    if (!Number.isInteger(path[1])) return null;
    content = resolveNestedPeriodContent(management, path[1]);
    index = 2;
  } else {
    if (!Number.isInteger(path[0])) return null;
    content = resolvePeriodContent(spec, path[0]);
    index = 1;
  }

  for (; index < path.length; index += 1) {
    if (!content?.nested || !Number.isInteger(path[index])) return null;
    content = resolveNestedPeriodContent(content.nested, path[index]);
  }
  return content;
}

export const TARGET_OPS = Object.freeze(["<=", ">=", "="]);

export const CONTEXT_QUESTION_KINDS = Object.freeze([
  "text",
  "list",
  "number",
  "select",
  // W2: a list of resource URLs (Jira filter, Confluence page, repo,
  // example PRs/tickets) the classifier asks for to build a better widget.
  // Stored + serialised like "list"; rendered as link inputs.
  "resource_link",
  // Repo picker: one or more "owner/name" slugs chosen from the user's
  // connected providers (multi-select, free-text fallback). Stored +
  // serialised like "list" (string array); the query runner fans a
  // repo-parameterised source out across every selected repo and
  // aggregates (count → sum, exists → any, latest_date → max).
  "repo_select",
  // Label picker: one or more PR/MR label names chosen from the labels
  // actually seen on the user's merged pull requests (multi-select,
  // free-text fallback). Stored + serialised like "list" (lower-cased
  // string array). A LABEL_SHARE / ASSISTED_SHARE widget whose
  // `source.labels` is empty reads the first label_select answer.
  "label_select",
]);

export const DELEGATED_JUDGES = Object.freeze(["manager", "senior", "peer"]);

/**
 * Per-widget metadata used by validators and UI chrome.
 *
 * Fields:
 *   label          — human-readable name shown in the analysis stream.
 *   variant        — which lane the widget belongs in (auto/manual).
 *   requiresSource — set to false for widgets that declare kind:"auto"
 *                    but use their own data pipeline (not useDataSource).
 *                    Example: CODE_RUBRIC fetches PRs + grades them.
 *                    Default when absent is true for AUTO.
 *   requiresManual — analogous for manual widgets; default true for MANUAL.
 */
export const SPEC_KIND_META = Object.freeze({
  [SPEC_KINDS.MERGED_COUNT]: { label: "Merged count", variant: SPEC_VARIANTS.AUTO },
  [SPEC_KINDS.REVIEW_ROUNDS]: { label: "Review rounds", variant: SPEC_VARIANTS.AUTO },
  [SPEC_KINDS.TURNAROUND]: { label: "Turnaround", variant: SPEC_VARIANTS.AUTO },
  [SPEC_KINDS.LINKAGE]: { label: "Linkage", variant: SPEC_VARIANTS.AUTO },
  [SPEC_KINDS.TICKET_CYCLE]: { label: "Ticket cycle", variant: SPEC_VARIANTS.AUTO },
  [SPEC_KINDS.FIRST_PASS_RATE]: {
    label: "First-pass rate",
    variant: SPEC_VARIANTS.AUTO,
  },
  [SPEC_KINDS.ASSISTED_SHARE]: {
    label: "Assisted share",
    variant: SPEC_VARIANTS.AUTO,
  },
  [SPEC_KINDS.LABEL_SHARE]: {
    label: "Labelled PRs",
    variant: SPEC_VARIANTS.AUTO,
  },
  [SPEC_KINDS.TICKET_TYPE_SHARE]: {
    label: "Ticket-type PRs",
    variant: SPEC_VARIANTS.AUTO,
  },
  [SPEC_KINDS.DEFECT_RATE]: {
    label: "Post-delivery defects",
    variant: SPEC_VARIANTS.AUTO,
  },
  [SPEC_KINDS.RESTORE_TIME]: {
    label: "Environment restore time",
    variant: SPEC_VARIANTS.AUTO,
  },
  [SPEC_KINDS.DEPLOY_FREQUENCY]: {
    label: "Deploy frequency",
    variant: SPEC_VARIANTS.AUTO,
  },
  [SPEC_KINDS.LEAD_TIME]: {
    label: "Lead time",
    variant: SPEC_VARIANTS.AUTO,
  },
  [SPEC_KINDS.BUILD_PASS_RATE]: {
    label: "Build pass rate",
    variant: SPEC_VARIANTS.AUTO,
  },
  [SPEC_KINDS.CODE_RUBRIC]: {
    label: "Rubric grading",
    variant: SPEC_VARIANTS.AUTO,
    requiresSource: false,
  },
  [SPEC_KINDS.COUNTER]: { label: "Counter", variant: SPEC_VARIANTS.MANUAL },
  [SPEC_KINDS.SCALE]: { label: "1–5 scale", variant: SPEC_VARIANTS.MANUAL },
  [SPEC_KINDS.MILESTONE]: { label: "Milestone checklist", variant: SPEC_VARIANTS.MANUAL },
  [SPEC_KINDS.DATE_LOG]: { label: "Date log", variant: SPEC_VARIANTS.MANUAL },
  [SPEC_KINDS.FREE_TEXT]: { label: "Journal", variant: SPEC_VARIANTS.MANUAL },
  [SPEC_KINDS.BEFORE_AFTER]: { label: "Before / after", variant: SPEC_VARIANTS.MANUAL },
  [SPEC_KINDS.INCIDENT_LOG]: { label: "Incident log", variant: SPEC_VARIANTS.MANUAL },
  [SPEC_KINDS.RECURRING_MILESTONE]: {
    label: "Recurring milestone",
    variant: SPEC_VARIANTS.MANUAL,
  },
  // SCORECARD is its own variant lane — declared AUTO so the
  // validator's variant cross-check (auto/hybrid for AUTO meta)
  // accepts both kinds. `requiresSource` and `requiresManual` are
  // both false because the components hold the data, not the
  // top-level spec.
  [SPEC_KINDS.SCORECARD]: {
    label: "Scorecard",
    variant: SPEC_VARIANTS.AUTO,
    requiresSource: false,
    requiresManual: false,
  },
  // COMPOSED owns its data through `spec.fields[]`, not source/manual —
  // both `requires*` are false so the validator doesn't demand them. It's
  // a MANUAL-lane widget (hand-filled), so the variant cross-check expects
  // spec.kind === "manual".
  [SPEC_KINDS.COMPOSED]: {
    label: "Composed",
    variant: SPEC_VARIANTS.MANUAL,
    requiresSource: false,
    requiresManual: false,
  },
});

/**
 * Widget kinds whose editor keeps a SINGLE running record (latest-wins),
 * not one entry per cadence period. A MILESTONE is one checklist; a
 * BEFORE_AFTER is one measurement pair. They have no genuine per-period
 * state even if the classifier assigns them a bucketing cadence, so any
 * surface that tiles a goal into per-period windows (the cadence stepper's
 * fillable cells, the Intelligence Hub's fill/staleness math) must treat
 * these as non-bucketing — otherwise a "backfill this period" affordance
 * writes into a window the latest-wins read can never surface, and the
 * edit silently does nothing. RECURRING_MILESTONE and COMPOSED are the
 * genuinely per-period manual kinds and are deliberately NOT here.
 */
export const SINGLE_RECORD_WIDGET_KINDS = Object.freeze(
  new Set([SPEC_KINDS.MILESTONE, SPEC_KINDS.BEFORE_AFTER]),
);

/** True when a widget kind keeps one latest-wins record, not per-period entries. */
export function isSingleRecordWidget(widget) {
  return SINGLE_RECORD_WIDGET_KINDS.has(widget);
}

export const SPEC_SCHEMA_VERSION = 1;
