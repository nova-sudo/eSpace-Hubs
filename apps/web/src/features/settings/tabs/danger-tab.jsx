"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Button, Card, ConfirmDialog, Section } from "@/components/ui";
import { disconnectAll, providerLabel, useIntegrations } from "@/features/integrations";
import { clearSnapshots, useSnapshots } from "@/features/snapshots";
import { useMyEngagementConfig, useSession } from "@/features/auth";

/**
 * Where to actually revoke a token once our copy is gone. Disconnecting
 * here deletes the encrypted credential from the user's account; the
 * token itself stays valid at the provider until revoked there.
 */
function RevokeLinks() {
  const { config } = useMyEngagementConfig();
  const { user } = useSession();
  const isEspace = (user?.engagement ?? "espace") === "espace";
  const gitlabUrl = config?.gitlabBaseUrl || process.env.NEXT_PUBLIC_GITLAB_URL;
  const links = [
    { label: "GitHub", href: "https://github.com/settings/applications" },
    gitlabUrl
      ? {
          label: "GitLab",
          href: `${gitlabUrl.replace(/\/$/, "")}/-/user_settings/personal_access_tokens`,
        }
      : { label: "GitLab", text: "User settings → Access tokens" },
    isEspace
      ? { label: "Jira", text: "change your Jira password if you think it leaked" }
      : {
          label: "Jira",
          href: "https://id.atlassian.com/manage-profile/security/api-tokens",
        },
  ];
  return (
    <span>
      Revoke them at{" "}
      {links.map((l, i) => (
        <span key={l.label}>
          {l.href ? (
            <a className="font-semibold underline" href={l.href} target="_blank" rel="noreferrer">
              {l.label}
            </a>
          ) : (
            <span>
              {l.label} ({l.text})
            </span>
          )}
          {i < links.length - 1 ? " · " : ""}
        </span>
      ))}
      .
    </span>
  );
}

function exportSnapshots(snapshots) {
  const blob = new Blob([JSON.stringify(snapshots, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `espace-devhub-snapshots-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  URL.revokeObjectURL(url);
  toast.success("Snapshots exported");
}

/** "GitHub, GitLab and Jira" */
function listed(names) {
  return names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

export function DangerTab() {
  const { snapshots } = useSnapshots();
  const { connectedProviders } = useIntegrations();
  const [asking, setAsking] = useState(null); // the action being confirmed

  const n = snapshots.length;
  const weeks = `${n} weekly snapshot${n === 1 ? "" : "s"}`;
  const connected = connectedProviders.map(providerLabel);

  const actions = [
    {
      title: "Export snapshots",
      body: "Download every weekly snapshot in your account as a JSON file.",
      cta: "Export",
      off: n === 0 ? "You have no snapshots yet." : null,
      run: () => exportSnapshots(snapshots),
    },
    {
      title: "Delete snapshot history",
      // Honest scope: this fires DELETE /snapshots per week, for the whole
      // account. Trends and the manager's view of them go with it.
      body: "Deletes every weekly snapshot from your account, on every device, with its notes. Your trends go with them.",
      cta: "Delete snapshots",
      off: n === 0 ? "You have no snapshots yet." : null,
      ask: {
        title: `Delete ${weeks}?`,
        body: `This deletes ${weeks} from your account on every device, with the numbers, goal readings and notes in them. Your goals and what you logged are kept. This can't be undone, so export them first if you may need them.`,
      },
      run: async () => {
        const r = await clearSnapshots();
        if (r?.ok) toast.success(`Deleted ${weeks}`);
        else toast.error(`${r?.failed ?? "Some"} of ${weeks} couldn't be deleted. Try again.`);
      },
    },
    {
      title: "Disconnect everything",
      // Honest scope: DELETE /integrations/:id for every provider. Nothing
      // is revoked upstream; see RevokeLinks.
      body: (
        <>
          Deletes every sign-in saved in your account{connected.length ? ` (${listed(connected)})` : ""}, on every
          device. The tokens stay valid at each provider until you revoke them there. <RevokeLinks />
        </>
      ),
      cta: "Disconnect all",
      off: connected.length === 0 ? "Nothing is connected." : null,
      ask: {
        title: `Disconnect ${listed(connected)}?`,
        body: `This deletes the saved sign-in for ${listed(connected)} on every device. Goals and pages that read from ${connected.length === 1 ? "it" : "them"} stop updating until you connect again.`,
      },
      run: async () => {
        const r = await disconnectAll();
        if (r?.ok) toast.success(`Disconnected ${listed(connected)}`);
        else toast.error("Not everything could be disconnected. Check Integrations and try again.");
      },
    },
    {
      title: "Reset this device",
      // Honest scope: localStorage.clear() wipes DEVICE state only. Goals,
      // snapshots and grades are server-side and survive.
      body: "Clears what this app stored in this browser: preferences, drafts and saved copies of your data. Your goals, snapshots and grades stay in your account.",
      cta: "Reset device",
      ask: {
        title: "Reset this device?",
        body: "This clears your preferences, unsaved drafts and saved copies of your data in this browser. Your account keeps your goals, snapshots, evidence and grades.",
      },
      run: () => {
        localStorage.clear();
        location.href = "/";
      },
    },
  ];

  return (
    <Section title="Danger zone">
      <div className="flex flex-col gap-3">
        {actions.map((action) => {
          const { title, body, cta, ask, off, run } = action;
          return (
            <Card
              key={title}
              tone={ask ? "peach" : undefined}
              className="flex flex-col items-start gap-x-5 gap-y-3 p-5 sm:flex-row sm:items-center sm:justify-between"
            >
              <div>
                <div className="text-[14.5px] font-bold">{title}</div>
                <div className={`mt-0.5 max-w-[80ch] text-[12.5px] leading-[1.45] ${ask ? "" : "text-muted-fg"}`}>
                  {body}
                  {off ? ` ${off}` : ""}
                </div>
              </div>
              <Button
                variant={ask ? "danger" : "soft"}
                size="sm"
                className="shrink-0"
                disabled={Boolean(off)}
                onClick={() => (ask ? setAsking(action) : run())}
              >
                {cta}
              </Button>
            </Card>
          );
        })}
      </div>
      <ConfirmDialog
        open={asking !== null}
        title={asking?.ask.title}
        body={asking?.ask.body}
        confirmLabel={asking?.cta}
        onClose={() => setAsking(null)}
        onConfirm={() => {
          setAsking(null);
          void asking.run();
        }}
      />
    </Section>
  );
}
