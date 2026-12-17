import { createHash, randomBytes } from "node:crypto";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { parseClaudeCredentials, recipeFor, type LoginFieldDescriptor, type LoginFlowRow } from "../../../core/src/index.ts";
import { isPlaceholderAccountLabel } from "../accountEmail.ts";
import { CredentialAuthorityError } from "../claudeCredentialAuthority.ts";
import { seedClaudeHomeAcceptance, seedClaudeHomeDefaults, atomicWriteFileSync } from "../homeDefaults.ts";
import { ClaudeCallback } from "./claudeCallback.ts";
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
export function claudeAuthorizeUrl(codeVerifier: string, state: string, redirectUri = CLAUDE_OAUTH_REDIRECT_URI): string {
  const url = new URL(CLAUDE_OAUTH_AUTHORIZE_URL);
  url.searchParams.set("code", "true");
  url.searchParams.set("client_id", CLAUDE_OAUTH_CLIENT_ID);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("redirect_uri", redirectUri);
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
  private callback?: ClaudeCallback;
  private publication?: Promise<void>;
  private redirectUri = CLAUDE_OAUTH_REDIRECT_URI;
  private readonly codeVerifier = pkceVerifier();
  // Claude Code uses a full 256-bit base64url nonce for both PKCE material
  // and OAuth state. The provider validates this shape after approval.
  private readonly state = randomBytes(32).toString("base64url");

  constructor(host: LoginRunnerHost) {
    this.host = host;
  }

  private current(): boolean {
    return this.host.isCurrent(this) && this.host.stillActive();
  }

  async start(): Promise<LoginFlowRow> {
    if (this.host.method.kind === "browser") {
      this.callback = new ClaudeCallback();
      try {
        this.redirectUri = await this.callback.listen(this.state, (code) => this.receive(code));
      } catch {
        if (!this.current()) return this.host.flow() as LoginFlowRow;
        return this.host.fail(err("provider_error", "Could not open a local sign-in page."), true);
      }
      if (!this.current()) {
        this.callback.close();
        return this.host.flow() as LoginFlowRow;
      }
    }
    const url = this.host.sanitizeAuthorizationUrl(claudeAuthorizeUrl(this.codeVerifier, this.state, this.redirectUri), this.host.method.authorizationUrl ?? recipeFor("claude")!.loginFlow.authorizationUrl!);
    if (!url) return this.host.fail(err("provider_error", "Claude's sign-in returned an unusable sign-in page address."), true);
    if (this.callback) return this.host.patch({ phase: "waiting_browser", detail: STATIC_DETAIL.browser, authorizationUrl: url, inputFields: [] }, "authorization url issued");
    return this.host.patch(
      { phase: "waiting_input", detail: STATIC_DETAIL.code, authorizationUrl: url, inputFields: this.host.method.fields.map((f) => ({ ...f })) },
      "authorization url issued",
    );
  }

  private receive(code: string | null): void {
    const host = this.host;
    if (!this.current() || host.flow()?.phase !== "waiting_browser") return;
    if (code === null) {
      host.fail(err("provider_error", "Sign-in was declined."), true);
      return;
    }
    host.patch({ phase: "validating", detail: STATIC_DETAIL.validating, authorizationUrl: null }, "browser returned");
    void this.exchange(code, this.state).catch(() => {
      if (this.current()) host.fail(err("provider_error", "Could not finish signing in with Claude."), true);
    });
  }

  async submit(values: Record<string, string>, _fields: readonly LoginFieldDescriptor[]): Promise<LoginFlowRow> {
    const host = this.host;
    const split = splitClaudeCode(values.code ?? "", this.state);
    if (!split) return host.reask(err("invalid_input", "That does not look like an authorization code. Paste the whole code shown on the sign-in page."));
    return this.exchange(split.code, split.state);
  }

  private async exchange(code: string, state: string): Promise<LoginFlowRow> {
    const host = this.host;
    const account = host.account;
    const rejected = (message: string) => this.callback
      ? host.fail(err("invalid_credential", "Claude could not confirm this sign-in. Please try again."), true)
      : host.reask(err("invalid_credential", message));
    const grant = await host.transports.claudeTokenExchange({ code, state, codeVerifier: this.codeVerifier, redirectUri: this.redirectUri, clientId: CLAUDE_OAUTH_CLIENT_ID });
    if (!this.current()) return host.flow() as LoginFlowRow;
    if (!grant) return rejected("The sign-in page rejected that code. Open the sign-in page again and paste a fresh code.");
    const ok = await host.transports.claudeTokenCheck(grant.accessToken);
    if (!this.current()) return host.flow() as LoginFlowRow;
    if (!ok) return rejected("The credential did not authenticate. Open the sign-in page again and paste a fresh code.");
    const subscriptionType = await host.transports.claudeSubscriptionType(grant.accessToken);
    const profile = grant.identity && (grant.identity.email || !isPlaceholderAccountLabel(account.label)) ? null : await host.transports.claudeIdentity(grant.accessToken).catch(() => null);
    const email = grant.identity?.email ?? profile?.email ?? null;
    const loginIdentity = grant.identity ?? profile;
    if (!this.current()) return host.flow() as LoginFlowRow;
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
    if (!parseClaudeCredentials(raw)) return rejected("The provider returned an unusable credential.");
    // Decided here, after the last await before any write: while Honeybee owns the chain, no refresh token may land in the home or Keychain.
    const central = host.accounts.centralCredentials;
    if (central.enabled(account) || central.busy(account)) return this.loginInPlace(document, grant, loginIdentity, email);
    // Home is authoritative: land the credential there (0600), seed the
    // home defaults a fresh Claude home needs, then capture into the vault.
    mkdirSync(account.homePath, { recursive: true, mode: 0o700 });
    atomicWriteFileSync(join(account.homePath, ".credentials.json"), raw, 0o600);
    seedClaudeHomeDefaults(account.homePath);
    seedClaudeHomeAcceptance(account.homePath, { yolo: true });
    const captured = host.accounts.persistCredentialCapture(account, ".credentials.json", raw, { ".credentials.json": raw }, { email, loginIdentity });
    if (!captured.ok) return host.fail(err("capture_failed", "The credential could not be saved into the account's vault."), true);
    this.publication = host.accounts.writeClaudeKeychain(account, raw).catch(() => false).then(async (keychainWritten) => {
      host.log(`account.login.captured flow=${host.flowId} account=${account.id} by=claude_oauth keychain=${keychainWritten} files=${captured.captured.join(",")}`);
      await host.accounts.confirmClaudeLoginPublication(account, raw);
    });
    await this.publication;
    return this.current() ? host.succeed() : host.flow() as LoginFlowRow;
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

  publishing(): boolean { return this.publication !== undefined; }

  async stop(): Promise<void> {
    this.callback?.close();
    await this.publication?.catch(() => undefined);
  }

  workerStatus(): null {
    return null;
  }
}
