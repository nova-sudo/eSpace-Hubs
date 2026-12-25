"use client";

/**
 * What `/[hub]/goals` is, per hub.
 *
 * On a hub whose home is the goals map, the map lives at the hub's root, so
 * this address keeps the two views the map can't draw (`?view=timeline`,
 * `?view=board`, the one it opens on) and forwards everything older links point at:
 *   ?goal=<id>      → that goal's page
 *   ?from=checkin   → the first goal that owes a period
 *   ?view=map       → home
 * Any other hub (QA) keeps the Goals page as it was.
 */

import { useEffect } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { PageContainer, PageLoading } from "@/components/ui";
import { hasAgentHome, useActiveHub, useHubLink } from "@/features/hubs";
import { GoalsFlowPage } from "./goals-flow-page";
import { goalsRouteTarget } from "./goals-route-target";
import { goalPath, useGoalRows } from "./use-goal-rows";

export function GoalsRoute() {
  const hub = useActiveHub();
  const params = useSearchParams();
  if (!hasAgentHome(hub?.id)) return <GoalsFlowPage />;
  const target = goalsRouteTarget(params);
  if (target.view) return <GoalsFlowPage mapView={target.view} />;
  return <Forward target={target} />;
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
