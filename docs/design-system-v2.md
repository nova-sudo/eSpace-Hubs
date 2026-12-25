# DevHub design system v2 — "Zinc"

> The single contract for the UI redesign. Every component, page and hub
> follows this file. If something here conflicts with older comments in
> the code or with the "Nothing UI" notes in CLAUDE.md, THIS FILE WINS.
> Reference mockups: the "DevHub Redesign" canvas (Intelligence light +
> dark, Goals flow, Evidence, System sheet).

## 1. The idea in one paragraph

One sans family (Manrope), one brand color (zinc ink), five pastel tints
that carry state, borderless white cards at a 20px radius on a cool grey
canvas, pill-shaped navigation and buttons, sentence case everywhere.
Dark mode flips the surfaces but keeps the tints as pastel fills with
dark ink on top. No dot-matrix type, no mono labels, no uppercase
overlines, no dashed hairlines, no dither or grain textures, no hub
accent colors.

## 2. Tokens (`apps/web/src/app/globals.css`)

All values live as CSS variables and are mapped into Tailwind through
`@theme inline`. Never hard-code a hex in a component. The only allowed
literal colors are inside `features/evidence/pdf/` (the PDF renderer
cannot read CSS variables) and inside chart palette constants that are
explicitly named as such.

### Surfaces and text

| Token | Light | Dark | Tailwind | Use |
|---|---|---|---|---|
| `--bg` | `#f4f4f5` | `#0b0b0d` | `bg-bg` | page canvas |
| `--card` | `#ffffff` | `#17171a` | `bg-card` | every card |
| `--card-alt` | `#f7f7f8` | `#202024` | `bg-card-alt` | inset panels, soft buttons, resting inputs, chips on a card |
| `--fg` | `#18181b` | `#f4f4f5` | `text-fg` | primary text |
| `--muted-fg` | `#6d6d76` | `#a1a1aa` | `text-muted-fg` | secondary text, labels (4.66:1 on the canvas — AA) |
| `--dim-fg` | `#8a8a93` | `#6b6b74` | `text-dim-fg` | disabled text and decorative separators (`·`, a "—" no-value) ONLY. ≥ 3:1 on every surface, below the 4.5:1 body-text bar — never for text a reader has to read (the guard test enforces it) |
| `--placeholder-fg` | `#6f6f78` | `#8f8f99` | applied to every `::placeholder` in `globals.css` | the example text in an empty field. It is read, so ≥ 4.5:1 on every surface. A field needs no `placeholder:` class |
| `--line` | `rgba(24,24,27,.07)` | `rgba(255,255,255,.08)` | `border-line` | dividers INSIDE cards only |
| `--field-line` | `#8a8a93` | `#6b6b74` | `border-field-line` | the resting 1px boundary of an input / select / textarea (≥ 3:1 on bg, card and the card-alt fill) |
| `--track` | `#d4d4d8` | `#3f3f46` | `bg-track` | the EMPTY part of a progress bar / fill strip / ring (≈ 1.5:1 on a card; filled part is ink, ≥ 3:1 against it) |
| `--scrim` | `rgba(24,24,27,.4)` | `rgba(0,0,0,.6)` | `bg-scrim` | modal / drawer backdrop (darkens in both themes) |
| `--ink` | `#18181b` | `#f4f4f5` | `bg-ink` | the brand: primary buttons, active nav pill, filled progress |
| `--ink-on` | `#ffffff` | `#18181b` | `text-ink-on` | text on ink |
| `--shadow-card` | soft | none | (style) | resting card shadow in light only |
| `--shadow-float` | stronger | stronger | (style) | popovers, dialogs, dropdowns |

### Tints (state and category)

Each tint is a surface + ink pair. Values are IDENTICAL in light and dark.
The `-ink` colour is ONLY for text and icons sitting ON its own tint
surface (a Badge, a tinted row, `Card tone=…`).

| Tint | Surface | Ink | Tailwind | Meaning |
|---|---|---|---|---|
| mint | `--mint #dcf5e6` | `--mint-ink #14532d` | `bg-mint text-mint-ink` | good, on pace, achieved, positive delta |
| sky | `--sky #e0eafe` | `--sky-ink #1e3a8a` | `bg-sky text-sky-ink` | info, snapshots, system notices |
| lav | `--lav #e9e4ff` | `--lav-ink #3b1d8f` | `bg-lav text-lav-ink` | AI, role model, insight, auto widgets |
| peach | `--peach #ffe4d6` | `--peach-ink #9a3412` | `bg-peach text-peach-ink` | behind, overdue, not achieved, danger, negative delta |
| lemon | `--lemon #fbf3c4` | `--lemon-ink #713f12` | `bg-lemon text-lemon-ink` | waiting, not logged, needs setup, pending |

**The agent's sticky notes** follow this: lemon only for a note that waits for the
person, peach only for one that failed. An answer takes sky, mint or lav in turn, for
variety and nothing else (`features/agent/note-tint.js`).

**Tint text on a plain surface.** When a state colour has no tint behind it
(an inline error line, a destructive menu item, a status dot, a starred
glyph, a diff line) use the theme-aware `-text` token — `text-peach-text`,
`bg-mint-text` for a dot, `fill-lemon-text` for an icon. In light it equals
the ink; in dark it is a light shade that stays ≥ 4.5:1 on `--bg`,
`--card` and `--card-alt` (the ink collapses to 1.5–2.5:1 there).

| Token | Light | Dark | Tailwind |
|---|---|---|---|
| `--mint-text` | `#14532d` | `#86efac` | `text-mint-text` |
| `--sky-text` | `#1e3a8a` | `#93c5fd` | `text-sky-text` |
| `--lav-text` | `#3b1d8f` | `#c4b5fd` | `text-lav-text` |
| `--peach-text` | `#9a3412` | `#fdba74` | `text-peach-text` |
| `--lemon-text` | `#713f12` | `#fde047` | `text-lemon-text` |

Semantic aliases exist so old code keeps resolving, but NEW code uses
the tint names directly: `--good` = mint-ink, `--warn` = lemon-ink,
`--bad` = peach-ink (now resolving to the `-text` tokens, since they
are text colours), `--good-bg` = mint, `--warn-bg` = lemon,
`--bad-bg` = peach, `--accent` = ink, `--accent-on` = ink-on,
`--accent-dim` = card-alt, `--accent-2` = mint-ink, `--border` = line.

### Radii

| Token | Value | Use |
|---|---|---|
| `--radius-xl` | 20px | cards, tiles, dialogs |
| `--radius-lg` | 14px | inset panels, inputs, tinted rows inside a card, insight rows |
| `--radius-md` | 10px | small chips inside rows, ladder cells, mini bars |
| `--radius-pill` | 999px | buttons, nav, badges, filter chips, segmented controls |

`--radius-tile` and `--radius-sub` still resolve (20px / 14px) for
untouched call sites, but new code uses the names above.

### Type

One family: **Manrope** (Google Fonts, weights 500 600 700 800).
`--font-sans` and `--font-display` both resolve to Manrope. `--font-mono`
is **JetBrains Mono** and is used ONLY for goal codes, ticket keys,
commit hashes, and code. Never for labels, buttons, captions or numbers.
`--font-dot` still resolves (to Manrope) so nothing crashes, but every
usage must be removed.

| Role | Size / weight / tracking | Class recipe |
|---|---|---|
| Display (page title) | 28px / 800 / -0.03em / lh 1.15 | `text-[28px] font-extrabold tracking-[-0.03em] leading-[1.15]` |
| Big numeral | 44–56px / 800 / -0.04em / lh 1 / tabular | `text-[56px] font-extrabold tracking-[-0.04em] leading-none tabular-nums` |
| Section title | 18px / 700 / -0.01em | `text-[18px] font-bold tracking-[-0.01em]` |
| Card title | 15px / 700 / lh 1.3 | `text-[15px] font-bold leading-[1.3]` |
| Row title | 14.5px / 700 | `text-[14.5px] font-bold` |
| Body | 14px / 500 / lh 1.5 | `text-[14px]` (body default) |
| Small body | 13px / 500 / lh 1.5 | `text-[13px]` |
| Label | 12px / 600 / muted | `text-[12px] font-semibold text-muted-fg` |
| Caption (rare, uppercase) | 11px / 700 / +0.06em / uppercase / muted | `text-[11px] font-bold tracking-[0.06em] uppercase text-muted-fg` |
| Badge text | 11.5px / 700 | inside `<Badge>` |

Sentence case everywhere. Uppercase only through the Caption recipe (the
`<Label caps>` primitive), and only for a stat's caption under a big
numeral. Never uppercase a button, a nav item, a title, or a badge.

### Spacing

4pt grid. Page gutter `px-4 sm:px-10` (16px phones, 40px from sm up). Page
top `pt-7`, bottom `pb-16`. Card padding
`p-5` (20px) for grid cards, `p-6`/`p-7` (24/28px) for a hero card.
Grid gap `gap-4` (16px). Stack gap inside a card `gap-3.5` (14px). Page
header bottom margin `mb-7`.

### Page width

**Every page uses `PageContainer`; no page sets its own max-width.** One
token, `--page-max: 1440px` (Tailwind `max-w-page`), is the content width
for the whole app. `PageContainer` (`components/ui/page-container.jsx`) is
the only place that defines it together with the gutter and the page's
top/bottom padding:

```jsx
<PageContainer>            {/* <main>: px-4 sm:px-10 · pt-7 pb-16 */}
  <PageHeader … />         {/* inner box: mx-auto max-w-page */}
  <DrillDownNav />         {/* optional sub-nav, always right here */}
  …
</PageContainer>
```

- The shell header, backfill banner and footer use `PageWidth` (the same
  gutter + width without the vertical padding), so a page's content edges
  line up with the header's at every width.
- Never add `max-w-[…]`, `mx-auto` or `px-4 sm:px-10` to a page root, and
  never negate the gutter (`-mx-4 sm:-mx-10`) to escape it.
- Tables, boards, grids, charts and card lists use the full container
  width. Running text caps itself at a readable measure: `max-w-[70ch]`
  (the PageHeader subtitle already does). Dialogs, auth / onboarding cards
  and popovers keep their own widths — they are not pages.
- An admin page renders inside `AdminShell`, which is a `PageContainer`
  with the section rail in its first column.

## 3. Primitives (`apps/web/src/components/ui`)

Always import from the barrel `@/components/ui`. Feature code never
edits `components/ui`. If a primitive is missing, build it with tokens
inline in the feature and note it in your report.

| Primitive | Props | Notes |
|---|---|---|
| `Button` | `variant` = `ink` (default) · `soft` · `tint` · `ghost` · `danger`; `size` = `sm` (36px) · `md` (40px) · `lg` (44px); `tone` (for `tint`) = mint · sky · lav · peach · lemon; `arrow` (bool, trailing mint circle with arrow, ink only); `iconOnly` | Pill shape. Sentence case. Manrope 700 for ink, 600 otherwise. Legacy `variant="primary"` and `"solid"` map to ink. Never uppercase, never mono. |
| `Card` | `tone` = none (white) · mint · sky · lav · peach · lemon · ink; `padding` (default 20); `radius` = xl (default) · lg; `className` | No border. `--shadow-card` in light. `tone="ink"` is the solid dark card. Legacy `variant="accent"` maps to `tone="ink"`. |
| `BentoTile` | unchanged API (`col`, `row`, `label`, `title`, `right`, `variant`) | Thin wrapper over Card. `variant="accent"` renders `tone="ink"`. Label renders through `<Label>`. |
| `Badge` (alias `Pill`) | `tone` = neutral (default) · mint · sky · lav · peach · lemon · ink; `dot` (bool, leading 6px dot in currentColor); `className` | 11.5px 700, pill, `px-2.5 py-1`, sentence case. Legacy tones: `ok`/`good` → mint, `warn` → lemon, `bad` → peach, `accent` → lav, `solid` → ink, `default`/`muted` → neutral. `mono` prop is ignored. |
| `Label` (alias `MonoLabel`) | `caps` (bool); `as`; `className` | 12px 600 muted sentence case; `caps` gives the Caption recipe. Never mono. |
| `Stat` | `label`, `value`, `unit`, `delta`, `deltaInvert`, `sub`, `size` = md (44px) · lg (56px) | Numeral in Manrope 800 tabular. Delta renders as a mint/peach `Badge`. |
| `Delta` | `value`, `invert` | Renders as a mint (good) / peach (bad) / neutral `Badge` with `+`/`−` sign. No arrows. |
| `PageHeader` | `crumb`, `title`, `subtitle`, `right` | Crumb = Label. Title = Display recipe. `italicWord` is accepted and ignored. Optional GSAP reveal kept. |
| `PageContainer` / `PageWidth` | `as`, `className`, `innerClassName` | The one page width (`max-w-page` = `--page-max`, 1440px) + gutter. `PageContainer` adds `pt-7 pb-16` (132px at the bottom, `--page-end`, where the agent's bar stands over the page; what sticks to the window's bottom uses `--bar-space`) and is every page's root; `PageWidth` is the header/footer/banner variant. |
| `Section` | `title`, `right`, `children`, `className` | Section-title recipe with `mb-3.5`. No rule line. `num` is accepted and ignored. |
| `SegmentedControl` | `options: [{value,label,count?}]`, `value`, `onChange`, `size` = sm · md, `onCard`, `as` = `tablist` (default) · `radiogroup`, `ariaLabel`, `controls` (panel id or `value => id`), `idBase` | Pill track in `bg-card` (or `bg-card-alt` on a card), active item = ink pill. `tablist` for view switchers (tab + aria-selected), `radiogroup` for filters / settings / one-of-N (radio + aria-checked). Both: roving tabindex, ←/→/Home/End. Always pass `ariaLabel`. Overflow scrolls with a fade on the hidden edge(s); the active option is scrolled into view. |
| `FilterChip` | `label`, `value`, `icon`, `onClick`, `active`, `count` | 40px pill: `Label: Value ▾`. |
| `InsightRow` | `children`, `action: {label, href?, onClick?}`, `tone` = neutral · lav | Sparkle icon (lavender ink) + one line + one link. Sits at the bottom of a card. |
| `FillStrip` | `cells: [{state: filled · owed · current · future · settled · before, label?}]`, `size` = sm (6px) · md (10px) · row (8×16 cells) | filled = ink, owed = peach-text, current = track with a dashed muted outline, future = track, settled = track at 60%, before = a track-coloured outline only. |
| `Input`, `Field`, `Select`, `Checkbox` | as today | Filled `bg-card-alt`, `--radius-lg`, 44px, a 1px `border-field-line` at rest (see "Inputs are the exception to borderless" below), 2px ink ring on focus. Field label = `<Label>`, hint = 12px `text-muted-fg`. Select popup = card with `--shadow-float`. |
| `IconButton` | `label` (aria), `size` = sm (32) · md (38); `children` = a lucide icon | Circle, `bg-card` on the canvas, `bg-card-alt` on a card. |
| `LiveValue`, `FreshnessNote`, `ValueSkeleton` | `status` = `{ hasValue, pending, refreshing, error, rateLimitedUntil, fetchedAt, provider, emptyLabel, retry? }`; `layout` = stack (default) · inline · compact; `skeleton` (width class); `hideNote`; `showQuiet`; `onRetry` | **Every provider-backed number goes through `LiveValue`.** First load = a skeleton the size of the number (1em tall, `bg-track`, pulse only with motion allowed) — never "—", "…" or 0. Refreshing with a value = the value + "updating…". Failed refresh = the last value + "as of 10:42 · Couldn't reach GitLab" (peach-text) + Retry. Rate limited = the last value + "as of 10:42 · GitHub rate limit — refreshing at 11:05" (lemon-text). Nothing at all = "No activity yet". Relative "updated 5 min ago" with the absolute time as tooltip. Build `status` with `useLiveStatus` / `useProviderFreshness` (integrations) or `useSourceLiveStatus` (goal-widgets). State mapping: `live-value-state.js` (tested). |
| `ProgressSummary` | `percent`, `logged`, `counts`, `note`, `help`, `emptyBadge` | The "Logged so far" card Home and Goals both lead with: headline + badges row, then the bar with its note at full width. |
| `Loader`, `Loading`, `TileState` | as today | Loader is a plain 3-dot pulse or ring in currentColor. No dot-matrix library. |
| `Bars`, `Sparkline`, `LineSpark`, `ContributionHeatmap` | as today | Bars: rounded 8/8/4/4 tops, highlighted bar = lav with the value printed on it. Lines: ink stroke, soft gradient fill. Colors only from tokens. |
| `Reveal`, `useFocusTrap`, `StarGlyph`, `ItemEvidence` | as today | Restyled to tokens. |

**Inputs are the exception to borderless.** A filled field on a card is
1.07:1 (light) / 1.10:1 (dark) against it — invisible as a boundary, which
fails WCAG 1.4.11 (3:1 for the visual boundary of a control). Every input,
select trigger and textarea therefore carries a resting
`border border-field-line` (≥ 3:1 on `--bg`, `--card` and its own
`--card-alt` fill). This applies ONLY to form fields — cards, panels, chips
and buttons stay borderless. A bare field inside an already-bounded control
(the command palette row, a `tone="bare"` Select) doesn't need one.

**Text links as targets.** A standalone text link or text button (History,
Edit note, Manage…) takes the `link-target` utility: inline-flex, 24px
minimum height (WCAG 2.5.8) without changing its type.

Removed and must not be imported anywhere: `DitherField`, `DitherDisc`,
`DitherBars`, `Grain`, `GlyphAgent`.

### Focus and motion

The global focus ring (2px ink, 2px offset; 0 offset on fields) lives in
`@layer base` with no `border-radius` of its own, so the outline follows
the element's radius (a pill stays a pill) and a component's own
`focus-visible:` utility wins. `prefers-reduced-motion: reduce` collapses
every transition, animation and smooth scroll globally.

## 4. Shell (`apps/web/src/components/shell`)

- Header: 72px tall, canvas background, no border. Left: a 28px ink
  rounded square + "DevHub" 17px 800. Center: nav as pills, active =
  `bg-ink text-ink-on`, inactive = `text-fg` with `hover:bg-card`.
  Right: circular `IconButton`s (search opens the command palette, bell
  with a peach-text dot) and the user chip as a `bg-card` pill with a
  lavender avatar, name, hub badge and chevron. Theme toggle stays as a
  circular icon button. Mobile: hamburger + stacked pill list.
- No version tag in the header. No `⌘K` chip (the search button is the
  affordance).
- Footer: 12.5px muted, no top border, `mt-8 py-4`.
- AppShell: no `<Grain>`. Everything else unchanged.

## 5. Patterns

**Page header.** Every page opens with `PageHeader`, first thing inside
`PageContainer`: crumb (Label) → Display title (28px) → optional subtitle
(14.5px muted, max-w 70ch) on the left; actions (FilterChips, a
SegmentedControl, primary Button, a ghost "back" Button on a drill-in page)
on the right, bottom-aligned. No hand-rolled `<h1>`. A page with a sub-nav
renders `<DrillDownNav />` directly after the header; its placement is
built in, so pages pass no margin classes.

**Card.** White, no border, 20px radius, `p-5`. A card's internal
sections are separated by `border-t border-line`, never by boxes.

**Tinted card / row.** A `Card tone="peach"` (or a `rounded-[var(--radius-lg)]
bg-peach text-peach-ink p-3.5` row inside a white card) is how a status
becomes a surface. The text on a tint is ALWAYS the tint's ink.

**Badge.** One per row, right-aligned, sentence case. A `dot` badge for
live status, no dot for grade/tier.

**Insight row.** At the bottom of a card: sparkle + one sentence + one
link. AI text is always marked with the sparkle.

**Fill strip / progress.** Cadence windows as rounded pills or 8×16 cells.
Ink = filled, peach-text = owed, dashed = current, `--track` = empty.
Progress bars: ink fill on a `bg-track` track. Labels in 11.5px
`text-muted-fg` under it.

**Buttons.** One ink button per view. Secondary actions are `soft`.
Destructive actions are `danger` (solid peach ink, peach text), never red-outlined.

**Empty state.** Inside a white card: 15px 700 title, 13px muted body,
one soft or ink button. No dashed border.

**Dialogs / modals / drawers.** `bg-card`, `--radius-xl`, `--shadow-float`,
`p-6`, backdrop `bg-scrim` (not `bg-fg/40`, which turns into a white wash
in dark). Title = Section-title recipe.

**Tables.** Header row = Label recipe (sentence case) with
`border-b border-line`; rows `border-t border-line`; no zebra.

**Charts.** Ink for the primary series, lav for the highlighted item,
card-alt for context bars, mint/peach only for good/bad deltas. Value
labels printed on the bar (11px 700). No dot fields, no dither.

## 6. Forbidden → replacement

| Forbidden | Replace with |
|---|---|
| `fontFamily: "var(--font-dot)"`, `font-dot`, `em.accent`, `italicWord` | Display or numeral recipe in Manrope |
| `fontFamily: "var(--font-mono)"` on labels/buttons/captions | Label / Caption recipe. Keep `font-mono` only for codes and hashes |
| `uppercase tracking-[…]` on anything but a Caption | sentence case |
| `border-dashed`, `border-b border-border` rules under titles | no rule, or `border-t border-line` inside a card |
| `border border-border` around a card | no border |
| `bg-accent-dim`, `text-accent`, `border-accent`, `var(--accent)` | `bg-card-alt` for surfaces; `text-fg` for links (700 weight); `bg-lav text-lav-ink` for AI/highlight; `bg-ink` for the primary |
| `text-good` / `text-warn` / `text-bad` as text colors | a Badge, or `text-mint-ink` / `text-lemon-ink` / `text-peach-ink` ONLY on a matching tint surface. On a plain surface (inline error, destructive menu item, dot) use `text-peach-text` / `bg-peach-text` etc. |
| `text-{tint}-ink` / `bg-{tint}-ink` on `bg-card` / `bg-bg` / `bg-card-alt` | `text-{tint}-text` / `bg-{tint}-text` |
| `text-dim-fg` on readable text (hints, timestamps, empty-state copy, axis labels) | `text-muted-fg`. Dim is for disabled text and decorative separators only |
| `bg-fg/40` backdrop | `bg-scrim` |
| `bg-card-alt` as an empty progress track | `bg-track` |
| `rounded-md`, `rounded-[4px]`, `rounded-[6px]`, `rounded-lg` (8px) | `rounded-[var(--radius-md)]` or larger |
| `DitherField`, `DitherDisc`, `DitherBars`, `Grain`, `GlyphAgent`, dot-grid `radial-gradient` textures | delete |
| Raw hex outside `pdf/` and named chart palettes | tokens |
| `↑ ↓ → ▾ ▴ ·` used as icons in text | lucide icons (`ArrowRight`, `ChevronDown`, …) at 14–16px; the middle dot `·` is allowed as a text separator |
| `Pill` | `Badge` |
| `MonoLabel` | `Label` |
| Section headers with `num="01"` | `Section title=…` |

## 7. Migration procedure per file

1. Read the whole file first.
2. Replace imports: `Pill` → `Badge`, `MonoLabel` → `Label`, remove the
   deleted primitives.
3. Delete every inline `style={{ fontFamily: … }}`.
4. Replace every uppercase/mono label with the Label recipe.
5. Replace every bordered card with the Card primitive or the card
   recipe (`rounded-[var(--radius-xl)] bg-card p-5`, shadow via
   `style={{ boxShadow: "var(--shadow-card)" }}` when it is not a
   `<Card>`).
6. Map colors: accent → ink/lav, good → mint, warn → lemon, bad → peach.
7. Map radii to xl/lg/md/pill.
8. Replace text glyph icons with lucide icons.
9. Keep all logic, hooks, data flow, aria attributes, keyboard handling,
   test ids and copy intact. This is a visual migration, not a rewrite.
   Do not rename exports, do not change props consumed by other
   features, do not touch stores, hooks or metrics files unless they
   contain JSX.
10. Run the guard grep for your files (section 8) until it is clean.

## 8. Guard (must stay clean)

`apps/web/src/design-system-guard.test.js` walks `src/` and fails on:
`font-dot`, `--font-dot`, `--dot`, `DitherField`, `DitherDisc`,
`DitherBars`, `<Grain`, `GlyphAgent`, `italicWord=`, `border-dashed`,
inline `fontFamily:`, `text-[9px]`, `text-[10px]`, `text-[10.5px]`,
and raw 6-digit hex outside `features/evidence/pdf/` and
`*-palette.js`. It also fails on a bare `text-dim-fg` used for readable
text (allowed: `placeholder:`/`disabled:` variants, `·`/`—` separators,
aria-hidden glyphs, dimmed cells, plus a short per-file allow-list), and on
a `{text,bg,fill,…}-<tint>-ink` with no `bg-<tint>` / `tone="<tint>"`
surface on the same element or within the 16 lines above.
`src/design-system-contrast.test.js` computes every text pair (fg,
muted-fg, each `-text` and placeholder-fg on bg / card / card-alt; each `-ink` on its tint)
at ≥ 4.5:1 and field-line / dim-fg / track at their non-text bars, in both
themes. Run it with:

```
npx tsx --test src/design-system-guard.test.js
```

Quick manual check for a folder:

```
grep -rnE "font-dot|--dot|Dither|<Grain|GlyphAgent|italicWord|border-dashed|fontFamily:|text-\[(9|10|10\.5)px\]|#[0-9a-fA-F]{6}\b" <folder>
```

## 9. Removed surfaces

- The marketing landing page (`features/landing`) is deleted. `/` for a
  signed-out visitor redirects to `/login`. Signed-in users still go to
  their hub.
- The analyst "GLYPH" face (`GlyphAgent`, `glyph-moods.js`, the dark
  instrument rail and its `--glyph-*` tokens) is deleted. The analyst
  page becomes a normal themed overlay: a white card workspace with a
  left column of mode pills (Widgets / Analysis / Review / Chat) and the
  same content, all in tokens.
- Per-hub accent skins (`[data-hub="manager"]` overrides, the registry
  `theme.accent` colors) are no longer applied. Hubs differ by content,
  not by color.
