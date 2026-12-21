/**
 * GoalSpec validator — single source of truth for both web and api.
 *
 * Hoisted from apps/web/src/features/goal-specs/schema.js and
 * apps/api/src/modules/ai/classifier/spec-validator.ts (which had
 * drifted apart). Keeps the strict-on-required, permissive-on-optional
 * stance: anything a widget needs to render is enforced; cosmetic
 * fields are accepted or normalised silently.
 *
 * No deps. No IO. Pure function over a JSON object.
 */

import {
  ALL_SOURCE_METRICS,
  ALL_SOURCE_PROVIDERS,
  ALL_SPEC_KINDS,
  ALL_SPEC_VARIANTS,
  COMPOSED_FIELD_KINDS,
  CONTEXT_QUESTION_KINDS,
  DELEGATED_JUDGES,
  DETAIL_MAX_ACTIVITIES,
  DETAIL_MAX_DELIVERABLES,
  MANUAL_CADENCES,
  normalizeCadence,
  NOTES_MAX,
  SOURCE_METRICS,
  SOURCE_WINDOWS,
  LABEL_MODES,
  MAX_SOURCE_LABELS,
  SPEC_NOTE_KINDS,
  SPEC_NOTE_LEVELS,
  SPEC_KIND_META,
  SPEC_SCHEMA_VERSION,
  SPEC_VARIANTS,
  TARGET_OPS,
} from "./types.js";
import { validateQuerySource } from "./query-templates.js";
import { validateEnvironments } from "./environments.js";

function isNonEmptyString(v) {
  return typeof v === "string" && v.trim().length > 0;
}

function isObject(v) {
  return v && typeof v === "object" && !Array.isArray(v);
}

function validateTarget(target, path, errors) {
  if (target == null) return null;
  if (!isObject(target)) {
    errors.push(`${path}: target must be an object`);
    return null;
  }
  if (!TARGET_OPS.includes(target.op)) {
    errors.push(`${path}.op: must be one of ${TARGET_OPS.join(", ")}`);
    return null;
  }
  if (typeof target.value !== "number" || Number.isNaN(target.value)) {
    errors.push(`${path}.value: must be a number`);
    return null;
  }
  const out = { op: target.op, value: target.value };
  if (typeof target.period === "string" && target.period.trim().length > 0) {
    out.period = target.period.trim();
  }
  return out;
}

function validateSource(source, errors) {
  if (!isObject(source)) {
    errors.push("source: must be an object when kind is auto/hybrid");
    return null;
  }
  if (!ALL_SOURCE_PROVIDERS.includes(source.provider)) {
    errors.push(
      `source.provider: must be one of ${ALL_SOURCE_PROVIDERS.join(", ")}`,
    );
    return null;
  }
  if (!ALL_SOURCE_METRICS.includes(source.metric)) {
    errors.push(
      `source.metric: must be one of ${ALL_SOURCE_METRICS.join(", ")}`,
    );
    return null;
  }
  if (!SOURCE_WINDOWS.includes(source.window)) {
    errors.push(
      `source.window: must be one of ${SOURCE_WINDOWS.join(", ")}`,
    );
    return null;
  }
  const out = {
    provider: source.provider,
    metric: source.metric,
    window: source.window,
  };
  if (isObject(source.filter)) {
    const filter = {};
    if (isNonEmptyString(source.filter.label))
      filter.label = source.filter.label.trim();
    if (isNonEmptyString(source.filter.branch))
      filter.branch = source.filter.branch.trim();
    if (isNonEmptyString(source.filter.ticketType))
      filter.ticketType = source.filter.ticketType.trim();
    // Scope a GitHub/GitLab source to a single repo. Value is the
    // "owner/name" or "group/project" slug; the metrics layer filters
    // the merged-MR array via filterMrsByRepo() before computing
    // counts / medians / linkage. Lower-cased here so the runtime
    // comparison is case-insensitive.
    if (isNonEmptyString(source.filter.repo))
      filter.repo = source.filter.repo.trim().toLowerCase();
    // Scope a Jenkins source to a single job slug. Required for
    // jenkins-provider AUTO widgets (DEPLOY_FREQUENCY / LEAD_TIME /
    // BUILD_PASS_RATE) — Jenkins has no cross-job feed. NOT
    // lower-cased: Jenkins job names are case-sensitive on the
    // server side (`/job/Foo/...` differs from `/job/foo/...`).
    if (isNonEmptyString(source.filter.job))
      filter.job = source.filter.job.trim();
    if (Object.keys(filter).length > 0) out.filter = filter;
  }
  // Labels a LABEL_SHARE / ASSISTED_SHARE source watches. Lower-cased and
  // de-duplicated here so the runtime match (`isAssisted`) is a plain Set
  // lookup; capped so a spec can't become a label search. An empty list is
  // dropped rather than kept — absence is what tells ASSISTED_SHARE to use
  // its assistant defaults and LABEL_SHARE to read its label_select answer.
  const labels = normalizeSourceLabels(source.labels);
  if (labels.length > 0) out.labels = labels;
  if (LABEL_MODES.includes(source.labelMode) && source.labelMode !== "share") {
    out.labelMode = source.labelMode;
  }
  if (source.metric === SOURCE_METRICS.RESTORE_TIME) {
    const environments = validateEnvironments(source.environments, errors);
    if (environments.length > 0) out.environments = environments;
  }
  const target = validateTarget(source.target, "source", errors);
  if (target) out.target = target;
  return out;
}

/**
 * Trim, lower-case, de-duplicate and cap a label list. Accepts a string
 * array or a legacy comma/newline-joined string; anything else → [].
 */
export function normalizeSourceLabels(raw) {
  const list = Array.isArray(raw)
    ? raw
    : typeof raw === "string"
      ? raw.split(/[,\n]/)
      : [];
  const seen = new Set();
  for (const item of list) {
    if (typeof item !== "string") continue;
    const name = item.trim().toLowerCase();
    if (!name || name.length > 100) continue;
    seen.add(name);
    if (seen.size >= MAX_SOURCE_LABELS) break;
  }
  return [...seen];
}

function validateContext(context, errors) {
  if (context == null) return null;
  if (!isObject(context)) {
    errors.push("context: must be an object when present");
    return null;
  }
  const questions = Array.isArray(context.questions) ? context.questions : [];
  const out = [];
  questions.forEach((q, i) => {
    if (!isObject(q)) {
      errors.push(`context.questions[${i}]: must be an object`);
      return;
    }
    if (!isNonEmptyString(q.prompt)) {
      errors.push(`context.questions[${i}].prompt: required string`);
      return;
    }
    if (!CONTEXT_QUESTION_KINDS.includes(q.kind)) {
      errors.push(
        `context.questions[${i}].kind: must be one of ${CONTEXT_QUESTION_KINDS.join(", ")}`,
      );
      return;
    }
    const normalized = {
      id: isNonEmptyString(q.id) ? q.id.trim() : `q${i + 1}`,
      prompt: q.prompt.trim(),
      kind: q.kind,
    };
    if (isNonEmptyString(q.placeholder)) normalized.placeholder = q.placeholder.trim();
    if (q.kind === "select") {
      if (!Array.isArray(q.options) || q.options.length === 0) {
        errors.push(
          `context.questions[${i}].options: required non-empty for kind "select"`,
        );
        return;
      }
      normalized.options = q.options
        .map((opt) => (typeof opt === "string" ? opt.trim() : ""))
        .filter(Boolean);
    }
    out.push(normalized);
  });
  return {
    required: Boolean(context.required),
    questions: out,
  };
}

/**
 * Validate an `untrackable` block.
 *
 * Shape: `{ reason: string }` or null. When present, the spec is
 * marked "intentionally not tracked right now" and `validateSpec`
 * skips the variant/source/manual constraint checks — the widget
 * choice becomes a placeholder for "what we'd track once it's
 * trackable again", and source/manual blocks become optional.
 *
 * Users (or the classifier) reach for this when:
 *   - The goal genuinely can't map to any current widget kind
 *   - The needed integration isn't connected yet
 *   - The goal is too vague to instrument without conversation
 *   - It's a "park this for now" intent
 */
function validateUntrackable(untrackable, errors) {
  if (untrackable == null) return null;
  if (!isObject(untrackable)) {
    errors.push("untrackable: must be an object when present");
    return null;
  }
  if (!isNonEmptyString(untrackable.reason)) {
    errors.push("untrackable.reason: required non-empty string");
    return null;
  }
  return { reason: untrackable.reason.trim() };
}

/**
 * Validate a `tiers` block — the four achievement levels an AI grader
 * scores the goal against:
 *   { notAchieved, achieved, overAchieved, roleModel }
 *
 * Each is a short, ideally MEASURABLE criterion the classifier distils
 * from the goal's freeform `rubric` and aligns to the widget's metric.
 * All four are optional strings; blanks normalise to null. The whole
 * block collapses to null when nothing usable was produced (older specs,
 * or genuinely un-gradeable goals) so consumers branch on `tiers == null`
 * rather than four nulls. Permissive — never pushes into `errors`.
 */
function validateTiers(tiers) {
  if (!isObject(tiers)) return null;
  const pick = (v) => (isNonEmptyString(v) ? v.trim() : null);
  const out = {
    notAchieved: pick(tiers.notAchieved),
    achieved: pick(tiers.achieved),
    overAchieved: pick(tiers.overAchieved),
    roleModel: pick(tiers.roleModel),
  };
  if (
    out.notAchieved == null &&
    out.achieved == null &&
    out.overAchieved == null &&
    out.roleModel == null
  ) {
    return null;
  }
  return out;
}

const TIER_SCALE_DIRECTIONS = new Set(["higher", "lower"]);

/**
 * Validate a `tierScale` block — the MACHINE-CHECKABLE numeric ladder that
 * lets a goal be graded deterministically (compare the widget's reading to
 * the thresholds) instead of asking an AI. Parallel to the prose `tiers`,
 * which stay for display.
 *
 *   { unit, direction: "higher"|"lower", achieved, overAchieved, roleModel }
 *
 * `direction` = is a bigger number better? Thresholds are the value needed
 * to REACH each tier (notAchieved is implicit = below `achieved`). Permissive:
 * collapses to null when it isn't a usable ladder (no direction, or no
 * `achieved` threshold) so consumers fall back to AI grading on `null`.
 */
function validateTierScale(scale) {
  if (!isObject(scale)) return null;
  const direction = TIER_SCALE_DIRECTIONS.has(scale.direction)
    ? scale.direction
    : null;
  const num = (v) => (typeof v === "number" && Number.isFinite(v) ? v : null);
  const achieved = num(scale.achieved);
  if (!direction || achieved == null) return null;
  return {
    unit: isNonEmptyString(scale.unit) ? scale.unit.trim() : null,
    direction,
    achieved,
    overAchieved: num(scale.overAchieved),
    roleModel: num(scale.roleModel),
  };
}

function validateDelegated(delegated, errors) {
  if (delegated == null) return null;
  if (!isObject(delegated)) {
    errors.push("delegated: must be an object when present");
    return null;
  }
  const out = { delegated: Boolean(delegated.delegated) };
  if (delegated.judge != null) {
    if (!DELEGATED_JUDGES.includes(delegated.judge)) {
      errors.push(
        `delegated.judge: must be one of ${DELEGATED_JUDGES.join(", ")}`,
      );
    } else {
      out.judge = delegated.judge;
    }
  }
  if (isNonEmptyString(delegated.note)) out.note = delegated.note.trim();
  return out;
}

const APPROVAL_STATUSES = ["pending", "approved", "rejected"];
const APPROVAL_AUTO_REASONS = ["no_manager"];
/** Who an open approval waits on: the manager, or (no active manager) the org's admins. */
const APPROVER_SCOPES = ["manager", "admins"];

/**
 * Validate the optional `approval` block — the manager-approval gate for
 * COMPOSED "Build Your Own" trackers. Preserved verbatim so it round-trips
 * through the client saveSpec + the server PUT (both run validateSpec).
 * Absent (or malformed) → null, so non-BYO specs serialise byte-identically.
 */
function validateApproval(approval) {
  if (approval == null || !isObject(approval)) return null;
  if (!APPROVAL_STATUSES.includes(approval.status)) return null;
  const out = { status: approval.status };
  if (typeof approval.submittedAt === "number" && approval.submittedAt > 0) {
    out.submittedAt = approval.submittedAt;
  }
  if (isNonEmptyString(approval.reviewedBy)) {
    out.reviewedBy = approval.reviewedBy.trim();
  }
  if (isNonEmptyString(approval.reviewedByName)) {
    out.reviewedByName = approval.reviewedByName.trim();
  }
  if (typeof approval.reviewedAt === "number" && approval.reviewedAt > 0) {
    out.reviewedAt = approval.reviewedAt;
  }
  if (isNonEmptyString(approval.note)) {
    out.note = approval.note.trim().slice(0, 2000);
  }
  // Who the submission was routed to — the server stamps it on the submit
  // response and resolves it again on every read (the CURRENT manager).
  if (isNonEmptyString(approval.managerName)) {
    out.managerName = approval.managerName.trim().slice(0, 200);
  }
  // Read-time flag: pending, but no (active) manager is on file — the
  // org's admins review it instead (`approverScope: "admins"`).
  if (approval.noManager === true) out.noManager = true;
  if (APPROVER_SCOPES.includes(approval.approverScope)) {
    out.approverScope = approval.approverScope;
  }
  // LEGACY: before the gate routed no-manager submissions to admins, the
  // server went live without a review. Nothing writes this any more; kept
  // so those old rows still read (and the UI never implies a manager saw
  // them).
  if (approval.autoApproved === true) {
    out.autoApproved = true;
    if (APPROVAL_AUTO_REASONS.includes(approval.autoApprovedReason)) {
      out.autoApprovedReason = approval.autoApprovedReason;
    }
  }
  return out;
}

/**
 * Validate a SCORECARD spec's `scorecard` block.
 *
 * Shape: `{ components: [...], aggregate: "weighted" }`. Components
 * cap at 3 — both for cognitive load (a scorecard with 5 sub-metrics
 * is unreadable on a tile) and to keep the JSON Schema enumeration
 * manageable in strict-mode. Min 2 because anything with one
 * component is just that single widget without the scorecard
 * overhead.
 *
 * Each component is run through `validateSource` / `validateManual`
 * permissively — we collect inner errors but ONLY surface them at
 * the component level (prefixed with the index). This avoids the
 * outer validator rejecting a half-classified scorecard the user
 * can still finish editing.
 *
 * Weights default to an even split (100/N) when missing. Negative
 * weights and non-numbers reject; weights summing to 0 reject
 * (would divide-by-zero in the aggregate). Sums other than 100 are
 * accepted — the aggregate normalises by Σweights.
 */
const SCORECARD_AGGREGATES = ["weighted"];
const SCORECARD_MIN_COMPONENTS = 2;
const SCORECARD_MAX_COMPONENTS = 3;

function validateScorecard(scorecard, errors) {
  if (!isObject(scorecard)) {
    errors.push("scorecard: must be an object when widget is SCORECARD");
    return null;
  }
  const rawComponents = Array.isArray(scorecard.components)
    ? scorecard.components
    : null;
  if (!rawComponents) {
    errors.push("scorecard.components: must be an array");
    return null;
  }
  if (rawComponents.length < SCORECARD_MIN_COMPONENTS) {
    errors.push(
      `scorecard.components: needs at least ${SCORECARD_MIN_COMPONENTS} components`,
    );
    return null;
  }
  if (rawComponents.length > SCORECARD_MAX_COMPONENTS) {
    errors.push(
      `scorecard.components: at most ${SCORECARD_MAX_COMPONENTS} components`,
    );
    return null;
  }

  const aggregate = SCORECARD_AGGREGATES.includes(scorecard.aggregate)
    ? scorecard.aggregate
    : "weighted";

  const evenWeight = 100 / rawComponents.length;
  const components = [];
  rawComponents.forEach((c, i) => {
    if (!isObject(c)) {
      errors.push(`scorecard.components[${i}]: must be an object`);
      return;
    }
    if (!ALL_SPEC_KINDS.includes(c.widget)) {
      errors.push(
        `scorecard.components[${i}].widget: must be one of ${ALL_SPEC_KINDS.join(", ")}`,
      );
      return;
    }
    // Reject SCORECARD-of-SCORECARD up front — nested composites
    // would explode the prompt + UI complexity and have no use
    // case the MVP cares about.
    if (c.widget === "SCORECARD") {
      errors.push(
        `scorecard.components[${i}].widget: SCORECARD cannot nest inside another SCORECARD`,
      );
      return;
    }
    const meta = SPEC_KIND_META[c.widget];
    const kind = ALL_SPEC_VARIANTS.includes(c.kind)
      ? c.kind
      : meta?.variant || SPEC_VARIANTS.AUTO;

    let source = null;
    let manual = null;
    const sourceRequired =
      (kind === SPEC_VARIANTS.AUTO || kind === SPEC_VARIANTS.HYBRID) &&
      meta?.requiresSource !== false;
    const manualRequired =
      (kind === SPEC_VARIANTS.MANUAL || kind === SPEC_VARIANTS.HYBRID) &&
      meta?.requiresManual !== false;
    if (sourceRequired) {
      const inner = [];
      source = validateSource(c.source, inner);
      for (const e of inner)
        errors.push(`scorecard.components[${i}].${e}`);
    } else if (c.source != null) {
      const inner = [];
      source = validateSource(c.source, inner) || null;
    }
    if (manualRequired) {
      const inner = [];
      manual = validateManual(c.manual, inner);
      for (const e of inner)
        errors.push(`scorecard.components[${i}].${e}`);
    } else if (c.manual != null) {
      const inner = [];
      manual = validateManual(c.manual, inner) || null;
    }

    let weight = typeof c.weight === "number" && c.weight >= 0
      ? c.weight
      : evenWeight;
    if (!Number.isFinite(weight) || weight < 0) weight = evenWeight;

    components.push({
      ...(isNonEmptyString(c.label) ? { label: c.label.trim() } : {}),
      weight,
      widget: c.widget,
      kind,
      source,
      manual,
      // Phase F: CODE_RUBRIC components can opt into "first review
      // only" scope so the rubric judges quality at the moment of
      // first review (before iterative fixes mask the original
      // state). Boolean defaulting to false; only meaningful when
      // widget is CODE_RUBRIC but accepted on any component for
      // forward-compatibility.
      ...(c.firstReviewOnly === true ? { firstReviewOnly: true } : {}),
    });
  });

  // Σweights of 0 would explode the aggregate. Allow components
  // with weight 0 individually, but the SUM must be > 0.
  const totalWeight = components.reduce((s, c) => s + c.weight, 0);
  if (totalWeight <= 0) {
    errors.push("scorecard.components: total weight must be > 0");
  }

  if (errors.length > 0) return null;
  return { components, aggregate };
}

/**
 * Validate the field schema of a COMPOSED (generative) widget.
 *
 * `spec.fields` is the declarative description of the inputs a generated
 * widget renders. Each field is drawn from the bounded COMPOSED_FIELD_KINDS
 * vocabulary so the output is always renderable AND gradeable — the
 * classifier can invent the *combination* (and the cadence), never an
 * arbitrary control. Strict on the bits the interpreter needs (kind, label,
 * select options); permissive on cosmetics.
 *
 * Caps at 10 fields — beyond that a single widget tile is unreadable and the
 * generated schema is almost always two goals wearing a trenchcoat.
 */
const COMPOSED_MAX_FIELDS = 10;

function validateField(f, i, errors) {
  if (!isObject(f)) {
    errors.push(`fields[${i}]: must be an object`);
    return null;
  }
  if (!COMPOSED_FIELD_KINDS.includes(f.kind)) {
    errors.push(
      `fields[${i}].kind: must be one of ${COMPOSED_FIELD_KINDS.join(", ")}`,
    );
    return null;
  }
  if (!isNonEmptyString(f.label)) {
    errors.push(`fields[${i}].label: required string`);
    return null;
  }
  const out = {
    id: isNonEmptyString(f.id) ? f.id.trim() : `f${i + 1}`,
    kind: f.kind,
    label: f.label.trim(),
  };
  if (isNonEmptyString(f.unit)) out.unit = f.unit.trim();
  if (isNonEmptyString(f.help)) out.help = f.help.trim();
  if (f.optional === true) out.optional = true;
  if (f.kind === "select") {
    const options = Array.isArray(f.options)
      ? f.options.map((o) => (typeof o === "string" ? o.trim() : "")).filter(Boolean)
      : [];
    if (options.length === 0) {
      errors.push(`fields[${i}].options: required non-empty for kind "select"`);
      return null;
    }
    out.options = options;
  }
  // counter / number fields may carry a numeric target the grader can read.
  if (f.kind === "counter" || f.kind === "number") {
    const target = validateTarget(f.target, `fields[${i}]`, errors);
    if (target) out.target = target;
  }
  // A field may declare where its value COMES FROM instead of being typed —
  // an allowlisted GitHub/GitLab query (see query-templates.js). Absent is
  // today's behaviour exactly, which is what keeps every COMPOSED spec already
  // in Mongo valid.
  //
  // An invalid source FAILS the whole spec rather than degrading to a manual
  // field. A tracker that quietly stops measuring what its title claims to
  // measure is the worst outcome available here: it keeps rendering, keeps
  // being graded, and nobody finds out until the review.
  if (f.source !== undefined && f.source !== null) {
    const source = validateQuerySource(f.source, errors, `fields[${i}].source`);
    if (!source) return null;
    out.source = source;
  }
  return out;
}

function validateFields(fields, errors) {
  if (!Array.isArray(fields) || fields.length === 0) {
    errors.push("fields: COMPOSED requires a non-empty `fields` array");
    return null;
  }
  if (fields.length > COMPOSED_MAX_FIELDS) {
    errors.push(`fields: at most ${COMPOSED_MAX_FIELDS} fields`);
    return null;
  }
  const seen = new Set();
  const out = [];
  fields.forEach((f, i) => {
    const v = validateField(f, i, errors);
    if (!v) return;
    if (seen.has(v.id)) {
      errors.push(`fields[${i}].id: duplicate id "${v.id}"`);
      return;
    }
    seen.add(v.id);
    out.push(v);
  });
  return out.length ? out : null;
}

/**
 * Upper bound on authored periods. 53 covers a year of weekly windows (the
 * longest cadence anyone realistically authors by hand) with room to spare;
 * past that the document is describing a programme, not a goal.
 */
export const COMPOSED_MAX_PERIODS = 53;

/**
 * `composed.periodCount` — how many cadence windows the plan spans, for a
 * FLAT tracker (no authored `periods[]`) whose document still states a
 * length ("a 13-week programme", "six months"). Authored periods make the
 * count structural, so it's only stored when there are none; with periods
 * present `periods.length` is the count and this key is dropped. Optional,
 * a positive integer, capped at the same ceiling as periods.
 */
function validatePeriodCount(raw) {
  if (typeof raw !== "number" || !Number.isInteger(raw)) return null;
  if (raw < 1 || raw > COMPOSED_MAX_PERIODS) return null;
  return raw;
}

/**
 * Safety ceiling on how deep `composed.periods[].nested` may recurse — a
 * cadence nesting a cadence nesting a cadence (year > quarter > month > week
 * > day realistically tops out around 5). Not a product limit anyone is
 * expected to hit; it exists so a malformed or adversarial spec can't recurse
 * the validator (or, later, the recursive renderer) into a stack overflow.
 */
const COMPOSED_MAX_NEST_DEPTH = 8;

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * The cycle's real calendar bounds (e.g. a 13-week plan starting in
 * September, not January) — what buildCycleWindows anchors on so window
 * dates/labels and cadence-consistency grading match when the goal doesn't
 * start Jan 1. Optional and paired: a spec/nested-block that predates this
 * (or a document with no dates to anchor on) has neither key, and
 * buildCycleWindows keeps defaulting to the calendar year exactly as it
 * always has. A malformed or inverted pair is dropped rather than erroring
 * the whole spec — worth losing the anchor, not worth failing a save over a
 * bad date. Shared by every nesting level, not just the top one.
 */
function validateCycleBounds(cycleStart, cycleEnd) {
  if (!isNonEmptyString(cycleStart) || !isNonEmptyString(cycleEnd)) return null;
  const cs = cycleStart.trim();
  const ce = cycleEnd.trim();
  if (!ISO_DATE_RE.test(cs) || !ISO_DATE_RE.test(ce) || cs >= ce) return null;
  return { cycleStart: cs, cycleEnd: ce };
}

/**
 * A `fields` array that's OPTIONAL to have at all (unlike the top-level
 * `spec.fields`, which COMPOSED requires), but must be non-empty and valid
 * when present. This is the default field set for a NESTED cadence level's
 * periods — the same role `spec.fields` plays at the top level, which is why
 * it's only meaningful (and only validated/stored) below depth 0; see
 * `validateComposed`.
 */
function validateOptionalFields(fields, errors, label) {
  if (fields === undefined || fields === null) return null;
  if (!Array.isArray(fields) || fields.length === 0) {
    errors.push(`${label}: must be a non-empty array when present`);
    return null;
  }
  if (fields.length > COMPOSED_MAX_FIELDS) {
    errors.push(`${label}: at most ${COMPOSED_MAX_FIELDS} fields`);
    return null;
  }
  const seen = new Set();
  const out = [];
  fields.forEach((f, i) => {
    const v = validateField(f, i, errors);
    if (!v) return;
    if (seen.has(v.id)) {
      errors.push(`${label}[${i}].id: duplicate id "${v.id}"`);
      return;
    }
    seen.add(v.id);
    out.push(v);
  });
  return out.length ? out : null;
}

/**
 * Validate one authored period — an ORDERED annotation of the cycle window at
 * the same index.
 *
 * Deliberately positional rather than keyed to a calendar string. Periods line
 * up 1:1 with the windows `buildCycleWindows` already produces for the goal's
 * cadence and cycle bounds, which means per-period content inherits the whole
 * existing machine — compliance %, owed/filled state, the stepper, staleness —
 * instead of introducing a second, parallel notion of "which period is this".
 * `key` is a stable authoring identity (so re-ordering the list doesn't silently
 * re-point logged data at a different week); it is NOT the storage key.
 *
 * Every part is optional except `label`: a period may override just the prompt,
 * just the fields, or both. Whatever it omits falls back to the widget-level
 * `spec.fields` / `composed.prompt`, so a mostly-uniform plan with two special
 * weeks stays short.
 *
 * A period may also carry `nested` — a whole second `composed` block whose own
 * cadence/periods live INSIDE this one window (a quarter containing weeks,
 * each with their own form). Recursion, not a second mechanism: `nested` is
 * validated by `validateComposed` at `depth + 1`, so a nested block can itself
 * nest another one, arbitrarily deep, gated only by COMPOSED_MAX_NEST_DEPTH.
 */
/**
 * Caps on the narrative block. Generous next to the old ceiling (a 160-char
 * label was the entire budget for a week) but bounded — this text is rendered
 * verbatim and stored on every spec, so an unbounded paste would land in the
 * approval view, the review packet and the manager's screen.
 *
 * Over-long strings are TRUNCATED, never rejected. A plan losing the tail of
 * one sentence is a cosmetic problem; a plan that won't save because week 9's
 * focus ran long is the user's whole document bouncing.
 */
const DETAIL_MAX_LEN = Object.freeze({
  focus: 240,
  activity: 240,
  deliverableLabel: 160,
  deliverableFormat: 240,
  deliverableCriteria: 400,
  noteLabel: 200,
  noteBody: 600,
  noteMitigation: 400,
});

function trimTo(v, max) {
  return v.trim().slice(0, max);
}

/** A list of short strings — trimmed, de-blanked, capped in count and length. */
function stringList(raw, maxItems, maxLen) {
  if (!Array.isArray(raw)) return [];
  const out = [];
  for (const item of raw) {
    if (out.length >= maxItems) break;
    if (!isNonEmptyString(item)) continue;
    out.push(trimTo(item, maxLen));
  }
  return out;
}

/**
 * One named artifact the period has to produce. `label` is what it IS; the
 * other two are how it has to look — the part a plan states ("documented team
 * norms for AI-assisted development, in the repo as AGENTS.md") and the
 * tracker used to drop, leaving the user to guess what "done" meant.
 */
function validateDeliverable(d) {
  if (isNonEmptyString(d)) {
    return { label: trimTo(d, DETAIL_MAX_LEN.deliverableLabel) };
  }
  if (!isObject(d) || !isNonEmptyString(d.label)) return null;
  const out = { label: trimTo(d.label, DETAIL_MAX_LEN.deliverableLabel) };
  if (isNonEmptyString(d.format)) {
    out.format = trimTo(d.format, DETAIL_MAX_LEN.deliverableFormat);
  }
  if (isNonEmptyString(d.criteria)) {
    out.criteria = trimTo(d.criteria, DETAIL_MAX_LEN.deliverableCriteria);
  }
  return out;
}

/**
 * The period's narrative context. Everything is optional and everything is
 * display-only; a detail block that ends up empty returns null so it never
 * serialises as `{}`.
 *
 * Nothing in here can fail a spec. It is annotation on top of a tracker that
 * was already valid without it, so a malformed detail block degrades to less
 * context rather than to a rejected plan.
 */
function validateDetail(detail) {
  if (isNonEmptyString(detail)) {
    return { focus: trimTo(detail, DETAIL_MAX_LEN.focus) };
  }
  if (!isObject(detail)) return null;
  const out = {};
  if (isNonEmptyString(detail.focus)) {
    out.focus = trimTo(detail.focus, DETAIL_MAX_LEN.focus);
  }
  const activities = stringList(
    detail.activities,
    DETAIL_MAX_ACTIVITIES,
    DETAIL_MAX_LEN.activity,
  );
  if (activities.length) out.activities = activities;

  if (Array.isArray(detail.deliverables)) {
    const deliverables = [];
    for (const d of detail.deliverables) {
      if (deliverables.length >= DETAIL_MAX_DELIVERABLES) break;
      const v = validateDeliverable(d);
      if (v) deliverables.push(v);
    }
    if (deliverables.length) out.deliverables = deliverables;
  }
  return Object.keys(out).length ? out : null;
}

/**
 * Risks and notes. Same posture as `validateDetail` — permissive, truncating,
 * never fatal. An unrecognised `kind` becomes "note" rather than an error:
 * the content is what matters, and a mislabelled risk still beats a dropped
 * one.
 */
function validateNotes(raw) {
  if (!Array.isArray(raw)) return [];
  const out = [];
  for (const n of raw) {
    if (out.length >= NOTES_MAX) break;
    const source = isNonEmptyString(n) ? { label: n } : n;
    if (!isObject(source) || !isNonEmptyString(source.label)) continue;
    const note = {
      kind: SPEC_NOTE_KINDS.includes(source.kind) ? source.kind : "note",
      label: trimTo(source.label, DETAIL_MAX_LEN.noteLabel),
    };
    if (isNonEmptyString(source.body)) {
      note.body = trimTo(source.body, DETAIL_MAX_LEN.noteBody);
    }
    if (SPEC_NOTE_LEVELS.includes(source.likelihood)) {
      note.likelihood = source.likelihood;
    }
    if (SPEC_NOTE_LEVELS.includes(source.impact)) note.impact = source.impact;
    if (isNonEmptyString(source.mitigation)) {
      note.mitigation = trimTo(source.mitigation, DETAIL_MAX_LEN.noteMitigation);
    }
    out.push(note);
  }
  return out;
}

function validatePeriod(p, i, errors, depth) {
  if (!isObject(p)) {
    errors.push(`composed.periods[${i}]: must be an object`);
    return null;
  }
  if (!isNonEmptyString(p.label)) {
    errors.push(`composed.periods[${i}].label: required string`);
    return null;
  }
  const out = {
    key: isNonEmptyString(p.key) ? p.key.trim() : `p${i + 1}`,
    label: p.label.trim(),
  };
  if (isNonEmptyString(p.prompt)) out.prompt = p.prompt.trim();
  // ISO date (YYYY-MM-DD) only — drives overdue/upcoming styling, never
  // bucketing. Anything else is dropped rather than errored: a bad due date
  // shouldn't cost the user the period's actual content.
  if (isNonEmptyString(p.dueAt) && ISO_DATE_RE.test(p.dueAt.trim())) {
    out.dueAt = p.dueAt.trim();
  }
  if (p.fields !== undefined && p.fields !== null) {
    const fields = validateFields(p.fields, errors);
    if (fields) out.fields = fields;
  }
  // What the plan SAYS about this period, and any risk attached to it. Both
  // are display-only annotation — they take no `errors` argument because
  // nothing they contain can invalidate a tracker that is otherwise fine.
  const detail = validateDetail(p.detail);
  if (detail) out.detail = detail;
  const notes = validateNotes(p.notes);
  if (notes.length) out.notes = notes;
  if (p.nested !== undefined && p.nested !== null) {
    if (depth + 1 >= COMPOSED_MAX_NEST_DEPTH) {
      errors.push(
        `composed.periods[${i}].nested: exceeds the maximum nesting depth (${COMPOSED_MAX_NEST_DEPTH})`,
      );
    } else {
      const nested = validateComposed(p.nested, errors, depth + 1);
      if (nested) out.nested = nested;
    }
  }
  return out;
}

/**
 * Validate the optional `composed` block — the cadence + prompt that frame a
 * COMPOSED widget, plus (optionally) per-period content. Also the shape of a
 * NESTED cadence living inside one period of an outer cadence (see
 * `validatePeriod`'s `nested`), which is why this takes a `depth` and is
 * mutually recursive with `validatePeriod`.
 *
 * Cadence drives how the widget is bucketed/labelled (the "needed cadence" the
 * AI picks); prompt is the one-line instruction shown above the fields.
 *
 * `periods` is the answer to plans whose every period asks for something
 * DIFFERENT — a 13-week rollout where week 3 wants a project constitution and
 * week 8 wants a refined spec template. Without it such a plan collapses to one
 * generic "this period's status", and six months later nobody can reconstruct
 * what "Done" referred to.
 *
 * Backward compatibility is by construction: absent `periods` means today's
 * behaviour exactly, and every spec written before this existed has no
 * `periods` key. `periods` is also ignored without a cadence — with no cycle
 * there are no windows to annotate.
 */
function validateComposed(composed, errors, depth = 0) {
  if (!isObject(composed)) return null;
  const out = {};
  const cadence = normalizeCadence(composed.cadence);
  if (cadence) out.cadence = cadence;
  if (isNonEmptyString(composed.prompt)) out.prompt = composed.prompt.trim();

  const bounds = validateCycleBounds(composed.cycleStart, composed.cycleEnd);
  if (bounds) {
    out.cycleStart = bounds.cycleStart;
    out.cycleEnd = bounds.cycleEnd;
  }

  // Default fields for THIS cadence level's periods — meaningful only below
  // the top level, which already has `spec.fields` playing this exact role;
  // storing a second, unused copy of it there would just be spec bloat.
  if (depth > 0) {
    const fields = validateOptionalFields(composed.fields, errors, "composed.fields");
    if (fields) out.fields = fields;
  }

  // THE MANAGEMENT HALF of a plan that has one. A development plan for
  // someone who leads people describes two different jobs — their own
  // practice, and what they owe the people reporting to them — and flattening
  // those into one list of periods loses which is which.
  //
  // Shape-wise it is just another composed block (its own cadence, periods,
  // detail, notes), validated at depth + 1 so it can't recurse forever and
  // can't itself carry a second management plan. Only meaningful at the top
  // level: a management plan nested inside a quarter is not a thing.
  if (depth === 0 && isObject(composed.management)) {
    const management = validateComposed(composed.management, errors, depth + 1);
    if (management) out.management = management;
  }

  // PLAN-level notes — the document's risks/mitigations table, which belongs
  // to the whole tracker rather than to any one window. Per-period notes live
  // on the period (see validatePeriod); these render once, at widget level.
  const notes = validateNotes(composed.notes);
  if (notes.length) out.notes = notes;

  if (Array.isArray(composed.periods) && composed.periods.length > 0) {
    if (!cadence) {
      errors.push(
        "composed.periods: requires composed.cadence — periods annotate cycle windows, and without a cadence there are none",
      );
    } else if (composed.periods.length > COMPOSED_MAX_PERIODS) {
      errors.push(
        `composed.periods: at most ${COMPOSED_MAX_PERIODS} periods`,
      );
    } else {
      const seen = new Set();
      const periods = [];
      composed.periods.forEach((p, i) => {
        const v = validatePeriod(p, i, errors, depth);
        if (!v) return;
        if (seen.has(v.key)) {
          errors.push(`composed.periods[${i}].key: duplicate key "${v.key}"`);
          return;
        }
        seen.add(v.key);
        periods.push(v);
      });
      if (periods.length) out.periods = periods;
    }
  }

  // A stated plan length for a flat tracker. Meaningless without a cadence
  // (no windows to count) and redundant once periods are authored (their
  // length IS the count), so it's only kept for the flat, cadenced case.
  if (cadence && !out.periods) {
    const periodCount = validatePeriodCount(composed.periodCount);
    if (periodCount) out.periodCount = periodCount;
  }

  return Object.keys(out).length ? out : null;
}

function validateManual(manual, errors) {
  if (!isObject(manual)) {
    errors.push("manual: must be an object when kind is manual/hybrid");
    return null;
  }
  if (!isNonEmptyString(manual.prompt)) {
    errors.push("manual.prompt: required string");
    return null;
  }
  const cadence = normalizeCadence(manual.cadence);
  if (!cadence) {
    errors.push(
      `manual.cadence: must be one of ${MANUAL_CADENCES.join(", ")}`,
    );
    return null;
  }
  const out = {
    prompt: manual.prompt.trim(),
    cadence,
  };
  if (isNonEmptyString(manual.unit)) out.unit = manual.unit.trim();
  if (Array.isArray(manual.items)) {
    out.items = manual.items
      .map((it) => (typeof it === "string" ? it.trim() : ""))
      .filter(Boolean);
  }
  const target = validateTarget(manual.target, "manual", errors);
  if (target) out.target = target;
  return out;
}

/**
 * Validate an incoming spec (from AI, from storage, from anywhere).
 * Normalises shapes so consumers can trust the output downstream.
 *
 * @returns {{ok: true, spec: object} | {ok: false, errors: string[]}}
 */
export function validateSpec(obj) {
  const errors = [];
  if (!isObject(obj)) {
    return { ok: false, errors: ["spec: must be an object"] };
  }

  if (!isNonEmptyString(obj.goalId)) errors.push("goalId: required string");
  if (!isNonEmptyString(obj.title)) errors.push("title: required string");
  if (!ALL_SPEC_VARIANTS.includes(obj.kind)) {
    errors.push(`kind: must be one of ${ALL_SPEC_VARIANTS.join(", ")}`);
  }
  if (!ALL_SPEC_KINDS.includes(obj.widget)) {
    errors.push(`widget: must be one of ${ALL_SPEC_KINDS.join(", ")}`);
  }

  if (errors.length > 0) return { ok: false, errors };

  // Untrackable specs short-circuit the source/manual constraint checks
  // below. The widget choice + variant are kept as the user's "what
  // I'd track once it's trackable again" hint, but they don't have to
  // line up with the validator's normal rules while the goal is
  // explicitly parked.
  const untrackable = validateUntrackable(obj.untrackable, errors);

  const widgetMeta = SPEC_KIND_META[obj.widget];

  let source = null;
  let manual = null;
  let scorecard = null;
  let fields = null;
  let composed = null;
  const meta = widgetMeta || {};
  const isScorecard = obj.widget === "SCORECARD";
  const isComposed = obj.widget === "COMPOSED";

  if (!untrackable) {
    // Soft cross-check: spec variant should align with the widget's
    // declared variant, EXCEPT for hybrid (widget renders both halves)
    // and SCORECARD where the variant depends on its components'
    // variants (see post-validate check below).
    if (
      widgetMeta &&
      obj.kind !== SPEC_VARIANTS.HYBRID &&
      widgetMeta.variant !== obj.kind &&
      !isScorecard
    ) {
      errors.push(
        `widget "${obj.widget}" is a ${widgetMeta.variant} widget but spec kind is "${obj.kind}"`,
      );
    }

    if (isComposed) {
      // COMPOSED owns its data through `fields[]`, not source/manual. Validate
      // the generated field schema + the optional cadence/prompt frame.
      fields = validateFields(obj.fields, errors);
      composed = validateComposed(obj.composed, errors);
    } else if (isScorecard) {
      // SCORECARD owns its data through components — the top-level
      // source/manual are always null on a clean spec. The component
      // validator runs the per-component source/manual checks.
      scorecard = validateScorecard(obj.scorecard, errors);
      // Variant cross-check: kind must be "auto" if every component
      // is AUTO, "hybrid" if any component is MANUAL. We can't fully
      // enforce this when validateScorecard returned null, but when
      // it produced components we check.
      if (scorecard) {
        const anyManual = scorecard.components.some(
          (c) => c.kind === SPEC_VARIANTS.MANUAL,
        );
        const expectedKind = anyManual
          ? SPEC_VARIANTS.HYBRID
          : SPEC_VARIANTS.AUTO;
        if (obj.kind !== expectedKind) {
          errors.push(
            `SCORECARD with ${anyManual ? "a MANUAL" : "only AUTO"} component requires kind "${expectedKind}", got "${obj.kind}"`,
          );
        }
      }
    } else {
      const sourceRequired =
        (obj.kind === SPEC_VARIANTS.AUTO || obj.kind === SPEC_VARIANTS.HYBRID) &&
        meta.requiresSource !== false;
      const manualRequired =
        (obj.kind === SPEC_VARIANTS.MANUAL || obj.kind === SPEC_VARIANTS.HYBRID) &&
        meta.requiresManual !== false;

      if (sourceRequired) {
        source = validateSource(obj.source, errors);
      } else if (obj.source != null) {
        // Optional pass-through: widget doesn't need it, accept silently.
        const collected = [];
        source = validateSource(obj.source, collected) || null;
      }
      if (manualRequired) {
        manual = validateManual(obj.manual, errors);
      } else if (obj.manual != null) {
        const collected = [];
        manual = validateManual(obj.manual, collected) || null;
      }
    }
  } else {
    // Even when untrackable, run source/manual through the validator
    // permissively so a future "make trackable" flip doesn't drop
    // partial work the user/AI already laid down. We never push into
    // `errors` here — bad shapes just don't survive.
    if (obj.source != null) {
      const collected = [];
      source = validateSource(obj.source, collected) || null;
    }
    if (obj.manual != null) {
      const collected = [];
      manual = validateManual(obj.manual, collected) || null;
    }
    // Same permissive pass for the scorecard block — preserves the
    // user's component edits while the goal is parked.
    if (obj.scorecard != null) {
      const collected = [];
      scorecard = validateScorecard(obj.scorecard, collected) || null;
    }
    // …and the COMPOSED field schema, so parking + un-parking keeps it.
    if (obj.fields != null) {
      const collected = [];
      fields = validateFields(obj.fields, collected) || null;
    }
    if (obj.composed != null) {
      const collected = [];
      composed = validateComposed(obj.composed, collected);
    }
  }

  const context = validateContext(obj.context, errors);
  const delegated = validateDelegated(obj.delegated, errors);
  const tiers = validateTiers(obj.tiers);
  const cadenceTiers = validateTiers(obj.cadenceTiers);
  const tierScale = validateTierScale(obj.tierScale);
  const approval = validateApproval(obj.approval);

  if (errors.length > 0) return { ok: false, errors };

  const spec = {
    schemaVersion: SPEC_SCHEMA_VERSION,
    goalId: obj.goalId.trim(),
    kind: obj.kind,
    widget: obj.widget,
    title: obj.title.trim(),
    reasoning: isNonEmptyString(obj.reasoning) ? obj.reasoning.trim() : "",
    source,
    manual,
    context,
    delegated,
    untrackable,
    scorecard,
    // Phase G: COMPOSED widgets carry their generated field schema +
    // cadence/prompt frame. Kept as undefined when absent so older specs
    // serialise byte-identically.
    ...(fields ? { fields } : {}),
    ...(composed ? { composed } : {}),
    tiers,
    // Two-ladder tiers: optional one-window ladder, omitted when absent.
    ...(cadenceTiers ? { cadenceTiers } : {}),
    // W1: optional numeric ladder for deterministic grading. Kept as
    // undefined when absent so older specs serialise byte-identically.
    ...(tierScale ? { tierScale } : {}),
    // User-locked tiers: when true, the user has edited the criteria and
    // re-analysis must not overwrite them. Stored only when true (absence
    // = unlocked), so unlocking is just dropping the flag.
    ...(obj.tiersLocked === true ? { tiersLocked: true } : {}),
    // Phase F: top-level firstReviewOnly applies to standalone
    // CODE_RUBRIC specs. Optional boolean, false-by-default — kept
    // as undefined when not set so older specs serialise identically.
    ...(obj.firstReviewOnly === true ? { firstReviewOnly: true } : {}),
    // P4: manager-approval gate for COMPOSED "Build Your Own" trackers.
    // Absent for every other spec, so they serialise byte-identically.
    ...(approval ? { approval } : {}),
    classifiedAt:
      typeof obj.classifiedAt === "number" && obj.classifiedAt > 0
        ? obj.classifiedAt
        : Date.now(),
  };

  return { ok: true, spec };
}

/** Predicate — is this value a validated spec? */
export function isSpec(value) {
  return validateSpec(value).ok;
}

/**
 * Convenience: build a minimal spec object from a classification
 * result so callers don't need to hand-assemble the nullable fields.
 */
export function buildSpec({
  goalId,
  title,
  kind,
  widget,
  reasoning = "",
  source = null,
  manual = null,
  context = null,
  delegated = null,
  untrackable = null,
  scorecard = null,
  fields = null,
  composed = null,
  tiers = null,
  cadenceTiers = null,
  tierScale = null,
  tiersLocked = false,
  classifiedAt = Date.now(),
}) {
  return validateSpec({
    schemaVersion: SPEC_SCHEMA_VERSION,
    goalId,
    title,
    kind,
    widget,
    reasoning,
    source,
    manual,
    context,
    delegated,
    untrackable,
    scorecard,
    fields,
    composed,
    tiers,
    cadenceTiers,
    tierScale,
    tiersLocked,
    classifiedAt,
  });
}
