"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Menu, X, Search } from "lucide-react";
import { LogoMark } from "./logo-mark";
import { ThemeToggle } from "./theme-toggle";
import { IconButton, PageWidth } from "@/components/ui";
import { AnalystActivator } from "@/features/analyst";
import { UserChip } from "@/features/auth";
import { NotificationBell } from "@/features/notifications";
import { CompanionIndicator } from "@/features/companion";
import { hasAgentHome, useActiveHub, HubSwitcher } from "@/features/hubs";
import { openCommandPalette } from "@/features/command-palette";
import { cn } from "@/lib/cn";
import { AgentHeader } from "./agent-header";
import { navItemsFor } from "./nav-items";

function NavPill({ href, label, active, className }) {
  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      className={cn(
        "whitespace-nowrap rounded-[var(--radius-pill)] px-4.5 py-2.5 text-[13.5px] font-semibold transition-colors",
        active ? "bg-ink text-ink-on" : "text-fg hover:bg-card",
        className,
      )}
    >
      {label}
    </Link>
  );
}

const MOBILE_NAV_ID = "mobile-nav-panel";

/** Hubs that open on the agent have the icon bar; the others have this row of tabs. */
export function Header() {
  const hub = useActiveHub();
  return hasAgentHome(hub?.id) ? <AgentHeader hub={hub} /> : <TabsHeader />;
}

function TabsHeader() {
  const pathname = usePathname();
  const hub = useActiveHub();
  // F10 — mobile nav. When the row would not fit, the nav collapses behind a hamburger;
  // the panel closes on any route change so a tap never strands it open.
  const [menuOpen, setMenuOpen] = useState(false);
  const menuButtonRef = useRef(null);
  useEffect(() => {
    setMenuOpen(false);
  }, [pathname]);
  // Escape closes the panel and puts focus back on the hamburger (only when
  // focus was in the panel or on the button — never yanked from elsewhere).
  useEffect(() => {
    if (!menuOpen) return undefined;
    const onKey = (e) => {
      if (e.key !== "Escape") return;
      const panel = document.getElementById(MOBILE_NAV_ID);
      const focusWasOurs =
        document.activeElement === menuButtonRef.current ||
        (panel && panel.contains(document.activeElement)) ||
        document.activeElement === document.body;
      setMenuOpen(false);
      if (focusWasOurs) menuButtonRef.current?.focus();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [menuOpen]);

  const hubPrefix = hub ? `/${hub.id}` : "";

  // Resolved once — the desktop row and the menu render the same list, so
  // slot visibility can never drift between the two.
  const navItems = navItemsFor(hub, pathname);

  // Manager and admin carry more pages than fit beside the logo on a small
  // laptop, so their row folds into the menu sooner.
  const wide = navItems.length > 5;
  // Dev and QA have five: tighter pills keep them in the room four took.
  const five = navItems.length === 5;

  return (
    <header className="sticky top-0 z-20 h-[72px] bg-bg">
      {/* Same gutter + max width as <PageContainer>, so the bar's content
          edges line up with every page's content edges. */}
      <PageWidth className="h-full" innerClassName="flex h-full items-center justify-between">
        <div className="flex min-w-0 items-center gap-3 lg:gap-5">
          {/* Hamburger — only below the width where the row fits. */}
          <IconButton
            ref={menuButtonRef}
            label={menuOpen ? "Close navigation" : "Open navigation"}
            aria-expanded={menuOpen}
            aria-controls={MOBILE_NAV_ID}
            onClick={() => setMenuOpen((o) => !o)}
            className={wide ? "xl:hidden" : "lg:hidden"}
          >
            {menuOpen ? <X size={18} /> : <Menu size={18} />}
          </IconButton>
          <Link
            href={hubPrefix || "/"}
            aria-label="eSpace Hubs home"
            className="flex min-w-0 items-center gap-2.5"
          >
            <LogoMark />
            {/* Name treatment from the brand kit: "eSpace" at 800, "Hubs"
                at 600 in muted. */}
            <span
              className={cn(
                "hidden shrink-0 whitespace-nowrap text-[17px] font-extrabold tracking-[-0.02em] text-fg sm:inline",
                // The mark stands alone at the widths where the full row
                // only just fits, instead of running under the switcher.
                navItems.length > 6 ? "xl:hidden min-[1400px]:inline" : !wide && "lg:hidden xl:inline",
              )}
            >
              eSpace <span className="font-semibold text-muted-fg">Hubs</span>
            </span>
          </Link>
          {/* Multi-hub users see a switcher chip here. Single-hub users
              see nothing (HubSwitcher self-hides when |hubs| <= 1). */}
          <div className="hidden md:block">
            <HubSwitcher />
          </div>
          <nav className={cn("hidden", wide ? "gap-0.5 xl:flex" : five ? "gap-0.5 lg:flex" : "gap-1 lg:flex")}>
            {navItems.map((item) => (
              <NavPill
                key={item.slot}
                href={item.href}
                label={item.label}
                active={item.active}
                className={five || navItems.length > 6 ? "px-3" : undefined}
              />
            ))}
          </nav>
        </div>
        <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
          <IconButton label="Open command palette" onClick={() => openCommandPalette()}>
            <Search size={16} />
          </IconButton>
          {/* Light/dark switch — persists to localStorage('espace-theme'),
              which the no-flash script in layout.jsx reads on first paint. */}
          <ThemeToggle />
          {/* Opens the analyst overlay. Analysis is the dev goal-classification
              feature, so gate it on the hub actually exposing the analyst
              surface (dev only). Hidden on phones — analysis is a desk
              journey; the header space isn't. */}
          {hub?.pages?.analyst ? (
            <div className="hidden sm:block">
              <AnalystActivator />
            </div>
          ) : null}
          {/* Companion-routing indicator — self-hides when the user has
              no companion. Engagement-agnostic; espace devs see nothing. */}
          <CompanionIndicator />
          {/* In-app inbox — manager grades (and, later, approvals). */}
          <NotificationBell />
          {/* Session-aware chip with logout dropdown. */}
          <UserChip />
        </div>
      </PageWidth>

      {/* Mobile nav panel — a plain vertical list under the bar. In-flow
          (not absolutely positioned) so it can never overlap content it
          doesn't push down; route changes close it via the effect above. */}
      {menuOpen ? (
        <nav
          id={MOBILE_NAV_ID}
          aria-label="Main navigation"
          className={cn(
            "flex flex-col gap-1 bg-bg px-4 pb-3 pt-1",
            wide ? "xl:hidden" : "lg:hidden",
          )}
        >
          <div className="pb-1 md:hidden">
            <HubSwitcher />
          </div>
          {navItems.map((item) => (
            <NavPill
              key={item.slot}
              href={item.href}
              label={item.label}
              active={item.active}
              className="w-full text-left"
            />
          ))}
        </nav>
      ) : null}
    </header>
  );
}
