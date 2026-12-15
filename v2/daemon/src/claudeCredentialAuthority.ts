import type { CredentialHandoffActiveLane } from "../../core/src/index.ts";
/** Opt-in per account. The private document is the only refresh-chain owner for each enrolled account. */
import { createHash, randomUUID } from "node:crypto";
import { closeSync, fsyncSync, mkdirSync, openSync, readFileSync, renameSync, writeFileSync, unlinkSync, readdirSync } from "node:fs";
import { dirname, join, basename } from "node:path";
import { parseClaudeCredentials, type AccountCredentialAuthority, type AccountRow, type CoreStore, type CredentialRefreshFailure } from "../../core/src/index.ts";
import { describeRefreshFailure, sanitizeProviderText, type CredentialRefreshTransportFailure, type CredentialRefreshResult, type CredentialRefreshTransport } from "./claudeRefreshTransport.ts";
import type { ClaudeIdentity } from "./login/transports.ts";
import { claudeIdentityFingerprint } from "./claudeConnectors.ts";

export interface AuthorityDocument {
  generation: number;
  operationKey: string | null;
  accessUsable?: boolean;
  handoffAttemptStarted?: boolean;
  releasePeerAttempt?: { handoffId: string; generation: number; retryable?: boolean };
  terminalAccessFailure?: "invalid_expiry";
  document: Record<string, unknown>;
  /** The native chain enrollment adopted, secret-free, so its untouched copies are not mistaken for a foreign login. */
  adopted?: AdoptedChain;
  /** Enrollment provenance retained while disabling, including after a restart. */
  rollbackAdopted?: AdoptedChain;
  /** The Anthropic account and organization this chain belongs to; secret-free. */
  identity?: ClaudeIdentity;
  /** When the provider last issued this chain's access token, by refresh or login. */
  issuedAt?: number;
  renewalAttemptAt?: number;
  nativeSnapshot?: Record<string, string | null>;
  /** Set by an in-place login; the previous generation's file is kept until this chain's first successful refresh. */
  login?: { at: number; previousGeneration: number | null };
}
export interface AdoptedChain {
  refreshTokenDigest: string;
  expiresAt: number;
}
export function refreshTokenDigest(refreshToken: string): string {
  return createHash("sha256").update(refreshToken).digest("hex");
}
export interface CentralCredentialOptions {
  store: CoreStore;
  root: string;
  beforeEnroll: (account: AccountRow) => void;
  beforeRelogin?: (account: AccountRow) => void;
  nativeSnapshot?: (account: AccountRow, raw?: string) => Record<string, string | null>;
  nativeCredential: (account: AccountRow) => Promise<Record<string, unknown> | null>;
  publish: (account: AccountRow, document: Record<string, unknown>, accessOnly: boolean, snapshot?: Record<string, string | null>) => Promise<void>;
  beforeUse: (account: AccountRow, document: Record<string, unknown>) => void;
  beforeRefresh: (account: AccountRow, document: Record<string, unknown>) => Promise<unknown>;
  refresh: CredentialRefreshTransport;
  codec?: CredentialCodec;
  /** A rotation or an in-place login was saved and published: runtimes can read the new credential. */
  onRefreshed?: (account: AccountRow) => void;
  /** The account an access token belongs to, asked of the provider; null when it does not say. */
  identify: (accessToken: string) => Promise<ClaudeIdentity | null>;
  /** The account Claude Code recorded for the home's last login; null when it recorded none. */
  homeIdentity: (account: AccountRow) => ClaudeIdentity | null;
  now: () => number;
  log: (op: string) => void;
  /** First retry delay after a refresh that did not succeed; doubles per consecutive attempt up to REFRESH_RETRY_MAX_MS. */
  retryBaseMs: number;
  /** An early refresh never runs within this long of the token's issue, however much margin a caller prefers. */
  earlyRefreshMinIntervalMs: number;
}
export interface CredentialCodec {
  harness: string;
  authDeathRecovery?: boolean;
  label: string;
  retainRotatedOnUnusableAccess?: boolean;
  nativeLoginRecovery?: boolean;
  rotatesRefresh?: boolean;
  minimumRenewalIntervalMs?: number;
  parse: (raw: string) => { accessToken: string; refreshToken?: string; bootstrapToken?: string; expiresAt: number; refreshTokenExpiresAt?: number } | null;
  merge: (document: Record<string, unknown>, token: Extract<CredentialRefreshResult, { kind: "success" }>["token"], at: number) => Record<string, unknown>;
}
const CLAUDE_CODEC: CredentialCodec = {
  harness: "claude", authDeathRecovery: true, label: "Claude", parse: parseClaudeCredentials, retainRotatedOnUnusableAccess: true,
  merge: (document, token) => {
    const previous = document.claudeAiOauth as Record<string, unknown>;
    const { accessUsable, ...nativeToken } = token;
    return { ...document, claudeAiOauth: { ...previous, ...nativeToken,
      ...(accessUsable === false ? { accessToken: previous.accessToken, expiresAt: previous.expiresAt, scopes: previous.scopes } : {}) } };
  },
};
export const REFRESH_RETRY_MAX_MS = 15 * 60_000;
const RELOGIN_PHASES: ReadonlySet<AccountCredentialAuthority["phase"]> = new Set(["ready", "refreshing", "uncertain", "login_required"]);
/**
 * `login_required`: only a new login recovers the account. `operation_in_progress`:
 * another credential operation holds the account's lane; retry shortly.
 */
export type CredentialUnavailableReason = "login_required" | "operation_in_progress" | "unavailable" | "different_account" | "identity_unverified" | "credential_stale";
export type CredentialFailureReceipt = Pick<CredentialRefreshFailure, "outcome" | "httpStatus" | "error">;
export class CredentialAuthorityError extends Error {
  readonly code = "account_unavailable";
  readonly reason: CredentialUnavailableReason;
  readonly retryAt?: number;
  readonly failure?: CredentialFailureReceipt;
  constructor(message: string, reason: CredentialUnavailableReason = "unavailable", retryAt?: number, failure?: CredentialRefreshFailure) {
    super(message);
    this.reason = reason;
    this.retryAt = retryAt;
    if (failure) this.failure = { outcome: failure.outcome, httpStatus: failure.httpStatus, error: failure.error };
  }
}
export function credentialErrorDetails(error: CredentialAuthorityError): Record<string, unknown> {
  return { reason: error.reason, ...(error.retryAt !== undefined ? { retryAt: error.retryAt } : {}), ...(error.failure ? { failure: error.failure } : {}) };
}
function backoffError(account: AccountRow, failure: CredentialRefreshFailure, retryAt: number, tokenStateUnknown: boolean): CredentialAuthorityError {
  const status = failure.httpStatus !== null ? ` HTTP ${failure.httpStatus}` : "";
  const token = tokenStateUnknown ? "the refresh outcome is unknown" : "the refresh token is unused";
  return new CredentialAuthorityError(`Central refresh for ${account.id} is backing off after ${failure.outcome}${status}; ${token}; next attempt at ${new Date(retryAt).toISOString()}.`,
    tokenStateUnknown ? "unavailable" : "operation_in_progress", retryAt, failure);
}
export class CredentialOwnershipConflict extends CredentialAuthorityError {}
type RefreshAttempt = { kind: "success"; token: Extract<CredentialRefreshResult, { kind: "success" }>["token"] } | { kind: "failed"; result: CredentialRefreshTransportFailure; failure: CredentialRefreshFailure };

/** Persist the rotated chain before acknowledging it or publishing any access-only copy. */
function save(path: string, value: unknown): void {
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  const temporary = `${path}.${randomUUID()}.tmp`;
  const fd = openSync(temporary, "wx", 0o600);
  try { writeFileSync(fd, JSON.stringify(value)); fsyncSync(fd); } finally { closeSync(fd); }
  renameSync(temporary, path);
  const prefix = `${basename(path)}.`;
  for (const file of readdirSync(dirname(path))) if (file.startsWith(prefix) && /^[0-9a-f-]{36}\.tmp$/.test(file.slice(prefix.length))) unlinkSync(join(dirname(path), file));
  const directory = openSync(dirname(path), "r");
  try { fsyncSync(directory); } finally { closeSync(directory); }
}

export class CredentialAuthority {
  private readonly pending = new Map<string, { kind: string; promise: Promise<unknown>; handoff?: CredentialHandoffActiveLane }>();
  private readonly options: CentralCredentialOptions;
  constructor(options: CentralCredentialOptions) { this.options = options; }
  private get codec(): CredentialCodec { return this.options.codec ?? CLAUDE_CODEC; }

  supportsCredentialHandoff(): boolean { return this.codec.rotatesRefresh !== false; }

  private renewalCredential(credential: NonNullable<ReturnType<CredentialCodec["parse"]>>): string | undefined {
    return this.codec.rotatesRefresh === false ? credential.bootstrapToken : credential.refreshToken;
  }

  supportsAuthDeathRecovery(): boolean { return this.codec.authDeathRecovery === true; }

  publishedMaterialMatches(account: AccountRow, document: Record<string, unknown>): boolean {
    const state = this.status(account);
    const value = this.read(account);
    const privateCredential = this.codec.parse(JSON.stringify(value.document));
    const published = this.codec.parse(JSON.stringify(document));
    return state?.phase === "ready" && value.generation === state.generation && privateCredential !== null && privateCredential.expiresAt > this.options.now() && published?.accessToken === privateCredential.accessToken;
  }

  parseDocument(document: Record<string, unknown>): ReturnType<CredentialCodec["parse"]> { return this.codec.parse(JSON.stringify(document)); }

  status(account: AccountRow): AccountCredentialAuthority | null {
    return this.options.store.getAccountCredentialAuthority(account.id);
  }
  enabled(account: AccountRow): boolean {
    const state = this.status(account);
    return state !== null && state.phase !== "disabled";
  }
  busy(account: AccountRow): boolean { return this.pending.has(account.id); }
  activeHandoffLane(account: Pick<AccountRow, "id">): CredentialHandoffActiveLane | null {
    const handoff = this.pending.get(account.id)?.handoff;
    return handoff ? { ...handoff } : null;
  }
  private path(account: AccountRow): string { return join(this.options.root, `${encodeURIComponent(account.id)}.json`); }
  private previousPath(account: AccountRow): string { return join(this.options.root, `${encodeURIComponent(account.id)}.previous.json`); }
  private forgetPrevious(account: AccountRow): void {
    try { unlinkSync(this.previousPath(account)); } catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error; }
  }
  private read(account: AccountRow): AuthorityDocument;
  private read(account: AccountRow, allowMissing: true): AuthorityDocument | null;
  private read(account: AccountRow, allowMissing = false): AuthorityDocument | null {
    let value: AuthorityDocument;
    try { value = JSON.parse(readFileSync(this.path(account), "utf8")) as AuthorityDocument; }
    catch (error) {
      if (allowMissing && (error as NodeJS.ErrnoException).code === "ENOENT") return null;
      throw new CredentialAuthorityError("Central credential is unavailable; do not import a runtime copy over it.");
    }
    if (!Number.isSafeInteger(value.generation) || !this.codec.parse(JSON.stringify(value.document))) {
      throw new CredentialAuthorityError("Central credential is invalid; account recovery is required.");
    }
    return value;
  }
  document(account: AccountRow): Record<string, unknown> {
    return this.read(account).document;
  }
  rollbackSnapshot(account: AccountRow): Record<string, string | null> | null {
    try { return this.read(account).nativeSnapshot ?? null; } catch { return null; }
  }
  previousDocument(account: AccountRow): Record<string, unknown> | null {
    try { return (JSON.parse(readFileSync(this.previousPath(account), "utf8")) as AuthorityDocument).document; }
    catch { return null; }
  }
  private put(account: AccountRow, phase: AccountCredentialAuthority["phase"], value: AuthorityDocument, failure: CredentialRefreshFailure | null = null): AccountCredentialAuthority {
    const before = this.status(account);
    const credential = this.codec.parse(JSON.stringify(value.document));
    const next = this.options.store.putAccountCredentialAuthority({ account: account.id, phase,
      generation: value.generation, operationKey: value.operationKey,
      expiresAt: credential?.expiresAt ?? null, refreshTokenExpiresAt: credential?.refreshTokenExpiresAt ?? null, failure });
    if (before?.phase !== phase) {
      this.options.log(`account.credentials.phase account=${account.id} from=${before?.phase ?? "-"} to=${phase} generation=${value.generation}`
        + ` reason=${JSON.stringify(failure ? `${failure.outcome}: ${describeRefreshFailure(failure)}` : null)}`);
    }
    return next;
  }
  /**
   * The one way into `ready` after a rotation the provider answered with a
   * token. That token is the evidence the credential works, whatever the
   * earlier attempts ended in, so the account's status is restored before
   * anyone is told the credential works again.
   */
  private ready(account: AccountRow, value: AuthorityDocument): AccountCredentialAuthority {
    const refreshTokenExpiresAt = this.codec.parse(JSON.stringify(value.document))?.refreshTokenExpiresAt;
    // A new login's expiry is its own: when the provider did not say, the previous login's is no longer true.
    if (refreshTokenExpiresAt !== undefined || value.login) {
      this.options.store.setAccountRefreshTokenExpiry(account.id, refreshTokenExpiresAt ?? null, value.login ? "central credential logged in" : "central credential refreshed");
    }
    if (value.login) this.options.store.recordAccountLogin(account.id, value.login.at, value.identity ? claudeIdentityFingerprint(value.identity) : null);
    const ready = this.put(account, "ready", value);
    this.credentialWorks(account);
    this.options.onRefreshed?.(account);
    return ready;
  }
  /** A rotated chain is already durable; learning whose it is only adds a label, so a provider that does not answer changes nothing. */
  private async withIdentity(account: AccountRow, value: AuthorityDocument): Promise<AuthorityDocument> {
    if (value.identity) return value;
    const accessToken = this.codec.parse(JSON.stringify(value.document))?.accessToken;
    const identity = accessToken ? await this.options.identify(accessToken).catch(() => null) : null;
    if (!identity) return value;
    const labelled = { ...value, identity };
    save(this.path(account), labelled);
    this.options.log(`account.credentials.identity account=${account.id} generation=${value.generation} recorded=true`);
    return labelled;
  }
  private retryDelayMs(attempts: number): number {
    return Math.min(this.options.retryBaseMs * 2 ** Math.min(attempts - 1, 20), REFRESH_RETRY_MAX_MS);
  }
  private failureOf(result: CredentialRefreshTransportFailure, previous: CredentialRefreshFailure | null): CredentialRefreshFailure {
    const at = this.options.now();
    const attempts = (previous?.attempts ?? 0) + 1;
    const retryAt = result.kind === "rejected" ? null
      : at + (result.kind === "retryable" && result.retryAfterMs !== undefined ? result.retryAfterMs : this.retryDelayMs(attempts));
    return { outcome: result.kind, httpStatus: result.kind === "unknown_outcome" ? null : result.httpStatus,
      error: result.kind === "unknown_outcome" ? null : result.error, description: result.description, at, attempts, retryAt };
  }
  /** A process death proves nothing about the token and leaves nothing to wait for: the retry is due at once. */
  private interrupted(description: string, previous: CredentialRefreshFailure | null): CredentialRefreshFailure {
    return { ...this.failureOf({ kind: "unknown_outcome", description }, previous), retryAt: this.options.now() };
  }
  /** One provider round trip. Every attempt is logged with its outcome; a throw from the transport proves nothing about the token. */
  private async attempt(account: AccountRow, refreshToken: string, generation: number, previous: CredentialRefreshFailure | null, during: "enroll" | "refresh", persist?: (token: Extract<CredentialRefreshResult, { kind: "success" }>["token"]) => void): Promise<RefreshAttempt> {
    let result: CredentialRefreshResult;
    try { result = await this.options.refresh(refreshToken, this.document(account)); }
    catch (error) {
      result = { kind: "unknown_outcome", description: sanitizeProviderText(error instanceof Error ? error.message : String(error), [refreshToken]) ?? "transport failed" };
    }
    if (result.kind === "success") {
      const token = result.token;
      const retained = this.codec.retainRotatedOnUnusableAccess && token.accessUsable === false;
      if ((token.accessToken || retained) && (this.codec.rotatesRefresh === false || token.refreshToken) && Number.isFinite(token.expiresAt) && (token.expiresAt > this.options.now() || retained)) {
        persist?.(token);
        this.options.log(`account.credentials.refresh account=${account.id} during=${during} generation=${generation} outcome=success`
          + ` expires=${new Date(token.expiresAt).toISOString()} login_expires=${token.refreshTokenExpiresAt !== undefined ? new Date(token.refreshTokenExpiresAt).toISOString() : "-"}`);
        return { kind: "success", token };
      }
      result = { kind: "unknown_outcome", description: "the provider answered with an unusable token" };
    }
    const failure = this.failureOf(result, previous);
    this.recordRenewalFailure(account, failure);
    this.options.log(`account.credentials.refresh account=${account.id} during=${during} generation=${generation} outcome=${failure.outcome}`
      + ` reason=${JSON.stringify(describeRefreshFailure(failure))} attempts=${failure.attempts} retry_at=${failure.retryAt !== null ? new Date(failure.retryAt).toISOString() : "-"}`);
    return { kind: "failed", result, failure };
  }
  /** What the operator must do; also the account's status reason and the lease refusal text. */
  requiresNativeLogin(): boolean { return this.codec.nativeLoginRecovery === true; }
  loginRequiredMessage(account: AccountRow, failure: CredentialRefreshFailure | null): string {
    const why = this.codec.rotatesRefresh === false ? `Meta refused the held login (${failure ? describeRefreshFailure(failure) : "sign in again"})`
      : failure?.error === "invalid_token_response" ? "the token endpoint returned a malformed expiry; automatic rotation stopped"
      : failure ? `the provider refused the refresh token (${describeRefreshFailure(failure)})` : "the refresh token is no longer usable";
    const recovery = this.codec.nativeLoginRecovery
      ? `stop this account's local bees, then hive account credentials disable ${account.id}; hive account login ${account.id}; hive account credentials enable ${account.id}`
      : `hive account login ${account.id}${this.codec.rotatesRefresh === false ? " --replace-account" : ""}`;
    return `${this.codec.label} login required for ${account.id}: ${why}. Recover with: ${recovery}`;
  }
  /** A paused account stays paused: the operator parked it, and unpausing re-derives the honest status. */
  private markAuthNeeded(account: AccountRow, reason: string): void {
    const current = this.options.store.getAccount(account.id);
    if (current && current.status !== "paused" && this.options.store.setAccountStatus(account.id, "auth_needed", reason).applied) {
      this.options.log(`account.auth_needed account=${account.id} by=central_refresh`);
    }
  }
  private requireLogin(account: AccountRow, value: AuthorityDocument, failure: CredentialRefreshFailure): CredentialAuthorityError {
    this.put(account, "login_required", value, failure);
    const message = this.loginRequiredMessage(account, failure);
    this.markAuthNeeded(account, message);
    return new CredentialAuthorityError(message, "login_required");
  }
  /** A paused account stays paused; `auth_needed` ends, whoever raised it. */
  private credentialWorks(account: AccountRow): void {
    if (this.options.store.getAccount(account.id)?.status === "auth_needed"
      && this.options.store.setAccountStatus(account.id, "ok", "central refresh succeeded").applied) {
      this.options.log(`account.auth_ok account=${account.id} by=central_refresh`);
    }
  }
  private outcomeUnknownMessage(account: AccountRow, failure: CredentialRefreshFailure | null): string {
    if (this.codec.rotatesRefresh === false) return `Central key mint outcome unknown for ${account.id} (${failure ? describeRefreshFailure(failure) : "no detail"}); retry on the next lease or runtime admission after the renewal window.`;
    return `Central refresh outcome unknown for ${account.id} (${failure ? describeRefreshFailure(failure) : "no detail"}); retrying automatically, ends in ready or login_required`;
  }
  /** The token may be consumed, so the credential is not known to work until the scheduled retry answers. */
  private outcomeUnknown(account: AccountRow, value: AuthorityDocument, failure: CredentialRefreshFailure): void {
    this.put(account, "uncertain", value, failure);
    this.markAuthNeeded(account, this.outcomeUnknownMessage(account, failure));
  }
  /** Why this authority does not vouch for the account's credential; null while it does. */
  inDoubtReason(account: AccountRow): string | null {
    const state = this.status(account);
    if (state?.phase === "login_required") return this.loginRequiredMessage(account, state.failure);
    if (state?.phase === "uncertain") return this.outcomeUnknownMessage(account, state.failure);
    return null;
  }
  /** Whether a scheduled retry or a refresh interrupted by a process death is waiting for the next ensure(). */
  retryDue(account: AccountRow): boolean {
    if (this.busy(account)) return false;
    const state = this.status(account);
    if (!state) return false;
    // Other phases reach a saved login through their own retries or the next caller.
    if (state.phase === "login_required") return this.savedResultPending(account, state);
    if (state.phase === "refreshing") return true;
    const retryAt = state.failure?.retryAt ?? null;
    // An `uncertain` row written before schema v35 has no retry metadata: it is due.
    if (state.phase === "uncertain") return retryAt === null || retryAt <= this.options.now();
    return state.phase === "ready" && retryAt !== null && retryAt <= this.options.now();
  }
  /** A provider or login result was saved under the row's operation key, but the row was never moved to it. */
  private savedResult(state: AccountCredentialAuthority, value: AuthorityDocument): boolean {
    return state.operationKey !== null && value.operationKey === state.operationKey && value.generation > state.generation;
  }
  private savedResultPending(account: AccountRow, state: AccountCredentialAuthority): boolean {
    if (!RELOGIN_PHASES.has(state.phase) || state.operationKey === null) return false;
    try { return this.savedResult(state, this.read(account)); } catch { return false; }
  }
  /** Whether the access token has no more than `aheadMs` left and may be refreshed early now. */
  earlyRefreshDue(account: AccountRow, aheadMs: number): boolean {
    if (aheadMs <= 0 || this.busy(account) || this.options.store.activeCredentialHandoff(account.id)) return false;
    const state = this.status(account);
    if (state?.phase !== "ready" || state.expiresAt === null) return false;
    if (state.failure?.retryAt != null && state.failure.retryAt > this.options.now()) return false;
    if (state.expiresAt - this.options.now() > aheadMs) return false;
    try { return !this.recentlyIssued(this.read(account)); } catch { return false; }
  }
  private recentlyIssued(value: AuthorityDocument): boolean {
    return value.issuedAt !== undefined && this.options.now() - value.issuedAt < Math.max(this.options.earlyRefreshMinIntervalMs, this.codec.minimumRenewalIntervalMs ?? 0);
  }
  private assertQuiescent(account: AccountRow): void {
    if (this.options.store.activeCredentialHandoff(account.id)) throw new CredentialAuthorityError("Credential handoff or stand-down cleanup holds this account; retry its signed operation before changing ownership.");
    // Every live generation still using this credential: bound, stamped,
    // retiring after a swap, or launched on this home (liveAccountRuntimes).
    if (this.options.store.liveAccountRuntimes(account.id).length > 0) throw new CredentialAuthorityError(`Stop this account's local ${this.codec.label} sessions before changing credential ownership; idle sessions still hold credentials.`);
    const flow = this.options.store.activeLoginFlow(account.id);
    if (flow) {
      throw new CredentialAuthorityError("Finish or cancel the account's login before changing credential ownership.");
    }
  }
  private lane<T>(account: AccountRow, kind: string, run: () => Promise<T>, handoff?: CredentialHandoffActiveLane): Promise<T> {
    const existing = this.pending.get(account.id);
    if (existing) {
      if (kind !== "relogin" && (existing.kind === kind || (kind === "ensure" && existing.kind.startsWith("force:")))) return existing.promise as Promise<T>;
      const waitsForRefresh = kind === "relogin" || kind.startsWith("force:");
      if ((waitsForRefresh && (existing.kind === "ensure" || existing.kind.startsWith("force:"))) || (kind === "ensure" && existing.kind === "relogin")) {
        const retry = () => this.lane(account, kind, run, handoff);
        return existing.promise.then(retry, retry);
      }
      return Promise.reject(new CredentialAuthorityError("Another credential operation is in progress; retry when it finishes.", "operation_in_progress"));
    }
    const promise = Promise.resolve().then(run).finally(() => { this.pending.delete(account.id); });
    this.pending.set(account.id, { kind, promise, handoff });
    return promise;
  }
  /** The chain enrollment adopted; only meaningful while `enrolling`. */
  adopted(account: AccountRow): AdoptedChain | null {
    try { return this.read(account).adopted ?? null; } catch { return null; }
  }
  rollbackAdopted(account: AccountRow): AdoptedChain | null {
    try { return this.read(account).rollbackAdopted ?? null; } catch { return null; }
  }
  private preserveEnrollmentRollback(account: AccountRow, value: AuthorityDocument): AuthorityDocument {
    if (value.adopted && !value.rollbackAdopted) {
      value = { ...value, rollbackAdopted: value.adopted };
      save(this.path(account), value);
    }
    return value;
  }
  private enrollmentReady(account: AccountRow, value: AuthorityDocument): AccountCredentialAuthority {
    // Clear before ready: a crash leaves enrolling, which can recover provenance.
    // A later native login must never inherit enrollment's rollback allowance.
    if (value.rollbackAdopted) {
      value = { ...value };
      delete value.rollbackAdopted;
      save(this.path(account), value);
    }
    return this.ready(account, value);
  }
  handoffLane<T>(account: AccountRow, kind: string, run: () => Promise<T>, handoff?: CredentialHandoffActiveLane): Promise<T> {
    return this.lane(account, `handoff:${kind}`, run, handoff);
  }

  async inspectHandoffExport(account: AccountRow): Promise<{ state: AccountCredentialAuthority; value: AuthorityDocument }> {
    const state = this.status(account);
    if (state?.phase !== "ready" || state.failure !== null || this.options.store.activeLoginFlow(account.id)) throw new CredentialAuthorityError("Handoff requires a healthy central authority.");
    const value = this.read(account);
    const credential = this.parseDocument(value.document);
    if (!credential?.refreshToken || credential.expiresAt <= this.options.now() || value.accessUsable === false) throw new CredentialAuthorityError("Handoff requires a usable central refresh credential.");
    await this.options.beforeRefresh(account, value.document);
    return { state, value };
  }

  prepareHandoffAdoption(account: AccountRow, value: AuthorityDocument): void {
    if (!this.parseDocument(value.document)?.refreshToken) throw new CredentialAuthorityError("Handoff material is invalid.");
    this.put(account, "adopting", value);
    save(this.path(account), value);
  }

  async rotateHandoffAdoption(account: AccountRow, claimId: string, generation: number, retainedGeneration?: number): Promise<AccountCredentialAuthority> {
    if (this.options.store.credentialRecoveryPending(account.id)) throw new CredentialAuthorityError("Signed operator recovery holds the account; complete or cancel that recovery before adoption.");
    let value = this.read(account);
    const state = this.status(account);
    if (!state || state.phase === "disabled" || state.phase === "handing_off") throw new CredentialAuthorityError("Handoff adoption is not prepared.");
    const knownUnusable = this.handoffUnusableGeneration(account, claimId, generation);
    if (knownUnusable !== null && retainedGeneration === undefined) return this.retainUnusableAccess(account, value, true);
    if (state.phase === "login_required" && !(retainedGeneration === value.generation && this.handoffUnusableGeneration(account, claimId, generation) === retainedGeneration)) throw new CredentialAuthorityError("Handoff rotation was rejected; the source remains fenced and needs explicit operator takeover.", "login_required");
    if (value.generation > generation && value.accessUsable !== false) {
      await this.options.publish(account, value.document, true);
      return this.ready(account, value);
    }
    if (value.handoffAttemptStarted) {
      this.outcomeUnknown(account, value, this.interrupted("the daemon stopped before the handoff response was durably saved; explicit operator takeover is required", state.failure));
      throw new CredentialAuthorityError("Handoff provider outcome is unknown; retained material must not be retried automatically.");
    }
    const credential = this.parseDocument(value.document);
    if (!credential?.refreshToken) throw new CredentialAuthorityError("Handoff refresh material is unavailable.");
    await this.options.beforeRefresh(account, value.document);
    value = { ...value, operationKey: claimId, handoffAttemptStarted: true };
    save(this.path(account), value);
    this.put(account, "adopting", value, state.failure);
    const attempt = await this.attempt(account, credential.refreshToken, value.generation, state.failure, "refresh", token => {
      value = { ...value, generation: value.generation + 1, issuedAt: this.options.now(),
        document: this.codec.merge(value.document, token, this.options.now()),
        accessUsable: token.accessUsable !== false && token.refreshToken !== credential.refreshToken,
        handoffAttemptStarted: token.refreshToken === credential.refreshToken,
        terminalAccessFailure: token.terminalAccessFailure };
      save(this.path(account), value);
    });
    if (attempt.kind === "failed") {
      if (attempt.result.kind === "rejected") throw this.requireLogin(account, value, attempt.failure);
      if (attempt.result.kind === "retryable") { value = { ...value, handoffAttemptStarted: false }; save(this.path(account), value); }
      this.outcomeUnknown(account, value, attempt.failure);
      throw new CredentialAuthorityError("Handoff rotation outcome is uncertain; both sides remain fenced.");
    }
    if (value.accessUsable === false) return this.retainUnusableAccess(account, value, true);
    await this.options.publish(account, value.document, true);
    return this.ready(account, value);
  }

  handoffUnusableGeneration(account: AccountRow, claimId: string, generation: number): number | null {
    const value = this.read(account, true);
    return value?.operationKey === claimId && value.handoffAttemptStarted === false && value.generation > generation && value.accessUsable === false ? value.generation : null;
  }

  releasedPeerRetryable(account: AccountRow, handoffId: string): boolean {
    const value = this.read(account, true);
    return value?.releasePeerAttempt?.handoffId === handoffId && value.releasePeerAttempt.retryable === true;
  }

  releasedPeerHasReplacement(account: AccountRow, generation: number): boolean {
    return (this.read(account, true)?.generation ?? generation) > generation;
  }

  releasedPeerUnusableGeneration(account: AccountRow, handoffId: string, generation: number): number | null {
    const value = this.read(account, true);
    return value?.releasePeerAttempt?.handoffId === handoffId && value.releasePeerAttempt.generation === generation && value.generation > generation && value.accessUsable === false ? value.generation : null;
  }

  async rotateReleasedPeer(account: AccountRow, handoffId: string, generation: number, firstAttempt: boolean, onAttempt: () => void): Promise<AccountCredentialAuthority> {
    let value = this.read(account);
    const state = this.status(account);
    if (!state) throw new CredentialAuthorityError("Release authority is unavailable.");
    if (value.releasePeerAttempt && (value.releasePeerAttempt.handoffId !== handoffId || value.releasePeerAttempt.generation !== generation)) {
      if (!firstAttempt || value.generation <= value.releasePeerAttempt.generation) throw new CredentialAuthorityError("Another peer release owns this chain.");
      value = { ...value, releasePeerAttempt: undefined };
    }
    if (state.phase === "login_required" && state.failure?.outcome === "rejected") throw new CredentialAuthorityError("Peer release token was rejected.", "login_required");
    if (value.releasePeerAttempt && value.generation > generation && value.accessUsable !== false) {
      await this.options.publish(account, value.document, true);
      return this.ready(account, value);
    }
    if ((!firstAttempt || value.releasePeerAttempt) && !value.releasePeerAttempt?.retryable) {
      this.outcomeUnknown(account, value, this.interrupted("Peer release was interrupted; do not retry the provider automatically", state.failure));
      throw new CredentialAuthorityError("Peer release outcome is unknown.");
    }
    await this.options.beforeRefresh(account, value.document);
    const credential = this.parseDocument(value.document);
    if (!credential?.refreshToken || value.generation !== generation) throw new CredentialAuthorityError("Committed source refresh material is unavailable.");
    value = { ...value, operationKey: handoffId, releasePeerAttempt: { handoffId, generation } };
    save(this.path(account), value);
    onAttempt();
    const attempt = await this.attempt(account, credential.refreshToken, generation, state.failure, "refresh", token => {
      value = { ...value, generation: generation + 1, issuedAt: this.options.now(), document: this.codec.merge(value.document, token, this.options.now()),
        accessUsable: token.accessUsable !== false && token.refreshToken !== credential.refreshToken, terminalAccessFailure: token.terminalAccessFailure };
      save(this.path(account), value);
    });
    if (attempt.kind === "failed") {
      if (attempt.result.kind === "rejected") throw this.requireLogin(account, value, attempt.failure);
      if (attempt.result.kind === "retryable") { value = { ...value, releasePeerAttempt: { handoffId, generation, retryable: true } }; save(this.path(account), value); }
      this.outcomeUnknown(account, value, attempt.failure);
      throw new CredentialAuthorityError("Peer release outcome is unknown.");
    }
    if (value.accessUsable === false) return this.retainUnusableAccess(account, value, true);
    await this.options.publish(account, value.document, true);
    return this.ready(account, value);
  }

  forgetHandoffAdoption(account: AccountRow): void {
    const prefix = `${encodeURIComponent(account.id)}.json`;
    const previous = `${encodeURIComponent(account.id)}.previous.json`;
    for (const file of readdirSync(this.options.root)) {
      const currentTemporary = file.startsWith(`${prefix}.`) && /^[0-9a-f-]{36}\.tmp$/.test(file.slice(prefix.length + 1));
      const previousTemporary = file.startsWith(`${previous}.`) && /^[0-9a-f-]{36}\.tmp$/.test(file.slice(previous.length + 1));
      if (file === prefix || file === previous || currentTemporary || previousTemporary) unlinkSync(join(this.options.root, file));
    }
    const directory = openSync(this.options.root, "r");
    try { fsyncSync(directory); } finally { closeSync(directory); }
    const state = this.status(account);
    if (state && state.phase !== "disabled") this.options.store.putAccountCredentialAuthority({ ...state, phase: "disabled", operationKey: null, failure: null });
  }

  async scrubHandoff(account: AccountRow): Promise<void> {
    const value = this.read(account);
    await this.options.publish(account, value.document, true);
    this.forgetHandoffAdoption(account);
  }

  private renewalPath(account: AccountRow): string { return join(this.options.root, `${encodeURIComponent(account.id)}.renewal.json`); }
  private renewalMarker(account: AccountRow): { attemptAt: number; retryAt: number } | null {
    try {
      const value = JSON.parse(readFileSync(this.renewalPath(account), "utf8"));
      if (!Number.isSafeInteger(value.attemptAt) || value.attemptAt < 0 || !Number.isSafeInteger(value.retryAt) || value.retryAt < 0) throw new Error();
      return value;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
      throw new CredentialAuthorityError("Credential renewal pacing state is unavailable.");
    }
  }
  private assertRenewalPacing(account: AccountRow, value: AuthorityDocument | null, failure: CredentialRefreshFailure | null): void {
    if (this.codec.minimumRenewalIntervalMs === undefined) return;
    const marker = this.renewalMarker(account);
    const attemptedAt = Math.max(value?.issuedAt ?? 0, value?.renewalAttemptAt ?? 0, failure?.at ?? 0, marker?.attemptAt ?? 0);
    const retryAt = Math.max(attemptedAt + this.codec.minimumRenewalIntervalMs, failure?.retryAt ?? 0, marker?.retryAt ?? 0);
    if (attemptedAt > 0 && this.options.now() < retryAt) throw new CredentialAuthorityError(`Credential mint is paced; retry after ${new Date(retryAt).toISOString()}.`, "operation_in_progress", retryAt);
  }
  private recordRenewalAttempt(account: AccountRow): void {
    if (this.codec.minimumRenewalIntervalMs === undefined) return;
    save(this.renewalPath(account), { attemptAt: this.options.now(), retryAt: this.options.now() + this.codec.minimumRenewalIntervalMs });
  }
  private recordRenewalFailure(account: AccountRow, failure: CredentialRefreshFailure): void {
    if (this.codec.minimumRenewalIntervalMs === undefined) return;
    const marker = this.renewalMarker(account);
    save(this.renewalPath(account), { attemptAt: Math.max(marker?.attemptAt ?? 0, failure.at), retryAt: Math.max(marker?.retryAt ?? 0, failure.retryAt ?? 0) });
  }

  enable(account: AccountRow): Promise<AccountCredentialAuthority> {
    return this.lane(account, "enable", async () => {
      if (account.harness !== this.codec.harness) throw new CredentialAuthorityError(`Central credential management supports ${this.codec.label} only.`);
      this.assertQuiescent(account);
      this.options.beforeEnroll(account);
      const before = this.status(account);
      if (before?.phase === "ready") { this.read(account); return before; }
      if (before?.phase === "login_required") throw new CredentialAuthorityError(this.loginRequiredMessage(account, before.failure), "login_required");
      if (before && !["disabled", "enrolling"].includes(before.phase)) throw new CredentialAuthorityError("Resolve the incomplete refresh before enrolling again.");
      if (this.codec.minimumRenewalIntervalMs !== undefined && before?.phase === "disabled") {
        const previous = this.read(account, true);
        this.assertRenewalPacing(account, previous, before.failure);
      }
      if (this.codec.minimumRenewalIntervalMs !== undefined && !before) this.assertRenewalPacing(account, null, null);
      let value: AuthorityDocument;
      if (before?.phase === "enrolling") {
        value = this.read(account);
        if (before.operationKey !== null) {
          // The validating rotation was in flight when enrollment was interrupted.
          if (value.operationKey === before.operationKey && value.generation > before.generation) {
            if (value.accessUsable === false) return this.retainUnusableAccess(account, value);
            await this.options.publish(account, value.document, true);
            return this.enrollmentReady(account, value);
          }
          value = this.preserveEnrollmentRollback(account, value);
          this.outcomeUnknown(account, { ...value, operationKey: before.operationKey }, this.interrupted("the daemon stopped during the enrollment refresh", before.failure));
          throw new CredentialAuthorityError(this.codec.rotatesRefresh === false ? this.outcomeUnknownMessage(account, this.status(account)?.failure ?? null) : "The enrollment refresh was interrupted and its outcome is unknown; it is retried automatically and ends in ready or login_required.");
        }
      } else {
        const document = await this.options.nativeCredential(account);
        const candidate = document ? this.codec.parse(JSON.stringify(document)) : null;
        if (!document || !candidate || !this.renewalCredential(candidate)) {
          throw new CredentialAuthorityError(this.codec.rotatesRefresh === false ? "This account has no held Muse login; sign in with Meta before enabling its authority." : "This account has no refresh credential; complete a login before enrolling it.");
        }
        if (this.codec.rotatesRefresh !== false && candidate.expiresAt <= this.options.now()) {
          // Nothing is saved or published: native copies stay exactly as they are.
          throw new CredentialAuthorityError(`This account's credential expired at ${new Date(candidate.expiresAt).toISOString()}; log in natively (hive account login ${account.id}) before enrolling it.`);
        }
        this.assertQuiescent(account); // A spawn/login may have arrived during Keychain I/O.
        this.options.beforeEnroll(account);
        value = { generation: (before?.generation ?? 0) + 1, operationKey: null, document,
          ...(this.options.nativeSnapshot ? { nativeSnapshot: this.options.nativeSnapshot(account) } : {}),
          adopted: { refreshTokenDigest: refreshTokenDigest(this.renewalCredential(candidate)!), expiresAt: candidate.expiresAt } };
        // Save first while no runtime can start in this synchronous section.
        save(this.path(account), value);
        this.put(account, "enrolling", value);
      }
      this.assertRenewalPacing(account, value, before?.failure ?? null);
      // Validate the chain with one real rotation before any native copy loses its refresh token.
      const credential = this.codec.parse(JSON.stringify(value.document))!;
      if (!this.renewalCredential(credential)) throw new CredentialAuthorityError("The authority has no renewal credential; disable central credentials and log in again.");
      await this.options.beforeRefresh(account, value.document);
      const operationKey = randomUUID();
      this.put(account, "enrolling", { ...value, operationKey });
      if (this.codec.rotatesRefresh === false) {
        value = { ...value, renewalAttemptAt: this.options.now() };
        save(this.path(account), value);
      }
      this.recordRenewalAttempt(account);
      const attempt = await this.attempt(account, this.renewalCredential(credential)!, value.generation, null, "enroll");
      if (attempt.kind === "failed") {
        const detail = describeRefreshFailure(attempt.failure);
        if (attempt.result.kind === "rejected") {
          // A definitive provider refusal consumed nothing: abort with native copies intact.
          this.put(account, "disabled", value);
          this.options.store.setAccountStatus(account.id, "auth_needed", `Central enrollment refused: the provider rejected the refresh token (${detail}); log in again: hive account login ${account.id}`);
          throw new CredentialAuthorityError(`The provider refused this account's refresh credential (${detail}); native copies are unchanged. Log in natively (hive account login ${account.id}) before enrolling it.`);
        }
        if (attempt.result.kind === "retryable") {
          // The provider did not process the request: the native chain is whole, so enrollment simply did not happen.
          this.put(account, "disabled", value, this.codec.rotatesRefresh === false ? attempt.failure : null);
          throw new CredentialAuthorityError(`The provider did not process the enrollment refresh (${detail}); native copies are unchanged. Retry: hive account credentials enable ${account.id}`);
        }
        value = this.preserveEnrollmentRollback(account, value);
        this.outcomeUnknown(account, { ...value, operationKey }, attempt.failure);
        throw new CredentialAuthorityError(this.codec.rotatesRefresh === false ? this.outcomeUnknownMessage(account, attempt.failure) : `The enrollment refresh outcome is unknown (${detail}); it is retried automatically and ends in ready or login_required.`);
      }
      if (attempt.token.accessUsable === false) value = this.preserveEnrollmentRollback(account, value);
      value = { ...value, generation: value.generation + 1, operationKey, issuedAt: this.options.now(),
        document: this.codec.merge(value.document, attempt.token, this.options.now()),
        ...(this.codec.retainRotatedOnUnusableAccess ? { accessUsable: attempt.token.accessUsable !== false, ...(attempt.token.terminalAccessFailure ? { terminalAccessFailure: attempt.token.terminalAccessFailure } : {}) } : {}) };
      save(this.path(account), value);
      if (attempt.token.accessUsable === false) return this.retainUnusableAccess(account, value);
      await this.options.publish(account, value.document, true);
      return this.enrollmentReady(account, await this.withIdentity(account, value));
    });
  }
  private async retainUnusableAccess(account: AccountRow, value: AuthorityDocument, stopRotation = false): Promise<never> {
    const failure = this.failureOf({ kind: "unknown_outcome", description: "the rotated refresh chain was saved, but its access token is unusable" }, null);
    if (stopRotation || value.terminalAccessFailure) {
      const error = this.requireLogin(account, value, { ...failure, error: "invalid_token_response", description: "replacement chain saved with unusable access; explicit generation-bound recovery required", retryAt: null });
      await this.options.publish(account, value.document, true);
      throw error;
    }
    this.outcomeUnknown(account, value, failure);
    await this.options.publish(account, value.document, true);
    throw new CredentialAuthorityError("The rotated refresh chain was saved; retrying for a usable access token.");
  }
  disable(account: AccountRow): Promise<AccountCredentialAuthority> {
    return this.lane(account, "disable", async () => {
      this.assertQuiescent(account);
      const state = this.status(account);
      if (state?.phase === "handing_off" || state?.phase === "adopting") throw new CredentialAuthorityError("Credential handoff is fenced; complete or abort it before disabling.");
      if (!state) throw new CredentialAuthorityError("This account is not centrally managed.");
      if (state.phase === "disabled") return state;
      let value: AuthorityDocument;
      try { value = this.read(account); }
      catch {
        // A lost authority must have a supported recovery path, without trusting a runtime copy.
        this.options.store.setAccountStatus(account.id, "auth_needed", "Central credential lost; log in again");
        return this.options.store.putAccountCredentialAuthority({ ...state, phase: "disabled", failure: null });
      }
      // Enrollment also crosses the provider boundary. A process death can
      // leave its in-flight fence without ever reaching the uncertainty handler.
      // Only a matching durable rotated result proves that this chain is usable.
      const enrollmentUnknown = state.phase === "enrolling" && state.operationKey !== null
        && !(value.operationKey === state.operationKey && value.generation > state.generation);
      const uncertain = this.codec.rotatesRefresh !== false && (state.phase === "refreshing" || state.phase === "uncertain" || state.phase === "login_required"
        || state.phase === "disabling_uncertain" || enrollmentUnknown);
      if (state.phase === "enrolling") value = this.preserveEnrollmentRollback(account, value);
      if (this.codec.rotatesRefresh === false && !uncertain && !value.nativeSnapshot) {
        this.options.store.setAccountStatus(account.id, "auth_needed", "Native snapshot is unavailable; the private authority was retained. Sign in natively after disabling central credentials.");
        return this.put(account, "disabled", value);
      }
      this.put(account, uncertain ? "disabling_uncertain" : "disabling", value); // Preserve rollback intent across restart.
      try { await this.options.publish(account, value.document, uncertain, value.nativeSnapshot); }
      catch (error) {
        if (!(error instanceof CredentialOwnershipConflict)) throw error;
        // A new external login belongs to the operator. Never overwrite it to restore an older chain.
        this.options.store.setAccountStatus(account.id, "auth_needed", "External login changed; capture or log in again after disabling central credentials");
        return this.put(account, "disabled", value);
      }
      if (uncertain) this.options.store.setAccountStatus(account.id, "auth_needed", `Central credentials disabled without a usable refresh token; log in again: hive account login ${account.id}`);
      return this.put(account, "disabled", value);
    });
  }
  assertDisabled(account: AccountRow): void {
    if (this.enabled(account) || this.busy(account)) throw new CredentialAuthorityError("Disable central credentials before removing this account.");
  }
  forgetDisabled(account: AccountRow): void {
    this.assertDisabled(account);
    if (this.codec.minimumRenewalIntervalMs !== undefined) {
      let value: AuthorityDocument | null;
      try { value = this.read(account, true); } catch { value = null; }
      const state = this.status(account);
      const marker = this.renewalMarker(account);
      const attemptAt = Math.max(value?.issuedAt ?? 0, value?.renewalAttemptAt ?? 0, marker?.attemptAt ?? 0, state?.failure?.at ?? 0);
      if (attemptAt > 0) save(this.renewalPath(account), { attemptAt, retryAt: Math.max(marker?.retryAt ?? 0, state?.failure?.retryAt ?? 0, attemptAt + this.codec.minimumRenewalIntervalMs) });
    }
    try { unlinkSync(this.path(account)); } catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error; }
    this.forgetPrevious(account);
  }
  async checkRuntimeCopies(account: AccountRow): Promise<void> {
    await this.options.beforeRefresh(account, this.read(account).document);
  }
  /**
   * Make the credential usable for at least `minTtlMs`, refreshing when it is
   * not. `preferredTtlMs` asks for more margin: below it the chain is refreshed
   * early, unless it was issued within `earlyRefreshMinIntervalMs`, and an
   * early refresh the provider did not process leaves the usable token in place.
   */
  ensure(account: AccountRow, minTtlMs: number, forceKey?: string, preferredTtlMs?: number, handoff?: CredentialHandoffActiveLane): Promise<AccountCredentialAuthority> {
    return this.lane(account, forceKey ? `force:${forceKey}` : "ensure", async () => {
      let state = this.status(account);
      if (!state || state.phase === "disabled") throw new CredentialAuthorityError("Enable central credentials for this account first.");
      if (this.options.store.activeCredentialHandoff(account.id) || state.phase === "handing_off" || state.phase === "adopting") throw new CredentialAuthorityError("Credential handoff holds this account; complete it, or abort an unprepared export. A committed takeover needs stand-down at a higher epoch followed by native login and credentials enable on the chosen authority.");
      if (state.phase === "login_required") {
        if (!this.savedResultPending(account, state)) throw new CredentialAuthorityError(this.loginRequiredMessage(account, state.failure), "login_required");
      }
      let value = this.read(account);
      if (RELOGIN_PHASES.has(state.phase) && this.savedResult(state, value)) {
        if (value.accessUsable === false) return this.retainUnusableAccess(account, value);
        // A saved result settles a crash after provider success or an in-place login, including publication failure.
        await this.options.publish(account, value.document, true);
        return this.enrollmentReady(account, await this.withIdentity(account, value));
      }
      if (state.phase === "refreshing") {
        // No operation is in flight (the lane is ours), so a process death interrupted this refresh.
        this.outcomeUnknown(account, { ...value, operationKey: state.operationKey }, this.interrupted("the daemon stopped during the refresh", state.failure));
        state = this.status(account)!;
      } else if (state.phase !== "ready" && state.phase !== "uncertain") {
        throw new CredentialAuthorityError(`Central credentials are ${state.phase}; finish it with: hive account credentials ${state.phase === "enrolling" ? "enable" : "disable"} ${account.id}`);
      }
      const tokenStateUnknown = state.phase === "uncertain";
      const credential = this.codec.parse(JSON.stringify(value.document))!;
      const now = this.options.now();
      const remaining = credential.expiresAt - now;
      const elective = !tokenStateUnknown && !forceKey && remaining > minTtlMs;
      const enough = elective && (preferredTtlMs === undefined || remaining > preferredTtlMs || this.recentlyIssued(value));
      if ((!tokenStateUnknown && forceKey && value.operationKey === forceKey) || enough) {
        this.options.beforeUse(account, value.document);
        return state;
      }
      if (!this.renewalCredential(credential)) {
        throw this.requireLogin(account, value, { outcome: "rejected", httpStatus: null, error: null, description: "the authority holds no refresh token",
          at: now, attempts: (state.failure?.attempts ?? 0) + 1, retryAt: null });
      }
      const retryAt = state.failure?.retryAt ?? null;
      if (!forceKey && retryAt !== null && retryAt > now) {
        if (elective) {
          this.options.beforeUse(account, value.document);
          return state;
        }
        throw backoffError(account, state.failure!, retryAt, tokenStateUnknown);
      }
      if (elective && this.codec.minimumRenewalIntervalMs !== undefined) {
        try { this.assertRenewalPacing(account, value, state.failure); }
        catch (error) {
          if (!(error instanceof CredentialAuthorityError) || error.retryAt === undefined) throw error;
          this.options.beforeUse(account, value.document);
          return state;
        }
      }
      this.assertRenewalPacing(account, value, state.failure);
      await this.options.beforeRefresh(account, value.document);
      const operationKey = forceKey ?? randomUUID();
      this.put(account, "refreshing", { ...value, operationKey }, state.failure);
      if (this.codec.rotatesRefresh === false) {
        value = { ...value, renewalAttemptAt: now };
        save(this.path(account), value);
      }
      this.recordRenewalAttempt(account);
      const attempt = await this.attempt(account, this.renewalCredential(credential)!, value.generation, state.failure, "refresh");
      if (attempt.kind === "failed") {
        const { result, failure } = attempt;
        if (result.kind === "rejected") throw this.requireLogin(account, { ...value, operationKey }, failure);
        const detail = `${describeRefreshFailure(failure)}; next attempt at ${new Date(failure.retryAt!).toISOString()}`;
        if (result.kind === "retryable" && !tokenStateUnknown) {
          const kept = this.put(account, "ready", value, failure);
          if (elective) {
            this.options.beforeUse(account, value.document);
            return kept;
          }
          throw backoffError(account, failure, failure.retryAt!, false);
        }
        this.outcomeUnknown(account, { ...value, operationKey }, failure);
        throw new CredentialAuthorityError(`Central refresh outcome for ${account.id} is unknown (${detail}); it ends in ready or login_required.`);
      }
      // An enrollment whose first rotation had an unknown outcome completes here: its native copies still hold the adopted chain.
      const enrollment = value.rollbackAdopted ? { adopted: value.adopted, rollbackAdopted: value.rollbackAdopted } : {};
      const firstRefreshAfterLogin = value.login !== undefined;
      value = { ...enrollment, ...(value.nativeSnapshot ? { nativeSnapshot: value.nativeSnapshot } : {}), ...(value.identity ? { identity: value.identity } : {}), issuedAt: this.options.now(),
        generation: value.generation + 1, operationKey,
        document: this.codec.merge(value.document, attempt.token, this.options.now()),
        ...(this.codec.retainRotatedOnUnusableAccess ? { accessUsable: attempt.token.accessUsable !== false, ...(attempt.token.terminalAccessFailure ? { terminalAccessFailure: attempt.token.terminalAccessFailure } : {}) } : {}) };
      save(this.path(account), value);
      if (attempt.token.accessUsable === false) return this.retainUnusableAccess(account, value);
      if (firstRefreshAfterLogin) {
        this.forgetPrevious(account);
        this.options.log(`account.credentials.previous_dropped account=${account.id} generation=${value.generation}`);
      }
      await this.options.publish(account, value.document, true);
      return this.enrollmentReady(account, await this.withIdentity(account, value));
    }, handoff);
  }
  /**
   * Replace the chain with a new login's grant in place. Runtime copies hold
   * access tokens only, so no running session owns a chain this could strand,
   * and nothing is stopped. The grant must belong to the Anthropic account the
   * authority already holds unless `allowDifferentAccount`. The previous
   * generation is kept beside the authority until the new chain's first
   * successful refresh. A crash after the save is settled by the next ensure.
   * `stillWanted` is checked after the last await, right before the first
   * write: a sign-in cancelled or replaced while this waited changes nothing.
   * Once the new chain is saved the login stands, whatever happens to its flow.
   */
  relogin(account: AccountRow, document: Record<string, unknown>, identity: ClaudeIdentity | null, opts: { allowDifferentAccount: boolean; stillWanted: () => boolean; nativeRaw?: string }): Promise<AccountCredentialAuthority> {
    return this.lane(account, "relogin", async () => {
      this.options.beforeRelogin?.(account);
      const state = this.status(account);
      if (!state || state.phase === "disabled") throw new CredentialAuthorityError(`Central credentials are not enabled for ${account.id}.`);
      if (!RELOGIN_PHASES.has(state.phase)) {
        throw new CredentialAuthorityError(`Central credentials are ${state.phase}; finish it with: hive account credentials ${state.phase === "enrolling" ? "enable" : "disable"} ${account.id}`, "operation_in_progress");
      }
      const nativeRaw = opts.nativeRaw ?? JSON.stringify(document);
      const grant = this.codec.parse(JSON.stringify(document));
      if (!grant || !this.renewalCredential(grant) || (this.codec.rotatesRefresh !== false && grant.expiresAt <= this.options.now())) throw new CredentialAuthorityError("The login did not produce a usable refresh credential.");
      let current: AuthorityDocument | null;
      try { current = this.read(account); } catch { current = null; }
      if (identity && identity.organizationUuid === null) identity = await this.options.identify(grant.accessToken).catch(() => null) ?? identity;
      const verdict = await this.sameAccount(account, current, identity);
      if (verdict !== "same" && !opts.allowDifferentAccount) {
        throw verdict === "different"
          ? new CredentialAuthorityError(`This login belongs to a different ${this.codec.harness === "claude" ? "Anthropic" : this.codec.label} account than ${account.id}; nothing was changed. To replace the account's login with it anyway: hive account login ${account.id} --replace-account`, "different_account")
          : new CredentialAuthorityError(`Honeybee cannot tell whether this login belongs to the ${this.codec.harness === "claude" ? "Anthropic" : this.codec.label} account ${account.id} holds; nothing was changed. If it does: hive account login ${account.id} --replace-account`, "identity_unverified");
      }
      if (current) await this.options.beforeRefresh(account, current.document);
      if (this.codec.rotatesRefresh === false) {
        this.assertRenewalPacing(account, current, state.failure);
        this.recordRenewalAttempt(account);
        if (current) {
          current = { ...current, renewalAttemptAt: this.options.now() };
          save(this.path(account), current);
        }
        const result = await this.options.refresh(this.renewalCredential(grant)!, document);
        if (result.kind !== "success" || !result.token.accessToken || result.token.expiresAt <= this.options.now()) {
          if (result.kind !== "success") {
            const failure = this.failureOf(result, state.failure);
            this.recordRenewalFailure(account, failure);
            if (current) this.put(account, state.phase, current, failure);
          }
          throw new CredentialAuthorityError("The new login did not mint a usable working key; the existing authority is unchanged.");
        }
        document = this.codec.merge(document, result.token, this.options.now());
      }
      if (!opts.stillWanted()) throw new CredentialAuthorityError("The sign-in was cancelled or replaced before it could be saved; nothing was changed.", "operation_in_progress");
      const operationKey = randomUUID();
      if (current) {
        save(this.previousPath(account), current);
        this.put(account, state.phase, { ...current, operationKey }, state.failure);
      } else {
        this.options.store.putAccountCredentialAuthority({ ...state, operationKey });
      }
      const at = this.options.now();
      const enrollment = current?.rollbackAdopted ? { adopted: current.adopted, rollbackAdopted: current.rollbackAdopted } : {};
      const value: AuthorityDocument = { ...enrollment,
        ...(this.options.nativeSnapshot ? { nativeSnapshot: this.options.nativeSnapshot(account, nativeRaw) } : {}), generation: Math.max(state.generation, current?.generation ?? 0) + 1, operationKey, document,
        ...(identity ? { identity } : {}), issuedAt: at, login: { at, previousGeneration: current?.generation ?? null } };
      save(this.path(account), value);
      this.options.log(`account.credentials.relogin account=${account.id} from_phase=${state.phase} generation=${value.generation} previous=${current?.generation ?? "-"}`
        + ` identity=${verdict === "same" ? "same" : `${verdict}_allowed`}`);
      await this.options.publish(account, value.document, true);
      return this.enrollmentReady(account, value);
    });
  }
  /** Compares account and organization; a side or an organization that cannot be named is `unknown`, never assumed equal. */
  private async sameAccount(account: AccountRow, current: AuthorityDocument | null, grant: ClaudeIdentity | null): Promise<"same" | "different" | "unknown"> {
    if (!grant) return "unknown";
    const held = await this.heldIdentity(account, current);
    if (!held) return "unknown";
    if (held.accountUuid !== grant.accountUuid) return "different";
    if (held.organizationUuid === null || grant.organizationUuid === null) return "unknown";
    return held.organizationUuid === grant.organizationUuid ? "same" : "different";
  }
  /**
   * The highest-priority source names the account: the authority's record,
   * then the provider's profile for the current access token, then Claude
   * Code's record in the home. A lower source may only add the organization of
   * that same account, never replace the account.
   */
  private async heldIdentity(account: AccountRow, current: AuthorityDocument | null): Promise<ClaudeIdentity | null> {
    let held: ClaudeIdentity | null = current?.identity ?? null;
    const credential = current ? this.codec.parse(JSON.stringify(current.document)) : null;
    const sources: Array<() => Promise<ClaudeIdentity | null> | ClaudeIdentity | null> = [
      () => (credential && credential.expiresAt > this.options.now() ? this.options.identify(credential.accessToken).catch(() => null) : null),
      () => this.options.homeIdentity(account),
    ];
    for (const source of sources) {
      if (held?.organizationUuid) return held;
      const found = await source();
      if (!found) continue;
      if (!held) held = found;
      else if (found.accountUuid === held.accountUuid && found.organizationUuid !== null) held = { ...held, organizationUuid: found.organizationUuid };
    }
    return held;
  }

}

export class ClaudeCredentialAuthority extends CredentialAuthority {}
