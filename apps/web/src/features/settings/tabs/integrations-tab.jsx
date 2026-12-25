"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Badge, Button, Card, ConfirmDialog, Section } from "@/components/ui";
import {
  DASHBOARD_PROVIDER_DEPENDENCIES,
  describeConnectionError,
  describeLastError,
  disconnectProvider,
  PROVIDERS,
  providerDescription,
  useIntegrations,
} from "@/features/integrations";
import {
  useActiveHub,
  useAllowedProviders,
} from "@/features/hubs";
import { startGitHubOAuth } from "@/lib/oauth-pkce";
import { useMyEngagementConfig, useSession } from "@/features/auth";
import {
  GitLabTokenForm,
  JenkinsTokenForm,
  JiraTokenForm,
} from "../token-forms";

/** Pre-computed: provider id → tile labels that depend on it. */
const TILES_BY_PROVIDER = (() => {
  const out = {};
  for (const dep of Object.values(DASHBOARD_PROVIDER_DEPENDENCIES)) {
    for (const pid of dep.providers) {
      (out[pid] ??= []).push(dep.label);
    }
  }
  return out;
})();

/** Map provider id → OAuth start function. Single point of dispatch. */
const OAUTH_STARTERS = {
  github: startGitHubOAuth,
};

export function IntegrationsTab() {
  const allowed = useAllowedProviders();
  const hub = useActiveHub();
  const totalCatalog = Object.keys(PROVIDERS).length;
  const hiddenCount = totalCatalog - allowed.length;

  return (
    <div className="flex flex-col gap-8">
      <Section title="Status">
        <IntegrationHealthSummary providers={allowed} />
      </Section>

      <Section title="Providers">
        <div className="flex flex-col gap-3">
          {allowed.map((p) => (
            <ProviderCard key={p.id} provider={p} />
          ))}
          {hub && hiddenCount > 0 ? (
            <div className="rounded-[var(--radius-lg)] bg-card-alt px-4 py-3 text-[12px] text-muted-fg">
              {hiddenCount} provider{hiddenCount === 1 ? " is" : "s are"} not used
              in the <span className="text-fg font-semibold">{hub.label}</span>. Switch to a
              hub that uses {hiddenCount === 1 ? "it" : "them"} to connect.
            </div>
          ) : null}
        </div>
      </Section>

      {/* Keep this honest and in sync with CLAUDE.md §4 + the Danger
          zone copy: tokens are server-side, encrypted at rest, and
          decrypted only inside the API process. GitHub is the one provider
          the app writes to (modules/github-links). */}
      <Section title="Your tokens and what we do with them">
        <Card className="p-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
            <PrivacyPoint
              title="Encrypted on our server"
              body="Your tokens and passwords are sent over a secure connection and stored encrypted. Only our server can unlock them, and only to make requests for you. They are never logged and never sent back to your browser."
            />
            <PrivacyPoint
              title="Follows your account"
              body="A connection belongs to your account, so it is there on every device. Disconnecting here deletes it for all of them. Recent results (pull requests, tickets and builds you can see, never tokens) are kept in this browser so pages open quickly, and are cleared when you sign out."
            />
            <PrivacyPoint
              title="What we read and write"
              body="We read your pull requests, tickets and builds. GitLab, Jira and Jenkins are only ever read. On GitHub the app writes two things, only when you ask: an issue for each period of a goal you publish, and a comment when you, as a manager, post a note or grade. After you publish, it checks those issues about every hour."
            />
            <PrivacyPoint
              title="Permissions we ask for"
              body="GitLab: read_api, read_user and read_repository, all read-only. GitHub: repo and read:user, because GitHub has no read-only permission that covers private repositories. Jira and Jenkins: whatever your own account can see."
            />
            <PrivacyPoint
              title="Revoke any time"
              body="Disconnecting here deletes our copy, but the token itself keeps working at the provider. To end it for good, also revoke it there (GitHub settings, GitLab access tokens or Atlassian API tokens)."
            />
          </div>
        </Card>
      </Section>

      <Section title="What the AI sees">
        <Card className="p-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
            <PrivacyPoint
              title="AI text does leave"
              body="What you type for the AI (questions, goal descriptions, tracker descriptions, chat) is sent to our API and on to Claude, Anthropic's AI model. Nothing is answered on your device."
            />
            <PrivacyPoint
              title="The agent reads your data to answer"
              body="To answer you, the agent looks up what it needs (your goals, readings, evidence and grades, and your team's if you manage one) and sends that to Claude with your question. It asks before it changes anything. The conversation stays in this browser tab and goes when you close it, start over or sign out. If you speak, your browser turns the audio into text, and some browsers send it to their maker to do that; we never receive the audio."
            />
            <PrivacyPoint
              title="Attached documents too"
              body="Attach a PDF, DOCX, XLSX or CSV to “Build your own tracker” and the file is uploaded to our API, its text pulled out there, and that text sent to Claude too. You see the extracted text and can edit or trim it before it goes anywhere."
            />
            <PrivacyPoint
              title="We don't keep the file"
              body="Uploads are parsed in memory and then dropped: they are not stored anywhere. We log the size, type and outcome to fix failures, never the contents. Only the tracker you approve is saved."
            />
            <PrivacyPoint
              title="Their retention, their rules"
              body="Once text reaches the AI provider it's covered by that provider's policy. Commercial APIs commonly hold inputs and outputs for up to 30 days. Don't attach anything you wouldn't send to that vendor directly."
            />
          </div>
        </Card>
      </Section>
    </div>
  );
}

function IntegrationHealthSummary({ providers }) {
  const { isConnected, integrations } = useIntegrations();
  return (
    <Card className="overflow-hidden p-0">
      <table className="w-full text-left">
        <thead>
          <tr className="border-b border-line">
            <th className="px-4 py-2.5 text-[12px] font-semibold text-muted-fg">
              Provider
            </th>
            <th className="px-4 py-2.5 text-[12px] font-semibold text-muted-fg">
              Status
            </th>
            <th className="hidden px-4 py-2.5 text-[12px] font-semibold text-muted-fg sm:table-cell">
              Used for
            </th>
          </tr>
        </thead>
        <tbody>
          {providers.map((p) => {
            const connected = isConnected(p.id);
            const failing = connected && Boolean(integrations[p.id]?.lastError);
            const tiles = TILES_BY_PROVIDER[p.id] ?? [];
            return (
              <tr key={p.id} className="border-t border-line first:border-t-0">
                <td className="px-4 py-3 text-[13px] font-semibold text-fg">
                  {p.label}
                </td>
                <td className="px-4 py-3">
                  <Badge tone={failing ? "peach" : connected ? "mint" : "neutral"} dot>
                    {failing ? "Needs attention" : connected ? "Connected" : "Not connected"}
                  </Badge>
                </td>
                {/* On a phone the provider's own card below says it. */}
                <td className="hidden px-4 py-3 sm:table-cell">
                  {tiles.length === 0 ? (
                    <span className="text-[11.5px] text-muted-fg">—</span>
                  ) : (
                    <div className="flex flex-wrap gap-1.5">
                      {tiles.map((t) => (
                        <Badge key={t} tone="neutral">
                          {t}
                        </Badge>
                      ))}
                    </div>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </Card>
  );
}

function ProviderCard({ provider }) {
  const { integrations, isConnected } = useIntegrations();
  const { config: engagementCfg } = useMyEngagementConfig();
  const { user } = useSession();
  const connected = isConnected(provider.id);
  const meta = integrations[provider.id];
  // The proxy stamps `lastError` whenever an upstream call fails
  // (401/403/network). A green "Connected" badge on top of that was
  // the lie the audit caught — surface it and offer the fix.
  const lastError = connected ? meta?.lastError : null;
  // "Reconnect" / "Replace token" re-opens the credential form on an
  // already-connected card; it collapses again once the new token
  // verifies (the form calls onConnected).
  const [reconnecting, setReconnecting] = useState(false);
  // Saving marks the provider connected before the check is over; the form
  // stays, or the reason of a failed check would go with it.
  const [checking, setChecking] = useState(false);
  const [startError, setStartError] = useState(null);
  const [askDisconnect, setAskDisconnect] = useState(false);
  const showForm = !connected || reconnecting || checking;

  const status = checking
    ? { tone: "lemon", label: "Checking…" }
    : lastError
    ? { tone: "peach", label: "Needs attention" }
    : connected
      ? { tone: "mint", label: "Connected" }
      : { tone: "neutral", label: "Not connected" };

  async function startOAuth() {
    setStartError(null);
    try {
      // Pass per-user engagement config — the GitHub client id depends
      // on whether the user is on the eSpace or Crealogix engagement.
      // returnTo brings the user back to this tab after the callback.
      await OAUTH_STARTERS[provider.id]({
        clientId: engagementCfg?.githubClientId,
        returnTo: `${window.location.pathname}?tab=integrations`,
      });
    } catch (e) {
      setStartError(describeConnectionError(e, { provider: provider.id, label: provider.label }));
    }
  }

  function handleDisconnect() {
    setAskDisconnect(false);
    disconnectProvider(provider.id);
    setReconnecting(false);
    toast.success(`Disconnected from ${provider.label}`);
  }

  const formProps = { onConnected: () => setReconnecting(false), onBusy: setChecking };
  const form =
    provider.authMode === "token" ? (
      <JiraTokenForm {...formProps} />
    ) : provider.authMode === "pat" ? (
      <GitLabTokenForm {...formProps} />
    ) : provider.authMode === "basic" ? (
      <JenkinsTokenForm {...formProps} />
    ) : (
      <Button onClick={startOAuth}>
        {connected ? `Reconnect ${provider.label}` : `Connect ${provider.label}`}
      </Button>
    );

  return (
    <Card className="p-5">
      <div className="grid grid-cols-[44px_1fr] items-start gap-x-4 gap-y-3 sm:grid-cols-[44px_1fr_auto]">
        <ProviderGlyph glyph={provider.glyph} />
        <div className="min-w-0">
          <div className="mb-0.5 flex items-center gap-2.5">
            <span className="text-[15px] font-bold text-fg">{provider.label}</span>
            <Badge tone={status.tone} dot>
              {status.label}
            </Badge>
          </div>
          {connected && meta && !checking ? (
            <div className="text-[12px] text-muted-fg">
              {meta.username ? `@${meta.username}` : ""}
              {meta.username && meta.connectedAt ? " · " : ""}
              {meta.connectedAt
                ? `since ${new Date(meta.connectedAt).toLocaleDateString("en-US", {
                    month: "short",
                    day: "numeric",
                    year: "numeric",
                  })}`
                : ""}
            </div>
          ) : null}
          {lastError && !checking ? (
            <div className="mt-2 rounded-[var(--radius-lg)] bg-peach px-3 py-2 text-[12px] leading-[1.5] text-peach-ink">
              {describeLastError(lastError, {
                provider: provider.id,
                label: provider.label,
                url: meta?.endpointUrl,
              })}
              {meta?.lastErrorAt
                ? ` Last tried ${new Date(meta.lastErrorAt).toLocaleString("en-US", {
                    month: "short",
                    day: "numeric",
                    hour: "2-digit",
                    minute: "2-digit",
                  })}.`
                : ""}{" "}
              <button
                type="button"
                className="font-bold underline"
                onClick={() =>
                  provider.authMode === "oauth" ? startOAuth() : setReconnecting(true)
                }
              >
                Reconnect
              </button>
            </div>
          ) : null}
          <div className="mt-1.5 text-[11.5px] text-muted-fg">
            {providerDescription(provider, user?.engagement)}
          </div>
          {(TILES_BY_PROVIDER[provider.id] ?? []).length > 0 ? (
            <div className="mt-2 flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] text-muted-fg">Used for:</span>
              {(TILES_BY_PROVIDER[provider.id] ?? []).map((t) => (
                <Badge key={t} tone="neutral">
                  {t}
                </Badge>
              ))}
            </div>
          ) : null}
          {showForm ? (
            <div className="mt-4">
              {reconnecting ? (
                <div className="mb-2 text-[12px] text-muted-fg">
                  This replaces the saved one straight away. If it doesn&apos;t work, {provider.label} is
                  disconnected until you enter one that does.
                </div>
              ) : null}
              {form}
              {startError ? (
                <p role="alert" className="m-0 mt-2 max-w-xl text-[12.5px] leading-[1.5] text-peach-text">
                  {startError}
                </p>
              ) : null}
              {reconnecting && !checking ? (
                <Button
                  variant="ghost"
                  size="sm"
                  className="mt-2"
                  onClick={() => setReconnecting(false)}
                >
                  Cancel
                </Button>
              ) : null}
            </div>
          ) : null}
        </div>
        {connected && !checking ? (
          // Under the details on a phone, beside them from sm up.
          <div className="col-start-2 flex flex-wrap gap-1.5 sm:col-start-auto">
            {!reconnecting ? (
              <Button
                variant="ghost"
                size="sm"
                onClick={() =>
                  provider.authMode === "oauth" ? startOAuth() : setReconnecting(true)
                }
              >
                {provider.authMode === "oauth" ? "Reconnect" : "Replace token"}
              </Button>
            ) : null}
            <Button variant="danger" size="sm" onClick={() => setAskDisconnect(true)}>
              Disconnect
            </Button>
          </div>
        ) : null}
      </div>
      <ConfirmDialog
        open={askDisconnect}
        title={`Disconnect ${provider.label}?`}
        body={`We delete the saved ${provider.label} sign-in from your account, on every device. Goals and pages that read from ${provider.label} stop updating until you connect again. The token itself stays valid at ${provider.label} until you revoke it there.`}
        confirmLabel="Disconnect"
        onClose={() => setAskDisconnect(false)}
        onConfirm={handleDisconnect}
      />
    </Card>
  );
}

/** Provider mark — a soft square carrying the provider's short glyph text. */
function ProviderGlyph({ glyph }) {
  return (
    <span className="grid h-11 w-11 place-items-center rounded-[var(--radius-lg)] bg-card-alt text-[13px] font-bold text-fg">
      {glyph}
    </span>
  );
}

function PrivacyPoint({ title, body }) {
  return (
    <div>
      <div className="mb-1.5 text-[13px] font-bold text-fg">{title}</div>
      <div className="text-[12.5px] leading-[1.55] text-muted-fg">{body}</div>
    </div>
  );
}
