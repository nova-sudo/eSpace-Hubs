/**
 * The manager's screens: team, person, goal and what is waiting. Each tool's
 * card opens on its own screen and drills into the others in place, so a
 * manager can go from the whole team to one reading without typing.
 */

import type { ComponentChildren } from "preact";
import { useState } from "preact/hooks";
import type { teamDeliverablesView, teamGoalView, teamMemberView, teamOverviewView, waitingView } from "../../src/modules/mcp/team-views.js";
import {
  Badge, Button, Card, Filters, Footer, Header, Message, Meter, Row, Rows, Saved, Section, Sparkline, Stat, Stats,
  StatusBadge, TIERS, TierBadge, ToolView, can, openLink, useCard, useDates, useViews,
} from "../lib/index.js";
import type { Levels } from "../../src/modules/mcp/manager-action-views.js";
import { AnswerClaim, AnswerDispute, GradeGoal, ReviewApproval, useCanManage } from "./manager-actions.js";

export type Overview = ReturnType<typeof teamOverviewView>;
export type Member = ReturnType<typeof teamMemberView>;
export type Delivered = ReturnType<typeof teamDeliverablesView>;
export type Goal = ReturnType<typeof teamGoalView>;
export type Waiting = ReturnType<typeof waitingView>;

type Person = { id: string; name: string };
type GoalRef = { id: string; title: string };
type View =
  | { at: "home" }
  | { at: "waiting" }
  | { at: "person"; person: Person }
  | { at: "goal"; person: Person; goal: GoalRef }
  | { at: "deliverables"; person: Person; goal: GoalRef };

const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const sentence = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const tierName = (tier: string) => TIERS.find((t) => t.value === tier)?.label ?? tier;

/** One card, starting on `home`; every deeper screen loads its own tool. */
export function TeamCard({ home }: { home: (nav: Nav, decision: Decision) => ComponentChildren }) {
  const { refresh } = useCard();
  const [saved, setSaved] = useState<string | null>(null);
  /** The decision is saved either way; a failed reload only leaves the old numbers. */
  const decided = (summary: string, reload?: () => void) => {
    setSaved(summary);
    reload?.();
    refresh().catch(() => {});
  };
  const views = useViews<View>({ at: "home" });
  const v = views.view;
  const nav: Nav = {
    waiting: () => views.open({ at: "waiting" }),
    person: (person) => views.open({ at: "person", person }),
    goal: (person, goal) => {
      setSaved(null);
      views.open({ at: "goal", person, goal });
    },
    deliverables: (person, goal) => views.open({ at: "deliverables", person, goal }),
  };
  return (
    <Card>
      {v.at === "home" && home(nav, { saved, onDone: decided, nav })}
      {v.at === "waiting" && (
        <>
          <Header title="Waiting on you" onBack={views.back} />
          <ToolView<Waiting> tool="waiting_on_me">{(data) => <WaitingList data={data} nav={nav} />}</ToolView>
        </>
      )}
      {v.at === "person" && (
        <>
          <Header title={v.person.name} onBack={views.back} />
          <ToolView<Member> tool="team_member" args={{ user_id: v.person.id }}>
            {(data) => <TeamPerson data={data} nav={nav} />}
          </ToolView>
        </>
      )}
      {v.at === "goal" && (
        <>
          <Header title={v.goal.title} sub={v.person.name} onBack={views.back} />
          <ToolView<Goal> tool="team_goal" args={{ user_id: v.person.id, goal_id: v.goal.id }}>
            {(data, reload) => <TeamGoal data={data} saved={saved} nav={nav} onDone={(s) => decided(s, reload)} />}
          </ToolView>
        </>
      )}
      {v.at === "deliverables" && (
        <>
          <Header title={`What ${v.person.name} delivered`} sub={v.goal.title} onBack={views.back} />
          <ToolView<Delivered> tool="team_deliverables" args={{ user_id: v.person.id, goal_id: v.goal.id }}>
            {(data) => <TeamDeliverables data={data} />}
          </ToolView>
        </>
      )}
    </Card>
  );
}

export interface Decision {
  saved: string | null;
  nav: Nav;
  onDone(summary: string): void;
}

export interface Nav {
  waiting(): void;
  person(person: Person): void;
  goal(person: Person, goal: GoalRef): void;
  deliverables(person: Person, goal: GoalRef): void;
}

/** Rows that open another screen, or plain rows where the chat app can't load one. */
const opens = (go: () => void) => (can.callTools() ? go : undefined);

// ─── the team ────────────────────────────────────────────────────────

type TeamFilter = "all" | "needs" | "behind";

export function TeamOverview({ data, nav }: { data: Overview; nav: Nav }) {
  const { totals, people } = data;
  const [filter, setFilter] = useState<TeamFilter>("all");
  const keep = { all: () => true, needs: (p: Overview["people"][number]) => p.needsYou.length > 0, behind: (p: Overview["people"][number]) => p.behind > 0 };
  const total = (f: TeamFilter) => people.filter(keep[f]).length;
  if (people.length === 0) {
    return <Header title="Your team" sub="Nobody reports to you in eSpace Hubs yet. An admin sets who reports to whom." />;
  }
  return (
    <>
      <Header
        title="Your team"
        sub={`${count(totals.people, "person", "people")}, ${totals.needAttention === 0 ? "nobody needs you right now" : `${totals.needAttention} ${totals.needAttention === 1 ? "needs" : "need"} you`}`}
      />
      <Stats>
        <Stat label="Waiting on you" value={totals.waitingOnYou} />
        <Stat label="Goals behind" value={`${totals.behind} of ${totals.goals}`} />
        <Stat label={`Graded by you, ${totals.gradingPeriod}`} value={`${totals.gradedByYou} of ${totals.goals}`} />
      </Stats>
      {people.length > 1 && (
        <Filters<TeamFilter>
          label="Show"
          value={filter}
          onChange={setFilter}
          options={[
            { value: "all", label: "Everyone", count: total("all") },
            { value: "needs", label: "Need you", count: total("needs") },
            { value: "behind", label: "Behind", count: total("behind") },
          ]}
        />
      )}
      <Rows
        key={filter}
        items={people.filter(keep[filter])}
        initial={8}
        render={(p) => (
          <Row
            key={p.id}
            title={p.name}
            sub={personLine(p)}
            badge={p.weakestGoal && <StatusBadge status={p.weakestGoal.status} />}
            onOpen={opens(() => nav.person(p))}
          />
        )}
      />
      {totals.waitingOnYou > 0 && can.callTools() && (
        <Footer>
          <Button onClick={nav.waiting}>{`See what's waiting (${totals.waitingOnYou})`}</Button>
        </Footer>
      )}
    </>
  );
}

function personLine(p: Overview["people"][number]): string {
  if (p.goals === 0) return "No goals yet";
  if (p.needsYou.length > 0) return sentence(p.needsYou.join(", "));
  return p.weakestGoal?.reason ?? `${count(p.goals, "goal")}, nothing waiting`;
}

// ─── one person ──────────────────────────────────────────────────────

export function TeamPerson({ data, nav }: { data: Member; nav: Nav }) {
  const { appUrl } = useCard();
  const date = useDates();
  const { person, summary: s, needsYou } = data;
  const packet = s.packet;
  const merged = data.weeklyTrend.map((w) => w.merged);
  const known = merged.filter((m): m is number => m !== null);
  // A blank, empty objective is a leftover row, not something to act on.
  const objectives = data.objectives.filter((o) => o.title.trim() || o.goals.length > 0);
  const about = [person.department, person.level].filter(Boolean).join(", ");
  return (
    <>
      {about && <p class="sub">{about}</p>}
      {needsYou.length > 0 && <Message tone="lemon">Needs you: {needsYou.join(", ")}</Message>}
      <Stats>
        <Stat label="Goals behind" value={`${s.behind} of ${s.goals}`} />
        <Stat label="Last check-in" value={s.lastEntryAt ? date(s.lastEntryAt) : "Never"} />
        {known.length > 1 && (
          <Stat
            label="Merged PRs a week"
            value={known[known.length - 1]}
            note={<Sparkline values={merged} label={`Merged pull requests a week, from ${known[0]} to ${known[known.length - 1]}`} />}
          />
        )}
      </Stats>
      {objectives.length === 0 && <p class="empty">{person.name} hasn't set up any goals yet.</p>}
      {objectives.map((o) => (
        <Section key={o.id} title={o.title.trim() || "Untitled objective"} right={o.weightage > 0 && <span class="hint">{o.weightage}% weight</span>}>
          <Rows
            items={o.goals}
            empty="No goals under this objective."
            render={(g) => (
              <Row
                key={g.id}
                title={g.title}
                sub={goalLine(g)}
                badge={<StatusBadge status={g.status} />}
                onOpen={opens(() => nav.goal(person, g))}
              />
            )}
          />
        </Section>
      ))}
      {packet && appUrl && can.openLinks() && (
        <Footer>
          <Button kind="secondary" onClick={() => void openLink(packetUrl(appUrl, packet.id))}>
            Open review packet, {date(packet.submittedAt)}
          </Button>
        </Footer>
      )}
    </>
  );
}

const packetUrl = (appUrl: string, id: string) => `${appUrl}/manager/packets/${encodeURIComponent(id)}`;

function goalLine(g: Member["objectives"][number]["goals"][number]): string {
  const grade = g.tier && !g.tier.disputed ? `${tierName(g.tier.tier)}, ${g.tier.source === "manager" ? "graded by you" : "graded by AI"}` : null;
  // "Graded Not achieved" as the reason only repeats the grade.
  const reason = grade && g.reason?.startsWith("Graded ") ? null : g.reason;
  return [
    g.awaitingApproval ? "Tracker needs your approval" : null,
    g.tier?.disputed ? "Disputes your grade" : null,
    g.awaitingYourJudgement ? "Yours to judge" : null,
    g.logged && g.logged.due > 0 ? `${g.logged.done} of ${g.logged.due} logged` : g.awaitingApproval || g.awaitingYourJudgement ? null : reason,
    grade,
  ].filter(Boolean).join(". ");
}

// ─── one goal ────────────────────────────────────────────────────────

/** `saved` is what the last decision did; `onDone` stores it and reloads the goal. */
export function TeamGoal({ data, saved, nav, onDone }: { data: Goal } & Decision) {
  const date = useDates();
  const { person, goal, spec, ai, manager, evidence, gradeHistory } = data;
  const windows = data.windows ?? [];
  const most = Math.max(0, ...windows.map((w) => w.total ?? 0));
  const criteria = (spec?.tiers ?? []).filter((t) => t.criterion);
  const levels = Object.fromEntries(TIERS.map((t) => [t.value, criteria.find((c) => c.key === t.value)?.criterion ?? null])) as Levels;
  const ids = { userId: person.id, goalId: goal.id };
  const about = { ...ids, personName: person.name, goalTitle: goal.title, criteria: criteria.length > 0 ? levels : null, onDone };
  const canManage = useCanManage();
  const [grading, setGrading] = useState(false);
  const disputed = Boolean(manager?.ack?.disagree);
  return (
    <>
      {saved && <Saved title={saved} />}
      {data.awaitingApproval && <Message tone="lemon">This tracker is waiting for your approval.</Message>}
      {data.awaitingApproval && <ReviewApproval {...ids} onDone={onDone} />}
      {manager && disputed && (
        <Section title="They disagreed">
          <AnswerDispute {...about} current={manager} dispute={manager.ack?.note || null} gradeId={data.gradeId} />
        </Section>
      )}
      {can.callTools() && (
        <ul class="rows">
          <Row title="What they delivered" sub="Files, notes and what is missing" onOpen={() => nav.deliverables(person, goal)} />
        </ul>
      )}
      <Section title="Grades">
        <ul class="rows">
          <Row
            title="Manager grade"
            sub={manager ? [manager.note, `${manager.gradedByName}, ${date(manager.gradedAt)}`].filter(Boolean).join(" · ") : "Not graded yet"}
            badge={manager && <TierBadge tier={manager.tier} />}
          />
          {ai && (
            <Row title="AI suggestion" sub={`${sentence(ai.confidence)} confidence, ${date(ai.gradedAt)}`} badge={<TierBadge tier={ai.tier} />} detail={<p>{ai.reasoning}</p>} />
          )}
          {gradeHistory.length > 1 && (
            <Row
              title="Grade history"
              sub={count(gradeHistory.length, "grade")}
              detail={
                <ul class="rows">
                  {[...gradeHistory].reverse().map((h, i) => (
                    <Row key={i} title={h.periodKey} sub={`${h.gradedByName}, ${date(h.gradedAt)}`} badge={<TierBadge tier={h.tier} />} />
                  ))}
                </ul>
              }
            />
          )}
        </ul>
      </Section>
      <Section title="Logged">
        {windows.length > 0 ? (
          <Rows
            items={windows}
            initial={4}
            render={(w) => (
              <Row
                key={w.key}
                title={w.label}
                sub={w.total !== null && most > 0 ? <Meter value={w.total} max={most} label={`${w.label}: ${w.total} ${w.unit ?? ""}`} /> : undefined}
                right={<span>{w.total === null ? count(w.entries, "entry", "entries") : [w.total, w.unit].filter((x) => x !== null).join(" ")}</span>}
              />
            )}
          />
        ) : (
          <p class="empty">{data.entryCount > 0 ? count(data.entryCount, "entry", "entries") : spec?.variant === "auto" ? "Measured automatically. Open the website for the live number." : "Nothing logged yet."}</p>
        )}
      </Section>
      {evidence.length > 0 && (
        <Section title="Evidence">
          <Rows items={evidence} initial={3} render={(e, i) => <Row key={i} title={e.text} sub={[e.from, date(e.ts)].filter(Boolean).join(", ")} />} />
        </Section>
      )}
      {criteria.length > 0 && (
        <Section>
          <ul class="rows">
            <Row
              title="What each tier takes"
              detail={<ul class="rows">{criteria.map((t) => <Row key={t.key} title={<TierBadge tier={t.key} />} sub={t.criterion} />)}</ul>}
            />
          </ul>
        </Section>
      )}
      {canManage && !disputed && !data.awaitingApproval && (
        grading ? (
          <GradeGoal
            {...about}
            onDone={(s) => {
              setGrading(false);
              onDone(s);
            }}
            current={manager && { ...manager, period: data.gradePeriod ?? undefined }}
          />
        ) : (
          <Footer>
            <Button onClick={() => setGrading(true)}>{manager ? "Change the grade" : "Grade this goal"}</Button>
          </Footer>
        )
      )}
    </>
  );
}

// ─── what they delivered ─────────────────────────────────────────────

type Period = Delivered["periods"][number];
type FileRef = Period["files"][number];

function PeriodBadge({ p }: { p: Period }) {
  if (p.state === "missing") return <Badge tone="peach">Missing</Badge>;
  if (p.late) return <Badge tone="peach">Late</Badge>;
  if (p.state === "started") return <Badge tone="lemon">Not finished</Badge>;
  if (p.state === "open") return <Badge tone="neutral">Due</Badge>;
  return <Badge tone="mint">Delivered</Badge>;
}

function FileRow({ file }: { file: FileRef }) {
  const date = useDates();
  return (
    <Row title={file.name} sub={`Added ${date(file.uploadedAt)}`} onOpen={can.openLinks() ? () => void openLink(file.link) : undefined} />
  );
}

export function TeamDeliverables({ data }: { data: Delivered }) {
  const date = useDates();
  const { counts, periods, otherFiles, earlier } = data;
  if (periods.length === 0 && otherFiles.length === 0) return <p class="empty">Nothing handed in for this goal yet.</p>;
  return (
    <>
      <Stats>
        <Stat label="Delivered" value={counts.delivered} />
        <Stat label="Files" value={counts.files} />
        <Stat label="Late" value={counts.late} />
        <Stat label="Missing" value={counts.missing} />
      </Stats>
      <Rows
        items={periods}
        initial={6}
        render={(p) => (
          <Row
            key={p.key}
            title={p.title ?? p.label ?? date(p.start)}
            sub={[p.title && p.label, p.handedInAt ? `Handed in ${date(p.handedInAt)}` : `Due ${date(p.dueOn)}`].filter(Boolean).join(", ")}
            preview={p.summary}
            badge={<PeriodBadge p={p} />}
            detail={
              <>
                {p.files.length > 0 && <ul class="rows">{p.files.map((f) => <FileRow key={f.id} file={f} />)}</ul>}
                <dl class="submitted">
                  {p.askedFor && <Said label="The plan asked for" text={p.askedFor} />}
                  {p.wrote.filter((w) => w.text).map((w, i) => <Said key={i} label={w.label} text={w.text} />)}
                  {p.items.map((i, n) => <Said key={n} label={i.date ? date(i.date) : "Item"} text={[i.text, i.note].filter(Boolean).join(": ")} />)}
                  {p.note && <Said label="Note" text={p.note} />}
                </dl>
              </>
            }
          />
        )}
      />
      {otherFiles.length > 0 && (
        <Section title="Other files">
          <Rows items={otherFiles} render={(f) => <FileRow key={f.id} file={f} />} />
        </Section>
      )}
      {earlier > 0 && <p class="hint">{count(earlier, "older period is", "older periods are")} on the website.</p>}
      {can.openLinks() && (
        <Footer>
          <Button kind="secondary" onClick={() => void openLink(data.link)}>See everything on the website</Button>
        </Footer>
      )}
    </>
  );
}

function Said({ label, text }: { label: string; text: string }) {
  return (
    <div>
      <dt class="sub">{label}</dt>
      <dd class="said">{text}</dd>
    </div>
  );
}

// ─── waiting on the manager ──────────────────────────────────────────

type Kind = Waiting["items"][number]["kind"];

const KINDS: Record<Kind, { label: string; badge: string; tone: "peach" | "lemon" | "sky" | "lav" }> = {
  dispute: { label: "Disputes", badge: "Dispute", tone: "peach" },
  approval: { label: "Approvals", badge: "Approve", tone: "lemon" },
  packet: { label: "Packets", badge: "Packet", tone: "sky" },
  claim: { label: "To confirm", badge: "Confirm", tone: "lemon" },
  judgement: { label: "To judge", badge: "Judge", tone: "lav" },
};

export function WaitingList({ data, nav }: { data: Waiting; nav: Nav }) {
  const { appUrl, refresh } = useCard();
  const date = useDates();
  const [filter, setFilter] = useState<Kind | "all">("all");
  if (data.total === 0) return <p class="empty">Nothing is waiting on you.</p>;
  const { disputes, approvals, packets, judgements, claims } = data.counts;
  const counts: Record<Kind, number> = { dispute: disputes, approval: approvals, packet: packets, judgement: judgements, claim: claims };
  const kinds = (Object.keys(KINDS) as Kind[]).filter((k) => counts[k] > 0);
  return (
    <>
      {kinds.length > 1 && (
        <Filters<Kind | "all">
          label="Show"
          value={filter}
          onChange={setFilter}
          options={[{ value: "all", label: "All", count: data.total }, ...kinds.map((k) => ({ value: k, label: KINDS[k].label, count: counts[k] }))]}
        />
      )}
      <Rows
        key={filter}
        items={data.items.filter((i) => filter === "all" || i.kind === filter)}
        initial={8}
        render={(i, n) => {
          const { goal, packetId, person } = i;
          const badge = <Badge tone={KINDS[i.kind].tone}>{KINDS[i.kind].badge}</Badge>;
          const sub = [goal ? person.name : null, i.kind === "dispute" ? `"${i.detail}"` : i.detail, i.since ? `Since ${date(i.since)}` : null].filter(Boolean).join(" · ");
          const packet = !goal && packetId && appUrl && can.openLinks() ? () => void openLink(packetUrl(appUrl, packetId)) : undefined;
          if (i.claim) {
            return (
              <Row key={i.claim.id} title={goal!.title} sub={sub} badge={badge} detail={<AnswerClaim claim={i.claim} onDone={() => void refresh()} />} />
            );
          }
          return (
            <Row
              key={n}
              title={goal ? goal.title : person.name}
              sub={sub}
              badge={badge}
              onOpen={goal ? opens(() => nav.goal(person, goal)) : packet}
            />
          );
        }}
      />
    </>
  );
}
