"use client";

import { useState } from "react";
import { toast } from "sonner";
import { ChevronRight } from "lucide-react";
import { Button, Field, Input } from "@/components/ui";
import {
  connectionErrorField,
  describeConnectionError,
  disconnectProvider,
  PROVIDERS,
  providerLabel,
  saveConnection,
} from "@/features/integrations";
import { proxyFetch } from "@/features/integrations/api-clients/proxy-fetch";
import { useMyEngagementConfig, useSession } from "@/features/auth";

// Engagement-scoped URL fallbacks. Used when the engagement-config
// hook hasn't resolved yet (early mount) or as a final safety net.
// The runtime values from /auth/me/engagement-config win when set.
const ENV_FALLBACK_GITLAB_URL = process.env.NEXT_PUBLIC_GITLAB_URL;
const ENV_FALLBACK_JIRA_URL = process.env.NEXT_PUBLIC_JIRA_URL;
const ENV_FALLBACK_JENKINS_URL = process.env.NEXT_PUBLIC_JENKINS_URL;

/**
 * Saves a credential and checks that it works:
 *   1. saveConnection() writes it to /api/v1/integrations (encrypted there).
 *      The check below needs it on the server, so we wait for it.
 *   2. proxyFetch() calls the provider through the API with that credential.
 *   3. saveConnection() again adds the profile (`profile(me)`: username,
 *      display name) for the connection's line.
 *
 * A failure removes the credential on both sides and leaves `error`:
 * `{ field, message }`, shown beside that field until the next try.
 *
 * `onBusy(true)` runs first: saving marks the provider connected at once, and
 * the parent must keep this form on screen until the check is over.
 */
function useConnect(provider, { onBusy, onConnected }) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const label = providerLabel(provider);

  async function connect({ credential, path, profile }) {
    setError(null);
    setLoading(true);
    onBusy?.(true);
    try {
      const saved = await saveConnection(provider, credential);
      if (!saved.ok) throw saved.error;
      const extra = profile(await proxyFetch(provider, path));
      await saveConnection(provider, { ...credential, ...extra });
      toast.success(`Connected to ${label} as ${extra.displayName || extra.username}`);
      onConnected?.();
      return true;
    } catch (err) {
      disconnectProvider(provider);
      setError({
        field: connectionErrorField(err),
        message: describeConnectionError(err, { provider, label, url: credential.endpointUrl }),
      });
      return false;
    } finally {
      setLoading(false);
      onBusy?.(false);
    }
  }

  /** Error text for the first of `fields` it belongs to, plus the input's props. */
  const at = (...fields) => {
    const message = error && fields.includes(error.field) ? error.message : null;
    const id = `${provider}-${fields[0]}-error`;
    return {
      input: message ? { "aria-invalid": true, "aria-describedby": id } : {},
      note: message ? (
        <p id={id} role="alert" className="m-0 max-w-xl text-[12.5px] leading-[1.5] text-peach-text">
          {message}
        </p>
      ) : null,
    };
  };

  return { connect, loading, setError, at };
}

const NO_ADDRESS = (label) => ({
  field: "secret",
  message: `The ${label} address for your organisation isn't set up yet. Ask your admin to set it up.`,
});

export function GitLabTokenForm({ onConnected, onBusy }) {
  const [token, setToken] = useState("");
  const { connect, loading, setError, at } = useConnect("gitlab", { onBusy, onConnected });
  const { config: engagementCfg } = useMyEngagementConfig();
  // Resolved per-user — eSpace devs see eSpace's GitLab base URL,
  // Crealogix devs see Crealogix's. Env fallback covers early mount
  // before the hook resolves.
  const gitlabUrl = engagementCfg?.gitlabBaseUrl || ENV_FALLBACK_GITLAB_URL;
  const scopeList = PROVIDERS.gitlab.scopeList;
  const tokenPageUrl = PROVIDERS.gitlab.tokenPageUrl(gitlabUrl);

  async function handleSubmit(e) {
    e.preventDefault();
    // Trim before everything — copy-paste from password managers and
    // GitLab's UI commonly drags a trailing space/newline that breaks
    // the upstream Authorization header. We don't want to lose that
    // to undici's "fetch failed" black hole.
    const cleanToken = token.trim();
    if (!cleanToken) return setError({ field: "secret", message: "Paste your access token first." });
    if (!gitlabUrl) return setError(NO_ADDRESS("GitLab"));
    const ok = await connect({
      credential: { accessToken: cleanToken, endpointUrl: gitlabUrl },
      path: "user",
      profile: (me) => ({ username: me.username, displayName: me.name, avatarUrl: me.avatar_url }),
    });
    if (ok) setToken("");
  }

  const tokenError = at("secret", "url");

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-3">
      <Field
        label="Personal access token"
        hint={
          <>
            {tokenPageUrl ? (
              <>
                <a
                  className="underline hover:text-fg"
                  href={tokenPageUrl}
                  target="_blank"
                  rel="noreferrer"
                >
                  Create one on your GitLab
                </a>{" "}
                (the link pre-fills the name and scopes)
              </>
            ) : (
              <>
                Create at{" "}
                <code className="font-mono text-[11px]">User settings</code>{" "}
                <ChevronRight size={11} className="inline-block align-[-1px] text-dim-fg" />{" "}
                <code className="font-mono text-[11px]">Access tokens</code>
              </>
            )}
            . Scopes:{" "}
            {scopeList.map((s, i) => (
              <span key={s}>
                <code className="font-mono text-[11px]">{s}</code>
                {i < scopeList.length - 1 ? ", " : ""}
              </span>
            ))}
            .
          </>
        }
      >
        <Input
          type="password"
          autoComplete="new-password"
          value={token}
          onChange={(e) => setToken(e.target.value)}
          placeholder="glpat-..."
          {...tokenError.input}
        />
      </Field>
      {tokenError.note}
      <div>
        <Button type="submit" disabled={loading}>
          {loading ? "Checking…" : "Save and check"}
        </Button>
      </div>
    </form>
  );
}

/**
 * Jira connect form. Branches labels + helper text on the user's
 * engagement so the same form serves both flavours:
 *
 *   - Crealogix (Jira Cloud):   "Atlassian email" + "API token"
 *     Auth is Basic email:apiToken; proxy hits /rest/api/3/…
 *
 *   - eSpace (Jira Server 8.16): "Username" + "Password"
 *     Auth is Basic username:password; proxy hits /rest/api/2/…
 *     v3 doesn't exist on Server 8.x, so the user-facing label and
 *     the upstream URL flip together. Storage stays in the SAME
 *     `email` + `apiToken` fields on the integration row — that's
 *     intentional; we just relabel the meaning.
 */
export function JiraTokenForm({ onConnected, onBusy }) {
  const [identity, setIdentity] = useState("");
  const [secret, setSecret] = useState("");
  const { connect, loading, setError, at } = useConnect("jira", { onBusy, onConnected });
  const { config: engagementCfg } = useMyEngagementConfig();
  const { user } = useSession();
  const isEspace = (user?.engagement ?? "espace") === "espace";
  const jiraUrl = engagementCfg?.jiraBaseUrl || ENV_FALLBACK_JIRA_URL;

  // Labels + copy flip together — keep the two consts side-by-side so
  // future engagements don't drift one without the other.
  const idLabel = isEspace ? "Username" : "Atlassian email";
  const secretLabel = isEspace ? "Password" : "API token";
  const idPlaceholder = isEspace ? "your.username" : "you@espace.com.eg";
  const secretPlaceholder = isEspace ? "•••••••••" : "ATATT3xFfGF0T...";
  const idType = isEspace ? "text" : "email";

  async function handleSubmit(e) {
    e.preventDefault();
    // Trim both — copy-paste of either field commonly drags whitespace
    // that breaks the upstream Basic-auth header encoding.
    const cleanIdentity = identity.trim();
    const cleanSecret = secret.trim();
    if (!cleanIdentity) return setError({ field: "identity", message: `Enter your ${isEspace ? "username" : "email"}.` });
    if (!cleanSecret) return setError({ field: "secret", message: `Enter your ${isEspace ? "password" : "API token"}.` });
    if (!jiraUrl) return setError(NO_ADDRESS("Jira"));
    const ok = await connect({
      // The SAME columns either way: the server-side proxy reads the
      // engagement at request time and decides v2 vs v3.
      credential: { email: cleanIdentity, apiToken: cleanSecret, endpointUrl: jiraUrl },
      path: "myself",
      // Jira Server's /myself returns `name` (the login id) and may not
      // expose `emailAddress`; Cloud reliably has `emailAddress`.
      profile: (me) => ({ username: me.name || me.emailAddress || cleanIdentity, displayName: me.displayName }),
    });
    if (ok) setSecret("");
  }

  const identityError = at("identity");
  const secretError = at("secret", "url");

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-3">
      <Field label={idLabel}>
        <Input
          type={idType}
          value={identity}
          onChange={(e) => setIdentity(e.target.value)}
          autoComplete="off"
          placeholder={idPlaceholder}
          {...identityError.input}
        />
      </Field>
      {identityError.note}
      <Field
        label={secretLabel}
        hint={
          isEspace ? (
            <>
              The password you use for Jira itself. It&apos;s stored
              encrypted on our server and only ever sent to your
              company&apos;s Jira to read your tickets.
            </>
          ) : (
            <>
              Generate at{" "}
              <a
                className="underline hover:text-fg"
                href="https://id.atlassian.com/manage-profile/security/api-tokens"
                target="_blank"
                rel="noreferrer"
              >
                id.atlassian.com → API tokens
              </a>
              .
            </>
          )
        }
      >
        <Input
          type="password"
          autoComplete="new-password"
          value={secret}
          onChange={(e) => setSecret(e.target.value)}
          placeholder={secretPlaceholder}
          {...secretError.input}
        />
      </Field>
      {secretError.note}
      <div>
        <Button type="submit" disabled={loading}>
          {loading ? "Checking…" : "Save and check"}
        </Button>
      </div>
    </form>
  );
}

/**
 * Jenkins connect form. Same steps as the GitLab / Jira forms (useConnect).
 *
 * Field shape:
 *   - URL: the Jenkins base, e.g. https://jenkins.eng.example.com.
 *     Trailing slashes are tolerated; the proxy strips one before
 *     joining the rest-of-path.
 *   - Username: Jenkins username, NOT email. Forms the Basic-auth
 *     identity (the API token alone isn't sufficient).
 *   - API token: generated at <jenkins>/me/configure → API Token →
 *     Add new Token. Different from a password — Jenkins lets you
 *     revoke individual tokens without changing the account password.
 *
 * Why no `endpointUrl: NEXT_PUBLIC_JENKINS_URL` shortcut like GitLab:
 *   Jenkins instances are typically per-team, not org-wide. We
 *   default the field to the engagement's Jenkins URL when set but
 *   always let the user override it. No localhost placeholder — a
 *   real user has no Jenkins on their laptop and the old default only
 *   ever produced "connection refused".
 */
export function JenkinsTokenForm({ onConnected, onBusy }) {
  const { config: engagementCfg } = useMyEngagementConfig();
  const jenkinsDefault =
    engagementCfg?.jenkinsBaseUrl || ENV_FALLBACK_JENKINS_URL || "";
  const [url, setUrl] = useState(jenkinsDefault);
  const [username, setUsername] = useState("");
  const [apiToken, setApiToken] = useState("");
  const { connect, loading, setError, at } = useConnect("jenkins", { onBusy, onConnected });

  async function handleSubmit(e) {
    e.preventDefault();
    // Trim all three — copy-paste artifacts of any field break the
    // upstream Basic-auth header. We don't want a stray newline to
    // surface as "fetch failed" with no diagnostic.
    const cleanUrl = url.trim().replace(/\/$/, "");
    const cleanUsername = username.trim();
    const cleanApiToken = apiToken.trim();
    if (!cleanUrl) return setError({ field: "url", message: "Enter the address of your Jenkins." });
    if (!cleanUsername) return setError({ field: "identity", message: "Enter your Jenkins username." });
    if (!cleanApiToken) return setError({ field: "secret", message: "Paste your API token first." });
    const ok = await connect({
      // The username goes in `email`, the column for any second sign-in
      // detail (see Jira). The proxy reads it as the Basic-auth username.
      credential: { email: cleanUsername, apiToken: cleanApiToken, endpointUrl: cleanUrl },
      // The Jenkins root answers when auth is valid; no job needed.
      path: "api/json",
      profile: (root) => ({ username: cleanUsername, displayName: root?.nodeDescription || cleanUsername }),
    });
    if (ok) setApiToken("");
  }

  const urlError = at("url");
  const usernameError = at("identity");
  const tokenError = at("secret");

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-3">
      <Field
        label="Jenkins address"
        hint="For example https://jenkins.example.com."
      >
        <Input
          type="url"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          autoComplete="off"
          placeholder="https://jenkins.example.com"
          {...urlError.input}
        />
      </Field>
      {urlError.note}
      <Field
        label="Username"
        hint="Your Jenkins login, not your email."
      >
        <Input
          type="text"
          value={username}
          onChange={(e) => setUsername(e.target.value)}
          autoComplete="off"
          placeholder="your-jenkins-username"
          {...usernameError.input}
        />
      </Field>
      {usernameError.note}
      <Field
        label="API token"
        hint={
          <>
            Generate at{" "}
            <code className="font-mono text-[11px]">
              &lt;your-jenkins&gt;/me/configure
            </code>{" "}
            <ChevronRight size={11} className="inline-block align-[-1px] text-dim-fg" />{" "}
            API Token{" "}
            <ChevronRight size={11} className="inline-block align-[-1px] text-dim-fg" />{" "}
            Add new Token. Revocable independently of your password.
          </>
        }
      >
        <Input
          type="password"
          autoComplete="new-password"
          value={apiToken}
          onChange={(e) => setApiToken(e.target.value)}
          placeholder="11ab2c3d4e5f6789..."
          {...tokenError.input}
        />
      </Field>
      {tokenError.note}
      <div>
        <Button type="submit" disabled={loading}>
          {loading ? "Checking…" : "Save and check"}
        </Button>
      </div>
    </form>
  );
}
