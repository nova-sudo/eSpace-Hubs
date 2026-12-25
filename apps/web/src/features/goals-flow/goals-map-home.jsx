"use client";

/**
 * Home on the dev hub: the person's goals, drawn around the agent.
 *
 * The shell draws the agent's logo at the centre of the viewport; this page
 * only keeps that spot clear and hangs the map off it: objectives beside the
 * logo, goals further out, joined by connectors that turn orange towards a
 * goal that is behind. Where things go is `map-layout.js` (pure). Above it is
 * what needs the person this week, or a new user's first steps. Goals that
 * measure themselves share one card per objective (`map-rows.js`). A map that
 * doesn't fit scrolls behind the still logo, and its connectors stay attached
 * to it. On a narrow screen the same cards become a list under the logo.
 *
 * When the agent has something to show, the same goals are rearranged around
 * it (arranged-home.jsx) and the map comes back as it was left. The questions
 * and replies stand beside either one as sticky notes, drawn by the agent's
 * feature; this page only gives them their room.
 *
 * Every card opens something: an objective narrows the map to itself, a goal
 * opens its own page (`/goals/<id>`). Board and Timeline are at
 * `/goals?view=…`, a switch away.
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
import { CONNECT_PATH } from "@/features/goal-inputs";
import { useHubLink } from "@/features/hubs";
import { GOAL_STATUS } from "@espace-devhub/shared/goal-specs";
import { ArrangedHome } from "./arranged-home";
import { FirstSteps, FirstStepsCard } from "./first-steps-card";
import { AutoCard, GoalCard, ObjectiveCard } from "./map-cards";
import { MAP_MIN_WIDTH, elbow, layoutGoalsMap, rootStart } from "./map-layout";
import { objectiveCards } from "./map-rows";
import { MapToolbar } from "./map-toolbar";
import { ThisWeekStrip } from "./this-week-strip";
import { goalPath, useGoalRows } from "./use-goal-rows";
import { useGrownText } from "./use-grown-text";
import { ADD_GOALS, useHomeTodo } from "./use-home-todo";
import { useStage } from "./use-stage";
import { useTravel } from "./use-travel";

/** The toolbar's row above the map, until it and what is under it have been measured. */
const BAR = 60;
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
      data-fade=""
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
  // Objectives whose auto-tracked goals were opened or put away by hand.
  const [turned, setTurned] = useState(NO_FOLDS);
  // With one objective on the map there is room for all of it.
  const rows = useMemo(
    () => (active ? [active] : treeRows).map((r) => ({ ...r, cards: objectiveCards(r, (id) => turned.has(id) !== Boolean(active)) })),
    [active, treeRows, turned],
  );
  const shown = rows.reduce((n, r) => n + r.cards.length, 0);
  const todo = useHomeTodo(treeRows);
  const [topRef, bar] = useBlockHeight(BAR);
  const [textRef, grow] = useGrownText(stage?.width);

  const map = useMemo(
    () =>
      stage
        ? layoutGoalsMap({
            objectives: rows.map((r) => ({ id: r.l1.id, goalIds: r.cards.map((c) => c.id) })),
            width: stage.width,
            height: stage.height - bar,
            grow,
            // Under the note about missing goals, or the box that stays open beside the notes. The bar itself is in the clear middle.
            padBottom: hasL2s && !hasNotes ? 24 : 120,
          })
        : null,
    [rows, stage, bar, grow, hasL2s, hasNotes],
  );
  const flyRef = useFlyIn(Boolean(map));
  const rearranges = Boolean(map) && hasL2s;
  useOffersArrangement(rearranges);
  useOffersNotes(rearranges);
  const Notes = getNotesRenderer();
  const onRoom = useCallback((r) => setRoom((old) => (sameRoom(old, r) ? old : sameRoom(NO_ROOM, r) ? NO_ROOM : r)), []);
  const arranged = rearranges && hasPieces(arrangement);
  const arrangedStage = useMemo(() => whole && { width: whole.width, height: whole.height - room.top }, [whole, room]);

  // A list has nothing around the logo: it stands higher, and the list starts sooner.
  const raise = map?.mode === "list" && !arranged && !hasNotes && stage.cy - LOGO_RAISE - LOGO_HALF >= bar ? LOGO_RAISE : 0;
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
    const cards = [...e.currentTarget.querySelectorAll("[data-goal-row], [data-fold]")];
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

  const toolbar = hasL2s ? (
    <MapToolbar
      summary={summary}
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
  // What needs the person comes first; a new user's steps come before that.
  const top = !hasL2s ? null : (
    <>
      {todo.steps ? <FirstStepsCard steps={todo.steps} onHide={todo.hideSteps} /> : null}
      {todo.steps && todo.items.every((x) => !x.dated) ? null : (
        <ThisWeekStrip
          items={todo.steps ? todo.items.filter((x) => x.dated) : todo.items}
          ready={todo.ready}
          planFailed={todo.planFailed}
          few={map?.mode === "map" ? Math.max(2, Math.min(4, Math.floor((stage.width - 200) / 270))) : 3}
          maxHeight={map?.mode === "map" ? Math.max(110, stage.cy - LOGO_HALF - BAR) : undefined}
        />
      )}
      {/* On the map it is a line in the page: a bar over the map would cover cards. */}
      {unread && map?.mode === "map" ? (
        <p data-fly="" className="flex flex-wrap items-center gap-x-3 px-1 text-[13px] leading-[1.5] text-muted-fg">
          {unread}
          <Link href={link(CONNECT_PATH)} className="link-target font-bold text-fg underline underline-offset-4">Connect tools</Link>
        </p>
      ) : null}
    </>
  );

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
              <div ref={topRef} className="absolute inset-x-0 top-0 z-[3] flex flex-col gap-3 px-4 py-3 sm:px-6">
                <div data-fade="">{toolbar}</div>
                {top}
              </div>
              <MapScroller bar={bar} top={scrollTop} onScroll={setScrollTop}>
                <MapCanvas {...body} textRef={textRef} grow={grow} memory={memory} at={`map ${room.left} ${room.right}`} centre={{ x: stage.cx, y: stage.cy - bar + scrollTop }} />
              </MapScroller>
              {note ? <div className="absolute bottom-6 left-6 z-[3] max-w-[calc(100%-48px)]">{note}</div> : null}
            </>
          ) : map ? (
            <MapList {...body} memory={memory} pageScroll={pageScroll} toolbar={toolbar} toolbarRef={topRef} raise={raise} top={top} note={note} hasNotes={hasNotes} />
          ) : null}
          {/* The logo is in the bar beside notes: on the map the caption takes its place, over a list nothing does. */}
          {arranged || (hasNotes && !fixed) ? null : (
            <Caption
              stage={stage}
              raise={hasNotes ? CAPTION + 22 : raise}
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

/** `[ref, height]` of a block, `start` until it is on screen. */
function useBlockHeight(start) {
  const [el, ref] = useState(null);
  const [height, setHeight] = useState(start);
  useLayoutEffect(() => {
    if (!el) return undefined;
    const measure = () => setHeight(el.offsetHeight);
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [el]);
  return [ref, height];
}

/** The map scrolls behind the still logo, and comes back scrolled as it was left. */
function MapScroller({ bar, top, onScroll, children }) {
  const ref = useRef(null);
  const start = useRef(top);
  useLayoutEffect(() => {
    ref.current.scrollTop = start.current;
  }, []);
  return (
    <div
      ref={ref}
      className="absolute inset-x-0 bottom-0 overflow-y-auto overflow-x-hidden [scrollbar-width:thin]"
      style={{ top: bar }}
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
              <g key={l.key} data-line={l.kind} stroke={colour} strokeWidth="1.75">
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
            style={place(`o:${row.l1.id}`)}
          />
          {row.cards.map((c) =>
            c.kind === "auto" ? (
              <AutoCard key={c.id} objectiveId={row.l1.id} items={c.items} open={c.open} onToggle={onToggleAuto} fly={fly} style={place(`g:${c.id}`)} />
            ) : (
              <GoalCard key={c.id} item={c.item} href={link(goalPath(c.id))} compact={map.compact} roomy={grow > 0} fly={fly} style={place(`g:${c.id}`)} />
            ),
          )}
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
    <div ref={travel} className="px-4 pb-[max(var(--page-end),var(--dock-space,0px))] pt-4 sm:px-6">
      <div className={hasNotes ? "pb-4" : undefined} style={hasNotes ? undefined : { minHeight: stage.cy + AFTER_CAPTION - 16 - raise }}>
        <div ref={toolbarRef}>{toolbar}</div>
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
