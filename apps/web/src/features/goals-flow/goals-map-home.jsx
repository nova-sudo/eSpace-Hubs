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
 * When the agent has something to show, the same goals are rearranged around
 * it (arranged-home.jsx) and the map comes back as it was left. The questions
 * and replies stand beside either one as sticky notes, drawn by the agent's
 * feature; this page only gives them their room.
 *
 * Every card opens something: an objective narrows the map to itself, a goal
 * opens its own page (`/goals/<id>`). Timeline and Board are still at
 * `/goals?view=…`, without a switch here.
 *
 * Keyboard: every card is a Tab stop; on a goal, ↑ ↓ Home End move between
 * goals, → opens it and ← goes to its objective.
 */

import { useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
// First on purpose: goal-widgets and analyst import each other, and loading
// analyst first leaves goal-widgets reading a constant that isn't set yet.
import "@/features/goal-widgets";
import { Badge, Button, Card, PageLoading, useArrangement, useFlyIn, useLogoRaised, useOffersArrangement, useOffersNotes, usePageStatus } from "@/components/ui";
import { LOGO_RAISE } from "@/lib/agent-presence";
import { getNotesRenderer, hasPieces } from "@/lib/arrangement";
import { ANALYST_MODES, useAnalystOptional } from "@/features/analyst";
import { useHubLink } from "@/features/hubs";
import { GOAL_STATUS } from "@espace-devhub/shared/goal-specs";
import { ArrangedHome } from "./arranged-home";
import { GoalCard, ObjectiveCard } from "./map-cards";
import { MAP_MIN_WIDTH, elbow, layoutGoalsMap, rootStart } from "./map-layout";
import { MapToolbar } from "./map-toolbar";
import { goalPath, useGoalRows } from "./use-goal-rows";
import { useStage } from "./use-stage";
import { useTravel } from "./use-travel";

const ADD_GOALS = "/settings?tab=goals";
/** The toolbar's row above the map. */
const BAR = 60;
/** From the logo's middle to its caption, and to what follows the caption. */
const CAPTION = 58;
const AFTER_CAPTION = 118;
/** More flying boxes than this is noise, so then only objectives fly. */
const MAX_FLY = 28;

const NO_ROOM = { left: 0, right: 0, top: 0 };
const sameRoom = (a, b) => a.left === b.left && a.right === b.right && a.top === b.top;
/** The narrowest an arrangement may get beside the notes. */
const ARRANGED_MIN = 640;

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
function Stage({ stageRef, children, className = "", padTop = 0, ...rest }) {
  return (
    <main
      ref={stageRef}
      className={`relative min-h-[calc(100dvh-var(--header-height))] ${className}`}
      style={padTop ? { ...DOTS, paddingTop: padTop } : DOTS}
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
  const { treeRows, summary, totalGoals, ghostCount, hasL2s } = data;
  const link = useHubLink();
  const router = useRouter();
  const analyst = useAnalystOptional();
  const [stageRef, whole] = useStage();
  // What the sticky notes take: the sides, or a strip on top.
  const [room, setRoom] = useState(NO_ROOM);
  const hasNotes = room !== NO_ROOM;
  // The stage without the notes: the map's own window.
  const stage = useMemo(() => {
    if (!whole) return null;
    const width = whole.width - room.left - room.right;
    return { width, height: whole.height - room.top, cx: width / 2, cy: whole.cy - room.top };
  }, [whole, room]);
  const [scrollTop, setScrollTop] = useState(0);
  const [objectiveId, setObjectiveId] = useState(null);
  const [announcement, setAnnouncement] = useState("");
  const arrangement = useArrangement();
  // Shared by the map and the arrangement: where each goal's card last stood.
  const memory = useRef(null);
  const pageScroll = useRef(0);

  const active = treeRows.find((r) => r.l1.id === objectiveId && r.l2s.length > 0) || null;
  const rows = useMemo(() => (active ? [active] : treeRows), [active, treeRows]);
  const shown = rows.reduce((n, r) => n + r.l2s.length, 0);

  const map = useMemo(
    () =>
      stage
        ? layoutGoalsMap({
            objectives: rows.map((r) => ({ id: r.l1.id, goalIds: r.l2s.map((x) => x.goal.id) })),
            width: stage.width,
            height: stage.height - BAR,
            // Under the note about missing goals, or the dock that stays beside the notes.
            padBottom: hasL2s && !hasNotes ? 24 : 110,
          })
        : null,
    [rows, stage, hasL2s, hasNotes],
  );
  const flyRef = useFlyIn(Boolean(map));
  const rearranges = Boolean(map) && hasL2s;
  useOffersArrangement(rearranges);
  useOffersNotes(rearranges);
  const Notes = getNotesRenderer();
  const onRoom = useCallback((r) => setRoom((old) => (sameRoom(old, r) ? old : sameRoom(NO_ROOM, r) ? NO_ROOM : r)), []);
  const arranged = rearranges && hasPieces(arrangement);
  const arrangedStage = useMemo(() => whole && { width: whole.width, height: whole.height - room.top }, [whole, room]);

  const year = new Date().getFullYear();

  function toggleObjective(id) {
    const clearing = active?.l1.id === id;
    setObjectiveId(clearing ? null : id);
    const title = treeRows.find((r) => r.l1.id === id)?.l1.title || "objective";
    setAnnouncement(clearing ? "Objective filter cleared" : `Filtered to ${title}`);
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
      ghostCount={ghostCount}
      onClassify={() => analyst?.requestOpen?.(ANALYST_MODES.ANALYSIS)}
      filter={active ? { title: active.l1.title || "objective", count: active.l2s.length, total: totalGoals } : null}
      onClearFilter={() => toggleObjective(active.l1.id)}
    />
  ) : null;

  const body = { rows, map, stage, active, link, onToggle: toggleObjective, fly: rows.length + shown <= MAX_FLY };
  const note = !hasL2s ? (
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

  const fixed = arranged || map?.mode === "map";
  // The arrangement scrolls over the whole width and leaves the sides free itself.
  const sides = arranged ? NO_ROOM : room;

  return (
    <>
      <span aria-live="polite" className="sr-only">
        {announcement}
      </span>
      <Stage
        stageRef={stageRef}
        className={fixed ? "h-[calc(100dvh-var(--header-height))] overflow-hidden" : ""}
        padTop={fixed ? 0 : room.top}
        onKeyDown={onKeyDown}
      >
        <div ref={flyRef} className={fixed ? "absolute bottom-0" : "relative"} style={fixed ? { top: room.top, left: sides.left, right: sides.right } : undefined}>
          {arranged ? (
            <ArrangedHome treeRows={treeRows} arrangement={arrangement} stage={arrangedStage} room={room} link={link} memory={memory} />
          ) : map?.mode === "map" ? (
            <>
              <div className="absolute inset-x-0 top-0 z-[3] px-4 pt-3 sm:px-6">{toolbar}</div>
              <MapScroller top={scrollTop} onScroll={setScrollTop}>
                <MapCanvas {...body} memory={memory} at={`map ${room.left} ${room.right}`} centre={{ x: stage.cx, y: stage.cy - BAR + scrollTop }} />
              </MapScroller>
              {note ? <div className="absolute bottom-6 left-6 z-[3] max-w-[calc(100%-48px)]">{note}</div> : null}
            </>
          ) : map ? (
            <MapList {...body} memory={memory} pageScroll={pageScroll} toolbar={toolbar} note={note} hasNotes={hasNotes} />
          ) : null}
          {/* The logo is in the dock beside notes: on the map the caption takes its place, over a list nothing does. */}
          {arranged || (hasNotes && !fixed) ? null : (
            <Caption
              stage={stage}
              raise={hasNotes ? CAPTION + 22 : 0}
              title={hasL2s ? `Your ${year} goals` : `Your ${year} objectives`}
              line={
                hasL2s
                  ? `One tile per objective.${hasNotes ? "" : " Tap me to ask."}`
                  : `${treeRows.length} objective${treeRows.length === 1 ? "" : "s"}, no goals under them.`
              }
            />
          )}
        </div>
        {Notes && rearranges ? <Notes stage={whole} min={arranged ? ARRANGED_MIN : MAP_MIN_WIDTH} onRoom={onRoom} /> : null}
      </Stage>
    </>
  );
}

/** The map scrolls behind the still logo, and comes back scrolled as it was left. */
function MapScroller({ top, onScroll, children }) {
  const ref = useRef(null);
  const start = useRef(top);
  useLayoutEffect(() => {
    ref.current.scrollTop = start.current;
  }, []);
  return (
    <div
      ref={ref}
      className="absolute inset-x-0 bottom-0 overflow-y-auto overflow-x-hidden [scrollbar-width:thin]"
      style={{ top: BAR }}
      onScroll={(e) => onScroll(e.currentTarget.scrollTop)}
    >
      {children}
    </div>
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

/** `at` changes when the notes move the map over. */
function MapCanvas({ rows, map, active, link, onToggle, fly, centre, memory, at }) {
  const travel = useTravel(memory, at);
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
    <div ref={travel} className="relative" style={{ height: map.height }}>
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
function MapList({ rows, active, link, onToggle, fly, stage, toolbar, note, memory, pageScroll, hasNotes }) {
  // Before the travel is measured: the page goes back to where it was read.
  useLayoutEffect(() => {
    if (pageScroll.current) window.scrollTo(0, pageScroll.current);
    const keep = () => {
      pageScroll.current = window.scrollY;
    };
    window.addEventListener("scroll", keep, { passive: true });
    return () => window.removeEventListener("scroll", keep);
  }, [pageScroll]);
  const travel = useTravel(memory, "list");
  return (
    <div ref={travel} className="px-4 pb-[max(130px,var(--dock-space,0px))] pt-4 sm:px-6">
      <div className={hasNotes ? "pb-4" : undefined} style={hasNotes ? undefined : { minHeight: stage.cy + AFTER_CAPTION - 16 }}>{toolbar}</div>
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
