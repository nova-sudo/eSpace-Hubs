"use client";

/** /[hub]/goals/<goalId> — one goal on the whole page. Same gate as /goals. */

import { useEffect } from "react";
import { useParams } from "next/navigation";
import { AppShell } from "@/components/shell/app-shell";
import { HubSlotGate } from "@/features/hubs";
import { useGoals } from "@/features/goals";
import { GoalPage } from "@/features/goals-flow";

export const dynamic = "force-dynamic";

/** Next hands the segment over still encoded; a stray "%" is not an error page. */
function decode(segment) {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}

/** The goal's own name in the browser tab. Only the browser knows it, so the route's title stands until it is loaded. */
function useGoalTitle(goalId) {
  const { allGoals } = useGoals();
  const title = allGoals.l1s.flatMap((l1) => [l1, ...l1.l2s]).find((g) => g.id === goalId)?.title;
  useEffect(() => {
    if (!title) return undefined;
    const mine = `${title} · eSpace Hubs`;
    // Next writes the route's own title again on every navigation, also to this same page.
    let route = document.title;
    const put = () => {
      if (document.title === mine) return;
      route = document.title;
      document.title = mine;
    };
    put();
    const watch = new MutationObserver(put);
    watch.observe(document.head, { childList: true, subtree: true, characterData: true });
    return () => {
      watch.disconnect();
      // Already another page's title? Then it stays.
      if (document.title === mine) document.title = route;
    };
  }, [title]);
}

export default function Page() {
  const goalId = decode(String(useParams().goalId));
  useGoalTitle(goalId);
  return (
    <HubSlotGate slot="goals">
      {/* Nothing above or below the goal: on a wide screen it fills the window and scrolls inside. */}
      <AppShell hideFooter quiet>
        <GoalPage goalId={goalId} />
      </AppShell>
    </HubSlotGate>
  );
}
