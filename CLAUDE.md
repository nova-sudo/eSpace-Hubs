# eSpace Dev Hub — engineering guide

> Personal performance dashboard + evidence tracker for eSpace engineers.
> Pulls live data from Jira, self-hosted GitLab and GitHub into one bento grid.
> This file is the canonical reference for _where things go_ and _why_.

## Stack

- **Next.js 16** App Router, JSX (no TS).
- **Tailwind v4** CSS-variables-first. Tokens in `src/app/globals.css`.
- **Design system v2 ("Zinc"):** `docs/design-system-v2.md` is the contract.
  One sans (Manrope) for everything, JetBrains Mono only for codes/hashes, one
  brand color (ink), five pastel tints (mint/sky/lav/peach/lemon) that carry
  state, borderless 20px cards on a cool grey canvas. Fonts load via a
  `<link>` in `app/layout.jsx`. A guard test (`src/design-system-guard.test.js`)
  fails the build on the retired idioms (dot font, dither, dashed borders,
  inline fontFamily, raw hex).
- **SWR** for all remote data. No React Query.
- **Recharts** for the snapshot trend chart only; other charts are hand-rolled SVG
  (sparkline, bars) recolored from tokens only.
- **Framer Motion** reserved for interaction polish — not required for correctness.
- **sonner** for toasts.

## Monorepo

Three deployable units share this repo:

| Package | Purpose |
|---|---|
| `apps/web` | Next.js 16 frontend — the dashboard, evidence, settings, and all user-facing pages. |
| `apps/api` | Node/Express REST API — auth, AI classification, grading, snapshots, hub management. |
| `packages/api-contracts` | Shared request/response type shapes — keeps the web ↔ api contract explicit. |
| `packages/shared` | Pure utilities shared across both apps (no framework deps). |

`apps/web` is the primary working surface for UI work. `apps/api` owns server-side logic.
Cross-package imports flow **web → api-contracts ← api** and nothing else (web never imports api).

## Architectural shape

The code is **feature-based**, not type-based. Each user-facing surface is a
self-contained slice under `src/features/`. The app/ directory is a thin
routing layer and should stay that way.

### Feature categories (apps/web)

Features in `src/features/` fall into three categories. The category determines
what a feature is allowed to import from.

**Product surfaces** — own a page, render tiles, orchestrate user journeys:

| Feature | Route |
|---|---|
| `agent` | the dock behind the shell's logo on every dev and manager page (type or speak, the agent rearranges the page around the answer); the whole of `/manager` |
| `intelligence` | `/dev/overview` (Goal Intelligence Hub — the Dev dashboard) |
| `goals-flow` | the dev home, which is the page of goals (`/dev/goals` only forwards to it and to `/goals/<id>`; QA, without the map, keeps a Goals page at `/qa/goals`): first steps, This week, the goals map over the whole window, with automatic goals folded. `use-home-todo.js` reads the plan's due actions through `completion-plan`'s barrel, the one accepted surface-to-surface import |
| `completion-plan` | `/[hub]/plan` (the Goal Completion Plan; same plan as the chat's; dates are edited on the cards) |
| `goals` | goals editor / import / past cycles (mounted in Settings → Onboarding). `goals-page/` is the pre-cutover two-section page — kept, no longer routed. |
| `evidence` | `/[hub]/evidence` |
| `settings` | `/[hub]/settings` |
| `pr-reviews` | `/[hub]/reviews` |
| `snapshots` | `/[hub]/snapshots` (also a shared domain — the store) |
| `onboarding` | `/onboarding` |
| `chat` | overlay |

Hub-specific pages (manager / admin / qa surfaces) live under `src/hubs/<hub>/`,
not `src/features/`. The legacy perf dashboard (`features/dashboard`) and the
check-in slice are gone; `/[hub]/checkin` only redirects old bookmarks.

**Shared domains** — cross-cutting data, hooks, or logic consumed by many surfaces:

`auth` · `hubs` · `integrations` · `goal-specs` · `goal-inputs` · `goal-context`
· `goal-tiers` · `goal-locks` · `goal-claims` · `goal-widgets` · `goal-editors` · `snapshots`
· `grading` · `notifications` · `date-range` · `assigned-goals` · `review-packet` · `github-links`

**Platform utilities** — infrastructure helpers with no page of their own:

`analyst` · `command-palette` · `companion` · `migrate` · `prefs`

Import rules by category:

- ✅ Product surface → shared domain (barrel only, never deep path)
- ✅ Product surface → platform utility (barrel only)
- ✅ Shared domain → other shared domain (barrel only)
- ✅ Any feature → `components/ui`, `components/shell`, `lib/*`
- ❌ Shared domain → product surface
- ❌ Platform utility → product surface or shared domain (except `analyst` → `prefs`)
- ❌ Any deep cross-feature path — the architecture-boundaries test enforces this

```
apps/web/src/
├── app/                              # Next.js App Router — thin.
│   ├── layout.jsx                    # Fonts, no-flash theme script, <Toaster>
│   ├── page.jsx                      # → <RootGate /> (signed-out → /login, else hub redirect)
│   ├── [hub]/                        # Every product page is hub-prefixed
│   │   ├── page.jsx                  # dev → GoalsMapHome · manager → AgentHome · admin/qa → Overview
│   │   ├── overview/                 # the dashboard on agent hubs: dev → Intelligence · manager → Team
│   │   ├── hub-home-route.jsx        # picks the hub's home
│   │   ├── goals/ (QA's Goals page; forwards on dev) · goals/[goalId]/ (one goal) · plan/ · goals-v2/ (redirect) · evidence/ · snapshots/ · reviews/ · settings/
│   │   ├── employees/ · delegated/ · approvals/ · tier-policies/   # manager
│   │   ├── users/ · audit/ · hub-config/                            # admin
│   │   └── checkin/                  # redirect only (retired slice)
│   ├── onboarding/ · login/ · oauth/github/
│   └── globals.css                   # Design tokens + Tailwind theme mapping
├── pages/api/v1/[...path].ts         # API catch-all (bundled topology / companion routing)
│
├── components/
│   ├── ui/                           # Presentational primitives. No logic.
│   │   ├── button.jsx                # The ONE button — all CTAs use it
│   │   ├── input.jsx                 # Input + Field
│   │   ├── use-focus-trap.js         # Dialog focus trap
│   │   ├── bento-tile · card · page-header · section · stat · select · checkbox
│   │   ├── badge · label · segmented-control · filter-chip · insight-row · fill-strip · icon-button
│   │   ├── sparkline · line-spark · bars · loader …
│   │   └── index.js                  # Barrel — always import from here
│   └── shell/                        # Header (tabs; on agent hubs agent-header.jsx: name, hubs, menu, bell and account, each floating on the dotted ground), agent-bar.jsx (the bar at the bottom: page icons around the agent's box), agent-presence.jsx (that bar, the box and the logo, mounted by [hub]/layout), logo-path.js (where the logo will be while it moves), agent-pieces.jsx (which component draws which piece, and the pieces on top of a page that can't rearrange), agent-page-notes.jsx (the notes on every page but Home), page-names.js (each page's one name, for the header, menu and browser title), tracker-refresh.jsx (keeps readings and grades current while no page shows their trackers), skip-to-agent.jsx, leave-page.js, nav-items.js, footer, app-shell
│
├── hubs/                             # Hub-specific pages (NOT features)
│   ├── dev/ · manager/ · admin/ · qa/
│   └── dashboard-registry.jsx        # slot → component
│
├── features/                         # Domain slices — see "Feature categories"
│   ├── agent/                        # The agent: dock and full page, prompt + voice, AG-UI conversation, card host, generated views
│   ├── intelligence/                 # Dev dashboard: focus hero, health grid, action queue
│   ├── goals/                        # Goals editor, import, past cycles, goals-page/ (unrouted)
│   ├── goals-flow/                   # Home on dev (the goals map), one goal's page, QA's Goals page
│   ├── completion-plan/              # The Plan page (/plan) — view picker, editor (rules in plan-editor.js), timeline (rows in plan-timeline.js, folded around the agent's answer by plan-fold.js)
│   ├── evidence/                     # Evidence board, document builder, .md/.pdf export, pdf/
│   ├── snapshots/                    # Store + page + capture-readings (per-goal readings) + compliance summary
│   ├── goal-specs/ · goal-inputs/ · goal-context/ · goal-locks/ · goal-tiers/ · goal-claims/
│   ├── goal-widgets/                 # Widget resolver, data-sources/use-data-source (provenance), cadence stepper, plan-editor/ (cycle + per-window map)
│   ├── goal-editors/ · grading/ · notifications/ · date-range/
│   ├── integrations/                 # Provider layer: api-clients/, hooks/ (SWR), metrics/ (pure), refresh.js
│   ├── analyst/ · command-palette/ · companion/ · migrate/ · prefs/
│   ├── auth/ · hubs/ · onboarding/ · settings/ · pr-reviews/ · chat/
│   └── architecture-boundaries.test.js  # Enforces barrel-only cross-feature imports
│
└── lib/                              # Framework-agnostic helpers.
    ├── api-client.js                 # fetch wrapper: 401 redirect, companion-offline toast
    ├── agent-changes.js              # the agent saved something: stores and SWR keys that may be out of date load again
    ├── leave-guard.js                # leaveThen(go): code that navigates asks first when a page has unsaved work
    ├── fly-out.js                    # flyParts: Home's `data-fly` parts fly out of (or back into) the agent's logo; riseIn / fadeOut for every other page
    ├── agent-presence.js             # what the page tells that logo: loading, error, rest
    ├── arrangement.js                # the place a page gives the agent, and what it has there: goals in focus, plan actions, pieces, a move waiting for Keep
    ├── travel.js                     # cards slide from where they stood when a page rearranges
    ├── cn.js · date.js (weekNumber, dueStatus, …) · fmt.js · regex.js (hasJiraKey)
    └── oauth-pkce.js

apps/api/src/
├── modules/<name>/{routes,controller,schemas}.ts   # one Express module per resource
│   ├── agent/                        # The home page's agent: AG-UI over SSE, tools = the MCP server's, in process
│   ├── goal-evidence/                # GridFS evidence files (the app's 2nd multipart route)
│   └── my-reports/                   # a lead's own reports — authorised by the managerId link alone
├── scheduler/                        # Hourly jobs: nudges, digest, weekly snapshots (idempotent via scheduler_stamps)
├── middleware/                       # session, require-auth/-capability/-role, companion-proxy, rate-limit
├── lib/                              # email, notifications, audit, goal-tier-policies, companion-routing …
└── db/                               # collections.ts (accessors + indexes), schemas/ ($jsonSchema validators), types.ts
```

The marketing landing page was removed with design system v2; `/` sends a
signed-out visitor to `/login`.

## Rules of the road

### 1. Features are the boundary

A feature slice owns its page, its components, its hooks, and its local store.
Don't cross-import `features/evidence` from `features/goals-flow`; if something
is shared, it lives in `features/integrations` (data) or `components/ui`
(presentation).

Imports allowed (see Feature categories above for the full matrix):

- ✅ `features/x` → `components/ui`, `components/shell`, `lib/*`
- ✅ `features/x` → its own subfolders
- ✅ product surface → shared domain or platform utility (barrel import only)
- ✅ shared domain → other shared domain (barrel import only)
- ❌ Any deep cross-feature import not in the `allowedDeepImports` list in
  `src/features/architecture-boundaries.test.js`

### 2. Three-layer discipline inside each feature

1. **Data layer** — `*-store.js` (localStorage) + `use-*.js` hooks.
   Pure CRUD, no UI.
2. **Logic layer** — `metrics/*.js`, `markdown-export.js`, etc.
   Pure functions. Easy to test.
3. **Presentation layer** — `*-page.jsx` + component files.
   No data I/O beyond consuming a hook.

If a file does all three, split it.

### 3. The API proxy is dumb on purpose

`/api/{provider}/[...path]` forwards the request 1:1 to the upstream provider,
attaching the token from `x-devhub-*` headers. **Do not** add derived endpoints
or business logic there — the server is stateless and the proxy is just a
CORS/auth bridge. All metric derivation happens client-side in
`features/integrations/metrics/*`.

### 4. Tokens are encrypted at rest and used server-side only

Provider tokens are stored **envelope-encrypted at rest in Mongo**
(`INTEGRATION_TOKEN_KEY`) and decrypted only inside the API process, which
attaches them as `Authorization` headers upstream via the integrations proxy
(`apps/api/src/modules/integrations/proxy.ts`). Tokens are never logged and
never echoed back to the browser after save. Goals, readings, snapshots, and
grades are server-persisted per account (and manager-readable where the role
model says so) — the app is NOT localStorage-only anymore. Recent provider
results (PRs including teammates' fixes, tickets, builds — never tokens) are cached per user in the
browser (IndexedDB, `lib/provider-cache.js`) so pages paint the last-known
value at once, and that cache is cleared on sign-out. The settings page's
privacy copy mirrors this contract — keep the two in sync. Key custody /
rotation: see BL-004 in `docs/backlog.md`. For goals published to GitHub
(`apps/api/src/modules/github-links/`), the API also reads those issues back
hourly with the user's own token. The only outbound GitHub writes are issue
creations (by the goal's owner) and issue comments (a manager's shared note or
grade, posted with the manager's own token), both confined to that module's
`github-client.ts`; `GITHUB_LINKS_SYNC=false` disables the hourly read-back.

### 5. Design tokens are the source of truth

All colors, fonts, radii live as CSS variables in `globals.css` and are mapped
into Tailwind v4 via `@theme inline`. If you need a new shade, add the token
first; don't hard-code hex in components. Exception: the `MergedTile` /
`ExportTile` solid tiles render as the ink card and use `text-ink-on`; the
only literal colors live in `features/evidence/pdf/`.

### 6. "As a tech lead" checklist for new code

- [ ] Does this belong in an existing feature, or does it need a new one?
- [ ] Is the file named after its primary export (kebab-case files, PascalCase
      React components, camelCase functions)?
- [ ] Did you add to a barrel `index.js` so callers import from the feature
      root, not a deep path?
- [ ] Does the component do one thing? (If it has a state machine _and_ a data
      fetcher _and_ a render — split it.)
- [ ] If it touches localStorage, did you broadcast via a change event so
      sibling tabs/hooks stay in sync?
- [ ] Did you keep the API proxy dumb?
- [ ] Did you follow `docs/design-system-v2.md` (Manrope, sentence case,
      ink + tints, borderless 20px cards, Badge/Label/Card primitives, no
      hex, no dashed borders, light + dark via the `--*` tokens)?

## Running it

```bash
cp .env.example .env.local   # fill NEXT_PUBLIC_JIRA_URL + NEXT_PUBLIC_GITLAB_URL
npm install
npm run dev                  # http://localhost:3000
```

## What's real vs. stubbed

| Feature | Live data | Source |
|---|---|---|
| AUTO goal widgets (merged count, review rounds, turnaround, linkage, first-pass rate) | ✅ | GitLab `merge_requests` + GitHub search, YTD, per-spec repo filter; GitHub review comments hydrated for the 30 most recent PRs |
| Ticket cycle time | ⚠️ sample | Jira `/search/jql` — 50 most-recently-updated, resolved >90d excluded (provenance chip says so) |
| CI/CD widgets (deploy freq, lead time, pass rate) | ⚠️ last 100 | Jenkins / GitHub Actions, capped at 100 builds |
| Labelled PRs (`LABEL_SHARE`) | ✅ | Labels already on the merged-PR feed; `source.labels` + `labelMode` (share/count), or a `label_select` context answer picked from labels seen on the user's own PRs (`useLabelOptions`). Always a floor — unlabelled work is invisible |
| Claude PR share (`ASSISTED_SHARE`) | ✅ | Assistant label or Claude Code's signature in the PR description (`metrics/assisted.js`), current quarter with earlier quarters beneath. Hours saved are a claim |
| Post-delivery defects (`DEFECT_RATE`) | ✅ | Later fixes (Bug ticket, bug label, revert) in the user's repos traced through file history to the PR that wrote the code (`metrics/escaped-defects.js`, `hooks/use-escaped-defects.js`); capped at 10 repos and 60 fixes per quarter; past a cap, or with tickets that could not be checked, a low rate is "not final" and is not graded. Unmatched fixes are counted on the tile, a disputed match counts until the manager confirms the dispute (a claim), then the bug leaves the rate with all its fixes. Preventive actions are a claim |
| Dev environment restore time (`RESTORE_TIME`) | ✅ | Deploy runs of the environments in `source.environments` (GitHub environment via the Deployments API, which is where Vercel records its deploys, and where `scripts/coolify-deploys.mjs` copies Coolify's twice an hour as `coolify-web` and `coolify-api`, real times in the payload; GitHub Actions workflow; GitLab environment or branch; Jenkins job; shared `environments.js`), first failed deploy to the next good one (`metrics/restore-time.js`), plus runbook age. Failures hidden by a re-run or retry are read back from the earlier attempts. An environment that can't be read is named and keeps the number from being graded as a pass, and so does Vercel's `Preview`, which mixes every branch. On-call cover is a claim |
| Ticket-type PRs (`TICKET_TYPE_SHARE`) | ✅ | Merged PRs whose Jira key (title / description / branch) resolves to `filter.ticketType` (Bug by default); issue types hydrated in JQL batches of 50, capped at 200 keys. Unlinked PRs are reported as unresolved — a floor |
| Manual widgets (counter, scale, date log, incidents, composed…) | ✅ | `goal_inputs` via API, cadence windows from `goal-inputs/cadence-windows.js` (impl: `packages/shared/src/goal-specs/windows.js`). Weekly windows are the Sun–Thu work week (`weeks.js`, same W## as snapshots); windows before a tracker's creation (or hire date) are state `before` — optional backfill, never counted as missed. Checklist period keys: `recurring-period.js` |
| Plan cycle on a COMPOSED spec | ✅ | `composed.cycleStart` + `cycleEnd`, or `periodCount` for a flat plan. The composer stamps them from the document's stated length (shared `cycleEndForCount`); `goal-widgets/plan-editor/` is where a user reviews or fixes them. Without a length a cycle still falls back to the calendar year — that is what the plan step exists to catch. |
| Period detail + risks on a COMPOSED spec | ✅ | `composed.periods[].detail` (focus / activities / deliverables with format + criteria) and `.notes` / `composed.notes` (risks with likelihood + mitigation). Display-only — never graded. |
| Evidence FILES per period | ✅ | GridFS (`goal_evidence` bucket) via `/api/v1/goal-evidence`; 10 MB, allow-listed types, always served as a download. **What a report delivered** (`/manager/employees/:userId/goals/:goalId`, `hubs/manager/deliverables/`, opened from the board's goal rows and the grade drawer): `GET /manager/reports/:userId/goals/:goalId/deliverables` (`manager/deliverables.ts`, pure) gives every period that has begun with its files, what was asked, what they wrote, and late or missing; periods from before the tracker are never missing. The page draws files from their bytes and never lets the browser open one: PDFs through `pdfjs-dist`, pictures as an image, HTML as its words only, Word and Excel as text read by the server (`/files/:fileId/text`), SVG and the rest as a download. `?file=` opens one file. A comment there is a shared 1:1 note |
| GitHub links (period ↔ issue) | ✅ | `github_links` via `/api/v1/github-links`: one issue per COMPOSED period, read back hourly (state, task list, linked PRs, replies); closing as completed writes one `source: "github"` reading. Correlation report (`/github-links/correlation`, manager `/reports/:userId/github-correlation`) joins both layers per period and flags gaps — Evidence → GitHub, report board → GitHub |
| Management plan half | ✅ | `composed.management` — a second composed block for a lead's team-facing track, plus a roster read from `/api/v1/my-reports` |
| Tier grading | ✅ | AI verdicts (`goal_tier_verdicts`, with `gradedAt`) · manager verdicts outrank and are append-only per `periodKey` (`manager_goal_verdict_events`; reports can acknowledge or dispute) · manager tier POLICIES by Goal Code, scoped per year · two ladders per BYO spec (`tiers` whole cycle, `cadenceTiers` per window, resolved by shared `resolveLadders`; managers edit both inline on approve, which locks them against re-analysis and stale saves) |
| Shared (assigned) goals | ✅ | `assigned_goals` + `/api/v1/assigned-goals`. A manager authors one COMPOSED goal on Goals & policies (`/[hub]/tier-policies`), assigns it org-wide and shares analytics with viewers (`/[hub]/shared-goals`). Merged into each assignee's tree at READ time as a read-only `asg_<id>` L2 under `asg__root` (weight 0) via `lib/assigned-goals.ts` — never stored in their `goals`/`goal_specs`. Lateness = first `goal_inputs.createdAt` vs end of due day in the goal's time zone + grace (`periodStatuses` in shared). |
| Snapshots | ✅ server-persisted | Captured on dashboard visit + "Snapshot now"; the API scheduler freezes unvisited weeks (manual trackers only, `partial: true`) |
| Scheduler | ✅ | `apps/api/src/scheduler/` — hourly: due/overdue/stale nudges, approval waits, Monday digest email, weekly snapshots |
| Self-signup | ✅ | `@espace.com.eg` (env `SIGNUP_FREE_DOMAINS`, web `NEXT_PUBLIC_SIGNUP_FREE_DOMAINS`) signs up with no code; other domains need an org signup code. New users start `pending_email` with dev access, get an `email_verify` link (24h, `/verify-email`), and are active once they open it — no admin approval (`pending_admin` is retired; a boot migration promotes leftovers). Admins see "Unverified" and can resend |
| Trusted browsers | ✅ | After a TOTP code (never a backup code) a browser can be trusted for 30 days: `dh_trusted` cookie, sha256 in `trusted_devices` (TTL). Revoked on password reset, TOTP re-enrol/reset/disable, admin disable and Settings → Account → Forget all. Logout keeps it |
| Notifications | ✅ | Inbox rows + 90s bell poll + email for every kind through `createNotification` (one branded layout, `lib/email-layout.ts`; per-kind tint + CTA in `lib/notification-email.ts`; CTA → web `/n/<id>`; preview with `npm run email:preview -w apps/api`; SMTP via nodemailer, else Resend, else log-mode); rows deep-link; cursor-paged inbox page `/[hub]/notifications`; per-kind mute + email opt-out (`notification_prefs`, Settings → Notifications) |
| What a goal still needs, and claims | ✅ | Shared `goal-specs/needs.js` is the one copy, used by the goal page and the agent: `goalNeeds` lists missing setup (runbook link, environment, label, repo, job, unanswered question), so no surface says "nothing to log" while one is missing. A **claim** (`goal_claims`, `/api/v1/goal-claims`, web `features/goal-claims`) is what a person says about a goal the app measures, with a link: a part no tool shows (`claimParts`), an explanation of the number, or a defect that wasn't theirs. Their manager confirms or declines it (a no needs a reason) on Approvals (`hubs/manager/manager-claims.jsx`, `GET /manager/claims`). Only a confirmed defect claim changes a number (`clearedDefects` in `escapedDefects`); the rest is added to the reading in words and marked as confirmed or not (`claimInWords`). Parts are claimed per quarter, explanations per year. Without a manager a claim waits |
| Goal approvals | ✅ | BYO trackers wait for the submitter's manager; with no (or a disabled) manager they route to org admins (`approverScope: "admins"`, admin hub → Approvals) — never auto-approved |
| Review packets | ✅ | Frozen structured payload (v2, `review_packets.payload`) built client-side by `features/review-packet` and rendered as one of four templates (scorecard / journey / deck / dossier); one URL `/[hub]/packets/[id]` for owner, current manager (needs `manager.team.view`) and admins (audited); v1 markdown packets still readable. The owner sees every version sent and what changed since the last (`packet-changes.js`) |
| Cycle archives | ✅ | Replace-import freezes the tree + a per-goal report card (`goal_cycles`); "Past cycles" viewer |
| Evidence export (.md / .pdf) | ✅ | The preview, `.md`, PDF and packet all render the one payload from `evidence/review-document.js`. PDF: `@react-pdf/renderer` (dynamic import) with Manrope and Noto Sans Arabic from `public/fonts/pdf/`; `registerPdfFonts` runs before every export because writing a PDF damages the loaded font, and `pdf-arabic.js` joins and orders Arabic itself. Letters in neither font (emoji, Chinese) print as "?" |
| Goal status words | ✅ | "On track", "Behind target", "Over the limit" come from shared `goalPace` / `paceMeta`; the target each surface judges by is `goal-tiers/goal-target.js` on the web and `mcp/standing.ts` in the API, which must change together. Scorecard parts: shared `scorecard-status.js` |
| Companion (Crealogix) | ✅ | Desktop app tunnels `/integrations/*`; a stale heartbeat now 502s provider routes instead of serving cloud data |
| Agent-first home | ✅ | Hubs in `features/hubs/agent-home.js` (dev, manager) have the agent's logo on every page (`components/shell/agent-presence.jsx`): centred on the home, in the box of the bottom bar elsewhere, showing loading / working / listening / waiting / error; it opens the box (Ask, Log work, Get ready). On dev it is a switch (`logoPress`): the next press puts the box, the notes and what the agent showed away and leaves the map (from another page it goes Home, past the leave guard), and one more brings the chat and its notes back; Home opens without the notes (`setNotesAway`). The bar's sizes and places are all worked out in CSS from a few registered properties on `.agent-stage` (`--fall`, `--nest`, `--wide`, `--pages`; globals.css), and only those are animated, so a trip can be interrupted and nothing drifts. The box has three sizes (`boxSize`: shut, rest, open) and one colour per state (`features/agent/box-state.js` `boxTone`). Dev's home is the goals map, manager's is the conversation as a page; the dashboard is `/[hub]/overview`. **The ground:** dots cover the whole window on both hubs (`.ground`) and there is no header strip; the same ground lies over the page's edges (`.ground-edges`), so what scrolls is gone before it reaches the name or the bar, and higher up while the box is open. Pages end above the bar (`--page-end`, `--dock-space`). Four pages are icons in the bar, Home is the name at the top, the rest is in the menu (`agent-nav.js`; Reviews is left out on dev). `POST /api/v1/agent/run` (`apps/api/src/modules/agent/`) streams [AG-UI](https://docs.ag-ui.com) events over SSE with a 10s keep-alive; `run.ts` is the loop (injected model and tools, so `agent.test.ts` runs it without a network). Tools are the MCP server's own, in process, with the session user's principal. Tools with a card gain a `show` flag: the agent decides per call whether the person sees it. Its own tools (`app-tools.ts`) compose a view, chart goals or delivery numbers (`show_chart`: the agent picks the `form`: line, area, columns or rows; the server fills in the numbers from entries and saved weeks, `charts.ts`; drawn by `features/agent/blocks/chart.jsx`), offer choices, open a page or rearrange it. **Composing a view** (`show_view`): 1 to 8 parts, each with a `width` (full, two_thirds, half, third), schema per hub. Parts the agent writes: metrics, table, facts, list, callout, board, grid, timeline. Parts the app fills, so the agent never types their numbers: goal_board, goal_year, goal_weights, chart, explore, what_if, team_grid and deliverables (manager) in `live-blocks.ts` and its neighbours (pure, told back to the agent in words), a tool's own card (`card`), and review_waits, which the browser fills (the agent isn't told its numbers). **deliverables** (manager) is a report's handed-in files as previews that open on press (`delivered-work.ts`, drawn by `hubs/manager/deliverables/delivered-work.jsx` through the shell's piece renderer), one block per goal; a view that only types file names is refused (`onlyNamesFiles`). A part that can't be filled is left out and the agent is told why. Drawn by `features/agent/agent-view.jsx` with one file per part in `features/agent/blocks/`; `view-layout.js` (pure) keeps the rows full, and `isWide` (`lib/arrangement.js`) gives such a view the page's width. A goal_board or goal_year opens its check-in or setup form in place (`inline-form.jsx`), without a model call. **explore** (`explore.ts`, pure) is the free chart: the agent names up to 4 series (goals, or live pull requests, tickets and builds from `work-data.ts`: GitHub, GitLab and Jira with the person's own token, not Jenkins), a grouping, a split, a time and filters; the server counts. Different units get a plot each, never a second axis; `null` is "nothing saved or read", not zero. **what_if** (`what-if.ts`) is a pace slider; its maths is shared `goal-specs/what-if.js`, so the slider and the agent's words agree. `look_at_work` reads the same work as words. **A view can be changed after it is drawn:** its activity carries `request` (what was asked) and each block `from` (its place there). `change_view` redraws it in place under the same id; the browser sends the newest three with every run (`viewsFor`). The person's own filters, form and pace (`use-view-edits.js`, `view-edits.js`) change the drawing and `request` together, through `POST /agent/fill`, which never calls the model, so a pin and the agent both get the view as it now is. **Kept between visits** (`agent_profiles`, one per user, `profile.ts`): what the agent remembers about how the person likes things (shown and removable in Settings → AI assistants), views pinned to Home or Overview (only the request is kept; `/agent/fill` counts again on every opening, and words the agent wrote are dated), and whether Home opens with news. **The opening** (`opening.ts`, `GET /agent/opening`, no model): what slipped, was missed or ran late in the last week, or nothing; on the map once a day (`features/agent/opening.jsx`), on the manager's home as a line above the input. Several series take `--series-1..4` in that order and keep their colour under a filter (`slotsFor`); one series is ink. **The page is where it works:** `arrange_page` (dev hub, `arrange.ts`) names up to 2 goals, 8 plan actions and 3 pieces by id, is checked against the person's data before anything moves, and streams as an `arrange` activity. The browser keeps one arrangement (`lib/arrangement.js`, never stored); Home rearranges its map around it (`goals-flow/arranged-home.jsx`), Plan folds its timeline around the named actions (`completion-plan/plan-fold.js`; elsewhere they show as plan pieces, `piecesElsewhere`), every other page shows the pieces on top of its content, above its title (`TopPieces`), and is never covered, blurred or locked. Pieces draw the app's own data (`completion-plan` `PlanActionPiece`, `snapshots` `WeeklyTrendPiece`) or are a card from the answer, and `agent-pieces.jsx` is the only file that maps a kind to its component. A goal in focus is as tall as its text (measured like the pieces, `arrange-layout.js`), and only a piece that says which goal it is about (`onGoal`) is joined to it by a line. The weekly trend is drawn at its real width (`snapshots/trend-geometry.js`, pure: no scrolling, the target named at its line's end, weeks without a reading shaded); with fewer than two readings it says why and offers one next step (`emptyTrend`), and it gets no line. A suggested date (`move_to`) is a preview: only the dock's Keep saves it, through `PUT /completion-plan` on the latest version (`move-action.js`), and it is off while the plan's editor has unsaved edits (`useBlocksKeep`). Each question and its reply is a sticky note (`features/agent/agent-notes.jsx`, places in `notes-layout.js`: left side first, then right, then the older ones overlap on the left; a strip on top without room for both sides, so the page's middle never moves aside): Home offers the place (`useOffersNotes`) and its goal column for them (`column`); the goals on that side fold into their objective (`layoutGoalsMap` `folded`) while the map and the logo's place stay put, the shell supplies the renderer, and the dock beside them keeps only its input. On the other pages `PageContainer` gives the place (`setAnswerPlace`: a slot for the notes, then one for the pieces, first in the page and so first for the keyboard) and takes `--notes-left/-right/-top` as padding; the shell draws into it (`agent-page-notes.jsx`). There the notes are put away as a tab (`NotesTab`) on every change of page, unless an answer is still coming or waits for the person. A page without `PageContainer` (a review packet) shows the answer in the dock. An answer's note takes sky, mint or lav in turn; lemon means it needs the person and peach that it failed (`note-tint.js`). Clear notes can be undone until the next question, a reload or sign-out (`clearNotes` / `undoClear`, in memory only). On a phone the dock folds to its bar while a suggested date waits. Closing a note (`closed` in the conversation) never changes what the agent is sent, and an answer in words only gives the map back (`afterWords`). While something is showing the box closes to its small size once the person uses the page (`useMakeWay`, `isTucked`), on a small window by itself once the answer is in (`foldsByItself`), and a new question opens it again. **Every tool that isn't marked read-only pauses the run** (AG-UI interrupt) until the person confirms; the approval id is an HMAC over user, thread and the exact call, and the confirmation says what every id stands for (`names.ts` looks up only what the call mentions, `describeCall` puts it in words) and what changes, before and after (`changes.ts`). A write is tried first (`mcp/rehearse.ts`), so one that can't work never asks; one that fails stays on the note as "Not saved", and a saved entry's note offers Undo (`delete_entry`; not for shared goals or GitHub entries): the entry, the starred item, the issue, the note, or the actions a goal takes with it out of the plan. After an approved run, or a card's call, the page loads its data again (`lib/agent-changes.js`; a goal edit that isn't saved yet wins). The agent can't send a review packet, because the browser builds it: `open_page` with `do: "send_review"` opens Evidence with the submit question up (`?submit=1`), and the person presses Submit. `PERSON_ONLY` tools (approve, grade, answer a dispute, assign, save a tracker or plan) are never offered to the model: only a card's button can call them (`POST /agent/tools/call`). Cards run in an `allow-scripts` iframe without an origin; `card-host.js` is the MCP Apps host. The conversation is kept only in the tab (sessionStorage, cleared on sign-out). Voice is the browser's Web Speech API; the mic hides where it's missing. Model text is never turned into links or images. |
| MCP server (AI assistants) | ✅ | `POST /api/v1/mcp` (`apps/api/src/modules/mcp/`): stateless Streamable HTTP via `@modelcontextprotocol/sdk`, answered as an event stream with a 10s keep-alive (Next's `API_ORIGIN` rewrite cuts off an upstream silent for 30s, so never switch it to a plain JSON answer), bearer `esh_mcp_…` personal tokens (`mcp_tokens`, sha256 only, revocable, expiring, scope `goals:read` or + `goals:write`) minted in Settings → AI assistants (`/api/v1/mcp-tokens`). Eight read tools over the caller's own data (goal health/detail reuse the manager board's `computeGoalHealth` / `computeGoalDetail`); write tokens add `create_goal`, `update_goal`, `record_reading` (COUNTER, SCALE, FREE_TEXT, BEFORE_AFTER, DATE_LOG, INCIDENT_LOG; `goal_inputs.source: "mcp"`), `log_evidence`, `answer_goal_context`, plus a `weekly_check_in` prompt. Analysis tools (`analysis.ts`, pure): `gap_to_next_tier` (without a goal: every goal, closest first), `check_goal_plan`, `progress_report`, `compare_goals` (2 to 4 goals), `compare_cycles` (`goal_cycles` matched by code then title). `whats_next` leads with the completion plan's late and nearest actions. Agent tools (`analysis-tools.ts`, any token): `analyze_goals` (classifier), `grade_goal_tier` (`runTierGrade`, a preview — never written to `goal_tier_verdicts`, so the web cache is untouched) and `grade_pr` (`runPrGrade`); they save nothing and are metered per token by `AgentBudget` (30/hour, in memory). Prompts `plan_to_clear_goal`, `prepare_my_review`. Tracker setup (`tracker-tools.ts`, `trackers.ts`): `preview_tracker` (any token; mode `analyze` = classifier, `describe` = the Build-my-own composer `runComposeWidget` with optional plan-document text and the same egress check, `check` = `validateSpec` only; AI modes spend the agent budget) returns a readable preview plus the spec; `save_tracker` (write tokens) saves through `goal-specs/save-spec.ts` `saveGoalSpec`, the same function PUT /goal-specs/:goalId uses (locked ladders, server-owned approval, the COMPOSED gate routed to the manager or admins, audit with `via: "mcp"`); a COMPOSED save always (re)submits for approval. Prompt `set_up_my_trackers`. Logging every tracker type (`entries.ts` pure, `log-tools.ts`): `record_reading` also takes DATE_LOG days and INCIDENT_LOG objects; `update_checklist` writes MILESTONE / RECURRING_MILESTONE lists the way the widget does (saved list, else list answers, else seed); `get_period` / `fill_period` read and fill one COMPOSED window (shared `buildCycleWindows` + `resolvePeriodContent`, top-level windows only, merges over the window's latest record, back-fills at the window midpoint, refuses future windows, automatic fields and unapproved plans); `get_goal` howToLog.logWith names the tool. `import_goals` replaces the tree and archives the old one via `goals/archive.ts` `archiveGoalTree` (shared with PUT /goals archiveCurrent; label required when goals exist); `delete_goal`, `remove_tracker`. Grades, notifications, GitHub (`review-tools.ts`): `my_grades` and `github_status` (any token; `listManagerVerdictsForSubject` / `loadCorrelation`), `acknowledge_grade` (`goal-verdicts` `acknowledgeMyVerdict`, shared with POST /goal-verdicts/mine/:goalId/acknowledge; a dispute needs a note), `mark_notifications_read`, `publish_to_github` (`github-links` `runPublish`, shared with POST /github-links/publish). In-chat forms (write tokens): `open_check_in`, `open_goal_form`, `open_tracker_setup`, `open_evidence_picker` only read and return one `FormModel` shape (built in `forms.ts`, shape and `buildArgs` in browser-safe `form-model.ts`: fields with an argument path, actions naming an existing write tool), drawn by one renderer, `cards/shared/form.tsx`, `star_evidence` saves the picker's choices under the website's evidence ids, and `recent-work.ts` reads merged PRs from the user's GitHub/GitLab with their own token. AI tier grades stay previews and snapshots stay web/scheduler-only on purpose: the web grades and snapshots from its own full provider data. Workflow prompts for write tokens (`workflow-prompts.ts`): `onboard_me`, `check_and_fill`, `catch_up`, `evidence_sweep`, `start_new_cycle`. `goal_health` is the goal timeline (periods logged, missing and still to come, days left, latest saved reading of automatic goals), worked out in `timeline.ts` from the periods `computeGoalHealth` returns only with `{ periods: true }`, so the website and team tools don't carry them; it, `list_goals`, `get_goal` and `whats_next` also return a readable report (`text.ts`), first in the text and as `structuredContent.text`, since Claude Code in a terminal passes on only `structuredContent`. `get_goal` returns `submissions` (`submissions.ts`, pure) in place of the raw `entries` and `evidence`: one item per period with the plan's title and what was due, the newest save's values, evidence, notes and attached file names (`goal-evidence/files.ts`), earlier saves only counted, oldest dropped past 35,000 characters. In-chat cards (MCP Apps, `apps/api/cards/`, how-to in its README): a tool shows its result as a card with `_meta: cardMeta("name")` (`cards.ts`); views are Preact files bundled by `cards/build.mjs` into the git-ignored `cards.generated.ts`, and apps without card support keep getting the JSON text. Tree edits reuse the goals PUT schema and its `updatedAt` guard. One `mcp.tool_call` audit row per call, plus the domain row with `via: "mcp"`. MCP sign-in (OAuth 2.1, so Claude.ai / ChatGPT connectors work with the bare link): the web origin is the issuer; `/.well-known/oauth-authorization-server` and `/.well-known/oauth-protected-resource/api/v1/mcp` (rewritten by `next.config.mjs` to `/api/v1/oauth/metadata/*`), dynamic client registration, authorize → consent page `/oauth/mcp` (`features/ai-assistants` `McpConsentForm`, read-only or read-and-write) → code → token with PKCE S256, 1-hour `esh_mco_` access + rotating `esh_mcr_` refresh (90 days), revoke. SDK protocol handlers + `McpOAuthProvider` (`oauth-provider.ts`); `mcp_oauth_clients` and `mcp_oauth_grants` (every secret sha256, TTL on `expiresAt`); the public OAuth router is mounted before the global CORS policy. Connected apps are listed and disconnected in Settings → AI assistants. Team access (`team-access.ts`): scopes `team:read` / `team:write`, granted only to a user holding `manager.team.view` who ticks "Include my team" (`team:write` also needs changes allowed); every manager tool gates on `canReadTeam` / `canWriteTeam` (scope AND live capability) and reaches a person only through `resolveTeamReport` (the website's `resolveReportFor`: own direct reports, else 404). Manager reads (`manager-read-tools.ts` over `team-data.ts`, shaped by the pure `team-views.ts`, cards in `cards/shared/team.tsx`): `team_overview`, `team_member`, `team_goal`, `team_deliverables` (what they handed in, period by period, with file ids and links), `team_open_file` (`open-file.ts`: a report's file as text, or the picture itself; refused when the report's engagement may not send documents to an AI), `waiting_on_me`. Manager actions (`manager-action-tools.ts` over `manager-actions.ts`; rules shared with the website through `manager/actions.ts` and `assigned-goals` `createAssignedGoal`): `list_approvals` / `decide_approval`, `list_grading_queue` / `set_goal_grade` / `answer_grade_dispute`, and `open_assign_goal` / `list_assignable_people` / `preview_shared_goal` / `assign_goal` (these four also need `assigned_goals.manage`). Their cards are `approvals`, `grading` and `assign-goal`; the decisions themselves (`GradeGoal`, `AnswerDispute`, `ReviewApproval`) live in `cards/shared/manager-actions.tsx` for any card to reuse, and show only when `useCard().canWriteTeam`. Guided processes (write tokens; `processes.ts` pure, `process-tools.ts`, card `process` with one file per process in `cards/shared/process/`): `open_process` (connect / goals / evidence / plan) works out which steps are done from the user's real data, so progress is never stored; `guided_progress` (one row per user) keeps only chosen tools, skipped steps (asked again after 30 days) and the Goal Completion Plan. The plan itself has one set of rules in `apps/api/src/modules/completion-plan/` (`plan.ts` pure, `service.ts`), shared by these tools and the website's `/api/v1/completion-plan`: there a draft stores nothing, and a save must name the version it was based on (409 `plan_changed` when the plan moved on). Its writes: `update_process`, `check_integrations` (`integrations/proxy.ts` `testConnection`; signing in stays on the website), `link_evidence` (`evidence.goalIds`: absent = not matched, `[]` = no goal; the website doesn't show it yet), `draft_completion_plan` (adds or redrafts the goals named and keeps the rest; `leave_out` is the only way it drops one), `save_completion_plan`, `update_plan_actions` (add, reword, move), `remove_from_plan`, `tick_plan_action`. Goals from Zoho: there is no Zoho integration; the goals process asks the assistant (`FROM_ZOHO` in `process-model.ts`) to read them with its own browser tools where the user is already signed in, read-only, never a password. A personal development plan goal (`plan-goal.ts` `isDevelopmentPlan`, by title, team-wide goals excluded) needs its plan document: `preview_tracker` refuses to call the AI without `document_text` (unless `not_my_plan`, or the engagement may not send documents), and its setup form is a file picker (field control `document`) that reads the file through the card-only `read_plan_document` (4 MB, nothing stored; parser loaded only via `ai/extract/lazy.ts`). Undo and upkeep (`mcp-upkeep.test.ts`): `list_entries` / `delete_entry` (never on a shared goal), `unstar_evidence`, `add_snapshot_note` (adds under the old note unless `replace`), `my_manager_notes`, `my_review_packets`, `notification_settings` / `update_notification_settings`, `unlink_github_issue` / `republish_github_issue`, and `open_file_picker`, a card that sends the file through the card-only `attach_file` (4 MB, plan periods that have begun). For managers (`manager-note-tools.ts`): `list_report_notes`, `add_report_note` (private unless shared), `update_report_note`, `delete_report_note`, `list_shared_goals`, `archive_shared_goal`. Each calls the same function as the website's route, with an `AuditActor` (`lib/audit.ts`) in place of the request. The MCP endpoint parses its own 6 MB body after its rate limits; every other route stays at 1 MB. `get_period` / `fill_period` take `track: "management"` for the team-facing half of a lead's plan (entries keyed `mgmt::<window>`, as the website does). Setup and claims (write tokens): `update_tracker_settings` (`tracker-settings.ts`: targets, repos, environments, runbooks, labels, weights), `place_link` (`links.ts` says where a pasted link fits), `hand_over_goal`, `list_claims` / `add_claim` / `withdraw_claim`; a scorecard's hand-logged parts take `part` in the logging tools (`parts.ts`), and files attach to goals logged by period, not only plans. Managers: `list_claims_to_confirm` / `decide_claim` (card `claims`, person only) and `list_tier_policies` / `set_tier_policy` / `remove_tier_policy` (rules shared with the website in `manager/tier-policies.ts`). |
| Performance cycles model | ✗ by convention | Cycle = calendar year everywhere (#227); no `performance_cycles` collection |

## Open questions

See `.design-reference/README.md` — the Claude Design handoff covers these
in detail. Notable ones still open:

1. ~~Accent swap~~ — SUPERSEDED by design system v2: ink is the only brand
   color; per-hub accents are no longer applied (registry `theme` fields are
   inert).
2. Proper "review rounds" requires per-MR `/discussions` calls (N+1); current
   implementation is `user_notes_count` as a proxy (tracked as BL-012).
3. ~~Snapshot cron~~ — RESOLVED (F4, #229): the API scheduler
   (`apps/api/src/scheduler/`) freezes last week server-side for any user
   who didn't capture it by visiting — manual trackers only, stamped
   `partial: true, gaps: ["provider-metrics"]`. Client visit-capture still
   provides the full (provider-metric) snapshot and wins over auto.
