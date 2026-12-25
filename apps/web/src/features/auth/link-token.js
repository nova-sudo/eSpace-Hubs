/**
 * The one-time token in an emailed link (password reset, invite).
 * `looksComplete` catches a link a mail app cut or changed before the user
 * fills in a form for it. The shape is the server's own rule
 * (apps/api/src/modules/auth/schemas.ts); only the server can say whether a
 * complete token still works.
 */
export function looksComplete(token) {
  return /^[A-Za-z0-9_-]{32,128}$/.test(token || "");
}

/** True when the server refused the token itself, not the new password. */
export function isDeadLink(err) {
  if (err?.code === "invalid_token") return true;
  if (err?.code !== "validation_error" || !Array.isArray(err.details)) return false;
  return err.details.some((d) => [].concat(d?.path ?? []).join(".").split(".").includes("token"));
}
