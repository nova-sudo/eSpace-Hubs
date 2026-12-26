/**
 * goal-claims: a shared domain. What a person says about a goal the app
 * measures by itself (a part no tool shows, why a number is what it is, a
 * defect that wasn't theirs), for their manager to confirm.
 */

export { addClaim, useGoalClaims, useClearedDefects, withdrawClaim } from "./use-goal-claims";
export { ClaimDialog } from "./claim-dialog";
export { claimState, claimWords, currentClaims, explanationWords, partWords } from "./claim-model";
export { canDisputeDefects, canExplain, claimParts, defectKey, goalNeeds } from "@espace-devhub/shared/goal-specs";
