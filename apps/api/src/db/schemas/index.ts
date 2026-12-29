/**
 * Re-export every collection's validator so the bootstrap pipeline
 * (`applyValidators()` in collections.ts) can iterate over a single
 * registry instead of importing each schema individually.
 */

import { orgsValidator } from "./orgs.schema.js";
import { usersValidator } from "./users.schema.js";
import { sessionsValidator } from "./sessions.schema.js";
import { auditLogValidator } from "./audit-log.schema.js";
import { authTokensValidator } from "./auth-tokens.schema.js";
import { goalsValidator } from "./goals.schema.js";
import { goalSpecsValidator } from "./goal-specs.schema.js";
import { goalContextValidator } from "./goal-context.schema.js";
import { goalLocksValidator } from "./goal-locks.schema.js";
import { reviewPacketsValidator } from "./review-packets.schema.js";
import { goalCyclesValidator } from "./goal-cycles.schema.js";
import { goalInputsValidator } from "./goal-inputs.schema.js";
import { snapshotsValidator } from "./snapshots.schema.js";
import { gradingVerdictsValidator } from "./grading-verdicts.schema.js";
import { goalTierVerdictsValidator } from "./goal-tier-verdicts.schema.js";
import { evidenceValidator } from "./evidence.schema.js";
import { integrationsValidator } from "./integrations.schema.js";
import { hubConfigsValidator } from "./hub-configs.schema.js";
import { companionDevicesValidator } from "./companion-devices.schema.js";
import { companionPairingsValidator } from "./companion-pairings.schema.js";
import { mcpTokensValidator } from "./mcp-tokens.schema.js";
import { mcpOAuthClientsValidator, mcpOAuthGrantsValidator } from "./mcp-oauth.schema.js";
import { notificationsValidator } from "./notifications.schema.js";
import {
  managerGoalVerdictEventsValidator,
  managerGoalVerdictsValidator,
} from "./manager-goal-verdicts.schema.js";
import { goalTierPoliciesValidator } from "./goal-tier-policies.schema.js";
import { schedulerStampsValidator } from "./scheduler-stamps.schema.js";
import { trustedDevicesValidator } from "./trusted-devices.schema.js";
import { assignedGoalsValidator } from "./assigned-goals.schema.js";
import { notificationPrefsValidator } from "./notification-prefs.schema.js";
import { managerReportNotesValidator } from "./manager-report-notes.schema.js";
import { goalClaimsValidator } from "./goal-claims.schema.js";
import { githubLinksValidator } from "./github-links.schema.js";
import { guidedProgressValidator } from "./guided-progress.schema.js";
import { agentProfilesValidator } from "./agent-profiles.schema.js";
import type { Document } from "mongodb";

export interface CollectionDef {
  name: string;
  validator: Document;
}

export const COLLECTION_DEFS: readonly CollectionDef[] = [
  { name: "orgs", validator: orgsValidator },
  { name: "users", validator: usersValidator },
  { name: "sessions", validator: sessionsValidator },
  { name: "audit_log", validator: auditLogValidator },
  { name: "auth_tokens", validator: authTokensValidator },
  { name: "goals", validator: goalsValidator },
  { name: "goal_specs", validator: goalSpecsValidator },
  { name: "goal_context", validator: goalContextValidator },
  { name: "goal_locks", validator: goalLocksValidator },
  { name: "review_packets", validator: reviewPacketsValidator },
  { name: "goal_cycles", validator: goalCyclesValidator },
  { name: "goal_inputs", validator: goalInputsValidator },
  { name: "snapshots", validator: snapshotsValidator },
  { name: "grading_verdicts", validator: gradingVerdictsValidator },
  { name: "goal_tier_verdicts", validator: goalTierVerdictsValidator },
  { name: "evidence", validator: evidenceValidator },
  { name: "integrations", validator: integrationsValidator },
  { name: "hub_configs", validator: hubConfigsValidator },
  { name: "companion_devices", validator: companionDevicesValidator },
  { name: "companion_pairings", validator: companionPairingsValidator },
  { name: "mcp_tokens", validator: mcpTokensValidator },
  { name: "mcp_oauth_clients", validator: mcpOAuthClientsValidator },
  { name: "mcp_oauth_grants", validator: mcpOAuthGrantsValidator },
  { name: "notifications", validator: notificationsValidator },
  { name: "manager_goal_verdicts", validator: managerGoalVerdictsValidator },
  {
    name: "manager_goal_verdict_events",
    validator: managerGoalVerdictEventsValidator,
  },
  { name: "goal_tier_policies", validator: goalTierPoliciesValidator },
  { name: "scheduler_stamps", validator: schedulerStampsValidator },
  { name: "assigned_goals", validator: assignedGoalsValidator },
  { name: "notification_prefs", validator: notificationPrefsValidator },
  { name: "manager_report_notes", validator: managerReportNotesValidator },
  { name: "goal_claims", validator: goalClaimsValidator },
  { name: "github_links", validator: githubLinksValidator },
  { name: "trusted_devices", validator: trustedDevicesValidator },
  { name: "guided_progress", validator: guidedProgressValidator },
  { name: "agent_profiles", validator: agentProfilesValidator },
] as const;
