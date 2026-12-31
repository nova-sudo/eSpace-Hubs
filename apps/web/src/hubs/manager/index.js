/**
 * Manager Hub public surface. Components mounted by the
 * dashboard-registry + the manager slot route files.
 */

export { ManagerDashboard } from "./manager-dashboard.jsx";
export { ManagerEmployees } from "./manager-employees.jsx";
export { ManagerEmployeeBoard } from "./manager-employee-board.jsx";
export { ManagerDeliverables } from "./deliverables/deliverables-page.jsx";
export { ManagerDelegated } from "./manager-delegated.jsx";
export { ManagerApprovals } from "./manager-approvals.jsx";
export { ManagerTierPolicies } from "./manager-tier-policies.jsx";
export { ManagerGoalsPolicies } from "./manager-goals-policies.jsx";
export { ApprovalLaddersEditor } from "./approval-ladders-editor.jsx";
export { LADDERS, cadenceNoun, initLadders, isBlankLadder, ladderPayload } from "./approval-ladders.js";
