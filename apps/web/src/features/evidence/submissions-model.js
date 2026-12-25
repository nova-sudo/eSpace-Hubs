/**
 * Evidence as SUBMISSIONS — pure, no React, no IO, no layout.
 *
 * What proves a goal is what was sent for each of its periods, and when. This
 * turns the data the app already holds (goal inputs, attached files, GitHub
 * links, settle locks) into
 *
 *   goal → periods → submission { due, sent, files, timing, linked work }
 *
 * so any Evidence layout can draw it. Periods, their keys and whether one is
 * owed come from the shared `buildCycleWindows` (the same grid Home and Goals
 * count); deadlines follow the shared `periodStatuses` rule: the plan's own
 * due day, else the end of the period, at local midnight, plus any grace. The
 * send time is the FIRST save's server `createdAt`, never the entry's `ts`
 * (a back-filled week carries that week's `ts`).
 */

import {
  GOAL_STATUS,
  SPEC_KIND_META,
  SPEC_KINDS,
  SPEC_VARIANTS,
  buildCycleWindows,
  composedCycleBounds,
  fieldsForPeriodKey,
  isReplacedPlanEntry,
  isSingleRecordWidget,
  localMidnight,
  resolveNestedPeriodContent,
  resolvePeriodContent,
  specCadence,
} from "@espace-devhub/shared/goal-specs";

const DAY = 86_400_000;
const HOUR = 3_600_000;
const URL_RE = /https?:\/\/[^\s<>"')\]]+/g;
const TEAM = "mgmt";

/**
 * A period's state:
 *   sent      something was submitted for it
 *   settled   marked "nothing to report"
 *   missing   it ended and nothing was submitted
 *   open      it is running and nothing was submitted yet
 *   before    it ended before the tracker existed
 *   upcoming  it has not started
 */
export const PERIOD_STATES = Object.freeze(["sent", "settled", "missing", "open", "before", "upcoming"]);

/** When a submission arrived. "unknown": the save time was never recorded. */
export const TIMING = Object.freeze({ IN_TIME: "in_time", LATE: "late", UNKNOWN: "unknown" });

const WINDOW_TO_PERIOD = {
  filled: "sent",
  settled: "settled",
  owed: "missing",
  current: "open",
  before: "before",
  future: "upcoming",
};

const isObj = (v) => Boolean(v) && typeof v === "object" && !Array.isArray(v);
const text = (v) => (typeof v === "string" ? v.trim() : "");
const finite = (v) => (typeof v === "number" && Number.isFinite(v) ? v : null);

/** Goals read from the code host, CI or Jira: nobody submits a period for them. */
export function isAutoGoal(spec) {
  return SPEC_KIND_META[spec?.widget]?.variant === SPEC_VARIANTS.AUTO && spec?.kind !== SPEC_VARIANTS.HYBRID;
}

/** Every distinct link in the given strings. */
export function urlsIn(...parts) {
  const out = new Set();
  for (const p of parts) for (const m of text(p).match(URL_RE) || []) out.add(m.replace(/[.,;:]+$/, ""));
  return [...out];
}

/* ───────────────────────── deadlines and timing ───────────────────────── */

function endOfIsoDay(iso, timeZone) {
  const start = Date.parse(text(iso).slice(0, 10));
  return Number.isNaN(start) ? null : localMidnight(new Date(start + DAY).toISOString(), timeZone);
}

/** The instant a period closes (exclusive), or null for work with no period. */
export function periodDeadline({ end, dueAt, timeZone = "UTC", graceMs = 0 }) {
  const due = dueAt ? endOfIsoDay(dueAt, timeZone) : null;
  const close = due ?? (end == null ? null : (localMidnight(new Date(end).toISOString(), timeZone) ?? end));
  return close == null ? null : close + Math.max(0, graceMs || 0);
}

/** First and last save of a group of entries, and whether the first landed in time. */
export function timingOf(entries, deadline) {
  const saved = entries.map((e) => finite(e.createdAt)).filter((t) => t != null);
  // One entry without a save time could be the first one, so the first save is not known.
  const known = entries.length > 0 && saved.length === entries.length;
  const submittedAt = known ? Math.min(...saved) : null;
  return {
    submittedAt,
    lastSavedAt: saved.length ? Math.max(...saved) : null,
    timing:
      submittedAt == null
        ? TIMING.UNKNOWN
        : deadline == null
          ? null
          : submittedAt <= deadline
            ? TIMING.IN_TIME
            : TIMING.LATE,
  };
}

/* ───────────────────────────── what was sent ───────────────────────────── */

function plain(v) {
  if (typeof v === "boolean") return v ? "Yes" : "No";
  if (typeof v === "number") return Number.isFinite(v) ? String(v) : "";
  if (Array.isArray(v)) return v.map(plain).filter(Boolean).join(", ");
  return text(v);
}

const row = (r) => ({ label: null, value: "", evidence: "", done: null, at: null, ...r });

function planRows(spec, entry, key, teamFields) {
  const values = isObj(entry.value.values) ? entry.value.values : {};
  const proof = isObj(entry.value.evidence) ? entry.value.evidence : {};
  const fields = teamFields ?? fieldsForPeriodKey(spec, key) ?? [];
  const known = new Set(fields.map((f) => f.id));
  const out = [];
  for (const f of fields) {
    const raw = values[f.id];
    const evidence = plain(proof[f.id]);
    if (f.kind === "checkbox") {
      out.push(row({ label: f.label, done: raw === true, evidence }));
      continue;
    }
    const value = plain(raw);
    if (value || evidence) out.push(row({ label: f.label, value: value && f.unit ? `${value} ${f.unit}` : value, evidence }));
  }
  // A field the plan has since dropped was still submitted.
  for (const id of new Set([...Object.keys(values), ...Object.keys(proof)])) {
    if (known.has(id)) continue;
    const value = plain(values[id]);
    const evidence = plain(proof[id]);
    if (value || evidence) out.push(row({ label: "Earlier field", value, evidence }));
  }
  return out;
}

function entryRow(spec, e) {
  const v = e.value;
  const at = finite(e.ts);
  if (typeof v === "number") {
    const unit = text(spec.manual?.unit);
    const value = spec.widget === SPEC_KINDS.SCALE ? `${v} of 5` : [v, unit].filter(Boolean).join(" ");
    return row({ value, evidence: text(e.note), at });
  }
  if (!isObj(v)) {
    // A date log's value IS the day; the note is what happened.
    if (spec.widget === SPEC_KINDS.DATE_LOG) {
      const day = Date.parse(plain(v));
      return row({ value: text(e.note) || "Date logged", at: Number.isNaN(day) ? at : day });
    }
    return row({ value: plain(v), evidence: text(e.note), at });
  }
  if ("baseline" in v || "current" in v) {
    return row({ value: `From ${plain(v.baseline) || "?"} to ${plain(v.current) || "?"}`, evidence: text(e.note), at });
  }
  if (finite(v.deliverables) != null) return row({ label: "Deliverables", value: plain(v.deliverables), at });
  if (v.severity) {
    const down = finite(v.downtime) != null ? `${v.downtime} min down` : "";
    return row({
      label: plain(v.severity),
      value: [down, v.rca && `Cause: ${plain(v.rca)}`, v.action && `Action: ${plain(v.action)}`].filter(Boolean).join(". ") || "Logged",
      evidence: [text(v.link), text(e.note)].filter(Boolean).join(" "),
      at,
    });
  }
  const value = Object.entries(v).filter(([k]) => k !== "periodKey").map(([, x]) => plain(x)).filter(Boolean).join(", ");
  return row({ value: value || "Logged", evidence: text(e.note), at });
}

const isPlan = (e) => isObj(e.value) && "values" in e.value;
const isChecklist = (e) => isObj(e.value) && Array.isArray(e.value.items);
const planKey = (e) => (typeof e.value.periodKey === "string" ? e.value.periodKey : null);

/**
 * The rows a group of entries amounts to. Plans and checklists save the whole
 * record each time, so the newest save (per record) is the submission; every
 * other entry stands on its own.
 */
function sentRows(spec, entries, teamFields) {
  const rows = [];
  const notes = [];
  const newest = new Map();
  for (const e of entries) {
    if (isPlan(e)) newest.set(`plan:${planKey(e)}`, e);
    else if (isChecklist(e)) newest.set("list", e);
  }
  for (const [id, e] of newest) {
    if (text(e.note)) notes.push(text(e.note));
    if (id === "list") {
      for (const it of e.value.items) rows.push(row({ label: plain(it?.label) || "Item", done: it?.done === true, evidence: plain(it?.evidence) }));
      continue;
    }
    const key = planKey(e);
    const team = key?.split("::")[0] === TEAM;
    for (const r of planRows(spec, e, key, team ? teamFields : null)) rows.push(team ? { ...r, team: true } : r);
  }
  for (const e of entries) if (!isPlan(e) && !isChecklist(e)) rows.push(entryRow(spec, e));
  return { rows, notes };
}

/** What a submission says, in one or two lines. */
function summaryOf(spec, rows, notes) {
  const ticks = rows.filter((r) => r.done !== null);
  const done = ticks.filter((r) => r.done).length;
  const said = rows.filter((r) => r.done === null && r.value).map((r) => r.value);
  if (spec.widget === SPEC_KINDS.COUNTER && said.length > 1) {
    const unit = text(spec.manual?.unit);
    const total = rows.reduce((a, r) => a + (Number.parseFloat(r.value) || 0), 0);
    return `${Math.round(total * 100) / 100}${unit ? ` ${unit}` : ""} in ${said.length} entries`;
  }
  const words = said.length ? said : [...notes, ...rows.map((r) => r.evidence).filter(Boolean)];
  // A lone tick that is done says no more than the words beside it.
  const list = ticks.length > 1 || done < ticks.length || (ticks.length && !words.length) ? `${done} of ${ticks.length} done` : "";
  return [list, ...words].filter(Boolean).join(". ") || "Saved with nothing filled in";
}

function buildSubmission({ spec, entries, deadline, teamFields }) {
  if (entries.length === 0) return null;
  const own = entries.filter((e) => !(isPlan(e) && planKey(e)?.startsWith(TEAM)));
  const { rows, notes } = sentRows(spec, entries, teamFields);
  return {
    // The team-facing half never counts as the person's own send time.
    ...timingOf(own.length ? own : entries, deadline),
    rows,
    notes,
    summary: summaryOf(spec, rows, notes),
    saves: entries.length,
    fromGithub: entries.some((e) => e.source === "github"),
    links: urlsIn(...notes, ...rows.flatMap((r) => [r.value, r.evidence])),
  };
}

/* ─────────────────────────────── linked work ─────────────────────────────── */

/** The GitHub issue and pull requests published for one period. */
function linkedWork(links, matches) {
  const issues = [];
  const prs = new Map();
  for (const l of links) {
    if (!matches(l)) continue;
    if (l.issueUrl) issues.push({ repo: l.repo, number: l.issueNumber, url: l.issueUrl, state: l.state?.issueState ?? null });
    for (const pr of l.state?.linkedPrs || []) if (pr?.prId != null) prs.set(pr.prId, pr);
  }
  return { issues, prs: [...prs.values()] };
}

/* ───────────────────────────────── periods ───────────────────────────────── */

const topKey = (key) => (key || "").replace(/^mgmt::/, "").split("::")[0];

function dueOf(content, expected) {
  const named = (content?.detail?.deliverables || []).map((d) => plain(d?.label)).filter(Boolean);
  return named.join(", ") || plain(content?.prompt) || expected || null;
}

/** The entry's window: a plan record names it, anything else is where its date falls. */
function windowIndexOf(e, windows, keys) {
  if (isPlan(e) && planKey(e)) {
    const i = keys.get(topKey(planKey(e)));
    if (i != null) return i;
  }
  return windows.findIndex((w) => e.ts >= w.start && e.ts < w.end);
}

function periodsOf({ goal, spec, entries, files, links, lockedKeys, now, timeZone, graceMs, expected }) {
  const auto = isAutoGoal(spec);
  const cadence = isSingleRecordWidget(spec.widget) ? null : specCadence(spec);
  const live = entries
    // A disputed fix is a correction to an automatic number, not a submission.
    .filter((e) => Number.isFinite(e?.ts) && !isReplacedPlanEntry(e, cadence) && !(isObj(e.value) && "disputedFix" in e.value))
    .sort((a, b) => a.ts - b.ts || (a.createdAt ?? Infinity) - (b.createdAt ?? Infinity));
  const cycle = buildCycleWindows({ entries: live, cadence, now, lockedKeys, ...composedCycleBounds(spec) });
  const base = { goalId: goal.id, auto };

  if (cycle.mode === "pip") {
    const oneRecord = isSingleRecordWidget(spec.widget) || spec.widget === SPEC_KINDS.COMPOSED || live.some(isChecklist);
    const groups = oneRecord ? (live.length ? [live] : []) : live.map((e) => [e]);
    const content = spec.widget === SPEC_KINDS.COMPOSED ? { prompt: spec.composed?.prompt } : null;
    const out = groups.map((group, i) => {
      const last = group[group.length - 1];
      return {
        ...base,
        id: `${goal.id}::${last.id ?? `${last.ts}-${i}`}`,
        key: null,
        label: null,
        title: null,
        start: null,
        end: null,
        sortAt: last.ts,
        state: "sent",
        deadline: null,
        due: dueOf(content, expected),
        files: oneRecord || i === groups.length - 1 ? files : [],
        work: linkedWork(links, () => oneRecord || i === groups.length - 1),
        submission: buildSubmission({ spec, entries: group, deadline: null, teamFields: null }),
      };
    });
    if (out.length || auto) return out;
    return [
      {
        ...base, id: `${goal.id}::once`, key: null, label: null, title: null, start: null, end: null, sortAt: now,
        state: "open", deadline: null, due: dueOf(content, expected), files, work: linkedWork(links, () => true), submission: null,
      },
    ];
  }

  const windows = cycle.windows;
  const keys = new Map(windows.map((w, i) => [w.key, i]));
  const buckets = windows.map(() => []);
  for (const e of live) {
    const i = windowIndexOf(e, windows, keys);
    if (i >= 0) buckets[i].push(e);
  }
  const management = spec.composed?.management;
  return windows.map((w, i) => {
    const content = resolvePeriodContent(spec, i);
    const deadline = periodDeadline({ end: w.end, dueAt: content.dueAt, timeZone, graceMs });
    const submission = buildSubmission({
      spec,
      entries: buckets[i],
      deadline,
      teamFields: management ? resolveNestedPeriodContent(management, i).fields : null,
    });
    let state = submission ? "sent" : w.state === "filled" ? (now < w.start ? "upcoming" : "open") : WINDOW_TO_PERIOD[w.state];
    // The due day (or grace) decides, not the calendar edge of the period.
    if (state === "missing" || state === "open") state = now <= deadline ? "open" : "missing";
    // An automatic goal owes nobody a submission.
    if (auto && state !== "sent") state = state === "upcoming" ? "upcoming" : "before";
    return {
      ...base,
      id: `${goal.id}::${w.key}`,
      key: w.key,
      label: w.label,
      title: content.authored ? content.label : null,
      start: w.start,
      end: w.end,
      sortAt: w.start,
      state,
      deadline,
      due: dueOf(content, expected),
      files: files.filter((f) => topKey(f.periodKey) === w.key),
      work: linkedWork(links, (l) => topKey(l.periodKey) === w.key),
      submission,
    };
  });
}

/* ──────────────────────────────── the model ──────────────────────────────── */

/**
 * Counts over a list of periods. `sent` is every submission; `sentPeriods` of
 * `due` leaves out work that has no period (a journal, a one-off checklist).
 */
export function countPeriods(periods) {
  const c = { sent: 0, sentPeriods: 0, inTime: 0, late: 0, unknown: 0, missing: 0, open: 0, settled: 0, due: 0 };
  for (const p of periods) {
    if (p.state === "sent") {
      c.sent += 1;
      if (p.key) c.sentPeriods += 1;
      const t = p.submission.timing;
      if (t === TIMING.IN_TIME) c.inTime += 1;
      else if (t === TIMING.LATE) c.late += 1;
      else if (t === TIMING.UNKNOWN) c.unknown += 1;
    } else if (p.state in c) c[p.state] += 1;
  }
  c.due = c.sentPeriods + c.missing;
  return c;
}

/**
 * @param {object} args
 * @param {Array}  args.goals  `{ goal, spec, objective, expected }` per tracked goal
 * @param {object} args.entriesByGoal  goal inputs, `{ [goalId]: entry[] }`
 * @param {object} args.filesByGoal    attached files, `{ [goalId]: file[] }`
 * @param {Array}  args.links          the person's GitHub links
 * @param {object} args.locks          `{ "<goalId>::<windowKey>": true }`
 * @param {string} args.timeZone       the person's zone; a shared goal's own wins
 */
export function buildSubmissionsModel({
  goals,
  entriesByGoal = {},
  filesByGoal = {},
  links = [],
  locks = {},
  now = Date.now(),
  timeZone = "UTC",
}) {
  const settled = new Map();
  for (const k of Object.keys(locks)) {
    const at = k.indexOf("::");
    if (!locks[k] || at < 0) continue;
    const id = k.slice(0, at);
    if (!settled.has(id)) settled.set(id, new Set());
    settled.get(id).add(k.slice(at + 2));
  }
  const out = (goals || []).map(({ goal, spec, objective, expected }) => {
    const files = filesByGoal[goal.id] || [];
    const own = links.filter((l) => l?.goalId === goal.id && l.status !== "unlinked");
    const periods = periodsOf({
      goal, spec, files, links: own, expected, now,
      entries: entriesByGoal[goal.id] || [],
      lockedKeys: settled.get(goal.id),
      timeZone: goal.assigned?.timeZone || timeZone,
      graceMs: (goal.assigned?.graceHours || 0) * HOUR,
    });
    const placed = new Set(periods.flatMap((p) => p.files.map((f) => f.id)));
    return {
      id: goal.id,
      title: goal.title || "(untitled goal)",
      objectiveId: objective?.id ?? null,
      cadence: isSingleRecordWidget(spec.widget) ? null : specCadence(spec),
      auto: isAutoGoal(spec),
      periods,
      counts: countPeriods(periods),
      /** Files pinned to no period, or to one the plan no longer has. */
      looseFiles: files.filter((f) => !placed.has(f.id)),
      work: linkedWork(own, () => true),
    };
  });
  return { goals: out, counts: countPeriods(out.flatMap((g) => g.periods)) };
}

/** States with a row of their own; the rest only show when something is attached to them. */
const ROW_STATES = new Set(["sent", "missing", "open", "settled"]);

/**
 * One goal's rows, newest first, missing periods in their place.
 * `show`: all | in_time | late | missing.
 */
export function goalRows(goal, show = "all") {
  const wanted = (p) => {
    if (show === "missing") return p.state === "missing";
    if (show === TIMING.IN_TIME || show === TIMING.LATE) return p.submission?.timing === show;
    return ROW_STATES.has(p.state) || p.files.length > 0;
  };
  return goal.periods.filter(wanted).sort((a, b) => b.sortAt - a.sortAt);
}

/** Groups of the page, in order. The ones after the first fold away where cards are stacked. */
export const GOAL_GROUPS = Object.freeze({ ATTENTION: "attention", DONE: "done", AUTO: "auto" });

const NEEDS = new Set([GOAL_STATUS.BEHIND, GOAL_STATUS.NOT_LOGGED, GOAL_STATUS.NEEDS_SETUP]);
const OFF_TARGET = new Set(["over_limit", "missed"]);

/**
 * A period is owed, its status asks for something, or its number has already
 * failed the target. "Up to date" goals that only have time left don't count.
 * @param {{ status?: string, verdict?: string }} [facts]
 */
export function needsAttention(goal, { status, verdict } = {}) {
  if (goal.auto) return false;
  if (goal.counts.missing > 0 || NEEDS.has(status) || OFF_TARGET.has(verdict)) return true;
  return !status && goal.counts.sent + goal.counts.settled === 0;
}

/**
 * The columns of the page: goals that need the person first, then the ones
 * they submit for and are up to date, then the ones read automatically. A
 * timing filter keeps only the goals it matches.
 *
 * @param {(goalId: string) => object|undefined} [factsOf]  a goal's `{ status, verdict }`
 */
export function goalColumns(goals, show = "all", factsOf = () => undefined) {
  const { ATTENTION, DONE, AUTO } = GOAL_GROUPS;
  const groupOf = (g) => (g.auto ? AUTO : needsAttention(g, factsOf(g.id)) ? ATTENTION : DONE);
  const all = goals.map((goal) => ({ goal, group: groupOf(goal), rows: goalRows(goal, show) }));
  return [ATTENTION, DONE, AUTO]
    .flatMap((group) => all.filter((c) => c.group === group))
    .filter((c) => show === "all" || c.rows.length > 0);
}

/** The strip: every period that has been due, oldest first, the latest `max`. */
export function stripPeriods(goals, max = 60) {
  return goals
    .flatMap((g) => g.periods.filter((p) => p.key && (p.state === "sent" || p.state === "missing" || p.state === "settled")))
    .sort((a, b) => a.sortAt - b.sortAt)
    .slice(-max);
}

/** The period to fill first: the oldest missing one, else the one running now. */
export function nextToFill(goals) {
  const all = goals.flatMap((g) => g.periods);
  const oldest = (state) => all.filter((p) => p.state === state).sort((a, b) => a.sortAt - b.sortAt)[0];
  return oldest("missing") ?? oldest("open") ?? null;
}

/** "6 to 12 Dec", "29 Nov to 5 Dec" — the period's days (UTC, as its key is). */
export function periodDates(p) {
  if (p.start == null) return "";
  const a = new Date(p.start);
  const b = new Date(p.end - DAY);
  const month = (d) => d.toLocaleDateString("en-US", { month: "short", timeZone: "UTC" });
  const last = `${b.getUTCDate()} ${month(b)}`;
  if (p.end - p.start <= DAY) return last;
  return month(a) === month(b) ? `${a.getUTCDate()} to ${last}` : `${a.getUTCDate()} ${month(a)} to ${last}`;
}
