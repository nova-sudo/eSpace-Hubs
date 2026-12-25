/**
 * Goals surfaces — public API.
 *
 *   <GoalsMapHome />        the hub home of a hub with the goals map
 *   <GoalFocusById />       a goal the agent brought onto another page
 *   <GoalPage goalId />     one goal on the whole page (/goals/<id>)
 *   <GoalsRoute />          /goals: old links, the timeline and board views
 *   <GoalsViewSwitch />     Map, Timeline, Board on a hub with the map
 *   <GoalsFlowPage />       the Goals page of hubs without the map (QA)
 */

export { GoalsMapHome } from "./goals-map-home";
export { GoalFocusById } from "./focus-card";
export { GoalPage } from "./goal-page";
export { GoalsRoute } from "./goals-route";
export { GoalsFlowPage } from "./goals-flow-page";
export { GoalsViewSwitch } from "./goals-view-switch";
export { EvidenceDrawer } from "./evidence-drawer";
export { isGoalOwed } from "./flow-row-meta";
export { goalStatusFor, GOAL_STATUS, STATUS_META } from "./goal-status";
export { goalPath } from "./use-goal-rows";
export { useGoalsView } from "./use-goals-view";
export { GOALS_VIEW_KEY, GOALS_VIEWS } from "./goals-view-store";
