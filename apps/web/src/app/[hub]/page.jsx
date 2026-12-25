import { pageName } from "@/components/shell/page-names";
import { hasAgentHome } from "@/features/hubs";
import { HubHomeRoute } from "./hub-home-route";

// The dashboards read the query string via useSearchParams, so Next.js must
// not attempt to statically prerender this route.
export const dynamic = "force-dynamic";

/** Where the home is the dashboard itself, it goes by the dashboard's name. */
export async function generateMetadata({ params }) {
  const { hub } = await params;
  return { title: pageName(hasAgentHome(hub) ? "home" : "dashboard", hub) };
}

export default function Page() {
  return <HubHomeRoute />;
}
