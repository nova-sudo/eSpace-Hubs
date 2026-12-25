"use client";

/**
 * The bar at the bottom of every page of a hub with the agent: the everyday
 * pages as round icons, two on each side of the agent's box, which stands in
 * the exact middle. An icon shows its name above it while it is pointed at or
 * focused, and the current page is an ink circle. Mounted by
 * agent-presence.jsx, above the pages, so it stands still while they change.
 *
 * Its size and every place in it follow from the few numbers on `.agent-stage`
 * (globals.css), which are what moves.
 */

import Link from "next/link";
import { usePathname } from "next/navigation";
import { AlignLeft, BadgeCheck, ChartNoAxesColumn, Clock, FileText, Send, Share2, Star, Target, Users, Workflow } from "lucide-react";
import { useActiveHub } from "@/features/hubs";
import { agentNavFor } from "./agent-nav";
import { useGoing, useLeavePage } from "./leave-page";
import { searchPagesFor } from "./nav-items";

const ICONS = {
  goals: Workflow,
  plan: AlignLeft,
  evidence: Star,
  snapshots: Clock,
  dashboard: ChartNoAxesColumn,
  approvals: BadgeCheck,
  delegated: Send,
  tierpolicies: Target,
  sharedgoals: Share2,
};

/** The manager's dashboard is the team. */
const HUB_ICONS = { manager: { dashboard: Users } };

export function AgentBar({ children }) {
  const hub = useActiveHub();
  const pathname = usePathname();
  const going = useGoing();
  const leave = useLeavePage();
  // Light the icon that was pressed at once, not when its page arrives.
  const { bar } = agentNavFor(searchPagesFor(hub, going.href ?? pathname), hub.id);
  return (
    <div className="agent-bar">
      <nav aria-label="Main navigation">
        {bar.map((item) => {
          const Icon = HUB_ICONS[hub.id]?.[item.slot] ?? ICONS[item.slot] ?? FileText;
          return (
            <Link
              key={item.slot}
              href={item.href}
              aria-label={item.label}
              aria-current={item.active ? "page" : undefined}
              onClick={(e) => leave(e, item.href)}
              className="agent-page"
              style={{ "--side": item.side, "--step": item.step }}
            >
              <Icon size={19} strokeWidth={1.9} aria-hidden="true" />
              <span aria-hidden="true">{item.label}</span>
            </Link>
          );
        })}
      </nav>
      {children}
    </div>
  );
}
