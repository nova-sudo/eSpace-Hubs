"use client";

/**
 * The top bar of the hubs that open on the agent: the name, the pages as round
 * icons in one white pill (the current one in ink, with its name; the others
 * show theirs on hover and focus), and the
 * bell and account. Everything else the header offers is in the menu between
 * them. The bar lets the loading aurora through.
 */

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  AlignLeft,
  BadgeCheck,
  Bell,
  ChartNoAxesColumn,
  Clock,
  Ellipsis,
  FileText,
  House,
  MessageSquare,
  Search,
  Send,
  Settings,
  Share2,
  Star,
  Target,
  Users,
  Workflow,
  X,
} from "lucide-react";
import { IconButton, PageWidth, useReportedPageStatus } from "@/components/ui";
import { AnalystActivator } from "@/features/analyst";
import { UserChip } from "@/features/auth";
import { openCommandPalette } from "@/features/command-palette";
import { CompanionIndicator, useApiOrigin } from "@/features/companion";
import { HubSwitcher } from "@/features/hubs";
import { NotificationBell } from "@/features/notifications";
import { cn } from "@/lib/cn";
import { agentNavFor } from "./agent-nav";
import { useGoing, useLeavePage } from "./leave-page";
import { searchPagesFor } from "./nav-items";
import { ThemeToggle } from "./theme-toggle";

const ICONS = {
  home: House,
  goals: Workflow,
  plan: AlignLeft,
  evidence: Star,
  snapshots: Clock,
  dashboard: ChartNoAxesColumn,
  approvals: BadgeCheck,
  delegated: Send,
  tierpolicies: Target,
  sharedgoals: Share2,
  reviews: MessageSquare,
  settings: Settings,
  notifications: Bell,
};

/** The manager's dashboard is the team. */
const HUB_ICONS = { manager: { dashboard: Users } };

const MENU_ID = "shell-menu";

/** The name of an icon-only page, under it while it is pointed at or focused. The link itself is named for screen readers. */
function IconName({ children }) {
  return (
    <span
      aria-hidden="true"
      className="pointer-events-none absolute left-1/2 top-[calc(100%+8px)] z-10 -translate-x-1/2 rounded-full bg-ink px-2.5 py-1 text-[12px] font-semibold text-ink-on opacity-0 transition-opacity duration-150 group-hover:opacity-100 group-focus-visible:opacity-100"
    >
      {children}
    </span>
  );
}

function BarLink({ hubId, item, onLeave }) {
  const Icon = HUB_ICONS[hubId]?.[item.slot] ?? ICONS[item.slot] ?? FileText;
  return (
    <Link
      href={item.href}
      aria-label={item.label}
      aria-current={item.active ? "page" : undefined}
      onClick={(e) => onLeave(e, item.href)}
      className={cn(
        "group relative h-11 min-w-11 items-center justify-center gap-2 whitespace-nowrap rounded-full text-[14px] font-bold transition-[background,color,scale] active:scale-95 sm:h-12 sm:min-w-12",
        item.folds && !item.active ? "hidden lg:inline-flex" : "inline-flex",
        item.active ? "bg-ink text-ink-on sm:pl-3.5 sm:pr-4.5" : "bg-card-alt text-fg hover:bg-track",
      )}
    >
      <Icon size={18} strokeWidth={1.9} aria-hidden="true" className="shrink-0" />
      {item.active ? <span className="hidden sm:inline">{item.label}</span> : <IconName>{item.label}</IconName>}
    </Link>
  );
}

function ShellMenu({ hub, items, onLeave }) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const root = useRef(null);
  const button = useRef(null);
  const { source, staleHostname } = useApiOrigin();
  const companionOff = source === "bundled" && Boolean(staleHostname);

  useEffect(() => setOpen(false), [pathname]);
  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e) => {
      if (!root.current?.contains(e.target)) setOpen(false);
    };
    // A menu inside this one (hub, account) takes the first Escape for itself.
    const onKey = (e) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      const ours = root.current?.contains(document.activeElement) || document.activeElement === document.body;
      setOpen(false);
      if (ours) button.current?.focus();
    };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  // What opens over the page takes the menu it was pressed in away, and gives
  // the focus back to what had it: the menu's button, which stays.
  const foldForDialog = () => {
    setOpen(false);
    button.current?.focus();
  };

  return (
    <div ref={root} className="relative">
      <IconButton
        ref={button}
        label={open ? "Close menu" : companionOff ? "Open menu, companion offline" : "Open menu"}
        aria-expanded={open}
        aria-controls={open ? MENU_ID : undefined}
        onClick={() => setOpen((o) => !o)}
        className="relative h-11 w-11"
      >
        {open ? <X size={18} /> : <Ellipsis size={18} />}
        {companionOff ? (
          <span aria-hidden="true" className="absolute right-2 top-2 h-[7px] w-[7px] rounded-full bg-lemon-text" />
        ) : null}
      </IconButton>
      {open ? (
        <div
          id={MENU_ID}
          className="absolute right-0 top-[calc(100%+10px)] flex max-h-[calc(100dvh-90px)] w-[264px] flex-col gap-1 overflow-y-auto rounded-[var(--radius-xl)] bg-card p-2"
          style={{ boxShadow: "var(--shadow-float)" }}
        >
          <div className="sm:hidden [&>button]:bg-card-alt">
            <UserChip />
          </div>
          <div className="xl:hidden [&>button]:bg-card-alt">
            <HubSwitcher />
          </div>
          <nav aria-label="More pages" className="flex flex-col gap-0.5">
            {items.map((item) => (
              <Link
                key={item.slot}
                href={item.href}
                aria-current={item.active ? "page" : undefined}
                onClick={(e) => {
                  setOpen(false);
                  onLeave(e, item.href);
                }}
                className={cn(
                  "flex min-h-11 items-center rounded-[var(--radius-lg)] px-3.5 text-[13.5px] font-semibold transition-colors",
                  item.folds && "lg:hidden",
                  item.active ? "bg-ink text-ink-on" : "text-fg hover:bg-card-alt",
                )}
              >
                {item.label}
              </Link>
            ))}
          </nav>
          <div className="flex flex-wrap items-center gap-1.5 border-t border-line px-1.5 pb-1 pt-2">
            <IconButton
              label="Search"
              onCard
              onClick={() => {
                foldForDialog();
                openCommandPalette();
              }}
            >
              <Search size={16} />
            </IconButton>
            <div className="[&>button]:bg-card-alt">
              <ThemeToggle />
            </div>
            {hub.pages?.analyst ? (
              <div onClick={foldForDialog}>
                <AnalystActivator />
              </div>
            ) : null}
            <CompanionIndicator />
          </div>
        </div>
      ) : null}
    </div>
  );
}

export function AgentHeader({ hub }) {
  const pathname = usePathname();
  const going = useGoing();
  const loading = useReportedPageStatus() === "loading";
  const leave = useLeavePage();
  // Light the icon that was pressed at once, not when its page arrives.
  const { bar, menu } = agentNavFor(searchPagesFor(hub, going.href ?? pathname), hub.id);

  return (
    <header className={cn("no-print sticky top-0 z-20 h-[var(--header-height)] transition-colors", loading ? "bg-transparent" : "bg-bg")}>
      <PageWidth
        className="h-full"
        innerClassName="grid h-full grid-cols-[auto_1fr] items-center gap-2 md:grid-cols-[1fr_auto_1fr] md:gap-4"
      >
        <div className="hidden min-w-0 items-center gap-4 md:flex">
          <Link
            href={`/${hub.id}`}
            aria-label="eSpace Hubs home"
            onClick={(e) => leave(e, `/${hub.id}`)}
            className="whitespace-nowrap text-[17px] font-extrabold tracking-[-0.02em] text-fg"
          >
            eSpace <span className="font-semibold text-muted-fg">Hubs</span>
          </Link>
          {/* Shows only to people with more than one hub. */}
          <div className="hidden xl:block">
            <HubSwitcher />
          </div>
        </div>
        <nav
          aria-label="Main navigation"
          className="flex w-max items-center gap-0.5 rounded-full bg-card p-1 sm:gap-1.5 sm:p-1.5"
          style={{ boxShadow: "var(--shadow-card)" }}
        >
          {bar.map((item) => (
            <BarLink key={item.slot} hubId={hub.id} item={item} onLeave={leave} />
          ))}
        </nav>
        <div className="flex items-center justify-end gap-1.5 sm:gap-2">
          <ShellMenu hub={hub} items={menu} onLeave={leave} />
          <div className="[&>div>button]:h-11 [&>div>button]:w-11">
            <NotificationBell />
          </div>
          {/* The initials only; the name is in the menu they open. */}
          <div className="hidden sm:block [&>button]:h-11 [&>button>span]:hidden">
            <UserChip />
          </div>
        </div>
      </PageWidth>
    </header>
  );
}
