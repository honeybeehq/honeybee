import type { HumanOutputFacts, BeeTellRow, BeeReactionRow } from "./humanOutputTypes.ts";
import type { DeliveryConfirmation, DeliveryConfirmationIntent, DeliveryConfirmationDecision } from "./deliveryConfirmationTypes.ts";
export * from "./deliveryConfirmationTypes.ts";
import type { DeliveryFallback, DeliveryHold, MultilineDeliveryRow } from "./multilineDeliveryTypes.ts";
import type { PhoneInput, PhoneOperationOrigin } from "./phoneOriginTypes.ts";
import type { ThreadOperationRow } from "./threadOperation.ts";
/**
 * Closed vocabularies and row shapes for the v2 core store.
 * Spec: docs/design/specs/reset-01-core.md — the lists here are CLOSED (contract §4, invariant 4).
 */
import type { LoginFlowError, LoginFlowRow } from "./loginFlow.ts";
import type { TokenCounts, TokenTally } from "./tokenTally.ts";

export const LIFECYCLES = ["active", "archived", "deleted"] as const;
export type Lifecycle = (typeof LIFECYCLES)[number];
/** v58 — what a bee is: an ordinary agent, or the incarnation of a Champion identity. */
export const BEE_KINDS = ["agent", "champion"] as const;
export type BeeKind = (typeof BEE_KINDS)[number];

/** B2 — exactly four runtime states. */
export const RUNTIME_STATES = ["booting", "running", "idle", "stopped"] as const;
export type RuntimeState = (typeof RUNTIME_STATES)[number];

export const EXIT_CAUSES = [
  "clean",
  "crashed",
  "stopped_by_user",
  "stopped_by_system",
  "machine_restart",
] as const;
export type ExitCause = (typeof EXIT_CAUSES)[number];

/** B3 — the closed flag list (contract §4.2). */
export const FLAGS = [
  "auth_needed",
  "resource_blocked",
  "spawn_failed",
  "node_unreachable",
] as const;
export type Flag = (typeof FLAGS)[number];

export const THREAD_WRITER_LOCKED_DETAIL_PREFIX = "thread_writer_locked:";
export const THREAD_WRITER_LOCKED_RETRYING_PREFIX = `${THREAD_WRITER_LOCKED_DETAIL_PREFIX} retrying:`;
export const THREAD_WRITER_LOCKED_STOPPED_PREFIX = `${THREAD_WRITER_LOCKED_DETAIL_PREFIX} retries_stopped:`;
export const THREAD_WRITER_LOCKED_RETRYING_DETAIL = `${THREAD_WRITER_LOCKED_DETAIL_PREFIX} retrying: thread is open in another Codex app or process — close it there`;
export const THREAD_WRITER_LOCKED_STOPPED_DETAIL = `${THREAD_WRITER_LOCKED_DETAIL_PREFIX} retries_stopped: thread is open in another Codex app or process — close it there, then send a message or try again`;
export const THREAD_WRITER_LOCKED_STOP_REASON = "thread_writer_locked";
export const THREAD_WRITER_LOCKED_RETRY_MIN_MS = 15_000;
export const THREAD_WRITER_LOCKED_RETRY_MAX_MS = 5 * 60_000;
export const THREAD_WRITER_LOCKED_AUTO_RETRY_WINDOW_MS = 30 * 60_000;
export type ThreadWriterLockState = "retrying" | "retries_stopped";
export type ThreadWriterLockHolderDetail =
  | { kind: "foreign"; app: string | null; pid: number }
  | { kind: "unverified"; app: string | null; pid: number; reason: string }
  | { kind: "unknown" }
  | { kind: "ended_own_runner" };

export function isThreadWriterLockedDetail(detail: string | null | undefined): boolean {
  return typeof detail === "string" && detail.startsWith(THREAD_WRITER_LOCKED_DETAIL_PREFIX);
}

export function threadWriterLockState(flag: { flag: string; detail: string | null }): ThreadWriterLockState | null {
  if (flag.flag !== "resource_blocked" || !isThreadWriterLockedDetail(flag.detail)) return null;
  return flag.detail!.startsWith(THREAD_WRITER_LOCKED_STOPPED_PREFIX) ? "retries_stopped" : "retrying";
}

export function formatThreadWriterLockedDetail(
  state: ThreadWriterLockState,
  holder?: ThreadWriterLockHolderDetail,
): string {
  const prefix = state === "retries_stopped" ? THREAD_WRITER_LOCKED_STOPPED_PREFIX : THREAD_WRITER_LOCKED_RETRYING_PREFIX;
  if (!holder) return state === "retries_stopped" ? THREAD_WRITER_LOCKED_STOPPED_DETAIL : THREAD_WRITER_LOCKED_RETRYING_DETAIL;
  if (holder.kind === "ended_own_runner") {
    return state === "retries_stopped"
      ? `${prefix} ended an earlier Honeybee runner that held the thread lock — send a message or try again`
      : `${prefix} ended an earlier Honeybee runner that held the thread lock — retrying`;
  }
  if (holder.kind === "foreign") {
    const who = holder.app ? `${holder.app} (pid ${holder.pid})` : `pid ${holder.pid}`;
    return state === "retries_stopped"
      ? `${prefix} thread is held by ${who} — close it there, then send a message or try again`
      : `${prefix} thread is held by ${who} — close it there`;
  }
  if (holder.kind === "unverified") {
    const who = holder.app ? `${holder.app} (pid ${holder.pid})` : `pid ${holder.pid}`;
    return state === "retries_stopped"
      ? `${prefix} thread is held by ${who} (${holder.reason}; not ended automatically) — stop it manually, then send a message or try again`
      : `${prefix} thread is held by ${who} (${holder.reason}; not ended automatically)`;
  }
  return state === "retries_stopped"
    ? `${prefix} thread writer lock is held, but the holding process could not be determined — send a message or try again`
    : `${prefix} thread writer lock is held, but the holding process could not be determined`;
}

export function threadWriterLockedStoppedDetail(currentDetail: string | null | undefined): string {
  if (!currentDetail || currentDetail === THREAD_WRITER_LOCKED_RETRYING_DETAIL || currentDetail === THREAD_WRITER_LOCKED_STOPPED_DETAIL) {
    return THREAD_WRITER_LOCKED_STOPPED_DETAIL;
  }
  if (currentDetail.startsWith(THREAD_WRITER_LOCKED_STOPPED_PREFIX)) return currentDetail;
  if (currentDetail.startsWith(THREAD_WRITER_LOCKED_RETRYING_PREFIX)) {
    const rest = currentDetail.slice(THREAD_WRITER_LOCKED_RETRYING_PREFIX.length).trim();
    if (rest.endsWith("— retrying")) {
      return `${THREAD_WRITER_LOCKED_STOPPED_PREFIX} ${rest.slice(0, -"— retrying".length).trimEnd()} — send a message or try again`;
    }
    if (rest.endsWith("— close it there")) {
      return `${THREAD_WRITER_LOCKED_STOPPED_PREFIX} ${rest}, then send a message or try again`;
    }
    if (rest.endsWith("; not ended automatically)")) {
      return `${THREAD_WRITER_LOCKED_STOPPED_PREFIX} ${rest} — stop it manually, then send a message or try again`;
    }
    return `${THREAD_WRITER_LOCKED_STOPPED_PREFIX} ${rest} — send a message or try again`;
  }
  return THREAD_WRITER_LOCKED_STOPPED_DETAIL;
}

/**
 * Mailbox-only bees: a built-in agent with an identity and a mailbox but no
 * model process, account, or wake. Mail stays durable and unread until a
 * poller acks it (`mail.ack`). See docs/design/mailbox-only-bees.md.
 */
export const INBOX_AGENT = "inbox";

export function isInboxAgent(agent: string): boolean {
  return agent === INBOX_AGENT;
}

/** Poller view of a mailbox: messages after `sinceId`, optionally only unread (undelivered) ones. */
export function filterMailbox<T extends { id: number; deliveredAt: number | null }>(
  messages: readonly T[],
  opts: { sinceId?: number; unread?: boolean },
): T[] {
  return messages.filter((m) => (opts.sinceId === undefined || m.id > opts.sinceId) && (!opts.unread || m.deliveredAt == null));
}

/** B5 — command verbs. */
export const VERBS = [
  "spawn",
  "send_wake",
  "reconnect_tools",
  "stop",
  "revive",
  "archive",
  "unarchive",
  "delete",
] as const;
export type Verb = (typeof VERBS)[number];

/** Verbs whose intent is bound to a specific runtime generation (B6 fencing). */
export const RUNTIME_VERBS: readonly Verb[] = ["spawn", "send_wake", "stop", "revive", "reconnect_tools"];

export const COMMAND_STATUSES = ["queued", "running", "done", "failed"] as const;
export type CommandStatus = (typeof COMMAND_STATUSES)[number];

/**
 * B5 — `failed` requires a failure_cause from the closed list. The closed list is the
 * flag list: every terminal command failure maps to exactly one condition flag
 * (contract §4.2 "an error that fits no flag is a software bug").
 */
export type FailureCause = Flag;

/** B2 — allowed runtime transitions: booting → running ⇄ idle → stopped (+ boot crash). */
export const RUNTIME_TRANSITIONS: Readonly<Record<RuntimeState, readonly RuntimeState[]>> = {
  booting: ["running", "stopped"],
  running: ["idle", "stopped"],
  idle: ["running", "stopped"],
  stopped: [], // no transition out of stopped — revival creates generation N+1
};

// ---------------------------------------------------------------------------
// Row shapes (as exposed by the API and by dumpState()/replayAudit()).
// ---------------------------------------------------------------------------

export interface BeeRow extends Partial<HumanOutputFacts> {
  phoneOperationOrigin?: PhoneOperationOrigin;
  id: string;
  name: string;
  agent: string;
  substrate: string;
  cwd: string;
  title: string | null;
  tags: string[];
  sessionLogPath: string | null;
  lifecycle: Lifecycle;
  /** v58 — `champion` for the incarnation of a Champion (champions.current_bee_id names the current one). */
  kind: BeeKind;
  createdAt: number;
  archivedAt: number | null;
  /** Last time the bee's runtime produced output (canonical fact, recorded by daemon). */
  lastOutputAt: number | null;
  /**
   * v3 — harness-native session/thread id of the bee's conversation (claude
   * `session_id`, codex thread id), recorded from the runtime's booted signal.
   * Revive hands it back to the harness so generation N+1 continues the same
   * conversation (spec 07 §F). Null until a runtime has reported one.
   */
  providerSessionId: string | null;
  /** v3 — per-bee env overrides applied over the agent spec at spawn. */
  env: Record<string, string>;
  /** v3 — provenance: null for v2-born bees; "frozen" for old-world imports. */
  importedFrom: string | null;
  /**
   * v4 — consecutive runtimes that exited (crashed/clean) while still
   * `booting`: the spawn-retry budget (contract §4.2 `spawn_failed`, B5) is
   * ONE budget per bee across wake-driven revives, so a runtime that dies
   * the instant it spawns cannot loop crash → wake → revive unboundedly. The
   * next wake is scheduled on the B5 backoff table (base × 2^(n-1)); at
   * `maxAttempts` the `spawn_failed` flag is set and wakes are suppressed
   * until contrary evidence — a successful boot (booting → running) or an
   * operator `revive` — resets it to 0. A crash AFTER running/idle is not a
   * spawn failure and never counts.
   */
  spawnFailures: number;
  /**
   * v5 — per-bee harness CLI args (e.g. `--model fable --effort high`),
   * layered over the agent spec's args at spawn (daemon resolveSpawnSpec).
   * Null = none. The frozen importer fills it from the old launch argv.
   */
  args: string[] | null;
  /**
   * v6 — the bee that spawned this one (the RPC caller identified itself as
   * a bee: `spawn {parentId}` / `bee.fork`). A soft reference: the parent may
   * be archived (children unaffected) or deleted. Local children are then
   * orphaned: this becomes null and is audited as `bee.orphaned`. External
   * parent claims stay intact and never cascade.
   */
  parentId: string | null;
  /**
   * v21 — true when `parentId` is a globally unique parent owned outside
   * this node. External lineage is durable provenance, not a local foreign
   * key: local deletion never clears it. False for roots, local children,
   * forks, imports, and rows migrated from older stores.
   */
  parentExternal: boolean;
  /** v6 — provenance: the bee this one was forked from (`bee.fork`); null otherwise. */
  forkedFrom: string | null;
  /**
   * v6 — one-shot fork seed: the SOURCE bee's provider session id the fork's
   * FIRST runtime forks from (claude `--resume <seed> --fork-session`, codex
   * `thread/fork {threadId}`), so the fork continues the source's
   * conversation under a NEW provider session of its own. Consumed (nulled)
   * the moment the fork's runtime reports its own session id — later
   * generations resume that id like any bee. Null for non-forks.
   */
  forkSeed: string | null;
  /**
   * v7 — the account (accounts.id) this bee runs on; null = no account
   * binding (an env-only imported bee, or a harness with no accounts). Set
   * concretely at spawn (`auto` resolves BEFORE createBee and is never
   * stored) and by `bee.swapAccount`. bees.env[HOME_ENV[harness]] carries the
   * derived home path.
   */
  account: string | null;
  /**
   * v10 — short human display id (`CL.a3f2`: harness prefix + hex), minted
   * by the issuing node at spawn. Legacy alias; imports may share it.
   * Resolve ambiguous aliases using human_ref or the UUID `id`, which
   * stays the only identifier machines pass around. Null only on rows from
   * a pre-v10 store opened read-only (the migration backfills on open).
   */
  handle: string | null;
  /** Immutable qualified reference; null until this installation is enrolled. */
  human_ref: string | null;
  /** Issuing installation namespace, never the current placement/owner. */
  issuing_namespace: string | null;
  /**
   * v21 — increments on each committed Cell→checkout placement. CAS target
   * for `bee.move` `expected.placementVersion`.
   */
  authControlFence?: number;
  placementVersion: number;
  /** v21 — in-flight move id; null when idle (including after complete/failed). */
  activeMoveId: string | null;
  /** v21 — cells.id for the bee's active or retained Cell; null if none. */
  cellId: string | null;
  /** v23 — in-flight handoff id; null when idle (complete/failed receipts remain). */
  activeHandoffId: string | null;
  lastTurnTrigger: TurnTrigger | null;
  lastHumanOutputAt: number | null;
  lastMessage: string | null;
  /**
   * v63 — running totals summed from the transcript projection (tokenTally.ts).
   * All three are absent while unknown (a bee whose segmentation began before
   * the tally existed, or that has not been cut yet); never zero-filled.
   */
  tokens?: TokenCounts;
  turns?: number;
  lastModel?: string | null;
}

export const TURN_TRIGGER_KINDS = ["human", "answer", "mail", "other"] as const;
export type TurnTriggerKind = (typeof TURN_TRIGGER_KINDS)[number];

export interface TurnTriggerSource {
  kind: TurnTriggerKind;
  from: string | null;
}

export interface TurnTrigger extends TurnTriggerSource {
  messageId: number | null;
  generation: number;
  startedAt: number;
  humanAt: number | null;
  endedAt: number | null;
  endedQuiet?: boolean;
  stop?: import("./quota.ts").TurnStop;
}

/**
 * v9 — how a runtime left `booting` (null while it has not). 'synthetic':
 * only a driver-minted observation moved it (the readyAtSpawn spawn-event
 * booted) — provisional, proves nothing; a crashed/clean exit from it counts
 * against the bee's spawn-failure budget like an exit during `booting`.
 * 'real': the adapter parsed actual output from the process — the contrary
 * evidence that resets the budget and clears `spawn_failed`.
 */
export type BootEvidence = "synthetic" | "real";

export interface AccountMaterialStamp {
  legacyAuthorityInstanceId?: string;
  legacyAuthorityGenerationFloor?: number;
  authorityInstanceId?: string;
  kind: "central" | "lease";
  scope: string;
  epoch: number;
  generation: number;
}

export interface RuntimeCredentialStamp {
  material: AccountMaterialStamp;
  revision: string;
  account: string;
  agent: string;
  cwd: string;
  cellId: string | null;
  controlFence: number;
}

export interface AuthDeathRecovery {
  releasedWhilePaused?: boolean;
  admitted: RuntimeCredentialStamp;
  deathAt: number | null;
  deadline: number | null;
  claimedAt: number | null;
  replacement: AccountMaterialStamp | null;
  commandId: number | null;
}

export const AUTH_DEATH_WINDOW_MS = 10 * 60_000;

export interface RuntimeRow {
  credentialStamp?: RuntimeCredentialStamp;
  harnessVersion?: string;
  /** v66: the claude.ai connector decision this generation launched with (absent = not recorded). */
  claudeAiConnectors?: ClaudeAiConnectorsReason;
  beeId: string;
  generation: number;
  state: RuntimeState;
  exitCause: ExitCause | null;
  pid: number | null;
  pidStartedAt: number | null;
  bootEvidence: BootEvidence | null;
  startedAt: number;
  updatedAt: number;
}

export interface FlagRow {
  id: number;
  beeId: string;
  flag: Flag;
  detail: string;
  setAt: number;
  clearedAt: number | null;
  /** Provider-declared instant (epoch ms) the block lifts; null = open-ended. */
  resetsAt: number | null;
  /** v62: the typed refusal behind a `spawn_failed`, in the login flow's error shape; null when only prose is known. */
  error: LoginFlowError | null;
}

/**
 * Delivery urgency (spec 01 Q2 amendment 2026-08-18) — the intent the old buz
 * tiers expressed as UX, kept as a first-class message attribute:
 *   now  — the agent needs this immediately: interrupt the current turn
 *          (driver.interrupt), then deliver at the resulting accept point.
 *   next — as soon as convenient: the harness's next accept point (default —
 *          today's behavior, unchanged).
 *   idle — when the agent is done: never delivered while the runtime state is
 *          `running`; delivered once it is idle (revive-on-message for stopped
 *          bees is unchanged — urgency never affects WHETHER a wake happens).
 * Urgency governs WHEN a message becomes eligible for delivery; among eligible
 * messages, enqueue order (per-bee FIFO, Q2) wins. It never reorders the queue.
 */
export const MESSAGE_URGENCIES = ["now", "next", "idle"] as const;
export type Urgency = (typeof MESSAGE_URGENCIES)[number];

export const AUTOMATION_KINDS = ["tell-reprompt", "tell-mode", "role-refresh", "obligation-notice", "proof-notice", "context-notice", "blocking_decision", "actionable_warning"] as const;
export type AutomationKind = (typeof AUTOMATION_KINDS)[number];
export interface AutomationReference {
  version: 1;
  workspaceId: string;
  beeId: string;
  kind: "question" | "proof" | "obligation";
  id: string;
  status: "open";
}
export type MailDeliveryClass = "human-followup" | "control" | "bypass" | "ordinary";
export function automationDeliveryClass(kind?: AutomationKind): MailDeliveryClass {
  switch (kind) {
    case "tell-reprompt": return "human-followup";
    case "tell-mode": case "role-refresh": case "context-notice": return "control";
    case "blocking_decision": case "actionable_warning": return "bypass";
    case "obligation-notice": case "proof-notice": case undefined: return "ordinary";
  }
}
export interface MailBatchingPolicy {
  beeId: string;
  enabled: boolean;
  updatedAt: number | null;
}
export interface MailBatch {
  droppedAt?: number;
  resolution?: { action: "resend_anyway" | "drop"; key: string; generation: number; at: number };
  id: string;
  beeId: string;
  memberIds: number[];
  cutoff: number;
  policyRevision: number;
  frozenAt: number;
  releaseReason: "window-close" | "idle" | "max-age";
  deliveredAt: number | null;
  deliveredGeneration: number | null;
}

export interface HumanChatProvenance {
  version: 1;
  authorityId: string;
  admissionId: string;
  receivedAt: number;
}

export interface HumanFirstPolicy {
  beeId: string;
  enabled: boolean;
  updatedAt: number | null;
  lastHumanReceivedAt: number | null;
}

export interface HumanChatAdmission {
  version: 1;
  authorityId: string;
  admissionId: string;
  beeId: string;
  bodySha256: string;
  idempotencyKey: string;
  humanFirst?: boolean;
}

export interface HumanChatReceipt extends HumanChatAdmission {
  messageId: number;
}

export interface MessageRow {
  automationReference?: AutomationReference;
  automationKind?: AutomationKind;
  automationRef?: string;
  mailBatchId?: string;
  humanChat?: HumanChatProvenance;
  queueOrder?: number;
  replacesMessageId?: number;
  deliveryConfirmation?: DeliveryConfirmation;
  deliveryFallback?: DeliveryFallback;
  deliveryHold?: DeliveryHold;
  phoneInput?: PhoneInput;
  renderedBody?: string;
  id: number;
  beeId: string;
  sender: string;
  body: string;
  /**
   * Q2 — the reserved tier column, kept for compat; its ROLE is superseded by
   * `urgency` (the amendment resolved what the tiers meant). NOT consulted by
   * ordering or delivery logic.
   */
  priority: number;
  /** v8 — delivery urgency; governs eligibility, never FIFO order (see MESSAGE_URGENCIES). */
  urgency: Urgency;
  enqueuedAt: number;
  deliveredAt: number | null;
  deliveredGeneration: number | null;
  senderKind?: SenderKind;
}

export const SENDER_KINDS = ["human", "automation"] as const;
export type SenderKind = (typeof SENDER_KINDS)[number];

/** Bee ids are routing identities carried across every RPC and audit surface. */
export const MAX_BEE_ID_BYTES = 256;

/** Default and hard maximum for one node-wide mail history page. */
export const MAIL_HISTORY_DEFAULT_LIMIT = 100;
export const MAIL_HISTORY_MAX_LIMIT = 250;
/** Per-message UTF-8 preview bounds written into the send-time projection. */
export const MAIL_HISTORY_BODY_PREVIEW_BYTES = 16 * 1024;
export const MAIL_HISTORY_SENDER_PREVIEW_BYTES = 1024;
/** Sum of returned preview bodies per page. */
export const MAIL_HISTORY_PAGE_BODY_BUDGET_BYTES = 1024 * 1024;
/** Sum of individually encoded message objects per page, excluding small result framing. */
export const MAIL_HISTORY_PAGE_JSON_BUDGET_BYTES = 2 * 1024 * 1024;

export const MAIL_CANCELLATION_REASONS = ["requested", "bee_deleted"] as const;
export type MailCancellationReason = (typeof MAIL_CANCELLATION_REASONS)[number];

/** Typed admission path for mailbox traffic; consumers must not sniff bodies. */
export const MAIL_ORIGINS = ["mail.send", "spawn.prompt", "legacy.unknown", "handoff.seed", "action.dispatch", "auth.resume", "quota.resume"] as const;
export type MailOrigin = (typeof MAIL_ORIGINS)[number];

/**
 * The durable outcome of one accepted send. A discriminated union prevents a
 * consumer from observing contradictory queued/delivered/canceled fields.
 */
export type MailHistoryLifecycle =
  | { state: "queued" }
  | { state: "replaced"; replacedAt: number; replacementMessageId: number }
  | { state: "delivered"; deliveredAt: number; deliveredGeneration: number }
  | { state: "canceled"; canceledAt: number; reason: MailCancellationReason };

/** One accepted send reconstructed from typed mail audit events, never a raw audit row. */
export interface MailHistoryMessage {
  mailBatchId?: string;
  queueOrder?: number;
  replacesMessageId?: number;
  deliveryConfirmation?: DeliveryConfirmation;
  deliveryFallback?: DeliveryFallback;
  deliveryHold?: DeliveryHold;
  phoneOrigin?: PhoneInput["envelope"];
  /** The `mail.enqueued` audit sequence. `beforeSeq` pages against this value. */
  seq: number;
  messageId: number;
  beeId: string;
  sender: string;
  senderTruncated: boolean;
  /** A bounded prefix of the accepted body. */
  body: string;
  bodyTruncated: boolean;
  priority: number;
  /** Current urgency after folding any `mail.expedited` events. */
  urgency: Urgency;
  enqueuedAt: number;
  /** Timestamp of the latest expedite, or null when urgency was never changed. */
  expeditedAt: number | null;
  lifecycle: MailHistoryLifecycle;
}

export interface MailHistoryParams {
  /** Defaults to 100 and is capped at 250. */
  limit?: number;
  /** Exclusive `MailHistoryMessage.seq` cursor for the next older page. */
  beforeSeq?: number;
  /** Optional result `snapshotSeq` to keep later pages on the same audit snapshot. */
  snapshotSeq?: number;
}

export interface MailHistoryResult {
  /** Newest sends first. */
  messages: MailHistoryMessage[];
  /** Pass as `beforeSeq` for the next older page; null means no older send exists. */
  nextBeforeSeq: number | null;
  /** True exactly when another older page exists at this snapshot. */
  hasMore: boolean;
  /** @deprecated Rolling-compatible alias of `hasMore`. */
  truncated: boolean;
  /** Audit high-water used for stable send selection and lifecycle folding. */
  snapshotSeq: number;
}

export interface MailPendingParams {
  /** Defaults to 100 and is capped at 250. */
  limit?: number;
}

/** One undelivered mailbox row with bounded UTF-8 previews. */
export interface MailPendingMessage {
  queueOrder?: number;
  replacesMessageId?: number;
  deliveryConfirmation?: DeliveryConfirmation;
  deliveryFallback?: DeliveryFallback;
  deliveryHold?: DeliveryHold;
  phoneOrigin?: PhoneInput["envelope"];
  id: number;
  beeId: string;
  origin: MailOrigin;
  sender: string;
  senderTruncated: boolean;
  body: string;
  bodyTruncated: boolean;
  priority: number;
  urgency: Urgency;
  enqueuedAt: number;
}

export interface MailPendingResult {
  /** Undelivered rows in mailbox FIFO order. */
  messages: MailPendingMessage[];
  /** True when row or byte bounds leave additional pending rows undisclosed. */
  hasMore: boolean;
}

export interface CommandRow {
  id: number;
  verb: Verb;
  beeId: string;
  args: Record<string, unknown>;
  targetGeneration: number | null;
  status: CommandStatus;
  attempts: number;
  nextAttemptAt: number;
  enqueuedAt: number;
  finishedAt: number | null;
  failureCause: FailureCause | null;
  /**
   * Caller-supplied dedup key (spec 06 §4.2 one-key rule): UNIQUE when set;
   * re-enqueueing with the same key returns THIS row instead of a new one.
   * Null for internal enqueues (send_wake, loop policy stops).
   */
  idempotencyKey: string | null;
}

export interface AuditRow {
  seq: number;
  ts: number;
  kind: string;
  beeId: string | null;
  payload: Record<string, unknown>;
}

// ---------------------------------------------------------------------------
// v7 — accounts (spec 08): identity rows, limits snapshots, selection cursor
// ---------------------------------------------------------------------------

export const ACCOUNT_STATUSES = ["ok", "auth_needed", "paused"] as const;
export type AccountStatus = (typeof ACCOUNT_STATUSES)[number];

/**
 * Who holds a pause. `operator` is a human/CLI pause, `quota` a usage pause,
 * `lease` an external lease owner (Apiary) identified by `pausedOwner`. An
 * unpause only lifts the caller's own pause unless forced.
 */
export const ACCOUNT_PAUSE_OWNERS = ["operator", "quota", "lease"] as const;
export type AccountPauseOwner = (typeof ACCOUNT_PAUSE_OWNERS)[number];

export interface AccountPause {
  by: AccountPauseOwner;
  /** External owner id (lease id, node, or caller) when `by` is not `operator`; null otherwise. */
  owner: string | null;
}

/**
 * Credential-validation evidence for an account (cohort-0 F2): a credential
 * FILE existing is not health. Closed vocabulary, derived — never stored:
 *  - `absent`: no primary credential in the account's vault or home.
 *  - `unverified`: a credential file exists but no validation evidence was
 *    ever recorded (typical after an explicit importExisting account.add).
 *  - `verified`: a completed login/capture or a readable limits probe proved
 *    the credential once worked (a LATER failure shows as status
 *    `auth_needed`, which outranks this for rendering).
 */
export const CREDENTIAL_HEALTHS = ["absent", "unverified", "verified"] as const;
export type CredentialHealth = (typeof CREDENTIAL_HEALTHS)[number];

/**
 * Why a limits snapshot is unreadable. Keep this closed so clients never infer
 * from prose. `refresh_deferred` means the stored token is past expiry but a
 * live runtime owns the rotating refresh chain (HIVE-2), so the daemon stood
 * down; no sign-in is needed and clients must not render it as an auth failure.
 */
export const ACCOUNT_LIMITS_UNREADABLE_REASONS = [
  "unsupported",
  "auth_expired",
  "auth_failed",
  "provider_error",
  "timeout",
  "refresh_deferred",
] as const;
export type AccountLimitsUnreadableReason = (typeof ACCOUNT_LIMITS_UNREADABLE_REASONS)[number];

/** Secret-free central-credential state per account; only the node owning the account may rotate its chain. */
export interface AccountCredentialAuthority {
  authorityInstanceId?: string;
  account: string;
  /**
   * `login_required` is terminal: the provider definitively refused the
   * refresh token, so only a new login recovers the account. `uncertain` is
   * transient: a refresh outcome is unknown and a retry is scheduled.
   */
  phase: (typeof ACCOUNT_CREDENTIAL_PHASES)[number];
  generation: number;
  expiresAt: number | null;
  operationKey: string | null;
  /** When the refresh token itself stops working (the login's hard lifetime); null = the provider never said. */
  refreshTokenExpiresAt: number | null;
  /** The last refresh attempt that did not succeed; null after a success. */
  failure: CredentialRefreshFailure | null;
  updatedAt: number;
  handoff?: { handoffId: string; nodeId: string; since: number; state: CredentialHandoffRecord["state"] };
}

export type AccountCredentialAuthorityStatus =
  | { supported: false }
  | { supported: true; phase: "native"; generation: null; expiresAt: null }
  | (AccountCredentialAuthority & { supported: true });

export const ACCOUNT_CREDENTIAL_PHASES = ["enrolling", "ready", "refreshing", "uncertain", "login_required", "disabling", "disabling_uncertain", "disabled", "handing_off", "adopting"] as const;

/**
 * How a refresh attempt ended without a token. `rejected`: the provider
 * definitively refused the refresh token. `retryable`: the request was not
 * processed, so the token is unconsumed. `unknown_outcome`: the request may
 * have been processed and the token may be consumed.
 */
export const CREDENTIAL_REFRESH_FAILURE_OUTCOMES = ["rejected", "retryable", "unknown_outcome"] as const;
export type CredentialRefreshFailureOutcome = (typeof CREDENTIAL_REFRESH_FAILURE_OUTCOMES)[number];

/** Secret-free: status, an allowlisted OAuth error code and a sanitized description. Never token content. */
export interface CredentialRefreshFailure {
  outcome: CredentialRefreshFailureOutcome;
  httpStatus: number | null;
  error: string | null;
  description: string | null;
  at: number;
  /** Consecutive attempts that did not succeed. */
  attempts: number;
  /** Earliest next attempt; null when no retry will run (`rejected`). */
  retryAt: number | null;
}

/** A provider login identity: the WHO. One account = one run-home. */
export interface AccountLeaseEnrolment {
  id: string;
  at: number;
  liveRuntimeCoveragePending: number;
}

export interface AccountLeaseOrigin {
  fencesForwarded?: boolean;
  authorityGenerationFloor?: number;
  legacyAuthorityInstanceId?: string;
  legacyAuthorityGenerationFloor?: number;
  retiredAuthorityInstanceIds?: string[];
  authorityInstanceId?: string;
  viaNodeId?: string;
  enrolment?: AccountLeaseEnrolment;
  installedFiles?: string[];
  generation?: number;
  materialPublished?: boolean;
  revokedAt: number | null;
  adoptedAt: number | null;
  shareId: string;
  authorityNodeId: string;
  epoch: number;
  expiresAt: number | null;
}

export interface AccountRow {
  source: "local" | "leased";
  leasedFrom: AccountLeaseOrigin | { kind: "unknown" } | null;
  /** `<harness>-<label>` (safe-named, lower-cased). */
  id: string;
  harness: string;
  /** The account's run-home (`~/.hive/homes/<id>` by default); every bee on the account shares it. */
  homePath: string;
  label: string;
  status: AccountStatus;
  /** Why the status last changed (the evidence `setAccountStatus` was given); null = never recorded. */
  statusReason: string | null;
  /** When the provider login itself ends (the refresh token's hard lifetime); null = unknown. */
  refreshTokenExpiresAt: number | null;
  /** Operator hint added to the selector's effective weekly load (0 = none). */
  penalty: number;
  weeklyCeiling: number | null;
  lastLoginAt: number | null;
  /** Last rate-limit exhaustion evidence (rotation cool-off); null = never. */
  exhaustedAt: number | null;
  /** Who paused the account; null unless `status` is `paused`. */
  pausedBy: AccountPauseOwner | null;
  /** External owner id of the pause (lease id / node); null for operator pauses. */
  pausedOwner: string | null;
  pausedAt: number | null;
  native: boolean;
  /** The credential share this row belongs to: minted on the authority at its first grant, carried by every lease of it; null until then. */
  shareId: string | null;
  /** The share's authority epoch on this row (genesis 1; raised by a take-over); null until the share exists. */
  shareEpoch: number | null;
  /** v66: which verified personal bees may load this login's claude.ai cloud connectors. Always `off` for leased and non-Claude accounts. */
  claudeAiConnectors: ClaudeAiConnectorsScope;
  addedAt: number;
  updatedAt: number;
}

export const CLAUDE_AI_CONNECTORS_SCOPES = ["off", "champions", "personal"] as const;
export type ClaudeAiConnectorsScope = (typeof CLAUDE_AI_CONNECTORS_SCOPES)[number];

export const CLAUDE_CONNECTORS_PURPOSES = ["champion", "personal_chat", "worker"] as const;
export type ClaudeConnectorsPurpose = (typeof CLAUDE_CONNECTORS_PURPOSES)[number];

/** `claude.connectors.v1`: what the trusted kernel attests about a bee. */
export interface ClaudeConnectorsAttestation {
  purpose: ClaudeConnectorsPurpose;
  personalHome: boolean;
  homeEpoch: string | null;
}

/**
 * v66: the stored grant, bound to the bee and the harness it was attested for.
 * `identities` pins each account's login (an opaque fingerprint) the first time
 * the grant runs on it; a different login under the same account id loses the grant.
 */
export interface ClaudeConnectorsGrant extends ClaudeConnectorsAttestation {
  beeId: string;
  executor: string;
  identities: Record<string, string>;
  attestedAt: number;
}

export const CLAUDE_AI_CONNECTORS_REASONS = ["allowed", "off_account", "off_leased", "off_shared_home", "off_worker", "off_unattested", "off_explicit", "not_claude"] as const;
export type ClaudeAiConnectorsReason = (typeof CLAUDE_AI_CONNECTORS_REASONS)[number];

export interface ClaudeAiConnectorsView {
  allowed: boolean;
  reason: ClaudeAiConnectorsReason;
  pending: boolean;
}

/**
 * The latest limits snapshot per account. `readable=false` = the fetch
 * failed (`error` says why); percentages are the provider's used% per
 * window; `*ResetsAt` epoch ms; `*Minutes` the window length (pace).
 */
export interface AccountLimitsRow {
  account: string;
  fetchedAt: number;
  readable: boolean;
  /** Null for readable rows; otherwise the typed class clients render. */
  unreadableReason: AccountLimitsUnreadableReason | null;
  error: string | null;
  plan: string | null;
  fiveHourPct: number | null;
  fiveHourResetsAt: number | null;
  fiveHourMinutes: number | null;
  weeklyPct: number | null;
  weeklyResetsAt: number | null;
  weeklyMinutes: number | null;
  fableWeeklyPct: number | null;
  fableResetsAt: number | null;
  fableMinutes: number | null;
  /** Provider-authored display buckets that do not fit the routing windows. */
  displayWindows: AccountLimitsDisplayWindow[];
  /** Earned Codex rate-limit resets. Null means the provider did not expose the feature. */
  rateLimitResetCredits: RateLimitResetCredits | null;
}

export interface RateLimitResetCredit {
  id: string;
  resetType: string;
  status: string;
  grantedAt: number;
  expiresAt: number | null;
  title: string | null;
  description: string | null;
}

export interface RateLimitResetCredits {
  /** Authoritative even when the provider caps or omits detail rows. */
  availableCount: number;
  /** Null means only the count is known; [] means details were fetched and none are available. */
  credits: RateLimitResetCredit[] | null;
}

/** A named provider quota shown to operators but not used as a routing primitive. */
export interface AccountLimitsDisplayWindow {
  key: string;
  label: string;
  usedPercent: number;
  resetsAt: number | null;
  windowMinutes: number | null;
}

/** Per-harness near-tie rotation cursor. */
export interface SelectionCursorRow {
  harness: string;
  lastAccountId: string;
  updatedAt: number;
}

export const ACCOUNT_ADMISSION_OPERATIONS = ["spawn", "swap", "fork", "handoff"] as const;
export type AccountAdmissionOperation = (typeof ACCOUNT_ADMISSION_OPERATIONS)[number];

/** Durable start hold. It stops counting once a newer target generation exists. */
export interface AccountAdmissionReservationRow {
  id: string;
  requestKey: string;
  scope: string;
  account: string;
  /** Account owning generations at or below the reconciliation fence. */
  sourceAccount: string | null;
  operation: AccountAdmissionOperation;
  units: number;
  beeId: string | null;
  reconcileAfterGeneration: number;
  receipt: Record<string, unknown>;
  createdAt: number;
  expiresAt: number;
  /** Target owner acknowledged that its mutation committed. */
  confirmedAt: number | null;
  releasedAt: number | null;
}

// ---------------------------------------------------------------------------
// v33 — turns cut off by an authentication failure, and their continuation
// ---------------------------------------------------------------------------

/**
 * `open`: waiting for the account's credential. `restored`: a validated
 * credential arrived; the continuation is owed. `resumed`: the continuation
 * mail is enqueued. `completed`: a later turn succeeded after the
 * continuation. `cancelled`: the operator stopped or archived the bee.
 * `superseded`: something else moved the bee on (a later successful turn, or
 * the continuation itself failed authentication and a new row replaced it).
 */
export const AUTH_INTERRUPTION_STATES = ["open", "restored", "resumed", "completed", "cancelled", "superseded"] as const;
export type AuthInterruptionState = (typeof AUTH_INTERRUPTION_STATES)[number];

/** States that still owe or await something; at most one such row per bee. */
export const AUTH_INTERRUPTION_LIVE_STATES: readonly AuthInterruptionState[] = ["open", "restored", "resumed"];

/** Whether the provider served any of the interrupted turn. `unknown` is never treated as `none`. */
export const AUTH_TURN_PROGRESS = ["none", "some", "unknown"] as const;
export type AuthTurnProgress = (typeof AUTH_TURN_PROGRESS)[number];

export const AUTH_RESTORE_SOURCES = ["login", "capture", "refresh", "limits_probe", "credentials_restored", "account_swap"] as const;
export type AuthRestoreSource = (typeof AUTH_RESTORE_SOURCES)[number];

/** `redeliver`: the original mail again, because none of its turn ran. `continue`: one short continue message. */
export const AUTH_CONTINUATION_KINDS = ["redeliver", "continue", "revive"] as const;
export type AuthContinuationKind = (typeof AUTH_CONTINUATION_KINDS)[number];

export const AUTH_SETTLE_REASONS = ["stopped_by_user", "archived", "turn_succeeded", "auth_failed_again", "auth_recovery_expired", "auth_recovery_cancelled"] as const;
export type AuthSettleReason = (typeof AUTH_SETTLE_REASONS)[number];

export const AUTH_RESUME_SENDER = "hive:auth-resume";

/** Settled rows are a receipt, not state; they are dropped after this long. */
export const AUTH_INTERRUPTION_RETENTION_MS = 90 * 24 * 3_600_000;

/** Revision of an account whose credential cannot be read; equal to itself, so it never looks like a change. */
export const AUTH_CREDENTIAL_UNREADABLE = "unreadable";

export const AUTH_CONTINUE_BODY = "[Hive] An authentication failure cut off your last turn. The account's credential works again. "
  + "Continue the work from where it stopped, and answer any message that got no reply. Do not repeat steps that already finished.";

export interface AuthInterruptionRow {
  deathRecovery?: AuthDeathRecovery;
  id: number;
  beeId: string;
  /** The node-local account whose credential must work again. Follows the bee across a swap. */
  account: string;
  /** The runtime generation whose turn was cut off. */
  generation: number;
  /** Mailbox ids delivered into the interrupted turn(s), oldest first. */
  messageIds: number[];
  turnProgress: AuthTurnProgress;
  /** Revision of the account's credential when the failure was recorded. */
  credentialRevision: string;
  detail: string;
  interruptedAt: number;
  state: AuthInterruptionState;
  /** A continuation at this revision already failed authentication; only a different revision resumes again. */
  blockedRevision: string | null;
  restoredRevision: string | null;
  restoredBy: AuthRestoreSource | null;
  restoredAt: number | null;
  continuationKind: AuthContinuationKind | null;
  continuationMessageIds: number[];
  settledAt: number | null;
  settleReason: AuthSettleReason | null;
}

// ---------------------------------------------------------------------------
// v14 — automatic-naming usage (operational telemetry, not replay state)
// ---------------------------------------------------------------------------

export const NAMING_USAGE_STATUSES = ["succeeded", "failed"] as const;
export type NamingUsageStatus = (typeof NAMING_USAGE_STATUSES)[number];

/** One immutable title-generator attempt. Monetary values are integer nano-USD. */
export interface NamingUsageRow {
  id: number;
  /** Soft reference retained after a bee is deleted; null for unscoped/manual calls. */
  beeId: string | null;
  backend: string;
  provider: string;
  model: string;
  status: NamingUsageStatus;
  latencyMs: number;
  inputTokens: number | null;
  cachedInputTokens: number | null;
  cacheWriteInputTokens: number | null;
  outputTokens: number | null;
  reasoningTokens: number | null;
  totalTokens: number | null;
  inputRateNanoUsd: number | null;
  cachedInputRateNanoUsd: number | null;
  cacheWriteRateNanoUsd: number | null;
  outputRateNanoUsd: number | null;
  /** Null when the configured model has no known price. */
  estimatedCostNanoUsd: number | null;
  responseId: string | null;
  requestId: string | null;
  error: string | null;
  recordedAt: number;
}

export interface NamingUsageModelSummary {
  backend: string;
  provider: string;
  model: string;
  requests: number;
  succeeded: number;
  failed: number;
  pricedRequests: number;
  unpricedRequests: number;
  estimatedCostNanoUsd: number;
  inputTokens: number;
  cachedInputTokens: number;
  cacheWriteInputTokens: number;
  outputTokens: number;
  reasoningTokens: number;
  averageLatencyMs: number | null;
  lastRecordedAt: number | null;
}

/** All-time aggregate returned by `naming.usage`; rows remain in SQLite. */
export interface NamingUsageSummary {
  requests: number;
  succeeded: number;
  failed: number;
  pricedRequests: number;
  unpricedRequests: number;
  estimatedCostNanoUsd: number;
  inputTokens: number;
  cachedInputTokens: number;
  cacheWriteInputTokens: number;
  outputTokens: number;
  reasoningTokens: number;
  averageLatencyMs: number | null;
  firstRecordedAt: number | null;
  lastRecordedAt: number | null;
  byModel: NamingUsageModelSummary[];
}

// ---------------------------------------------------------------------------
// v6 — questions (a bee asks the operator) and seals (a bee's structured record)
// ---------------------------------------------------------------------------

export const QUESTION_STATUSES = ["open", "answered", "withdrawn", "dismissed"] as const;
export type QuestionStatus = (typeof QUESTION_STATUSES)[number];

export interface QuestionRow {
  id: string;
  beeId: string;
  /** The runtime generation that asked (null when the bee had no runtime row — never in practice). */
  generation: number | null;
  text: string;
  /** Suggested answers, when the bee offered a closed set; null = free-form. */
  options: string[] | null;
  status: QuestionStatus;
  withdrawalReason: string | null;
  withdrawnAt: number | null;
  dismissedAt: number | null;
  dismissedBy: "rpc" | null;
  dismissalMessageId: number | null;
  answer: string | null;
  askedAt: number;
  answeredAt: number | null;
  answeredBy: string | null;
  /** The mailbox message the answer was delivered to the bee as. */
  deliveryMessageId: number | null;
}

export interface SealRow {
  id: string;
  beeId: string;
  /** The runtime generation that sealed. */
  generation: number | null;
  title: string;
  body: string;
  /** Free-form references (branches, commits, urls, paths). */
  refs: string[];
  createdAt: number;
}

// ---------------------------------------------------------------------------
// v11 — agent task lists (shared micro-task backlog; mailbox is the delivery path)
// ---------------------------------------------------------------------------

export const TASK_STATUSES = ["pending", "queued", "in-progress", "done", "blocked", "cancelled"] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];

export const TASK_ORIGIN_KINDS = ["user", "self", "bee"] as const;
export type TaskOriginKind = (typeof TASK_ORIGIN_KINDS)[number];

export const TASK_TRANSITION_ACTIONS = ["start", "done", "block", "cancel"] as const;
export type TaskTransitionAction = (typeof TASK_TRANSITION_ACTIONS)[number];

/**
 * One micro-task. Bee lists are `bee:<beeId>` (cascade with the bee); shared
 * lists are `shared:<name>` with `beeId` null. Feeding a task sends one
 * mailbox message (urgency idle) and records it on `mailboxMessageId`.
 */
export interface TaskRow {
  id: string;
  list: string;
  beeId: string | null;
  title: string;
  body: string | null;
  /** Opaque structured payload (`{kind, ...}`); stored verbatim. */
  context: Record<string, unknown> | null;
  originKind: TaskOriginKind;
  originSender: string;
  auto: boolean;
  status: TaskStatus;
  claimedBy: string | null;
  order: number;
  questId: string | null;
  mailboxMessageId: number | null;
  fedAt: number | null;
  stalledAt: number | null;
  blockedReason: string | null;
  createdAt: number;
  updatedAt: number;
  closedAt: number | null;
}

/** Per-bee auto-supply config. Missing row = off / limit 5 / feeds 0 / not paused. */
export interface TaskSupplyRow {
  beeId: string;
  on: boolean;
  limit: number;
  feeds: number;
  paused: boolean;
}

/** B8 — the derived read model. Computed, never stored. */
export const ACCOUNT_PIN_SCOPES = ["project", "champion"] as const;
export type AccountPinScope = (typeof ACCOUNT_PIN_SCOPES)[number];

export interface AccountPin {
  scope: AccountPinScope;
  id: string;
  harness: string;
  account: string;
  setAt: number;
}

export interface BeeAccountPin {
  scope: AccountPinScope;
  id: string;
  account: string;
}

export interface BeeTurnStop {
  reason: import("./quota.ts").TurnStopReason;
  stopReason: string | null;
  errorCode: number | null;
  detail: string;
  resetsAt: number | null;
  retryAfterSeconds: number | null;
  account: string | null;
  generation: number;
  at: number;
  held: boolean;
  heldMessageIds: number[];
  recoveryId: string | null;
}

export interface BeeDarkWakeHold {
  code: "mac_dark_wake";
  message: string;
  since: number;
  heldMessageIds: number[];
}

export interface BeeView extends Partial<HumanOutputFacts> {
  deliveryConfirmations?: DeliveryConfirmation[];
  darkWakeHold?: BeeDarkWakeHold;
  threadWriterLock?: ThreadWriterLockState;
  turnStop?: BeeTurnStop;
  accountPin?: BeeAccountPin;
  accountRequired?: { code: "agy_account_required"; message: string };
  beeId: string;
  exists: boolean;
  lifecycle: Lifecycle | null;
  generation: number | null;
  runtimeState: RuntimeState | null;
  exitCause: ExitCause | null;
  working: boolean;
  waitingForYou: boolean;
  /** Raw output-recency fact; clients compare against their own read cursor. */
  lastOutputAt: number | null;
  reachable: boolean;
  blocked: boolean;
  flags: Flag[];
  /** `claude.connectors.v1`: the next launch's claude.ai connector decision; `view` only. */
  claudeAiConnectors?: ClaudeAiConnectorsView;
}

// ---------------------------------------------------------------------------
// Templates — hive concepts (spec 06 §1.4.1 ownership table).
// "Rows are truth, files are packages": these tables are the registry; the
// package format in packages.ts is the portable artifact.
// ---------------------------------------------------------------------------

/** Scope is data on the row (spec 06 §1.4.1). */
export const SCOPES = ["personal", "team", "repo"] as const;
export type Scope = (typeof SCOPES)[number];

/**
 * Where a row came from. Closed prefixes:
 *   `api`               — put through the RPC/CLI verbs
 *   `package:<path>`    — imported from a package document (path or `rpc`)
 *   `local-config`      — imported from the local config source (~/.hive/*)
 */
export type RowSource = "api" | "local-config" | `package:${string}`;

/** Where a template-spawned bee runs: caller's cwd, or a fixed absolute path. */
export const CWD_POLICIES = ["caller", "fixed"] as const;
export type CwdPolicy = (typeof CWD_POLICIES)[number];

export interface TemplateRow {
  id: string;
  name: string;
  scope: Scope;
  source: RowSource;
  description: string | null;
  /** Agent key (old system: `bee`) — resolved against the node's agent table at spawn. */
  agent: string;
  /** Substrate default; null = node default. */
  substrate: string | null;
  /** Model / effort defaults handed to the harness adapter; null = harness default. */
  model: string | null;
  effort: string | null;
  /** Extra harness CLI args, pass-through. */
  args: string[];
  /** The task instruction the spawned bee receives. */
  prompt: string;
  /** Custom preamble text (null = the node's default preamble when enabled). */
  preamble: string | null;
  /** false = spawn with no preamble at all (old system: `preamble: false`). */
  preambleEnabled: boolean;
  cwdPolicy: CwdPolicy;
  /** Absolute path when cwdPolicy = fixed; null otherwise. */
  cwd: string | null;
  env: Record<string, string>;
  /** Credential/account selector (old system field, kept faithful; null = default). */
  account: string | null;
  /** Skip-permissions mode for the harness (old system: `yolo`). */
  yolo: boolean;
  tags: string[];
  createdAt: number;
  updatedAt: number;
}

export interface ChampionRow {
  id: string;
  name: string;
  agent: string;
  home: string;
  templateId: string | null;
  model: string | null;
  effort: string | null;
  currentBeeId: string | null;
  createdAt: number;
  updatedAt: number;
  archivedAt: number | null;
  epoch: number;
  fencedAt: number | null;
}

/** H7: an MCP gateway Apiary registered through `gateway.register`; Honeybee writes its file. */
export interface GatewayRow {
  name: string;
  url: string;
  /** Opaque until C6 defines the per-bee token issuer contract; echoed in the gateway file. */
  tokenIssuer: string | null;
  principal: string;
  registeredAt: number;
  updatedAt: number;
}

/** H7: the one content-hashed skill tree installed into every Honeybee-owned home. */
export type RuntimeJournalEvent = "installed" | "pruned" | "activated" | "rollback";
export const RUNTIME_JOURNAL_EVENTS: readonly RuntimeJournalEvent[] = ["installed", "pruned", "activated", "rollback"];

export interface RuntimeJournalEntry {
  seq: number;
  at: number;
  event: RuntimeJournalEvent;
  sha: string;
  by: string;
  detail: Record<string, unknown>;
}

/** One live runtime as the old daemon recorded it before handing over. */
export interface RuntimeHandoverRuntime {
  beeId: string;
  generation: number;
  pid: number;
  pidStartedAt: number;
  birth: string | null;
  state: RuntimeState;
  substrate: string;
}

export interface RuntimeHandoverMissing {
  beeId: string;
  generation: number;
  state: RuntimeState | null;
  reason: "not_adopted" | "stopped" | "generation_moved" | "deleted";
}

/** What the successor daemon found at boot, compared with the census. */
export interface RuntimeHandoverResult {
  at: number;
  bootPid: number;
  runningSha: string | null;
  expected: number;
  adopted: number;
  degraded: number;
  missing: RuntimeHandoverMissing[];
  reverted: boolean;
}

/** meta.handover: the census an activation wrote, and the boot comparison once the successor ran. */
export interface RuntimeHandover {
  fromSha: string | null;
  toSha: string;
  fromPid: number;
  at: number;
  runtimes: RuntimeHandoverRuntime[];
  result: RuntimeHandoverResult | null;
}

export interface SkillTreeRow {
  digest: string;
  files: number;
  bytes: number;
  principal: string;
  installedAt: number;
}

export interface ChampionHomeObjectRow {
  id: string;
  championId: string;
  ref: string;
  bytes: number;
  size: number;
  files: number;
  skipped: number;
  closedAt: number;
  epoch: number;
}

export interface BeeResumeBundleRow {
  id: string;
  beeId: string;
  generation: number;
  harness: string;
  providerSessionId: string;
  cwd: string;
  stateKey: string | null;
  scope: string | null;
  ref: string;
  digest: string;
  keyId: string;
  bytes: number;
  size: number;
  files: number;
  closedAt: number;
  epoch: number;
}

export interface BeeEpochRow {
  beeId: string;
  epoch: number;
  fencedAt: number | null;
}

/** Deterministic full-store snapshot (audit excluded); comparison target for replay. */
export interface StateDump {
  tells?: BeeTellRow[];
  reactions?: BeeReactionRow[];
  mailBatchingPolicies?: MailBatchingPolicy[];
  mailBatches?: MailBatch[];
  humanFirstPolicies?: HumanFirstPolicy[];
  humanChatAdmissions?: HumanChatReceipt[];
  deliveryConfirmationIntents?: DeliveryConfirmationIntent[];
  deliveryConfirmationDecisions?: DeliveryConfirmationDecision[];
  deliveryHolds?: MultilineDeliveryRow[];
  threadOperations: ThreadOperationRow[];
  bees: BeeRow[];
  runtimes: RuntimeRow[];
  flags: FlagRow[];
  mailbox: MessageRow[];
  commands: CommandRow[];
  templates: TemplateRow[];
  champions?: ChampionRow[];
  /** v6 */
  questions: QuestionRow[];
  seals: SealRow[];
  /** v7 */
  accounts: AccountRow[];
  accountLimits: AccountLimitsRow[];
  selectionCursors: SelectionCursorRow[];
  /** v28 — durable automatic-account admission holds and decision receipts. */
  accountAdmissions: AccountAdmissionReservationRow[];
  /** v33 — turns cut off by an auth failure and their continuation receipts. */
  authInterruptions: AuthInterruptionRow[];
  quotaRecoveries: QuotaRecoveryRow[];
  /** v11 */
  tasks: TaskRow[];
  taskSupply: TaskSupplyRow[];
  /** v16 */
  loginFlows: LoginFlowRow[];
  /** v21 */
  cells: CellRow[];
  beeMoves: BeeMoveRow[];
  cellOps: CellOpRow[];
  /** v23 */
  beeHandoffs: BeeHandoffRow[];
  transcriptSegments: TranscriptSegmentRow[];
  /** v24 — action views (the token never leaves the store) + per-bee queues. */
  actions: ActionView[];
  actionQueues: ActionQueueView[];
}

// ---------------------------------------------------------------------------
// v21 — Cell registry + same-node Cell→checkout move
// ---------------------------------------------------------------------------

export const LOCAL_REPO_OBJECT_FORMATS = ["sha1", "sha256"] as const;
export type LocalRepoObjectFormat = (typeof LOCAL_REPO_OBJECT_FORMATS)[number];

export interface LocalRepoIdentity {
  version: 1;
  gitCommonDirRealpath: string;
  objectFormat: LocalRepoObjectFormat;
}

/**
 * Cell allocation states (v22, widened v31):
 *  - `active`: the bee's cwd; provisioned on disk (or about to be).
 *  - `retained`: the bee moved to a regular checkout; the Cell is kept for recovery.
 *  - `evicted`: disk reclaimed by retention while the bee keeps the allocation
 *    (row, id, cwd); the next runtime start re-provisions in place at `evictedHead`.
 *  - `removing` / `removed`: gone; `bees.cell_id` is cleared on `removed`.
 */
export const CELL_STATES = ["active", "retained", "evicted", "removing", "removed"] as const;
export type CellState = (typeof CELL_STATES)[number];

export interface CellRow {
  id: string;
  sourceBeeId: string;
  state: CellState;
  repository: LocalRepoIdentity;
  originRepo: string;
  sha: string;
  wrapper: string;
  spaceName: string;
  spaceDir: string;
  sandbox: boolean | null;
  createdAt: number;
  retainedAt: number | null;
  removedAt: number | null;
  /** v31 — when retention reclaimed the Cell directory; null unless `evicted`. */
  evictedAt: number | null;
  /** v31 — the Cell HEAD at eviction (always reachable from the origin): revive re-provisions here. */
  evictedHead: string | null;
  parkedAt: number | null;
  wipSha: string | null;
  wipTree: string | null;
  wipPushedAt: number | null;
  wipConfirmedAt: number | null;
  /** When the Cell's work was saved as a local bundle (eviction); null when none is on disk for it. */
  workBundleAt: number | null;
  /** The bundle's working-tree commit; null when the work was commits only. */
  workBundleSha: string | null;
  workBundleBytes: number | null;
  /** Why retention holds this Cell, when it does (`work_over_cap`, `work_unbundleable`, `work_bundle_failed`); null otherwise. */
  holdReason: string | null;
  holdDetail: CellHoldDetail | null;
}

export interface CellHoldDetail {
  capturedBytes: number | null;
  maxBytes: number | null;
  largest: Array<{ path: string; bytes: number }>;
  message: string | null;
  at: number;
}

export const START_VOLUME_ROLES = ["data", "sockets", "scratch", "hostTmp", "cells"] as const;
export type StartVolumeRole = (typeof START_VOLUME_ROLES)[number];
export type StartFloorMetric = "bytes" | "inodes";

export interface NodeVolumeFacts {
  roles: StartVolumeRole[];
  path: string;
  totalBytes: number;
  freeBytes: number;
  totalInodes: number | null;
  freeInodes: number | null;
  floorBytes: number | null;
  floorInodes: number | null;
  below: StartFloorMetric | null;
}

export interface StartFloorDetail {
  role: StartVolumeRole;
  path: string;
  metric: StartFloorMetric;
  free: number;
  floor: number;
}

export interface BeeFlagDetail {
  flag: Flag;
  detail: string;
  setAt: number;
  resetsAt: number | null;
  startFloor?: StartFloorDetail;
  code?: "agy_account_required";
}

export interface NodeCapacity {
  schema: 1;
  checkedAt: number;
  cells: {
    root: string;
    totalBytes: number;
    freeBytes: number;
    freeInodes?: number | null;
    floorBytes: number | null;
    targetBytes: number | null;
    belowFloor: boolean;
    floorUnmet: boolean;
    cellCount: number;
    wipBlockedCells?: number;
    liveCells: number;
    cellBytes: number | null;
  };
  volumes?: NodeVolumeFacts[];
  resourceBlocked: {
    blocked: boolean;
    since: number | null;
    reason: "start_floor" | "disk_floor" | "wip_unconfirmed" | null;
    detail?: StartFloorDetail | null;
  };
  admission: { newCells: "accept" | "refuse"; enforce: boolean; newSessions?: "accept" | "refuse" };
  transcriptObjects?: { root: string; objects: number; bytes: number; orphansSwept: number; measuredAt: number } | null;
}

export const BEE_MOVE_PHASES = ["stopping", "placing", "starting", "complete", "failed"] as const;
export type BeeMovePhase = (typeof BEE_MOVE_PHASES)[number];

/** Closed graph. Terminal phases have no outbound edge. */
export const BEE_MOVE_TRANSITIONS: Readonly<Record<BeeMovePhase, readonly BeeMovePhase[]>> = {
  stopping: ["placing", "failed"],
  placing: ["starting", "failed"],
  starting: ["complete", "failed"],
  complete: [],
  failed: [],
};

export const BEE_MOVE_FAILURE_STAGES = ["validate", "stop", "start", "context"] as const;
export type BeeMoveFailureStage = (typeof BEE_MOVE_FAILURE_STAGES)[number];

export interface BeeMoveFailure {
  stage: BeeMoveFailureStage;
  code: string;
  detail: string;
}

export interface BeePlacement {
  version: number;
  mode: "cell" | "checkout";
  substrate: "cell" | "hsr";
  cwd: string;
}

/** Locked RPC/mirror view. Apiary materializes exactly these keys. */
export interface BeeMoveView {
  id: string;
  beeId: string;
  phase: BeeMovePhase;
  sourceGeneration: number;
  from: BeePlacement;
  to: BeePlacement;
  retainedCellId: string;
  failure: BeeMoveFailure | null;
}

/** Store/dump/audit row. Projected to BeeMoveView at RPC/mirror boundaries. */
export interface BeeMoveRow extends BeeMoveView {
  idempotencyKey: string;
  requestHash: string;
  stopCommandKey: string;
  reviveCommandKey: string;
  instructionsPending: boolean;
  instructionsApplied: boolean;
  createdAt: number;
  /** Destination HEAD captured at admission; used to revalidate before placement. */
  observedHead: string;
}

export const CELL_OP_KINDS = ["exec", "remove"] as const;
export type CellOpKind = (typeof CELL_OP_KINDS)[number];

export const CELL_OP_STATUSES = ["queued", "running", "done", "failed", "outcome_unknown"] as const;
export type CellOpStatus = (typeof CELL_OP_STATUSES)[number];

export interface CellOpRow {
  id: string;
  cellId: string;
  kind: CellOpKind;
  idempotencyKey: string;
  requestHash: string;
  status: CellOpStatus;
  argv: string[] | null;
  cwd: string | null;
  timeoutMs: number | null;
  pid: number | null;
  pidStartedAt: number | null;
  exitCode: number | null;
  stdout: string;
  stderr: string;
  truncated: boolean;
  failure: string | null;
  createdAt: number;
  updatedAt: number;
}

// ---------------------------------------------------------------------------
// v23 — durable session handoff (same-family context reset or cross-family
// model change) + transcript segments
// ---------------------------------------------------------------------------

/**
 * One contiguous run of a bee's session log written by ONE harness under ONE
 * provider thread. A bee starts with segment 0 (its spawn harness); every
 * handoff closes the open segment at the source generation and opens the
 * next one with the target harness and a fresh log file. Apiary rebuilds the
 * full conversation by parsing each segment's `path` with that segment's
 * `harness`, in `ordinal` order. Derived transcript data, never lifecycle.
 */
export interface TranscriptSegmentRow {
  id: string;
  beeId: string;
  /** 0-based, dense, stable ordering within the bee. */
  ordinal: number;
  /** The harness that wrote this segment (the bee's agent at the time). */
  harness: string;
  /** Provider thread/session id the segment's runtimes reported; null until known. */
  providerSessionId: string | null;
  /** First runtime generation that logged into this segment. */
  fromGeneration: number;
  /** Last generation of the segment; null while the segment is open. */
  toGeneration: number | null;
  /** Session log file (outside the DB); null when the driver keeps no log. */
  path: string | null;
  /** The handoff that opened this segment; null for segment 0. */
  handoffId: string | null;
  createdAt: number;
  closedAt: number | null;
}

export interface TranscriptSegmentObjectRow {
  id: string;
  beeId: string;
  ordinal: number;
  firstLine: number;
  lastLine: number;
  byteStart: number;
  byteEnd: number;
  harness: string;
  rawRef: string;
  rawSize: number;
  rawBytes: number;
  projectedRef: string;
  projectedSize: number;
  projectedBytes: number;
  projectionVersion: number;
  digest: string;
  closedAt: number;
  epoch: string | null;
  path: string;
  logSegmentId: string | null;
}

export type TranscriptSegmentReadyReason = "turn_ended" | "exited" | "boot" | "manual";

export interface TranscriptSegmentCursorRow {
  beeId: string;
  path: string;
  lineNo: number;
  byteOffset: number;
  epoch: string | null;
  projectorCheckpoint: unknown | null;
  /** v63 — the bee's token tally through this cursor; null = unknown. */
  tokenTally: TokenTally | null;
  updatedAt: number;
}

export const BEE_HANDOFF_PHASES = ["stopping", "summarizing", "starting", "complete", "failed"] as const;
export type BeeHandoffPhase = (typeof BEE_HANDOFF_PHASES)[number];

/** Closed graph. Terminal phases have no outbound edge. */
export const BEE_HANDOFF_TRANSITIONS: Readonly<Record<BeeHandoffPhase, readonly BeeHandoffPhase[]>> = {
  stopping: ["summarizing", "failed"],
  summarizing: ["starting", "complete", "failed"],
  starting: ["complete", "failed"],
  complete: [],
  failed: [],
};

export const BEE_HANDOFF_FAILURE_STAGES = ["validate", "stop", "context", "switch", "start"] as const;
export type BeeHandoffFailureStage = (typeof BEE_HANDOFF_FAILURE_STAGES)[number];

export interface BeeHandoffFailure {
  stage: BeeHandoffFailureStage;
  code: string;
  detail: string;
}

/** When the source runtime is quiesced: at its next idle point, or immediately. */
export const BEE_HANDOFF_STOP_AT = ["idle", "now"] as const;
export type BeeHandoffStopAt = (typeof BEE_HANDOFF_STOP_AT)[number];

/** Whether the handoff wakes the target runtime immediately or waits for the next message. */
export const BEE_HANDOFF_WAKES = ["now", "on_mail"] as const;
export type BeeHandoffWake = (typeof BEE_HANDOFF_WAKES)[number];

/** Whether the handoff enqueues an extractive handoff.seed context row or starts clean. */
export const BEE_HANDOFF_SEEDS = ["extractive", "none"] as const;
export type BeeHandoffSeed = (typeof BEE_HANDOFF_SEEDS)[number];

/** One readable transcript turn carried into the context artifact. */
export interface HandoffContextTurn {
  role: "user" | "assistant" | "tool" | "system";
  text: string;
}

/**
 * The persisted context artifact a handoff seeds the fresh provider thread
 * with. Built OFF the RPC path after the source is quiesced, from durable
 * facts (mailbox, seals, tasks, questions) plus a bounded read of the
 * source transcript. `summarizer` names how it was built; `extractive` is the
 * deterministic built-in.
 */
export interface HandoffContext {
  version: 1;
  summarizer: string;
  generatedAt: number;
  /** The originating task: the first operator/human message (spawn prompt) or the title. */
  task: string | null;
  /** The operator's handoff instruction, verbatim. */
  instruction: string | null;
  constraints: string[];
  decisions: string[];
  completedWork: string[];
  outstandingWork: string[];
  /** Bounded tail of readable turns from the source transcript. */
  recentTurns: HandoffContextTurn[];
  /** Champion MEMORY.md verbatim (bounded), when present. */
  memory?: string | null;
  /** Latest provider compaction summary verbatim (bounded), when present. */
  compactSummary?: string | null;
  transcript: {
    /** Every segment before the handoff (ordinal order); the new segment is not part of the artifact. */
    segments: Array<Pick<TranscriptSegmentRow, "id" | "ordinal" | "harness" | "providerSessionId" | "path" | "fromGeneration" | "toGeneration">>;
    /** Whether the transcript read was truncated to its tail. */
    truncated: boolean;
  };
  mailbox: {
    /** Delivered messages whose bodies are part of the source transcript (summarized). */
    summarizedMessageIds: number[];
    /** Undelivered messages at the switch: they stay queued and follow the seed. */
    queuedMessageIds: number[];
  };
}

export interface BeeHandoffSide {
  agent: string;
  args: string[] | null;
  account: string | null;
}

/** Locked RPC/mirror view. Apiary materializes exactly these keys. */
export interface BeeHandoffView {
  id: string;
  beeId: string;
  phase: BeeHandoffPhase;
  /** The generation quiesced at the boundary. */
  sourceGeneration: number;
  /** The first generation on the target harness; null until the switch. */
  targetGeneration: number | null;
  from: BeeHandoffSide & { providerSessionId: string | null; segmentId: string };
  to: BeeHandoffSide & { segmentId: string | null };
  instruction: string | null;
  stopAt: BeeHandoffStopAt;
  /** The mailbox row carrying the context seed (delivered first on the target); null until the switch. */
  seedMessageId: number | null;
  context: HandoffContext | null;
  failure: BeeHandoffFailure | null;
  createdAt: number;
  updatedAt: number;
}

/** Store/dump/audit row. Projected to BeeHandoffView at RPC/mirror boundaries. */
export interface BeeHandoffRow extends BeeHandoffView {
  idempotencyKey: string;
  requestHash: string;
  stopCommandKey: string;
  reviveCommandKey: string;
  /** Whether the source runtime was live at admission (recovery revives it on a pre-switch failure). */
  sourceWasLive: boolean;
  /** Per-bee env the switch installs (the target account's home env layered over the bee's own). */
  targetEnv: Record<string, string>;
  /** Session log file the target segment writes to. */
  targetSessionLogPath: string | null;
  /** Whether the switch revives immediately (`now`) or completes stopped until the next message (`on_mail`). */
  wake: BeeHandoffWake;
  /** Whether the switch inserts an extractive `handoff.seed` row (`extractive`) or starts without one (`none`). */
  seed: BeeHandoffSeed;
}

// ---------------------------------------------------------------------------
// v24 — durable per-bee action queue (Apiary Ctrl+X sequences). One action is
// one unit of work; the queue is the bee's ad hoc ordered sequence. Action
// state is separate from bee lifecycle, runtime state and mailbox delivery:
// delivering the instruction (or a turn ending) never completes an action —
// only an authenticated structured report or an authoritative operation
// receipt does.
// ---------------------------------------------------------------------------

/**
 * Who executes an action. `agent`: the bee itself, instructed through the
 * mailbox, reporting through `action.report`. `cell.capture`: Honeybee's Cell
 * landing owner (the `cell.capture` receipt). `lifecycle.archive`: the bee's
 * lifecycle command queue. `external`: an executor outside Honeybee (Apiary's
 * GitHub/git operations) that claims the attempt and reports its receipt.
 */
export const ACTION_EXECUTORS = ["agent", "cell.capture", "lifecycle.archive", "external"] as const;
export type ActionExecutor = (typeof ACTION_EXECUTORS)[number];

export const ACTION_STATUSES = ["queued", "running", "waiting", "succeeded", "failed", "cancelled"] as const;
export type ActionStatus = (typeof ACTION_STATUSES)[number];

/**
 * Closed graph. `succeeded` and `cancelled` are final. `failed` has three
 * operator exits and nothing else leaves it: `queued` (`action.retry`, a new
 * attempt), `succeeded` (only `action.complete` on an agent action, the
 * operator overriding the reported failure) and `cancelled` (`action.cancel`,
 * removing it from the lane).
 */
export const ACTION_TRANSITIONS: Readonly<Record<ActionStatus, readonly ActionStatus[]>> = {
  // queued → succeeded: a structured operation whose effect already holds settles at dispatch (e.g. archive of an archived bee).
  queued: ["running", "waiting", "succeeded", "failed", "cancelled"],
  running: ["waiting", "succeeded", "failed", "cancelled"],
  waiting: ["running", "succeeded", "failed", "cancelled", "queued"],
  succeeded: [],
  failed: ["queued", "succeeded", "cancelled"],
  cancelled: [],
};

/**
 * Why a released action is not progressing. `input`: the agent asked a
 * question (the linked `questions` row is open). `executor`: the executor
 * that owns this kind is not available / has not claimed the attempt.
 * `uncertain`: the attempt's effect may or may not have happened; nothing
 * downstream runs until the owner reconciles it or an operator retries.
 */
export const ACTION_WAITING_REASONS = ["input", "executor", "uncertain"] as const;
export type ActionWaitingReason = (typeof ACTION_WAITING_REASONS)[number];

/** Why a queued action has not been released (derived, never stored). */
export const ACTION_HOLD_REASONS = ["paused", "predecessor_active", "predecessor_failed", "lane_busy"] as const;
export type ActionHoldReason = (typeof ACTION_HOLD_REASONS)[number];

/** How an attempt ended (attempt history; the action row carries the current one). */
export const ACTION_ATTEMPT_OUTCOMES = ["succeeded", "failed", "cancelled", "uncertain", "superseded"] as const;
export type ActionAttemptOutcome = (typeof ACTION_ATTEMPT_OUTCOMES)[number];

export interface ActionOutputSpec {
  name: string;
  required: boolean;
  /** Regex source the reported value must match (strings only); null = any string. */
  pattern: string | null;
  description: string;
}

export interface ActionInputSpec {
  name: string;
  required: boolean;
  description: string;
}

/**
 * A reusable, versioned action definition. Built-ins are code constants
 * (`BUILTIN_ACTION_DEFINITIONS`); a queued instance snapshots the definition
 * it was accepted with, so a later definition change never retargets queued
 * work.
 */
export interface ActionDefinition {
  kind: string;
  version: number;
  executor: ActionExecutor;
  title: string;
  description: string;
  inputs: ActionInputSpec[];
  outputs: ActionOutputSpec[];
  /** Agent executor: the instruction body (before the report footer). Null for structured executors. */
  instruction: string | null;
}

/** A reference to a predecessor's output, allowed as any top-level input value. */
export interface ActionOutputRef {
  $ref: { action: string; output: string };
}

export interface ActionDispatch {
  attempt: number;
  dispatchedAt: number;
  /** Runtime generation current at dispatch (agent: the generation the instruction was enqueued under). */
  generation: number | null;
  /** agent: the mailbox row carrying the instruction. */
  messageId: number | null;
  deliveredAt: number | null;
  deliveredGeneration: number | null;
  /** lifecycle.archive: the command idempotency key; cell.capture: the capture op id. */
  operationKey: string | null;
  /** external: the executor name that claimed the attempt; null until claimed. */
  claimedBy: string | null;
  claimedAt: number | null;
  /** cell.capture: the Cell HEAD observed right before the capture ran (recovery probe target). */
  expectedHead: string | null;
  /**
   * agent: when the one reminder for this attempt was mailed (origin
   * `action.dispatch`, marker `[Hive action] Reminder`); null until then.
   * A reminder is never completion.
   */
  nudgedAt: number | null;
}

export interface ActionProgress {
  note: string;
  at: number;
  attempt: number;
}

export interface ActionResult {
  outputs: Record<string, unknown>;
  /** The owner's receipt verbatim (cell.capture report, archive command id, executor receipt). */
  receipt: Record<string, unknown> | null;
  detail: string | null;
  /** True when the outcome was established by recovery/reconciliation rather than a live report. */
  reconciled: boolean;
  attempt: number;
  at: number;
}

export interface ActionFailure {
  code: string;
  detail: string;
  retryable: boolean;
  attempt: number;
  at: number;
}

export interface ActionAttemptRecord {
  attempt: number;
  dispatchedAt: number | null;
  generation: number | null;
  messageId: number | null;
  deliveredAt: number | null;
  claimedBy: string | null;
  operationKey: string | null;
  outcome: ActionAttemptOutcome | null;
  finishedAt: number | null;
}

export interface ActionHold {
  reason: ActionHoldReason;
  /** The predecessor blocking this action (predecessor_* reasons). */
  actionId: string | null;
  actionStatus: ActionStatus | null;
}

/** Which controls apply right now (derived, so Apiary never guesses). */
export interface ActionControls {
  /** Cancel without force: queued, failed, an undelivered agent instruction, an unclaimed external offer. */
  cancel: boolean;
  /** Cancel is only allowed with `force` (effects may already be under way). */
  forceCancel: boolean;
  retry: boolean;
  /** Retry is only allowed with `force` (the last attempt's outcome is uncertain). */
  forceRetry: boolean;
  reorder: boolean;
  /** `action.complete`: the operator may settle the agent attempt as succeeded (running, waiting on input, or failed). */
  complete: boolean;
}

/** Locked RPC/mirror view. Apiary materializes exactly these keys. Never carries the attempt token. */
export interface ActionView {
  id: string;
  beeId: string;
  /** Dense-ish per-bee ordering; reorder rewrites the queued subset. */
  position: number;
  /** Client correlation handle echoed from the enqueue request. */
  clientRef: string | null;
  kind: string;
  definitionVersion: number;
  executor: ActionExecutor;
  title: string;
  definition: ActionDefinition;
  /** Raw inputs as accepted (may contain `$ref` values). */
  inputs: Record<string, unknown>;
  /** Inputs with every `$ref` resolved at the latest dispatch; null before the first dispatch. */
  resolvedInputs: Record<string, unknown> | null;
  status: ActionStatus;
  waitingReason: ActionWaitingReason | null;
  /** Free-text detail for the waiting reason (e.g. which executor is missing). */
  waitingDetail: string | null;
  hold: ActionHold | null;
  /** Current attempt number; 0 before the first dispatch. */
  attempt: number;
  dispatch: ActionDispatch | null;
  progress: ActionProgress | null;
  /** The open/answered question raised by the current attempt. */
  questionId: string | null;
  result: ActionResult | null;
  failure: ActionFailure | null;
  /** Earlier attempts (the current one is described by `dispatch`/`result`/`failure`). */
  attempts: ActionAttemptRecord[];
  controls: ActionControls;
  createdAt: number;
  updatedAt: number;
  finishedAt: number | null;
}

/** Store row. Projected to ActionView at RPC/mirror boundaries (token dropped, hold/controls derived). */
export interface ActionRow extends Omit<ActionView, "hold" | "controls"> {
  /** The idempotency key of the accepting enqueue request. */
  enqueueKey: string;
  /** Capability the current attempt's reporter must present; rotated per attempt; null when idle. */
  attemptToken: string | null;
}

export interface ActionQueueView {
  beeId: string;
  paused: boolean;
  pausedAt: number | null;
  /** The one running/waiting action in the bee's execution lane, if any. */
  activeActionId: string | null;
  counts: Record<ActionStatus, number>;
  createdAt: number;
  updatedAt: number;
}

/** Store row for the per-bee queue. `nextPosition` orders concurrent appends deterministically. */
export interface ActionQueueRow extends ActionQueueView {
  nextPosition: number;
}

/** The receipt of one accepted enqueue request (idempotency memory for `action.enqueue`). */
export interface ActionEnqueueRow {
  idempotencyKey: string;
  requestHash: string;
  beeId: string;
  actionIds: string[];
  createdAt: number;
}

// ---------------------------------------------------------------------------
// Errors — all core errors derive from CoreError so callers can distinguish
// contract violations (throw) from bugs.
// ---------------------------------------------------------------------------

export class CoreError extends Error {
  constructor(message: string) {
    super(message);
    this.name = new.target.name;
  }
}

export class BeeNotFoundError extends CoreError {
  constructor(beeId: string) {
    super(`bee not found: ${beeId} (never existed, or deleted)`);
  }
}

export class IllegalTransitionError extends CoreError {}

export class UnknownFlagError extends CoreError {
  constructor(flag: string) {
    super(`unknown flag: ${flag} — the flag list is closed (${FLAGS.join(", ")})`);
  }
}

export class UnknownVerbError extends CoreError {
  constructor(verb: string) {
    super(`unknown verb: ${verb} — the verb list is closed (${VERBS.join(", ")})`);
  }
}

/** v8 — send() with an urgency outside the closed list throws (mirrors UnknownFlagError). */
export class UnknownUrgencyError extends CoreError {
  constructor(urgency: string) {
    super(`unknown urgency: ${urgency} — the urgency list is closed (${MESSAGE_URGENCIES.join(", ")})`);
  }
}

export class UnknownFailureCauseError extends CoreError {
  constructor(cause: string) {
    super(`unknown failure cause: ${cause} — must be one of the closed flag list (${FLAGS.join(", ")})`);
  }
}

export class SecondWriterError extends CoreError {
  constructor(path: string, inner: unknown) {
    super(
      `core store at ${path} is already held by another writer (B9 single-writer); ` +
        `underlying: ${inner instanceof Error ? inner.message : String(inner)}`,
    );
  }
}

export class CommandProtocolError extends CoreError {}

/**
 * The store file is stamped with a schema version this code cannot open:
 * `schema_newer` = the store's min_reader_schema is above this build (refuse, never guess);
 * `schema_migration_required` = an older version with no migration path in
 * this code (no silent bumps — migrations are explicit, spec 06 §6).
 */
export class SchemaVersionError extends CoreError {
  readonly kind: "schema_newer" | "schema_migration_required";

  constructor(kind: "schema_newer" | "schema_migration_required", message: string) {
    super(message);
    this.kind = kind;
  }
}

export class TranscriptSegmentOrdinalError extends CoreError {
  constructor(beeId: string, expected: number, got: number) {
    super(`transcript segment objects for ${beeId} must be dense: expected ordinal ${expected}, got ${got}`);
  }
}

export class TemplateNotFoundError extends CoreError {
  constructor(id: string) {
    super(`template not found: ${id}`);
  }
}

/** A put/import would leave two rows with the same (scope, name) — names are unique per scope. */
export class NameConflictError extends CoreError {}

export class TemplateEnvWipeError extends CoreError {
  constructor(id: string) {
    super(
      `template ${id}: refusing to replace this template's env with an empty one; to clear all env, delete the template and create it again`,
    );
  }
}

export class QuestionNotFoundError extends CoreError {
  constructor(id: string) {
    super(`question not found: ${id}`);
  }
}

/** Answering a question that is no longer open (already answered). */
export class QuestionNotOpenError extends CoreError {}
export class QuestionDismissedError extends CoreError {
  constructor() { super("This question was dismissed without an answer."); }
}
export class QuestionNotOwnerError extends CoreError {}
export class QuestionAlreadyAnsweredError extends CoreError {}
export class QuestionWithdrawnError extends CoreError {
  readonly withdrawalReason: string;
  constructor(withdrawalReason: string) {
    super(`This question was withdrawn: ${withdrawalReason}`);
    this.withdrawalReason = withdrawalReason;
  }
}

export class SealNotFoundError extends CoreError {
  constructor(id: string) {
    super(`seal not found: ${id}`);
  }
}

export class TaskNotFoundError extends CoreError {
  constructor(id: string) {
    super(`task not found: ${id}`);
  }
}

/** A package document (or a local config file) failed validation. */
export class PackageError extends CoreError {}

/** v7 — account lookups. */
export class AccountNotFoundError extends CoreError {
  constructor(id: string) {
    super(`account not found: ${id}`);
  }
}

/** v7/v28 — `account.remove` while bees or admission claims still reference the account. */
export class AccountReferencedError extends CoreError {
  readonly beeIds: string[];
  readonly claimIds: string[];

  constructor(id: string, beeIds: string[], claimIds: string[] = []) {
    const references = [
      ...(beeIds.length > 0 ? [`${beeIds.length} bee(s): ${beeIds.join(", ")}`] : []),
      ...(claimIds.length > 0 ? [`${claimIds.length} admission claim(s): ${claimIds.join(", ")}`] : []),
    ].join("; ");
    const remedy = claimIds.length === 0
      ? "swap or delete them first"
      : beeIds.length === 0
      ? "release or expire the claims first"
      : "swap/delete the bees and release/expire the claims first";
    super(`account ${id} is referenced by ${references} — ${remedy}`);
    this.beeIds = beeIds;
    this.claimIds = claimIds;
  }
}

/** v21 — `bee.move` expected placementVersion/cellId does not match the bee. */
export class StalePlacementError extends CoreError {
  constructor(message: string) {
    super(message);
  }
}

/** v21 — bee already has an incomplete move. */
export class MoveInProgressError extends CoreError {
  readonly moveId: string;

  constructor(moveId: string) {
    super(`bee already has an in-flight move ${moveId}`);
    this.moveId = moveId;
  }
}

/** v21 — same idempotency key, different canonical request hash. */
export class IdempotencyConflictError extends CoreError {
  constructor(message = "idempotency key already bound to a different request") {
    super(message);
  }
}

/** v21 — cells registry lookup. */
export class CellNotFoundError extends CoreError {
  constructor(cellId: string) {
    super(`cell not found: ${cellId}`);
  }
}

/** v21 — harness cannot continue the same conversation in a new cwd. */
export class ContinuationUnsupportedError extends CoreError {
  constructor(message: string) {
    super(message);
  }
}

/** v23 — `bee.handoff` expected.generation does not match the bee's current generation. */
export class StaleGenerationError extends CoreError {
  constructor(message: string) {
    super(message);
  }
}

/** v23 — bee already has an incomplete handoff. */
export class HandoffInProgressError extends CoreError {
  readonly handoffId: string;

  constructor(handoffId: string) {
    super(`bee already has an in-flight handoff ${handoffId}`);
    this.handoffId = handoffId;
  }
}

/** v23 — handoff lookup. */
export class HandoffNotFoundError extends CoreError {
  constructor(id: string) {
    super(`handoff not found: ${id}`);
  }
}

/** v24 — action lookup. */
export class ActionNotFoundError extends CoreError {
  constructor(id: string) {
    super(`action not found: ${id}`);
  }
}

/** v24 — the action's status does not permit the requested control/report. */
export class ActionRefusedError extends CoreError {}

/** v24 — a reorder would leave an output reference pointing forward, or omits/adds queued ids. */
export class ActionReorderInvalidError extends CoreError {}

/** v24 — a report names an attempt older than the action's current one. */
export class ActionStaleAttemptError extends CoreError {}

/** v24 — the reporter is not the assigned bee/executor or presents the wrong attempt token. */
export class ActionUnauthorizedError extends CoreError {}

/** v24 — enqueue named a kind/version that no definition provides. */
export class ActionKindUnknownError extends CoreError {
  constructor(kind: string, version: number | null) {
    super(`unknown action kind: ${kind}${version === null ? "" : `@${version}`}`);
  }
}

/** v24 — `action.claim` on an attempt already claimed by another executor. */
export class ActionClaimedError extends CoreError {}

export interface CredentialHandoffIdentity { nodeId: string; deviceKey: string }
export interface CredentialHandoffBinding {
  handoffId: string;
  sourceAccount: string;
  harness: string;
  generation: number;
  epoch: number;
  from: CredentialHandoffIdentity;
  to: CredentialHandoffIdentity;
  sourceKey: string;
  materialDigest: string;
  since: number;
  prepareBy: number;
  claimId: string | null;
  targetAccount: string | null;
  targetKey: string | null;
  retainedGeneration?: number;
  retainedUnusableCount?: number;
  recoveryEpoch?: number;
  /** H6: the source row's credential share, carried so the new authority keeps granting under the same share id. */
  shareId?: string;
}
export interface CredentialHandoffReceipt {
  kind: "export" | "prepared" | "commit" | "adopted" | "aborted" | "stand_down" | "operator_takeover" | "operator_taken_down" | "operator_refused" | "retained_discard_request" | "retained_discard_settlement";
  binding: CredentialHandoffBinding;
  signature: string;
}
export interface CredentialHandoffRecord {
  handoffId: string;
  role: "source" | "destination";
  account: string;
  state: "exported" | "preparing" | "prepared" | "committed" | "adopting" | "adopted" | "failed" | "aborted" | "confirmed" | "stood_down";
  binding: CredentialHandoffBinding;
  receipt: CredentialHandoffReceipt | null;
  peerReceipt?: CredentialHandoffReceipt;
  adoptionRecovery?: {
    retainedGeneration: number;
    retainedUnusableCount: number;
    transportGeneration?: number;
    discardReceipt?: CredentialHandoffReceipt;
    sourceSettlement?: CredentialHandoffReceipt;
    discardPending?: boolean;
    discarded?: boolean;
  };
  releasePeer?: {
    roster: { orgId: string; genesis: string; heads: string[]; version: string; authorNodeId: string; authorCounter: number; members: string[] };
    requiredEpoch: number;
    mode: "prepared_abort" | "committed_refresh" | "destination_void" | "destination_holder" | "destination_recovery" | "source_recovery" | "destination_retained_refresh";
    outcome: "pending" | "restored" | "login_required" | "uncertain" | "retained_unusable";
    cleanupPending: boolean;
    retryable?: boolean;
    nativeRecovery?: boolean;
    earlyRotationPending?: boolean;
    transportGeneration?: number;
    retainedGeneration?: number;
    retainedUnusableCount?: number;
    failureReason?: "retained_unusable_limit";
    discardRetainedChain?: boolean;
  };
  scrubbed?: boolean;
  generation: number | null;
  expiresAt: number | null;
}

export interface CredentialHandoffActiveLane {
  kind: string;
  handoffId: string;
}
export interface CredentialHandoffLocalFact {
  handoffId: string;
  role: CredentialHandoffRecord["role"];
  state: CredentialHandoffRecord["state"] | "unknown";
  durableState?: CredentialHandoffRecord["state"];
  error?: "credential_handoff_unsupported";
  account: string;
  peerNodeId: string;
  confirmed: boolean;
  scrubbed: boolean;
  cleanupPending: boolean;
  activeLane: CredentialHandoffActiveLane | null;
}
export interface CredentialHandoffLocalSnapshot {
  handoffs: CredentialHandoffLocalFact[];
  identityReplacing: boolean;
  reconciled: boolean;
}

export type LimitsObserverPath =
  | {kind: "direct"; holderExpiresAtMs: number}
  | {kind: "peer"; shareId: string; epoch: number; holderExpiresAtMs: number}
  | {kind: "one_hop"; viaNodeId: string; shareId: string; epoch: number; observerExpiresAtMs: number; viaExpiresAtMs: number};
export interface LimitsObserverProvenance {
  observerNodeId: string;
  currentHolder: true;
  path: LimitsObserverPath;
}
export interface AccountObservationMetadata {
  lastLocal: {limits: AccountLimitsRow; source: string | null} | null;
  provenance: LimitsObserverProvenance | null;
  source: string | null;
  highWatermarkMs: number;
}

export interface AccountQuotaProbeCadence {
  account: string;
  lastProbeAt: number;
  nextProbeAt: number;
  delayMs: number;
  evidence: string;
}
export type QuotaRecoveryReasonDetail = "operation_in_progress" | "unavailable" | "credential_login_required" | "lease_needs_operator" | "paused";

export interface QuotaRecoveryRow {
  sourceWindowUsedPercent?: number | null;
  sourceWindowObservedAt?: number | null;
  trigger: "provider_limit" | "proactive";
  id: string;
  beeId: string;
  sourceGeneration: number;
  observationCursor: number | null;
  sourceId: string | null;
  accountLabel: string | null;
  sourceAccount: string | null;
  eventIds: string[];
  messageIds: number[];
  progress: "none" | "some" | "unknown";
  interrupted: boolean;
  controlFence: number;
  placement: { agent: string; cwd: string; cellId: string | null };
  quota: import("./quota.ts").QuotaBoundary | null;
  admission?: { fetchedAt: number; maxProjectedPercent: number; candidateAccountIds?: string[] | null };
  resetHints: Partial<Record<import("./quota.ts").QuotaBoundary["window"], number>>;
  state: "waiting" | "rotating" | "resumed" | "cancelled";
  attempt: number;
  targetAccount: string | null;
  successorGeneration: number | null;
  claimId: string | null;
  reservationId: string | null;
  commandId: number | null;
  continuationKind: "replay" | "continue" | "none" | null;
  freshSession?: boolean;
  continuationMessageIds: number[];
  continuationHistory: Array<{ generation: number; messageIds: number[]; kind: "replay" | "continue" }>;
  retryAt: number | null;
  reason: string | null;
  reasonDetail?: QuotaRecoveryReasonDetail | null;
  createdAt: number;
  updatedAt: number;
}

export class DeliveryNotHeldError extends CoreError {}
