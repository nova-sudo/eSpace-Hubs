"use client";

/**
 * One goal, on the whole page (`/[hub]/goals/<id>`).
 *
 * In reading order: a short summary, the work itself (every owed period as a
 * full form, then the goal's own widget), then the details (chart, the cycle's
 * windows, achievement levels). On a wide screen the page stands still, the
 * summary and the details stand left of the work, and the last two scroll by
 * themselves; on a narrow one the page scrolls as usual. Nothing here
 * reimplements a widget; this page owns layout, which periods stand open, and
 * where the keyboard goes when one opens or is saved.
 */

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, ChevronLeft, ChevronRight } from "lucide-react";
import { toast } from "sonner";
// First on purpose: goal-widgets and analyst import each other, and loading
// analyst first leaves goal-widgets reading a constant that isn't set yet.
import { goalReadiness } from "@/features/goal-widgets";
import { Badge, Button, Card, IconButton, PageContainer, PageLoading, useRiseIn, usePageStatus } from "@/components/ui";
import { ANALYST_MODES, useAnalystOptional } from "@/features/analyst";
import { useIsContextComplete } from "@/features/goal-context";
import { isInlineFillable } from "@/features/goal-editors";
import { partlyWords, readGoalEntries } from "@/features/goal-inputs";
import { specCadence } from "@/features/goal-specs";
import { hasAgentHome, useActiveHub, useHubLink } from "@/features/hubs";
import { GoalPicker } from "./focus-view";
import { goalTitle } from "./goal-copy";
import { goalStatusFor } from "./goal-status";
import { GoalDetails, GoalSummary } from "./goal-summary";
import { CURRENT_ID, GoalWork, HEADING_ID, periodForm, periodId } from "./goal-work";
import { keepOwed } from "./period-stack";
import { goalPath, useGoalRows } from "./use-goal-rows";

const COLUMN = "flex min-w-0 flex-col gap-3";
/** A part of the goal's panel with its own scroll on a wide screen. */
const SIDE =
  `${COLUMN} lg:min-h-0 lg:overflow-y-auto lg:overscroll-contain lg:rounded-[16px] lg:[scrollbar-width:thin]`;

const FIELDS = "textarea, select, input:not([type=hidden]):not([type=file])";

export function GoalPage({ goalId }) {
  const data = useGoalRows();
  const { rows, ready, loadError, retryLoad } = data;
  const failed = !ready && Boolean(loadError);
  usePageStatus(ready ? "rest" : failed ? "error" : "loading");
  const link = useHubLink();
  const home = hasAgentHome(useActiveHub()?.id);
  const back = link(home ? "" : "/goals");
  const backLabel = home ? "Back to the map" : "Back to goals";

  const all = useMemo(() => rows.flatMap((row) => row.l2s.map((item) => ({ item, row }))), [rows]);
  const index = all.findIndex((x) => x.item.goal.id === goalId);

  if (!ready && !failed) {
    return (
      <PageContainer>
        <PageLoading title="Your goal" label="Loading your goal" />
      </PageContainer>
    );
  }
  if (failed || index < 0) {
    return (
      <PageContainer className="pb-[130px]">
        <div className="flex min-h-[55vh] items-center justify-center" role={failed ? "alert" : undefined}>
          <Card padding={28} className="flex w-full max-w-[480px] flex-col items-center gap-3 text-center">
            {failed ? <Badge tone="peach">Error</Badge> : null}
            <h1 className={`text-[18px] font-bold ${failed ? "text-peach-text" : "text-fg"}`}>
              {failed ? "Couldn't load your goals" : "This goal isn't in your list"}
            </h1>
            <p className="text-[13.5px] leading-[1.55] text-muted-fg">
              {failed
                ? loadError.message || "The server didn't respond"
                : "It may have been removed, or archived with a past cycle."}
            </p>
            <div className="mt-1 flex flex-wrap justify-center gap-2">
              {failed ? (
                <Button size="lg" onClick={retryLoad}>
                  Retry
                </Button>
              ) : null}
              <Button as={Link} href={back} size="lg" variant={failed ? "soft" : "ink"}>
                {backLabel}
              </Button>
            </div>
          </Card>
        </div>
      </PageContainer>
    );
  }
  return (
    <PageContainer
      className="pb-[var(--page-end)] lg:h-[calc(100dvh-var(--header-height))] lg:overflow-hidden lg:pb-4 lg:pt-4"
      innerClassName="lg:h-full"
    >
      {/* Keyed: another goal starts with its own open periods and scroll. */}
      <GoalView key={goalId} data={data} all={all} index={index} back={back} backLabel={backLabel} canAsk={home} />
    </PageContainer>
  );
}

function GoalView({ data, all, index, back, backLabel, canAsk }) {
  const { item, row } = all[index];
  const { goal, spec, status } = item;
  const router = useRouter();
  const link = useHubLink();
  const analyst = useAnalystOptional();
  const riseRef = useRiseIn(true);

  const readiness = goalReadiness(spec, useIsContextComplete(spec));
  const ready = readiness === "ready";
  const cyc = status.cyc;
  const fillable = ready && Boolean(cyc) && (spec.widget === "COMPOSED" || isInlineFillable(spec.widget));

  // Owed periods open themselves and stay open while they are being filled.
  // Adjusted during render, so a newly owed period never flashes in late.
  const [kept, setKept] = useState(() => new Set());
  const nextKept = keepOwed(kept, fillable ? cyc.windows : []);
  if (nextKept !== kept) setKept(nextKept);

  // The page scrolls to a period once its form has rendered.
  const [target, setTarget] = useState(null);
  const lastTarget = useRef(null);
  useEffect(() => {
    if (!target || lastTarget.current === target) return;
    lastTarget.current = target;
    const el = document.getElementById(target.id) || document.getElementById(CURRENT_ID);
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    el?.scrollIntoView({ block: "start", behavior: still ? "auto" : "smooth" });
    // Picking a period means filling it: the keyboard goes there too.
    const field = [...(el?.querySelectorAll(FIELDS) || [])].find((f) => !f.disabled && f.offsetParent);
    (field || el)?.focus({ preventScroll: true });
  }, [target]);

  // Search's "Log …" leads here with #log: straight to what is to fill now.
  useEffect(() => {
    const look = () => {
      if (window.location.hash !== "#log") return;
      // Taken out of the address, so asking for it again works and Back doesn't repeat it.
      window.history.replaceState(window.history.state, "", window.location.pathname + window.location.search);
      setTarget({ id: CURRENT_ID });
    };
    look();
    window.addEventListener("hashchange", look);
    return () => window.removeEventListener("hashchange", look);
  }, []);

  // What was logged when the periods opened, to tell a save from a "Back".
  const [entriesSeen, setEntriesSeen] = useState(() => JSON.stringify(readGoalEntries(goal.id)));

  function pickWindow(w, isNow) {
    if (isNow || !periodForm()) {
      setTarget({ id: CURRENT_ID });
      return;
    }
    if (!kept.has(w.key)) setKept(new Set([...kept, w.key]));
    setTarget({ id: periodId(w.key) });
  }

  function closePeriod(key) {
    setKept((prev) => new Set([...prev].filter((k) => k !== key)));
    // The store already holds the save; this render's `status` doesn't yet.
    const saved = JSON.stringify(readGoalEntries(goal.id));
    if (saved !== entriesSeen) {
      setEntriesSeen(saved);
      const now = goalStatusFor(goal.id, spec, item.reading);
      const w = now.cyc?.windows.find((x) => x.key === key);
      const part = now.partly?.get(key);
      if (w?.state === "filled") toast.success(part ? `${w.label} saved, ${partlyWords(part)}` : `${w.label} logged`);
    }
    // The form is gone, so focus would fall to the page: the heading over the
    // work says what is left to fill.
    requestAnimationFrame(() => document.getElementById(HEADING_ID)?.focus());
  }

  const go = (id) => router.push(link(goalPath(id)));
  const previous = all[index - 1]?.item;
  const next = all[index + 1]?.item;

  return (
    <div ref={riseRef} className="rounded-[var(--radius-xl)] bg-card p-4 shadow-[var(--shadow-card)] sm:p-7 lg:flex lg:h-full lg:flex-col lg:pb-0">
      <nav aria-label="Goals" className="mb-4 flex shrink-0 items-center gap-2 sm:mb-5 sm:flex-wrap">
        <Button as={Link} href={back} variant="soft" size="lg" className="shrink-0 max-sm:h-11 max-sm:w-11 max-sm:px-0 sm:pl-4">
          <ArrowLeft size={16} aria-hidden="true" />
          <span className="max-sm:sr-only">{backLabel}</span>
        </Button>
        <div className="flex min-w-0 flex-1 sm:basis-[260px] items-center gap-2 sm:ml-auto sm:max-w-[420px]">
          <GoalPicker rows={data.rows} selectedId={goal.id} onSelect={go} className="flex-1" />
          <IconButton
            label={previous ? `Previous goal: ${goalTitle(previous)}` : "No previous goal"}
            onCard
            disabled={!previous}
            onClick={() => go(previous.goal.id)}
            className="h-11 w-11 disabled:opacity-40"
          >
            <ChevronLeft size={16} />
          </IconButton>
          <IconButton
            label={next ? `Next goal: ${goalTitle(next)}` : "No next goal"}
            onCard
            disabled={!next}
            onClick={() => go(next.goal.id)}
            className="h-11 w-11 disabled:opacity-40"
          >
            <ChevronRight size={16} />
          </IconButton>
        </div>
      </nav>

      <div className="grid grid-cols-1 items-start gap-x-5 gap-y-4 lg:min-h-0 lg:flex-1 lg:grid-cols-[minmax(0,0.72fr)_minmax(0,1fr)] lg:grid-rows-[auto_minmax(0,1fr)] lg:items-stretch lg:gap-y-3">
        <GoalSummary
          item={item}
          objective={row.l1}
          cadence={spec ? specCadence(spec) : null}
          readiness={readiness}
          className={COLUMN}
        />
        <div className={`${SIDE} lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:pb-[var(--bar-space)]`}>
          <GoalWork
            item={item}
            ready={ready}
            fillable={fillable}
            kept={kept}
            onDone={closePeriod}
            onClassify={() => analyst?.requestOpen?.(ANALYST_MODES.ANALYSIS)}
          />
        </div>
        {/* Its scroller ends above the agent's logo in the corner, so nothing in it is ever under it. */}
        <GoalDetails
          item={item}
          readiness={readiness}
          snapshots={data.snapshots}
          fillable={fillable}
          openKeys={kept}
          onPickWindow={pickWindow}
          onAsk={canAsk ? openAgent : null}
          className={`${SIDE} lg:col-start-1 lg:pb-[var(--bar-space)]`}
        />
      </div>
    </div>
  );
}

/** The agent belongs to the shell; asking is pressing its logo. */
function openAgent() {
  const logo = document.querySelector("[data-agent-logo]");
  (logo?.closest("button") || logo?.querySelector("button") || logo)?.click();
}
