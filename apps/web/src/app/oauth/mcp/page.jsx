/**
 * /oauth/mcp?request=… — consent step of MCP sign-in.
 *
 * An AI assistant (Claude.ai, ChatGPT, …) sends the user here from
 * /api/v1/oauth/authorize. Like /companion/pair, this is a one-shot
 * dialog outside the hub shell: <SignInGate> gives a signed-out user a
 * sign-in link that returns to this exact URL.
 */

import { Suspense } from "react";
import { SignInGate } from "@/features/auth";
import { McpConsentForm } from "@/features/ai-assistants";

export const metadata = { title: "Connect an AI assistant" };

export const dynamic = "force-dynamic";

export default function McpConsentPage() {
  return (
    <main className="flex min-h-screen flex-col bg-bg text-fg">
      <Suspense fallback={null}>
        <SignInGate reason="Sign in to your eSpace Hubs account to connect your AI assistant.">
          <McpConsentForm />
        </SignInGate>
      </Suspense>
    </main>
  );
}
