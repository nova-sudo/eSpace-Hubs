/**
 * Audit action code → what happened, in plain words. The API stores dotted
 * codes ("user.totp_enrolled"); admins read the label and can still see the
 * code on the expanded row. A code missing here falls back to a readable
 * form of itself, so a new action never shows up blank.
 */
export const ACTION_LABELS = Object.freeze({
  "admin.goal_approval.decide": "Admin decided a tracker approval",
  "admin.user.reassign_reports": "Reports reassigned",
  "assigned_goal.archive": "Shared goal archived",
  "assigned_goal.create": "Shared goal created",
  "assigned_goal.update": "Shared goal updated",
  "assigned_goal.verdict.set": "Shared goal graded",
  "assigned_goals.github_request": "GitHub request for a shared goal",
  "audit.export": "Audit log exported",
  "auth.backup_code_used": "Backup code used",
  "auth.login": "Signed in",
  "auth.login_failed": "Sign-in failed",
  "auth.logout": "Signed out",
  "auth.totp_verified": "Sign-in code accepted",
  "auth.trusted_devices_forgotten": "Trusted browsers forgotten",
  "companion.device_paired": "Companion device paired",
  "companion.device_revoked": "Companion device removed",
  "evidence.patch": "Evidence edited",
  "evidence.star": "Evidence added",
  "evidence.unstar": "Evidence removed",
  "github_links.adopt": "GitHub issue linked",
  "github_links.comment.post": "GitHub comment posted",
  "github_links.publish": "Published to GitHub",
  "github_links.reading": "Reading logged from GitHub",
  "github_links.republish": "Republished to GitHub",
  "github_links.unlink": "GitHub issue unlinked",
  "completion_plan.save": "Completion plan saved",
  "goal_context.delete": "Goal answers deleted",
  "goal_context.upsert": "Goal answers saved",
  "goal_evidence.delete": "Evidence file deleted",
  "goal_evidence.upload": "Evidence file uploaded",
  "goal_inputs.append": "Goal entry logged",
  "goal_inputs.delete": "Goal entry deleted",
  "goal_locks.update": "Goal locks changed",
  "goal_spec.approval.routed_to_admins": "Approval sent to admins",
  "goal_specs.delete": "Tracker deleted",
  "goal_specs.upsert": "Tracker saved",
  "goal_verdict.acknowledge": "Grade acknowledged or disputed",
  "goals.cycle_archived": "Goal cycle archived",
  "goals.upsert": "Goals saved",
  "grading_verdicts.delete_all": "PR grades cleared",
  "grading_verdicts.prune": "Old PR grades cleared",
  "grading_verdicts.upsert": "PR graded",
  "hub_config.delete": "Hub reset to defaults",
  "hub_config.upsert": "Hub settings changed",
  "integrations.connect": "Integration connected",
  "integrations.disconnect": "Integration disconnected",
  "manager.goal_approval.decide": "Manager decided a tracker approval",
  "manager.goal_verdict.set": "Manager graded a goal",
  "manager.note.create": "Manager note added",
  "manager.note.delete": "Manager note deleted",
  "manager.note.update": "Manager note edited",
  "manager.tier_policy.delete": "Tier policy deleted",
  "manager.tier_policy.set": "Tier policy saved",
  "mcp.oauth_approve": "AI assistant connected",
  "mcp.oauth_deny": "AI assistant refused",
  "mcp.oauth_revoke": "AI assistant disconnected",
  "mcp.token_create": "AI assistant token created",
  "mcp.token_revoke": "AI assistant token revoked",
  "mcp.tool_call": "AI assistant used a tool",
  "review_packet.admin_read": "Admin opened a review packet",
  "review_packet.submit": "Review packet submitted",
  "scheduler.snapshot": "Weekly snapshot by the server",
  "signup_code.create": "Signup code created",
  "signup_code.disable": "Signup code turned off",
  "signup_code.enable": "Signup code turned on",
  "snapshots.auto_capture": "Weekly snapshot saved",
  "snapshots.delete": "Snapshot deleted",
  "snapshots.manual_capture": "Snapshot taken by hand",
  "snapshots.patch": "Snapshot note edited",
  "user.accept_invite": "Invite accepted",
  "user.backup_codes_regenerated": "New backup codes made",
  "user.bootstrap_admin": "First admin created",
  "user.companion_tunnel_cleared": "Companion disconnected",
  "user.companion_tunnel_registered": "Companion connected",
  "user.email_verified": "Email verified",
  "user.invite": "Member invited",
  "user.migrate_import": "Browser data imported",
  "user.onboarding_submit": "Onboarding finished",
  "user.password_reset": "Password reset",
  "user.password_reset_requested": "Password reset requested",
  "user.personal_data_reset_by_admin": "Personal data reset by an admin",
  "user.profile_update": "Profile updated",
  "user.signup": "Signed up",
  "user.totp_disabled": "Two-step sign-in turned off",
  "user.totp_enrol_started": "Two-step setup started",
  "user.totp_enrolled": "Two-step sign-in turned on",
  "user.totp_reenrol_started": "Two-step reset started",
  "user.totp_reenrolled": "Two-step sign-in replaced",
  "user.totp_reset_by_admin": "Two-step sign-in reset by an admin",
  "user.update": "Member updated",
  "user.verification_resent": "Verification email resent",
});

/** targetType code → noun. */
export const TARGET_LABELS = Object.freeze({
  assigned_goal: "Shared goal",
  companion_device: "Companion device",
  evidence: "Evidence",
  github_link: "GitHub link",
  goal: "Goal",
  completion_plan: "Completion plan",
  goal_context: "Goal answers",
  goal_cycle: "Goal cycle",
  goal_input: "Goal entry",
  goal_locks: "Goal locks",
  goal_spec: "Tracker",
  goals: "Goals",
  hub: "Hub",
  integration: "Integration",
  mcp_oauth_grant: "AI assistant connection",
  mcp_token: "AI assistant token",
  mcp_tool: "AI assistant tool",
  org: "Organisation",
  pr: "PR",
  review_packet: "Review packet",
  session: "Session",
  snapshot: "Snapshot",
  tier_policy: "Tier policy",
  user: "Member",
});

function humanize(code) {
  const words = String(code ?? "").replace(/[._-]+/g, " ").trim();
  return words ? words[0].toUpperCase() + words.slice(1) : "";
}

export function actionLabel(action) {
  return ACTION_LABELS[action] ?? humanize(action);
}

export function targetTypeLabel(type) {
  return TARGET_LABELS[type] ?? humanize(type);
}

/** `[{ value, label }]` sorted by label, for a filter's options. */
export function labelOptions(labels) {
  return Object.entries(labels)
    .map(([value, label]) => ({ value, label }))
    .sort((a, b) => a.label.localeCompare(b.label));
}
