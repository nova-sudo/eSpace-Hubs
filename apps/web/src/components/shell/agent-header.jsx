"use client";

/**
 * The top of the hubs that open on the agent: the name, which leads Home, the
 * hubs, the bell and account, and the menu with everything that has no icon in
 * the bar at the bottom (agent-bar.jsx). There is no strip behind them: each
 * floats on the dotted ground, and what scrolls fades out before it reaches
 * them (`.ground-edges`, globals.css).
 */

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Ellipsis, Search, X } from "lucide-react";
import { IconButton } from "@/components/ui";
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

const MENU_ID = "shell-menu";
/** What stands on the ground by itself. */
const FLOATS = "h-11 w-11 shadow-[var(--shadow-card)]";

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
        className={cn("relative", FLOATS)}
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
          <div className="lg:hidden">
            <HubSwitcher spread />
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
  const leave = useLeavePage();
  const { menu } = agentNavFor(searchPagesFor(hub, going.href ?? pathname), hub.id);

  return (
    <>
      <div aria-hidden="true" className="ground-edges no-print" />
      <header className="no-print pointer-events-none sticky top-0 z-20 flex h-[var(--header-height)] items-center justify-between gap-2 px-4 sm:px-7 [&>*]:pointer-events-auto">
        <div className="flex min-w-0 items-center gap-4">
          <Link
            href={`/${hub.id}`}
            aria-label="eSpace Hubs home"
            onClick={(e) => leave(e, `/${hub.id}`)}
            className="inline-flex min-h-[44px] items-center gap-[0.3em] whitespace-nowrap text-[17px] font-extrabold tracking-[-0.02em] text-fg"
          >
            eSpace <span className="font-semibold text-muted-fg">Hubs</span>
          </Link>
          {/* Shows only to people with more than one hub. */}
          <div className="hidden lg:block">
            <HubSwitcher />
          </div>
        </div>
        <div className="flex items-center justify-end gap-1.5 sm:gap-2">
          <ShellMenu hub={hub} items={menu} onLeave={leave} />
          <div className="[&>div>button]:h-11 [&>div>button]:w-11 [&>div>button]:rounded-full [&>div>button]:shadow-[var(--shadow-card)]">
            <NotificationBell />
          </div>
          {/* The initials only; the name is in the menu they open. */}
          <div className="hidden sm:block [&>button]:h-11 [&>button]:shadow-[var(--shadow-card)] [&>button>span]:hidden">
            <UserChip />
          </div>
        </div>
      </header>
    </>
  );
}
