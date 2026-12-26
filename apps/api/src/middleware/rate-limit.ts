/**
 * Rate-limit middleware factories for the auth routes.
 *
 * Goal: protect the public auth endpoints from credential-stuffing,
 * email-enumeration spam, and brute-force attacks. Complements the
 * existing per-account lockout (5 failed logins → 15 min lockout in
 * the user document) — that handles account-level abuse; this layer
 * handles per-source (IP) abuse so an attacker sweeping many accounts
 * from a single host gets throttled before lockout even triggers.
 *
 * Storage: in-process memory store (the express-rate-limit default).
 * Trade-offs:
 *   - Cheap: zero infra, restart-safe (a restart wipes counters but
 *     a horizon of minutes is fine for the threat model).
 *   - Single-instance: counters don't share across processes. The
 *     API runs as one Node process today; when we go multi-instance
 *     we swap in a Redis store (`rate-limit-redis`) — that's a
 *     one-file change because the limiters all read from a single
 *     factory below.
 *
 * Error shape: when the limit triggers, the middleware throws an
 * HttpError(429, "rate_limited", …). That goes through the existing
 * error handler so the response matches the standard envelope. The
 * client gets RateLimit-* headers (RFC 9728 draft) so it can back
 * off gracefully.
 */

import rateLimit, { ipKeyGenerator, type Options } from "express-rate-limit";
import type { Request, Response, NextFunction } from "express";
import { HttpError } from "./error-handler.js";

interface LimiterConfig {
  /** Window length in ms. */
  windowMs: number;
  /** Max requests per window per key. */
  max: number;
  /** Identifier used in the error message ("login", "totp-verify", …). */
  label: string;
  /**
   * Bucket key. Defaults to the client IP (the only identity before
   * authentication). Authenticated routes pass `userKey` so a user is
   * throttled wherever they connect from, and a shared office IP doesn't
   * pool everyone's budget.
   */
  keyGenerator?: (req: Request) => string;
}

/** The client IP, IPv6 bucketed by /56 (see buildLimiter). */
export function ipKey(req: Request): string {
  return req.ip ? ipKeyGenerator(req.ip) : "unknown";
}

/**
 * Key an AUTHENTICATED route's limiter by the session user — mount it
 * after `requireAuth()`. Falls back to the IP if no session is attached.
 */
export function userKey(req: Request): string {
  const uid = req.session?.userId;
  return uid ? `user:${uid.toHexString()}` : `ip:${ipKey(req)}`;
}

/**
 * Build a per-IP limiter that fits the rest of the API's error shape.
 * The handler synthesises an HttpError so the response envelope is
 * the standard `{ok:false, error:{code, message}}` — never the
 * default plain-text "Too many requests" from express-rate-limit.
 */
export function buildLimiter(cfg: LimiterConfig) {
  const opts: Partial<Options> = {
    windowMs: cfg.windowMs,
    max: cfg.max,
    standardHeaders: "draft-7", // RateLimit-Policy, RateLimit, RateLimit-Reset
    legacyHeaders: false, // suppress X-RateLimit-* (redundant)
    skipSuccessfulRequests: false,
    // Express handles trust-proxy globally; use whatever it resolves
    // to as the rate-limit key. For the public auth endpoints that's
    // the client's IP — the only thing we have before authentication.
    // `ipKeyGenerator` buckets IPv6 clients by their /56 subnet, so a
    // client can't rotate addresses inside its own prefix to dodge the
    // login / TOTP limits (and silences ERR_ERL_KEY_GEN_IPV6 on boot).
    keyGenerator: cfg.keyGenerator ?? ipKey,
    handler: (_req: Request, _res: Response, next: NextFunction) => {
      next(
        new HttpError(
          429,
          "rate_limited",
          `Too many ${cfg.label} attempts. Wait a moment and try again.`,
        ),
      );
    },
  };
  return rateLimit(opts);
}

// ─── per-endpoint limiters ────────────────────────────────────────────
//
// Window + max values picked to be generous enough that a real user
// fat-fingering a password 4-5 times doesn't hit the limit, but tight
// enough that automated credential-stuffing burns out fast. Per-account
// lockout (in the user document) is the second layer; this is the
// per-IP layer.

/** Lower-cased, trimmed email from a JSON body, or "" when absent. */
export function normalizedEmail(body: unknown): string {
  const raw = (body as { email?: unknown } | undefined)?.email;
  return typeof raw === "string" ? raw.trim().toLowerCase().slice(0, 320) : "";
}

/**
 * Login bucket: the client IP AND the account being tried. Keyed by IP
 * alone, one office behind a NAT shared ten attempts per five minutes —
 * a Monday-morning sign-in wave (or a deploy that ends sessions) locked
 * everyone else out. Per (IP, email) a stuffing tool still gets ten tries
 * per account before a pause, and the per-account lockout in the user
 * document stays the second layer.
 */
export function loginKey(req: Request): string {
  return `login:${ipKey(req)}|${normalizedEmail(req.body) || "-"}`;
}

/**
 * TOTP bucket: the client IP AND the (partial) session's user — the TOTP
 * step carries no email, but the password step already attached a session.
 * With no session it degrades to the IP alone.
 */
export function totpKey(req: Request): string {
  const uid = req.session?.userId;
  return `totp:${ipKey(req)}|${uid ? uid.toHexString() : "-"}`;
}

/**
 * The per-IP CEILING behind the per-account limiters: generous enough for
 * a whole office signing in at once, tight enough that one host spraying
 * many accounts still hits a wall.
 */
const AUTH_IP_CEILING = 100;

/**
 * /login — 10 attempts per 5 minutes per (IP, email), under a 100 per 5
 * minutes per-IP ceiling. A user mistyping a few times is fine; a stuffing
 * tool gets 10 tries per account before a 5-minute pause, and a sweep
 * across accounts from one host is capped by the ceiling.
 */
export const loginAccountLimiter = buildLimiter({
  windowMs: 5 * 60 * 1000,
  max: 10,
  label: "login",
  keyGenerator: loginKey,
});
export const loginIpCeilingLimiter = buildLimiter({
  windowMs: 5 * 60 * 1000,
  max: AUTH_IP_CEILING,
  label: "login",
  keyGenerator: (req) => `login-ip:${ipKey(req)}`,
});
/** Mounted as one middleware chain: the IP ceiling, then the per-account bucket. */
export const loginLimiter = [loginIpCeilingLimiter, loginAccountLimiter];

/**
 * /totp/verify (and the other code-carrying TOTP routes) — 10 attempts per
 * 5 minutes per (IP, user), under a 100 per 5 minutes per-IP ceiling. Step 2
 * of two-step login. TOTP codes are 6 digits → 10^6 space; 10/5min per
 * account bounds a brute force on a single 30s window to a tiny success
 * probability.
 */
export const totpAccountLimiter = buildLimiter({
  windowMs: 5 * 60 * 1000,
  max: 10,
  label: "TOTP-verify",
  keyGenerator: totpKey,
});
export const totpIpCeilingLimiter = buildLimiter({
  windowMs: 5 * 60 * 1000,
  max: AUTH_IP_CEILING,
  label: "TOTP-verify",
  keyGenerator: (req) => `totp-ip:${ipKey(req)}`,
});
export const totpLimiter = [totpIpCeilingLimiter, totpAccountLimiter];

/**
 * /password/reset-request — 5 per hour per IP. The endpoint always
 * returns 200 regardless of whether the email is registered (no
 * enumeration), so the limit's job is to prevent email-spam abuse:
 * an attacker can't trigger 1000 reset emails per hour against a
 * victim's address.
 */
export const passwordResetRequestLimiter = buildLimiter({
  windowMs: 60 * 60 * 1000,
  max: 5,
  label: "password-reset-request",
});

/**
 * /password/reset — 10 per hour per IP. Token redemption. Tokens are
 * single-use and time-bounded; the limit just slows brute-force of
 * the token space (tokens are random 32-byte → cryptographically
 * infeasible to guess; the limiter is belt-and-suspenders).
 */
export const passwordResetLimiter = buildLimiter({
  windowMs: 60 * 60 * 1000,
  max: 10,
  label: "password-reset",
});

/**
 * /accept-invite — 20 per hour per IP. Same shape as password-reset
 * (token redemption). Window is more generous because legitimate
 * users sometimes click the link twice.
 */
export const inviteAcceptLimiter = buildLimiter({
  windowMs: 60 * 60 * 1000,
  max: 20,
  label: "invite-accept",
});

/**
 * /signup — 10 per hour per IP. Self-service account creation. The
 * primary anti-abuse mechanism is the org signup CODE — random
 * sign-ups without a valid code 400 out. The rate-limit is the
 * secondary layer: it slows a stuffing attack trying to GUESS codes
 * from a single host, and also caps total account-creation noise.
 */
export const signupLimiter = buildLimiter({
  windowMs: 60 * 60 * 1000,
  max: 10,
  label: "signup",
});

/**
 * /resend-verification — 1 per minute AND 5 per hour per USER. Each
 * call sends an email, so the caps protect the mailbox (and our SMTP
 * reputation) from a double-clicking or looping client.
 */
export const resendVerificationLimiter = [
  buildLimiter({
    windowMs: 60 * 1000,
    max: 1,
    label: "verification-email",
    keyGenerator: (req) => `verify-1m:${userKey(req)}`,
  }),
  buildLimiter({
    windowMs: 60 * 60 * 1000,
    max: 5,
    label: "verification-email",
    keyGenerator: (req) => `verify-1h:${userKey(req)}`,
  }),
];

/** /goal-claims writes: each new one notifies the person's manager. */
export const claimLimiter = buildLimiter({
  windowMs: 10 * 60 * 1000,
  max: 30,
  label: "claim",
  keyGenerator: userKey,
});

/**
 * POST /goal-verdicts/mine/:goalId/acknowledge — 20 per 10 minutes per
 * USER. A dispute notifies the report's manager, so a double-clicking
 * report or a looping script must not flood the manager's inbox. (The
 * controller also notifies only on a NEW dispute; this caps the writes.)
 */
export const verdictAckLimiter = buildLimiter({
  windowMs: 10 * 60 * 1000,
  max: 20,
  label: "grade acknowledgement",
  keyGenerator: userKey,
});
