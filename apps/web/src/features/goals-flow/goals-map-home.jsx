"use client";

/**
 * Home on the dev hub: the person's goals, drawn around the agent.
 *
 * The map has the whole window; the header and the bar float over it. The
 * shell draws the agent's logo in the middle of the window; this page only
 * keeps that spot clear and hangs the map off it: objectives beside the logo,
 * goals further out, joined by connectors that turn orange towards a goal that
 * is behind. Where things go is `map-layout.js` (pure). What needs the person
 * this week is one line at the top, between the corners. Goals that
 * measure themselves share one card per objective (`map-rows.js`). A map that
 * doesn't fit scrolls behind the still logo, and its connectors stay attached
 * to it. On a narrow screen the same cards become a list under the logo.
 *
 * When the agent has something to show, the same goals are rearranged around
 * it (arranged-home.jsx) and the map comes back as it was left. The questions
 * and replies stand beside either one as sticky notes, drawn by the agent's
 * feature. On the map they take the place of the goals on their side, which go
 * into their objectives: neither the map nor the logo moves.
 *
 * Every card opens something: an objective narrows the map to itself, a goal
 * opens its own page (`/goals/<id>`). This is the hub's only page of goals.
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
import { Badge, Button, Card, PageLoading, useArrangement, useFlyIn, useLogoRaised, useNotesAway, useOffersArrangement, useOffersNotes, usePageStatus } from "@/components/ui";
import { LOGO_RAISE } from "@/lib/agent-presence";
import { getNotesRenderer, getPinsRenderer, hasPieces } from "@/lib/arrangement";
import { ANALYST_MODES, useAnalystOptional } from "@/features/analyst";
import { CONNECT_PATH } from "@/features/goal-inputs";
import { useHubLink } from "@/features/hubs";
import { GOAL_STATUS } from "@espace-devhub/shared/goal-specs";
import { ArrangedHome } from "./arranged-home";
import { FirstSteps, FirstStepsCard } from "./first-steps-card";
import { AutoCard, GoalCard, ObjectiveCard } from "./map-cards";
import { LoggedLine } from "./logged-line";
import { MAP_PAD, elbow, layoutGoalsMap, mapColumns, rootStart } from "./map-layout";
import { objectiveCards } from "./map-rows";
import { MapToolbar } from "./map-toolbar";
import { ThisWeekStrip, WeekPill } from "./this-week-strip";
import { goalPath, useGoalRows } from "./use-goal-rows";
import { useGrownText } from "./use-grown-text";
import { ADD_GOALS, useHomeTodo } from "./use-home-todo";
import { useStage } from "./use-stage";
import { useTravel } from "./use-travel";

/** The shell's header (`--header-height`), which floats over the top of this page. */
const HEADER = 72;
/** Half the logo, and air around it. */
const LOGO_HALF = 64;
/** From the logo's middle to its caption, and to what follows the caption. */
const CAPTION = 58;
const AFTER_CAPTION = 118;
/** More flying boxes than this is noise, so then only objectives fly. */
const MAX_FLY = 28;

const NO_ROWS = [];
const NO_FOLDS = new Set();
const NO_ROOM = { left: 0, right: 0, top: 0 };
const sameRoom = (a, b) => a.left === b.left && a.right === b.right && a.top === b.top;
/** The narrowest an arrangement may get beside the notes. */
const ARRANGED_MIN = 640;

export function GoalsMapHome() {
  const data = useGoalRows();
  if (data.ready && data.hasGoals) return <GoalsMap data={data} />;
  if (data.ready) return <Starting />;
  if (data.loadError) return <LoadFailed error={data.loadError} onRetry={data.retryLoad} />;
  return <PageLoading loader={false} label="Loading your goals" />;
}

/** The whole window, from its very top: the header floats over it. */
function Stage({ stageRef, children, className = "", padTop = 0, ...rest }) {
  return (
    <main
      ref={stageRef}
      className={`relative -mt-[var(--header-height)] min-h-dvh ${className}`}
      style={padTop ? { paddingTop: padTop } : undefined}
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
      data-fade=""
      className="pointer-events-none absolute left-1/2 z-[1] w-max max-w-[calc(100%-32px)] -translate-x-1/2 rounded-[var(--radius-lg)] bg-bg px-2.5 py-0.5 text-center has-[[aria-expanded=true]]:z-[5]"
      style={{ top: stage.cy + CAPTION - raise }}
    >
      <p className="text-[14px] font-extrabold leading-[1.4] text-fg">{title}</p>
      <div className="text-[12.5px] leading-[1.4] text-muted-fg">{line}</div>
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
  const { steps } = useHomeTodo(NO_ROWS);
  const link = useHubLink();
  const [ref, stage] = useStage();
  const fly = useFlyIn(Boolean(stage));
  useLogoRaised();
  return (
    <Stage stageRef={ref}>
      <Caption stage={stage} raise={LOGO_RAISE} title="Welcome to eSpace Hubs" line="Tap me and tell me your goals, or start below." />
      <div ref={fly}>
        <StateCard stage={stage}>
          <h2 className="text-[18px] font-bold text-fg">{steps ? "Get set up" : "No goals yet"}</h2>
          {steps ? (
            <FirstSteps steps={steps} stacked />
          ) : (
            <Button as={Link} href={link(ADD_GOALS)} size="lg" className="mt-1">
              Add or import goals
            </Button>
          )}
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
  const [stageRef, stage] = useStage();
  // What the sticky notes take: the sides, or a strip on top.
  const [room, setRoom] = useState(NO_ROOM);
  const hasNotes = room !== NO_ROOM;
  const [scrollTop, setScrollTop] = useState(0);
  const [objectiveId, setObjectiveId] = useState(null);
  const [announcement, setAnnouncement] = useState("");
  const arrangement = useArrangement();
  // Shared by the map and the arrangement: where each goal's card last stood.
  const memory = useRef(null);
  const pageScroll = useRef(0);

  const active = treeRows.find((r) => r.l1.id === objectiveId && r.l2s.length > 0) || null;
  // Objectives whose auto-tracked goals were opened or put away by hand.
  const [turned, setTurned] = useState(NO_FOLDS);
  // With one objective on the map there is room for all of it.
  const rows = useMemo(
    () => (active ? [active] : treeRows).map((r) => ({ ...r, cards: objectiveCards(r, (id) => turned.has(id) !== Boolean(active)) })),
    [active, treeRows, turned],
  );
  const shown = rows.reduce((n, r) => n + r.cards.length, 0);
  const todo = useHomeTodo(treeRows);
  const [topRef, bar] = useBlockHeight();
  const [textRef, grow] = useGrownText(stage?.width);

  // A new user's steps stand at the top, and the map starts under them.
  const mapTop = Math.max(MAP_PAD, bar ? HEADER + bar + 20 : 0) + room.top;
  const folded = useMemo(() => ({ left: room.left > 0, right: room.right > 0 }), [room]);
  const map = useMemo(
    () =>
      stage
        ? layoutGoalsMap({
            objectives: rows.map((r) => ({ id: r.l1.id, goalIds: r.cards.map((c) => c.id) })),
            width: stage.width,
            height: stage.height,
            grow,
            padTop: mapTop,
            folded,
          })
        : null,
    [rows, stage, mapTop, grow, folded],
  );
  const flyRef = useFlyIn(Boolean(map));
  const rearranges = Boolean(map) && hasL2s;
  useOffersArrangement(rearranges);
  useOffersNotes(rearranges);
  const away = useNotesAway();
  const Notes = away ? null : getNotesRenderer();
  const Pins = getPinsRenderer();
  const onRoom = useCallback((r) => setRoom((old) => (sameRoom(old, r) ? old : sameRoom(NO_ROOM, r) ? NO_ROOM : r)), []);
  const arranged = rearranges && hasPieces(arrangement);
  const under = HEADER + room.top;
  const arrangedStage = useMemo(() => stage && { width: stage.width, height: stage.height - under }, [stage, under]);
  // As much on both sides, so what the agent brings stays in the middle.
  const sides = useMemo(() => {
    const side = Math.max(room.left, room.right);
    return { left: side, right: side };
  }, [room]);
  // The notes stand where the goals of their side were.
  const noteStage = useMemo(() => stage && { width: stage.width, height: stage.height - HEADER }, [stage]);
  const noteColumn = useMemo(() => {
    if (arranged || map?.mode !== "map") return undefined;
    const cols = mapColumns(stage.width);
    return { margin: cols.left.goal, w: cols.goalW };
  }, [arranged, map?.mode, stage]);

  // A list has nothing around the logo: it stands higher, and the list starts sooner.
  const raise = map?.mode === "list" && !arranged && !hasNotes && stage.cy - LOGO_RAISE - LOGO_HALF >= HEADER + 16 + bar ? LOGO_RAISE : 0;
  useLogoRaised(raise > 0);

  const year = new Date().getFullYear();

  function toggleObjective(id) {
    const clearing = active?.l1.id === id;
    setObjectiveId(clearing ? null : id);
    setTurned(NO_FOLDS);
    const title = treeRows.find((r) => r.l1.id === id)?.l1.title || "objective";
    setAnnouncement(clearing ? "Objective filter cleared" : `Filtered to ${title}`);
  }

  function toggleAuto(id) {
    setTurned((old) => {
      const next = new Set(old);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  }

  function onKeyDown(e) {
    const { goalRow: id, fold } = e.target?.dataset ?? {};
    if (id == null && fold == null) return;
    const cards = [...e.currentTarget.querySelectorAll("[data-goal-row], [data-fold]")].filter((el) => !el.closest("[inert]"));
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
      if (fold == null) router.push(link(goalPath(id)));
      else if (e.target.getAttribute("aria-expanded") === "false") e.target.click();
    }
  }

  const toolbar = hasL2s && (active || (ghostCount > 0 && !todo.steps)) ? (
    <MapToolbar
      ghostCount={todo.steps ? 0 : ghostCount}
      onClassify={() => analyst?.requestOpen?.(ANALYST_MODES.ANALYSIS)}
      filter={active ? { title: active.l1.title || "objective", count: active.l2s.length, total: totalGoals } : null}
      onClearFilter={() => toggleObjective(active.l1.id)}
    />
  ) : null;

  const unread =
    todo.unread === 0 || todo.steps
      ? null
      : todo.unread === 1 ? "1 goal isn't measured: its tool isn't connected." : `${todo.unread} goals aren't measured: their tools aren't connected.`;
  const steps = hasL2s && todo.steps ? <FirstStepsCard steps={todo.steps} onHide={todo.hideSteps} /> : null;
  const week = todo.steps ? todo.items.filter((x) => x.dated) : todo.items;
  const hasWeek = hasL2s && !(todo.steps && week.length === 0);

  const body = { rows, map, stage, active, link, onToggle: toggleObjective, onToggleAuto: toggleAuto, fly: rows.length + shown <= MAX_FLY };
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
  ) : unread && map?.mode === "list" ? (
    <Note>
      <p className="min-w-0 flex-1 text-[13px] leading-[1.5] text-fg">{unread}</p>
      <Button as={Link} href={link(CONNECT_PATH)} size="sm">
        Connect tools
      </Button>
    </Note>
  ) : null;

  const onMap = !arranged && map?.mode === "map";
  const fixed = arranged || onMap;

  return (
    <>
      <span aria-live="polite" className="sr-only">
        {announcement}
      </span>
      <Stage stageRef={stageRef} className={fixed ? "h-dvh overflow-hidden" : ""} padTop={fixed ? 0 : room.top} onKeyDown={onKeyDown}>
        <div ref={flyRef} className={fixed ? "absolute inset-0" : "relative"}>
          {arranged ? (
            <ArrangedHome treeRows={treeRows} arrangement={arrangement} stage={arrangedStage} under={under} room={sides} link={link} memory={memory} />
          ) : onMap ? (
            <>
              <div className="pointer-events-none absolute inset-x-0 top-0 z-[4] mx-auto flex h-[var(--header-height)] max-w-[calc(100vw-548px)] items-center justify-center gap-2 [&>*]:pointer-events-auto">
                {hasWeek ? <WeekPill items={week} ready={todo.ready} planFailed={todo.planFailed} /> : null}
                {Pins ? <Pins /> : null}
                {toolbar}
              </div>
              {steps ? <div ref={topRef} className="absolute inset-x-6 top-[var(--header-height)] z-[3] mx-auto max-w-[1100px]">{steps}</div> : null}
              <MapScroller top={scrollTop} onScroll={setScrollTop}>
                <MapCanvas {...body} textRef={textRef} grow={grow} memory={memory} at={`map ${room.top}`} centre={{ x: stage.cx, y: stage.cy + scrollTop }} />
              </MapScroller>
              {note ? <div className="absolute bottom-6 left-6 z-[3] max-w-[calc(50vw-140px)]">{note}</div> : null}
              {unread ? (
                <p data-fade="" className="absolute bottom-6 right-6 z-[3] flex h-11 max-[1360px]:[:root:has(.agent-dock[data-open=true])_&]:invisible items-center gap-x-2 whitespace-nowrap rounded-full bg-card px-4 text-[13px] text-muted-fg shadow-[var(--shadow-card)]">
                  {todo.unread === 1 ? "1 goal isn't measured" : `${todo.unread} goals aren't measured`}
                  <Link href={link(CONNECT_PATH)} className="link-target font-bold text-fg underline underline-offset-4">Connect tools</Link>
                </p>
              ) : null}
              {/* The logo is in the bar beside notes; its place in the map stays. */}
              {hasNotes ? <span aria-hidden="true" className="pointer-events-none absolute h-24 w-24 animate-[ui-fade_400ms_ease-out] rounded-[32%] bg-track opacity-50" style={{ left: stage.cx - 48, top: stage.cy - 48 }} /> : null}
            </>
          ) : map ? (
            <MapList
              {...body}
              memory={memory}
              pageScroll={pageScroll}
              toolbar={toolbar}
              toolbarRef={topRef}
              raise={raise}
              top={steps || hasWeek || Pins ? <>{Pins ? <div className="empty:hidden"><Pins /></div> : null}{steps}{hasWeek ? <ThisWeekStrip items={week} ready={todo.ready} planFailed={todo.planFailed} few={3} /> : null}</> : null}
              note={note}
              hasNotes={hasNotes}
            />
          ) : null}
          {/* Over a list the logo has no place while notes are out, and so no caption. */}
          {arranged || (hasNotes && !fixed) ? null : (
            <Caption
              stage={stage}
              raise={raise}
              title={hasL2s ? `Your ${year} goals` : `Your ${year} objectives`}
              line={hasL2s ? <LoggedLine summary={summary} /> : `${treeRows.length} objective${treeRows.length === 1 ? "" : "s"}, no goals under them.`}
            />
          )}
        </div>
        {Notes && rearranges ? (
          <div className={`pointer-events-none absolute inset-x-0 bottom-0 top-[var(--header-height)] ${fixed ? "z-[4]" : ""}`}>
            <Notes stage={noteStage} min={ARRANGED_MIN} column={noteColumn} onRoom={onRoom} />
          </div>
        ) : null}
      </Stage>
    </>
  );
}

/** `[ref, height]` of a block, 0 while it isn't on screen. */
function useBlockHeight() {
  const [el, ref] = useState(null);
  const [height, setHeight] = useState(0);
  useLayoutEffect(() => {
    if (!el) return undefined;
    const measure = () => setHeight(el.offsetHeight);
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [el]);
  return [ref, el ? height : 0];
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
      className="absolute inset-0 overflow-y-auto overflow-x-hidden [scrollbar-width:thin] after:block after:h-[max(0px,calc(var(--dock-space,0px)-var(--bar-space,0px)))]"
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

/** How a goal goes into its objective, and comes back out. */
const FOLDS = "absolute transition-[transform,opacity] duration-[520ms] ease-[cubic-bezier(0.32,0.72,0,1)]";

/** `at` changes when the notes, in a strip on top, move the map down. */
function MapCanvas({ rows, map, active, link, onToggle, onToggleAuto, fly, centre, memory, at, textRef, grow }) {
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
  const holds = (id) => map.cards.some((c) => c.folded && c.objectiveId === id);
  /** A goal's place, or on its way into the middle of its objective. */
  const fold = (c, objectiveId) => {
    const card = byKey.get(`g:${c.id}`);
    const into = byKey.get(`o:${objectiveId}`);
    if (!card.folded) return { style: place(`g:${c.id}`) };
    const move = `translate(${into.x + into.w / 2 - card.x - card.w / 2}px, ${into.y + into.h / 2 - card.y - card.h / 2}px) scale(0.2)`;
    return { style: { ...place(`g:${c.id}`), transform: move, opacity: 0 }, inert: true };
  };
  return (
    <div ref={travel} className="relative" style={{ height: map.height }}>
      <span ref={textRef} aria-hidden="true" className="invisible absolute text-[13.5px] leading-[1.3]">Aa</span>
      <svg
        aria-hidden="true"
        width={map.width}
        height={map.height}
        className="pointer-events-none absolute inset-0"
      >
        {/* Orange connectors go last, so they lie over the ink ones. */}
        {[...map.links]
          .sort((a, b) => behind.has(a.key) - behind.has(b.key))
          .map((l) => {
            const from = l.kind === "root" ? rootStart(l, centre) : { x: l.x1, y: l.y1 };
            const colour = behind.has(l.key) ? "var(--spark-alert)" : "var(--fg)";
            return (
              <g key={l.key} data-line={l.kind} stroke={colour} strokeWidth="1.75" className="transition-opacity duration-300" style={{ opacity: l.folded ? 0 : 1 }}>
                <path pathLength={1} d={elbow(from.x, from.y, l.x2, l.y2)} fill="none" strokeLinecap="round" />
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
            roomy={grow > 0}
            holds={holds(row.l1.id)}
            style={place(`o:${row.l1.id}`)}
          />
          {row.cards.map((c) => (
            <div key={c.id} className={FOLDS} {...fold(c, row.l1.id)}>
              {c.kind === "auto" ? (
                <AutoCard objectiveId={row.l1.id} items={c.items} open={c.open} onToggle={onToggleAuto} fly={fly} className="inset-0" />
              ) : (
                <GoalCard item={c.item} href={link(goalPath(c.id))} compact={map.compact} roomy={grow > 0} fly={fly} className="inset-0" />
              )}
            </div>
          ))}
        </section>
      ))}
    </div>
  );
}

/**
 * The map on a narrow screen: the controls above the logo, what needs the person
 * and the same cards in a list under it. The page scrolls, and the logo steps into the bar then.
 */
function MapList({ rows, active, link, onToggle, onToggleAuto, fly, stage, toolbar, toolbarRef, raise, top, note, memory, pageScroll, hasNotes }) {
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
    <div ref={travel} className="px-4 pb-[max(var(--page-end),var(--dock-space,0px))] pt-[calc(var(--header-height)+16px)] sm:px-6">
      <div className={hasNotes ? "pb-4" : undefined} style={hasNotes ? undefined : { minHeight: stage.cy + AFTER_CAPTION - HEADER - 16 - raise }}>
        <div ref={toolbarRef} className="flex flex-wrap gap-2">{toolbar}</div>
      </div>
      <div className="flex flex-col gap-6">
        {top ? <div className="flex flex-col gap-3">{top}</div> : null}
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
                {row.cards.map((c) =>
                  c.kind === "auto" ? (
                    <AutoCard key={c.id} objectiveId={row.l1.id} items={c.items} open={c.open} onToggle={onToggleAuto} fly={fly} className="static min-h-[96px]" />
                  ) : (
                    <GoalCard key={c.id} item={c.item} href={link(goalPath(c.id))} fly={fly} className="static min-h-[96px]" />
                  ),
                )}
              </div>
            ) : null}
          </section>
        ))}
      </div>
    </div>
  );
}
