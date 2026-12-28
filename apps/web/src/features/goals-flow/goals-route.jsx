"use client";

/**
 * What `/[hub]/goals` is, per hub.
 *
 * On a hub whose home is the goals map there is no Goals page: this address
 * only forwards the links that point at it:
 *   ?goal=<id>      → that goal's page
 *   ?from=checkin   → the first goal that owes a period
 *   anything else   → home
 * Any other hub (QA) has the Goals page.
 */

import { useEffect } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { PageContainer, PageLoading } from "@/components/ui";
import { hasGoalsMap, useActiveHub, useHubLink } from "@/features/hubs";
import { GoalsFlowPage } from "./goals-flow-page";
import { goalsRouteTarget } from "./goals-route-target";
import { goalPath, useGoalRows } from "./use-goal-rows";

export function GoalsRoute() {
  const hub = useActiveHub();
  const params = useSearchParams();
  if (!hasGoalsMap(hub?.id)) return <GoalsFlowPage />;
  return <Forward target={goalsRouteTarget(params)} />;
}

function Forward({ target }) {
  const router = useRouter();
  const link = useHubLink();
  const { rows, ready, loadError } = useGoalRows();
  const { goalId, owed } = target;
  // Only the check-in link has to wait for the goals to know where to go.
  const settled = !owed || ready || Boolean(loadError);
  const goals = rows.flatMap((r) => r.l2s);
  const id = goalId || (owed ? (goals.find((x) => x.status.owed) || goals[0])?.goal.id : null);
  useEffect(() => {
    if (settled) router.replace(link(id ? goalPath(id) : ""));
  }, [settled, id, router, link]);
  return (
    <PageContainer>
      <PageLoading title="Goals" label="Opening your goals" />
    </PageContainer>
  );
}
