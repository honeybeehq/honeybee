import { mirrorBeeRow, type PublicBeeRow } from "../../core/src/envRedaction.ts";
import { HumanOutputLedger } from "../../core/src/humanOutput.ts";
import { parseBeeTokenTotals } from "../../core/src/tokenTally.ts";
import { readAccountLease, presentAccountLease, effectiveClaudeAiConnectors } from "../../core/src/accountLease.ts";
/**
 * Read-only SQLite fallback for CLI reads when the daemon is down (spec 04
 * CLI). Contract §3.5: direct store access is read-only — this module opens
 * the database with `readOnly: true` and can never write. Views derive
 * through core's `deriveBeeView` (B8: one read-model function). All output
 * from this path is labeled stale by the CLI.
 */
import { DatabaseSync } from "node:sqlite";
import {
  deriveBeeView,
  threadWriterLockState,
  readDeliveryConfirmations,
  automaticQuotaRecovery,
  type QuotaRecoveryRow,
  type AccountLimitsRow,
  type AccountRow,
  type AuditRow,
  type TemplateRow,
  type TranscriptSegmentObjectRow,
  type ChampionRow,
  type BeeResumeBundleRow,
  type BeeHandoffFailure,
  type BeeHandoffPhase,
  type BeeHandoffStopAt,
  type BeeHandoffView,
  type BeeMoveFailure,
  type BeeMovePhase,
  type BeeMoveView,
  type BeePlacement,
  type BeeRow,
  type BeeView,
  type CellRow,
  type CellState,
  type CommandRow,
  type ExitCause,
  type Flag,
  type MessageRow,
  type QuestionRow,
  type RuntimeRow,
  type RuntimeState,
  type SealRow,
  type TaskRow,
  type TaskStatus,
  type TaskSupplyRow,
  defaultTaskSupply,
} from "../../core/src/index.ts";

type Row = Record<string, unknown>;

function mapBee(r: Row): BeeRow {
  return {
    id: r.id as string,
    name: r.name as string,
    agent: r.agent as string,
    substrate: r.substrate as string,
    cwd: r.cwd as string,
    title: (r.title as string | null) ?? null,
    tags: JSON.parse(r.tags as string) as string[],
    sessionLogPath: (r.session_log_path as string | null) ?? null,
    lifecycle: r.lifecycle as BeeRow["lifecycle"],
    // v57 column; same tolerance.
    kind: (r.kind as BeeRow["kind"] | null | undefined) ?? "agent",
    createdAt: Number(r.created_at),
    archivedAt: r.archived_at == null ? null : Number(r.archived_at),
    lastOutputAt: r.last_output_at == null ? null : Number(r.last_output_at),
    // v3 columns; tolerate a pre-v3 store file read cold (columns absent).
    providerSessionId: (r.provider_session_id as string | null | undefined) ?? null,
    env: JSON.parse((r.env as string | null | undefined) ?? "{}") as Record<string, string>,
    importedFrom: (r.imported_from as string | null | undefined) ?? null,
    spawnFailures: Number((r.spawn_failures as number | null | undefined) ?? 0),
    // v5 column; same tolerance.
    args: r.args == null ? null : (JSON.parse(String(r.args)) as string[]),
    // v6 columns; same tolerance.
    parentId: (r.parent_id as string | null | undefined) ?? null,
    // v21 column; old stores and snapshots are local lineage.
    parentExternal: Number((r.parent_external as number | null | undefined) ?? 0) === 1,
    forkedFrom: (r.forked_from as string | null | undefined) ?? null,
    forkSeed: (r.fork_seed as string | null | undefined) ?? null,
    // v7 column; same tolerance.
    account: (r.account as string | null | undefined) ?? null,
    // v10 column; same tolerance.
    handle: (r.handle as string | null | undefined) ?? null,
    human_ref: (r.human_ref as string | null | undefined) ?? null,
    issuing_namespace: (r.issuing_namespace as string | null | undefined) ?? null,
    placementVersion: Number((r.placement_version as number | null | undefined) ?? 0),
    ...(Number(r.auth_control_fence ?? 0) > 0 ? { authControlFence: Number(r.auth_control_fence) } : {}),
    activeMoveId: (r.active_move_id as string | null | undefined) ?? null,
    cellId: (r.cell_id as string | null | undefined) ?? null,
    // v23 column; same tolerance.
    activeHandoffId: (r.active_handoff_id as string | null | undefined) ?? null,
    lastTurnTrigger: r.last_turn_trigger == null ? null : JSON.parse(String(r.last_turn_trigger)) as BeeRow["lastTurnTrigger"],
    lastHumanOutputAt: r.last_human_output_at == null ? null : Number(r.last_human_output_at),
    lastMessage: (r.last_message as string | null | undefined) ?? null,
    // v63 column; absent while unknown, and on older stores.
    ...readTokenTotals(r.token_totals),
  };
}

function readTokenTotals(raw: unknown): Partial<Pick<PublicBeeRow, "tokens" | "turns" | "lastModel">> {
  if (raw == null) return {};
  try { return parseBeeTokenTotals(JSON.parse(String(raw))) ?? {}; } catch { return {}; }
}

function mapAccountRow(r: Row): ReturnType<typeof presentAccountLease> {
  return presentAccountLease({
    source: r.source as AccountRow["source"],
    ...readAccountLease(r.leased_from, r.source),
    id: r.id as string,
    harness: r.harness as string,
    homePath: r.home_path as string,
    label: r.label as string,
    status: r.status as AccountRow["status"],
    statusReason: (r.status_reason as string | null | undefined) ?? null,
    refreshTokenExpiresAt: r.refresh_token_expires_at == null ? null : Number(r.refresh_token_expires_at),
    penalty: Number(r.penalty),
    weeklyCeiling: r.weekly_ceiling == null ? null : Number(r.weekly_ceiling),
    lastLoginAt: r.last_login_at == null ? null : Number(r.last_login_at),
    exhaustedAt: r.exhausted_at == null ? null : Number(r.exhausted_at),
    pausedBy: r.paused_by == null ? null : (r.paused_by as AccountRow["pausedBy"]),
    pausedOwner: r.paused_owner == null ? null : String(r.paused_owner),
    pausedAt: r.paused_at == null ? null : Number(r.paused_at),
    native: Number((r.native as number | null | undefined) ?? 0) === 1,
    shareId: r.share_id == null ? null : String(r.share_id),
    shareEpoch: r.share_epoch == null ? null : Number(r.share_epoch),
    claudeAiConnectors: effectiveClaudeAiConnectors(r.harness, r.source, r.claude_ai_connectors),
    addedAt: Number(r.added_at),
    updatedAt: Number(r.updated_at),
  });
}

function numOrNull(v: unknown): number | null {
  return v == null ? null : Number(v);
}

function displayWindowsOrEmpty(value: unknown): AccountLimitsRow["displayWindows"] {
  if (typeof value !== "string") return [];
  try {
    const parsed = JSON.parse(value) as unknown;
    return Array.isArray(parsed) ? parsed as AccountLimitsRow["displayWindows"] : [];
  } catch {
    return [];
  }
}

function mapAccountLimitsRow(r: Row): AccountLimitsRow {
  return {
    account: r.account as string,
    fetchedAt: Number(r.fetched_at),
    readable: Number(r.readable) === 1,
    unreadableReason: (r.unreadable_reason as AccountLimitsRow["unreadableReason"]) ?? null,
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

function mapQuestionRow(r: Row): QuestionRow {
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

function mapSealRow(r: Row): SealRow {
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

function mapTaskRow(r: Row): TaskRow {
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

function mapTaskSupplyRow(r: Row): TaskSupplyRow {
  return {
    beeId: r.bee_id as string,
    on: Number(r.enabled) === 1,
    limit: Number(r.feed_limit ?? 5),
    feeds: Number(r.feeds ?? 0),
    paused: Number(r.paused) === 1,
  };
}

function mapRuntime(r: Row): RuntimeRow {
  return {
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

function mapMessage(r: Row): MessageRow {
  return {
    id: Number(r.id),
    ...(r.queue_order == null ? {} : { queueOrder: Number(r.queue_order) }),
    ...(r.replaces_message_id == null ? {} : { replacesMessageId: Number(r.replaces_message_id) }),
    beeId: r.bee_id as string,
    sender: r.sender as string,
    body: r.body as string,
    priority: Number(r.priority),
    // v8: a pre-migration store (daemon not yet upgraded) has no column — read as the default.
    urgency: (r.urgency as MessageRow["urgency"] | undefined) ?? "next",
    enqueuedAt: Number(r.enqueued_at),
    deliveredAt: r.delivered_at == null ? null : Number(r.delivered_at),
    deliveredGeneration: r.delivered_generation == null ? null : Number(r.delivered_generation),
    ...(r.sender_kind == null ? {} : { senderKind: r.sender_kind as MessageRow["senderKind"] }),
  };
}

function mapCommand(r: Row): CommandRow {
  return {
    id: Number(r.id),
    verb: r.verb as CommandRow["verb"],
    beeId: r.bee_id as string,
    args: JSON.parse(r.args as string) as Record<string, unknown>,
    targetGeneration: r.target_generation == null ? null : Number(r.target_generation),
    status: r.status as CommandRow["status"],
    attempts: Number(r.attempts),
    nextAttemptAt: Number(r.next_attempt_at),
    enqueuedAt: Number(r.enqueued_at),
    finishedAt: r.finished_at == null ? null : Number(r.finished_at),
    failureCause: (r.failure_cause as CommandRow["failureCause"]) ?? null,
    idempotencyKey: (r.idempotency_key as string | null) ?? null,
  };
}

function mapTemplateRow(r: Row): TemplateRow {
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

export interface StaleViewResult {
  view: BeeView;
  bee: PublicBeeRow | null;
  runtime: RuntimeRow | null;
  move: BeeMoveView | null;
  cell: CellRow | null;
  handoff: BeeHandoffView | null;
}

export class ReadOnlyStore {
  private readonly db: DatabaseSync;
  private readonly stmts = new Map<string, ReturnType<DatabaseSync["prepare"]>>();

  constructor(storePath: string) {
    this.db = new DatabaseSync(storePath, { readOnly: true });
  }

  close(): void {
    this.stmts.clear();
    try {
      this.db.close();
    } catch {
      // already closed
    }
  }

  /** Cache fixed query plans, never rows; every get/all executes a fresh read. */
  private stmt(sql: string): ReturnType<DatabaseSync["prepare"]> {
    const cached = this.stmts.get(sql);
    if (cached) return cached;
    const statement = this.db.prepare(sql);
    this.stmts.set(sql, statement);
    return statement;
  }

  private mapHumanOutputBee(row: Row): BeeRow {
    const bee = mapBee(row);
    if (!this.tableExists("bee_human_output_state")) return bee;
    return { ...bee, ...new HumanOutputLedger({ prepare: sql => this.stmt(sql) }, Date.now, () => { throw new Error("Read-only human output ledger"); }).facts(bee.id) };
  }

  getBee(beeId: string): BeeRow | null {
    const row = this.stmt("SELECT * FROM bees WHERE id = ?").get(beeId) as Row | undefined;
    return row ? this.mapHumanOutputBee(row) : null;
  }

  listBees(): BeeRow[] {
    return (this.db.prepare("SELECT * FROM bees ORDER BY id").all() as Row[]).map(row => this.mapHumanOutputBee(row));
  }

  currentRuntime(beeId: string): RuntimeRow | null {
    const row = this
      .stmt("SELECT * FROM runtimes WHERE bee_id = ? ORDER BY generation DESC LIMIT 1")
      .get(beeId) as Row | undefined;
    return row ? mapRuntime(row) : null;
  }

  activeFlags(beeId: string): Flag[] {
    const rows = this
      .stmt("SELECT flag FROM flags WHERE bee_id = ? AND cleared_at IS NULL ORDER BY id")
      .all(beeId) as Row[];
    return rows.map((r) => r.flag as Flag);
  }

  view(beeId: string): StaleViewResult {
    const bee = this.getBee(beeId);
    const runtime = bee ? this.currentRuntime(beeId) : null;
    const facts = this.tableExists("quota_recoveries")
      ? this.stmt("SELECT flag, detail, NULL AS recovery, id AS order_id, 0 AS source_order FROM flags WHERE bee_id = ? AND cleared_at IS NULL UNION ALL SELECT NULL AS flag, NULL AS detail, payload AS recovery, 0 AS order_id, 1 AS source_order FROM quota_recoveries AS recovery WHERE recovery.bee_id = ? AND recovery.state IN ('waiting','rotating') AND NOT EXISTS (SELECT 1 FROM runtimes WHERE bee_id = recovery.bee_id AND generation >= json_extract(recovery.payload, '$.sourceGeneration') AND exit_cause = 'stopped_by_user') ORDER BY source_order, order_id").all(beeId, beeId) as Row[]
      : this.stmt("SELECT flag, detail, NULL AS recovery FROM flags WHERE bee_id = ? AND cleared_at IS NULL ORDER BY id").all(beeId) as Row[];
    const recoveries = facts.filter(row => row.recovery !== null).map(row => ({ trigger: "provider_limit", ...JSON.parse(String(row.recovery)) }) as QuotaRecoveryRow);
    return {
      view: deriveBeeView(
        beeId,
        bee,
        runtime,
        bee ? facts.filter(row => row.flag !== null).map(row => row.flag as Flag) : [],
        { threadWriterLock: facts.map(row => row.flag === null ? null : threadWriterLockState({ flag: String(row.flag), detail: typeof row.detail === "string" ? row.detail : null })).find(state => state !== null) ?? null, runtimeStartHeld: facts.some(row => row.flag === "resource_blocked" && typeof row.detail === "string" && row.detail.startsWith("runtime_start_held:")), automaticQuotaRecovery: automaticQuotaRecovery(bee, runtime, recoveries), deliveryConfirmations: readDeliveryConfirmations({ prepare: sql => this.stmt(sql) }, beeId, runtime?.generation ?? null) },
      ),
      bee: mirrorBeeRow(bee),
      runtime,
      move: this.latestMoveView(beeId),
      cell: bee?.cellId ? this.getCell(bee.cellId) : null,
      handoff: this.latestHandoffView(beeId),
    };
  }

  list(lifecycle: string | null): StaleViewResult[] {
    return this.listBees()
      .filter((b) => lifecycle == null || b.lifecycle === lifecycle)
      .map((b) => this.view(b.id));
  }

  mailbox(beeId: string): MessageRow[] {
    const confirmations = new Map(readDeliveryConfirmations({ prepare: sql => this.stmt(sql) }, beeId, this.currentRuntime(beeId)?.generation ?? null).map(row => [row.messageId, row]));
    return (this.db.prepare("SELECT * FROM mailbox WHERE bee_id = ? ORDER BY id").all(beeId) as Row[]).map(
      row => {
        const message = mapMessage(row);
        const deliveryConfirmation = confirmations.get(message.id);
        return deliveryConfirmation ? { ...message, deliveryConfirmation } : message;
      },
    ).sort((a, b) => (a.queueOrder ?? a.id) - (b.queueOrder ?? b.id) || a.id - b.id);
  }

  listTemplates(): TemplateRow[] {
    return (this.db.prepare("SELECT * FROM templates ORDER BY id").all() as Row[]).map(mapTemplateRow);
  }

  listBeeResumeBundles(beeId: string): BeeResumeBundleRow[] {
    if (!this.hasTable("bee_resume_bundles")) return [];
    return (this.db.prepare("SELECT * FROM bee_resume_bundles WHERE bee_id = ? ORDER BY closed_at DESC, id DESC").all(beeId) as Row[]).map((r) => ({
      id: r.id as string, beeId: r.bee_id as string, generation: Number(r.generation), harness: r.harness as string, providerSessionId: r.provider_session_id as string, cwd: r.cwd as string,
      stateKey: (r.state_key as string | null) ?? null, scope: (r.scope as string | null) ?? null, ref: r.ref as string, digest: r.digest as string, keyId: String(r.key_id ?? ""), bytes: Number(r.bytes), size: Number(r.size), files: Number(r.files), closedAt: Number(r.closed_at), epoch: Number(r.epoch ?? 0),
    }));
  }

  listChampions(): ChampionRow[] {
    if (!this.hasTable("champions")) return [];
    return (this.db.prepare("SELECT * FROM champions ORDER BY id").all() as Row[]).map((r) => ({
      id: r.id as string, name: r.name as string, agent: r.agent as string, home: r.home as string,
      templateId: (r.template_id as string | null) ?? null, model: (r.model as string | null) ?? null, effort: (r.effort as string | null) ?? null,
      currentBeeId: (r.current_bee_id as string | null) ?? null, createdAt: Number(r.created_at), updatedAt: Number(r.updated_at),
      archivedAt: r.archived_at == null ? null : Number(r.archived_at), epoch: Number(r.epoch ?? 0), fencedAt: r.fenced_at == null ? null : Number(r.fenced_at),
    }));
  }

  listTranscriptSegmentObjects(beeId: string): TranscriptSegmentObjectRow[] {
    if (!this.hasTable("transcript_segment_objects")) return [];
    return (this.db.prepare("SELECT * FROM transcript_segment_objects WHERE bee_id = ? ORDER BY ordinal").all(beeId) as Row[]).map((r) => ({
      id: r.id as string, beeId: r.bee_id as string, ordinal: Number(r.ordinal), firstLine: Number(r.first_line), lastLine: Number(r.last_line),
      byteStart: Number(r.byte_start), byteEnd: Number(r.byte_end), harness: r.harness as string, rawRef: r.raw_ref as string, rawSize: Number(r.raw_size), rawBytes: Number(r.raw_bytes),
      projectedRef: r.projected_ref as string, projectedSize: Number(r.projected_size), projectedBytes: Number(r.projected_bytes), projectionVersion: Number(r.projection_version),
      digest: r.digest as string, closedAt: Number(r.closed_at), epoch: (r.epoch as string | null) ?? null, path: r.path as string, logSegmentId: (r.log_segment_id as string | null) ?? null,
    }));
  }

  private hasTable(name: string): boolean {
    return this.db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(name) !== undefined;
  }

  commands(beeId: string): CommandRow[] {
    return (this.db.prepare("SELECT * FROM commands WHERE bee_id = ? ORDER BY id").all(beeId) as Row[]).map(
      mapCommand,
    );
  }

  /** v6 — tolerate a pre-v6 store file (no table): empty. */
  private tableExists(name: string): boolean {
    const row = this.stmt("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?").get(name);
    return row !== undefined;
  }

  private getCell(cellId: string): CellRow | null {
    if (!this.tableExists("cells")) return null;
    const r = this.stmt("SELECT * FROM cells WHERE id = ?").get(cellId) as Row | undefined;
    if (!r) return null;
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
      holdDetail: r.hold_detail == null ? null : (JSON.parse(String(r.hold_detail)) as CellRow["holdDetail"]),
    };
  }

  /** v23 — tolerate a pre-v23 store file (no table): null. */
  private latestHandoffView(beeId: string): BeeHandoffView | null {
    if (!this.tableExists("bee_handoffs")) return null;
    const r = this
      .stmt("SELECT * FROM bee_handoffs WHERE bee_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 1")
      .get(beeId) as Row | undefined;
    if (!r) return null;
    const args = (v: unknown): string[] | null => (v == null ? null : (JSON.parse(String(v)) as string[]));
    return {
      id: r.id as string,
      beeId: r.bee_id as string,
      phase: r.phase as BeeHandoffPhase,
      sourceGeneration: Number(r.source_generation),
      targetGeneration: r.target_generation == null ? null : Number(r.target_generation),
      from: {
        agent: r.from_agent as string,
        args: args(r.from_args),
        account: (r.from_account as string | null) ?? null,
        providerSessionId: (r.from_provider_session_id as string | null) ?? null,
        segmentId: r.from_segment_id as string,
      },
      to: {
        agent: r.to_agent as string,
        args: args(r.to_args),
        account: (r.to_account as string | null) ?? null,
        segmentId: (r.to_segment_id as string | null) ?? null,
      },
      instruction: (r.instruction as string | null) ?? null,
      stopAt: r.stop_at as BeeHandoffStopAt,
      seedMessageId: r.seed_message_id == null ? null : Number(r.seed_message_id),
      context: r.context_json == null ? null : (JSON.parse(String(r.context_json)) as BeeHandoffView["context"]),
      failure: r.failure_json == null ? null : (JSON.parse(String(r.failure_json)) as BeeHandoffFailure),
      createdAt: Number(r.created_at),
      updatedAt: Number(r.updated_at),
    };
  }

  private latestMoveView(beeId: string): BeeMoveView | null {
    if (!this.tableExists("bee_moves")) return null;
    const r = this
      .stmt("SELECT * FROM bee_moves WHERE bee_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 1")
      .get(beeId) as Row | undefined;
    if (!r) return null;
    const placementVersion = Number(r.placement_version);
    const fromSubstrate = r.from_substrate as BeePlacement["substrate"];
    const toSubstrate = r.to_substrate as BeePlacement["substrate"];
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
        cwd: r.from_cwd as string,
      },
      to: {
        version: placementVersion,
        mode: toSubstrate === "hsr" ? "checkout" : "cell",
        substrate: toSubstrate,
        cwd: r.to_cwd as string,
      },
      retainedCellId: r.retained_cell_id as string,
      failure,
    };
  }

  children(beeId: string): StaleViewResult[] {
    return this.listBees()
      .filter((b) => b.parentId === beeId && !b.parentExternal)
      .map((b) => this.view(b.id));
  }

  questions(filter: { beeId?: string; open?: boolean } = {}): QuestionRow[] {
    if (!this.tableExists("questions")) return [];
    return (this.db.prepare("SELECT * FROM questions ORDER BY asked_at, rowid").all() as Row[])
      .map(mapQuestionRow)
      .filter((q) => (filter.beeId === undefined || q.beeId === filter.beeId) && (filter.open === undefined || (q.status === "open") === filter.open));
  }

  seals(filter: { beeId?: string } = {}): SealRow[] {
    if (!this.tableExists("seals")) return [];
    return (this.db.prepare("SELECT * FROM seals ORDER BY created_at, rowid").all() as Row[])
      .map(mapSealRow)
      .filter((sl) => filter.beeId === undefined || sl.beeId === filter.beeId);
  }

  seal(id: string): SealRow | null {
    if (!this.tableExists("seals")) return null;
    const row = this.db.prepare("SELECT * FROM seals WHERE id = ?").get(id) as Row | undefined;
    return row ? mapSealRow(row) : null;
  }

  /** v7 — tolerate a pre-v7 store file (no table): empty. */
  accounts(harness?: string): ReturnType<typeof presentAccountLease>[] {
    if (!this.tableExists("accounts")) return [];
    return (this.db.prepare("SELECT * FROM accounts ORDER BY added_at, id").all() as Row[])
      .map(mapAccountRow)
      .filter((a) => harness === undefined || a.harness === harness);
  }

  accountLimits(): AccountLimitsRow[] {
    if (!this.tableExists("account_limits")) return [];
    return (this.db.prepare("SELECT * FROM account_limits ORDER BY account").all() as Row[]).map(mapAccountLimitsRow);
  }

  /** v11 — tolerate a pre-v11 store file (no table): empty. */
  tasks(filter: { list?: string; statuses?: TaskStatus[] } = {}): TaskRow[] {
    if (!this.tableExists("tasks")) return [];
    return (this.db.prepare("SELECT * FROM tasks ORDER BY sort_order, id").all() as Row[])
      .map(mapTaskRow)
      .filter(
        (t) =>
          (filter.list === undefined || t.list === filter.list) &&
          (filter.statuses === undefined || filter.statuses.includes(t.status)),
      );
  }

  task(id: string): TaskRow | null {
    if (!this.tableExists("tasks")) return null;
    const row = this.db.prepare("SELECT * FROM tasks WHERE id = ?").get(id) as Row | undefined;
    return row ? mapTaskRow(row) : null;
  }

  taskSupply(beeId: string): TaskSupplyRow {
    if (!this.tableExists("task_supply")) return defaultTaskSupply(beeId);
    const row = this.db.prepare("SELECT * FROM task_supply WHERE bee_id = ?").get(beeId) as Row | undefined;
    return row ? mapTaskSupplyRow(row) : defaultTaskSupply(beeId);
  }

  taskLists(): Array<{ id: string; total: number }> {
    if (!this.tableExists("tasks")) return [];
    return (this.db.prepare("SELECT list AS id, COUNT(*) AS total FROM tasks GROUP BY list ORDER BY list").all() as Row[]).map(
      (r) => ({ id: String(r.id), total: Number(r.total) }),
    );
  }

  /** Audit-log tail (`hive v2 events` stale fallback): rows with seq > afterSeq, oldest first. */
  auditRows(afterSeq = 0, beeId?: string): AuditRow[] {
    const rows = this.db
      .prepare("SELECT * FROM audit WHERE seq > ? ORDER BY seq")
      .all(afterSeq) as Row[];
    return rows
      .map((r) => ({
        seq: Number(r.seq),
        ts: Number(r.ts),
        kind: r.kind as string,
        beeId: (r.bee_id as string | null) ?? null,
        payload: JSON.parse(r.payload as string) as Record<string, unknown>,
      }))
      .filter((r) => beeId === undefined || r.beeId === beeId)
      .map(row => {
        if (!row.kind.startsWith("mail.confirmation_")) return row;
        const payload = { ...row.payload };
        for (const key of ["wireLine", "digest", "host", "priorDigest"]) delete payload[key];
        for (const key of ["row", "prior"]) {
          const value = payload[key];
          if (value && typeof value === "object" && !Array.isArray(value)) {
            const { wireLine, digest, host, ...visible } = value as Record<string, unknown>;
            payload[key] = visible;
          }
        }
        return { ...row, payload };
      });
  }
}
