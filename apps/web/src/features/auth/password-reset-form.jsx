"use client";

/**
 * Password-reset *redemption* form. Mounted at /password-reset?token=…
 *
 * Reads the single-use token from the URL, captures a new password +
 * confirmation, POSTs to /api/v1/auth/password/reset. The server:
 *   1. Redeems the token (one-shot — same token can't be reused).
 *   2. argon2id-hashes the new password.
 *   3. Force-logs out every existing session for this user (so a
 *      compromised session can't ride the change).
 *   4. Deletes any other pending reset/invite tokens for this user.
 *
 * Notably: the server does NOT mint a new session on reset. The
 * legitimate user lands at /login after the success state, types
 * their new password, and gets routed into the app normally — same
 * flow they'd hit if they'd remembered the old password.
 *
 * Mirrors the AcceptInviteForm shape (password + confirm, MIN_LENGTH
 * guard, humanised errors) so users who hit either flow see a
 * consistent surface.
 *
 * Errors surfaced from the API:
 *   invalid_token   → the "This link doesn't work" screen (link-token.js)
 *   validation_*    → field-level message
 *   rate_limited    → "Too many attempts on this network…"
 *   network_error   → generic "couldn't reach the server"
 */

import { useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { apiPost } from "@/lib/api-client";
import { Button, Field, Input } from "@/components/ui";
import { AuthCard, AuthError } from "./auth-card.jsx";
import { isDeadLink, looksComplete } from "./link-token.js";

const MIN_PASSWORD_LENGTH = 12;

export function PasswordResetForm() {
  const router = useRouter();
  const params = useSearchParams();
  const token = params.get("token") || "";

  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState(null);
  const [refused, setRefused] = useState(false);

  if (refused || !looksComplete(token)) {
    return (
      <AuthCard
        title="This link doesn't work"
        lead={
          refused
            ? "Reset links work once and only for a short time, and a newer one replaces the older ones. We can send you a new link."
            : "Part of the link is missing. Mail apps sometimes cut long links. Open it again from the email, or get a new one."
        }
      >
        <Button as={Link} href="/forgot-password" size="lg" className="w-full">
          Send me a new link
        </Button>
        <div className="mt-6 text-center text-[13px] text-muted-fg">
          Remembered your password?{" "}
          <Link href="/login" className="font-bold text-fg">
            Back to sign-in
          </Link>
        </div>
      </AuthCard>
    );
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setError(null);

    if (password.length < MIN_PASSWORD_LENGTH) {
      setError(
        `Password needs at least ${MIN_PASSWORD_LENGTH} characters. Pick something long.`,
      );
      return;
    }
    if (password !== confirm) {
      setError("Passwords don't match.");
      return;
    }

    setSubmitting(true);
    const r = await apiPost("/auth/password/reset", { token, password });
    setSubmitting(false);
    if (!r.ok) {
      if (isDeadLink(r.error)) {
        setRefused(true);
        return;
      }
      setError(humanise(r.error));
      return;
    }
    setDone(true);
    // Give the user a beat to read the success copy, then redirect
    // to /login. They'll sign in with the password they just set.
    setTimeout(() => router.replace("/login"), 1800);
  }

  if (done) {
    return (
      <AuthCard
        title="Password updated"
        lead="Every device was signed out. Taking you to sign-in, where you use your new password."
      >
        <div className="text-[13px] text-muted-fg">
          Not redirected?{" "}
          <Link href="/login" className="font-bold text-fg">
            Go to sign-in
          </Link>
        </div>
      </AuthCard>
    );
  }

  return (
    <AuthCard
      title="New password"
      lead="Choose a new password. For safety this signs you out everywhere, and you sign in again with the new password."
    >
      <form className="flex flex-col gap-4" onSubmit={handleSubmit}>
        <Field label="New password">
          <Input
            type="password"
            autoComplete="new-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            disabled={submitting}
            required
            autoFocus
          />
        </Field>
        <Field
          label="Confirm password"
          hint={`${MIN_PASSWORD_LENGTH}+ characters · stored securely, never in plain text`}
        >
          <Input
            type="password"
            autoComplete="new-password"
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
            disabled={submitting}
            required
          />
        </Field>

        <AuthError>{error}</AuthError>

        <Button
          type="submit"
          size="lg"
          disabled={!password || !confirm || submitting}
          className="w-full"
        >
          {submitting ? "Updating…" : "Update password"}
        </Button>
      </form>
    </AuthCard>
  );
}

function humanise(err) {
  if (!err) return "Something went wrong. Try again.";
  if (err.code === "rate_limited")
    return "Too many attempts on this network. Wait a few minutes and try again.";
  if (err.code === "validation_error")
    return err.message || "Check the fields and try again.";
  if (err.code === "network_error")
    return "Couldn't reach the server. Check your connection and try again.";
  return err.message || "Something went wrong. Try again.";
}
