"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Menu, MessageCircle, X, Search } from "lucide-react";
import { LogoMark } from "./logo-mark";
import { ThemeToggle } from "./theme-toggle";
import { Button, IconButton, PageWidth } from "@/components/ui";
import { AnalystActivator } from "@/features/analyst";
import { UserChip } from "@/features/auth";
import { NotificationBell } from "@/features/notifications";
import { CompanionIndicator } from "@/features/companion";
import { hasAgentHome, useActiveHub, HubSwitcher } from "@/features/hubs";
import { openCommandPalette } from "@/features/command-palette";
import { cn } from "@/lib/cn";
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

export function Header() {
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

  // Clicking elsewhere closes the agent hubs' menu, which floats over the page.
  const menuRef = useRef(null);
  useEffect(() => {
    if (!menuOpen) return undefined;
    const onDown = (e) => {
      if (menuRef.current && !menuRef.current.contains(e.target)) setMenuOpen(false);
    };
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, [menuOpen]);

  const hubPrefix = hub ? `/${hub.id}` : "";
  // Hubs that open on the agent keep their pages in the menu at every width.
  const agent = hasAgentHome(hub?.id);
  const onAgentHome = agent && pathname === hubPrefix;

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
          {/* Hamburger — on small screens, and at every width on agent hubs. */}
          <div ref={agent ? menuRef : undefined} className="relative">
            <IconButton
              ref={menuButtonRef}
              label={menuOpen ? "Close navigation" : "Open navigation"}
              aria-expanded={menuOpen}
              aria-controls={MOBILE_NAV_ID}
              onClick={() => setMenuOpen((o) => !o)}
              className={agent ? undefined : wide ? "xl:hidden" : "lg:hidden"}
            >
              {menuOpen ? <X size={18} /> : <Menu size={18} />}
            </IconButton>
            {agent && menuOpen ? (
              <nav
                id={MOBILE_NAV_ID}
                aria-label="Main navigation"
                className="absolute left-0 top-[calc(100%+10px)] flex max-h-[calc(100dvh-90px)] w-[260px] flex-col gap-0.5 overflow-y-auto rounded-[var(--radius-xl)] border border-line bg-card p-2"
                style={{ boxShadow: "var(--shadow-card)" }}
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
                    className={cn("text-left", !item.active && "hover:bg-card-alt")}
                  />
                ))}
              </nav>
            ) : null}
          </div>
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
                !agent && (navItems.length > 6 ? "xl:hidden min-[1400px]:inline" : !wide && "lg:hidden xl:inline"),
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
          {agent ? (
            onAgentHome ? null : (
              <Button as={Link} href={hubPrefix}>
                <MessageCircle size={15} aria-hidden="true" />
                Ask
              </Button>
            )
          ) : (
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
          )}
        </div>
        <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
          {/* The agent's own home is quiet: asking replaces searching. ⌘K still works. */}
          {onAgentHome ? null : (
            <IconButton label="Open command palette" onClick={() => openCommandPalette()}>
              <Search size={16} />
            </IconButton>
          )}
          {/* Light/dark switch — persists to localStorage('espace-theme'),
              which the no-flash script in layout.jsx reads on first paint. */}
          <ThemeToggle />
          {/* Opens the analyst overlay. Analysis is the dev goal-classification
              feature, so gate it on the hub actually exposing the analyst
              surface (dev only). Hidden on phones — analysis is a desk
              journey; the header space isn't. */}
          {hub?.pages?.analyst && !onAgentHome ? (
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
      {menuOpen && !agent ? (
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
