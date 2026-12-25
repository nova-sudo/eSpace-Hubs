export { validateInput } from "./schema";
export {
  appendEntry,
  clearGoalEntries,
  fetchInputs,
  getInputsState,
  INPUTS_CHANGE_EVENT,
  INPUTS_STORAGE_KEY,
  readGoalEntries,
  readInputs,
  readInputsTruncated,
  removeEntry,
  replaceGoalEntries,
} from "./inputs-store";
export { useGoalInputs, useAllGoalInputs } from "./use-goal-inputs";
export { computeCompliance, cadenceWindowLabel } from "./compliance";
export {
  BEFORE_TRACKER_HINT,
  WINDOW_STATE_LABEL,
  cadencePeriodWord,
  thisPeriod,
  windowCellTitle,
} from "./window-vocab";
export {
  buildCycleWindows,
  currentPeriodKey,
  cadenceConsistency,
  composedCycleBounds,
  deriveCycleEndIso,
  toIsoDay,
} from "./cadence-windows";
export {
  EVIDENCE_STATE,
  EVIDENCE_META,
  EVIDENCE_SEVERITY,
  isActionable as isEvidenceActionable,
  requiresEvidence,
  windowEvidenceState,
  cycleEvidence,
  cycleEvidenceToText,
} from "./evidence-freshness";
export {
  GOAL_STATUS,
  STATUS_META,
  SEVERITY,
  isMeasurable,
  goalProgress,
  goalExpected,
  objectiveProgress,
  weightedProgress,
  worstStatus,
  countStatuses,
  goalStatus,
  loggedSoFar,
  objectiveStatus,
  periodWords,
  quietWindows,
  statusMeta,
  loggedPercent,
  withLogged,
  loggedLine,
  loggedTotals,
  unmeasuredLine,
} from "./goal-progress";
export {
  CONNECT_PATH,
  isNotConnected,
  missingConnection,
  objectiveBadge,
  splitNotConnected,
  withConnection,
} from "./connection";
export { useConnectedProviders } from "./use-connected-providers";
export { partlyFilled, partlyFilledWindows, partlyWords } from "./partly-filled";
// One copy, shared with the API (the manager board and the assistant).
export { isScorecard, scorecardMeasured, scorecardParts, scorecardStatus } from "@espace-devhub/shared/goal-specs";
export { goalPath } from "./goal-path";
export { hasOwnNumber, numericTarget, unitOf } from "./goal-number";
