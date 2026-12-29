"use client";

/** The hub's dashboard, on hubs whose home is the agent. Elsewhere it is the home itself. */

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { AppShell } from "@/components/shell/app-shell";
import { PinnedViews } from "@/features/agent";
import { hasAgentHome, useActiveHubStrict } from "@/features/hubs";
import { getDashboardComponent } from "@/hubs/dashboard-registry";

// The dashboards read the query string; see ../page.jsx.
export const dynamic = "force-dynamic";

export default function HubOverviewRoute() {
  const hub = useActiveHubStrict();
  const router = useRouter();
  const here = hasAgentHome(hub.id);
  useEffect(() => {
    if (!here) router.replace(`/${hub.id}`);
  }, [here, hub.id, router]);
  if (!here) return null;

  const Dashboard = getDashboardComponent(hub.id);
  return (
    <AppShell hideFooter>
      <Dashboard pinned={<PinnedViews />} />
    </AppShell>
  );
}
