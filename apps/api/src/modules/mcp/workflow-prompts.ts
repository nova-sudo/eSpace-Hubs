/**
 * Developer workflows as MCP prompts: the journeys a developer runs from
 * their assistant, stitched from the tools. Registered for read-and-write
 * tokens, since each one ends in saving something.
 */

import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";

const LOG_RULE =
  "Log each goal with the tool its howToLog.logWith names (record_reading, update_checklist, or get_period then fill_period for plans), and always add evidence (a PR, ticket, doc or link) when I mention one.";

function prompt(server: McpServer, name: string, title: string, description: string, steps: string[]): void {
  server.registerPrompt(name, { title, description }, () => ({
    messages: [{ role: "user", content: { type: "text", text: steps.join("\n") } }],
  }));
}

export function registerWorkflowPrompts(server: McpServer): void {
  prompt(server, "onboard_me", "Onboard me", "First-time setup: load my goals, set up every tracker and learn how to log.", [
    "Set me up on eSpace Hubs from scratch.",
    "1. Call list_goals. If I have no goals, or only a placeholder, ask me to paste my goals from the review system (objectives, goals, weights, descriptions) and load them with import_goals. If I already have goals, ask before replacing them, and give the old ones an archive_label.",
    "2. Call check_goal_plan and fix what it flags with update_goal (weights adding up to 100, due dates, descriptions), asking me where you need facts.",
    "3. For every goal without a tracker, follow set_up_my_trackers: preview_tracker (let the analyst pick, or build my own from my plan text), show me the preview, save_tracker when I agree, then answer_goal_context.",
    "4. Tell me which trackers wait for my manager's approval.",
    "5. For each live tracker, explain in one line how and how often I log it, and what the next tier needs (gap_to_next_tier).",
    "6. End with my first week's to-do list.",
  ]);

  prompt(server, "check_and_fill", "Check and fill", "Find everything that is owed right now and fill it in with me.", [
    "Check what I owe on eSpace Hubs and help me fill it in.",
    "1. Call whats_next and goal_health.",
    "2. For plan trackers, call get_period for the current period and list its empty fields. For the others, call get_goal and read howToLog.",
    "3. Go goal by goal: ask me what I did, short questions only, then save it. " + LOG_RULE,
    "4. If I mention a merged PR, ticket or review, also star it with log_evidence.",
    "5. Finish with what is filled, what is still owed, and the next due date.",
  ]);

  prompt(server, "catch_up", "Catch up on missed periods", "Back-fill plan periods and readings I missed.", [
    "Help me catch up on eSpace Hubs.",
    "1. Call goal_health. For each plan tracker, call get_period and collect the periods listed under owed.",
    "2. Oldest first, show me what each missed period asked for and ask what I did then. Save it with fill_period and that period's number, with evidence. If I did nothing that period, say so and move on.",
    "3. For other goals that are behind, ask for the missing readings and save them with record_reading and the right date.",
    "4. Finish with how many periods were filled and what is still missing.",
  ]);

  server.registerPrompt(
    "evidence_sweep",
    {
      title: "Evidence sweep",
      description: "Turn this period's work (PRs, tickets, docs) into evidence on the right goals.",
      argsSchema: { work: z.string().max(8_000).optional().describe("What you shipped, e.g. PR titles and links.") },
    },
    ({ work }) => ({
      messages: [
        {
          role: "user",
          content: {
            type: "text",
            text: [
              "Help me turn my recent work into evidence on eSpace Hubs.",
              work ? `My recent work:\n${work}` : "Ask me to paste what I shipped recently (PR titles and links, tickets, docs).",
              "1. Call list_goals and goal_health, and match each piece of work to the goal it supports. Show me the matches and ask me to confirm.",
              "2. Star each confirmed PR, ticket or review with log_evidence, with a one-line impact note.",
              "3. Where the goal's tracker is a plan or checklist, also add it as evidence on the current period (fill_period evidence) or the matching item (update_checklist evidence).",
              "4. If a PR should meet a rubric, offer grade_pr.",
              "5. Finish with which goals got evidence and which still have none.",
            ].join("\n"),
          },
        },
      ],
    }),
  );

  prompt(server, "start_new_cycle", "Start a new cycle", "Archive this cycle's goals and set up the next one.", [
    "Help me start a new review cycle on eSpace Hubs.",
    "1. Call goal_health and summarize where this cycle ended (tiers per goal).",
    "2. Ask me to paste the new cycle's goals, and what to call the old cycle.",
    "3. Load them with import_goals and that archive_label, so the old goals and their grades are kept under Past cycles. Confirm with me before you do.",
    "4. Call compare_cycles once the archive exists, and point out goals that carried over.",
    "5. Then run the tracker setup for every new goal, as in set_up_my_trackers.",
  ]);
}
