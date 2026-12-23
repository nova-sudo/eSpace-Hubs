# In-chat cards

Interactive cards that chat apps with MCP Apps support (Claude, ChatGPT, VS Code and others) show in place of a tool's text. Everything else keeps getting the same JSON text, so the text is the fallback and needs no extra work.

The four goal results (`goal_health`, `list_goals`, `get_goal`, `whats_next`) also say it in words for apps without cards. Their functions are in `src/modules/mcp/text.ts`; pass one as the third argument of `run` in `server.ts` to give another tool the same. The words come first in the result's text and as `text`, the first field of `structuredContent`, because Claude Code in a terminal shows and reads only that.

## Add a card to a tool

1. Write `cards/views/<name>.tsx`. It ends with `mountCard(View, { tool: "<tool_name>" })`. `views/whats-next.tsx` is the example to copy.
2. Point the tool at it in its registration: `_meta: cardMeta("<name>")` (from `src/modules/mcp/cards.ts`).
3. Add sample results in `cards/fixtures/<name>.json` and look at them: `npm run cards:preview -w apps/api`, then http://localhost:4100.

The file name is the card's name; there is no list to update. `npm run cards` bundles the views into `src/modules/mcp/cards.generated.ts` (git-ignored) and runs before build, typecheck, test and dev. `mcp-cards.test.ts` fails if a tool points at a missing card or a card has no tool.

## Inside a card

Import everything from `../lib/index.js`.

- `data` is the tool's result, typed from the server function that builds it. `useCard()` gives `canWrite` (hide write buttons when false), `canWriteTeam` (the same for approving, grading and assigning), `appUrl`, and `refresh()`, which calls the card's tool again.
- `callTool(name, args)` calls one of our tools and returns its data, or throws an error whose message can be shown as is.
- `useAction(work)` runs a button's work. Pass it to `ActionButton` or `ConfirmButton` for the busy, done and error states.
- `tellAssistant("Logged 3 PRs on goal X.")` after a save, so the assistant knows without the user typing.
- `askAssistant(text)` posts a chat message as the user, for "continue with this" buttons.
- `ToolView` shows another read tool's result inside the card, `useViews` stacks views, and `Header onBack` returns.
- `goals.tsx` has the tier and status badges, the tier picker and date formatting.
- `timeline.tsx` draws a goal's periods (`PeriodGrid`), a bar on an axis of days (`TimelineBar`) and the four levels (`TierSteps`). What counts as logged, missing or still to come is decided in `src/modules/mcp/timeline.ts`, never in a card.

## Guided processes

`views/process.tsx` maps each step id to a component; the steps live in `shared/process/`, and `frame.tsx` draws the numbered list. To add a step: add its id to `STEP_IDS` in `src/modules/mcp/process-model.ts`, its title and done rule in `processes.ts`, and its component. A step calls `next()` after a save, which reads the process again and opens whatever comes next. Always leave a way forward: a step with nothing left to do shows `Continue`.

## Things to know

- A tool called from a card returns its data to that card. **The chat app does not open that tool's own card.** To show another card's screen, export its component from `cards/shared/` and render it in place, or use `askAssistant` to have the assistant open it.
- A tool only cards should call (a refresh, a lookup) takes `_meta: cardOnlyMeta()`. Not every chat app hides it from the assistant, so it must be safe if the assistant calls it.
- Reopening an old chat replays the old result. Cards refetch when it is over five minutes old; pass `refreshWhenOld: false` if the tool costs money or writes.
- `canWrite` only decides what to show. The server still checks every call.
- No menus or popovers (the chat clips them), no scrolling areas, nothing loaded from the network, 44px targets, and colors only from `styles.css`.
- Keep results under 150,000 characters: Claude hands larger ones to the card as a file pointer.
