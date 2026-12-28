import { StoreBackupError, backupStore, backupStoreOnline, type OnlineBackupOptions, type StoreBackupResult } from "./storeBackup.ts";
import { STORE_RETENTION, auditRetention, type StoreRetentionSlice } from "./storeRetention.ts";
import { HUMAN_OUTPUT_SQL, HUMAN_OUTPUT_FACT_COLUMNS, HUMAN_OUTPUT_FACT_JOIN, HumanOutputLedger, humanOutputFacts, type BeeTellParams, type BeeReactParams, type HumanOutputMode, type BeeTellRow, type BeeReactionRow } from "./humanOutput.ts";
import { readMailBatchPage, renderMailBatch } from "./mailBatch.ts";
import { automationDeliveryClass, type AutomationKind, type AutomationReference, type BeeDarkWakeHold, type MailBatch, type MailBatchingPolicy } from "./types.ts";
import type { HumanChatAdmission, HumanChatProvenance, HumanChatReceipt, HumanFirstPolicy } from "./types.ts";
import { HUMAN_FIRST_SQL, MAIL_BATCHING_SQL } from "./schema.ts";
import { createHash } from "node:crypto";
import { DELIVERY_CONFIRMATION_SQL, publicDeliveryConfirmation, readDeliveryConfirmations } from "./deliveryConfirmation.ts";
import { DELIVERY_CONFIRMATION_MAX_WIRE_BYTES, DELIVERY_CONFIRMATION_AUDIT_RESERVE_BYTES, deliveryConfirmationIntentFits, MAX_DELIVERY_CONFIRMATION_BYTES, type NeverWrittenDeliveryHoldReason, DELIVERY_CONFIRMATION_REASONS, type DeliveryConfirmation, type DeliveryHoldCounts, type DeliveryConfirmationIntent, type KnownDeliveryConfirmationIntent, type PrepareDeliveryConfirmationIntent, type PrepareUnknownDeliveryConfirmationIntent, type DeliveryConfirmationReason, type ResolveDeliveryConfirmation, type DeliveryConfirmationResolution, type DeliveryConfirmationDecision } from "./deliveryConfirmationTypes.ts";
import { DeliveryNotHeldError, THREAD_WRITER_LOCKED_AUTO_RETRY_WINDOW_MS, THREAD_WRITER_LOCKED_RETRYING_DETAIL, THREAD_WRITER_LOCKED_RETRY_MAX_MS, THREAD_WRITER_LOCKED_RETRY_MIN_MS, THREAD_WRITER_LOCKED_STOPPED_DETAIL, THREAD_WRITER_LOCKED_STOP_REASON, formatThreadWriterLockedDetail, isThreadWriterLockedDetail, threadWriterLockState, threadWriterLockedStoppedDetail, type ThreadWriterLockHolderDetail } from "./types.ts";
import type { TranscriptSegmentReadyReason } from "./types.ts";
import { CLAUDE_AI_CONNECTORS_REASONS, CLAUDE_AI_CONNECTORS_SCOPES, CLAUDE_CONNECTORS_PURPOSES, type ClaudeAiConnectorsReason, type ClaudeAiConnectorsScope, type ClaudeConnectorsGrant } from "./types.ts";
import type { Lifecycle, QuotaRecoveryRow, QuotaRecoveryReasonDetail } from "./types.ts";
import { QUOTA_RECOVERIES_TABLE_SQL } from "./schema.ts";
import { automaticQuotaRecovery, quotaRecoveryMatches, type QuotaObservedEvent } from "./quota.ts";
import { MULTILINE_UNSUPPORTED_DETAILS, MULTILINE_DELIVERY_SQL, MULTILINE_UNKNOWN_SQL, advanceMultilineUnsupported, deliveryHold, publicDeliveryFallback, readMultilineDelivery, readDeliveryFallback, type DeliveryFallback, type DeliveryHoldReceipt, type MultilineDeliveryRow } from "./multilineDelivery.ts";
import { ExecutionStarts, type ExecutionStart, type ExecutionRuntimeHooks } from "./executionStart.ts";
import {installRuntimeProcessIdentity, processIdentityValue, readRuntimeProcessIdentity, type RuntimeIdentityHooks, type RuntimeProcessIdentity} from "./runtimeProcessIdentity.ts";
import { PHONE_PROVENANCE_SQL } from "./schema.ts";
import { type PhoneInput, type PhoneOperationOrigin, type PhoneOriginRequest, type PhoneSource, parsePhoneOrigin, phoneDigest, renderPhoneInput, forwardPhoneOrigin } from "./phoneOrigin.ts";
import { readAccountLease, accountLeaseUnknown, knownAccountLease, effectiveClaudeAiConnectors } from "./accountLease.ts";
import { ExecutionLedger, ExecutionFenceError, executionRequest, type ExecutionRequest } from "./executionFence.ts";
import { EffectKeyError, EffectLedger, type EffectVerb, type EffectResolution } from "./effectResolve.ts";
import { currentRpcCaller } from "./rpcAuditContext.ts";
import type { QuestionDismissedEvent } from "./mirror.ts";
import type { AccountObservationMetadata, LimitsObserverProvenance } from "./types.ts";
import { homeEnvFor, isAccountId } from "./accountRecipes.ts";
import { resolve as resolvePath } from "node:path";
import { realpathSync } from "node:fs";

/** Launch credential-home records before this version (unshipped) are treated as unknown. */
const LAUNCH_HOME_RECORD_VERSION = 2;

/** A credential home as compared across launch and removal: symlinks resolved where the path exists. */
function credentialHomeKey(path: string): string {
  try { return realpathSync(resolvePath(path)); } catch { return resolvePath(path); }
}
import type { ReconnectToolsReceipt, ReconnectToolsError } from "./reconnectTools.ts";
import { beeFlagDetail } from "./startFloor.ts";
import type { BeeFlagDetail } from "./types.ts";
import { threadOperationView, type ThreadOperationRow, type ThreadOperationPhase } from "./threadOperation.ts";
import { THREAD_OPERATIONS_TABLE_SQL } from "./schema.ts";
/**
 * The v2 core store — the single serialized write API (B9).
 *
 * One SQLite database per node, WAL journal, EXCLUSIVE locking mode: this process's
 * connection is the only writer (and, under WAL+EXCLUSIVE, the only reader) for the
 * lifetime of the handle. A second `openCoreStore` on the same path fails loudly.
 *
 * Every write is transactional and appends audit rows in the same transaction (test 13:
 * replaying the audit log reproduces the exact table state — see audit.ts).
 */
import type { CredentialHandoffIdentity } from "./types.ts";
import { DatabaseSync } from "node:sqlite";
import { hostname } from "node:os";
import { LoopPacer, runSteps, type Steps } from "./loopPacer.ts";
import { generateKeyPairSync, randomUUID } from "node:crypto";
import { humanRefAuthorityId, signHumanRefReceipt, verifyHumanRefReceipt, type HumanRefIssuer, type HumanRefReceipt, type HumanRefRegistry } from "./humanRefs.ts";
import { TextDecoder, isDeepStrictEqual } from "node:util";
import {
  BeeNotFoundError,
  CommandProtocolError,
  CoreError,
  EXIT_CAUSES,
  FLAGS,
  IllegalTransitionError,
  INBOX_AGENT,
  isInboxAgent,
  RUNTIME_TRANSITIONS,
  RUNTIME_VERBS,
  SecondWriterError,
  MESSAGE_URGENCIES,
  SENDER_KINDS,
  MAIL_HISTORY_BODY_PREVIEW_BYTES,
  MAIL_HISTORY_DEFAULT_LIMIT,
  MAIL_HISTORY_MAX_LIMIT,
  MAIL_HISTORY_PAGE_BODY_BUDGET_BYTES,
  MAIL_HISTORY_PAGE_JSON_BUDGET_BYTES,
  MAIL_HISTORY_SENDER_PREVIEW_BYTES,
  MAIL_CANCELLATION_REASONS,
  MAIL_ORIGINS,
  MAX_BEE_ID_BYTES,
  UnknownFailureCauseError,
  UnknownFlagError,
  UnknownUrgencyError,
  UnknownVerbError,
  VERBS,
  type AccountLimitsDisplayWindow,
  type AccountLimitsRow,
  type AccountLimitsUnreadableReason,
  type AccountAdmissionReservationRow,
  type AccountAdmissionOperation,
  AUTH_INTERRUPTION_LIVE_STATES,
  AUTH_RESUME_SENDER,
  type AuthContinuationKind,
  type AuthInterruptionRow,
  type AuthInterruptionState,
  type AuthRestoreSource,
  type AuthSettleReason,
  type AuthTurnProgress,
  type AccountRow,
  type AccountCredentialAuthority,
  type CredentialHandoffRecord,
  type AccountPause,
  type AccountPauseOwner,
  type CredentialRefreshFailure,
  type AccountStatus,
  type AuditRow,
  type BeeMoveFailure,
  type BeeMovePhase,
  type BeeMoveRow,
  type BeeMoveView,
  type BeeHandoffFailure,
  type BeeHandoffPhase,
  type BeeHandoffRow,
  type BeeHandoffSeed,
  type BeeHandoffStopAt,
  type BeeHandoffView,
  type BeeHandoffWake,
  type HandoffContext,
  type TranscriptSegmentRow,
  type TranscriptSegmentObjectRow,
  type ChampionRow,
  type GatewayRow,
  type SkillTreeRow,
  type RuntimeJournalEntry,
  type RuntimeJournalEvent,
  type RuntimeHandover,
  type RuntimeHandoverRuntime,
  RUNTIME_JOURNAL_EVENTS,
  type ChampionHomeObjectRow,
  type BeeKind,
  type BeeResumeBundleRow,
  type BeeEpochRow,
  type TranscriptSegmentCursorRow,
  TranscriptSegmentOrdinalError,
  HandoffInProgressError,
  HandoffNotFoundError,
  StaleGenerationError,
  BEE_HANDOFF_SEEDS,
  BEE_HANDOFF_STOP_AT,
  BEE_HANDOFF_WAKES,
  ActionClaimedError,
  ActionKindUnknownError,
  ActionNotFoundError,
  ActionRefusedError,
  ActionReorderInvalidError,
  ActionStaleAttemptError,
  ActionUnauthorizedError,
  type ActionAttemptOutcome,
  type ActionAttemptRecord,
  type ActionDefinition,
  type ActionDispatch,
  type ActionEnqueueRow,
  type ActionExecutor,
  type ActionFailure,
  type ActionProgress,
  type ActionQueueRow,
  type ActionQueueView,
  type ActionResult,
  type ActionRow,
  type ActionStatus,
  type ActionView,
  type ActionWaitingReason,
  type BeeRow,
  type SenderKind,
  type TurnTrigger,
  type TurnTriggerSource,
  type BeeView,
  type CellOpKind,
  type CellOpRow,
  type CellOpStatus,
  type CellHoldDetail,
  type CellRow,
  type CellState,
  type CommandRow,
  type ExitCause,
  type FailureCause,
  type Flag,
  type FlagRow,
  type MessageRow,
  type MailCancellationReason,
  type MailHistoryMessage,
  type MailHistoryParams,
  type MailHistoryResult,
  type MailOrigin,
  type MailPendingMessage,
  type MailPendingParams,
  type MailPendingResult,
  NAMING_USAGE_STATUSES,
  type NamingUsageRow,
  type NamingUsageStatus,
  type NamingUsageSummary,
  type QuestionRow,
  type RuntimeRow,
  type RuntimeState,
  type SealRow,
  type SelectionCursorRow,
  type StateDump,
  type TemplateRow,
  type Urgency,
  type Verb,
  ACCOUNT_PAUSE_OWNERS,
  ACCOUNT_STATUSES,
  AccountNotFoundError,
  AccountReferencedError,
  CellNotFoundError,
  IdempotencyConflictError,
  MoveInProgressError,
  NameConflictError,
  StalePlacementError,
  QuestionNotFoundError,
  QuestionNotOpenError,
  QuestionNotOwnerError,
  QuestionAlreadyAnsweredError,
  QuestionWithdrawnError,
  QuestionDismissedError,
  SchemaVersionError,
  SealNotFoundError,
  TaskNotFoundError,
  TemplateEnvWipeError,
  TemplateNotFoundError,
  type TaskRow,
  type TaskStatus,
  type TaskSupplyRow,
  type TaskTransitionAction,
  type ThreadWriterLockState,
} from "./types.ts";
import {
  beeTaskList,
  buildTaskFeedBody,
  CLOSING_TASK_ACTIONS,
  DEFAULT_TASK_SUPPLY_LIMIT,
  defaultTaskSupply,
  evaluateSupplyGate,
  formatTaskList,
  MAX_TASK_TITLE_LENGTH,
  normalizeSupplyLimit,
  ORDER_STEP,
  parseTaskContext,
  parseTaskListRef,
  resolveTaskAuto,
  TASK_ID_PREFIX,
  TASK_SUPPLY_SENDER_NAME,
  TASK_TRANSITIONS,
} from "./tasks.ts";
import { deliveredSenderKind } from "./automation.ts";
import { lastMessageExcerpt } from "./lastMessage.ts";
import { beeTokenTotals, parseBeeTokenTotals, parseTokenTally } from "./tokenTally.ts";
import { ACCOUNT_CREDENTIAL_ATTENTION_TABLE_SQL, QUESTIONS_TABLE_SQL, ACTIONS_TABLE_SQL, AUTH_INTERRUPTIONS_TABLE_SQL, ACCOUNT_ADMISSIONS_TABLE_SQL, ACCOUNT_CREDENTIAL_AUTHORITIES_TABLE_SQL, ACCOUNT_CREDENTIAL_AUTHORITIES_V27_COLUMNS, ACCOUNT_LIMITS_TABLE_SQL, ACCOUNTS_NATIVE_INDEX_SQL, BEES_ADDITIVE_COLUMNS, BEES_ACTIVE_MOVE_INDEX_SQL, BEES_ACTIVE_HANDOFF_INDEX_SQL, BEE_HANDOFFS_ADDITIVE_COLUMNS, BEE_HANDOFFS_TABLE_SQL, TRANSCRIPT_SEGMENTS_TABLE_SQL, TRANSCRIPT_SEGMENT_OBJECTS_SQL, TRANSCRIPT_SEGMENT_CURSOR_ADDITIVE_COLUMNS, CHAMPIONS_SQL, GATEWAYS_SQL, BEE_RESUME_BUNDLES_SQL, MAILBOX_PENDING_METADATA_INDEX_SQL, BEE_MOVES_TABLE_SQL, CELLS_TABLE_SQL, CELLS_V22_COLUMNS, CELLS_ADDITIVE_COLUMNS, CELL_OPS_TABLE_SQL, FLAGS_ADDITIVE_COLUMNS, FLAGS_EXPIRY_INDEX_SQL, HANDLE_INDEX_SQL, IDEMPOTENCY_INDEX_SQL, MAILBOX_ADDITIVE_COLUMNS, MAIL_HISTORY_BEE_INDEX_SQL, MAIL_HISTORY_INDEX_SQL, MAIL_HISTORY_PROJECTION_SQL, RUNTIMES_ADDITIVE_COLUMNS, SCHEMA_SQL, SCHEMA_VERSION, MIN_READER_SCHEMA, ACCOUNTS_CLAUDE_AI_CONNECTORS_DDL, BEE_CLAUDE_CONNECTOR_GRANTS_SQL } from "./schema.ts";
import { beeMoveReviveKey, beeMoveStopKey, beeMoveTransitionLegal, toBeeMoveView } from "./cellMove.ts";
import {
  ACTION_DISPATCH_SENDER,
  ACTION_TERMINAL_STATUSES,
  actionOperationKey,
  actionRefTargets,
  actionTransitionLegal,
  deriveActionControls,
  emptyActionCounts,
  findActionDefinition,
  isActionItemRef,
  isActionOutputRef,
  renderActionInstruction,
  renderActionNudge,
  requestedOutputNames,
  resolveActionInputs,
  toActionQueueView,
  toActionView,
  toActionViews,
  validateActionOutputs,
} from "./actions.ts";
import {
  HANDOFF_SEED_SENDER,
  beeHandoffReviveKey,
  beeHandoffStopKey,
  beeHandoffTransitionLegal,
  handoffFencesSource,
  renderHandoffSeed,
  segmentSessionLogPath,
  toBeeHandoffView,
} from "./handoff.ts";
import {
  LOGIN_FLOW_PHASES,
  isTerminalLoginPhase,
  type LoginFieldDescriptor,
  type LoginFlowError,
  type LoginFlowPatch,
  type LoginFlowPhase,
  type LoginFlowRow,
  type LoginMethodDescriptor,
} from "./loginFlow.ts";
import { deriveBeeView } from "./view.ts";
import { carriesBeeEnvRecord, publicBeeResult } from "./envRedaction.ts";
import {
  fieldsEqual,
  normalizeTemplate,
  stableStringify,
  type NormalizeOptions,
  type TemplateFields,
} from "./registry.ts";

export interface CoreStoreOptions {
  /** Injectable clock (epoch ms) for deterministic tests. */
  now?: () => number;
  /** Injectable randomness (0..1) for deterministic internal IDs in tests. */
  random?: () => number;
  /**
   * B5 bounded retries: attempts allowed before a command settles `failed`.
   * Also the spawn-failure budget: consecutive boot failures per bee before
   * `spawn_failed` is set and wake-driven revives stop. Default 5.
   */
  maxAttempts?: number;
  /**
   * B5 backoff base: next_attempt_at = now + base * 2^(attempts-1). The same
   * table schedules the next wake after a boot failure. Default 30s.
   */
  backoffBaseMs?: number;
  threadWriterLockRetryWindowMs?: number;
  /**
   * Retention bound for the rpc_idempotency table (spec 06 §4.2): the newest N
   * recorded mutation results are kept; the oldest beyond N are evicted on
   * insert. Default 10 000.
   */
  maxRpcIdempotencyRows?: number;
  /**
   * Test-only: keep WAL + EXCLUSIVE (B9 / second-writer) but skip fsync and
   * keep temp/pager in memory. Crash/reopen in the same process still works;
   * an OS crash is allowed to lose the file. Production never sets this.
   */
  ephemeral?: boolean;
  buildIdentity?: string;
  connection?: DatabaseSync;
  upgradeBackupTaken?: boolean;
  testMigrationSteps?: () => Steps<void>;
  asleepMailBatchMsForBee?: (bee: BeeRow) => number | null;
  asleepMailBatchConfigured?: () => boolean;
}

export interface CellRetentionHistory {
  passes: Record<"any" | "scheduled" | "pressure" | "manual", Record<string, unknown> | null>;
  dailyCapAt: number | null;
  evictions: Array<{ seq: number; ts: number }>;
}

export interface CreateBeeInput {
  spawnProvenance?: { callerBeeId: string | null; authority: "bee" | "unattributed" | "registered_service"; peerPid: number | null };
  phoneOperation?: { origin: PhoneOriginRequest; key: string };
  /** Known process identity at spawn time, so a daemon restart mid-boot can re-adopt (WP2 finding). */
  proc?: { pid: number; pidStartedAt: number };
  id?: string;
  name: string;
  agent: string;
  substrate: string;
  cwd: string;
  title?: string;
  tags?: string[];
  sessionLogPath?: string;
  /** v3 — a known harness session/thread id to resume on the first runtime (imports). */
  providerSessionId?: string;
  /** v3 — per-bee env overrides applied over the agent spec at spawn. */
  env?: Record<string, string>;
  /** v3 — provenance marker; null/absent for v2-born bees. */
  importedFrom?: string;
  /** v5 — per-bee harness CLI args layered over the agent spec at spawn; null/absent = none. */
  args?: string[] | null;
  /** v6 — the spawning bee (soft reference); absent = operator/apiary-spawned root. */
  parentId?: string | null;
  /** v21 — `parentId` is owned outside this node; absent = local lineage. */
  parentExternal?: boolean;
  /** v6 — fork provenance: the source bee id. */
  forkedFrom?: string | null;
  /** v6 — one-shot fork seed: the source's provider session id to fork from on the first runtime. */
  forkSeed?: string | null;
  /** v7 — the account this bee runs on (must exist; the daemon resolves `auto` before this). */
  account?: string | null;
  /**
   * v10 — explicit display handle (importers preserving an old pretty id).
   * Absent = the store mints one (`CL.a3f2`: harness prefix + hex, unique
   * per installation). Previously used local aliases cannot be reissued.
   */
  handle?: string;
  /** Trusted import/move only: preserve the original issuer and full reference. */
  humanRef?: string;
  issuingNamespace?: string;
  /** v58 — `champion` only from champion.start; absent = `agent`. */
  kind?: BeeKind;
  /**
   * Creation timestamp override (epoch ms) — importers preserve the original
   * record's creation time. Defaults to the store clock.
   */
  createdAt?: number;
}

export interface ArchivedBeeCursor { archivedAt: number; id: string }
export interface ArchivedBeePage { limit: number; after?: ArchivedBeeCursor }

/** One authoritative, internally consistent bee/read-model row for list RPCs. */
export interface BeeViewRow {
  bee: BeeRow;
  runtime: RuntimeRow | null;
  view: BeeView;
  /** v22 — latest move receipt (in-flight, complete, or failed). Null only when the bee has never moved. */
  move: BeeMoveView | null;
  /** v22 — active or retained Cell; null when none. */
  cell: CellRow | null;
  /** v23 — latest handoff receipt (in-flight, complete, or failed). Null only when the bee has never handed off. */
  handoff: BeeHandoffView | null;
  flagDetails?: BeeFlagDetail[];
}

/** Body-free mailbox facts shared by daemon work and I1 telemetry. */
export type DaemonPendingMessageMeta = Readonly<
  Pick<MessageRow, "id" | "urgency" | "enqueuedAt" | "queueOrder" | "humanChat">
>;

/** Runtime states that can affect daemon policy or delivery work. */
export type DaemonLiveRuntimeState = "booting" | "running" | "idle";

/** Only the current live-runtime fields consumed by the daemon step. */
export interface DaemonLiveRuntime {
  beeId: string;
  generation: number;
  state: DaemonLiveRuntimeState;
  startedAt: number;
  updatedAt: number;
  bootEvidence: RuntimeRow["bootEvidence"];
}

/** One current live runtime and its body-free pending queue. */
export interface DaemonWorkRow {
  runtime: DaemonLiveRuntime;
  pending: readonly DaemonPendingMessageMeta[];
}

/** Current runtime facts used by I1. Stopped and absent runtimes remain meaningful. */
export type I1RuntimeFact = Readonly<
  Pick<RuntimeRow, "state" | "bootEvidence" | "updatedAt">
>;

/** One complete pending queue plus the current facts that govern its I1 clock. */
export interface I1PendingBee {
  beeId: string;
  runtime: I1RuntimeFact | null;
  hasActiveFlag: boolean;
  /** Mailbox-id order. The array index is the exact zero-based FIFO position. */
  pending: readonly DaemonPendingMessageMeta[];
}

export interface StoreChange {
  kind: string;
  beeId: string | null;
}

/** One same-step acquisition shared by daemon work and I1 telemetry. */
export interface DaemonStepInputs {
  readonly work: readonly DaemonWorkRow[];
  readonly i1: readonly I1PendingBee[];
}

/** Committed, body-free identity of one Bee's mailbox membership. */
export type CommittedMailboxMembership = Readonly<{
  kind: "committed";
  messageCount: number;
  maxMessageId: number | null;
}>;

/** An open transaction makes same-connection aggregate results uncacheable. */
export type MailboxMembership =
  | CommittedMailboxMembership
  | Readonly<{ kind: "transaction_open" }>;

interface MutableI1PendingBee {
  beeId: string;
  runtime: I1RuntimeFact | null;
  hasActiveFlag: boolean;
  pending: DaemonPendingMessageMeta[];
}

interface I1PendingSnapshotData {
  rows: MutableI1PendingBee[];
  byBee: Map<string, MutableI1PendingBee>;
}

/** `tagBee` outcome: the row after the edit plus what actually changed. */
export interface TagResult {
  bee: BeeRow;
  applied: boolean;
  added: string[];
  removed: string[];
}

/** `askQuestion` input. */
export interface AskQuestionInput {
  id?: string;
  text: string;
  options?: string[] | null;
}

/** `answerQuestion` outcome: the answered row + the mailbox delivery it produced. */
export interface AnswerResult {
  question: QuestionRow;
  send: SendResult;
}

export interface DismissResult {
  question: QuestionRow;
  commandId: number | null;
  unarchived: boolean;
}

/** v7 — `createAccount` input. */
export interface CreateAccountInput {
  id: string;
  harness: string;
  homePath: string;
  label: string;
  status?: AccountStatus;
  penalty?: number;
  lastLoginAt?: number | null;
  /** Registration timestamp override (the importer preserves the old registry's addedAt). */
  addedAt?: number;
  native?: boolean;
}

/** v16 — `createLoginFlow` input (the daemon's flow service builds it from the recipe). */
export interface CreateLoginFlowInput {
  id: string;
  account: string;
  harness: string;
  provider?: string | null;
  methodId?: string | null;
  methods: LoginMethodDescriptor[];
  phase?: LoginFlowPhase;
  detail?: string | null;
  remote?: boolean;
  expiresAt: number;
}

/** v7 — `putAccountLimits` input (the fetcher's parsed snapshot). */
export interface PutAccountLimitsInput {
  readable: boolean;
  unreadableReason?: AccountLimitsUnreadableReason | null;
  error?: string | null;
  plan?: string | null;
  fiveHour?: { usedPercent: number; resetsAt?: number | null; windowMinutes?: number | null } | null;
  weekly?: { usedPercent: number; resetsAt?: number | null; windowMinutes?: number | null } | null;
  fableWeekly?: { usedPercent: number; resetsAt?: number | null; windowMinutes?: number | null } | null;
  /** Provider-authored display buckets; standard windows above remain routing truth. */
  displayWindows?: Array<{
    key: string;
    label: string;
    usedPercent: number;
    resetsAt?: number | null;
    windowMinutes?: number | null;
  }>;
  rateLimitResetCredits?: AccountLimitsRow["rateLimitResetCredits"];
  /** Snapshot time override; defaults to the store clock. */
  fetchedAt?: number;
}

/** v14 — one immutable title-generator attempt written to naming_usage. */
export interface RecordNamingUsageInput {
  beeId?: string | null;
  backend: string;
  provider: string;
  model: string;
  status: NamingUsageStatus;
  latencyMs: number;
  inputTokens?: number | null;
  cachedInputTokens?: number | null;
  cacheWriteInputTokens?: number | null;
  outputTokens?: number | null;
  reasoningTokens?: number | null;
  totalTokens?: number | null;
  inputRateNanoUsd?: number | null;
  cachedInputRateNanoUsd?: number | null;
  cacheWriteRateNanoUsd?: number | null;
  outputRateNanoUsd?: number | null;
  estimatedCostNanoUsd?: number | null;
  responseId?: string | null;
  requestId?: string | null;
  error?: string | null;
  recordedAt?: number;
}

/** `createSeal` input. */
export interface CreateSealInput {
  id?: string;
  title: string;
  body: string;
  refs?: string[];
}

/** `addTask` input. */
export interface AddTaskInput {
  /** `bee:<beeId>` or `shared:<name>`. */
  list: string;
  title: string;
  body?: string | null;
  context?: Record<string, unknown> | null;
  originKind: TaskRow["originKind"];
  originSender: string;
  autoRequested?: boolean;
  questId?: string | null;
  id?: string;
}

export interface TransitionTaskInput {
  reason?: string;
}

export interface EditTaskInput {
  title?: string;
  body?: string | null;
  auto?: boolean;
}

export interface SetTaskSupplyInput {
  on?: boolean;
  limit?: number;
}

export interface SendResult {
  message: MessageRow;
  /**
   * The send_wake enqueued in the same transaction when no live runtime
   * existed (B4/B5) — or the already-pending one. Null when a runtime is live,
   * or when the bee carries `spawn_failed` (the wake is suppressed: the bee is
   * visibly blocked until contrary evidence or an operator revive; the mail
   * stays durable and is delivered by the next live runtime).
   */
  wakeCommand: CommandRow | null;
  /** True when the send auto-unarchived an archived bee (Q3). */
  unarchived: boolean;
}

export interface SleepRetryPending {
  sourceGeneration: number;
  messageIds: number[];
  createdAt: number;
  threadFailed: boolean;
}

export interface SleepRetryState {
  pending: SleepRetryPending | null;
  attemptedIds: number[];
}

/** Outcome of a wake request (send() inline, or the daemon's sweeps). */
export interface WakeResult {
  /** The send_wake now pending for the bee (new or already there); null when none. */
  command: CommandRow | null;
  suppressedBy?: "spawn_failed" | typeof THREAD_WRITER_LOCKED_STOP_REASON;
  /**
   * enqueued   — a new send_wake was enqueued (possibly deferred: see nextAttemptAt)
   * pending    — an identical wake was already queued/running for this generation
   * live       — a runtime is live; nothing to wake
   * no_mail    — nothing undelivered (enqueueWake only)
   * suppressed — `spawn_failed` is set: visibly blocked, no wake until an
   *              operator revive or contrary evidence clears it
   * fenced     — an in-flight Cell→checkout move holds delivery/start
   * mailbox_only — the bee has no runtime by design; mail waits for a poller
   */
  outcome: "enqueued" | "pending" | "live" | "no_mail" | "suppressed" | "fenced" | "mailbox_only" | "archived";
}

export interface DeleteResult {
  beeId: string;
  /** Path of the session log file (outside the DB) the caller must remove (Q1). */
  sessionLogPath: string | null;
  /** Pid of a non-stopped runtime at delete time, for the daemon to reap. */
  livePid: number | null;
  /** Pending (queued/running) commands settled as moot by the delete. */
  settledCommandIds: number[];
  /** v21 — local children whose parent_id was nulled (never external claims). */
  orphanedChildIds: string[];
}

export interface ReconcileResult {
  /** Runtimes transitioned to stopped(machine_restart). NEVER a failed state (B7). */
  stopped: Array<{ beeId: string; generation: number }>;
  /** Surviving runtimes re-adopted by pid + pid_started_at match. */
  adopted: Array<{ beeId: string; generation: number; pid: number }>;
  /** Commands reverted running → queued at boot (B5); requeued by open(), reported here. */
  requeuedCommandIds: number[];
}

export interface LivePid {
  pid: number;
  startedAt: number;
}

/** Outcome of an idempotent put/import: one row, created / updated / left alone. */
export type PutOutcome = "created" | "updated" | "unchanged";

/**
 * enqueueCommand's result (spec 06 §4.2): the command row itself, plus whether
 * the caller-supplied idempotencyKey matched an EXISTING row (`deduped: true`
 * = the returned row is the original command at its CURRENT status — queued,
 * running, or already settled — and nothing new was enqueued).
 */
export interface EnqueuedCommand extends CommandRow {
  deduped: boolean;
}

export interface RpcIdempotencyRedactionReceipt {
  seen: number;
  redacted: number;
  skippedUnparseable: number;
  skippedUnrecognised: number;
  complete: boolean;
  wallMs: number;
}

/** A recorded RPC mutation result (the rpc_idempotency table). */
export interface RpcIdempotencyRecord {
  key: string;
  verb: string;
  /** The command the mutation enqueued, when it enqueued one. */
  commandId: number | null;
  /** The result exactly as first returned (JSON round-tripped). */
  result: unknown;
  createdAt: number;
}

export interface PutTemplateInput extends NormalizeOptions {
  /** Stable id to match/create; absent = match by (scope, name), else mint one. */
  id?: string;
  /** Raw template fields — validated by registry.normalizeTemplate. */
  fields: unknown;
}

const LIVE_STATES: readonly RuntimeState[] = ["booting", "running", "idle"];
const MAILBOX_ONLY_REFUSED_VERBS: readonly Verb[] = ["spawn", "send_wake", "revive", "reconnect_tools"];

type Row = Record<string, unknown>;

function mailboxMembershipInteger(value: unknown, field: string): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) {
    throw new CoreError(`readMailboxMembership: malformed ${field}`);
  }
  return value;
}

function mapMailboxMembership(row: unknown): CommittedMailboxMembership {
  if (row === null || typeof row !== "object") {
    throw new CoreError("readMailboxMembership: missing aggregate row");
  }
  const messageCount = mailboxMembershipInteger(
    Reflect.get(row, "message_count"),
    "message_count",
  );
  const rawMaxMessageId: unknown = Reflect.get(row, "max_message_id");
  const maxMessageId = rawMaxMessageId === null
    ? null
    : mailboxMembershipInteger(rawMaxMessageId, "max_message_id");
  if ((messageCount === 0) !== (maxMessageId === null)) {
    throw new CoreError("readMailboxMembership: inconsistent aggregate row");
  }
  return { kind: "committed", messageCount, maxMessageId };
}

/**
 * v10 — pretty handle shape: harness prefix + '.' + lowercase hex
 * (`CL.a3f2`). The regex is what the migration backfill uses to let an
 * imported bee whose OLD id already looks like a handle keep it.
 */
export const HANDLE_RE = /^[A-Z]{2}\.[0-9a-f]{3,}$/;

/** Harness → handle prefix: first two letters, uppercased (claude→CL, codex→CO, grok→GR). */
export function handlePrefix(agent: string): string {
  const letters = agent.replace(/[^a-zA-Z]/g, "").slice(0, 2).toUpperCase();
  return letters.length === 2 ? letters : (letters + "XX").slice(0, 2);
}

export type BeeRefMatch = "exact" | "prefix";

export function beeRefMatch(bee: Pick<BeeRow, "id" | "name" | "handle" | "human_ref">, ref: string): BeeRefMatch | null {
  const lower = ref.toLowerCase();
  const handle = bee.handle?.toLowerCase() ?? null;
  const humanRef = bee.human_ref?.toLowerCase() ?? null;
  if (bee.id === ref || bee.name === ref || bee.id.toLowerCase() === lower || handle === lower || humanRef === lower) return "exact";
  return ref.length >= 3 && (bee.id.startsWith(ref) || bee.name.startsWith(ref) || (handle?.startsWith(lower) ?? false) || (humanRef?.startsWith(lower) ?? false)) ? "prefix" : null;
}

export function beeRefCandidate(bee: Pick<BeeRow, "id" | "name" | "handle" | "human_ref">, ref: string): boolean {
  return beeRefMatch(bee, ref) !== null;
}

export const STORE_PAGE_CACHE_KIB = 32 * 1024;
const ARCHIVE_KEEPING_ORIGINS: readonly MailOrigin[] = ["auth.resume", "quota.resume"];

export function sendUnarchives(opts: { origin: MailOrigin; senderKind?: SenderKind; automationKind?: AutomationKind; humanChat?: unknown; replayHumanChatMessageId?: number }): boolean {
  if (opts.humanChat !== undefined || opts.replayHumanChatMessageId !== undefined) return true;
  if (opts.senderKind === "automation" || opts.automationKind !== undefined) return false;
  return !ARCHIVE_KEEPING_ORIGINS.includes(opts.origin);
}

const BEES_OF_LIFECYCLE = "(SELECT id FROM bees WHERE lifecycle = ?)";
const beeRowSelect = (source: string): string => `SELECT bees.*, ${HUMAN_OUTPUT_FACT_COLUMNS}, phone_origin.origin_json AS phone_origin_json
  FROM ${source} ${HUMAN_OUTPUT_FACT_JOIN}
  LEFT JOIN phone_spawn_origins AS phone_origin ON phone_origin.bee_id = bees.id`;
const BEE_ROW_SELECT = beeRowSelect("bees");
const ARCHIVED_PAGE_SELECT = `${beeRowSelect("bees INDEXED BY bees_archived_recent")} WHERE bees.lifecycle = 'archived'`;
const ARCHIVED_PAGE_ORDER = "ORDER BY bees.archived_at DESC, bees.id DESC LIMIT ?";

function mapBee(r: Row): BeeRow {
  return {
    ...(Number(r.auth_control_fence ?? 0) > 0 ? { authControlFence: Number(r.auth_control_fence) } : {}),
    id: r.id as string,
    name: r.name as string,
    agent: r.agent as string,
    substrate: r.substrate as string,
    cwd: r.cwd as string,
    title: (r.title as string | null) ?? null,
    tags: JSON.parse(r.tags as string) as string[],
    sessionLogPath: (r.session_log_path as string | null) ?? null,
    lifecycle: r.lifecycle as BeeRow["lifecycle"],
    kind: (r.kind as BeeRow["kind"] | null | undefined) ?? "agent",
    createdAt: Number(r.created_at),
    archivedAt: r.archived_at == null ? null : Number(r.archived_at),
    lastOutputAt: r.last_output_at == null ? null : Number(r.last_output_at),
    providerSessionId: (r.provider_session_id as string | null) ?? null,
    env: JSON.parse((r.env as string | null) ?? "{}") as Record<string, string>,
    importedFrom: (r.imported_from as string | null) ?? null,
    spawnFailures: Number(r.spawn_failures ?? 0),
    args: parseArgsColumn(r.args),
    parentId: (r.parent_id as string | null) ?? null,
    parentExternal: Number(r.parent_external ?? 0) === 1,
    forkedFrom: (r.forked_from as string | null) ?? null,
    forkSeed: (r.fork_seed as string | null) ?? null,
    account: (r.account as string | null) ?? null,
    handle: (r.handle as string | null) ?? null,
    human_ref: (r.human_ref as string | null) ?? null,
    issuing_namespace: (r.issuing_namespace as string | null) ?? null,
    placementVersion: Number(r.placement_version ?? 0),
    activeMoveId: (r.active_move_id as string | null) ?? null,
    cellId: (r.cell_id as string | null) ?? null,
    activeHandoffId: (r.active_handoff_id as string | null) ?? null,
    lastTurnTrigger: r.last_turn_trigger == null ? null : (JSON.parse(r.last_turn_trigger as string) as TurnTrigger),
    lastHumanOutputAt: r.last_human_output_at == null ? null : Number(r.last_human_output_at),
    lastMessage: (r.last_message as string | null) ?? null,
    ...beeTokenTotalsOf(r.token_totals),
  };
}

/** v63 — the bee row's token fields, all absent when unknown. */
function beeTokenTotalsOf(raw: unknown): Partial<Pick<BeeRow, "tokens" | "turns" | "lastModel">> {
  if (raw == null) return {};
  let parsed: unknown;
  try { parsed = JSON.parse(String(raw)); } catch { return {}; }
  return parseBeeTokenTotals(parsed) ?? {};
}

function heldRateLimitedTurnOf(bee: BeeRow | null, runtime: RuntimeRow | null, recoveries: readonly QuotaRecoveryRow[]): QuotaRecoveryRow | null {
  return recoveries.find(row => row.trigger === "provider_limit" && row.state === "waiting" && row.quota?.harness === "agy" && quotaRecoveryMatches(row, bee, runtime)) ?? null;
}

function mapChampion(r: Row): ChampionRow {
  return {
    id: r.id as string,
    name: r.name as string,
    agent: r.agent as string,
    home: r.home as string,
    templateId: (r.template_id as string | null) ?? null,
    model: (r.model as string | null) ?? null,
    effort: (r.effort as string | null) ?? null,
    currentBeeId: (r.current_bee_id as string | null) ?? null,
    createdAt: Number(r.created_at),
    updatedAt: Number(r.updated_at),
    archivedAt: r.archived_at == null ? null : Number(r.archived_at),
    epoch: Number(r.epoch ?? 0),
    fencedAt: r.fenced_at == null ? null : Number(r.fenced_at),
  };
}

function mapChampionHomeObject(r: Row): ChampionHomeObjectRow {
  return {
    id: r.id as string,
    championId: r.champion_id as string,
    ref: r.ref as string,
    bytes: Number(r.bytes),
    size: Number(r.size),
    files: Number(r.files),
    skipped: Number(r.skipped),
    closedAt: Number(r.closed_at),
    epoch: Number(r.epoch ?? 0),
  };
}

function mapBeeResumeBundle(r: Row): BeeResumeBundleRow {
  return {
    id: r.id as string,
    beeId: r.bee_id as string,
    generation: Number(r.generation),
    harness: r.harness as string,
    providerSessionId: r.provider_session_id as string,
    cwd: r.cwd as string,
    stateKey: (r.state_key as string | null) ?? null,
    scope: (r.scope as string | null) ?? null,
    ref: r.ref as string,
    digest: r.digest as string,
    keyId: String(r.key_id ?? ""),
    bytes: Number(r.bytes),
    size: Number(r.size),
    files: Number(r.files),
    closedAt: Number(r.closed_at),
    epoch: Number(r.epoch ?? 0),
  };
}

export function championSlug(name: string): string {
  const slug = name.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  return slug.length > 0 ? slug.slice(0, 64) : "champion";
}

export class ChampionNotFoundError extends Error {
  constructor(id: string) {
    super(`champion not found: ${id}`);
    this.name = "ChampionNotFoundError";
  }
}

export interface PutChampionInput {
  id?: string;
  name: string;
  agent: string;
  home: string;
  templateId?: string | null;
  model?: string | null;
  effort?: string | null;
  archived?: boolean;
}

function mapTranscriptSegmentObject(r: Row): TranscriptSegmentObjectRow {
  return {
    id: r.id as string,
    beeId: r.bee_id as string,
    ordinal: Number(r.ordinal),
    firstLine: Number(r.first_line),
    lastLine: Number(r.last_line),
    byteStart: Number(r.byte_start),
    byteEnd: Number(r.byte_end),
    harness: r.harness as string,
    rawRef: r.raw_ref as string,
    rawSize: Number(r.raw_size),
    rawBytes: Number(r.raw_bytes),
    projectedRef: r.projected_ref as string,
    projectedSize: Number(r.projected_size),
    projectedBytes: Number(r.projected_bytes),
    projectionVersion: Number(r.projection_version),
    digest: r.digest as string,
    closedAt: Number(r.closed_at),
    epoch: (r.epoch as string | null) ?? null,
    path: r.path as string,
    logSegmentId: (r.log_segment_id as string | null) ?? null,
  };
}

function mapTranscriptSegmentCursor(r: Row): TranscriptSegmentCursorRow {
  return {
    beeId: r.bee_id as string,
    path: r.path as string,
    lineNo: Number(r.line_no),
    byteOffset: Number(r.byte_offset),
    epoch: (r.epoch as string | null) ?? null,
    projectorCheckpoint: r.projector_checkpoint == null ? null : JSON.parse(r.projector_checkpoint as string) as unknown,
    tokenTally: r.token_tally == null ? null : parseTokenTally(JSON.parse(r.token_tally as string)),
    updatedAt: Number(r.updated_at),
  };
}

function mapTranscriptSegment(r: Row): TranscriptSegmentRow {
  return {
    id: r.id as string,
    beeId: r.bee_id as string,
    ordinal: Number(r.ordinal),
    harness: r.harness as string,
    providerSessionId: (r.provider_session_id as string | null) ?? null,
    fromGeneration: Number(r.from_generation),
    toGeneration: r.to_generation == null ? null : Number(r.to_generation),
    path: (r.path as string | null) ?? null,
    handoffId: (r.handoff_id as string | null) ?? null,
    createdAt: Number(r.created_at),
    closedAt: r.closed_at == null ? null : Number(r.closed_at),
  };
}

function mapBeeHandoff(r: Row): BeeHandoffRow {
  return {
    id: r.id as string,
    beeId: r.bee_id as string,
    phase: r.phase as BeeHandoffPhase,
    sourceGeneration: Number(r.source_generation),
    targetGeneration: r.target_generation == null ? null : Number(r.target_generation),
    from: {
      agent: r.from_agent as string,
      args: parseArgsColumn(r.from_args),
      account: (r.from_account as string | null) ?? null,
      providerSessionId: (r.from_provider_session_id as string | null) ?? null,
      segmentId: r.from_segment_id as string,
    },
    to: {
      agent: r.to_agent as string,
      args: parseArgsColumn(r.to_args),
      account: (r.to_account as string | null) ?? null,
      segmentId: (r.to_segment_id as string | null) ?? null,
    },
    instruction: (r.instruction as string | null) ?? null,
    stopAt: r.stop_at as BeeHandoffStopAt,
    seedMessageId: r.seed_message_id == null ? null : Number(r.seed_message_id),
    context: r.context_json == null ? null : (JSON.parse(String(r.context_json)) as HandoffContext),
    failure: r.failure_json == null ? null : (JSON.parse(String(r.failure_json)) as BeeHandoffFailure),
    createdAt: Number(r.created_at),
    updatedAt: Number(r.updated_at),
    idempotencyKey: r.idempotency_key as string,
    requestHash: r.request_hash as string,
    stopCommandKey: r.stop_command_key as string,
    reviveCommandKey: r.revive_command_key as string,
    sourceWasLive: Number(r.source_was_live ?? 0) === 1,
    targetEnv: JSON.parse((r.to_env as string | null) ?? "{}") as Record<string, string>,
    targetSessionLogPath: (r.to_session_log_path as string | null) ?? null,
    wake: (r.wake as BeeHandoffWake | undefined) ?? "now",
    seed: (r.seed as BeeHandoffSeed | undefined) ?? "extractive",
  };
}

function mapCell(r: Row): CellRow {
  return {
    id: r.id as string,
    sourceBeeId: r.source_bee_id as string,
    state: r.state as CellState,
    repository: {
      version: 1,
      gitCommonDirRealpath: r.git_common_dir as string,
      objectFormat: r.object_format as CellRow["repository"]["objectFormat"],
    },
    originRepo: r.origin_repo as string,
    sha: r.sha as string,
    wrapper: r.wrapper as string,
    spaceName: r.space_name as string,
    spaceDir: r.space_dir as string,
    sandbox: r.sandbox == null ? null : Number(r.sandbox) !== 0,
    createdAt: Number(r.created_at),
    retainedAt: r.retained_at == null ? null : Number(r.retained_at),
    removedAt: r.removed_at == null ? null : Number(r.removed_at),
    evictedAt: r.evicted_at == null ? null : Number(r.evicted_at),
    evictedHead: (r.evicted_head as string | null | undefined) ?? null,
    parkedAt: r.parked_at == null ? null : Number(r.parked_at),
    wipSha: (r.wip_sha as string | null | undefined) ?? null,
    wipTree: (r.wip_tree as string | null | undefined) ?? null,
    wipPushedAt: r.wip_pushed_at == null ? null : Number(r.wip_pushed_at),
    wipConfirmedAt: r.wip_confirmed_at == null ? null : Number(r.wip_confirmed_at),
    workBundleAt: r.work_bundle_at == null ? null : Number(r.work_bundle_at),
    workBundleSha: (r.work_bundle_sha as string | null | undefined) ?? null,
    workBundleBytes: r.work_bundle_bytes == null ? null : Number(r.work_bundle_bytes),
    holdReason: (r.hold_reason as string | null | undefined) ?? null,
    holdDetail: r.hold_detail == null ? null : (JSON.parse(String(r.hold_detail)) as CellHoldDetail),
  };
}

function mapBeeMove(r: Row): BeeMoveRow {
  const placementVersion = Number(r.placement_version);
  const fromCwd = r.from_cwd as string;
  const toCwd = r.to_cwd as string;
  const fromSubstrate = r.from_substrate as "cell" | "hsr";
  const toSubstrate = r.to_substrate as "cell" | "hsr";
  const failure = r.failure_json == null ? null : (JSON.parse(String(r.failure_json)) as BeeMoveFailure);
  return {
    id: r.id as string,
    beeId: r.bee_id as string,
    phase: r.phase as BeeMovePhase,
    sourceGeneration: Number(r.source_generation),
    from: {
      version: Math.max(0, placementVersion - 1),
      mode: fromSubstrate === "cell" ? "cell" : "checkout",
      substrate: fromSubstrate,
      cwd: fromCwd,
    },
    to: {
      version: placementVersion,
      mode: toSubstrate === "hsr" ? "checkout" : "cell",
      substrate: toSubstrate,
      cwd: toCwd,
    },
    retainedCellId: r.retained_cell_id as string,
    failure,
    idempotencyKey: r.idempotency_key as string,
    requestHash: r.request_hash as string,
    stopCommandKey: r.stop_command_key as string,
    reviveCommandKey: r.revive_command_key as string,
    instructionsPending: Number(r.instructions_pending) !== 0,
    instructionsApplied: Number(r.instructions_applied) !== 0,
    createdAt: Number(r.created_at),
    observedHead: String(r.observed_head ?? ""),
  };
}

function mapCellOp(r: Row): CellOpRow {
  return {
    id: r.id as string,
    cellId: r.cell_id as string,
    kind: r.kind as CellOpKind,
    idempotencyKey: r.idempotency_key as string,
    requestHash: r.request_hash as string,
    status: r.status as CellOpStatus,
    argv: r.argv_json == null ? null : (JSON.parse(String(r.argv_json)) as string[]),
    cwd: (r.cwd as string | null) ?? null,
    timeoutMs: r.timeout_ms == null ? null : Number(r.timeout_ms),
    pid: r.pid == null ? null : Number(r.pid),
    pidStartedAt: r.pid_started_at == null ? null : Number(r.pid_started_at),
    exitCode: r.exit_code == null ? null : Number(r.exit_code),
    stdout: String(r.stdout ?? ""),
    stderr: String(r.stderr ?? ""),
    truncated: Number(r.truncated ?? 0) !== 0,
    failure: (r.failure as string | null) ?? null,
    createdAt: Number(r.created_at),
    updatedAt: Number(r.updated_at),
  };
}

function parseClaudeConnectorsGrant(raw: unknown, beeId: string): ClaudeConnectorsGrant | null {
  let value: unknown;
  try { value = JSON.parse(String(raw)); } catch { return null; }
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const grant = value as Record<string, unknown>;
  const identities = grant.identities;
  if (grant.beeId !== beeId
    || !(CLAUDE_CONNECTORS_PURPOSES as readonly unknown[]).includes(grant.purpose)
    || typeof grant.personalHome !== "boolean"
    || (grant.homeEpoch !== null && typeof grant.homeEpoch !== "string")
    || typeof grant.executor !== "string" || grant.executor.length === 0
    || typeof grant.attestedAt !== "number" || !Number.isFinite(grant.attestedAt)
    || !identities || typeof identities !== "object" || Array.isArray(identities)
    || Object.values(identities).some((fingerprint) => typeof fingerprint !== "string" || fingerprint.length === 0)) return null;
  return {
    beeId,
    purpose: grant.purpose as ClaudeConnectorsGrant["purpose"],
    personalHome: grant.personalHome,
    homeEpoch: grant.homeEpoch as string | null,
    executor: grant.executor,
    identities: { ...(identities as Record<string, string>) },
    attestedAt: grant.attestedAt,
  };
}

export interface AccountLoginIdentity {
  fingerprint: string | null;
  revision: string | null;
  loginAt: number | null;
}

function sameClaudeConnectorsGrant(a: ClaudeConnectorsGrant, b: ClaudeConnectorsGrant): boolean {
  const pins = (grant: ClaudeConnectorsGrant) => JSON.stringify(Object.entries(grant.identities).sort(([x], [y]) => x < y ? -1 : x > y ? 1 : 0));
  return a.purpose === b.purpose && a.personalHome === b.personalHome && a.homeEpoch === b.homeEpoch && a.executor === b.executor && pins(a) === pins(b);
}


function mapAccount(r: Row): AccountRow {
  return {
    source: r.source as AccountRow["source"],
    ...readAccountLease(r.leased_from, r.source),
    id: r.id as string,
    harness: r.harness as string,
    homePath: r.home_path as string,
    label: r.label as string,
    status: r.status as AccountStatus,
    statusReason: (r.status_reason as string | null) ?? null,
    refreshTokenExpiresAt: r.refresh_token_expires_at == null ? null : Number(r.refresh_token_expires_at),
    penalty: Number(r.penalty),
    weeklyCeiling: r.weekly_ceiling == null ? null : Number(r.weekly_ceiling),
    lastLoginAt: r.last_login_at == null ? null : Number(r.last_login_at),
    exhaustedAt: r.exhausted_at == null ? null : Number(r.exhausted_at),
    pausedBy: r.paused_by == null ? null : (r.paused_by as AccountPauseOwner),
    pausedOwner: r.paused_owner == null ? null : String(r.paused_owner),
    pausedAt: r.paused_at == null ? null : Number(r.paused_at),
    native: Number(r.native ?? 0) === 1,
    shareId: r.share_id == null ? null : String(r.share_id),
    shareEpoch: r.share_epoch == null ? null : Number(r.share_epoch),
    claudeAiConnectors: effectiveClaudeAiConnectors(r.harness, r.source, r.claude_ai_connectors),
    addedAt: Number(r.added_at),
    updatedAt: Number(r.updated_at),
  };
}

/** The pause invariant: pause fields exist exactly while status is paused; a bare `paused` status is an operator pause. */
function pauseFieldsFor(before: AccountRow, patch: Partial<Pick<AccountRow, "status" | "pausedBy" | "pausedOwner" | "pausedAt">>, at: number): Pick<AccountRow, "pausedBy" | "pausedOwner" | "pausedAt"> {
  const status = patch.status ?? before.status;
  if (status !== "paused") return { pausedBy: null, pausedOwner: null, pausedAt: null };
  const by = patch.pausedBy ?? before.pausedBy ?? "operator";
  const owner = patch.pausedBy !== undefined ? patch.pausedOwner ?? null : before.pausedOwner;
  const unchanged = before.status === "paused" && before.pausedBy === by && before.pausedOwner === owner;
  return { pausedBy: by, pausedOwner: owner, pausedAt: unchanged ? before.pausedAt : patch.pausedAt ?? at };
}

export function pauseOf(account: Pick<AccountRow, "status" | "pausedBy" | "pausedOwner">): AccountPause | null {
  if (account.status !== "paused") return null;
  return { by: account.pausedBy ?? "operator", owner: account.pausedOwner };
}

export function samePause(a: AccountPause, b: AccountPause): boolean {
  return a.by === b.by && (a.owner ?? null) === (b.owner ?? null);
}

export function pauseLabel(pause: AccountPause): string {
  return pause.owner ? `${pause.by}:${pause.owner}` : pause.by;
}

function requirePauseOwner(by: string, where: string): AccountPauseOwner {
  if (!(ACCOUNT_PAUSE_OWNERS as readonly string[]).includes(by)) throw new CoreError(`${where}: owner must be one of ${ACCOUNT_PAUSE_OWNERS.join("|")}`);
  return by as AccountPauseOwner;
}

function normalizePauseOwnerId(by: AccountPauseOwner, owner: string | null | undefined, where: string): string | null {
  const trimmed = typeof owner === "string" ? owner.trim() : "";
  if (by === "operator") {
    if (trimmed.length > 0) throw new CoreError(`${where}: an operator pause carries no external owner id`);
    return null;
  }
  if (trimmed.length === 0) throw new CoreError(`${where}: a ${by} pause requires an owner id`);
  if (trimmed.length > 256) throw new CoreError(`${where}: owner id exceeds 256 characters`);
  return trimmed;
}

const RUNTIME_JOURNAL_LIMIT = 200;

function mapAccountAdmission(r: Row): AccountAdmissionReservationRow {
  return {
    id: String(r.id),
    requestKey: String(r.request_key),
    scope: String(r.scope),
    account: String(r.account),
    sourceAccount: (r.source_account as string | null) ?? null,
    operation: r.operation as AccountAdmissionOperation,
    units: Number(r.units),
    beeId: (r.bee_id as string | null) ?? null,
    reconcileAfterGeneration: Number(r.reconcile_after_generation),
    receipt: JSON.parse(String(r.receipt)) as Record<string, unknown>,
    createdAt: Number(r.created_at),
    expiresAt: Number(r.expires_at),
    confirmedAt: r.confirmed_at == null ? null : Number(r.confirmed_at),
    releasedAt: r.released_at == null ? null : Number(r.released_at),
  };
}

function mapAuthInterruption(r: Row): AuthInterruptionRow {
  return {
    ...(r.death_recovery ? { deathRecovery: JSON.parse(String(r.death_recovery)) } : {}),
    id: Number(r.id),
    beeId: String(r.bee_id),
    account: String(r.account),
    generation: Number(r.generation),
    messageIds: JSON.parse(String(r.message_ids)) as number[],
    turnProgress: r.turn_progress as AuthTurnProgress,
    credentialRevision: String(r.credential_revision),
    detail: String(r.detail),
    interruptedAt: Number(r.interrupted_at),
    state: r.state as AuthInterruptionState,
    blockedRevision: (r.blocked_revision as string | null) ?? null,
    restoredRevision: (r.restored_revision as string | null) ?? null,
    restoredBy: (r.restored_by as AuthRestoreSource | null) ?? null,
    restoredAt: r.restored_at == null ? null : Number(r.restored_at),
    continuationKind: (r.continuation_kind as AuthContinuationKind | null) ?? null,
    continuationMessageIds: JSON.parse(String(r.continuation_message_ids)) as number[],
    settledAt: r.settled_at == null ? null : Number(r.settled_at),
    settleReason: (r.settle_reason as AuthSettleReason | null) ?? null,
  };
}

const AUTH_TURN_PROGRESS_RANK: Record<AuthTurnProgress, number> = { none: 0, unknown: 1, some: 2 };

/** Redelivery needs proof for every merged turn, so the least certain claim wins. */
function leastCertainProgress(a: AuthTurnProgress, b: AuthTurnProgress): AuthTurnProgress {
  return AUTH_TURN_PROGRESS_RANK[a] >= AUTH_TURN_PROGRESS_RANK[b] ? a : b;
}

function numOrNull(v: unknown): number | null {
  return v == null ? null : Number(v);
}

function nonNegativeInteger(value: number | null | undefined, field: string): number | null {
  if (value == null) return null;
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new CoreError(`${field} must be a non-negative safe integer`);
  }
  return value;
}

function displayWindowsOrEmpty(value: unknown): AccountLimitsDisplayWindow[] {
  if (typeof value !== "string") return [];
  try {
    const parsed = JSON.parse(value) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.flatMap((entry) => {
      if (!entry || typeof entry !== "object" || Array.isArray(entry)) return [];
      const row = entry as Record<string, unknown>;
      if (
        typeof row.key !== "string" || row.key.length === 0 ||
        typeof row.label !== "string" || row.label.length === 0 ||
        typeof row.usedPercent !== "number" || !Number.isFinite(row.usedPercent)
      ) return [];
      return [{
        key: row.key,
        label: row.label,
        usedPercent: row.usedPercent,
        resetsAt: row.resetsAt == null ? null : Number(row.resetsAt),
        windowMinutes: row.windowMinutes == null ? null : Number(row.windowMinutes),
      }];
    });
  } catch {
    return [];
  }
}

function jsonArrayOrEmpty<T>(value: unknown): T[] {
  if (typeof value !== "string" || value.length === 0) return [];
  try {
    const parsed = JSON.parse(value) as unknown;
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch {
    return [];
  }
}

function mapLoginFlow(r: Row): LoginFlowRow {
  let error: LoginFlowError | null = null;
  if (typeof r.error === "string" && r.error.length > 0) {
    try {
      error = JSON.parse(r.error) as LoginFlowError;
    } catch {
      error = null;
    }
  }
  return {
    id: r.id as string,
    account: r.account as string,
    harness: r.harness as string,
    provider: (r.provider as string | null) ?? null,
    revision: Number(r.revision),
    methodId: (r.method_id as string | null) ?? null,
    methods: jsonArrayOrEmpty<LoginMethodDescriptor>(r.methods),
    phase: r.phase as LoginFlowPhase,
    detail: (r.detail as string | null) ?? null,
    authorizationUrl: (r.authorization_url as string | null) ?? null,
    userCode: (r.user_code as string | null) ?? null,
    inputFields: jsonArrayOrEmpty<LoginFieldDescriptor>(r.input_fields),
    error,
    retryable: Number(r.retryable) === 1,
    remote: Number(r.remote) === 1,
    createdAt: Number(r.created_at),
    updatedAt: Number(r.updated_at),
    expiresAt: Number(r.expires_at),
    completedAt: r.completed_at == null ? null : Number(r.completed_at),
  };
}

function mapAccountLimits(r: Row): AccountLimitsRow {
  return {
    account: r.account as string,
    fetchedAt: Number(r.fetched_at),
    readable: Number(r.readable) === 1,
    unreadableReason: (r.unreadable_reason as AccountLimitsUnreadableReason | null) ?? null,
    error: (r.error as string | null) ?? null,
    plan: (r.plan as string | null) ?? null,
    fiveHourPct: numOrNull(r.five_hour_pct),
    fiveHourResetsAt: numOrNull(r.five_hour_resets_at),
    fiveHourMinutes: numOrNull(r.five_hour_minutes),
    weeklyPct: numOrNull(r.weekly_pct),
    weeklyResetsAt: numOrNull(r.weekly_resets_at),
    weeklyMinutes: numOrNull(r.weekly_minutes),
    fableWeeklyPct: numOrNull(r.fable_weekly_pct),
    fableResetsAt: numOrNull(r.fable_resets_at),
    fableMinutes: numOrNull(r.fable_minutes),
    displayWindows: displayWindowsOrEmpty(r.display_windows),
    rateLimitResetCredits: r.rate_limit_reset_credits == null
      ? null
      : JSON.parse(String(r.rate_limit_reset_credits)) as AccountLimitsRow["rateLimitResetCredits"],
  };
}

function mapSelectionCursor(r: Row): SelectionCursorRow {
  return { harness: r.harness as string, lastAccountId: r.last_account_id as string, updatedAt: Number(r.updated_at) };
}

function mapNamingUsage(r: Row): NamingUsageRow {
  return {
    id: Number(r.id),
    beeId: (r.bee_id as string | null) ?? null,
    backend: String(r.backend),
    provider: String(r.provider),
    model: String(r.model),
    status: r.status as NamingUsageStatus,
    latencyMs: Number(r.latency_ms),
    inputTokens: numOrNull(r.input_tokens),
    cachedInputTokens: numOrNull(r.cached_input_tokens),
    cacheWriteInputTokens: numOrNull(r.cache_write_input_tokens),
    outputTokens: numOrNull(r.output_tokens),
    reasoningTokens: numOrNull(r.reasoning_tokens),
    totalTokens: numOrNull(r.total_tokens),
    inputRateNanoUsd: numOrNull(r.input_rate_nano_usd),
    cachedInputRateNanoUsd: numOrNull(r.cached_input_rate_nano_usd),
    cacheWriteRateNanoUsd: numOrNull(r.cache_write_rate_nano_usd),
    outputRateNanoUsd: numOrNull(r.output_rate_nano_usd),
    estimatedCostNanoUsd: numOrNull(r.estimated_cost_nano_usd),
    responseId: (r.response_id as string | null) ?? null,
    requestId: (r.request_id as string | null) ?? null,
    error: (r.error as string | null) ?? null,
    recordedAt: Number(r.recorded_at),
  };
}

function mapQuestion(r: Row): QuestionRow {
  return {
    id: r.id as string,
    beeId: r.bee_id as string,
    generation: r.generation == null ? null : Number(r.generation),
    text: r.text as string,
    options: r.options == null ? null : (JSON.parse(r.options as string) as string[]),
    status: (r.status ?? (r.answered_at == null ? "open" : "answered")) as QuestionRow["status"],
    withdrawalReason: (r.withdrawal_reason as string | null) ?? null,
    withdrawnAt: r.withdrawn_at == null ? null : Number(r.withdrawn_at),
    dismissedAt: r.dismissed_at == null ? null : Number(r.dismissed_at),
    dismissedBy: r.dismissed_by == null ? null : r.dismissed_by as "rpc",
    dismissalMessageId: r.dismissal_message_id == null ? null : Number(r.dismissal_message_id),
    answer: (r.answer as string | null) ?? null,
    askedAt: Number(r.asked_at),
    answeredAt: r.answered_at == null ? null : Number(r.answered_at),
    answeredBy: (r.answered_by as string | null) ?? null,
    deliveryMessageId: r.delivery_message_id == null ? null : Number(r.delivery_message_id),
  };
}

function mapSeal(r: Row): SealRow {
  return {
    id: r.id as string,
    beeId: r.bee_id as string,
    generation: r.generation == null ? null : Number(r.generation),
    title: r.title as string,
    body: r.body as string,
    refs: JSON.parse(r.refs as string) as string[],
    createdAt: Number(r.created_at),
  };
}

function mapTask(r: Row): TaskRow {
  return {
    id: r.id as string,
    list: r.list as string,
    beeId: (r.bee_id as string | null) ?? null,
    title: r.title as string,
    body: (r.body as string | null) ?? null,
    context: r.context == null ? null : (JSON.parse(r.context as string) as Record<string, unknown>),
    originKind: r.origin_kind as TaskRow["originKind"],
    originSender: r.origin_sender as string,
    auto: Number(r.auto) === 1,
    status: r.status as TaskStatus,
    claimedBy: (r.claimed_by as string | null) ?? null,
    order: Number(r.sort_order),
    questId: (r.quest_id as string | null) ?? null,
    mailboxMessageId: r.mailbox_message_id == null ? null : Number(r.mailbox_message_id),
    fedAt: r.fed_at == null ? null : Number(r.fed_at),
    stalledAt: r.stalled_at == null ? null : Number(r.stalled_at),
    blockedReason: (r.blocked_reason as string | null) ?? null,
    createdAt: Number(r.created_at),
    updatedAt: Number(r.updated_at),
    closedAt: r.closed_at == null ? null : Number(r.closed_at),
  };
}

function mapTaskSupply(r: Row): TaskSupplyRow {
  return {
    beeId: r.bee_id as string,
    on: Number(r.enabled) === 1,
    limit: Number(r.feed_limit ?? DEFAULT_TASK_SUPPLY_LIMIT),
    feeds: Number(r.feeds ?? 0),
    paused: Number(r.paused) === 1,
  };
}

/** Validate an optional list of non-empty strings (tags, options, refs). */
function normalizeStringList(value: unknown, where: string): string[] {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value) || value.some((v) => typeof v !== "string")) {
    throw new CoreError(`${where}: expected an array of strings`);
  }
  return [...(value as string[])];
}

function normalizeWithdrawalReason(reason: string): string {
  const text = requireNonEmpty(reason, "withdrawQuestion: reason").trim();
  if (!text || text.length > 500) throw new CoreError("withdrawQuestion: reason must contain 1 to 500 characters after trimming");
  return text;
}

function requireNonEmpty(value: unknown, where: string): string {
  if (typeof value !== "string" || value.length === 0) throw new CoreError(`${where}: expected a non-empty string`);
  return value;
}

function wellFormedUtf16(value: string): string {
  let normalized = "";
  for (let index = 0; index < value.length; index += 1) {
    const unit = value.charCodeAt(index);
    if (unit >= 0xd800 && unit <= 0xdbff) {
      const next = value.charCodeAt(index + 1);
      if (next >= 0xdc00 && next <= 0xdfff) {
        normalized += value[index]! + value[index + 1]!;
        index += 1;
      } else {
        normalized += "�";
      }
    } else if (unit >= 0xdc00 && unit <= 0xdfff) {
      normalized += "�";
    } else {
      normalized += value[index]!;
    }
  }
  return normalized;
}

export function requireBeeId(value: unknown, where = "bee id"): string {
  const id = requireNonEmpty(value, where);
  if (id !== wellFormedUtf16(id)) throw new CoreError(`${where} must be well-formed UTF-16`);
  if (Buffer.byteLength(id, "utf8") > MAX_BEE_ID_BYTES) {
    throw new CoreError(`${where} must be at most ${MAX_BEE_ID_BYTES} UTF-8 bytes`);
  }
  return id;
}

/** v5 `bees.args`: NULL → null; otherwise a json array of strings. */
function parseArgsColumn(raw: unknown): string[] | null {
  if (raw == null) return null;
  const parsed = JSON.parse(String(raw)) as unknown;
  return Array.isArray(parsed) ? (parsed as string[]) : null;
}

/** Validate a per-bee args value: null (none) or an array of strings. */
function normalizeBeeArgs(args: unknown, where: string): string[] | null {
  if (args === undefined || args === null) return null;
  if (!Array.isArray(args) || args.some((a) => typeof a !== "string")) {
    throw new CoreError(`${where}: args must be an array of strings or null`);
  }
  return [...(args as string[])];
}

/** v7 — the operator's auto-pick penalty: 0..100 effective-load points (the old registry's bounds). */
function normalizePenalty(value: unknown, where: string): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0 || value > 100) {
    throw new CoreError(`${where}: penalty must be a number from 0 to 100`);
  }
  return value;
}

function normalizeWeeklyCeiling(value: unknown, where: string): number | null {
  if (value === null) return null;
  if (typeof value !== "number" || !Number.isInteger(value) || value < 1 || value > 100) {
    throw new CoreError(`${where}: weekly ceiling must be an integer from 1 to 100, or null to clear`);
  }
  return value;
}

function sameArgs(a: string[] | null, b: string[] | null): boolean {
  if (a === null || b === null) return a === b;
  return a.length === b.length && a.every((v, i) => v === b[i]);
}

function daemonText(value: unknown, label: string): string {
  if (typeof value !== "string") throw new CoreError(`daemon projection: malformed ${label}`);
  return value;
}

function daemonNumber(value: unknown, label: string): number {
  if (typeof value !== "number" && typeof value !== "bigint") {
    throw new CoreError(`daemon projection: malformed ${label}`);
  }
  const number = Number(value);
  if (!Number.isFinite(number)) throw new CoreError(`daemon projection: malformed ${label}`);
  return number;
}

function daemonUrgency(value: unknown, label: string): Urgency {
  switch (value) {
    case "now":
    case "next":
    case "idle":
      return value;
    default:
      throw new CoreError(`daemon projection: malformed ${label}`);
  }
}

function daemonRuntimeState(value: unknown, label: string): RuntimeState {
  switch (value) {
    case "booting":
    case "running":
    case "idle":
    case "stopped":
      return value;
    default:
      throw new CoreError(`daemon projection: malformed ${label}`);
  }
}

function daemonLiveRuntimeState(value: unknown, label: string): DaemonLiveRuntimeState {
  switch (value) {
    case "booting":
      return "booting";
    case "running":
      return "running";
    case "idle":
      return "idle";
    default:
      throw new CoreError(`daemon projection: malformed ${label}`);
  }
}

function daemonBootEvidence(value: unknown, label: string): RuntimeRow["bootEvidence"] {
  if (value === null) return null;
  switch (value) {
    case "synthetic":
      return "synthetic";
    case "real":
      return "real";
    default:
      throw new CoreError(`daemon projection: malformed ${label}`);
  }
}

function daemonBoolean(value: unknown, label: string): boolean {
  if (value === 0 || value === 0n) return false;
  if (value === 1 || value === 1n) return true;
  throw new CoreError(`daemon projection: malformed ${label}`);
}

function mapDaemonPendingMessage(
  id: unknown,
  urgency: unknown,
  enqueuedAt: unknown,
): DaemonPendingMessageMeta {
  return {
    id: daemonNumber(id, "pending id"),
    urgency: daemonUrgency(urgency, "pending urgency"),
    enqueuedAt: daemonNumber(enqueuedAt, "pending enqueued_at"),
  };
}

function daemonStatementArrayRows(
  statement: ReturnType<DatabaseSync["prepare"]>,
  args: readonly string[] = [],
): readonly (readonly unknown[])[] {
  statement.setReturnArrays(true);
  // Node guarantees array rows in this mode, but its declarations do not
  // refine all() accordingly. Individual values remain untrusted below.
  const rows: unknown = statement.all(...args);
  return rows as readonly (readonly unknown[])[];
}

function mapI1RuntimeFact(r: Row): I1RuntimeFact | null {
  if (r.runtime_state == null) {
    if (r.runtime_boot_evidence != null || r.runtime_updated_at != null) {
      throw new CoreError("daemon projection: absent I1 runtime has runtime facts");
    }
    return null;
  }
  return {
    state: daemonRuntimeState(r.runtime_state, "I1 runtime state"),
    bootEvidence: daemonBootEvidence(r.runtime_boot_evidence, "I1 runtime boot evidence"),
    updatedAt: daemonNumber(r.runtime_updated_at, "I1 runtime updated_at"),
  };
}

function mapDaemonLiveRuntime(r: Row): DaemonLiveRuntime {
  return {
    beeId: daemonText(r.bee_id, "live runtime bee_id"),
    generation: daemonNumber(r.generation, "live runtime generation"),
    state: daemonLiveRuntimeState(r.state, "live runtime state"),
    startedAt: daemonNumber(r.started_at, "live runtime started_at"),
    updatedAt: daemonNumber(r.updated_at, "live runtime updated_at"),
    bootEvidence: daemonBootEvidence(r.boot_evidence, "live runtime boot evidence"),
  };
}

function mapRuntime(r: Row): RuntimeRow {
  return {
    ...(r.credential_stamp ? { credentialStamp: JSON.parse(String(r.credential_stamp)) } : {}),
    ...(typeof r.harness_version === "string" && r.harness_version.length > 0 ? { harnessVersion: r.harness_version } : {}),
    ...((CLAUDE_AI_CONNECTORS_REASONS as readonly unknown[]).includes(r.claude_ai_connectors) ? { claudeAiConnectors: r.claude_ai_connectors as ClaudeAiConnectorsReason } : {}),
    beeId: r.bee_id as string,
    generation: Number(r.generation),
    state: r.state as RuntimeState,
    exitCause: (r.exit_cause as ExitCause | null) ?? null,
    pid: r.pid == null ? null : Number(r.pid),
    pidStartedAt: r.pid_started_at == null ? null : Number(r.pid_started_at),
    bootEvidence: (r.boot_evidence as RuntimeRow["bootEvidence"]) ?? null,
    startedAt: Number(r.started_at),
    updatedAt: Number(r.updated_at),
  };
}

function mapFlag(r: Row): FlagRow {
  return {
    id: Number(r.id),
    beeId: r.bee_id as string,
    flag: r.flag as Flag,
    detail: r.detail as string,
    setAt: Number(r.set_at),
    clearedAt: r.cleared_at == null ? null : Number(r.cleared_at),
    resetsAt: r.resets_at == null ? null : Number(r.resets_at),
    error: r.error == null ? null : JSON.parse(String(r.error)) as LoginFlowError,
  };
}

/**
 * v17 backfill: the adapters' pre-v17 textual hint (`…, resets <ISO>`) for a
 * rate-limit wall. Only used once, when the resets_at column is introduced.
 */
export function resetsAtFromDetail(detail: string): number | null {
  const m = /\bresets (\d{4}-\d{2}-\d{2}T[0-9:.]+Z)\b/.exec(detail);
  if (!m) return null;
  const ms = Date.parse(m[1]!);
  return Number.isFinite(ms) ? ms : null;
}

function mapMessage(r: Row): MessageRow {
  return {
    id: Number(r.id),
    ...(r.queue_order == null ? {} : { queueOrder: Number(r.queue_order) }),
    ...(r.replaces_message_id == null ? {} : { replacesMessageId: Number(r.replaces_message_id) }),
    beeId: r.bee_id as string,
    sender: r.sender as string,
    body: r.body as string,
    priority: Number(r.priority),
    urgency: r.urgency as Urgency,
    enqueuedAt: Number(r.enqueued_at),
    deliveredAt: r.delivered_at == null ? null : Number(r.delivered_at),
    deliveredGeneration: r.delivered_generation == null ? null : Number(r.delivered_generation),
    ...(r.automation_kind == null ? {} : { automationKind: String(r.automation_kind) as AutomationKind }),
    ...(r.automation_reference == null ? {} : { automationReference: JSON.parse(String(r.automation_reference)) as AutomationReference }),
    ...(r.automation_ref == null ? {} : { automationRef: String(r.automation_ref) }),
    ...(r.mail_batch_id == null ? {} : { mailBatchId: String(r.mail_batch_id) }),
    ...(r.human_chat == null ? {} : { humanChat: JSON.parse(String(r.human_chat)) as HumanChatProvenance }),
    ...(r.sender_kind == null ? {} : { senderKind: r.sender_kind as SenderKind }),
  };
}

function mapCommand(r: Row): CommandRow {
  return {
    id: Number(r.id),
    verb: r.verb as Verb,
    beeId: r.bee_id as string,
    args: JSON.parse(r.args as string) as Record<string, unknown>,
    targetGeneration: r.target_generation == null ? null : Number(r.target_generation),
    status: r.status as CommandRow["status"],
    attempts: Number(r.attempts),
    nextAttemptAt: Number(r.next_attempt_at),
    enqueuedAt: Number(r.enqueued_at),
    finishedAt: r.finished_at == null ? null : Number(r.finished_at),
    failureCause: (r.failure_cause as FailureCause | null) ?? null,
    idempotencyKey: (r.idempotency_key as string | null) ?? null,
  };
}

function mapTemplate(r: Row): TemplateRow {
  return {
    id: r.id as string,
    name: r.name as string,
    scope: r.scope as TemplateRow["scope"],
    source: r.source as TemplateRow["source"],
    description: (r.description as string | null) ?? null,
    agent: r.agent as string,
    substrate: (r.substrate as string | null) ?? null,
    model: (r.model as string | null) ?? null,
    effort: (r.effort as string | null) ?? null,
    args: JSON.parse(r.args as string) as string[],
    prompt: r.prompt as string,
    preamble: (r.preamble as string | null) ?? null,
    preambleEnabled: Number(r.preamble_enabled) === 1,
    cwdPolicy: r.cwd_policy as TemplateRow["cwdPolicy"],
    cwd: (r.cwd as string | null) ?? null,
    env: JSON.parse(r.env as string) as Record<string, string>,
    account: (r.account as string | null) ?? null,
    yolo: Number(r.yolo) === 1,
    tags: JSON.parse(r.tags as string) as string[],
    createdAt: Number(r.created_at),
    updatedAt: Number(r.updated_at),
  };
}

/** Content fields of a stored row (drops id + timestamps) for the unchanged test. */
function templateFieldsOf(row: TemplateRow): TemplateFields {
  const { id: _id, createdAt: _c, updatedAt: _u, ...fields } = row;
  return fields;
}

function mapAudit(r: Row): AuditRow {
  return {
    seq: Number(r.seq),
    ts: Number(r.ts),
    kind: r.kind as string,
    beeId: (r.bee_id as string | null) ?? null,
    payload: JSON.parse(r.payload as string) as Record<string, unknown>,
  };
}

function auditString(value: unknown, label: string): string {
  if (typeof value !== "string") throw new CoreError(`mail history: malformed ${label}`);
  return value;
}

function auditNumber(value: unknown, label: string): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new CoreError(`mail history: malformed ${label}`);
  }
  return value;
}

function auditUrgency(value: unknown, label: string): Urgency {
  if (typeof value !== "string" || !(MESSAGE_URGENCIES as readonly string[]).includes(value)) {
    throw new CoreError(`mail history: malformed ${label}`);
  }
  return value as Urgency;
}

function auditCancellationReason(value: unknown, label: string): MailCancellationReason {
  // Every pre-reason `mail.canceled` row came from cancelMessage, so the
  // backward-compatible interpretation is an explicit request.
  if (value === undefined) return "requested";
  if (typeof value !== "string" || !(MAIL_CANCELLATION_REASONS as readonly string[]).includes(value)) {
    throw new CoreError(`mail history: malformed ${label}`);
  }
  return value as MailCancellationReason;
}

function auditMailOrigin(value: unknown, label: string): MailOrigin {
  if (typeof value !== "string" || !(MAIL_ORIGINS as readonly string[]).includes(value)) {
    throw new CoreError(`mail history: malformed ${label}`);
  }
  return value as MailOrigin;
}

function boundedUtf8Preview(value: string, maxBytes: number): { value: string; truncated: boolean } {
  let preview = "";
  let bytes = 0;
  for (const character of value) {
    const characterBytes = Buffer.byteLength(character, "utf8");
    if (bytes + characterBytes > maxBytes) return { value: preview, truncated: true };
    preview += character;
    bytes += characterBytes;
  }
  return { value: preview, truncated: false };
}

function decodeBoundedUtf8Hex(value: unknown, maxBytes: number, label: string): Buffer {
  if (typeof value !== "string") throw new CoreError(`mail history: malformed ${label}`);
  const bytes = Buffer.from(value, "hex");
  const decoded = new TextDecoder("utf-8").decode(bytes);
  return Buffer.from(boundedUtf8Preview(decoded, maxBytes).value, "utf8");
}

function mailHistoryProjectionString(value: unknown, label: string): string {
  if (!(value instanceof Uint8Array)) throw new CoreError(`mail history: malformed ${label}`);
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(value);
  } catch {
    throw new CoreError(`mail history: malformed UTF-8 ${label}`);
  }
}

function mailHistoryText(row: Row, label: string): { sender: string; senderTruncated: boolean; body: string; bodyTruncated: boolean } {
  if (row.live_sender == null) {
    return {
      sender: mailHistoryProjectionString(row.sender, `${label} sender`),
      senderTruncated: Number(row.sender_truncated) === 1,
      body: mailHistoryProjectionString(row.body, `${label} body`),
      bodyTruncated: Number(row.body_truncated) === 1,
    };
  }
  const sender = boundedUtf8Preview(String(row.live_sender), MAIL_HISTORY_SENDER_PREVIEW_BYTES);
  const body = boundedUtf8Preview(String(row.live_body), MAIL_HISTORY_BODY_PREVIEW_BYTES);
  return {
    sender: sender.value,
    senderTruncated: sender.truncated || Number(row.live_sender_chars) > MAIL_HISTORY_SENDER_PREVIEW_BYTES,
    body: body.value,
    bodyTruncated: body.truncated || Number(row.live_body_chars) > MAIL_HISTORY_BODY_PREVIEW_BYTES,
  };
}

function mailHistoryEnqueue(row: Row): MailHistoryMessage {
  const seq = auditNumber(row.seq, "mail.enqueued seq");
  return {
    seq,
    messageId: auditNumber(row.message_id, `mail.enqueued message.id at seq ${seq}`),
    beeId: auditString(row.bee_id, `mail.enqueued message.beeId at seq ${seq}`),
    ...mailHistoryText(row, `mail.enqueued message at seq ${seq}`),
    priority: auditNumber(row.priority, `mail.enqueued message.priority at seq ${seq}`),
    urgency: auditUrgency(row.urgency ?? "next", `mail.enqueued message.urgency at seq ${seq}`),
    enqueuedAt: auditNumber(row.enqueued_at, `mail.enqueued message.enqueuedAt at seq ${seq}`),
    expeditedAt: null,
    lifecycle: { state: "queued" },
  };
}

function mailPendingMessage(row: Row): MailPendingMessage {
  const id = auditNumber(row.message_id, "pending message id");
  return {
    id,
    beeId: auditString(row.bee_id, `pending beeId for message ${id}`),
    origin: auditMailOrigin(row.origin, `pending origin for message ${id}`),
    ...mailHistoryText(row, `pending message ${id}`),
    priority: auditNumber(row.priority, `pending priority for message ${id}`),
    urgency: auditUrgency(row.current_urgency, `pending urgency for message ${id}`),
    enqueuedAt: auditNumber(row.enqueued_at, `pending enqueuedAt for message ${id}`),
  };
}

function gatewayRowOf(row: Row): GatewayRow {
  return { name: String(row.name), url: String(row.url), tokenIssuer: row.token_issuer == null ? null : String(row.token_issuer), principal: String(row.principal), registeredAt: Number(row.registered_at), updatedAt: Number(row.updated_at) };
}

export class CoreStore {
  readonly path: string;
  private readonly effectLedger: EffectLedger;
  private readonly executionLedger: ExecutionLedger;
  private readonly executionStarts: ExecutionStarts;
  private executionKey: string | null = null;
  private readonly db: DatabaseSync;
  private readonly now: () => number;
  private readonly random: () => number;
  private readonly maxAttempts: number;
  private readonly backoffBaseMs: number;
  private readonly threadWriterLockRetryWindowMs: number;
  private readonly maxRpcIdempotencyRows: number;
  private readonly asleepMailBatchMsForBee: ((bee: BeeRow) => number | null) | null;
  private readonly asleepMailBatchConfigured: () => boolean;
  private darkWakeHoldForBee: ((beeId: string) => BeeDarkWakeHold | null) | null = null;
  private darkWakeMetaCache: { sched: Set<string>; sleepAll: Set<string>; sleepPending: Set<string> } | null = null;
  private readonly multilineUnsupportedActive = new Map<number, { beeId: string; generation: number }>();
  private readonly stmts = new Map<string, ReturnType<DatabaseSync["prepare"]>>();
  private readonly pendingStartBoundAtCache = new Map<string, {generation: number; at: number | null}>();
  private txDepth = 0;
  private pendingOpen: Steps<void> | null = null;
  private readonly testMigrationSteps: (() => Steps<void>) | null;
  private commitCallbacks: Array<() => void> = [];
  private readonly changeListeners = new Set<(change: StoreChange) => void>();
  private cachedAuditSeq: number | null = null;
  private mailHistoryProjectionSeq: number | null = null;
  private closed = false;
  private onlineBackup: Promise<StoreBackupResult> | null = null;
  private onlineBackupRestarts = 0;
  private rpcIdempotencyRedaction: RpcIdempotencyRedactionReceipt | null = null;
  /** Commands requeued running→queued by open() (B5 boot replay); reported by reconcileAtBoot. */
  private bootRequeuedCommandIds: number[] = [];

  constructor(path: string, opts: CoreStoreOptions = {}, open: "now" | "paced" = "now") {
    this.path = path;
    this.testMigrationSteps = opts.testMigrationSteps ?? null;
    this.now = opts.now ?? Date.now;
    this.random = opts.random ?? Math.random;
    this.maxAttempts = opts.maxAttempts ?? 5;
    this.backoffBaseMs = opts.backoffBaseMs ?? 30_000;
    this.threadWriterLockRetryWindowMs = opts.threadWriterLockRetryWindowMs ?? THREAD_WRITER_LOCKED_AUTO_RETRY_WINDOW_MS;
    this.maxRpcIdempotencyRows = opts.maxRpcIdempotencyRows ?? 10_000;
    this.asleepMailBatchMsForBee = opts.asleepMailBatchMsForBee ?? null;
    this.asleepMailBatchConfigured = opts.asleepMailBatchConfigured ?? (() => true);
    this.db = opts.connection ?? new DatabaseSync(path);
    this.effectLedger = new EffectLedger(this.db, this.now);
    this.executionLedger = new ExecutionLedger(this.db, this.now, () => this.effectCoverage(), (kind, beeId, data) => { this.audit(kind, beeId, data); }, claim => this.executionStarts.assertAdvance(claim));
    this.executionStarts = new ExecutionStarts(this.db, claim => this.executionLedger.validateCurrent(claim), (kind,beeId,data) => { this.audit(kind,beeId,data); }, key => this.executionLedger.spawnStarted(key), key => this.executionLedger.spawnUnknown(key));
    const opening = this.openSteps(path, opts);
    if (open === "paced") this.pendingOpen = opening;
    else runSteps(opening);
  }

  static async openPaced(path: string, opts: CoreStoreOptions, pacer: LoopPacer): Promise<CoreStore> {
    const store = new CoreStore(path, opts, "paced");
    const opening = store.pendingOpen!;
    store.pendingOpen = null;
    await pacer.run(opening);
    return store;
  }

  private *openSteps(path: string, opts: CoreStoreOptions): Steps<void> {
    try {
      // Fail immediately (no waiting) if another writer holds the lock.
      this.db.exec("PRAGMA busy_timeout = 0");
      // B9: WAL + EXCLUSIVE — the first write below acquires an exclusive lock that is
      // held until close(); any second connection's first access throws SQLITE_BUSY.
      this.db.exec("PRAGMA locking_mode = EXCLUSIVE");
      this.db.exec("PRAGMA journal_mode = WAL");
      // Production durability. Tests pass `ephemeral` to skip fsync; B9 locking
      // and crash/reopen-in-process semantics stay intact.
      this.db.exec(opts.ephemeral ? "PRAGMA synchronous = OFF" : "PRAGMA synchronous = NORMAL");
      if (opts.ephemeral) {
        this.db.exec("PRAGMA temp_store = MEMORY");
        this.db.exec("PRAGMA cache_size = -8000");
      } else {
        this.db.exec(`PRAGMA cache_size = -${STORE_PAGE_CACHE_KIB}`);
      }
      this.db.exec("PRAGMA foreign_keys = ON");
      const hasMeta = this.db.prepare("SELECT 1 FROM sqlite_master WHERE name='meta' AND type='table'").get();
      const stored = hasMeta ? this.readableStoredSchema().stored : 1;
      const existing = this.db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' LIMIT 1").get();
      if (existing && path !== ":memory:" && stored < SCHEMA_VERSION && !opts.upgradeBackupTaken) this.backup(storeSourceBuild(this.db));
      this.db.exec(SCHEMA_SQL);
      const questionsDdl = String((this.db.prepare("SELECT sql FROM sqlite_master WHERE name = 'questions'").get() as Row).sql);
      const rebuildQuestions = !questionsDdl.includes("'dismissed'") && /CHECK\s*\(\s*status\s+IN/i.test(questionsDdl);
      if (rebuildQuestions) this.db.exec("PRAGMA foreign_keys = OFF");
      try { yield* this.txSteps(this.openTransactionSteps(opts, rebuildQuestions)); } finally { if (rebuildQuestions) this.db.exec("PRAGMA foreign_keys = ON"); }
    } catch (err) {
      this.stmts.clear();
      try {
        this.db.close();
      } catch {
        /* already unusable */
      }
      if (err instanceof CoreError) throw err;
      throw new SecondWriterError(path, err);
    }
  }

  private *openTransactionSteps(opts: CoreStoreOptions, rebuildQuestions: boolean): Steps<void> {
    // Version gate + explicit migrations FIRST (before any other write
    // touches possibly-old tables), atomically with the stamp.
    yield* this.schemaVersionSteps();
    if (opts.buildIdentity) this.db.prepare("INSERT INTO meta(key,value) VALUES('store_build_identity',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run(opts.buildIdentity);
    try { this.effectLedger.open(); this.executionLedger.open(); this.executionStarts.open(); }
    catch (error) {
      if (error instanceof CoreError) throw error;
      throw new CoreError("Effect ledger initialization failed; store recovery required");
    }
    // Guaranteed write on open: takes the exclusive lock now, not lazily.
    this.stmt(
      "INSERT INTO meta(key, value) VALUES('opened_at', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
    ).run(String(this.now()));
    this.bootRequeueRunningCommands();
    if (rebuildQuestions) this.assertQuestionMigrationForeignKeys();
    this.ensureDarkWakeMetaCache();
    this.pruneStaleDarkWakeScheduleKeysAtBoot();
  }

  backup(sourceBuild: string): StoreBackupResult {
    return backupStore(this.db, this.path, sourceBuild);
  }

  private totalChanges(): number {
    return Number((this.stmt("SELECT total_changes() AS n").get() as Row).n);
  }

  private metaNumber(key: string): number | null {
    const row = this.stmt("SELECT value FROM meta WHERE key = ?").get(key) as Row | undefined;
    const value = row === undefined ? Number.NaN : Number(row.value);
    return Number.isFinite(value) ? value : null;
  }

  private putMetaNumber(key: string, value: number): void {
    this.stmt("INSERT INTO meta(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(key, String(value));
  }

  retentionLastPassAt(): number | null {
    return this.metaNumber("store_retention_last_pass_at");
  }

  auditRetentionFloorSeq(): number {
    return this.metaNumber("store_retention_audit_floor_seq") ?? 0;
  }

  pruneRetained(now: number = this.now()): StoreRetentionSlice {
    return this.tx(() => {
      const cutoff = now - STORE_RETENTION.windowMs;
      const floor = this.auditRetentionFloorSeq();
      this.backfillMailHistoryEnqueues();
      const projection = this.metaNumber("mail_history_projection_seq") ?? 0;
      const rows = this.stmt(
        `SELECT seq, ts, kind,
                CASE WHEN kind IN ('mail.confirmation_prepared','mail.confirmation_released','mail.delivery_fallback_prepared') AND json_valid(payload)
                     THEN json_extract(payload, '$.row.messageId') END AS message_id
         FROM audit WHERE seq > ? ORDER BY seq LIMIT ?`,
      ).all(floor, STORE_RETENTION.sliceAuditRows) as Row[];
      const expired: number[] = [];
      let examined = floor;
      let insideWindow = rows.length < STORE_RETENTION.sliceAuditRows;
      for (const row of rows) {
        const ts = Number(row.ts);
        if (ts >= cutoff && ts <= now) { insideWindow = true; break; }
        examined = Number(row.seq);
        if (ts > now) continue;
        const retention = auditRetention(String(row.kind));
        if (retention === "kept") continue;
        if (retention === "kept_above_mail_projection" && examined > projection) continue;
        if (retention === "kept_while_message_undelivered" && !this.auditMessageSettled(row.message_id)) continue;
        expired.push(examined);
      }
      if (expired.length > 0) this.stmt("DELETE FROM audit WHERE seq IN (SELECT value FROM json_each(?))").run(JSON.stringify(expired));
      if (examined !== floor) this.putMetaNumber("store_retention_audit_floor_seq", examined);
      const commands = Number(this.stmt(
        `DELETE FROM commands WHERE id IN (
           SELECT id FROM commands INDEXED BY commands_ready
           WHERE status IN ('done','failed') AND next_attempt_at < ? AND COALESCE(finished_at, enqueued_at) < ?
           LIMIT ?)`,
      ).run(cutoff, cutoff, STORE_RETENTION.sliceCommandRows).changes);
      const mailHistory = this.pruneMailHistorySlice();
      const done = insideWindow && commands < STORE_RETENTION.sliceCommandRows && mailHistory.done;
      if (done) this.putMetaNumber("store_retention_last_pass_at", now);
      return { auditRows: expired.length, commands, mailHistoryCopiesCleared: mailHistory.cleared, mailHistoryOrphansRemoved: mailHistory.removed, floorSeq: examined, done };
    });
  }

  private pruneMailHistorySlice(): { cleared: number; removed: number; done: boolean } {
    const floor = this.metaNumber("mail_history_text_floor_seq") ?? 0;
    const rows = this.stmt(
      `SELECT h.seq, m.id IS NOT NULL AS in_mailbox, b.id IS NOT NULL AS bee_exists, length(h.sender) + length(h.body) AS copied_bytes
       FROM mail_history_enqueues h
       LEFT JOIN mailbox m ON m.id = h.message_id
       LEFT JOIN bees b ON b.id = h.bee_id
       WHERE h.seq > ? ORDER BY h.seq LIMIT ?`,
    ).all(floor, STORE_RETENTION.sliceMailHistoryRows) as Row[];
    const orphans = rows.filter(row => Number(row.bee_exists) === 0).map(row => Number(row.seq));
    const duplicates = rows.filter(row => Number(row.bee_exists) === 1 && Number(row.in_mailbox) === 1 && Number(row.copied_bytes) > 0).map(row => Number(row.seq));
    if (duplicates.length > 0) this.stmt("UPDATE mail_history_enqueues SET sender = X'', sender_truncated = 0, body = X'', body_truncated = 0 WHERE seq IN (SELECT value FROM json_each(?))").run(JSON.stringify(duplicates));
    if (orphans.length > 0) this.stmt("DELETE FROM mail_history_enqueues WHERE seq IN (SELECT value FROM json_each(?))").run(JSON.stringify(orphans));
    const last = rows[rows.length - 1];
    if (last) this.putMetaNumber("mail_history_text_floor_seq", Number(last.seq));
    return { cleared: duplicates.length, removed: orphans.length, done: rows.length < STORE_RETENTION.sliceMailHistoryRows };
  }

  private auditMessageSettled(messageId: unknown): boolean {
    if (typeof messageId !== "number" || !Number.isSafeInteger(messageId)) return false;
    const row = this.stmt("SELECT delivered_at FROM mailbox WHERE id = ?").get(messageId) as Row | undefined;
    return row === undefined || row.delivered_at !== null;
  }

  backupOnline(sourceBuild: string, options: Omit<OnlineBackupOptions, "restarts"> = {}): Promise<StoreBackupResult> {
    if (this.onlineBackup) return Promise.reject(new StoreBackupError("A store backup is already running"));
    this.onlineBackupRestarts = 0;
    const run = backupStoreOnline(this.db, this.path, sourceBuild, { ...options, restarts: () => this.onlineBackupRestarts }).finally(() => { this.onlineBackup = null; });
    this.onlineBackup = run;
    return run;
  }

  private assertQuestionMigrationForeignKeys(): void {
    const tables = this.db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map(row => String(row.name));
    const quote = (name: string) => '"' + name.replaceAll('"', '""') + '"';
    const references = new Map(tables.map(table => [table, this.db.prepare(`PRAGMA foreign_key_list(${quote(table)})`).all().map(row => String(row.table).toLowerCase())]));
    const affected = new Set(["questions"]);
    for (let changed = true; changed;) {
      changed = false;
      for (const [table, parents] of references) if (!affected.has(table.toLowerCase()) && parents.some(parent => affected.has(parent))) { affected.add(table.toLowerCase()); changed = true; }
    }
    for (const table of tables) if (affected.has(table.toLowerCase()) && this.db.prepare(`PRAGMA foreign_key_check(${quote(table)})`).all().length) throw new CoreError(`Question schema migration violates foreign keys in ${table}`);
  }

  quickCheck(): { ok: boolean; results: string[] } {
    if (this.txDepth > 0) throw new CoreError("Integrity check requires a settled transaction");
    const results = this.db.prepare("PRAGMA quick_check").all().map(row => String(row.quick_check));
    return { ok: results.length === 1 && results[0] === "ok", results };
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.stmts.clear();
    this.db.close();
  }

  /** Reuse StatementSync objects. `prepare()` on every dumpState/getBee is the sim hot path. */
  private stmt(sql: string): ReturnType<DatabaseSync["prepare"]> {
    const cached = this.stmts.get(sql);
    if (cached) return cached;
    const created = this.db.prepare(sql);
    this.stmts.set(sql, created);
    return created;
  }

  // -------------------------------------------------------------------------
  // internals
  // -------------------------------------------------------------------------

  /** Serialize every write into one IMMEDIATE transaction; nested calls join the outer tx. */
  private *txSteps<T>(steps: Steps<T>): Steps<T> {
    if (this.txDepth > 0) throw new CoreError("txSteps cannot nest inside a transaction");
    this.db.exec("BEGIN IMMEDIATE");
    this.txDepth = 1;
    try {
      const result = yield* steps;
      this.db.exec("COMMIT");
      const callbacks = this.commitCallbacks;
      this.commitCallbacks = [];
      for (const callback of callbacks) queueMicrotask(callback);
      return result;
    } catch (err) {
      this.commitCallbacks = [];
      this.cachedAuditSeq = null;
      this.mailHistoryProjectionSeq = null;
      this.darkWakeMetaCache = null;
      try { this.db.exec("ROLLBACK"); } catch { /* rollback after failed commit */ }
      throw err;
    } finally {
      this.txDepth = 0;
    }
  }

  private tx<T>(fn: () => T): T {
    if (this.txDepth > 0) {
      this.txDepth += 1;
      try {
        return fn();
      } finally {
        this.txDepth -= 1;
      }
    }
    const changesBefore = this.onlineBackup ? this.totalChanges() : null;
    this.db.exec("BEGIN IMMEDIATE");
    this.txDepth = 1;
    try {
      const result = fn();
      this.db.exec("COMMIT");
      const callbacks = this.commitCallbacks;
      this.commitCallbacks = [];
      for (const callback of callbacks) queueMicrotask(callback);
      return result;
    } catch (err) {
      this.commitCallbacks = [];
      this.cachedAuditSeq = null;
      this.mailHistoryProjectionSeq = null;
      this.darkWakeMetaCache = null;
      try {
        if (changesBefore !== null && this.totalChanges() !== changesBefore) this.onlineBackupRestarts += 1;
        this.db.exec("ROLLBACK");
      } catch {
        /* rollback after failed commit */
      }
      throw err;
    } finally {
      this.txDepth = 0;
    }
  }

  /** Reserve all history before migration mints any missing handle. A deleted
   * pre-v10 UUID may have no known spelling, but still needs a tombstone. */
  private reserveLegacyBeeReferences(): void {
    const reserveAlias = (value: string | null): void => {
      if (value) this.stmt("INSERT OR IGNORE INTO bee_handle_reservations(handle) VALUES(?)").run(value);
    };
    // Living rows win the per-UUID claim; the independent alias set keeps every
    // spelling even when pre-v30 code reused the same UUID after deletion.
    this.db.exec(`INSERT OR IGNORE INTO bee_reference_claims(bee_id, handle, human_ref, issuing_namespace)
      SELECT id, handle, human_ref, issuing_namespace FROM bees`);
    for (const row of this.stmt("SELECT id, handle FROM bees").iterate() as Iterable<Row>) {
      reserveAlias(row.handle as string | null);
      if (HANDLE_RE.test(String(row.id))) reserveAlias(String(row.id));
    }
    const historical = this.stmt("SELECT seq, payload FROM audit WHERE kind = 'bee.created' ORDER BY seq DESC");
    for (const row of historical.iterate() as Iterable<Row>) {
      let value: unknown;
      try { value = JSON.parse(String(row.payload)); } catch { value = null; }
      const bee = value !== null && typeof value === "object" && !Array.isArray(value) && "bee" in value ? value.bee : null;
      const fields: string[] = [];
      let id: string | null = null;
      let handle: string | null = null;
      if (bee === null || typeof bee !== "object" || Array.isArray(bee)) fields.push(value === null ? "payload" : "bee");
      else {
        if ("id" in bee && typeof bee.id === "string" && bee.id.length > 0 && Buffer.byteLength(bee.id) <= MAX_BEE_ID_BYTES) id = bee.id;
        else fields.push("bee.id");
        if ("handle" in bee && bee.handle !== null) {
          if (typeof bee.handle === "string" && HANDLE_RE.test(bee.handle)) handle = bee.handle;
          else fields.push("bee.handle");
        }
      }
      if (fields.length) this.stmt("INSERT OR IGNORE INTO meta(key, value) VALUES(?, ?)").run(`legacy_bee_reference_unknown:${row.seq}`, JSON.stringify({ state: "unknown", fields }));
      if (id) this.stmt("INSERT OR IGNORE INTO bee_reference_claims(bee_id, handle) VALUES(?, ?)").run(id, handle);
      reserveAlias(handle);
      if (id && HANDLE_RE.test(id)) reserveAlias(id);
    }
  }

  /**
   * Schema-version discipline (spec 06 §6, mirrored by apiaryd): the store is
   * stamped with SCHEMA_VERSION; a store whose min_reader_schema is above it is
   * refused with a typed error; an OLDER (or pre-stamp v1) store is migrated here by
   * explicit code — no silent bumps. Runs inside the open() transaction so
   * migration + stamp commit atomically.
   */
  private *schemaVersionSteps(): Steps<void> {
    const { stored, minReader } = this.readableStoredSchema();
    this.db.exec(HUMAN_OUTPUT_SQL);
    const ddl = String((this.db.prepare("SELECT sql FROM sqlite_master WHERE name = 'questions'").get() as Row).sql);
    if (!ddl.includes("'dismissed'")) {
      if (/CHECK\s*\(\s*status\s+IN/i.test(ddl)) {
        const objects = this.db.prepare("SELECT type,name,sql FROM sqlite_master WHERE sql IS NOT NULL AND (type IN ('view','trigger') OR (type = 'index' AND tbl_name = 'questions')) ORDER BY type,name").all() as Row[];
        this.db.exec(QUESTIONS_TABLE_SQL.split("CREATE INDEX")[0]!.replace("CREATE TABLE IF NOT EXISTS questions", "CREATE TABLE questions_new"));
        const columns = "id,bee_id,generation,text,options,status,answer,asked_at,answered_at,answered_by,delivery_message_id" + (ddl.includes("'withdrawn'") ? ",withdrawal_reason,withdrawn_at" : "");
        this.db.exec(`INSERT INTO questions_new(${columns}) SELECT ${columns} FROM questions`);
        for (const type of ["trigger", "view"]) for (const object of objects.filter(object => object.type === type)) this.db.exec(`DROP ${type.toUpperCase()} "${String(object.name).replaceAll('"', '""')}"`);
        this.db.exec("DROP TABLE questions");
        this.db.exec("ALTER TABLE questions_new RENAME TO questions");
        for (const type of ["index", "view", "trigger"]) for (const object of objects.filter(object => object.type === type)) this.db.exec(String(object.sql));
        this.db.exec(QUESTIONS_TABLE_SQL);
      } else {
        const columns = new Set((this.stmt("SELECT name FROM pragma_table_info('questions')").all() as Row[]).map(column => String(column.name)));
        for (const [name, type] of [["withdrawal_reason", "TEXT"], ["withdrawn_at", "INTEGER"], ["dismissed_at", "INTEGER"], ["dismissed_by", "TEXT"], ["dismissal_message_id", "INTEGER"]] as const) {
          if (!columns.has(name)) this.db.exec(`ALTER TABLE questions ADD COLUMN ${name} ${type}`);
        }
      }
    }
    this.db.exec("CREATE INDEX IF NOT EXISTS questions_dismissal_message ON questions(dismissal_message_id) WHERE dismissal_message_id IS NOT NULL");
    const needsHumanRefMigration = stored < 30;
    if (needsHumanRefMigration && !this.stmt("SELECT 1 FROM meta WHERE key = 'human_ref_installation_id'").get()) {
      this.stmt("INSERT INTO meta(key, value) VALUES('human_ref_installation_id', ?)").run(randomUUID());
    }
    this.db.exec(HUMAN_FIRST_SQL);
    this.db.exec(MAIL_BATCHING_SQL);
    this.humanRefInstallationId(); // Missing/corrupt completed-v30 identity never silently remints.
    if (stored < SCHEMA_VERSION) {
      // v1 → v2: additive idempotency_key column on commands. A FRESH database
      // already has the column from SCHEMA_SQL (also unstamped, so it takes
      // this path too) — the pragma check makes the ALTER apply only to real
      // v1 stores.
      const cols = this.stmt("SELECT name FROM pragma_table_info('commands')").all() as Row[];
      if (!cols.some((c) => c.name === "idempotency_key")) {
        this.db.exec("ALTER TABLE commands ADD COLUMN idempotency_key TEXT");
      }
      // v26: widen the closed command vocabulary, preserving ids and receipts.
      const commandsDdl = String((this.db.prepare("SELECT sql FROM sqlite_master WHERE name = 'commands'").get() as Row).sql);
      if (!commandsDdl.includes("'reconnect_tools'")) {
        const columns = "id,verb,bee_id,args,target_generation,status,attempts,next_attempt_at,enqueued_at,finished_at,failure_cause,idempotency_key";
        const sequence = Number((this.db.prepare("SELECT seq FROM sqlite_sequence WHERE name = 'commands'").get() as Row | undefined)?.seq ?? 0);
        this.db.exec("ALTER TABLE commands RENAME TO commands_v25");
        this.db.exec(commandsDdl.replace("'delete'", "'delete','reconnect_tools'"));
        this.db.exec(`INSERT INTO commands(${columns}) SELECT ${columns} FROM commands_v25`);
        this.db.exec("DROP TABLE commands_v25");
        this.db.prepare("UPDATE sqlite_sequence SET seq = MAX(seq, ?) WHERE name = 'commands'").run(sequence);
        this.db.exec(SCHEMA_SQL); // restore the command indexes removed with the old table
      }
      yield;
      // v2 → v3: additive bee columns (provider_session_id, env, imported_from);
      // v3 → v4: spawn_failures; v4 → v5: args. Same discipline: add iff
      // missing, so fresh and v1 stores (whose bees table was just created in
      // full) are untouched.
      this.addMissingColumns("bees", BEES_ADDITIVE_COLUMNS);
      // v7 → v8: additive urgency column on mailbox (spec 01 Q2 amendment).
      const mailCols = new Set(
        (this.stmt("SELECT name FROM pragma_table_info('mailbox')").all() as Row[]).map((c) => String(c.name)),
      );
      for (const [name, ddl] of MAILBOX_ADDITIVE_COLUMNS) {
        if (!mailCols.has(name)) this.db.exec(`ALTER TABLE mailbox ADD COLUMN ${ddl}`);
      }
      // v8 → v9: additive boot_evidence column on runtimes (synthetic-boot
      // budget). Existing rows migrate as NULL — never treated as synthetic,
      // so a pre-migration live runtime is never punished retroactively.
      const runtimeCols = new Set(
        (this.stmt("SELECT name FROM pragma_table_info('runtimes')").all() as Row[]).map((c) => String(c.name)),
      );
      for (const [name, ddl] of RUNTIMES_ADDITIVE_COLUMNS) {
        if (!runtimeCols.has(name)) this.db.exec(`ALTER TABLE runtimes ADD COLUMN ${ddl}`);
      }
      // v16 → v17: provider-declared expiry on flags. Open resource_blocked
      // rows written by an older build already carry the adapter's textual
      // "resets <ISO>" hint; lift it into the column so a wall recorded before
      // this build still expires instead of blocking the bee forever.
      const flagCols = new Set(
        (this.stmt("SELECT name FROM pragma_table_info('flags')").all() as Row[]).map((c) => String(c.name)),
      );
      for (const [name, ddl] of FLAGS_ADDITIVE_COLUMNS) {
        if (!flagCols.has(name)) this.db.exec(`ALTER TABLE flags ADD COLUMN ${ddl}`);
      }
      if (!flagCols.has("resets_at")) {
        const open = this.stmt(
          "SELECT id, detail FROM flags WHERE cleared_at IS NULL AND flag = 'resource_blocked'",
        ).all() as Row[];
        for (const f of open) {
          const resetsAt = resetsAtFromDetail(String(f.detail));
          if (resetsAt != null) this.stmt("UPDATE flags SET resets_at = ? WHERE id = ?").run(resetsAt, Number(f.id));
        }
      }
      const accountCols = new Set(
        (this.stmt("SELECT name FROM pragma_table_info('accounts')").all() as Row[]).map((c) => String(c.name)),
      );
      if (!accountCols.has("weekly_ceiling")) {
        this.db.exec(
          "ALTER TABLE accounts ADD COLUMN weekly_ceiling INTEGER CHECK (weekly_ceiling IS NULL OR (weekly_ceiling BETWEEN 1 AND 100))",
        );
      }
      // v32 → v33: pause ownership. Rows paused before the column existed were operator pauses.
      if (!accountCols.has("paused_by")) {
        this.db.exec("ALTER TABLE accounts ADD COLUMN paused_by TEXT CHECK (paused_by IS NULL OR paused_by IN ('operator','quota','lease'))");
        this.db.exec("ALTER TABLE accounts ADD COLUMN paused_owner TEXT");
        this.db.exec("ALTER TABLE accounts ADD COLUMN paused_at INTEGER");
        this.db.exec("UPDATE accounts SET paused_by = 'operator', paused_at = updated_at WHERE status = 'paused'");
      }
      // v34 → v35: why the status last changed and when the login itself ends.
      if (!accountCols.has("status_reason")) this.db.exec("ALTER TABLE accounts ADD COLUMN status_reason TEXT");
      if (!accountCols.has("refresh_token_expires_at")) this.db.exec("ALTER TABLE accounts ADD COLUMN refresh_token_expires_at INTEGER");
      // v55 → v56: the credential share and its authority epoch live on the account row.
      if (!accountCols.has("share_id")) {
        this.db.exec("ALTER TABLE accounts ADD COLUMN share_id TEXT");
        this.db.exec("ALTER TABLE accounts ADD COLUMN share_epoch INTEGER CHECK (share_epoch IS NULL OR share_epoch >= 1)");
      }
      // v34 → v35: the authority phase CHECK gains 'login_required' and the
      // row gains two nullable columns. SQLite cannot widen a CHECK in place,
      // so rebuild and carry the v27 columns across by name.
      const authorityDdl = this.stmt("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'account_credential_authorities'").get() as Row | undefined;
      if (authorityDdl !== undefined && !String(authorityDdl.sql).includes("'login_required'")) {
        const carried = ACCOUNT_CREDENTIAL_AUTHORITIES_V27_COLUMNS.join(", ");
        this.db.exec("ALTER TABLE account_credential_authorities RENAME TO account_credential_authorities_v34");
        this.db.exec(ACCOUNT_CREDENTIAL_AUTHORITIES_TABLE_SQL);
        this.db.exec(`INSERT INTO account_credential_authorities(${carried}) SELECT ${carried} FROM account_credential_authorities_v34`);
        this.db.exec("DROP TABLE account_credential_authorities_v34");
      }
      const handoffAuthorityDdl = this.stmt("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'account_credential_authorities'").get() as Row;
      if (!String(handoffAuthorityDdl.sql).includes("'handing_off'")) {
        const carried = "account,phase,generation,expires_at,operation_key,updated_at,refresh_token_expires_at,failure" + ((this.stmt("SELECT name FROM pragma_table_info('account_credential_authorities')").all() as Row[]).some(column => column.name === "authority_instance_id") ? ",authority_instance_id" : "");
        this.db.exec("ALTER TABLE account_credential_authorities RENAME TO account_credential_authorities_v36");
        this.db.exec(ACCOUNT_CREDENTIAL_AUTHORITIES_TABLE_SQL);
        this.db.exec(`INSERT INTO account_credential_authorities(${carried}) SELECT ${carried} FROM account_credential_authorities_v36`);
        this.db.exec("DROP TABLE account_credential_authorities_v36");
      }
      const authorityColumns = this.stmt("SELECT name FROM pragma_table_info('account_credential_authorities')").all() as Row[];
      if (!authorityColumns.some(column => column.name === "authority_instance_id")) this.db.exec("ALTER TABLE account_credential_authorities ADD COLUMN authority_instance_id TEXT");
      // v11 → v12: typed account-limit failure class. Existing unreadable
      // rows stay null until the next bounded limits sweep refreshes them.
      const accountLimitCols = new Set(
        (this.stmt("SELECT name FROM pragma_table_info('account_limits')").all() as Row[]).map((c) => String(c.name)),
      );
      if (!accountLimitCols.has("unreadable_reason")) {
        this.db.exec(
          "ALTER TABLE account_limits ADD COLUMN unreadable_reason TEXT CHECK (unreadable_reason IS NULL OR unreadable_reason IN ('unsupported','auth_expired','auth_failed','provider_error','timeout'))",
        );
      }
      // v12 → v13: provider-authored display buckets. Existing rows have no
      // extra buckets; the standard routing windows remain untouched.
      if (!accountLimitCols.has("display_windows")) {
        this.db.exec("ALTER TABLE account_limits ADD COLUMN display_windows TEXT NOT NULL DEFAULT '[]'");
      }
      // v19 -> v20: null means the provider did not expose earned resets.
      // JSON preserves count-only responses separately from an empty array.
      if (!accountLimitCols.has("rate_limit_reset_credits")) {
        this.db.exec("ALTER TABLE account_limits ADD COLUMN rate_limit_reset_credits TEXT");
      }
      // v18 → v19: the unreadable_reason CHECK gains 'refresh_deferred'.
      // SQLite cannot widen a CHECK in place, so rebuild the table and carry
      // the rows across by name (an ALTER-migrated store appends columns in
      // a different order than a fresh one).
      const limitsDdl = this.stmt(
        "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'account_limits'",
      ).get() as Row | undefined;
      if (limitsDdl !== undefined && !String(limitsDdl.sql).includes("refresh_deferred")) {
        const carried = [
          "account", "fetched_at", "readable", "unreadable_reason", "error", "plan",
          "five_hour_pct", "five_hour_resets_at", "five_hour_minutes",
          "weekly_pct", "weekly_resets_at", "weekly_minutes",
          "fable_weekly_pct", "fable_resets_at", "fable_minutes", "display_windows",
        ].join(", ");
        this.db.exec("ALTER TABLE account_limits RENAME TO account_limits_v18");
        this.db.exec(ACCOUNT_LIMITS_TABLE_SQL);
        this.db.exec(`INSERT INTO account_limits(${carried}) SELECT ${carried} FROM account_limits_v18`);
        this.db.exec("DROP TABLE account_limits_v18");
      }
      if (needsHumanRefMigration) this.reserveLegacyBeeReferences();
      yield;
      // v9 → v10: mint display handles for existing bees. An imported bee
      // whose old id already IS a pretty handle (CL.7920-style) keeps it —
      // the operator's known references survive the cutover.
      const unhandled = this.stmt("SELECT id, agent FROM bees WHERE handle IS NULL").all() as Row[];
      for (const b of unhandled) {
        const id = String(b.id);
        const keepOldId =
          HANDLE_RE.test(id) &&
          this.stmt("SELECT 1 FROM bees WHERE handle = ?").get(id) === undefined;
        const handle = keepOldId ? id : this.mintHandle(String(b.agent));
        this.stmt("UPDATE bees SET handle = ? WHERE id = ?").run(handle, id);
        this.stmt("UPDATE bee_reference_claims SET handle = ? WHERE bee_id = ?").run(handle, id);
        this.stmt("INSERT OR IGNORE INTO bee_handle_reservations(handle) VALUES(?)").run(handle);
        yield;
      }
    }
    yield;
    // These indexes need their columns, so they are created here
    // — after the migration — not in SCHEMA_SQL.
    this.db.exec(FLAGS_EXPIRY_INDEX_SQL);
    this.db.exec(IDEMPOTENCY_INDEX_SQL);
    if (needsHumanRefMigration) this.db.exec("DROP INDEX IF EXISTS bees_handle");
    this.db.exec(HANDLE_INDEX_SQL);
    this.db.exec("CREATE UNIQUE INDEX IF NOT EXISTS bees_human_ref ON bees(human_ref COLLATE NOCASE) WHERE human_ref IS NOT NULL");
    this.db.exec(BEES_ACTIVE_MOVE_INDEX_SQL);
    this.db.exec(BEES_ACTIVE_HANDOFF_INDEX_SQL);
    this.db.exec(MAILBOX_PENDING_METADATA_INDEX_SQL);
    // mailbox_undelivered is superseded by the covering pending-metadata
    // index above (same (bee_id, id) prefix, same partial predicate), so it
    // is dropped HERE — after its replacement exists — inside the same
    // open() transaction as the migrations (the tx() wrap around
    // ensureSchemaVersion; BEGIN IMMEDIATE/COMMIT in tx()), so a failed
    // open rolls back as a whole. IF EXISTS makes every later open an O(1)
    // no-op. The drop frees the index's pages for REUSE; it does not
    // necessarily shrink the database file. A downgraded build recreates
    // the index from its own SCHEMA_SQL by scanning the WHOLE mailbox
    // (a partial CREATE reads every row to filter delivered history); this
    // drop then applies again on the next upgrade.
    this.db.exec("DROP INDEX IF EXISTS mailbox_undelivered;");
    this.db.exec(MAIL_HISTORY_INDEX_SQL);
    this.db.exec(CELLS_TABLE_SQL);
    // v30 → v31: the cells state CHECK gains 'evicted' and two nullable
    // columns. SQLite cannot widen a CHECK in place, so rebuild and carry
    // the v22 columns across by name; the new columns start NULL.
    const cellsDdl = this.stmt("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'cells'").get() as Row | undefined;
    if (cellsDdl !== undefined && !String(cellsDdl.sql).includes("'evicted'")) {
      const carried = CELLS_V22_COLUMNS.join(", ");
      this.db.exec("ALTER TABLE cells RENAME TO cells_v30");
      this.db.exec(CELLS_TABLE_SQL);
      this.db.exec(`INSERT INTO cells(${carried}) SELECT ${carried} FROM cells_v30`);
      this.db.exec("DROP TABLE cells_v30");
    }
    this.addMissingColumns("cells", CELLS_ADDITIVE_COLUMNS);
    this.db.exec(BEE_MOVES_TABLE_SQL);
    this.db.exec(CELL_OPS_TABLE_SQL);
    this.db.exec(BEE_HANDOFFS_TABLE_SQL);
    this.addMissingColumns("bee_handoffs", BEE_HANDOFFS_ADDITIVE_COLUMNS);
    this.db.exec(TRANSCRIPT_SEGMENTS_TABLE_SQL);
    this.db.exec(TRANSCRIPT_SEGMENT_OBJECTS_SQL);
    this.addMissingColumns("transcript_segment_cursors", TRANSCRIPT_SEGMENT_CURSOR_ADDITIVE_COLUMNS);
    this.db.exec(CHAMPIONS_SQL);
    this.db.exec(GATEWAYS_SQL);
    this.db.exec(BEE_RESUME_BUNDLES_SQL);
    // v24: the action queue tables are additive (CREATE IF NOT EXISTS).
    this.db.exec(ACTIONS_TABLE_SQL);
    this.db.exec(THREAD_OPERATIONS_TABLE_SQL);
    this.db.exec(ACCOUNT_ADMISSIONS_TABLE_SQL);
    const authColumns = this.stmt("SELECT name FROM pragma_table_info('auth_interruptions')").all() as Row[];
    if (authColumns.length > 0 && !authColumns.some(column => column.name === "death_recovery")) {
      const authSequence = Number((this.stmt("SELECT seq FROM sqlite_sequence WHERE name = 'auth_interruptions'").get() as Row | undefined)?.seq ?? 0);
      this.db.exec("DROP INDEX IF EXISTS auth_interruptions_live; DROP INDEX IF EXISTS auth_interruptions_by_bee; ALTER TABLE auth_interruptions RENAME TO auth_interruptions_v40");
      this.db.exec(AUTH_INTERRUPTIONS_TABLE_SQL);
      const names = authColumns.map(column => String(column.name)).join(",");
      this.db.exec(`INSERT INTO auth_interruptions (${names}) SELECT ${names} FROM auth_interruptions_v40; DROP TABLE auth_interruptions_v40`);
      this.stmt("INSERT INTO sqlite_sequence(name,seq) SELECT 'auth_interruptions', ? WHERE NOT EXISTS (SELECT 1 FROM sqlite_sequence WHERE name = 'auth_interruptions')").run(authSequence);
      this.stmt("UPDATE sqlite_sequence SET seq = max(seq, ?) WHERE name = 'auth_interruptions'").run(authSequence);
    }
    this.db.exec(AUTH_INTERRUPTIONS_TABLE_SQL);
    this.db.exec(QUOTA_RECOVERIES_TABLE_SQL);
    // v28 was developed behind a shadow-mode rollout. Keep intermediate v28
    // databases forward-openable while the shared-owner confirmation column
    // is added before activation.
    const admissionCols = new Set(
      (this.stmt("SELECT name FROM pragma_table_info('account_admission_reservations')").all() as Row[])
        .map((column) => String(column.name)),
    );
    if (!admissionCols.has("confirmed_at")) {
      this.db.exec("ALTER TABLE account_admission_reservations ADD COLUMN confirmed_at INTEGER");
    }
    // v22 → v23: every existing bee gets its segment 0 (its spawn harness,
    // its current session log) so Apiary can parse pre-handoff history with
    // the harness that wrote it. Idempotent: bees with a segment are skipped.
    if (stored < 23) {
      const unsegmented = this.stmt(
        `SELECT b.id, b.agent, b.provider_session_id, b.session_log_path, b.created_at FROM bees b
         WHERE NOT EXISTS (SELECT 1 FROM transcript_segments s WHERE s.bee_id = b.id) ORDER BY b.id`,
      ).all() as Row[];
      for (const b of unsegmented) {
        this.insertTranscriptSegment({
          beeId: String(b.id),
          ordinal: 0,
          harness: String(b.agent),
          providerSessionId: (b.provider_session_id as string | null) ?? null,
          fromGeneration: 1,
          path: (b.session_log_path as string | null) ?? null,
          handoffId: null,
          createdAt: Number(b.created_at),
        });
        yield;
      }
    }
    // v22 → v23 → v24: the mail-history origin CHECK gains 'handoff.seed'
    // (v23), 'action.dispatch' (v24) and 'auth.resume' (v33). SQLite cannot widen a CHECK in
    // place, so rebuild the projection table and carry the rows across (same
    // discipline as the v19 limits rebuild).
    const historyDdl = this.stmt(
      "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'mail_history_enqueues'",
    ).get() as Row | undefined;
    if (historyDdl !== undefined && !String(historyDdl.sql).includes("quota.resume")) {
      const carried = [
        "seq", "message_id", "bee_id", "origin", "sender", "sender_truncated", "body",
        "body_truncated", "priority", "urgency", "enqueued_at",
      ].join(", ");
      this.db.exec("DROP TABLE IF EXISTS mail_history_enqueues_prev");
      this.db.exec("ALTER TABLE mail_history_enqueues RENAME TO mail_history_enqueues_prev");
      this.db.exec(MAIL_HISTORY_PROJECTION_SQL);
      this.db.exec(`INSERT INTO mail_history_enqueues(${carried}) SELECT ${carried} FROM mail_history_enqueues_prev`);
      this.db.exec("DROP TABLE mail_history_enqueues_prev");
    }
    const hadMailHistoryProjection = this.stmt(
      "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'mail_history_enqueues'",
    ).get() !== undefined;
    this.db.exec(MAIL_HISTORY_PROJECTION_SQL);
    this.db.exec(MAIL_HISTORY_BEE_INDEX_SQL);
    if (!hadMailHistoryProjection) {
      this.stmt("DELETE FROM meta WHERE key = 'mail_history_projection_seq'").run();
    }
    const leaseCols = new Set((this.stmt("SELECT name FROM pragma_table_info('accounts')").all() as Row[]).map(row => String(row.name)));
    if (!leaseCols.has("source")) this.db.exec("ALTER TABLE accounts ADD COLUMN source TEXT NOT NULL DEFAULT 'local' CHECK (source IN ('local','leased'))");
    if (!leaseCols.has("leased_from")) this.db.exec("ALTER TABLE accounts ADD COLUMN leased_from TEXT");
    if (!leaseCols.has("native")) this.db.exec("ALTER TABLE accounts ADD COLUMN native INTEGER NOT NULL DEFAULT 0 CHECK (native IN (0,1))");
    if (!leaseCols.has("claude_ai_connectors")) this.db.exec(`ALTER TABLE accounts ADD COLUMN ${ACCOUNTS_CLAUDE_AI_CONNECTORS_DDL}`);
    this.db.exec(ACCOUNTS_NATIVE_INDEX_SQL);
    this.addMissingColumns("bees", BEES_ADDITIVE_COLUMNS);
    this.addMissingColumns("mailbox", MAILBOX_ADDITIVE_COLUMNS);
    this.db.function("account_lease_readable", raw => accountLeaseUnknown(readAccountLease(raw, "leased")) ? 0 : 1);
    this.db.exec("UPDATE accounts SET leased_from = json_remove(json_set(leased_from, '$.revokedAt', CASE WHEN json_type(leased_from, '$.revokedAt') IS NOT NULL THEN json_extract(leased_from, '$.revokedAt') ELSE json_extract(leased_from, '$.endedAt') END), '$.endedAt') WHERE CASE WHEN json_valid(leased_from) THEN json_type(leased_from, '$.endedAt') IS NOT NULL AND account_lease_readable(leased_from) = 1 ELSE 0 END");
    if (stored < 42) {
      const unscoped = this.stmt("SELECT account FROM account_credential_authorities WHERE phase <> 'disabled' AND authority_instance_id IS NULL").all() as Row[];
      for (const row of unscoped) {
        this.stmt("UPDATE account_credential_authorities SET authority_instance_id = ? WHERE account = ?").run(randomUUID(), String(row.account));
        this.audit("account.credentials.instance", null, { account: String(row.account), authorityInstanceId: this.getAccountCredentialAuthority(String(row.account))!.authorityInstanceId, reason: "migration" });
        this.touchAccount(String(row.account), "credential authority instance migration");
      }
    }
    if (stored < 44) {
      for (const row of this.stmt("SELECT a.id FROM accounts a JOIN account_limits l ON l.account=a.id WHERE a.harness='muse' AND l.readable=1").all() as Row[]) {
        const account = String(row.id);
        const previous = this.getAccountObservation(account);
        if (!previous.lastLocal && previous.highWatermarkMs === 0) this.putAccountObservation(account,{lastLocal:{limits:this.getAccountLimits(account)!,source:null},provenance:null,source:null,highWatermarkMs:0});
      }
    }
    this.db.exec(PHONE_PROVENANCE_SQL);
    this.db.exec(BEE_CLAUDE_CONNECTOR_GRANTS_SQL);
    this.reconcileStagedClaudeConnectorsGrants();
    this.db.exec(DELIVERY_CONFIRMATION_SQL);
    this.stmt("INSERT OR IGNORE INTO meta(key,value) SELECT 'confirmation_legacy_max_message_id', CAST(COALESCE(MAX(id),0) AS TEXT) FROM mailbox").run();
    if (!this.stmt("SELECT 1 FROM meta WHERE key = 'confirmation_legacy_generations'").get()) {
      this.stmt("INSERT INTO meta(key,value) VALUES('confirmation_legacy_generations', ?)").run(JSON.stringify(this.stmt("SELECT bee_id, MAX(generation) AS generation FROM runtimes GROUP BY bee_id").all()));
    }
    this.db.exec("CREATE INDEX IF NOT EXISTS audit_confirmation_released_message ON audit(CAST(json_extract(payload, '$.messageId') AS INTEGER)) WHERE kind = 'mail.confirmation_released'");
    if (!(this.stmt("SELECT name FROM pragma_index_info('mailbox_fifo_pending')").all() as Row[]).some(column => column.name === "replaces_message_id")) this.db.exec("DROP INDEX IF EXISTS mailbox_fifo_pending");
    if (stored < 50) this.db.exec("DROP INDEX IF EXISTS mailbox_fifo_pending");
    this.db.exec("CREATE INDEX IF NOT EXISTS mailbox_fifo_pending ON mailbox(bee_id, COALESCE(queue_order,id), id, urgency, enqueued_at, delivered_at, queue_order, replaces_message_id, human_chat) WHERE delivered_at IS NULL");
    this.db.exec("CREATE INDEX IF NOT EXISTS mailbox_fifo_delivered ON mailbox(bee_id, COALESCE(queue_order,id), id) WHERE delivered_at IS NOT NULL");
    this.db.exec("CREATE INDEX IF NOT EXISTS audit_mail_replacement_message ON audit(CAST(json_extract(payload, '$.replacementMessageId') AS INTEGER), seq DESC) WHERE kind = 'mail.replaced'");
    this.db.exec("CREATE INDEX IF NOT EXISTS audit_mail_replaced_message ON audit(CAST(json_extract(payload, '$.messageId') AS INTEGER), seq DESC) WHERE kind = 'mail.replaced'");
    this.db.exec(MULTILINE_DELIVERY_SQL);
    if (!(this.db.prepare("PRAGMA table_info(multiline_delivery)").all() as Row[]).some(column => column.name === "held_since")) this.db.exec("ALTER TABLE multiline_delivery ADD COLUMN held_since INTEGER");
    if (!(this.db.prepare("PRAGMA table_info(multiline_delivery)").all() as Row[]).some(column => column.name === "sender_notice_message_id")) this.db.exec("ALTER TABLE multiline_delivery ADD COLUMN sender_notice_message_id INTEGER");
    this.db.exec("CREATE INDEX IF NOT EXISTS multiline_delivery_hold ON multiline_delivery(bee_id, held_since); CREATE UNIQUE INDEX IF NOT EXISTS multiline_delivery_notice ON multiline_delivery(sender_notice_message_id); CREATE INDEX IF NOT EXISTS multiline_delivery_blocked ON multiline_delivery(message_id) WHERE held_since IS NOT NULL");
    if (!this.stmt("SELECT 1 FROM meta WHERE key = 'confirmation_legacy_heads'").get()) {
      const cohorts = JSON.parse(String((this.stmt("SELECT value FROM meta WHERE key = 'confirmation_legacy_generations'").get() as Row).value)) as { bee_id: string; generation: number }[];
      const watermark = Number((this.stmt("SELECT value FROM meta WHERE key = 'confirmation_legacy_max_message_id'").get() as Row).value);
      this.stmt("INSERT INTO meta(key,value) VALUES('confirmation_legacy_heads', ?)").run(JSON.stringify(cohorts.map(row => ({ ...row, messageIds: this.legacyConfirmationHeads(row.bee_id, watermark) }))));
    }
    yield;
    if (stored < 40) this.redactRpcIdempotencyEnv();
    yield;
    if (stored < SCHEMA_VERSION && this.testMigrationSteps) yield* this.testMigrationSteps();
    this.db.exec(ACCOUNT_CREDENTIAL_ATTENTION_TABLE_SQL);
    installRuntimeProcessIdentity(this.db);
    const upsertMeta = this.db.prepare("INSERT INTO meta(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value");
    if (stored < SCHEMA_VERSION) upsertMeta.run("schema_version", String(SCHEMA_VERSION));
    if (minReader === null || minReader < MIN_READER_SCHEMA) upsertMeta.run("min_reader_schema", String(MIN_READER_SCHEMA));
  }

  private readableStoredSchema(): { stored: number; minReader: number | null } {
    const read = (key: string): number | null => {
      const value = (this.db.prepare("SELECT value FROM meta WHERE key = ?").get(key) as Row | undefined)?.value;
      if (value === undefined) return null;
      const parsed = Number(value);
      if (!Number.isSafeInteger(parsed) || parsed < 1) throw new SchemaVersionError("schema_migration_required", `Invalid stored ${key}`);
      return parsed;
    };
    const stored = read("schema_version") ?? 1;
    const minReader = read("min_reader_schema");
    const required = minReader ?? stored;
    if (required > SCHEMA_VERSION) {
      throw new SchemaVersionError(
        "schema_newer",
        `core store at ${this.path} is schema v${stored} and needs a reader at v${required} or later; this build is v${SCHEMA_VERSION} — ` +
          "refusing to open it. Run a build at or above the store's min_reader_schema.",
      );
    }
    return { stored, minReader };
  }

  schemaInfo(): { schemaVersion: number; minReaderSchema: number } {
    const read = (key: string): number => Number((this.stmt("SELECT value FROM meta WHERE key = ?").get(key) as Row).value);
    return { schemaVersion: read("schema_version"), minReaderSchema: read("min_reader_schema") };
  }

  private addMissingColumns(table: "bees" | "mailbox" | "cells" | "transcript_segment_cursors" | "bee_handoffs", columns: ReadonlyArray<readonly [name: string, ddl: string]>): void {
    const existing = new Set(
      (this.stmt(`SELECT name FROM pragma_table_info('${table}')`).all() as Row[]).map((c) => String(c.name)),
    );
    for (const [name, ddl] of columns) {
      if (!existing.has(name)) this.db.exec(`ALTER TABLE ${table} ADD COLUMN ${ddl}`);
    }
  }

  private redactRpcIdempotencyEnv(): void {
    const started = performance.now();
    const receipt: RpcIdempotencyRedactionReceipt = { seen: 0, redacted: 0, skippedUnparseable: 0, skippedUnrecognised: 0, complete: false, wallMs: 0 };
    try {
      receipt.seen = Number((this.db.prepare("SELECT COUNT(*) AS n FROM rpc_idempotency").get() as Row).n);
      const updates: Array<[string, string]> = [];
      for (const row of this.db.prepare("SELECT key, result FROM rpc_idempotency").iterate() as Iterable<Row>) {
        const stored = String(row.result);
        let parsed: unknown;
        try {
          parsed = JSON.parse(stored);
        } catch {
          receipt.skippedUnparseable += 1;
          continue;
        }
        if (!stored.includes('"env"')) continue;
        try {
          if (!carriesBeeEnvRecord(parsed)) {
            receipt.skippedUnrecognised += 1;
            continue;
          }
          const redacted = JSON.stringify(publicBeeResult(parsed));
          if (redacted !== stored) updates.push([redacted, String(row.key)]);
        } catch {
          receipt.skippedUnrecognised += 1;
        }
      }
      const update = this.db.prepare("UPDATE rpc_idempotency SET result = ? WHERE key = ?");
      for (const [redacted, key] of updates) {
        update.run(redacted, key);
        receipt.redacted += 1;
      }
      receipt.complete = true;
    } catch {
      receipt.complete = false;
    }
    receipt.wallMs = Math.round(performance.now() - started);
    this.rpcIdempotencyRedaction = receipt;
  }

  recordQuotaEvidence(event: QuotaObservedEvent): void {
    this.tx(() => {
      const runtime = this.currentRuntime(event.beeId);
      if (!runtime || runtime.generation !== event.generation) return;
      const seen = this.stmt("SELECT 1 FROM audit WHERE kind = 'quota.observed' AND bee_id = ? AND json_extract(payload, '$.eventId') = ? LIMIT 1").get(event.beeId, event.eventId);
      if (seen) return;
      this.audit("quota.observed", event.beeId, event);
      const bee = this.mustGetBee(event.beeId);
      const messageIds = [...new Set(event.turn.messageIds)].sort((a, b) => a - b);
      const rotating = this.listQuotaRecoveries(bee.id).find(row => row.sourceGeneration === event.generation && row.state === "rotating");
      const id = rotating?.id ?? `quota:${bee.id}:${event.generation}:${messageIds.join(",") || "native"}`;
      const previous = this.getQuotaRecovery(id);
      if (previous && previous.state !== "waiting" && previous.state !== "rotating") return;
      const hints = { ...previous?.resetHints };
      if (event.quota.resetsAt !== null) hints[event.quota.window] = event.quota.resetsAt;
      const quota = { ...event.quota, window: event.quota.window === "other" && previous?.quota ? previous.quota.window : event.quota.window, resetsAt: event.quota.resetsAt ?? previous?.quota?.resetsAt ?? null };
      this.putQuotaRecovery(previous ? {
        ...previous, eventIds: [...previous.eventIds, event.eventId], quota, resetHints: hints,
        progress: leastCertainProgress(previous.progress, event.turn.progress),
      } : {
        id, trigger: "provider_limit", beeId: bee.id, sourceGeneration: event.generation, sourceAccount: bee.account,
        sourceWindowUsedPercent: null, sourceWindowObservedAt: null,
        observationCursor: /^quota:.*:[0-9]+$/.test(event.eventId) ? Number(event.eventId.slice(event.eventId.lastIndexOf(":") + 1)) : null, sourceId: event.sourceId ?? null, accountLabel: null,
        eventIds: [event.eventId], messageIds, progress: event.turn.progress,
        interrupted: messageIds.length > 0 || event.turn.progress !== "none",
        controlFence: bee.authControlFence ?? 0,
        placement: { agent: bee.agent, cwd: bee.cwd, cellId: bee.cellId ?? null },
        quota, resetHints: hints, state: "waiting", attempt: 0, targetAccount: null,
        successorGeneration: null, claimId: null, reservationId: null, commandId: null,
        continuationKind: null, continuationMessageIds: [], continuationHistory: [], retryAt: null, reason: "account_wait",
        createdAt: this.now(), updatedAt: this.now(),
      });
    });
  }

  getQuotaRecovery(id: string): QuotaRecoveryRow | null {
    const row = this.stmt("SELECT payload FROM quota_recoveries WHERE id = ?").get(id) as Row | undefined;
    return row ? { trigger: "provider_limit", ...JSON.parse(String(row.payload)) } as QuotaRecoveryRow : null;
  }

  requireCompletionHeadroom(beeId: string, generation: number, admission: NonNullable<QuotaRecoveryRow["admission"]>, retryAt: number | null): QuotaRecoveryRow | null {
    return this.tx(() => {
      const bee = this.mustGetBee(beeId);
      const runtime = this.currentRuntime(beeId);
      if (bee.lifecycle !== "active" || bee.activeMoveId || bee.activeHandoffId || !runtime || runtime.generation !== generation || runtime.state !== "idle" && !(runtime.state === "running" && runtime.bootEvidence === "synthetic")) return null;
      const recoveries = this.listQuotaRecoveries(beeId);
      const existing = recoveries.find(row => (row.state === "waiting" || row.state === "rotating") && this.quotaRecoveryValid(row));
      if (existing) return existing;
      const id = `admission:${beeId}:${generation}:${recoveries.filter(row => row.trigger === "proactive" && row.sourceGeneration === generation).length}`;
      const previous = this.getQuotaRecovery(id);
      if (previous) return previous.state === "waiting" ? previous : null;
      return this.putQuotaRecovery({
        id, trigger: "proactive", beeId, sourceGeneration: generation, sourceAccount: bee.account, observationCursor: null, sourceId: null, accountLabel: null,
        eventIds: [], messageIds: [], progress: "none", interrupted: false,
        controlFence: bee.authControlFence ?? 0, placement: { agent: bee.agent, cwd: bee.cwd, cellId: bee.cellId ?? null },
        quota: null, admission, resetHints: retryAt === null ? {} : { other: retryAt }, state: "waiting", attempt: 0, targetAccount: null,
        successorGeneration: null, claimId: null, reservationId: null, commandId: null,
        continuationKind: null, continuationMessageIds: [], continuationHistory: [], retryAt, reason: "completion_reserve", createdAt: this.now(), updatedAt: this.now(),
      });
    });
  }

  listQuotaRecoveries(beeId?: string, lifecycle?: Lifecycle): QuotaRecoveryRow[] {
    return (beeId !== undefined
      ? this.stmt("SELECT payload FROM quota_recoveries WHERE bee_id = ? ORDER BY id").all(beeId)
      : lifecycle !== undefined
        ? this.stmt(`SELECT payload FROM quota_recoveries WHERE bee_id IN ${BEES_OF_LIFECYCLE} ORDER BY id`).all(lifecycle)
        : this.stmt("SELECT payload FROM quota_recoveries ORDER BY id").all() as Row[])
      .map(row => ({ trigger: "provider_limit", ...JSON.parse(String(row.payload)) }) as QuotaRecoveryRow);
  }

  proactiveRecoveryBoundary(accountId: string): number {
    const row = this.stmt("SELECT MAX(json_extract(payload, '$.createdAt')) AS boundary FROM quota_recoveries WHERE json_extract(payload, '$.sourceAccount') = ? AND json_type(payload, '$.admission') = 'object'").get(accountId) as Row;
    return Number(row.boundary ?? 0);
  }

  hasDeliveredMail(beeId: string, generation: number): boolean {
    return !!this.stmt("SELECT 1 FROM mailbox WHERE bee_id = ? AND delivered_generation = ? LIMIT 1").get(beeId, generation);
  }

  setProactiveCandidates(id: string, candidateAccountIds: string[] | null): void {
    this.tx(() => {
      const row = this.getQuotaRecovery(id);
      if (!row?.admission || row.trigger !== "proactive" || row.state !== "waiting") return;
      const ids = candidateAccountIds === null ? null : [...new Set(candidateAccountIds)].sort();
      if (JSON.stringify(row.admission.candidateAccountIds) === JSON.stringify(ids)) return;
      this.putQuotaRecovery({ ...row, admission: { ...row.admission, candidateAccountIds: ids } });
    });
  }

  private putQuotaRecovery(row: QuotaRecoveryRow): QuotaRecoveryRow {
    const previous = this.getQuotaRecovery(row.id);
    const updated = { ...row, updatedAt: this.now() };
    const notify = !previous || previous.state !== updated.state || previous.retryAt !== updated.retryAt || previous.reason !== updated.reason || previous.reasonDetail !== updated.reasonDetail;
    this.stmt("INSERT INTO quota_recoveries(id, bee_id, state, payload) VALUES(?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET state = excluded.state, payload = excluded.payload")
      .run(updated.id, updated.beeId, updated.state, JSON.stringify(updated));
    this.audit("quota.recovery", updated.beeId, { recovery: updated, ...(notify ? { notice: {
      kind: "quota_recovery", recoveryId: updated.id, trigger: updated.trigger, state: updated.state,
      sourceId: updated.sourceId, accountLabel: updated.accountLabel, window: updated.quota?.window ?? "other", retryAt: updated.retryAt,
    } } : {}) });
    return updated;
  }

  observeQuotaRecoveryLimits(id: string, includeFable = false): void {
    this.tx(() => {
      const row = this.getQuotaRecovery(id);
      if (!row || !row.quota || row.state !== "waiting" || row.sourceWindowObservedAt != null && (row.sourceWindowUsedPercent ?? 0) >= 90 || !row.sourceAccount) return;
      const limits = this.getAccountLimits(row.sourceAccount);
      if (!limits?.readable || limits.fetchedAt <= row.createdAt || limits.fetchedAt > this.now()) return;
      const values = [limits.fiveHourPct, limits.weeklyPct, ...(includeFable ? [limits.fableWeeklyPct] : [])].filter((value): value is number => value !== null);
      const used = row.quota.window === "weekly" ? limits.weeklyPct : row.quota.window === "five_hour" ? limits.fiveHourPct : values.length ? Math.max(...values) : null;
      if (used === null || limits.fetchedAt <= (row.sourceWindowObservedAt ?? 0) || row.sourceWindowUsedPercent != null && used <= row.sourceWindowUsedPercent) return;
      this.putQuotaRecovery({ ...row, sourceWindowUsedPercent: used, sourceWindowObservedAt: limits.fetchedAt });
    });
  }

  waitQuotaRecovery(id: string, retryAt: number | null, reason: string, reasonDetail: QuotaRecoveryReasonDetail | null = null): void {
    this.tx(() => {
      const row = this.getQuotaRecovery(id);
      if (!row || row.state !== "waiting" || row.retryAt === retryAt && row.reason === reason && (row.reasonDetail ?? null) === reasonDetail) return;
      this.putQuotaRecovery({ ...row, retryAt, reason, reasonDetail });
    });
  }

  claimQuotaRecovery(id: string, selection: { targetAccount: string; claimId?: string; reservationId?: string; freshSession?: boolean }): QuotaRecoveryRow | null {
    return this.tx(() => {
      const row = this.getQuotaRecovery(id);
      if (!row || row.state !== "waiting" || !this.quotaRecoveryValid(row)) return null;
      for (const sibling of this.listQuotaRecoveries(row.beeId)) {
        if (sibling.id !== row.id && sibling.state === "waiting" && sibling.sourceGeneration === row.sourceGeneration) this.cancelQuotaRecovery(sibling.id, "superseded_by_quota_turn");
      }
      return this.putQuotaRecovery({ ...row, state: "rotating", attempt: row.attempt + 1,
        targetAccount: selection.targetAccount, accountLabel: this.getAccount(selection.targetAccount)?.label ?? null, claimId: selection.claimId ?? null,
        reservationId: selection.reservationId ?? null, retryAt: null, reason: null, ...(selection.freshSession ? { freshSession: true } : {}) });
    });
  }

  bindQuotaRecovery(id: string, commandId: number | null): void {
    this.tx(() => {
      const row = this.getQuotaRecovery(id);
      if (row?.state === "rotating") this.putQuotaRecovery({ ...row, commandId, successorGeneration: row.sourceGeneration + 1, controlFence: this.mustGetBee(row.beeId).authControlFence ?? 0 });
    });
  }

  quotaRecoveryValid(row: QuotaRecoveryRow): boolean {
    const bee = this.getBee(row.beeId);
    const runtime = this.currentRuntime(row.beeId);
    return quotaRecoveryMatches(row, bee, runtime)
      && !this.stmt("SELECT 1 FROM runtimes WHERE bee_id = ? AND generation >= ? AND exit_cause = 'stopped_by_user' LIMIT 1").get(row.beeId, row.sourceGeneration);
  }

  cancelQuotaRecovery(id: string, reason: string): void {
    this.tx(() => {
      const row = this.getQuotaRecovery(id);
      if (!row || row.state === "cancelled") return;
      const pending = new Set(this.undeliveredMessages(row.beeId).map(message => message.id));
      if (row.state === "resumed" && !row.continuationMessageIds.some(id => pending.has(id))) return;
      for (const id of row.continuationMessageIds) if (pending.has(id)) this.cancelMessageInternal(row.beeId, id, true, "quota.cancel");
      this.putQuotaRecovery({ ...row, state: "cancelled", reason, retryAt: null });
    });
  }

  cancelQuotaRecoveries(beeId: string, reason: string): void {
    this.tx(() => {
      for (const row of this.listQuotaRecoveries(beeId)) this.cancelQuotaRecovery(row.id, reason);
    });
  }

  quotaTurnSucceeded(beeId: string, generation: number): void {
    this.tx(() => {
      for (const row of this.listQuotaRecoveries(beeId)) {
        if (row.trigger !== "proactive" && row.state === "waiting" && row.sourceGeneration === generation) this.cancelQuotaRecovery(row.id, "turn_succeeded");
      }
    });
  }

  heldRateLimitedTurn(beeId: string): QuotaRecoveryRow | null {
    return heldRateLimitedTurnOf(this.getBee(beeId), this.currentRuntime(beeId), this.liveQuotaRecoveries(beeId));
  }

  quotaDeliveryGate(beeId: string): { held: boolean; messageIds: number[] } {
    const rows = this.listQuotaRecoveries(beeId);
    if (rows.length === 0) return { held: false, messageIds: [] };
    const rotating = rows.find(row => row.state === "rotating");
    if (rotating) return { held: rotating.continuationKind === null, messageIds: rotating.continuationMessageIds };
    const pending = new Set(this.undeliveredMessages(beeId).map(message => message.id));
    const continuation = rows.find(row => row.state === "resumed" && row.continuationMessageIds.some(id => pending.has(id)));
    return { held: false, messageIds: continuation?.continuationMessageIds ?? [] };
  }

  resumeQuotaRecovery(id: string): QuotaRecoveryRow | null {
    return this.tx(() => {
      const row = this.getQuotaRecovery(id);
      if (!row || row.state !== "rotating" || !this.quotaRecoveryValid(row)) return null;
      if ([...row.messageIds, ...row.continuationMessageIds].some(messageId => this.getDeliveryConfirmationIntent(messageId) !== null)) return null;
      const rt = this.currentRuntime(row.beeId);
      if (row.continuationKind !== null) {
        const attempts = row.continuationMessageIds.map(id => this.getMessage(id));
        const runtimes = this.listRuntimes(row.beeId);
        const failed = attempts.find(message => message?.deliveredGeneration != null && runtimes.some(runtime => runtime.generation === message.deliveredGeneration && runtime.state === "stopped" && runtime.bootEvidence !== "real"));
        if (failed?.deliveredGeneration != null) {
          const pending = new Set(this.undeliveredMessages(row.beeId).map(message => message.id));
          for (const id of row.continuationMessageIds) if (pending.has(id)) this.cancelMessage(row.beeId, id);
          const sent = this.send(row.beeId, "Continue the interrupted turn from where you stopped. The previous runtime failed before confirming its boot; check existing work before repeating any operation. Preserve the current action attempt.", { sender: "hive:quota-resume", origin: "quota.resume" });
          return this.putQuotaRecovery({ ...row, continuationKind: "continue", continuationMessageIds: [sent.message.id], continuationHistory: [...(row.continuationHistory ?? []), { generation: failed.deliveredGeneration, messageIds: row.continuationMessageIds, kind: row.continuationKind === "replay" ? "replay" : "continue" }] });
        }
        if (rt && row.successorGeneration !== null && rt.generation >= row.successorGeneration && rt.state !== "stopped" && rt.bootEvidence === "real") return this.putQuotaRecovery({ ...row, state: "resumed", successorGeneration: rt.generation });
        return row;
      }
      if (!rt || row.successorGeneration === null || rt.generation < row.successorGeneration || !(rt.state === "idle" || rt.state === "running" && rt.bootEvidence === "synthetic") || this.hasPendingStopCommand(row.beeId, rt.generation)) return null;
      const originals = row.messageIds.map(id => this.getMessage(id));
      const replay = (row.progress === "none" || row.freshSession === true) && originals.length > 0 && originals.every(message => message?.beeId === row.beeId);
      const sent = !row.interrupted ? [] : replay ? originals.map(message => message!.replacesMessageId != null && message!.deliveredAt === null ? { message: message! } : this.send(row.beeId, message!.phoneInput?.originalContent ?? message!.body, {
        sender: message!.sender, urgency: message!.urgency, priority: message!.priority, origin: "quota.resume",
        ...(message!.senderKind === undefined ? {} : { senderKind: message!.senderKind }),
        ...(message!.humanChat ? { replayHumanChatMessageId: message!.id } : {}),
        ...this.replayAutomation(message!),
        ...(message!.phoneInput ? { phone: { origin: forwardPhoneOrigin(message!.phoneInput, "forward"), key: `quota-resume:${row.id}:${message!.id}` } } : {}),
      })) : [this.send(row.beeId, "Continue the interrupted turn from where you stopped. Preserve the current action attempt and report its result only when the work is complete.", { sender: "hive:quota-resume", origin: "quota.resume" })];
      return this.putQuotaRecovery({ ...row, state: row.interrupted && rt.bootEvidence !== "real" ? "rotating" : "resumed", successorGeneration: rt.generation, continuationKind: !row.interrupted ? "none" : replay ? "replay" : "continue", continuationMessageIds: sent.map(result => result.message.id) });
    });
  }

  recordLocalRpcEvent(kind: "rpc.peer_credentials_unavailable" | "rpc.local_refused" | "rpc.local_registered", payload: Record<string, unknown>): void {
    this.tx(() => this.audit(kind, null, payload));
  }

  /** P7: informational Cell retention history (one row per applied pass; one per floor-unmet episode). */
  recordCellRetentionEvent(kind: "cell.retention.pass" | "cell.pressure.floor_unmet" | "cell.retention.daily_cap" | "cell.parked" | "node.capacity", payload: Record<string, unknown>): void {
    this.tx(() => this.audit(kind, null, payload));
  }

  /** The time of the newest `cell.retention.daily_cap` row within the last `scanRows` audit rows. */
  lastCellRetentionDailyCapAt(scanRows = 500_000): number | null {
    const row = this.stmt(
      "SELECT ts FROM audit WHERE kind = 'cell.retention.daily_cap' AND seq > (SELECT COALESCE(MAX(seq), 0) FROM audit) - ? ORDER BY seq DESC LIMIT 1",
    ).get(scanRows) as { ts: number } | undefined;
    return row ? Number(row.ts) : null;
  }

  /** Times of Cell evictions by retention passes (not operator evictions) since `sinceTs`, within the last `scanRows` audit rows. */
  cellRetentionEvictionTimes(sinceTs: number, scanRows = 500_000): number[] {
    const rows = this.stmt(
      "SELECT ts FROM audit WHERE kind = 'cell.evicted' AND ts >= ? AND seq > (SELECT COALESCE(MAX(seq), 0) FROM audit) - ? AND COALESCE(json_extract(payload, '$.reason'), '') <> 'operator' ORDER BY seq",
    ).all(sinceTs, scanRows) as Array<{ ts: number }>;
    return rows.map((r) => Number(r.ts));
  }

  /** The newest `cell.retention.pass` payload (of `passKind`, when given) within the last `scanRows` audit rows (a bounded backward scan). */
  cellRetentionJudgments(): string | null {
    const row = this.stmt("SELECT value FROM meta WHERE key = 'cell_retention_judgments'").get() as Row | undefined;
    return row == null ? null : String(row.value);
  }

  putCellRetentionJudgments(encoded: string): void {
    this.stmt("INSERT INTO meta(key, value) VALUES('cell_retention_judgments', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(encoded);
  }

  latestCellRetentionPass(passKind: string | null = null, scanRows = 500_000): Record<string, unknown> | null {
    const row = this.stmt(
      "SELECT payload FROM audit WHERE kind = 'cell.retention.pass' AND seq > (SELECT COALESCE(MAX(seq), 0) FROM audit) - ? AND (? IS NULL OR json_extract(payload, '$.kind') = ?) ORDER BY seq DESC LIMIT 1",
    ).get(scanRows, passKind, passKind) as { payload: string } | undefined;
    if (!row) return null;
    try {
      return JSON.parse(row.payload) as Record<string, unknown>;
    } catch {
      return null;
    }
  }

  *cellRetentionHistorySteps(scanRows = 500_000, chunkRows = 20_000): Steps<CellRetentionHistory> {
    const history: CellRetentionHistory = { passes: { any: null, scheduled: null, pressure: null, manual: null }, dailyCapAt: null, evictions: [] };
    const newest = Number((this.stmt("SELECT COALESCE(MAX(seq), 0) AS seq FROM audit").get() as Row).seq);
    const floor = newest - scanRows;
    const seen = { any: false, scheduled: false, pressure: false, manual: false };
    const parse = (payload: unknown): Record<string, unknown> | null => {
      try { return JSON.parse(String(payload)) as Record<string, unknown>; } catch { return null; }
    };
    for (let upper = newest; upper > floor; upper -= chunkRows) {
      const lower = Math.max(floor, upper - chunkRows);
      const rows = this.stmt(
        "SELECT seq, ts, kind, payload FROM audit WHERE seq > ? AND seq <= ? AND kind IN ('cell.retention.pass', 'cell.retention.daily_cap', 'cell.evicted') ORDER BY seq DESC",
      ).all(lower, upper) as Row[];
      for (const row of rows) {
        if (row.kind === "cell.retention.daily_cap") {
          history.dailyCapAt ??= Number(row.ts);
        } else if (row.kind === "cell.evicted") {
          const reason = parse(row.payload)?.reason;
          if ((reason ?? "") !== "operator") history.evictions.push({ seq: Number(row.seq), ts: Number(row.ts) });
        } else {
          const payload = parse(row.payload);
          if (!seen.any) { seen.any = true; history.passes.any = payload; }
          for (const kind of ["scheduled", "pressure", "manual"] as const) {
            if (!seen[kind] && payload?.kind === kind) { seen[kind] = true; history.passes[kind] = payload; }
          }
        }
      }
      yield;
    }
    history.evictions.reverse();
    return history;
  }

  private assertDeliveryAuditSize(payload: Record<string, unknown>, reserve = 0): void {
    const encoded = JSON.stringify(currentRpcCaller() ? { ...payload, rpcCaller: currentRpcCaller() } : payload);
    if (Buffer.byteLength(encoded, "utf8") + reserve > MAX_DELIVERY_CONFIRMATION_BYTES) throw new CoreError("invalid_request: delivery confirmation audit exceeds 16 MiB");
  }

  private audit(kind: string, beeId: string | null, payload: Record<string, unknown>, at = this.now()): number {
    if (kind.startsWith("mail.confirmation_") || kind === "mail.replaced") this.assertDeliveryAuditSize(payload);
    const inserted = this.db
      .prepare("INSERT INTO audit(ts, kind, bee_id, payload) VALUES(?, ?, ?, ?)")
      .run(at, kind, beeId, JSON.stringify(currentRpcCaller() ? {...payload, rpcCaller: currentRpcCaller()} : payload));
    const seq = Number(inserted.lastInsertRowid);
    this.cachedAuditSeq = seq;
    for (const listener of this.changeListeners) listener({ kind, beeId });
    return seq;
  }

  onChange(listener: (change: StoreChange) => void): () => void {
    this.changeListeners.add(listener);
    return () => { this.changeListeners.delete(listener); };
  }

  private auditMailCanceled(message: MessageRow, reason: MailCancellationReason, canceledAt: number, cancellation?: { owner: string; confirmation: DeliveryConfirmation }): void {
    this.audit(
      "mail.canceled",
      message.beeId,
      { messageId: message.id, urgency: message.urgency, reason, canceledAt, ...(cancellation ? { cancellationOwner: cancellation.owner, deliveryConfirmation: cancellation.confirmation } : {}) },
      canceledAt,
    );
  }

  private insertMailHistoryEnqueue(seq: number, message: MessageRow, origin: MailOrigin): void {
    this.stmt(
      `INSERT INTO mail_history_enqueues(
         seq, message_id, bee_id, origin, sender, sender_truncated, body,
         body_truncated, priority, urgency, enqueued_at
       ) VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      seq,
      message.id,
      message.beeId,
      origin,
      Buffer.alloc(0),
      0,
      Buffer.alloc(0),
      0,
      message.priority,
      message.urgency,
      message.enqueuedAt,
    );
  }

  private deleteMailboxRowKeepingHistoryText(message: MessageRow): void {
    const sender = boundedUtf8Preview(message.sender, MAIL_HISTORY_SENDER_PREVIEW_BYTES);
    const body = boundedUtf8Preview(message.body, MAIL_HISTORY_BODY_PREVIEW_BYTES);
    this.stmt("UPDATE mail_history_enqueues SET sender = ?, sender_truncated = ?, body = ?, body_truncated = ?, urgency = ? WHERE message_id = ?")
      .run(Buffer.from(sender.value, "utf8"), sender.truncated ? 1 : 0, Buffer.from(body.value, "utf8"), body.truncated ? 1 : 0, message.urgency, message.id);
    this.stmt("DELETE FROM mailbox WHERE id = ?").run(message.id);
    this.pruneDarkWakeScheduleKey(message.beeId, message.id);
  }

  private markMailboxRowDelivered(beeId: string, messageId: number, at: number, generation: number): void {
    this.stmt("UPDATE mailbox SET delivered_at = ?, delivered_generation = ? WHERE id = ?").run(at, generation, messageId);
    this.pruneDarkWakeScheduleKey(beeId, messageId);
  }

  /** One-time bounded-memory projection fill for stores created by older builds. */
  private backfillMailHistoryEnqueues(): void {
    const targetSeq = this.lastAuditSeq();
    if (this.mailHistoryProjectionSeq === targetSeq) return;
    const highWaterRow = this.stmt(
      "SELECT value FROM meta WHERE key = 'mail_history_projection_seq'",
    ).get() as Row | undefined;
    let cursor = highWaterRow === undefined ? 0 : Math.max(0, Math.min(targetSeq, Number(highWaterRow.value)));
    let legacySpawnMessages: Set<string> | null = null;
    while (cursor < targetSeq) {
      const seqRows = this.stmt(
        `SELECT seq FROM audit
         WHERE kind = 'mail.enqueued' AND seq > ? AND seq <= ?
         ORDER BY seq LIMIT 250`,
      ).all(cursor, targetSeq) as Row[];
      if (seqRows.length === 0) break;
      const batchEnd = Number(seqRows[seqRows.length - 1]!.seq);
      const rows = this.stmt(
        `SELECT
           a.seq,
           a.bee_id,
           json_extract(CASE WHEN json_valid(a.payload) THEN a.payload ELSE '{}' END, '$.message.id') AS message_id,
           json_extract(CASE WHEN json_valid(a.payload) THEN a.payload ELSE '{}' END, '$.origin') AS origin,
           hex(substr(CAST(json_extract(CASE WHEN json_valid(a.payload) THEN a.payload ELSE '{}' END, '$.message.sender') AS BLOB), 1, ?)) AS sender_hex,
           length(CAST(json_extract(CASE WHEN json_valid(a.payload) THEN a.payload ELSE '{}' END, '$.message.sender') AS BLOB)) > ? AS sender_truncated,
           hex(substr(CAST(json_extract(CASE WHEN json_valid(a.payload) THEN a.payload ELSE '{}' END, '$.message.body') AS BLOB), 1, ?)) AS body_hex,
           length(CAST(json_extract(CASE WHEN json_valid(a.payload) THEN a.payload ELSE '{}' END, '$.message.body') AS BLOB)) > ? AS body_truncated,
           json_extract(CASE WHEN json_valid(a.payload) THEN a.payload ELSE '{}' END, '$.message.priority') AS priority,
           COALESCE(json_extract(CASE WHEN json_valid(a.payload) THEN a.payload ELSE '{}' END, '$.message.urgency'), 'next') AS urgency,
           json_extract(CASE WHEN json_valid(a.payload) THEN a.payload ELSE '{}' END, '$.message.enqueuedAt') AS enqueued_at
         FROM audit a
         LEFT JOIN mail_history_enqueues h ON h.seq = a.seq
         WHERE a.kind = 'mail.enqueued' AND a.seq > ? AND a.seq <= ? AND h.seq IS NULL AND json_valid(a.payload)
           AND EXISTS (SELECT 1 FROM bees WHERE bees.id = a.bee_id)
           AND json_type(CASE WHEN json_valid(a.payload) THEN a.payload ELSE '{}' END, '$.message.id') = 'integer'
           AND json_type(CASE WHEN json_valid(a.payload) THEN a.payload ELSE '{}' END, '$.message.sender') = 'text'
           AND json_type(CASE WHEN json_valid(a.payload) THEN a.payload ELSE '{}' END, '$.message.body') = 'text'
         ORDER BY a.seq`,
      ).all(
        MAIL_HISTORY_SENDER_PREVIEW_BYTES + 3,
        MAIL_HISTORY_SENDER_PREVIEW_BYTES,
        MAIL_HISTORY_BODY_PREVIEW_BYTES + 3,
        MAIL_HISTORY_BODY_PREVIEW_BYTES,
        cursor,
        batchEnd,
      ) as Row[];
      const insert = this.stmt(
        `INSERT INTO mail_history_enqueues(
           seq, message_id, bee_id, origin, sender, sender_truncated, body,
           body_truncated, priority, urgency, enqueued_at
         ) VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      );
      for (const row of rows) {
        let values: (string | number | Buffer)[];
        try {
          const seq = auditNumber(row.seq, "mail.enqueued seq");
          const messageId = auditNumber(row.message_id, `mail.enqueued message.id at seq ${seq}`);
          const beeId = auditString(row.bee_id, `mail.enqueued bee_id at seq ${seq}`);
          if (row.origin == null && legacySpawnMessages === null) {
            const facts = this.stmt(
              `SELECT
                 json_extract(result, '$.beeId') AS bee_id,
                 json_extract(result, '$.messageId') AS message_id
               FROM rpc_idempotency
               WHERE verb = 'spawn' AND json_valid(result) AND json_extract(result, '$.messageId') IS NOT NULL`,
            ).all() as Row[];
            legacySpawnMessages = new Set(
              facts.map((fact) => JSON.stringify([String(fact.bee_id), Number(fact.message_id)])),
            );
          }
          const origin = row.origin == null
            ? legacySpawnMessages!.has(JSON.stringify([beeId, messageId]))
              ? "spawn.prompt"
              : "legacy.unknown"
            : auditMailOrigin(row.origin, `mail.enqueued origin at seq ${seq}`);
          values = [
            seq,
            messageId,
            beeId,
            origin,
            decodeBoundedUtf8Hex(row.sender_hex, MAIL_HISTORY_SENDER_PREVIEW_BYTES, `sender at seq ${seq}`),
            Number(row.sender_truncated) === 1 ? 1 : 0,
            decodeBoundedUtf8Hex(row.body_hex, MAIL_HISTORY_BODY_PREVIEW_BYTES, `body at seq ${seq}`),
            Number(row.body_truncated) === 1 ? 1 : 0,
            auditNumber(row.priority, `mail.enqueued priority at seq ${seq}`),
            auditUrgency(row.urgency ?? "next", `mail.enqueued urgency at seq ${seq}`),
            auditNumber(row.enqueued_at, `mail.enqueued enqueuedAt at seq ${seq}`),
          ];
        } catch (error) {
          if (error instanceof CoreError && error.message.startsWith("mail history: malformed")) continue;
          throw error;
        }
        insert.run(...values);
      }
      cursor = batchEnd;
    }
    this.stmt(
      `INSERT INTO meta(key, value) VALUES('mail_history_projection_seq', ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
    ).run(String(targetSeq));
    this.mailHistoryProjectionSeq = targetSeq;
  }

  private mustGetBee(beeId: string): BeeRow {
    const bee = this.getBee(beeId);
    if (!bee) throw new BeeNotFoundError(beeId);
    return bee;
  }

  /** B5 — on library re-open ("boot"), all `running` commands revert to `queued`. */
  private bootRequeueRunningCommands(): void {
    const rows = this.db
      .prepare("SELECT id FROM commands WHERE status = 'running' ORDER BY id")
      .all() as Row[];
    this.bootRequeuedCommandIds = rows.map((r) => Number(r.id));
    if (this.bootRequeuedCommandIds.length === 0) return;
    const at = this.now();
    this.db
      .prepare("UPDATE commands SET status = 'queued', next_attempt_at = ? WHERE status = 'running'")
      .run(at);
    this.audit("command.boot_requeued", null, {
      commandIds: this.bootRequeuedCommandIds,
      nextAttemptAt: at,
    });
  }

  // -------------------------------------------------------------------------
  // B1 — bee lifecycle
  // -------------------------------------------------------------------------

  /**
   * v23: ids drawn from the store's injected `random` (the sim seeds it so a
   * replayed run reproduces the same segment/handoff ids); production keeps
   * Math.random, which is what the crypto uuid would give us in spirit.
   */
  private mintId(): string {
    const hex = "0123456789abcdef";
    let out = "";
    for (let i = 0; i < 32; i += 1) {
      const nibble = i === 12 ? 4 : i === 16 ? 8 + Math.floor(this.random() * 4) : Math.floor(this.random() * 16);
      out += hex[nibble];
      if (i === 7 || i === 11 || i === 15 || i === 19) out += "-";
    }
    return out;
  }

  /** Decimal/hex text avoids SQLite/JS integer overflow; the sequence never wraps. */
  private mintHandle(agent: string): string {
    const prefix = handlePrefix(agent);
    const key = `handle_sequence:${prefix}`;
    const row = this.stmt("SELECT value FROM meta WHERE key = ?").get(key) as Row | undefined;
    if (row && !/^(0|[1-9][0-9]*)$/.test(String(row.value))) throw new CoreError("mintHandle: corrupt allocation sequence");
    let next = row ? BigInt(String(row.value)) : 0n;
    for (;;) {
      const handle = `${prefix}.${next.toString(16).padStart(4, "0")}`;
      next += 1n;
      if (this.stmt("SELECT 1 FROM bee_handle_reservations WHERE handle = ?").get(handle)
        || this.stmt("SELECT 1 FROM bees WHERE handle = ? COLLATE NOCASE").get(handle)) continue;
      this.stmt("INSERT INTO meta(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run(key, next.toString());
      return handle;
    }
  }

  humanRefInstallationId(): string {
    const row = this.stmt("SELECT value FROM meta WHERE key = 'human_ref_installation_id'").get() as Row | undefined;
    if (!row || typeof row.value !== "string" || !/^[0-9a-f-]{36}$/.test(row.value)) throw new CoreError("human reference installation identity is missing or corrupt");
    return row.value;
  }

  humanRefIssuer(): HumanRefIssuer | null {
    const row = this.stmt("SELECT * FROM human_ref_issuer WHERE singleton = 1").get() as Row | undefined;
    return row ? { namespace: String(row.namespace), installationId: String(row.installation_id), authorityId: String(row.authority_id) } : null;
  }

  humanRefRegistry(): HumanRefRegistry | null {
    const row = this.stmt("SELECT authority_id, public_key FROM human_ref_registry WHERE singleton = 1").get() as Row | undefined;
    if (!row) return null;
    return { authorityId: String(row.authority_id), publicKey: String(row.public_key), allocations: Number((this.stmt("SELECT COUNT(*) AS n FROM human_ref_allocations").get() as Row).n) };
  }

  /** Explicit operator action on exactly one selected node per fleet. Never
   * auto-initialize or elect a replacement while the authority is unavailable. */
  initHumanRefRegistry(): { registry: HumanRefRegistry; applied: boolean } {
    return this.tx(() => {
      const existing = this.humanRefRegistry();
      if (existing) return { registry: existing, applied: false };
      if (this.humanRefIssuer() || this.stmt("SELECT 1 FROM bee_reference_claims WHERE human_ref IS NOT NULL LIMIT 1").get()) throw new CoreError("humanRef.registry.init: installation already has qualified references; use its existing authority, independent registries cannot be merged");
      const pair = generateKeyPairSync("ed25519");
      const publicKey = pair.publicKey.export({ type: "spki", format: "der" }).toString("base64");
      const privateKey = pair.privateKey.export({ type: "pkcs8", format: "der" }).toString("base64");
      this.stmt("INSERT INTO human_ref_registry VALUES(1, ?, ?, ?, '0')").run(humanRefAuthorityId(publicKey), publicKey, privateKey);
      return { registry: this.humanRefRegistry()!, applied: true };
    });
  }

  reserveHumanRefNamespace(installationId: string): HumanRefReceipt {
    if (typeof installationId !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(installationId)) throw new CoreError("humanRef.registry.reserve: installationId must be a canonical UUID");
    return this.tx(() => {
      const registry = this.stmt("SELECT * FROM human_ref_registry WHERE singleton = 1").get() as Row | undefined;
      if (!registry) throw new CoreError("humanRef.registry.reserve: registry is not initialized; explicitly select one authority for the fleet");
      const existing = this.stmt("SELECT receipt FROM human_ref_allocations WHERE installation_id = ?").get(installationId) as Row | undefined;
      if (existing) return verifyHumanRefReceipt(JSON.parse(String(existing.receipt)));
      if (!/^(0|[1-9][0-9]*)$/.test(String(registry.next_value))) throw new CoreError("humanRef.registry.reserve: corrupt allocation sequence");
      const next = BigInt(String(registry.next_value));
      const namespace = next.toString(36).padStart(2, "0");
      const receipt = signHumanRefReceipt({ namespace, installationId, authorityId: String(registry.authority_id) }, String(registry.public_key), String(registry.private_key));
      verifyHumanRefReceipt(receipt); // Refuse a damaged authority key pair.
      // Reserve before returning the receipt, even if the destination is offline.
      this.stmt("INSERT INTO human_ref_allocations VALUES(?, ?, ?)").run(installationId, namespace, JSON.stringify(receipt));
      this.stmt("UPDATE human_ref_registry SET next_value = ? WHERE singleton = 1").run((next + 1n).toString());
      return receipt;
    });
  }

  /** Explicit first-use trust of the selected registry, then immutable pinning.
   * Signature validation works offline; subsequent issuance uses only SQLite. */
  enrollHumanRefs(value: unknown): { issuer: HumanRefIssuer; applied: boolean } {
    const receipt = verifyHumanRefReceipt(value);
    const input: HumanRefIssuer = { namespace: receipt.namespace, installationId: receipt.installationId, authorityId: receipt.authorityId };
    if (input.installationId !== this.humanRefInstallationId()) throw new CoreError("humanRef.enroll: installationId does not match this installation");
    const registry = this.humanRefRegistry();
    if (registry && registry.authorityId !== input.authorityId) throw new CoreError("humanRef.enroll: independent registry authority conflict; federation is unsupported");
    return this.tx(() => {
      const existing = this.humanRefIssuer();
      if (existing) {
        if (existing.namespace !== input.namespace || existing.installationId !== input.installationId || existing.authorityId !== input.authorityId) throw new CoreError("humanRef.enroll: immutable enrollment conflict");
        return { issuer: existing, applied: false };
      }
      this.stmt("INSERT INTO human_ref_issuer VALUES(1, ?, ?, ?, ?)").run(input.namespace, input.installationId, input.authorityId, JSON.stringify(receipt));
      for (const row of this.stmt("SELECT id, handle FROM bees WHERE human_ref IS NULL ORDER BY id").all() as Row[]) {
        const humanRef = `${String(row.handle)}.${input.namespace}`;
        this.stmt("UPDATE bee_reference_claims SET human_ref = ?, issuing_namespace = ? WHERE bee_id = ?").run(humanRef, input.namespace, String(row.id));
        this.stmt("UPDATE bees SET human_ref = ?, issuing_namespace = ? WHERE id = ?").run(humanRef, input.namespace, String(row.id));
        this.audit("bee.human_ref", String(row.id), { beeId: String(row.id), human_ref: humanRef, issuing_namespace: input.namespace });
      }
      return { issuer: { ...input }, applied: true };
    });
  }

  createBee(input: CreateBeeInput): { bee: BeeRow; runtime: RuntimeRow } {
    return this.tx(() => {
      const id = requireBeeId(input.id ?? randomUUID(), "createBee: bee id");
      if (this.getBee(id) || this.stmt("SELECT 1 FROM bee_reference_claims WHERE bee_id = ?").get(id)) throw new CoreError(`bee already exists or was deleted: ${id}`);
      if (input.parentExternal !== undefined && typeof input.parentExternal !== "boolean") {
        throw new CoreError("createBee: parentExternal must be a boolean when given");
      }
      const parentExternal = input.parentExternal ?? false;
      if (parentExternal) requireBeeId(input.parentId, "createBee: external parentId");
      let handle: string;
      if (input.handle !== undefined) {
        requireNonEmpty(input.handle, "createBee: handle");
        if (!input.humanRef && this.stmt("SELECT 1 FROM bee_handle_reservations WHERE handle = ?").get(input.handle)) {
          throw new CoreError(`createBee: handle already taken: ${input.handle}`);
        }
        handle = input.handle;
      } else {
        handle = this.mintHandle(input.agent);
      }
      const issuer = this.humanRefIssuer();
      if ((input.humanRef === undefined) !== (input.issuingNamespace === undefined)) throw new CoreError("createBee: humanRef and issuingNamespace must be supplied together");
      const namespace = input.issuingNamespace ?? issuer?.namespace ?? null;
      const humanRef = input.humanRef ?? (namespace ? `${handle}.${namespace}` : null);
      if (input.humanRef !== undefined && (!/^[a-z0-9]+$/.test(input.issuingNamespace!) || input.humanRef !== `${handle}.${input.issuingNamespace}`)) throw new CoreError("createBee: imported reference must match handle and issuing namespace");
      if (humanRef && this.stmt("SELECT 1 FROM bee_reference_claims WHERE human_ref = ?").get(humanRef)) throw new CoreError(`createBee: human reference already taken: ${humanRef}`);
      this.stmt("INSERT INTO bee_reference_claims(bee_id, handle, human_ref, issuing_namespace) VALUES(?, ?, ?, ?)").run(id, handle, humanRef, namespace);
      this.stmt("INSERT OR IGNORE INTO bee_handle_reservations(handle) VALUES(?)").run(handle);
      const at = this.now();
      const createdAt = input.createdAt ?? at;
      if (!Number.isFinite(createdAt)) throw new CoreError("createBee: createdAt must be a finite epoch-ms number");
      const args = normalizeBeeArgs(input.args, "createBee");
      requireNonEmpty(input.name, "createBee: name");
      const account = input.account ?? null;
      if (account !== null) {
        if (typeof account !== "string" || account.length === 0) throw new CoreError("createBee: account must be a non-empty string or null");
        if (account === "auto" || account === "rr") throw new CoreError(`createBee: account '${account}' is a selection intent, never a stored binding — resolve it first`);
        this.mustGetAccount(account);
      }
      this.db
        .prepare(
          `INSERT INTO bees(id, name, agent, substrate, cwd, title, tags, session_log_path, lifecycle, created_at,
                            provider_session_id, env, imported_from, args, parent_id, parent_external, forked_from,
                            fork_seed, account, handle, human_ref, issuing_namespace, kind)
           VALUES(?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          id,
          input.name,
          input.agent,
          input.substrate,
          input.cwd,
          input.title ?? null,
          JSON.stringify(input.tags ?? []),
          input.sessionLogPath ?? null,
          createdAt,
          input.providerSessionId ?? null,
          JSON.stringify(input.env ?? {}),
          input.importedFrom ?? null,
          args === null ? null : JSON.stringify(args),
          input.parentId ?? null,
          parentExternal ? 1 : 0,
          input.forkedFrom ?? null,
          input.forkSeed ?? null,
          account,
          handle,
          humanRef,
          namespace,
          input.kind ?? "agent",
        );
      if (input.phoneOperation) this.stmt("INSERT INTO phone_spawn_origins(bee_id, origin_json) VALUES(?, ?)").run(id, JSON.stringify(this.makePhoneOrigin(input.phoneOperation.origin, null, input.phoneOperation.key, id)));
      const bee = this.mustGetBee(id);
      this.audit("bee.created", id, { bee, ...(input.spawnProvenance ? { spawnProvenance: input.spawnProvenance } : {}) });
      // v23: segment 0 — the spawn harness owns the session log from generation 1.
      this.insertTranscriptSegment({
        beeId: id,
        ordinal: 0,
        harness: input.agent,
        providerSessionId: input.providerSessionId ?? null,
        fromGeneration: 1,
        path: input.sessionLogPath ?? null,
        handoffId: null,
        createdAt: at,
      });
      if (isInboxAgent(input.agent)) {
        if (input.proc) throw new CoreError("createBee: a mailbox-only bee has no process");
        return { bee, runtime: this.insertRuntime(id, 1, at, undefined, "stopped") };
      }
      const runtime = this.insertRuntime(id, 1, at, input.proc);
      return { bee, runtime };
    });
  }

  private mapPhoneBee(row: Row): BeeRow {
    const bee = { ...mapBee(row), ...humanOutputFacts(row) };
    return row.phone_origin_json == null ? bee : { ...bee, phoneOperationOrigin: JSON.parse(String(row.phone_origin_json)) as PhoneOperationOrigin };
  }

  private humanOutputLedger(): HumanOutputLedger {
    return new HumanOutputLedger({ prepare: sql => this.stmt(sql) }, () => this.now(), (kind, beeId, payload, at) => this.audit(kind, beeId, payload, at));
  }

  tellHuman(params: BeeTellParams) {
    return this.tx(() => this.humanOutputLedger().tell(this.mustGetBee(params.beeId), this.currentRuntime(params.beeId)?.generation ?? null, params));
  }

  reactHuman(params: BeeReactParams) {
    return this.tx(() => this.humanOutputLedger().react(this.mustGetBee(params.beeId), this.currentRuntime(params.beeId)?.generation ?? null, params));
  }

  setHumanOutputMode(beeId: string, mode: HumanOutputMode, idempotencyKey: string) {
    return this.tx(() => this.humanOutputLedger().setMode(this.mustGetBee(beeId), mode, idempotencyKey));
  }

  listTells(lifecycle?: Lifecycle): BeeTellRow[] { return this.humanOutputLedger().list<BeeTellRow>("tell", lifecycle); }
  listReactions(lifecycle?: Lifecycle): BeeReactionRow[] { return this.humanOutputLedger().list<BeeReactionRow>("react", lifecycle); }

  private prepareHumanDelivery(beeId: string, messageId: number, generation: number, at: number, source?: TurnTriggerSource) {
    const message = this.getMessage(messageId);
    const answer = this.answeredQuestionId(messageId) !== null;
    if (!message) return null;
    const kind = deliveredSenderKind(message);
    const origin = source ? null : this.mailOrigin(messageId);
    const peerSeed = origin === "spawn.prompt" && this.mustGetBee(beeId).parentId !== null;
    const system = origin === "action.dispatch" || origin === "handoff.seed";
    const human = source ? source.kind === "human" : !peerSeed && !system && (kind === "human" || kind !== "automation" && (message.sender === "operator" || message.sender.startsWith("human:")));
    if (!answer && !message.phoneInput && !human) return null;
    return this.humanOutputLedger().prepareDelivery(beeId, {
      messageId, generation, humanAt: at, triggerKind: answer ? "answer" : "human",
      ...(message.phoneInput ? { phoneOrigin: message.phoneInput.envelope } : {}),
    });
  }

  getBee(beeId: string): BeeRow | null {
    const row = this.stmt(`${BEE_ROW_SELECT} WHERE bees.id = ?`).get(beeId) as Row | undefined;
    return row ? this.mapPhoneBee(row) : null;
  }

  listBees(): BeeRow[] {
    const rows = this.stmt(`${BEE_ROW_SELECT} ORDER BY bees.id`).all() as Row[];
    return rows.map(row => this.mapPhoneBee(row));
  }

  *eachBee(pageSize = 256): Generator<BeeRow, void, void> {
    let after: string | null = null;
    for (;;) {
      const rows = (after === null
        ? this.stmt(`${BEE_ROW_SELECT} ORDER BY bees.id LIMIT ?`).all(pageSize)
        : this.stmt(`${BEE_ROW_SELECT} WHERE bees.id > ? ORDER BY bees.id LIMIT ?`).all(after, pageSize)) as Row[];
      for (const row of rows) yield this.mapPhoneBee(row);
      if (rows.length < pageSize) return;
      after = String(rows[rows.length - 1]!.id);
    }
  }

  /** Naming needs only eligible identities, never process env or archived history. */
  listAutoTitleCandidates(): Pick<BeeRow, "id" | "title" | "lifecycle">[] {
    return (this.stmt(
      `SELECT id, title, lifecycle FROM bees WHERE lifecycle = 'active' AND (title IS NULL OR title = '') AND agent != '${INBOX_AGENT}' ORDER BY id`,
    ).all() as Row[]).map(row => ({
      id: String(row.id),
      title: row.title as string | null,
      lifecycle: row.lifecycle as BeeRow["lifecycle"],
    }));
  }

  /** Health probes count the narrow lifecycle index without decoding Bee payloads. */
  countBeesByLifecycle(): { total: number; active: number; archived: number } {
    const counts = { total: 0, active: 0, archived: 0 };
    for (const row of this.stmt("SELECT lifecycle, COUNT(*) AS count FROM bees GROUP BY lifecycle").all()) {
      const count = Number(row.count);
      counts.total += count;
      if (row.lifecycle === "active") counts.active = count;
      else if (row.lifecycle === "archived") counts.archived = count;
    }
    return counts;
  }

  /**
   * v6 — rename. Names follow createBee's rules (non-empty; NOT unique — the
   * id is the identity, names are labels; the CLI resolves ambiguous names by
   * refusing). An identical name is a silent no-op; a change is audited as
   * `bee.renamed` and replayable.
   */
  renameBee(beeId: string, name: string): { bee: BeeRow; applied: boolean } {
    requireNonEmpty(name, "renameBee: name");
    return this.tx(() => {
      const bee = this.mustGetBee(beeId);
      if (bee.name === name) return { bee, applied: false };
      this.stmt("UPDATE bees SET name = ? WHERE id = ?").run(name, beeId);
      this.audit("bee.renamed", beeId, { beeId, name, previous: bee.name });
      return { bee: this.mustGetBee(beeId), applied: true };
    });
  }

  /**
   * Display title (the Apiary tab/list label when `name` is a generated slug).
   * Identity stays on id/handle/name. Identical title is a silent no-op.
   * Audit `bee.titled` so the mirror fold updates `bee.title`.
   */
  setBeeTitle(beeId: string, title: string, source = "auto"): { bee: BeeRow; applied: boolean } {
    requireNonEmpty(title, "setBeeTitle: title");
    return this.tx(() => {
      const bee = this.mustGetBee(beeId);
      if (bee.title === title) return { bee, applied: false };
      this.stmt("UPDATE bees SET title = ? WHERE id = ?").run(title, beeId);
      this.audit("bee.titled", beeId, { beeId, title, previous: bee.title, source });
      return { bee: this.mustGetBee(beeId), applied: true };
    });
  }

  /**
   * v6 — tag edit: `remove` first, then `add` (so add-then-remove of the same
   * tag removes). Order is preserved: surviving tags keep their position, new
   * tags append in `add` order, duplicates collapse. Unchanged = silent no-op;
   * a change is audited as `bee.tagged` (payload carries the full new list —
   * the mirror row is `tags` verbatim).
   */
  tagBee(beeId: string, edit: { add?: string[]; remove?: string[] }): TagResult {
    const add = normalizeStringList(edit.add, "tagBee: add");
    const remove = normalizeStringList(edit.remove, "tagBee: remove");
    return this.tx(() => {
      const bee = this.mustGetBee(beeId);
      const removeSet = new Set(remove);
      const next: string[] = [];
      for (const t of bee.tags) if (!removeSet.has(t) && !next.includes(t)) next.push(t);
      for (const t of add) if (!next.includes(t)) next.push(t);
      const removed = bee.tags.filter((t) => !next.includes(t));
      const added = next.filter((t) => !bee.tags.includes(t));
      const applied = next.length !== bee.tags.length || next.some((t, i) => bee.tags[i] !== t);
      if (!applied) return { bee, applied: false, added: [], removed: [] };
      this.stmt("UPDATE bees SET tags = ? WHERE id = ?").run(JSON.stringify(next), beeId);
      this.audit("bee.tagged", beeId, { beeId, tags: next, previous: bee.tags, added, removed });
      return { bee: this.mustGetBee(beeId), applied: true, added, removed };
    });
  }

  /** v21 — local children of this bee (any lifecycle), by id. */
  listChildren(beeId: string): BeeRow[] {
    const rows = this.stmt(
      `${BEE_ROW_SELECT} WHERE bees.parent_id = ? AND bees.parent_external = 0 ORDER BY bees.id`,
    ).all(beeId) as Row[];
    return rows.map(row => this.mapPhoneBee(row));
  }

  archiveBee(beeId: string, executionCommandId?: number): BeeRow {
    return this.tx(() => {
      if (executionCommandId !== undefined) {
        const command = this.getCommand(executionCommandId);
        if (!command || command.beeId !== beeId || command.verb !== "archive" || command.status !== "running") throw new ExecutionFenceError("rpc_execution_stale", "Archive command binding is not running");
        if (!this.executionLedger.commandAllowed(executionCommandId)) return this.mustGetBee(beeId);
      }
      const bee = this.mustGetBee(beeId);
      if (bee.lifecycle !== "active") {
        throw new IllegalTransitionError(
          `lifecycle ${bee.lifecycle} → archived is outside B1's graph (bee ${beeId})`,
        );
      }
      return this.applyArchive(beeId);
    });
  }

  private applyArchive(beeId: string): BeeRow {
    this.cancelAuthDeathRecovery(beeId);
    this.deleteDarkWakeAndSleepMeta(beeId);
    const at = this.now();
    this.stmt("UPDATE bees SET lifecycle = 'archived', archived_at = ? WHERE id = ?").run(at, beeId);
    this.audit("bee.archived", beeId, { beeId, archivedAt: at });
    this.mootQueuedWakes(beeId, "superseded_by_archive");
    return this.mustGetBee(beeId);
  }

  private mootQueuedWakes(beeId: string, reason: string): void {
    const finishedAt = this.now();
    for (const row of this.stmt("SELECT * FROM commands WHERE bee_id = ? AND status = 'queued' AND verb = 'send_wake' ORDER BY id").all(beeId) as Row[]) {
      const pending = mapCommand(row);
      this.stmt("UPDATE commands SET status = 'done', finished_at = ? WHERE id = ?").run(finishedAt, pending.id);
      this.audit("command.moot", beeId, { commandId: pending.id, verb: pending.verb, targetGeneration: pending.targetGeneration, finishedAt, reason });
    }
  }

  unarchiveBee(beeId: string): BeeRow {
    return this.tx(() => {
      const bee = this.mustGetBee(beeId);
      if (bee.lifecycle !== "archived") {
        throw new IllegalTransitionError(
          `lifecycle ${bee.lifecycle} → active is outside B1's graph (bee ${beeId})`,
        );
      }
      return this.applyUnarchive(beeId);
    });
  }

  private applyUnarchive(beeId: string): BeeRow {
    this.stmt("UPDATE bees SET lifecycle = 'active', archived_at = NULL WHERE id = ?").run(beeId);
    this.audit("bee.unarchived", beeId, { beeId });
    return this.mustGetBee(beeId);
  }

  /**
   * Q1 — delete is immediate: record, mailbox, runtimes, flags all removed now; the
   * session log path is returned for the caller to remove (core does no file I/O).
   * An active bee passes through `archived` first (audited) so every step stays on
   * B1's graph. Pending commands for the bee settle `done` (moot — B6 philosophy).
   */
  deleteBee(beeId: string): DeleteResult {
    this.pendingStartBoundAtCache.delete(beeId);
    return this.tx(() => {
      const bee = this.mustGetBee(beeId);
      if (bee.activeMoveId) {
        this.applySupersedeBeeMove(bee.activeMoveId, {
          stage: "validate",
          code: "superseded",
          detail: "bee deleted",
        });
      }
      if (bee.activeHandoffId) {
        this.applySupersedeBeeHandoff(bee.activeHandoffId, {
          stage: "validate",
          code: "superseded",
          detail: "bee deleted",
        });
      }
      const thread = this.threadOperationForSuccessor(beeId);
      if (thread) this.writeThreadOperation({ ...thread, phase: "failed", transcriptReady: false,
        failure: { stage: thread.phase === "copying" || thread.phase === "compacting" ? thread.phase : "starting", code: "successor_deleted", detail: "Successor was deleted", retryable: false }, updatedAt: this.now() });
      if (bee.lifecycle === "active") this.applyArchive(beeId);
      const current = this.currentRuntime(beeId);
      const livePid = current && current.state !== "stopped" ? current.pid : null;
      const at = this.now();
      const pending = this.db
        // Without the hint, ORDER BY id makes SQLite scan this bee's settled
        // history through commands_by_bee before checking pending status.
        .prepare(
          `SELECT id FROM commands INDEXED BY commands_by_bee_status
           WHERE bee_id = ? AND status IN ('queued','running') ORDER BY id`,
        )
        .all(beeId) as Row[];
      const settledCommandIds = pending.map((r) => Number(r.id));
      if (settledCommandIds.length > 0) {
        this.db
          .prepare("UPDATE commands SET status = 'done', finished_at = ? WHERE bee_id = ? AND status IN ('queued','running')")
          .run(at, beeId);
      }
      // v21 parenting policy: delete ORPHANS only local children
      // (parent_id → null, audited per child). External parent claims are
      // provenance owned outside this node, even if the ID also exists
      // locally, so deletion never clears them. Archive touches no child.
      const orphanedChildIds = (this.stmt(
        "SELECT id FROM bees WHERE parent_id = ? AND parent_external = 0 ORDER BY id",
      ).all(beeId) as Row[]).map((child) => String(child.id));
      for (const childId of orphanedChildIds) {
        this.stmt("UPDATE bees SET parent_id = NULL WHERE id = ?").run(childId);
        this.audit("bee.orphaned", childId, { beeId: childId, parentId: beeId, reason: "parent_deleted" });
      }
      // A bound admission is represented by this bee's pending/runtime facts.
      // Deletion removes those facts, so close the claim in the same
      // transaction instead of letting it reappear as an unobserved hold.
      for (const reservation of this.listAccountAdmissions()) {
        if (reservation.beeId === beeId && reservation.releasedAt === null) {
          this.releaseAccountAdmission(reservation.id);
        }
      }
      // ON DELETE CASCADE removes runtimes, flags, mailbox, questions, seals,
      // tasks, and task_supply.
      this.stmt("DELETE FROM delivery_confirmation_decisions WHERE bee_id = ?").run(beeId);
      this.stmt("DELETE FROM mail_history_enqueues WHERE bee_id = ?").run(beeId);
      this.deleteDarkWakeAndSleepMeta(beeId);
      this.stmt("DELETE FROM bees WHERE id = ?").run(beeId);
      this.audit(
        "bee.deleted",
        beeId,
        {
          beeId,
          deletedAt: at,
          sessionLogPath: bee.sessionLogPath,
          settledCommandIds,
        },
        at,
      );
      return { beeId, sessionLogPath: bee.sessionLogPath, livePid, settledCommandIds, orphanedChildIds };
    });
  }

  // -------------------------------------------------------------------------
  // B2 — runtime states & generations
  // -------------------------------------------------------------------------

  currentRuntime(beeId: string): RuntimeRow | null {
    const row = this.stmt(
      "SELECT * FROM runtimes WHERE bee_id = ? ORDER BY generation DESC LIMIT 1",
    ).get(beeId) as Row | undefined;
    return row ? mapRuntime(row) : null;
  }

  creationLineage(beeId: string): { parentId: string | null; parentExternal: boolean } | null {
    const row = this.stmt("SELECT payload FROM audit WHERE bee_id = ? AND kind = 'bee.created' ORDER BY seq LIMIT 1").get(beeId) as Row | undefined;
    if (!row) return null;
    const { bee } = JSON.parse(row.payload as string) as { bee: BeeRow };
    return { parentId: bee.parentId, parentExternal: bee.parentExternal };
  }

  runtimesByPid(pid: number): Array<{ beeId: string; generation: number; substrate: string; stopped: boolean }> {
    return (this.stmt(
      `SELECT runtime.bee_id, runtime.generation, runtime.state, bee.substrate
       FROM runtimes AS runtime
       JOIN bees AS bee ON bee.id = runtime.bee_id
       WHERE runtime.pid = ?
       ORDER BY runtime.bee_id, runtime.generation`,
    ).all(pid) as Row[]).map(row => ({ beeId: String(row.bee_id), generation: Number(row.generation), substrate: String(row.substrate), stopped: row.state === "stopped" }));
  }

  listRuntimes(beeId: string): RuntimeRow[] {
    const rows = this.db
      .prepare("SELECT * FROM runtimes WHERE bee_id = ? ORDER BY generation")
      .all(beeId) as Row[];
    return rows.map(mapRuntime);
  }

  private insertRuntime(
    beeId: string,
    generation: number,
    at: number,
    proc?: { pid: number; pidStartedAt: number },
    initial: "booting" | "stopped" = "booting",
  ): RuntimeRow {
    this.db
      .prepare(
        `INSERT INTO runtimes(bee_id, generation, state, exit_cause, pid, pid_started_at, started_at, updated_at, process_identity)
         VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(beeId, generation, initial, initial === "stopped" ? "clean" : null, proc?.pid ?? null, proc?.pidStartedAt ?? null, at, at, proc ? '{"kind":"pending-new-start"}' : null);
    const runtime = this.currentRuntime(beeId);
    if (!runtime || runtime.generation !== generation) throw new CoreError("runtime insert lost");
    this.audit("runtime.created", beeId, { runtime });
    return runtime;
  }

  /**
   * B2 — state update stamped with the generation it refers to. An update for a
   * non-current generation is a recorded no-op (audit row, no state change).
   * Illegal transitions for the CURRENT generation throw.
   *
   * v9 `opts.synthetic` (booting → running only): the transition was derived
   * from a DRIVER-MINTED observation (the readyAtSpawn synthetic booted), not
   * from real process output. The state still moves — delivery needs the
   * runtime out of `booting` — but it is provisional: the spawn-failure
   * budget is NOT reset, and a later crashed/clean exit of this generation
   * counts against the budget exactly like an exit during `booting` (unless
   * `recordBootEvidence` upgraded it to real first).
   */
  updateRuntimeState(
    beeId: string,
    generation: number,
    state: RuntimeState,
    opts: {
      exitCause?: ExitCause;
      exitDetail?: string;
      exhaustSpawnBudget?: boolean;
      pid?: number;
      pidStartedAt?: number;
      synthetic?: boolean;
      /** Turn-end projection: phase + last-output fact commit together. */
      recordOutput?: boolean;
      endedQuiet?: boolean;
      lastMessage?: string;
      stop?: import("./quota.ts").TurnStop;
      turnOpener?: TurnTriggerSource & { messageId: number };
    } = {},
  ): { applied: boolean } {
    if (!RUNTIME_TRANSITIONS[state]) {
      throw new IllegalTransitionError(`unknown runtime state: ${state}`);
    }
    return this.tx(() => {
      this.mustGetBee(beeId);
      const current = this.currentRuntime(beeId);
      if (!current) throw new CoreError(`bee ${beeId} has no runtime rows`);
      if (generation !== current.generation) {
        this.audit("runtime.stale_update", beeId, {
          beeId,
          generation,
          currentGeneration: current.generation,
          requestedState: state,
        });
        return { applied: false };
      }
      if (!RUNTIME_TRANSITIONS[current.state].includes(state)) {
        throw new IllegalTransitionError(
          `runtime ${beeId}#${generation}: ${current.state} → ${state} is outside B2's graph`,
        );
      }
      if (state === "stopped") {
        if (!opts.exitCause || !EXIT_CAUSES.includes(opts.exitCause)) {
          throw new IllegalTransitionError(
            `runtime ${beeId}#${generation}: stopped requires an exit_cause from (${EXIT_CAUSES.join(", ")})`,
          );
        }
      } else if (opts.exitCause) {
        throw new IllegalTransitionError(
          `runtime ${beeId}#${generation}: exit_cause is only valid on stopped`,
        );
      }
      if (opts.recordOutput === true && state !== "idle") {
        throw new IllegalTransitionError("recordOutput is only valid on a transition to idle");
      }
      if (opts.lastMessage !== undefined && opts.recordOutput !== true) {
        throw new IllegalTransitionError("lastMessage is only valid with recordOutput");
      }
      if (opts.pid !== undefined && opts.pidStartedAt === undefined) {
        throw new CoreError("pid updates require pidStartedAt (boot re-adoption needs both)");
      }
      const at = this.now();
      const pid = opts.pid !== undefined ? opts.pid : current.pid;
      const pidStartedAt = opts.pidStartedAt !== undefined ? opts.pidStartedAt : current.pidStartedAt;
      // v9 boot evidence: set on the booting → running edge, sticky afterwards
      // ('real' is never downgraded — evidence, once seen, stays evidence).
      let bootEvidence = current.bootEvidence;
      if (current.state === "booting" && state === "running" && bootEvidence !== "real") {
        bootEvidence = opts.synthetic === true ? "synthetic" : "real";
      }
      this.db
        .prepare(
          `UPDATE runtimes SET state = ?, exit_cause = ?, pid = ?, pid_started_at = ?, boot_evidence = ?, updated_at = ?
           WHERE bee_id = ? AND generation = ?`,
        )
        .run(state, opts.exitCause ?? null, pid, pidStartedAt, bootEvidence, at, beeId, generation);
      if (opts.pid !== undefined) this.db.prepare("UPDATE runtimes SET process_identity=COALESCE(process_identity,?) WHERE bee_id=? AND generation=?").run('{"kind":"pending-new-start"}', beeId, generation);
      if (state === "stopped") this.pauseMultilineDeliveryBee(beeId);
      const turnTrigger = current.state === "idle" && state === "running"
        ? this.applyTurnStartTrigger(beeId, current, opts.turnOpener, at)
        : current.state === "running" && (state === "idle" || (state === "stopped" && opts.stop !== undefined)) ? this.applyTurnEndTrigger(beeId, generation, at, opts.endedQuiet, opts.stop) : null;
      const runtime = this.currentRuntime(beeId);
      const exitDetail = state === "stopped" && opts.exitCause === "stopped_by_system"
        ? this.systemStopReason(beeId, generation) ?? opts.exitDetail
        : undefined;
      this.audit("runtime.updated", beeId, { runtime, ...(turnTrigger ? { turnTrigger } : {}), ...(exitDetail ? { exitDetail } : {}) });
      if (opts.recordOutput === true) this.applyRecordOutput(beeId, at, generation, opts.lastMessage);
      // Spawn-failure budget (contract §4.2 spawn_failed, B5 bounded): an
      // unproven runtime either died on its own or exhausted the daemon's boot
      // deadline. The durable, generation-fenced stop command distinguishes a
      // hang-policy stop from ordinary system stops without changing exitCause.
      const unprovenBoot = current.state === "booting" || current.bootEvidence === "synthetic";
      const naturalBootExit = opts.exitCause === "crashed" || opts.exitCause === "clean";
      const executedHangStop = opts.exitCause === "stopped_by_system"
        && this.hasExecutedBootHangStopCommand(beeId, generation);
      if (state === "stopped" && unprovenBoot && (naturalBootExit || executedHangStop)) {
        this.applySpawnFailure(
          beeId,
          generation,
          opts.exitCause!,
          opts.exitDetail ?? (executedHangStop ? "hang_policy" : undefined),
          opts.exhaustSpawnBudget === true,
        );
      } else if (current.state === "booting" && state === "running" && bootEvidence === "real") {
        this.applySpawnFailuresReset(beeId, `runtime booted (generation ${generation})`);
        this.applyClearThreadWriterLocked(beeId, `runtime booted (generation ${generation})`);
      }
      return { applied: true };
    });
  }

  /**
   * v9 — real boot evidence for the CURRENT generation: the adapter parsed an
   * actual line from the process (a real booted/init, a turn signal, flag
   * evidence — any parsed output). Upgrades a provisional (synthetic) or
   * still-booting runtime to `boot_evidence = 'real'`, resets the bee's
   * spawn-failure budget and clears `spawn_failed` (spec 03 contrary
   * evidence). Idempotent; a stale generation or an already-stopped runtime
   * is a silent no-op — the exit accounting for it has already happened.
   */
  recordBootEvidence(beeId: string, generation: number, reason?: string): { applied: boolean } {
    return this.tx(() => {
      this.mustGetBee(beeId);
      const current = this.currentRuntime(beeId);
      if (!current || current.generation !== generation || current.state === "stopped") {
        return { applied: false };
      }
      if (current.bootEvidence !== "real") {
        this.db
          .prepare("UPDATE runtimes SET boot_evidence = 'real' WHERE bee_id = ? AND generation = ?")
          .run(beeId, generation);
        this.audit("runtime.updated", beeId, { runtime: this.currentRuntime(beeId) });
      }
      const { applied } = this.applySpawnFailuresReset(
        beeId,
        reason ?? `runtime produced real output (generation ${generation})`,
      );
      return { applied: applied || current.bootEvidence !== "real" };
    });
  }

  /**
   * One more consecutive boot failure for the bee. Below the budget the next
   * wake is deferred by the B5 backoff table (see applyWakeIfNeeded); at the
   * budget the `spawn_failed` flag is set — visibly blocked — and no further
   * wakes are enqueued until contrary evidence clears it.
   */
  private applySpawnFailure(beeId: string, generation: number, exitCause: ExitCause, detail?: string, exhaust = false): void {
    const failures = exhaust ? Math.max(this.maxAttempts, this.mustGetBee(beeId).spawnFailures + 1) : this.mustGetBee(beeId).spawnFailures + 1;
    this.stmt("UPDATE bees SET spawn_failures = ? WHERE id = ?").run(failures, beeId);
    this.audit("bee.spawn_failures", beeId, {
      beeId,
      spawnFailures: failures,
      reason: exhaust ? "boot_exit_not_retryable" : "boot_exit",
      generation,
      exitCause,
      budget: this.maxAttempts,
      ...(detail ? { detail } : {}),
    });
    if (failures >= this.maxAttempts) {
      this.applySetFlag(
        beeId,
        "spawn_failed",
        (exhaust
          ? `runtime failed to start with an error a retry cannot fix (generation ${generation}, ${exitCause}`
          : `runtime exited during boot ${failures} times in a row (generation ${generation}, ${exitCause}`) +
          `${detail ? `: ${detail}` : ""}); ` +
          "not reviving again until it boots or an operator revives it",
      );
    }
  }

  private applySpawnFailuresReset(beeId: string, reason: string): { applied: boolean } {
    const bee = this.mustGetBee(beeId);
    let applied = false;
    if (bee.spawnFailures !== 0) {
      this.stmt("UPDATE bees SET spawn_failures = 0 WHERE id = ?").run(beeId);
      this.audit("bee.spawn_failures", beeId, { beeId, spawnFailures: 0, reason });
      applied = true;
    }
    // Contrary evidence clears the flag (spec 03): every setter has a clearer.
    // Silent when nothing was set — success is the common case.
    if (this.applyClearFlag(beeId, "spawn_failed", reason).applied) applied = true;
    return { applied };
  }

  /**
   * Operator action against the spawn-failure budget: an explicit `revive`
   * resets the counter and clears `spawn_failed`, granting a fresh budget for
   * the attempt it is about to make ("no flag is permanent short of operator
   * action", spec 03). Idempotent; a no-op when nothing is set.
   */
  resetSpawnFailures(beeId: string, reason = "operator revive"): { applied: boolean } {
    return this.tx(() => {
      this.mustGetBee(beeId);
      return this.applySpawnFailuresReset(beeId, reason);
    });
  }

  /**
   * When the next wake-driven revive may run after boot failures: the B5
   * table (base × 2^(n-1)) from the moment the last generation stopped.
   * Undefined = no boot failures, wake immediately.
   */
  private wakeNotBefore(bee: BeeRow, current: RuntimeRow | null): number | undefined {
    if (!current) return undefined;
    const bootFailure = bee.spawnFailures > 0 ? current.updatedAt + this.backoffBaseMs * 2 ** (bee.spawnFailures - 1) : undefined;
    const lock = this.threadWriterLockEpisode(bee.id, current);
    if (!lock?.stoppedByLock) return bootFailure;
    if (lock.endedOwnRunner && lock.stops <= 2) return bootFailure;
    const lockRetry = current.updatedAt + Math.min(THREAD_WRITER_LOCKED_RETRY_MAX_MS, THREAD_WRITER_LOCKED_RETRY_MIN_MS * 2 ** (lock.stops - 1));
    return Math.max(lockRetry, bootFailure ?? 0);
  }

  private freshMailWakeNotBefore(bee: BeeRow, current: RuntimeRow | null): number | undefined {
    if (!current) return undefined;
    const bootFailure = bee.spawnFailures > 0 ? current.updatedAt + this.backoffBaseMs * 2 ** (bee.spawnFailures - 1) : undefined;
    if (!this.threadWriterLockEpisode(bee.id, current)?.stoppedByLock) return bootFailure;
    return Math.max(current.updatedAt + THREAD_WRITER_LOCKED_RETRY_MIN_MS, bootFailure ?? 0);
  }

  private asleepMailBatchMsOf(bee: BeeRow): number | null {
    if (!this.asleepMailBatchMsForBee || !this.asleepMailBatchConfigured()) return null;
    const batchMs = this.asleepMailBatchMsForBee(bee);
    return batchMs !== null && Number.isFinite(batchMs) && batchMs > 0 ? batchMs : null;
  }

  private asleepMailNeedsImmediateWake(m: MessageRow, seedId: number | null, handoffSeedId: number | null): boolean {
    if (m.urgency === "now" || m.humanChat !== undefined || m.phoneInput !== undefined) return true;
    if (m.id === seedId || m.id === handoffSeedId) return true;
    if (this.mailBatchControl(m.id) || automationDeliveryClass(m.automationKind) !== "ordinary") return true;
    if (this.answeredQuestionId(m.id) !== null) return true;
    const origin = this.mailOrigin(m.id);
    if (origin === "action.dispatch" || origin === "handoff.seed") return false;
    const kind = deliveredSenderKind(m);
    if (kind === "automation") return false;
    return kind === "human" || m.sender === "operator" || m.sender.startsWith("human:");
  }

  private asleepMailBatchNotBefore(bee: BeeRow, current: RuntimeRow | null): number | undefined {
    const batchMs = this.asleepMailBatchMsOf(bee);
    if (batchMs === null) return undefined;
    if (!current || current.state !== "stopped") return undefined;
    const pending = this.undeliveredMessages(bee.id).filter((m) => m.deliveryHold?.stage !== "held");
    if (pending.length === 0) return undefined;
    const seedId = this.pendingHumanFirstSeedMessageId(bee.id);
    const handoffSeedId = this.pendingHandoffSeedMessageId(bee.id);
    if (pending.some((m) => this.asleepMailNeedsImmediateWake(m, seedId, handoffSeedId))) return undefined;
    const now = this.now();
    const lastActiveAt = bee.lastOutputAt ?? current.updatedAt;
    const idleFor = now - lastActiveAt;
    const cacheWarmSafeMs = 55 * 60_000;
    const cacheColdMs = 60 * 60_000;
    if (idleFor >= 0 && idleFor < cacheColdMs && idleFor + batchMs >= cacheWarmSafeMs) return undefined;
    const dueAt = pending[0]!.enqueuedAt + batchMs;
    return dueAt > now ? dueAt : undefined;
  }

  private expediteAsleepMailBatch(bee: BeeRow, current: RuntimeRow | null, pending: CommandRow): CommandRow {
    if (pending.verb !== "send_wake" || pending.status !== "queued" || pending.args.reason !== "asleep_mail_batch") return pending;
    const desired = this.asleepMailBatchNotBefore(bee, current);
    if (desired !== undefined && (pending.attempts > 0 || desired >= pending.nextAttemptAt)) return pending;
    const base = this.freshMailWakeNotBefore(bee, current);
    const nextAttemptAt = Math.max(this.now(), desired ?? 0, base ?? 0);
    const nextArgs = desired === undefined ? {} : { reason: "asleep_mail_batch", batchDueAt: nextAttemptAt };
    this.stmt("UPDATE commands SET next_attempt_at = ?, args = ? WHERE id = ?").run(nextAttemptAt, JSON.stringify(nextArgs), pending.id);
    this.audit("command.requeued", bee.id, { commandId: pending.id, attempts: pending.attempts, nextAttemptAt, cause: "asleep_mail_batch_bypass", detail: null });
    return { ...pending, nextAttemptAt, args: nextArgs };
  }

  expediteAsleepMailBatches(): number {
    return this.tx(() => {
      const rows = this.stmt(
        "SELECT * FROM commands WHERE verb = 'send_wake' AND status = 'queued' AND json_extract(args, '$.reason') = 'asleep_mail_batch'",
      ).all() as Row[];
      let updated = 0;
      for (const row of rows) {
        const cmd = mapCommand(row);
        const bee = this.getBee(cmd.beeId);
        if (!bee) continue;
        const after = this.expediteAsleepMailBatch(bee, this.currentRuntime(bee.id), cmd);
        if (after.nextAttemptAt !== cmd.nextAttemptAt || after.args.reason !== cmd.args.reason) updated += 1;
      }
      return updated;
    });
  }

  asleepMailBatchDueAt(beeId: string): number | null {
    if (!this.asleepMailBatchMsForBee || !this.asleepMailBatchConfigured()) return null;
    const bee = this.getBee(beeId);
    if (!bee || this.asleepMailBatchMsOf(bee) === null) return null;
    const row = this.stmt(
      `SELECT json_extract(args, '$.reason') AS reason, json_extract(args, '$.batchDueAt') AS due_at
       FROM commands INDEXED BY commands_by_bee WHERE bee_id = ? AND verb = 'send_wake' ORDER BY id DESC LIMIT 1`,
    ).get(beeId) as Row | undefined;
    return row && row.reason === "asleep_mail_batch" && row.due_at !== null ? Number(row.due_at) : null;
  }

  private expediteLockRetryForFreshMail(bee: BeeRow, current: RuntimeRow | null, pending: CommandRow): CommandRow {
    if (pending.verb !== "send_wake" || pending.status !== "queued" || !this.threadWriterLockEpisode(bee.id, current)?.stoppedByLock) return pending;
    const nextAttemptAt = Math.max(this.now(), this.freshMailWakeNotBefore(bee, current) ?? 0);
    if (nextAttemptAt >= pending.nextAttemptAt) return pending;
    this.stmt("UPDATE commands SET next_attempt_at = ? WHERE id = ?").run(nextAttemptAt, pending.id);
    this.audit("command.requeued", bee.id, { commandId: pending.id, attempts: pending.attempts, nextAttemptAt, cause: "thread_writer_locked_fresh_mail", detail: null });
    return { ...pending, nextAttemptAt };
  }

  private threadWriterLockEpisode(beeId: string, current: RuntimeRow | null): { stops: number; startedAt: number; stoppedByLock: boolean; lastStop: boolean; endedOwnRunner: boolean; lastDetail: string | null } | null {
    const row = this.stmt(
      `SELECT COUNT(*) AS stops, MIN(enqueued_at) AS started_at, MAX(target_generation) AS last_generation FROM commands
       WHERE bee_id = ? AND verb = 'stop' AND status != 'failed' AND json_extract(args, '$.reason') = ?
         AND target_generation > COALESCE((SELECT MAX(generation) FROM runtimes WHERE bee_id = ? AND boot_evidence = 'real'), 0)`,
    ).get(beeId, THREAD_WRITER_LOCKED_STOP_REASON, beeId) as Row | undefined;
    const stops = Number(row?.stops ?? 0);
    if (stops === 0) return null;
    const lastGen = Number(row!.last_generation);
    const stoppedByLock = current?.state === "stopped" && lastGen === current.generation;
    const lastStop = stoppedByLock && current.exitCause !== "stopped_by_user" && !this.hasUserStop(beeId, current.generation);
    const lastRow = this.stmt(
      `SELECT json_extract(args, '$.endedOwnRunner') AS ended_own_runner, json_extract(args, '$.lockDetail') AS lock_detail FROM commands
       WHERE bee_id = ? AND verb = 'stop' AND status != 'failed' AND json_extract(args, '$.reason') = ? AND target_generation = ?
       ORDER BY id DESC LIMIT 1`,
    ).get(beeId, THREAD_WRITER_LOCKED_STOP_REASON, lastGen) as Row | undefined;
    const endedOwnRunner = Number(lastRow?.ended_own_runner ?? 0) === 1;
    const lastDetail = typeof lastRow?.lock_detail === "string" && isThreadWriterLockedDetail(lastRow.lock_detail) ? lastRow.lock_detail : null;
    return { stops, startedAt: Number(row!.started_at), stoppedByLock, lastStop, endedOwnRunner, lastDetail };
  }

  private threadWriterLockWindowExpired(lock: { startedAt: number } | null, at: number): boolean {
    return lock !== null && at - Math.min(lock.startedAt, at) >= this.threadWriterLockRetryWindowMs;
  }

  private threadWriterLockRetriesExhausted(beeId: string, current: RuntimeRow | null, at: number): boolean {
    const lock = this.threadWriterLockEpisode(beeId, current);
    return lock?.lastStop === true && this.threadWriterLockWindowExpired(lock, at);
  }

  private threadWriterLockRetriesEnded(bee: BeeRow, current: RuntimeRow | null): boolean {
    return (bee.lifecycle === "archived" || this.hasPendingArchive(bee.id)) && current !== null && this.threadWriterLockEpisode(bee.id, current)?.lastStop === true;
  }

  hasPendingArchive(beeId: string): boolean {
    return this.stmt("SELECT 1 FROM commands WHERE bee_id = ? AND verb = 'archive' AND status IN ('queued','running') LIMIT 1").get(beeId) !== undefined;
  }

  hasUserStop(beeId: string, generation: number): boolean {
    return this.stmt(
      "SELECT 1 FROM commands WHERE bee_id = ? AND verb = 'stop' AND status != 'failed' AND target_generation = ? AND json_extract(args, '$.cause') = 'stopped_by_user' LIMIT 1",
    ).get(beeId, generation) !== undefined;
  }

  endThreadWriterLock(beeId: string, reason: string): void {
    this.tx(() => this.applyClearThreadWriterLocked(beeId, reason));
  }

  markThreadWriterLockRetriesStopped(beeId: string): void {
    this.tx(() => this.applyThreadWriterLockRetriesStopped(beeId));
  }

  threadWriterLockDetail(beeId: string, at: number, holder?: ThreadWriterLockHolderDetail): string {
    const state = this.threadWriterLockWindowExpired(this.threadWriterLockEpisode(beeId, this.currentRuntime(beeId)), at) ? "retries_stopped" : "retrying";
    return formatThreadWriterLockedDetail(state, holder);
  }

  wasThreadWriterLockStop(beeId: string, generation: number): boolean {
    return this.stmt(
      "SELECT 1 FROM commands WHERE bee_id = ? AND verb = 'stop' AND status != 'failed' AND target_generation = ? AND json_extract(args, '$.reason') = ? LIMIT 1",
    ).get(beeId, generation, THREAD_WRITER_LOCKED_STOP_REASON) !== undefined;
  }

  private threadWriterLockedFlag(beeId: string): FlagRow | null {
    const row = this.db
      .prepare("SELECT * FROM flags WHERE bee_id = ? AND flag = 'resource_blocked' AND cleared_at IS NULL")
      .get(beeId) as Row | undefined;
    const flag = row ? mapFlag(row) : null;
    return flag && isThreadWriterLockedDetail(flag.detail) ? flag : null;
  }

  private applyRaiseThreadWriterLockBehind(beeId: string, at: number): void {
    const bee = this.getBee(beeId);
    const current = this.currentRuntime(beeId);
    const episode = this.threadWriterLockEpisode(beeId, current);
    if (!bee || !current || current.state !== "stopped" || !episode?.lastStop || this.threadWriterLockRetriesEnded(bee, current)) return;
    const exhausted = this.threadWriterLockRetriesExhausted(beeId, current, at);
    const detail = episode.lastDetail
      ? exhausted ? threadWriterLockedStoppedDetail(episode.lastDetail) : episode.lastDetail
      : exhausted ? THREAD_WRITER_LOCKED_STOPPED_DETAIL : THREAD_WRITER_LOCKED_RETRYING_DETAIL;
    this.applySetFlag(beeId, "resource_blocked", detail);
  }

  private applyThreadWriterLockRetriesStopped(beeId: string): void {
    const flag = this.threadWriterLockedFlag(beeId);
    if (!flag) return;
    const stoppedDetail = threadWriterLockedStoppedDetail(flag.detail);
    if (flag.detail !== stoppedDetail) this.applySetFlag(beeId, "resource_blocked", stoppedDetail);
  }

  private applyClearThreadWriterLocked(beeId: string, reason: string): void {
    if (this.threadWriterLockedFlag(beeId)) this.applyClearFlag(beeId, "resource_blocked", reason);
  }

  /**
   * Enqueue a send_wake for a bee with no live runtime — the ONE place a wake
   * is scheduled (send() and the daemon's wake sweeps both land here). Bounded
   * queue: an identical pending wake for the same generation is returned as-is.
   * Suppressed (null) while `spawn_failed` is set — the bee is visibly blocked;
   * mail stays durable; the operator's revive is the way back. Deferred by the
   * B5 backoff table when the bee has consecutive boot failures.
   */
  private applyWakeIfNeeded(beeId: string, opts: { freshMail?: boolean } = {}): WakeResult {
    const bee = this.mustGetBee(beeId);
    if (isInboxAgent(bee.agent)) return { command: null, outcome: "mailbox_only" };
    if (bee.lifecycle === "archived") return { command: null, outcome: "archived" };
    if (!this.batchingWakeEligible(beeId)) return { command: null, outcome: "no_mail" };
    const current = this.currentRuntime(beeId);
    const targetGeneration = current?.generation ?? 0;
    const thread = this.threadOperationForSuccessor(beeId);
    if (thread && thread.phase !== "ready" && thread.phase !== "starting") return { command: null, outcome: "fenced" };
    if (bee.activeMoveId) {
      const move = this.getBeeMove(bee.activeMoveId);
      // stopping/placing: source must not restart, even if it is still booting
      // or running. starting: dest boot retries must be able to re-arm.
      if (!move || move.phase === "stopping" || move.phase === "placing") {
        this.audit("wake.fenced", beeId, { beeId, targetGeneration, moveId: bee.activeMoveId });
        return { command: null, outcome: "fenced" };
      }
    }
    if (bee.activeHandoffId) {
      const handoff = this.getBeeHandoff(bee.activeHandoffId);
      // stopping/summarizing: the source must not restart on the old harness.
      // starting: target boot retries must be able to re-arm.
      if (!handoff || handoffFencesSource(handoff.phase)) {
        this.audit("wake.fenced", beeId, { beeId, targetGeneration, handoffId: bee.activeHandoffId });
        return { command: null, outcome: "fenced" };
      }
    }
    if (current && LIVE_STATES.includes(current.state)) return { command: null, outcome: "live" };
    const dupe = this.db
      .prepare(
        `SELECT * FROM commands WHERE bee_id = ? AND (verb = 'send_wake' OR verb = 'revive' AND json_type(args, '$.authDeathRecoveryId') = 'integer')
         AND status IN ('queued','running') AND target_generation = ? LIMIT 1`,
      )
      .get(beeId, targetGeneration) as Row | undefined;
    if (dupe) {
      let pending = mapCommand(dupe);
      if (pending.args.reason === "asleep_mail_batch") {
        pending = this.expediteAsleepMailBatch(bee, current, pending);
      }
      return { command: opts.freshMail === true ? this.expediteLockRetryForFreshMail(bee, current, pending) : pending, outcome: "pending" };
    }
    const flagged = this.db
      .prepare("SELECT id FROM flags WHERE bee_id = ? AND flag = 'spawn_failed' AND cleared_at IS NULL")
      .get(beeId) as Row | undefined;
    if (flagged) {
      this.audit("wake.suppressed", beeId, {
        beeId,
        targetGeneration,
        flag: "spawn_failed",
        spawnFailures: bee.spawnFailures,
      });
      return { command: null, outcome: "suppressed", suppressedBy: "spawn_failed" };
    }
    if (opts.freshMail !== true && this.threadWriterLockRetriesEnded(bee, current)) {
      this.audit("wake.suppressed", beeId, { beeId, targetGeneration, reason: THREAD_WRITER_LOCKED_STOP_REASON });
      return { command: null, outcome: "suppressed", suppressedBy: THREAD_WRITER_LOCKED_STOP_REASON };
    }
    if (current && this.threadWriterLockRetriesExhausted(beeId, current, current.updatedAt)) {
      this.applyThreadWriterLockRetriesStopped(beeId);
      if (opts.freshMail !== true) {
        this.audit("wake.suppressed", beeId, { beeId, targetGeneration, reason: THREAD_WRITER_LOCKED_STOP_REASON });
        return { command: null, outcome: "suppressed", suppressedBy: THREAD_WRITER_LOCKED_STOP_REASON };
      }
      return { command: this.applyEnqueue("send_wake", beeId, {}, targetGeneration, null, this.freshMailWakeNotBefore(bee, current)), outcome: "enqueued" };
    }
    const baseNotBefore = opts.freshMail === true ? this.freshMailWakeNotBefore(bee, current) : this.wakeNotBefore(bee, current);
    const asleepBatch = this.asleepMailBatchNotBefore(bee, current);
    const notBefore = asleepBatch === undefined ? baseNotBefore : Math.max(asleepBatch, baseNotBefore ?? 0);
    const wakeArgs = asleepBatch !== undefined && (baseNotBefore === undefined || asleepBatch >= baseNotBefore) ? { reason: "asleep_mail_batch", batchDueAt: notBefore } : {};
    const command = this.applyEnqueue("send_wake", beeId, wakeArgs, targetGeneration, null, notBefore);
    return { command, outcome: "enqueued" };
  }

  /**
   * Daemon wake sweep: enqueue a send_wake iff the bee has undelivered mail
   * and no live runtime (and no pending wake). Same rules as send()'s inline
   * wake — flag suppression and boot-failure backoff included.
   */
  enqueueWake(beeId: string): WakeResult {
    return this.tx(() => {
      this.mustGetBee(beeId);
      if (!this.undeliveredMessages(beeId).some(message => message.deliveryHold?.stage !== "held")) return { command: null, outcome: "no_mail" };
      return this.applyWakeIfNeeded(beeId);
    });
  }

  /**
   * Retry a failed boot even when the bee has no mailbox work. This shares
   * the exact bounded budget, backoff, generation fence, and spawn_failed
   * suppression used by mailbox wakes.
   */
  enqueueBootRetry(beeId: string): WakeResult {
    return this.tx(() => {
      this.mustGetBee(beeId);
      return this.applyWakeIfNeeded(beeId);
    });
  }

  /**
   * WP2 pid-at-spawn amendment (WP4 wiring): record the process identity the
   * driver captured at spawn on the current, live runtime row — no state
   * transition. A daemon restart at any point (even mid-boot) can then
   * re-adopt by pid + start-time. Stale generation / stopped row: recorded
   * no-op, mirroring B2.
   */
  recordRuntimeProc(
    beeId: string,
    generation: number,
    proc: { pid: number; pidStartedAt: number; observationCursor?: number; processIdentity?: RuntimeProcessIdentity },
  ): { applied: boolean } {
    return this.tx(() => {
      this.mustGetBee(beeId);
      const current = this.currentRuntime(beeId);
      if (!current || current.generation !== generation || current.state === "stopped") {
        this.audit("runtime.stale_update", beeId, {
          beeId,
          generation,
          currentGeneration: current?.generation ?? null,
          requestedState: "proc_record",
        });
        return { applied: false };
      }
      if (
        proc.observationCursor !== undefined
        && (!Number.isSafeInteger(proc.observationCursor) || proc.observationCursor < 0)
      ) {
        throw new CoreError("runtime observation cursor must be a non-negative safe integer");
      }
      const rawIdentity = this.db.prepare("SELECT process_identity FROM runtimes WHERE bee_id=? AND generation=?").get(beeId, generation)!.process_identity;
      const existingLegacy = rawIdentity === null && current.pid !== null;
      if (existingLegacy && (proc.processIdentity !== undefined || proc.pid !== current.pid || proc.pidStartedAt !== current.pidStartedAt)) throw new CoreError("Legacy process identity requires authenticated one-time binding");
      this.db
        .prepare("UPDATE runtimes SET pid = ?, pid_started_at = ? WHERE bee_id = ? AND generation = ?")
        .run(proc.pid, proc.pidStartedAt, beeId, generation);
      if (proc.processIdentity !== undefined) {
        const identity = processIdentityValue(proc.processIdentity);
        const prior = this.runtimeProcessIdentity(beeId, generation);
        if (!identity || identity.pid !== proc.pid || prior.kind === "unavailable" && rawIdentity !== '{"kind":"pending-new-start"}' || prior.kind === "bound" && (prior.identity.pid !== identity.pid || prior.identity.birth !== identity.birth || prior.identity.bootId !== identity.bootId)) throw new CoreError("Runtime process identity cannot be replaced");
        this.db.prepare("UPDATE runtimes SET process_identity=? WHERE bee_id=? AND generation=?").run(JSON.stringify(identity), beeId, generation);
      } else if (rawIdentity === null && !existingLegacy) {
        this.db.prepare("UPDATE runtimes SET process_identity=? WHERE bee_id=? AND generation=?").run('{"kind":"pending-new-start"}', beeId, generation);
      }
      if (proc.observationCursor !== undefined) {
        this.db
          .prepare(
            `INSERT INTO runtime_observation_cursors(bee_id, generation, cursor, updated_at)
             VALUES(?, ?, ?, ?)
             ON CONFLICT(bee_id, generation) DO UPDATE SET
               cursor = MAX(runtime_observation_cursors.cursor, excluded.cursor),
               updated_at = excluded.updated_at`,
          )
          .run(beeId, generation, proc.observationCursor, this.now());
      }
      const runtime = this.currentRuntime(beeId);
      this.audit("runtime.updated", beeId, { runtime });
      return { applied: true };
    });
  }

  /**
   * v15 — the last runner-journal byte durably folded for exactly one runtime
   * generation. Null is an explicit lack of recovery evidence, never cursor 0.
   */
  runtimeObservationCursor(beeId: string, generation: number): number | null {
    const row = this.stmt(
      "SELECT cursor FROM runtime_observation_cursors WHERE bee_id = ? AND generation = ?",
    ).get(beeId, generation) as Row | undefined;
    return row ? Number(row.cursor) : null;
  }

  /**
   * Advance the applied runner-journal cursor monotonically for the CURRENT,
   * live generation. The daemon calls this only after all observations,
   * condition evidence, and session evidence through the cursor have committed.
   * A stale generation or stopped runtime is a silent no-op: old runner bytes
   * can never fence or mutate the current runtime.
   */
  advanceRuntimeObservationCursor(
    beeId: string,
    generation: number,
    cursor: number,
  ): { applied: boolean } {
    if (!Number.isSafeInteger(cursor) || cursor < 0) {
      throw new CoreError("runtime observation cursor must be a non-negative safe integer");
    }
    return this.tx(() => {
      this.mustGetBee(beeId);
      const current = this.currentRuntime(beeId);
      if (!current || current.generation !== generation || current.state === "stopped") {
        return { applied: false };
      }
      const previous = this.runtimeObservationCursor(beeId, generation);
      if (previous !== null && cursor <= previous) return { applied: false };
      this.db
        .prepare(
          `INSERT INTO runtime_observation_cursors(bee_id, generation, cursor, updated_at)
           VALUES(?, ?, ?, ?)
           ON CONFLICT(bee_id, generation) DO UPDATE SET
             cursor = excluded.cursor,
             updated_at = excluded.updated_at`,
        )
        .run(beeId, generation, cursor, this.now());
      return { applied: true };
    });
  }

  /**
   * B2 — no transition out of stopped; revival creates generation N+1 (booting).
   * v5: `args` (when given, including null) replaces the bee's per-bee spawn
   * args in the same transaction, before the new generation is minted — so the
   * revived runtime is resolved with them.
   */
  reviveBee(beeId: string, opts: { proc?: { pid: number; pidStartedAt: number }; args?: string[] | null } = {}): RuntimeRow {
    this.pendingStartBoundAtCache.delete(beeId);
    return this.tx(() => {
      const bee = this.mustGetBee(beeId);
      this.refuseMailboxOnlyRuntime(bee, "revive");
      if (bee.lifecycle === "archived") this.applyUnarchive(beeId); // Q3 spirit: revival implies active
      const current = this.currentRuntime(beeId);
      if (current && current.state !== "stopped") {
        throw new IllegalTransitionError(
          `bee ${beeId}: cannot revive while generation ${current.generation} is ${current.state}`,
        );
      }
      if (opts.args !== undefined) this.applyArgs(beeId, normalizeBeeArgs(opts.args, "reviveBee"));
      const generation = (current?.generation ?? 0) + 1;
      return this.insertRuntime(beeId, generation, this.now(), opts.proc);
    });
  }

  /**
   * v5 — replace a bee's per-bee spawn args (`null` clears them). Bee-scoped;
   * takes effect on the NEXT runtime (the current process is untouched — stop
   * or revive to apply). An identical value is a silent no-op; a change is
   * audited as `bee.args_set` and replayable.
   */
  updateBeeArgs(beeId: string, args: string[] | null): { bee: BeeRow; applied: boolean } {
    const next = normalizeBeeArgs(args, "updateBeeArgs");
    return this.tx(() => {
      this.mustGetBee(beeId);
      const applied = this.applyArgs(beeId, next);
      return { bee: this.mustGetBee(beeId), applied };
    });
  }

  /**
   * Admit a model/effort change. The args are recorded at admission, so the
   * selection is durable for every later runtime. A live runtime also gets a
   * generation-fenced stop with restart intent; claim waits until it is idle,
   * so an active turn is never interrupted. A newer change replaces a queued
   * one, and returning to the args the live runtime started with cancels the
   * restart. Only a restart that is already executing refuses.
   */
  reconfigureBee(beeId: string, args: string[] | null, env?: Record<string, string>, opts?: { force?: boolean }):
    | { outcome: "queued"; commandId: number }
    | { outcome: "recorded" | "unchanged"; bee: BeeRow } {
    const next = normalizeBeeArgs(args, "reconfigureBee");
    const forced = opts?.force === true;
    return this.tx(() => {
      const bee = this.mustGetBee(beeId);
      const rt = this.currentRuntime(beeId);
      // Stay on the pending-status index instead of materializing this bee's
      // settled command history. json_type returns SQL NULL for a missing path
      // but the string "null" for a present JSON null, matching !== undefined.
      const pendingRow = this.stmt(
        `SELECT * FROM commands INDEXED BY commands_ready
         WHERE status IN ('queued','running') AND bee_id = ? AND verb = 'stop'
         AND target_generation = ?
         AND json_type(args, '$.replacementArgs') IS NOT NULL
         LIMIT 1`,
      ).get(beeId, rt?.generation ?? 0) as Row | undefined;
      const pending = pendingRow ? mapCommand(pendingRow) : null;
      if (pending?.status === "running") {
        throw new IllegalTransitionError(`bee ${beeId} already has a pending model change restarting; retry when it finishes`);
      }
      // Changes admitted before args were recorded at admission leave the
      // running args on the bee row until execution.
      const runningArgs = pending?.args.argsApplied === true
        ? (pending.args.previousArgs as string[] | null)
        : bee.args;
      const live = rt !== null && rt.state !== "stopped";
      const envChanged = env !== undefined && this.setBeeEnv(beeId, env).applied;
      const pendingEnv = pending?.args.envApplied === true;
      const pendingForced = pending?.args.forced === true;
      if (live && pending && (pendingEnv || pendingForced) && !envChanged && sameArgs(bee.args, next)) {
        if (forced && !pendingForced) this.stmt("UPDATE commands SET args = json_set(args, '$.forced', json('true')) WHERE id = ?").run(pending.id);
        return { outcome: "queued", commandId: pending.id };
      }
      if (!live || (!forced && !pendingForced && sameArgs(runningArgs, next) && !envChanged && !pendingEnv)) {
        if (pending) this.mootModelChange(pending, "superseded_by_model_change");
        const changed = this.applyArgs(beeId, next);
        return { outcome: changed || envChanged ? "recorded" : "unchanged", bee: this.mustGetBee(beeId) };
      }
      if (pending?.args.argsApplied === true && sameArgs(bee.args, next)) {
        if (envChanged && !pendingEnv) this.stmt("UPDATE commands SET args = json_set(args, '$.envApplied', json('true')) WHERE id = ?").run(pending.id);
        if (forced && !pendingForced) this.stmt("UPDATE commands SET args = json_set(args, '$.forced', json('true')) WHERE id = ?").run(pending.id);
        return { outcome: "queued", commandId: pending.id };
      }
      this.applyArgs(beeId, next);
      if (pending) this.mootModelChange(pending, "superseded_by_model_change");
      const command = this.enqueueCommand("stop", beeId, {
        cause: "stopped_by_system",
        reason: forced && sameArgs(runningArgs, next) && !envChanged ? "forced_restart" : envChanged && sameArgs(runningArgs, next) ? "env_change" : "args_change",
        replacementArgs: next,
        previousArgs: runningArgs,
        argsApplied: true,
        ...(envChanged || pendingEnv ? { envApplied: true } : {}),
        ...(forced || pendingForced ? { forced: true } : {}),
        thenRevive: true,
      });
      return { outcome: "queued", commandId: command.id };
    });
  }

  /**
   * Settle a pending model change without restart intent. Dropping
   * `thenRevive` keeps a later exit or boot from reviving the runtime for a
   * change that no longer needs it; the audit row carries the new args.
   */
  private mootModelChange(command: CommandRow, reason: string): void {
    const at = this.now();
    const { thenRevive: _dropped, ...args } = command.args;
    this.stmt("UPDATE commands SET status = 'done', finished_at = ?, args = ? WHERE id = ?")
      .run(at, JSON.stringify(args), command.id);
    this.audit("command.moot", command.beeId, {
      commandId: command.id,
      verb: command.verb,
      targetGeneration: command.targetGeneration,
      currentGeneration: this.currentRuntime(command.beeId)?.generation ?? 0,
      finishedAt: at,
      reason,
      args,
    });
  }

  private applyArgs(beeId: string, next: string[] | null): boolean {
    const bee = this.mustGetBee(beeId);
    if (sameArgs(bee.args, next)) return false;
    this.invalidateAuthDeathRecovery(beeId);
    this.stmt("UPDATE bees SET args = ? WHERE id = ?").run(next === null ? null : JSON.stringify(next), beeId);
    this.audit("bee.args_set", beeId, { beeId, args: next, previous: bee.args });
    return true;
  }

  /**
   * v3 (spec 07 §F) — record the harness-native session/thread id a runtime
   * reported on boot. Bee-scoped (the conversation identity outlives any
   * generation); an identical value is a silent no-op, so replays and late
   * duplicate boots never spam the audit log.
   */
  recordProviderSessionId(beeId: string, providerSessionId: string, generation?: number): { applied: boolean } {
    if (typeof providerSessionId !== "string" || providerSessionId.length === 0) {
      throw new CoreError("recordProviderSessionId: providerSessionId must be a non-empty string");
    }
    return this.tx(() => {
      const bee = this.mustGetBee(beeId);
      // v23: a session id belongs to the transcript segment whose generations
      // reported it. A closed segment (the source side of a handoff) records
      // it for transcript reconstruction ONLY — the bee's live thread pointer
      // must never be re-pointed at another provider's conversation.
      const segment = generation === undefined ? null : this.transcriptSegmentForGeneration(beeId, generation);
      if (segment && segment.toGeneration !== null) {
        if (segment.providerSessionId === providerSessionId) return { applied: false };
        this.applySegmentProviderSession(segment.id, providerSessionId);
        this.audit("bee.provider_session_fenced", beeId, {
          beeId,
          generation,
          providerSessionId,
          segmentId: segment.id,
          currentProviderSessionId: bee.providerSessionId,
        });
        return { applied: false };
      }
      if (bee.providerSessionId === providerSessionId) return { applied: false };
      // v6: learning the fork's OWN session id consumes the one-shot fork
      // seed — from here on the bee resumes its own conversation.
      this.db
        .prepare("UPDATE bees SET provider_session_id = ?, fork_seed = NULL WHERE id = ?")
        .run(providerSessionId, beeId);
      this.audit("bee.provider_session", beeId, {
        beeId,
        providerSessionId,
        previous: bee.providerSessionId,
        ...(bee.forkSeed != null ? { forkSeedConsumed: bee.forkSeed } : {}),
      });
      const open = this.currentTranscriptSegment(beeId);
      if (open && open.providerSessionId !== providerSessionId) this.applySegmentProviderSession(open.id, providerSessionId);
      return { applied: true };
    });
  }

  /**
   * v6 — informational record of an operator interrupt request against a
   * runtime (the outcome the driver reported). No row changes: the
   * turn_ended that follows a successful interrupt is observed like any
   * other. Replay: no-op.
   */
  recordInterrupt(beeId: string, generation: number | null, outcome: { interrupted: boolean; reason?: string; closesAcceptPoint?: boolean }): void {
    this.tx(() => {
      this.mustGetBee(beeId);
      this.audit("bee.interrupted", beeId, {
        beeId,
        generation,
        interrupted: outcome.interrupted,
        reason: outcome.reason ?? null,
        ...(outcome.closesAcceptPoint ? { closesAcceptPoint: true } : {}),
      });
    });
  }

  recordDeliveryInterrupt(beeId: string, messageId: number, generation: number, closesAcceptPoint = false): void {
    this.tx(() => {
      this.mustGetBee(beeId);
      this.audit("mail.interrupt_requested", beeId, { messageId, generation, ...(closesAcceptPoint ? { closesAcceptPoint: true } : {}) });
    });
  }

  deliveryInterruptedTurn(beeId: string, messageId: number, generation: number): boolean {
    const row = this.stmt(
      `SELECT kind, payload FROM audit
       WHERE bee_id = ?
         AND (kind = 'mail.interrupt_requested'
              OR (kind = 'bee.interrupted' AND json_extract(payload, '$.interrupted') = 1))
       ORDER BY seq DESC LIMIT 1`,
    ).get(beeId) as Row | undefined;
    if (!row || row.kind !== "mail.interrupt_requested") return false;
    const payload = JSON.parse(String(row.payload)) as { messageId?: unknown; generation?: unknown };
    return payload.messageId === messageId && payload.generation === generation;
  }

  /** v6 — informational fork provenance row (the bee row already carries forkedFrom/forkSeed). Replay: no-op. */
  recordFork(beeId: string, forkedFrom: string, forkSeed: string | null): void {
    this.tx(() => {
      this.mustGetBee(beeId);
      this.audit("bee.forked", beeId, { beeId, forkedFrom, forkSeed });
    });
  }

  /**
   * v3 — append the `bee.imported` provenance row (the importer's forensic
   * record: where the bee came from and what the old record said). Informational
   * by definition — replayAudit treats it as a no-op; the state-bearing facts
   * (id, providerSessionId, env, importedFrom) live on the bee row itself.
   */
  recordImportProvenance(beeId: string, payload: Record<string, unknown>): void {
    this.tx(() => {
      this.mustGetBee(beeId);
      this.audit("bee.imported", beeId, payload);
    });
  }

  // -------------------------------------------------------------------------
  // B3 — condition flags (closed list)
  // -------------------------------------------------------------------------

  private assertKnownFlag(flag: string): asserts flag is Flag {
    if (!(FLAGS as readonly string[]).includes(flag)) throw new UnknownFlagError(flag);
  }

  /**
   * Set (or re-describe) a flag. `resetsAt` is the provider-declared instant
   * the condition lifts (rate-limit resets); re-setting an open flag replaces
   * both the detail and the expiry with the newest evidence.
   */
  setFlag(beeId: string, flag: string, detail: string, opts: { resetsAt?: number | null } = {}): FlagRow {
    this.assertKnownFlag(flag);
    return this.tx(() => {
      this.mustGetBee(beeId);
      return this.applySetFlag(beeId, flag, detail, opts.resetsAt ?? null);
    });
  }

  private applySetFlag(beeId: string, flag: Flag, detail: string, resetsAt: number | null = null, error: LoginFlowError | null = null): FlagRow {
    if (flag === "spawn_failed") this.applyClearThreadWriterLocked(beeId, "start failed for another reason");
    const existing = this.db
      .prepare("SELECT * FROM flags WHERE bee_id = ? AND flag = ? AND cleared_at IS NULL")
      .get(beeId, flag) as Row | undefined;
    const errorJson = error ? JSON.stringify(error) : null;
    if (existing) {
      this.stmt("UPDATE flags SET detail = ?, resets_at = ?, error = ? WHERE id = ?").run(detail, resetsAt, errorJson, Number(existing.id));
      const row = mapFlag({ ...existing, detail, resets_at: resetsAt, error: errorJson });
      this.audit("flag.set", beeId, { flag: row });
      return row;
    }
    const at = this.now();
    const res = this.db
      .prepare("INSERT INTO flags(bee_id, flag, detail, set_at, cleared_at, resets_at, error) VALUES(?, ?, ?, ?, NULL, ?, ?)")
      .run(beeId, flag, detail, at, resetsAt, errorJson);
    const row: FlagRow = {
      id: Number(res.lastInsertRowid),
      beeId,
      flag,
      detail,
      setAt: at,
      clearedAt: null,
      resetsAt,
      error,
    };
    this.audit("flag.set", beeId, { flag: row });
    return row;
  }

  clearFlag(beeId: string, flag: string, detail?: string): { applied: boolean } {
    this.assertKnownFlag(flag);
    return this.tx(() => {
      this.mustGetBee(beeId);
      return this.applyClearFlag(beeId, flag, detail ?? null);
    });
  }

  private applyClearFlag(
    beeId: string,
    flag: Flag,
    detail: string | null,
  ): { applied: boolean } {
    const existing = this.db
      .prepare("SELECT id, detail FROM flags WHERE bee_id = ? AND flag = ? AND cleared_at IS NULL")
      .get(beeId, flag) as Row | undefined;
    if (!existing) return { applied: false };
    const at = this.now();
    this.stmt("UPDATE flags SET cleared_at = ? WHERE id = ?").run(at, Number(existing.id));
    this.audit("flag.cleared", beeId, {
      flagId: Number(existing.id),
      beeId,
      flag,
      clearedAt: at,
      detail,
    });
    if (flag === "resource_blocked" && !isThreadWriterLockedDetail(String(existing.detail ?? ""))) this.applyRaiseThreadWriterLockBehind(beeId, at);
    return { applied: true };
  }

  /**
   * Enact provider-declared expiry: every open flag whose `resetsAt` has
   * passed is cleared (audited `flag.cleared`, detail names the instant).
   * This is not silence-as-evidence — the provider itself stated when its
   * wall lifts (e.g. rate_limit_event.resetsAt); the store only honours that
   * statement once the clock reaches it. Flags without a declared reset are
   * untouched: they wait for contrary evidence from a served turn.
   */
  expireFlags(now: number = this.now()): FlagRow[] {
    return this.tx(() => {
      const due = (this.db
        .prepare("SELECT * FROM flags WHERE cleared_at IS NULL AND resets_at IS NOT NULL AND resets_at <= ? ORDER BY id")
        .all(now) as Row[]).map(mapFlag);
      for (const row of due) {
        this.applyClearFlag(
          row.beeId,
          row.flag,
          `provider-declared reset ${new Date(row.resetsAt as number).toISOString()} passed`,
        );
      }
      return due;
    });
  }

  activeFlags(beeId: string): FlagRow[] {
    const rows = this.stmt(
      "SELECT * FROM flags WHERE bee_id = ? AND cleared_at IS NULL ORDER BY id",
    ).all(beeId) as Row[];
    return rows.map(mapFlag);
  }

  // -------------------------------------------------------------------------
  // B4 / B4a — mailbox (buz IS this mailbox; sender is buz metadata)
  // -------------------------------------------------------------------------

  /**
   * B4 — a single transactional insert. Succeeds iff lifecycle ≠ deleted (a deleted
   * bee has no row → BeeNotFoundError). Archived bees auto-unarchive (Q3) only for
   * mail meant to wake them (see sendUnarchives); automation stays queued. When no
   * live runtime exists, a `send_wake` command is enqueued in the SAME transaction.
   */
  multilineDelivery(messageId: number): MultilineDeliveryRow | undefined {
    const row = this.stmt("SELECT * FROM multiline_delivery WHERE message_id = ?").get(messageId) as Row | undefined;
    return row ? readMultilineDelivery(String(row.row_json), Number(row.message_id), String(row.bee_id), row.held_at == null ? null : Number(row.held_at), row.held_since == null ? null : Number(row.held_since)) : undefined;
  }

  listMultilineDeliveries(): MultilineDeliveryRow[] {
    return (this.stmt("SELECT * FROM multiline_delivery ORDER BY message_id").all() as Row[]).map(row => readMultilineDelivery(String(row.row_json), Number(row.message_id), String(row.bee_id), row.held_at == null ? null : Number(row.held_at), row.held_since == null ? null : Number(row.held_since)));
  }

  heldMultilineMail(): Map<string, (DaemonPendingMessageMeta & { fallback?: DeliveryFallback })[]> {
    const result = new Map<string, (DaemonPendingMessageMeta & { fallback?: DeliveryFallback })[]>();
    const rows = this.stmt(`SELECT message.id, message.urgency, message.enqueued_at, message.queue_order, message.human_chat, held.*
      FROM multiline_delivery AS held JOIN mailbox AS message ON message.id = held.message_id AND message.bee_id = held.bee_id
      WHERE held.held_since IS NOT NULL AND message.delivered_at IS NULL
        AND CASE WHEN json_valid(held.row_json) THEN COALESCE(json_extract(held.row_json, '$.fallback.state'), '') NOT IN ('held', 'delivered', 'removed') ELSE 1 END
      ORDER BY COALESCE(message.queue_order,message.id), message.id`).all() as Row[];
    for (const row of rows) {
      const beeId = String(row.bee_id), hold = readMultilineDelivery(String(row.row_json), Number(row.message_id), beeId, row.held_at == null ? null : Number(row.held_at), Number(row.held_since));
      const pending = result.get(beeId) ?? [];
      pending.push({ ...mapDaemonPendingMessage(row.id, row.urgency, row.enqueued_at), ...(row.queue_order == null ? {} : { queueOrder: Number(row.queue_order) }), ...(hold.fallback ? { fallback: hold.fallback } : {}) });
      result.set(beeId, pending);
    }
    return result;
  }

  deletedMultilineFiles(): MultilineDeliveryRow[] {
    return (this.stmt(`SELECT held.* FROM multiline_delivery AS held LEFT JOIN bees AS bee ON bee.id = held.bee_id
      WHERE (bee.id IS NULL OR bee.lifecycle = 'deleted')
        AND CASE WHEN json_valid(held.row_json) THEN json_type(held.row_json, '$.fallback') IS NOT NULL AND COALESCE(json_extract(held.row_json, '$.fallback.state'), '') != 'removed' ELSE 0 END
      ORDER BY held.message_id`).all() as Row[])
      .map(row => readMultilineDelivery(String(row.row_json), Number(row.message_id), String(row.bee_id), row.held_at == null ? null : Number(row.held_at), row.held_since == null ? null : Number(row.held_since)));
  }

  retainsMultilineRuntimeContent(beeId: string, primaryRoot: string): boolean {
    return (this.stmt("SELECT * FROM multiline_delivery WHERE bee_id = ?").all(beeId) as Row[]).some(row => {
      const hold = readMultilineDelivery(String(row.row_json), Number(row.message_id), beeId, row.held_at == null ? null : Number(row.held_at), row.held_since == null ? null : Number(row.held_since));
      return hold.detail === "delivery_hold_state_unknown" || hold.fallback !== undefined && hold.fallback.state !== "removed" && hold.fallback.root !== primaryRoot;
    });
  }

  unknownMultilineNotice(): string {
    return "state unknown, may have been delivered";
  }

  countUnknownMultilineHolds(): number {
    return Number((this.stmt(`SELECT COUNT(*) AS count FROM multiline_delivery WHERE ${MULTILINE_UNKNOWN_SQL}`).get() as Row).count);
  }

  recoverInFlightMultilineFallbacks(): void {
    this.tx(() => {
      const rows = this.stmt(`SELECT message_id FROM multiline_delivery WHERE CASE WHEN json_valid(row_json)
        THEN json_extract(row_json, '$.fallback.state') = 'in_flight' ELSE 0 END`).all() as Row[];
      for (const row of rows) this.transitionMultilineFallback(Number(row.message_id), "in_flight", "unknown", {detail: "delivery_pointer_daemon_restarted"});
    });
  }

  countUnknownMultilinePrepareAudits(): number {
    return Number((this.stmt(`SELECT COUNT(*) AS count FROM audit WHERE kind = 'mail.delivery_fallback_prepared'
      AND CASE WHEN json_valid(payload) THEN NOT COALESCE(json_type(payload, '$.row.messageId') = 'integer'
        AND json_extract(payload, '$.row.messageId') > 0 AND json_type(payload, '$.row.beeId') = 'text', 0) ELSE 1 END`).get() as Row).count);
  }

  reconcileUnknownMultilineHold(messageId: number): void {
    this.tx(() => {
      const raw = this.stmt("SELECT * FROM multiline_delivery WHERE message_id = ?").get(messageId) as Row | undefined;
      if (!raw) return;
      const row = readMultilineDelivery(String(raw.row_json), Number(raw.message_id), String(raw.bee_id), raw.held_at == null ? null : Number(raw.held_at), raw.held_since == null ? null : Number(raw.held_since));
      if (row.detail !== "delivery_hold_state_unknown") return;
      const held: MultilineDeliveryRow = {...row, stage: "held", heldSince: row.heldSince ?? this.now()};
      try {if (isDeepStrictEqual(JSON.parse(String(raw.row_json)), held)) return;} catch {}
      this.putMultilineDelivery(held, "mail.delivery_fallback_unknown");
    });
  }

  multilinePaneQuarantines(): MultilineDeliveryRow[] {
    return (this.stmt(`SELECT * FROM multiline_delivery WHERE CASE WHEN json_valid(row_json)
      THEN json_type(row_json, '$.fallback.paneInput') = 'object' AND json_type(row_json, '$.fallback.paneInput.clearedAt') IS NULL ELSE 0 END`).all() as Row[])
      .map(row => readMultilineDelivery(String(row.row_json), Number(row.message_id), String(row.bee_id), row.held_at == null ? null : Number(row.held_at), row.held_since == null ? null : Number(row.held_since)))
      .filter(row => row.fallback?.paneInput && row.fallback.paneInput.clearedAt === undefined);
  }

  clearAcceptedMultilinePaneQuarantine(messageId: number): void {
    this.tx(() => {
      const row = this.multilineDelivery(messageId), pane = row?.fallback?.paneInput;
      if (!row?.fallback || row.fallback.state !== "delivered" || !pane || pane.clearedAt !== undefined) return;
      this.putMultilineDelivery({...row, fallback: {...row.fallback, paneInput: {...pane, clearedAt: this.now(), reason: "accepted_pointer_marker_cleared"}}}, "mail.delivery_fallback_quarantine_cleared");
    });
  }

  clearMultilinePaneQuarantine(messageId: number, generation: number): void {
    this.tx(() => {
      const row = this.multilineDelivery(messageId), pane = row?.fallback?.paneInput;
      if (!row?.fallback || !pane || pane.clearedAt !== undefined || pane.generation === generation) return;
      this.putMultilineDelivery({...row, fallback: {...row.fallback, paneInput: {...pane, clearedAt: this.now(), reason: "runtime_generation_replaced"}}}, "mail.delivery_fallback_quarantine_cleared");
    });
  }

  recordMultilineCleanupFailure(messageId: number, detail: string): void {
    this.tx(() => {
      const row = this.multilineDelivery(messageId);
      if (!row?.fallback || row.fallback.detail === detail) return;
      this.putMultilineDelivery({ ...row, fallback: { ...row.fallback, detail } }, "mail.delivery_fallback_cleanup_held");
    });
  }

  prepareMultilineFallback(messageId: number, root: string, worktrees: string[], reorderMessageIds: number[] = []): DeliveryFallback | undefined {
    return this.tx(() => {
      const message = this.getMessage(messageId), row = this.multilineDelivery(messageId);
      if (!message || message.deliveredAt !== null || !row || !["held", "expired"].includes(row.stage)) return undefined;
      if (row.fallback) return row.fallback;
      let priorPrepare = true;
      try {
        priorPrepare = !!this.stmt(`SELECT 1 FROM audit WHERE bee_id = ? AND kind = 'mail.delivery_fallback_prepared'
          AND CASE WHEN json_valid(payload) THEN json_type(payload, '$.row.messageId') = 'integer'
            AND json_extract(payload, '$.row.messageId') = ? ELSE 0 END LIMIT 1`).get(message.beeId, messageId);
      } catch {}
      if (priorPrepare) {
        const fallback = {...readDeliveryFallback(null)!, detail: "delivery_hold_state_unknown"};
        this.putMultilineDelivery({...row, stage: "held", heldSince: row.heldSince ?? this.now(), detail: "delivery_hold_state_unknown", fallback}, "mail.delivery_fallback_unknown");
        return fallback;
      }
      const fallback: DeliveryFallback = { code: "delivery_file_fallback", state: "preparing", id: randomUUID(), ownerStoreId: this.effectCoverage().ownerStoreId,
        root, worktrees, path: null, pointer: null, digest: null, bytes: null, generation: null, detail: null, senderNoticeMessageId: null, reorderMessageIds: [...reorderMessageIds] };
      this.putMultilineDelivery({ ...row, stage: "held", heldSince: row.heldSince ?? this.now(), fallback }, "mail.delivery_fallback_prepared");
      return fallback;
    });
  }

  fenceMultilineFallbackPublication(messageId: number, publicationId: string): void {
    this.tx(() => {
      const row = this.multilineDelivery(messageId);
      if (!row?.fallback || row.fallback.id !== publicationId || !["preparing", "ready"].includes(row.fallback.state)) throw Object.assign(new CoreError("Fallback publication fence differs"), {code: "delivery_fallback_fence_unknown"});
    });
  }

  transitionMultilineFallback(messageId: number, expected: DeliveryFallback["state"], state: DeliveryFallback["state"], values: Partial<Pick<DeliveryFallback, "path" | "pointer" | "digest" | "bytes" | "generation" | "detail" | "attempts" | "attemptPhase" | "paneInput">> = {}): DeliveryFallback | undefined {
    const allowed: Record<DeliveryFallback["state"], readonly DeliveryFallback["state"][]> = {
      preparing: ["ready", "held", "removed"], ready: ["in_flight", "held", "removed"], in_flight: ["ready", "unknown", "delivered", "removed"],
      unknown: ["ready", "delivered", "removed"], held: ["removed"], delivered: ["removed"], removed: [],
    };
    const acceptedBatch = expected === "ready" && state === "delivered" && this.getMessage(messageId)?.mailBatchId !== undefined && this.getMessage(messageId)?.deliveredAt != null;
    if (!allowed[expected].includes(state) && !acceptedBatch) throw new CoreError(`Invalid delivery fallback transition ${expected} -> ${state}`);
    return this.tx(() => {
      const row = this.multilineDelivery(messageId);
      if (!row?.fallback || row.fallback.state !== expected) return row?.fallback;
      let fallback: DeliveryFallback = { ...row.fallback, ...values, state };
      if (state === "removed" && fallback.paneInput && fallback.paneInput.clearedAt === undefined) fallback = {...fallback, paneInput: {...fallback.paneInput, clearedAt: this.now(), reason: "bee_deleted"}};
      const message = this.getMessage(messageId);
      if ((state === "held" || state === "unknown") && fallback.senderNoticeMessageId === null && message && message.sender !== "operator" && this.getBee(message.sender)) {
        const notice = this.send(message.sender, `[Honeybee automated delivery receipt, not typed by a person] delivery_file_fallback: message ${messageId} to ${JSON.stringify(row.beeId)} ${state === "unknown" ? this.unknownMultilineNotice() : "is held"}; full text: ${fallback.path ?? "unavailable"}; ${fallback.detail ?? "delivery outcome unknown"}`, { sender: "automation:delivery", senderKind: "automation", origin: "mail.send" });
        fallback = { ...fallback, senderNoticeMessageId: notice.message.id };
      }
      this.putMultilineDelivery({ ...row, fallback }, `mail.delivery_fallback_${state}`);
      return fallback;
    });
  }

  private putMultilineDelivery(row: MultilineDeliveryRow, kind: string): void {
    this.stmt(`INSERT INTO multiline_delivery(message_id, bee_id, held_at, held_since, sender_notice_message_id, row_json) VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(message_id) DO UPDATE SET held_at=excluded.held_at, held_since=excluded.held_since, sender_notice_message_id=excluded.sender_notice_message_id, row_json=excluded.row_json`)
      .run(row.messageId, row.beeId, row.heldAt, row.heldSince, row.receipt?.senderNoticeMessageId ?? null, JSON.stringify(row));
    this.audit(kind, row.beeId, { row });
  }

  retainMultilineDeliveryWaits(attempted: ReadonlySet<number>): void {
    for (const id of this.multilineUnsupportedActive.keys()) if (!attempted.has(id)) this.multilineUnsupportedActive.delete(id);
  }

  private pauseMultilineDeliveryBee(beeId: string): void {
    for (const [id, interval] of this.multilineUnsupportedActive) if (interval.beeId === beeId) this.multilineUnsupportedActive.delete(id);
  }

  pauseMultilineDeliveryWait(messageId: number): void {
    this.multilineUnsupportedActive.delete(messageId);
  }

  recordMultilineDeliveryRefusal(messageId: number, generation: number, detail: string | undefined): MultilineDeliveryRow | undefined {
    if (!MULTILINE_UNSUPPORTED_DETAILS.some(value => value === detail)) {
      this.pauseMultilineDeliveryWait(messageId);
      return this.multilineDelivery(messageId);
    }
    return this.tx(() => {
      const message = this.getMessage(messageId);
      if (!message || message.deliveredAt !== null) return undefined;
      const runtime = this.currentRuntime(message.beeId);
      if (!runtime || runtime.generation !== generation || !LIVE_STATES.includes(runtime.state)) return undefined;
      const previous = this.multilineDelivery(messageId);
      if (previous?.detail === "delivery_hold_state_unknown") {this.reconcileUnknownMultilineHold(messageId); return this.multilineDelivery(messageId); }
      const typeAfterWait = previous !== undefined && previous.stage !== "waiting" && previous.heldSince === null && detail === "multiline_type_mode";
      if (previous && previous.stage !== "waiting" && !typeAfterWait) return previous;
      const at = this.now();
      const progress = typeAfterWait
        ? { attempts: previous.attempts, unsupportedMs: previous.unsupportedMs, lastAttemptAt: previous.lastAttemptAt, lastUnsupported: previous.lastUnsupported, hold: true }
        : advanceMultilineUnsupported(previous ? { ...previous, lastUnsupported: previous.lastUnsupported && this.multilineUnsupportedActive.get(messageId)?.generation === generation } : null, detail, at);
      if (!previous && progress.attempts === 0) return undefined;
      const typeHeld = progress.hold && detail === "multiline_type_mode";
      let receipt: DeliveryHoldReceipt | null = previous?.receipt ?? null;
      if (typeHeld) {
        receipt = { code: "delivery_unsupported_multiline", messageId, beeId: message.beeId, sender: message.sender, heldSince: at, delivered: false, reason: "multiline_type_mode", channel: "mail.history+audit", senderNoticeMessageId: null };
        if (message.sender !== "operator" && this.getBee(message.sender)) {
          const notice = this.send(message.sender, `[Honeybee automated delivery receipt, not typed by a person] delivery_unsupported_multiline: message ${messageId} to ${JSON.stringify(message.beeId)} is held pending file fallback, not delivered. heldSince=${at}`, { sender: "automation:delivery", senderKind: "automation", origin: "mail.send" });
          receipt = { ...receipt, channel: "mail", senderNoticeMessageId: notice.message.id };
        }
      }
      const row: MultilineDeliveryRow = {
        messageId, beeId: message.beeId,
        attempts: progress.attempts, unsupportedMs: progress.unsupportedMs, lastAttemptAt: typeAfterWait ? previous.lastAttemptAt : at, lastUnsupported: progress.lastUnsupported,
        heldAt: previous?.heldAt ?? at, heldSince: typeHeld ? at : null, receipt, detail: detail ?? previous?.detail ?? "",
        stage: typeHeld ? "held" : progress.hold ? "expired" : "waiting", notice: previous?.notice ?? null,
      };
      this.putMultilineDelivery(row, typeHeld ? "mail.delivery_unsupported_multiline" : progress.hold ? "mail.delivery_hold_expired" : previous ? "mail.multiline_progress" : "mail.delivery_held");
      if (row.stage === "waiting") this.multilineUnsupportedActive.set(messageId, { beeId: message.beeId, generation });
      else this.multilineUnsupportedActive.delete(messageId);
      return row;
    });
  }

  private resetMultilineDeliveryProgress(messageId: number, beeId: string): void {
    const previous = this.multilineDelivery(messageId);
    if (!previous || previous.stage === "delivered") return;
    this.multilineUnsupportedActive.delete(messageId);
    this.putMultilineDelivery({ ...previous, stage: "delivered" }, "mail.multiline_completed");
  }

  multilineSenderReceipt(messageId: number): DeliveryHoldReceipt | null {
    const row = this.stmt("SELECT * FROM multiline_delivery WHERE sender_notice_message_id = ?").get(messageId) as Row | undefined;
    if (!row) return null;
    const state = readMultilineDelivery(String(row.row_json), Number(row.message_id), String(row.bee_id), row.held_at == null ? null : Number(row.held_at), row.held_since == null ? null : Number(row.held_since));
    return state.receipt?.senderNoticeMessageId === messageId ? state.receipt : null;
  }

  multilineSenderNotice(messageId: number): boolean {
    return this.multilineSenderReceipt(messageId) !== null || !!this.stmt(`SELECT 1 FROM multiline_delivery WHERE CASE WHEN json_valid(row_json)
      THEN json_extract(row_json, '$.fallback.senderNoticeMessageId') = ? ELSE 0 END LIMIT 1`).get(messageId);
  }

  private pendingMultilineReorders(beeId: string, selectedMessageId: number): MultilineDeliveryRow[] {
    const rows = this.stmt("SELECT * FROM multiline_delivery WHERE bee_id = ? AND held_since IS NOT NULL AND message_id < ? ORDER BY message_id").all(beeId, selectedMessageId) as Row[];
    const pending = rows.map(row => readMultilineDelivery(String(row.row_json), Number(row.message_id), String(row.bee_id), row.held_at == null ? null : Number(row.held_at), Number(row.held_since)))
      .filter(row => row.notice === null && this.getMessage(row.messageId)?.deliveredAt === null);
    return [...pending.filter(row => row.detail === "delivery_hold_state_unknown" || row.fallback?.state === "unknown").slice(0, 16), ...pending.filter(row => row.detail !== "delivery_hold_state_unknown" && row.fallback?.state !== "unknown").slice(0, 16)];
  }

  multilineReorderNotice(beeId: string, selectedMessageId: number): {text: string | null; messageIds: number[]} {
    const pending = this.pendingMultilineReorders(beeId, selectedMessageId);
    const unknown = pending.filter(row => row.detail === "delivery_hold_state_unknown" || row.fallback?.state === "unknown"), ordinary = pending.filter(row => row.detail !== "delivery_hold_state_unknown" && row.fallback?.state !== "unknown");
    const notices = unknown.map(row => `[delivery_unsupported_multiline: message ${row.messageId} — ${this.unknownMultilineNotice()}] `);
    if (ordinary.length) notices.push(`[delivery_unsupported_multiline: message ${ordinary.map(row => row.messageId).join(",")} — delivered later messages; this one is held] `);
    return {text: notices.length ? notices.join("") : null, messageIds: pending.map(row => row.messageId)};
  }

  pendingMultilineReorderNotice(beeId: string, selectedMessageId: number): string | null {
    return this.multilineReorderNotice(beeId, selectedMessageId).text;
  }

  private recordMultilineReorder(beeId: string, deliveredId: number, represented: unknown): void {
    if (!Array.isArray(represented) || represented.length > 32 || !represented.every(id => Number.isSafeInteger(id) && id > 0 && id < deliveredId) || new Set(represented).size !== represented.length) return;
    for (const id of represented) {
      const row = this.multilineDelivery(id);
      if (!row || row.beeId !== beeId || row.heldSince === null || row.notice !== null || this.getMessage(id)?.deliveredAt !== null) continue;
      this.putMultilineDelivery({ ...row, notice: row.detail === "delivery_hold_state_unknown" || row.fallback?.state === "unknown" ? this.unknownMultilineNotice() : "delivered later messages; this one is held" }, "mail.delivery_reordered");
    }
  }

  deliveryMayPredateConfirmation(messageId: number): boolean {
    const row = this.stmt("SELECT value FROM meta WHERE key = 'confirmation_legacy_max_message_id'").get() as Row | undefined;
    return Number.isSafeInteger(messageId) && messageId > 0 && (row === undefined || messageId <= Number(row.value));
  }

  private legacyConfirmationHeads(beeId: string, watermark: number): number[] {
    const candidates = new Set<number>();
    const addHeads = (ordinary: boolean, subset?: number[]): void => {
      for (const midTurn of [false, true]) {
        const row = this.stmt(`SELECT id FROM mailbox WHERE bee_id = ? AND delivered_at IS NULL AND id <= ?
          ${ordinary ? "AND NOT EXISTS (SELECT 1 FROM multiline_delivery WHERE message_id = mailbox.id AND held_since IS NOT NULL)" : ""}
          ${midTurn ? "AND urgency != 'idle'" : ""}
          ${subset ? "AND id IN (SELECT value FROM json_each(?))" : ""}
          ORDER BY COALESCE(queue_order,id), id LIMIT 1`).get(beeId, watermark, ...(subset ? [JSON.stringify(subset)] : [])) as Row | undefined;
        if (row) candidates.add(Number(row.id));
      }
    };
    addHeads(false);
    addHeads(true);
    const seed = this.pendingHandoffSeedMessageId(beeId);
    if (seed !== null && seed <= watermark) candidates.add(seed);
    const recoveries = this.listQuotaRecoveries(beeId);
    const quota = recoveries.find(row => row.state === "rotating") ?? recoveries.find(row => row.state === "resumed" && this.stmt("SELECT 1 FROM mailbox WHERE bee_id = ? AND delivered_at IS NULL AND id IN (SELECT value FROM json_each(?)) LIMIT 1").get(beeId, JSON.stringify(row.continuationMessageIds)));
    if (quota?.continuationMessageIds.length) addHeads(false, quota.continuationMessageIds);
    return [...candidates].sort((a, b) => a - b);
  }

  legacyUnconfirmedMessageIds(beeId: string, generation: number): number[] {
    const metadata = this.stmt("SELECT value FROM meta WHERE key = 'confirmation_legacy_heads'").get() as Row;
    const cohorts = JSON.parse(String(metadata.value)) as { bee_id: string; generation: number; messageIds: number[] }[];
    const ids = cohorts.find(row => row.bee_id === beeId && row.generation === generation)?.messageIds ?? [];
    if (!ids.length) return [];
    return (this.stmt("SELECT id FROM mailbox WHERE bee_id = ? AND delivered_at IS NULL AND id IN (SELECT value FROM json_each(?)) AND NOT EXISTS (SELECT 1 FROM delivery_confirmation_intents WHERE message_id = mailbox.id) AND NOT EXISTS (SELECT 1 FROM audit WHERE kind = 'mail.confirmation_released' AND CAST(json_extract(payload, '$.messageId') AS INTEGER) = mailbox.id) ORDER BY id").all(beeId, JSON.stringify(ids)) as Row[]).map(row => Number(row.id));
  }

  releaseNeverWrittenDeliveryHold(messageId: number, generation: number, reason: NeverWrittenDeliveryHoldReason): boolean {
    return this.tx(() => {
      const row = this.getDeliveryConfirmationIntent(messageId);
      if (!["host_auth_failed", "message_too_large"].includes(reason) || !row || row.wireLine !== null || row.digest !== null || row.host !== null || row.state !== "held" || row.reason !== reason || row.generation !== generation || this.currentRuntime(row.beeId)?.generation !== generation) return false;
      this.stmt("DELETE FROM delivery_confirmation_intents WHERE message_id = ?").run(messageId);
      this.audit("mail.confirmation_released", row.beeId, { messageId, generation, reason, neverWritten: true });
      return true;
    });
  }

  releaseUnwrittenDeliveryConfirmation(messageId: number, generation: number, digest: string): boolean {
    return this.tx(() => {
      const row = this.getDeliveryConfirmationIntent(messageId);
      if (!row || row.wireLine === null || row.state !== "awaiting_confirmation" || row.generation !== generation || row.digest !== digest || this.currentRuntime(row.beeId)?.generation !== generation) return false;
      this.stmt("DELETE FROM delivery_confirmation_intents WHERE message_id = ?").run(messageId);
      this.audit("mail.confirmation_released", row.beeId, { messageId, generation, digest });
      return true;
    });
  }

  releaseRefusedDeliveryConfirmation(messageId: number, digest: string, proof: "receipt" | "journal" = "receipt"): boolean {
    return this.tx(() => {
      const row = this.getDeliveryConfirmationIntent(messageId);
      if (!row || row.wireLine === null || row.digest !== digest) return false;
      if (proof === "receipt" && (row.state !== "held" || row.reason !== "refused")) return false;
      this.stmt("DELETE FROM delivery_confirmation_intents WHERE message_id = ?").run(messageId);
      this.audit("mail.confirmation_released", row.beeId, { messageId, generation: row.generation, digest, reason: "refused", ...(proof === "journal" ? { proof } : {}) });
      return true;
    });
  }

  deliveryWritesAuthorized(beeId: string, messageId: number, generation: number): number {
    return Number((this.stmt(`SELECT COALESCE(SUM(CASE WHEN kind = 'mail.confirmation_prepared'
        THEN CAST(json_extract(payload, '$.row.messageId') AS INTEGER) = ?
          AND CAST(json_extract(payload, '$.row.generation') AS INTEGER) = ?
          AND json_type(payload, '$.row.wireLine') = 'text'
        ELSE 0 END), 0) AS count FROM audit WHERE bee_id = ?`).get(messageId, generation, beeId) as Row).count);
  }

  markDeliveredByJournal(messageId: number, generation: number, source?: TurnTriggerSource, reorderMessageIds?: number[], deliveryId?: string): { applied: boolean } {
    return this.commitMessageDelivery(messageId, generation, source, true, reorderMessageIds, false, undefined, deliveryId);
  }

  interruptAwaitsTurnEnd(beeId: string, generation: number, runningSince: number): boolean {
    const row = this.stmt(
      `SELECT ts, payload FROM audit
       WHERE bee_id = ?
         AND (kind = 'mail.interrupt_requested'
              OR (kind = 'bee.interrupted' AND json_extract(payload, '$.interrupted') = 1))
       ORDER BY seq DESC LIMIT 1`,
    ).get(beeId) as Row | undefined;
    if (!row || Number(row.ts) < runningSince) return false;
    const payload = JSON.parse(String(row.payload)) as { generation?: unknown; closesAcceptPoint?: unknown };
    return payload.generation === generation && payload.closesAcceptPoint === true;
  }

  deliveryHoldCounts(): DeliveryHoldCounts {
    const counts: DeliveryHoldCounts = { total: 0, unknownOutcome: 0, byReason: {}, oldestSince: null };
    const generations = new Map<string, number | null>();
    for (const row of this.listDeliveryConfirmationIntents()) {
      if (!generations.has(row.beeId)) generations.set(row.beeId, this.currentRuntime(row.beeId)?.generation ?? null);
      const current = generations.get(row.beeId) ?? null;
      const hold = publicDeliveryConfirmation(current !== null && current !== row.generation ? { ...row, state: "held", reason: "generation_changed" } : row);
      if (hold.state !== "held") continue;
      counts.total += 1;
      counts.byReason[hold.reason] = (counts.byReason[hold.reason] ?? 0) + 1;
      if (hold.reason === "unknown" || hold.reason === "generation_changed") counts.unknownOutcome += 1;
      if (counts.oldestSince === null || hold.since < counts.oldestSince) counts.oldestSince = hold.since;
    }
    return counts;
  }

  retryRefusedDeliveryConfirmation(messageId: number, generation: number, expectedDigest: string): KnownDeliveryConfirmationIntent | null {
    return this.tx(() => {
      const previous = this.getDeliveryConfirmationIntent(messageId);
      if (!previous || previous.wireLine === null || previous.digest !== expectedDigest || previous.generation !== generation) return null;
      const runtime = this.currentRuntime(previous.beeId);
      if (!runtime || runtime.generation !== generation || !LIVE_STATES.includes(runtime.state)) return null;
      if ((previous.refusalRetries ?? 0) >= 1) {
        this.holdDeliveryConfirmation(messageId, "refused");
        return null;
      }
      const row: KnownDeliveryConfirmationIntent = { ...previous, state: "awaiting_confirmation", reason: "pending_ack", since: this.now(), refusalRetries: 1 };
      this.assertDeliveryAuditSize({ row });
      this.stmt("UPDATE delivery_confirmation_intents SET row_json = ? WHERE message_id = ?").run(JSON.stringify(row), messageId);
      this.audit("mail.confirmation_prepared", row.beeId, { row, retryReason: "refused" });
      return row;
    });
  }

  replanDeliveryConfirmationIntent(input: PrepareDeliveryConfirmationIntent, expectedDigest: string): KnownDeliveryConfirmationIntent {
    return this.tx(() => {
      const previous = this.getDeliveryConfirmationIntent(input.messageId);
      if (!previous || previous.wireLine === null || previous.digest !== expectedDigest || previous.beeId !== input.beeId || previous.generation !== input.generation || previous.host.pid !== input.host.pid || previous.host.birth !== input.host.birth || previous.host.bootId !== input.host.bootId) throw new IdempotencyConflictError("delivery intent cannot be replanned");
      const runtime = this.currentRuntime(input.beeId);
      if (!runtime || runtime.generation !== input.generation || !LIVE_STATES.includes(runtime.state)) throw new StaleGenerationError("delivery generation is not current and live");
      if (typeof input.wireLine !== "string" || !input.wireLine || Buffer.byteLength(input.wireLine, "utf8") > DELIVERY_CONFIRMATION_MAX_WIRE_BYTES || !/^[a-f0-9]{64}$/.test(input.digest) || createHash("sha256").update(input.wireLine).digest("hex") !== input.digest || !processIdentityValue(input.host) || !deliveryConfirmationIntentFits(input)) throw new CoreError("invalid_request: invalid or oversized delivery confirmation intent (16 MiB audit bound)");
      if (input.wireLine === previous.wireLine && input.digest === previous.digest && previous.state === "awaiting_confirmation" && stableStringify(input.settlement ?? null) === stableStringify(previous.settlement ?? null)) return previous;
      const row: KnownDeliveryConfirmationIntent = { ...previous, settlement: input.settlement ? structuredClone(input.settlement) : undefined, wireLine: input.wireLine, digest: input.digest, state: "awaiting_confirmation", reason: "pending_ack", since: this.now() };
      this.assertDeliveryAuditSize({ row, priorDigest: previous.digest });
      this.stmt("UPDATE delivery_confirmation_intents SET row_json = ? WHERE message_id = ?").run(JSON.stringify(row), row.messageId);
      this.audit("mail.confirmation_prepared", row.beeId, { row, priorDigest: previous.digest });
      return row;
    });
  }

  getDeliveryConfirmationIntent(messageId: number): DeliveryConfirmationIntent | null {
    const row = this.stmt("SELECT row_json FROM delivery_confirmation_intents WHERE message_id = ?").get(messageId) as Row | undefined;
    return row ? JSON.parse(String(row.row_json)) as DeliveryConfirmationIntent : null;
  }

  listDeliveryConfirmationIntents(beeId?: string): DeliveryConfirmationIntent[] {
    return (this.stmt("SELECT row_json FROM delivery_confirmation_intents WHERE (? IS NULL OR bee_id = ?) ORDER BY message_id").all(beeId ?? null, beeId ?? null) as Row[]).map(row => JSON.parse(String(row.row_json)) as DeliveryConfirmationIntent);
  }

  private deliveryConfirmationsForMessage(messageId: number): DeliveryConfirmation | null {
    const row = this.getDeliveryConfirmationIntent(messageId);
    if (!row) return null;
    const runtime = this.currentRuntime(row.beeId);
    return publicDeliveryConfirmation(runtime && runtime.generation !== row.generation ? { ...row, state: "held", reason: "generation_changed" } : row);
  }

  private deliveryConfirmations(beeId: string): DeliveryConfirmation[] {
    return readDeliveryConfirmations(this.db, beeId, this.currentRuntime(beeId)?.generation ?? null);
  }

  prepareDeliveryConfirmationIntent(input: PrepareDeliveryConfirmationIntent): KnownDeliveryConfirmationIntent {
    if (!Number.isSafeInteger(input.messageId) || input.messageId <= 0 || !Number.isSafeInteger(input.generation) || input.generation <= 0 || typeof input.wireLine !== "string" || !input.wireLine || Buffer.byteLength(input.wireLine, "utf8") > DELIVERY_CONFIRMATION_MAX_WIRE_BYTES || !/^[a-f0-9]{64}$/.test(input.digest) || createHash("sha256").update(input.wireLine).digest("hex") !== input.digest || !processIdentityValue(input.host) || !deliveryConfirmationIntentFits(input)) throw new CoreError("invalid_request: invalid or oversized delivery confirmation intent (16 MiB audit bound)");
    return this.tx(() => {
      this.mustGetBee(input.beeId);
      const previous = this.getDeliveryConfirmationIntent(input.messageId);
      if (previous) {
        if (previous.beeId !== input.beeId || previous.generation !== input.generation || previous.wireLine !== input.wireLine || previous.digest !== input.digest || previous.host === null || previous.host.pid !== input.host.pid || previous.host.birth !== input.host.birth || previous.host.bootId !== input.host.bootId || stableStringify(previous.settlement ?? null) !== stableStringify(input.settlement ?? null)) throw new IdempotencyConflictError("delivery attempt already bound to different bytes or host");
        return previous;
      }
      const message = this.getMessage(input.messageId);
      if (!message || message.beeId !== input.beeId || message.deliveredAt !== null) throw new CoreError("invalid_request: delivery message unavailable");
      const runtime = this.currentRuntime(input.beeId);
      if (!runtime || runtime.generation !== input.generation || !LIVE_STATES.includes(runtime.state)) throw new StaleGenerationError("delivery generation is not current and live");
      const intent: KnownDeliveryConfirmationIntent = { ...structuredClone(input), host: { ...input.host }, since: this.now(), state: "awaiting_confirmation", reason: "pending_ack", refusalRetries: 0 };
      this.assertDeliveryAuditSize({ row: intent });
      this.stmt("INSERT INTO delivery_confirmation_intents(message_id, bee_id, row_json) VALUES(?, ?, ?)").run(input.messageId, input.beeId, JSON.stringify(intent));
      this.audit("mail.confirmation_prepared", input.beeId, { row: intent });
      return intent;
    });
  }

  prepareUnknownDeliveryConfirmationIntent(input: PrepareUnknownDeliveryConfirmationIntent, reason: "unknown" | NeverWrittenDeliveryHoldReason = "unknown"): DeliveryConfirmationIntent {
    if (!["unknown", "host_auth_failed", "message_too_large"].includes(reason)) throw new CoreError("invalid_request: invalid never-written hold reason");
    if (!Number.isSafeInteger(input.messageId) || input.messageId <= 0 || !Number.isSafeInteger(input.generation) || input.generation <= 0) throw new CoreError("invalid_request: invalid unknown delivery confirmation intent");
    return this.tx(() => {
      this.mustGetBee(input.beeId);
      const previous = this.getDeliveryConfirmationIntent(input.messageId);
      if (previous) {
        if (previous.beeId !== input.beeId || previous.generation !== input.generation) throw new IdempotencyConflictError("delivery attempt already bound to another bee or generation");
        return previous;
      }
      const message = this.getMessage(input.messageId);
      if (!message || message.beeId !== input.beeId || message.deliveredAt !== null) throw new CoreError("invalid_request: delivery message unavailable");
      const runtime = this.currentRuntime(input.beeId);
      if (!runtime || runtime.generation !== input.generation || !LIVE_STATES.includes(runtime.state)) throw new StaleGenerationError("delivery generation is not current and live");
      const intent: DeliveryConfirmationIntent = { beeId: input.beeId, messageId: input.messageId, generation: input.generation, wireLine: null, digest: null, host: null, since: this.now(), state: "held", reason };
      this.assertDeliveryAuditSize({ row: intent });
      this.stmt("INSERT INTO delivery_confirmation_intents(message_id, bee_id, row_json) VALUES(?, ?, ?)").run(input.messageId, input.beeId, JSON.stringify(intent));
      this.audit("mail.confirmation_prepared", input.beeId, { row: intent });
      return intent;
    });
  }

  holdDeliveryConfirmation(messageId: number, reason: DeliveryConfirmationReason): DeliveryConfirmationIntent | null {
    if (!DELIVERY_CONFIRMATION_REASONS.includes(reason) || reason === "pending_ack") throw new CoreError("invalid_request: invalid delivery hold reason");
    return this.tx(() => {
      const previous = this.getDeliveryConfirmationIntent(messageId);
      if (!previous || previous.state === "held" && previous.reason === reason) return previous;
      if (previous.wireLine === null && (reason === "host_auth_failed" || reason === "message_too_large")) throw new CoreError("invalid_request: never-written holds require atomic preparation");
      const row: DeliveryConfirmationIntent = { ...previous, state: "held", reason };
      this.assertDeliveryAuditSize({ row }, DELIVERY_CONFIRMATION_AUDIT_RESERVE_BYTES);
      this.stmt("UPDATE delivery_confirmation_intents SET row_json = ? WHERE message_id = ?").run(JSON.stringify(row), messageId);
      this.audit("mail.confirmation_held", row.beeId, { row });
      return row;
    });
  }

  resolveDeliveryConfirmation(input: ResolveDeliveryConfirmation): DeliveryConfirmationResolution {
    if (!input || Object.keys(input).sort().join(",") !== "action,beeId,generation,idempotencyKey,messageId" || !["resend_anyway", "drop"].includes(input.action) || typeof input.beeId !== "string" || !input.beeId || !Number.isSafeInteger(input.messageId) || input.messageId <= 0 || !Number.isSafeInteger(input.generation) || input.generation <= 0 || typeof input.idempotencyKey !== "string" || !input.idempotencyKey.trim()) throw new CoreError("invalid_request: invalid delivery decision");
    return this.tx(() => {
      const bound = this.stmt("SELECT row_json FROM delivery_confirmation_decisions WHERE idempotency_key = ?").get(input.idempotencyKey) as Row | undefined;
      if (bound) {
        const prior = JSON.parse(String(bound.row_json)) as DeliveryConfirmationDecision;
        const receipt = prior.receipt;
        if (receipt.beeId !== input.beeId || receipt.messageId !== input.messageId || prior.generation !== input.generation || receipt.action !== input.action) throw new IdempotencyConflictError();
        return { ...receipt, deduped: true };
      }
      const original = this.stmt("SELECT row_json FROM delivery_confirmation_decisions WHERE bee_id = ? AND message_id = ? AND action = ? ORDER BY rowid LIMIT 1").get(input.beeId, input.messageId, input.action) as Row | undefined;
      if (original) {
        const receipt = (JSON.parse(String(original.row_json)) as DeliveryConfirmationDecision).receipt;
        const decision: DeliveryConfirmationDecision = { idempotencyKey: input.idempotencyKey, generation: input.generation, receipt };
        this.assertDeliveryAuditSize({ decision, deduped: true });
        this.stmt("INSERT INTO delivery_confirmation_decisions VALUES(?, ?, ?, ?, ?)").run(input.idempotencyKey, input.beeId, input.messageId, input.action, JSON.stringify(decision));
        this.audit("mail.confirmation_decision", input.beeId, { decision, deduped: true });
        return { ...receipt, deduped: true };
      }
      this.mustGetBee(input.beeId);
      if (this.currentRuntime(input.beeId)?.generation !== input.generation) throw new StaleGenerationError("delivery decision generation is stale");
      const message = this.getMessage(input.messageId), intent = this.getDeliveryConfirmationIntent(input.messageId);
      const confirmation = this.deliveryConfirmations(input.beeId).find(row => row.messageId === input.messageId);
      if (message?.mailBatchId) throw new CoreError("batch_frozen");
      if (!message || message.beeId !== input.beeId || message.deliveredAt !== null || !intent || confirmation?.state !== "held") throw new DeliveryNotHeldError("delivery_not_held: message is not held");
      this.assertDeliveryAuditSize({ decision: input, prior: intent }, DELIVERY_CONFIRMATION_AUDIT_RESERVE_BYTES);
      if (input.action === "resend_anyway") this.assertDeliveryAuditSize({ replacement: message }, DELIVERY_CONFIRMATION_AUDIT_RESERVE_BYTES);
      if (input.action === "drop") this.cancelMessageInternal(input.beeId, input.messageId, true);
      const replacementScheduleKey = input.action === "resend_anyway" ? this.darkWakeScheduleKeyOf(input.beeId, message.id) : null;
      const replacement = input.action === "resend_anyway" ? this.send(input.beeId, message.phoneInput?.originalContent ?? message.body, {
        sender: message.sender, urgency: message.urgency, priority: message.priority, origin: this.mailOrigin(message.id),
        ...(message.senderKind === undefined ? {} : { senderKind: message.senderKind }),
        ...(message.humanChat ? { replayHumanChatMessageId: message.id } : {}),
        ...this.replayAutomation(message),
        ...(replacementScheduleKey === null ? {} : { scheduleKey: replacementScheduleKey }),
        ...(message.phoneInput ? { phone: { origin: forwardPhoneOrigin(message.phoneInput, "forward"), key: `delivery-resend:${message.id}` } } : {}),
      }).message : null;
      if (replacement) {
        replacement.queueOrder = message.queueOrder ?? message.id;
        replacement.replacesMessageId = message.id;
        this.stmt("UPDATE mailbox SET queue_order = ?, replaces_message_id = ? WHERE id = ?").run(replacement.queueOrder, message.id, replacement.id);
        this.replaceMessageLinks(message.id, replacement.id);
        this.deleteMailboxRowKeepingHistoryText(message);
        this.multilineUnsupportedActive.delete(message.id);
        this.audit("mail.replaced", input.beeId, { messageId: message.id, replacementMessageId: replacement.id, replacedAt: this.now(), replacement });
      }
      const receipt: DeliveryConfirmationResolution = { action: input.action, beeId: input.beeId, messageId: input.messageId, generation: input.generation, replacementMessageId: replacement?.id ?? null };
      const decision: DeliveryConfirmationDecision = { idempotencyKey: input.idempotencyKey, generation: input.generation, receipt };
      this.stmt("INSERT INTO delivery_confirmation_decisions VALUES(?, ?, ?, ?, ?)").run(input.idempotencyKey, input.beeId, input.messageId, input.action, JSON.stringify(decision));
      this.audit("mail.confirmation_decision", input.beeId, { decision, prior: intent });
      return receipt;
    });
  }

  private replaceMessageLinks(original: number, replacement: number): void {
    this.stmt("UPDATE actions SET dispatch_message_id = ?, dispatch_json = json_set(dispatch_json, '$.messageId', ?) WHERE dispatch_message_id = ?").run(replacement, replacement, original);
    this.stmt("UPDATE bee_handoffs SET seed_message_id = ? WHERE seed_message_id = ?").run(replacement, original);
    this.stmt("UPDATE questions SET delivery_message_id = ? WHERE delivery_message_id = ?").run(replacement, original);
    this.stmt("UPDATE questions SET dismissal_message_id = ? WHERE dismissal_message_id = ?").run(replacement, original);
    this.stmt("UPDATE tasks SET mailbox_message_id = ? WHERE mailbox_message_id = ?").run(replacement, original);
    this.stmt("UPDATE thread_operations SET row_json = json_set(row_json, '$.continuationMessageId', ?) WHERE json_extract(row_json, '$.continuationMessageId') = ?").run(replacement, original);
    for (const row of this.stmt("SELECT id, message_ids, continuation_message_ids FROM auth_interruptions WHERE bee_id = (SELECT bee_id FROM mailbox WHERE id = ?)").all(original) as Row[]) {
      const swap = (value: unknown): number[] => (JSON.parse(String(value)) as number[]).map(id => id === original ? replacement : id);
      this.stmt("UPDATE auth_interruptions SET message_ids = ?, continuation_message_ids = ? WHERE id = ?").run(JSON.stringify(swap(row.message_ids)), JSON.stringify(swap(row.continuation_message_ids)), row.id as number);
    }
    for (const raw of this.stmt("SELECT id,payload FROM quota_recoveries WHERE bee_id = (SELECT bee_id FROM mailbox WHERE id = ?)").all(original) as Row[]) {
      const row = JSON.parse(String(raw.payload)) as QuotaRecoveryRow;
      row.messageIds = row.messageIds.map(id => id === original ? replacement : id);
      row.continuationMessageIds = row.continuationMessageIds.map(id => id === original ? replacement : id);
      this.stmt("UPDATE quota_recoveries SET payload = ? WHERE id = ?").run(JSON.stringify(row), String(raw.id));
    }
  }

  phoneInput(messageId: number): PhoneInput | undefined {
    const row = this.stmt("SELECT input_json FROM phone_inputs WHERE message_id = ?").get(messageId) as Row | undefined;
    return row ? JSON.parse(String(row.input_json)) as PhoneInput : undefined;
  }

  private withPhoneInput<T extends object>(message: T, messageId: number): T & { phoneOrigin?: PhoneInput["envelope"] } {
    const queue = this.stmt("SELECT queue_order,replaces_message_id FROM mailbox WHERE id = ?").get(messageId) as Row | undefined;
    const input = this.phoneInput(messageId);
    const hold = this.multilineDelivery(messageId);
    const confirmation = this.deliveryConfirmationsForMessage(messageId);
    return { ...message, ...(queue?.queue_order == null ? {} : { queueOrder: Number(queue.queue_order) }), ...(queue?.replaces_message_id == null ? {} : { replacesMessageId: Number(queue.replaces_message_id) }), ...(confirmation ? { deliveryConfirmation: confirmation } : {}), ...(input ? { phoneOrigin: input.envelope } : {}), ...(hold && deliveryHold(hold) ? { deliveryHold: deliveryHold(hold) } : {}), ...(hold?.fallback ? { deliveryFallback: publicDeliveryFallback(hold.fallback) } : {}) };
  }

  private mapPhoneMessage(row: Row): MessageRow {
    const message = mapMessage(row), input = this.phoneInput(message.id);
    if (input && (phoneDigest(input.originalContent) !== input.envelope.contentDigest || renderPhoneInput(input.originalContent) !== message.body)) throw new CoreError("Phone input and body shadow differ");
    const hold = this.multilineDelivery(message.id);
    const confirmation = this.deliveryConfirmationsForMessage(message.id);
    return { ...message, ...(confirmation ? { deliveryConfirmation: confirmation } : {}), ...(input ? { phoneInput: input, renderedBody: message.body } : {}), ...(hold && deliveryHold(hold) ? { deliveryHold: deliveryHold(hold) } : {}), ...(hold?.fallback ? { deliveryFallback: publicDeliveryFallback(hold.fallback) } : {}) };
  }

  checkPhoneBinding(key: string, verb: string, lane: string, digest: string): void {
    const row = this.stmt("SELECT * FROM phone_admission_bindings WHERE key = ?").get(key) as Row | undefined;
    if (row && (row.verb !== verb || row.lane !== lane || row.request_digest !== digest)) throw new EffectKeyError("idempotency_conflict", "Key is bound to different content, target, origin or lane");
    if (!row) {
      const receipt = this.lookupRpcResult(key);
      const binding = (receipt?.result as { requestBinding?: { verb: string; lane: string; requestDigest: string } } | undefined)?.requestBinding;
      if (binding) {
        if (binding.verb !== verb || binding.lane !== lane || binding.requestDigest !== digest) throw new EffectKeyError("idempotency_conflict", "Durable effect receipt has a different request binding");
        return;
      }
    }
    if (!row && lane === "envelope-v1" && (this.lookupRpcResult(key) || this.getCommandByIdempotencyKey(key))) throw new EffectKeyError("idempotency_conflict", "Historical key has no phone admission binding");
  }

  bindPhoneAdmission(key: string, verb: string, lane: string, digest: string): void {
    this.checkPhoneBinding(key, verb, lane, digest);
    this.stmt("INSERT INTO phone_admission_bindings(key, verb, lane, request_digest) VALUES(?, ?, ?, ?) ON CONFLICT(key) DO NOTHING").run(key, verb, lane, digest);
  }

  private makePhoneOrigin(raw: PhoneOriginRequest, contentDigest: string | null, key: string, beeId: string): PhoneOperationOrigin | PhoneInput["envelope"] {
    const request = parsePhoneOrigin(raw);
    if (request.target.kind === "bee" && request.target.id !== beeId) throw new EffectKeyError("invalid_request", "Phone target differs from accepting bee");
    const ownerStoreId = this.effectCoverage().ownerStoreId;
    let unknown = request.ancestry === "unknown-overflow", ancestryDepth = 0;
    const knownRoots: PhoneSource[] = [];
    for (const parent of [...request.parentSources, ...request.rootSources]) {
      const row = parent.ownerStoreId === ownerStoreId ? this.stmt("SELECT input_json FROM phone_inputs WHERE admission_id = ?").get(parent.admissionId) as Row | undefined : undefined;
      if (!row) { unknown = true; continue; }
      const prior = JSON.parse(String(row.input_json)) as PhoneInput;
      if (prior.envelope.contentDigest !== parent.contentDigest) throw new EffectKeyError("invalid_request", "Phone parent digest differs from durable source");
      knownRoots.push(...prior.envelope.rootSources);
      ancestryDepth = Math.max(ancestryDepth, prior.envelope.ancestryDepth + 1);
      if (prior.envelope.ancestry !== "complete") unknown = true;
    }
    const admissionId = randomUUID();
    if (!request.parentSources.length && contentDigest !== null) knownRoots.push({ ownerStoreId, admissionId, contentDigest, relation: "forward" });
    const unique = [...new Map([...knownRoots, ...request.rootSources].map(root => [JSON.stringify([root.ownerStoreId, root.admissionId, root.contentDigest]), root])).values()];
    const omitted = request.parentSources.length > 8 || unique.length > 8 || request.rootSources.length > 8;
    if (omitted || ancestryDepth > 8) unknown = true;
    const omittedSourcesDigest = omitted ? phoneDigest(JSON.stringify({ parents: request.parentSources, roots: request.rootSources, resolvedRoots: knownRoots })) : undefined;
    return { ...request, parentSources: request.parentSources.slice(0, 8), rootSources: unique.slice(0, 8), ancestry: unknown ? "unknown-overflow" : "complete", ownerStoreId, admissionId, targetBeeId: beeId, idempotencyKey: key, contentDigest, ancestryDepth: Math.min(8, ancestryDepth), ...(omittedSourcesDigest ? { omittedSourcesDigest } : {}) };
  }

  private makePhoneInput(raw: PhoneOriginRequest, originalContent: string, key: string, beeId: string): PhoneInput {
    const contentDigest = phoneDigest(originalContent);
    return { envelope: { ...this.makePhoneOrigin(raw, contentDigest, key, beeId), contentDigest }, originalContent };
  }

  mailBatchingPolicy(beeId: string): MailBatchingPolicy {
    const row = this.stmt("SELECT * FROM mail_batching_policies WHERE bee_id=?").get(beeId) as Row | undefined;
    return { beeId, enabled: row?.enabled === 1, updatedAt: row?.updated_at == null ? null : Number(row.updated_at) };
  }

  listMailBatchingPolicies(lifecycle?: Lifecycle): MailBatchingPolicy[] {
    const rows = lifecycle === undefined
      ? this.stmt("SELECT bee_id FROM mail_batching_policies ORDER BY bee_id").all()
      : this.stmt(`SELECT bee_id FROM mail_batching_policies WHERE bee_id IN ${BEES_OF_LIFECYCLE} ORDER BY bee_id`).all(lifecycle);
    return (rows as Row[]).map(row => this.mailBatchingPolicy(String(row.bee_id)));
  }

  setMailBatchingPolicy(beeId: string, enabled: boolean): MailBatchingPolicy {
    return this.tx(() => {
      this.mustGetBee(beeId);
      const previous = this.mailBatchingPolicy(beeId);
      if (previous.enabled === enabled) return previous;
      if (!enabled && this.listMailBatches(beeId).some(batch => batch.deliveredAt === null && batch.droppedAt === undefined)) throw new CoreError("batch_frozen");
      const policy = { beeId, enabled, updatedAt: this.now() };
      this.stmt("INSERT INTO mail_batching_policies VALUES(?,?,?) ON CONFLICT(bee_id) DO UPDATE SET enabled=excluded.enabled,updated_at=excluded.updated_at").run(beeId, Number(enabled), policy.updatedAt);
      this.audit("mail.batching.put", beeId, { policy });
      if (!enabled && this.hasUndeliveredMessage(beeId)) this.applyWakeIfNeeded(beeId);
      return policy;
    });
  }

  unansweredHumanOpen(_beeId: string): boolean { return false; }

  activeHumanWindow(beeId: string): boolean {
    const received = this.humanFirstPolicy(beeId).lastHumanReceivedAt;
    const runtime = this.currentRuntime(beeId);
    return received !== null && this.now() - received < 120_000 || runtime != null && runtime.state !== "stopped" && this.humanTurnActive(beeId, runtime.generation) || this.unansweredHumanOpen(beeId);
  }

  private replayAutomation(message: MessageRow) {
    if (!message.automationKind || automationDeliveryClass(message.automationKind) === "bypass") return {};
    return {automationKind:message.automationKind,...(message.automationRef ? {automationRef:message.automationRef} : {}),...(message.automationReference ? {automationReference:message.automationReference} : {})};
  }

  mailBatchControl(messageId: number): boolean {
    return !["mail.send","legacy.unknown"].includes(this.mailOrigin(messageId)) || this.multilineSenderNotice(messageId);
  }

  mailBatchCandidate(messageId: number): boolean {
    const message = this.getMessage(messageId);
    if (!message || message.deliveredAt !== null || message.humanChat || this.mailBatchControl(messageId) || automationDeliveryClass(message.automationKind) !== "ordinary" || this.getDeliveryConfirmationIntent(messageId)) return false;
    const hold = this.multilineDelivery(messageId);
    return !hold || hold.heldSince === null || hold.fallback?.state === "ready";
  }

  private oldestMailBatchCandidateEnqueuedAt(beeId: string): number | null {
    const candidates = this.stmt("SELECT id,enqueued_at,mail_batch_id FROM mailbox WHERE bee_id=? AND delivered_at IS NULL AND human_chat IS NULL AND (automation_kind IS NULL OR automation_kind IN ('obligation-notice','proof-notice')) AND (mail_batch_id IS NOT NULL OR (NOT EXISTS (SELECT 1 FROM delivery_confirmation_intents WHERE message_id=mailbox.id) AND NOT EXISTS (SELECT 1 FROM multiline_delivery AS held WHERE held.message_id=mailbox.id AND held.held_since IS NOT NULL AND COALESCE(json_extract(held.row_json,'$.fallback.state'),'') != 'ready'))) ORDER BY enqueued_at,id").all(beeId) as Row[];
    const oldest = candidates.find(row => row.mail_batch_id != null || !this.mailBatchControl(Number(row.id)));
    return oldest ? Number(oldest.enqueued_at) : null;
  }

  mailBatchReleaseReason(beeId: string): MailBatch["releaseReason"] | null {
    const oldest = this.oldestMailBatchCandidateEnqueuedAt(beeId);
    if (oldest !== null && this.now() - oldest > 600_000) return "max-age";
    if (this.activeHumanWindow(beeId)) return null;
    return this.humanFirstPolicy(beeId).lastHumanReceivedAt === null ? "idle" : "window-close";
  }

  mailBatchingWakeDueAt(beeId: string): number | null {
    const now = this.now();
    const due: number[] = [];
    const received = this.humanFirstPolicy(beeId).lastHumanReceivedAt;
    if (received !== null && received + 120_000 > now) due.push(received + 120_000);
    const oldest = this.oldestMailBatchCandidateEnqueuedAt(beeId);
    if (oldest !== null && oldest + 600_001 > now) due.push(oldest + 600_001);
    return due.length === 0 ? null : Math.min(...due);
  }

  listMailBatches(beeId?: string, lifecycle?: Lifecycle): MailBatch[] {
    const rows = beeId === undefined && lifecycle !== undefined
      ? this.stmt(`SELECT row_json FROM mail_batches WHERE bee_id IN ${BEES_OF_LIFECYCLE} ORDER BY id`).all(lifecycle)
      : this.stmt("SELECT row_json FROM mail_batches WHERE (? IS NULL OR bee_id=?) ORDER BY id").all(beeId ?? null, beeId ?? null);
    return (rows as Row[]).map(row => JSON.parse(String(row.row_json)) as MailBatch);
  }

  mailBatchForMessage(messageId: number): MailBatch | null {
    const row = this.stmt("SELECT batch.row_json FROM mailbox AS message JOIN mail_batches AS batch ON batch.id=message.mail_batch_id WHERE message.id=?").get(messageId) as Row | undefined;
    return row ? JSON.parse(String(row.row_json)) as MailBatch : null;
  }

  private putMailBatch(batch: MailBatch): MailBatch {
    this.stmt("INSERT INTO mail_batches VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET row_json=excluded.row_json").run(batch.id, batch.beeId, JSON.stringify(batch));
    this.audit("mail.batch.put", batch.beeId, { batch });
    return batch;
  }

  freezeMailBatch(beeId: string): MailBatch | null {
    return this.tx(() => {
      const existing = this.listMailBatches(beeId).find(batch => batch.deliveredAt === null && batch.droppedAt === undefined);
      if (existing) return existing;
      const policy = this.mailBatchingPolicy(beeId);
      const releaseReason = this.mailBatchReleaseReason(beeId);
      if (!policy.enabled || releaseReason === null) return null;
      const seed = this.pendingHumanFirstSeedMessageId(beeId), handoff = this.pendingHandoffSeedMessageId(beeId);
      let eligible = (this.stmt("SELECT message.* FROM mailbox AS message WHERE message.bee_id=? AND message.delivered_at IS NULL AND message.human_chat IS NULL AND (message.automation_kind IS NULL OR message.automation_kind IN ('obligation-notice','proof-notice')) AND message.id != ? AND message.id != ? AND NOT EXISTS (SELECT 1 FROM multiline_delivery AS held WHERE held.message_id=message.id AND held.held_since IS NOT NULL AND COALESCE(json_extract(held.row_json,'$.fallback.state'),'') != 'ready') AND NOT EXISTS (SELECT 1 FROM delivery_confirmation_intents WHERE message_id=message.id) ORDER BY COALESCE(message.queue_order,message.id),message.id LIMIT 64").all(beeId,seed ?? -1,handoff ?? -1) as Row[]).map(row => this.mapPhoneMessage(row)).filter(message => !this.mailBatchControl(message.id));
      if (!eligible.length) return null;
      const at = this.now();
      let batch: MailBatch = { id: `batch-${beeId}-${eligible[0]!.id}`, beeId, memberIds: eligible.map(message => message.id), cutoff: eligible.at(-1)!.id, policyRevision: policy.updatedAt ?? 0, frozenAt: at, releaseReason, deliveredAt: null, deliveredGeneration: null };
      while (renderMailBatch(batch,eligible) === null && eligible.length > 1) {
        eligible = eligible.slice(0,-1);
        batch = { ...batch, memberIds: eligible.map(message => message.id), cutoff: eligible.at(-1)!.id };
      }
      if (renderMailBatch(batch,eligible) === null) throw new CoreError("batch overview cannot fit");
      this.putMailBatch(batch);
      for (const id of batch.memberIds) this.stmt("UPDATE mailbox SET mail_batch_id=? WHERE id=?").run(batch.id,id);
      return batch;
    });
  }

  readMailBatch(beeId: string, batchId: string, messageId: number, offset = 0, limit = 16384, field: "body" | "sender" = "body") {
    return readMailBatchPage(this.db,beeId,batchId,messageId,offset,limit,field);
  }

  noteMailBatchRelease(batchId: string, knownUnwritten = false): MailBatch {
    return this.tx(() => {
      const batch = this.listMailBatches().find(row => row.id === batchId);
      if (!batch) throw new CoreError("batch_member_not_found");
      const intent = this.getDeliveryConfirmationIntent(batch.memberIds[0]!);
      const reason = this.mailBatchReleaseReason(batch.beeId);
      if (batch.deliveredAt !== null || batch.droppedAt !== undefined || reason === null || reason === batch.releaseReason || intent?.wireLine != null && !knownUnwritten) return batch;
      return this.putMailBatch({...batch,releaseReason:reason});
    });
  }

  markMailBatchDelivered(batchId: string, generation: number, reorderMessageIds: number[] = []): { applied: boolean } {
    return this.tx(() => {
      const batch = this.listMailBatches().find(row => row.id === batchId);
      if (!batch || batch.deliveredAt !== null || batch.droppedAt !== undefined) return { applied: false };
      const current = this.currentRuntime(batch.beeId);
      if (!current || current.generation !== generation || !LIVE_STATES.includes(current.state)) return { applied: false };
      const anchorIntent = this.getDeliveryConfirmationIntent(batch.memberIds[0]!);
      if (anchorIntent?.wireLine !== null && anchorIntent !== null && (anchorIntent.settlement?.mailBatchId !== batch.id || stableStringify(anchorIntent.settlement.batchMemberIds) !== stableStringify(batch.memberIds))) throw new CoreError("batch confirmation membership differs");
      for (const id of batch.memberIds) {
        const message = this.getMessage(id);
        if (!message || message.deliveredAt !== null || message.mailBatchId !== batch.id) {
          this.holdDeliveryConfirmation(batch.memberIds[0]!,"unknown");
          return {applied:false};
        }
      }
      const at = this.now();
      for (let index = 0; index < batch.memberIds.length; index++) {
        const fallback = this.multilineDelivery(batch.memberIds[index]!)?.fallback;
        if (!this.commitMessageDelivery(batch.memberIds[index]!,generation,index === 0 ? { kind: "mail", from: "automation:background-digest" } : undefined,false,index === 0 ? reorderMessageIds : [],true,at).applied) throw new CoreError("batch settlement failed");
        if (fallback?.state === "ready") this.transitionMultilineFallback(batch.memberIds[index]!,"ready","delivered",{generation,detail:"batch_accepted"});
      }
      this.putMailBatch({ ...batch, deliveredAt: at, deliveredGeneration: generation });
      return { applied: true };
    });
  }

  resolveMailBatch(beeId: string, batchId: string, generation: number, action: "resend_anyway" | "drop", key: string): MailBatch {
    return this.tx(() => {
      const batch = this.listMailBatches(beeId).find(batch => batch.id === batchId);
      if (!batch) throw new CoreError("batch_member_not_found");
      if (batch.resolution?.key === key) {
        if (batch.resolution.action !== action || batch.resolution.generation !== generation) throw new IdempotencyConflictError("batch resolution key differs");
        return batch;
      }
      if (batch.deliveredAt !== null || batch.droppedAt !== undefined) throw new CoreError("batch already settled");
      if (this.currentRuntime(beeId)?.generation !== generation) throw new StaleGenerationError("batch resolution generation is stale");
      const anchor = batch.memberIds[0]!;
      const intent = this.getDeliveryConfirmationIntent(anchor);
      if (intent && intent.state !== "held") throw new DeliveryNotHeldError("batch resolution requires an unwritten group or a held confirmation");
      const at = this.now();
      if (action === "drop") {
        for (const id of batch.memberIds) {
          const message = this.getMessage(id);
          if (!message) continue;
          if (message.beeId !== beeId || message.mailBatchId !== batch.id || message.deliveredAt !== null) throw new CoreError("batch membership changed");
          this.removeOwnedMessage(message,"mail.batch.resolve",at);
        }
      } else {
        this.stmt("DELETE FROM delivery_confirmation_intents WHERE message_id=?").run(anchor);
        this.audit("mail.confirmation_released",beeId,{messageId:anchor,generation:intent?.generation ?? generation,groupResolution:true});
      }
      const resolved = this.putMailBatch({...batch,...(action === "drop" ? {droppedAt:at} : {}),resolution:{action,key,generation,at}});
      if (action === "resend_anyway") this.enqueueWake(beeId);
      return resolved;
    });
  }

  private batchingWakeEligible(beeId: string): boolean {
    if (!this.mailBatchingPolicy(beeId).enabled || this.mailBatchReleaseReason(beeId) !== null) return true;
    const seed = this.pendingHumanFirstSeedMessageId(beeId), handoff = this.pendingHandoffSeedMessageId(beeId);
    return this.undeliveredMessages(beeId).some(message => message.humanChat || message.id === seed || message.id === handoff || this.mailBatchControl(message.id) || automationDeliveryClass(message.automationKind) !== "ordinary");
  }

  humanFirstPolicy(beeId: string): HumanFirstPolicy {
    const row = this.stmt("SELECT * FROM human_first_policies WHERE bee_id = ?").get(beeId) as Row | undefined;
    return row ? { beeId, enabled: row.enabled === 1, updatedAt: row.updated_at == null ? null : Number(row.updated_at), lastHumanReceivedAt: row.last_human_received_at == null ? null : Number(row.last_human_received_at) } : { beeId, enabled: false, updatedAt: null, lastHumanReceivedAt: null };
  }

  listHumanChatAdmissions(): HumanChatReceipt[] {
    return (this.stmt("SELECT * FROM human_chat_admissions ORDER BY idempotency_key").all() as Row[]).map(row => ({ version: 1, authorityId: String(row.authority_id), admissionId: String(row.admission_id), beeId: String(row.bee_id), bodySha256: String(row.body_sha256), idempotencyKey: String(row.idempotency_key), messageId: Number(row.message_id), ...(row.policy_enabled == null ? {} : { humanFirst: row.policy_enabled === 1 }) }));
  }

  listHumanFirstPolicies(lifecycle?: Lifecycle): HumanFirstPolicy[] {
    const rows = lifecycle === undefined
      ? this.stmt("SELECT bee_id FROM human_first_policies ORDER BY bee_id").all()
      : this.stmt(`SELECT bee_id FROM human_first_policies WHERE bee_id IN ${BEES_OF_LIFECYCLE} ORDER BY bee_id`).all(lifecycle);
    return (rows as Row[]).map(row => this.humanFirstPolicy(String(row.bee_id)));
  }

  setHumanFirstPolicy(beeId: string, enabled: boolean): HumanFirstPolicy {
    return this.tx(() => {
      this.mustGetBee(beeId);
      const policy = this.humanFirstPolicy(beeId);
      if (policy.enabled === enabled) return policy;
      return this.putHumanFirstPolicy({ ...policy, enabled, updatedAt: this.now() });
    });
  }

  private putHumanFirstPolicy(policy: HumanFirstPolicy): HumanFirstPolicy {
    this.stmt("INSERT INTO human_first_policies(bee_id,enabled,updated_at,last_human_received_at) VALUES(?,?,?,?) ON CONFLICT(bee_id) DO UPDATE SET enabled=excluded.enabled, updated_at=excluded.updated_at,last_human_received_at=excluded.last_human_received_at").run(policy.beeId, Number(policy.enabled), policy.updatedAt, policy.lastHumanReceivedAt);
    this.audit("mail.human_first.put", policy.beeId, { policy });
    return policy;
  }

  assertHumanChatBinding(admission: HumanChatAdmission | undefined, body: string, beeId: string, key?: string): void {
    if (!admission) {
      if (key && this.stmt("SELECT 1 FROM human_chat_admissions WHERE idempotency_key = ?").get(key)) throw new IdempotencyConflictError("Key belongs to authenticated human chat");
      return;
    }
    if (admission.beeId !== beeId || admission.bodySha256 !== createHash("sha256").update(body).digest("hex") || (key !== undefined && key !== admission.idempotencyKey)) throw new CoreError("Human chat target, body or key binding differs");
    const prior = this.stmt("SELECT * FROM human_chat_admissions WHERE idempotency_key = ? OR (authority_id = ? AND admission_id = ?)").get(admission.idempotencyKey, admission.authorityId, admission.admissionId) as Row | undefined;
    if (prior && (prior.idempotency_key !== admission.idempotencyKey || prior.authority_id !== admission.authorityId || prior.admission_id !== admission.admissionId || prior.bee_id !== beeId || prior.body_sha256 !== admission.bodySha256 || prior.policy_enabled !== (admission.humanFirst === undefined ? null : Number(admission.humanFirst)))) throw new IdempotencyConflictError("Human chat admission is bound to another request");
    if (!prior && this.lookupRpcResult(admission.idempotencyKey)) throw new IdempotencyConflictError("Key already belongs to a different request");
  }

  humanTurnActive(beeId: string, generation: number): boolean {
    const trigger = this.getBee(beeId)?.lastTurnTrigger;
    return trigger != null && trigger.generation === generation && trigger.endedAt === null && trigger.messageId !== null && this.getMessage(trigger.messageId)?.humanChat !== undefined;
  }

  pendingHumanFirstSeedMessageId(beeId: string): number | null {
    this.tx(() => this.backfillMailHistoryEnqueues());
    const row = this.stmt("SELECT message.id FROM mailbox AS message JOIN mail_history_enqueues AS history ON history.message_id = message.id WHERE message.bee_id = ? AND message.delivered_at IS NULL AND history.origin IN ('spawn.prompt','auth.resume') ORDER BY COALESCE(message.queue_order,message.id),message.id LIMIT 1").get(beeId) as Row | undefined;
    return row ? Number(row.id) : null;
  }

  pendingHumanChatId(beeId: string): number | null {
    const row = this.stmt("SELECT id FROM mailbox WHERE bee_id = ? AND delivered_at IS NULL AND human_chat IS NOT NULL ORDER BY COALESCE(queue_order,id),id LIMIT 1").get(beeId) as Row | undefined;
    return row ? Number(row.id) : null;
  }

  send(
    beeId: string,
    body: string,
    opts: { sender?: string; priority?: number; urgency?: Urgency; origin?: MailOrigin; senderKind?: SenderKind; humanChat?: HumanChatAdmission; automationKind?: AutomationKind; automationRef?: string; automationReference?: AutomationReference; replayHumanChatMessageId?: number; phone?: { origin: PhoneOriginRequest; key: string }; scheduleKey?: string } = {},
  ): SendResult {
    const urgency = opts.urgency ?? "next";
    if (opts.senderKind !== undefined && !(SENDER_KINDS as readonly string[]).includes(opts.senderKind)) throw new CoreError(`unknown sender kind: ${String(opts.senderKind)}`);
    if (!(MESSAGE_URGENCIES as readonly string[]).includes(urgency)) throw new UnknownUrgencyError(urgency);
    const origin = opts.origin ?? "mail.send";
    if (!(MAIL_ORIGINS as readonly string[]).includes(origin)) throw new CoreError(`unknown mail origin: ${origin}`);
    const phoneInput = opts.phone ? this.makePhoneInput(opts.phone.origin, body, opts.phone.key, beeId) : undefined;
    if (!phoneInput && body.includes("\0")) throw new CoreError("send: body must not contain U+0000");
    const rawSender = opts.sender ?? "operator";
    if (rawSender.includes("\0")) throw new CoreError("send: sender must not contain U+0000");
    const normalizedBody = phoneInput ? renderPhoneInput(body) : wellFormedUtf16(body);
    const sender = wellFormedUtf16(rawSender);
    return this.tx(() => {
      if (opts.humanChat) {
        this.assertHumanChatBinding(opts.humanChat, body, beeId);
        const prior = this.stmt("SELECT message_id FROM human_chat_admissions WHERE idempotency_key = ?").get(opts.humanChat.idempotencyKey) as Row | undefined;
        if (prior) {
          const message = this.getMessage(Number(prior.message_id));
          if (!message) throw new IdempotencyConflictError("Human admission has already settled without a mailbox row");
          return { message, wakeCommand: null, unarchived: false };
        }
      }
      const bee = this.mustGetBee(beeId);
      let unarchived = false;
      if (bee.lifecycle === "archived" && sendUnarchives({ ...opts, origin })) {
        this.applyUnarchive(beeId);
        unarchived = true;
      }
      const at = this.now();
      const replaySource = opts.replayHumanChatMessageId === undefined ? undefined : this.getMessage(opts.replayHumanChatMessageId);
      if (opts.replayHumanChatMessageId !== undefined && (!replaySource || replaySource.beeId !== beeId || replaySource.body !== normalizedBody || replaySource.sender !== sender || opts.humanChat)) throw new CoreError("Human chat replay must preserve the original target, sender and body");
      const humanChat: HumanChatProvenance | undefined = opts.humanChat ? { version: 1, authorityId: opts.humanChat.authorityId, admissionId: opts.humanChat.admissionId, receivedAt: at } : replaySource?.humanChat;
      const res = this.db
        .prepare("INSERT INTO mailbox(bee_id, sender, body, priority, urgency, enqueued_at, sender_kind, human_chat,automation_kind,automation_ref,automation_reference) VALUES(?, ?, ?, ?, ?, ?, ?, ?,?,?,?)")
        .run(beeId, sender, normalizedBody, opts.priority ?? 0, urgency, at, opts.senderKind ?? null, humanChat ? JSON.stringify(humanChat) : null, opts.automationKind ?? null, opts.automationRef ?? null, opts.automationReference ? JSON.stringify(opts.automationReference) : null);
      const message: MessageRow = {
        id: Number(res.lastInsertRowid),
        beeId,
        sender,
        body: normalizedBody,
        priority: opts.priority ?? 0,
        urgency,
        enqueuedAt: at,
        deliveredAt: null,
        deliveredGeneration: null,
        ...(opts.senderKind === undefined ? {} : { senderKind: opts.senderKind }),
        ...(phoneInput ? { phoneInput, renderedBody: normalizedBody } : {}),
        ...(humanChat ? { humanChat } : {}),
        ...(opts.automationKind ? { automationKind: opts.automationKind } : {}),
        ...(opts.automationRef ? { automationRef: opts.automationRef } : {}),
        ...(opts.automationReference ? { automationReference: opts.automationReference } : {}),
      };
      if (opts.humanChat) {
        this.stmt("INSERT INTO human_chat_admissions(idempotency_key,authority_id,admission_id,bee_id,body_sha256,policy_enabled,message_id) VALUES(?,?,?,?,?,?,?)").run(opts.humanChat.idempotencyKey, opts.humanChat.authorityId, opts.humanChat.admissionId, beeId, opts.humanChat.bodySha256, opts.humanChat.humanFirst === undefined ? null : Number(opts.humanChat.humanFirst), message.id);
        this.audit("mail.human_chat.admitted", beeId, { admission: { ...opts.humanChat, messageId: message.id } });
        const policy = this.humanFirstPolicy(beeId);
        this.putHumanFirstPolicy({ ...policy, enabled: opts.humanChat.humanFirst ?? policy.enabled, updatedAt: at, lastHumanReceivedAt: at });
      }
      if (phoneInput) this.stmt("INSERT INTO phone_inputs(message_id, admission_id, input_json) VALUES(?, ?, ?)").run(message.id, phoneInput.envelope.admissionId, JSON.stringify(phoneInput));
      const enqueueSeq = this.audit("mail.enqueued", beeId, { message, origin });
      this.insertMailHistoryEnqueue(enqueueSeq, message, origin);
      if (opts.scheduleKey && opts.senderKind === "automation") {
        this.recordDarkWakeScheduleKey(beeId, message.id, opts.scheduleKey);
      }
      // Human (and bee) interaction resets the consecutive-feed counter; the
      // supply loop's own sends are excluded by sender name.
      if (sender !== TASK_SUPPLY_SENDER_NAME) {
        this.applyResetTaskSupplyFeeds(beeId);
      }
      const wakeCommand = this.applyWakeIfNeeded(beeId, { freshMail: true }).command;
      return { message, wakeCommand, unarchived };
    });
  }

  /**
   * Undelivered messages, per-bee FIFO (Q2 — priority column intentionally
   * unused). v8: `urgency` rides along; ELIGIBILITY is the daemon delivery
   * loop's job — the store never reorders or filters by it.
   */
  undeliveredMessages(beeId: string): MessageRow[] {
    const rows = this.db
      .prepare("SELECT * FROM mailbox WHERE bee_id = ? AND delivered_at IS NULL ORDER BY COALESCE(queue_order,id), id")
      .all(beeId) as Row[];
    return rows.map(row => this.mapPhoneMessage(row));
  }

  private hasUndeliveredMessage(beeId: string): boolean {
    return this.stmt(
      "SELECT 1 FROM mailbox WHERE bee_id = ? AND delivered_at IS NULL LIMIT 1",
    ).get(beeId) !== undefined;
  }

  /** All undelivered mail in per-bee FIFO order (daemon tick batch read). */
  listUndeliveredMessages(): MessageRow[] {
    const rows = this.stmt(
      "SELECT * FROM mailbox WHERE delivered_at IS NULL ORDER BY bee_id, COALESCE(queue_order,id), id",
    ).all() as Row[];
    return rows.map(row => this.mapPhoneMessage(row));
  }

  listMessages(beeId: string): MessageRow[] {
    const rows = this.stmt(
      `SELECT *, COALESCE(queue_order,id) AS fifo_order FROM mailbox WHERE bee_id = ? AND delivered_at IS NULL
         UNION ALL
         SELECT *, COALESCE(queue_order,id) AS fifo_order FROM mailbox WHERE bee_id = ? AND delivered_at IS NOT NULL
         ORDER BY fifo_order, id`,
    ).all(beeId, beeId) as Row[];
    return rows.map(row => this.mapPhoneMessage(row));
  }

  /**
   * Body-free mailbox membership for quiet store-backed consumers. Delivery
   * only moves a row between the two exhaustive partial-index arms, so the
   * combined count/global max stays stable. Same-connection reads inside an
   * open transaction are explicitly uncacheable.
   *
   * Compare committed fields only for the same Bee id and the same live
   * CoreStore. Equal fields are a one-way proof that both reads saw the same
   * ordered `(id, body)` rows under Core's immutable-id/body contract. A
   * caller must reread on inequality; not every intervening mutation changes
   * the fields. Missing Bees and present Bees with empty mailboxes both return
   * count zero and a null maximum. If SQLite returns an integer outside
   * JavaScript's safe range, node:sqlite throws its native RangeError before
   * this method can map the aggregate; this statement does not enable BigInt
   * reads.
   */
  readMailboxMembership(beeId: string): MailboxMembership {
    if (this.txDepth > 0) return { kind: "transaction_open" };
    const row: unknown = this.stmt(
      `SELECT SUM(row_count) AS message_count, MAX(max_id) AS max_message_id
       FROM (
         SELECT COUNT(*) AS row_count, MAX(id) AS max_id
         FROM mailbox
         WHERE bee_id = ? AND delivered_at IS NULL
         UNION ALL
         SELECT COUNT(*) AS row_count, MAX(id) AS max_id
         FROM mailbox
         WHERE bee_id = ? AND delivered_at IS NOT NULL
       )`,
    ).get(beeId, beeId);
    return mapMailboxMembership(row);
  }

  /** Bounded undelivered-only mailbox snapshot for frequent live indicators. */
  pendingMail(beeId: string, params: MailPendingParams = {}): MailPendingResult {
    this.tx(() => this.backfillMailHistoryEnqueues());
    const requestedLimit = params.limit ?? MAIL_HISTORY_DEFAULT_LIMIT;
    const limit = Number.isFinite(requestedLimit)
      ? Math.max(1, Math.min(MAIL_HISTORY_MAX_LIMIT, Math.floor(requestedLimit)))
      : MAIL_HISTORY_DEFAULT_LIMIT;
    const rows = this.stmt(
      `SELECT h.*, m.queue_order, m.replaces_message_id, m.urgency AS current_urgency, substr(m.sender, 1, 1024) AS live_sender, length(m.sender) AS live_sender_chars, substr(m.body, 1, 16384) AS live_body, length(m.body) AS live_body_chars
       FROM mailbox m
       JOIN mail_history_enqueues h ON h.message_id = m.id
       WHERE m.bee_id = ? AND m.delivered_at IS NULL
       ORDER BY COALESCE(m.queue_order,m.id), m.id
       LIMIT ?`,
    ).all(beeId, limit + 1) as Row[];
    const candidates = rows.slice(0, limit).map(row => this.withPhoneInput({ ...mailPendingMessage(row), ...(row.queue_order == null ? {} : { queueOrder: Number(row.queue_order) }), ...(row.replaces_message_id == null ? {} : { replacesMessageId: Number(row.replaces_message_id) }) }, Number(row.message_id)));
    const messages: MailPendingMessage[] = [];
    let bodyBytes = 0;
    let jsonBytes = 0;
    for (const message of candidates) {
      const nextBodyBytes = bodyBytes + Buffer.byteLength(message.body, "utf8");
      const nextJsonBytes = jsonBytes + Buffer.byteLength(JSON.stringify(message), "utf8");
      if (nextBodyBytes > MAIL_HISTORY_PAGE_BODY_BUDGET_BYTES || nextJsonBytes > MAIL_HISTORY_PAGE_JSON_BUDGET_BYTES) {
        if (messages.length === 0) throw new CoreError("mail.pending: one bounded projection row exceeds page budget");
        break;
      }
      messages.push(message);
      bodyBytes = nextBodyBytes;
      jsonBytes = nextJsonBytes;
    }
    return { messages, hasMore: rows.length > messages.length };
  }

  getMessage(messageId: number): MessageRow | null {
    const row = this.stmt("SELECT * FROM mailbox WHERE id = ?").get(messageId) as Row | undefined;
    return row ? this.mapPhoneMessage(row) : null;
  }

  getMessageSenderMeta(messageId: number): Pick<MessageRow, "id" | "beeId" | "sender" | "senderKind" | "humanChat" | "phoneInput"> | null {
    const r = this.stmt("SELECT id, bee_id, sender, sender_kind, human_chat FROM mailbox WHERE id = ?").get(messageId) as Row | undefined;
    if (!r) return null;
    const phoneInput = this.phoneInput(messageId);
    return {
      id: Number(r.id),
      beeId: r.bee_id as string,
      sender: r.sender as string,
      ...(r.sender_kind == null ? {} : { senderKind: r.sender_kind as SenderKind }),
      ...(r.human_chat == null ? {} : { humanChat: JSON.parse(String(r.human_chat)) as HumanChatProvenance }),
      ...(phoneInput ? { phoneInput } : {}),
    };
  }

  /**
   * Bounded node-wide send history from the append-only audit authority.
   * Paging selects `mail.enqueued` rows before folding only the selected
   * messages' lifecycle events, so unrelated audit traffic cannot evict mail.
   */
  mailHistory(params: MailHistoryParams = {}): MailHistoryResult {
    this.tx(() => this.backfillMailHistoryEnqueues());
    const headSeq = this.lastAuditSeq();
    const requestedSnapshot = params.snapshotSeq ?? headSeq;
    const snapshotSeq = Number.isSafeInteger(requestedSnapshot)
      ? Math.max(0, Math.min(headSeq, requestedSnapshot))
      : headSeq;
    const requestedLimit = params.limit ?? MAIL_HISTORY_DEFAULT_LIMIT;
    const limit = Number.isFinite(requestedLimit)
      ? Math.max(1, Math.min(MAIL_HISTORY_MAX_LIMIT, Math.floor(requestedLimit)))
      : MAIL_HISTORY_DEFAULT_LIMIT;
    const requestedBefore = params.beforeSeq ?? snapshotSeq + 1;
    const beforeSeq = Number.isSafeInteger(requestedBefore)
      ? Math.max(0, Math.min(snapshotSeq + 1, requestedBefore))
      : snapshotSeq + 1;

    const enqueueRows = this.stmt(
      `SELECT h.*, substr(m.sender, 1, 1024) AS live_sender, length(m.sender) AS live_sender_chars, substr(m.body, 1, 16384) AS live_body, length(m.body) AS live_body_chars
       FROM mail_history_enqueues h LEFT JOIN mailbox m ON m.id = h.message_id
       WHERE h.seq <= ? AND h.seq < ?
       ORDER BY h.seq DESC LIMIT ?`,
    ).all(snapshotSeq, beforeSeq, limit + 1) as Row[];
    const candidates = enqueueRows.slice(0, limit).map(row => this.withPhoneInput(mailHistoryEnqueue(row), Number(row.message_id)));

    // Exactly three indexed point reads per candidate at most. Repeated
    // expedites or historical duplicate terminal rows cannot enlarge work.
    const deletedByBee = new Map<string, { seq: number; ts: number } | null>();
    for (const message of candidates) {
      const replacement = this.stmt("SELECT json_extract(payload, '$.replacement.queueOrder') AS queue_order, json_extract(payload, '$.messageId') AS original FROM audit WHERE kind = 'mail.replaced' AND CAST(json_extract(payload, '$.replacementMessageId') AS INTEGER) = ? AND seq <= ? ORDER BY seq DESC LIMIT 1").get(message.messageId, snapshotSeq) as Row | undefined;
      if (replacement) {
        message.queueOrder = Number(replacement.queue_order);
        message.replacesMessageId = Number(replacement.original);
      }
      const lifecycleRows = this.latestMailLifecycleRows(message.messageId, snapshotSeq);
      for (const row of lifecycleRows) {
        switch (row.kind) {
          case "mail.expedited":
            message.urgency = auditUrgency(row.payload.to, `mail.expedited to at seq ${row.seq}`);
            message.expeditedAt =
              row.payload.expeditedAt === undefined
                ? row.ts
                : auditNumber(row.payload.expeditedAt, `mail.expedited expeditedAt at seq ${row.seq}`);
            break;
          case "mail.delivered":
            if (typeof row.payload.mailBatchId === "string") message.mailBatchId = row.payload.mailBatchId;
            message.lifecycle = {
              state: "delivered",
              deliveredAt: auditNumber(row.payload.deliveredAt, `mail.delivered deliveredAt at seq ${row.seq}`),
              deliveredGeneration: auditNumber(
                row.payload.deliveredGeneration,
                `mail.delivered deliveredGeneration at seq ${row.seq}`,
              ),
            };
            break;
          case "mail.replaced":
            message.lifecycle = { state: "replaced", replacedAt: row.ts, replacementMessageId: Number(row.payload.replacementMessageId) };
            break;
          case "mail.canceled":
            message.lifecycle = {
              state: "canceled",
              reason: auditCancellationReason(row.payload.reason, `mail.canceled reason at seq ${row.seq}`),
              canceledAt:
                row.payload.canceledAt === undefined
                  ? row.ts
                  : auditNumber(row.payload.canceledAt, `mail.canceled canceledAt at seq ${row.seq}`),
            };
            break;
        }
      }
      // Stores written before bee deletion emitted per-message cancellation
      // rows still retain the terminal bee.deleted audit. Bee ids are never
      // reused, so one latest indexed row per selected bee safely closes any
      // otherwise-queued message accepted before that deletion.
      if (message.lifecycle.state === "queued") {
        let deleted = deletedByBee.get(message.beeId);
        if (deleted === undefined) {
          deleted = this.latestBeeDeletedRow(message.beeId, snapshotSeq);
          deletedByBee.set(message.beeId, deleted);
        }
        if (deleted !== null && deleted.seq > message.seq) {
          message.lifecycle = {
            state: "canceled",
            reason: "bee_deleted",
            canceledAt: deleted.ts,
          };
        }
      }
    }

    const messages: MailHistoryMessage[] = [];
    let bodyBytes = 0;
    let jsonBytes = 0;
    for (const message of candidates) {
      const nextBodyBytes = bodyBytes + Buffer.byteLength(message.body, "utf8");
      const nextJsonBytes = jsonBytes + Buffer.byteLength(JSON.stringify(message), "utf8");
      if (nextBodyBytes > MAIL_HISTORY_PAGE_BODY_BUDGET_BYTES || nextJsonBytes > MAIL_HISTORY_PAGE_JSON_BUDGET_BYTES) {
        if (messages.length === 0) throw new CoreError("mail history: one bounded projection row exceeds page budget");
        break;
      }
      messages.push(message);
      bodyBytes = nextBodyBytes;
      jsonBytes = nextJsonBytes;
    }
    const hasMore = enqueueRows.length > messages.length;
    return {
      messages,
      nextBeforeSeq: hasMore ? (messages[messages.length - 1]?.seq ?? null) : null,
      hasMore,
      truncated: hasMore,
      snapshotSeq,
    };
  }

  /** Latest event of each lifecycle kind for one message, ordered for folding. */
  private latestMailLifecycleRows(messageId: number, snapshotSeq: number): AuditRow[] {
    const delivered = this.stmt(
      `SELECT * FROM audit
       WHERE kind = 'mail.delivered'
         AND CAST(json_extract(payload, '$.messageId') AS INTEGER) = ?
         AND seq <= ?
       ORDER BY seq DESC LIMIT 1`,
    ).get(messageId, snapshotSeq) as Row | undefined;
    const expedited = this.stmt(
      `SELECT * FROM audit
       WHERE kind = 'mail.expedited'
         AND CAST(json_extract(payload, '$.messageId') AS INTEGER) = ?
         AND seq <= ?
       ORDER BY seq DESC LIMIT 1`,
    ).get(messageId, snapshotSeq) as Row | undefined;
    const canceled = this.stmt(
      `SELECT * FROM audit
       WHERE kind = 'mail.canceled'
         AND CAST(json_extract(payload, '$.messageId') AS INTEGER) = ?
         AND seq <= ?
       ORDER BY seq DESC LIMIT 1`,
    ).get(messageId, snapshotSeq) as Row | undefined;
    const replaced = this.stmt("SELECT * FROM audit WHERE kind = 'mail.replaced' AND CAST(json_extract(payload, '$.messageId') AS INTEGER) = ? AND seq <= ? ORDER BY seq DESC LIMIT 1").get(messageId, snapshotSeq) as Row | undefined;
    return [delivered, expedited, canceled, replaced]
      .filter((row): row is Row => row !== undefined)
      .map(mapAudit)
      .sort((a, b) => a.seq - b.seq);
  }

  /** Latest deletion for a bee at this snapshot; bee ids are never reused. */
  private latestBeeDeletedRow(
    beeId: string,
    snapshotSeq: number,
  ): { seq: number; ts: number } | null {
    const row = this.stmt(
      `SELECT seq, ts FROM audit INDEXED BY audit_bee_deleted_bee_seq
       WHERE kind = 'bee.deleted' AND bee_id = ? AND seq <= ?
       ORDER BY seq DESC LIMIT 1`,
    ).get(beeId, snapshotSeq) as Row | undefined;
    return row === undefined
      ? null
      : {
          seq: auditNumber(row.seq, "bee.deleted seq"),
          ts: auditNumber(row.ts, `bee.deleted timestamp at seq ${String(row.seq)}`),
        };
  }

  /**
   * Cancel an UNDELIVERED message: the row is removed before any runtime ever
   * consumes it (the queued-steering "cancel" affordance). A delivered
   * message is history, never cancelable — typed refusal, not an error.
   */
  cancelMessage(
    beeId: string,
    messageId: number,
  ): { canceled: boolean; reason?: "not_found" | "bee_mismatch" | "delivered" | "confirmation_pending" | "batch_frozen" } {
    return this.cancelMessageInternal(beeId, messageId, false);
  }

  private removeOwnedMessage(message: MessageRow, owner: string, at: number): void {
    if (message.mailBatchId && owner !== "mail.batch.resolve") throw new CoreError("batch_frozen");
    const intent = this.getDeliveryConfirmationIntent(message.id);
    this.deleteMailboxRowKeepingHistoryText(message);
    this.multilineUnsupportedActive.delete(message.id);
    this.auditMailCanceled(message, "requested", at, intent ? { owner, confirmation: publicDeliveryConfirmation(intent) } : undefined);
  }

  private cancelMessageInternal(beeId: string, messageId: number, explicitDecision: boolean, owner = "mail.delivery.drop"): { canceled: boolean; reason?: "not_found" | "bee_mismatch" | "delivered" | "confirmation_pending" | "batch_frozen" } {
    return this.tx(() => {
      const message = this.getMessage(messageId);
      if (!message) return { canceled: false, reason: "not_found" };
      if (message.beeId !== beeId) return { canceled: false, reason: "bee_mismatch" };
      if (message.deliveredAt != null) return { canceled: false, reason: "delivered" };
      if (message.mailBatchId) return { canceled: false, reason: "batch_frozen" };
      if (!explicitDecision && this.getDeliveryConfirmationIntent(messageId)) return { canceled: false, reason: "confirmation_pending" };
      const canceledAt = this.now();
      this.removeOwnedMessage(message, owner, canceledAt);
      // v24: withdrawing a dispatched action instruction fails that attempt (typed, retryable).
      this.applyActionDispatchCanceled(messageId, canceledAt);
      return { canceled: true };
    });
  }

  /**
   * Change an UNDELIVERED message's urgency (the queued-steering "send now":
   * idle → now). The delivery loop honors the new urgency on its next tick —
   * `now` interrupts a running turn exactly like a fresh `--urgency now` send.
   */
  expediteMessage(
    beeId: string,
    messageId: number,
    urgency: Urgency,
  ): { applied: boolean; reason?: "not_found" | "bee_mismatch" | "delivered" | "batch_frozen" } {
    if (!MESSAGE_URGENCIES.includes(urgency)) throw new UnknownUrgencyError(urgency);
    return this.tx(() => {
      const message = this.getMessage(messageId);
      if (!message) return { applied: false, reason: "not_found" };
      if (message.beeId !== beeId) return { applied: false, reason: "bee_mismatch" };
      if (message.deliveredAt != null) return { applied: false, reason: "delivered" };
      if (message.mailBatchId) return { applied: false, reason: "batch_frozen" };
      this.stmt("UPDATE mailbox SET urgency = ? WHERE id = ?").run(urgency, messageId);
      this.audit("mail.expedited", message.beeId, { messageId, from: message.urgency, to: urgency });
      return { applied: true };
    });
  }

  /**
   * B4 — delivery marks delivered_generation; never twice, and only to the bee's
   * CURRENT generation (a stale consumer's mark is a recorded no-op, mirroring B6).
   */
  markDelivered(messageId: number, generation: number, source?: TurnTriggerSource, reorderMessageIds?: number[], deliveryId?: string): { applied: boolean } {
    return this.commitMessageDelivery(messageId, generation, source, false, reorderMessageIds, false, undefined, deliveryId);
  }

  completeMultilineFallback(messageId: number, generation: number, source: TurnTriggerSource, paneInputCleared = true): { applied: boolean } {
    return this.tx(() => {
      const row = this.multilineDelivery(messageId);
      if (!row?.fallback || row.fallback.generation !== generation || !["in_flight", "unknown"].includes(row.fallback.state)) return { applied: false };
      const message = this.getMessage(messageId);
      if (!message || message.deliveredAt !== null) return { applied: false };
      const result = this.commitMessageDelivery(messageId, generation, source, true, row.fallback.reorderMessageIds);
      if (result.applied) this.transitionMultilineFallback(messageId, row.fallback.state, "delivered", {attempts: row.fallback.attempts ?? 1, attemptPhase: "enter_attempted", ...(row.fallback.paneInput ? {paneInput: {...row.fallback.paneInput, ...(paneInputCleared ? {clearedAt: this.now(), reason: "pointer_accepted"} : {reason: "pointer_accepted_marker_clear_pending"})}} : {})});
      return result;
    });
  }

  private commitMessageDelivery(messageId: number, generation: number, source: TurnTriggerSource | undefined, recoveredFallback: boolean, reorderMessageIds?: unknown, batchSettlement = false, deliveryAt?: number, deliveryId?: string): { applied: boolean } {
    return this.tx(() => {
      const message = this.getMessage(messageId);
      if (!message) throw new CoreError(`message not found: ${messageId}`);
      if (message.deliveredAt != null) {
        this.audit("mail.deliver_noop", message.beeId, {
          messageId,
          reason: "already_delivered",
          deliveredGeneration: message.deliveredGeneration,
        });
        return { applied: false };
      }
      if (message.mailBatchId && !batchSettlement) return { applied: false };
      const intent = this.getDeliveryConfirmationIntent(messageId);
      if (intent && intent.generation !== generation) return { applied: false };
      const current = this.currentRuntime(message.beeId);
      const currentMatches = current && current.generation === generation && LIVE_STATES.includes(current.state);
      if (!currentMatches && !recoveredFallback) {
        this.audit("mail.deliver_noop", message.beeId, {
          messageId,
          reason:
            current && current.generation === generation ? "generation_not_live" : "stale_generation",
          generation,
          currentGeneration: current?.generation ?? null,
        });
        return { applied: false };
      }
      if (!currentMatches && !this.stmt("SELECT 1 FROM runtimes WHERE bee_id = ? AND generation = ?").get(message.beeId, generation)) return { applied: false };
      this.stmt("DELETE FROM delivery_confirmation_intents WHERE message_id = ?").run(messageId);
      this.resetMultilineDeliveryProgress(messageId, message.beeId);
      const at = deliveryAt ?? this.now();
      this.markMailboxRowDelivered(message.beeId, messageId, at, generation);
      const latestTrigger = this.getBee(message.beeId)?.lastTurnTrigger;
      const superseded = (this.humanFirstPolicy(message.beeId).enabled || this.mailBatchingPolicy(message.beeId).enabled) && intent && (latestTrigger?.generation === generation && ((latestTrigger.messageId !== messageId || latestTrigger.endedAt !== null) && latestTrigger.startedAt >= intent.since || latestTrigger.endedAt !== null && latestTrigger.endedAt >= intent.since) || this.listDeliveryConfirmationIntents(message.beeId).some(other => other.messageId !== messageId && other.generation === generation && other.wireLine !== null && (other.since > intent.since || other.since === intent.since && other.messageId > messageId)));
      const turnTrigger = source && currentMatches && !superseded ? this.applyDeliveryTurnTrigger(message.beeId, current!, messageId, source, at) : null;
      const questionId = this.answeredQuestionId(messageId);
      const senderKind = deliveredSenderKind(message);
      const humanDelivery = this.prepareHumanDelivery(message.beeId, messageId, generation, at, source);
      const deliverySeq = this.audit("mail.delivered", message.beeId, {
        ...(humanDelivery?.facts ?? {}),
        messageId,
        deliveredAt: at,
        deliveredGeneration: generation,
        ...(deliveryId ? { deliveryId } : {}),
        ...(recoveredFallback ? { fallbackReceipt: true } : {}),
        ...(message.mailBatchId ? { mailBatchId: message.mailBatchId } : {}),
        ...(message.phoneInput ? { phoneOrigin: message.phoneInput.envelope } : {}),
        ...(turnTrigger ? { turnTrigger } : {}),
        ...(questionId !== null ? { questionId } : {}),
        ...(senderKind !== undefined ? { senderKind } : {}),
      });
      humanDelivery?.commit(deliverySeq);
      // v24: an action instruction reached its runtime — delivery evidence only, never completion.
      this.applyActionDelivered(messageId, generation, at);
      this.recordMultilineReorder(message.beeId, messageId, reorderMessageIds);
      return { applied: true };
    });
  }

  private refuseMailboxOnlyRuntime(bee: BeeRow, verb: string): void {
    if (isInboxAgent(bee.agent)) {
      throw new CommandProtocolError(`bee ${bee.id} is mailbox-only (agent '${INBOX_AGENT}'): it has no runtime to ${verb}`);
    }
  }

  /**
   * Mailbox-only read cursor: mark every unread message with id <= throughId
   * as read. Ack is the poller's delivery — it lands as `mail.delivered`
   * (with `ack: true`) on the bee's current generation, so the mailbox row
   * stays the single truth for unread and `mail.*` events show the ack.
   * Only mailbox-only bees accept acks; a live bee's mail is delivered by
   * its runtime. Re-acking is a quiet no-op.
   */
  ackMail(beeId: string, throughId: number): { acked: number[] } {
    if (!Number.isSafeInteger(throughId) || throughId < 0) throw new CoreError("ackMail: throughId must be a non-negative integer");
    return this.tx(() => {
      const bee = this.mustGetBee(beeId);
      if (!isInboxAgent(bee.agent)) {
        throw new CommandProtocolError(`bee ${beeId} is not mailbox-only; its runtime consumes its mail`);
      }
      const generation = this.currentRuntime(beeId)?.generation ?? 1;
      const rows = this.stmt(
        "SELECT id, sender, sender_kind FROM mailbox WHERE bee_id = ? AND delivered_at IS NULL AND id <= ? ORDER BY id",
      ).all(beeId, throughId) as Row[];
      const at = this.now();
      const acked: number[] = [];
      for (const row of rows) {
        const messageId = Number(row.id);
        this.markMailboxRowDelivered(beeId, messageId, at, generation);
        const questionId = this.answeredQuestionId(messageId);
        const senderKind = deliveredSenderKind({ sender: String(row.sender), ...(row.sender_kind != null ? { senderKind: row.sender_kind as SenderKind } : {}) });
        const humanDelivery = this.prepareHumanDelivery(beeId, messageId, generation, at);
        const deliverySeq = this.audit("mail.delivered", beeId, {
          ...(humanDelivery?.facts ?? {}),
          messageId,
          deliveredAt: at,
          deliveredGeneration: generation,
          ack: true,
          ...(this.phoneInput(messageId) ? { phoneOrigin: this.phoneInput(messageId)!.envelope } : {}),
          ...(questionId !== null ? { questionId } : {}),
          ...(senderKind !== undefined ? { senderKind } : {}),
        });
        humanDelivery?.commit(deliverySeq);
        acked.push(messageId);
      }
      return { acked };
    });
  }

  // -------------------------------------------------------------------------
  // Output recency (a core fact; read cursors live at the client layer)
  // -------------------------------------------------------------------------

  recordOutput(beeId: string): void {
    this.tx(() => {
      this.mustGetBee(beeId);
      this.applyRecordOutput(beeId, this.now(), this.currentRuntime(beeId)?.generation ?? null);
    });
  }

  private applyRecordOutput(beeId: string, at: number, generation: number | null, lastMessage?: string): void {
    const excerpt = lastMessage === undefined ? null : lastMessageExcerpt(lastMessage);
    const row = this.stmt(
      `UPDATE bees SET last_output_at = ?, last_message = COALESCE(?, last_message), last_human_output_at = CASE
         WHEN COALESCE((SELECT mode FROM bee_human_output_state WHERE bee_id = bees.id), 'legacy') = 'legacy' AND json_extract(last_turn_trigger, '$.humanAt') IS NOT NULL AND json_extract(last_turn_trigger, '$.generation') = ?
           AND COALESCE(json_extract(last_turn_trigger, '$.endedQuiet'), 0) = 0 THEN ?
         ELSE last_human_output_at END
       WHERE id = ? RETURNING last_human_output_at, last_message`,
    ).get(at, excerpt, generation, at, beeId) as Row;
    this.audit("output.recorded", beeId, {
      beeId,
      at,
      lastHumanOutputAt: row.last_human_output_at == null ? null : Number(row.last_human_output_at),
      ...(excerpt === null ? {} : { lastMessage: row.last_message as string }),
    });
  }

  answeredQuestionId(messageId: number): string | null {
    const row = this.stmt("SELECT id FROM questions WHERE delivery_message_id = ?").get(messageId) as Row | undefined;
    return row === undefined ? null : (row.id as string);
  }

  mailOrigin(messageId: number): MailOrigin {
    this.tx(() => this.backfillMailHistoryEnqueues());
    const row = this.stmt("SELECT origin FROM mail_history_enqueues WHERE message_id = ?").get(messageId) as Row | undefined;
    return row === undefined ? "legacy.unknown" : auditMailOrigin(row.origin, `origin for message ${messageId}`);
  }

  private writeTurnTrigger(beeId: string, trigger: TurnTrigger): TurnTrigger {
    this.stmt("UPDATE bees SET last_turn_trigger = ? WHERE id = ?").run(JSON.stringify(trigger), beeId);
    return trigger;
  }

  private openTurnTrigger(beeId: string, generation: number, source: TurnTriggerSource, messageId: number | null, at: number): TurnTrigger {
    if (messageId !== null && this.answeredQuestionId(messageId) !== null) source = { kind: "answer", from: this.getMessage(messageId)!.sender };
    return this.writeTurnTrigger(beeId, { ...source, messageId, generation, startedAt: at, humanAt: source.kind === "human" || source.kind === "answer" ? at : null, endedAt: null });
  }

  private openTurnOf(beeId: string, generation: number): TurnTrigger | null {
    const existing = this.mustGetBee(beeId).lastTurnTrigger;
    return existing !== null && existing.generation === generation && existing.endedAt === null ? existing : null;
  }

  private applyDeliveryTurnTrigger(beeId: string, runtime: RuntimeRow, messageId: number, source: TurnTriggerSource, at: number): TurnTrigger | null {
    if (this.answeredQuestionId(messageId) !== null) source = { kind: "answer", from: this.getMessage(messageId)!.sender };
    const last = this.mustGetBee(beeId).lastTurnTrigger;
    const sameGeneration = last !== null && last.generation === runtime.generation;
    if (sameGeneration && last.messageId === messageId) return null;
    if (!sameGeneration || last.endedAt !== null) return this.openTurnTrigger(beeId, runtime.generation, source, messageId, at);
    if ((source.kind !== "human" && source.kind !== "answer") || last.humanAt !== null) return null;
    return this.writeTurnTrigger(beeId, { ...last, humanAt: at });
  }

  private applyTurnStartTrigger(beeId: string, runtime: RuntimeRow, opener: (TurnTriggerSource & { messageId: number }) | undefined, at: number): TurnTrigger | null {
    const open = this.openTurnOf(beeId, runtime.generation);
    if (open !== null && (opener === undefined || open.messageId === opener.messageId)) return null;
    if (opener === undefined) return this.openTurnTrigger(beeId, runtime.generation, { kind: "other", from: null }, null, at);
    return this.openTurnTrigger(beeId, runtime.generation, { kind: opener.kind, from: opener.from }, opener.messageId, at);
  }

  private applyTurnEndTrigger(beeId: string, generation: number, at: number, endedQuiet?: boolean, stop?: import("./quota.ts").TurnStop): TurnTrigger | null {
    const open = this.openTurnOf(beeId, generation);
    if (open !== null) {
      return this.writeTurnTrigger(beeId, { ...open, endedAt: at, ...(endedQuiet !== undefined ? { endedQuiet } : {}), ...(stop ? { stop } : {}) });
    }
    if (!stop) return null;
    const existing = this.mustGetBee(beeId).lastTurnTrigger;
    const base = existing !== null && existing.generation === generation
      ? existing
      : { kind: "other" as const, from: null, messageId: null, generation, startedAt: at, humanAt: null };
    return this.writeTurnTrigger(beeId, { ...base, endedAt: at, ...(endedQuiet !== undefined ? { endedQuiet } : {}), stop });
  }

  recordTurnStop(beeId: string, generation: number, stop: import("./quota.ts").TurnStop): { applied: boolean } {
    return this.tx(() => {
      this.mustGetBee(beeId);
      const current = this.currentRuntime(beeId);
      if (!current || current.generation !== generation || current.state === "stopped") return { applied: false };
      const existing = this.mustGetBee(beeId).lastTurnTrigger;
      if (
        existing !== null
        && existing.generation === generation
        && existing.endedAt !== null
        && existing.stop?.reason === stop.reason
        && existing.stop?.stopReason === stop.stopReason
        && existing.stop?.detail === stop.detail
      ) {
        return { applied: false };
      }
      const at = this.now();
      const base: TurnTrigger = existing !== null && existing.generation === generation
        ? existing
        : { kind: "other", from: null, messageId: null, generation, startedAt: at, humanAt: null, endedAt: null };
      const turnTrigger = this.writeTurnTrigger(beeId, { ...base, endedAt: base.endedAt ?? at, stop });
      this.audit("runtime.updated", beeId, { runtime: current, turnTrigger });
      return { applied: true };
    });
  }

  // -------------------------------------------------------------------------
  // B5 / B6 — command queue with generation fencing
  // -------------------------------------------------------------------------

  /**
   * Enqueue a command. With `opts.idempotencyKey` (spec 06 §4.2 one-key rule)
   * a key that matches an EXISTING command — queued, running, or settled —
   * returns that original row at its current status with `deduped: true`
   * instead of enqueueing again. The dedup lookup runs before the bee-exists
   * check so replaying a settled `delete` returns the settled outcome rather
   * than BeeNotFoundError.
   */
  enqueueCommand(
    verb: string,
    beeId: string,
    args: Record<string, unknown> = {},
    opts: { idempotencyKey?: string; notBefore?: number } = {},
  ): EnqueuedCommand {
    if (!(VERBS as readonly string[]).includes(verb)) throw new UnknownVerbError(verb);
    const key = opts.idempotencyKey;
    if (key !== undefined && (typeof key !== "string" || key.length === 0)) {
      throw new CoreError("idempotencyKey must be a non-empty string when given");
    }
    return this.tx(() => {
      if (key !== undefined) {
        if (this.executionKey !== key) this.executionLedger.assertLegacyKey(key);
        this.effectLedger.lookup(key, verb);
        const original = this.getCommandByIdempotencyKey(key);
        if (original) {
          this.audit("command.dedup", original.beeId, {
            commandId: original.id,
            idempotencyKey: key,
            verb,
            status: original.status,
          });
          return { ...original, deduped: true };
        }
      }
      this.mustGetBee(beeId);
      const recovery = typeof args.authDeathRecoveryId === "number" ? this.getAuthInterruption(args.authDeathRecoveryId) : null;
      const automatic = verb === "revive" && recovery?.beeId === beeId && recovery.deathRecovery?.claimedAt != null && recovery.deathRecovery.commandId === null && key === `auth-death:${beeId}:${recovery.generation}`;
      const quota = this.listQuotaRecoveries(beeId).find(row => row.state === "rotating" && row.sourceGeneration === this.currentRuntime(beeId)?.generation);
      const quotaRevive = verb === "revive" && quota && (args.reason === "quota_recovery" || args.reason === "after_stop" && this.hasStopThenReviveRequest(beeId, quota.sourceGeneration));
      if ((verb === "stop" && args.cause !== "stopped_by_system" || ["revive", "archive", "delete"].includes(verb)) && !automatic && !quotaRevive) this.cancelAuthDeathRecovery(beeId);
      let superseded = false;
      if (this.lifecycleCommandSupersedesMove(verb as Verb, args, key ?? null)) {
        const live = this.mustGetBee(beeId);
        const move = live.activeMoveId ? this.getBeeMove(live.activeMoveId) : null;
        if (move && key !== move.stopCommandKey && key !== move.reviveCommandKey) {
          this.applySupersedeBeeMove(move.id, {
            stage: verb === "stop" ? "stop" : "validate",
            code: "superseded",
            detail: `operator ${verb}`,
          });
          superseded = true;
        }
        const handoff = live.activeHandoffId ? this.getBeeHandoff(live.activeHandoffId) : null;
        if (handoff && key !== handoff.stopCommandKey && key !== handoff.reviveCommandKey) {
          this.applySupersedeBeeHandoff(handoff.id, {
            stage: verb === "stop" ? "stop" : "validate",
            code: "superseded",
            detail: `operator ${verb}`,
          });
          superseded = true;
        }
      }
      const isRuntimeVerb = RUNTIME_VERBS.includes(verb as Verb);
      const targetGeneration = isRuntimeVerb ? (this.currentRuntime(beeId)?.generation ?? 0) : null;
      if (verb === "archive" && this.threadWriterLockEpisode(beeId, this.currentRuntime(beeId))?.lastStop) this.mootQueuedWakes(beeId, "superseded_by_archive");
      if (verb === "archive" || verb === "stop" && args.cause === "stopped_by_user") this.applyClearThreadWriterLocked(beeId, `operator ${verb}`);
      if (verb === "stop" && args.cause === "stopped_by_user") {
        const pendingStarts = this.stmt(
          `SELECT * FROM commands
           WHERE bee_id = ? AND status = 'queued'
             AND verb IN ('spawn', 'send_wake', 'revive')
             AND target_generation = ?
           ORDER BY id`,
        ).all(beeId, targetGeneration) as Row[];
        const finishedAt = this.now();
        for (const row of pendingStarts) {
          const pending = mapCommand(row);
          this.stmt("UPDATE commands SET status = 'done', finished_at = ? WHERE id = ?").run(finishedAt, pending.id);
          this.audit("command.moot", beeId, {
            commandId: pending.id,
            verb: pending.verb,
            targetGeneration: pending.targetGeneration,
            currentGeneration: targetGeneration,
            finishedAt,
            reason: "superseded_by_stop",
          });
        }
      }
      const command = this.applyEnqueue(verb as Verb, beeId, args, targetGeneration, key ?? null, opts.notBefore);
      if (superseded && verb !== "delete" && this.undeliveredMessages(beeId).some(message => message.deliveryHold?.stage !== "held")) {
        this.applyWakeIfNeeded(beeId);
      }
      const stopped = this.currentRuntime(beeId);
      if (verb === "stop" && args.cause === "stopped_by_user" && stopped?.state === "stopped" && this.wasThreadWriterLockStop(beeId, stopped.generation) && this.undeliveredMessages(beeId).some(message => message.deliveryHold?.stage !== "held")) {
        this.applyWakeIfNeeded(beeId);
      }
      return { ...command, deduped: false };
    });
  }

  getCommandByIdempotencyKey(key: string): CommandRow | null {
    const row = this.db
      .prepare("SELECT * FROM commands WHERE idempotency_key = ?")
      .get(key) as Row | undefined;
    return row ? mapCommand(row) : null;
  }

  private applyEnqueue(
    verb: Verb,
    beeId: string,
    args: Record<string, unknown>,
    targetGeneration: number | null,
    idempotencyKey: string | null = null,
    /** Earliest claim time (deferred wake after boot failures); never earlier than now. */
    notBefore?: number,
  ): CommandRow {
    if (MAILBOX_ONLY_REFUSED_VERBS.includes(verb)) this.refuseMailboxOnlyRuntime(this.mustGetBee(beeId), verb);
    const at = this.now();
    const nextAttemptAt = notBefore === undefined ? at : Math.max(at, notBefore);
    const res = this.db
      .prepare(
        `INSERT INTO commands(verb, bee_id, args, target_generation, status, attempts, next_attempt_at, enqueued_at, idempotency_key)
         VALUES(?, ?, ?, ?, 'queued', 0, ?, ?, ?)`,
      )
      .run(verb, beeId, JSON.stringify(args), targetGeneration, nextAttemptAt, at, idempotencyKey);
    const command: CommandRow = {
      id: Number(res.lastInsertRowid),
      verb,
      beeId,
      args,
      targetGeneration,
      status: "queued",
      attempts: 0,
      nextAttemptAt,
      enqueuedAt: at,
      finishedAt: null,
      failureCause: null,
      idempotencyKey,
    };
    this.audit("command.enqueued", beeId, { command });
    return command;
  }

  getCommand(id: number): CommandRow | null {
    const row = this.stmt("SELECT * FROM commands WHERE id = ?").get(id) as Row | undefined;
    return row ? mapCommand(row) : null;
  }

  /** Whether this generation has a settled or in-flight stop with explicit restart intent. */
  hasStopThenReviveRequest(beeId: string, generation: number): boolean {
    return this.stmt(
      `SELECT 1 FROM commands
       WHERE bee_id = ? AND status IN ('done','running')
         AND verb = 'stop' AND target_generation = ?
         AND json_type(args, '$.thenRevive') = 'true'
       LIMIT 1`,
    ).get(beeId, generation) !== undefined;
  }

  /** Whether queued or in-flight start intent already covers this generation or a later one. */
  hasPendingReviveOrWakeCommand(beeId: string, minimumGeneration: number): boolean {
    return this.stmt(
      `SELECT 1 FROM commands
       WHERE bee_id = ? AND status IN ('queued','running')
         AND verb IN ('revive','send_wake')
         AND COALESCE(target_generation, 0) >= ?
       LIMIT 1`,
    ).get(beeId, minimumGeneration) !== undefined;
  }

  /** Whether this exact generation already has a queued or in-flight stop. */
  hasPendingStopCommand(beeId: string, generation: number): boolean {
    return this.stmt(
      `SELECT 1 FROM commands
       WHERE bee_id = ? AND status IN ('queued','running')
         AND verb = 'stop' AND target_generation = ?
       LIMIT 1`,
    ).get(beeId, generation) !== undefined;
  }

  /** Whether this generation already has one non-failed boot-hang stop intent. */
  hasBootHangStopCommand(beeId: string, generation: number): boolean {
    return this.stmt(
      `SELECT 1 FROM commands
       WHERE bee_id = ? AND status IN ('queued','running','done')
         AND verb = 'stop' AND target_generation = ?
         AND json_extract(args, '$.cause') = 'stopped_by_system'
         AND json_extract(args, '$.reason') = 'hang_policy'
       LIMIT 1`,
    ).get(beeId, generation) !== undefined;
  }

  recordIdleKept(beeId: string, generation: number, children: ReadonlyArray<{ pid: number; command: string }>): void {
    this.tx(() => this.audit("runtime.idle_kept", beeId, { beeId, generation, children: children.map((child) => ({ pid: child.pid, command: child.command })) }));
  }

  /** Why the system stopped this generation: the reason on its executed stop command, if one exists. */
  private systemStopReason(beeId: string, generation: number): string | undefined {
    const row = this.stmt(
      `SELECT json_extract(args, '$.reason') AS reason FROM commands
       WHERE bee_id = ? AND status IN ('running','done')
         AND verb = 'stop' AND target_generation = ?
         AND json_extract(args, '$.cause') = 'stopped_by_system'
       ORDER BY id DESC LIMIT 1`,
    ).get(beeId, generation) as Row | undefined;
    return typeof row?.reason === "string" ? row.reason : undefined;
  }

  /** Running covers the synchronous hadProcess=false transition; done covers asynchronous exit evidence. */
  private hasExecutedBootHangStopCommand(beeId: string, generation: number): boolean {
    return this.stmt(
      `SELECT 1 FROM commands
       WHERE bee_id = ? AND status IN ('running','done')
         AND verb = 'stop' AND target_generation = ?
         AND json_extract(args, '$.cause') = 'stopped_by_system'
         AND json_extract(args, '$.reason') = 'hang_policy'
         AND COALESCE(json_extract(args, '$.hangPolicySkipped'), 0) = 0
       LIMIT 1`,
    ).get(beeId, generation) !== undefined;
  }

  listCommands(filter: { beeId?: string; status?: CommandRow["status"] } = {}): CommandRow[] {
    let sql = "SELECT * FROM commands";
    const where: string[] = [];
    const params: Array<string> = [];
    if (filter.beeId !== undefined) {
      where.push("bee_id = ?");
      params.push(filter.beeId);
    }
    if (filter.status !== undefined) {
      where.push("status = ?");
      params.push(filter.status);
    }
    if (where.length > 0) sql += ` WHERE ${where.join(" AND ")}`;
    sql += " ORDER BY id";
    return (this.stmt(sql).all(...params) as Row[]).map(mapCommand);
  }

  /**
   * Due commands that may start a runtime. This deliberately reads the
   * command queue, not the bee roster: account preparation is demand-driven
   * by executable intent and inactive bees impose no per-tick work.
   */
  /** True while any runtime is between its start command and its booted observation. */
  hasBootingRuntime(): boolean {
    // Spell out the live predicate so SQLite can use runtimes_daemon_live.
    return this.stmt("SELECT 1 FROM runtimes WHERE state != 'stopped' AND state = 'booting' LIMIT 1").get() != null;
  }

  listDueRuntimeStartCommands(): CommandRow[] {
    return (this.stmt(
      `SELECT * FROM commands INDEXED BY commands_ready
       WHERE status = 'queued' AND next_attempt_at <= ?
         AND verb IN ('spawn', 'send_wake', 'revive')
       ORDER BY id`,
    ).all(this.now()) as Row[]).map(mapCommand);
  }

  /**
   * Claim the next ready command (queued → running). B6: a command whose
   * target_generation no longer matches the bee's current generation settles `done`
   * as a recorded no-op — the intent is moot, not failed — and claiming continues.
   * Stops carrying replacementArgs wait for idle without consuming retries
   * or blocking unrelated commands. This check shares the writer with turn
   * admission; arguments are changed only after the command is claimed.
   */
  claimNextCommand(options: { blockedRuntimeStartBeeIds?: ReadonlySet<string>; blockedIdentityBeeIds?: ReadonlySet<string> } = {}): CommandRow | null {
    return this.tx(() => {
      const blockedRuntimeStartBeeIds = [...(options.blockedRuntimeStartBeeIds ?? [])];
      const blockedIdentityBeeIds = [...(options.blockedIdentityBeeIds ?? [])];
      const blockedRuntimeStartClause = blockedRuntimeStartBeeIds.length > 0
        ? `AND NOT (
             bee_id IN (SELECT value FROM json_each(?))
             AND EXISTS (
               SELECT 1 FROM commands pending_start
               WHERE pending_start.bee_id = commands.bee_id
                 AND pending_start.status = 'queued'
                 AND pending_start.verb IN ('spawn', 'send_wake', 'revive')
                 AND pending_start.id <= commands.id
             )
           )`
        : "";
      for (;;) {
        const row = this
          .stmt(
            `SELECT * FROM commands WHERE status = 'queued' AND next_attempt_at <= ?
             ${blockedRuntimeStartClause}
             AND NOT (bee_id IN (SELECT value FROM json_each(?)) AND verb IN ('stop','archive','delete','spawn','send_wake','revive','reconnect_tools'))
             AND NOT (verb = 'reconnect_tools' AND EXISTS (
               SELECT 1 FROM runtimes r WHERE r.bee_id = commands.bee_id
               AND r.generation = commands.target_generation AND r.state IN ('booting','running')
             ))
             AND NOT (verb = 'reconnect_tools' AND EXISTS (SELECT 1 FROM commands previous
               WHERE previous.bee_id = commands.bee_id AND previous.verb = 'reconnect_tools'
               AND previous.status = 'running'))

             AND NOT (verb IN ('spawn','send_wake','revive') AND EXISTS (
               SELECT 1 FROM thread_operations t WHERE t.successor_bee_id = commands.bee_id
               AND t.phase NOT IN ('starting','ready')
             ))
             AND NOT (verb = 'archive' AND EXISTS (
               SELECT 1 FROM thread_operations t WHERE t.successor_bee_id = commands.bee_id
               AND t.phase != 'ready'
             ))
             AND NOT (verb = 'stop' AND json_type(args, '$.replacementArgs') IS NOT NULL
               AND EXISTS (SELECT 1 FROM runtimes r WHERE r.bee_id = commands.bee_id
                 AND r.generation = commands.target_generation AND r.state IN ('booting', 'running')))
             AND NOT (verb = 'stop' AND json_extract(args, '$.waitForIdle') IS 1
               AND EXISTS (SELECT 1 FROM runtimes r WHERE r.bee_id = commands.bee_id
                 AND r.generation = commands.target_generation AND r.state IN ('booting', 'running')))
             AND NOT (verb = 'stop' AND json_extract(args, '$.waitForTurnEnd') IS 1
               AND EXISTS (SELECT 1 FROM runtimes r WHERE r.bee_id = commands.bee_id
                 AND r.generation = commands.target_generation AND r.state != 'stopped')
               AND (EXISTS (SELECT 1 FROM bees b WHERE b.id = commands.bee_id
                   AND json_extract(b.last_turn_trigger, '$.generation') = commands.target_generation
                   AND json_extract(b.last_turn_trigger, '$.endedAt') IS NULL
                   AND b.last_turn_trigger IS NOT NULL)
                 OR EXISTS (SELECT 1 FROM delivery_confirmation_intents i WHERE i.bee_id = commands.bee_id
                   AND json_extract(i.row_json, '$.generation') = commands.target_generation
                   AND (json_extract(i.row_json, '$.state') = 'awaiting_confirmation'
                     OR json_extract(i.row_json, '$.reason') = 'unknown'))))
             AND NOT (
               verb IN ('spawn', 'send_wake')
               AND EXISTS (
                 SELECT 1 FROM bees b
                 JOIN bee_moves m ON m.id = b.active_move_id
                 WHERE b.id = commands.bee_id
                   AND m.phase IN ('stopping', 'placing')
               )
             )
             AND NOT (
               verb = 'revive'
               AND EXISTS (
                 SELECT 1 FROM bees b
                 JOIN bee_moves m ON m.id = b.active_move_id
                 WHERE b.id = commands.bee_id
                   AND (m.phase != 'starting' OR commands.idempotency_key IS NULL OR commands.idempotency_key != m.revive_command_key)
               )
             )
             AND NOT (
               verb IN ('spawn', 'send_wake')
               AND EXISTS (
                 SELECT 1 FROM bees b
                 JOIN bee_handoffs h ON h.id = b.active_handoff_id
                 WHERE b.id = commands.bee_id
                   AND h.phase IN ('stopping', 'summarizing')
               )
             )
             AND NOT (
               verb = 'revive'
               AND EXISTS (
                 SELECT 1 FROM bees b
                 JOIN bee_handoffs h ON h.id = b.active_handoff_id
                 WHERE b.id = commands.bee_id
                   AND (h.phase != 'starting' OR commands.idempotency_key IS NULL OR commands.idempotency_key != h.revive_command_key)
               )
             )
             ORDER BY id LIMIT 1`,
          )
          .get(this.now(), ...(blockedRuntimeStartBeeIds.length > 0 ? [JSON.stringify(blockedRuntimeStartBeeIds)] : []), JSON.stringify(blockedIdentityBeeIds)) as Row | undefined;
        if (!row) return null;
        const command = mapCommand(row);
        if (!this.executionLedger.commandAllowed(command.id)) continue;
        if (
          (command.verb === "stop" || command.verb === "archive" || command.verb === "delete" || command.verb === "revive")
        ) {
          const bee = this.getBee(command.beeId);
          const move = bee?.activeMoveId ? this.getBeeMove(bee.activeMoveId) : null;
          if (move && command.idempotencyKey !== move.stopCommandKey && command.idempotencyKey !== move.reviveCommandKey) {
            if (command.enqueuedAt >= move.createdAt && this.lifecycleCommandSupersedesMove(command.verb, command.args, command.idempotencyKey)) {
              this.applySupersedeBeeMove(move.id, {
                stage: command.verb === "stop" ? "stop" : "validate",
                code: "superseded",
                detail: `operator ${command.verb}`,
              });
              this.rearmWakeIfFencedMail(command.beeId);
            } else if (command.verb === "revive" || command.args.thenRevive === true) {
              const at = this.now();
              this.db.prepare("UPDATE commands SET status = 'done', finished_at = ? WHERE id = ?").run(at, command.id);
              this.audit("command.moot", command.beeId, {
                commandId: command.id,
                verb: command.verb,
                targetGeneration: command.targetGeneration,
                currentGeneration: this.currentRuntime(command.beeId)?.generation ?? 0,
                finishedAt: at,
                reason: "stale_before_move",
              });
              continue;
            }
          }
          const handoff = bee?.activeHandoffId ? this.getBeeHandoff(bee.activeHandoffId) : null;
          if (handoff && command.idempotencyKey !== handoff.stopCommandKey && command.idempotencyKey !== handoff.reviveCommandKey) {
            if (command.enqueuedAt >= handoff.createdAt && this.lifecycleCommandSupersedesMove(command.verb, command.args, command.idempotencyKey)) {
              this.applySupersedeBeeHandoff(handoff.id, {
                stage: command.verb === "stop" ? "stop" : "validate",
                code: "superseded",
                detail: `operator ${command.verb}`,
              });
              this.rearmWakeIfFencedMail(command.beeId);
            } else if (command.verb === "revive" || command.args.thenRevive === true) {
              const at = this.now();
              this.db.prepare("UPDATE commands SET status = 'done', finished_at = ? WHERE id = ?").run(at, command.id);
              this.audit("command.moot", command.beeId, {
                commandId: command.id,
                verb: command.verb,
                targetGeneration: command.targetGeneration,
                currentGeneration: this.currentRuntime(command.beeId)?.generation ?? 0,
                finishedAt: at,
                reason: "stale_before_handoff",
              });
              continue;
            }
          }
        }
        if (command.targetGeneration != null) {
          const current = this.currentRuntime(command.beeId);
          const currentGeneration = current?.generation ?? 0;
          if (currentGeneration !== command.targetGeneration) {
            if (command.verb === "reconnect_tools") {
              this.setReconnectResult(command.id, { outcome: "stale_generation", threadId: null, targets: [], modelTools: "not_refreshed" }, null);
            }
            const at = this.now();
            this.db
              .prepare("UPDATE commands SET status = 'done', finished_at = ? WHERE id = ?")
              .run(at, command.id);
            this.audit("command.moot", command.beeId, {
              commandId: command.id,
              verb: command.verb,
              targetGeneration: command.targetGeneration,
              currentGeneration,
              finishedAt: at,
            });
            continue;
          }
          if (command.verb === "stop" && current?.state === "stopped" && command.args.replacementArgs === undefined) {
            const at = this.now();
            this.db
              .prepare("UPDATE commands SET status = 'done', finished_at = ? WHERE id = ?")
              .run(at, command.id);
            this.audit("command.moot", command.beeId, {
              commandId: command.id,
              verb: command.verb,
              targetGeneration: command.targetGeneration,
              currentGeneration,
              finishedAt: at,
              reason: "already_stopped",
            });
            continue;
          }
          // A model change that waited for idle outlived its runtime: an
          // operator stop, crash, or clean exit ended it first. Keep the args
          // for the next runtime, but never restart a runtime someone else
          // ended. System stops and machine restarts still restart: they are
          // this change's own stop replayed after a daemon interruption.
          if (
            command.verb === "stop" && current?.state === "stopped" && command.args.replacementArgs !== undefined &&
            current.exitCause !== "stopped_by_system" && current.exitCause !== "machine_restart"
          ) {
            if (command.args.argsApplied !== true) {
              this.applyArgs(command.beeId, normalizeBeeArgs(command.args.replacementArgs, "claimNextCommand"));
            }
            this.mootModelChange(command, "runtime_ended_before_restart");
            continue;
          }
        }
        this.stmt("UPDATE commands SET status = 'running' WHERE id = ?").run(command.id);
        this.audit("command.claimed", command.beeId, { commandId: command.id });
        return { ...command, status: "running" };
      }
    });
  }

  holdIdentityCommand(id: number): void {
    this.tx(() => {
      const command = this.getCommand(id);
      if (!command || command.status !== "running") return;
      this.db.prepare("UPDATE commands SET status='queued',next_attempt_at=? WHERE id=? AND status='running'").run(this.now() + 1000, id);
      this.audit("command.identity_pending", command.beeId, {commandId: id, message: "stop pending process identity proof"});
    });
  }

  deferBootHangStop(id: number, nextAttemptAt: number): void {
    this.tx(() => {
      const command = this.getCommand(id);
      if (!command || command.status !== "running" || command.verb !== "stop" || command.args.cause !== "stopped_by_system" || command.args.reason !== "hang_policy" || !Number.isFinite(nextAttemptAt) || nextAttemptAt <= this.now()) throw new CommandProtocolError("not a deferrable boot-hang stop");
      this.db.prepare("UPDATE commands SET status='queued',next_attempt_at=? WHERE id=?").run(nextAttemptAt, id);
      this.audit("command.boot_hang_deferred", command.beeId, {commandId: id, generation: command.targetGeneration, nextAttemptAt});
    });
  }

  deferIdleStop(id: number, nextAttemptAt: number, reason: string): void {
    this.tx(() => {
      const command = this.getCommand(id);
      if (
        !command ||
        command.status !== "running" ||
        command.verb !== "stop" ||
        command.args.cause !== "stopped_by_system" ||
        command.args.waitForIdle !== true ||
        !Number.isFinite(nextAttemptAt) ||
        nextAttemptAt <= this.now()
      ) {
        throw new CommandProtocolError("not a deferrable wait-for-idle stop");
      }
      this.db.prepare("UPDATE commands SET status = 'queued', next_attempt_at = ? WHERE id = ?").run(nextAttemptAt, id);
      this.audit("command.requeued", command.beeId, {
        commandId: id,
        attempts: command.attempts,
        nextAttemptAt,
        cause: reason,
        detail: null,
      });
    });
  }

  skipBootHangStop(id: number): void {
    this.tx(() => {
      const command = this.getCommand(id);
      if (!command || command.status !== "running" || command.verb !== "stop" || command.args.cause !== "stopped_by_system" || command.args.reason !== "hang_policy") throw new CommandProtocolError("not a running boot-hang stop");
      this.db.prepare("UPDATE commands SET args=? WHERE id=?").run(JSON.stringify({...command.args, hangPolicySkipped: true}), id);
      this.audit("command.moot", command.beeId, {commandId: id, generation: command.targetGeneration, reason: "runtime_ready"});
      this.completeCommand(id);
    });
  }

  /** Reconnect owns a typed receipt; it never turns a tool-control failure into runtime failure. */
  setReconnectTargets(id: number, targets: string[]): void {
    this.tx(() => {
      const command = this.getCommand(id);
      if (!command || command.verb !== "reconnect_tools" || command.status !== "running") throw new CoreError("not a running reconnect command");
      if (JSON.stringify(command.args.reconnectTargets) === JSON.stringify(targets)) return;
      const args = { ...command.args, reconnectTargets: targets };
      this.db.prepare("UPDATE commands SET args = ? WHERE id = ?").run(JSON.stringify(args), id);
      this.audit("command.reconnect_result", command.beeId, { commandId: id, args });
    });
  }

  setReconnectResult(id: number, receipt: ReconnectToolsReceipt | null, error: ReconnectToolsError | null): void {
    this.tx(() => {
      const command = this.getCommand(id);
      if (!command || command.verb !== "reconnect_tools") throw new CoreError("not a reconnect command");
      const args = { ...command.args, reconnectResult: { receipt, error } };
      this.db.prepare("UPDATE commands SET args = ? WHERE id = ?").run(JSON.stringify(args), id);
      this.audit("command.reconnect_result", command.beeId, { commandId: id, args });
    });
  }

  settleReconnect(id: number, receipt: ReconnectToolsReceipt | null, error: ReconnectToolsError | null): void {
    this.tx(() => {
      const command = this.getCommand(id);
      if (!command || command.status !== "running") return;
      if (this.currentRuntime(command.beeId)?.generation !== command.targetGeneration) {
        receipt = { outcome: "stale_generation", threadId: null, targets: [], modelTools: "not_refreshed" };
        error = null;
      } else if (receipt?.outcome === "reloaded") {
        receipt = { ...receipt, targets: (command.args.reconnectTargets as string[] | undefined) ?? receipt.targets };
      }
      this.setReconnectResult(id, receipt, error);
      if (!error) { this.completeCommand(id); return; }
      const at = this.now();
      this.db.prepare("UPDATE commands SET status = 'failed', finished_at = ?, failure_cause = 'resource_blocked' WHERE id = ?").run(at, id);
      this.audit("command.failed", command.beeId, { commandId: id, attempts: command.attempts, finishedAt: at, failureCause: "resource_blocked" });
    });
  }

  deferReconnect(id: number): void {
    this.tx(() => {
      const command = this.getCommand(id);
      if (!command || command.status !== "running") return;
      const attempts = command.attempts + 1;
      if (attempts >= this.maxAttempts) {
        this.settleReconnect(id, null, { code: "reconnect_not_ready", message: "Runtime control did not become ready after bounded retries" });
        return;
      }
      const nextAttemptAt = this.now() + 1000 * 2 ** command.attempts;
      this.db.prepare("UPDATE commands SET status = 'queued', attempts = ?, next_attempt_at = ? WHERE id = ?").run(attempts, nextAttemptAt, id);
      this.audit("command.requeued", command.beeId, { commandId: id, attempts, nextAttemptAt });
    });
  }

  hasPendingReconnect(beeId: string, generation: number): boolean {
    return this.stmt("SELECT 1 FROM commands WHERE bee_id = ? AND target_generation = ? AND verb = 'reconnect_tools' AND status IN ('queued','running') LIMIT 1").get(beeId, generation) !== undefined;
  }

  /** Settle a claimed command as done. Re-completing a settled command is a recorded no-op. */
  completeCommand(id: number): { applied: boolean } {
    return this.tx(() => {
      const command = this.getCommand(id);
      if (!command) throw new CoreError(`command not found: ${id}`);
      if (command.status === "done") {
        this.audit("command.complete_noop", command.beeId, { commandId: id });
        return { applied: false };
      }
      if (command.status !== "running") {
        throw new CommandProtocolError(`command ${id} is ${command.status}; claim before completing`);
      }
      const at = this.now();
      this.stmt("UPDATE commands SET status = 'done', finished_at = ? WHERE id = ?").run(at, id);
      this.audit("command.completed", command.beeId, { commandId: id, finishedAt: at });
      return { applied: true };
    });
  }

  /**
   * B5 — report a (real-world-boundary) execution failure: retries with exponential
   * backoff until maxAttempts, then settles `failed` with a closed-list failure_cause
   * and sets the corresponding bee flag. No unbounded background repair.
   */
  reportCommandFailure(
    id: number,
    cause: string,
    detail?: string,
    opts: { retryable?: boolean; error?: LoginFlowError } = {},
  ): { status: "queued" | "failed"; attempts: number; nextAttemptAt: number | null } {
    if (!(FLAGS as readonly string[]).includes(cause)) throw new UnknownFailureCauseError(cause);
    return this.tx(() => {
      const command = this.getCommand(id);
      if (!command) throw new CoreError(`command not found: ${id}`);
      if (command.status !== "running") {
        throw new CommandProtocolError(`command ${id} is ${command.status}; claim before reporting failure`);
      }
      const attempts = command.attempts + 1;
      const at = this.now();
      if (attempts >= this.maxAttempts || opts.retryable === false) {
        this.db
          .prepare("UPDATE commands SET status = 'failed', attempts = ?, finished_at = ?, failure_cause = ? WHERE id = ?")
          .run(attempts, at, cause, id);
        this.audit("command.failed", command.beeId, {
          commandId: id,
          attempts,
          finishedAt: at,
          failureCause: cause,
        });
        // Exhausted retries land in a §4.2 flag, visibly.
        if (this.getBee(command.beeId)) {
          this.applySetFlag(
            command.beeId,
            cause as FailureCause,
            detail ?? `${command.verb} failed after ${attempts} attempts: ${cause}`,
            null,
            opts.error ?? null,
          );
        }
        return { status: "failed" as const, attempts, nextAttemptAt: null };
      }
      const nextAttemptAt = at + this.backoffBaseMs * 2 ** (attempts - 1);
      this.db
        .prepare("UPDATE commands SET status = 'queued', attempts = ?, next_attempt_at = ? WHERE id = ?")
        .run(attempts, nextAttemptAt, id);
      this.audit("command.requeued", command.beeId, {
        commandId: id,
        attempts,
        nextAttemptAt,
        cause,
        detail: detail ?? null,
        ...(opts.error ? { error: opts.error } : {}),
      });
      return { status: "queued" as const, attempts, nextAttemptAt };
    });
  }

  // -------------------------------------------------------------------------
  // Spec 06 §4.2 — RPC mutation idempotency records
  // -------------------------------------------------------------------------

  /**
   * Run several store writes in ONE transaction (nested calls join it). Used
   * by the daemon to make a keyed RPC mutation — lookup, the mutation itself,
   * and the result record — atomic, so a crash can never leave the mutation
   * applied but unrecorded (which would let a replay double-execute).
   */
  transact<T>(fn: () => T): T {
    return this.tx(fn);
  }

  /**
   * Whether a (possibly nested) transaction is open on this connection.
   * Same-connection reads inside an open transaction see uncommitted state;
   * callers that must act only on committed facts (the daemon's dedup
   * pruning) check this and defer instead.
   */
  get inTransaction(): boolean {
    return this.txDepth > 0;
  }

  get rpcIdempotencyRedactionReceipt(): RpcIdempotencyRedactionReceipt | null {
    return this.rpcIdempotencyRedaction === null ? null : { ...this.rpcIdempotencyRedaction };
  }

  afterCommit(callback: () => void): void {
    if (this.inTransaction) this.commitCallbacks.push(callback);
    else queueMicrotask(callback);
  }

  holdExecutionCommand(id: number, code: string): void {
    this.tx(() => {
      const command = this.getCommand(id); if (!command || command.status !== "running") return;
      const args = { ...command.args, executionHold: code };
      this.db.prepare("UPDATE commands SET status='queued',args=? WHERE id=?").run(JSON.stringify(args),id);
      if (command.args.executionHold !== code) this.audit("rpc.execution.command_held",command.beeId,{commandId:id,code});
    });
  }

  beginFencedSpawn(value: unknown, uid: number) {
    const request = executionRequest(value);
    if (request.verb !== "spawn" || String(request.args.substrate ?? "hsr") !== "hsr") throw new ExecutionFenceError("rpc_execution_fence_unsupported", "Fenced spawn requires HSR; Cell preparation is NOT_COVERED pending descendant containment");
    const outcome = this.tx(() => {
      this.executionLedger.requireCoordinator(request.executionFence.issuerId, uid);
      let prior;
      try { prior = this.executionLedger.prepare(request); }
      catch (error) {
        if (!(error instanceof ExecutionFenceError) || error.code !== "rpc_execution_stale") throw error;
        return { refused: this.executionLedger.refusedAdmission(request) };
      }
      if (prior) return { request, receipt: prior, fresh: false };
      if (this.lookupRpcResult(request.idempotencyKey) || this.getCommandByIdempotencyKey(request.idempotencyKey)) throw new ExecutionFenceError("rpc_execution_history_unknown", "Spawn key has unknown prior admission");
      const receipt = this.executionLedger.beginSpawn(request);
      this.executionStarts.bindBee({ ...request.executionFence, digestVersion: request.digestVersion, verb: request.verb, resource: request.resource, requestDigest: request.requestDigest, idempotencyKey: request.idempotencyKey });
      return { request, receipt, fresh: true };
    });
    if (outcome.refused) throw new ExecutionFenceError("rpc_execution_stale", "Execution claim is stale; this invocation added zero effects", { executionReceipt: outcome.refused });
    return { request: outcome.request!, receipt: outcome.receipt!, fresh: outcome.fresh! };
  }

  checkSpawnPreparation(request: ExecutionRequest, operation: string): void {
    this.tx(() => {
      const claim = this.executionStarts.bee(request.resource.beeId);
      if (!claim || claim.idempotencyKey !== request.idempotencyKey) throw new ExecutionFenceError("rpc_execution_history_unknown", "Spawn preparation lacks its durable origin");
      const receipt = this.executionLedger.prepare(request);
      if (!receipt || receipt.status !== "preparing") throw new ExecutionFenceError("rpc_execution_history_unknown", "Spawn preparation is not active");
      this.executionLedger.validateCurrent(claim);
      this.audit("rpc.execution.spawn_preparation_checked", request.resource.beeId, { idempotencyKey: request.idempotencyKey, operation });
    });
  }

  admitFencedSpawn<T extends { commandId: number | null }>(request: ExecutionRequest, effect: () => T): T {
    return this.tx(() => {
      this.checkSpawnPreparation(request, "admission");
      const previous = this.executionKey; this.executionKey = request.idempotencyKey;
      try {
        const result = effect();
        if (result.commandId === null) throw new ExecutionFenceError("rpc_execution_fence_unsupported","Fenced spawn requires a runtime command");
        this.recordRpcResult(request.idempotencyKey, "spawn", result.commandId, result);
        this.executionLedger.admitSpawn(request, result.commandId, result);
        return result;
      } finally { this.executionKey = previous; }
    });
  }

  markSpawnUnknown(key: string): void { this.tx(() => this.executionLedger.spawnUnknown(key)); }

  prepareExecutionStart(beeId: string, generation: number): ExecutionStart | null {
    return this.tx(() => this.executionStarts.prepare(beeId, generation));
  }

  runtimeIdentityUnresolvedSince(beeId: string, generation: number): number {
    return this.tx(() => {
      const row = this.db.prepare("SELECT ts,payload FROM audit WHERE bee_id=? AND kind='runtime.identity_unresolved' ORDER BY seq DESC LIMIT 1").get(beeId);
      if (row) { try { const value = JSON.parse(String(row.payload)); if (value.generation === generation && Number.isFinite(Number(row.ts))) return Number(row.ts); } catch {} }
      const now = this.now(); this.audit("runtime.identity_unresolved", beeId, {generation, count: 1}, now); return now;
    });
  }

  runtimeProcessIdentity(beeId: string, generation: number) { return readRuntimeProcessIdentity(this.db, beeId, generation); }

  runtimePendingStartBoundAt(beeId: string, generation: number): number | null {
    const cached = this.inTransaction ? undefined : this.pendingStartBoundAtCache.get(beeId);
    if (cached?.generation === generation) return cached.at;
    const row = this.stmt("SELECT ts FROM audit WHERE bee_id=? AND kind='runtime.pending_start_bound' AND json_extract(payload,'$.generation')=? ORDER BY seq DESC LIMIT 1").get(beeId, generation);
    const at = row ? Number(row.ts) : null;
    if (!this.inTransaction) this.pendingStartBoundAtCache.set(beeId, {generation, at});
    return at;
  }

  retireTmuxSubstrate(): Array<{beeId: string; generation: number | null; pid: number | null}> {
    return this.tx(() => {
      const retired: Array<{beeId: string; generation: number | null; pid: number | null}> = [];
      for (const row of this.db.prepare("SELECT id FROM bees WHERE substrate = 'tmux' ORDER BY id").all() as Array<{id: string}>) {
        const rt = this.currentRuntime(row.id);
        if (rt && rt.state !== "stopped") {
          this.db.prepare("UPDATE runtimes SET state = 'stopped', exit_cause = 'stopped_by_system', updated_at = ? WHERE bee_id = ? AND generation = ?").run(this.now(), row.id, rt.generation);
          this.pauseMultilineDeliveryBee(row.id);
          const updated = this.db.prepare("SELECT * FROM runtimes WHERE bee_id = ? AND generation = ?").get(row.id, rt.generation) as Row;
          this.audit("runtime.updated", row.id, { runtime: mapRuntime(updated), exitDetail: "tmux_retired" });
        }
        const before = this.mustGetBee(row.id);
        this.db.prepare("UPDATE bees SET substrate = 'hsr' WHERE id = ?").run(row.id);
        this.audit("bee.placement", row.id, { beeId: row.id, placementVersion: before.placementVersion, cwd: before.cwd, previousCwd: before.cwd, substrate: "hsr", previousSubstrate: "tmux", cellId: before.cellId });
        retired.push({ beeId: row.id, generation: rt && rt.state !== "stopped" ? rt.generation : null, pid: rt && rt.state !== "stopped" ? rt.pid ?? null : null });
      }
      this.db.prepare("UPDATE templates SET substrate = 'hsr' WHERE substrate = 'tmux'").run();
      return retired;
    });
  }

  runtimeIdentityHooks(): RuntimeIdentityHooks {
    return {
      read: (beeId, generation) => this.runtimeProcessIdentity(beeId, generation),
      pendingStartBoundAt: (beeId, generation) => this.runtimePendingStartBoundAt(beeId, generation),
      readinessSessionId: (beeId, generation) => {
        const row = this.stmt("SELECT json_extract(payload,'$.threadId') AS thread_id FROM audit WHERE bee_id=? AND kind='runtime.readiness_recovered' AND json_extract(payload,'$.generation')=? ORDER BY seq DESC LIMIT 1").get(beeId, generation);
        return typeof row?.thread_id === "string" ? row.thread_id : null;
      },
      recordReadinessRecovery: (beeId, generation, identity, evidence) => this.tx(() => {
        const rt = this.currentRuntime(beeId), binding = this.runtimeProcessIdentity(beeId, generation);
        if (!rt || rt.generation !== generation || rt.state !== "booting" || binding.kind !== "bound" || binding.identity.pid !== identity.pid || binding.identity.birth !== identity.birth || binding.identity.bootId !== identity.bootId || this.runtimePendingStartBoundAt(beeId, generation) === null) return false;
        if (!this.stmt("SELECT 1 FROM audit WHERE bee_id=? AND kind='runtime.readiness_recovered' AND json_extract(payload,'$.generation')=? LIMIT 1").get(beeId, generation)) this.audit("runtime.readiness_recovered", beeId, {generation, ...evidence});
        return true;
      }),
      claimReadinessRecovery: (beeId, generation, identity, requestId) => this.tx(() => {
        const rt = this.currentRuntime(beeId), binding = this.runtimeProcessIdentity(beeId, generation);
        if (!rt || rt.generation !== generation || rt.state !== "booting" || binding.kind !== "bound" || binding.identity.pid !== identity.pid || binding.identity.birth !== identity.birth || binding.identity.bootId !== identity.bootId || this.runtimePendingStartBoundAt(beeId, generation) === null) return false;
        if (!/^hive-readiness-[a-f0-9-]+$/.test(requestId)) return false;
        if (this.stmt("SELECT 1 FROM audit WHERE bee_id=? AND kind='runtime.readiness_recovery_claimed' AND json_extract(payload,'$.generation')=? LIMIT 1").get(beeId, generation)) return false;
        this.audit("runtime.readiness_recovery_claimed", beeId, {generation, requestId});
        return true;
      }),
      bindPendingStart: (beeId, generation, stamp, identity) => this.tx(() => {
        if (!processIdentityValue(identity)) return false;
        const current = this.currentRuntime(beeId);
        if (!current || current.generation !== generation || current.state === "stopped" || current.pid !== identity.pid || current.pidStartedAt !== stamp) return false;
        const binding = this.runtimeProcessIdentity(beeId, generation);
        if (binding.kind !== "unavailable" || binding.reason !== "pending-new-start") return false;
        const changed = this.db.prepare("UPDATE runtimes SET process_identity=? WHERE bee_id=? AND generation=? AND pid=? AND pid_started_at=? AND state!='stopped' AND process_identity=?").run(JSON.stringify(identity), beeId, generation, identity.pid, stamp, '{"kind":"pending-new-start"}');
        if (Number(changed.changes) !== 1) return false;
        this.pendingStartBoundAtCache.delete(beeId);
        this.audit("runtime.pending_start_bound", beeId, {generation, proof: "authenticated-host-generation", count: 1});
        return true;
      }),
      bindLegacy: (beeId, generation, stamp, identity, proof) => this.tx(() => {
        if (!processIdentityValue(identity) || proof !== "authenticated-host-generation") return false;
        const current = this.currentRuntime(beeId);
        if (!current || current.generation !== generation || current.state === "stopped" || current.pid !== identity.pid || current.pidStartedAt !== stamp) return false;
        if (this.runtimeProcessIdentity(beeId, generation).kind !== "legacy") return false;
        const changed = this.db.prepare("UPDATE runtimes SET process_identity=? WHERE bee_id=? AND generation=? AND pid=? AND pid_started_at=? AND process_identity IS NULL").run(JSON.stringify(identity), beeId, generation, identity.pid, stamp);
        if (Number(changed.changes) !== 1) return false;
        this.audit("legacy_birth_bound", null, {count: 1});
        return true;
      }),
    };
  }

  executionOrigin(beeId: string) { return this.executionStarts.bee(beeId); }
  existingExecutionStart(beeId: string, generation: number) { return this.executionStarts.existing(beeId,generation); }
  executionStartHost(start: ExecutionStart) { return this.executionStarts.host(start); }

  executionRuntimeHooks(): ExecutionRuntimeHooks {
    return {
      check: (start, operation) => this.tx(() => this.executionStarts.check(start, operation)),
      begin: (start, operation) => this.tx(() => this.executionStarts.begin(start, operation)),
      finish: (start, lease, quiescent) => this.tx(() => this.executionStarts.finish(start, lease, quiescent)),
      dispatch: start => this.tx(() => this.executionStarts.dispatch(start)),
      bindAndRelease: (start, host) => this.tx(() => {
        this.executionStarts.bindAndRelease(start, host);
        if (!this.recordRuntimeProc(start.beeId, start.runtimeGeneration, { pid: host.pid, pidStartedAt: this.now() }).applied) throw new ExecutionFenceError("rpc_execution_history_unknown", "Host release requires its current durable runtime identity");
      }),
      started: (start, host, agent) => this.tx(() => this.executionStarts.started(start, host, agent)),
      hostExited: (start, host) => this.tx(() => this.executionStarts.hostExited(start, host)),
    };
  }

  registerExecutionCoordinator(issuerId: unknown, uid: number) {
    return this.tx(() => this.executionLedger.register(issuerId, uid));
  }

  compareAndSetExecutionClaim(params: unknown, uid: number) {
    return this.tx(() => this.executionLedger.compareAndSet(params, uid));
  }

  executeWithFence(value: unknown, uid: number, effect: (request: ExecutionRequest) => { commandId: number | null; result: unknown }) {
    const request = executionRequest(value);
    if (request.verb === "spawn") throw new ExecutionFenceError("rpc_execution_fence_unsupported", "Spawn requires its durable preparation and host-start admission path");
    const outcome = this.tx(() => {
      this.executionLedger.requireCoordinator(request.executionFence.issuerId, uid);
      let prior;
      try { prior = this.executionLedger.prepare(request); }
      catch (error) {
        if (!(error instanceof ExecutionFenceError) || error.code !== "rpc_execution_stale") throw error;
        return { refused: this.executionLedger.refusedAdmission(request) };
      }
      if (prior) return { receipt: prior };
      const hit = this.lookupRpcResult(request.idempotencyKey);
      if (hit || this.getCommandByIdempotencyKey(request.idempotencyKey)) throw new ExecutionFenceError("rpc_execution_history_unknown", "Key has an admission without an execution binding; hold the effect");
      const previous = this.executionKey;
      this.executionKey = request.idempotencyKey;
      try {
        const result = effect(request);
        this.recordRpcResult(request.idempotencyKey, request.verb, result.commandId, result.result);
        return { receipt: this.executionLedger.record(request, result.commandId, result.result) };
      } finally { this.executionKey = previous; }
    });
    if (outcome.refused) throw new ExecutionFenceError("rpc_execution_stale", "Execution claim is stale; this invocation added zero effects", { executionReceipt: outcome.refused });
    return outcome.receipt!;
  }

  resolveExecution(value: unknown, uid: number) {
    const request = executionRequest(value);
    return this.tx(() => {
      this.executionLedger.requireCoordinator(request.executionFence.issuerId, uid);
      const receipt = this.executionLedger.observation(request);
      if (receipt) return { ...this.effectCoverage(), admissionReceipt: this.lookupRpcResult(request.idempotencyKey), executionReceipt: receipt };
      const observation = this.effectLedger.observe(request.idempotencyKey, request.verb);
      if (observation.status === "committed") throw new ExecutionFenceError("rpc_execution_history_unknown", "Admission has no execution receipt; hold the effect");
      return observation;
    });
  }

  executeArchiveCommand(id: number): boolean {
    return this.tx(() => {
      const command = this.getCommand(id);
      if (!command || command.verb !== "archive" || command.status !== "running") throw new ExecutionFenceError("rpc_execution_stale", "Archive command is not running");
      if (!this.executionLedger.commandAllowed(id)) return false;
      const bee = this.mustGetBee(command.beeId);
      if (bee.lifecycle === "active") this.archiveBee(bee.id, id);
      this.executionLedger.completed(id);
      return true;
    });
  }

  effectCoverage() { return this.effectLedger.status(); }

  resolveEffect(key: string, verb: EffectVerb, inFlight = false): EffectResolution {
    return this.tx(() => {
      const seen = this.db.prepare("SELECT verb FROM rpc_idempotency WHERE key=?").get(key);
      const command = this.getCommandByIdempotencyKey(key);
      if (seen && seen.verb !== verb || command && command.verb !== verb) throw new EffectKeyError("idempotency_conflict", "Key belongs to another verb");
      const result = this.effectLedger.resolve(key, verb, inFlight, command !== null);
      if (result.status === "committed" && result.receipt.commandId !== null) {
        const command = this.getCommand(result.receipt.commandId);
        if (command) return { ...result, commandStatus: command.status };
      }
      return result;
    });
  }

  lookupRpcResult(key: string): RpcIdempotencyRecord | null {
    const effect = this.effectLedger.lookup(key);
    if (effect) return effect;
    const row = this.db
      .prepare("SELECT * FROM rpc_idempotency WHERE key = ?")
      .get(key) as Row | undefined;
    if (!row) return null;
    return {
      key: row.key as string,
      verb: row.verb as string,
      commandId: row.command_id == null ? null : Number(row.command_id),
      result: JSON.parse(row.result as string) as unknown,
      createdAt: Number(row.created_at),
    };
  }

  /**
   * Record a keyed RPC mutation's result. Retention: the newest
   * maxRpcIdempotencyRows records are kept; the oldest beyond that are
   * evicted here (bounded queue — same philosophy as B5). NOT audited and NOT
   * in StateDump: dedup records are infrastructure, like meta.
   */
  recordRpcResult(key: string, verb: string, commandId: number | null, result: unknown): void {
    this.tx(() => {
      if (this.executionKey !== key) this.executionLedger.assertLegacyKey(key);
      this.effectLedger.lookup(key, verb);
      this.effectLedger.record({ key, verb, commandId, result, createdAt: this.now() });
      this.db
        .prepare("INSERT INTO rpc_idempotency(key, verb, command_id, result, created_at) VALUES(?, ?, ?, ?, ?)")
        .run(key, verb, commandId, JSON.stringify(result ?? null), this.now());
      const count = Number(
        (this.stmt("SELECT COUNT(*) AS n FROM rpc_idempotency").get() as Row).n,
      );
      const excess = count - this.maxRpcIdempotencyRows;
      if (excess > 0) {
        this.db
          .prepare(
            "DELETE FROM rpc_idempotency WHERE key IN (SELECT key FROM rpc_idempotency ORDER BY created_at, rowid LIMIT ?)",
          )
          .run(excess);
      }
    });
  }

  // -------------------------------------------------------------------------
  // B7 — boot reconciliation
  // -------------------------------------------------------------------------

  /**
   * The single boot entry point: every runtime in booting/running/idle whose
   * (pid, pid_started_at) is not in livePids becomes stopped(machine_restart).
   * A reboot produces ZERO failed states. Surviving runtimes are re-adopted.
   */
  reconcileAtBoot(livePids: LivePid[], unresolved: ReadonlyArray<{beeId: string; generation: number}> = []): ReconcileResult {
    return this.tx(() => {
      const live = new Set(livePids.map((p) => `${p.pid}:${p.startedAt}`));
      const unresolvedKeys = new Set(unresolved.map(value => `${value.beeId}:${value.generation}`));
      const rows = this.db
        .prepare("SELECT * FROM runtimes WHERE state != 'stopped' ORDER BY bee_id, generation")
        .all() as Row[];
      const stopped: ReconcileResult["stopped"] = [];
      const adopted: ReconcileResult["adopted"] = [];
      for (const raw of rows) {
        const rt = mapRuntime(raw);
        const alive =
          rt.pid != null && rt.pidStartedAt != null && live.has(`${rt.pid}:${rt.pidStartedAt}`);
        if (alive) {
          adopted.push({ beeId: rt.beeId, generation: rt.generation, pid: rt.pid as number });
          continue;
        }
        if (unresolvedKeys.has(`${rt.beeId}:${rt.generation}`)) continue;
        const at = this.now();
        this.db
          .prepare(
            `UPDATE runtimes SET state = 'stopped', exit_cause = 'machine_restart', updated_at = ?
             WHERE bee_id = ? AND generation = ?`,
          )
          .run(at, rt.beeId, rt.generation);
        this.pauseMultilineDeliveryBee(rt.beeId);
        const updated = this.db
          .prepare("SELECT * FROM runtimes WHERE bee_id = ? AND generation = ?")
          .get(rt.beeId, rt.generation) as Row;
        this.audit("runtime.updated", rt.beeId, { runtime: mapRuntime(updated) });
        stopped.push({ beeId: rt.beeId, generation: rt.generation });
      }
      this.audit("boot.reconciled", null, {
        stopped,
        adopted,
        requeuedCommandIds: this.bootRequeuedCommandIds,
      });
      return { stopped, adopted, requeuedCommandIds: this.bootRequeuedCommandIds };
    });
  }

  // -------------------------------------------------------------------------
  // B8 — derived reads (the ONLY place these questions are answered)
  // -------------------------------------------------------------------------

  private readDaemonLiveRuntimes(beeIds: readonly string[] | null): DaemonLiveRuntime[] {
    const select = `SELECT runtime.bee_id,
              runtime.generation,
              runtime.state,
              runtime.started_at,
              runtime.updated_at,
              runtime.boot_evidence
       FROM runtimes AS runtime
       WHERE runtime.state != 'stopped'`;
    const latest = `AND runtime.generation = (
           SELECT MAX(latest.generation)
           FROM runtimes AS latest
           WHERE latest.bee_id = runtime.bee_id
         )
       ORDER BY runtime.bee_id`;
    const rows: Row[] = beeIds === null
      ? this.stmt(`${select}
         ${latest}`).all()
      : this.stmt(`${select}
         AND runtime.bee_id IN (SELECT value FROM json_each(?))
         ${latest}`).all(JSON.stringify(beeIds));
    return rows.map(mapDaemonLiveRuntime);
  }

  /**
   * Fresh daemon policy/delivery input. Only current live runtimes are
   * projected, and pending messages stay body-free until delivery selects one.
   */
  private batchingReadyFallbackMessages(): Row[] {
    return (this.stmt("SELECT message.id,message.bee_id,message.urgency,message.enqueued_at,message.queue_order,message.human_chat FROM mail_batching_policies AS policy JOIN multiline_delivery AS held ON held.bee_id=policy.bee_id JOIN mailbox AS message ON message.id=held.message_id WHERE policy.enabled=1 AND message.delivered_at IS NULL AND held.held_since IS NOT NULL AND CASE WHEN json_valid(held.row_json) THEN json_extract(held.row_json,'$.fallback.state') = 'ready' ELSE 0 END").all() as Row[]).filter(row => this.multilineDelivery(Number(row.id))?.fallback?.state === "ready");
  }

  readDaemonWork(beeIds: readonly string[] | null = null): DaemonWorkRow[] {
    const runtimes = this.readDaemonLiveRuntimes(beeIds);
    const work: Array<{
      runtime: DaemonLiveRuntime;
      pending: DaemonPendingMessageMeta[];
    }> = runtimes.map((runtime) => ({
      runtime,
      pending: [],
    }));
    if (work.length === 0) return work;

    const workByBee = new Map(work.map((row) => [row.runtime.beeId, row]));
    // CROSS JOIN deliberately keeps the sparse live-runtime scan outermost;
    // each live bee then seeks only its own undelivered mailbox prefix.
    const messageStatement = beeIds === null
      ? this.stmt(
        `SELECT message.id,
              message.bee_id,
              message.urgency,
              message.enqueued_at, message.queue_order, message.human_chat
       FROM runtimes AS runtime
       CROSS JOIN mailbox AS message
       WHERE runtime.state != 'stopped'
         AND runtime.generation = (
           SELECT MAX(latest.generation)
           FROM runtimes AS latest
           WHERE latest.bee_id = runtime.bee_id
         )
         AND message.bee_id = runtime.bee_id
         AND message.delivered_at IS NULL
         AND NOT EXISTS (SELECT 1 FROM multiline_delivery AS held WHERE held.message_id = message.id AND held.held_since IS NOT NULL)
       ORDER BY runtime.bee_id, COALESCE(message.queue_order,message.id), message.id`,
      )
      : this.stmt(
        `SELECT message.id,
              message.bee_id,
              message.urgency,
              message.enqueued_at, message.queue_order, message.human_chat
       FROM runtimes AS runtime
       CROSS JOIN mailbox AS message
       WHERE runtime.state != 'stopped'
         AND runtime.bee_id IN (SELECT value FROM json_each(?))
         AND runtime.generation = (
           SELECT MAX(latest.generation)
           FROM runtimes AS latest
           WHERE latest.bee_id = runtime.bee_id
         )
         AND message.bee_id = runtime.bee_id
         AND message.delivered_at IS NULL
         AND NOT EXISTS (SELECT 1 FROM multiline_delivery AS held WHERE held.message_id = message.id AND held.held_since IS NOT NULL)
       ORDER BY runtime.bee_id, COALESCE(message.queue_order,message.id), message.id`,
      );
    const messageArgs = beeIds === null ? [] : [JSON.stringify(beeIds)];
    if (typeof messageStatement.setReturnArrays === "function") {
      const messageRows = daemonStatementArrayRows(messageStatement, messageArgs);
      for (const raw of messageRows) {
        const beeId = daemonText(raw[1], "pending bee_id");
        const message = { ...mapDaemonPendingMessage(raw[0], raw[2], raw[3]), ...(raw[4] == null ? {} : { queueOrder: Number(raw[4]) }), ...(raw[5] == null ? {} : { humanChat: JSON.parse(String(raw[5])) as HumanChatProvenance }) };
        const row = workByBee.get(beeId);
        if (!row) throw new CoreError(`daemon projection: pending live bee ${beeId} has no runtime`);
        row.pending.push(message);
      }
    } else {
      const messageRows: Row[] = messageStatement.all(...messageArgs);
      for (const raw of messageRows) {
        const beeId = daemonText(raw.bee_id, "pending bee_id");
        const message = { ...mapDaemonPendingMessage(raw.id, raw.urgency, raw.enqueued_at), ...(raw.queue_order == null ? {} : { queueOrder: Number(raw.queue_order) }), ...(raw.human_chat == null ? {} : { humanChat: JSON.parse(String(raw.human_chat)) as HumanChatProvenance }) };
        const row = workByBee.get(beeId);
        if (!row) throw new CoreError(`daemon projection: pending live bee ${beeId} has no runtime`);
        row.pending.push(message);
      }
    }
    const updatedReadyBees = new Set<string>();
    for (const raw of this.batchingReadyFallbackMessages()) {
      const target = workByBee.get(String(raw.bee_id));
      if (target) { target.pending.push({...mapDaemonPendingMessage(raw.id,raw.urgency,raw.enqueued_at),...(raw.queue_order == null ? {} : {queueOrder:Number(raw.queue_order)}),...(raw.human_chat == null ? {} : {humanChat:JSON.parse(String(raw.human_chat)) as HumanChatProvenance})}); updatedReadyBees.add(String(raw.bee_id)); }
    }
    for (const row of work) if (updatedReadyBees.has(row.runtime.beeId)) row.pending.sort((a,b) => (a.queueOrder ?? a.id) - (b.queueOrder ?? b.id) || a.id - b.id);
    return work;
  }

  /**
   * Fresh same-step input for an I1-enabled daemon. Live work rows reuse the
   * exact pending arrays already built for I1, so mailbox metadata is read and
   * allocated once. Callers must not retain this result across daemon steps.
   */
  readDaemonStepInputs(beeIds: readonly string[] | null = null): DaemonStepInputs {
    const runtimes = this.readDaemonLiveRuntimes(beeIds);
    const i1 = this.readI1PendingSnapshotData(beeIds);
    const held = new Set((this.stmt("SELECT held.message_id FROM multiline_delivery AS held JOIN mailbox AS message ON message.id = held.message_id WHERE held.held_since IS NOT NULL AND message.delivered_at IS NULL").all() as Row[]).map(row => Number(row.message_id)));
    for (const ready of this.batchingReadyFallbackMessages()) held.delete(Number(ready.id));
    const work: DaemonWorkRow[] = runtimes.map((runtime) => {
      const pending = i1.byBee.get(runtime.beeId)?.pending ?? [];
      return { runtime, pending: held.size ? pending.filter(message => !held.has(message.id)) : pending };
    });
    return { work, i1: i1.rows };
  }

  /**
   * Fresh, body-free I1 input. Groups and messages preserve the old
   * listBeeViewRows/listUndeliveredMessages order without hydrating either
   * complete bee rows or mailbox bodies.
   */
  isArchived(beeId: string): boolean {
    return this.stmt("SELECT 1 FROM bees WHERE id = ? AND lifecycle = 'archived'").get(beeId) !== undefined;
  }

  readI1PendingSnapshot(beeIds: readonly string[] | null = null): I1PendingBee[] {
    return this.readI1PendingSnapshotData(beeIds).rows;
  }

  private readI1PendingSnapshotData(beeIds: readonly string[] | null): I1PendingSnapshotData {
    const args = beeIds === null ? [] : [JSON.stringify(beeIds)];
    const factRows: Row[] = this.stmt(
      beeIds === null
        ? `WITH pending_bees AS (
         SELECT DISTINCT bee_id
         FROM mailbox
         WHERE delivered_at IS NULL
       )
       SELECT target.bee_id,
              runtime.state AS runtime_state,
              runtime.boot_evidence AS runtime_boot_evidence,
              runtime.updated_at AS runtime_updated_at,
              EXISTS (
                SELECT 1
                FROM flags AS flag
                WHERE flag.bee_id = target.bee_id
                  AND flag.cleared_at IS NULL
              ) AS has_active_flag
       FROM pending_bees AS target
       LEFT JOIN runtimes AS runtime
         ON runtime.bee_id = target.bee_id
        AND runtime.generation = (
          SELECT MAX(latest.generation)
          FROM runtimes AS latest
          WHERE latest.bee_id = target.bee_id
        )
       ORDER BY target.bee_id`
        : `WITH pending_bees AS (
         SELECT DISTINCT bee_id
         FROM mailbox
         WHERE delivered_at IS NULL AND bee_id IN (SELECT value FROM json_each(?))
       )
       SELECT target.bee_id,
              runtime.state AS runtime_state,
              runtime.boot_evidence AS runtime_boot_evidence,
              runtime.updated_at AS runtime_updated_at,
              EXISTS (
                SELECT 1
                FROM flags AS flag
                WHERE flag.bee_id = target.bee_id
                  AND flag.cleared_at IS NULL
              ) AS has_active_flag
       FROM pending_bees AS target
       LEFT JOIN runtimes AS runtime
         ON runtime.bee_id = target.bee_id
        AND runtime.generation = (
          SELECT MAX(latest.generation)
          FROM runtimes AS latest
          WHERE latest.bee_id = target.bee_id
        )
       ORDER BY target.bee_id`,
    ).all(...args);
    const groups: MutableI1PendingBee[] = factRows.map((row) => ({
      beeId: daemonText(row.bee_id, "I1 bee_id"),
      runtime: mapI1RuntimeFact(row),
      hasActiveFlag: daemonBoolean(row.has_active_flag, "I1 active-flag bit"),
      pending: [],
    }));
    const groupByBee = new Map(groups.map((group) => [group.beeId, group]));

    const messageStatement = this.stmt(
      beeIds === null
        ? `SELECT id, bee_id, urgency, enqueued_at, queue_order, human_chat
       FROM mailbox
       WHERE delivered_at IS NULL
       ORDER BY bee_id, COALESCE(queue_order,id), id`
        : `SELECT id, bee_id, urgency, enqueued_at, queue_order, human_chat
       FROM mailbox
       WHERE delivered_at IS NULL AND bee_id IN (SELECT value FROM json_each(?))
       ORDER BY bee_id, COALESCE(queue_order,id), id`,
    );
    if (typeof messageStatement.setReturnArrays === "function") {
      const messageRows = daemonStatementArrayRows(messageStatement, args);
      for (const raw of messageRows) {
        const beeId = daemonText(raw[1], "pending bee_id");
        const message = { ...mapDaemonPendingMessage(raw[0], raw[2], raw[3]), ...(raw[4] == null ? {} : { queueOrder: Number(raw[4]) }), ...(raw[5] == null ? {} : { humanChat: JSON.parse(String(raw[5])) as HumanChatProvenance }) };
        const group = groupByBee.get(beeId);
        if (!group) throw new CoreError(`daemon projection: pending bee ${beeId} has no I1 facts`);
        group.pending.push(message);
      }
    } else {
      const messageRows: Row[] = messageStatement.all(...args);
      for (const raw of messageRows) {
        const beeId = daemonText(raw.bee_id, "pending bee_id");
        const message = { ...mapDaemonPendingMessage(raw.id, raw.urgency, raw.enqueued_at), ...(raw.queue_order == null ? {} : { queueOrder: Number(raw.queue_order) }), ...(raw.human_chat == null ? {} : { humanChat: JSON.parse(String(raw.human_chat)) as HumanChatProvenance }) };
        const group = groupByBee.get(beeId);
        if (!group) throw new CoreError(`daemon projection: pending bee ${beeId} has no I1 facts`);
        group.pending.push(message);
      }
    }
    const agentOf = this.stmt("SELECT agent FROM bees WHERE id = ?");
    const mailboxOnly = groups.filter((group) => isInboxAgent(String((agentOf.get(group.beeId) as Row | undefined)?.agent ?? "")));
    if (mailboxOnly.length === 0) return { rows: groups, byBee: groupByBee };
    for (const group of mailboxOnly) groupByBee.delete(group.beeId);
    return { rows: groups.filter((group) => groupByBee.has(group.beeId)), byBee: groupByBee };
  }

  /** Whether runtime or mailbox facts require a daemon step snapshot. */
  hasStepSnapshotInputs(): boolean {
    if (this.stmt("SELECT 1 FROM runtimes WHERE state != 'stopped' LIMIT 1").get() !== undefined) {
      return true;
    }
    return this.stmt(
      `SELECT 1 FROM mailbox JOIN bees ON bees.id = mailbox.bee_id
       WHERE mailbox.delivered_at IS NULL AND bees.agent != '${INBOX_AGENT}' LIMIT 1`,
    ).get() !== undefined;
  }

  nextFlagResetAt(): number | null {
    const row = this.stmt("SELECT MIN(resets_at) AS at FROM flags WHERE cleared_at IS NULL AND resets_at IS NOT NULL").get() as Row | undefined;
    return row?.at == null ? null : Number(row.at);
  }

  nextCommandAttemptAt(): number | null {
    const row = this.stmt("SELECT MIN(next_attempt_at) AS at FROM commands WHERE status = 'queued'").get() as Row | undefined;
    return row?.at == null ? null : Number(row.at);
  }

  /**
   * Whether ANY mailbox message remains undelivered — one LIMIT-1 probe on
   * the mailbox_pending_metadata covering partial index. Exposed alone: the
   * daemon's dedup pruning must clear on a zero-pending hive even while
   * runtimes are live, and sparse work rows omit stopped-target mail so they
   * cannot answer this.
   */
  hasUndeliveredMessages(): boolean {
    return this.stmt("SELECT 1 FROM mailbox WHERE delivered_at IS NULL LIMIT 1").get() !== undefined;
  }

  /**
   * Which of the given message ids are still undelivered. Ids only — never
   * bodies — and scaled to the CALLER's list (bounded chunks), never to the
   * total pending backlog: the daemon's dedup sweep uses this as its
   * membership basis when I1 metadata is not being read.
   */
  undeliveredMessageIdsAmong(ids: readonly number[]): number[] {
    if (ids.length === 0) return [];
    const rows = this.stmt(
      "SELECT id FROM mailbox WHERE delivered_at IS NULL AND id IN (SELECT value FROM json_each(?))",
    ).all(JSON.stringify(ids)) as Row[];
    return rows.map((row) => Number(row.id));
  }

  private agyAgentNames: ReadonlySet<string> = new Set(["agy"]);

  setAgyAgentNames(names: Iterable<string>): void {
    this.agyAgentNames = new Set(names);
  }

  setDarkWakeHoldProvider(fn: ((beeId: string) => BeeDarkWakeHold | null) | null): void {
    this.darkWakeHoldForBee = fn;
  }

  private darkWakeScheduleMetaKey(beeId: string): string {
    return `dark_wake_sched:${beeId}`;
  }

  private sleepRetryMetaKey(beeId: string): string {
    return `sleep_retry:${beeId}`;
  }

  private ensureDarkWakeMetaCache(): { sched: Set<string>; sleepAll: Set<string>; sleepPending: Set<string> } {
    if (this.darkWakeMetaCache !== null) return this.darkWakeMetaCache;
    const sched = new Set<string>();
    const sleepAll = new Set<string>();
    const sleepPending = new Set<string>();
    const rows = this.stmt("SELECT key, value FROM meta WHERE key LIKE 'dark_wake_sched:%' OR key LIKE 'sleep_retry:%'").all() as Row[];
    for (const row of rows) {
      const key = String(row.key);
      if (key.startsWith("dark_wake_sched:")) {
        sched.add(key.slice("dark_wake_sched:".length));
      } else if (key.startsWith("sleep_retry:")) {
        const beeId = key.slice("sleep_retry:".length);
        sleepAll.add(beeId);
        try {
          const parsed = JSON.parse(String(row.value)) as SleepRetryState;
          if (parsed?.pending) sleepPending.add(beeId);
        } catch {
        }
      }
    }
    this.darkWakeMetaCache = { sched, sleepAll, sleepPending };
    return this.darkWakeMetaCache;
  }

  private readDarkWakeScheduleKeys(beeId: string): Record<string, string> {
    if (!this.ensureDarkWakeMetaCache().sched.has(beeId)) return {};
    const row = this.stmt("SELECT value FROM meta WHERE key = ?").get(this.darkWakeScheduleMetaKey(beeId)) as Row | undefined;
    if (!row) return {};
    try {
      const parsed = JSON.parse(String(row.value));
      return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed as Record<string, string> : {};
    } catch {
      return {};
    }
  }

  private writeDarkWakeScheduleKeys(beeId: string, entries: Record<string, string>): void {
    const key = this.darkWakeScheduleMetaKey(beeId);
    const cache = this.ensureDarkWakeMetaCache();
    if (Object.keys(entries).length === 0) {
      if (cache.sched.delete(beeId)) this.stmt("DELETE FROM meta WHERE key = ?").run(key);
      return;
    }
    this.stmt("INSERT INTO meta(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(key, JSON.stringify(entries));
    cache.sched.add(beeId);
  }

  private darkWakeScheduleKeyOf(beeId: string, messageId: number): string | null {
    return this.readDarkWakeScheduleKeys(beeId)[String(messageId)] ?? null;
  }

  private pruneStaleDarkWakeScheduleKeysAtBoot(): void {
    const cache = this.ensureDarkWakeMetaCache();
    if (cache.sched.size === 0) return;
    for (const beeId of [...cache.sched]) {
      const entries = this.readDarkWakeScheduleKeys(beeId);
      const ids = Object.keys(entries).map(Number).filter(id => Number.isSafeInteger(id) && id > 0);
      if (ids.length === 0) {
        this.writeDarkWakeScheduleKeys(beeId, {});
        continue;
      }
      const live = new Set(
        (this.stmt("SELECT id FROM mailbox WHERE bee_id = ? AND delivered_at IS NULL AND id IN (SELECT value FROM json_each(?))").all(beeId, JSON.stringify(ids)) as Row[]).map(row => Number(row.id)),
      );
      let dirty = false;
      for (const idStr of Object.keys(entries)) {
        if (!live.has(Number(idStr))) {
          delete entries[idStr];
          dirty = true;
        }
      }
      if (dirty) this.writeDarkWakeScheduleKeys(beeId, entries);
    }
  }

  private recordDarkWakeScheduleKey(beeId: string, messageId: number, scheduleKey: string): void {
    const entries = this.readDarkWakeScheduleKeys(beeId);
    entries[String(messageId)] = scheduleKey;
    this.writeDarkWakeScheduleKeys(beeId, entries);
  }

  private pruneDarkWakeScheduleKey(beeId: string, messageId: number): void {
    if (!this.ensureDarkWakeMetaCache().sched.has(beeId)) return;
    const entries = this.readDarkWakeScheduleKeys(beeId);
    const idKey = String(messageId);
    if (!(idKey in entries)) return;
    delete entries[idKey];
    this.writeDarkWakeScheduleKeys(beeId, entries);
  }

  private deleteDarkWakeAndSleepMeta(beeId: string): void {
    const cache = this.ensureDarkWakeMetaCache();
    const hadSched = cache.sched.delete(beeId);
    const hadSleep = cache.sleepAll.delete(beeId);
    cache.sleepPending.delete(beeId);
    if (!hadSched && !hadSleep) return;
    this.stmt("DELETE FROM meta WHERE key IN (?, ?)").run(this.darkWakeScheduleMetaKey(beeId), this.sleepRetryMetaKey(beeId));
  }

  collapseDarkWakeSchedule(beeId: string, scheduleKey: string, newestMessageId: number, body: string): number[] {
    return this.tx(() => {
      const entries = this.readDarkWakeScheduleKeys(beeId);
      const canceledIds: number[] = [];
      const at = this.now();
      for (const [idStr, key] of Object.entries(entries)) {
        if (key !== scheduleKey) continue;
        const id = Number(idStr);
        if (!Number.isSafeInteger(id) || id === newestMessageId) continue;
        const msg = this.getMessage(id);
        if (!msg || msg.beeId !== beeId || msg.deliveredAt != null) {
          delete entries[idStr];
          continue;
        }
        if (msg.body !== body || msg.mailBatchId || this.getDeliveryConfirmationIntent(id)) continue;
        this.removeOwnedMessage(msg, "dark_wake.collapse", at);
        delete entries[idStr];
        canceledIds.push(id);
      }
      this.writeDarkWakeScheduleKeys(beeId, entries);
      if (canceledIds.length > 0) {
        this.audit("mail.dark_wake.collapsed", beeId, { beeId, scheduleKey, keptMessageId: newestMessageId, canceledMessageIds: canceledIds });
      }
      return canceledIds;
    });
  }

  collapseDarkWakeSchedulesForBee(beeId: string): number[] {
    return this.tx(() => {
      const entries = this.readDarkWakeScheduleKeys(beeId);
      const byGroup = new Map<string, MessageRow[]>();
      let dirty = false;
      for (const [idStr, scheduleKey] of Object.entries(entries)) {
        const id = Number(idStr);
        const msg = Number.isSafeInteger(id) ? this.getMessage(id) : null;
        if (!msg || msg.beeId !== beeId || msg.deliveredAt != null) {
          delete entries[idStr];
          dirty = true;
          continue;
        }
        if (msg.mailBatchId || this.getDeliveryConfirmationIntent(id)) continue;
        const groupKey = `${scheduleKey}\0${msg.body}`;
        const list = byGroup.get(groupKey) ?? [];
        list.push(msg);
        byGroup.set(groupKey, list);
      }
      const canceledIds: number[] = [];
      const at = this.now();
      for (const list of byGroup.values()) {
        if (list.length <= 1) continue;
        list.sort((a, b) => a.id - b.id);
        const kept = list[list.length - 1]!;
        const dropped: number[] = [];
        for (let i = 0; i < list.length - 1; i++) {
          const older = list[i]!;
          this.removeOwnedMessage(older, "dark_wake.collapse", at);
          delete entries[String(older.id)];
          dirty = true;
          dropped.push(older.id);
          canceledIds.push(older.id);
        }
        if (dropped.length > 0) {
          this.audit("mail.dark_wake.collapsed", beeId, { beeId, scheduleKey: entries[String(kept.id)] ?? null, keptMessageId: kept.id, canceledMessageIds: dropped });
        }
      }
      if (dirty) this.writeDarkWakeScheduleKeys(beeId, entries);
      return canceledIds;
    });
  }

  getSleepRetryState(beeId: string): SleepRetryState | null {
    if (!this.ensureDarkWakeMetaCache().sleepAll.has(beeId)) return null;
    const row = this.stmt("SELECT value FROM meta WHERE key = ?").get(this.sleepRetryMetaKey(beeId)) as Row | undefined;
    if (!row) return null;
    try {
      const parsed = JSON.parse(String(row.value)) as SleepRetryState;
      if (!parsed || typeof parsed !== "object" || !Array.isArray(parsed.attemptedIds)) return null;
      return parsed;
    } catch {
      return null;
    }
  }

  private writeSleepRetryState(beeId: string, state: SleepRetryState | null): void {
    const key = this.sleepRetryMetaKey(beeId);
    const cache = this.ensureDarkWakeMetaCache();
    if (!state || (state.pending === null && state.attemptedIds.length === 0)) {
      cache.sleepPending.delete(beeId);
      if (cache.sleepAll.delete(beeId)) this.stmt("DELETE FROM meta WHERE key = ?").run(key);
      return;
    }
    this.stmt("INSERT INTO meta(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(key, JSON.stringify(state));
    cache.sleepAll.add(beeId);
    if (state.pending) cache.sleepPending.add(beeId);
    else cache.sleepPending.delete(beeId);
  }

  canSleepRetry(beeId: string, messageIds: readonly number[]): boolean {
    if (messageIds.length === 0) return false;
    const state = this.getSleepRetryState(beeId);
    if (!state) return true;
    const attempted = new Set(state.attemptedIds);
    return messageIds.every(id => !attempted.has(id));
  }

  queueSleepRetry(beeId: string, input: { sourceGeneration: number; messageIds: readonly number[]; threadFailed: boolean }): boolean {
    return this.tx(() => {
      const ids = [...new Set(input.messageIds)].sort((a, b) => a - b);
      if (!this.canSleepRetry(beeId, ids)) return false;
      const existing = this.getSleepRetryState(beeId);
      if (existing?.pending) return false;
      const attemptedIds = [...new Set([...(existing?.attemptedIds ?? []), ...ids])];
      const next: SleepRetryState = {
        pending: { sourceGeneration: input.sourceGeneration, messageIds: ids, createdAt: this.now(), threadFailed: input.threadFailed },
        attemptedIds,
      };
      this.writeSleepRetryState(beeId, next);
      this.audit("sleep.retry.queued", beeId, { beeId, sourceGeneration: input.sourceGeneration, messageIds: ids, threadFailed: input.threadFailed });
      return true;
    });
  }

  dispatchSleepRetry(beeId: string): { dispatched: boolean; retryMessageIds: number[] } {
    return this.tx(() => {
      const bee = this.getBee(beeId);
      if (!bee || bee.lifecycle !== "active") {
        this.writeSleepRetryState(beeId, null);
        return { dispatched: false, retryMessageIds: [] };
      }
      const state = this.getSleepRetryState(beeId);
      if (!state?.pending) return { dispatched: false, retryMessageIds: [] };
      const pending = state.pending;
      const originals = pending.messageIds.map(id => this.getMessage(id));
      if (originals.length === 0 || originals.some(msg => !msg || msg.beeId !== beeId)) {
        this.writeSleepRetryState(beeId, null);
        return { dispatched: false, retryMessageIds: [] };
      }
      const retryMessageIds: number[] = [];
      for (const msg of originals as MessageRow[]) {
        const sent = this.send(beeId, msg.phoneInput?.originalContent ?? msg.body, {
          sender: msg.sender,
          urgency: msg.urgency,
          priority: msg.priority,
          origin: "mail.send",
          ...(msg.senderKind === undefined ? {} : { senderKind: msg.senderKind }),
          ...(msg.humanChat ? { replayHumanChatMessageId: msg.id } : {}),
          ...this.replayAutomation(msg),
          ...(msg.phoneInput ? { phone: { origin: forwardPhoneOrigin(msg.phoneInput, "forward"), key: `sleep-retry:${pending.sourceGeneration}:${msg.id}` } } : {}),
        });
        retryMessageIds.push(sent.message.id);
      }
      const attemptedIds = [...new Set([...state.attemptedIds, ...retryMessageIds])];
      this.writeSleepRetryState(beeId, { pending: null, attemptedIds });
      this.audit("sleep.retry.dispatched", beeId, { beeId, sourceGeneration: pending.sourceGeneration, originalMessageIds: pending.messageIds, retryMessageIds });
      return { dispatched: true, retryMessageIds };
    });
  }

  clearSleepRetryState(beeId: string): void {
    if (!this.ensureDarkWakeMetaCache().sleepAll.has(beeId)) return;
    this.tx(() => {
      if (!this.getSleepRetryState(beeId)) return;
      this.writeSleepRetryState(beeId, null);
    });
  }

  hasPendingSleepRetry(beeId: string): boolean {
    return this.ensureDarkWakeMetaCache().sleepPending.has(beeId);
  }

  listPendingSleepRetryBees(): string[] {
    return [...this.ensureDarkWakeMetaCache().sleepPending];
  }

  listDarkWakeAndSleepMetaKeys(beeId?: string): string[] {
    if (beeId !== undefined) {
      const rows = this.stmt("SELECT key FROM meta WHERE key IN (?, ?) ORDER BY key").all(this.darkWakeScheduleMetaKey(beeId), this.sleepRetryMetaKey(beeId)) as Row[];
      return rows.map(row => String(row.key));
    }
    const rows = this.stmt("SELECT key FROM meta WHERE key LIKE 'dark_wake_sched:%' OR key LIKE 'sleep_retry:%' ORDER BY key").all() as Row[];
    return rows.map(row => String(row.key));
  }

  liveQuotaRecoveries(beeId?: string): QuotaRecoveryRow[] {
    return (this.stmt("SELECT recovery.payload FROM quota_recoveries AS recovery WHERE recovery.state IN ('waiting','rotating') AND (? IS NULL OR recovery.bee_id = ?) AND NOT EXISTS (SELECT 1 FROM runtimes WHERE bee_id = recovery.bee_id AND generation >= json_extract(recovery.payload, '$.sourceGeneration') AND exit_cause = 'stopped_by_user')").all(beeId ?? null, beeId ?? null) as Row[])
      .map(row => ({ trigger: "provider_limit", ...JSON.parse(String(row.payload)) }) as QuotaRecoveryRow);
  }

  view(beeId: string, opts: { readCursor?: number } = {}): BeeView {
    const bee = this.getBee(beeId);
    const runtime = bee ? this.currentRuntime(beeId) : null;
    const flags = bee ? this.activeFlags(beeId) : [];
    return deriveBeeView(
      beeId,
      bee,
      runtime,
      flags.map((f) => f.flag),
      { ...opts, threadWriterLock: flags.map(threadWriterLockState).find(state => state !== null) ?? null, runtimeStartHeld: flags.some(row => row.flag === "resource_blocked" && row.detail.startsWith("runtime_start_held:")), darkWakeHold: bee ? (this.darkWakeHoldForBee?.(beeId) ?? null) : null, pendingSleepRetry: bee ? this.hasPendingSleepRetry(beeId) : false, deliveryConfirmations: this.deliveryConfirmations(beeId), automaticQuotaRecovery: automaticQuotaRecovery(bee, runtime, this.liveQuotaRecoveries(beeId)), heldTurn: bee ? this.heldRateLimitedTurn(beeId) : null, accountPin: bee ? this.accountPinOf(bee) : null, agyAgent: bee ? this.agyAgentNames.has(bee.agent) : false },
    );
  }

  /**
   * Batch the authoritative list projection into three SQLite reads: bees,
   * latest runtimes, and active flags. The old `listBees().map(view)` path
   * repeated getBee/currentRuntime/activeFlags for every row (and the daemon
   * then repeated getBee/currentRuntime once more while shaping the RPC),
   * making `hive ls` scale as hundreds of queries on an ordinary hive.
   */
  listBeeViewRows(lifecycle: string | null = null, page?: ArchivedBeePage): BeeViewRow[] {
    if (page !== undefined && lifecycle !== "archived") throw new CoreError("listBeeViewRows: a page covers archived bees only");
    return this.beeViewRowsOf(this.beesForList(lifecycle, page), lifecycle === null);
  }

  listBeeViewRowsForRefs(refs: readonly string[]): BeeViewRow[] {
    return this.beeViewRowsOfIds(this.beeRefMatches(refs).map(match => match.id));
  }

  listBoundedBeeViewRowsForRefs(refs: readonly string[], limit: number): { rows: Array<BeeViewRow & { refMatch: BeeRefMatch }>; matched: number } {
    const matches = this.beeRefMatches(refs);
    const rank = (match: BeeRefMatch): number => match === "exact" ? 0 : 1;
    const kept = matches.sort((a, b) => rank(a.match) - rank(b.match) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)).slice(0, limit);
    const rowsById = new Map(this.beeViewRowsOfIds(kept.map(match => match.id)).map(row => [row.bee.id, row] as const));
    return { rows: kept.flatMap(({ id, match }) => { const row = rowsById.get(id); return row ? [{ ...row, refMatch: match }] : []; }), matched: matches.length };
  }

  private beeRefMatches(refs: readonly string[]): Array<{ id: string; match: BeeRefMatch }> {
    return (this.stmt("SELECT id, name, handle, human_ref FROM bees").all() as Row[]).flatMap(row => {
      const names = { id: String(row.id), name: String(row.name), handle: (row.handle as string | null) ?? null, human_ref: (row.human_ref as string | null) ?? null };
      const found = refs.map(ref => beeRefMatch(names, ref));
      const match = found.includes("exact") ? "exact" : found.includes("prefix") ? "prefix" : null;
      return match ? [{ id: names.id, match }] : [];
    });
  }

  private beeViewRowsOfIds(ids: readonly string[]): BeeViewRow[] {
    if (ids.length === 0) return [];
    const bees = (this.stmt(`${BEE_ROW_SELECT} WHERE bees.id IN (SELECT value FROM json_each(?)) ORDER BY bees.id`).all(JSON.stringify(ids)) as Row[]).map(row => this.mapPhoneBee(row));
    return this.beeViewRowsOf(bees, false);
  }

  private beeViewRowsOf(bees: BeeRow[], wholeRoster: boolean): BeeViewRow[] {
    if (bees.length === 0) return [];
    const selected = new Set(bees.map((bee) => bee.id));
    const selectedIds = wholeRoster ? null : JSON.stringify(bees.map((bee) => bee.id));

    // Seek the maximum generation through the (bee_id, generation) primary
    // key. Comparing every generation with every newer one is quadratic in
    // a bee's history, even though this read returns only its current runtime.
    const runtimes = (
      (selectedIds === null
        ? this.stmt(
          `SELECT runtime.*
         FROM bees AS bee
         JOIN runtimes AS runtime
           ON runtime.bee_id = bee.id
          AND runtime.generation = (
            SELECT MAX(latest.generation) FROM runtimes AS latest WHERE latest.bee_id = bee.id
          )
         WHERE ? IS NULL OR bee.lifecycle = ?
         ORDER BY bee.id`,
        ).all(null, null)
        : this.stmt(
          `SELECT runtime.*
         FROM json_each(?) AS selected
         JOIN runtimes AS runtime
           ON runtime.bee_id = selected.value
          AND runtime.generation = (
            SELECT MAX(latest.generation) FROM runtimes AS latest WHERE latest.bee_id = selected.value
          )`,
        ).all(selectedIds)) as Row[]
    ).map(mapRuntime);
    const runtimeByBee = new Map(
      runtimes
        .filter((runtime) => selected.has(runtime.beeId))
        .map((runtime) => [runtime.beeId, runtime] as const),
    );

    const flagsByBee = new Map<string, Flag[]>();
    const flagDetailsByBee = new Map<string, BeeFlagDetail[]>();
    const runtimeStartHeld = new Set<string>();
    const threadWriterLocks = new Map<string, ThreadWriterLockState>();
    const activeFlagRows = this.stmt(
      "SELECT * FROM flags WHERE cleared_at IS NULL ORDER BY bee_id, id",
    ).all() as Row[];
    for (const raw of activeFlagRows) {
      const row = mapFlag(raw);
      if (!selected.has(row.beeId)) continue;
      flagsByBee.set(row.beeId, [...(flagsByBee.get(row.beeId) ?? []), row.flag]);
      flagDetailsByBee.set(row.beeId, [...(flagDetailsByBee.get(row.beeId) ?? []), beeFlagDetail(row)]);
      if (row.flag === "resource_blocked" && row.detail.startsWith("runtime_start_held:")) runtimeStartHeld.add(row.beeId);
      const lockState = threadWriterLockState(row);
      if (lockState) threadWriterLocks.set(row.beeId, lockState);
    }

    const recoveriesByBee = new Map<string, QuotaRecoveryRow[]>();
    for (const recovery of this.liveQuotaRecoveries()) {
      if (selected.has(recovery.beeId)) recoveriesByBee.set(recovery.beeId, [...(recoveriesByBee.get(recovery.beeId) ?? []), recovery]);
    }

    const confirmationsByBee = new Map<string, DeliveryConfirmation[]>();
    for (const intent of this.listDeliveryConfirmationIntents()) {
      const generation = runtimeByBee.get(intent.beeId)?.generation;
      const confirmation = publicDeliveryConfirmation(generation !== undefined && generation !== intent.generation ? { ...intent, state: "held", reason: "generation_changed" } : intent);
      confirmationsByBee.set(intent.beeId, [...(confirmationsByBee.get(intent.beeId) ?? []), confirmation]);
    }

    const cells = ((selectedIds === null
      ? this.stmt(
        `SELECT * FROM cells WHERE id IN (
         SELECT cell_id FROM bees WHERE cell_id != '' AND (? IS NULL OR lifecycle = ?)
       )`,
      ).all(null, null)
      : this.stmt("SELECT * FROM cells WHERE id IN (SELECT value FROM json_each(?))")
        .all(JSON.stringify([...new Set(bees.flatMap((bee) => bee.cellId ? [bee.cellId] : []))]))) as Row[]).map(mapCell);
    const cellsById = new Map(cells.map((cell) => [cell.id, cell] as const));
    const latestMoveByBee = new Map<string, Row>();
    for (const row of this.stmt("SELECT * FROM bee_moves ORDER BY created_at, rowid").all() as Row[]) {
      const beeId = row.bee_id as string;
      if (selected.has(beeId)) latestMoveByBee.set(beeId, row);
    }
    const latestHandoffByBee = new Map<string, BeeHandoffRow>();
    for (const row of (selectedIds === null
      ? this.stmt(
        `SELECT handoff.*
       FROM bees AS bee
       JOIN bee_handoffs AS handoff ON handoff.rowid = (
         SELECT latest.rowid FROM bee_handoffs AS latest
         WHERE latest.bee_id = bee.id
         ORDER BY latest.created_at DESC, latest.rowid DESC LIMIT 1
       )
       WHERE ? IS NULL OR bee.lifecycle = ?`,
      ).all(null, null)
      : this.stmt(
        `SELECT handoff.*
       FROM json_each(?) AS selected
       JOIN bee_handoffs AS handoff ON handoff.rowid = (
         SELECT latest.rowid FROM bee_handoffs AS latest
         WHERE latest.bee_id = selected.value
         ORDER BY latest.created_at DESC, latest.rowid DESC LIMIT 1
       )`,
      ).all(selectedIds)) as Row[]) {
      const handoff = mapBeeHandoff(row);
      latestHandoffByBee.set(handoff.beeId, handoff);
    }
    const pins = this.listAccountPins();
    return bees.map((bee) => {
      const runtime = runtimeByBee.get(bee.id) ?? null;
      const move = latestMoveByBee.get(bee.id) ?? null;
      const handoff = latestHandoffByBee.get(bee.id) ?? null;
      return {
        bee,
        runtime,
        view: deriveBeeView(bee.id, bee, runtime, flagsByBee.get(bee.id) ?? [], { runtimeStartHeld: runtimeStartHeld.has(bee.id), darkWakeHold: this.darkWakeHoldForBee?.(bee.id) ?? null, pendingSleepRetry: this.hasPendingSleepRetry(bee.id), threadWriterLock: threadWriterLocks.get(bee.id) ?? null, deliveryConfirmations: confirmationsByBee.get(bee.id), automaticQuotaRecovery: automaticQuotaRecovery(bee, runtime, recoveriesByBee.get(bee.id) ?? []), heldTurn: heldRateLimitedTurnOf(bee, runtime, recoveriesByBee.get(bee.id) ?? []), accountPin: this.accountPinOf(bee, pins), agyAgent: this.agyAgentNames.has(bee.agent) }),
        move: move ? toBeeMoveView(mapBeeMove(move)) : null,
        cell: bee.cellId ? (cellsById.get(bee.cellId) ?? null) : null,
        handoff: handoff ? toBeeHandoffView(handoff) : null,
        ...(flagDetailsByBee.has(bee.id) ? { flagDetails: flagDetailsByBee.get(bee.id)! } : {}),
      };
    });
  }

  private beesForList(lifecycle: string | null, page: ArchivedBeePage | undefined): BeeRow[] {
    if (lifecycle === null) return this.listBees();
    const rows = page === undefined
      ? this.stmt(`${BEE_ROW_SELECT} WHERE bees.lifecycle = ? ORDER BY bees.id`).all(lifecycle)
      : page.after
        ? this.stmt(`${ARCHIVED_PAGE_SELECT} AND (bees.archived_at, bees.id) < (?, ?) ${ARCHIVED_PAGE_ORDER}`).all(page.after.archivedAt, page.after.id, page.limit)
        : this.stmt(`${ARCHIVED_PAGE_SELECT} ${ARCHIVED_PAGE_ORDER}`).all(page.limit);
    return (rows as Row[]).map(row => this.mapPhoneBee(row));
  }

  views(): BeeView[] {
    return this.listBeeViewRows().map((row) => row.view);
  }

  // -------------------------------------------------------------------------
  // Templates (spec 06 §1.4.1) — hive-owned registry
  // -------------------------------------------------------------------------

  getTemplate(id: string): TemplateRow | null {
    const row = this.stmt("SELECT * FROM templates WHERE id = ?").get(id) as Row | undefined;
    return row ? mapTemplate(row) : null;
  }

  getTemplateByName(scope: TemplateRow["scope"], name: string): TemplateRow | null {
    const row = this.stmt("SELECT * FROM templates WHERE scope = ? AND name = ?").get(scope, name) as
      | Row
      | undefined;
    return row ? mapTemplate(row) : null;
  }

  listTemplates(filter: { scope?: TemplateRow["scope"] } = {}): TemplateRow[] {
    const rows = (
      filter.scope
        ? this.stmt("SELECT * FROM templates WHERE scope = ? ORDER BY id").all(filter.scope)
        : this.stmt("SELECT * FROM templates ORDER BY id").all()
    ) as Row[];
    return rows.map(mapTemplate);
  }

  /**
   * Idempotent upsert. Match order: by `id` when given, else by (scope, name).
   * An id that matches nothing while (scope, name) matches a DIFFERENT row is a
   * NameConflictError (names are unique per scope; the caller decides).
   * Identical content = `unchanged`: no write, no audit row, timestamps untouched.
   */
  putTemplate(input: PutTemplateInput): { template: TemplateRow; outcome: PutOutcome } {
    return this.tx(() => {
      const fields = normalizeTemplate(input.fields, input);
      const target = this.resolvePutTarget(
        input.id,
        () => (input.id ? this.getTemplate(input.id) : null),
        () => this.getTemplateByName(fields.scope, fields.name),
        "template",
      );
      if (target && (input.fields as Record<string, unknown>).env === undefined) fields.env = target.env;
      if (target && Object.keys(target.env).length > 0 && Object.keys(fields.env).length === 0) {
        throw new TemplateEnvWipeError(target.id);
      }
      const at = this.now();
      if (target) {
        if (fieldsEqual(templateFieldsOf(target), fields)) return { template: target, outcome: "unchanged" };
        this.db
          .prepare(
            `UPDATE templates SET name = ?, scope = ?, source = ?, description = ?, agent = ?, substrate = ?, model = ?,
               effort = ?, args = ?, prompt = ?, preamble = ?, preamble_enabled = ?, cwd_policy = ?, cwd = ?, env = ?,
               account = ?, yolo = ?, tags = ?, updated_at = ? WHERE id = ?`,
          )
          .run(...templateBindings(fields), at, target.id);
        const template = this.getTemplate(target.id) as TemplateRow;
        this.audit("template.put", null, { template, outcome: "updated" });
        return { template, outcome: "updated" };
      }
      const id = input.id ?? randomUUID();
      this.db
        .prepare(
          `INSERT INTO templates(name, scope, source, description, agent, substrate, model, effort, args, prompt,
             preamble, preamble_enabled, cwd_policy, cwd, env, account, yolo, tags, updated_at, id, created_at)
           VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(...templateBindings(fields), at, id, at);
      const template = this.getTemplate(id) as TemplateRow;
      this.audit("template.put", null, { template, outcome: "created" });
      return { template, outcome: "created" };
    });
  }

  deleteTemplate(id: string): TemplateRow {
    return this.tx(() => {
      const template = this.getTemplate(id);
      if (!template) throw new TemplateNotFoundError(id);
      this.stmt("DELETE FROM templates WHERE id = ?").run(id);
      this.audit("template.deleted", null, { templateId: id, deletedAt: this.now() });
      return template;
    });
  }

  private resolvePutTarget<T extends { id: string; name: string; scope: string }>(
    wantedId: string | undefined,
    byId: () => T | null,
    byName: () => T | null,
    what: string,
  ): T | null {
    const idMatch = byId();
    const nameMatch = byName();
    if (idMatch) {
      if (nameMatch && nameMatch.id !== idMatch.id) {
        throw new NameConflictError(
          `${what} name '${nameMatch.name}' in scope '${nameMatch.scope}' is already taken by ${nameMatch.id} (put targets ${idMatch.id})`,
        );
      }
      return idMatch;
    }
    if (nameMatch && wantedId !== undefined && wantedId !== nameMatch.id) {
      throw new NameConflictError(
        `${what} name '${nameMatch.name}' in scope '${nameMatch.scope}' already exists as ${nameMatch.id}; refusing to create ${wantedId} — delete it or import without an id`,
      );
    }
    return nameMatch;
  }

  // -------------------------------------------------------------------------
  // v6 — questions (a bee asks the operator; the answer comes back as mail)
  // -------------------------------------------------------------------------

  askQuestion(beeId: string, input: AskQuestionInput): QuestionRow {
    const text = requireNonEmpty(input.text, "askQuestion: text");
    const options = input.options === undefined || input.options === null ? null : normalizeStringList(input.options, "askQuestion: options");
    return this.tx(() => {
      this.mustGetBee(beeId);
      const id = input.id ?? randomUUID();
      if (this.getQuestion(id)) throw new CoreError(`question already exists: ${id}`);
      const at = this.now();
      const generation = this.currentRuntime(beeId)?.generation ?? null;
      this.db
        .prepare(
          `INSERT INTO questions(id, bee_id, generation, text, options, status, answer, asked_at, answered_at, answered_by, delivery_message_id)
           VALUES(?, ?, ?, ?, ?, 'open', NULL, ?, NULL, NULL, NULL)`,
        )
        .run(id, beeId, generation, text, options === null ? null : JSON.stringify(options), at);
      const question = this.getQuestion(id) as QuestionRow;
      this.audit("question.asked", beeId, { question });
      return question;
    });
  }

  /**
   * Answer an open question: the row is marked answered AND the answer is
   * delivered to the bee as an ordinary mailbox message (clearly prefixed),
   * in the same transaction — send()'s wake/unarchive rules apply verbatim.
   * Answering a non-open question is a QuestionNotOpenError.
   */
  answerQuestion(questionId: string, answer: string, opts: { answeredBy?: string } = {}): AnswerResult {
    const text = requireNonEmpty(answer, "answerQuestion: answer");
    return this.tx(() => {
      const question = this.getQuestion(questionId);
      if (!question) throw new QuestionNotFoundError(questionId);
      if (question.status === "withdrawn") throw new QuestionWithdrawnError(question.withdrawalReason!);
      if (question.status === "dismissed") throw new QuestionDismissedError();
      if (question.status !== "open") {
        throw new QuestionNotOpenError(`question ${questionId} is already ${question.status} (answered at ${question.answeredAt})`);
      }
      const answeredBy = opts.answeredBy ?? "rpc";
      const body = `[answer to question ${questionId}] ${text}\n\n(question was: ${question.text})`;
      const at = this.now();
      const won = this.db.prepare("UPDATE questions SET status = 'answered', answer = ?, answered_at = ?, answered_by = ? WHERE id = ? AND status = 'open'").run(text, at, answeredBy, questionId);
      if (won.changes !== 1) throw new QuestionNotOpenError(`question ${questionId} is no longer open`);
      const send = this.send(question.beeId, body, { sender: answeredBy, urgency: "next" });
      this.db.prepare("UPDATE questions SET delivery_message_id = ? WHERE id = ?").run(send.message.id, questionId);
      const updated = this.getQuestion(questionId) as QuestionRow;
      this.audit("question.answered", question.beeId, {
        questionId,
        beeId: question.beeId,
        answer: text,
        answeredAt: at,
        answeredBy,
        deliveryMessageId: send.message.id,
      });
      // v24: an action waiting for this answer resumes its attempt (the answer is ordinary mail).
      this.applyActionQuestionAnswered(questionId);
      return { question: updated, send };
    });
  }

  withdrawQuestion(questionId: string, callerBeeId: string, reason: string): QuestionRow {
    const text = normalizeWithdrawalReason(reason);
    return this.tx(() => {
      const question = this.requireQuestionOwner(questionId, callerBeeId);
      if (question.status === "withdrawn" || question.status === "dismissed") return question;
      if (question.status === "answered") throw new QuestionAlreadyAnsweredError(`question ${questionId} is already answered`);
      const withdrawnAt = this.now();
      const won = this.db.prepare("UPDATE questions SET status = 'withdrawn', withdrawal_reason = ?, withdrawn_at = ? WHERE id = ? AND status = 'open'").run(text, withdrawnAt, questionId);
      if (won.changes !== 1) throw new QuestionNotOpenError(`question ${questionId} is no longer open`);
      this.audit("question.withdrawn", question.beeId, { questionId, withdrawalReason: text, withdrawnAt });
      return this.getQuestion(questionId)!;
    });
  }

  withdrawQuestionWithKey(questionId: string, callerBeeId: string, reason: string, key: string): { question: QuestionRow; alreadyTerminal?: "dismissed"; deduped?: true } {
    requireNonEmpty(key, "withdrawQuestion: idempotencyKey");
    const text = normalizeWithdrawalReason(reason);
    return this.tx(() => {
      this.requireQuestionOwner(questionId, callerBeeId);
      const hit = this.stmt("SELECT question_id, result FROM question_withdraw_receipts WHERE bee_id = ? AND key = ?").get(callerBeeId, key) as Row | undefined;
      if (hit) {
        if (hit.question_id !== questionId) throw new IdempotencyConflictError("Withdrawal key belongs to another question");
        const recorded = JSON.parse(String(hit.result)) as QuestionRow | { question: QuestionRow; alreadyTerminal?: "dismissed" };
        const result = "question" in recorded ? recorded : {question: recorded};
        const question = {...result.question, dismissedAt: result.question.dismissedAt ?? null, dismissedBy: result.question.dismissedBy ?? null, dismissalMessageId: result.question.dismissalMessageId ?? null};
        return {...result, question, deduped: true};
      }
      const question = this.withdrawQuestion(questionId, callerBeeId, text);
      const result = { question, ...(question.status === "dismissed" ? { alreadyTerminal: "dismissed" as const } : {}) };
      this.stmt("INSERT INTO question_withdraw_receipts(bee_id,key,question_id,result,created_at) VALUES(?,?,?,?,?)").run(callerBeeId, key, questionId, JSON.stringify(result), this.now());
      const count = Number((this.stmt("SELECT count(*) AS n FROM question_withdraw_receipts").get() as Row).n);
      if (count > this.maxRpcIdempotencyRows) this.stmt("DELETE FROM question_withdraw_receipts WHERE rowid IN (SELECT rowid FROM question_withdraw_receipts ORDER BY created_at, rowid LIMIT ?)").run(count - this.maxRpcIdempotencyRows);
      return result;
    });
  }

  dismissQuestionWithKey(questionId: string, key: string): DismissResult & { deduped?: true } {
    requireNonEmpty(key, "dismissQuestion: idempotencyKey");
    return this.tx(() => {
      const question = this.getQuestion(questionId);
      if (!question) throw new QuestionNotFoundError(questionId);
      const hit = this.stmt("SELECT question_id, result FROM question_dismiss_receipts WHERE key = ?").get(key) as Row | undefined;
      if (hit) {
        if (hit.question_id !== questionId) throw new IdempotencyConflictError("Dismissal key belongs to another question");
        return { ...JSON.parse(String(hit.result)) as DismissResult, deduped: true };
      }
      if (question.status === "answered") throw new QuestionAlreadyAnsweredError(`question ${questionId} is already answered`);
      if (question.status === "withdrawn") throw new QuestionWithdrawnError(question.withdrawalReason!);
      let commandId: number | null = null, unarchived = false;
      if (question.status === "open") {
        const dismissedAt = this.now();
        const won = this.stmt("UPDATE questions SET status = 'dismissed', dismissed_at = ?, dismissed_by = 'rpc' WHERE id = ? AND status = 'open'").run(dismissedAt, questionId);
        if (won.changes !== 1) throw new QuestionNotOpenError(`question ${questionId} is no longer open`);
        const send = this.send(question.beeId, "Your question was dismissed without an answer.", { sender: "rpc", senderKind: "automation", urgency: "next" });
        commandId = send.wakeCommand?.id ?? null; unarchived = send.unarchived;
        this.stmt("UPDATE questions SET dismissal_message_id = ? WHERE id = ?").run(send.message.id, questionId);
        const event: QuestionDismissedEvent = { questionId, dismissedAt, dismissedBy: "rpc", dismissalMessageId: send.message.id };
        this.audit("question.dismissed", question.beeId, event);
      }
      const updated = this.getQuestion(questionId)!;
      const first = question.status === "dismissed" ? this.stmt("SELECT result FROM question_dismiss_receipts WHERE question_id = ? ORDER BY created_at,rowid LIMIT 1").get(questionId) as Row | undefined : undefined;
      const result = first ? JSON.parse(String(first.result)) as DismissResult : { question: updated, commandId, unarchived };
      this.stmt("INSERT INTO question_dismiss_receipts(key,bee_id,question_id,result,created_at) VALUES(?,?,?,?,?)").run(key, question.beeId, questionId, JSON.stringify(result), this.now());
      const count = Number((this.stmt("SELECT count(*) AS n FROM question_dismiss_receipts").get() as Row).n);
      if (count > this.maxRpcIdempotencyRows) this.stmt("DELETE FROM question_dismiss_receipts WHERE rowid IN (SELECT rowid FROM question_dismiss_receipts ORDER BY created_at, rowid LIMIT ?)").run(count - this.maxRpcIdempotencyRows);
      return result;
    });
  }

  dismissedQuestionId(messageId: number): string | null {
    const row = this.stmt("SELECT id FROM questions WHERE dismissal_message_id = ?").get(messageId) as Row | undefined;
    return row === undefined ? null : String(row.id);
  }

  private requireQuestionOwner(questionId: string, callerBeeId: string): QuestionRow {
    const question = this.getQuestion(questionId);
    if (!question) throw new QuestionNotFoundError(questionId);
    if (question.beeId !== callerBeeId) throw new QuestionNotOwnerError(`question ${questionId} belongs to another bee`);
    return question;
  }

  getQuestion(id: string): QuestionRow | null {
    const row = this.stmt("SELECT * FROM questions WHERE id = ?").get(id) as Row | undefined;
    return row ? mapQuestion(row) : null;
  }

  listQuestions(filter: { beeId?: string; open?: boolean; lifecycle?: Lifecycle } = {}): QuestionRow[] {
    const where: string[] = [];
    const params: string[] = [];
    if (filter.beeId !== undefined) {
      where.push("bee_id = ?");
      params.push(filter.beeId);
    }
    if (filter.lifecycle !== undefined) {
      where.push(`bee_id IN ${BEES_OF_LIFECYCLE}`);
      params.push(filter.lifecycle);
    }
    if (filter.open === true) where.push("status = 'open'");
    else if (filter.open === false) where.push("status <> 'open'");
    const sql = `SELECT * FROM questions${where.length > 0 ? ` WHERE ${where.join(" AND ")}` : ""} ORDER BY asked_at, rowid`;
    return (this.stmt(sql).all(...params) as Row[]).map(mapQuestion);
  }

  // -------------------------------------------------------------------------
  // v6 — seals
  // -------------------------------------------------------------------------

  createSeal(beeId: string, input: CreateSealInput): SealRow {
    const title = requireNonEmpty(input.title, "createSeal: title");
    if (typeof input.body !== "string") throw new CoreError("createSeal: body must be a string");
    const refs = normalizeStringList(input.refs, "createSeal: refs");
    return this.tx(() => {
      this.mustGetBee(beeId);
      const id = input.id ?? randomUUID();
      if (this.getSeal(id)) throw new CoreError(`seal already exists: ${id}`);
      const at = this.now();
      const generation = this.currentRuntime(beeId)?.generation ?? null;
      this.db
        .prepare("INSERT INTO seals(id, bee_id, generation, title, body, refs, created_at) VALUES(?, ?, ?, ?, ?, ?, ?)")
        .run(id, beeId, generation, title, input.body, JSON.stringify(refs), at);
      const seal = this.getSeal(id) as SealRow;
      this.audit("seal.created", beeId, { seal });
      return seal;
    });
  }

  getSeal(id: string): SealRow | null {
    const row = this.stmt("SELECT * FROM seals WHERE id = ?").get(id) as Row | undefined;
    return row ? mapSeal(row) : null;
  }

  mustGetSeal(id: string): SealRow {
    const seal = this.getSeal(id);
    if (!seal) throw new SealNotFoundError(id);
    return seal;
  }

  listSeals(filter: { beeId?: string; lifecycle?: Lifecycle } = {}): SealRow[] {
    const rows = (
      filter.beeId !== undefined
        ? this.stmt("SELECT * FROM seals WHERE bee_id = ? ORDER BY created_at, rowid").all(filter.beeId)
        : filter.lifecycle !== undefined
          ? this.stmt(`SELECT * FROM seals WHERE bee_id IN ${BEES_OF_LIFECYCLE} ORDER BY created_at, rowid`).all(filter.lifecycle)
          : this.stmt("SELECT * FROM seals ORDER BY created_at, rowid").all()
    ) as Row[];
    return rows.map(mapSeal);
  }

  // -------------------------------------------------------------------------
  // v7 — accounts (spec 08): identity rows, limits snapshots, selection cursor
  // -------------------------------------------------------------------------

  private credentialHandoffTx<T>(run: () => T): T {
    const outermost = this.txDepth === 0;
    const synchronous = outermost ? (this.db.prepare("PRAGMA synchronous").get() as Row).synchronous : null;
    if (outermost) this.db.exec("PRAGMA synchronous = FULL");
    try { return this.tx(run); }
    finally { if (outermost) this.db.exec(`PRAGMA synchronous = ${Number(synchronous)}`); }
  }

  credentialHandoffIdentity(): CredentialHandoffIdentity | null {
    const row = this.stmt("SELECT value FROM meta WHERE key = 'credential_handoff_identity'").get() as Row | undefined;
    return row ? JSON.parse(String(row.value)) as CredentialHandoffIdentity : null;
  }

  setCredentialHandoffIdentity(identity: CredentialHandoffIdentity): void {
    this.credentialHandoffTx(() => this.stmt("INSERT INTO meta(key,value) VALUES('credential_handoff_identity',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run(JSON.stringify(identity)));
  }

  getCredentialHandoff(handoffId: string, role: CredentialHandoffRecord["role"]): CredentialHandoffRecord | null {
    const row = this.stmt("SELECT record FROM credential_handoffs WHERE handoff_id = ? AND role = ?").get(handoffId, role) as Row | undefined;
    return row ? JSON.parse(String(row.record)) as CredentialHandoffRecord : null;
  }

  listCredentialHandoffs(): CredentialHandoffRecord[] {
    return (this.stmt("SELECT record FROM credential_handoffs").all() as Row[]).map(row => JSON.parse(String(row.record)) as CredentialHandoffRecord);
  }

  pendingCredentialHandoffs(): CredentialHandoffRecord[] {
    return (this.stmt("SELECT record FROM credential_handoffs WHERE state IN ('exported','failed','aborted') AND (role = 'source' AND (state = 'exported' OR state = 'aborted' AND json_extract(record,'$.releasePeer.earlyRotationPending') = 1) OR role = 'destination' AND COALESCE(json_extract(record,'$.scrubbed'),0) = 0)").all() as Row[]).map(row => JSON.parse(String(row.record)) as CredentialHandoffRecord);
  }

  credentialRecoveryPending(account: string): boolean {
    return Boolean(this.stmt("SELECT 1 FROM credential_handoffs WHERE account = ? AND state = 'committed' AND (json_extract(record,'$.receipt.kind') IN ('stand_down','operator_takeover') OR json_extract(record,'$.releasePeer') IS NOT NULL) LIMIT 1").get(account));
  }

  getLeaseMaterialProof(account: string): { keyId: string; issued: Record<string, string>; authorised: string[]; authorisedKeyId?: string } | null {
    const row = this.stmt("SELECT record FROM lease_material_proofs WHERE account = ?").get(account) as Row | undefined;
    return row ? JSON.parse(String(row.record)) : null;
  }

  hasLeaseMaterialProofs(): boolean {
    return Boolean(this.stmt("SELECT 1 FROM lease_material_proofs LIMIT 1").get());
  }

  putLeaseMaterialProof(account: string, keyId: string, issued: Record<string, string>): void {
    this.tx(() => {
      this.mustGetAccount(account);
      this.stmt("INSERT INTO lease_material_proofs(account, record) VALUES(?, ?) ON CONFLICT(account) DO UPDATE SET record = excluded.record").run(account, JSON.stringify({ keyId, issued, authorised: [] }));
    });
  }

  authoriseLeaseNativeDiscard(account: string, keyId: string, copies: string[]): void {
    this.credentialHandoffTx(() => {
      const previous = this.getLeaseMaterialProof(account);
      if (previous && (previous.authorisedKeyId ?? previous.keyId) === keyId && copies.every(copy => previous.authorised.includes(copy))) return;
      const proof = { keyId: previous?.keyId ?? keyId, authorisedKeyId: keyId, issued: previous?.issued ?? {}, authorised: [...new Set([...(previous && (previous.authorisedKeyId ?? previous.keyId) === keyId ? previous.authorised : []), ...copies])].sort() };
      this.stmt("INSERT INTO lease_material_proofs(account, record) VALUES(?, ?) ON CONFLICT(account) DO UPDATE SET record = excluded.record").run(account, JSON.stringify(proof));
      this.audit("account.lease.native_discard_authorised", null, { account, copies: copies.length, at: this.now() });
    });
  }

  clearLeaseNativeDiscard(account: string): void {
    this.tx(() => {
      const proof = this.getLeaseMaterialProof(account);
      if (proof?.authorised.length) this.stmt("UPDATE lease_material_proofs SET record = ? WHERE account = ?").run(JSON.stringify({ ...proof, authorised: [], authorisedKeyId: undefined }), account);
    });
  }

  recordAccountLeaseGrant(grant: { account: string; harness: string; nodeId: string; authorityNodeId: string; shareId: string; epoch: number; ttlMs: number; expiresAt: number; materialExpiresAt: number | null; authorityInstanceId?: string; generation?: number; fileCount: number; replay?: boolean }): void {
    this.tx(() => { this.audit("account.lease.granted", null, { ...grant, replay: grant.replay === true, mintedAt: this.now() }); });
  }

  /** Replace a recorded RPC result in place (a reserved key settling to its final receipt). */
  updateRpcResult(key: string, result: unknown): void {
    this.tx(() => {
      const changed = this.db.prepare("UPDATE rpc_idempotency SET result = ? WHERE key = ?").run(JSON.stringify(result ?? null), key).changes;
      if (changed !== 1) throw new CoreError(`rpc result ${key} is not recorded`);
    });
  }

  recordAccountLeaseExport(id: string, fileCount: number): void {
    this.tx(() => {
      const account = this.getAccount(id);
      const origin = knownAccountLease(account);
      if (account?.source !== "leased" || !origin) throw new CoreError("Leased account was not found.");
      this.audit("account.lease.exported", null, { account: id, harness: account.harness, authorityInstanceId: origin.authorityInstanceId, authorityNodeId: origin.authorityNodeId,
        shareId: origin.shareId, epoch: origin.epoch, generation: origin.generation, expiresAt: origin.expiresAt, fileCount });
    });
  }

  activeCredentialHandoff(account: string): CredentialHandoffRecord | null {
    const rows = this.stmt("SELECT record FROM credential_handoffs WHERE account = ?").all(account) as Row[];
    return rows.map(row => JSON.parse(String(row.record)) as CredentialHandoffRecord).find(row => !["aborted", "confirmed", "failed", "adopted", "stood_down"].includes(row.state) || row.role === "destination" && ["aborted", "failed"].includes(row.state) && !row.scrubbed) ?? null;
  }

  putCredentialHandoff(record: CredentialHandoffRecord, authority?: AccountCredentialAuthority): CredentialHandoffRecord {
    if (JSON.stringify(this.getCredentialHandoff(record.handoffId, record.role)) === JSON.stringify(record)) return record;
    return this.credentialHandoffTx(() => {
      const previous = this.getCredentialHandoff(record.handoffId, record.role);
      if (JSON.stringify(previous) === JSON.stringify(record)) return record;
      this.stmt("INSERT INTO credential_handoffs(handoff_id,role,account,state,record) VALUES(?,?,?,?,?) ON CONFLICT(handoff_id,role) DO UPDATE SET state=excluded.state,record=excluded.record")
        .run(record.handoffId, record.role, record.account, record.state, JSON.stringify(record));
      this.stmt("INSERT INTO credential_handoff_events(handoff_id,role,state,at) VALUES(?,?,?,?)").run(record.handoffId, record.role, record.state, this.now());
      if (!previous && record.receipt?.kind === "operator_takeover") this.audit("account.credentials.operator_takeover", null, { account: record.account, handoffId: record.handoffId, role: record.role, epoch: record.binding.epoch, reason: "explicit_operator_recovery" });
      if (record.releasePeer && record.releasePeer.outcome !== "pending" && (previous?.releasePeer?.outcome !== record.releasePeer.outcome || record.releasePeer.discardRetainedChain === true && previous?.releasePeer?.discardRetainedChain !== true)) this.audit("account.credentials.release_peer", null, { account: record.account, handoffId: record.handoffId, outcome: record.releasePeer.outcome, requiredEpoch: record.releasePeer.requiredEpoch, rosterVersion: record.releasePeer.roster.version, authorNodeId: record.releasePeer.roster.authorNodeId, authorCounter: record.releasePeer.roster.authorCounter, earlyRotationScheduled: record.releasePeer.earlyRotationPending === true, nativeRecovery: record.releasePeer.nativeRecovery === true, removedPeerNodeId: record.role === "source" ? record.binding.to.nodeId : record.binding.from.nodeId, role: record.role, retainedGeneration: record.releasePeer.retainedGeneration ?? null, retainedUnusableCount: record.releasePeer.retainedUnusableCount ?? 0, reason: record.releasePeer.discardRetainedChain === true ? "explicit_capped_retained_discard" : record.releasePeer.failureReason === "retained_unusable_limit" ? "retained_unusable_limit" : record.releasePeer.mode === "destination_retained_refresh" && record.releasePeer.outcome === "login_required" ? "retained_chain_rejected" : "explicit_removed_peer_recovery" });
      if (record.adoptionRecovery?.retainedGeneration !== previous?.adoptionRecovery?.retainedGeneration && record.adoptionRecovery) this.audit("account.credentials.adopt_retained_unusable", null, { account: record.account, handoffId: record.handoffId, retainedGeneration: record.adoptionRecovery.retainedGeneration, retainedUnusableCount: record.adoptionRecovery.retainedUnusableCount });
      if (record.adoptionRecovery?.discarded && !previous?.adoptionRecovery?.discarded || record.receipt?.kind === "retained_discard_settlement" && previous?.receipt?.kind !== "retained_discard_settlement") this.audit("account.credentials.adopt_retained_discard", null, { account: record.account, handoffId: record.handoffId, role: record.role, retainedGeneration: record.adoptionRecovery?.retainedGeneration ?? record.receipt?.binding.retainedGeneration, reason: "explicit_signed_capped_retained_discard" });
      if (authority) this.putAccountCredentialAuthority(authority);
      return record;
    });
  }

  completeCredentialAdoptionDiscard(record: CredentialHandoffRecord, epoch: number): void {
    this.credentialHandoffTx(() => {
      this.applyAccountUpdate(record.account, { source: "local", leasedFrom: null, status: this.mustGetAccount(record.account).status === "paused" ? "paused" : "auth_needed", statusReason: "Explicit capped retained discard; native login required" }, "explicit signed retained recovery");
      this.putCredentialAuthorityEpoch(record.account, epoch, true);
      this.putCredentialHandoff(record);
    });
  }

  completeCredentialPeerRelease(record: CredentialHandoffRecord, authority?: AccountCredentialAuthority): void {
    const release = record.releasePeer!;
    this.credentialHandoffTx(() => {
      if (release.mode !== "destination_void") this.applyAccountUpdate(record.account, { source: "local", leasedFrom: null, status: this.mustGetAccount(record.account).status === "paused" ? "paused" : release.outcome === "restored" ? "ok" : "auth_needed", statusReason: release.outcome === "restored" ? "Removed peer released; central authority restored" : "Removed peer retains a working login; native login required here" }, "explicit removed peer recovery");
      this.putCredentialAuthorityEpoch(record.account, release.requiredEpoch, release.outcome !== "restored");
      this.putCredentialHandoff(record, authority);
    });
  }

  completeCredentialTakeover(record: CredentialHandoffRecord): void {
    this.credentialHandoffTx(() => {
      this.applyAccountUpdate(record.account, { source: "local", leasedFrom: null, status: "auth_needed", statusReason: "Explicit operator takeover completed; native login required" }, "explicit operator recovery");
      this.putCredentialHandoff(record);
    });
  }

  credentialAuthorityEpoch(account: string): number {
    const row = this.stmt("SELECT epoch FROM credential_authority_epochs WHERE account = ?").get(account) as Row | undefined;
    return row ? Number(row.epoch) : 0;
  }

  credentialAuthorityIsDemoted(account: string): boolean {
    const row = this.stmt("SELECT demoted FROM credential_authority_epochs WHERE account = ?").get(account) as Row | undefined;
    return Number(row?.demoted ?? 0) === 1;
  }

  demoteCredentialAuthority(account: string, epoch: number): void {
    this.tx(() => {
      if (this.credentialAuthorityIsDemoted(account) && this.credentialAuthorityEpoch(account) === epoch) return;
      this.putCredentialAuthorityEpoch(account, epoch, true);
      this.stmt("INSERT INTO credential_handoff_events(handoff_id,role,state,at) VALUES(?,?,?,?)").run(`stand-down:${account}:${epoch}`, "source", "stood_down", this.now());
      if (this.mustGetAccount(account).source !== "leased") this.setAccountStatus(account, "auth_needed", "Authority transferred; install a lease from the new authority or explicitly take over.");
    });
    this.db.exec("PRAGMA wal_checkpoint(FULL)");
  }

  completeCredentialAdoption(record: CredentialHandoffRecord): void {
    this.tx(() => {
      this.applyAccountUpdate(record.account, { source: "local", leasedFrom: null, statusReason: "Central credential authority adopted" }, "central credential authority adopted");
      this.putCredentialAuthorityEpoch(record.account, record.binding.epoch, false);
      if (record.binding.shareId !== undefined && this.mustGetAccount(record.account).shareId === null) this.setAccountShare(record.account, { shareId: record.binding.shareId, epoch: record.binding.epoch });
      this.putCredentialHandoff(record);
    });
    this.db.exec("PRAGMA wal_checkpoint(FULL)");
  }

  getAccountCredentialAuthority(account: string): AccountCredentialAuthority | null {
    const row = this.stmt("SELECT * FROM account_credential_authorities WHERE account = ?").get(account) as Row | undefined;
    return row ? { account, ...(row.authority_instance_id == null ? {} : { authorityInstanceId: String(row.authority_instance_id) }), phase: row.phase as AccountCredentialAuthority["phase"], generation: Number(row.generation),
      expiresAt: row.expires_at == null ? null : Number(row.expires_at), operationKey: row.operation_key as string | null,
      refreshTokenExpiresAt: row.refresh_token_expires_at == null ? null : Number(row.refresh_token_expires_at),
      failure: row.failure == null ? null : JSON.parse(String(row.failure)) as CredentialRefreshFailure,
      updatedAt: Number(row.updated_at),
      ...(row.phase === "handing_off" ? (() => { const handoff = this.activeCredentialHandoff(account); return handoff ? { handoff: { handoffId: handoff.handoffId, nodeId: handoff.binding.to.nodeId, since: handoff.binding.since, state: handoff.state } } : {}; })() : {}) } : null;
  }

  putAccountCredentialAuthority(input: Omit<AccountCredentialAuthority, "updatedAt" | "refreshTokenExpiresAt" | "failure"> & Partial<Pick<AccountCredentialAuthority, "refreshTokenExpiresAt" | "failure">>): AccountCredentialAuthority {
    return this.tx(() => {
      const previous = this.getAccountCredentialAuthority(input.account);
      const authorityInstanceId = input.phase === "disabled" ? previous?.authorityInstanceId
        : previous?.phase !== "disabled" && previous?.authorityInstanceId ? previous.authorityInstanceId : randomUUID();
      const refreshTokenExpiresAt = input.refreshTokenExpiresAt ?? null;
      const failure = input.failure ?? null;
      this.mustGetAccount(input.account);
      const updatedAt = this.now();
      this.stmt(`INSERT INTO account_credential_authorities(account,phase,generation,expires_at,operation_key,updated_at,refresh_token_expires_at,failure,authority_instance_id)
        VALUES(?,?,?,?,?,?,?,?,?) ON CONFLICT(account) DO UPDATE SET phase=excluded.phase,generation=excluded.generation,
        expires_at=excluded.expires_at,operation_key=excluded.operation_key,updated_at=excluded.updated_at,
        refresh_token_expires_at=excluded.refresh_token_expires_at,failure=excluded.failure,authority_instance_id=excluded.authority_instance_id`)
        .run(input.account,input.phase,input.generation,input.expiresAt,input.operationKey,updatedAt,
          refreshTokenExpiresAt,failure === null ? null : JSON.stringify(failure),authorityInstanceId ?? null);
      if (authorityInstanceId !== undefined && authorityInstanceId !== previous?.authorityInstanceId) this.audit("account.credentials.instance", null, { account: input.account, authorityInstanceId, reason: "enrolled" });
      this.touchAccount(input.account, `credential authority ${input.phase}`);
      return this.getAccountCredentialAuthority(input.account)!;
    });
  }

  private mustGetAccount(id: string): AccountRow {
    const account = this.getAccount(id);
    if (!account) throw new AccountNotFoundError(id);
    return account;
  }

  getAccount(id: string): AccountRow | null {
    const row = this.stmt("SELECT * FROM accounts WHERE id = ?").get(id) as Row | undefined;
    return row ? mapAccount(row) : null;
  }

  /** Accounts, registration order (added_at, then id) — the selector's deterministic tie-break order. */
  listAccounts(filter: { harness?: string } = {}): AccountRow[] {
    const rows = (
      filter.harness !== undefined
        ? this.stmt("SELECT * FROM accounts WHERE harness = ? ORDER BY added_at, id").all(filter.harness)
        : this.stmt("SELECT * FROM accounts ORDER BY added_at, id").all()
    ) as Row[];
    return rows.map(mapAccount);
  }

  /**
   * v27 rollback bridge: rows that still require the central credential
   * authority. A bridge build must refuse to start while any such row exists;
   * otherwise its native refresher could consume a chain the authority owns.
   */

  /**
   * v7 — register an account (one row = one provider identity = one
   * run-home). Audited as `account.put {account, outcome:"created"}`; every
   * later field change is `account.put {account, outcome:"updated", changed}`
   * so the mirror row is always the payload verbatim.
   */
  createAccount(input: CreateAccountInput): AccountRow {
    const id = requireNonEmpty(input.id, "createAccount: id");
    const harness = requireNonEmpty(input.harness, "createAccount: harness");
    const homePath = requireNonEmpty(input.homePath, "createAccount: homePath");
    const label = requireNonEmpty(input.label, "createAccount: label");
    if (id === "auto" || id === "rr") throw new CoreError(`createAccount: '${id}' is reserved (an account selection intent)`);
    if (!isAccountId(id)) throw new CoreError("createAccount: id must be a bounded safe account identity");
    const status = input.status ?? "ok";
    if (!(ACCOUNT_STATUSES as readonly string[]).includes(status)) throw new CoreError(`createAccount: status must be one of ${ACCOUNT_STATUSES.join("|")}`);
    const penalty = normalizePenalty(input.penalty ?? 0, "createAccount");
    if (input.native !== undefined && typeof input.native !== "boolean") throw new CoreError("createAccount: native must be a boolean");
    const native = input.native === true;
    knownAccountLease(this.getAccount(id));
    return this.tx(() => {
      if (this.getAccount(id)) throw new CoreError(`account already exists: ${id}`);
      const existingNative = native ? this.nativeAccount(harness) : null;
      if (existingNative) throw new CoreError(`createAccount: ${harness} already has its native account: ${existingNative.id}`);
      const at = this.now();
      const addedAt = input.addedAt ?? at;
      if (!Number.isFinite(addedAt)) throw new CoreError("createAccount: addedAt must be a finite epoch-ms number");
      this.db
        .prepare(
          `INSERT INTO accounts(id, harness, home_path, label, status, penalty, last_login_at, exhausted_at, paused_by, paused_owner, paused_at, native, added_at, updated_at)
           VALUES(?, ?, ?, ?, ?, ?, ?, NULL, ?, NULL, ?, ?, ?, ?)`,
        )
        .run(id, harness, homePath, label, status, penalty, input.lastLoginAt ?? null, status === "paused" ? "operator" : null, status === "paused" ? at : null, native ? 1 : 0, addedAt, at);
      const account = this.mustGetAccount(id);
      this.audit("account.put", null, { account, outcome: "created" });
      return account;
    });
  }

  nativeAccount(harness: string): AccountRow | null {
    const row = this.stmt("SELECT * FROM accounts WHERE harness = ? AND native = 1").get(harness) as Row | undefined;
    return row ? mapAccount(row) : null;
  }

  /** Bees (any lifecycle) bound to the account, by id. */
  beesOnAccount(accountId: string): BeeRow[] {
    const rows = this.stmt(`${BEE_ROW_SELECT} WHERE bees.account = ? ORDER BY bees.id`).all(accountId) as Row[];
    return rows.map(row => this.mapPhoneBee(row));
  }

  /**
   * Everything that still depends on the account, for removal guards
   * (`account.remove`, `account.lease.remove {ifUnreferenced}`):
   * - bees (any lifecycle) bound to it;
   * - unbound legacy bees whose harness home env is the account home (what
   *   `account.backfill` would bind);
   * - bees whose live runtime generation still runs on it: credential-stamped
   *   at admission, or retiring after a swap (`retiringAccount` on the swap's
   *   stop) until that generation is stopped;
   * - bees with an in-flight handoff to it (or, while the source stops, from it);
   * - live admission claims (`claimIds`).
   */
  accountReferences(id: string): { beeIds: string[]; claimIds: string[] } {
    const beeIds = new Set(this.beesOnAccount(id).map(bee => bee.id));
    const account = this.getAccount(id);
    const homeKey = account ? homeEnvFor(account.harness) : undefined;
    if (account && homeKey) {
      const home = credentialHomeKey(account.homePath);
      for (const row of this.stmt("SELECT id, env FROM bees WHERE account IS NULL AND agent = ?").all(account.harness) as Row[]) {
        let env: Record<string, unknown> = {};
        try { env = JSON.parse(String(row.env ?? "{}")) as Record<string, unknown>; } catch { /* unreadable env: no home claim */ }
        const value = env[homeKey];
        if (typeof value === "string" && value.length > 0 && credentialHomeKey(value) === home) beeIds.add(String(row.id));
      }
    }
    for (const beeId of this.liveAccountRuntimes(id)) beeIds.add(beeId);
    const handoffs = this.stmt(`SELECT DISTINCT bee_id FROM bee_handoffs
      WHERE (to_account = ? AND phase IN ('stopping','summarizing','starting'))
         OR (from_account = ? AND phase = 'stopping')`).all(id, id) as Row[];
    for (const row of handoffs) beeIds.add(String(row.bee_id));
    const claimIds = this.listUnreconciledAccountAdmissions(this.now(), { account: id }).map(claim => claim.id);
    return { beeIds: [...beeIds].sort(), claimIds };
  }

  /**
   * Bees whose live (not yet stopped) runtime generation still uses the
   * account's credential: bound to it, credential-stamped on it at admission,
   * retiring from it after a swap (`retiringAccount` on the swap's stop), or
   * launched with its home as the effective credential home (recorded at
   * launch from the resolved spawn env, so an agent alias, a symlinked or
   * agent-configured home, or a later bee.setEnv does not hide it). Each
   * holds until the generation's exit is observed.
   */
  liveAccountRuntimes(id: string): string[] {
    const beeIds = new Set<string>();
    const live = this.stmt(`SELECT DISTINCT r.bee_id AS bee_id FROM runtimes r
      WHERE r.state != 'stopped' AND (
        EXISTS (SELECT 1 FROM bees b WHERE b.id = r.bee_id AND b.account = ?)
        OR json_extract(r.credential_stamp, '$.account') = ?
        OR EXISTS (SELECT 1 FROM commands c WHERE c.bee_id = r.bee_id AND c.verb = 'stop'
          AND c.target_generation = r.generation AND json_extract(c.args, '$.retiringAccount') = ?))`).all(id, id, id) as Row[];
    for (const row of live) beeIds.add(String(row.bee_id));
    const account = this.getAccount(id);
    if (account && homeEnvFor(account.harness)) {
      const home = credentialHomeKey(account.homePath);
      for (const row of this.stmt("SELECT bee_id, generation FROM runtimes WHERE state != 'stopped'").all() as Row[]) {
        const record = this.launchHomeRecord(String(row.bee_id), Number(row.generation));
        // A current record names the home, or (`unknown`) marks a generation
        // adopted without one whose process the daemon proved alive: it could
        // be using any account home. No current record counts for nothing;
        // the daemon settles those (settleUnknownLaunchHomes).
        if (record && (record.home === home || record.unknown)) beeIds.add(String(row.bee_id));
      }
    }
    return [...beeIds].sort();
  }

  /**
   * Record the credential home a launching generation actually runs with
   * (the resolved home env of its spawn, symlinks resolved). Kept per bee
   * until the next launch replaces it; it counts only while that generation
   * is not stopped (liveAccountRuntimes).
   */
  recordRuntimeCredentialHome(beeId: string, generation: number, home: string | null, cwd: string): void {
    // A relative home resolves against the process's launch cwd, as the
    // harness resolves it; null records "no home variable" (known).
    this.writeLaunchHomeRecord(beeId, { v: LAUNCH_HOME_RECORD_VERSION, generation, home: home === null ? null : credentialHomeKey(resolvePath(cwd, home)) });
  }

  /**
   * Settle a live generation that has no current launch record (launched by
   * an older daemon, or recorded before the record was versioned): `alive`
   * (its process proven to be the launched one) makes it count for every
   * account home until its exit is observed; otherwise it counts for none.
   */
  recordUnknownLaunchHome(beeId: string, generation: number, alive: boolean): void {
    const current = this.launchHomeRecord(beeId, generation);
    if (current && current.home === null && current.unknown === alive) return;
    this.writeLaunchHomeRecord(beeId, { v: LAUNCH_HOME_RECORD_VERSION, generation, home: null, unknown: alive });
  }

  /** Live generations whose launch home is unknown: no current record, or one marked `unknown` (re-proven while it lasts). */
  unknownLaunchHomes(): Array<{ beeId: string; generation: number }> {
    return (this.stmt("SELECT bee_id, generation FROM runtimes WHERE state != 'stopped' ORDER BY bee_id").all() as Row[])
      .map(row => ({ beeId: String(row.bee_id), generation: Number(row.generation) }))
      .filter(({ beeId, generation }) => { const record = this.launchHomeRecord(beeId, generation); return !record || record.unknown; });
  }

  private launchHomeRecord(beeId: string, generation: number): { home: string | null; unknown: boolean } | null {
    const row = this.stmt("SELECT value FROM meta WHERE key = ?").get(`runtime_credential_home:${beeId}`) as Row | undefined;
    if (!row) return null;
    try {
      const record = JSON.parse(String(row.value)) as { v?: unknown; generation?: unknown; home?: unknown; unknown?: unknown };
      // Records from before the version stamp (never shipped) are not trusted.
      if (record.v !== LAUNCH_HOME_RECORD_VERSION || record.generation !== generation) return null;
      return { home: typeof record.home === "string" ? record.home : null, unknown: record.unknown === true };
    } catch { return null; }
  }

  private writeLaunchHomeRecord(beeId: string, record: Record<string, unknown>): void {
    this.tx(() => {
      this.stmt("INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value")
        .run(`runtime_credential_home:${beeId}`, JSON.stringify(record));
    });
  }

  /**
   * Why the bee is not quiet right now, or null. Quiet = its current runtime
   * is idle or stopped, no turn is open on it (a delivery opens the turn in
   * the same transaction that marks the message delivered, before the
   * runtime reports it), no delivery is written-but-unconfirmed or of unknown
   * outcome, and no lifecycle command is queued or running for it.
   */
  beeBusyReason(beeId: string): { reason: "runtime_working" | "turn_open" | "delivery_in_flight" | "lifecycle_pending" | "stopping"; runtimeState: RuntimeState | null } | null {
    const runtime = this.currentRuntime(beeId);
    const runtimeState = runtime?.state ?? null;
    if (runtimeState === "booting" || runtimeState === "running") return { reason: "runtime_working", runtimeState };
    if (runtime && runtime.state !== "stopped" && this.openTurnOf(beeId, runtime.generation) !== null) return { reason: "turn_open", runtimeState };
    if (runtime && runtime.state !== "stopped" && this.listDeliveryConfirmationIntents(beeId).some(intent => intent.generation === runtime.generation
      && (intent.state === "awaiting_confirmation" || (intent as { reason?: string }).reason === "unknown"))) return { reason: "delivery_in_flight", runtimeState };
    const pending = this.stmt(`SELECT 1 FROM commands WHERE bee_id = ? AND status IN ('queued','running')
      AND verb IN ('stop','revive','spawn','send_wake','archive','delete') LIMIT 1`).get(beeId);
    if (pending) return { reason: "lifecycle_pending", runtimeState };
    // A dispatched stop settles before the runtime's exit is observed: the
    // generation stays busy until that exit lands.
    if (runtime && runtime.state !== "stopped" && this.stmt(`SELECT 1 FROM commands WHERE bee_id = ? AND verb = 'stop'
      AND status = 'done' AND target_generation = ? LIMIT 1`).get(beeId, runtime.generation)) return { reason: "stopping", runtimeState };
    return null;
  }

  /**
   * A whenIdle swap's stop fences new turns on the generation it stops: no
   * mail is delivered to it, so nothing is appended to the transcript the
   * swap already carried; the mail waits for the next generation.
   */
  turnsFencedByStop(beeId: string, generation: number): boolean {
    return this.stmt(`SELECT 1 FROM commands WHERE bee_id = ? AND verb = 'stop' AND target_generation = ?
      AND json_extract(args, '$.fenceNewTurns') IS 1 LIMIT 1`).get(beeId, generation) !== undefined;
  }

  /**
   * Durable intent to forget a removed account's disabled credential backup.
   * Written in the transaction that deletes the row, so a crash or failed
   * cleanup never leaves the row restored with its backup gone: the daemon
   * finishes the forget later, keyed by the removed incarnation (`addedAt`).
   */
  listAccountCredentialForgets(): Array<{ account: AccountRow; removedAt: number }> {
    return (this.stmt("SELECT value FROM meta WHERE key LIKE 'account_credential_forget:%' ORDER BY key").all() as Row[])
      .map(row => JSON.parse(String(row.value)) as { account: AccountRow; removedAt: number });
  }

  clearAccountCredentialForget(id: string, addedAt: number): void {
    this.tx(() => {
      const key = `account_credential_forget:${id}`;
      const row = this.stmt("SELECT value FROM meta WHERE key = ?").get(key) as Row | undefined;
      if (!row || (JSON.parse(String(row.value)) as { account: AccountRow }).account.addedAt !== addedAt) return;
      this.stmt("DELETE FROM meta WHERE key = ?").run(key);
    });
  }

  /**
   * A guarded lease removal retires the share's grant on this node: a later
   * install of the same share at a lower epoch, or at the same epoch without
   * a later expiry, is a replay of a retired grant.
   */
  leaseRetirement(shareId: string): { shareId: string; epoch: number; expiresAt: number | null } | null {
    const row = this.stmt("SELECT value FROM meta WHERE key = ?").get(`lease_retired_share:${shareId}`) as Row | undefined;
    return row ? JSON.parse(String(row.value)) as { shareId: string; epoch: number; expiresAt: number | null } : null;
  }

  /** The floor is per share (the authority-minted, node-independent identity), never per local row id; it only rises. */
  private applyLeaseRetirement(retired: { shareId: string; epoch: number; expiresAt: number | null }): void {
    const previous = this.leaseRetirement(retired.shareId);
    if (previous && (previous.epoch > retired.epoch
      || previous.epoch === retired.epoch && (previous.expiresAt === null || retired.expiresAt !== null && previous.expiresAt >= retired.expiresAt))) return;
    this.stmt("INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(`lease_retired_share:${retired.shareId}`, JSON.stringify(retired));
  }

  /**
   * Guarded lease removal commits its revocation before deleting material;
   * this journal records the cleanup still owed. Row deletion and lease
   * reinstall are fenced while it is pending; boot resumes it.
   */
  leaseCleanupPending(id: string): boolean {
    return this.stmt("SELECT 1 FROM meta WHERE key = ?").get(`lease_cleanup:${id}`) !== undefined;
  }

  listLeaseCleanups(): string[] {
    return (this.stmt("SELECT key FROM meta WHERE key LIKE 'lease_cleanup:%' ORDER BY key").all() as Row[]).map(row => String(row.key).slice("lease_cleanup:".length));
  }

  clearLeaseCleanup(id: string): void {
    this.tx(() => { this.stmt("DELETE FROM meta WHERE key = ?").run(`lease_cleanup:${id}`); });
  }

  /**
   * `account.lease.remove {ifUnreferenced}`: in ONE transaction, refuse while
   * anything references the leased copy (typed AccountReferencedError), else
   * revoke it and record its retirement. Material cleanup runs after commit.
   */
  retireAccountLeaseIfUnreferenced(id: string): AccountRow {
    return this.tx(() => {
      const references = this.accountReferences(id);
      if (references.beeIds.length > 0 || references.claimIds.length > 0) throw new AccountReferencedError(id, references.beeIds, references.claimIds);
      const revoked = this.revokeAccountLease(id);
      const lease = knownAccountLease(revoked);
      if (lease) this.applyLeaseRetirement({ shareId: lease.shareId, epoch: lease.epoch, expiresAt: lease.expiresAt ?? null });
      this.stmt("INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(`lease_cleanup:${id}`, JSON.stringify({ since: this.now() }));
      return revoked;
    });
  }

  /**
   * v7/v28 — remove an account. REFUSES (typed AccountReferencedError) while
   * anything in `accountReferences` depends on it. The limits row cascades.
   * `forgetCredentialBackup` journals the backup forget with the deletion.
   */
  removeAccount(id: string, opts: { forgetCredentialBackup?: boolean; expectedAddedAt?: number } = {}): AccountRow {
    return this.tx(() => {
      const account = this.mustGetAccount(id);
      if (opts.expectedAddedAt !== undefined && account.addedAt !== opts.expectedAddedAt) throw new AccountNotFoundError(id);
      const { beeIds: referenced, claimIds: claims } = this.accountReferences(id);
      if (referenced.length > 0 || claims.length > 0) throw new AccountReferencedError(id, referenced, claims);
      if (opts.forgetCredentialBackup) {
        this.stmt("INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value")
          .run(`account_credential_forget:${id}`, JSON.stringify({ account, removedAt: this.now() }));
      }
      // v16: login flows belong to the account; audit each removal explicitly
      // so mirrors fold them without re-deriving the cascade.
      for (const flow of this.listLoginFlows({ account: id })) {
        this.stmt("DELETE FROM login_flows WHERE id = ?").run(flow.id);
        this.audit("login_flow.removed", null, { flowId: flow.id, account: id, reason: "account_removed" });
      }
      for (const pin of this.listAccountPins()) {
        if (pin.account !== id) continue;
        this.stmt("DELETE FROM meta WHERE key = ?").run(`account_pin:${pin.scope}:${pin.id}`);
        this.audit("account.pin", null, { action: "clear", previous: pin, reason: "account_removed" });
      }
      this.stmt("DELETE FROM accounts WHERE id = ?").run(id);
      // A cursor pointing at the removed account is stale but harmless (the
      // rotation treats an unknown last id as "start over"); drop it anyway
      // so the dump stays tidy.
      const cursor = this.getSelectionCursor(account.harness);
      if (cursor && cursor.lastAccountId === id) {
        this.stmt("DELETE FROM selection_cursors WHERE harness = ?").run(account.harness);
      }
      this.audit("account.removed", null, {
        accountId: id,
        harness: account.harness,
        removedAt: this.now(),
        cursorCleared: cursor?.lastAccountId === id,
      });
      return account;
    });
  }

  private applyAccountUpdate(id: string, patch: Partial<Pick<AccountRow, "status" | "statusReason" | "refreshTokenExpiresAt" | "penalty" | "weeklyCeiling" | "lastLoginAt" | "exhaustedAt" | "homePath" | "label" | "pausedBy" | "pausedOwner" | "pausedAt" | "source" | "leasedFrom" | "shareId" | "shareEpoch">>, reason: string | null): { account: AccountRow; applied: boolean } {
    const before = this.mustGetAccount(id);
    knownAccountLease(before);
    const at = this.now();
    // The reason given for a status change stays on the row; an explicit statusReason wins.
    const statusReason = "statusReason" in patch ? patch.statusReason ?? null
      : patch.status !== undefined && patch.status !== before.status ? reason : before.statusReason;
    const next: AccountRow = { ...before, ...patch, statusReason, ...pauseFieldsFor(before, patch, at) };
    const changed = (Object.keys(next) as Array<keyof AccountRow>).filter((k) => k !== "updatedAt" && before[k] !== next[k]);
    if (changed.length === 0) return { account: before, applied: false };
    if (next.status === "paused" && next.pausedBy === "operator" && (before.status !== "paused" || before.pausedBy !== "operator")) {
      for (const bee of this.beesOnAccount(id)) this.cancelAuthDeathRecovery(bee.id);
    } else if (next.homePath !== before.homePath || next.source !== before.source || knownAccountLease(next)?.revokedAt != null && knownAccountLease(before)?.revokedAt == null) {
      for (const bee of this.beesOnAccount(id)) this.invalidateAuthDeathRecovery(bee.id);
    }
    this.db
      .prepare(
        "UPDATE accounts SET status = ?, status_reason = ?, refresh_token_expires_at = ?, penalty = ?, weekly_ceiling = ?, last_login_at = ?, exhausted_at = ?, home_path = ?, label = ?, paused_by = ?, paused_owner = ?, paused_at = ?, source = ?, leased_from = ?, share_id = ?, share_epoch = ?, updated_at = ? WHERE id = ?",
      )
      .run(next.status, next.statusReason, next.refreshTokenExpiresAt, next.penalty, next.weeklyCeiling, next.lastLoginAt, next.exhaustedAt, next.homePath, next.label, next.pausedBy, next.pausedOwner, next.pausedAt, next.source, knownAccountLease(next) === null ? null : JSON.stringify(knownAccountLease(next)), next.shareId, next.shareEpoch, at, id);
    const account = this.mustGetAccount(id);
    this.audit("account.put", null, { account, outcome: "updated", changed, previous: Object.fromEntries(changed.map((k) => [k, before[k]])), reason });
    return { account, applied: true };
  }

  returnAdoptedAccountToLocal(id: string): AccountRow {
    return this.tx(() => this.applyAccountUpdate(id, { source: "local", leasedFrom: null, lastLoginAt: null, refreshTokenExpiresAt: null, statusReason: "Native backup retained; credentials absent. Log in locally or adopt a new lease." }, "native backup retained; credentials absent").account);
  }

  revokeAccountLease(id: string): AccountRow {
    return this.tx(() => {
      const before = this.mustGetAccount(id);
      if (before.source !== "leased" || knownAccountLease(before) === null) throw new CoreError("Only a leased account can be revoked");
      if (knownAccountLease(before)!.revokedAt !== null) return before;
      const reason = `Lease revoked; request renewal from ${knownAccountLease(before)!.authorityNodeId}.`;
      return this.applyAccountUpdate(id, { leasedFrom: { ...knownAccountLease(before)!, revokedAt: this.now() }, status: before.status === "paused" ? "paused" : "auth_needed", statusReason: reason }, "lease revoked").account;
    });
  }

  setAccountLease(id: string, leasedFrom: NonNullable<ReturnType<typeof knownAccountLease>>): AccountRow {
    return this.tx(() => {
      const before = this.mustGetAccount(id);
      const share = { shareId: leasedFrom.shareId, shareEpoch: Math.max(before.shareEpoch ?? 0, leasedFrom.epoch, 1) };
      if (before.source === "leased" && JSON.stringify(knownAccountLease(before)) === JSON.stringify(leasedFrom) && before.shareId === share.shareId && before.shareEpoch === share.shareEpoch) return before;
      return this.applyAccountUpdate(id, { source: "leased", leasedFrom, ...share }, "lease installed").account;
    });
  }

  /**
   * H6: the credential share and its authority epoch on the row. The share
   * id is set once and never replaced here (a lease install may move a row to
   * its lessor's share); the epoch never falls.
   */
  setAccountShare(id: string, share: { shareId: string; epoch: number }): AccountRow {
    if (typeof share.shareId !== "string" || share.shareId.length === 0) throw new CoreError("setAccountShare: shareId must be a non-empty string");
    if (!Number.isSafeInteger(share.epoch) || share.epoch < 1) throw new CoreError("setAccountShare: epoch must be a positive integer");
    return this.tx(() => {
      const before = this.mustGetAccount(id);
      if (before.shareId !== null && before.shareId !== share.shareId) throw new CoreError(`setAccountShare: account ${id} already belongs to share ${before.shareId}`);
      const shareEpoch = Math.max(before.shareEpoch ?? 0, share.epoch);
      if (before.shareId === share.shareId && before.shareEpoch === shareEpoch) return before;
      return this.applyAccountUpdate(id, { shareId: share.shareId, shareEpoch }, "share recorded").account;
    });
  }

  /** The handoff plane moved the share's authority epoch: the row's epoch follows it (never falls). */
  private putCredentialAuthorityEpoch(account: string, epoch: number, demoted: boolean): void {
    this.stmt("INSERT INTO credential_authority_epochs(account,epoch,demoted) VALUES(?,?,?) ON CONFLICT(account) DO UPDATE SET epoch=excluded.epoch,demoted=excluded.demoted").run(account, epoch, demoted ? 1 : 0);
    const row = this.mustGetAccount(account);
    if (epoch >= 1 && (row.shareEpoch ?? 0) < epoch) this.applyAccountUpdate(account, { shareEpoch: epoch }, demoted ? "authority epoch raised; this node stood down" : "authority epoch raised");
  }

  /**
   * v7 — set the account status (ok | auth_needed | paused). `reason` is the
   * evidence; v35 keeps it on the row as `statusReason` whenever the status
   * changes. Restating `auth_needed` with new evidence replaces the reason,
   * because that reason is what the operator acts on. Identical = silent
   * no-op; so is ok/auth_needed on a paused account (the pause outranks auth
   * health until its holder lifts it).
   */
  setAccountStatus(id: string, status: AccountStatus, reason?: string): { account: AccountRow; applied: boolean } {
    if (!(ACCOUNT_STATUSES as readonly string[]).includes(status)) throw new CoreError(`setAccountStatus: status must be one of ${ACCOUNT_STATUSES.join("|")}`);
    return this.tx(() => {
      const before = this.mustGetAccount(id);
      // v34: a pause is held by its owner. Auth-health evidence (ok /
      // auth_needed) never lifts it, however stale the caller's snapshot was;
      // only `unpauseAccount` by the holder (or forced) does.
      if (before.status === "paused" && status !== "paused") return { account: before, applied: false };
      const restated = before.status === status && status === "auth_needed" && reason !== undefined;
      return this.applyAccountUpdate(id, { status, ...(restated ? { statusReason: reason } : {}) }, reason ?? null);
    });
  }

  /** v35 — when the provider login itself ends, as the last token response said. Identical = silent no-op. */
  setAccountRefreshTokenExpiry(id: string, refreshTokenExpiresAt: number | null, reason: string): { account: AccountRow; applied: boolean } {
    if (refreshTokenExpiresAt !== null && !Number.isSafeInteger(refreshTokenExpiresAt)) throw new CoreError("setAccountRefreshTokenExpiry: refreshTokenExpiresAt must be epoch ms or null");
    return this.tx(() => this.applyAccountUpdate(id, { refreshTokenExpiresAt }, reason));
  }

  /**
   * v33 — pause the account on behalf of `pause.by` (+ external owner id).
   * An account already paused by a DIFFERENT owner keeps that owner and
   * returns `applied:false` with the holder unless `force` takes it over.
   */
  pauseAccount(id: string, pause: AccountPause, options: { force?: boolean; reason?: string } = {}): { account: AccountRow; applied: boolean; heldBy: AccountPause | null } {
    const by = requirePauseOwner(pause.by, "pauseAccount");
    const owner = normalizePauseOwnerId(by, pause.owner, "pauseAccount");
    return this.tx(() => {
      const before = this.mustGetAccount(id);
      const held = pauseOf(before);
      if (held && !options.force && !samePause(held, { by, owner })) return { account: before, applied: false, heldBy: held };
      const res = this.applyAccountUpdate(id, { status: "paused", pausedBy: by, pausedOwner: owner }, options.reason ?? `${pauseLabel({ by, owner })} pause`);
      return { ...res, heldBy: null };
    });
  }

  /**
   * v33 — lift the account's pause. `next` is the honest post-pause status the
   * caller derived (ok | auth_needed). Only the holder (or `force`) lifts it: a
   * foreign holder is returned in `heldBy` with `applied:false`.
   */
  unpauseAccount(id: string, pause: AccountPause, next: Exclude<AccountStatus, "paused">, options: { force?: boolean; reason?: string } = {}): { account: AccountRow; applied: boolean; heldBy: AccountPause | null } {
    const by = requirePauseOwner(pause.by, "unpauseAccount");
    const owner = normalizePauseOwnerId(by, pause.owner, "unpauseAccount");
    return this.tx(() => {
      const before = this.mustGetAccount(id);
      const held = pauseOf(before);
      if (!held) return { account: before, applied: false, heldBy: null };
      if (!options.force && !samePause(held, { by, owner })) return { account: before, applied: false, heldBy: held };
      const res = this.applyAccountUpdate(id, { status: next }, options.reason ?? `${pauseLabel({ by, owner })} unpause${options.force && !samePause(held, { by, owner }) ? ` (forced over ${pauseLabel(held)})` : ""}`);
      return { ...res, heldBy: null };
    });
  }

  /** v7 — the operator's placement penalty (0..100 effective-load points; 0 clears). */
  setAccountPenalty(id: string, penalty: number): { account: AccountRow; applied: boolean } {
    const value = normalizePenalty(penalty, "setAccountPenalty");
    return this.tx(() => this.applyAccountUpdate(id, { penalty: value }, "operator"));
  }

  setAccountWeeklyCeiling(id: string, ceiling: number | null): { account: AccountRow; applied: boolean } {
    const value = normalizeWeeklyCeiling(ceiling, "setAccountWeeklyCeiling");
    return this.tx(() => this.applyAccountUpdate(id, { weeklyCeiling: value }, "operator"));
  }

  /** `claude.connectors.v1`: the operator's per-login scope. Audited as `account.put` only when the effective scope moves. */
  setAccountClaudeAiConnectors(id: string, scope: ClaudeAiConnectorsScope): { account: AccountRow; applied: boolean } {
    if (!(CLAUDE_AI_CONNECTORS_SCOPES as readonly string[]).includes(scope)) throw new CoreError(`setAccountClaudeAiConnectors: scope must be one of ${CLAUDE_AI_CONNECTORS_SCOPES.join(", ")}`);
    return this.tx(() => {
      const before = this.mustGetAccount(id);
      knownAccountLease(before);
      if (before.harness !== "claude" || before.source !== "local") throw new CoreError(`setAccountClaudeAiConnectors: account ${id} is not a local Claude account`);
      const stored = (this.stmt("SELECT claude_ai_connectors FROM accounts WHERE id = ?").get(id) as Row).claude_ai_connectors;
      if (stored === scope) return { account: before, applied: false };
      if (before.claudeAiConnectors === scope) {
        this.stmt("UPDATE accounts SET claude_ai_connectors = ? WHERE id = ?").run(scope, id);
        return { account: before, applied: false };
      }
      this.stmt("UPDATE accounts SET claude_ai_connectors = ?, updated_at = ? WHERE id = ?").run(scope, this.now(), id);
      const account = this.mustGetAccount(id);
      this.audit("account.put", null, { account, outcome: "updated", changed: ["claudeAiConnectors", "updatedAt"], previous: { claudeAiConnectors: before.claudeAiConnectors, updatedAt: before.updatedAt }, reason: "operator" });
      return { account, applied: true };
    });
  }

  /** The kernel attestation stored for this bee; null when there is none or it does not name this bee. */
  claudeConnectorsGrant(beeId: string): ClaudeConnectorsGrant | null {
    const row = this.stmt("SELECT grant_json FROM bee_claude_connector_grants WHERE bee_id = ?").get(beeId) as Row | undefined;
    return row ? parseClaudeConnectorsGrant(row.grant_json, beeId) : null;
  }

  /** Replace (or with null, revoke) a bee's grant. Grants live outside the bee row, so no copy of a bee carries one. */
  setClaudeConnectorsGrant(beeId: string, grant: ClaudeConnectorsGrant | null): { applied: boolean } {
    return this.tx(() => {
      this.mustGetBee(beeId);
      const before = this.claudeConnectorsGrant(beeId);
      if (grant === null) {
        const staged = this.stmt("UPDATE bee_claude_connector_staged_grants SET grant_json = NULL WHERE bee_id = ? AND grant_json IS NOT NULL").run(beeId).changes > 0;
        const held = this.stmt("DELETE FROM bee_claude_connector_grants WHERE bee_id = ?").run(beeId).changes > 0;
        return { applied: staged || held };
      }
      if (parseClaudeConnectorsGrant(JSON.stringify(grant), beeId) === null) throw new CoreError("setClaudeConnectorsGrant: invalid grant");
      if (before && sameClaudeConnectorsGrant(before, grant)) return { applied: false };
      this.stmt("INSERT INTO bee_claude_connector_grants(bee_id, grant_json, attested_at) VALUES(?, ?, ?) ON CONFLICT(bee_id) DO UPDATE SET grant_json = excluded.grant_json, attested_at = excluded.attested_at")
        .run(beeId, JSON.stringify(grant), grant.attestedAt);
      return { applied: true };
    });
  }

  /** Stage a handoff's attestation (null revokes); only its switch installs it. */
  stageClaudeConnectorsGrant(handoffId: string, grant: ClaudeConnectorsGrant | null): void {
    this.tx(() => {
      const handoff = this.mustBeeHandoff(handoffId);
      if (grant !== null && parseClaudeConnectorsGrant(JSON.stringify(grant), handoff.beeId) === null) throw new CoreError("stageClaudeConnectorsGrant: invalid grant");
      this.stmt("INSERT INTO bee_claude_connector_staged_grants(handoff_id, bee_id, grant_json) VALUES(?, ?, ?) ON CONFLICT(handoff_id) DO UPDATE SET grant_json = excluded.grant_json")
        .run(handoffId, handoff.beeId, grant === null ? null : JSON.stringify(grant));
    });
  }

  /** Whether an admitted handoff carries an attestation or revocation for this bee that its switch will install. */
  hasStagedClaudeConnectorsGrant(beeId: string): boolean {
    return this.stmt("SELECT 1 FROM bee_claude_connector_staged_grants WHERE bee_id = ?").get(beeId) !== undefined;
  }

  /**
   * A runtime that does not know staged grants may have finished or failed their handoffs. A
   * switch it made never installed the stage, so the bee's grant no longer matches its harness
   * and account: drop it and require a fresh attestation. A handoff that failed before switching
   * discards its stage; an active one keeps it.
   */
  private reconcileStagedClaudeConnectorsGrants(): void {
    const rows = this.stmt(`SELECT s.handoff_id, s.bee_id, h.phase, h.target_generation FROM bee_claude_connector_staged_grants s
      LEFT JOIN bee_handoffs h ON h.id = s.handoff_id`).all() as Row[];
    for (const row of rows) {
      const switched = row.target_generation !== null || row.phase === "starting" || row.phase === "complete";
      if (row.phase !== null && !switched && row.phase !== "failed") continue;
      if (switched) this.stmt("DELETE FROM bee_claude_connector_grants WHERE bee_id = ?").run(String(row.bee_id));
      this.stmt("DELETE FROM bee_claude_connector_staged_grants WHERE handoff_id = ?").run(String(row.handoff_id));
    }
  }

  /** The grant a bee holds once this handoff switches: its staged attestation over the bee's pins, else the bee's own grant. */
  claudeConnectorsGrantAfterHandoff(handoffId: string): ClaudeConnectorsGrant | null {
    const handoff = this.mustBeeHandoff(handoffId);
    const current = this.claudeConnectorsGrant(handoff.beeId);
    const staged = this.stmt("SELECT grant_json FROM bee_claude_connector_staged_grants WHERE handoff_id = ?").get(handoffId) as Row | undefined;
    if (!staged) return current;
    if (staged.grant_json === null) return null;
    const grant = parseClaudeConnectorsGrant(staged.grant_json, handoff.beeId);
    return grant ? { ...grant, identities: { ...(current?.identities ?? {}), ...grant.identities } } : null;
  }

  private installStagedClaudeConnectorsGrant(handoffId: string, beeId: string): void {
    if (!this.stmt("SELECT 1 FROM bee_claude_connector_staged_grants WHERE handoff_id = ?").get(handoffId)) return;
    this.setClaudeConnectorsGrant(beeId, this.claudeConnectorsGrantAfterHandoff(handoffId));
    this.discardStagedClaudeConnectorsGrant(handoffId);
  }

  private discardStagedClaudeConnectorsGrant(handoffId: string): void {
    this.stmt("DELETE FROM bee_claude_connector_staged_grants WHERE handoff_id = ?").run(handoffId);
  }

  /** The login identity verified for one credential revision of the account; a null fingerprint is an unverified login. */
  accountLoginIdentity(accountId: string): AccountLoginIdentity | null {
    const row = this.stmt("SELECT fingerprint, revision, login_at FROM account_login_identities WHERE account = ?").get(accountId) as Row | undefined;
    return row ? { fingerprint: (row.fingerprint as string | null) ?? null, revision: (row.revision as string | null) ?? null, loginAt: row.login_at === null ? null : Number(row.login_at) } : null;
  }

  recordAccountLoginIdentity(accountId: string, identity: AccountLoginIdentity): void {
    this.tx(() => {
      this.mustGetAccount(accountId);
      this.stmt("INSERT INTO account_login_identities(account, fingerprint, revision, login_at) VALUES(?, ?, ?, ?) ON CONFLICT(account) DO UPDATE SET fingerprint = excluded.fingerprint, revision = excluded.revision, login_at = excluded.login_at")
        .run(accountId, identity.fingerprint, identity.revision, identity.loginAt);
    });
  }

  /** Pin the login a grant first runs on for an account; an existing pin never moves. */
  pinClaudeConnectorsIdentity(beeId: string, accountId: string, fingerprint: string): boolean {
    return this.tx(() => {
      const grant = this.claudeConnectorsGrant(beeId);
      if (!grant || Object.hasOwn(grant.identities, accountId)) return false;
      const next: ClaudeConnectorsGrant = { ...grant, identities: { ...grant.identities, [accountId]: fingerprint } };
      this.stmt("UPDATE bee_claude_connector_grants SET grant_json = ? WHERE bee_id = ?").run(JSON.stringify(next), beeId);
      return true;
    });
  }

  /** The claude.ai connector decision a generation launched with. */
  recordRuntimeClaudeAiConnectors(beeId: string, generation: number, reason: ClaudeAiConnectorsReason): void {
    if (!(CLAUDE_AI_CONNECTORS_REASONS as readonly string[]).includes(reason)) throw new CoreError(`recordRuntimeClaudeAiConnectors: unknown reason ${reason}`);
    this.tx(() => {
      const runtime = this.stmt("SELECT claude_ai_connectors FROM runtimes WHERE bee_id = ? AND generation = ?").get(beeId, generation) as Row | undefined;
      if (!runtime || runtime.claude_ai_connectors === reason) return;
      this.stmt("UPDATE runtimes SET claude_ai_connectors = ? WHERE bee_id = ? AND generation = ?").run(reason, beeId, generation);
      const current = this.currentRuntime(beeId);
      if (current?.generation === generation) this.audit("runtime.updated", beeId, { runtime: current });
    });
  }

  accountCredentialAttention(id: string): "live_chain_ambiguous" | "keychain_publication_failed" | null {
    const row = this.stmt("SELECT cause FROM account_credential_attention WHERE account = ?").get(id) as Row | undefined;
    return row ? String(row.cause) as "live_chain_ambiguous" | "keychain_publication_failed" : null;
  }

  accountCredentialPublication(id: string): { hash: string; expiresAt: number } | null {
    const row = this.stmt("SELECT intended_hash,intended_expires_at FROM account_credential_attention WHERE account = ? AND cause = 'keychain_publication_failed'").get(id) as Row | undefined;
    return row ? { hash: String(row.intended_hash), expiresAt: Number(row.intended_expires_at) } : null;
  }

  setAccountCredentialAttention(id: string, cause: "live_chain_ambiguous" | "keychain_publication_failed" | null, publication?: { hash: string; expiresAt: number }): void {
    if (cause === "keychain_publication_failed" && (!publication || !/^[a-f0-9]{64}$/.test(publication.hash) || !Number.isSafeInteger(publication.expiresAt))) throw new CoreError("Publication fence requires an intended material digest and expiry");
    this.tx(() => {
      this.mustGetAccount(id);
      const intended = cause === "keychain_publication_failed" ? publication! : null;
      if (this.accountCredentialAttention(id) === cause && JSON.stringify(this.accountCredentialPublication(id)) === JSON.stringify(intended)) return;
      if (cause === null) this.stmt("DELETE FROM account_credential_attention WHERE account = ?").run(id);
      else this.stmt("INSERT INTO account_credential_attention(account,cause,intended_hash,intended_expires_at) VALUES(?,?,?,?) ON CONFLICT(account) DO UPDATE SET cause=excluded.cause,intended_hash=excluded.intended_hash,intended_expires_at=excluded.intended_expires_at").run(id, cause, intended?.hash ?? null, intended?.expiresAt ?? null);
      this.touchAccount(id, cause ? `credential_file_damaged: ${cause}` : "credential source confirmed");
    });
  }

  /** v7 — a completed login: status ok + last_login_at (contrary evidence for auth_needed). */
  recordAccountLogin(id: string, at?: number, loginIdentity: { fingerprint: string; revision: string } | null = null): { account: AccountRow; applied: boolean } {
    return this.tx(() => {
      const before = this.mustGetAccount(id);
      const loginAt = at ?? this.now();
      this.recordAccountLoginIdentity(id, { fingerprint: loginIdentity?.fingerprint ?? null, revision: loginIdentity?.revision ?? null, loginAt });
      // A paused account stays paused (the operator parked it); auth_needed clears.
      const status: AccountStatus = before.status === "paused" ? "paused" : "ok";
      return this.applyAccountUpdate(id, { status, lastLoginAt: loginAt }, "login completed");
    });
  }

  /**
   * v18 — re-publish an account row whose DERIVED facts changed without a
   * stored field changing (a limits probe just verified an imported
   * credential): bump updated_at and audit `account.put {changed:
   * ["updatedAt"], reason}` so the mirror's `credentialHealth` is re-derived
   * at emit. The stored row is otherwise untouched.
   */
  touchAccount(id: string, reason: string): { account: AccountRow } {
    return this.tx(() => {
      const before = this.mustGetAccount(id);
      const at = this.now();
      this.stmt("UPDATE accounts SET updated_at = ? WHERE id = ?").run(at, id);
      const account = this.mustGetAccount(id);
      // Always re-publish (that is the point); only claim a field changed when it did.
      const changed = at === before.updatedAt ? [] : ["updatedAt"];
      this.audit("account.put", null, { account, outcome: "updated", changed, previous: Object.fromEntries(changed.map((k) => [k, before.updatedAt])), reason });
      return { account };
    });
  }

  /** v7 — rate-limit exhaustion evidence on the account (rotation cool-off). null clears. */
  recordAccountExhaustion(id: string, at: number | null): { account: AccountRow; applied: boolean } {
    return this.tx(() => this.applyAccountUpdate(id, { exhaustedAt: at }, at === null ? "provider served a turn" : "rate limit evidence"));
  }

  /** v7 — relabel / re-home (importer + operator edits). */
  updateAccountFields(id: string, patch: { homePath?: string; label?: string }): { account: AccountRow; applied: boolean } {
    const next: { homePath?: string; label?: string } = {};
    if (patch.homePath !== undefined) next.homePath = requireNonEmpty(patch.homePath, "updateAccountFields: homePath");
    if (patch.label !== undefined) next.label = requireNonEmpty(patch.label, "updateAccountFields: label");
    return this.tx(() => {
      const before = this.mustGetAccount(id);
      if (before.native && next.homePath !== undefined && next.homePath !== before.homePath) throw new CoreError(`updateAccountFields: ${id} is a native account; its home is the machine's own and never moves`);
      return this.applyAccountUpdate(id, next, "fields");
    });
  }

  /**
   * v7 — bind (or unbind: null) a bee to an account. The account must exist;
   * the caller (daemon) enforces harness match and derives the home env.
   * Audited `bee.account_set {beeId, account, previous}`; identical = no-op.
   */
  setBeeAccount(beeId: string, account: string | null): { bee: BeeRow; applied: boolean } {
    if (account !== null && (typeof account !== "string" || account.length === 0)) throw new CoreError("setBeeAccount: account must be a non-empty string or null");
    if (account === "auto" || account === "rr") throw new CoreError(`setBeeAccount: account '${account}' is a selection intent, never a stored binding`);
    return this.tx(() => {
      const bee = this.mustGetBee(beeId);
      if (account !== null) this.mustGetAccount(account);
      if (bee.account === account) return { bee, applied: false };
      this.invalidateAuthDeathRecovery(beeId);
      this.stmt("UPDATE bees SET account = ? WHERE id = ?").run(account, beeId);
      this.audit("bee.account_set", beeId, { beeId, account, previous: bee.account });
      return { bee: this.mustGetBee(beeId), applied: true };
    });
  }

  /**
   * v7 — replace a bee's env overrides (the home-env mechanism the account
   * binding derives). Audited `bee.env_set {beeId, env, previous}`; identical
   * = no-op. Takes effect on the NEXT runtime.
   */
  setBeeEnv(beeId: string, env: Record<string, string>): { bee: BeeRow; applied: boolean } {
    if (env === null || typeof env !== "object" || Array.isArray(env) || Object.values(env).some((v) => typeof v !== "string")) {
      throw new CoreError("setBeeEnv: env must be an object of strings");
    }
    return this.tx(() => {
      const bee = this.mustGetBee(beeId);
      const next = { ...env };
      if (JSON.stringify(bee.env) === JSON.stringify(next)) return { bee, applied: false };
      this.invalidateAuthDeathRecovery(beeId);
      this.stmt("UPDATE bees SET env = ? WHERE id = ?").run(JSON.stringify(next), beeId);
      this.audit("bee.env_set", beeId, { beeId, env: next, previous: bee.env });
      return { bee: this.mustGetBee(beeId), applied: true };
    });
  }

  /**
   * v7 — set the fork seed / provider session pair directly (bee.swapAccount:
   * a claude cross-account move resumes the source conversation under a NEW
   * session id via `--resume <seed> --fork-session`, exactly like bee.fork).
   * Audited `bee.session_rekeyed {beeId, forkSeed, previousProviderSessionId}`.
   */
  clearForkSeed(beeId: string): { bee: BeeRow; applied: boolean } {
    return this.tx(() => {
      const bee = this.mustGetBee(beeId);
      if (!bee.forkSeed) return { bee, applied: false };
      this.stmt("UPDATE bees SET fork_seed = NULL WHERE id = ?").run(beeId);
      this.audit("bee.session_rekeyed", beeId, { beeId, forkSeed: null, previousProviderSessionId: null, droppedForkSeed: bee.forkSeed });
      return { bee: this.mustGetBee(beeId), applied: true };
    });
  }

  rekeyBeeSession(beeId: string): { bee: BeeRow; applied: boolean } {
    return this.tx(() => {
      const bee = this.mustGetBee(beeId);
      if (!bee.providerSessionId) return { bee, applied: false };
      this.invalidateAuthDeathRecovery(beeId);
      this.stmt("UPDATE bees SET fork_seed = ?, provider_session_id = NULL WHERE id = ?").run(bee.providerSessionId, beeId);
      this.audit("bee.session_rekeyed", beeId, { beeId, forkSeed: bee.providerSessionId, previousProviderSessionId: bee.providerSessionId });
      return { bee: this.mustGetBee(beeId), applied: true };
    });
  }

  listAccountPins(): import("./types.ts").AccountPin[] {
    return (this.stmt("SELECT value FROM meta WHERE key LIKE 'account_pin:%' ORDER BY key").all() as Row[])
      .map(row => JSON.parse(String(row.value)) as import("./types.ts").AccountPin);
  }

  getAccountPin(scope: import("./types.ts").AccountPinScope, id: string): import("./types.ts").AccountPin | null {
    const row = this.stmt("SELECT value FROM meta WHERE key = ?").get(`account_pin:${scope}:${id}`) as Row | undefined;
    return row ? JSON.parse(String(row.value)) as import("./types.ts").AccountPin : null;
  }

  putAccountPin(pin: Omit<import("./types.ts").AccountPin, "setAt">): import("./types.ts").AccountPin {
    return this.tx(() => {
      const previous = this.getAccountPin(pin.scope, pin.id);
      if (previous && previous.account === pin.account && previous.harness === pin.harness) return previous;
      const stored = { ...pin, setAt: this.now() };
      this.stmt("INSERT INTO meta(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run(`account_pin:${pin.scope}:${pin.id}`, JSON.stringify(stored));
      this.audit("account.pin", null, { action: "set", pin: stored, previous });
      for (const account of new Set([stored.account, previous?.account])) {
        if (account && this.getAccount(account)) this.touchAccount(account, `account pin ${stored.scope} ${stored.id} set`);
      }
      return stored;
    });
  }

  clearAccountPin(scope: import("./types.ts").AccountPinScope, id: string): boolean {
    return this.tx(() => {
      const previous = this.getAccountPin(scope, id);
      if (!previous) return false;
      this.stmt("DELETE FROM meta WHERE key = ?").run(`account_pin:${scope}:${id}`);
      this.audit("account.pin", null, { action: "clear", previous });
      if (this.getAccount(previous.account)) this.touchAccount(previous.account, `account pin ${scope} ${id} cleared`);
      return true;
    });
  }

  accountPinOf(start: { agent: string; tags: readonly string[]; parentId: string | null }, pins: readonly import("./types.ts").AccountPin[] = this.listAccountPins()): import("./types.ts").AccountPin | null {
    const relevant = pins.filter(pin => pin.harness === start.agent);
    if (relevant.length === 0) return null;
    const byKey = new Map(relevant.map(pin => [`${pin.scope}:${pin.id}`, pin]));
    const tagValue = (tags: readonly string[], prefix: string) => tags.find(tag => tag.startsWith(prefix))?.slice(prefix.length);
    let tags = start.tags;
    let parentId = start.parentId;
    const seen = new Set<string>();
    for (let depth = 0; depth < 16; depth += 1) {
      const project = tagValue(tags, "apiary:project=");
      const champion = tagValue(tags, "apiary:champion=");
      const pin = (project !== undefined ? byKey.get(`project:${project}`) : undefined) ?? (champion !== undefined ? byKey.get(`champion:${champion}`) : undefined);
      if (pin) return pin;
      if (!parentId || seen.has(parentId)) return null;
      seen.add(parentId);
      const parent = this.getBee(parentId);
      if (!parent) return null;
      tags = parent.tags;
      parentId = parent.parentId;
    }
    return null;
  }

  getAccountQuotaProbeCadence(account: string): import("./types.ts").AccountQuotaProbeCadence | null {
    const row = this.stmt("SELECT value FROM meta WHERE key = ?").get(`quota_probe:${account}`) as Row | undefined;
    return row ? JSON.parse(String(row.value)) as import("./types.ts").AccountQuotaProbeCadence : null;
  }

  putAccountQuotaProbeCadence(cadence: import("./types.ts").AccountQuotaProbeCadence, reason: string): void {
    this.tx(() => {
      this.stmt("INSERT INTO meta(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run(`quota_probe:${cadence.account}`, JSON.stringify(cadence));
      this.audit("account.quota_probe", null, { cadence, reason });
    });
  }

  getAccountLimits(accountId: string): AccountLimitsRow | null {
    const row = this.stmt("SELECT * FROM account_limits WHERE account = ?").get(accountId) as Row | undefined;
    return row ? mapAccountLimits(row) : null;
  }

  getAccountAdmission(id: string): AccountAdmissionReservationRow | null {
    const row = this.stmt("SELECT * FROM account_admission_reservations WHERE id = ?").get(id) as Row | undefined;
    return row ? mapAccountAdmission(row) : null;
  }

  getAccountAdmissionByRequestKey(requestKey: string): AccountAdmissionReservationRow | null {
    const row = this.stmt("SELECT * FROM account_admission_reservations WHERE request_key = ?").get(requestKey) as Row | undefined;
    return row ? mapAccountAdmission(row) : null;
  }

  /** One request key owns one durable hold; exact retries return the original. */
  reserveAccountAdmission(input: {
    id: string;
    requestKey: string;
    scope: string;
    account: string;
    sourceAccount?: string | null;
    operation: AccountAdmissionOperation;
    units: number;
    expiresAt: number;
    reconcileAfterGeneration: number;
    receipt: Record<string, unknown>;
  }): AccountAdmissionReservationRow {
    return this.tx(() => {
      const previous = this.getAccountAdmissionByRequestKey(input.requestKey);
      if (previous) {
        if (previous.scope !== input.scope || previous.account !== input.account
          || previous.sourceAccount !== (input.sourceAccount ?? null) || previous.operation !== input.operation
          || previous.units !== input.units || previous.reconcileAfterGeneration !== input.reconcileAfterGeneration) {
          throw new IdempotencyConflictError(`account admission key ${input.requestKey} is already bound to another request`);
        }
        return previous;
      }
      this.mustGetAccount(input.account);
      if (!(input.units > 0 && Number.isFinite(input.units))) throw new CoreError("reserveAccountAdmission: units must be positive and finite");
      if (!Number.isInteger(input.reconcileAfterGeneration) || input.reconcileAfterGeneration < 0) throw new CoreError("reserveAccountAdmission: reconcile generation must be a non-negative integer");
      const createdAt = this.now();
      if (!(Number.isFinite(input.expiresAt) && input.expiresAt > createdAt)) throw new CoreError("reserveAccountAdmission: expiresAt must be after creation");
      const receipt = JSON.stringify(input.receipt);
      if (Buffer.byteLength(receipt) > 16_384) throw new CoreError("reserveAccountAdmission: receipt exceeds 16 KiB");
      this.stmt(`INSERT INTO account_admission_reservations
        (id,request_key,scope,account,source_account,operation,units,bee_id,reconcile_after_generation,receipt,created_at,expires_at,confirmed_at,released_at)
        VALUES(?,?,?,?,?,?,?,NULL,?,?,?,?,NULL,NULL)`)
        .run(input.id, input.requestKey, input.scope, input.account, input.sourceAccount ?? null, input.operation, input.units,
          input.reconcileAfterGeneration, receipt, createdAt, input.expiresAt);
      const row = this.getAccountAdmission(input.id)!;
      this.audit("account_admission.reserved", null, { reservation: row });
      return row;
    });
  }

  bindAccountAdmission(id: string, beeId: string): AccountAdmissionReservationRow {
    return this.tx(() => {
      this.mustGetBee(beeId);
      const row = this.getAccountAdmission(id);
      if (!row) throw new CoreError(`account admission not found: ${id}`);
      if (row.beeId !== null && row.beeId !== beeId) throw new CoreError(`account admission ${id} is already bound to ${row.beeId}`);
      if (row.beeId === beeId) return row;
      this.stmt("UPDATE account_admission_reservations SET bee_id = ? WHERE id = ?").run(beeId, id);
      const bound = this.getAccountAdmission(id)!;
      this.audit("account_admission.bound", beeId, { reservationId: id, beeId });
      return bound;
    });
  }

  /**
   * Import an allocator-owner claim into the target store and bind it in the
   * same transaction as the target mutation. The claim id is the global
   * identity: retries under another RPC key cannot apply it to another bee.
   */
  consumeAccountAdmissionClaim(input: {
    id: string;
    scope: string;
    account: string;
    sourceAccount: string | null;
    operation: AccountAdmissionOperation;
    units: number;
    expiresAt: number;
    reconcileAfterGeneration: number;
    receipt: Record<string, unknown>;
  }, beeId: string): AccountAdmissionReservationRow {
    return this.tx(() => {
      let row = this.getAccountAdmission(input.id);
      if (!row) {
        row = this.reserveAccountAdmission({
          ...input,
          requestKey: `shared-account-claim:${input.id}`,
        });
      }
      if (row.scope !== input.scope || row.account !== input.account || row.sourceAccount !== input.sourceAccount
        || row.operation !== input.operation || row.units !== input.units
        || row.reconcileAfterGeneration !== input.reconcileAfterGeneration || row.expiresAt !== input.expiresAt) {
        throw new IdempotencyConflictError(`account admission claim ${input.id} conflicts with its stored meaning`);
      }
      if (row.releasedAt !== null) throw new CoreError(`account admission claim ${input.id} was released`);
      if (row.expiresAt <= this.now()) throw new CoreError(`account admission claim ${input.id} expired`);
      return this.bindAccountAdmission(row.id, beeId);
    });
  }

  confirmAccountAdmission(id: string): AccountAdmissionReservationRow | null {
    return this.tx(() => {
      const row = this.getAccountAdmission(id);
      if (!row || row.confirmedAt !== null) return row;
      const confirmedAt = this.now();
      this.stmt("UPDATE account_admission_reservations SET confirmed_at = ? WHERE id = ?").run(confirmedAt, id);
      const confirmed = this.getAccountAdmission(id)!;
      this.audit("account_admission.confirmed", row.beeId, { reservationId: id, confirmedAt });
      return confirmed;
    });
  }

  releaseAccountAdmission(id: string): AccountAdmissionReservationRow | null {
    return this.tx(() => {
      const row = this.getAccountAdmission(id);
      if (!row || row.releasedAt !== null) return row;
      const releasedAt = this.now();
      this.stmt("UPDATE account_admission_reservations SET released_at = ? WHERE id = ?").run(releasedAt, id);
      const released = this.getAccountAdmission(id)!;
      this.audit("account_admission.released", row.beeId, { reservationId: id, releasedAt });
      return released;
    });
  }

  /**
   * Holds count until expiry/release or until the target generation exists.
   * This generation fence prevents counting both a start reservation and the
   * actual booting/running work after reconciliation.
   */
  listUnreconciledAccountAdmissions(now = this.now(), filter: { scope?: string; account?: string } = {}): AccountAdmissionReservationRow[] {
    const rows = this.stmt(`SELECT reservation.*
      FROM account_admission_reservations AS reservation
      WHERE reservation.released_at IS NULL
        AND reservation.expires_at > ?
        AND (? IS NULL OR reservation.scope = ?)
        AND (? IS NULL OR reservation.account = ?)
        AND (reservation.bee_id IS NULL OR NOT EXISTS (
          SELECT 1 FROM runtimes AS runtime
          WHERE runtime.bee_id = reservation.bee_id
            AND runtime.generation > reservation.reconcile_after_generation
        ))
      ORDER BY reservation.created_at, reservation.id`)
      .all(now, filter.scope ?? null, filter.scope ?? null, filter.account ?? null, filter.account ?? null) as Row[];
    return rows.map(mapAccountAdmission);
  }

  listAccountAdmissions(): AccountAdmissionReservationRow[] {
    return (this.stmt("SELECT * FROM account_admission_reservations ORDER BY created_at, id").all() as Row[])
      .map(mapAccountAdmission);
  }

  // -------------------------------------------------------------------------
  // v33 — turns cut off by an authentication failure
  // -------------------------------------------------------------------------

  recordRuntimeHarnessVersion(beeId: string, generation: number, version: string): boolean {
    const text = version.trim().slice(0, 120);
    if (text.length === 0) return false;
    return this.tx(() => {
      const runtime = this.currentRuntime(beeId);
      if (!runtime || runtime.generation !== generation || runtime.state === "stopped" || runtime.harnessVersion === text) return false;
      this.stmt("UPDATE runtimes SET harness_version = ? WHERE bee_id = ? AND generation = ?").run(text, beeId, generation);
      this.audit("runtime.updated", beeId, { runtime: this.currentRuntime(beeId)! });
      return true;
    });
  }

  stampRuntimeCredential(beeId: string, generation: number, stamp: import("./types.ts").RuntimeCredentialStamp): void {
    this.tx(() => {
      const runtime = this.currentRuntime(beeId);
      if (!runtime || runtime.generation !== generation || runtime.state !== "booting") throw new CoreError("Credential stamp requires the admitted booting generation");
      if (runtime.credentialStamp) return;
      this.stmt("UPDATE runtimes SET credential_stamp = ? WHERE bee_id = ? AND generation = ?").run(JSON.stringify(stamp), beeId, generation);
      this.audit("runtime.updated", beeId, { runtime: this.currentRuntime(beeId)! });
    });
  }

  cancelAuthDeathRecovery(beeId: string, reason: AuthSettleReason = "auth_recovery_cancelled"): void {
    this.tx(() => {
      const bee = this.mustGetBee(beeId);
      this.cancelQuotaRecoveries(beeId, "operator_control");
      const row = this.liveAuthInterruption(beeId);
      if (!this.currentRuntime(beeId)?.credentialStamp && !row?.deathRecovery) return;
      const controlFence = (bee.authControlFence ?? 0) + 1;
      this.stmt("UPDATE bees SET auth_control_fence = ? WHERE id = ?").run(controlFence, beeId);
      this.audit("bee.auth_control", beeId, { controlFence });
      if (row?.deathRecovery) {
        this.settleAuthInterruption(row.id, "cancelled", reason);
        const command = row.deathRecovery.commandId === null ? null : this.getCommand(row.deathRecovery.commandId);
        if (command?.status === "queued") {
          const finishedAt = this.now();
          this.stmt("UPDATE commands SET status = 'done', finished_at = ? WHERE id = ?").run(finishedAt, command.id);
          this.audit("command.moot", beeId, { commandId: command.id, verb: command.verb, targetGeneration: command.targetGeneration, currentGeneration: this.currentRuntime(beeId)?.generation ?? 0, finishedAt, reason: "auth_recovery_cancelled" });
        }
        for (const messageId of row.continuationMessageIds) this.cancelMessageInternal(beeId, messageId, true, "auth.cancel");
      }
    });
  }

  invalidateAuthDeathRecovery(beeId: string): void {
    this.tx(() => {
      const bee = this.mustGetBee(beeId);
      const row = this.liveAuthInterruption(beeId);
      if (!this.currentRuntime(beeId)?.credentialStamp && !row?.deathRecovery && !this.listQuotaRecoveries(beeId).some(quota => quota.state === "waiting" || quota.state === "rotating")) return;
      const controlFence = (bee.authControlFence ?? 0) + 1;
      this.stmt("UPDATE bees SET auth_control_fence = ? WHERE id = ?").run(controlFence, beeId);
      this.audit("bee.auth_control", beeId, { controlFence });
      if (row) this.releaseAuthDeathRecovery(row.id, "provenance_changed");
    });
  }

  releaseAuthDeathRecovery(id: number, reason: string): AuthInterruptionRow | null {
    return this.tx(() => {
      const row = this.getAuthInterruption(id);
      if (!row?.deathRecovery || !AUTH_INTERRUPTION_LIVE_STATES.includes(row.state)) return row;
      const command = row.deathRecovery.commandId === null ? null : this.getCommand(row.deathRecovery.commandId);
      const queued = command?.status === "queued";
      if (queued) {
        const finishedAt = this.now();
        this.stmt("UPDATE commands SET status = 'done', finished_at = ? WHERE id = ?").run(finishedAt, command.id);
        this.audit("command.moot", row.beeId, { commandId: command.id, verb: command.verb, targetGeneration: command.targetGeneration, currentGeneration: this.currentRuntime(row.beeId)?.generation ?? 0, finishedAt, reason });
        for (const messageId of row.continuationMessageIds) this.cancelMessageInternal(row.beeId, messageId, true, "auth.release");
      }
      const { deathRecovery, ...legacy } = row;
      const pauseHold = queued && reason === "deadline_expired" && this.getAccount(row.account)?.status === "paused";
      const released = this.putAuthInterruption(queued ? { ...legacy, ...(pauseHold ? { deathRecovery: { ...deathRecovery, releasedWhilePaused: true } } : {}), state: "restored", continuationKind: null, continuationMessageIds: [] } : legacy);
      this.audit("auth_death.released", row.beeId, { interruptionId: row.id, generation: row.generation, reason });
      return released;
    });
  }

  releaseAuthDeathRecoveryToLegacy(accountId: string): void {
    this.tx(() => {
      const account = this.getAccount(accountId);
      if (account?.source !== "leased" || knownAccountLease(account)?.generation !== undefined) return;
      for (const row of this.listLiveAuthInterruptions()) {
        if (row.account !== accountId || row.deathRecovery?.admitted.material.kind !== "lease" || row.deathRecovery.claimedAt !== null) continue;
        const { deathRecovery, ...legacy } = row;
        this.putAuthInterruption(legacy);
        this.audit("auth_death.released_legacy", row.beeId, { interruptionId: row.id, generation: row.generation });
      }
    });
  }

  setAuthDeathRecovery(id: number, recovery: import("./types.ts").AuthDeathRecovery): AuthInterruptionRow | null {
    return this.tx(() => {
      const row = this.getAuthInterruption(id);
      if (!row || !AUTH_INTERRUPTION_LIVE_STATES.includes(row.state)) return row;
      if (JSON.stringify(row.deathRecovery) === JSON.stringify(recovery)) return row;
      return this.putAuthInterruption({ ...row, deathRecovery: recovery });
    });
  }

  claimAuthDeathRecovery(id: number, replacement: import("./types.ts").AccountMaterialStamp, revision: string, continueBody: string): boolean {
    return this.tx(() => {
      const row = this.getAuthInterruption(id);
      const recovery = row?.deathRecovery;
      if (!row || !recovery || recovery.claimedAt !== null || recovery.deadline === null || this.now() >= recovery.deadline) return false;
      const bee = this.mustGetBee(row.beeId);
      const account = this.getAccount(row.account);
      if (!account || account.native || account.status === "paused" || this.activeCredentialHandoff(row.account)) return false;
      if (replacement.kind === "central") {
        const authority = this.getAccountCredentialAuthority(row.account);
        if (account.source !== "local" || replacement.scope !== account.id || authority?.phase !== "ready" || authority.generation !== replacement.generation || replacement.authorityInstanceId !== authority.authorityInstanceId || this.credentialAuthorityEpoch(row.account) !== replacement.epoch) return false;
      } else {
        const origin = knownAccountLease(account);
        if (account.source !== "leased" || !origin || origin.materialPublished !== true || origin.revokedAt !== null || origin.expiresAt !== null && origin.expiresAt * 1000 <= this.now() || origin.generation !== replacement.generation || replacement.authorityInstanceId !== origin.authorityInstanceId || origin.epoch !== replacement.epoch || `${origin.authorityNodeId}:${origin.shareId}` !== replacement.scope) return false;
      }
      if (this.activeFlags(bee.id).some(flag => flag.flag === "spawn_failed")) return false;
      const runtime = this.currentRuntime(bee.id);
      const admitted = recovery.admitted;
      if (bee.lifecycle !== "active" || bee.account !== row.account || bee.agent !== admitted.agent || bee.cwd !== admitted.cwd || bee.cellId !== admitted.cellId || (bee.authControlFence ?? 0) !== admitted.controlFence || bee.activeMoveId || bee.activeHandoffId || runtime?.generation !== row.generation || runtime.state !== "stopped" || !["clean", "crashed", "stopped_by_system"].includes(runtime.exitCause ?? "")) return false;
      const old = admitted.material;
      if (replacement.authorityInstanceId !== undefined && replacement.authorityInstanceId === old.legacyAuthorityInstanceId && replacement.generation <= (old.legacyAuthorityGenerationFloor ?? old.generation)) return false;
      const scopeAdvanced = replacement.epoch > old.epoch || replacement.epoch === old.epoch && replacement.scope === old.scope;
      const generationAdvanced = replacement.authorityInstanceId !== undefined
        ? replacement.authorityInstanceId !== old.authorityInstanceId || replacement.generation > old.generation
        : replacement.epoch > old.epoch || replacement.generation > old.generation;
      if (replacement.kind !== old.kind || !scopeAdvanced || !generationAdvanced) return false;
      if (this.listAuthInterruptions({ beeId: bee.id }).some(other => other.deathRecovery?.claimedAt != null && other.generation === row.generation)) return false;
      if (account.status === "auth_needed") this.setAccountStatus(account.id, "ok", "Newer managed credential material installed");
      const claimed = { ...recovery, claimedAt: this.now(), replacement };
      this.putAuthInterruption({ ...row, deathRecovery: claimed });
      const command = this.enqueueCommand("revive", bee.id, { authDeathRecoveryId: row.id }, { idempotencyKey: `auth-death:${bee.id}:${row.generation}`, notBefore: this.wakeNotBefore(bee, runtime) });
      this.setAuthDeathRecovery(row.id, { ...claimed, commandId: command.id });
      if (row.state !== "resumed") {
        if (row.state === "open") this.restoreAuthInterruption(row.id, { revision, by: "credentials_restored" });
        this.resumeAuthInterruption(row.id, continueBody);
      }
      this.clearFlag(bee.id, "auth_needed", "Newer managed credential material installed");
      this.audit("auth_death.resumed", bee.id, { interruptionId: row.id, generation: row.generation, materialGeneration: replacement.generation, commandId: command.id });
      return true;
    });
  }

  getAuthInterruption(id: number): AuthInterruptionRow | null {
    const row = this.stmt("SELECT * FROM auth_interruptions WHERE id = ?").get(id) as Row | undefined;
    return row ? mapAuthInterruption(row) : null;
  }

  /** The bee's one row that still owes or awaits something, if any. */
  liveAuthInterruption(beeId: string): AuthInterruptionRow | null {
    const row = this.stmt(
      "SELECT * FROM auth_interruptions WHERE bee_id = ? AND state IN ('open','restored','resumed')",
    ).get(beeId) as Row | undefined;
    return row ? mapAuthInterruption(row) : null;
  }

  listLiveAuthInterruptions(): AuthInterruptionRow[] {
    return (this.stmt(
      "SELECT * FROM auth_interruptions WHERE state IN ('open','restored','resumed') ORDER BY id",
    ).all() as Row[]).map(mapAuthInterruption);
  }

  listAuthInterruptions(filter: { beeId?: string; account?: string } = {}): AuthInterruptionRow[] {
    return (this.stmt(
      `SELECT * FROM auth_interruptions
       WHERE (?1 IS NULL OR bee_id = ?1) AND (?2 IS NULL OR account = ?2) ORDER BY id`,
    ).all(filter.beeId ?? null, filter.account ?? null) as Row[]).map(mapAuthInterruption);
  }

  /** Drop settled rows older than the cutoff; live rows are never pruned. */
  pruneAuthInterruptions(settledBefore: number): number {
    return this.tx(() => {
      const removed = Number(this.stmt(
        "DELETE FROM auth_interruptions WHERE settled_at IS NOT NULL AND settled_at < ?",
      ).run(settledBefore).changes);
      if (removed > 0) this.audit("auth_interruption.pruned", null, { settledBefore });
      return removed;
    });
  }

  private putAuthInterruption(row: AuthInterruptionRow): AuthInterruptionRow {
    this.stmt(`UPDATE auth_interruptions SET account = ?, generation = ?, message_ids = ?, turn_progress = ?,
        credential_revision = ?, detail = ?, state = ?, blocked_revision = ?, restored_revision = ?, restored_by = ?,
        restored_at = ?, continuation_kind = ?, continuation_message_ids = ?, settled_at = ?, settle_reason = ?, death_recovery = ?
      WHERE id = ?`).run(
      row.account, row.generation, JSON.stringify(row.messageIds), row.turnProgress, row.credentialRevision, row.detail,
      row.state, row.blockedRevision, row.restoredRevision, row.restoredBy, row.restoredAt, row.continuationKind,
      JSON.stringify(row.continuationMessageIds), row.settledAt, row.settleReason, row.deathRecovery ? JSON.stringify(row.deathRecovery) : null, row.id,
    );
    this.audit("auth_interruption.put", row.beeId, { interruption: row });
    return row;
  }

  /**
   * Record that an authentication failure cut off a turn of this bee. A bee
   * holds one live row: later failures fold into it. A failure after the
   * continuation was sent means the credential that earned it does not work
   * for this bee, so the replacement row is blocked at that revision.
   */
  recordAuthInterruption(input: {
    beeId: string;
    account: string;
    generation: number;
    messageIds: readonly number[];
    turnProgress: AuthTurnProgress;
    credentialRevision: string;
    detail: string;
  }): AuthInterruptionRow {
    return this.tx(() => {
      this.mustGetBee(input.beeId);
      const live = this.liveAuthInterruption(input.beeId);
      const detail = input.detail.slice(0, 500);
      const carriesTurnFacts = input.messageIds.length > 0 || input.turnProgress !== "unknown";
      if (live && live.state !== "resumed") {
        return this.putAuthInterruption({
          ...live,
          account: input.account,
          generation: input.generation,
          messageIds: [...new Set([...live.messageIds, ...input.messageIds])].sort((a, b) => a - b),
          turnProgress: carriesTurnFacts ? leastCertainProgress(live.turnProgress, input.turnProgress) : live.turnProgress,
          credentialRevision: input.credentialRevision,
          detail,
        });
      }
      const at = this.now();
      let messageIds = [...input.messageIds];
      let turnProgress = input.turnProgress;
      let blockedRevision: string | null = null;
      if (live) {
        const continuation = new Set(live.continuationMessageIds);
        messageIds = [...new Set([...live.messageIds, ...input.messageIds.filter((id) => !continuation.has(id))])];
        turnProgress = carriesTurnFacts ? leastCertainProgress(live.turnProgress, input.turnProgress) : live.turnProgress;
        blockedRevision = live.restoredRevision;
        this.putAuthInterruption({ ...live, state: "superseded", settledAt: at, settleReason: "auth_failed_again" });
      }
      messageIds.sort((a, b) => a - b);
      const inserted = this.stmt(`INSERT INTO auth_interruptions
        (bee_id, account, generation, message_ids, turn_progress, credential_revision, detail, interrupted_at, state, blocked_revision)
        VALUES(?, ?, ?, ?, ?, ?, ?, ?, 'open', ?)`).run(
        input.beeId, input.account, input.generation, JSON.stringify(messageIds), turnProgress, input.credentialRevision,
        detail, at, blockedRevision,
      );
      const row = this.getAuthInterruption(Number(inserted.lastInsertRowid))!;
      this.audit("auth_interruption.put", row.beeId, { interruption: row });
      return row;
    });
  }

  /** `open → restored`: a validated credential arrived; the continuation is now owed. */
  restoreAuthInterruption(id: number, restored: { revision: string; by: AuthRestoreSource }): { interruption: AuthInterruptionRow | null; applied: boolean } {
    return this.tx(() => {
      const row = this.getAuthInterruption(id);
      if (!row || row.state !== "open") return { interruption: row, applied: false };
      return {
        interruption: this.putAuthInterruption({
          ...row, state: "restored", restoredRevision: restored.revision, restoredBy: restored.by, restoredAt: this.now(),
        }),
        applied: true,
      };
    });
  }

  /** The interrupted work now depends on another account's credential. */
  rebindAuthInterruption(beeId: string, account: string): AuthInterruptionRow | null {
    return this.tx(() => {
      const row = this.liveAuthInterruption(beeId);
      if (!row || row.state === "resumed" || row.account === account) return row;
      return this.putAuthInterruption({
        ...row, account, state: "open", blockedRevision: null, restoredRevision: null, restoredBy: null, restoredAt: null,
      });
    });
  }

  /**
   * `restored → resumed`: enqueue the one continuation and record it in the
   * same transaction, so a crash can neither lose nor repeat it. The original
   * mail is sent again only when none of its turn ran and every message is
   * still on record; otherwise the bee gets one continue message.
   */
  resumeAuthInterruption(id: number, continueBody: string): { interruption: AuthInterruptionRow | null; applied: boolean } {
    return this.tx(() => {
      const row = this.getAuthInterruption(id);
      if (!row || row.state !== "restored") return { interruption: row, applied: false };
      if ([...row.messageIds, ...row.continuationMessageIds].some(messageId => this.getDeliveryConfirmationIntent(messageId) !== null)) return { interruption: row, applied: false };
      if (row.deathRecovery?.claimedAt != null && row.messageIds.length === 0 && row.turnProgress !== "some") {
        return { interruption: this.putAuthInterruption({ ...row, state: "resumed", continuationKind: "revive", continuationMessageIds: [] }), applied: true };
      }
      const originals = row.messageIds.map((messageId) => this.getMessage(messageId));
      const redeliver = row.turnProgress === "none" && originals.length > 0
        && originals.every((message) => message !== null && message.beeId === row.beeId);
      const notice = row.deathRecovery?.claimedAt != null && redeliver
        ? [this.send(row.beeId, "[Hive] Refreshed account material installed; conversation resumed automatically.", { sender: AUTH_RESUME_SENDER, origin: "auth.resume" })] : [];
      const sent = redeliver
        ? [...notice, ...originals.map((message) => message!.replacesMessageId != null && message!.deliveredAt === null ? { message: message! } : this.send(row.beeId, message!.phoneInput?.originalContent ?? message!.body, {
          sender: message!.sender, urgency: message!.urgency, priority: message!.priority, origin: "auth.resume",
          ...(message!.senderKind === undefined ? {} : { senderKind: message!.senderKind }),
        ...(message!.humanChat ? { replayHumanChatMessageId: message!.id } : {}),
        ...this.replayAutomation(message!),
          ...(message!.phoneInput ? { phone: { origin: forwardPhoneOrigin(message!.phoneInput, "forward"), key: `auth-resume:${row.id}:${message!.id}` } } : {}),
        }))]
        : [this.send(row.beeId, (row.deathRecovery?.claimedAt != null ? "[Hive] Refreshed account material installed; conversation resumed automatically.\n\n" : "") + continueBody, { sender: AUTH_RESUME_SENDER, origin: "auth.resume" })];
      return {
        interruption: this.putAuthInterruption({
          ...row,
          state: "resumed",
          continuationKind: redeliver ? "redeliver" : "continue",
          continuationMessageIds: sent.map((result) => result.message.id),
        }),
        applied: true,
      };
    });
  }

  /** Close a live row without (further) continuation. */
  settleAuthInterruption(id: number, state: "completed" | "cancelled" | "superseded", reason: AuthSettleReason): { interruption: AuthInterruptionRow | null; applied: boolean } {
    return this.tx(() => {
      const row = this.getAuthInterruption(id);
      if (!row || !AUTH_INTERRUPTION_LIVE_STATES.includes(row.state)) return { interruption: row, applied: false };
      return {
        interruption: this.putAuthInterruption({ ...row, state, settledAt: this.now(), settleReason: reason }),
        applied: true,
      };
    });
  }

  getSourceAccountForGeneration(beeId: string, generation: number): string | null {
    const row = this.stmt(`SELECT source_account FROM account_admission_reservations
      WHERE bee_id = ? AND source_account IS NOT NULL AND reconcile_after_generation >= ?
      ORDER BY reconcile_after_generation, created_at, id LIMIT 1`).get(beeId, generation) as Row | undefined;
    return row ? String(row.source_account) : null;
  }

  listAccountLimits(): AccountLimitsRow[] {
    return (this.stmt("SELECT * FROM account_limits ORDER BY account").all() as Row[]).map(mapAccountLimits);
  }

  // -------------------------------------------------------------------------
  // v16 — account login flows (tmux-independent login)
  // -------------------------------------------------------------------------

  getLoginFlow(id: string): LoginFlowRow | null {
    const row = this.stmt("SELECT * FROM login_flows WHERE id = ?").get(id) as Row | undefined;
    return row ? mapLoginFlow(row) : null;
  }

  /** Flows, oldest first (per account when filtered) — snapshot order. */
  listLoginFlows(filter: { account?: string } = {}): LoginFlowRow[] {
    const rows = (
      filter.account
        ? this.stmt("SELECT * FROM login_flows WHERE account = ? ORDER BY created_at, id").all(filter.account)
        : this.stmt("SELECT * FROM login_flows ORDER BY created_at, id").all()
    ) as Row[];
    return rows.map(mapLoginFlow);
  }

  /** The one non-terminal flow for an account, if any (the invariant createLoginFlow enforces). */
  activeLoginFlow(accountId: string): LoginFlowRow | null {
    return this.listLoginFlows({ account: accountId }).find((flow) => !isTerminalLoginPhase(flow.phase)) ?? null;
  }

  /** The newest flow for an account regardless of phase (what a client renders after a terminal outcome). */
  latestLoginFlow(accountId: string): LoginFlowRow | null {
    const flows = this.listLoginFlows({ account: accountId });
    return flows[flows.length - 1] ?? null;
  }

  /**
   * v16 — admit a login flow. Exactly one active flow per account: a second
   * create while one is live is a CoreError (the daemon rejoins instead).
   * Older terminal flows for the account are pruned here (audited
   * `login_flow.removed`) so the mirror carries at most the current flow and
   * its immediate predecessor's outcome never lingers. Audited
   * `login_flow.put {flow, outcome:"created"}`.
   */
  createLoginFlow(input: CreateLoginFlowInput): LoginFlowRow {
    const id = requireNonEmpty(input.id, "createLoginFlow: id");
    const account = requireNonEmpty(input.account, "createLoginFlow: account");
    const harness = requireNonEmpty(input.harness, "createLoginFlow: harness");
    if (!Array.isArray(input.methods)) throw new CoreError("createLoginFlow: methods must be an array");
    const phase = input.phase ?? "starting";
    if (!(LOGIN_FLOW_PHASES as readonly string[]).includes(phase)) throw new CoreError(`createLoginFlow: phase must be one of ${LOGIN_FLOW_PHASES.join("|")}`);
    if (!Number.isFinite(input.expiresAt)) throw new CoreError("createLoginFlow: expiresAt must be a finite epoch-ms number");
    return this.tx(() => {
      this.mustGetAccount(account);
      if (this.getLoginFlow(id)) throw new CoreError(`login flow already exists: ${id}`);
      const active = this.activeLoginFlow(account);
      if (active) throw new CoreError(`account ${account} already has an active login flow: ${active.id}`);
      for (const stale of this.listLoginFlows({ account })) {
        this.stmt("DELETE FROM login_flows WHERE id = ?").run(stale.id);
        this.audit("login_flow.removed", null, { flowId: stale.id, account, reason: "superseded" });
      }
      const at = this.now();
      this.db
        .prepare(
          `INSERT INTO login_flows(id, account, harness, provider, revision, method_id, methods, phase, detail, authorization_url, user_code,
                                   input_fields, error, retryable, remote, created_at, updated_at, expires_at, completed_at)
           VALUES(?, ?, ?, ?, 1, ?, ?, ?, ?, NULL, NULL, '[]', NULL, 0, ?, ?, ?, ?, NULL)`,
        )
        .run(id, account, harness, input.provider ?? null, input.methodId ?? null, JSON.stringify(input.methods), phase, input.detail ?? null, input.remote ? 1 : 0, at, at, input.expiresAt);
      const flow = this.getLoginFlow(id) as LoginFlowRow;
      this.audit("login_flow.put", null, { flow, outcome: "created" });
      return flow;
    });
  }

  /**
   * v16 — patch a flow (the runner's only write path). Identical = silent
   * no-op. A terminal phase stamps `completedAt`. Audited
   * `login_flow.put {flow, outcome:"updated", changed, reason}` — the payload
   * is the full (safe) row, never the request that caused it.
   */
  updateLoginFlow(id: string, patch: LoginFlowPatch, reason: string | null = null): { flow: LoginFlowRow; applied: boolean } {
    if (patch.phase !== undefined && !(LOGIN_FLOW_PHASES as readonly string[]).includes(patch.phase)) {
      throw new CoreError(`updateLoginFlow: phase must be one of ${LOGIN_FLOW_PHASES.join("|")}`);
    }
    return this.tx(() => {
      const before = this.getLoginFlow(id);
      if (!before) throw new CoreError(`login flow not found: ${id}`);
      const next: LoginFlowRow = { ...before, ...patch };
      if (patch.phase !== undefined && isTerminalLoginPhase(patch.phase) && patch.completedAt === undefined && before.completedAt === null) {
        next.completedAt = this.now();
      }
      const changed = (Object.keys(next) as Array<keyof LoginFlowRow>).filter((k) => JSON.stringify(before[k]) !== JSON.stringify(next[k]));
      if (changed.length === 0) return { flow: before, applied: false };
      const at = this.now();
      this.db
        .prepare(
          `UPDATE login_flows SET provider = ?, revision = ?, method_id = ?, phase = ?, detail = ?, authorization_url = ?, user_code = ?,
                                  input_fields = ?, error = ?, retryable = ?, expires_at = ?, completed_at = ?, updated_at = ? WHERE id = ?`,
        )
        .run(
          next.provider,
          next.revision,
          next.methodId,
          next.phase,
          next.detail,
          next.authorizationUrl,
          next.userCode,
          JSON.stringify(next.inputFields),
          next.error ? JSON.stringify(next.error) : null,
          next.retryable ? 1 : 0,
          next.expiresAt,
          next.completedAt,
          at,
          id,
        );
      const flow = this.getLoginFlow(id) as LoginFlowRow;
      this.audit("login_flow.put", null, { flow, outcome: "updated", changed, reason });
      return { flow, applied: true };
    });
  }

  /** v16 — drop a flow row (retention / operator cleanup). Audited `login_flow.removed`. */
  removeLoginFlow(id: string, reason = "removed"): boolean {
    return this.tx(() => {
      const flow = this.getLoginFlow(id);
      if (!flow) return false;
      this.stmt("DELETE FROM login_flows WHERE id = ?").run(id);
      this.audit("login_flow.removed", null, { flowId: id, account: flow.account, reason });
      return true;
    });
  }

  /** v14 — append one immutable generator attempt. Telemetry is not audit-replayed state. */
  recordNamingUsage(input: RecordNamingUsageInput): NamingUsageRow {
    if (!input.backend.trim() || !input.provider.trim() || !input.model.trim()) {
      throw new CoreError("naming usage backend, provider, and model must be non-empty");
    }
    if (!(NAMING_USAGE_STATUSES as readonly string[]).includes(input.status)) {
      throw new CoreError(`unknown naming usage status: ${String(input.status)}`);
    }
    const latencyMs = nonNegativeInteger(input.latencyMs, "latencyMs");
    const recordedAt = nonNegativeInteger(input.recordedAt ?? this.now(), "recordedAt");
    const values = {
      inputTokens: nonNegativeInteger(input.inputTokens, "inputTokens"),
      cachedInputTokens: nonNegativeInteger(input.cachedInputTokens, "cachedInputTokens"),
      cacheWriteInputTokens: nonNegativeInteger(input.cacheWriteInputTokens, "cacheWriteInputTokens"),
      outputTokens: nonNegativeInteger(input.outputTokens, "outputTokens"),
      reasoningTokens: nonNegativeInteger(input.reasoningTokens, "reasoningTokens"),
      totalTokens: nonNegativeInteger(input.totalTokens, "totalTokens"),
      inputRateNanoUsd: nonNegativeInteger(input.inputRateNanoUsd, "inputRateNanoUsd"),
      cachedInputRateNanoUsd: nonNegativeInteger(input.cachedInputRateNanoUsd, "cachedInputRateNanoUsd"),
      cacheWriteRateNanoUsd: nonNegativeInteger(input.cacheWriteRateNanoUsd, "cacheWriteRateNanoUsd"),
      outputRateNanoUsd: nonNegativeInteger(input.outputRateNanoUsd, "outputRateNanoUsd"),
      estimatedCostNanoUsd: nonNegativeInteger(input.estimatedCostNanoUsd, "estimatedCostNanoUsd"),
    };
    return this.tx(() => {
      const inserted = this.stmt(
        `INSERT INTO naming_usage(
           bee_id, backend, provider, model, status, latency_ms,
           input_tokens, cached_input_tokens, cache_write_input_tokens,
           output_tokens, reasoning_tokens, total_tokens,
           input_rate_nano_usd, cached_input_rate_nano_usd,
           cache_write_rate_nano_usd, output_rate_nano_usd,
           estimated_cost_nano_usd, response_id, request_id, error, recorded_at
         ) VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        input.beeId ?? null,
        input.backend.trim(),
        input.provider.trim(),
        input.model.trim(),
        input.status,
        latencyMs,
        values.inputTokens,
        values.cachedInputTokens,
        values.cacheWriteInputTokens,
        values.outputTokens,
        values.reasoningTokens,
        values.totalTokens,
        values.inputRateNanoUsd,
        values.cachedInputRateNanoUsd,
        values.cacheWriteRateNanoUsd,
        values.outputRateNanoUsd,
        values.estimatedCostNanoUsd,
        input.responseId ?? null,
        input.requestId ?? null,
        input.error?.slice(0, 500) ?? null,
        recordedAt,
      );
      const row = this.stmt("SELECT * FROM naming_usage WHERE id = ?").get(inserted.lastInsertRowid) as Row;
      return mapNamingUsage(row);
    });
  }

  /** Newest immutable attempts, primarily for diagnostics and tests. */
  listNamingUsage(limit = 100): NamingUsageRow[] {
    if (!Number.isSafeInteger(limit) || limit <= 0 || limit > 10_000) {
      throw new CoreError("naming usage limit must be an integer from 1 to 10000");
    }
    return (this.stmt("SELECT * FROM naming_usage ORDER BY recorded_at DESC, id DESC LIMIT ?").all(limit) as Row[])
      .map(mapNamingUsage);
  }

  /** All-time naming usage aggregate; monetary sums include only priced rows. */
  namingUsageSummary(): NamingUsageSummary {
    const select = `
      COUNT(*) AS requests,
      COALESCE(SUM(CASE WHEN status = 'succeeded' THEN 1 ELSE 0 END), 0) AS succeeded,
      COALESCE(SUM(CASE WHEN status = 'failed' THEN 1 ELSE 0 END), 0) AS failed,
      COALESCE(SUM(CASE WHEN estimated_cost_nano_usd IS NOT NULL THEN 1 ELSE 0 END), 0) AS priced_requests,
      COALESCE(SUM(CASE WHEN estimated_cost_nano_usd IS NULL THEN 1 ELSE 0 END), 0) AS unpriced_requests,
      COALESCE(SUM(estimated_cost_nano_usd), 0) AS estimated_cost_nano_usd,
      COALESCE(SUM(input_tokens), 0) AS input_tokens,
      COALESCE(SUM(cached_input_tokens), 0) AS cached_input_tokens,
      COALESCE(SUM(cache_write_input_tokens), 0) AS cache_write_input_tokens,
      COALESCE(SUM(output_tokens), 0) AS output_tokens,
      COALESCE(SUM(reasoning_tokens), 0) AS reasoning_tokens,
      AVG(latency_ms) AS average_latency_ms,
      MIN(recorded_at) AS first_recorded_at,
      MAX(recorded_at) AS last_recorded_at`;
    const total = this.stmt(`SELECT ${select} FROM naming_usage`).get() as Row;
    const byModel = this.stmt(
      `SELECT backend, provider, model, ${select}
       FROM naming_usage
       GROUP BY backend, provider, model
       ORDER BY estimated_cost_nano_usd DESC, requests DESC, backend, model`,
    ).all() as Row[];
    const common = (row: Row) => ({
      requests: Number(row.requests ?? 0),
      succeeded: Number(row.succeeded ?? 0),
      failed: Number(row.failed ?? 0),
      pricedRequests: Number(row.priced_requests ?? 0),
      unpricedRequests: Number(row.unpriced_requests ?? 0),
      estimatedCostNanoUsd: Number(row.estimated_cost_nano_usd ?? 0),
      inputTokens: Number(row.input_tokens ?? 0),
      cachedInputTokens: Number(row.cached_input_tokens ?? 0),
      cacheWriteInputTokens: Number(row.cache_write_input_tokens ?? 0),
      outputTokens: Number(row.output_tokens ?? 0),
      reasoningTokens: Number(row.reasoning_tokens ?? 0),
      averageLatencyMs: row.average_latency_ms == null ? null : Number(row.average_latency_ms),
      lastRecordedAt: numOrNull(row.last_recorded_at),
    });
    return {
      ...common(total),
      firstRecordedAt: numOrNull(total.first_recorded_at),
      byModel: byModel.map((row) => ({
        backend: String(row.backend),
        provider: String(row.provider),
        model: String(row.model),
        ...common(row),
      })),
    };
  }

  /** v7 — replace the account's limits snapshot (one row per account). Audited `account_limits.put {limits}`. */
  putAccountLimits(accountId: string, input: PutAccountLimitsInput): AccountLimitsRow {
    return this.tx(() => {
      const limits = this.writeAccountLimits(accountId,input);
      const metadata = this.getAccountObservation(accountId);
      if (limits.unreadableReason !== "unsupported" && (!metadata.lastLocal || limits.fetchedAt > metadata.lastLocal.limits.fetchedAt)) this.putAccountObservation(accountId,{...metadata,lastLocal:{limits,source:null}});
      return limits;
    });
  }

  private writeAccountLimits(accountId: string, input: PutAccountLimitsInput): AccountLimitsRow {
    return this.tx(() => {
      this.mustGetAccount(accountId);
      const at = input.fetchedAt ?? this.now();
      const w = (x: PutAccountLimitsInput["weekly"]) =>
        x ? [x.usedPercent, x.resetsAt ?? null, x.windowMinutes ?? null] : [null, null, null];
      this.db
        .prepare(
          `INSERT INTO account_limits(account, fetched_at, readable, unreadable_reason, error, plan,
             five_hour_pct, five_hour_resets_at, five_hour_minutes,
             weekly_pct, weekly_resets_at, weekly_minutes,
             fable_weekly_pct, fable_resets_at, fable_minutes,
             display_windows, rate_limit_reset_credits)
           VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(account) DO UPDATE SET
             fetched_at = excluded.fetched_at, readable = excluded.readable, unreadable_reason = excluded.unreadable_reason, error = excluded.error, plan = excluded.plan,
             five_hour_pct = excluded.five_hour_pct, five_hour_resets_at = excluded.five_hour_resets_at, five_hour_minutes = excluded.five_hour_minutes,
             weekly_pct = excluded.weekly_pct, weekly_resets_at = excluded.weekly_resets_at, weekly_minutes = excluded.weekly_minutes,
             fable_weekly_pct = excluded.fable_weekly_pct, fable_resets_at = excluded.fable_resets_at, fable_minutes = excluded.fable_minutes,
             display_windows = excluded.display_windows,
             rate_limit_reset_credits = excluded.rate_limit_reset_credits`,
        )
        .run(
          accountId,
          at,
          input.readable ? 1 : 0,
          input.readable ? null : (input.unreadableReason ?? "provider_error"),
          input.error ?? null,
          input.plan ?? null,
          ...w(input.fiveHour),
          ...w(input.weekly),
          ...w(input.fableWeekly),
          JSON.stringify((input.displayWindows ?? []).map((window) => ({
            key: window.key,
            label: window.label,
            usedPercent: window.usedPercent,
            resetsAt: window.resetsAt ?? null,
            windowMinutes: window.windowMinutes ?? null,
          }))),
          input.rateLimitResetCredits === undefined ? null : JSON.stringify(input.rateLimitResetCredits),
        );
      const metadata = this.getAccountObservation(accountId);
      if (metadata.provenance || metadata.source !== null) this.putAccountObservation(accountId, {...metadata,provenance:null,source:null});
      const limits = this.getAccountLimits(accountId) as AccountLimitsRow;
      this.audit("account_limits.put", null, { limits });
      return limits;
    });
  }

  getAccountObservation(account: string): AccountObservationMetadata {
    const row = this.stmt("SELECT record FROM account_limit_observations WHERE account = ?").get(account) as Row | undefined;
    return row ? JSON.parse(String(row.record)) : {lastLocal: null, provenance: null, source: null, highWatermarkMs: 0};
  }

  private putAccountObservation(account: string, record: AccountObservationMetadata): void {
    this.stmt("INSERT INTO account_limit_observations(account,record) VALUES(?,?) ON CONFLICT(account) DO UPDATE SET record=excluded.record").run(account, JSON.stringify(record));
  }

  observeAccountLimits(account: string, input: PutAccountLimitsInput, source: string | null, provenance: LimitsObserverProvenance | null, validate: (account: AccountRow, now: number) => void): boolean {
    return this.tx(() => {
      validate(this.mustGetAccount(account), this.now());
      const metadata = this.getAccountObservation(account);
      const at = input.fetchedAt!;
      const previous = this.getAccountLimits(account);
      if (provenance && at <= metadata.highWatermarkMs) return false;
      if (!provenance && (!metadata.lastLocal || at > metadata.lastLocal.limits.fetchedAt)) {
        const local = this.accountLimitsFromInput(account, input);
        metadata.lastLocal = {limits: local, source};
        this.putAccountObservation(account, metadata);
        this.audit("account_limits.observation", null, {account, kind: "local", observedAtMs: at});
      }
      if (previous && previous.fetchedAt >= at && previous.unreadableReason !== "unsupported") return false;
      this.writeAccountLimits(account, input);
      metadata.provenance = provenance;
      metadata.source = source;
      if (provenance) metadata.highWatermarkMs = Math.max(metadata.highWatermarkMs, at);
      this.putAccountObservation(account, metadata);
      this.audit("account_limits.observation", null, {account, kind: provenance ? "remote" : "selected_local", observedAtMs: at, provenance, source});
      return true;
    });
  }

  private accountLimitsFromInput(account: string, input: PutAccountLimitsInput): AccountLimitsRow {
    return {account, fetchedAt: input.fetchedAt!, readable: input.readable, unreadableReason: input.readable ? null : input.unreadableReason ?? "provider_error", error: input.error ?? null, plan: input.plan ?? null,
      fiveHourPct: input.fiveHour?.usedPercent ?? null, fiveHourResetsAt: input.fiveHour?.resetsAt ?? null, fiveHourMinutes: input.fiveHour?.windowMinutes ?? null,
      weeklyPct: input.weekly?.usedPercent ?? null, weeklyResetsAt: input.weekly?.resetsAt ?? null, weeklyMinutes: input.weekly?.windowMinutes ?? null,
      fableWeeklyPct: input.fableWeekly?.usedPercent ?? null, fableResetsAt: input.fableWeekly?.resetsAt ?? null, fableMinutes: input.fableWeekly?.windowMinutes ?? null,
      displayWindows: (input.displayWindows ?? []).map(w => ({...w,resetsAt:w.resetsAt ?? null,windowMinutes:w.windowMinutes ?? null})), rateLimitResetCredits: input.rateLimitResetCredits ?? null};
  }

  private accountLimitsToInput(row: AccountLimitsRow): PutAccountLimitsInput {
    const window = (usedPercent: number | null, resetsAt: number | null, windowMinutes: number | null) => usedPercent === null ? null : {usedPercent,resetsAt,windowMinutes};
    return {readable:row.readable,unreadableReason:row.unreadableReason,error:row.error,plan:row.plan,fetchedAt:row.fetchedAt,
      fiveHour:window(row.fiveHourPct,row.fiveHourResetsAt,row.fiveHourMinutes),weekly:window(row.weeklyPct,row.weeklyResetsAt,row.weeklyMinutes),fableWeekly:window(row.fableWeeklyPct,row.fableResetsAt,row.fableMinutes),displayWindows:row.displayWindows,rateLimitResetCredits:row.rateLimitResetCredits};
  }

  discardAccountObservation(account: string, expected: number, validate: (account: AccountRow) => void): boolean {
    return this.tx(() => {
      validate(this.mustGetAccount(account));
      const metadata = this.getAccountObservation(account);
      const selected = this.getAccountLimits(account);
      if (!metadata.provenance || selected?.fetchedAt !== expected) return false;
      if (metadata.lastLocal) {
        this.writeAccountLimits(account, this.accountLimitsToInput(metadata.lastLocal.limits));
      } else {
        this.stmt("DELETE FROM account_limits WHERE account = ?").run(account);
        this.audit("account_limits.removed", null, {account});
      }
      metadata.provenance = null;
      metadata.source = metadata.lastLocal?.source ?? null;
      this.putAccountObservation(account, metadata);
      this.audit("account_limits.observation", null, {account,kind:"discard",observedAtMs:expected});
      return true;
    });
  }

  getSelectionCursor(harness: string): SelectionCursorRow | null {
    const row = this.stmt("SELECT * FROM selection_cursors WHERE harness = ?").get(harness) as Row | undefined;
    return row ? mapSelectionCursor(row) : null;
  }

  listSelectionCursors(): SelectionCursorRow[] {
    return (this.stmt("SELECT * FROM selection_cursors ORDER BY harness").all() as Row[]).map(mapSelectionCursor);
  }

  /** v7 — advance a durable selector cursor. Audited `selection_cursor.set`. */
  setSelectionCursor(harness: string, lastAccountId: string): SelectionCursorRow {
    requireNonEmpty(harness, "setSelectionCursor: harness");
    requireNonEmpty(lastAccountId, "setSelectionCursor: lastAccountId");
    return this.tx(() => {
      const at = this.now();
      this.db
        .prepare(
          "INSERT INTO selection_cursors(harness, last_account_id, updated_at) VALUES(?, ?, ?) ON CONFLICT(harness) DO UPDATE SET last_account_id = excluded.last_account_id, updated_at = excluded.updated_at",
        )
        .run(harness, lastAccountId, at);
      const cursor = this.getSelectionCursor(harness) as SelectionCursorRow;
      this.audit("selection_cursor.set", null, { cursor });
      return cursor;
    });
  }

  // -------------------------------------------------------------------------
  // v11 — agent task lists
  // -------------------------------------------------------------------------

  addTask(input: AddTaskInput): { task: TaskRow; warning?: string } {
    const title = requireNonEmpty(input.title, "addTask: title");
    if (title.includes("\n")) throw new CoreError("addTask: title must be a single line (use body for detail)");
    if (title.length > MAX_TASK_TITLE_LENGTH) {
      throw new CoreError(`addTask: title exceeds ${MAX_TASK_TITLE_LENGTH} characters (use body for detail)`);
    }
    const parsed = parseTaskListRef(input.list);
    const context = input.context === undefined || input.context === null ? null : parseTaskContext(input.context);
    const { auto, warning } = resolveTaskAuto(input.originKind, input.autoRequested);
    return this.tx(() => {
      let list: string;
      let beeId: string | null;
      if (parsed.kind === "bee") {
        this.mustGetBee(parsed.name);
        beeId = parsed.name;
        list = beeTaskList(parsed.name);
      } else {
        beeId = null;
        list = formatTaskList("shared", parsed.name);
      }
      const id = input.id ?? `${TASK_ID_PREFIX}${randomUUID()}`;
      if (this.getTask(id)) throw new CoreError(`task already exists: ${id}`);
      const existing = this.listTasks({ list });
      const maxOrder = existing.reduce((max, t) => Math.max(max, t.order), 0);
      const at = this.now();
      this.db
        .prepare(
          `INSERT INTO tasks(id, list, bee_id, title, body, context, origin_kind, origin_sender, auto, status, claimed_by, sort_order, quest_id, mailbox_message_id, fed_at, stalled_at, blocked_reason, created_at, updated_at, closed_at)
           VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', NULL, ?, ?, NULL, NULL, NULL, NULL, ?, ?, NULL)`,
        )
        .run(
          id,
          list,
          beeId,
          title,
          input.body ?? null,
          context === null ? null : JSON.stringify(context),
          input.originKind,
          input.originSender,
          auto ? 1 : 0,
          maxOrder + ORDER_STEP,
          input.questId ?? null,
          at,
          at,
        );
      const task = this.getTask(id) as TaskRow;
      this.audit("task.put", beeId, { task, outcome: "created" });
      return { task, ...(warning ? { warning } : {}) };
    });
  }

  getTask(id: string): TaskRow | null {
    const row = this.stmt("SELECT * FROM tasks WHERE id = ?").get(id) as Row | undefined;
    return row ? mapTask(row) : null;
  }

  mustGetTask(id: string): TaskRow {
    const task = this.getTask(id);
    if (!task) throw new TaskNotFoundError(id);
    return task;
  }

  listTasks(filter: { list?: string; beeId?: string; statuses?: TaskStatus[]; lifecycle?: Lifecycle } = {}): TaskRow[] {
    const where: string[] = [];
    const params: Array<string> = [];
    if (filter.lifecycle !== undefined) {
      where.push(`(bee_id IS NULL OR bee_id IN ${BEES_OF_LIFECYCLE})`);
      params.push(filter.lifecycle);
    }
    if (filter.list !== undefined) {
      where.push("list = ?");
      params.push(filter.list);
    }
    if (filter.beeId !== undefined) {
      where.push("bee_id = ?");
      params.push(filter.beeId);
    }
    if (filter.statuses && filter.statuses.length > 0) {
      where.push(`status IN (${filter.statuses.map(() => "?").join(",")})`);
      params.push(...filter.statuses);
    }
    const sql = `SELECT * FROM tasks${where.length > 0 ? ` WHERE ${where.join(" AND ")}` : ""} ORDER BY sort_order, id`;
    return (this.stmt(sql).all(...params) as Row[]).map(mapTask);
  }

  listTaskLists(): Array<{ id: string; total: number }> {
    const rows = this.stmt("SELECT list AS id, COUNT(*) AS total FROM tasks GROUP BY list ORDER BY list").all() as Row[];
    return rows.map((r) => ({ id: String(r.id), total: Number(r.total) }));
  }

  transitionTask(id: string, action: TaskTransitionAction, opts: TransitionTaskInput = {}): TaskRow {
    const rule = TASK_TRANSITIONS[action];
    return this.tx(() => {
      const current = this.mustGetTask(id);
      if (!rule.from.includes(current.status)) {
        throw new CoreError(`task ${id} is ${current.status}; ${action} requires one of: ${rule.from.join(", ")}`);
      }
      const at = this.now();
      let mailboxMessageId = current.mailboxMessageId;
      if (current.status === "queued" && CLOSING_TASK_ACTIONS.includes(action) && current.mailboxMessageId != null) {
        const carryingMessage = this.getMessage(current.mailboxMessageId);
        const canceled = carryingMessage
          ? this.cancelMessageInternal(carryingMessage.beeId, current.mailboxMessageId, true, "task.transition")
          : { canceled: false };
        if (canceled.canceled) mailboxMessageId = null;
        else mailboxMessageId = null;
      }
      const closedAt = CLOSING_TASK_ACTIONS.includes(action) ? at : action === "start" ? null : current.closedAt;
      const blockedReason = action === "block" ? (opts.reason ?? current.blockedReason) : action === "start" ? null : current.blockedReason;
      this.stmt(
        "UPDATE tasks SET status = ?, updated_at = ?, closed_at = ?, blocked_reason = ?, mailbox_message_id = ? WHERE id = ?",
      ).run(rule.to, at, closedAt, blockedReason, mailboxMessageId, id);
      const task = this.getTask(id) as TaskRow;
      this.audit("task.put", task.beeId, { task, outcome: "updated" });
      return task;
    });
  }

  claimTask(list: string, claimant: string): TaskRow | null {
    const who = requireNonEmpty(claimant, "claimTask: claimant");
    return this.tx(() => {
      const tasks = this.listTasks({ list, statuses: ["pending"] });
      const top = tasks.find((task) => task.claimedBy === null);
      if (!top) return null;
      const at = this.now();
      this.stmt("UPDATE tasks SET status = 'in-progress', claimed_by = ?, updated_at = ? WHERE id = ?").run(who, at, top.id);
      const task = this.getTask(top.id) as TaskRow;
      this.audit("task.put", task.beeId, { task, outcome: "updated" });
      return task;
    });
  }

  moveTask(id: string, anchor: { before?: string; after?: string }): TaskRow {
    const hasBefore = typeof anchor.before === "string";
    const hasAfter = typeof anchor.after === "string";
    if (hasBefore === hasAfter) throw new CoreError("moveTask: pass exactly one of before or after");
    const anchorId = (anchor.before ?? anchor.after)!;
    if (anchorId === id) throw new CoreError("moveTask: a task cannot anchor on itself");
    return this.tx(() => {
      const current = this.mustGetTask(id);
      const tasks = this.listTasks({ list: current.list }).filter((task) => task.id !== id);
      const anchorIdx = tasks.findIndex((task) => task.id === anchorId);
      if (anchorIdx === -1) throw new CoreError(`moveTask: anchor task ${anchorId} not found in ${current.list}`);
      const anchorOrder = tasks[anchorIdx]!.order;
      let nextOrder: number;
      if (hasBefore) {
        const prev = tasks[anchorIdx - 1];
        nextOrder = prev ? (prev.order + anchorOrder) / 2 : anchorOrder - ORDER_STEP;
      } else {
        const after = tasks[anchorIdx + 1];
        nextOrder = after ? (anchorOrder + after.order) / 2 : anchorOrder + ORDER_STEP;
      }
      const at = this.now();
      this.stmt("UPDATE tasks SET sort_order = ?, updated_at = ? WHERE id = ?").run(nextOrder, at, id);
      const task = this.getTask(id) as TaskRow;
      this.audit("task.put", task.beeId, { task, outcome: "updated" });
      return task;
    });
  }

  editTask(id: string, patch: EditTaskInput): TaskRow {
    return this.tx(() => {
      const current = this.mustGetTask(id);
      let title = current.title;
      if (patch.title !== undefined) {
        title = requireNonEmpty(patch.title, "editTask: title");
        if (title.includes("\n")) throw new CoreError("editTask: title must be a single line");
        if (title.length > MAX_TASK_TITLE_LENGTH) throw new CoreError(`editTask: title exceeds ${MAX_TASK_TITLE_LENGTH} characters`);
      }
      const body = patch.body === undefined ? current.body : patch.body;
      let auto = current.auto;
      if (patch.auto !== undefined) {
        if (current.originKind === "self" && patch.auto) {
          auto = false;
        } else {
          auto = patch.auto;
        }
      }
      const at = this.now();
      this.stmt("UPDATE tasks SET title = ?, body = ?, auto = ?, updated_at = ? WHERE id = ?").run(
        title,
        body,
        auto ? 1 : 0,
        at,
        id,
      );
      const task = this.getTask(id) as TaskRow;
      this.audit("task.put", task.beeId, { task, outcome: "updated" });
      return task;
    });
  }

  getTaskSupply(beeId: string): TaskSupplyRow {
    const row = this.stmt("SELECT * FROM task_supply WHERE bee_id = ?").get(beeId) as Row | undefined;
    return row ? mapTaskSupply(row) : defaultTaskSupply(beeId);
  }

  listTaskSupply(filter: { on?: boolean; lifecycle?: Lifecycle } = {}): TaskSupplyRow[] {
    const where = [...(filter.on === true ? ["enabled = 1"] : []), ...(filter.lifecycle === undefined ? [] : [`bee_id IN ${BEES_OF_LIFECYCLE}`])];
    const query = `SELECT * FROM task_supply${where.length > 0 ? ` WHERE ${where.join(" AND ")}` : ""} ORDER BY bee_id`;
    return (this.stmt(query).all(...(filter.lifecycle === undefined ? [] : [filter.lifecycle])) as Row[]).map(mapTaskSupply);
  }

  setTaskSupply(beeId: string, patch: SetTaskSupplyInput): TaskSupplyRow {
    return this.tx(() => {
      this.mustGetBee(beeId);
      const current = this.getTaskSupply(beeId);
      const on = patch.on === undefined ? current.on : patch.on;
      const limit = patch.limit === undefined ? current.limit : normalizeSupplyLimit(patch.limit);
      // --on clears the tripped breaker AND the consecutive-feed counter.
      const feeds = patch.on === true ? 0 : current.feeds;
      const paused = patch.on === true ? false : current.paused;
      this.db
        .prepare(
          `INSERT INTO task_supply(bee_id, enabled, feed_limit, feeds, paused) VALUES(?, ?, ?, ?, ?)
           ON CONFLICT(bee_id) DO UPDATE SET enabled = excluded.enabled, feed_limit = excluded.feed_limit, feeds = excluded.feeds, paused = excluded.paused`,
        )
        .run(beeId, on ? 1 : 0, limit, feeds, paused ? 1 : 0);
      const supply = this.getTaskSupply(beeId);
      this.audit("task_supply.put", beeId, { supply });
      return supply;
    });
  }

  /**
   * If the six-condition gate fires, mark the top eligible task queued, send
   * one idle mailbox message carrying the feed body, record its id, and bump
   * the consecutive-feed counter (tripping the breaker at the limit).
   */
  tryFeedTaskSupply(beeId: string): { fed: TaskRow; supply: TaskSupplyRow } | null {
    return this.tx(() => {
      const supply = this.getTaskSupply(beeId);
      // This method exposes only feed-or-null, so terminal gates can return
      // before loading unrelated rows without changing public reason ordering.
      if (!supply.on || supply.paused || supply.feeds >= supply.limit) return null;
      const tasks = this.listTasks({ list: beeTaskList(beeId) });
      if (tasks.length === 0) return null;
      if (!this.stmt("SELECT 1 FROM bees WHERE id = ? AND lifecycle = 'active'").get(beeId)) return null;
      const needsInput = this.stmt(
        "SELECT 1 FROM questions WHERE bee_id = ? AND status = 'open' LIMIT 1",
      ).get(beeId) !== undefined;
      if (needsInput) return null;
      const mailboxEmpty = !this.hasUndeliveredMessage(beeId);
      if (!mailboxEmpty) return null;
      const decision = evaluateSupplyGate({ supply, needsInput, mailboxEmpty, tasks });
      if (!decision.feed) return null;
      const task = decision.feed;
      const at = this.now();
      this.stmt("UPDATE tasks SET status = 'queued', fed_at = ?, stalled_at = NULL, updated_at = ? WHERE id = ?").run(
        at,
        at,
        task.id,
      );
      const remaining = tasks.filter((t) => t.status === "pending" && t.id !== task.id).length;
      const queued = this.getTask(task.id) as TaskRow;
      const body = buildTaskFeedBody(queued, remaining);
      const sent = this.send(beeId, body, { sender: TASK_SUPPLY_SENDER_NAME, urgency: "idle" });
      this.stmt("UPDATE tasks SET mailbox_message_id = ?, updated_at = ? WHERE id = ?").run(sent.message.id, at, task.id);
      const feeds = supply.feeds + 1;
      const paused = supply.paused || feeds >= supply.limit;
      this.db
        .prepare(
          `INSERT INTO task_supply(bee_id, enabled, feed_limit, feeds, paused) VALUES(?, 1, ?, ?, ?)
           ON CONFLICT(bee_id) DO UPDATE SET feeds = excluded.feeds, paused = excluded.paused`,
        )
        .run(beeId, supply.limit, feeds, paused ? 1 : 0);
      const fed = this.getTask(task.id) as TaskRow;
      this.audit("task.put", beeId, { task: fed, outcome: "updated" });
      const nextSupply = this.getTaskSupply(beeId);
      this.audit("task_supply.put", beeId, { supply: nextSupply });
      return { fed, supply: nextSupply };
    });
  }

  /**
   * One idle tick with empty mail and an auto-fed in-flight task: stamp
   * stalledAt (idempotent). The inbox surfaces stalled tasks.
   */
  maybeStallFedTask(beeId: string): TaskRow | null {
    return this.tx(() => {
      const rt = this.currentRuntime(beeId);
      if (rt && (rt.state === "booting" || rt.state === "running")) return null;
      if (this.hasUndeliveredMessage(beeId)) return null;
      const inflight = this.listTasks({ list: beeTaskList(beeId) }).find(
        (task) => (task.status === "queued" || (task.status === "in-progress" && task.fedAt !== null)) && task.stalledAt === null && task.fedAt !== null,
      );
      if (!inflight) return null;
      const at = this.now();
      this.stmt("UPDATE tasks SET stalled_at = ?, updated_at = ? WHERE id = ?").run(at, at, inflight.id);
      const task = this.getTask(inflight.id) as TaskRow;
      this.audit("task.put", beeId, { task, outcome: "updated" });
      return task;
    });
  }

  private applyResetTaskSupplyFeeds(beeId: string): void {
    const current = this.getTaskSupply(beeId);
    if (current.feeds <= 0) return;
    this.db
      .prepare(
        `INSERT INTO task_supply(bee_id, enabled, feed_limit, feeds, paused) VALUES(?, ?, ?, 0, ?)
         ON CONFLICT(bee_id) DO UPDATE SET feeds = 0`,
      )
      .run(beeId, current.on ? 1 : 0, current.limit, current.paused ? 1 : 0);
    this.audit("task_supply.put", beeId, { supply: this.getTaskSupply(beeId) });
  }

  // -------------------------------------------------------------------------
  // Audit access & snapshots
  // -------------------------------------------------------------------------

  /** Highest audit seq written so far (0 for an empty log) — the store's change version. */
  lastAuditSeq(): number {
    if (this.cachedAuditSeq !== null) return this.cachedAuditSeq;
    const row = this.stmt("SELECT MAX(seq) AS seq FROM audit").get() as Row | undefined;
    const seq = row?.seq == null ? 0 : Number(row.seq);
    this.cachedAuditSeq = seq;
    return seq;
  }

  auditRows(fromSeq = 0, limit?: number): AuditRow[] {
    // Bounded when the caller says so: the watch flush reads maxBatch+1 to
    // detect a gap WITHOUT materializing the whole backlog — the unbounded
    // read here was the 5.9s accept-loop stall of 2026-08-21 (every watcher
    // with an old cursor triggered a full audit-table scan per tick).
    const rows = (
      limit !== undefined
        ? this.db.prepare("SELECT * FROM audit WHERE seq > ? ORDER BY seq LIMIT ?").all(fromSeq, limit)
        : this.db.prepare("SELECT * FROM audit WHERE seq > ? ORDER BY seq").all(fromSeq)
    ) as Row[];
    return rows.map(mapAudit);
  }

  /** The LAST `limit` audit rows after `afterSeq` (optionally one bee's), in
   * ascending order — the audit-tail RPC used to read the whole table and
   * slice in JS. */
  auditTail(afterSeq: number, limit: number, beeId?: string | null): AuditRow[] {
    const rows = (
      beeId
        ? this.db
            .prepare("SELECT * FROM audit WHERE seq > ? AND bee_id = ? ORDER BY seq DESC LIMIT ?")
            .all(afterSeq, beeId, limit)
        : this.db
            .prepare("SELECT * FROM audit WHERE seq > ? ORDER BY seq DESC LIMIT ?")
            .all(afterSeq, limit)
    ) as Row[];
    return rows.map(mapAudit).reverse();
  }

  // -------------------------------------------------------------------------
  // v22 — cells registry + bee_moves + cell_ops
  // -------------------------------------------------------------------------

  putCell(input: {
    id?: string;
    sourceBeeId: string;
    originRepo: string;
    sha: string;
    wrapper: string;
    spaceName: string;
    spaceDir: string;
    gitCommonDirRealpath: string;
    objectFormat: CellRow["repository"]["objectFormat"];
    sandbox?: boolean | null;
  }): CellRow {
    return this.tx(() => {
      this.mustGetBee(input.sourceBeeId);
      const id = input.id ?? randomUUID();
      const at = this.now();
      this.db
        .prepare(
          `INSERT INTO cells(id, source_bee_id, state, git_common_dir, object_format, origin_repo, sha, wrapper, space_name, space_dir, sandbox, created_at)
           VALUES(?, ?, 'active', ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          id,
          input.sourceBeeId,
          input.gitCommonDirRealpath,
          input.objectFormat,
          input.originRepo,
          input.sha,
          input.wrapper,
          input.spaceName,
          input.spaceDir,
          input.sandbox == null ? null : input.sandbox ? 1 : 0,
          at,
        );
      this.stmt("UPDATE bees SET cell_id = ? WHERE id = ?").run(id, input.sourceBeeId);
      const cell = this.mustGetCell(id);
      this.audit("cell.put", input.sourceBeeId, { cell, previous: null });
      return cell;
    });
  }

  getCell(cellId: string): CellRow | null {
    const row = this.stmt("SELECT * FROM cells WHERE id = ?").get(cellId) as Row | undefined;
    return row ? mapCell(row) : null;
  }

  cellStates(): Array<{ sourceBeeId: string; state: CellState }> {
    return (this.stmt("SELECT source_bee_id, state FROM cells").all() as Row[]).map((row) => ({ sourceBeeId: String(row.source_bee_id), state: row.state as CellState }));
  }

  beesWithLiveRuntime(): string[] {
    return (this.stmt("SELECT DISTINCT bee_id FROM runtimes WHERE state != 'stopped'").all() as Row[]).map((row) => String(row.bee_id));
  }

  beesWithMultilineDelivery(): string[] {
    return (this.stmt("SELECT DISTINCT bee_id FROM multiline_delivery").all() as Row[]).map((row) => String(row.bee_id));
  }

  listCells(lifecycle?: Lifecycle): CellRow[] {
    const rows = lifecycle === undefined
      ? this.stmt("SELECT * FROM cells ORDER BY id").all()
      : this.stmt("SELECT * FROM cells WHERE id IN (SELECT cell_id FROM bees WHERE lifecycle = ? AND cell_id != '') ORDER BY id").all(lifecycle);
    return (rows as Row[]).map(mapCell);
  }

  private mustGetCell(cellId: string): CellRow {
    const cell = this.getCell(cellId);
    if (!cell) throw new CellNotFoundError(cellId);
    return cell;
  }

  retainCell(cellId: string): CellRow {
    return this.tx(() => {
      const cell = this.mustGetCell(cellId);
      if (cell.state === "retained") return cell;
      const at = this.now();
      this.stmt("UPDATE cells SET state = 'retained', retained_at = ? WHERE id = ?").run(at, cellId);
      const next = this.mustGetCell(cellId);
      this.audit("cell.put", cell.sourceBeeId, { cell: next, previous: cell });
      return next;
    });
  }

  /**
   * v31 — retention reclaimed the Cell directory. The allocation survives
   * (row, id, `bees.cell_id`, cwd): `active → evicted`. `head` is the Cell
   * HEAD the reaper verified reachable from the origin, so a later runtime
   * start re-provisions exactly where the agent left off. Idempotent when
   * already evicted; any other state is an illegal transition.
   */
  evictCell(cellId: string, input: { head: string | null; bytes: number | null; reason: string; envFiles?: string[]; keptPaths?: string[]; workBundle?: { sha: string | null; bytes: number; commits: number; paths: number } | null }): CellRow {
    return this.tx(() => {
      const cell = this.mustGetCell(cellId);
      if (cell.state === "evicted") return cell;
      if (cell.state !== "active") {
        throw new IllegalTransitionError(`cell ${cellId} is ${cell.state}; only an active Cell can be evicted`);
      }
      const at = this.now();
      this.stmt("UPDATE cells SET state = 'evicted', evicted_at = ?, evicted_head = ? WHERE id = ?").run(at, input.head, cellId);
      const next = this.mustGetCell(cellId);
      this.audit("cell.put", cell.sourceBeeId, { cell: next, previous: cell });
      this.audit("cell.evicted", cell.sourceBeeId, { cellId, evictedAt: at, head: input.head, bytes: input.bytes, reason: input.reason, envFiles: input.envFiles ?? [], keptPaths: input.keptPaths ?? [], workBundle: input.workBundle ?? null });
      return next;
    });
  }

  markCellParked(cellId: string): CellRow {
    return this.tx(() => {
      const cell = this.mustGetCell(cellId);
      if (cell.state !== "active" || cell.parkedAt != null) return cell;
      this.stmt("UPDATE cells SET parked_at = ? WHERE id = ?").run(this.now(), cellId);
      const next = this.mustGetCell(cellId);
      this.audit("cell.put", cell.sourceBeeId, { cell: next, previous: cell });
      return next;
    });
  }

  markCellUnparked(cellId: string): CellRow {
    return this.tx(() => {
      const cell = this.mustGetCell(cellId);
      if (cell.parkedAt == null) return cell;
      this.stmt("UPDATE cells SET parked_at = NULL WHERE id = ?").run(cellId);
      const next = this.mustGetCell(cellId);
      this.audit("cell.put", cell.sourceBeeId, { cell: next, previous: cell });
      return next;
    });
  }

  recordCellWip(cellId: string, wip: { sha: string; tree: string; pushedAt: number; confirmedAt: number | null }): CellRow {
    return this.tx(() => {
      const cell = this.mustGetCell(cellId);
      if (cell.wipSha === wip.sha && cell.wipTree === wip.tree && (cell.wipConfirmedAt != null) === (wip.confirmedAt != null)) return cell;
      this.stmt("UPDATE cells SET wip_sha = ?, wip_tree = ?, wip_pushed_at = ?, wip_confirmed_at = ? WHERE id = ?").run(wip.sha, wip.tree, wip.pushedAt, wip.confirmedAt, cellId);
      const next = this.mustGetCell(cellId);
      this.audit("cell.put", cell.sourceBeeId, { cell: next, previous: cell });
      return next;
    });
  }

  /** The Cell's work was saved as a local bundle (before the checkout is removed); the row carries the fact until a verified restore or the bee's deletion. */
  recordCellWork(cellId: string, work: { at: number; sha: string | null; bytes: number }): CellRow {
    return this.tx(() => {
      const cell = this.mustGetCell(cellId);
      this.stmt("UPDATE cells SET work_bundle_at = ?, work_bundle_sha = ?, work_bundle_bytes = ?, hold_reason = NULL, hold_detail = NULL WHERE id = ?").run(work.at, work.sha, work.bytes, cellId);
      const next = this.mustGetCell(cellId);
      this.audit("cell.put", cell.sourceBeeId, { cell: next, previous: cell });
      return next;
    });
  }

  clearCellWork(cellId: string): CellRow {
    return this.tx(() => {
      const cell = this.mustGetCell(cellId);
      if (cell.workBundleAt == null && cell.workBundleSha == null && cell.workBundleBytes == null) return cell;
      this.stmt("UPDATE cells SET work_bundle_at = NULL, work_bundle_sha = NULL, work_bundle_bytes = NULL WHERE id = ?").run(cellId);
      const next = this.mustGetCell(cellId);
      this.audit("cell.put", cell.sourceBeeId, { cell: next, previous: cell });
      return next;
    });
  }

  /** Why retention holds the Cell, for clients that read the row; null clears it. Quiet when unchanged. */
  recordCellHold(cellId: string, hold: { reason: string; detail: CellHoldDetail } | null): CellRow {
    return this.tx(() => {
      const cell = this.mustGetCell(cellId);
      const reason = hold?.reason ?? null;
      const detail = hold == null ? null : JSON.stringify({ ...hold.detail, at: 0 });
      const current = cell.holdDetail == null ? null : JSON.stringify({ ...cell.holdDetail, at: 0 });
      if (cell.holdReason === reason && current === detail) return cell;
      this.stmt("UPDATE cells SET hold_reason = ?, hold_detail = ? WHERE id = ?").run(reason, hold == null ? null : JSON.stringify(hold.detail), cellId);
      const next = this.mustGetCell(cellId);
      this.audit("cell.put", cell.sourceBeeId, { cell: next, previous: cell });
      return next;
    });
  }

  /** v31 — the driver materialized an evicted Cell again: `evicted → active`. No-op otherwise. */
  reactivateCell(cellId: string): { cell: CellRow; applied: boolean } {
    return this.tx(() => {
      const cell = this.mustGetCell(cellId);
      if (cell.state !== "evicted") return { cell, applied: false };
      this.stmt("UPDATE cells SET state = 'active', evicted_at = NULL, evicted_head = NULL, parked_at = NULL, hold_reason = NULL, hold_detail = NULL WHERE id = ?").run(cellId);
      const next = this.mustGetCell(cellId);
      this.audit("cell.put", cell.sourceBeeId, { cell: next, previous: cell });
      return { cell: next, applied: true };
    });
  }

  markCellRemoved(cellId: string): CellRow {
    return this.tx(() => {
      const cell = this.mustGetCell(cellId);
      if (cell.state === "removed") return cell;
      const at = this.now();
      this.stmt("UPDATE cells SET state = 'removed', removed_at = ? WHERE id = ?").run(at, cellId);
      const bee = this.getBee(cell.sourceBeeId);
      if (bee?.cellId === cellId) {
        this.stmt("UPDATE bees SET cell_id = NULL WHERE id = ?").run(cell.sourceBeeId);
      }
      this.audit("cell.removed", cell.sourceBeeId, { cellId, removedAt: at });
      return this.mustGetCell(cellId);
    });
  }

  getBeeMove(moveId: string): BeeMoveRow | null {
    const row = this.stmt("SELECT * FROM bee_moves WHERE id = ?").get(moveId) as Row | undefined;
    return row ? mapBeeMove(row) : null;
  }

  getBeeMoveByKey(idempotencyKey: string): BeeMoveRow | null {
    const row = this.stmt("SELECT * FROM bee_moves WHERE idempotency_key = ?").get(idempotencyKey) as Row | undefined;
    return row ? mapBeeMove(row) : null;
  }

  listBeeMoves(lifecycle?: Lifecycle): BeeMoveRow[] {
    const rows = lifecycle === undefined
      ? this.stmt("SELECT * FROM bee_moves ORDER BY id").all()
      : this.stmt(`SELECT * FROM bee_moves WHERE bee_id IN ${BEES_OF_LIFECYCLE} ORDER BY id`).all(lifecycle);
    return (rows as Row[]).map(mapBeeMove);
  }

  latestMoveOf(beeId: string): BeeMoveRow | null {
    const row = this.stmt("SELECT * FROM bee_moves WHERE bee_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 1").get(
      beeId,
    ) as Row | undefined;
    return row ? mapBeeMove(row) : null;
  }

  activeMoveOf(beeId: string): BeeMoveRow | null {
    const row = this.stmt(
      "SELECT m.* FROM bees b JOIN bee_moves m ON m.id = b.active_move_id WHERE b.id = ?",
    ).get(beeId) as Row | undefined;
    return row ? mapBeeMove(row) : null;
  }

  /** Move reconciliation reads only admitted work, not the full bee roster or receipt history. */
  listActiveBeeMoves(): BeeMoveRow[] {
    return (this.stmt(
      `SELECT m.* FROM bees b JOIN bee_moves m ON m.id = b.active_move_id
       WHERE b.active_move_id IS NOT NULL ORDER BY b.active_move_id`,
    ).all() as Row[]).map(mapBeeMove);
  }

  /** Latest move whose dest instruction is still owed, including failed-after-placement. */
  placementInstructionMove(beeId: string): BeeMoveRow | null {
    const move = this.latestMoveOf(beeId);
    if (!move || move.instructionsApplied || !move.instructionsPending) return null;
    return move;
  }

  private mustBeeMove(moveId: string): BeeMoveRow {
    const move = this.getBeeMove(moveId);
    if (!move) throw new CoreError(`bee move not found: ${moveId}`);
    return move;
  }

  admitBeeMove(input: {
    beeId: string;
    idempotencyKey: string;
    requestHash: string;
    expected: { placementVersion: number; cellId: string };
    destinationCwd: string;
    observedHead?: string;
  }): BeeMoveRow {
    if (typeof input.idempotencyKey !== "string" || input.idempotencyKey.length === 0) {
      throw new CoreError("admitBeeMove: idempotencyKey is required");
    }
    return this.tx(() => {
      const existing = this.stmt("SELECT * FROM bee_moves WHERE idempotency_key = ?").get(input.idempotencyKey) as
        | Row
        | undefined;
      if (existing) {
        const record = mapBeeMove(existing);
        if (record.requestHash !== input.requestHash) throw new IdempotencyConflictError();
        return record;
      }
      const bee = this.mustGetBee(input.beeId);
      if (bee.activeMoveId) throw new MoveInProgressError(bee.activeMoveId);
      if (bee.activeHandoffId) throw new HandoffInProgressError(bee.activeHandoffId);
      if (bee.substrate !== "cell") {
        throw new CoreError(`admitBeeMove: bee ${input.beeId} is on substrate '${bee.substrate}', not cell`);
      }
      if (bee.cellId !== input.expected.cellId || bee.placementVersion !== input.expected.placementVersion) {
        throw new StalePlacementError(
          `expected placementVersion ${input.expected.placementVersion} cell ${input.expected.cellId}; ` +
            `have ${bee.placementVersion} cell ${bee.cellId ?? "none"}`,
        );
      }
      const cell = this.mustGetCell(input.expected.cellId);
      if (cell.state !== "active") throw new CellNotFoundError(input.expected.cellId);
      const rt = this.currentRuntime(input.beeId);
      const sourceGeneration = rt?.generation ?? 0;
      const id = randomUUID();
      this.invalidateAuthDeathRecovery(input.beeId);
      const nextVersion = bee.placementVersion + 1;
      const stopKey = beeMoveStopKey(id, sourceGeneration);
      const reviveKey = beeMoveReviveKey(id);
      const at = this.now();
      this.db
        .prepare(
          `INSERT INTO bee_moves(id, bee_id, idempotency_key, request_hash, phase, source_generation, from_cwd, from_substrate, to_cwd, to_substrate, retained_cell_id, stop_command_key, revive_command_key, placement_version, instructions_pending, instructions_applied, observed_head, created_at, updated_at)
           VALUES(?, ?, ?, ?, 'stopping', ?, ?, 'cell', ?, 'hsr', ?, ?, ?, ?, 1, 0, ?, ?, ?)`,
        )
        .run(
          id,
          input.beeId,
          input.idempotencyKey,
          input.requestHash,
          sourceGeneration,
          bee.cwd,
          input.destinationCwd,
          cell.id,
          stopKey,
          reviveKey,
          nextVersion,
          input.observedHead ?? "",
          at,
          at,
        );
      this.stmt("UPDATE bees SET active_move_id = ? WHERE id = ?").run(id, input.beeId);
      this.mootCommandsQueuedBeforeMove(input.beeId, at, stopKey, reviveKey);
      this.applyEnqueue("stop", input.beeId, { cause: "stopped_by_system", reason: "bee.move" }, sourceGeneration, stopKey);
      const move = this.mustBeeMove(id);
      this.audit("bee.move_admitted", input.beeId, { move });
      return move;
    });
  }

  setBeeMovePhase(moveId: string, phase: BeeMovePhase): BeeMoveRow {
    return this.tx(() => this.applySetBeeMovePhase(moveId, phase));
  }

  /** Placement commit: retain cell, flip cwd/substrate, enqueue revive, phase starting. */
  commitBeePlacement(moveId: string): BeeMoveRow {
    return this.tx(() => {
      const previous = this.mustBeeMove(moveId);
      const bee = this.mustGetBee(previous.beeId);
      if (previous.phase === "complete") return previous;
      if (previous.phase === "starting" && bee.activeMoveId === moveId) return previous;
      if (bee.activeMoveId !== moveId) {
        throw new IllegalTransitionError(`commitBeePlacement: move ${moveId} is not the bee's active move`);
      }
      if (previous.phase !== "placing") {
        throw new IllegalTransitionError(`commitBeePlacement: move ${moveId} is ${previous.phase}, not placing`);
      }
      const rt = this.currentRuntime(previous.beeId);
      if (!rt || rt.generation !== previous.sourceGeneration || rt.state !== "stopped") {
        throw new IllegalTransitionError(
          `commitBeePlacement: source generation ${previous.sourceGeneration} is not stopped`,
        );
      }
      this.retainCell(previous.retainedCellId);
      this.db
        .prepare("UPDATE bees SET substrate = 'hsr', cwd = ?, placement_version = ? WHERE id = ?")
        .run(previous.to.cwd, previous.to.version, previous.beeId);
      this.applyEnqueue("revive", previous.beeId, { reason: "bee.move" }, previous.sourceGeneration, previous.reviveCommandKey);
      const next = this.mustGetBee(previous.beeId);
      this.audit("bee.placement", previous.beeId, {
        beeId: previous.beeId,
        placementVersion: next.placementVersion,
        cwd: next.cwd,
        previousCwd: bee.cwd,
        substrate: next.substrate,
        previousSubstrate: bee.substrate,
        cellId: next.cellId,
      });
      return this.applySetBeeMovePhase(moveId, "starting");
    });
  }

  failBeeMove(moveId: string, failure: BeeMoveFailure): BeeMoveRow {
    return this.tx(() => {
      const move = this.applyFailBeeMove(moveId, failure);
      this.rearmWakeIfFencedMail(move.beeId);
      return move;
    });
  }

  supersedeBeeMove(beeId: string, detail: string): BeeMoveRow | null {
    return this.tx(() => {
      const bee = this.getBee(beeId);
      if (!bee?.activeMoveId) return null;
      const move = this.applySupersedeBeeMove(bee.activeMoveId, { stage: "validate", code: "superseded", detail });
      this.rearmWakeIfFencedMail(beeId);
      return move;
    });
  }

  completeBeeMove(moveId: string): BeeMoveRow {
    return this.tx(() => {
      const previous = this.mustBeeMove(moveId);
      if (previous.phase === "complete") return previous;
      const bee = this.mustGetBee(previous.beeId);
      if (bee.activeMoveId !== moveId) {
        throw new IllegalTransitionError(`completeBeeMove: move ${moveId} is not the bee's active move`);
      }
      this.stmt("UPDATE bee_moves SET instructions_pending = 0, instructions_applied = 1, updated_at = ? WHERE id = ?").run(
        this.now(),
        moveId,
      );
      const moved = this.applySetBeeMovePhase(moveId, "complete");
      this.stmt("UPDATE bees SET active_move_id = NULL WHERE id = ? AND active_move_id = ?").run(previous.beeId, moveId);
      return this.mustBeeMove(moved.id);
    });
  }

  markMoveInstructionsApplied(moveId: string): BeeMoveRow {
    return this.tx(() => {
      const previous = this.mustBeeMove(moveId);
      if (previous.instructionsApplied) return previous;
      const at = this.now();
      this.stmt(
        "UPDATE bee_moves SET instructions_applied = 1, instructions_pending = 0, updated_at = ? WHERE id = ?",
      ).run(at, moveId);
      const move = this.mustBeeMove(moveId);
      this.audit("bee.move_instructions", previous.beeId, { moveId, beeId: previous.beeId, move });
      return move;
    });
  }

  private applySetBeeMovePhase(moveId: string, phase: BeeMovePhase): BeeMoveRow {
    const previous = this.mustBeeMove(moveId);
    if (previous.phase === phase) return previous;
    if (!beeMoveTransitionLegal(previous.phase, phase)) {
      throw new IllegalTransitionError(`bee move ${moveId}: ${previous.phase} → ${phase} is not a legal transition`);
    }
    if (phase !== "failed" && phase !== "complete") {
      const bee = this.mustGetBee(previous.beeId);
      if (bee.activeMoveId !== moveId) {
        throw new IllegalTransitionError(`bee move ${moveId} is not the bee's active move`);
      }
    }
    if (phase === "placing") {
      const rt = this.currentRuntime(previous.beeId);
      if (!rt || rt.generation !== previous.sourceGeneration || rt.state !== "stopped") {
        throw new IllegalTransitionError(
          `bee move ${moveId}: placing requires source generation ${previous.sourceGeneration} stopped`,
        );
      }
    }
    const at = this.now();
    this.stmt("UPDATE bee_moves SET phase = ?, updated_at = ? WHERE id = ?").run(phase, at, moveId);
    const move = this.mustBeeMove(moveId);
    this.audit("bee.move_phase", previous.beeId, {
      moveId,
      beeId: previous.beeId,
      phase,
      previous: previous.phase,
      move,
    });
    return move;
  }

  private applyFailBeeMove(moveId: string, failure: BeeMoveFailure): BeeMoveRow {
    const previous = this.mustBeeMove(moveId);
    if (previous.phase === "failed") return previous;
    if (previous.phase === "complete") {
      throw new IllegalTransitionError(`bee move ${moveId} is already complete`);
    }
    const bee = this.mustGetBee(previous.beeId);
    const placed = bee.substrate === previous.to.substrate && bee.cwd === previous.to.cwd
      && bee.placementVersion === previous.to.version;
    const at = this.now();
    this.stmt(
      "UPDATE bee_moves SET failure_json = ?, instructions_pending = ?, updated_at = ? WHERE id = ?",
    ).run(JSON.stringify(failure), placed ? 1 : 0, at, moveId);
    this.applySetBeeMovePhase(moveId, "failed");
    this.stmt("UPDATE bees SET active_move_id = NULL WHERE id = ? AND active_move_id = ?").run(previous.beeId, moveId);
    const move = this.mustBeeMove(moveId);
    this.audit("bee.move_failed", previous.beeId, { moveId, beeId: previous.beeId, failure, move });
    return move;
  }

  private rearmWakeIfFencedMail(beeId: string): void {
    if (!this.undeliveredMessages(beeId).some(message => message.deliveryHold?.stage !== "held")) return;
    this.applyWakeIfNeeded(beeId);
  }

  /** Operator archive/delete/revive or an explicit user stop, not hang/idle/move stops. */
  private lifecycleCommandSupersedesMove(
    verb: Verb,
    args: Record<string, unknown>,
    _key: string | null,
  ): boolean {
    if (verb === "archive" || verb === "delete" || verb === "revive") return true;
    return verb === "stop" && args.cause === "stopped_by_user";
  }

  private mootCommandsQueuedBeforeMove(
    beeId: string,
    admittedAt: number,
    stopKey: string,
    reviveKey: string,
    reason = "stale_before_move",
  ): void {
    const pending = this.listCommands({ beeId }).filter(
      (c) =>
        (c.status === "queued" || c.status === "running") &&
        c.enqueuedAt <= admittedAt &&
        c.idempotencyKey !== stopKey &&
        c.idempotencyKey !== reviveKey &&
        (c.verb === "spawn" || c.verb === "send_wake" || c.verb === "revive" || c.args.thenRevive === true),
    );
    const at = this.now();
    for (const cmd of pending) {
      this.db.prepare("UPDATE commands SET status = 'done', finished_at = ? WHERE id = ?").run(at, cmd.id);
      this.audit("command.moot", beeId, {
        commandId: cmd.id,
        verb: cmd.verb,
        targetGeneration: cmd.targetGeneration,
        currentGeneration: this.currentRuntime(beeId)?.generation ?? 0,
        finishedAt: at,
        reason,
      });
    }
  }

  private applySupersedeBeeMove(moveId: string, failure: BeeMoveFailure): BeeMoveRow {
    const previous = this.mustBeeMove(moveId);
    const move = this.applyFailBeeMove(moveId, failure);
    for (const key of [previous.stopCommandKey, previous.reviveCommandKey]) {
      const cmd = this.getCommandByIdempotencyKey(key);
      if (cmd && (cmd.status === "queued" || cmd.status === "running")) {
        const at = this.now();
        this.db.prepare("UPDATE commands SET status = 'done', finished_at = ? WHERE id = ?").run(at, cmd.id);
        this.audit("command.moot", cmd.beeId, {
          commandId: cmd.id,
          verb: cmd.verb,
          targetGeneration: cmd.targetGeneration,
          currentGeneration: this.currentRuntime(cmd.beeId)?.generation ?? 0,
          finishedAt: at,
          reason: "move_superseded",
        });
      }
    }
    return move;
  }

  // -------------------------------------------------------------------------
  // v25 — thread fork / native compaction. The spawn command is admitted in
  // the same transaction but cannot run until the copy/compaction gate opens.
  getThreadOperation(id: string): ThreadOperationRow | null {
    const row = this.stmt("SELECT row_json FROM thread_operations WHERE id = ?").get(id) as Row | undefined;
    return row ? JSON.parse(String(row.row_json)) as ThreadOperationRow : null;
  }

  threadOperationByKey(key: string): ThreadOperationRow | null {
    const row = this.stmt("SELECT row_json FROM thread_operations WHERE idempotency_key = ?").get(key) as Row | undefined;
    return row ? JSON.parse(String(row.row_json)) as ThreadOperationRow : null;
  }

  threadOperationForSuccessor(beeId: string): ThreadOperationRow | null {
    const row = this.stmt("SELECT row_json FROM thread_operations WHERE successor_bee_id = ?").get(beeId) as Row | undefined;
    return row ? JSON.parse(String(row.row_json)) as ThreadOperationRow : null;
  }

  listThreadOperations(pendingOnly = false, lifecycle?: Lifecycle): ThreadOperationRow[] {
    const where = [...(pendingOnly ? ["phase NOT IN ('ready','failed')"] : []), ...(lifecycle === undefined ? [] : [`successor_bee_id IN ${BEES_OF_LIFECYCLE}`])];
    return (this.stmt(`SELECT row_json FROM thread_operations ${where.length > 0 ? `WHERE ${where.join(" AND ")}` : ""} ORDER BY id`).all(...(lifecycle === undefined ? [] : [lifecycle])) as Row[])
      .map(row => JSON.parse(String(row.row_json)) as ThreadOperationRow);
  }

  admitThreadOperation(input: Omit<ThreadOperationRow, "commandId" | "continuationMessageId" | "createdAt" | "updatedAt" | "phase" | "transcriptReady" | "compacted" | "attempt" | "worker" | "failure">, successor: CreateBeeInput): ThreadOperationRow {
    return this.tx(() => {
      const previous = this.threadOperationByKey(input.idempotencyKey);
      if (previous) {
        if (previous.requestHash !== input.requestHash) throw new IdempotencyConflictError("thread operation key is already bound to another request");
        return previous;
      }
      if (input.kind === "fork" && input.instruction !== null) throw new CoreError("Fork cannot accept an instruction");
      if (input.kind === "handoff" && !input.instruction?.trim()) throw new CoreError("Handoff requires a compaction instruction");
      this.mustGetBee(input.sourceBeeId);
      if (successor.id !== input.successorBeeId) throw new CoreError("successor identity mismatch");
      const created = this.createBee(successor);
      this.updateRuntimeState(input.successorBeeId, created.runtime.generation, "stopped", { exitCause: "stopped_by_system", exitDetail: "handoff_successor" });
      this.recordFork(input.successorBeeId, input.sourceBeeId, null);
      this.recordProviderSessionId(input.successorBeeId, input.successorProviderSessionId);
      const command = this.enqueueCommand("spawn", input.successorBeeId, { threadOperationId: input.id });
      const at = this.now();
      const row: ThreadOperationRow = { ...input, commandId: command.id, continuationMessageId: null,
        phase: "copying", transcriptReady: false, compacted: false, attempt: 0, worker: null, failure: null, createdAt: at, updatedAt: at };
      this.writeThreadOperation(row);
      if (input.kind === "handoff") {
        row.continuationMessageId = this.send(input.successorBeeId, "Continue from the compacted conversation.", { sender: "honeybee", origin: "spawn.prompt" }).message.id;
        this.writeThreadOperation(row);
      }
      return row;
    });
  }

  updateThreadOperation(id: string, patch: Partial<Pick<ThreadOperationRow, "phase" | "transcriptReady" | "compacted" | "attempt" | "worker" | "failure">>): ThreadOperationRow {
    return this.tx(() => {
      const old = this.getThreadOperation(id);
      if (!old) throw new CoreError(`thread operation not found: ${id}`);
      const phase = patch.phase ?? old.phase;
      const edges: Record<ThreadOperationPhase, ThreadOperationPhase[]> = {
        copying: ["compacting", "starting", "failed"], compacting: ["starting", "failed"], starting: ["ready", "failed"], ready: [], failed: [],
      };
      if (phase !== old.phase && !edges[old.phase].includes(phase)) throw new IllegalTransitionError(`thread operation ${old.phase} -> ${phase}`);
      const row = { ...old, ...patch };
      if (row.kind === "fork" && (row.compacted || row.phase === "compacting")) throw new CoreError("Fork cannot request compaction");
      if (row.phase === "failed" && !row.failure) throw new CoreError("Thread failure requires a typed reason");
      if ((row.phase === "starting" || row.phase === "ready") && (!row.transcriptReady || (row.kind === "handoff" && !row.compacted))) throw new CoreError("thread readiness requires history and compaction");
      if (JSON.stringify(row) === JSON.stringify(old)) return old;
      row.updatedAt = this.now();
      this.writeThreadOperation(row);
      return row;
    });
  }

  retryThreadOperation(id: string): ThreadOperationRow {
    return this.tx(() => {
      const row = this.getThreadOperation(id);
      if (!row) throw new CoreError(`thread operation not found: ${id}`);
      if (row.phase !== "failed") return row;
      if (!row.failure?.retryable || !this.getBee(row.successorBeeId)) throw new CoreError("thread operation is not recoverable");
      row.phase = row.failure.stage;
      row.failure = null;
      row.attempt = 0;
      row.updatedAt = this.now();
      if (row.phase === "starting") {
        this.resetSpawnFailures(row.successorBeeId, `thread operation ${id} retry`);
        this.enqueueCommand("revive", row.successorBeeId, { threadOperationId: id });
      }
      this.writeThreadOperation(row);
      return row;
    });
  }

  private writeThreadOperation(row: ThreadOperationRow): void {
    this.stmt(`INSERT INTO thread_operations(id, idempotency_key, successor_bee_id, phase, row_json) VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET phase = excluded.phase, row_json = excluded.row_json`)
      .run(row.id, row.idempotencyKey, row.successorBeeId, row.phase, JSON.stringify(row));
    this.audit("thread_operation.put", row.successorBeeId, { operation: threadOperationView(row), row });
  }

  // v23 — transcript segments + bee_handoffs
  // -------------------------------------------------------------------------

  private insertTranscriptSegment(input: {
    id?: string;
    beeId: string;
    ordinal: number;
    harness: string;
    providerSessionId: string | null;
    fromGeneration: number;
    path: string | null;
    handoffId: string | null;
    createdAt?: number;
  }): TranscriptSegmentRow {
    // Deterministic by construction (bee + ordinal are unique): no rng draw.
    const id = input.id ?? `seg:${input.beeId}:${input.ordinal}`;
    const at = input.createdAt ?? this.now();
    this.db
      .prepare(
        `INSERT INTO transcript_segments(id, bee_id, ordinal, harness, provider_session_id, from_generation, to_generation, path, handoff_id, created_at, closed_at)
         VALUES(?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, NULL)`,
      )
      .run(id, input.beeId, input.ordinal, input.harness, input.providerSessionId, input.fromGeneration, input.path, input.handoffId, at);
    const segment = this.mustTranscriptSegment(id);
    this.audit("transcript_segment.put", input.beeId, { segment });
    return segment;
  }

  private mustTranscriptSegment(id: string): TranscriptSegmentRow {
    const row = this.stmt("SELECT * FROM transcript_segments WHERE id = ?").get(id) as Row | undefined;
    if (!row) throw new CoreError(`transcript segment not found: ${id}`);
    return mapTranscriptSegment(row);
  }

  private applySegmentProviderSession(segmentId: string, providerSessionId: string): TranscriptSegmentRow {
    this.stmt("UPDATE transcript_segments SET provider_session_id = ? WHERE id = ?").run(providerSessionId, segmentId);
    const segment = this.mustTranscriptSegment(segmentId);
    this.audit("transcript_segment.put", segment.beeId, { segment });
    return segment;
  }

  private applyCloseSegment(segmentId: string, toGeneration: number, at: number): TranscriptSegmentRow {
    this.stmt("UPDATE transcript_segments SET to_generation = ?, closed_at = ? WHERE id = ?").run(toGeneration, at, segmentId);
    const segment = this.mustTranscriptSegment(segmentId);
    this.audit("transcript_segment.put", segment.beeId, { segment });
    return segment;
  }

  getChampion(id: string): ChampionRow | null {
    const row = this.stmt("SELECT * FROM champions WHERE id = ?").get(id) as Row | undefined;
    return row ? mapChampion(row) : null;
  }

  getChampionByBee(beeId: string): ChampionRow | null {
    const row = this.stmt("SELECT * FROM champions WHERE current_bee_id = ?").get(beeId) as Row | undefined;
    return row ? mapChampion(row) : null;
  }

  listChampions(filter: { includeArchived?: boolean } = {}): ChampionRow[] {
    const rows = (filter.includeArchived === false
      ? this.stmt("SELECT * FROM champions WHERE archived_at IS NULL ORDER BY id").all()
      : this.stmt("SELECT * FROM champions ORDER BY id").all()) as Row[];
    return rows.map(mapChampion);
  }

  putChampion(input: PutChampionInput): { champion: ChampionRow; outcome: PutOutcome } {
    return this.tx(() => {
      const id = input.id ?? championSlug(input.name);
      const existing = this.getChampion(id);
      const at = this.now();
      const next = {
        name: input.name,
        agent: input.agent,
        home: input.home,
        templateId: input.templateId ?? null,
        model: input.model ?? null,
        effort: input.effort ?? null,
        archivedAt: input.archived === undefined ? existing?.archivedAt ?? null : input.archived ? existing?.archivedAt ?? at : null,
      };
      if (existing) {
        const same = existing.name === next.name && existing.agent === next.agent && existing.home === next.home && existing.templateId === next.templateId
          && existing.model === next.model && existing.effort === next.effort && existing.archivedAt === next.archivedAt;
        if (same) return { champion: existing, outcome: "unchanged" };
        this.stmt("UPDATE champions SET name = ?, agent = ?, home = ?, template_id = ?, model = ?, effort = ?, archived_at = ?, updated_at = ? WHERE id = ?")
          .run(next.name, next.agent, next.home, next.templateId, next.model, next.effort, next.archivedAt, at, id);
        const champion = this.getChampion(id) as ChampionRow;
        this.audit("champion.put", existing.currentBeeId, { champion, outcome: "updated" });
        return { champion, outcome: "updated" };
      }
      this.stmt("INSERT INTO champions(id, name, agent, home, template_id, model, effort, current_bee_id, created_at, updated_at, archived_at) VALUES(?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?)")
        .run(id, next.name, next.agent, next.home, next.templateId, next.model, next.effort, at, at, next.archivedAt);
      const champion = this.getChampion(id) as ChampionRow;
      this.audit("champion.put", null, { champion, outcome: "created" });
      return { champion, outcome: "created" };
    });
  }

  bindChampionBee(id: string, beeId: string | null): ChampionRow {
    return this.tx(() => {
      const existing = this.getChampion(id);
      if (!existing) throw new ChampionNotFoundError(id);
      if (existing.currentBeeId === beeId) return existing;
      this.stmt("UPDATE champions SET current_bee_id = ?, updated_at = ? WHERE id = ?").run(beeId, this.now(), id);
      const champion = this.getChampion(id) as ChampionRow;
      this.audit("champion.put", beeId ?? existing.currentBeeId, { champion, outcome: "updated" });
      return champion;
    });
  }

  takeoverChampion(id: string, handoverEpoch: number): ChampionRow {
    return this.tx(() => {
      const existing = this.getChampion(id);
      if (!existing) throw new ChampionNotFoundError(id);
      const epoch = Math.max(existing.epoch, handoverEpoch + 1);
      this.stmt("UPDATE champions SET epoch = ?, fenced_at = NULL, updated_at = ? WHERE id = ?").run(epoch, this.now(), id);
      const champion = this.getChampion(id) as ChampionRow;
      this.audit("champion.put", existing.currentBeeId, { champion, outcome: "updated" });
      return champion;
    });
  }

  fenceChampion(id: string, epoch: number): ChampionRow {
    return this.tx(() => {
      const existing = this.getChampion(id);
      if (!existing) throw new ChampionNotFoundError(id);
      if (epoch <= existing.epoch && existing.fencedAt != null) return existing;
      this.stmt("UPDATE champions SET epoch = ?, fenced_at = ?, updated_at = ? WHERE id = ?").run(Math.max(epoch, existing.epoch), this.now(), this.now(), id);
      const champion = this.getChampion(id) as ChampionRow;
      this.audit("champion.put", existing.currentBeeId, { champion, outcome: "updated" });
      return champion;
    });
  }

  listGateways(): GatewayRow[] {
    return (this.stmt("SELECT name, url, token_issuer, principal, registered_at, updated_at FROM gateways ORDER BY name").all() as Row[]).map(gatewayRowOf);
  }

  getGateway(name: string): GatewayRow | null {
    const row = this.stmt("SELECT name, url, token_issuer, principal, registered_at, updated_at FROM gateways WHERE name = ?").get(name) as Row | undefined;
    return row ? gatewayRowOf(row) : null;
  }

  /** Upsert one registered gateway; a row that already says the same thing is left alone and audits nothing. */
  putGateway(input: { name: string; url: string; tokenIssuer: string | null; principal: string }): { gateway: GatewayRow; changed: boolean; replaced: GatewayRow | null } {
    return this.tx(() => {
      const existing = this.getGateway(input.name);
      if (existing && existing.url === input.url && existing.tokenIssuer === input.tokenIssuer) return { gateway: existing, changed: false, replaced: null };
      const now = this.now();
      this.stmt("INSERT INTO gateways(name, url, token_issuer, principal, registered_at, updated_at) VALUES(?, ?, ?, ?, ?, ?) ON CONFLICT(name) DO UPDATE SET url = excluded.url, token_issuer = excluded.token_issuer, principal = excluded.principal, updated_at = excluded.updated_at")
        .run(input.name, input.url, input.tokenIssuer, input.principal, existing?.registeredAt ?? now, now);
      const gateway = this.getGateway(input.name)!;
      this.audit("gateway.registered", null, { name: gateway.name, url: gateway.url, tokenIssuer: gateway.tokenIssuer, replaced: existing ? { url: existing.url, tokenIssuer: existing.tokenIssuer } : null });
      return { gateway, changed: true, replaced: existing };
    });
  }

  skillTree(): SkillTreeRow | null {
    const row = this.stmt("SELECT digest, files, bytes, principal, installed_at FROM skill_tree WHERE id = 1").get() as Row | undefined;
    return row ? { digest: String(row.digest), files: Number(row.files), bytes: Number(row.bytes), principal: String(row.principal), installedAt: Number(row.installed_at) } : null;
  }

  /** Make one tree the node's current skill tree; the same digest again changes nothing and audits nothing. */
  putSkillTree(input: { digest: string; files: number; bytes: number; principal: string; homes: number }): { tree: SkillTreeRow; changed: boolean; replaced: SkillTreeRow | null } {
    return this.tx(() => {
      const existing = this.skillTree();
      if (existing && existing.digest === input.digest) return { tree: existing, changed: false, replaced: null };
      this.stmt("INSERT INTO skill_tree(id, digest, files, bytes, principal, installed_at) VALUES(1, ?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET digest = excluded.digest, files = excluded.files, bytes = excluded.bytes, principal = excluded.principal, installed_at = excluded.installed_at")
        .run(input.digest, input.files, input.bytes, input.principal, this.now());
      const tree = this.skillTree()!;
      this.audit("skills.installed", null, { digest: tree.digest, files: tree.files, bytes: tree.bytes, homes: input.homes, replaced: existing?.digest ?? null });
      return { tree, changed: true, replaced: existing };
    });
  }

  runtimeJournal(limit = 50): RuntimeJournalEntry[] {
    const entries = this.readRuntimeJournal();
    return entries.slice(Math.max(0, entries.length - Math.max(1, Math.floor(limit))));
  }

  appendRuntimeJournal(input: Pick<RuntimeJournalEntry, "event" | "sha" | "by" | "detail">): RuntimeJournalEntry {
    return this.tx(() => {
      const entries = this.readRuntimeJournal();
      const entry: RuntimeJournalEntry = { seq: (entries.at(-1)?.seq ?? 0) + 1, at: this.now(), event: input.event, sha: input.sha, by: input.by, detail: input.detail };
      const kept = [...entries, entry].slice(-RUNTIME_JOURNAL_LIMIT);
      this.stmt("INSERT INTO meta(key, value) VALUES('runtime_journal', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(JSON.stringify(kept));
      this.audit(`runtime.${entry.event}`, null, { seq: entry.seq, sha: entry.sha, by: entry.by, ...entry.detail });
      return entry;
    });
  }

  private readRuntimeJournal(): RuntimeJournalEntry[] {
    const row = this.stmt("SELECT value FROM meta WHERE key = 'runtime_journal'").get() as Row | undefined;
    if (!row) return [];
    const parsed: unknown = JSON.parse(String(row.value));
    if (!Array.isArray(parsed)) throw new CoreError("runtime journal is corrupt");
    return parsed.map((value) => {
      const entry = value as Partial<RuntimeJournalEntry>;
      if (!Number.isSafeInteger(entry.seq) || !Number.isSafeInteger(entry.at) || !RUNTIME_JOURNAL_EVENTS.includes(entry.event as RuntimeJournalEvent)
        || typeof entry.sha !== "string" || typeof entry.by !== "string" || !entry.detail || typeof entry.detail !== "object") throw new CoreError("runtime journal is corrupt");
      return { seq: entry.seq!, at: entry.at!, event: entry.event as RuntimeJournalEvent, sha: entry.sha, by: entry.by, detail: entry.detail as Record<string, unknown> };
    });
  }

  handover(): RuntimeHandover | null {
    const row = this.stmt("SELECT value FROM meta WHERE key = 'handover'").get() as Row | undefined;
    if (!row) return null;
    const parsed = JSON.parse(String(row.value)) as Partial<RuntimeHandover> | null;
    if (!parsed || typeof parsed !== "object" || typeof parsed.toSha !== "string" || !Number.isSafeInteger(parsed.fromPid) || !Number.isSafeInteger(parsed.at) || !Array.isArray(parsed.runtimes)) throw new CoreError("runtime handover record is corrupt");
    return { fromSha: typeof parsed.fromSha === "string" ? parsed.fromSha : null, toSha: parsed.toSha, fromPid: parsed.fromPid!, at: parsed.at!, runtimes: parsed.runtimes as RuntimeHandoverRuntime[], result: parsed.result ?? null };
  }

  setHandover(record: RuntimeHandover): void {
    this.stmt("INSERT INTO meta(key, value) VALUES('handover', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(JSON.stringify(record));
  }

  nodeId(): string {
    const birth = this.nodeIdBirth();
    const row = this.stmt("SELECT value FROM meta WHERE key = 'node_id'").get() as Row | undefined;
    const bornAs = this.stmt("SELECT value FROM meta WHERE key = 'node_id_birth'").get() as Row | undefined;
    if (row && bornAs && String(bornAs.value) === birth) return String(row.value);
    return this.tx(() => {
      if (row) this.rememberWipNodeScope(String(row.value));
      const minted = randomUUID();
      this.stmt("INSERT INTO meta(key, value) VALUES('node_id', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(minted);
      this.stmt("INSERT INTO meta(key, value) VALUES('node_id_birth', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(birth);
      return minted;
    });
  }

  private nodeIdBirth(): string {
    const install = this.stmt("SELECT value FROM meta WHERE key = 'human_ref_installation_id'").get() as Row | undefined;
    return `${hostname()}|${install ? String(install.value) : "-"}|${this.path}`;
  }

  private rememberWipNodeScope(scope: string): void {
    const row = this.stmt("SELECT value FROM meta WHERE key = 'wip_node_scopes'").get() as Row | undefined;
    const known: string[] = row ? (JSON.parse(String(row.value)) as string[]) : [];
    if (known.includes(scope)) return;
    this.stmt("INSERT INTO meta(key, value) VALUES('wip_node_scopes', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(JSON.stringify([...known, scope]));
  }

  wipNodeScopes(current: string): string[] {
    const row = this.stmt("SELECT value FROM meta WHERE key = 'wip_node_scopes'").get() as Row | undefined;
    const known: string[] = row ? (JSON.parse(String(row.value)) as string[]) : [];
    if (known.includes(current)) return known;
    const next = [...known, current];
    this.stmt("INSERT INTO meta(key, value) VALUES('wip_node_scopes', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(JSON.stringify(next));
    return next;
  }

  deleteChampion(id: string): ChampionRow {
    return this.tx(() => {
      const existing = this.getChampion(id);
      if (!existing) throw new ChampionNotFoundError(id);
      this.stmt("DELETE FROM champion_home_objects WHERE champion_id = ?").run(id);
      this.stmt("DELETE FROM champions WHERE id = ?").run(id);
      this.audit("champion.deleted", existing.currentBeeId, { championId: id, deletedAt: this.now() });
      return existing;
    });
  }

  putChampionHomeObject(input: Omit<ChampionHomeObjectRow, "id">): ChampionHomeObjectRow {
    return this.tx(() => {
      if (!this.getChampion(input.championId)) throw new ChampionNotFoundError(input.championId);
      const id = randomUUID();
      this.stmt("INSERT INTO champion_home_objects(id, champion_id, ref, bytes, size, files, skipped, closed_at, epoch) VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?)")
        .run(id, input.championId, input.ref, input.bytes, input.size, input.files, input.skipped, input.closedAt, input.epoch);
      const row = mapChampionHomeObject(this.stmt("SELECT * FROM champion_home_objects WHERE id = ?").get(id) as Row);
      this.audit("champion_home_object.put", this.getChampion(input.championId)?.currentBeeId ?? null, { object: row });
      return row;
    });
  }

  latestChampionHomeObject(championId: string): ChampionHomeObjectRow | null {
    const row = this.stmt("SELECT * FROM champion_home_objects WHERE champion_id = ? ORDER BY closed_at DESC, id DESC LIMIT 1").get(championId) as Row | undefined;
    return row ? mapChampionHomeObject(row) : null;
  }

  listChampionHomeObjects(championId: string, opts: { limit?: number } = {}): ChampionHomeObjectRow[] {
    return (this.stmt("SELECT * FROM champion_home_objects WHERE champion_id = ? ORDER BY closed_at DESC, id DESC LIMIT ?").all(championId, opts.limit ?? 100) as Row[]).map(mapChampionHomeObject);
  }

  putBeeResumeBundle(input: Omit<BeeResumeBundleRow, "id">, opts: { keep?: number } = {}): BeeResumeBundleRow {
    return this.tx(() => {
      if (!this.getBee(input.beeId)) throw new BeeNotFoundError(input.beeId);
      const id = randomUUID();
      this.stmt("INSERT INTO bee_resume_bundles(id, bee_id, generation, harness, provider_session_id, cwd, state_key, scope, ref, digest, key_id, bytes, size, files, closed_at, epoch) VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
        .run(id, input.beeId, input.generation, input.harness, input.providerSessionId, input.cwd, input.stateKey, input.scope, input.ref, input.digest, input.keyId, input.bytes, input.size, input.files, input.closedAt, input.epoch);
      const keep = Math.max(1, opts.keep ?? 5);
      this.stmt("DELETE FROM bee_resume_bundles WHERE bee_id = ? AND id NOT IN (SELECT id FROM bee_resume_bundles WHERE bee_id = ? ORDER BY closed_at DESC, id DESC LIMIT ?)").run(input.beeId, input.beeId, keep);
      const row = mapBeeResumeBundle(this.stmt("SELECT * FROM bee_resume_bundles WHERE id = ?").get(id) as Row);
      this.audit("bee_resume_bundle.put", input.beeId, { bundle: row });
      return row;
    });
  }

  latestBeeResumeBundle(beeId: string): BeeResumeBundleRow | null {
    const row = this.stmt("SELECT * FROM bee_resume_bundles WHERE bee_id = ? ORDER BY closed_at DESC, id DESC LIMIT 1").get(beeId) as Row | undefined;
    return row ? mapBeeResumeBundle(row) : null;
  }

  listBeeResumeBundles(beeId: string, opts: { limit?: number } = {}): BeeResumeBundleRow[] {
    return (this.stmt("SELECT * FROM bee_resume_bundles WHERE bee_id = ? ORDER BY closed_at DESC, id DESC LIMIT ?").all(beeId, opts.limit ?? 20) as Row[]).map(mapBeeResumeBundle);
  }

  listBeeResumeBundleRefs(): Set<string> {
    return new Set((this.stmt("SELECT ref FROM bee_resume_bundles").all() as Row[]).map((r) => r.ref as string));
  }

  countBeeResumeBundles(): { bees: number; bundles: number; bytes: number } {
    const row = this.stmt("SELECT COUNT(DISTINCT bee_id) AS bees, COUNT(*) AS bundles, COALESCE(SUM(bytes), 0) AS bytes FROM bee_resume_bundles").get() as Row;
    return { bees: Number(row.bees), bundles: Number(row.bundles), bytes: Number(row.bytes) };
  }

  beeEpoch(beeId: string): BeeEpochRow {
    const row = this.stmt("SELECT * FROM bee_epochs WHERE bee_id = ?").get(beeId) as Row | undefined;
    return row ? { beeId, epoch: Number(row.epoch), fencedAt: row.fenced_at == null ? null : Number(row.fenced_at) } : { beeId, epoch: 0, fencedAt: null };
  }

  takeoverBee(beeId: string, handoverEpoch: number): BeeEpochRow {
    return this.tx(() => {
      const current = this.beeEpoch(beeId);
      const epoch = Math.max(current.epoch, handoverEpoch + 1);
      this.stmt("INSERT INTO bee_epochs(bee_id, epoch, fenced_at) VALUES(?, ?, NULL) ON CONFLICT(bee_id) DO UPDATE SET epoch = excluded.epoch, fenced_at = NULL").run(beeId, epoch);
      this.audit("bee.epoch", beeId, { beeId, epoch, fencedAt: null });
      return { beeId, epoch, fencedAt: null };
    });
  }

  fenceBee(beeId: string, epoch: number): BeeEpochRow {
    return this.tx(() => {
      const current = this.beeEpoch(beeId);
      const next = Math.max(current.epoch, epoch);
      const at = this.now();
      this.stmt("INSERT INTO bee_epochs(bee_id, epoch, fenced_at) VALUES(?, ?, ?) ON CONFLICT(bee_id) DO UPDATE SET epoch = excluded.epoch, fenced_at = excluded.fenced_at").run(beeId, next, at);
      this.audit("bee.epoch", beeId, { beeId, epoch: next, fencedAt: at });
      return { beeId, epoch: next, fencedAt: at };
    });
  }

  listChampionHomeObjectRefs(): Set<string> {
    return new Set((this.stmt("SELECT ref FROM champion_home_objects").all() as Row[]).map((r) => r.ref as string));
  }

  /** All segments (ordinal order within a bee); `beeId` narrows to one bee. */
  listTranscriptSegmentObjects(beeId: string, opts: { afterOrdinal?: number; limit?: number; last?: number; beforeOrdinal?: number } = {}): TranscriptSegmentObjectRow[] {
    if (opts.last !== undefined) {
      const newest = this.stmt("SELECT * FROM transcript_segment_objects WHERE bee_id = ? AND ordinal < ? ORDER BY ordinal DESC LIMIT ?")
        .all(beeId, opts.beforeOrdinal ?? Number.MAX_SAFE_INTEGER, opts.last) as Row[];
      return newest.reverse().map(mapTranscriptSegmentObject);
    }
    const rows = this.stmt("SELECT * FROM transcript_segment_objects WHERE bee_id = ? AND ordinal > ? ORDER BY ordinal LIMIT ?")
      .all(beeId, opts.afterOrdinal ?? -1, opts.limit ?? 1000) as Row[];
    return rows.map(mapTranscriptSegmentObject);
  }

  transcriptSegmentHistoryStartLine(beeId: string): number | null {
    const row = this.stmt("SELECT first_line FROM transcript_segment_objects WHERE bee_id = ? ORDER BY ordinal LIMIT 1").get(beeId) as Row | undefined;
    return row ? Number(row.first_line) : null;
  }

  lastTranscriptSegmentObject(beeId: string): TranscriptSegmentObjectRow | null {
    const row = this.stmt("SELECT * FROM transcript_segment_objects WHERE bee_id = ? ORDER BY ordinal DESC LIMIT 1").get(beeId) as Row | undefined;
    return row ? mapTranscriptSegmentObject(row) : null;
  }

  getTranscriptSegmentCursor(beeId: string): TranscriptSegmentCursorRow | null {
    const row = this.stmt("SELECT * FROM transcript_segment_cursors WHERE bee_id = ?").get(beeId) as Row | undefined;
    return row ? mapTranscriptSegmentCursor(row) : null;
  }

  listTranscriptSegmentObjectRefs(): Set<string> {
    const refs = new Set<string>();
    for (const row of this.stmt("SELECT raw_ref, projected_ref FROM transcript_segment_objects").all() as Row[]) {
      refs.add(row.raw_ref as string);
      refs.add(row.projected_ref as string);
    }
    return refs;
  }

  putTranscriptSegmentObjects(
    entries: ReadonlyArray<{ segment: Omit<TranscriptSegmentObjectRow, "id" | "ordinal">; cursor: Omit<TranscriptSegmentCursorRow, "beeId" | "updatedAt"> }>,
    opts: { reason: TranscriptSegmentReadyReason; rowAudit?: boolean },
  ): TranscriptSegmentObjectRow[] {
    return this.tx(() => {
      const rows = entries.map(({ segment, cursor }) => {
        const ordinal = (this.lastTranscriptSegmentObject(segment.beeId)?.ordinal ?? -1) + 1;
        return this.putTranscriptSegmentObject({ ...segment, ordinal }, cursor, { audit: opts.rowAudit !== false });
      });
      if (rows.length === 0) return rows;
      const beeId = rows[0]!.beeId;
      const cursor = this.getTranscriptSegmentCursor(beeId)!;
      this.audit("transcript.segment.ready", beeId, {
        reason: opts.reason, fromOrdinal: rows[0]!.ordinal, toOrdinal: rows[rows.length - 1]!.ordinal, segments: rows,
        cursor: { path: cursor.path, lineNo: cursor.lineNo, byteOffset: cursor.byteOffset, epoch: cursor.epoch },
        // v63 — the bee row's token fields after this cut (absent while unknown).
        ...(cursor.tokenTally ? beeTokenTotals(cursor.tokenTally) : {}),
      });
      return rows;
    });
  }

  putTranscriptSegmentObject(
    segment: Omit<TranscriptSegmentObjectRow, "id">,
    cursor: Omit<TranscriptSegmentCursorRow, "beeId" | "updatedAt">,
    opts: { audit?: boolean } = {},
  ): TranscriptSegmentObjectRow {
    return this.tx(() => {
      const previous = this.lastTranscriptSegmentObject(segment.beeId);
      const expected = (previous?.ordinal ?? -1) + 1;
      if (segment.ordinal !== expected) throw new TranscriptSegmentOrdinalError(segment.beeId, expected, segment.ordinal);
      const id = `${segment.beeId}:seg:${segment.ordinal}`;
      this.stmt(
        `INSERT INTO transcript_segment_objects(id, bee_id, ordinal, first_line, last_line, byte_start, byte_end, harness, raw_ref, raw_size, raw_bytes,
           projected_ref, projected_size, projected_bytes, projection_version, digest, closed_at, epoch, path, log_segment_id)
         VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(id, segment.beeId, segment.ordinal, segment.firstLine, segment.lastLine, segment.byteStart, segment.byteEnd, segment.harness, segment.rawRef, segment.rawSize, segment.rawBytes,
        segment.projectedRef, segment.projectedSize, segment.projectedBytes, segment.projectionVersion, segment.digest, segment.closedAt, segment.epoch, segment.path, segment.logSegmentId);
      this.putTranscriptSegmentCursorInTx(segment.beeId, cursor);
      const row = mapTranscriptSegmentObject(this.stmt("SELECT * FROM transcript_segment_objects WHERE id = ?").get(id) as Row);
      if (opts.audit !== false) this.audit("transcript_segment_object.put", segment.beeId, { segment: row });
      return row;
    });
  }

  putTranscriptSegmentCursor(beeId: string, cursor: Omit<TranscriptSegmentCursorRow, "beeId" | "updatedAt">): void {
    this.tx(() => this.putTranscriptSegmentCursorInTx(beeId, cursor));
  }

  private putTranscriptSegmentCursorInTx(beeId: string, cursor: Omit<TranscriptSegmentCursorRow, "beeId" | "updatedAt">): void {
    const tally = cursor.tokenTally ?? null;
    this.stmt(
      `INSERT INTO transcript_segment_cursors(bee_id, path, line_no, byte_offset, epoch, projector_checkpoint, token_tally, updated_at) VALUES(?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(bee_id) DO UPDATE SET path = excluded.path, line_no = excluded.line_no, byte_offset = excluded.byte_offset, epoch = excluded.epoch,
         projector_checkpoint = excluded.projector_checkpoint, token_tally = excluded.token_tally, updated_at = excluded.updated_at`,
    ).run(beeId, cursor.path, cursor.lineNo, cursor.byteOffset, cursor.epoch, cursor.projectorCheckpoint == null ? null : JSON.stringify(cursor.projectorCheckpoint),
      tally === null ? null : JSON.stringify(tally), this.now());
    // The bee row's totals move with the cursor, in its transaction: a line is counted once, and
    // totals only ever grow. An unknown tally leaves the row's totals as they are.
    if (tally !== null) this.stmt("UPDATE bees SET token_totals = ? WHERE id = ?").run(JSON.stringify(beeTokenTotals(tally)), beeId);
  }

  listTranscriptSegments(beeId?: string, lifecycle?: Lifecycle): TranscriptSegmentRow[] {
    const rows = beeId !== undefined
      ? (this.stmt("SELECT * FROM transcript_segments WHERE bee_id = ? ORDER BY ordinal").all(beeId) as Row[])
      : lifecycle !== undefined
        ? (this.stmt(`SELECT * FROM transcript_segments WHERE bee_id IN ${BEES_OF_LIFECYCLE} ORDER BY bee_id, ordinal`).all(lifecycle) as Row[])
        : (this.stmt("SELECT * FROM transcript_segments ORDER BY bee_id, ordinal").all() as Row[]);
    return rows.map(mapTranscriptSegment);
  }

  /** The open segment (highest ordinal) a bee's runtimes currently log into; null for an unknown bee. */
  currentTranscriptSegment(beeId: string): TranscriptSegmentRow | null {
    const row = this.stmt("SELECT * FROM transcript_segments WHERE bee_id = ? ORDER BY ordinal DESC LIMIT 1").get(beeId) as Row | undefined;
    return row ? mapTranscriptSegment(row) : null;
  }

  /** The segment whose generation range covers `generation` (closed or open). */
  transcriptSegmentForGeneration(beeId: string, generation: number): TranscriptSegmentRow | null {
    const row = this.stmt(
      `SELECT * FROM transcript_segments WHERE bee_id = ? AND from_generation <= ?
         AND (to_generation IS NULL OR to_generation >= ?) ORDER BY ordinal DESC LIMIT 1`,
    ).get(beeId, generation, generation) as Row | undefined;
    return row ? mapTranscriptSegment(row) : null;
  }

  getBeeHandoff(handoffId: string): BeeHandoffRow | null {
    const row = this.stmt("SELECT * FROM bee_handoffs WHERE id = ?").get(handoffId) as Row | undefined;
    return row ? mapBeeHandoff(row) : null;
  }

  getBeeHandoffByKey(idempotencyKey: string): BeeHandoffRow | null {
    const row = this.stmt("SELECT * FROM bee_handoffs WHERE idempotency_key = ?").get(idempotencyKey) as Row | undefined;
    return row ? mapBeeHandoff(row) : null;
  }

  listBeeHandoffs(lifecycle?: Lifecycle): BeeHandoffRow[] {
    const rows = lifecycle === undefined
      ? this.stmt("SELECT * FROM bee_handoffs ORDER BY id").all()
      : this.stmt(`SELECT * FROM bee_handoffs WHERE bee_id IN ${BEES_OF_LIFECYCLE} ORDER BY id`).all(lifecycle);
    return (rows as Row[]).map(mapBeeHandoff);
  }

  latestHandoffOf(beeId: string): BeeHandoffRow | null {
    const row = this.stmt("SELECT * FROM bee_handoffs WHERE bee_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 1").get(
      beeId,
    ) as Row | undefined;
    return row ? mapBeeHandoff(row) : null;
  }

  activeHandoffOf(beeId: string): BeeHandoffRow | null {
    const row = this.stmt(
      "SELECT h.* FROM bees b JOIN bee_handoffs h ON h.id = b.active_handoff_id WHERE b.id = ?",
    ).get(beeId) as Row | undefined;
    return row ? mapBeeHandoff(row) : null;
  }

  /** Handoff reconciliation reads only admitted work, not the full bee roster. */
  listActiveBeeHandoffs(): BeeHandoffRow[] {
    return (this.stmt(
      `SELECT h.* FROM bees b JOIN bee_handoffs h ON h.id = b.active_handoff_id
       WHERE b.active_handoff_id IS NOT NULL ORDER BY b.active_handoff_id`,
    ).all() as Row[]).map(mapBeeHandoff);
  }

  /**
   * The undelivered handoff seed for a bee, if any. The seed is Honeybee-
   * owned context, not user mail: the delivery loop hands it to the target
   * runtime BEFORE any queued user message, whatever the enqueue order —
   * FIFO among user mail is untouched.
   */
  pendingHandoffSeedMessageId(beeId: string): number | null {
    const row = this.stmt(
      `SELECT h.seed_message_id AS id FROM bee_handoffs h
       JOIN mailbox m ON m.id = h.seed_message_id
       WHERE h.bee_id = ? AND m.delivered_at IS NULL
       ORDER BY h.created_at DESC, h.rowid DESC LIMIT 1`,
    ).get(beeId) as Row | undefined;
    return row ? Number(row.id) : null;
  }

  private mustBeeHandoff(handoffId: string): BeeHandoffRow {
    const handoff = this.getBeeHandoff(handoffId);
    if (!handoff) throw new HandoffNotFoundError(handoffId);
    return handoff;
  }

  /**
   * Admit a handoff (one core tx): dedupe by caller key (same hash → the
   * original receipt; different hash → IdempotencyConflictError); refuse a
   * second in-flight handoff or an in-flight move; CAS the source generation;
   * record both sides verbatim; enqueue the generation-fenced stop; fence the
   * bee. Preparation refusals leave the source untouched. The daemon has
   * already validated harness/args/account (it owns those tables).
   */
  admitBeeHandoff(input: {
    beeId: string;
    idempotencyKey: string;
    requestHash: string;
    expected: { generation: number; agent?: string };
    target: { agent: string; args: string[] | null; account: string | null; env: Record<string, string> };
    instruction: string | null;
    stopAt: BeeHandoffStopAt;
    wake?: BeeHandoffWake;
    seed?: BeeHandoffSeed;
    /** Session log file for the target segment; default = `<bee log>.s<n>.jsonl` beside the bee's current log. */
    targetSessionLogPath?: string | null;
  }): BeeHandoffRow {
    if (typeof input.idempotencyKey !== "string" || input.idempotencyKey.length === 0) {
      throw new CoreError("admitBeeHandoff: idempotencyKey is required");
    }
    if (!(BEE_HANDOFF_STOP_AT as readonly string[]).includes(input.stopAt)) {
      throw new CoreError(`admitBeeHandoff: stopAt must be one of ${BEE_HANDOFF_STOP_AT.join(", ")}`);
    }
    const wake: BeeHandoffWake = input.wake ?? "now";
    if (!(BEE_HANDOFF_WAKES as readonly string[]).includes(wake)) {
      throw new CoreError(`admitBeeHandoff: wake must be one of ${BEE_HANDOFF_WAKES.join(", ")}`);
    }
    const seed: BeeHandoffSeed = input.seed ?? (wake === "on_mail" ? "none" : "extractive");
    if (!(BEE_HANDOFF_SEEDS as readonly string[]).includes(seed)) {
      throw new CoreError(`admitBeeHandoff: seed must be one of ${BEE_HANDOFF_SEEDS.join(", ")}`);
    }
    if (wake === "on_mail" && seed !== "none") {
      throw new CoreError("admitBeeHandoff: wake 'on_mail' requires seed 'none'");
    }
    const targetArgs = normalizeBeeArgs(input.target.args, "admitBeeHandoff");
    return this.tx(() => {
      const existing = this.getBeeHandoffByKey(input.idempotencyKey);
      if (existing) {
        if (existing.requestHash !== input.requestHash) throw new IdempotencyConflictError();
        return existing;
      }
      const bee = this.mustGetBee(input.beeId);
      if (bee.lifecycle !== "active") throw new IllegalTransitionError(`bee ${input.beeId} is ${bee.lifecycle}; unarchive it before a handoff`);
      if (bee.activeHandoffId) throw new HandoffInProgressError(bee.activeHandoffId);
      if (bee.activeMoveId) throw new MoveInProgressError(bee.activeMoveId);
      const rt = this.currentRuntime(input.beeId);
      const sourceGeneration = rt?.generation ?? 0;
      if (sourceGeneration !== input.expected.generation) {
        throw new StaleGenerationError(
          `expected generation ${input.expected.generation}; bee ${input.beeId} is at generation ${sourceGeneration}`,
        );
      }
      if (input.expected.agent !== undefined && input.expected.agent !== bee.agent) {
        throw new StaleGenerationError(`expected agent ${input.expected.agent}; bee ${input.beeId} runs ${bee.agent}`);
      }
      if (input.target.account !== null) this.mustGetAccount(input.target.account);
      this.invalidateAuthDeathRecovery(input.beeId);
      const segment = this.currentTranscriptSegment(input.beeId);
      if (!segment) throw new CoreError(`admitBeeHandoff: bee ${input.beeId} has no transcript segment`);
      let id = this.mintId();
      for (let attempt = 0; this.getBeeHandoff(id) && attempt < 8; attempt += 1) id = this.mintId();
      if (this.getBeeHandoff(id)) throw new CoreError("admitBeeHandoff: could not mint a free handoff id (broken rng?)");
      const stopKey = beeHandoffStopKey(id, sourceGeneration);
      const reviveKey = beeHandoffReviveKey(id);
      const sourceWasLive = rt != null && LIVE_STATES.includes(rt.state);
      const at = this.now();
      const targetLog = input.targetSessionLogPath === undefined
        ? segmentSessionLogPath(bee.sessionLogPath, segment.ordinal + 1)
        : input.targetSessionLogPath;
      this.db
        .prepare(
          `INSERT INTO bee_handoffs(id, bee_id, idempotency_key, request_hash, phase, source_generation, target_generation,
             from_agent, from_args, from_account, from_provider_session_id, from_segment_id,
             to_agent, to_args, to_account, to_segment_id, to_env, to_session_log_path,
             instruction, stop_at, wake, seed, source_was_live, stop_command_key, revive_command_key, seed_message_id,
             context_json, failure_json, created_at, updated_at)
           VALUES(?, ?, ?, ?, 'stopping', ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL, NULL, ?, ?)`,
        )
        .run(
          id,
          input.beeId,
          input.idempotencyKey,
          input.requestHash,
          sourceGeneration,
          bee.agent,
          bee.args === null ? null : JSON.stringify(bee.args),
          bee.account,
          bee.providerSessionId,
          segment.id,
          input.target.agent,
          targetArgs === null ? null : JSON.stringify(targetArgs),
          input.target.account,
          JSON.stringify(input.target.env),
          targetLog,
          input.instruction,
          input.stopAt,
          wake,
          seed,
          sourceWasLive ? 1 : 0,
          stopKey,
          reviveKey,
          at,
          at,
        );
      this.stmt("UPDATE bees SET active_handoff_id = ? WHERE id = ?").run(id, input.beeId);
      this.mootCommandsQueuedBeforeMove(input.beeId, at, stopKey, reviveKey, "stale_before_handoff");
      // Already-stopped sources still admit: the stop settles as a no-op and
      // the reconcile loop advances on the stopped fact.
      this.applyEnqueue(
        "stop",
        input.beeId,
        { cause: "stopped_by_system", reason: "bee.handoff", ...(input.stopAt === "idle" ? { waitForIdle: true } : {}) },
        sourceGeneration,
        stopKey,
      );
      const handoff = this.mustBeeHandoff(id);
      this.audit("bee.handoff_admitted", input.beeId, { handoff });
      return handoff;
    });
  }

  setBeeHandoffPhase(handoffId: string, phase: BeeHandoffPhase): BeeHandoffRow {
    return this.tx(() => this.applySetBeeHandoffPhase(handoffId, phase));
  }

  /**
   * The switch (one tx): persist the context artifact, close the source
   * segment at the source generation, open the target segment, flip the bee
   * to the target harness/args/account/env with NO provider thread (a fresh
   * thread — never another provider's id), reset its spawn budget, insert the
   * seed mailbox row, enqueue the fenced revive, phase `starting`. Requires
   * phase `summarizing` and the source generation stopped.
   */
  switchBeeHandoff(handoffId: string, context: HandoffContext | null): BeeHandoffRow {
    return this.tx(() => {
      const previous = this.mustBeeHandoff(handoffId);
      if (previous.phase === "starting" || previous.phase === "complete") return previous;
      const bee = this.mustGetBee(previous.beeId);
      if (bee.activeHandoffId !== handoffId) {
        throw new IllegalTransitionError(`switchBeeHandoff: handoff ${handoffId} is not the bee's active handoff`);
      }
      if (previous.phase !== "summarizing") {
        throw new IllegalTransitionError(`switchBeeHandoff: handoff ${handoffId} is ${previous.phase}, not summarizing`);
      }
      const rt = this.currentRuntime(previous.beeId);
      if (!rt || rt.generation !== previous.sourceGeneration || rt.state !== "stopped") {
        throw new IllegalTransitionError(`switchBeeHandoff: source generation ${previous.sourceGeneration} is not stopped`);
      }
      if (previous.to.account !== null) {
        const destination = this.getAccount(previous.to.account);
        if (!destination) throw new IllegalTransitionError(`switchBeeHandoff: destination account ${previous.to.account} was removed`);
        if (knownAccountLease(destination)?.revokedAt != null) throw new IllegalTransitionError(`switchBeeHandoff: destination account ${previous.to.account} lease was revoked`);
      }
      const at = this.now();
      const sourceSegment = this.mustTranscriptSegment(previous.from.segmentId);
      if (sourceSegment.toGeneration === null) {
        if (bee.providerSessionId && sourceSegment.providerSessionId !== bee.providerSessionId) {
          this.applySegmentProviderSession(sourceSegment.id, bee.providerSessionId);
        }
        this.applyCloseSegment(sourceSegment.id, previous.sourceGeneration, at);
      }
      const targetSegment = this.insertTranscriptSegment({
        beeId: previous.beeId,
        ordinal: sourceSegment.ordinal + 1,
        harness: previous.to.agent,
        providerSessionId: null,
        fromGeneration: previous.sourceGeneration + 1,
        path: previous.targetSessionLogPath,
        handoffId,
        createdAt: at,
      });
      const targetArgs = previous.to.args;
      this.db
        .prepare(
          `UPDATE bees SET agent = ?, args = ?, account = ?, env = ?, provider_session_id = NULL, fork_seed = NULL,
             session_log_path = ?, spawn_failures = 0 WHERE id = ?`,
        )
        .run(
          previous.to.agent,
          targetArgs === null ? null : JSON.stringify(targetArgs),
          previous.to.account,
          JSON.stringify(previous.targetEnv),
          previous.targetSessionLogPath,
          previous.beeId,
        );
      const switched = this.mustGetBee(previous.beeId);
      this.installStagedClaudeConnectorsGrant(handoffId, previous.beeId);
      this.audit("bee.handoff_switched", previous.beeId, {
        beeId: previous.beeId,
        handoffId,
        agent: switched.agent,
        previousAgent: bee.agent,
        args: switched.args,
        previousArgs: bee.args,
        account: switched.account,
        previousAccount: bee.account,
        env: switched.env,
        previousEnv: bee.env,
        previousProviderSessionId: bee.providerSessionId,
        previousForkSeed: bee.forkSeed,
        sessionLogPath: switched.sessionLogPath,
        previousSessionLogPath: bee.sessionLogPath,
        previousSpawnFailures: bee.spawnFailures,
        segmentId: targetSegment.id,
      });
      // spawn_failed described the OLD harness; the target starts with a fresh budget.
      const flagged = this.activeFlags(previous.beeId).some((f) => f.flag === "spawn_failed");
      if (flagged) this.clearFlag(previous.beeId, "spawn_failed", `handoff ${handoffId}: target harness starts fresh`);
      const seed = previous.seed === "none" || context === null
        ? null
        : this.send(
            previous.beeId,
            renderHandoffSeed(context, { beeName: bee.name, fromAgent: bee.agent, toAgent: previous.to.agent }),
            { sender: HANDOFF_SEED_SENDER, origin: "handoff.seed" },
          );
      this.stmt(
        "UPDATE bee_handoffs SET context_json = ?, to_segment_id = ?, seed_message_id = ?, target_generation = ?, updated_at = ? WHERE id = ?",
      ).run(context === null ? null : JSON.stringify(context), targetSegment.id, seed?.message.id ?? null, previous.sourceGeneration + 1, at, handoffId);
      this.audit("bee.handoff_context", previous.beeId, {
        handoffId,
        beeId: previous.beeId,
        context,
        seedMessageId: seed?.message.id ?? null,
        targetSegmentId: targetSegment.id,
        targetGeneration: previous.sourceGeneration + 1,
      });
      if (previous.wake === "on_mail") {
        this.stmt("UPDATE bees SET active_handoff_id = NULL WHERE id = ? AND active_handoff_id = ?").run(previous.beeId, handoffId);
        const done = this.applySetBeeHandoffPhase(handoffId, "complete");
        if (this.undeliveredMessages(previous.beeId).some((message) => message.deliveryHold?.stage !== "held")) {
          this.applyWakeIfNeeded(previous.beeId);
        }
        return done;
      }
      this.applyEnqueue("revive", previous.beeId, { reason: "bee.handoff" }, previous.sourceGeneration, previous.reviveCommandKey);
      return this.applySetBeeHandoffPhase(handoffId, "starting");
    });
  }

  completeBeeHandoff(handoffId: string): BeeHandoffRow {
    return this.tx(() => {
      const previous = this.mustBeeHandoff(handoffId);
      if (previous.phase === "complete") return previous;
      const bee = this.mustGetBee(previous.beeId);
      if (bee.activeHandoffId !== handoffId) {
        throw new IllegalTransitionError(`completeBeeHandoff: handoff ${handoffId} is not the bee's active handoff`);
      }
      const done = this.applySetBeeHandoffPhase(handoffId, "complete");
      this.stmt("UPDATE bees SET active_handoff_id = NULL WHERE id = ? AND active_handoff_id = ?").run(previous.beeId, handoffId);
      return this.mustBeeHandoff(done.id);
    });
  }

  /**
   * Typed failure. Before the switch the bee is untouched apart from being
   * stopped: the fence lifts, fenced mail re-arms its wake, and a source that
   * was live at admission is revived on its OLD harness (durable recovery,
   * no operator step). After the switch the bee stays on the target harness
   * with the seed queued; an operator `revive` (or new mail) retries.
   */
  failBeeHandoff(handoffId: string, failure: BeeHandoffFailure): BeeHandoffRow {
    return this.tx(() => {
      const before = this.mustBeeHandoff(handoffId);
      const handoff = this.applyFailBeeHandoff(handoffId, failure);
      if (handoff.phase === "failed" && before.phase !== "failed") this.recoverAfterHandoffFailure(handoff, before.phase);
      return handoff;
    });
  }

  supersedeBeeHandoff(beeId: string, detail: string): BeeHandoffRow | null {
    return this.tx(() => {
      const bee = this.getBee(beeId);
      if (!bee?.activeHandoffId) return null;
      const handoff = this.applySupersedeBeeHandoff(bee.activeHandoffId, { stage: "validate", code: "superseded", detail });
      this.rearmWakeIfFencedMail(beeId);
      return handoff;
    });
  }

  private recoverAfterHandoffFailure(handoff: BeeHandoffRow, phaseBefore: BeeHandoffPhase): void {
    if (handoffFencesSource(phaseBefore)) {
      if (this.undeliveredMessages(handoff.beeId).some(message => message.deliveryHold?.stage !== "held")) {
        this.applyWakeIfNeeded(handoff.beeId);
        return;
      }
      if (handoff.sourceWasLive && !this.hasPendingReviveOrWakeCommand(handoff.beeId, handoff.sourceGeneration)) {
        const rt = this.currentRuntime(handoff.beeId);
        if (rt && rt.state === "stopped") {
          this.applyEnqueue("revive", handoff.beeId, { reason: "handoff_recovery", handoffId: handoff.id }, rt.generation, null);
        }
      }
      return;
    }
    this.rearmWakeIfFencedMail(handoff.beeId);
  }

  private applySetBeeHandoffPhase(handoffId: string, phase: BeeHandoffPhase): BeeHandoffRow {
    const previous = this.mustBeeHandoff(handoffId);
    if (previous.phase === phase) return previous;
    if (!beeHandoffTransitionLegal(previous.phase, phase)) {
      throw new IllegalTransitionError(`bee handoff ${handoffId}: ${previous.phase} → ${phase} is not a legal transition`);
    }
    if (phase !== "failed" && phase !== "complete") {
      const bee = this.mustGetBee(previous.beeId);
      if (bee.activeHandoffId !== handoffId) {
        throw new IllegalTransitionError(`bee handoff ${handoffId} is not the bee's active handoff`);
      }
    }
    if (phase === "summarizing") {
      const rt = this.currentRuntime(previous.beeId);
      if (!rt || rt.generation !== previous.sourceGeneration || rt.state !== "stopped") {
        throw new IllegalTransitionError(
          `bee handoff ${handoffId}: summarizing requires source generation ${previous.sourceGeneration} stopped`,
        );
      }
    }
    const at = this.now();
    this.stmt("UPDATE bee_handoffs SET phase = ?, updated_at = ? WHERE id = ?").run(phase, at, handoffId);
    const handoff = this.mustBeeHandoff(handoffId);
    this.audit("bee.handoff_phase", previous.beeId, {
      handoffId,
      beeId: previous.beeId,
      phase,
      previous: previous.phase,
      handoff,
    });
    return handoff;
  }

  private applyFailBeeHandoff(handoffId: string, failure: BeeHandoffFailure): BeeHandoffRow {
    const previous = this.mustBeeHandoff(handoffId);
    if (previous.phase === "failed") return previous;
    if (previous.phase === "complete") {
      throw new IllegalTransitionError(`bee handoff ${handoffId} is already complete`);
    }
    const at = this.now();
    this.discardStagedClaudeConnectorsGrant(handoffId);
    this.stmt("UPDATE bee_handoffs SET failure_json = ?, updated_at = ? WHERE id = ?").run(JSON.stringify(failure), at, handoffId);
    this.applySetBeeHandoffPhase(handoffId, "failed");
    this.stmt("UPDATE bees SET active_handoff_id = NULL WHERE id = ? AND active_handoff_id = ?").run(previous.beeId, handoffId);
    const handoff = this.mustBeeHandoff(handoffId);
    this.audit("bee.handoff_failed", previous.beeId, { handoffId, beeId: previous.beeId, failure, handoff });
    return handoff;
  }

  private applySupersedeBeeHandoff(handoffId: string, failure: BeeHandoffFailure): BeeHandoffRow {
    const previous = this.mustBeeHandoff(handoffId);
    const handoff = this.applyFailBeeHandoff(handoffId, failure);
    for (const key of [previous.stopCommandKey, previous.reviveCommandKey]) {
      const cmd = this.getCommandByIdempotencyKey(key);
      if (cmd && (cmd.status === "queued" || cmd.status === "running")) {
        const at = this.now();
        this.db.prepare("UPDATE commands SET status = 'done', finished_at = ? WHERE id = ?").run(at, cmd.id);
        this.audit("command.moot", cmd.beeId, {
          commandId: cmd.id,
          verb: cmd.verb,
          targetGeneration: cmd.targetGeneration,
          currentGeneration: this.currentRuntime(cmd.beeId)?.generation ?? 0,
          finishedAt: at,
          reason: "handoff_superseded",
        });
      }
    }
    return handoff;
  }

  putCellOp(input: {
    id?: string;
    cellId: string;
    kind: CellOpKind;
    idempotencyKey: string;
    requestHash: string;
    argv?: string[] | null;
    cwd?: string | null;
    timeoutMs?: number | null;
  }): CellOpRow {
    return this.tx(() => {
      const existing = this.stmt("SELECT * FROM cell_ops WHERE idempotency_key = ?").get(input.idempotencyKey) as
        | Row
        | undefined;
      if (existing) {
        const op = mapCellOp(existing);
        if (op.requestHash !== input.requestHash || op.kind !== input.kind || op.cellId !== input.cellId) {
          throw new IdempotencyConflictError();
        }
        return op;
      }
      this.mustGetCell(input.cellId);
      const id = input.id ?? randomUUID();
      const at = this.now();
      this.db
        .prepare(
          `INSERT INTO cell_ops(id, cell_id, kind, idempotency_key, request_hash, status, argv_json, cwd, timeout_ms, stdout, stderr, truncated, created_at, updated_at)
           VALUES(?, ?, ?, ?, ?, 'queued', ?, ?, ?, '', '', 0, ?, ?)`,
        )
        .run(
          id,
          input.cellId,
          input.kind,
          input.idempotencyKey,
          input.requestHash,
          input.argv == null ? null : JSON.stringify(input.argv),
          input.cwd ?? null,
          input.timeoutMs ?? null,
          at,
          at,
        );
      const op = this.mustGetCellOp(id);
      this.audit("cell_op.put", null, { op });
      return op;
    });
  }

  getCellOp(id: string): CellOpRow | null {
    const row = this.stmt("SELECT * FROM cell_ops WHERE id = ?").get(id) as Row | undefined;
    return row ? mapCellOp(row) : null;
  }

  getCellOpByKey(idempotencyKey: string): CellOpRow | null {
    const row = this.stmt("SELECT * FROM cell_ops WHERE idempotency_key = ?").get(idempotencyKey) as Row | undefined;
    return row ? mapCellOp(row) : null;
  }

  listCellOps(): CellOpRow[] {
    return (this.stmt("SELECT * FROM cell_ops ORDER BY id").all() as Row[]).map(mapCellOp);
  }

  private mustGetCellOp(id: string): CellOpRow {
    const op = this.getCellOp(id);
    if (!op) throw new CoreError(`cell op not found: ${id}`);
    return op;
  }

  updateCellOp(id: string, patch: Partial<Pick<CellOpRow, "status" | "pid" | "pidStartedAt" | "exitCode" | "stdout" | "stderr" | "truncated" | "failure">>): CellOpRow {
    return this.tx(() => {
      const op = this.mustGetCellOp(id);
      const next: CellOpRow = { ...op, ...patch, updatedAt: this.now() };
      this.db
        .prepare(
          `UPDATE cell_ops SET status = ?, pid = ?, pid_started_at = ?, exit_code = ?, stdout = ?, stderr = ?, truncated = ?, failure = ?, updated_at = ? WHERE id = ?`,
        )
        .run(
          next.status,
          next.pid,
          next.pidStartedAt,
          next.exitCode,
          next.stdout,
          next.stderr,
          next.truncated ? 1 : 0,
          next.failure,
          next.updatedAt,
          id,
        );
      const saved = this.mustGetCellOp(id);
      this.audit("cell_op.put", null, { op: saved });
      return saved;
    });
  }

  // -------------------------------------------------------------------------
  // v24 — per-bee action queue
  // -------------------------------------------------------------------------

  private mapActionRow(r: Row): ActionRow {
    return {
      id: r.id as string,
      beeId: r.bee_id as string,
      position: Number(r.position),
      clientRef: (r.client_ref as string | null) ?? null,
      kind: r.kind as string,
      definitionVersion: Number(r.definition_version),
      executor: r.executor as ActionExecutor,
      title: r.title as string,
      definition: JSON.parse(String(r.definition_json)) as ActionDefinition,
      inputs: JSON.parse(String(r.inputs_json)) as Record<string, unknown>,
      resolvedInputs: r.resolved_inputs_json == null ? null : (JSON.parse(String(r.resolved_inputs_json)) as Record<string, unknown>),
      status: r.status as ActionStatus,
      waitingReason: (r.waiting_reason as ActionWaitingReason | null) ?? null,
      waitingDetail: (r.waiting_detail as string | null) ?? null,
      attempt: Number(r.attempt),
      dispatch: r.dispatch_json == null ? null : withNudgedAt(JSON.parse(String(r.dispatch_json)) as Omit<ActionDispatch, "nudgedAt"> & { nudgedAt?: number | null }),
      progress: r.progress_json == null ? null : (JSON.parse(String(r.progress_json)) as ActionProgress),
      questionId: (r.question_id as string | null) ?? null,
      result: r.result_json == null ? null : (JSON.parse(String(r.result_json)) as ActionResult),
      failure: r.failure_json == null ? null : (JSON.parse(String(r.failure_json)) as ActionFailure),
      attempts: JSON.parse(String(r.attempts_json)) as ActionAttemptRecord[],
      createdAt: Number(r.created_at),
      updatedAt: Number(r.updated_at),
      finishedAt: r.finished_at == null ? null : Number(r.finished_at),
      enqueueKey: r.enqueue_key as string,
      attemptToken: (r.attempt_token as string | null) ?? null,
    };
  }

  getAction(actionId: string): ActionRow | null {
    const row = this.stmt("SELECT * FROM actions WHERE id = ?").get(actionId) as Row | undefined;
    return row ? this.mapActionRow(row) : null;
  }

  private mustGetAction(actionId: string): ActionRow {
    const action = this.getAction(actionId);
    if (!action) throw new ActionNotFoundError(actionId);
    return action;
  }

  /** The bee's whole lane in position order (terminal rows included: predecessors are derived from them). */
  listActionsOf(beeId: string): ActionRow[] {
    return (this.stmt("SELECT * FROM actions WHERE bee_id = ? ORDER BY position").all(beeId) as Row[]).map((r) => this.mapActionRow(r));
  }

  listActions(filter: { beeId?: string; statuses?: readonly ActionStatus[]; lifecycle?: Lifecycle } = {}): ActionRow[] {
    const where: string[] = [];
    const params: Array<string> = [];
    if (filter.lifecycle !== undefined) {
      where.push(`bee_id IN ${BEES_OF_LIFECYCLE}`);
      params.push(filter.lifecycle);
    }
    if (filter.beeId !== undefined) {
      where.push("bee_id = ?");
      params.push(filter.beeId);
    }
    if (filter.statuses && filter.statuses.length > 0) {
      where.push(`status IN (${filter.statuses.map(() => "?").join(",")})`);
      params.push(...filter.statuses);
    }
    const sql = `SELECT * FROM actions${where.length > 0 ? ` WHERE ${where.join(" AND ")}` : ""} ORDER BY bee_id, position`;
    return (this.stmt(sql).all(...params) as Row[]).map((r) => this.mapActionRow(r));
  }

  /** Succeeded `land` actions of a bee as landing receipts (Cell head → result commit on the target branch). */
  listLandingReceipts(beeId: string): Array<{ cellHead: string; resultSha: string; targetBranch: string | null }> {
    const rows = this.stmt("SELECT result_json FROM actions WHERE bee_id = ? AND status = 'succeeded' AND kind = 'land'").all(beeId) as Row[];
    const sha = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;
    const receipts: Array<{ cellHead: string; resultSha: string; targetBranch: string | null }> = [];
    for (const row of rows) {
      if (row.result_json == null) continue;
      const { cellHead, resultSha, targetBranch } = (JSON.parse(String(row.result_json)) as ActionResult).outputs ?? {};
      if (typeof cellHead !== "string" || typeof resultSha !== "string" || !sha.test(cellHead) || !sha.test(resultSha)) continue;
      receipts.push({ cellHead, resultSha, targetBranch: typeof targetBranch === "string" && targetBranch.length > 0 ? targetBranch : null });
    }
    return receipts;
  }

  /** Bees with at least one queued/running/waiting action (the scheduler's roster). */
  listOpenActionBeeIds(): string[] {
    return (this.stmt("SELECT DISTINCT bee_id FROM actions WHERE status IN ('queued','running','waiting') ORDER BY bee_id").all() as Row[]).map(
      (r) => r.bee_id as string,
    );
  }

  getActionQueue(beeId: string): ActionQueueRow | null {
    const row = this.stmt("SELECT * FROM action_queues WHERE bee_id = ?").get(beeId) as Row | undefined;
    return row ? this.mapActionQueue(row) : null;
  }

  listActionQueues(lifecycle?: Lifecycle): ActionQueueRow[] {
    const rows = lifecycle === undefined
      ? this.stmt("SELECT * FROM action_queues ORDER BY bee_id").all()
      : this.stmt(`SELECT * FROM action_queues WHERE bee_id IN ${BEES_OF_LIFECYCLE} ORDER BY bee_id`).all(lifecycle);
    return (rows as Row[]).map((r) => this.mapActionQueue(r));
  }

  private mapActionQueue(r: Row): ActionQueueRow {
    const beeId = r.bee_id as string;
    const counts = emptyActionCounts();
    for (const c of this.stmt("SELECT status, COUNT(*) AS n FROM actions WHERE bee_id = ? GROUP BY status").all(beeId) as Row[]) {
      counts[c.status as ActionStatus] = Number(c.n);
    }
    const active = this.stmt("SELECT id FROM actions WHERE bee_id = ? AND status IN ('running','waiting') ORDER BY position LIMIT 1").get(beeId) as
      | Row
      | undefined;
    return {
      beeId,
      paused: Number(r.paused) === 1,
      pausedAt: r.paused_at == null ? null : Number(r.paused_at),
      activeActionId: active ? (active.id as string) : null,
      counts,
      createdAt: Number(r.created_at),
      updatedAt: Number(r.updated_at),
      nextPosition: Number(r.next_position),
    };
  }

  private ensureActionQueue(beeId: string): ActionQueueRow {
    const existing = this.getActionQueue(beeId);
    if (existing) return existing;
    this.mustGetBee(beeId);
    const at = this.now();
    this.stmt("INSERT INTO action_queues(bee_id, paused, paused_at, next_position, created_at, updated_at) VALUES(?, 0, NULL, 1, ?, ?)").run(beeId, at, at);
    return this.getActionQueue(beeId) as ActionQueueRow;
  }

  actionView(actionId: string): ActionView {
    const row = this.mustGetAction(actionId);
    return toActionView(row, this.listActionsOf(row.beeId), this.getActionQueue(row.beeId));
  }

  /** Views for the mirror: every action grouped by bee, holds/controls derived per lane. */
  listActionViews(filter: { beeId?: string; statuses?: readonly ActionStatus[]; lifecycle?: Lifecycle } = {}): ActionView[] {
    const selections = new Map<string, ActionRow[]>();
    for (const row of this.listActions(filter)) {
      let selected = selections.get(row.beeId);
      if (!selected) { selected = []; selections.set(row.beeId, selected); }
      selected.push(row);
    }
    const out: ActionView[] = [];
    for (const [beeId, selected] of selections) {
      const views = toActionViews(selected, this.listActionsOf(beeId), this.getActionQueue(beeId));
      for (const view of views) out.push(view);
    }
    return out;
  }

  listActionQueueViews(lifecycle?: Lifecycle): ActionQueueView[] {
    return this.listActionQueues(lifecycle).map(toActionQueueView);
  }

  getActionEnqueue(idempotencyKey: string): ActionEnqueueRow | null {
    const row = this.stmt("SELECT * FROM action_enqueues WHERE idempotency_key = ?").get(idempotencyKey) as Row | undefined;
    if (!row) return null;
    return {
      idempotencyKey: row.idempotency_key as string,
      requestHash: row.request_hash as string,
      beeId: row.bee_id as string,
      actionIds: JSON.parse(String(row.action_ids_json)) as string[],
      createdAt: Number(row.created_at),
    };
  }

  /**
   * Every lane mutation runs inside this wrapper: it audits `action.put` for
   * each row whose VIEW changed (a status change on one action changes its
   * successors' derived hold) and `action_queue.put` when the queue summary
   * changed, so the mirror is always exactly "store at seq N" with no client
   * derivation.
   */
  private withActionLaneAudit<T>(beeId: string, reason: string, fn: () => T): T {
    return this.tx(() => {
      const before = new Map<string, ActionView>();
      for (const view of this.listActionViews({ beeId })) before.set(view.id, view);
      const queueBefore = this.getActionQueue(beeId);
      const out = fn();
      for (const view of this.listActionViews({ beeId })) {
        const previous = before.get(view.id) ?? null;
        if (previous && stableStringify(previous) === stableStringify(view)) continue;
        this.audit("action.put", beeId, { action: view, previous: previous?.status ?? null, reason });
      }
      const queueAfter = this.getActionQueue(beeId);
      if (queueAfter && (!queueBefore || stableStringify(toActionQueueView(queueBefore)) !== stableStringify(toActionQueueView(queueAfter)))) {
        this.audit("action_queue.put", beeId, { queue: toActionQueueView(queueAfter), reason });
      }
      return out;
    });
  }

  private mintActionToken(): string {
    const hex = "0123456789abcdef";
    let out = "";
    for (let i = 0; i < 20; i += 1) out += hex[Math.floor(this.random() * 16)];
    return out;
  }

  private mintActionId(): string {
    let id = this.mintId();
    for (let attempt = 0; this.getAction(id) && attempt < 8; attempt += 1) id = this.mintId();
    if (this.getAction(id)) throw new CoreError("enqueueActions: could not mint a free action id (broken rng?)");
    return id;
  }

  /**
   * Accept one ordered sequence (one tx): dedupe by the caller key (same hash →
   * the original actions, `deduped: true`; different hash →
   * IdempotencyConflictError); validate every kind/version and every `$ref`
   * (same-request `item` refs are rewritten to the minted ids; `action` refs
   * must name an earlier action of the same bee); append at the queue's
   * cursor so concurrent appends order by commit.
   */
  enqueueActions(input: {
    beeId: string;
    idempotencyKey: string;
    requestHash: string;
    items: Array<{ kind: string; version?: number | null; inputs?: Record<string, unknown>; clientRef?: string | null; title?: string | null }>;
  }): { actions: ActionRow[]; deduped: boolean } {
    if (typeof input.idempotencyKey !== "string" || input.idempotencyKey.length === 0) {
      throw new CoreError("enqueueActions: idempotencyKey is required");
    }
    if (!Array.isArray(input.items) || input.items.length === 0) throw new CoreError("enqueueActions: items must be a non-empty array");
    return this.withActionLaneAudit(input.beeId, "accepted", () => {
      const existing = this.getActionEnqueue(input.idempotencyKey);
      if (existing) {
        if (existing.requestHash !== input.requestHash) throw new IdempotencyConflictError();
        // The receipt outlives its bee (dedup memory); a replay after `delete` is bee_not_found, not a phantom.
        if (!existing.actionIds.every((id) => this.getAction(id))) this.mustGetBee(input.beeId);
        return { actions: existing.actionIds.map((id) => this.mustGetAction(id)), deduped: true };
      }
      this.mustGetBee(input.beeId);
      const queue = this.ensureActionQueue(input.beeId);
      const lane = this.listActionsOf(input.beeId);
      const ids = input.items.map(() => this.mintActionId());
      const at = this.now();
      const rows: ActionRow[] = [];
      let position = queue.nextPosition;
      input.items.forEach((item, index) => {
        const version = item.version === undefined || item.version === null ? null : item.version;
        const definition = findActionDefinition(item.kind, version);
        if (!definition) throw new ActionKindUnknownError(item.kind, version);
        const rawInputs = item.inputs ?? {};
        if (rawInputs === null || typeof rawInputs !== "object" || Array.isArray(rawInputs)) throw new CoreError("enqueueActions: inputs must be an object");
        const inputs: Record<string, unknown> = {};
        for (const [name, value] of Object.entries(rawInputs)) {
          if (isActionItemRef(value)) {
            const target = value.$ref.item;
            if (target >= index) throw new CoreError(`enqueueActions: item ${index} input '${name}' refers to item ${target}, which is not earlier in the request`);
            inputs[name] = { $ref: { action: ids[target], output: value.$ref.output } };
          } else if (isActionOutputRef(value)) {
            const target = lane.find((a) => a.id === value.$ref.action);
            if (!target) throw new CoreError(`enqueueActions: item ${index} input '${name}' refers to unknown action ${value.$ref.action}`);
            inputs[name] = value;
          } else {
            inputs[name] = value;
          }
        }
        for (const spec of definition.inputs) {
          if (spec.required && (inputs[spec.name] === undefined || inputs[spec.name] === null || inputs[spec.name] === "")) {
            throw new CoreError(`enqueueActions: item ${index} (${definition.kind}) requires input '${spec.name}'`);
          }
        }
        if (inputs.urgency !== undefined && !(MESSAGE_URGENCIES as readonly string[]).includes(String(inputs.urgency))) {
          throw new UnknownUrgencyError(String(inputs.urgency));
        }
        const title = typeof item.title === "string" && item.title.length > 0
          ? item.title
          : typeof inputs.title === "string" && inputs.title.length > 0
            ? inputs.title
            : definition.title;
        const id = ids[index] as string;
        this.db
          .prepare(
            `INSERT INTO actions(id, bee_id, position, client_ref, kind, definition_version, executor, title, definition_json, inputs_json,
               resolved_inputs_json, status, waiting_reason, waiting_detail, attempt, attempt_token, dispatch_json, dispatch_message_id, operation_key,
               progress_json, question_id, result_json, failure_json, attempts_json, enqueue_key, created_at, updated_at, finished_at)
             VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, 'queued', NULL, NULL, 0, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, '[]', ?, ?, ?, NULL)`,
          )
          .run(
            id,
            input.beeId,
            position,
            item.clientRef ?? null,
            definition.kind,
            definition.version,
            definition.executor,
            title,
            JSON.stringify(definition),
            JSON.stringify(inputs),
            input.idempotencyKey,
            at,
            at,
          );
        position += 1;
        rows.push(this.mustGetAction(id));
      });
      this.stmt("UPDATE action_queues SET next_position = ?, updated_at = ? WHERE bee_id = ?").run(position, at, input.beeId);
      this.stmt("INSERT INTO action_enqueues(idempotency_key, request_hash, bee_id, action_ids_json, created_at) VALUES(?, ?, ?, ?, ?)").run(
        input.idempotencyKey,
        input.requestHash,
        input.beeId,
        JSON.stringify(ids),
        at,
      );
      return { actions: rows, deduped: false };
    });
  }

  private updateActionRow(actionId: string, patch: Partial<ActionRow> & { dispatchMessageId?: number | null; operationKey?: string | null }): ActionRow {
    const current = this.mustGetAction(actionId);
    const next: ActionRow = { ...current, ...patch, updatedAt: this.now() };
    if (patch.status !== undefined && patch.status !== current.status && !actionTransitionLegal(current.status, patch.status)) {
      throw new IllegalTransitionError(`action ${actionId}: ${current.status} → ${patch.status} is not a legal transition`);
    }
    const dispatchMessageId = patch.dispatchMessageId !== undefined ? patch.dispatchMessageId : (next.dispatch?.messageId ?? null);
    const operationKey = patch.operationKey !== undefined ? patch.operationKey : (next.dispatch?.operationKey ?? null);
    this.db
      .prepare(
        `UPDATE actions SET position = ?, resolved_inputs_json = ?, status = ?, waiting_reason = ?, waiting_detail = ?, attempt = ?, attempt_token = ?,
           dispatch_json = ?, dispatch_message_id = ?, operation_key = ?, progress_json = ?, question_id = ?, result_json = ?, failure_json = ?,
           attempts_json = ?, updated_at = ?, finished_at = ? WHERE id = ?`,
      )
      .run(
        next.position,
        next.resolvedInputs === null ? null : JSON.stringify(next.resolvedInputs),
        next.status,
        next.waitingReason,
        next.waitingDetail,
        next.attempt,
        next.attemptToken,
        next.dispatch === null ? null : JSON.stringify(next.dispatch),
        dispatchMessageId,
        operationKey,
        next.progress === null ? null : JSON.stringify(next.progress),
        next.questionId,
        next.result === null ? null : JSON.stringify(next.result),
        next.failure === null ? null : JSON.stringify(next.failure),
        JSON.stringify(next.attempts),
        next.updatedAt,
        next.finishedAt,
        actionId,
      );
    return this.mustGetAction(actionId);
  }

  /** Move the current attempt into history with `outcome` (no-op before the first dispatch). */
  private closeActionAttempt(row: ActionRow, outcome: ActionAttemptOutcome, at: number): ActionAttemptRecord[] {
    if (row.attempt === 0 || !row.dispatch) return row.attempts;
    if (row.attempts.some((a) => a.attempt === row.attempt)) return row.attempts;
    return [
      ...row.attempts,
      {
        attempt: row.attempt,
        dispatchedAt: row.dispatch.dispatchedAt,
        generation: row.dispatch.generation,
        messageId: row.dispatch.messageId,
        deliveredAt: row.dispatch.deliveredAt,
        claimedBy: row.dispatch.claimedBy,
        operationKey: row.dispatch.operationKey,
        outcome,
        finishedAt: at,
      },
    ];
  }

  pauseActionQueue(beeId: string): { queue: ActionQueueView; applied: boolean } {
    return this.withActionLaneAudit(beeId, "paused", () => {
      const queue = this.ensureActionQueue(beeId);
      if (queue.paused) return { queue: toActionQueueView(queue), applied: false };
      const at = this.now();
      this.stmt("UPDATE action_queues SET paused = 1, paused_at = ?, updated_at = ? WHERE bee_id = ?").run(at, at, beeId);
      return { queue: toActionQueueView(this.getActionQueue(beeId) as ActionQueueRow), applied: true };
    });
  }

  resumeActionQueue(beeId: string): { queue: ActionQueueView; applied: boolean } {
    return this.withActionLaneAudit(beeId, "resumed", () => {
      const queue = this.ensureActionQueue(beeId);
      if (!queue.paused) return { queue: toActionQueueView(queue), applied: false };
      const at = this.now();
      this.stmt("UPDATE action_queues SET paused = 0, paused_at = NULL, updated_at = ? WHERE bee_id = ?").run(at, beeId);
      return { queue: toActionQueueView(this.getActionQueue(beeId) as ActionQueueRow), applied: true };
    });
  }

  /**
   * Cancel pending work. Queued, undelivered-agent and unclaimed-external
   * attempts cancel outright (the dispatch mail is withdrawn). Delivered /
   * claimed / in-flight attempts need `force` — effects may already be under
   * way and are NOT undone; a late report for the attempt is refused. A
   * running lifecycle archive is never cancelled (its command settles
   * shortly). A failed action (any executor) cancels outright: nothing is in
   * flight, it leaves the lane and keeps its `failure`. Succeeded/cancelled
   * actions are a quiet no-op.
   */
  cancelAction(actionId: string, opts: { force?: boolean; reason?: string } = {}): { action: ActionView; applied: boolean } {
    const target = this.mustGetAction(actionId);
    return this.withActionLaneAudit(target.beeId, "cancelled", () => {
      const row = this.mustGetAction(actionId);
      const controls = deriveActionControls(row);
      if (ACTION_TERMINAL_STATUSES.includes(row.status) && !controls.cancel) return { action: this.actionView(actionId), applied: false };
      if (!controls.cancel) {
        if (!controls.forceCancel) throw new ActionRefusedError(`action ${actionId} is ${row.status} (${row.executor}) and cannot be cancelled now`);
        if (!opts.force) throw new ActionRefusedError(`action ${actionId} is ${row.status} with effects under way; pass force to cancel tracking`);
      }
      const at = this.now();
      if (row.executor === "agent" && row.dispatch?.messageId != null && row.dispatch.deliveredAt == null) {
        const message = this.getMessage(row.dispatch.messageId);
        if (message && message.deliveredAt == null) {
          this.removeOwnedMessage(message, "action.cancel", at);
        }
      }
      this.updateActionRow(actionId, {
        status: "cancelled",
        waitingReason: null,
        waitingDetail: null,
        attemptToken: null,
        attempts: this.closeActionAttempt(row, "cancelled", at),
        failure: row.failure,
        finishedAt: at,
      });
      return { action: this.actionView(actionId), applied: true };
    });
  }

  /**
   * A NEW execution attempt for a failed action (or, with `force`, for an
   * attempt whose outcome is uncertain — the caller asserts the effect did
   * not happen or may safely happen again). Never a replay of the old
   * attempt: the token rotates and the old attempt is closed in history.
   */
  retryAction(actionId: string, opts: { force?: boolean } = {}): { action: ActionView } {
    const target = this.mustGetAction(actionId);
    return this.withActionLaneAudit(target.beeId, "retried", () => {
      const row = this.mustGetAction(actionId);
      const controls = deriveActionControls(row);
      if (!controls.retry) {
        if (!controls.forceRetry) throw new ActionRefusedError(`action ${actionId} is ${row.status} and cannot be retried`);
        if (!opts.force) {
          throw new ActionRefusedError(
            `action ${actionId} attempt ${row.attempt} has an uncertain outcome; reconcile it through action.report or pass force to start a new attempt`,
          );
        }
      }
      const at = this.now();
      this.updateActionRow(actionId, {
        status: "queued",
        waitingReason: null,
        waitingDetail: null,
        attemptToken: null,
        dispatch: null,
        dispatchMessageId: null,
        operationKey: null,
        progress: null,
        questionId: null,
        result: null,
        failure: null,
        resolvedInputs: null,
        attempts: this.closeActionAttempt(row, row.status === "failed" ? "failed" : "superseded", at),
        finishedAt: null,
      });
      return { action: this.actionView(actionId) };
    });
  }

  /**
   * Reorder the QUEUED subset. `order` must list exactly the bee's queued
   * action ids; every `$ref` into another queued action must still point
   * backwards afterwards. Running/waiting/terminal rows keep their positions.
   */
  reorderActions(beeId: string, order: string[]): { actions: ActionView[] } {
    return this.withActionLaneAudit(beeId, "reordered", () => {
      this.mustGetBee(beeId);
      const lane = this.listActionsOf(beeId);
      const queued = lane.filter((a) => a.status === "queued");
      const queuedIds = new Set(queued.map((a) => a.id));
      if (order.length !== queued.length || new Set(order).size !== order.length || order.some((id) => !queuedIds.has(id))) {
        throw new ActionReorderInvalidError(
          `reorderActions: order must list exactly the ${queued.length} queued action(s) of bee ${beeId} once each`,
        );
      }
      const byId = new Map(lane.map((a) => [a.id, a] as const));
      const indexOf = new Map(order.map((id, i) => [id, i] as const));
      for (const id of order) {
        const row = byId.get(id) as ActionRow;
        for (const ref of actionRefTargets(row.inputs)) {
          if (!queuedIds.has(ref.action)) continue;
          if ((indexOf.get(ref.action) as number) >= (indexOf.get(id) as number)) {
            throw new ActionReorderInvalidError(
              `reorderActions: action ${id} input '${ref.input}' references ${ref.action}, which would run after it`,
            );
          }
        }
      }
      const positions = queued.map((a) => a.position).sort((a, b) => a - b);
      const at = this.now();
      // Two passes through the UNIQUE(bee_id, position) index: park, then place.
      order.forEach((id, i) => this.stmt("UPDATE actions SET position = ?, updated_at = ? WHERE id = ?").run(-(i + 1), at, id));
      order.forEach((id, i) => this.stmt("UPDATE actions SET position = ?, updated_at = ? WHERE id = ?").run(positions[i] as number, at, id));
      return { actions: this.listActionViews({ beeId }) };
    });
  }

  private dispatchUrgency(inputs: Record<string, unknown>): Urgency {
    const raw = inputs.urgency;
    return typeof raw === "string" && (MESSAGE_URGENCIES as readonly string[]).includes(raw) ? (raw as Urgency) : "next";
  }

  private failActionRow(row: ActionRow, code: string, detail: string, retryable: boolean, at: number): ActionRow {
    return this.updateActionRow(row.id, {
      status: "failed",
      waitingReason: null,
      waitingDetail: null,
      failure: { code, detail, retryable, attempt: row.attempt, at },
      attempts: this.closeActionAttempt(row, "failed", at),
      finishedAt: at,
    });
  }

  /**
   * Resolve the `$ref` inputs of a queued action for its next attempt. An
   * unresolvable reference fails the action (typed `input_unresolved`) instead
   * of dispatching with a hole.
   */
  private resolveForDispatch(row: ActionRow, at: number): Record<string, unknown> | null {
    const res = resolveActionInputs(row.inputs, (id) => this.getAction(id));
    if (res.ok) return res.resolved;
    this.failActionRow(row, "input_unresolved", `input '${res.input}' references action ${res.action} output '${res.output}': ${res.reason}`, true, at);
    return null;
  }

  /**
   * Agent executor: one tx — new attempt + token, inputs resolved, the
   * instruction inserted through the ordinary mailbox (`origin:
   * action.dispatch`, urgency from the inputs, default `next`: the next
   * accept point, never an interrupt). Delivery is the delivery loop's job.
   */
  dispatchAgentAction(actionId: string): { action: ActionView; messageId: number | null } {
    const target = this.mustGetAction(actionId);
    return this.withActionLaneAudit(target.beeId, "dispatched", () => {
      const row = this.mustGetAction(actionId);
      if (row.status !== "queued") throw new ActionRefusedError(`action ${actionId} is ${row.status}, not queued`);
      if (row.executor !== "agent") throw new ActionRefusedError(`action ${actionId} is executed by ${row.executor}, not the agent`);
      const at = this.now();
      const resolved = this.resolveForDispatch(row, at);
      if (resolved === null) return { action: this.actionView(actionId), messageId: null };
      const attempt = row.attempt + 1;
      const token = this.mintActionToken();
      const body = renderActionInstruction(row, resolved, token, attempt);
      const sent = this.send(row.beeId, body, { sender: ACTION_DISPATCH_SENDER, origin: "action.dispatch", urgency: this.dispatchUrgency(resolved) });
      const generation = this.currentRuntime(row.beeId)?.generation ?? null;
      this.updateActionRow(actionId, {
        status: "running",
        waitingReason: null,
        waitingDetail: null,
        attempt,
        attemptToken: token,
        resolvedInputs: resolved,
        dispatch: {
          attempt,
          dispatchedAt: at,
          generation,
          messageId: sent.message.id,
          deliveredAt: null,
          deliveredGeneration: null,
          operationKey: null,
          claimedBy: null,
          claimedAt: null,
          expectedHead: null,
          nudgedAt: null,
        },
        dispatchMessageId: sent.message.id,
        operationKey: null,
        progress: null,
        questionId: null,
        result: null,
        failure: null,
      });
      return { action: this.actionView(actionId), messageId: sent.message.id };
    });
  }

  /** Called from markDelivered (same tx): the instruction reached the runtime. Never completion. */
  private applyActionDelivered(messageId: number, generation: number, at: number): void {
    const row = this.stmt("SELECT * FROM actions WHERE dispatch_message_id = ? AND status IN ('running','waiting')").get(messageId) as Row | undefined;
    if (!row) return;
    const action = this.mapActionRow(row);
    if (!action.dispatch || action.dispatch.messageId !== messageId) return;
    const view = this.actionView(action.id);
    this.updateActionRow(action.id, { dispatch: { ...action.dispatch, deliveredAt: at, deliveredGeneration: generation } });
    const after = this.actionView(action.id);
    this.audit("action.put", action.beeId, { action: after, previous: view.status, reason: "delivered" });
  }

  /** Called from cancelMessage (same tx): the undelivered instruction was withdrawn by mail.cancel. */
  private applyActionDispatchCanceled(messageId: number, at: number): void {
    const row = this.stmt("SELECT * FROM actions WHERE dispatch_message_id = ? AND status IN ('running','waiting')").get(messageId) as Row | undefined;
    if (!row) return;
    const action = this.mapActionRow(row);
    if (!action.dispatch || action.dispatch.messageId !== messageId || action.dispatch.deliveredAt != null) return;
    this.withActionLaneAudit(action.beeId, "dispatch_cancelled", () => {
      this.failActionRow(this.mustGetAction(action.id), "dispatch_cancelled", `mailbox message ${messageId} carrying the instruction was cancelled before delivery`, true, at);
    });
  }

  /** Called from answerQuestion (same tx): the agent's question was answered; the attempt resumes. */
  private applyActionQuestionAnswered(questionId: string): void {
    const row = this.stmt("SELECT * FROM actions WHERE question_id = ? AND status = 'waiting' AND waiting_reason = 'input'").get(questionId) as
      | Row
      | undefined;
    if (!row) return;
    const action = this.mapActionRow(row);
    this.withActionLaneAudit(action.beeId, "question_answered", () => {
      this.updateActionRow(action.id, { status: "running", waitingReason: null, waitingDetail: null });
    });
  }

  /**
   * lifecycle.archive executor: enqueue the bee's `archive` command under the
   * attempt's key (idempotent replay returns the same command). An already
   * archived bee succeeds immediately with the existing archivedAt.
   */
  dispatchArchiveAction(actionId: string): { action: ActionView; commandId: number | null } {
    const target = this.mustGetAction(actionId);
    return this.withActionLaneAudit(target.beeId, "dispatched", () => {
      const row = this.mustGetAction(actionId);
      if (row.status !== "queued") throw new ActionRefusedError(`action ${actionId} is ${row.status}, not queued`);
      if (row.executor !== "lifecycle.archive") throw new ActionRefusedError(`action ${actionId} is executed by ${row.executor}`);
      const at = this.now();
      const resolved = this.resolveForDispatch(row, at);
      if (resolved === null) return { action: this.actionView(actionId), commandId: null };
      const attempt = row.attempt + 1;
      const key = actionOperationKey(actionId, attempt);
      const bee = this.mustGetBee(row.beeId);
      const dispatch: ActionDispatch = {
        attempt,
        dispatchedAt: at,
        generation: this.currentRuntime(row.beeId)?.generation ?? null,
        messageId: null,
        deliveredAt: null,
        deliveredGeneration: null,
        operationKey: key,
        claimedBy: null,
        claimedAt: null,
        expectedHead: null,
        nudgedAt: null,
      };
      if (bee.lifecycle === "archived") {
        this.updateActionRow(actionId, {
          status: "succeeded",
          attempt,
          attemptToken: null,
          resolvedInputs: resolved,
          dispatch,
          dispatchMessageId: null,
          operationKey: key,
          result: { outputs: { archivedAt: bee.archivedAt }, receipt: { alreadyArchived: true }, detail: "bee was already archived", reconciled: false, attempt, at },
          failure: null,
          finishedAt: at,
        });
        return { action: this.actionView(actionId), commandId: null };
      }
      const cmd = this.enqueueCommand("archive", row.beeId, { reason: "action", actionId }, { idempotencyKey: key });
      this.updateActionRow(actionId, {
        status: "running",
        waitingReason: null,
        waitingDetail: null,
        attempt,
        attemptToken: null,
        resolvedInputs: resolved,
        dispatch,
        dispatchMessageId: null,
        operationKey: key,
        progress: null,
        questionId: null,
        result: null,
        failure: null,
      });
      return { action: this.actionView(actionId), commandId: cmd.id };
    });
  }

  /** lifecycle.archive: settle from the command's authoritative outcome (called by the scheduler each step). */
  reconcileArchiveAction(actionId: string): { action: ActionView; settled: boolean } {
    const row = this.mustGetAction(actionId);
    // The synchronous single writer cannot change these facts during this read.
    // Keep no-op scheduler polls out of the full-lane mutation audit.
    if (row.status !== "running" || row.executor !== "lifecycle.archive" || !row.dispatch?.operationKey) {
      return { action: this.actionView(actionId), settled: false };
    }
    const operationKey = row.dispatch.operationKey;
    const cmd = this.getCommandByIdempotencyKey(operationKey);
    if (cmd?.status === "queued" || cmd?.status === "running") {
      return { action: this.actionView(actionId), settled: false };
    }
    return this.withActionLaneAudit(row.beeId, "reconciled", () => {
      if (!cmd) {
        const at = this.now();
        this.failActionRow(row, "operation_missing", `archive command ${operationKey} is not in the command queue`, true, at);
        return { action: this.actionView(actionId), settled: true };
      }
      const at = this.now();
      if (cmd.status === "failed") {
        this.failActionRow(row, `command_${cmd.failureCause ?? "failed"}`, `archive command ${cmd.id} failed`, true, at);
        return { action: this.actionView(actionId), settled: true };
      }
      const bee = this.mustGetBee(row.beeId);
      const archivedAt = bee.archivedAt ?? cmd.finishedAt ?? at;
      this.updateActionRow(actionId, {
        status: "succeeded",
        result: { outputs: { archivedAt }, receipt: { commandId: cmd.id, commandStatus: cmd.status, lifecycle: bee.lifecycle }, detail: null, reconciled: false, attempt: row.attempt, at },
        attempts: this.closeActionAttempt(row, "succeeded", at),
        finishedAt: at,
      });
      return { action: this.actionView(actionId), settled: true };
    });
  }

  /**
   * A released action whose executor is not available right now (an internal
   * executor hook missing on this daemon, or an external kind with no
   * claimant yet). External kinds get their attempt + token here so a claim
   * can authenticate; internal kinds keep the attempt for the real dispatch.
   */
  holdActionForExecutor(actionId: string, detail: string): { action: ActionView } {
    const target = this.mustGetAction(actionId);
    if (target.status === "waiting" && target.waitingReason === "executor" && target.waitingDetail === detail) {
      return { action: this.actionView(actionId) };
    }
    return this.withActionLaneAudit(target.beeId, "executor_unavailable", () => {
      const row = this.mustGetAction(actionId);
      if (row.status === "waiting" && row.waitingReason === "executor") {
        if (row.waitingDetail !== detail) this.updateActionRow(actionId, { waitingDetail: detail });
        return { action: this.actionView(actionId) };
      }
      if (row.status !== "queued") throw new ActionRefusedError(`action ${actionId} is ${row.status}, not queued`);
      const at = this.now();
      const resolved = this.resolveForDispatch(row, at);
      if (resolved === null) return { action: this.actionView(actionId) };
      if (row.executor === "external") {
        const attempt = row.attempt + 1;
        this.updateActionRow(actionId, {
          status: "waiting",
          waitingReason: "executor",
          waitingDetail: detail,
          attempt,
          attemptToken: this.mintActionToken(),
          resolvedInputs: resolved,
          dispatch: {
            attempt,
            dispatchedAt: at,
            generation: this.currentRuntime(row.beeId)?.generation ?? null,
            messageId: null,
            deliveredAt: null,
            deliveredGeneration: null,
            operationKey: actionOperationKey(actionId, attempt),
            claimedBy: null,
            claimedAt: null,
            expectedHead: null,
            nudgedAt: null,
          },
          dispatchMessageId: null,
          operationKey: actionOperationKey(actionId, attempt),
          progress: null,
          questionId: null,
          result: null,
          failure: null,
        });
      } else {
        this.updateActionRow(actionId, { status: "waiting", waitingReason: "executor", waitingDetail: detail, resolvedInputs: resolved });
      }
      return { action: this.actionView(actionId) };
    });
  }

  /**
   * cell.capture executor: open the attempt BEFORE the effect (crash-safe:
   * a daemon that dies mid-capture finds a `running` capture at boot and
   * reconciles it instead of repeating it blindly). Accepts a queued action
   * or one held for the executor.
   */
  beginCellCaptureAttempt(actionId: string, input: { expectedHead: string | null }): { action: ActionView; resolved: Record<string, unknown> | null } {
    const target = this.mustGetAction(actionId);
    return this.withActionLaneAudit(target.beeId, "dispatched", () => {
      const row = this.mustGetAction(actionId);
      if (row.executor !== "cell.capture") throw new ActionRefusedError(`action ${actionId} is executed by ${row.executor}`);
      if (!(row.status === "queued" || (row.status === "waiting" && row.waitingReason === "executor"))) {
        throw new ActionRefusedError(`action ${actionId} is ${row.status}, not queued`);
      }
      const at = this.now();
      const resolved = this.resolveForDispatch(row, at);
      if (resolved === null) return { action: this.actionView(actionId), resolved: null };
      const attempt = row.attempt + 1;
      const key = actionOperationKey(actionId, attempt);
      this.updateActionRow(actionId, {
        status: "running",
        waitingReason: null,
        waitingDetail: null,
        attempt,
        attemptToken: null,
        resolvedInputs: resolved,
        dispatch: {
          attempt,
          dispatchedAt: at,
          generation: this.currentRuntime(row.beeId)?.generation ?? null,
          messageId: null,
          deliveredAt: null,
          deliveredGeneration: null,
          operationKey: key,
          claimedBy: null,
          claimedAt: null,
          expectedHead: input.expectedHead,
          nudgedAt: null,
        },
        dispatchMessageId: null,
        operationKey: key,
        progress: null,
        questionId: null,
        result: null,
        failure: null,
      });
      return { action: this.actionView(actionId), resolved };
    });
  }

  /**
   * Boot recovery: a capture that was `running` when the daemon died has an
   * unknown outcome (the git effect may have completed with its ack lost).
   * Mark it uncertain; the scheduler reconciles through the Cell owner
   * (probe first, never a blind repeat). Returns the affected ids.
   */
  markInFlightCaptureActionsUncertain(detail: string): string[] {
    const rows = this.listActions({ statuses: ["running"] }).filter((a) => a.executor === "cell.capture");
    const ids: string[] = [];
    for (const row of rows) {
      this.withActionLaneAudit(row.beeId, "boot_uncertain", () => {
        this.updateActionRow(row.id, { status: "waiting", waitingReason: "uncertain", waitingDetail: detail });
      });
      ids.push(row.id);
    }
    return ids;
  }

  /**
   * External executor claim: the oldest offered attempt matching the filter
   * (or the named action). Re-claiming by the same executor returns the same
   * attempt + token; a different executor is `ActionClaimedError`.
   */
  claimAction(input: { executor: string; actionId?: string | null; kinds?: readonly string[] | null; beeId?: string | null }): {
    action: ActionView;
    token: string;
    resolvedInputs: Record<string, unknown>;
    deduped: boolean;
  } | null {
    const executor = requireNonEmpty(input.executor, "claimAction: executor");
    return this.tx(() => {
      let row: ActionRow | null = null;
      if (input.actionId) {
        row = this.mustGetAction(input.actionId);
        if (row.executor !== "external") throw new ActionRefusedError(`action ${row.id} is executed by ${row.executor}, not an external executor`);
        if (row.dispatch?.claimedBy && row.dispatch.claimedBy !== executor && !ACTION_TERMINAL_STATUSES.includes(row.status)) {
          throw new ActionClaimedError(`action ${row.id} attempt ${row.attempt} is claimed by ${row.dispatch.claimedBy}`);
        }
        if (!(row.status === "waiting" && row.waitingReason === "executor") && !((row.status === "running" || (row.status === "waiting" && row.waitingReason === "uncertain")) && row.dispatch?.claimedBy === executor)) {
          throw new ActionRefusedError(`action ${row.id} is ${row.status}${row.dispatch?.claimedBy ? ` (claimed by ${row.dispatch.claimedBy})` : ""}`);
        }
      } else {
        const candidates = this.listActions({ ...(input.beeId ? { beeId: input.beeId } : {}), statuses: ["waiting", "running"] })
          .filter((a) => a.executor === "external")
          .filter((a) => (a.status === "waiting" && a.waitingReason === "executor" && a.dispatch?.claimedBy == null) || ((a.status === "running" || (a.status === "waiting" && a.waitingReason === "uncertain")) && a.dispatch?.claimedBy === executor))
          .filter((a) => !input.kinds || input.kinds.length === 0 || input.kinds.includes(a.kind))
          .sort((a, b) => (a.dispatch?.dispatchedAt ?? 0) - (b.dispatch?.dispatchedAt ?? 0) || a.position - b.position);
        row = candidates[0] ?? null;
      }
      if (!row || !row.dispatch || !row.attemptToken) return null;
      if (row.dispatch.claimedBy && row.dispatch.claimedBy !== executor) {
        throw new ActionClaimedError(`action ${row.id} attempt ${row.attempt} is claimed by ${row.dispatch.claimedBy}`);
      }
      if (row.dispatch.claimedBy === executor && (row.status === "running" || (row.status === "waiting" && row.waitingReason === "uncertain"))) {
        return { action: this.actionView(row.id), token: row.attemptToken, resolvedInputs: row.resolvedInputs ?? {}, deduped: true };
      }
      const id = row.id;
      const dispatch = row.dispatch;
      const token = row.attemptToken;
      const resolved = row.resolvedInputs ?? {};
      this.withActionLaneAudit(row.beeId, "claimed", () => {
        this.updateActionRow(id, {
          status: "running",
          waitingReason: null,
          waitingDetail: null,
          dispatch: { ...dispatch, claimedBy: executor, claimedAt: this.now() },
        });
      });
      return { action: this.actionView(id), token, resolvedInputs: resolved, deduped: false };
    });
  }

  /**
   * The authenticated report path (agent through `hive action report`,
   * external executors after a claim). Validates assignment (bee / claimant),
   * the attempt number (older = ActionStaleAttemptError, audited) and the
   * attempt token. A repeated result with the same outcome is a quiet
   * `deduped`; a different outcome for a settled attempt is refused.
   */
  reportAction(input: {
    actionId: string;
    attempt: number;
    token: string;
    reporter: { beeId?: string | null; executor?: string | null };
    kind: "progress" | "question" | "result";
    note?: string | null;
    question?: { text: string; options?: string[] | null } | null;
    outcome?: "succeeded" | "failed" | "uncertain" | null;
    outputs?: Record<string, unknown> | null;
    receipt?: Record<string, unknown> | null;
    detail?: string | null;
    failure?: { code?: string | null; detail?: string | null; retryable?: boolean | null } | null;
  }): { action: ActionView; accepted: true; applied: boolean; deduped: boolean; question: QuestionRow | null } {
    const target = this.mustGetAction(input.actionId);
    // A refused report is audited in its OWN transaction (the throw must not
    // roll the informational row back) and never touches the action.
    const reject = (reason: string, message: string): never => {
      this.tx(() => {
        this.audit("action.report_rejected", target.beeId, {
          actionId: target.id,
          beeId: target.beeId,
          attempt: input.attempt,
          currentAttempt: target.attempt,
          kind: input.kind,
          reporter: { beeId: input.reporter.beeId ?? null, executor: input.reporter.executor ?? null },
          reason,
        });
      });
      if (reason === "stale_attempt") throw new ActionStaleAttemptError(message);
      if (reason === "unauthorized") throw new ActionUnauthorizedError(message);
      throw new ActionRefusedError(message);
    };
    if (this.txDepth > 0) throw new CoreError("reportAction: must not run inside an outer transaction (rejections audit separately)");
    {
      const row = target;
      if (!Number.isInteger(input.attempt) || input.attempt < 1) throw new CoreError("reportAction: attempt must be a positive integer");
      if (input.attempt < row.attempt) return reject("stale_attempt", `action ${row.id}: attempt ${input.attempt} is stale (current attempt ${row.attempt})`);
      if (input.attempt > row.attempt || row.attempt === 0) return reject("unknown_attempt", `action ${row.id}: attempt ${input.attempt} has not been dispatched (current attempt ${row.attempt})`);
      if (row.executor === "agent") {
        if (!input.reporter.beeId) return reject("unauthorized", `action ${row.id}: agent reports must carry the reporting bee id`);
        if (input.reporter.beeId !== row.beeId) return reject("unauthorized", `action ${row.id} belongs to bee ${row.beeId}, not ${input.reporter.beeId}`);
      } else if (row.executor === "external") {
        if (!input.reporter.executor) return reject("unauthorized", `action ${row.id}: executor reports must name the executor`);
        if (row.dispatch?.claimedBy !== input.reporter.executor) {
          return reject("unauthorized", `action ${row.id} attempt ${row.attempt} is claimed by ${row.dispatch?.claimedBy ?? "nobody"}, not ${input.reporter.executor}`);
        }
      } else {
        return reject("refused", `action ${row.id} is executed by ${row.executor}; its outcome comes from the operation receipt, not a report`);
      }
      if (!row.attemptToken || input.token !== row.attemptToken) return reject("unauthorized", `action ${row.id}: attempt token does not match attempt ${row.attempt}`);
      const terminal = ACTION_TERMINAL_STATUSES.includes(row.status);
      if (input.kind === "question" && terminal) return reject("refused", `action ${row.id} is already ${row.status}`);
      if (input.kind === "result" && terminal) {
        const outcome = input.outcome;
        if (!((row.status === "succeeded" && outcome === "succeeded") || (row.status === "failed" && outcome === "failed"))) {
          if (outcome === "succeeded" || outcome === "failed" || outcome === "uncertain") {
            return reject("refused", `action ${row.id} is already ${row.status}; a ${outcome} result for attempt ${row.attempt} is refused`);
          }
        }
      }
    }
    return this.tx(() => {
      const row = this.mustGetAction(input.actionId);
      const at = this.now();
      const terminal = ACTION_TERMINAL_STATUSES.includes(row.status);
      const finish = (applied: boolean, deduped: boolean, question: QuestionRow | null = null) => ({
        action: this.actionView(row.id),
        accepted: true as const,
        applied,
        deduped,
        question,
      });
      if (input.kind === "progress") {
        const note = requireNonEmpty(input.note, "reportAction: note");
        if (terminal) return finish(false, true);
        this.withActionLaneAudit(row.beeId, "progress", () => {
          this.updateActionRow(row.id, { progress: { note, at, attempt: row.attempt } });
        });
        return finish(true, false);
      }
      if (input.kind === "question") {
        const text = requireNonEmpty(input.question?.text, "reportAction: question.text");
        if (terminal) throw new ActionRefusedError(`action ${row.id} is already ${row.status}`);
        if (row.status === "waiting" && row.waitingReason === "input" && row.questionId) {
          const open = this.getQuestion(row.questionId);
          if (open && open.status === "open") return finish(false, true, open);
        }
        const question = this.askQuestion(row.beeId, { text, options: input.question?.options ?? null });
        this.withActionLaneAudit(row.beeId, "question", () => {
          this.updateActionRow(row.id, { status: "waiting", waitingReason: "input", waitingDetail: `question ${question.id}`, questionId: question.id });
        });
        return finish(true, false, question);
      }
      const outcome = input.outcome;
      if (outcome !== "succeeded" && outcome !== "failed" && outcome !== "uncertain") throw new CoreError("reportAction: result outcome must be succeeded|failed|uncertain");
      if (terminal) {
        if ((row.status === "succeeded" && outcome === "succeeded") || (row.status === "failed" && outcome === "failed")) return finish(false, true);
        throw new ActionRefusedError(`action ${row.id} is already ${row.status}; a ${outcome} result for attempt ${row.attempt} is refused`);
      }
      const reconciled = row.status === "waiting" && row.waitingReason === "uncertain";
      if (outcome === "uncertain") {
        if (reconciled) return finish(false, true);
        this.withActionLaneAudit(row.beeId, "uncertain", () => {
          this.updateActionRow(row.id, { status: "waiting", waitingReason: "uncertain", waitingDetail: input.detail ?? "reporter could not establish the outcome" });
        });
        return finish(true, false);
      }
      if (outcome === "succeeded") {
        const outputs = input.outputs ?? {};
        if (outputs === null || typeof outputs !== "object" || Array.isArray(outputs)) throw new CoreError("reportAction: outputs must be an object");
        const check = validateActionOutputs(row.definition, outputs, requestedOutputNames(row.resolvedInputs ?? row.inputs));
        if (!check.ok) throw new CoreError(`reportAction: output '${check.output}' ${check.reason === "missing" ? "is required" : check.reason === "not_string" ? "must be a string" : "does not match the required pattern"}`);
        this.withActionLaneAudit(row.beeId, "succeeded", () => {
          this.updateActionRow(row.id, {
            status: "succeeded",
            waitingReason: null,
            waitingDetail: null,
            result: { outputs, receipt: input.receipt ?? null, detail: input.detail ?? null, reconciled, attempt: row.attempt, at },
            failure: null,
            attempts: this.closeActionAttempt(row, "succeeded", at),
            finishedAt: at,
          });
        });
        return finish(true, false);
      }
      this.withActionLaneAudit(row.beeId, "failed", () => {
        this.failActionRow(
          row,
          input.failure?.code && input.failure.code.length > 0 ? input.failure.code : "reported_failure",
          input.failure?.detail ?? input.detail ?? "the executor reported failure",
          input.failure?.retryable ?? true,
          at,
        );
      });
      return finish(true, false);
    });
  }

  /**
   * Structured executors settle from the owner's receipt (cell.capture
   * report). Attempt-fenced like reports; a stale attempt is a recorded
   * no-op. `reconciled` marks outcomes established by recovery.
   */
  settleAction(
    actionId: string,
    attempt: number,
    outcome:
      | { kind: "succeeded"; outputs: Record<string, unknown>; receipt: Record<string, unknown> | null; detail?: string | null; reconciled?: boolean }
      | { kind: "failed"; code: string; detail: string; retryable: boolean; receipt?: Record<string, unknown> | null }
      | { kind: "uncertain"; detail: string },
  ): { action: ActionView; applied: boolean } {
    const target = this.mustGetAction(actionId);
    return this.withActionLaneAudit(target.beeId, `settled_${outcome.kind}`, () => {
      const row = this.mustGetAction(actionId);
      if (row.attempt !== attempt) {
        this.audit("action.report_rejected", row.beeId, { actionId, beeId: row.beeId, attempt, currentAttempt: row.attempt, kind: "settle", reporter: { executor: row.executor }, reason: attempt < row.attempt ? "stale_attempt" : "unknown_attempt" });
        return { action: this.actionView(actionId), applied: false };
      }
      if (ACTION_TERMINAL_STATUSES.includes(row.status)) return { action: this.actionView(actionId), applied: false };
      const at = this.now();
      if (outcome.kind === "uncertain") {
        this.updateActionRow(actionId, { status: "waiting", waitingReason: "uncertain", waitingDetail: outcome.detail });
        return { action: this.actionView(actionId), applied: true };
      }
      if (outcome.kind === "failed") {
        this.updateActionRow(actionId, {
          status: "failed",
          waitingReason: null,
          waitingDetail: null,
          failure: { code: outcome.code, detail: outcome.detail, retryable: outcome.retryable, attempt: row.attempt, at },
          result: outcome.receipt ? { outputs: {}, receipt: outcome.receipt, detail: outcome.detail, reconciled: false, attempt: row.attempt, at } : null,
          attempts: this.closeActionAttempt(row, "failed", at),
          finishedAt: at,
        });
        return { action: this.actionView(actionId), applied: true };
      }
      this.updateActionRow(actionId, {
        status: "succeeded",
        waitingReason: null,
        waitingDetail: null,
        result: { outputs: outcome.outputs, receipt: outcome.receipt, detail: outcome.detail ?? null, reconciled: outcome.reconciled === true, attempt: row.attempt, at },
        failure: null,
        attempts: this.closeActionAttempt(row, "succeeded", at),
        finishedAt: at,
      });
      return { action: this.actionView(actionId), applied: true };
    });
  }

  /**
   * `action.complete` (bee.actions.complete.v1) — the operator settles the CURRENT attempt of an
   * open agent action as `succeeded`, exactly as if the agent had reported
   * it (`result.receipt = {completedBy: "operator"}`). Allowed when
   * `controls.complete` (agent executor; running, waiting on input, or
   * failed); other terminal actions are a quiet `applied:false`. Outputs are
   * validated like a report. An undelivered instruction is withdrawn from the
   * mailbox and an open question of the attempt is answered (the agent learns
   * that no report is needed). For an open attempt the token is kept, so a
   * late agent report dedupes (same outcome) or is refused (different
   * outcome). Completing a FAILED action overrides the reported failure: the
   * failure moves into `result.receipt.overrodeFailure`, the attempt history
   * keeps its `failed` outcome, and the token is retired so any later report
   * for that attempt is refused.
   */
  completeAction(actionId: string, input: { outputs?: Record<string, unknown> | null; detail?: string | null } = {}): { action: ActionView; applied: boolean } {
    const target = this.mustGetAction(actionId);
    const outputs = input.outputs ?? {};
    if (outputs === null || typeof outputs !== "object" || Array.isArray(outputs)) throw new CoreError("completeAction: outputs must be an object");
    return this.withActionLaneAudit(target.beeId, "operator_complete", () => {
      const row = this.mustGetAction(actionId);
      const completable = deriveActionControls(row).complete;
      if (ACTION_TERMINAL_STATUSES.includes(row.status) && !completable) return { action: this.actionView(actionId), applied: false };
      if (!completable) {
        throw new ActionRefusedError(
          `action ${actionId} is ${row.status}${row.waitingReason ? `/${row.waitingReason}` : ""} (${row.executor}); only an agent action that is running, waiting on input or failed can be completed`,
        );
      }
      const check = validateActionOutputs(row.definition, outputs, requestedOutputNames(row.resolvedInputs ?? row.inputs));
      if (!check.ok) {
        throw new CoreError(`completeAction: output '${check.output}' ${check.reason === "missing" ? "is required" : check.reason === "not_string" ? "must be a string" : "does not match the required pattern"}`);
      }
      const at = this.now();
      if (row.dispatch?.messageId != null && row.dispatch.deliveredAt == null) {
        const message = this.getMessage(row.dispatch.messageId);
        if (message && message.deliveredAt == null) {
          this.removeOwnedMessage(message, "action.complete", at);
        }
      }
      const overridden = row.status === "failed" ? row.failure : null;
      const receipt: Record<string, unknown> = overridden
        ? { completedBy: "operator", overrodeFailure: { code: overridden.code, detail: overridden.detail, attempt: overridden.attempt, at: overridden.at } }
        : { completedBy: "operator" };
      this.updateActionRow(actionId, {
        status: "succeeded",
        waitingReason: null,
        waitingDetail: null,
        ...(row.status === "failed" ? { attemptToken: null } : {}),
        result: { outputs, receipt, detail: input.detail ?? null, reconciled: false, attempt: row.attempt, at },
        failure: null,
        // A failed attempt is already in history as `failed`; closing it again is a no-op.
        attempts: this.closeActionAttempt(row, "succeeded", at),
        finishedAt: at,
      });
      // After the settle, so the answer's resume hook finds no waiting row.
      if (row.questionId) {
        const question = this.getQuestion(row.questionId);
        if (question && question.status === "open") {
          this.answerQuestion(question.id, `Action ${row.id} (${row.definition.title}) was completed by the operator; you do not need to report it.`);
        }
      }
      return { action: this.actionView(actionId), applied: true };
    });
  }

  /**
   * bee.actions.complete.v1 — the one reminder for a delivered, unreported
   * agent attempt: the mail (`origin: action.dispatch` with the `Reminder`
   * marker; its own message id, so delivery/cancel hooks keyed on
   * `dispatch.messageId` never mistake it for the instruction; urgency
   * `idle`: never interrupts a turn)
   * and `dispatch.nudgedAt` commit in ONE transaction, so it happens at most
   * once per attempt across restarts. The scheduler decides when it is due;
   * this re-checks eligibility and returns null when it no longer applies.
   */
  nudgeAgentAction(actionId: string, attempt: number): { action: ActionView; messageId: number } | null {
    const eligible = (row: ActionRow | null): row is ActionRow & { dispatch: ActionDispatch; attemptToken: string } =>
      row !== null && row.executor === "agent" && row.status === "running" && row.attempt === attempt && row.attemptToken !== null
      && row.dispatch !== null && row.dispatch.attempt === attempt && row.dispatch.deliveredAt != null && row.dispatch.nudgedAt == null
      // send() auto-unarchives: an automatic reminder must never bring back a bee the operator archived.
      && this.getBee(row.beeId)?.lifecycle === "active";
    const target = this.getAction(actionId);
    if (!eligible(target)) return null;
    return this.withActionLaneAudit(target.beeId, "nudged", () => {
      const row = this.getAction(actionId);
      if (!eligible(row)) return null;
      const sent = this.send(row.beeId, renderActionNudge(row, row.attemptToken, attempt), { sender: ACTION_DISPATCH_SENDER, origin: "action.dispatch", urgency: "idle" });
      this.updateActionRow(actionId, { dispatch: { ...row.dispatch, nudgedAt: this.now() } });
      return { action: this.actionView(actionId), messageId: sent.message.id };
    });
  }

  /** Deterministic snapshot of all replayable state (meta and audit excluded). */
  dumpState(): StateDump {
    return {
      ...(this.listMailBatchingPolicies().length ? { mailBatchingPolicies: this.listMailBatchingPolicies() } : {}),
      ...(this.listMailBatches().length ? { mailBatches: this.listMailBatches() } : {}),
      ...(this.listHumanFirstPolicies().length ? { humanFirstPolicies: this.listHumanFirstPolicies() } : {}),
      ...(this.listHumanChatAdmissions().length ? { humanChatAdmissions: this.listHumanChatAdmissions() } : {}),
      ...(this.listDeliveryConfirmationIntents().length ? { deliveryConfirmationIntents: this.listDeliveryConfirmationIntents() } : {}),
      ...((this.stmt("SELECT row_json FROM delivery_confirmation_decisions ORDER BY idempotency_key").all() as Row[]).length ? { deliveryConfirmationDecisions: (this.stmt("SELECT row_json FROM delivery_confirmation_decisions ORDER BY idempotency_key").all() as Row[]).map(row => JSON.parse(String(row.row_json)) as DeliveryConfirmationDecision) } : {}),
      bees: this.listBees(),
      runtimes: (this.stmt("SELECT * FROM runtimes ORDER BY bee_id, generation").all() as Row[]).map(
        mapRuntime,
      ),
      flags: (this.stmt("SELECT * FROM flags ORDER BY id").all() as Row[]).map(mapFlag),
      mailbox: (this.stmt("SELECT * FROM mailbox ORDER BY id").all() as Row[]).map(row => this.mapPhoneMessage(row)),
      commands: (this.stmt("SELECT * FROM commands ORDER BY id").all() as Row[]).map(mapCommand),
      templates: this.listTemplates(),
      ...(this.listChampions().length > 0 ? { champions: this.listChampions() } : {}),
      tells: this.listTells(),
      reactions: this.listReactions(),
      questions: (this.stmt("SELECT * FROM questions ORDER BY id").all() as Row[]).map(mapQuestion),
      seals: (this.stmt("SELECT * FROM seals ORDER BY id").all() as Row[]).map(mapSeal),
      accounts: this.listAccounts(),
      accountLimits: this.listAccountLimits(),
      selectionCursors: this.listSelectionCursors(),
      accountAdmissions: this.listAccountAdmissions(),
      authInterruptions: this.listAuthInterruptions(),
      quotaRecoveries: this.listQuotaRecoveries(),
      tasks: (this.stmt("SELECT * FROM tasks ORDER BY id").all() as Row[]).map(mapTask),
      taskSupply: (this.stmt("SELECT * FROM task_supply ORDER BY bee_id").all() as Row[]).map(mapTaskSupply),
      loginFlows: this.listLoginFlows(),
      cells: this.listCells(),
      beeMoves: this.listBeeMoves(),
      cellOps: this.listCellOps(),
      beeHandoffs: this.listBeeHandoffs(),
      transcriptSegments: this.listTranscriptSegments(),
      actions: this.listActionViews(),
      actionQueues: this.listActionQueueViews(),
      threadOperations: this.listThreadOperations(),
      ...(this.listMultilineDeliveries().length ? { deliveryHolds: this.listMultilineDeliveries() } : {}),
    };
  }
}

/** Positional bindings in UPDATE/INSERT column order (name … tags). */
function templateBindings(f: TemplateFields): Array<string | number | null> {
  return [
    f.name,
    f.scope,
    f.source,
    f.description,
    f.agent,
    f.substrate,
    f.model,
    f.effort,
    JSON.stringify(f.args),
    f.prompt,
    f.preamble,
    f.preambleEnabled ? 1 : 0,
    f.cwdPolicy,
    f.cwd,
    JSON.stringify(f.env),
    f.account,
    f.yolo ? 1 : 0,
    JSON.stringify(f.tags),
  ];
}

export function storeSourceBuild(db: DatabaseSync): string {
  const hasMeta = db.prepare("SELECT 1 FROM sqlite_master WHERE name='meta' AND type='table'").get();
  const recorded = hasMeta ? db.prepare("SELECT value FROM meta WHERE key='store_build_identity'").get()?.value : undefined;
  return String(recorded ?? "unknown: legacy store has no recorded build identity");
}

/** Open (or create) the node's core store. The returned object is the single writer (B9). */
export function openCoreStore(path: string, opts: CoreStoreOptions = {}): CoreStore {
  return new CoreStore(path, opts);
}

/** Dispatch JSON written before the reminder slice has no `nudgedAt`; views always carry the key. */
function withNudgedAt(dispatch: Omit<ActionDispatch, "nudgedAt"> & { nudgedAt?: number | null }): ActionDispatch {
  return { ...dispatch, nudgedAt: dispatch.nudgedAt ?? null };
}
