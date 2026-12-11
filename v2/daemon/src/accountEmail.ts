import { ACCOUNT_LABEL_MAX } from "./protocol.ts";

/** Apiary's pre-sign-in label for a new account slot (its `PLACEHOLDER_LABEL`). */
const PLACEHOLDER_ACCOUNT_LABEL = /^new-[a-z0-9]{1,8}$/;

export function isPlaceholderAccountLabel(label: string): boolean {
  return PLACEHOLDER_ACCOUNT_LABEL.test(label);
}

/** A provider-named email fit to become an account label (trimmed, with an `@`, no control characters, within the label limit), or null. */
export function accountLabelEmail(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const email = value.trim();
  // eslint-disable-next-line no-control-regex
  if (email.length === 0 || email.length > ACCOUNT_LABEL_MAX || !email.includes("@") || /[\u0000-\u001f\u007f]/.test(email)) return null;
  return email;
}

function record(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

function parseRecord(raw: string | null): Record<string, unknown> | null {
  if (raw === null) return null;
  try {
    return record(JSON.parse(raw));
  } catch {
    return null;
  }
}

/** The email claim of the id_token in a Codex `auth.json` (`email`, else `https://api.openai.com/profile`.`email`); decoded for display, never verified. */
export function codexAuthEmail(raw: string | null): string | null {
  const idToken = record(parseRecord(raw)?.tokens)?.id_token;
  if (typeof idToken !== "string") return null;
  const parts = idToken.split(".");
  if (parts.length !== 3) return null;
  let claims: Record<string, unknown> | null;
  try {
    claims = record(JSON.parse(Buffer.from(parts[1]!, "base64url").toString("utf8")));
  } catch {
    return null;
  }
  if (!claims) return null;
  return accountLabelEmail(claims.email) ?? accountLabelEmail(record(claims["https://api.openai.com/profile"])?.email);
}

/** The email Claude Code recorded in a home's `.claude.json` for its last login (`oauthAccount.emailAddress`), or null. */
export function claudeHomeEmail(raw: string | null): string | null {
  return accountLabelEmail(record(parseRecord(raw)?.oauthAccount)?.emailAddress);
}
