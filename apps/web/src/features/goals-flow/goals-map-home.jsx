"use client";

/**
 * Home on the dev hub: the person's goals, drawn around the agent.
 *
 * The shell draws the agent's logo at the centre of the viewport; this page
 * only keeps that spot clear and hangs the map off it: objectives beside the
 * logo, goals further out, joined by connectors that turn orange towards a
 * goal that is behind. Where things go is `map-layout.js` (pure). A map that
 * doesn't fit scrolls behind the still logo, and its connectors stay attached
 * to it. On a narrow screen the same cards become a list under the logo.
 *
 * Every card opens something: an objective narrows the map to itself, a goal
 * opens its own page (`/goals/<id>`). Timeline and Board are at
 * `/goals?view=…`.
 *
 * Keyboard: every card is a Tab stop; on a goal, ↑ ↓ Home End move between
 * goals, → opens it and ← goes to its objective.
 */

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
// First on purpose: goal-widgets and analyst import each other, and loading
// analyst first leaves goal-widgets reading a constant that isn't set yet.
import "@/features/goal-widgets";
import { Badge, Button, Card, PageLoading, useFlyIn, useLogoRaised, usePageStatus } from "@/components/ui";
import { LOGO_RAISE } from "@/lib/agent-presence";
import { ANALYST_MODES, useAnalystOptional } from "@/features/analyst";
import { useHubLink } from "@/features/hubs";
import { GOAL_STATUS } from "@espace-devhub/shared/goal-specs";
import { EvidenceDrawer } from "./evidence-drawer";
import { GoalCard, ObjectiveCard } from "./map-cards";
import { elbow, layoutGoalsMap, rootStart } from "./map-layout";
import { MapToolbar } from "./map-toolbar";
import { goalPath, useGoalRows } from "./use-goal-rows";
import { useStage } from "./use-stage";

const ADD_GOALS = "/settings?tab=goals";
/** The toolbar's row above the map. */
const BAR = 60;
/** From the logo's middle to its caption, and to what follows the caption. */
const CAPTION = 58;
const AFTER_CAPTION = 118;
/** More flying boxes than this is noise, so then only objectives fly. */
const MAX_FLY = 28;

const DOTS = {
  backgroundImage: "radial-gradient(var(--track) 1.2px, transparent 1.2px)",
  backgroundSize: "24px 24px",
  backgroundPosition: "center",
};

export function GoalsMapHome() {
  const data = useGoalRows();
  if (data.ready && data.hasGoals) return <GoalsMap data={data} />;
  if (data.ready) return <Starting />;
  if (data.loadError) return <LoadFailed error={data.loadError} onRetry={data.retryLoad} />;
  return <PageLoading loader={false} label="Loading your goals" />;
}

/** The dotted canvas under the header. `min-h` keeps short screens usable. */
function Stage({ stageRef, children, className = "", ...rest }) {
  return (
    <main
      ref={stageRef}
      className={`relative min-h-[calc(100dvh-var(--header-height))] ${className}`}
      style={DOTS}
      {...rest}
    >
      <h1 className="sr-only">Your goals</h1>
      {children}
    </main>
  );
}

/** The two lines under the logo. */
function Caption({ stage, title, line, raise = 0 }) {
  if (!stage) return null;
  return (
    <div
      className="pointer-events-none absolute left-1/2 z-[1] w-max max-w-[calc(100%-32px)] -translate-x-1/2 rounded-[var(--radius-lg)] bg-bg px-2.5 py-0.5 text-center"
      style={{ top: stage.cy + CAPTION - raise }}
    >
      <p className="text-[14px] font-extrabold leading-[1.4] text-fg">{title}</p>
      <p className="text-[12.5px] leading-[1.4] text-muted-fg">{line}</p>
    </div>
  );
}

/** A state's card, centred under the logo and its caption. */
function StateCard({ stage, children }) {
  const top = stage ? Math.max(0, stage.cy + AFTER_CAPTION - LOGO_RAISE) : "40vh";
  return (
    <div className="flex justify-center px-4 pb-8" style={{ paddingTop: top }}>
      <Card padding={28} className="flex w-full max-w-[480px] flex-col items-center gap-3 text-center" data-fly>
        {children}
      </Card>
    </div>
  );
}

function Starting() {
  const link = useHubLink();
  const [ref, stage] = useStage();
  const fly = useFlyIn(Boolean(stage));
  useLogoRaised();
  return (
    <Stage stageRef={ref}>
      <Caption stage={stage} raise={LOGO_RAISE} title="Welcome to eSpace Hubs" line="Tap me and tell me your goals, or add them below." />
      <div ref={fly}>
        <StateCard stage={stage}>
          <h2 className="text-[18px] font-bold text-fg">No goals yet</h2>
          <p className="text-[13.5px] leading-[1.55] text-muted-fg">
            Add your objectives and goals by hand, or import them from your review document, then give each one a
            tracker.
          </p>
          <Button as={Link} href={link(ADD_GOALS)} size="lg" className="mt-1">
            Add or import goals
          </Button>
        </StateCard>
      </div>
    </Stage>
  );
}

function LoadFailed({ error, onRetry }) {
  usePageStatus("error");
  useLogoRaised();
  const [ref, stage] = useStage();
  return (
    <Stage stageRef={ref}>
      <Caption stage={stage} raise={LOGO_RAISE} title="I could not reach your goals" line="Nothing is lost. Try again in a moment." />
      <div role="alert">
        <StateCard stage={stage}>
          <Badge tone="peach">Error</Badge>
          <h2 className="text-[18px] font-bold text-peach-text">Couldn&apos;t load your goals</h2>
          <p className="text-[13.5px] leading-[1.55] text-muted-fg">
            {error.message || "The server didn't respond"}
          </p>
          <Button size="lg" onClick={onRetry} className="mt-1">
            Retry
          </Button>
        </StateCard>
      </div>
    </Stage>
  );
}

function GoalsMap({ data }) {
  const { treeRows, summary, owedCount, totalGoals, ghostCount, hasL2s } = data;
  const link = useHubLink();
  const router = useRouter();
  const analyst = useAnalystOptional();
  const [stageRef, stage] = useStage();
  const [scrollTop, setScrollTop] = useState(0);
  const [owedOnly, setOwedOnly] = useState(false);
  const [objectiveId, setObjectiveId] = useState(null);
  const [evidenceOpen, setEvidenceOpen] = useState(false);
  const [announcement, setAnnouncement] = useState("");

  // "Missed only" hides goals and drops objectives that empty out. An
  // objective filter that no longer matches anything is ignored, not obeyed.
  const owedRows = useMemo(
    () =>
      owedOnly
        ? treeRows.map((r) => ({ ...r, l2s: r.l2s.filter((x) => x.status.owed) })).filter((r) => r.l2s.length > 0)
        : treeRows,
    [treeRows, owedOnly],
  );
  const active = owedRows.find((r) => r.l1.id === objectiveId && r.l2s.length > 0) || null;
  const rows = useMemo(() => (active ? [active] : owedRows), [active, owedRows]);
  const shown = rows.reduce((n, r) => n + r.l2s.length, 0);

  const map = useMemo(
    () =>
      stage
        ? layoutGoalsMap({
            objectives: rows.map((r) => ({ id: r.l1.id, goalIds: r.l2s.map((x) => x.goal.id) })),
            width: stage.width,
            height: stage.height - BAR,
            padBottom: hasL2s ? 24 : 110,
          })
        : null,
    [rows, stage, hasL2s],
  );
  const flyRef = useFlyIn(Boolean(map));

  const year = new Date().getFullYear();
  const nothingMissed = owedOnly && owedRows.length === 0;

  function toggleObjective(id) {
    const clearing = active?.l1.id === id;
    setObjectiveId(clearing ? null : id);
    const title = treeRows.find((r) => r.l1.id === id)?.l1.title || "objective";
    setAnnouncement(clearing ? "Objective filter cleared" : `Filtered to ${title}`);
  }

  function toggleOwed() {
    setOwedOnly(!owedOnly);
    setAnnouncement(owedOnly ? "Showing all goals" : `Showing ${owedCount} goals with missed windows`);
  }

  function onKeyDown(e) {
    const id = e.target?.dataset?.goalRow;
    if (id == null) return;
    const cards = [...e.currentTarget.querySelectorAll("[data-goal-row]")];
    const i = cards.indexOf(e.target);
    const to = {
      ArrowDown: cards[Math.min(cards.length - 1, i + 1)],
      ArrowUp: cards[Math.max(0, i - 1)],
      Home: cards[0],
      End: cards[cards.length - 1],
      ArrowLeft: [...e.currentTarget.querySelectorAll("[data-objective]")].find(
        (el) => el.dataset.objective === e.target.dataset.owner,
      ),
    }[e.key];
    if (to) {
      e.preventDefault();
      to.focus();
    } else if (e.key === "ArrowRight") {
      e.preventDefault();
      router.push(link(goalPath(id)));
    }
  }

  const toolbar = hasL2s ? (
    <MapToolbar
      summary={summary}
      owedCount={owedCount}
      ghostCount={ghostCount}
      owedOnly={owedOnly}
      onToggleOwed={toggleOwed}
      onClassify={() => analyst?.requestOpen?.(ANALYST_MODES.ANALYSIS)}
      onView={(view) => router.push(link(`/goals?view=${view}`))}
      evidenceOpen={evidenceOpen}
      onEvidence={() => setEvidenceOpen((v) => !v)}
      filter={active ? { title: active.l1.title || "objective", count: active.l2s.length, total: totalGoals } : null}
      onClearFilter={() => toggleObjective(active.l1.id)}
    />
  ) : null;

  const body = { rows, map, stage, active, link, onToggle: toggleObjective, fly: rows.length + shown <= MAX_FLY };
  const note = nothingMissed ? (
    <Note>
      <p className="text-[13px] font-semibold text-fg">Nothing missed right now.</p>
      <Button variant="soft" size="sm" onClick={toggleOwed}>
        Show all goals
      </Button>
    </Note>
  ) : !hasL2s ? (
    <Note>
      <div className="min-w-0 flex-1">
        <h2 className="text-[14px] font-bold text-fg">Your objectives have no goals under them yet</h2>
        <p className="text-[12.5px] leading-[1.5] text-muted-fg">
          Each objective needs at least one goal under it before there is anything to track. Add them in Settings.
        </p>
      </div>
      <Button as={Link} href={link(ADD_GOALS)} size="sm">
        Add or import goals
      </Button>
    </Note>
  ) : null;

  return (
    <>
      <span aria-live="polite" className="sr-only">
        {announcement}
      </span>
      <Stage
        stageRef={stageRef}
        className={map?.mode === "map" ? "h-[calc(100dvh-var(--header-height))] overflow-hidden" : ""}
        onKeyDown={onKeyDown}
      >
        <div ref={flyRef}>
          {map?.mode === "map" ? (
            <>
              <div className="absolute inset-x-0 top-0 z-[3] px-4 pt-3 sm:px-6">{toolbar}</div>
              <div
                className="absolute inset-x-0 bottom-0 overflow-y-auto overflow-x-hidden [scrollbar-width:thin]"
                style={{ top: BAR }}
                onScroll={(e) => setScrollTop(e.currentTarget.scrollTop)}
              >
                <MapCanvas {...body} centre={{ x: stage.cx, y: stage.cy - BAR + scrollTop }} />
              </div>
              {note ? <div className="absolute bottom-6 left-6 z-[3] max-w-[calc(100%-48px)]">{note}</div> : null}
            </>
          ) : map ? (
            <MapList {...body} toolbar={toolbar} note={note} />
          ) : null}
        </div>
        <Caption
          stage={stage}
          title={hasL2s ? `Your ${year} goals` : `Your ${year} objectives`}
          line={
            hasL2s
              ? "One tile per objective. Tap me to ask."
              : `${treeRows.length} objective${treeRows.length === 1 ? "" : "s"}, no goals under them.`
          }
        />
      </Stage>
      {evidenceOpen ? <EvidenceDrawer onClose={() => setEvidenceOpen(false)} /> : null}
    </>
  );
}

/** A short notice in a bar: at the bottom of the map, or above the list. */
function Note({ children }) {
  return (
    <Card padding={16} className="flex max-w-[640px] flex-wrap items-center gap-x-5 gap-y-3" data-fly>
      {children}
    </Card>
  );
}

function MapCanvas({ rows, map, active, link, onToggle, fly, centre }) {
  const behind = useMemo(() => {
    const out = new Set();
    for (const r of rows) {
      for (const x of r.l2s) {
        if (x.status.status !== GOAL_STATUS.BEHIND) continue;
        out.add(`goal:${x.goal.id}`);
        out.add(`root:${r.l1.id}`);
      }
    }
    return out;
  }, [rows]);
  const byKey = useMemo(() => new Map(map.cards.map((c) => [c.key, c])), [map]);
  const place = (key) => {
    const c = byKey.get(key);
    return { left: c.x, top: c.y, width: c.w, height: c.h };
  };
  return (
    <div className="relative" style={{ height: map.height }}>
      <svg
        aria-hidden="true"
        width={map.width}
        height={map.height}
        className="pointer-events-none absolute inset-0 animate-[ui-fade_600ms_ease-out_1100ms_both] motion-reduce:animate-none"
      >
        {/* Orange connectors go last, so they lie over the ink ones. */}
        {[...map.links]
          .sort((a, b) => behind.has(a.key) - behind.has(b.key))
          .map((l) => {
            const from = l.kind === "root" ? rootStart(l, centre) : { x: l.x1, y: l.y1 };
            const colour = behind.has(l.key) ? "var(--spark-alert)" : "var(--fg)";
            return (
              <g key={l.key} stroke={colour} strokeWidth="1.75">
                <path d={elbow(from.x, from.y, l.x2, l.y2)} fill="none" strokeLinecap="round" />
                <circle cx={l.x2} cy={l.y2} r="3.5" fill="var(--bg)" />
              </g>
            );
          })}
      </svg>
      {rows.map((row) => (
        <section key={row.l1.id} aria-label={row.l1.title || "Untitled objective"}>
          <ObjectiveCard
            row={row}
            pressed={active === row}
            onToggle={onToggle}
            addHref={link(ADD_GOALS)}
            style={place(`o:${row.l1.id}`)}
          />
          {row.l2s.map((item) => (
            <GoalCard
              key={item.goal.id}
              item={item}
              href={link(goalPath(item.goal.id))}
              compact={map.compact}
              fly={fly}
              style={place(`g:${item.goal.id}`)}
            />
          ))}
        </section>
      ))}
    </div>
  );
}

/**
 * The map on a narrow screen: the controls above the logo, the same cards in a
 * list under it. The page scrolls, and the logo steps into the corner then.
 */
function MapList({ rows, active, link, onToggle, fly, stage, toolbar, note }) {
  return (
    <div className="px-4 pb-[130px] pt-4 sm:px-6">
      <div style={{ minHeight: stage.cy + AFTER_CAPTION - 16 }}>{toolbar}</div>
      <div className="flex flex-col gap-6">
        {note}
        {rows.map((row) => (
          <section key={row.l1.id} className="flex flex-col gap-2.5" aria-label={row.l1.title || "Untitled objective"}>
            <ObjectiveCard
              row={row}
              pressed={active === row}
              onToggle={onToggle}
              addHref={link(ADD_GOALS)}
              className="static min-h-[72px]"
            />
            {row.l2s.length > 0 ? (
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                {row.l2s.map((item) => (
                  <GoalCard
                    key={item.goal.id}
                    item={item}
                    href={link(goalPath(item.goal.id))}
                    fly={fly}
                    className="static min-h-[112px]"
                  />
                ))}
              </div>
            ) : null}
          </section>
        ))}
      </div>
    </div>
  );
}
