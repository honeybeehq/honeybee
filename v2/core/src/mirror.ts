import type { PublicBeeRow } from "./envRedaction.ts";
import type { BeeTellRow, BeeReactionRow } from "./humanOutputTypes.ts";
import type { ThreadOperationView } from "./threadOperation.ts";
/**
 * Mirror-shape contract (spec 06 §2.2): the EXACT row shapes apiaryd
 * materializes into interface.sqlite mirror tables. apiaryd's materializer
 * codes against these types and nothing else; the daemon's `list()` /
 * `snapshot()` / `watch()` results are built from them verbatim.
 *
 * "No derivation in apiaryd": a bee mirror row is hive's `view()` output plus
 * the raw bee + current runtime rows — never an interpretation. Templates
 * mirror as their store rows. Deltas are audit rows; the mirror is
 * always exactly "hive at seq N".
 *
 * Changing anything here is a protocol change (bump PROTOCOL in the daemon).
 * The shape snapshot test (tests/mirror.test.ts) fails on any drift.
 */
import type { AccountAdmissionReservationRow, AccountLimitsRow, AccountRow, ActionQueueView, ActionView, AuditRow, BeeHandoffView, BeeMoveView, BeeRow, BeeView, CellRow, CredentialHealth, QuestionRow, RuntimeRow, SealRow, TaskRow, TaskSupplyRow, NodeCapacity, TemplateRow, TranscriptSegmentRow } from "./types.ts";
import { LOGIN_FLOW_KEYS, type LoginFlowRow } from "./loginFlow.ts";

/** One bee as apiaryd stores it: B8 view verbatim + record + current runtime. */
export interface MirrorBeeRow {
  view: BeeView;
  /** null only for a view of a deleted/never-existed bee (never in snapshots). */
  bee: PublicBeeRow | null;
  runtime: RuntimeRow | null;
  /** v21 — latest move receipt (in-flight, complete, or failed). Null only when the bee has never moved. */
  move: BeeMoveView | null;
  /** v21 — active or retained Cell; null when none. Derived from cells. */
  cell: CellRow | null;
  /** v23 — latest handoff receipt (in-flight, complete, or failed). Null only when the bee has never handed off. */
  handoff: BeeHandoffView | null;
}

/** v23: transcript segments mirror as their store rows, verbatim (`hive_transcript_segments`). */
export type MirrorTranscriptSegmentRow = TranscriptSegmentRow;

/** Templates mirror as their store rows, verbatim. */
export type MirrorTemplateRow = TemplateRow;
export type MirrorChampionRow = import("./types.ts").ChampionRow;

/** v6: questions mirror as their store rows, verbatim (Apiary's inbox surfaces `status = open`). */
export type MirrorQuestionRow = QuestionRow;

/** v6: seals mirror as their store rows, verbatim. */
export type MirrorSealRow = SealRow;

/**
 * v7 (spec 08): accounts mirror as their store rows (`hive_accounts`) — plus,
 * v18 (additive, 2026-09-02): `credentialHealth`, the daemon's DERIVED
 * credential-validation evidence (core `credentialHealthOf` at emit time;
 * never stored). Snapshot rows and the `account.put` delta payload both carry
 * it, so a materializer never infers health from a file or from `status`.
 * A materializer that ignored the key before stays correct.
 */
/**
 * 2026-10 (additive): `loginDueAt`, DERIVED from `refreshTokenExpiresAt` (3
 * days before the provider login ends; null when unknown). At or after it the
 * account needs a new login soon: compare against the clock, since no delta is
 * emitted when the moment passes.
 */
/**
 * 2026-10 (additive): `nativeLogin`, DERIVED — for a node's native account
 * (the machine's own login, recipe `nativeOn`) the plain text that says what
 * it is, shown as is; null for every other account.
 */
export type AccountAttentionCode = "account_lease_revoked" | "account_paused" | "account_auth_needed" | "account_credential_missing" | "account_credential_invalid" | "account_credential_expired" | "account_unavailable" | "credential_file_damaged";
export type MirrorAccountRow = Omit<AccountRow, "native" | "leasedFrom"> & { leasedFrom: import("./types.ts").AccountLeaseOrigin | null; credentialHealth: CredentialHealth; loginDueAt: number | null; nativeLogin: string | null; attention?: { code: AccountAttentionCode; message: string } | null };

/** Three days before a Claude provider login ends, a new login is due. */
export const CLAUDE_LOGIN_DUE_MS = 3 * 24 * 60 * 60_000;

/** When a new login is due; null when the provider never said when the login ends. */
export function loginDueAtOf(account: Pick<AccountRow, "harness" | "refreshTokenExpiresAt">): number | null {
  return account.harness === "claude" && account.refreshTokenExpiresAt !== null ? account.refreshTokenExpiresAt - CLAUDE_LOGIN_DUE_MS : null;
}

/**
 * v7: the latest limits snapshot per account, verbatim (`hive_account_limits`).
 * v20 adds nullable `rateLimitResetCredits`; null remains distinct from an
 * available count of zero and `credits: null` remains distinct from `[]`.
 */
export type MirrorAccountLimitsRow = AccountLimitsRow;

/** v28: bounded, secret-free automatic-account admission receipt and hold. */
export type MirrorAccountAdmissionRow = AccountAdmissionReservationRow;

/** v11: tasks mirror as their store rows, verbatim. */
export type MirrorTaskRow = TaskRow;

/** v11: per-bee auto-supply config, verbatim (`hive_task_supply`). */
export type MirrorTaskSupplyRow = TaskSupplyRow;

/** v16: account login flows mirror as their store rows, verbatim (`hive_login_flows`). Safe descriptors only — no secrets, no raw worker output. */
export type MirrorLoginFlowRow = LoginFlowRow;

/**
 * The versioned snapshot: replace all mirror tables in one transaction
 * stamped `seq`, then apply deltas with `baseSeq === seq`. `questions` and
 * `seals` are v6 additions — additive: a v2/1 materializer that ignores
 * unknown keys stays correct.
 */
export interface MirrorSnapshot {
  tells?: BeeTellRow[];
  reactions?: BeeReactionRow[];
  humanFirstPolicies?: import("./types.ts").HumanFirstPolicy[];
  threadOperations: ThreadOperationView[];
  seq: number;
  bees: MirrorBeeRow[];
  capacity?: NodeCapacity | null;
  templates: MirrorTemplateRow[];
  champions?: MirrorChampionRow[];
  questions: MirrorQuestionRow[];
  seals: MirrorSealRow[];
  /** v7 (additive): accounts + their latest limits, store rows verbatim. */
  accounts: MirrorAccountRow[];
  accountLimits: MirrorAccountLimitsRow[];
  /** v28 (additive): authoritative automatic-account admission holds. */
  accountAdmissions: MirrorAccountAdmissionRow[];
  /** v11 (additive): agent task lists + per-bee auto-supply config. */
  tasks: MirrorTaskRow[];
  taskSupply: MirrorTaskSupplyRow[];
  /** v16 (additive): account login flows, store rows verbatim. */
  loginFlows: MirrorLoginFlowRow[];
  /** v21 (additive): Cell registry + move aggregate. */
  cells: CellRow[];
  beeMoves: BeeMoveView[];
  /** v23 (additive): handoff receipts + transcript segments. */
  beeHandoffs: BeeHandoffView[];
  transcriptSegments: MirrorTranscriptSegmentRow[];
  /** v24 (additive): per-bee action queues — every action view + queue summary. */
  actions: MirrorActionRow[];
  actionQueues: MirrorActionQueueRow[];
}

/** v24: actions mirror as their locked views (`hive_actions`); hold/controls are derived server-side. */
export type MirrorActionRow = ActionView;

/** v24: per-bee queue summary (`hive_action_queues`). */
export type MirrorActionQueueRow = ActionQueueView;

/** A watch delta is a contiguous run of audit rows (see daemon protocol.ts WatchFrame). */
export type MirrorDelta = AuditRow;

/**
 * Audit kinds that touch the template mirror table. Payload shapes:
 *   template.put     → { template: TemplateRow, outcome: "created" | "updated" }
 *   template.deleted → { templateId: string, deletedAt: number }
 * Every other kind (bee.*, runtime.*, flag.*, mail.*, command.*, output.*, boot.*)
 * touches bee mirror rows; a materializer that cannot re-derive a bee row from
 * the delta re-reads that bee (view) — or takes the snapshot path.
 * v3 adds `bee.provider_session` (bee row: providerSessionId changed) and
 * `bee.imported` (informational provenance; no row change beyond the
 * preceding bee.created). v4 adds `bee.spawn_failures` (bee row:
 * spawnFailures changed) and `wake.suppressed` (informational: a wake was
 * not enqueued because `spawn_failed` is set; no row change).
 * v5 adds `bee.args_set` (bee row: args changed;
 * payload { beeId, args: string[] | null, previous }).
 * v6 (pre-flip verbs) adds, all additive:
 *   bee.renamed        → { beeId, name, previous }                     (bee row: name)
 *   bee.human_ref → { beeId, human_ref, issuing_namespace } (one-time enrollment backfill)
 *   bee.titled         → { beeId, title, previous, source }            (bee row: title)
 *   bee.tagged         → { beeId, tags, previous, added, removed }     (bee row: tags)
 *   bee.orphaned       → { beeId, parentId, reason }                   (local bee row: parentId → null)
 *   bee.forked         → { beeId, forkedFrom, forkSeed }               (informational; row via bee.created)
 *   bee.interrupted    → { beeId, generation, interrupted, reason }    (informational; no row change)
 *   question.asked     → { question: QuestionRow }                     (questions table: insert)
 *   question.answered  → { questionId, beeId, answer, answeredAt, answeredBy, deliveryMessageId }
 *                                                                        (questions table: status/answer)
 *   question.withdrawn → { questionId, withdrawalReason, withdrawnAt }
 *   seal.created       → { seal: SealRow }                             (seals table: insert)
 * `bee.provider_session` may now also carry `forkSeedConsumed` (bee row: forkSeed → null).
 * v7 (accounts, spec 08) adds, all additive:
 *   account.put          → { account: MirrorAccountRow, outcome: "created"|"updated", changed?, previous?, reason? }
 *                                                                        (accounts table: upsert the row verbatim; v18: the
 *                                                                         daemon adds `credentialHealth` to `account` at emit)
 *   account.removed      → { accountId, harness, removedAt, cursorCleared }  (accounts + account_limits: delete)
 *   account_limits.put   → { limits: AccountLimitsRow }                 (account_limits table: upsert)
 *   selection_cursor.set → { cursor }                                   (internal; no mirror table)
 *   bee.account_set      → { beeId, account, previous }                 (bee row: account)
 *   bee.env_set          → { beeId, env, previous }                     (bee row: env)
 *   bee.session_rekeyed  → { beeId, forkSeed, previousProviderSessionId } (bee row: forkSeed set, providerSessionId → null)
 * v8 (delivery urgency, spec 01 Q2 amendment) is additive INSIDE an existing
 * payload: `mail.enqueued`'s MessageRow gains `urgency` ('now'|'next'|'idle');
 * pre-v8 deltas simply lack the key and mean `next`. The daemon's `mailbox`
 * read returns the same shape. No new kinds; a materializer that ignores
 * unknown keys stays correct.
 * v11 (agent task lists) adds, all additive:
 *   task.put         → { task: TaskRow, outcome: "created"|"updated" }  (tasks table: upsert)
 *   task_supply.put  → { supply: TaskSupplyRow }                       (task_supply table: upsert)
 * bee.deleted cascades tasks + task_supply for that beeId (shared-list
 * tasks are untouched).
 * v16 (account login flows) adds, all additive:
 *   login_flow.put     → { flow: LoginFlowRow, outcome: "created"|"updated", changed?, reason? }  (login_flows table: upsert)
 *   login_flow.removed → { flowId, account, reason }                     (login_flows table: delete)
 * account.removed is preceded by one login_flow.removed per flow of that
 * account in the same transaction, so a materializer never cascades itself.
 * v23 (session handoff) adds, all additive:
 *   bee.handoff_admitted → { handoff: BeeHandoffRow }                 (bee_handoffs: insert; bee row: activeHandoffId)
 *   bee.handoff_phase    → { handoffId, beeId, phase, previous, handoff } (bee_handoffs: upsert; terminal phases clear activeHandoffId)
 *   bee.handoff_context  → { handoffId, beeId, context, seedMessageId, targetSegmentId, targetGeneration }
 *                                                                        (bee_handoffs: context/seed/target fields; the following
 *                                                                         bee.handoff_phase carries the full row)
 *   bee.handoff_switched → { beeId, handoffId, agent, previousAgent, args, previousArgs, account, previousAccount,
 *                            env, previousEnv, previousProviderSessionId, previousForkSeed, sessionLogPath,
 *                            previousSessionLogPath, previousSpawnFailures, segmentId }
 *                                                                        (bee row: agent/args/account/env/sessionLogPath changed;
 *                                                                         providerSessionId + forkSeed → null; spawnFailures → 0)
 *   bee.handoff_failed   → { handoffId, beeId, failure, handoff }        (bee_handoffs: upsert; bee row: activeHandoffId → null)
 *   transcript_segment.put → { segment: TranscriptSegmentRow }           (transcript_segments: upsert)
 *   bee.provider_session_fenced → { beeId, generation, providerSessionId, segmentId, currentProviderSessionId }
 *                                                                        (informational: a stale generation's session id was
 *                                                                         recorded on its closed segment, never on the bee)
 * bee.deleted cascades transcript_segments for that beeId; handoff receipts remain.
 * v24 (action queue) adds, all additive:
 *   action.put             → { action: ActionView, previous: ActionStatus | null, reason }
 *                                                                        (actions table: upsert the view verbatim; a
 *                                                                         lane change re-emits every sibling whose derived
 *                                                                         hold/controls changed, so no client derivation)
 *   action_queue.put       → { queue: ActionQueueView, reason }          (action_queues table: upsert)
 *   action.report_rejected → { actionId, beeId, attempt, currentAttempt, kind, reporter, reason }
 *                                                                        (informational: a stale/unauthorized/duplicate-
 *                                                                         conflicting report was refused; no row change)
 * bee.deleted cascades actions + action_queues for that beeId.
 * v62 (typed start refusals) is additive inside existing payloads:
 *   flag.set         → `flag.error`: LoginFlowError | null (null/absent on older rows)
 *   command.requeued → may carry { error: LoginFlowError }
 * A refused Cursor start carries login's `cli_missing` with
 * `cli: { reason: missing|not_agent|too_old, path, version, minVersion, tried, fix }`.
 * Turn trigger (additive inside existing payloads, capability `bee.turn_trigger.v1`):
 *   mail.delivered  → may carry { turnTrigger: TurnTrigger }             (bee row: lastTurnTrigger)
 *   runtime.updated → may carry { turnTrigger: TurnTrigger }             (bee row: lastTurnTrigger)
 *   output.recorded → carries { lastHumanOutputAt: number | null }       (bee row: lastHumanOutputAt)
 *   output.recorded → may carry { lastMessage: string }                  (bee row: lastMessage; capability `bee.last_message.v1`;
 *                                                                         absent = the turn said nothing, the row keeps its value)
 *   mail.enqueued   → message may carry senderKind ('human'|'automation'); absent = not given (mailbox only)
 * Delivery markers (additive inside an existing payload, capabilities `mail.answer_marker.v1`, `mail.automation_marker.v1`):
 *   mail.delivered  → may carry { questionId: string }                   (the delivered message answers that question)
 *   mail.delivered  → may carry { senderKind: 'human'|'automation' }     (derived: deliveredSenderKind, automation for automation senders)
 * Token totals (additive, schema v63, capability `bee.token_totals.v1`):
 *   transcript.segment.ready → may carry { tokens: {input, output, cacheRead, cacheWrite}, turns: number,
 *                               lastModel: string | null }            (bee row: tokens/turns/lastModel — the bee's
 *                                                                         running totals after the cut; absent = unknown,
 *                                                                         the row keeps its value. One per turn end, so
 *                                                                         no delta is added for the totals.)
 *   The three bee-record keys are MIRROR_BEE_RECORD_OPTIONAL_KEYS: absent on list/get/snapshot rows while unknown.
 * Delivery join (additive inside an existing payload, capability `mail.delivery_id.v1`):
 *   mail.delivered  → may carry { deliveryId: string }                   (equals deliveryId on the projected transcript user row: claude uuid / queued_command source_uuid, codex userMessage clientId)
 */
export const MIRROR_TEMPLATE_AUDIT_KINDS = ["template.put", "template.deleted"] as const;
export const MIRROR_CHAMPION_AUDIT_KINDS = ["champion.put", "champion.deleted"] as const;
export const CHAMPION_HOME_OBJECT_AUDIT_KIND = "champion_home_object.put" as const;
export const BEE_RESUME_BUNDLE_AUDIT_KIND = "bee_resume_bundle.put" as const;
export const BEE_EPOCH_AUDIT_KIND = "bee.epoch" as const;
export const MIRROR_CHAMPION_KEYS = ["id", "name", "agent", "home", "templateId", "model", "effort", "currentBeeId", "createdAt", "updatedAt", "archivedAt", "epoch", "fencedAt"] as const;
export const MIRROR_QUESTION_AUDIT_KINDS = ["question.asked", "question.answered", "question.withdrawn", "question.dismissed"] as const;
export const MIRROR_SEAL_AUDIT_KINDS = ["seal.created"] as const;
export const MIRROR_ACCOUNT_AUDIT_KINDS = ["account.put", "account.removed"] as const;
export const MIRROR_ACCOUNT_LIMITS_AUDIT_KINDS = ["account_limits.put", "account_limits.removed", "account.removed"] as const;
export const MIRROR_TASK_AUDIT_KINDS = ["task.put"] as const;
export const MIRROR_TASK_SUPPLY_AUDIT_KINDS = ["task_supply.put"] as const;
export const MIRROR_LOGIN_FLOW_AUDIT_KINDS = ["login_flow.put", "login_flow.removed"] as const;
export const MIRROR_CELL_AUDIT_KINDS = ["cell.put", "cell.removed"] as const;
/** v31 — informational history row beside the `cell.put` state change; never a mirror trigger. */
export const CELL_EVICTED_AUDIT_KIND = "cell.evicted" as const;
export const CELL_PARKED_AUDIT_KIND = "cell.parked" as const;
export const NODE_CAPACITY_AUDIT_KIND = "node.capacity" as const;
export const MIRROR_BEE_MOVE_AUDIT_KINDS = [
  "bee.move_admitted",
  "bee.move_phase",
  "bee.placement",
  "bee.move_failed",
  "bee.move_instructions",
] as const;
export const MIRROR_BEE_HANDOFF_AUDIT_KINDS = [
  "bee.handoff_admitted",
  "bee.handoff_phase",
  "bee.handoff_context",
  "bee.handoff_switched",
  "bee.handoff_failed",
] as const;
export const MIRROR_TRANSCRIPT_SEGMENT_AUDIT_KINDS = ["transcript_segment.put", "bee.deleted"] as const;
export const MIRROR_TRANSCRIPT_SEGMENT_OBJECT_AUDIT_KINDS = ["transcript_segment_object.put", "transcript.segment.ready", "bee.deleted"] as const;
export const MIRROR_TRANSCRIPT_SEGMENT_OBJECT_KEYS = ["id", "beeId", "ordinal", "firstLine", "lastLine", "byteStart", "byteEnd", "harness", "rawRef", "rawSize", "rawBytes", "projectedRef", "projectedSize", "projectedBytes", "projectionVersion", "digest", "closedAt", "epoch", "path", "logSegmentId"] as const;
export const MIRROR_ACTION_AUDIT_KINDS = ["action.put", "bee.deleted"] as const;
export const MIRROR_ACTION_QUEUE_AUDIT_KINDS = ["action_queue.put", "bee.deleted"] as const;
export type MirrorAccountAuditKind = (typeof MIRROR_ACCOUNT_AUDIT_KINDS)[number];
export type MirrorAccountLimitsAuditKind = (typeof MIRROR_ACCOUNT_LIMITS_AUDIT_KINDS)[number];
export type MirrorTemplateAuditKind = (typeof MIRROR_TEMPLATE_AUDIT_KINDS)[number];
export type MirrorQuestionAuditKind = (typeof MIRROR_QUESTION_AUDIT_KINDS)[number];
export type MirrorSealAuditKind = (typeof MIRROR_SEAL_AUDIT_KINDS)[number];
export type MirrorTaskAuditKind = (typeof MIRROR_TASK_AUDIT_KINDS)[number];
export type MirrorTaskSupplyAuditKind = (typeof MIRROR_TASK_SUPPLY_AUDIT_KINDS)[number];
export type MirrorLoginFlowAuditKind = (typeof MIRROR_LOGIN_FLOW_AUDIT_KINDS)[number];

/** Key lists — the shape snapshot; a materializer's column map must cover exactly these. */
export const MIRROR_BEE_ROW_KEYS = ["view", "bee", "runtime", "move", "cell", "handoff"] as const;
export const MIRROR_BEE_VIEW_KEYS = [
  "humanOutputMode", "humanAcknowledgementTrackingSince", "lastHumanAcknowledgementAt", "unansweredHumanMessage",
  "beeId",
  "exists",
  "lifecycle",
  "generation",
  "runtimeState",
  "exitCause",
  "working",
  "waitingForYou",
  "lastOutputAt",
  "reachable",
  "blocked",
  "flags",
] as const;
export const MIRROR_BEE_RECORD_KEYS = [
  "humanOutputMode", "humanAcknowledgementTrackingSince", "lastHumanAcknowledgementAt", "unansweredHumanMessage",
  "id",
  "name",
  "agent",
  "substrate",
  "cwd",
  "title",
  "tags",
  "sessionLogPath",
  "lifecycle",
  // v58 (champions.v2): additive — `agent` | `champion`.
  "kind",
  "createdAt",
  "archivedAt",
  "lastOutputAt",
  // v3 (WP7): additive — a v2/1 materializer that ignores unknown keys stays correct.
  "providerSessionId",
  "envKeys",
  "importedFrom",
  // v4: consecutive boot failures (the spawn-retry budget); additive likewise.
  "spawnFailures",
  // v5: additive — per-bee spawn args (string[] | null).
  "args",
  // v6: additive — parenting (parentId), fork provenance (forkedFrom) and the
  // one-shot fork seed (forkSeed; null once consumed). v21 adds the external
  // ownership claim; old snapshots and creation events mean false.
  "parentId",
  "parentExternal",
  "forkedFrom",
  "forkSeed",
  // v7: additive — the account binding (accounts.id | null).
  "account",
  // v10: additive — the pretty display handle (CL.a3f2 | null pre-backfill).
  "handle",
  "human_ref",
  "issuing_namespace",
  // v21: Cell→checkout placement + registry pointers.
  "placementVersion",
  "activeMoveId",
  "cellId",
  // v23: in-flight handoff pointer.
  "activeHandoffId",
  "lastTurnTrigger",
  "lastHumanOutputAt",
  "lastMessage",
] as const;
/** v63 — record keys present only when known (never zero-filled). */
export const MIRROR_BEE_RECORD_OPTIONAL_KEYS = ["tokens", "turns", "lastModel"] as const;
export const MIRROR_RUNTIME_KEYS = [
  "beeId",
  "generation",
  "state",
  "exitCause",
  "pid",
  "pidStartedAt",
  // v9: additive — how the runtime left booting ('synthetic' | 'real' | null).
  "bootEvidence",
  "startedAt",
  "updatedAt",
] as const;
export const MIRROR_TEMPLATE_KEYS = [
  "id",
  "name",
  "scope",
  "source",
  "description",
  "agent",
  "substrate",
  "model",
  "effort",
  "args",
  "prompt",
  "preamble",
  "preambleEnabled",
  "cwdPolicy",
  "cwd",
  "env",
  "account",
  "yolo",
  "tags",
  "createdAt",
  "updatedAt",
] as const;
export const MIRROR_QUESTION_KEYS = [
  "id",
  "beeId",
  "generation",
  "text",
  "options",
  "status",
  "answer",
  "askedAt",
  "answeredAt",
  "answeredBy",
  "deliveryMessageId",
  "withdrawalReason",
  "withdrawnAt",
  "dismissedAt",
  "dismissedBy",
  "dismissalMessageId",
] as const;
export const MIRROR_SEAL_KEYS = ["id", "beeId", "generation", "title", "body", "refs", "createdAt"] as const;
export const MIRROR_ACCOUNT_KEYS = [
  "source",
  "leasedFrom",
  "id",
  "harness",
  "homePath",
  "label",
  "status",
  // v35: additive — why the status last changed, and when the provider login itself ends.
  "statusReason",
  "refreshTokenExpiresAt",
  "penalty",
  "weeklyCeiling",
  "lastLoginAt",
  "exhaustedAt",
  // v33: additive — pause ownership (who holds a pause; null unless status is paused).
  "pausedBy",
  "pausedOwner",
  "pausedAt",
  // v56 (account.share.v1): additive — the credential share and its authority epoch owned by this row.
  "shareId",
  "shareEpoch",
  // v66 (claude.connectors.v1): additive — the login's claude.ai connector scope; always "off" for leased and non-Claude rows.
  "claudeAiConnectors",
  "addedAt",
  "updatedAt",
  // v18: additive — derived credential-validation evidence (absent | unverified | verified).
  "credentialHealth",
] as const;
export const MIRROR_ACCOUNT_LIMITS_KEYS = [
  "account",
  "fetchedAt",
  "readable",
  "unreadableReason",
  "error",
  "plan",
  "fiveHourPct",
  "fiveHourResetsAt",
  "fiveHourMinutes",
  "weeklyPct",
  "weeklyResetsAt",
  "weeklyMinutes",
  "fableWeeklyPct",
  "fableResetsAt",
  "fableMinutes",
  "displayWindows",
  "rateLimitResetCredits",
] as const;
export const MIRROR_TASK_KEYS = [
  "id",
  "list",
  "beeId",
  "title",
  "body",
  "context",
  "originKind",
  "originSender",
  "auto",
  "status",
  "claimedBy",
  "order",
  "questId",
  "mailboxMessageId",
  "fedAt",
  "stalledAt",
  "blockedReason",
  "createdAt",
  "updatedAt",
  "closedAt",
] as const;
export const MIRROR_TASK_SUPPLY_KEYS = ["beeId", "on", "limit", "feeds", "paused"] as const;
export const MIRROR_LOGIN_FLOW_KEYS = LOGIN_FLOW_KEYS;
export const MIRROR_LOGIN_METHOD_KEYS = ["id", "kind", "label", "description", "remoteCapable", "fields"] as const;
export const MIRROR_LOGIN_FIELD_KEYS = ["id", "label", "help", "required", "secret", "inputType", "placeholder", "pattern", "options", "scope"] as const;
export const MIRROR_CELL_KEYS = [
  "id",
  "sourceBeeId",
  "state",
  "repository",
  "originRepo",
  "sha",
  "wrapper",
  "spaceName",
  "spaceDir",
  "sandbox",
  "createdAt",
  "retainedAt",
  "removedAt",
  // v31: additive — retention eviction facts (null unless state is `evicted`).
  "evictedAt",
  "evictedHead",
  "parkedAt",
  "wipSha",
  "wipTree",
  "wipPushedAt",
  "wipConfirmedAt",
  "workBundleAt",
  "workBundleSha",
  "workBundleBytes",
  "holdReason",
  "holdDetail",
] as const;
export const MIRROR_BEE_MOVE_KEYS = [
  "id",
  "beeId",
  "phase",
  "sourceGeneration",
  "from",
  "to",
  "retainedCellId",
  "failure",
] as const;
export const MIRROR_BEE_HANDOFF_KEYS = [
  "id",
  "beeId",
  "phase",
  "sourceGeneration",
  "targetGeneration",
  "from",
  "to",
  "instruction",
  "stopAt",
  "seedMessageId",
  "context",
  "failure",
  "createdAt",
  "updatedAt",
] as const;
export const MIRROR_BEE_HANDOFF_FROM_KEYS = ["agent", "args", "account", "providerSessionId", "segmentId"] as const;
export const MIRROR_BEE_HANDOFF_TO_KEYS = ["agent", "args", "account", "segmentId"] as const;
export const MIRROR_HANDOFF_CONTEXT_KEYS = [
  "version",
  "summarizer",
  "generatedAt",
  "task",
  "instruction",
  "constraints",
  "decisions",
  "completedWork",
  "outstandingWork",
  "recentTurns",
  "transcript",
  "mailbox",
] as const;
export const MIRROR_TRANSCRIPT_SEGMENT_KEYS = [
  "id",
  "beeId",
  "ordinal",
  "harness",
  "providerSessionId",
  "fromGeneration",
  "toGeneration",
  "path",
  "handoffId",
  "createdAt",
  "closedAt",
] as const;
export const MIRROR_ACTION_KEYS = [
  "id",
  "beeId",
  "position",
  "clientRef",
  "kind",
  "definitionVersion",
  "executor",
  "title",
  "definition",
  "inputs",
  "resolvedInputs",
  "status",
  "waitingReason",
  "waitingDetail",
  "hold",
  "attempt",
  "dispatch",
  "progress",
  "questionId",
  "result",
  "failure",
  "attempts",
  "controls",
  "createdAt",
  "updatedAt",
  "finishedAt",
] as const;
export const MIRROR_ACTION_DEFINITION_KEYS = ["kind", "version", "executor", "title", "description", "inputs", "outputs", "instruction"] as const;
export const MIRROR_ACTION_DISPATCH_KEYS = [
  "attempt",
  "dispatchedAt",
  "generation",
  "messageId",
  "deliveredAt",
  "deliveredGeneration",
  "operationKey",
  "claimedBy",
  "claimedAt",
  "expectedHead",
  "nudgedAt",
] as const;
export const MIRROR_ACTION_RESULT_KEYS = ["outputs", "receipt", "detail", "reconciled", "attempt", "at"] as const;
export const MIRROR_ACTION_FAILURE_KEYS = ["code", "detail", "retryable", "attempt", "at"] as const;
export const MIRROR_ACTION_HOLD_KEYS = ["reason", "actionId", "actionStatus"] as const;
export const MIRROR_ACTION_CONTROLS_KEYS = ["cancel", "forceCancel", "retry", "forceRetry", "reorder", "complete"] as const;
export const MIRROR_ACTION_ATTEMPT_KEYS = ["attempt", "dispatchedAt", "generation", "messageId", "deliveredAt", "claimedBy", "operationKey", "outcome", "finishedAt"] as const;
export const MIRROR_ACTION_QUEUE_KEYS = ["beeId", "paused", "pausedAt", "activeActionId", "counts", "createdAt", "updatedAt"] as const;

/** Full authoritative replacement view; upsert by operation.id. */
export const MIRROR_THREAD_OPERATION_AUDIT_KINDS = ["thread_operation.put"] as const;
export const MIRROR_THREAD_OPERATION_KEYS = ["id", "kind", "sourceBeeId", "sourceProviderSessionId", "successorBeeId", "successorProviderSessionId", "commandId", "continuationMessageId", "phase", "transcriptReady", "compacted", "attempt", "createdAt", "updatedAt", "failure"] as const;

export type QuestionDismissedEvent = {
  questionId: string;
  dismissedAt: number;
  dismissedBy: "rpc";
  dismissalMessageId: number;
};

export interface QuestionWithdrawnEvent {
  questionId: string;
  withdrawalReason: string;
  withdrawnAt: number;
}

export const MIRROR_PHONE_OPTIONAL_BEE_KEYS = ["phoneOperationOrigin"] as const;
export const MIRROR_PHONE_OPTIONAL_MESSAGE_KEYS = ["phoneInput", "renderedBody"] as const;
export const MIRROR_PHONE_OPTIONAL_HISTORY_KEYS = ["phoneOrigin"] as const;
export const MIRROR_PHONE_ORIGIN_KEYS = ["format", "channel", "issuerNodeId", "assigner", "credentialRef", "target", "contentKind", "assurance", "humanApproval", "lane", "parentSources", "rootSources", "ancestry", "ownerStoreId", "admissionId", "targetBeeId", "idempotencyKey", "contentDigest", "ancestryDepth"] as const;
export const MIRROR_PHONE_OPTIONAL_ORIGIN_KEYS = ["omittedSourcesDigest"] as const;
export const MIRROR_PHONE_SOURCE_KEYS = ["ownerStoreId", "admissionId", "contentDigest", "relation"] as const;

export const MIRROR_MULTILINE_OPTIONAL_MESSAGE_KEYS = ["deliveryHold", "deliveryFallback"] as const;
export const MIRROR_MULTILINE_OPTIONAL_HISTORY_KEYS = ["deliveryHold", "deliveryFallback"] as const;

export const MIRROR_BEE_VIEW_OPTIONAL_KEYS = ["deliveryConfirmations", "darkWakeHold", "threadWriterLock", "turnStop", "accountPin", "accountRequired"] as const;
export const MIRROR_CONFIRMATION_OPTIONAL_MESSAGE_KEYS = ["deliveryConfirmation"] as const;
export const MIRROR_CONFIRMATION_OPTIONAL_HISTORY_KEYS = ["deliveryConfirmation"] as const;
export const MIRROR_REPLACEMENT_OPTIONAL_MESSAGE_KEYS = ["queueOrder", "replacesMessageId"] as const;
export const MIRROR_REPLACEMENT_OPTIONAL_HISTORY_KEYS = ["queueOrder", "replacesMessageId"] as const;

export type MirrorBeeTellRow = BeeTellRow;
export type MirrorBeeReactionRow = BeeReactionRow;
export const MIRROR_HUMAN_OUTPUT_AUDIT_KINDS = ["bee.told", "bee.reacted", "bee.human_output_mode_changed"] as const;
export const MIRROR_BEE_TELL_KEYS = ["id", "beeId", "generation", "turnTrigger", "at", "idempotencyKey", "text", "replyTo", "acknowledgedDeliveryRange", "acknowledgedMessageIds", "acknowledgedOverflow"] as const;
export const MIRROR_BEE_REACTION_KEYS = ["id", "beeId", "generation", "turnTrigger", "at", "idempotencyKey", "messageId", "emoji"] as const;
export const MIRROR_HUMAN_FIRST_AUDIT_KINDS = ["mail.human_first.put"] as const;

export const MIRROR_MESSAGE_OPTIONAL_HUMAN_CHAT_KEYS = ["humanChat"] as const;
export interface HumanFirstPolicyEvent {
  policy: import("./types.ts").HumanFirstPolicy;
}

export const MIRROR_MAIL_BATCHING_AUDIT_KINDS = ["mail.batching.put", "mail.batch.put"] as const;
export const MIRROR_MESSAGE_OPTIONAL_BATCHING_KEYS = ["automationKind", "automationRef", "automationReference", "mailBatchId"] as const;
