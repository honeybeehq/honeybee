/**
 * Claude OAuth runner — the direct PKCE authorization-code flow Claude Code
 * itself performs, run inside the daemon: the operator approves in the
 * browser and pastes back `code#state`; the daemon exchanges it, proves the
 * token against the usage endpoint, lands `.credentials.json` (0600) in the
 * account home (+ Keychain on macOS), and captures it into the vault.
 *
 * The PKCE verifier never leaves this process; `state` is an independent
 * nonce, so the mirrored authorization URL carries only the challenge.
 */
import { createHash, randomBytes } from "node:crypto";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { parseClaudeCredentials, recipeFor, type LoginFieldDescriptor, type LoginFlowRow } from "../../../core/src/index.ts";
import { isPlaceholderAccountLabel } from "../accountEmail.ts";
import { CredentialAuthorityError } from "../claudeCredentialAuthority.ts";
import { seedClaudeHomeAcceptance, seedClaudeHomeDefaults, atomicWriteFileSync } from "../homeDefaults.ts";
import { STATIC_DETAIL, err } from "./common.ts";
import type { LoginRunner, LoginRunnerHost } from "./runner.ts";
import { CLAUDE_OAUTH_AUTHORIZE_URL, CLAUDE_OAUTH_CLIENT_ID, CLAUDE_OAUTH_REDIRECT_URI, CLAUDE_OAUTH_SCOPES, type ClaudeIdentity, type ClaudeTokenGrant } from "./transports.ts";

function pkceVerifier(): string {
  return randomBytes(32).toString("base64url");
}

function pkceChallenge(verifier: string): string {
  return createHash("sha256").update(verifier).digest("base64url");
}

/** Build the Claude authorize URL for a verifier/state pair (pure; unit-tested). */
export function claudeAuthorizeUrl(codeVerifier: string, state: string): string {
  const url = new URL(CLAUDE_OAUTH_AUTHORIZE_URL);
  url.searchParams.set("code", "true");
  url.searchParams.set("client_id", CLAUDE_OAUTH_CLIENT_ID);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("redirect_uri", CLAUDE_OAUTH_REDIRECT_URI);
  url.searchParams.set("scope", CLAUDE_OAUTH_SCOPES.join(" "));
  url.searchParams.set("code_challenge", pkceChallenge(codeVerifier));
  url.searchParams.set("code_challenge_method", "S256");
  url.searchParams.set("state", state);
  return url.toString();
}

/** The pasted Claude code is `code#state`; a bare code uses the flow's own state. */
export function splitClaudeCode(pasted: string, flowState: string): { code: string; state: string } | null {
  const trimmed = pasted.trim();
  if (trimmed.length === 0 || trimmed.length > 4096 || /\s/.test(trimmed)) return null;
  const hash = trimmed.indexOf("#");
  if (hash < 0) return { code: trimmed, state: flowState };
  const code = trimmed.slice(0, hash);
  const state = trimmed.slice(hash + 1);
  if (!code || !state) return null;
  return { code, state };
}

export class ClaudeOauthRunner implements LoginRunner {
  readonly kind = "claude_oauth" as const;
  private readonly host: LoginRunnerHost;
  private readonly codeVerifier = pkceVerifier();
  // Claude Code uses a full 256-bit base64url nonce for both PKCE material
  // and OAuth state. The provider validates this shape after approval.
  private readonly state = randomBytes(32).toString("base64url");

  constructor(host: LoginRunnerHost) {
    this.host = host;
  }

  async start(): Promise<LoginFlowRow> {
    const url = this.host.sanitizeAuthorizationUrl(claudeAuthorizeUrl(this.codeVerifier, this.state), this.host.method.authorizationUrl ?? recipeFor("claude")!.loginFlow.authorizationUrl!);
    if (!url) return this.host.fail(err("provider_error", "Claude's sign-in returned an unusable sign-in page address."), true);
    return this.host.patch(
      { phase: "waiting_input", detail: STATIC_DETAIL.code, authorizationUrl: url, inputFields: this.host.method.fields.map((f) => ({ ...f })) },
      "authorization url issued",
    );
  }

  async submit(values: Record<string, string>, _fields: readonly LoginFieldDescriptor[]): Promise<LoginFlowRow> {
    const host = this.host;
    const account = host.account;
    const split = splitClaudeCode(values.code ?? "", this.state);
    if (!split) return host.reask(err("invalid_input", "That does not look like an authorization code. Paste the whole code shown on the sign-in page."));
    const grant = await host.transports.claudeTokenExchange({ code: split.code, state: split.state, codeVerifier: this.codeVerifier, redirectUri: CLAUDE_OAUTH_REDIRECT_URI, clientId: CLAUDE_OAUTH_CLIENT_ID });
    if (!grant) return host.reask(err("invalid_credential", "The sign-in page rejected that code. Open the sign-in page again and paste a fresh code."));
    const ok = await host.transports.claudeTokenCheck(grant.accessToken);
    if (!ok) return host.reask(err("invalid_credential", "The credential did not authenticate. Open the sign-in page again and paste a fresh code."));
    if (!host.stillActive()) return host.flow() as LoginFlowRow;
    const subscriptionType = await host.transports.claudeSubscriptionType(grant.accessToken);
    const profile = grant.identity && (grant.identity.email || !isPlaceholderAccountLabel(account.label)) ? null : await host.transports.claudeIdentity(grant.accessToken).catch(() => null);
    const email = grant.identity?.email ?? profile?.email ?? null;
    const loginIdentity = grant.identity ?? profile;
    if (!host.stillActive()) return host.flow() as LoginFlowRow;
    const document = {
      claudeAiOauth: {
        accessToken: grant.accessToken,
        refreshToken: grant.refreshToken,
        expiresAt: grant.expiresAt,
        ...(grant.refreshTokenExpiresAt !== undefined ? { refreshTokenExpiresAt: grant.refreshTokenExpiresAt } : {}),
        scopes: grant.scopes,
        ...(subscriptionType ? { subscriptionType } : {}),
      },
    };
    const raw = JSON.stringify(document);
    if (!parseClaudeCredentials(raw)) return host.reask(err("invalid_credential", "The provider returned an unusable credential."));
    // Decided here, after the last await before any write: while Honeybee owns the chain, no refresh token may land in the home or Keychain.
    const central = host.accounts.centralCredentials;
    if (central.enabled(account) || central.busy(account)) return this.loginInPlace(document, grant, loginIdentity, email);
    // Home is authoritative: land the credential there (0600), seed the
    // home defaults a fresh Claude home needs, then capture into the vault.
    mkdirSync(account.homePath, { recursive: true, mode: 0o700 });
    atomicWriteFileSync(join(account.homePath, ".credentials.json"), raw, 0o600);
    seedClaudeHomeDefaults(account.homePath);
    seedClaudeHomeAcceptance(account.homePath, { yolo: true });
    const keychainWritten = await host.accounts.writeClaudeKeychain(account, raw).catch(() => false);
    const captured = host.accounts.persistCredentialCapture(account, ".credentials.json", raw, { ".credentials.json": raw }, { email, loginIdentity });
    if (!captured.ok) return host.fail(err("capture_failed", "The credential could not be saved into the account's vault."), true);
    host.log(`account.login.captured flow=${host.flowId} account=${account.id} by=claude_oauth keychain=${keychainWritten} files=${captured.captured.join(",")}`);
    await host.accounts.confirmClaudeLoginPublication(account, raw);
    return host.succeed();
  }

  /** The authority takes the grant; runtime copies stay access-only and nothing is stopped. */
  private async loginInPlace(document: Record<string, unknown>, grant: ClaudeTokenGrant, profile: ClaudeIdentity | null, email: string | null): Promise<LoginFlowRow> {
    const host = this.host;
    const account = host.account;
    const identity = grant.identity ?? profile;
    const current = () => host.isCurrent(this) && host.stillActive();
    try {
      const state = await host.accounts.centralCredentials.relogin(account, document, identity, { allowDifferentAccount: host.replaceAccount(), stillWanted: current });
      host.log(`account.login.captured flow=${host.flowId} account=${account.id} by=claude_oauth central=in_place generation=${state.generation}`);
      host.accounts.relabelPlaceholder(account, () => email ?? identity?.email ?? null);
    } catch (error) {
      if (!(error instanceof CredentialAuthorityError)) throw error;
      if (!current()) return host.flow() as LoginFlowRow;
      const code = error.reason === "different_account" || error.reason === "identity_unverified" ? error.reason : "credential_unavailable";
      return host.fail(err(code, error.message), true);
    }
    // A flow cancelled or replaced after the save keeps its own outcome; the login itself stands.
    return current() ? host.succeed() : host.flow() as LoginFlowRow;
  }

  tick(_now: number): void {}

  async stop(): Promise<void> {}

  workerStatus(): null {
    return null;
  }
}
