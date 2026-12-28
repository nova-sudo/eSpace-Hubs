/**
 * Command registry for the palette.
 *
 * `buildCommands(ctx)` returns a flat array of command descriptors:
 *   {
 *     id:        string                       // stable for React keys
 *     category:  string                       // shown as a section header
 *     label:     string                       // primary text
 *     sub?:      string                       // muted secondary text
 *     keywords?: string[]                     // boost search recall
 *     shortcut?: string[]                     // optional kbd hints
 *     run:       () => void                   // fired on enter / click
 *   }
 *
 * Adding a new command is a one-line entry — most categories are arrays
 * derived from existing data (e.g. sections).
 */

import { leaveThen } from "@/lib/leave-guard";

/** Other words people type for a page. Its name is the navigation's (shell/page-names.js). */
const PAGE_KEYWORDS = {
  home: ["home", "main", "map", "goals", "objectives", "tracking"],
  dashboard: ["dashboard", "metrics", "performance"],
  goals: ["objectives", "tracking", "map", "board", "timeline"],
  plan: ["completion", "actions", "tier", "target", "todo", "next"],
  evidence: ["export", "review", "packet", "markdown", "pdf"],
  settings: ["integrations", "tokens", "account", "import"],
  reviews: ["pr", "ttfr", "comments"],
  snapshots: ["history", "weekly", "trend"],
  sharedgoals: ["shared", "assigned", "team", "manager", "analytics"],
  notifications: ["inbox", "bell", "messages"],
};

/**
 * Each section node carries `data-section-id`; we read those directly so
 * the palette stays in sync with whatever sections are mounted (no risk
 * of drift if a section is added without updating the palette).
 *
 * Labels are the page's own section headings — no numbering (a retired
 * idiom, and the numbers never appeared on the page).
 */
const SECTION_LABELS = {
  // Overview
  "sec-summary": { label: "Year so far" },
  "sec-focus": { label: "Needs you first" },
  "sec-objectives": { label: "All objectives" },
  // Legacy performance dashboard
  "sec-overview": { label: "Overview" },
  "sec-review-timing": { label: "Review timing" },
  "sec-glance": { label: "At a glance" },
  "sec-trend": { label: "Trends" },
  // Goals tab
  "sec-goals": { label: "Performance goals" },
  "sec-goal-tracking": { label: "Goal tracking" },
};

function listSections() {
  if (typeof document === "undefined") return [];
  const nodes = Array.from(document.querySelectorAll("[data-section-id]"));
  return nodes
    .map((node) => {
      const id = node.dataset.sectionId;
      const meta = SECTION_LABELS[id] || { label: id };
      return { id, node, ...meta };
    })
    // DOM order — querySelectorAll already returns it.
    .filter(Boolean);
}

function scrollToSectionId(id) {
  if (typeof document === "undefined") return;
  const node = document.querySelector(`[data-section-id="${id}"]`);
  if (node?.scrollIntoView) {
    node.scrollIntoView({ behavior: "smooth", block: "start" });
  }
}

export function buildCommands(ctx) {
  const {
    pathname,
    router,
    snapshotNow,
    snapshotReady = true,
    link,
    toast,
    pages,
    // Every page of the hub: `{ slot, label, href }`.
    navPages = [],
    // Path of the hub's dashboard: "" or, where the hub opens on the agent, "/overview".
    overview = "",
  } = ctx;
  const say = toast || { success() {}, error() {} };
  const cmds = [];

  // ── Navigation ─────────────────────────────────────────────────────
  // The hub's own pages, as navigation names them; the open one is left out.
  navPages.forEach((page) => {
    if (page.href === pathname) return;
    cmds.push({
      id: `nav:${page.slot}`,
      category: "Go to",
      label: page.label,
      keywords: PAGE_KEYWORDS[page.slot],
      run: () => leaveThen(() => router.push(page.href)),
    });
  });

  // ── Tab sections (only when on Overview or Goals — they own the
  //    scroll-shell and have data-section-id elements in the DOM).
  //    pathname is now hub-prefixed (e.g. /dev or /dev/goals); compare
  //    against the resolved link() targets.
  const dashboardPath = link ? link(overview) : "/";
  const goalsPath = `${link ? link("") : ""}/goals`;
  if (pathname === dashboardPath || pathname?.startsWith(goalsPath)) {
    const sections = listSections();
    sections.forEach((s, i) => {
      cmds.push({
        id: `section:${s.id}`,
        category: "Jump to section",
        label: s.label,
        sub: `press ${i + 1}`,
        keywords: [s.id, s.label.toLowerCase()],
        shortcut: [String(i + 1)],
        run: () => scrollToSectionId(s.id),
      });
    });
  }

  // ── One-shot actions ───────────────────────────────────────────────
  // Skipped (not just disabled) until the snapshot store has hydrated —
  // capturing before that races the first load and can overwrite a week.
  if (snapshotReady && typeof snapshotNow === "function" && (!pages || pages.snapshots)) {
    cmds.push({
      id: "action:snapshot-now",
      category: "Actions",
      label: "Snapshot now",
      sub: "freeze this week's metrics",
      keywords: ["capture", "save", "weekly"],
      run: async () => {
        // The hook is moving to a `{ ok, error }` result; a legacy
        // undefined resolve still counts as success (the store rolled back
        // + logged if it wasn't).
        let r;
        try {
          r = await snapshotNow("");
        } catch (err) {
          say.error("Couldn't save the snapshot", { description: err?.message });
          return;
        }
        if (r && r.ok === false) {
          say.error("Couldn't save the snapshot", {
            description: r.error?.message || "Try again in a moment.",
          });
        } else if (r && r.ok === true) {
          say.success("Snapshot saved");
        }
      },
    });
  }

  if (!pages || pages.evidence) cmds.push({
    id: "action:open-evidence-compile",
    category: "Actions",
    label: "Compile evidence review",
    sub: "open the builder, export .pdf or .md",
    keywords: ["pdf", "export", "compile", "review", "evidence"],
    run: () =>
      leaveThen(() => router.push(link ? link("/evidence?view=compile") : "/evidence?view=compile")),
  });

  // ── Shortcuts cheatsheet (informational) ───────────────────────────
  const cheatsheet = [
    { keys: ["⌘", "K"], desc: "Open this palette" },
    { keys: ["?"], desc: "Open this palette to shortcuts" },
    { keys: ["1", "…", "9"], desc: "Jump to section N (on Overview or Goals)" },
    { keys: ["j"], desc: "Next section (on Overview or Goals)" },
    { keys: ["k"], desc: "Previous section (on Overview or Goals)" },
    { keys: ["g", "p"], desc: "Go home" },
    { keys: ["g", "d"], desc: "Go to Overview" },
    { keys: ["g", "g"], desc: "Go to Goals" },
    { keys: ["g", "e"], desc: "Go to Evidence" },
    { keys: ["g", "t"], desc: "Go to Settings" },
    { keys: ["g", "r"], desc: "Go to Reviews log" },
    { keys: ["g", "s"], desc: "Go to Snapshots" },
    { keys: ["esc"], desc: "Close palette / overlay" },
  ];
  cheatsheet.forEach((s, i) => {
    cmds.push({
      id: `shortcut:${i}`,
      category: "Shortcuts",
      label: s.desc,
      shortcut: s.keys,
      keywords: ["help", "shortcuts", "keyboard"],
      // Selecting a shortcut just closes the palette (palette closes after
      // any run); the shortcut label is informational. No-op `run`.
      run: () => {},
    });
  });

  return cmds;
}
