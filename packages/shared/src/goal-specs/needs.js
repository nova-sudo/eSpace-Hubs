/**
 * What a goal still needs from its person, and what they may claim about a
 * number the app reads by itself. Pure: the one copy, read by the goal's page
 * and by the assistant, so neither says "nothing to do" while a runbook link
 * or a repo is missing.
 */

import { environmentGap, environmentNames } from "./environments.js";
import { scorecardPartId } from "./scorecard-status.js";
import { SOURCE_METRICS, SPEC_KINDS, SPEC_KIND_META, SPEC_VARIANTS } from "./types.js";
import { normalizeSourceLabels } from "./validator.js";

const BUILD_METRICS = new Set([SOURCE_METRICS.DEPLOY_FREQUENCY, SOURCE_METRICS.LEAD_TIME, SOURCE_METRICS.BUILD_PASS_RATE]);

const isAnswered = (v) =>
  Array.isArray(v) ? v.length > 0 : typeof v === "string" ? v.trim() !== "" : v !== undefined && v !== null;

const questionsOf = (spec) => (Array.isArray(spec?.context?.questions) ? spec.context.questions : []);

const isAuto = (widget) => widget !== SPEC_KINDS.SCORECARD && SPEC_KIND_META[widget]?.variant === SPEC_VARIANTS.AUTO;

const componentsOf = (spec) =>
  spec?.widget === SPEC_KINDS.SCORECARD && Array.isArray(spec.scorecard?.components) ? spec.scorecard.components : [];

const partLabel = (c, i) => c?.label?.trim() || SPEC_KIND_META[c?.widget]?.label || `Part ${i + 1}`;

/** What one source is missing. `blocking` = there is no number at all without it. */
function sourceNeeds(widget, source, labelsAnswered) {
  const metric = source?.metric;
  if (widget === SPEC_KINDS.RESTORE_TIME) {
    const envs = Array.isArray(source?.environments) ? source.environments : [];
    if (envs.length === 0) return [{ kind: "environments", text: "Pick the environments you keep running", blocking: true }];
    const names = environmentNames(envs);
    return envs.flatMap((env, i) => {
      const gap = environmentGap(env);
      if (gap) return [{ kind: "environments", text: `${names[i]}: ${gap}`, blocking: true, environment: names[i] }];
      return env.runbook ? [] : [{ kind: "runbook", text: `Add the runbook link for ${names[i]}`, blocking: false, environment: names[i] }];
    });
  }
  if (widget === SPEC_KINDS.LABEL_SHARE && !labelsAnswered && normalizeSourceLabels(source?.labels).length === 0) {
    return [{ kind: "labels", text: "Pick which PR labels count", blocking: true }];
  }
  if (BUILD_METRICS.has(metric)) {
    if (source.provider === "jenkins" && !source.filter?.job) return [{ kind: "job", text: "Pick the Jenkins job to read", blocking: true }];
    if (source.provider === "github_actions" && !source.filter?.repo) return [{ kind: "repo", text: "Pick the repo whose builds count", blocking: true }];
  }
  return [];
}

/**
 * Everything missing from a goal's setup, most important first.
 *
 * @param answers the saved answers to the tracker's setup questions; leave it
 *                out when they aren't loaded, and unanswered ones are not named
 * @returns {Array<{ kind, text, blocking, fix: "settings"|"answers", part?, environment?, questionId? }>}
 */
export function goalNeeds(spec, { answers } = {}) {
  if (!spec?.widget || spec.untrackable || spec.delegated?.delegated) return [];
  if (spec.approval?.status === "pending" || spec.approval?.status === "rejected") return [];
  const questions = questionsOf(spec);
  const labelsAnswered = questions.some((q) => q.kind === "label_select" && (answers === undefined || isAnswered(answers?.[q.id])));

  const settings = (widget, source) => sourceNeeds(widget, source, labelsAnswered).map((n) => ({ ...n, fix: "settings" }));
  const found = componentsOf(spec).length
    ? componentsOf(spec).flatMap((c, i) => settings(c.widget, c.source).map((n) => ({ ...n, text: `${partLabel(c, i)}: ${n.text}`, part: i })))
    : settings(spec.widget, spec.source);
  const open =
    answers === undefined || spec.context?.required !== true
      ? []
      : questions
          .filter((q) => !isAnswered(answers?.[q.id]))
          .map((q) => ({ kind: "answer", text: q.prompt || "Answer the setup question", blocking: true, fix: "answers", questionId: q.id }));
  return [...open, ...found].sort((a, b) => Number(b.blocking) - Number(a.blocking));
}

/** A scorecard's parts that are logged by hand, with the id their entries are kept under. */
export function handLoggedParts(spec, goalId) {
  return componentsOf(spec).flatMap((c, i) =>
    isAuto(c.widget) ? [] : [{ index: i, id: scorecardPartId(goalId, i), label: partLabel(c, i), component: c }],
  );
}

// ─── claims ──────────────────────────────────────────────────────────

/** What a goal asks for that no connected tool can show. A person says it, their manager confirms it. */
const CLAIM_PARTS = Object.freeze({
  [SPEC_KINDS.RESTORE_TIME]: { id: "on_call_cover", label: "On-call cover", ask: "Who was on call and when? Link the rota if there is one." },
  [SPEC_KINDS.ASSISTED_SHARE]: { id: "hours_saved", label: "Hours saved", ask: "How many hours did assistants save this quarter, and how do you know?" },
  [SPEC_KINDS.DEFECT_RATE]: { id: "preventive_actions", label: "Preventive actions", ask: "What did you change so these defects don't come back?" },
});

export const CLAIM_KINDS = Object.freeze(["part", "explanation", "defect"]);
export const CLAIM_STATUSES = Object.freeze(["pending", "confirmed", "declined"]);
export const CLAIM_TEXT_MAX = 2_000;

const widgetsOf = (spec) => (componentsOf(spec).length ? componentsOf(spec).map((c) => c.widget) : [spec?.widget]);

/** The parts of a goal its person can claim: `{ id, label, ask }`. */
export function claimParts(spec) {
  return [...new Set(widgetsOf(spec))].flatMap((w) => (CLAIM_PARTS[w] ? [CLAIM_PARTS[w]] : []));
}

/** Does the app read a number for this goal that a person may want to explain? */
export const canExplain = (spec) => !spec?.untrackable && !spec?.delegated?.delegated && widgetsOf(spec).some(isAuto);

export const canDisputeDefects = (spec) => widgetsOf(spec).includes(SPEC_KINDS.DEFECT_RATE);

/** The quarter a claim is about, "2026-Q4" (UTC). */
export function claimPeriod(ts) {
  const d = new Date(ts);
  return `${d.getUTCFullYear()}-Q${Math.floor(d.getUTCMonth() / 3) + 1}`;
}

/**
 * Does a claim still speak for the number on screen? A part is read per
 * quarter, an explanation stands for its year, and whose bug a fix repaired
 * never changes.
 */
export function isCurrentClaim(claim, now = Date.now()) {
  if (claim?.kind === "defect") return true;
  const at = claimPeriod(now);
  return claim?.kind === "part" ? claim.period === at : String(claim?.period).slice(0, 4) === at.slice(0, 4);
}

/**
 * What a disputed defect is known by: the address of the pull request that
 * fixed it, without tabs, queries or capitals, so the same fix named on the
 * website and pasted in chat is one dispute. Anything else stays as it is.
 */
export function defectKey(raw) {
  const text = String(raw ?? "").trim();
  const m = /^https?:\/\/([^/?#]+)\/([^?#]+?)\/(pull|-\/merge_requests|merge_requests)\/(\d+)(?:[/?#].*)?$/i.exec(text);
  return m ? `https://${m[1]}/${m[2]}/${m[3]}/${m[4]}`.toLowerCase() : text;
}

/** Keys (defectKey) of the fixes whose dispute a manager confirmed: they no longer count as this person's defects. */
export const clearedDefects = (claims) =>
  new Set((claims || []).filter((c) => c.kind === "defect" && c.status === "confirmed").map((c) => c.subject));

/** One claim in words, for a reading and the grader: never lets an unconfirmed claim pass as a fact. */
export function claimInWords(claim) {
  const about = claim.kind === "explanation" ? "explanation" : claim.subjectLabel.toLowerCase();
  const text = claim.text.replace(/\s+/g, " ").trim();
  if (claim.status === "confirmed") return `${about}, confirmed by ${claim.decision?.byName || "the manager"}: ${text}`;
  if (claim.status === "declined") return `${about}: claimed, not confirmed by ${claim.decision?.byName || "the manager"}`;
  return `${about}, claimed and not confirmed yet: ${text}`;
}
