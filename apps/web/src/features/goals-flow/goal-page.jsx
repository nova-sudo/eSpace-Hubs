"use client";

/**
 * One goal, on the whole page (`/[hub]/goals/<id>`).
 *
 * Left: the summary, the chart and the cycle's windows. Right: the work
 * itself, every owed period as a full form and the goal's own widget. On a
 * wide screen the page stands still and each side scrolls inside the goal's
 * panel; on a narrow one the page scrolls as usual. Nothing here reimplements a widget; this page owns layout, and which
 * periods stand open.
 */

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, ChevronLeft, ChevronRight } from "lucide-react";
// First on purpose: goal-widgets and analyst import each other, and loading
// analyst first leaves goal-widgets reading a constant that isn't set yet.
import { goalReadiness } from "@/features/goal-widgets";
import { Badge, Button, Card, IconButton, PageContainer, PageLoading, useFlyIn, usePageStatus } from "@/components/ui";
import { ANALYST_MODES, useAnalystOptional } from "@/features/analyst";
import { useIsContextComplete } from "@/features/goal-context";
import { isInlineFillable } from "@/features/goal-editors";
import { specCadence } from "@/features/goal-specs";
import { hasAgentHome, useActiveHub, useHubLink } from "@/features/hubs";
import { GoalPicker } from "./focus-view";
import { goalTitle } from "./goal-copy";
import { GoalSummary } from "./goal-summary";
import { CURRENT_ID, GoalWork, periodForm, periodId } from "./goal-work";
import { keepOwed } from "./period-stack";
import { goalPath, useGoalRows } from "./use-goal-rows";

/** One side of the goal's panel: its own scroll on a wide screen. */
const SIDE =
  "flex min-w-0 flex-col gap-3 lg:min-h-0 lg:overflow-y-auto lg:overscroll-contain lg:rounded-[16px] lg:[scrollbar-width:thin]";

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
      className="pb-[130px] lg:h-[calc(100dvh-var(--header-height))] lg:overflow-hidden lg:pb-4 lg:pt-4"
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
  const flyRef = useFlyIn(true);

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
  }, [target]);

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
  }

  const go = (id) => router.push(link(goalPath(id)));
  const previous = all[index - 1]?.item;
  const next = all[index + 1]?.item;

  return (
    <div ref={flyRef} className="rounded-[var(--radius-xl)] bg-card p-4 shadow-[var(--shadow-card)] sm:p-7 lg:flex lg:h-full lg:flex-col lg:pb-0">
      <nav aria-label="Goals" className="mb-5 flex shrink-0 flex-wrap items-center gap-2" data-fly>
        <Button as={Link} href={back} variant="soft" size="lg" className="pl-4">
          <ArrowLeft size={16} aria-hidden="true" />
          {backLabel}
        </Button>
        <div className="flex min-w-0 flex-1 basis-[260px] items-center gap-2 sm:ml-auto sm:max-w-[420px]">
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

      <div className="grid grid-cols-1 items-start gap-5 lg:min-h-0 lg:flex-1 lg:grid-cols-[minmax(0,0.72fr)_minmax(0,1fr)] lg:items-stretch">
        {/* Each side scrolls by itself. The left one ends clear of the agent's logo in the corner. */}
        <div className={`${SIDE} lg:pb-24`}>
          <GoalSummary
            item={item}
            objective={row.l1}
            cadence={spec ? specCadence(spec) : null}
            readiness={readiness}
            snapshots={data.snapshots}
            fillable={fillable}
            openKeys={kept}
            onPickWindow={pickWindow}
            onAsk={canAsk ? openAgent : null}
          />
        </div>
        <div className={`${SIDE} lg:pb-7`}>
          <GoalWork
            item={item}
            ready={ready}
            fillable={fillable}
            kept={kept}
            onDone={closePeriod}
            onClassify={() => analyst?.requestOpen?.(ANALYST_MODES.ANALYSIS)}
          />
        </div>
      </div>
    </div>
  );
}

/** The agent belongs to the shell; asking is pressing its logo. */
function openAgent() {
  const logo = document.querySelector("[data-agent-logo]");
  (logo?.closest("button") || logo?.querySelector("button") || logo)?.click();
}
