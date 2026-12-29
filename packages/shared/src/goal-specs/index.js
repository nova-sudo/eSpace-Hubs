/**
 * Public API for the shared goal-specs domain â constants, normaliser,
 * validator. Consumed by both apps/web and apps/api.
 *
 * Subpath import:
 *   import { SPEC_KINDS, validateSpec } from "@espace-devhub/shared/goal-specs";
 */

export {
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
  SOURCE_METRICS,
  SOURCE_PROVIDERS,
  SOURCE_WINDOWS,
  LABEL_MODES,
  MAX_SOURCE_LABELS,
  isSingleRecordWidget,
  SINGLE_RECORD_WIDGET_KINDS,
  NOTES_MAX,
  SPEC_KINDS,
  SPEC_KIND_META,
  SPEC_NOTE_KINDS,
  SPEC_NOTE_LEVELS,
  SPEC_SCHEMA_VERSION,
  SPEC_VARIANTS,
  specCadence,
  resolvePeriodContent,
  resolveNestedPeriodContent,
  resolveContentAtPath,
  MANAGEMENT_PATH_SEGMENT,
  TARGET_OPS,
} from "./types.js";

export {
  buildSpec,
  COMPOSED_MAX_PERIODS,
  isSpec,
  normalizeSourceLabels,
  validateSpec,
} from "./validator.js";

export {
  ENVIRONMENT_PROVIDERS,
  environmentGap,
  mixesBranches,
  environmentName,
  environmentNames,
  MAX_ENVIRONMENTS,
  parseRunbookUrl,
} from "./environments.js";

// Cycle-length arithmetic (plan length ↔ inclusive end day). Shared so the
// composer stamps `composed.cycleEnd` server-side with the same math the web
// plan editor uses — one definition of "13 weeks from 1 Sep".
export {
  CYCLE_MAX_WINDOWS,
  cycleEndForCount,
  snapCycleStart,
  windowCountForCycle,
} from "./cycle.js";

// Source-backed COMPOSED fields: the allowlisted query registry. Exported from
// the barrel because the composer prompt, the approval UI and the API executor
// all need the SAME list â a second copy of "which queries are allowed" is a
// second thing to forget to tighten.
export {
  buildProviderRequest,
  contextAnswerKinds,
  contextPlaceholderId,
  describeQuerySource,
  extractQueryValue,
  getQueryTemplate,
  isContextPlaceholder,
  isValidQueryParam,
  listQueryTemplates,
  normalizeQueryParamInput,
  QUERY_EXTRACTS,
  QUERY_PARAM_KINDS,
  QUERY_SOURCE_PROVIDERS,
  QUERY_TEMPLATES,
  QueryTemplateError,
  queryParamExample,
  queryParamHint,
  queryWebLink,
  validateQuerySource,
} from "./query-templates.js";

// Cycle-anchored cadence windows — moved from the web app so the API can
// compute the same period grid for shared-goal analytics.
export {
  buildCycleWindows,
  cadenceConsistency,
  composedCycleBounds,
  currentPeriodKey,
  deriveCycleEndIso,
  enumerateWindows,
  isReplacedPlanEntry,
  specTrackingStart,
  toIsoDay,
  windowKeyAliases,
} from "./windows.js";

// What a COMPOSED plan's entries say, for the tier graders (web and MCP).
export { fieldsForPeriodKey } from "./field-resolution.js";
export { planGradingText } from "./plan-progress.js";

// The Sunday-anchored work week (UTC) — the one week model shared by cadence
// windows, snapshots and the API scheduler.
export {
  sundayOnOrBeforeUtc,
  sunWeekNumberUtc,
  weekKeyUtc,
  weekLabelUtc,
} from "./weeks.js";

// RECURRING_MILESTONE checklist period keys — one rule for the Goals-page
// widget and the check-in editor.
export {
  recurringPeriodKey,
  previousRecurringPeriodKey,
} from "./recurring-period.js";

// Assigned ("shared") goals: the synthetic id scheme + per-period status.
export {
  ASSIGNED_GOAL_PREFIX,
  ASSIGNED_ROOT_ID,
  assignedGoalId,
  isAssignedGoalId,
  parseAssignedGoalId,
} from "./assigned.js";
export {
  assignedWindows,
  entryInWindow,
  localMidnight,
  periodStatuses,
  summarizeStatuses,
} from "./assigned-status.js";

// The ONE goal status model — every surface (Home, Goals, Evidence, the
// review packet, the manager board) maps its goals through this.
export {
  GOAL_STATUS,
  STATUS_META,
  SEVERITY,
  countStatuses,
  goalStatus,
  isMeasurable,
  loggedSoFar,
  objectiveStatus,
  periodWords,
  quietWindows,
  statusMeta,
  worstStatus,
} from "./goal-status.js";

// Where a number stands against its target: the second fact beside the status.
export { goalPace, paceMeta } from "./goal-pace.js";

// A scorecard's status comes from its parts, never its own (empty) entries.
export { isScorecard, scorecardMeasured, scorecardPartId, scorecardParts, scorecardStatus } from "./scorecard-status.js";

export { resolveLadders } from "./ladders.js";

// Goal ids are unique per tree — the API repairs duplicates on read and
// write so an import can't collapse objectives on the Goals page.
export { uniqueGoalIds } from "./unique-ids.js";

// Goal weights: per objective or across the whole plan, both are right.
export { goalWeightsOff, sumWeights, weighsWholePlan } from "./weights.js";

// What a goal still needs from its person, and what they may claim about it.
export {
  CLAIM_KINDS,
  CLAIM_STATUSES,
  CLAIM_TEXT_MAX,
  canDisputeDefects,
  canExplain,
  claimInWords,
  claimParts,
  claimPeriod,
  clearedDefects,
  goalNeeds,
  handLoggedParts,
  isCurrentClaim,
  defectKey,
} from "./needs.js";

export { PACE_DAYS, landsAt, levelReached, paceNeeded, paceSoFar, pacesLeft } from "./what-if.js";
