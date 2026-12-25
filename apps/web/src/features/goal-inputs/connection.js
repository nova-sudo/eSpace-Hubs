/**
 * Which connection a goal's number is waiting for. Pure.
 *
 * An automatic goal with no provider connected isn't "auto-tracked": nothing
 * is reading it, and nothing will until its owner connects the tool.
 */

import { GOAL_STATUS, objectiveStatus, SPEC_KINDS, SPEC_KIND_META, SPEC_VARIANTS, STATUS_META } from "@espace-devhub/shared/goal-specs";

/** Where a tool is connected, without the hub prefix. */
export const CONNECT_PATH = "/settings?tab=integrations";

const NAMES = { github: "GitHub", gitlab: "GitLab", jira: "Jira", jenkins: "Jenkins" };
const idOf = (p) => (p === "github_actions" || p === "gh_actions" ? "github" : p);
const HOSTS = ["github", "gitlab"];

/** What one source needs: every group, and any one tool of a group will do. */
function sourceNeeds(widget, source) {
  if (widget === SPEC_KINDS.CODE_RUBRIC) return [["github"]];
  if (!source) return [];
  if (widget === SPEC_KINDS.RESTORE_TIME) return (source.environments || []).map((e) => [idOf(e.provider)]);
  const provider = idOf(source.provider);
  const hosts = provider === "combined" || !provider ? HOSTS : [provider];
  if (widget === SPEC_KINDS.TICKET_TYPE_SHARE) return [provider === "jira" ? HOSTS : hosts, ["jira"]];
  return [hosts];
}

const isAutoKind = (x) => SPEC_KIND_META[x?.widget]?.variant === SPEC_VARIANTS.AUTO;

function missingFrom(needs, connected) {
  const missing = needs.filter((group) => !group.some((id) => connected.has(id)));
  return [...new Set(missing.flat())];
}

const listed = (ids, word) => {
  const names = ids.map((id) => NAMES[id] || id);
  return names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} ${word} ${names[names.length - 1]}`;
};

/**
 * The tools a goal still needs, or null when it has them (or `connected` isn't
 * known yet, so nothing is claimed).
 *
 * @param {object} spec
 * @param {Set<string>|null} connected provider ids with a token on file
 * @returns {{ providers:string[], label:string, partial:boolean, part:string|null }|null}
 *          `partial`: a scorecard that still has parts which can be read or logged
 */
export function missingConnection(spec, connected) {
  if (!spec || !connected) return null;
  if (spec.widget === SPEC_KINDS.SCORECARD) {
    const comps = spec.scorecard?.components || [];
    const lost = comps
      .filter(isAutoKind)
      .map((c) => ({ c, providers: missingFrom(sourceNeeds(c.widget, c.source), connected) }))
      .filter((x) => x.providers.length > 0);
    if (lost.length === 0) return null;
    const providers = [...new Set(lost.flatMap((x) => x.providers))];
    return {
      providers,
      label: listed(providers, "or"),
      partial: lost.length < comps.length,
      part: lost.length === 1 ? lost[0].c.label?.trim() || null : null,
    };
  }
  if (!isAutoKind(spec) || spec.kind === SPEC_VARIANTS.HYBRID) return null;
  const needs = sourceNeeds(spec.widget, spec.source);
  const providers = missingFrom(needs, connected);
  if (providers.length === 0) return null;
  const both = needs.filter((g) => !g.some((id) => connected.has(id))).length > 1;
  return { providers, label: both ? listed(providers, "and") : listed(providers, "or"), partial: false, part: null };
}

/**
 * A goal's status with its missing connection on it. A goal nobody reads says
 * "Not connected" instead of "Auto-tracked"; the stored key stays `auto`.
 */
export function withConnection(status, missing) {
  if (!missing) return status;
  if (missing.partial || status.status !== GOAL_STATUS.AUTO) return { ...status, missing };
  return {
    ...status,
    missing,
    label: "Not connected",
    tone: "neutral",
    description: `Nothing is being read. Connect ${missing.label} in Settings to measure this goal.`,
  };
}

/** Is nothing reading this goal at all? (A scorecard with one lost part isn't.) */
export const isNotConnected = (status) =>
  Boolean(status?.missing && !status.missing.partial && status.status === GOAL_STATUS.AUTO);

/**
 * An objective's badge from its goals' statuses: the shared `objectiveStatus`
 * rule, reading "Not connected" when that is all its automatic goals are.
 * `offTarget` counts the goals whose number misses its target, so an "Up to
 * date" objective can't hide one.
 */
export function objectiveBadge(statuses) {
  const list = statuses || [];
  const status = objectiveStatus(list.map((s) => s.status));
  if (!status) return null;
  const auto = list.filter((s) => s.status === GOAL_STATUS.AUTO);
  const off = status === GOAL_STATUS.AUTO && auto.every(isNotConnected) ? auto[0] : null;
  const { label, tone, description } = off || STATUS_META[status];
  const offTarget = list.filter((s) => s.target && ["peach", "lemon"].includes(s.target.tone)).length;
  return { status, label, tone, description, offTarget };
}

/**
 * Status-count badges with the not-connected goals taken out of
 * "auto-tracked", so the header and the goals under it say the same.
 */
export function splitNotConnected(counts, statuses) {
  const n = (statuses || []).filter(isNotConnected).length;
  if (n === 0) return counts;
  return (counts || []).flatMap((c) => {
    if (c.status !== GOAL_STATUS.AUTO) return [c];
    const off = { ...c, status: "not-connected", label: "Not connected", tone: "neutral", count: n, description: "Nothing is being read. Connect the tool in Settings to measure these goals." };
    return c.count > n ? [{ ...c, count: c.count - n }, off] : [off];
  });
}
