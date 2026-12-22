/**
 * Developer workflows as MCP prompts: the journeys a developer runs from
 * their assistant, stitched from the tools. Registered for read-and-write
 * tokens, since each one ends in saving something.
 */

import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";

/** Forms first; the typed route is for assistants that can't show them. */
const LOG_RULE =
  "If the form isn't shown, ask me short questions one goal at a time and save each answer yourself: log each goal with the tool its howToLog.logWith names (record_reading, update_checklist, or get_period then fill_period for plans), and always add evidence (a PR, ticket, doc or link) when I mention one.";

function prompt(server: McpServer, name: string, title: string, description: string, steps: string[]): void {
  server.registerPrompt(name, { title, description }, () => ({
    messages: [{ role: "user", content: { type: "text", text: steps.join("\n") } }],
  }));
}

export function registerWorkflowPrompts(server: McpServer): void {
  prompt(server, "onboard_me", "Onboard me", "First-time setup: load my goals, set up every tracker and learn how to log.", [
    "Set me up on eSpace Hubs from scratch.",
    "1. Call list_goals. If I have no goals, or only a placeholder, offer to read them from Zoho People in the browser where I'm signed in (ask me for browser access, only read, never ask for my password), or ask me to attach or paste them (objectives, goals, weights, descriptions). Show me what you found and load it with import_goals. If I already have goals, ask before replacing them, and give the old ones an archive_label.",
    "2. Call check_goal_plan. For each goal it flags (weights not adding up to 100, missing due dates or descriptions), call open_goal_form with that goal_id and your suggested values in prefill, so I only confirm.",
    "3. Call open_tracker_setup so I can choose, preview and save a tracker for every goal that has none. If the form isn't shown, follow set_up_my_trackers in text. Then call open_check_in for each new tracker with setup questions.",
    "4. Tell me which trackers wait for my manager's approval.",
    "5. For each live tracker, explain in one line how and how often I log it, and what the next tier needs (gap_to_next_tier).",
    "6. End with my first week's to-do list.",
  ]);

  prompt(server, "check_and_fill", "Check and fill", "Find everything that is owed right now and fill it in with me.", [
    "Check what I owe on eSpace Hubs and help me fill it in.",
    "1. Call open_check_in. It opens a form with everything that is behind or not logged, so I can fill it in there.",
    "2. " + LOG_RULE,
    "3. Call open_evidence_picker so I can star my recent merged PRs. If I mention a ticket or review, star it with log_evidence.",
    "4. When I say I'm done, call goal_health and finish with what is filled, what is still owed, and the next due date.",
  ]);

  prompt(server, "catch_up", "Catch up on missed periods", "Back-fill plan periods and readings I missed.", [
    "Help me catch up on eSpace Hubs.",
    "1. Call open_check_in. It includes the plan periods I missed, oldest first, up to four per goal.",
    "2. " + LOG_RULE + " Use the missed period's number for plans, and the right date for other readings. If I did nothing in a period, say so and move on.",
    "3. When I say I'm done, call open_check_in again if more periods are still owed.",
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
              work ? `My recent work:\n${work}` : "Call open_evidence_picker so I can pick from my merged PRs. Ask me only for work it can't list, such as tickets and docs.",
              "1. Call list_goals and goal_health, and match each piece of work to the goal it supports. Show me the matches and ask me to confirm.",
              "2. Star each confirmed item that isn't starred yet, with a one-line impact note: star_evidence for PRs from the picker, log_evidence for tickets, reviews and pasted work.",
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
    "5. Then call open_tracker_setup so I can set up a tracker for every new goal.",
  ]);
}
