"use client";

/**
 * Hub home. Hubs that open on the agent (features/hubs/agent-home.js) have a
 * home of their own under its logo; the others show their dashboard, picked
 * from hubs/dashboard-registry.jsx:
 *
 *   /dev           → GoalsMapHome (the goals around the logo)
 *   /manager       → AgentHome (the conversation as a page)
 *                    both have their dashboard at /[hub]/overview
 *   /admin         → AdminDashboard (Overview)
 *   /qa            → QaDashboard
 *   /<new>         → DefaultDashboardPlaceholder until the registry maps it
 *
 * HubProvider in app/[hub]/layout.jsx has already validated the slug
 * and applied the hub theme, so by the time we render here the hub
 * is guaranteed non-null (we use useActiveHubStrict to assert that).
 */

import { useEffect } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { AppShell } from "@/components/shell/app-shell";
import { AgentHome } from "@/features/agent";
import { GoalsMapHome } from "@/features/goals-flow";
import { hasAgentHome, overviewPath, useActiveHubStrict } from "@/features/hubs";
import { getDashboardComponent } from "@/hubs/dashboard-registry";

// The dashboards read the query string via useSearchParams, so Next.js must
// not attempt to statically prerender this route.
export const dynamic = "force-dynamic";

/** An agent hub without an entry opens on the conversation. */
const AGENT_HOMES = { dev: GoalsMapHome, manager: AgentHome };

export default function HubHomeRoute() {
  const hub = useActiveHubStrict();
  const router = useRouter();
  const agent = hasAgentHome(hub.id);
  // Only the dashboard takes a query string here, so an old link to it goes there.
  const query = useSearchParams().toString();
  const moved = agent && query ? `/${hub.id}${overviewPath(hub.id)}?${query}` : null;
  useEffect(() => {
    if (moved) router.replace(moved);
  }, [moved, router]);
  if (moved) return null;

  const Home = agent ? (AGENT_HOMES[hub.id] ?? AgentHome) : getDashboardComponent(hub.id);
  return (
    <AppShell hideFooter quiet={agent}>
      <Home />
    </AppShell>
  );
}
