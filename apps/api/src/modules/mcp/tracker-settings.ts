/**
 * Changing a tracker's settings without replacing the tracker: what the
 * website calls Edit setup. The kind of tracker, its history and its levels
 * stay; only what it reads and the number it aims for change. Pure: the tool
 * saves the result, and the confirmation shows the same before and after.
 */

import {
  environmentName, environmentNames, MAX_ENVIRONMENTS, normalizeSourceLabels, parseRunbookUrl, SPEC_KIND_META,
} from "@espace-devhub/shared/goal-specs";
import { HttpError } from "../../middleware/error-handler.js";
import { checkTrackerSpec } from "./trackers.js";

type Obj = Record<string, unknown>;
const asObj = (v: unknown): Obj | null => (v && typeof v === "object" && !Array.isArray(v) ? (v as Obj) : null);
const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);
const bad = (message: string) => new HttpError(400, "validation_error", message);

export interface Environment {
  provider: "github" | "github_actions" | "gitlab" | "jenkins";
  repo?: string;
  environment?: string;
  branch?: string;
  workflow?: string;
  job?: string;
  runbook?: string;
}

export interface SettingsChange {
  part?: string | number;
  target?: number;
  repo?: string | null;
  labels?: string[];
  count_labels_as?: "share" | "count";
  ticket_type?: string;
  job?: string;
  add_environments?: Environment[];
  remove_environments?: string[];
  runbooks?: Record<string, string | null>;
  weights?: Record<string, number>;
}

/** One thing that will be different, in words. */
export interface SettingChange {
  what: string;
  was: string;
  now: string;
}

export interface PartSettings {
  /** From 1; null when the goal isn't a scorecard. */
  part: number | null;
  label: string | null;
  weight: number | null;
  target: { op: string; value: number } | null;
  repo: string | null;
  labels: string[] | null;
  ticketType: string | null;
  job: string | null;
  environments: Array<{ name: string; runbook: string | null }> | null;
}

const LABELLED = new Set(["LABEL_SHARE", "ASSISTED_SHARE"]);
const REPO_PROVIDERS = new Set(["github", "gitlab", "combined", "github_actions"]);

/** What a tracker, or one part of a scorecard, lets you set. */
interface Holder {
  widget: string;
  source: Obj | null;
  manual: Obj | null;
}
const holderOf = (o: Obj): Holder => ({ widget: String(o.widget ?? ""), source: asObj(o.source), manual: asObj(o.manual) });
const environmentsOf = (h: Holder) => (Array.isArray(h.source?.environments) ? (h.source!.environments as Environment[]) : []);
const takesRepo = (h: Holder) => h.source !== null && h.widget !== "RESTORE_TIME" && REPO_PROVIDERS.has(String(h.source.provider));
const takesJob = (h: Holder) => h.source?.provider === "jenkins" && h.widget !== "RESTORE_TIME";

const componentsOf = (spec: Obj): Obj[] | null => {
  const list = asObj(spec.scorecard)?.components;
  return spec.widget === "SCORECARD" && Array.isArray(list) ? (list as Obj[]) : null;
};
const partName = (c: Obj, i: number) =>
  str(c.label) ?? (SPEC_KIND_META as Record<string, { label?: string }>)[String(c.widget)]?.label ?? `Part ${i + 1}`;

function settingsOfPart(o: Obj, part: number | null, label: string | null): PartSettings {
  const h = holderOf(o);
  const filter = asObj(h.source?.filter);
  const target = asObj(h.source?.target) ?? asObj(h.manual?.target);
  const envs = environmentsOf(h);
  const names = environmentNames(envs);
  return {
    part,
    label,
    weight: part !== null && typeof o.weight === "number" ? o.weight : null,
    target: target ? { op: String(target.op), value: Number(target.value) } : null,
    repo: str(filter?.repo),
    labels: LABELLED.has(h.widget) ? normalizeSourceLabels(h.source?.labels) : null,
    ticketType: h.widget === "TICKET_TYPE_SHARE" ? str(filter?.ticketType) : null,
    job: takesJob(h) ? str(filter?.job) : null,
    environments: h.widget === "RESTORE_TIME" ? envs.map((e, i) => ({ name: names[i]!, runbook: e.runbook ?? null })) : null,
  };
}

/** The settings as they are, one row per scorecard part. Null for a tracker without any (a plan is edited as a whole). */
export function settingsOf(spec: Obj | null): PartSettings[] | null {
  if (!spec || spec.widget === "COMPOSED" || spec.untrackable) return null;
  const parts = componentsOf(spec);
  return parts ? parts.map((c, i) => settingsOfPart(c, i + 1, partName(c, i))) : [settingsOfPart(spec, null, null)];
}

/** The parts a change speaks about, found by number or name. */
function partIndex(parts: Obj[], asked: string | number): number {
  const key = String(asked).trim().toLowerCase();
  const i = parts.findIndex((c, n) => String(n + 1) === key || partName(c, n).toLowerCase() === key);
  if (i < 0) throw bad(`This scorecard has no part "${asked}". Its parts are ${parts.map((c, n) => `${n + 1} (${partName(c, n)})`).join(", ")}.`);
  return i;
}

function withFilter(source: Obj, key: string, value: string | null): Obj {
  const filter = { ...asObj(source.filter) };
  if (value) filter[key] = value;
  else delete filter[key];
  return { ...source, filter: Object.keys(filter).length ? filter : null };
}

const none = (v: string | null | undefined, empty = "none") => v || empty;

/** Apply everything but the weights to one tracker or part; `say` collects what changed. */
function changeOne(o: Obj, change: SettingsChange, say: (c: SettingChange) => void): Obj {
  const h = holderOf(o);
  let source = h.source;
  let manual = h.manual;

  if (change.target !== undefined) {
    const holder = source ?? manual;
    if (!holder) throw bad("This tracker has no target to set.");
    const old = asObj(holder.target);
    // Whether more or less is better belongs to what is measured, so only the number changes.
    if (!old) throw bad("This tracker has no target yet. Set one by editing its setup on the goal's page.");
    say({ what: "Target", was: `${old.op} ${old.value}`, now: `${old.op} ${change.target}` });
    const next = { ...holder, target: { ...old, value: change.target } };
    if (source) source = next;
    else manual = next;
  }
  if (change.repo !== undefined) {
    if (!takesRepo(h)) throw bad("This tracker doesn't read one repo, so there is no repo to set.");
    const repo = change.repo?.trim().toLowerCase() || null;
    if (repo && !/^[\w.-]+(\/[\w.-]+)+$/.test(repo)) throw bad('A repo is written "owner/name".');
    say({ what: "Repo", was: none(str(asObj(source!.filter)?.repo), "all repos"), now: none(repo, "all repos") });
    source = withFilter(source!, "repo", repo);
  }
  if (change.labels !== undefined || change.count_labels_as !== undefined) {
    if (!LABELLED.has(h.widget) || !source) throw bad("This tracker doesn't count PR labels.");
    if (change.labels !== undefined) {
      const labels = normalizeSourceLabels(change.labels);
      if (labels.length === 0 && h.widget === "LABEL_SHARE") throw bad("Name at least one PR label to count.");
      say({ what: "PR labels", was: none(normalizeSourceLabels(source.labels).join(", ")), now: none(labels.join(", ")) });
      source = { ...source, labels };
    }
    if (change.count_labels_as !== undefined) {
      const words = { share: "a share of merged PRs", count: "how many PRs" };
      say({ what: "Counted as", was: source.labelMode === "count" ? words.count : words.share, now: words[change.count_labels_as] });
      source = { ...source, labelMode: change.count_labels_as };
    }
  }
  if (change.ticket_type !== undefined) {
    if (h.widget !== "TICKET_TYPE_SHARE" || !source) throw bad("This tracker doesn't count a type of ticket.");
    const type = change.ticket_type.trim();
    if (!type) throw bad("Name the Jira ticket type to count, such as Bug.");
    say({ what: "Ticket type", was: none(str(asObj(source.filter)?.ticketType), "Bug"), now: type });
    source = withFilter(source, "ticketType", type);
  }
  if (change.job !== undefined) {
    if (!takesJob(h) || !source) throw bad("This tracker doesn't read a Jenkins job.");
    if (!change.job.trim()) throw bad("Name the Jenkins job to read.");
    say({ what: "Jenkins job", was: none(str(asObj(source.filter)?.job)), now: change.job.trim() });
    source = withFilter(source, "job", change.job.trim());
  }
  if (change.add_environments || change.remove_environments || change.runbooks) {
    if (h.widget !== "RESTORE_TIME" || !source) throw bad("Only a restore time goal has dev environments.");
    source = { ...source, environments: changeEnvironments(environmentsOf(h), change, say) };
  }
  return { ...o, ...(o.source !== undefined || source ? { source } : {}), ...(o.manual !== undefined || manual ? { manual } : {}) };
}

function changeEnvironments(before: Environment[], change: SettingsChange, say: (c: SettingChange) => void): Environment[] {
  const names = environmentNames(before);
  const find = (asked: string) => {
    const i = names.findIndex((n) => n.toLowerCase() === asked.trim().toLowerCase());
    if (i < 0) throw bad(`No environment called "${asked}". ${names.length ? `They are ${names.join(", ")}.` : "None is set up yet."}`);
    return i;
  };
  const edited = before.map((e) => ({ ...e }));
  for (const [name, url] of Object.entries(change.runbooks ?? {})) {
    const i = find(name);
    if (url && !parseRunbookUrl(url)) {
      throw bad("A runbook link has to be the address of a file on GitHub or GitLab, such as https://github.com/owner/repo/blob/main/RUNBOOK.md, so the app can read how old it is.");
    }
    say({ what: `Runbook for ${names[i]}`, was: none(edited[i]!.runbook), now: none(url) });
    if (url) edited[i]!.runbook = url.trim();
    else delete edited[i]!.runbook;
  }
  const gone = new Set((change.remove_environments ?? []).map(find));
  for (const i of gone) say({ what: "Environment", was: names[i]!, now: "removed" });
  const added = change.add_environments ?? [];
  for (const e of added) say({ what: "Environment", was: "not watched", now: `${environmentName(e)}${e.runbook ? `, runbook ${e.runbook}` : ""}` });
  const next = [...edited.filter((_, i) => !gone.has(i)), ...added];
  if (next.length > MAX_ENVIRONMENTS) throw bad(`A goal watches at most ${MAX_ENVIRONMENTS} environments.`);
  return next;
}

/** The spec with `change` applied and checked, and what is different. Throws with the reason when it can't be. */
export function changeSettings(goalId: string, spec: Obj | null, change: SettingsChange): { spec: Obj; changed: SettingChange[] } {
  if (!spec) throw new HttpError(400, "no_tracker", "This goal has no tracker yet. Set one up with preview_tracker and save_tracker.");
  if (spec.widget === "COMPOSED") {
    throw bad("A build-your-own tracker is changed as a whole, because the manager approves it: use preview_tracker, then save_tracker.");
  }
  const { part, weights, ...one } = change;
  const changed: SettingChange[] = [];
  const hasOne = Object.values(one).some((v) => v !== undefined);
  const parts = componentsOf(spec);
  let next: Obj;
  if (parts) {
    const list = [...parts];
    if (hasOne) {
      if (part === undefined) throw bad(`Say which part to change: ${parts.map((c, i) => `${i + 1} (${partName(c, i)})`).join(", ")}.`);
      const i = partIndex(parts, part);
      list[i] = changeOne(list[i]!, one, (c) => changed.push({ ...c, what: `${partName(parts[i]!, i)}: ${c.what}` }));
    }
    for (const [asked, weight] of Object.entries(weights ?? {})) {
      const i = partIndex(parts, asked);
      if (!Number.isFinite(weight) || weight < 0 || weight > 100) throw bad("A weight is a number from 0 to 100.");
      changed.push({ what: `${partName(parts[i]!, i)}: Weight`, was: `${Math.round(Number(parts[i]!.weight) * 10) / 10}%`, now: `${weight}%` });
      list[i] = { ...list[i]!, weight };
    }
    if (weights && Math.abs(list.reduce((n, c) => n + Number(c.weight), 0) - 100) > 0.5) {
      throw bad(`The parts' weights have to add up to 100. With this change they add up to ${Math.round(list.reduce((n, c) => n + Number(c.weight), 0) * 10) / 10}.`);
    }
    next = { ...spec, scorecard: { ...asObj(spec.scorecard), components: list } };
  } else {
    if (weights) throw bad("Only a scorecard has parts with weights.");
    next = changeOne(spec, one, (c) => changed.push(c));
  }
  const real = changed.filter((c) => c.was !== c.now);
  if (real.length === 0) throw bad(changed.length ? "It is set to that already." : "Say what to change.");
  const checked = checkTrackerSpec(goalId, next);
  if (!checked.ok) throw bad(checked.errors.join(" "));
  // Server-owned fields travel as stored: the save path keeps the approval and locked levels.
  const { approval, tiersLocked } = spec;
  return {
    spec: { ...checked.spec, ...(approval !== undefined ? { approval } : {}), ...(tiersLocked !== undefined ? { tiersLocked } : {}) },
    changed: real,
  };
}
