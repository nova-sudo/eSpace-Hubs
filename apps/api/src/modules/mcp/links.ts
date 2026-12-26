/**
 * Where a link the user pasted can go: a runbook, a starred pull request, a
 * repo to watch, or the evidence behind something they say or fill in. Reads
 * the address only, never the page. Pure.
 */

import { environmentNames, goalNeeds, parseRunbookUrl } from "@espace-devhub/shared/goal-specs";
import { HttpError } from "../../middleware/error-handler.js";
import { loggingGuide } from "./logging.js";
import { settingsOf, type Environment } from "./tracker-settings.js";

type Obj = Record<string, unknown>;

export type LinkKind = "file" | "pull_request" | "ticket" | "repo" | "workflow" | "jenkins_job" | "page";

export interface LinkGoal {
  id: string;
  title: string;
  spec: Obj | null;
}

export interface LinkPlace {
  /** What it would do, in the user's words. */
  what: string;
  goalId: string | null;
  goal: string | null;
  tool: string;
  /** Arguments that are already known. What the user still has to say is named in `ask`. */
  args: Obj;
  ask?: string;
  /** Something is missing there today, so this is the likely place. */
  missing: boolean;
}

export interface LinkRead {
  kind: LinkKind;
  url: string;
  repo?: string;
  ref?: string;
}

export function readLink(raw: string): LinkRead {
  let u: URL;
  try {
    u = new URL(raw.trim());
  } catch {
    throw new HttpError(400, "validation_error", "That isn't a full web address. It starts with https://.");
  }
  if (!/^https?:$/.test(u.protocol)) throw new HttpError(400, "validation_error", "The link has to start with https://.");
  const url = u.href;
  const path = u.pathname.replace(/\/+$/, "");
  const github = /^(?:www\.)?github\.com$/i.test(u.hostname);
  const file = parseRunbookUrl(url);
  if (file) return { kind: "file", url, repo: file.repo };
  const pr = /^\/(.+?)\/(?:pull|(?:-\/)?merge_requests)\/(\d+)(?:\/|$)/.exec(path);
  if (pr) return { kind: "pull_request", url, repo: pr[1]!.toLowerCase(), ref: `!${pr[2]}` };
  const ticket = /\/browse\/([A-Z][A-Z0-9_]+-\d+)$/i.exec(path);
  if (ticket) return { kind: "ticket", url, ref: ticket[1]!.toUpperCase() };
  const workflow = /^\/([^/]+\/[^/]+)\/actions\/workflows\/([^/]+\.ya?ml)$/i.exec(path);
  if (github && workflow) return { kind: "workflow", url, repo: workflow[1]!.toLowerCase(), ref: workflow[2]! };
  const job = [...path.matchAll(/\/job\/([^/]+)/g)].map((m) => decodeURIComponent(m[1]!));
  if (job.length) return { kind: "jenkins_job", url, ref: job.join("/") };
  if (github && /^\/[^/]+\/[^/]+$/.test(path)) return { kind: "repo", url, repo: path.slice(1).toLowerCase() };
  return { kind: "page", url };
}

const SETTINGS = "update_tracker_settings";

/** Every place the link fits, the ones that are missing something first. */
export function placesFor(link: LinkRead, goals: readonly LinkGoal[]): LinkPlace[] {
  const places: LinkPlace[] = [];
  const add = (g: LinkGoal | null, p: Omit<LinkPlace, "goalId" | "goal">) => places.push({ ...p, goalId: g?.id ?? null, goal: g?.title ?? null });

  if (link.kind === "pull_request" || link.kind === "ticket") {
    add(null, {
      what: `Star ${link.ref} as evidence`, tool: "log_evidence", missing: false,
      args: { kind: link.kind === "ticket" ? "ticket" : "merged-pr", ref: link.ref },
      ask: "its title, and what it achieved if they want to say",
    });
  }
  for (const g of goals) {
    if (!g.spec) continue;
    const guide = loggingGuide(g.spec);
    const shared = g.id.startsWith("asg_");
    const parts = Array.isArray((g.spec.scorecard as Obj | null)?.components) ? ((g.spec.scorecard as Obj).components as Obj[]) : null;
    const needs = goalNeeds(g.spec);
    if (!shared) {
      for (const s of settingsOf(g.spec) ?? []) {
        const at = s.part === null ? {} : { part: s.part };
        const source = (parts ? parts[(s.part ?? 1) - 1]?.source : g.spec.source) as Obj | null | undefined;
        const lacks = (kind: string) => needs.some((n) => n.kind === kind && (n.part === undefined || n.part + 1 === s.part));
        if (s.environments && link.kind === "file") {
          const names = environmentNames((source?.environments ?? []) as Environment[]);
          s.environments.forEach((e, i) =>
            add(g, {
              what: e.runbook ? `Replace the runbook for ${e.name}` : `Add it as the runbook for ${e.name}`,
              tool: SETTINGS, args: { goal_id: g.id, ...at, runbooks: { [names[i]!]: link.url } }, missing: !e.runbook,
            }),
          );
        }
        if (s.environments && (link.kind === "workflow" || link.kind === "jenkins_job" || link.kind === "repo")) {
          const env = link.kind === "jenkins_job" ? { provider: "jenkins", job: link.ref } : link.kind === "workflow" ? { provider: "github_actions", repo: link.repo, workflow: link.ref } : { provider: "github", repo: link.repo };
          add(g, {
            what: "Watch it as a dev environment", tool: SETTINGS, args: { goal_id: g.id, ...at, add_environments: [env] }, missing: s.environments.length === 0,
            ...(link.kind === "workflow" ? { ask: "the branch it deploys (add it as branch)" } : link.kind === "repo" ? { ask: "the GitHub environment's name (add it as environment)" } : {}),
          });
        }
        if (link.repo && ["repo", "workflow"].includes(link.kind) && !s.environments && source && ["github", "gitlab", "combined", "github_actions"].includes(String(source.provider)) && s.repo !== link.repo) {
          add(g, { what: `Count only ${link.repo}`, tool: SETTINGS, args: { goal_id: g.id, ...at, repo: link.repo }, missing: lacks("repo") });
        }
        if (link.kind === "jenkins_job" && !s.environments && source?.provider === "jenkins") {
          add(g, { what: `Read the Jenkins job ${link.ref}`, tool: SETTINGS, args: { goal_id: g.id, ...at, job: link.ref }, missing: lacks("job") });
        }
      }
    }
    for (const c of guide.claims.parts) {
      add(g, { what: `Back up "${c.label}" for your manager to confirm`, tool: "add_claim", args: { goal_id: g.id, kind: "part", subject: c.id, url: link.url }, ask: c.ask, missing: false });
    }
    if (link.kind === "pull_request" && guide.claims.defects) {
      add(g, { what: "Say this fix wasn't for a defect of yours", tool: "add_claim", args: { goal_id: g.id, kind: "defect", subject: link.url }, ask: "why it wasn't theirs", missing: false });
    }
    if (g.spec.widget === "COMPOSED") {
      add(g, { what: "Add it as evidence in a period of the plan", tool: "fill_period", args: { goal_id: g.id }, ask: "which period and field (see get_period); pass the link in evidence", missing: false });
    } else if (guide.logWith === "update_checklist") {
      add(g, { what: "Add it as evidence on a checklist item", tool: "update_checklist", args: { goal_id: g.id }, ask: "which item; pass the link in evidence", missing: false });
    } else if (guide.loggable) {
      add(g, { what: "Log an entry with it in the note", tool: "record_reading", args: { goal_id: g.id, note: link.url }, ask: "the value to log", missing: false });
    }
  }
  return places.sort((a, b) => Number(b.missing) - Number(a.missing));
}
