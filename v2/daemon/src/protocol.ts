import type { PublicBeeRow } from "../../core/src/envRedaction.ts";
export type { BeeTellParams, BeeTellResult, BeeReactParams, BeeReactResult, SetHumanOutputModeParams, SetHumanOutputModeResult } from "../../core/src/humanOutputTypes.ts";
import { honeybeeBuildIdentity, type BuildIdentity } from "../../core/src/release/buildIdentity.ts";
export type { ReconnectToolsResult, ReconnectToolsReceipt, ReconnectToolsError } from "../../core/src/reconnectTools.ts";
import type { ThreadOperationView } from "../../core/src/threadOperation.ts";
/**
 * The v2 RPC surface (spec 04 "RPC surface") — shared by the daemon's server
 * (rpc.ts) and the thin CLI client (v2/cli/src/client.ts).
 *
 * Transport: unix domain socket, jsonl frames (one json object per line).
 * Versioned hello, negotiated once: the server writes `{"protocol":"v2/1"}`
 * on connect; the client's FIRST frame must be `{"protocol":"v2/1"}`. A
 * mismatch is answered with a `protocol_mismatch` error and the connection is
 * closed. No capability sniffing.
 *
 * Requests:  {id, verb, params?}
 * Responses: {id, ok:true, result} | {id, ok:false, error:{code, message}}
 * Watch push frames (no id):
 *   {type:"delta", baseSeq, seq, events:[AuditRow…]}  — contiguous: baseSeq
 *     always equals the seq the client last held; anything else IS a gap.
 *   {type:"gap", seq} — the server bounded the batch (or restarted) and the
 *     client must refetch the snapshot (fail-closed cursor).
 */
import type {
  AccountStatus,
  AccountLeaseEnrolment,
  GatewayRow,
  SkillTreeRow,
  RuntimeJournalEntry,
  RuntimeHandover,
  RuntimeHandoverMissing,
  AuthInterruptionRow,
  ActionDefinition,
  ActionQueueView,
  ActionStatus,
  ActionView,
  AuditRow,
  BeeHandoffSeed,
  BeeHandoffStopAt,
  BeeHandoffView,
  BeeHandoffWake,
  BeeMoveView,
  BeeRow,
  CellHoldDetail,
  CellOpStatus,
  CellRow,
  CellState,
  Lifecycle,
  RuntimeState,
  LocalRepoIdentity,
  CredentialHealth,
  ExecutableResolutionSource,
  LoginFlowRow,
  MailHistoryLifecycle as CoreMailHistoryLifecycle,
  MailHistoryMessage as CoreMailHistoryMessage,
  MailHistoryParams as CoreMailHistoryParams,
  MailHistoryResult as CoreMailHistoryResult,
  MailPendingParams as CoreMailPendingParams,
  MailPendingResult as CoreMailPendingResult,
  MirrorAccountLimitsRow,
  MirrorAccountAdmissionRow,
  MirrorAccountRow,
  MirrorLoginFlowRow,
  BeeView,
  CommandRow,
  CommandStatus,
  LocalConfigImportReport,
  MessageRow,
  NamingUsageSummary,
  MirrorQuestionRow,
  MirrorSealRow,
  MirrorTaskRow,
  MirrorTaskSupplyRow,
  MirrorTemplateRow,
  MirrorChampionRow,
  NodeCapacity,
  TaskTransitionAction,
  TranscriptSegmentCursorRow,
  TranscriptSegmentObjectRow,
  ChampionHomeObjectRow,
  BeeResumeBundleRow,
  BeeEpochRow,
  RuntimeRow,
  TemplatePackage,
  TranscriptSegmentRow,
  Urgency,
} from "../../core/src/index.ts";
import type { BootReport } from "./loops.ts";
import type { ColdWakeHandoffPolicy, ContextPolicyFacts, ContextRole, ContextWindow } from "./contextPolicy.ts";
import type { AccountAdmissionClaim, AccountAllocationContext, AccountAllocationReceipt, AccountNodeActivity, EphemeralCredentialFile } from "./accountsService.ts";

export type { AccountAdmissionClaim, AccountAllocationContext, AccountAllocationReceipt, AccountNodeActivity, EphemeralCredential, EphemeralCredentialFile } from "./accountsService.ts";

export const PROTOCOL = "v2/2";
export const BUILD_IDENTITY = Object.freeze(honeybeeBuildIdentity());
export const DAEMON_VERSION = BUILD_IDENTITY.version;

/**
 * Additive capability tags (2026-08-28). The protocol stays `v2/1`; a client
 * that needs a feature newer than the hello gates on these instead of
 * sniffing verbs. The server hello is `{protocol, capabilities}` (an older
 * client ignores the extra key) and `deployInfo` repeats the list.
 */
export const DAEMON_CAPABILITIES = [
  /**
   * `claude.connectors.v1`: account rows carry `claudeAiConnectors` ('off'|'champions'|'personal'; always
   * 'off' for leased and non-Claude accounts), set by the registered direct local authority with
   * `account.setClaudeAiConnectors {id, scope}`. That authority may also pass `claudeConnectorsAttestation` on `spawn`,
   * `bee.handoff` and `bee.reconfigure` (null revokes on the latter two); `view` reports
   * `view.claudeAiConnectors {allowed, reason, pending}`. Advertised only while local trust is ready.
   */
  "claude.connectors.v1",
  "mirror.local.homes.v1",
  "cell.secret.exec.v1",
  "cell.secret.capture.v1",
  "mail.humanFirst.v1",
  "mail.agentPrincipal.v1",
  "mail.batching.v1",
  "mail.delivery.confirmation.v1",
  "rpc.local_trust.v1",
  "rpc-effect-resolve.v1",
  "bee.tell.v1",
  "bee.react.v1",
  "bee.human_output_mode.v1",
  "question.withdraw.v1",
  "question.dismiss.v1",
  "question.dismissed.v1",
  "bee.human_ref.v1",
  "bee.turn_trigger.v1",
  "turn-trigger.answer.v1",
  "bee.turn_quiet.v1",
  "bee.last_message.v1",
  /** v63: bee rows carry running `tokens`/`turns`/`lastModel` from the transcript projection when known. */
  "bee.token_totals.v1",
  "mail.answer_marker.v1",
  "mail.automation_marker.v1",
  "bee.reconnectTools.v1",
  "thread.operations.v1",
  "thread.handoff.codex.hsr.v1",
  /** Spawn may retain a parent owned outside this node via `{parentId, parentExternal:true}`. */
  "spawn.external_parent.v1",
  "node.capacity.volumes.v1",
  /** Configuration-only onboarding preview/import; never imports harness authentication. */
  "account.config.import.v1",
  /** Typed, tmux-independent account login flows: account.login.* verbs + the login_flows snapshot table. */
  "account.login.flow.v1",
  /** Per-harness executable facts (`node.harnesses`), resolved with the same rule the spawn path uses. */
  "node.harnesses.v1",
  /** `node.harnesses` facts carry `nativeLogin`, computed with the check `account.import` uses. */
  "node.harnesses.native_login.v1",
  "agy.acp.v1",
  "agy.mcp_config.v1",
  "agy.system_prompt.v1",
  "agy.auto_account.v1",
  "agy.turn_stop.v1",
  "agy.account_pin.v1",
  "daemon.instance.v1",
  /**
   * v18 (2026-09-02): honest credentials — mirror account rows (snapshot +
   * `account.put` deltas) carry the derived `credentialHealth`; `account.add
   * {importExisting}` imports from the machine's vendor home or refuses with
   * `no_credentials_to_import`; `status` is never `ok` with `absent`
   * credentials; the `account.verify` verb runs the harness's real probe.
   */
  "account.credential_health.v1",
  /**
   * v19 (2026-09-03, RN7a): the credential-lease mint — `account.lease`
   * returns the refresh-blanked ephemeral credential for one account (the
   * remote-nodes lease plane's mint side; see credential-leases.md), with
   * typed `lease_unsupported` / `lease_unavailable` refusals.
   */
  "account.auth_death_recovery.v1",
  "account.lease.v1",
  "account.limits.observation.v1",
  "account.lease.install.v1",
  "account.lease.enrol.v1",
  "account.lease.enrolled_renewal.v1",
  "account.lease.export.v1",
  "account.lease.fence_forwarding.v1",
  "account.lease.remove_native_guard.v1",
  "account.lease.revoke.v1",
  "account.lease.adopt_explicit.v1",
  "account.credentials.native_backup.v1",
  "account.credentials.pilot.v1",
  "account.credentials.status.v2",
  "account.credentials.authority_instance.v1",
  "account.credentials.muse_authority.v1",
  "account.credentials.handoff.v1",
  "account.credentials.handoff_status.v2",
  "account.credentials.release_peer.v1",
  "account.credentials.retained_recovery.v1",
  /**
   * v35: a dying login is visible. Account rows carry `statusReason` and
   * `refreshTokenExpiresAt`; `account.credentials.status` carries
   * `refreshTokenExpiresAt` and the last refresh `failure`; the terminal
   * phase `login_required` sets the account `auth_needed` and `account.lease`
   * refuses it with `credential_login_required`.
   */
  "account.credentials.login_required.v1",
  "account.agy.v1",
  /** Durable, weighted-fair automatic allocation with hard completion reserve and typed waits. */
  "account.allocation.v1",
  /** Cross-node single-owner acquire/confirm/release claims. */
  "account.allocation.owner.v1",
  /** Authoritative per-node activity for fleet aggregation. */
  "account.allocation.activity.v1",
  /** Earned Codex rate-limit reset discovery and redemption. */
  "account.reset_limits.v1",
  /** Bounded, backward-pageable node-wide mailbox history reconstructed from typed audit events. */
  "mail.history.v1",
  /** Bounded undelivered-only mailbox previews for frequent live indicators. */
  "mail.pending.v1",
  /** Built-in `inbox` agent (alias `stub`): mailbox-only bees, `mailbox {sinceId?, unread?}`, `mail.ack`. */
  "mailbox.only.v1",
  /** Atomic working-state admission and deferred idle restart for model/effort changes. */
  "bee.reconfigure.v1",
  /**
   * `bee.reconfigure` admits working bees: args are recorded at admission and
   * the restart waits for idle. A newer change replaces a queued one.
   */
  "bee.reconfigure.v2",
  /** Same-node Cell→regular checkout move. Remote is typed-refused. */
  "cell.move.local.v1",
  /** Sandboxed retained-Cell exec keyed by Cell ID. */
  "cell.retained.exec.v1",
  /**
   * v31 (2026-09-24): Cell disk retention — the `evicted` Cell state,
   * `cell.gc` (plan / apply) and `cell.evict` (one bee's Cell), the daily
   * pass, and the `cell.evicted` audit kind. An evicted bee keeps its row,
   * transcript and cwd; its next runtime re-provisions the Cell in place.
   */
  "cell.retention.v1",
  "cell.retention.trim.v1",
  "cell.retention.pressure.v1",
  "cell.park.v1",
  /**
   * Cell work bundles: a dirty idle Cell is evicted after its work (unlanded
   * commits, tracked modifications, untracked files git does not ignore) is
   * saved as a verified local bundle under `<data-dir>/cell-work/` and
   * restored on revive; `work_*` hold reasons; `cell.keep.remove`.
   */
  "cell.work.v1",
  "node.capacity.v1",
  "transcript.segments.v1",
  "transcript.segments.v2",
  "champions.v1",
  /**
   * v58 (M-H5): the Champion bee kind is complete and always on. Bee rows carry
   * `kind` (`agent` | `champion`); `champion.export` hands out the quiet home as
   * a bundle (`homeBytes`) with the identity and its template; `champion.start`
   * takes `homeBytes` beside `homeRef` + `epoch` so a handover needs no shared
   * object store between executors. The `champions.enabled` / `homeSync` config
   * flags are gone: the verbs work and homes bundle on every node.
   */
  "champions.v2",
  "bee.resume_bundle.v1",
  /**
   * v23 (2026-09-13): durable session handoff — `bee.handoff` /
   * `bee.handoff.get`, the `handoff` mirror-row key, the `beeHandoffs` +
   * `transcriptSegments` snapshot tables and their audit kinds. Same-family
   * context resets and cross-family model changes (Codex → Claude) keep the
   * bee identity, mailbox, Cell and history; only execution ownership moves.
   */
  "bee.handoff.v1",
  /**
   * v65: `bee.handoff` accepts `wake: 'now' | 'on_mail'`, `seed: 'extractive' | 'none'`,
   * and `target.env` (string values set, null removes); `bee.reconfigure` accepts `force: true`
   * to restart a live runtime at idle without changing args or env.
   */
  "bee.handoff.options.v1",
  "bee.reconfigure.force.v1",
  /**
   * 2026-12-15 (no core schema change): `cell.spawnTimes` reads per-phase Cell
   * spawn spans from the daemon's telemetry database, with this node's
   * machine class. See `CellSpawnTimesResult`.
   */
  "cell.spawn_times.v1",
  /**
   * v24 (2026-09-16): durable per-bee action queue — `action.*` verbs, the
   * `actions` + `actionQueues` snapshot tables and their `action.put` /
   * `action_queue.put` deltas, the authenticated `action.report` path and
   * the external-executor `action.claim` path. See
   * docs/design/action-queue-contract.md.
   */
  "bee.actions.v1",
  /**
   * 2026-09-23 (no schema change): `action.complete` (the operator settles an
   * open agent action as succeeded; `controls.complete`) and the one
   * reminder mail for an unreported agent attempt (`dispatch.nudgedAt`;
   * mail origin `action.dispatch`, body marker `[Hive action] Reminder`). See docs/design/action-queue-contract.md.
   */
  "bee.actions.complete.v1",
  /**
   * v33: a turn cut off by an authentication failure continues on its own
   * once the account's credential is validated on this node — the
   * `authInterruptions` audit kind `auth_interruption.put`, mail origin
   * `auth.resume` (sender `hive:auth-resume` for the continue message),
   * `account.credentialsRestored` and `account.interruptions`.
   */
  "account.auth_resume.v1",
  "account.quota_recovery.v2",
  "account.pause.owner.v1",
  /**
   * 2026-10 (no schema change): a centrally managed Claude account logs in
   * in place — `account.login.start/submit/retry` run while central
   * credentials are enabled, in any phase but enrolling/disabling, without
   * stopping sessions. The authority takes the new grant only for the same
   * Anthropic account unless `replaceAccount: true`; refusals are the flow
   * error codes `different_account` / `identity_unverified` /
   * `credential_unavailable`.
   */
  "account.central_relogin.v1",
  /**
   * 2026-10: `account.lease {minTtlMs}` — a centrally managed Claude account
   * refreshes first when its access token has less than that left (unless
   * issued within `accounts.centralRefreshMinIntervalMs`, default 5 min), and
   * the daemon refreshes such accounts hours before expiry on its own
   * (`accounts.centralRefreshAheadMs`, default 3 h).
   */
  "account.lease.min_ttl.v1",
  /** 2026-10: mirrored accounts carry derived `loginDueAt` (3 days before `refreshTokenExpiresAt`). */
  "account.login_due.v1",
  /**
   * 2026-10: `account.add {native:true}` adds the node's one native account,
   * the machine's own login where the recipe offers one (Muse on macOS:
   * This Mac). Mirrored accounts carry derived `nativeLogin` (plain text, null
   * unless native); a spawn on it carries the same text as `accountReason`.
   */
  "account.native.v1",
  "context.policy.v1",
  "context.policy.roles.v1",
  "context.policy.token_optimisation.v1",
  "bee.tag.apiary_reserved.v1",
  /**
   * 2026-11-04 (additive, no schema change): per-node lease grants for the
   * Apiary lease grid — `account.lease.grant` (the owning node mints one
   * account for one named node with a lease window and returns the complete
   * `account.lease.install` payload) and `account.lease.batch` (grant /
   * install / release items under one idempotency key with per-item
   * results). The audit kind `account.lease.granted` is secret-free.
   */
  "account.lease.grant.v1",
  /**
   * 2026-11-05 (H6, additive): the account row owns its credential share and
   * authority epoch (`shareId`, `shareEpoch`, nullable on mirrored rows);
   * `account.lease.grant` and `account.lease.batch` derive them (their
   * `shareId`/`epoch` params are optional and must agree when given); and
   * `account.import` adopts the machine's own harness login as a native
   * account without touching it. Schema v56.
   */
  "account.share.v1",
  /**
   * 2026-11-05 (H7, additive, schema v57): `gateway.register {url, tokenIssuer?}` —
   * Apiary registers its MCP endpoint; Honeybee stores the row and writes
   * `<storeRoot>/gateways/<name>.json` itself; a spawned bee's native MCP
   * config points at the registered URL. Audit kind `gateway.registered`.
   */
  "gateway.register.v1",
  /**
   * 2026-11-05 (H7, additive): `skills.install {tree}` — one content-hashed
   * skill tree installed into every Honeybee-owned home now and into every
   * home activated later. Audit kind `skills.installed`.
   */
  "skills.install.v1",
  /**
   * 2026-11-05 (D3, additive): `runtime.install {archive, descriptor, signature}`,
   * `runtime.status` and `runtime.prune {keep}` — Honeybee installs a signed
   * release into `<storeRoot>/runtime/<sha>` itself, reports its runtime root and
   * journal, and prunes versions it is not running. Audit kinds
   * `runtime.installed` and `runtime.pruned`.
   * 2026-11-06 (D4, additive): `runtime.activate {sha}` and `runtime.probe {}` —
   * Honeybee swaps itself: census of live runtimes to `meta.handover`, atomic
   * retarget of `runtime/current`, the `runtime/handover.json` marker, the
   * service-manager restart issued by the old daemon, the successor's boot
   * comparison (`boot.handover`), and a probe that reports the handover, a stub
   * canary bee in a fresh Cell and the degraded count. Audit kinds
   * `runtime.activated` and `runtime.rollback`.
   */
  "runtime.update.v1",
  "health.process_cpu.v1",
  "roster.read.v1",
  "health.delivery_held.v1",
  "transcript.segments.v3",
  "roster.read.refs_limit.v1",
  "mail.delivery_id.v1",
  "bee.setEnv.v1",
  /** `account.rename {id, label}` — trimmed, 1..200 characters; changes only the label (emits `account.put`). */
  "account.rename.v1",
  /** `account.lease.remove {ifUnreferenced: true}` — under the lease write lock, refuses `account_referenced` (`details: {beeIds, claimIds: []}`) while any bee of any lifecycle is bound to the leased copy, deleting nothing. */
  "account.lease.remove.ifUnreferenced.v1",
  /** `account.remove` forgets the disabled credential backup only after the account row is removed; an `account_referenced` refusal keeps it. */
  "account.remove.keepsBackupOnRefusal.v1",
  /** `account_referenced` errors carry `details: {beeIds: string[], claimIds: string[]}`. */
  "account.referenced.data.v1",
  /** `bee.swapAccount {whenIdle: true}` — refuses `bee_busy` (`details: {beeId, runtimeState}`), bee untouched, while the current runtime is booting/running (the view's `working`), checked synchronously with the rebind. */
  "bee.swapAccount.whenIdle.v1",
  /**
   * `account.remove` journals the credential-backup forget in the transaction
   * that deletes the row and finishes it after commit (or at boot, keyed by
   * the removed incarnation); a refusal, failed forget or crash keeps the backup.
   */
  "account.remove.journaledBackupForget.v1",
  /**
   * `account_referenced` (account.remove and lease.remove {ifUnreferenced}) also
   * counts: unbound legacy bees using the account home, live generations still
   * running on it (credential-stamped, or retiring after a swap until they
   * exit), in-flight handoffs to it, and live admission claims (`claimIds`).
   */
  "account.references.inflight.v1",
  /**
   * `account.lease.remove {ifUnreferenced}` revokes and retires the grant in
   * the reference-checked transaction BEFORE material cleanup; a later
   * `account.lease.install` of the same share at a lower epoch, or the same
   * epoch without a later expiry, refuses `account_lease_conflict`
   * (`details.reason: "lease_retired"`). Node-local: the authority must stop
   * re-granting itself.
   */
  "account.lease.remove.retiresGrant.v1",
  /** `account.backfill` leaves home matches on a revoked, unknown or mid-write lease unbound (`refused`). */
  "account.backfill.leaseFenced.v1",
  /**
   * `bee.swapAccount {whenIdle}` drains driver observations, re-checks inside
   * the rebind transaction, and also refuses `bee_busy` for an open turn, a
   * written-but-unconfirmed delivery or a pending lifecycle command
   * (`details.reason`); its stop waits for the turn to end (`waitForTurnEnd`).
   */
  "bee.swapAccount.whenIdle.fencedStop.v1",
  /**
   * `exactId: true` on `account.credentials.enable|disable|refresh`,
   * `account.remove` and `account.lease.remove`: `id` must equal an existing
   * account id exactly (never a label or alias), else `account_not_found`;
   * `account.remove` also refuses if the row was replaced mid-call.
   */
  "account.exactId.v1",
  /**
   * `bee.swapAccount {ifAccount: <id> | null}`: unless the bee is bound to
   * exactly that account when the rebind transaction runs, refuse
   * `account_changed` (`details: {beeId, account}`) with the bee untouched.
   */
  "bee.swapAccount.ifAccount.v1",
  /**
   * A keyed `account.remove` replays its receipt (`deduped: true`) after the
   * row is gone, and forgets the credential backup only after the receipt
   * transaction commits; the delete re-reads the account incarnation and lease
   * state inside its transaction.
   */
  "account.remove.receiptReplay.v1",
  /**
   * `bee.swapAccount {whenIdle}`: the retired generation stays `bee_busy`
   * (`details.reason: "stopping"`) from stop dispatch until its exit is
   * observed; its stop fences new turns (mail waits for the next generation);
   * a legacy home-matched source is captured and retired by account.
   */
  "bee.swapAccount.whenIdle.fencedTurns.v1",
  /**
   * `account.lease.remove {ifUnreferenced}` journals its material cleanup in
   * the revoking transaction and resumes it at boot; until it finishes,
   * `account.remove` and `account.lease.install` of that id refuse
   * `lease_unavailable` (`details.reason: "lease_cleanup_pending"`). The
   * retirement floor is kept per share id and only rises.
   */
  "account.lease.remove.cleanupJournal.v1",
  /**
   * `bee.import` holds its account from resolution until the bee and its claim
   * commit together; `account.remove` and `account.lease.remove
   * {ifUnreferenced}` refuse `account_referenced` meanwhile.
   */
  "bee.import.accountHold.v1",
  /**
   * `account.remove {ifNeverSignedIn: true}`: inside the delete transaction,
   * refuse `account_signed_in` (`details: {id, reason: "last_login" |
   * "credential" | "referenced", beeIds?, claimIds?}`) unless the account has
   * no lastLoginAt, no credential and no references. Nothing is removed.
   */
  "account.remove.ifNeverSignedIn.v1",
  /**
   * `ifAddedAt: <addedAt>` on `account.remove`, `account.credentials.enable`
   * and `account.credentials.disable`: unless the row is that incarnation,
   * refuse `account_not_found` (`details: {id, addedAt}`, the row's actual
   * addedAt or null). Checked with the mutation. `account.get` returns
   * `account.addedAt`.
   */
  "account.ifAddedAt.v1",
  /**
   * A launching generation records the credential home it actually runs with
   * (the spawn spec it receives, after agent aliasing and the Cell rewrite; a
   * relative home resolved against its launch cwd; symlinks resolved;
   * version-stamped). A generation adopted with no current record counts for
   * every account with a home variable only while its process is proven to
   * be the launched one (bound identity, or a legacy pid with a matching
   * start time whose argv is that generation's HSR runner); otherwise for none. Until its
   * exit is observed it references that account for `account.remove` and
   * `account.lease.remove {ifUnreferenced}`, whatever bee.env says later; the
   * same live-generation set (bound, stamped, retiring after a swap, or
   * launched on the home) refuses central credential enable/disable.
   */
  "account.references.effectiveHome.v1",
  /**
   * Lease installs and removals of one share run one at a time across local
   * rows: an install's retirement-floor check and its publication never
   * straddle a guarded removal's retirement of that share.
   */
  "account.lease.shareSerialized.v1",
] as const;
export type DaemonCapability = (typeof DAEMON_CAPABILITIES)[number];

/** Initial hello exchanged by client and server; clientLane only downgrades client ingress. */
export interface ClientHelloFrame {
  protocol: string;
  capabilities?: readonly string[];
  clientLane?: "node_relay" | "remote";
}

export interface HelloFrame {
  clientLane?: "node_relay" | "remote";
  identity?: BuildIdentity;
  instance?: { id: string; dataDir: string };
  protocol: string;
  capabilities: readonly DaemonCapability[];
  boot?: DaemonStartingBoot;
}

/** Closed-list, typed errors — never fuzzy (spec 04). */
export const RPC_ERROR_CODES = [
  "human_chat_unauthorized",
  "human_chat_invalid",
  "human_first_unsupported",
  "automation_unauthorized",
  "automation_invalid",
  "batch_frozen",
  "mail_batching_unsupported",
  "store_backup_failed",
  "daemon_starting",
  "rpc_execution_stale", "rpc_execution_busy", "rpc_execution_history_unknown", "rpc_execution_fence_unsupported",
  "rpc_effect_fenced", "rpc_effect_history_unknown", "rpc_effect_resolve_unsupported",
  "socket_mismatch",
  "socket_unreachable",
  "socket_in_use",
  "socket_path_too_long",
  "foreign_daemon_spawn",
  "credential_handoff_fenced",
  "credential_handoff_conflict",
  "credential_handoff_not_found",
  "credential_handoff_unsupported",
  "credential_handoff_unavailable",
  "credential_handoff_expired",
  "credential_handoff_decided",
  "credential_handoff_rejected",
  "credential_handoff_uncertain",
  "credential_handoff_unusable_access",
  "credential_handoff_stale_epoch",
  "account_leased",
  "account_limits_observation_refused",
  "account_lease_native_present",
  "account_lease_remove_unavailable",
  "account_lease_conflict",
  "account_lease_enrol_refused",
  "account_lease_export_refused",
  "account_lease_revoked",
  "native_backup_absent",
  "native_backup_invalid",
  "native_backup_restore_refused",
  "account_adopt_refused",
  "account_adopt_running",
  "account_adopt_central",
  "capability_missing",
  "reconnect_unsupported", "reconnect_not_ready", "reconnect_not_found",
  "doctor_cooldown",
  "delivery_not_held",
  "thread_unsupported", "thread_remote_unsupported", "thread_history_unavailable", "thread_operation_not_found", "thread_not_ready", "thread_busy",
  "bee_not_found",
  "node_stopped",
  "protocol_mismatch",
  "human_output_mode_legacy",
  "human_output_target_invalid",
  "tell_text_invalid",
  "react_emoji_invalid",
  "invalid_request",
  "caller_not_trusted",
  "runtime_refused",
  "confined_spawn_refused",
  "confined_peer_refused",
  "local_peer_credentials_unavailable",
  "local_peer_uid_mismatch",
  "tag_reserved",
  /** Verb-specific refusal: the lifecycle graph forbids the transition. */
  "lifecycle_refused",
  /** Verb-specific refusal: the runtime state forbids the operation. */
  "runtime_refused",
  "resource_blocked",
  "champion_fenced",
  "bee_exists",
  /** Registry refusals (WP6a): missing rows and per-scope name collisions. */
  "template_not_found",
  "name_conflict",
  "template_env_wipe_refused",
  /** A package document failed header/field validation. */
  "invalid_package",
  /** v6 (additive): question / seal lookups. */
  "question_not_found",
  "question_not_owner",
  "question_already_answered",
  "question_withdrawn",
  "question_withdraw_unsupported",
  "question_dismissed",
  "question_dismiss_unsupported",
  "seal_not_found",
  /** v7 (spec 08, additive): account verbs. */
  "account_not_found",
  /** v11: agent task lists. */
  "task_not_found",
  /** The account is paused (explicit spawn / swap / lease onto it refused). */
  "account_paused",
  /** The account's last authentication failed (`status: auth_needed`); no new runtime is placed on it until a login or a readable probe clears it. */
  "account_auth_needed",
  /** The account has no primary credential on this node. */
  "account_credential_missing",
  /** The account's primary credential file is not a usable credential document (empty, truncated, foreign). */
  "account_credential_invalid",
  /** The account's credential is past expiry with no refresh path on this node (a leased copy, or a central chain the daemon cannot rotate). */
  "account_credential_expired",
  "credential_file_damaged",
  /** `account.unpause` by a caller that does not hold the pause (`details.heldBy` names the holder); pass `force` to take it over. */
  "account_pause_owned",
  /** The account's harness differs from the bee's agent (spawn / swap). */
  "harness_mismatch",
  /** `account.remove` (or `account.lease.remove {ifUnreferenced}`) while bees or admission claims still reference the account; `details: {beeIds, claimIds}`. */
  "account_referenced",
  /** `bee.swapAccount {whenIdle: true}` while the bee's current runtime is mid-turn (booting/running); the bee is untouched. */
  "bee_busy",
  /** `bee.swapAccount {ifAccount}` when the bee is no longer bound to that account; the bee is untouched (`details: {beeId, account}`). */
  "account_changed",
  "account_signed_in",
  /** `auto` found no usable account (none registered/credentialed, all paused, or none untried). */
  "account_unavailable",
  "agy_account_required",
  "agy_native_import_refused",
  "agy_native_unsupported",
  /** New automatic work is queued until fresh quota/activity facts expose safe capacity. */
  "account_wait",
  /** A portable allocator-owner claim is absent or unknown. */
  "account_claim_not_found",
  /** A portable allocator-owner claim is expired, mismatched, or already consumed elsewhere. */
  "account_claim_refused",
  /** The reset may have reached Codex; retry only with the same idempotency key. */
  "provider_outcome_uncertain",
  /** The installed provider client lacks the requested capability. */
  "provider_unsupported",
  /** The provider explicitly rejected the request before applying it. */
  "provider_refused",
  /** v16 (account login flows): the flow id is unknown (or belongs to a removed account). */
  "login_flow_not_found",
  /** v16: the verb does not apply in the flow's current phase / the field is not being requested. */
  "login_flow_refused",
  /** v16: the harness has no login recipe or the requested method is not offered (or not remote-capable). */
  "login_method_unsupported",
  /**
   * F2: `account.add` without `importExisting:true` found pre-existing
   * harness credentials at the account's home (or a leftover vault entry) —
   * a fresh account must start logged out; adopting a machine's existing
   * login is an explicit choice, never a default.
   */
  "account_home_populated",
  /**
   * v18: `account.add {importExisting:true}` found nothing to adopt — no
   * primary credential in the account home, the vault entry, or the
   * machine's vendor home (the message lists every path checked). A
   * logged-out account is never created "by import".
   */
  "no_credentials_to_import",
  /** The selected account harness has no configuration-only import recipe. */
  "config_import_unsupported",
  /** The account/source/destination layout makes configuration import unsafe. */
  "config_import_refused",
  /**
   * `bee.swapAccount` (claude): the conversation transcript the destination
   * home must hold for `--resume <seed> --fork-session` was not found in the
   * source home — refused up front rather than crash-looping every wake on
   * "No conversation found with session ID".
   */
  "transcript_unavailable",
  /**
   * v19 (`account.lease`): the harness/account SHAPE cannot hold a lease —
   * no lease strategy (cursor, unmodeled harnesses), an OAuth-only kimi
   * account, an opencode account without a coding-plan provider entry.
   * Durable until the account itself changes.
   */
  "lease_unsupported",
  /**
   * v19 (`account.lease`): leasable in principle but not right now — no/
   * stale credential, the account's refresher is mid-rotation, a codex token
   * rotation failed or left under 15 minutes of TTL. Retryable.
   */
  "lease_unavailable",
  /**
   * v35 (`account.lease`): the provider refused the account's refresh token
   * (central credential phase `login_required`). Not retryable: only a new
   * login on the node that owns the account recovers it.
   */
  "credential_login_required",
  /** v21: Cell→checkout move is local-only; remote is refused before fence/stop. */
  "remote_move_unsupported",
  /** v21: expected.placementVersion / cellId does not match the bee. */
  "stale_placement",
  /** v21: destination is not the same origin (common-dir / object format / HEAD). */
  "repo_mismatch",
  /** v21: bee already has an incomplete move. */
  "move_in_progress",
  /** v21: same idempotency key bound to a different request hash. */
  "idempotency_conflict",
  /** v21: harness cannot continue the same conversation in a new cwd. */
  "continuation_unsupported",
  /** v21: cells registry lookup. */
  "cell_not_found",
  /** v23: bee already has an incomplete handoff (different request). */
  "handoff_in_progress",
  /** v23: expected.generation (or expected.agent) does not match the bee. */
  "stale_generation",
  /** v23: `bee.handoff.get` lookup. */
  "handoff_not_found",
  /** v24: `action.*` lookup. */
  "action_not_found",
  /** v24: the action's status/executor does not permit the control or report (cancel a settled action, retry a running one, …). */
  "action_refused",
  /** v24: `action.reorder` omits/adds queued ids or would point an output reference forward. */
  "action_reorder_invalid",
  /** v24: `action.report` names an attempt older than the current one (late result of a superseded attempt). */
  "action_stale_attempt",
  /** v24: the reporter is not the assigned bee/claimant or presents the wrong attempt token. */
  "action_unauthorized",
  /** v24: `action.enqueue` named a kind/version no definition provides. */
  "action_kind_unknown",
  /** v24: `action.claim` on an attempt already claimed by another executor. */
  "action_claimed",
] as const;
export type RpcErrorCode = (typeof RPC_ERROR_CODES)[number];

export const RPC_VERBS = [
  "mail.humanFirst.set",
  "mail.humanFirst.get",
  "mail.batching.set",
  "mail.batching.get",
  "mail.batch.read",
  "mail.batch.resolve",
  "rpc.execution.coordinator.register", "rpc.execution.claim.compareAndSet", "rpc.execution.execute", "rpc.execution.resolve",
  "rpc.effect.resolve",
  "rpc.effect.status",
  "rpc.localTrust.challenge",
  "rpc.localTrust.register",
  "humanRef.status", "humanRef.enroll", "humanRef.registry.status", "humanRef.registry.init", "humanRef.registry.reserve",
  "bee.reconnectTools", "bee.reconnectTools.get",
  "thread.fork", "thread.handoff", "thread.operation.get", "thread.operation.retry", "thread.transcript", "thread.capabilities",
  // the seven mutations — thin wrappers over store + queue
  "spawn",
  "send",
  "mail.cancel",
  "mail.delivery.resend_anyway",
  "mail.delivery.drop",
  "mail.expedite",
  "mail.ack",
  "stop",
  "revive",
  "archive",
  "unarchive",
  "delete",
  // reads
  "view",
  "list",
  "mailbox",
  "mail.history",
  "mail.pending",
  "commands",
  "deployInfo",
  "health",
  "doctor.integrity",
  // F8 (additive read): per-harness executable facts — present/path/source/
  // version — resolved with the SAME rule the spawn path uses, so probe
  // truth equals spawn truth.
  "node.harnesses",
  // CLI-alignment (additive read): tail of the audit log for `hive v2 events`
  "audit.tail",
  "transcript.segments",
  "champion.put",
  "champion.get",
  "champion.list",
  "champion.start",
  "champion.archive",
  "champion.delete",
  "champion.fence",
  "champion.export",
  "bee.resumeBundles",
  "bee.import",
  "bee.fence",
  // watch
  "watch",
  "snapshot",
  "mirror.local.snapshot",
  "mirror.local.watch",
  // templates + packages (WP6a, spec 06 §1.4.1)
  "template.list",
  "template.get",
  "template.put",
  "template.delete",
  "template.export",
  "template.import",
  "packages.importLocalConfig",
  // schema v5: replace a bee's per-bee spawn args (takes effect on the next runtime)
  "bee.setArgs",
  "bee.setEnv",
  "bee.reconfigure",
  // WP6 §5 cell exit path (spec 05 points 4 + 6): the WP5 driver primitives as verbs
  "cell.capture",
  "cell.remove",
  "bee.move",
  "bee.move.get",
  "cell.exec",
  "cell.execSecret",
  "cell.execSecret.cancel",
  "cell.retained.remove",
  // v31: Cell disk retention (plan/apply a pass; evict one bee's Cell).
  "cell.gc",
  "cell.evict",
  "cell.park",
  "cell.keep.remove",
  "cell.work.verify",
  "cell.work.rewrite",
  "cell.spawnTimes",
  // v23: durable session handoff (same-family reset / cross-family change).
  "bee.handoff",
  "bee.handoff.get",
  // v6 pre-flip verb set (additive to v2/1): rename, tag, interrupt, fork,
  // parenting read, questions, seals. `spawn` also takes `parentId?`.
  "bee.rename",
  "bee.tag",
  "bee.interrupt",
  "bee.fork",
  "bee.children",
  "bee.tell",
  "bee.react",
  "bee.setHumanOutputMode",
  "question.ask",
  "question.answer",
  "question.withdraw",
  "question.dismiss",
  "question.list",
  "seal.create",
  "seal.list",
  "seal.get",
  // v7 (spec 08 CORE, additive to v2/1): accounts + auth. `spawn` also takes
  // `account?` ('auto' default → the calibrated selector; 'rr' → registration-
  // order round robin; explicit id; null = unbound).
  "account.list",
  "account.get",
  "account.add",
  "account.import",
  "account.config.preview",
  "account.config.import",
  "account.remove",
  "account.rename",
  "account.pause",
  "account.unpause",
  "account.setPenalty",
  "account.setWeeklyCeiling",
  "account.setClaudeAiConnectors",
  "account.login",
  // v16 (2026-08-28, additive): typed, tmux-independent login flows. `account.login`
  // stays as the alias of `account.login.start` for the CLI edge.
  "account.login.start",
  "account.login.get",
  "account.login.selectMethod",
  "account.login.submit",
  "account.login.retry",
  "account.login.cancel",
  "account.capture",
  // v33 (capability account.auth_resume.v1): a credential installed outside the daemon works again.
  "account.credentialsRestored",
  "account.interruptions",
  "account.credentials.export",
  "account.credentials.adoptPrepare",
  "account.credentials.exportPrepare",
  "account.credentials.exportCommit",
  "account.credentials.adopt",
  "account.credentials.adoptAbort",
  "account.credentials.exportAbort",
  "account.credentials.exportConfirm",
  "account.credentials.exportSettle",
  "account.credentials.standDown",
  "account.credentials.handoffStatus",
  "account.credentials.handoffKeyRotate",
  "account.credentials.handoffIdentitySet",
  "account.credentials.standDownReceipt",
  "account.credentials.operatorTakeover",
  "account.credentials.operatorTakeoverApply",
  "account.credentials.operatorTakeoverComplete",
  "account.credentials.operatorTakeoverCancel",
  "account.credentials.releasePeer",
  "account.credentials.status",
  "account.credentials.nativeBackup",
  "account.credentials.restoreNative",
  "account.credentials.enable",
  "account.credentials.refresh",
  "account.credentials.disable",
  "store.backup",
  "runtime.install",
  "runtime.status",
  "runtime.prune",
  "runtime.activate",
  "runtime.probe",
  // v18 (additive): run the harness's real credential probe on demand.
  "account.verify",
  "account.pin.list",
  "account.pin.set",
  "account.pin.clear",
  "account.limits",
  "account.limits.observe",
  "account.limits.observation",
  "account.limits.observation.discard",
  "account.resetLimits",
  "account.importRegistry",
  "account.backfill",
  // v19 (RN7a, additive): mint the refresh-blanked credential lease for one
  // account (the remote-nodes lease plane; capability account.lease.v1).
  "account.lease",
  "account.lease.install",
  "account.lease.export",
  "account.lease.remove",
  "account.lease.grant",
  "account.lease.batch",
  "gateway.register",
  "skills.install",
  "account.admission.acquire",
  "account.admission.confirm",
  "account.admission.release",
  "account.activity",
  "bee.swapAccount",
  "quota.recovery.wait",
  // Auto-titler node config (additive): `config.get` is a read; `config.patch`
  // writes `naming` in the node's config.json.
  "config.get",
  "config.patch",
  "contextPolicy.get",
  "contextPolicy.set",
  // v14 operational telemetry (read-only): all-time automatic-naming spend.
  "naming.usage",
  // v11: agent task lists (mailbox is the delivery path).
  "task.add",
  "task.list",
  "task.get",
  "task.transition",
  "task.claim",
  "task.move",
  "task.edit",
  "task.lists",
  "task.supply.get",
  "task.supply.set",
  // v24: durable per-bee action queue (capability bee.actions.v1).
  "action.enqueue",
  "action.get",
  "action.list",
  "action.definitions",
  "action.cancel",
  "action.reorder",
  "action.retry",
  // bee.actions.complete.v1: operator completion of an open agent action (capability bee.actions.complete.v1).
  "action.complete",
  "action.queue.get",
  "action.queue.pause",
  "action.queue.resume",
  "action.report",
  "action.claim",
] as const;
export type RpcVerb = (typeof RPC_VERBS)[number];

/** Service assertion, accepted only on a registered direct-local RPC connection. */
export interface SecretExecutionContext {
  nodeId: string;
  beeId: string;
  cellId: string;
  executionId: string;
  argvDigest: string;
  expiresAt: number;
  env?: Record<string, string>;
  outputCapture?: { name: string; maxBytes: number; leaseId: string; expiresAt: number };
}

export interface RpcRequestContext {
  secretExecution?: SecretExecutionContext;
  humanChat?: import("../../core/src/types.ts").HumanChatAdmission;
  sessionPrincipal?: { beeId: string };
  phoneOrigin?: import("../../core/src/phoneOrigin.ts").PhoneOriginRequest;
  phoneLane?: "envelope-v1" | "interim-v1";
}

export interface RpcRequest {
  id: number;
  verb: RpcVerb;
  context?: RpcRequestContext;
  params?: Record<string, unknown>;
}

export interface RpcErrorShape {
  code: RpcErrorCode;
  message: string;
  /** Bounded, secret-free structured refusal facts (currently account allocation waits). */
  details?: Record<string, unknown>;
}

export type RpcResponse =
  | { id: number; ok: true; result: unknown }
  | { id: number; ok: false; error: RpcErrorShape };

export type WatchFrame =
  | { type: "delta"; baseSeq: number; seq: number; events: AuditRow[] }
  | { type: "gap"; seq: number };

// ---------------------------------------------------------------------------
// Result shapes
// ---------------------------------------------------------------------------

/**
 * One-key idempotency (spec 06 §4.2): every mutation verb accepts an optional
 * caller-supplied `idempotencyKey` param. A key already seen answers with the
 * ORIGINAL recorded result plus these replay markers instead of executing
 * again — `deduped: true`, and (for command-backed mutations) `status` = the
 * original command's CURRENT status, so a replay after settle returns the
 * settled outcome, not a new command. Fresh executions omit both fields.
 */
export interface DedupMarkers {
  deduped?: boolean;
  status?: CommandStatus;
}

/**
 * `gateway.register {name?, url, tokenIssuer?, idempotencyKey?}` (capability
 * `gateway.register.v1`) — the registered local Apiary authority on a direct
 * Unix socket registers its MCP endpoint (streamable HTTP; target.md W4).
 * `name` defaults to `apiary`. Honeybee owns the row and writes
 * `<storeRoot>/gateways/<name>.json` from it, at register and at every boot;
 * every home activated from then on seeds `{type: "http", url}` (claude, pi),
 * `url = …` (codex, grok config.toml) or `{type: "remote", url}` (opencode)
 * for that name. `tokenIssuer` is stored and echoed in the file; the per-bee
 * token contract is C6's, so nothing here mints or forwards a token.
 * Refusals: `caller_not_trusted`, `confined_peer_refused`, `invalid_request`
 * (`details.reason`: `name` | `url` | `token_issuer`).
 */
export interface GatewayRegisterParams {
  name?: string;
  url: string;
  tokenIssuer?: string | null;
  idempotencyKey?: string;
}

export interface GatewayRegisterResult extends DedupMarkers {
  gateway: GatewayRow;
  /** The file Honeybee wrote for this registration. */
  file: string;
  /** False when the row already said the same thing (the file is still rewritten). */
  changed: boolean;
  replaced: { url: string; tokenIssuer: string | null } | null;
}

/** One file of a skill tree on the wire; `content` is base64 and must hash to `sha256`. */
export interface SkillTreeEntry {
  path: string;
  sha256: string;
  size: number;
  executable?: boolean;
  content: string;
}

/**
 * `skills.install {tree: {digest, entries}, idempotencyKey?}` (capability
 * `skills.install.v1`) — the registered local Apiary authority installs one
 * content-hashed skill tree. `digest` is sha256 over the entries sorted by
 * path, one line each `<sha256> <x|-> <path>`; a mismatch anywhere is
 * `invalid_request` with `details.reason` (`digest` | `sha256` | `size` |
 * `path` | `content` | `entries` | `bytes`) and `details.index`. The node
 * keeps its own copy under `<dataDir>/skills/<digest>/`, writes the tree into
 * the directory each account's harness reads skills from (the recipe's
 * `skillsDir` under the home: `<home>/skills/` for most harnesses,
 * `<home>/muse/skills/` for Muse, whose home is its XDG_CONFIG_HOME,
 * `<home>/.gemini/config/skills/` for agy, whose HOME is the account home) of every
 * Honeybee-owned account home that exists (native vendor homes are never
 * written), and installs it into every home activated later; each home entry's
 * `dir` names that directory. `<dir>/.hive-skills.json` records the digest and
 * the files Honeybee owns there; files it never listed are left alone. Where
 * `skillsDir` is not `skills`, a tree an older node wrote at `<home>/skills/`
 * is removed through its manifest, file by file.
 */
export interface SkillsInstallParams {
  tree: { digest: string; entries: SkillTreeEntry[] };
  idempotencyKey?: string;
}

export interface SkillsInstallResult extends DedupMarkers {
  tree: SkillTreeRow;
  /** False when this digest was already the node's tree. */
  changed: boolean;
  replaced: string | null;
  homes: Array<{ account: string; home: string; dir: string; status: "installed" | "unchanged" }>;
}

/**
 * `runtime.install {archive, descriptor, signature, idempotencyKey?}` (capability
 * `runtime.update.v1`) — a verified direct local caller hands Honeybee a
 * downloaded release: `archive` is an absolute path to the runtime tarball,
 * `descriptor` the parsed `release.json` and `signature` the parsed
 * `release.json.sig`. Honeybee verifies the Ed25519 signature over the canonical
 * descriptor against its compiled-in release keys, the sha256 of the archive,
 * `identity.target` against this machine and `engines.node` against the node's
 * Node pin (the key list is the compiled-in constant; nothing in the environment
 * or on disk adds a key), unpacks with the strict extractor into `<storeRoot>/runtime/<sha>`
 * and records `installed` in its journal (meta `runtime_journal`). The same
 * bytes again are quiet (`changed: false`). Nothing is activated.
 * Refusals: `caller_not_trusted`, `confined_peer_refused`, `invalid_request`
 * (`details.reason`: `archive` | `descriptor` | `signature` | `keep`) and
 * `runtime_refused` (`details.reason`: `signature_invalid` | `key_unknown` |
 * `archive_digest_mismatch` | `target_mismatch` | `node_pin_unmet` |
 * `archive_unsafe` | `archive_invalid` | `install_conflict`).
 */
export interface RuntimeInstallParams {
  archive: string;
  descriptor: unknown;
  signature: unknown;
  idempotencyKey?: string;
}

export interface RuntimeInstallResult extends DedupMarkers {
  sha: string;
  installedDir: string;
  bytes: number;
  keyId: string;
  changed: boolean;
  journal: RuntimeJournalEntry;
}

export interface RuntimeVersion {
  sha: string;
  installedAt: number;
  version: string | null;
  target: string | null;
  current: boolean;
  previous: boolean;
}

/** The `runtime/handover.json` marker: present from retarget until the successor listens (or the launcher reverts). */
export interface RuntimeHandoverMarker {
  fromPid: number;
  fromSha: string | null;
  toSha: string;
  at: number;
}

/**
 * `runtime.status {}` — the runtime root as Honeybee sees it; read-only.
 * `previous` is the `runtime/previous` link `runtime.activate` writes;
 * `handover` is `meta.handover` (census plus the successor's boot result);
 * `marker` is the on-disk `handover.json` while a swap is in flight.
 */
export interface RuntimeStatusResult {
  root: string;
  current: string | null;
  previous: string | null;
  running: { sourceRevision: string | null; version: string };
  installed: RuntimeVersion[];
  journal: RuntimeJournalEntry[];
  store: { schemaVersion: number; minReaderSchema: number };
  handover: RuntimeHandover | null;
  marker: RuntimeHandoverMarker | null;
  nodePin: { version: string; path: string } | null;
  keys: { trusted: number; keyIds: string[] };
}

/**
 * `runtime.activate {sha, idempotencyKey?}` (capability `runtime.update.v1`, verified
 * direct local caller) — Honeybee swaps itself to an installed version: it writes a
 * census of every live runtime (bee, generation, pid, birth) to `meta.handover`,
 * points `runtime/previous` at the version it runs, retargets `runtime/current`
 * atomically, writes `runtime/handover.json`, journals `activated {from, to}` and,
 * once the answer is on the wire, asks the service manager to restart its unit
 * (`systemctl --user restart --no-block`, `launchctl kickstart -k`). The old
 * daemon then exits without signalling its runner hosts; the successor boots
 * through `runtime/current`, adopts the survivors, compares them with the census
 * and records `boot.handover`. Refusals: `invalid_request` (`details.reason`:
 * `sha`), `runtime_refused` (`details.reason`: `not_installed` | `is_current` |
 * `schema_unknown` | `store_newer_than_target` | `service_not_installed`).
 */
export interface RuntimeActivateParams {
  sha: string;
  idempotencyKey?: string;
}

export interface RuntimeActivateResult extends DedupMarkers {
  sha: string;
  from: string | null;
  census: { runtimes: number; degraded: number };
  service: { platform: "systemd" | "launchd"; label: string };
  journal: RuntimeJournalEntry;
}

/**
 * `runtime.probe {}` (capability `runtime.update.v1`, verified direct local caller)
 * — the activation's result: the boot comparison of the last handover, a stub-harness
 * canary bee spawned in a fresh Cell that reaches idle and is deleted, and the number
 * of adopted-degraded runtimes right now. Refusals: `runtime_refused`
 * (`details.reason`: `handover_pending` while the old daemon still runs,
 * `activation_reverted` when the running build is not the one activated,
 * `handover_incomplete` when a census runtime was not adopted or was adopted
 * degraded, `canary_failed` when the stub bee does not reach idle or cannot be
 * deleted).
 */
export interface RuntimeProbeParams {
  idempotencyKey?: string;
}

export interface RuntimeProbeResult extends DedupMarkers {
  handover: { toSha: string; runningSha: string | null; expected: number; adopted: number; degraded: number; missing: RuntimeHandoverMissing[] } | null;
  canary: { beeId: string; cell: string; idleAfterMs: number; deletedAfterMs: number };
  degraded: number;
}

/** `runtime.prune {keep?, idempotencyKey?}` — remove installed versions beyond the `keep` most recent (default 5), never `current` or `previous`. */
export interface RuntimePruneParams {
  keep?: number;
  idempotencyKey?: string;
}

export interface RuntimePruneResult extends DedupMarkers {
  removed: string[];
  kept: string[];
  journal: RuntimeJournalEntry[];
}

export interface SpawnResult extends DedupMarkers {
  phoneAdmission?: import("../../core/src/phoneOrigin.ts").PhoneAdmissionReceipt;
  requestBinding?: import("../../core/src/phoneOrigin.ts").PhoneRequestBinding;
  beeId: string;
  /** The concrete configured agent after resolving an embedded account selector. */
  agent?: string;
  /** v10 — the minted display handle (`CL.a3f2`); what humans use from here on. */
  handle?: string | null;
  humanRef?: string | null;
  issuingNamespace?: string | null;
  /** Null for a mailbox-only (`inbox`) bee: it has no runtime to start. */
  commandId: number | null;
  /** First mailbox message admitted atomically with the bee, when supplied. */
  messageId?: number | null;
  /**
   * v7: the account the bee was bound to (null = unbound: no accounts for the
   * harness, or `account: null` requested) and, for an `auto`/`rr` pick, the
   * selector's reason line.
   */
  account?: string | null;
  accountReason?: string;
  allocation?: AccountAllocationReceipt;
  allocationClaimId?: string;
  cellBase?: SpawnCellBase;
}

export interface SpawnCellBase {
  sha: string;
  source: "pinned" | "head" | "upstream";
  upstreamRef?: string;
  upstreamSha?: string;
  fetchedAt?: number;
}

// ---------------------------------------------------------------------------
// v7 (spec 08) — accounts + auth. All mutations take the optional idempotencyKey.
// ---------------------------------------------------------------------------

/** `account.list {harness?}` — rows verbatim + their latest limits snapshots (mirror shapes). */
export interface AccountListResult {
  accounts: MirrorAccountRow[];
  limits: MirrorAccountLimitsRow[];
  /** F2: derived credential-validation evidence per account id (see CredentialHealth). */
  credentialHealth: Record<string, CredentialHealth>;
  rateLimits?: Record<string, AccountRateLimit>;
  pins?: import("../../core/src/types.ts").AccountPin[];
  agyAuthMethods?: Record<string, AgyAuthMethod | null>;
}

export type AgyAuthMethod = "oauth-personal" | "oauth-business" | "gemini-api-key" | "agent-platform";

export interface AccountRateLimit {
  at: number;
  resetsAt: number | null;
  beeId: string | null;
  generation: number | null;
}

/** `account.get {id}` — id accepts an exact/unique fuzzy selector; `account_not_found` when absent. */
export interface AccountGetResult {
  account: MirrorAccountRow;
  limits: MirrorAccountLimitsRow | null;
  /** Bee ids bound to the account. */
  bees: string[];
  /** Whether the vault / home hold the harness's primary credential. */
  credentialed: boolean;
  /** F2: a file existing is not health — the derived validation evidence. */
  credentialHealth: CredentialHealth;
  /** v16: the account's current login flow (active or its latest outcome), if any. */
  loginFlow: MirrorLoginFlowRow | null;
  rateLimit?: AccountRateLimit | null;
  pins?: import("../../core/src/types.ts").AccountPin[];
  agyAuthMethod?: AgyAuthMethod | null;
}

/** One allowlisted source entry considered by `account.config.preview`. */
export interface AccountConfigPreviewEntry {
  path: string;
  kind: "file" | "directory";
  status: "ready" | "skipped";
  reason?: string;
}

/** `account.config.preview {id}` — paths and decisions only; never file contents. */
export interface AccountConfigPreviewResult {
  accountId: string;
  harness: string;
  sourceHome: string;
  entries: AccountConfigPreviewEntry[];
}

/** `account.config.import {id,idempotencyKey}` — the exact durable result. */
export interface AccountConfigImportResult {
  accountId: string;
  imported: string[];
  skipped: string[];
}

/** v18: where `account.add {importExisting:true}` took the credential from. */
export interface ImportedCredentials {
  /**
   * `home`: the account's own home already held it (captured into the vault);
   * `vault`: a leftover vault entry for the id; `vendor_home`: the machine's
   * real harness home (its home env var, else the recipe default under $HOME);
   * `external`: the provider's out-of-home store (Claude Keychain, Cursor's
   * global store) for the vendor home.
   */
  source: "home" | "vault" | "vendor_home" | "external";
  /** The directory / store the files came from. */
  from: string;
  /** Recipe-relative files now in the vault. */
  files: string[];
}

/**
 * `account.add {harness, label, id?, homePath?, penalty?, importExisting?}` —
 * id defaults to `<harness>-<safe(label)>`, homePath to `<homesDir>/<id>`.
 * Audit account.put.
 *
 * F2: a fresh account starts LOGGED OUT (empty vault; credentials arrive
 * through the typed `account.login.*` flows) with `status:"auth_needed"` —
 * v18: `ok` is never claimed while `credentialHealth` is `absent`. When the
 * home (or a leftover vault entry for the id) already holds the harness's
 * primary credential, the add is refused with `account_home_populated`
 * unless `importExisting:true` explicitly opts into adopting it.
 *
 * v18: `importExisting:true` means "import the machine's existing sign-in":
 * the account home / vault entry when populated, else the harness's
 * primary credential file(s) copied from the machine's VENDOR home
 * (`CODEX_HOME` / `CLAUDE_CONFIG_DIR` … when set, else `~/.codex`,
 * `~/.claude`, …; Claude on macOS: the Keychain item) into the account's
 * vault. Nothing importable anywhere → `no_credentials_to_import` (the
 * message lists the paths checked) and NO account row. An adopted
 * credential is `unverified`; when the harness has a real probe the daemon
 * schedules one (`verification:"limits"` or `"credential_file"`) so the
 * mirror row promptly converges. Import can sign the machine's regular CLI
 * out of that provider (refresh tokens rotate on use).
 */
/**
 * H6 (`account.share.v1`): `account.import {harness, label?, id?, penalty?}`
 * adopts the machine's own harness login (the vendor home: `~/.claude`,
 * `~/.codex`, …, or the home env var) as this node's one native account.
 * Nothing is copied, moved or rewritten: Honeybee runs the harness on that
 * home with no home env and never signs it in, leases or changes it, so the
 * CLI stays logged in. Idempotent: an existing native account for the
 * harness is answered with `created: false`. Refusals: `account_unavailable`
 * (no recipe or no vendor home), `no_credentials_to_import` (nothing is
 * logged in there; `checked` lists what was looked at), `invalid_request`.
 */
export interface AccountImportParams {
  harness: string;
  subscriptionOnly?: boolean;
  label?: string;
  id?: string;
  penalty?: number;
  idempotencyKey?: string;
}

export interface AccountImportResult extends DedupMarkers {
  account: MirrorAccountRow;
  created: boolean;
  credentialHealth: CredentialHealth;
  /** The vendor home adopted and the credential files found in it (or `keychain` for a macOS Keychain login). */
  source: { home: string; files: string[] };
}

export interface AccountAddResult extends DedupMarkers {
  account: MirrorAccountRow;
  /** `unverified` after an importExisting adoption; `absent` for a fresh logged-out account. */
  credentialHealth: CredentialHealth;
  /** v18: provenance of an imported credential; null for a fresh logged-out add. */
  imported: ImportedCredentials | null;
  /**
   * v18: `limits` — an authenticated provider probe is scheduled;
   * `credential_file` — a required-file check is scheduled; `unsupported` —
   * a credential exists but the harness has no probe (stays `unverified`);
   * `none` — nothing to verify.
   *
   * This wire enum is additive: later daemon versions may return new kinds.
   * Consumers must preserve and pass through kinds they do not recognize.
   */
  verification: "limits" | "credential_file" | "unsupported" | "none";
}

/** `account.remove {id}` — id is a selector; `account_referenced` while bees or live admission claims carry it. */
export interface AccountRemoveResult extends DedupMarkers {
  account: MirrorAccountRow;
}

/** Longest account label `account.rename` accepts (after trimming). */
export const ACCOUNT_LABEL_MAX = 200;

/**
 * Account edits accept selectors in `id`; `applied:false` = already in the requested state.
 *
 * `account.rename {id, label}` — sets the trimmed label (1..200 characters,
 * else `invalid_request`); the id, home, vault and credentials never change.
 * A leased copy is renamed on this node only.
 *
 * `account.pause {id, owner?, ownerId?, force?}` / `account.unpause {id, owner?, ownerId?, force?}`
 * — v33 pause ownership. `owner` is `operator` (default) | `quota` | `lease`;
 * `ownerId` names the external holder (required unless operator). The row
 * records `pausedBy` / `pausedOwner` / `pausedAt`. A pause already held by a
 * different owner, or an unpause by a non-holder, refuses `account_pause_owned`
 * (`details.heldBy`) unless `force: true`.
 */
export interface AccountUpdateResult extends DedupMarkers {
  account: MirrorAccountRow;
  applied: boolean;
}

/**
 * `account.setClaudeAiConnectors {id, scope, idempotencyKey?}` (`claude.connectors.v1`) — which verified
 * personal bees on this local Claude login load claude.ai cloud connectors: `off`, `champions`
 * (default) or `personal` (Champions and personal human chats). Only the registered direct local
 * authority may call it, with no RPC context; anyone else gets `caller_not_trusted`. Refuses
 * `account_not_found`, `account_leased` for a leased copy and `invalid_request` for a non-Claude
 * account or unknown scope.
 * Returns AccountUpdateResult; a change emits `account.put` and applies to each bee's next launch.
 */
export interface AccountSetClaudeAiConnectorsParams {
  id: string;
  scope: import("../../core/src/types.ts").ClaudeAiConnectorsScope;
  idempotencyKey?: string;
}

/**
 * `claude.connectors.v1` kernel attestation, accepted only from the registered direct local
 * authority on `spawn`, `bee.handoff` and `bee.reconfigure`. Never copied to forks, imports,
 * leases or child spawns; a bee without one never loads claude.ai connectors.
 */
export interface ClaudeConnectorsAttestationParam {
  version: 1;
  purpose: import("../../core/src/types.ts").ClaudeConnectorsPurpose;
  personalHome: boolean;
  homeEpoch?: string | null;
}

// ---------------------------------------------------------------------------
// v16 (2026-08-28) — typed, tmux-independent account login flows. The flow
// row (core `LoginFlowRow`) is the ONLY progress channel: it rides the
// snapshot (`loginFlows`) and the watch stream (`login_flow.put/removed`).
// No verb ever returns raw worker output; no param is echoed back.
// ---------------------------------------------------------------------------

/**
 * `account.login.start {id, methodId?, remote?, idempotencyKey?}` — resolve
 * the account selector, then start OR REJOIN its login flow: an active flow
 * for the account is returned (`rejoined: true`) without spawning another
 * worker. `remote: true` declares that the operator's browser cannot reach
 * this node's loopback (Apiary on another machine): non-remote-capable
 * methods are filtered out; a harness with none refuses inside the flow row
 * (`remote_loopback_unsupported`). An already-authenticated account still
 * gets a flow (re-login is legitimate). `account.login {id}` is an alias.
 */
export interface AccountLoginStartResult extends DedupMarkers {
  accountId: string;
  flow: MirrorLoginFlowRow;
  rejoined: boolean;
}

/** `account.login.get {flowId}` | `{id}` (account selector → its latest flow). `login_flow_not_found` when absent. */
export interface AccountLoginGetResult {
  flow: MirrorLoginFlowRow;
}

/**
 * `account.login.selectMethod {flowId, methodId, idempotencyKey?}` — switch
 * an active flow to another advertised method (the current worker is
 * stopped; a new revision starts). `login_method_unsupported` for an
 * unknown / non-remote-capable method; `login_flow_refused` on a terminal flow.
 */
export interface AccountLoginSelectMethodResult extends DedupMarkers {
  flow: MirrorLoginFlowRow;
}

/**
 * `account.login.submit {flowId, values: Record<fieldId, string>, idempotencyKey?}`
 * — deliver the input the flow is currently requesting (`inputFields`).
 * SENSITIVE: `values` may carry secrets; the daemon consumes them in
 * memory, never audits/logs/stores them, and the recorded idempotent result
 * is the safe flow row only. Refused (`login_flow_refused`) when the flow is
 * not `waiting_input` or a field is not being requested; `invalid_request`
 * for a missing required field. Validation failures are NOT errors: the
 * flow row returns to `waiting_input` with a typed `invalid_credential` /
 * `invalid_input` error so the client re-asks.
 */
export interface AccountLoginSubmitResult extends DedupMarkers {
  flow: MirrorLoginFlowRow;
}

/** `account.login.retry {flowId, idempotencyKey?}` — a failed/expired/interrupted (or cancelled) flow restarts as a new revision. */
export interface AccountLoginRetryResult extends DedupMarkers {
  flow: MirrorLoginFlowRow;
}

/** `account.login.cancel {flowId, idempotencyKey?}` — stop the worker and mark the flow cancelled; a terminal flow is a no-op (`applied:false`). */
export interface AccountLoginCancelResult extends DedupMarkers {
  flow: MirrorLoginFlowRow;
  applied: boolean;
}

export type { LoginFlowRow };

/**
 * `account.capture {id}` — recovery path for an already-authenticated account:
 * validate the current home / external provider credential, snapshot the
 * recipe files into the vault, mark the login complete, and close any owned
 * login seat. Unlike `account.login`, this does not require freshness drift.
 */
export interface AccountCaptureResult extends DedupMarkers {
  account: MirrorAccountRow;
  captured: string[];
  source: "external" | "home";
  at: number;
}

/**
 * `account.credentialsRestored {id, idempotencyKey?}` — the caller installed a
 * working credential in the account home outside the daemon (a leased
 * credential written on a satellite). Refused `account_unavailable` when the
 * account home holds no credential, or an expired Claude one. Otherwise the
 * account leaves `auth_needed`, every bee the failure evidence points at loses
 * its `auth_needed` flag, and each turn the failure cut off gets exactly one
 * continuation. Safe to repeat: the same credential never resumes a bee twice.
 */
export interface AccountCredentialsRestoredResult extends DedupMarkers {
  account: MirrorAccountRow;
  /** Names the credential this call validated; equal revisions mean the same credential bytes. */
  revision: string;
  clearedBeeIds: string[];
  /** Bees whose interrupted turn has a continuation owed or already enqueued. */
  resumingBeeIds: string[];
  /** Bees left flagged: their continuation already failed authentication on this same credential. */
  blockedBeeIds: string[];
}

/** `account.interruptions {id?, beeId?}` — read-only: auth-interrupted turns and their continuation receipts. */
export interface AccountInterruptionsResult {
  interruptions: AuthInterruptionRow[];
}

/**
 * v18: `account.verify {id, idempotencyKey?}` — run the cheapest validation
 * the harness supports. `limits` is an authenticated provider read;
 * `credential_file` checks only that a required credential exists and cannot
 * prove provider authentication. `verified`: the provider probe read (the
 * limits row is fresh); `auth_needed`: a typed auth failure (status flipped,
 * log in); `unverified`: a successful `credential_file` probe found the file
 * but did not authenticate it, no provider probe exists, or a provider probe
 * failed transiently (see `limits.unreadableReason`); `absent`: no credential
 * exists and the account status converges to `auth_needed`. Never spawns a
 * bee; a Codex account's EMPTY home is activated from the vault first
 * (exactly what the first spawn would do).
 */
export interface AccountVerifyResult extends DedupMarkers {
  account: MirrorAccountRow;
  outcome: "verified" | "auth_needed" | "unverified" | "absent";
  /** Additive wire enum: consumers must preserve and pass through unknown kinds. */
  probe: "limits" | "credential_file" | "none";
  /** Provider limits after a `limits` probe; null for `credential_file` even when that check ran. */
  limits: MirrorAccountLimitsRow | null;
}

/** `account.limits {id?}` — resolve id as a selector, or refresh all accounts when omitted. */
export interface AccountLimitsResult extends DedupMarkers {
  limits: MirrorAccountLimitsRow[];
}

/** `account.resetLimits {id, creditId?, idempotencyKey}` — consume one earned Codex reset and refresh limits. */
export interface AccountResetLimitsResult extends DedupMarkers {
  outcome: "reset" | "alreadyRedeemed" | "nothingToReset" | "noCredit";
  limits: MirrorAccountLimitsRow;
}

/** `account.importRegistry {root?, dryRun?}` — the old ~/.hive/vault/accounts.json → rows (read-only on the old tree). */
export interface AccountImportRegistryResult extends DedupMarkers {
  root: string;
  registryPath: string;
  dryRun: boolean;
  applied: boolean;
  refusal?: string;
  entries: Array<{
    id: string;
    harness: string;
    action: "import" | "skip";
    reason?: string;
    note?: string;
    homePath?: string;
    vaultHasCredentials?: boolean;
    homeExists?: boolean;
    homeHasCredentials?: boolean;
    penalty?: number;
    /** v18: an old record without any credential imports as `auth_needed`, never a usable-looking `ok`. */
    status?: AccountStatus;
  }>;
  counts: { import: number; skip: number };
  byHarness: Record<string, { import: number; skip: number }>;
  /** The env-only bee backfill run right after a real import (absent on dry-run). */
  backfill?: AccountBackfillResult;
}

/** `account.backfill {dryRun?}` — env-only bees → bees.account by home path. */
export interface AccountBackfillResult extends DedupMarkers {
  dryRun: boolean;
  bound: Array<{ beeId: string; account: string; home: string }>;
  unmatched: Array<{ beeId: string; home: string }>;
  /** `account.backfill.leaseFenced.v1`: home matches on a leased account that is revoked, unknown or mid lease write stay unbound. */
  refused?: Array<{ beeId: string; account: string; home: string; code: string }>;
}

export interface AccountNativeBackupStatus {
  exists: boolean;
  backedUpAt: number | null;
}

export interface AccountNativeBackupRestoreResult {
  account: MirrorAccountRow;
  backupAt: number;
  restoredAt: number;
  files: string[];
  keychainRestored: boolean;
}

export const LEASE_FENCE_FIELDS = ["retiredAuthorityInstanceIds", "authorityGenerationFloor", "legacyAuthorityInstanceId", "legacyAuthorityGenerationFloor", "fencesForwarded"] as const;

export interface AccountLeaseFences {
  retiredAuthorityInstanceIds?: string[];
  authorityGenerationFloor?: number;
  legacyAuthorityInstanceId?: string;
  legacyAuthorityGenerationFloor?: number;
  fencesForwarded?: boolean;
}

export interface AccountLeaseExportResult extends AccountLeaseFences {
  fencesForwarded: boolean;
  authorityInstanceId: string;
  account: string;
  harness: string;
  authorityNodeId: string;
  shareId: string;
  epoch: number;
  generation: number;
  expiresAt: number;
  files: EphemeralCredentialFile[];
  kindNote: string;
}

export interface AccountLeaseInstallParams extends AccountLeaseFences {
  authorityInstanceId?: string;
  enrol?: boolean;
  viaNodeId?: string;
  generation?: number;
  id: string;
  harness: string;
  label: string;
  shareId: string;
  authorityNodeId: string;
  epoch: number;
  files: EphemeralCredentialFile[];
  expiresAt: number | null;
  adopt?: boolean | "explicit";
  /** The node this payload was granted for; the receiving node refuses a payload addressed elsewhere (`account_lease_conflict`, reason `node_mismatch`). */
  nodeId?: string;
  limits?: AccountLeaseLimits;
}

export interface AccountLeaseLimitsWindow {
  usedPercent: number;
  resetsAt?: number | null;
  windowMinutes?: number | null;
}

export interface AccountLeaseLimits {
  fetchedAt: number;
  plan?: string | null;
  fiveHour?: AccountLeaseLimitsWindow | null;
  weekly?: AccountLeaseLimitsWindow | null;
  fableWeekly?: AccountLeaseLimitsWindow | null;
}

export interface AccountLeaseTokenCheck {
  result: "valid" | "revoked" | "unverified";
  detail: string | null;
}

export interface AccountLeaseInstallResult {
  enrolment?: AccountLeaseEnrolment;
  account: MirrorAccountRow;
  adopted: boolean;
  backupPath: string | null;
  backupAt: number | null;
  replacedWorkingLogin: boolean;
  keychainPublished: boolean;
  restored?: AccountCredentialsRestoredResult;
  tokenCheck?: AccountLeaseTokenCheck;
}

export interface AccountLeaseRemoveParams {
  id: string;
  checkOnly?: boolean;
  discardNative?: boolean;
  confirm?: boolean;
  /** Refuse `account_referenced` (`details: {beeIds, claimIds: []}`), deleting nothing, while any bee (any lifecycle) is bound to this account. */
  ifUnreferenced?: boolean;
  /** account.exactId.v1: a missing row refuses `account_not_found` instead of `disposition: "absent"`. */
  exactId?: boolean;
}

export interface AccountLeaseRemoveResult {
  nativeChain: { account: string; present: boolean; discarded: boolean };
  staticUnverified?: true;
  message: string;
  disposition: "absent" | "revoked" | "native_preserved" | "remove_allowed";
  revokedAt: number | null;
  id: string;
  removed: boolean;
  keychainRemoved: boolean;
  nativeBackupKept: boolean;
}

/**
 * v19: `account.lease {account, harness?, minTtlMs?}` — mint the refresh-blanked
 * ephemeral credential for ONE account (the remote-nodes lease plane's mint;
 * credential-leases.md, a port of v1 remoteCreds.ts's mint side). `account`
 * is a selector; `harness`, when given, must equal the account's harness
 * (`harness_mismatch`). Paused accounts refuse (`account_paused`); shape and
 * timing refusals are `lease_unsupported` / `lease_unavailable`. `minTtlMs`
 * (0..24 h) asks a centrally managed Claude account for that much remaining
 * access-token lifetime, refreshing first when less is left.
 *
 * SENSITIVE: `files`/`env` carry secret bytes and this result is the ONLY
 * place they appear — the verb takes no idempotency key, records nothing,
 * and neither the daemon log nor the audit stream ever carries the material.
 * `kindNote` and `expiresAt` (unix SECONDS) are secret-free.
 */
export interface AccountLeaseResult {
  authorityInstanceId?: string;
  generation?: number;
  account: string;
  harness: string;
  files: EphemeralCredentialFile[];
  env?: Record<string, string>;
  kindNote: string;
  expiresAt?: number;
}

/** `account.lease.grant` lease window: 36 h by default, never more than 30 days. */
export const DEFAULT_LEASE_GRANT_TTL_MS = 36 * 60 * 60_000;
export const MAX_LEASE_GRANT_TTL_MS = 30 * 24 * 60 * 60_000;
export const MIN_LEASE_GRANT_TTL_MS = 60_000;

/**
 * `account.lease.grant` (capability `account.lease.grant.v1`) — on the node
 * that OWNS the account: mint its refresh-blanked material for one named
 * node and answer with the complete `account.lease.install` payload for that
 * node. The share facts come from the account row (H6, `account.share.v1`):
 * `shareId` is minted at the row's first grant and `epoch` starts at 1 and
 * rises with every take-over through the credential handoff plane; the
 * `shareId`/`epoch` params are optional and must agree with the row when
 * given (a row without share facts adopts them). The same share and epoch
 * with a later `expiresAt` is a renewal. `ttlMs` is the
 * lease window (default 36 h). `authorityNodeId` defaults to this node's id
 * (`deployInfo.nodeId`) and may only name that id or the node id the local
 * Apiary service registered with; any other value is `invalid_request`
 * (reason `authority_node_id`). `nodeId` is the receiving node's id by the
 * same rule on that node and is carried in the payload. Only the registered
 * local Apiary authority on a direct Unix-socket connection may call this
 * verb or `account.lease.batch` (`caller_not_trusted` otherwise; confined
 * peers and relayed lanes are refused).
 * Typed refusals: `account_not_found`, `account_leased` (this node is not
 * the authority), `account_paused`, `account_credential_missing` (signed
 * out: no credential on the authority node), `credential_login_required`
 * (the central login itself is dead), `lease_unsupported`, `lease_unavailable`,
 * `credential_handoff_decided`, `invalid_request` (shape, self-grant, window).
 *
 * SENSITIVE: `install.files` carries the secret bytes; like `account.lease`
 * the result is never recorded, logged or audited.
 */
export interface AccountLeaseGrantParams {
  id: string;
  nodeId: string;
  /** H6: optional; the account row owns its share id. When given it must equal the row's (`invalid_request`, reason `share_id`); it seeds a row that has none yet. */
  shareId?: string;
  /** H6: optional; the account row owns its authority epoch. When given it must equal the row's (`invalid_request`, reason `epoch`); it seeds a row that has none yet. */
  epoch?: number;
  ttlMs?: number;
  authorityNodeId?: string;
}

export interface AccountLeaseGrant {
  account: string;
  harness: string;
  nodeId: string;
  authorityNodeId: string;
  shareId: string;
  epoch: number;
  ttlMs: number;
  grantedAt: number;
  /** Unix seconds; the lease window carried as `install.expiresAt`. */
  expiresAt: number;
  /** Unix seconds; when the shipped access material itself dies (re-grant before then). */
  materialExpiresAt: number | null;
  authorityInstanceId?: string;
  generation?: number;
}

export interface AccountLeaseGrantResult {
  grant: AccountLeaseGrant;
  install: AccountLeaseInstallParams;
  env?: Record<string, string>;
  kindNote: string;
}

/**
 * `account.lease.batch {items, idempotencyKey?}` — several lease operations
 * on THIS node in one call: `grant` items run on the owning node, `install`
 * and `release` items on the receiving node. Items run in order; one item's
 * refusal never stops the others and never fails the call. A key is bound to
 * the calling principal and to a digest of its items: the same key with other
 * items, another caller, or a key whose first run never finished answers
 * `idempotency_conflict`. A replayed key answers `deduped: true` with the
 * recorded per-item outcomes; grant items are minted again on replay because
 * their material is never recorded, under the recorded window, and every
 * re-mint audits `account.lease.granted` with `replay: true`.
 */
export type AccountLeaseBatchItem =
  | ({ op: "grant" } & AccountLeaseGrantParams)
  | ({ op: "install" } & AccountLeaseInstallParams)
  | ({ op: "release" } & AccountLeaseRemoveParams);

export interface AccountLeaseBatchParams {
  items: AccountLeaseBatchItem[];
  idempotencyKey?: string;
}

export type AccountLeaseBatchItemResult =
  | { index: number; op: "grant"; id: string; nodeId: string; ok: true; result: AccountLeaseGrantResult }
  | { index: number; op: "install"; id: string; ok: true; result: AccountLeaseInstallResult }
  | { index: number; op: "release"; id: string; ok: true; result: AccountLeaseRemoveResult }
  | { index: number; op: AccountLeaseBatchItem["op"]; id: string; nodeId?: string; ok: false; error: RpcErrorShape };

export interface AccountLeaseBatchResult extends DedupMarkers {
  results: AccountLeaseBatchItemResult[];
  counts: { ok: number; failed: number };
}

/**
 * `account.admission.acquire` is sent only to the stable allocator owner for
 * the claim scope. A wait is a typed `account_wait` error and creates no
 * claim. Shadow mode returns `authoritative:false` and no claim.
 */
export interface AccountAdmissionAcquireParams {
  harness: string;
  operation: "spawn" | "swap" | "fork" | "handoff";
  target: { node: string; workId: string; expectedGeneration: number };
  sourceAccount?: string | null;
  model?: string;
  excludeAccountIds?: string[];
  onlyAccountIds?: string[];
  allocationContext: AccountAllocationContext;
  idempotencyKey: string;
}

export interface AccountAdmissionAcquireResult extends DedupMarkers {
  authoritative: boolean;
  claim: AccountAdmissionClaim | null;
  allocation: AccountAllocationReceipt;
}

/** `account.activity {harness}` — authoritative local facts; no secrets. */
export type AccountActivityResult = AccountNodeActivity;

export interface AccountAdmissionConfirmResult {
  claimId: string;
  status: "confirmed";
  confirmedAt: number;
  deduped?: boolean;
}

export interface AccountAdmissionReleaseResult {
  claimId: string;
  status: "released" | "already_released";
  releasedAt: number;
  deduped?: boolean;
}

/**
 * `bee.swapAccount {beeId, account, onlyAccountIds?}` — account is a selector; same-harness only (`harness_mismatch`),
 * `account_not_found`. The destination is validated in full BEFORE the running
 * source is touched: `account_paused` / `account_auth_needed` /
 * `account_credential_missing` / `account_credential_expired` refuse with the
 * bee untouched. `onlyAccountIds` (with `account: "auto"`) restricts the pick
 * to that allowlist. Rebinds the bee (account +
 * home env), then: a live runtime is stopped and revived with resume
 * (`stop_then_revive`, the stop command id); a stopped bee is just rebound
 * (`rebind_only`; the next wake resumes on the new account). Claude
 * cross-account moves are rekeyed: the conversation resumes under a NEW
 * session id (`--resume <seed> --fork-session`) — and since the CLI resolves
 * that seed inside its own config dir, the transcript (`projects/<cwd-key>/
 * <seed>.jsonl` + its sibling dir) is carried from the source home into the
 * destination home first (`transcript`: copied / already present / none to
 * carry). A seed with no transcript anywhere refuses the swap
 * (`transcript_unavailable`) and leaves the bee untouched.
 */
export interface SwapAccountParams {
  beeId: string;
  account: string;
  onlyAccountIds?: string[];
  allocationClaim?: AccountAdmissionClaim;
  quotaRecoveryId?: string;
  /**
   * Refuse `bee_busy` (`details: {beeId, runtimeState, reason}`), nothing rebound, unless the bee is quiet:
   * runtime idle/stopped, no open turn, no unconfirmed delivery, no pending lifecycle command.
   */
  whenIdle?: boolean;
  /** Expected current account (null = unbound); otherwise `account_changed` (`details: {beeId, account}`), bee untouched. */
  ifAccount?: string | null;
}

export interface AccountPinListResult {
  pins: import("../../core/src/types.ts").AccountPin[];
}

export interface AccountPinSetResult extends DedupMarkers {
  pin: import("../../core/src/types.ts").AccountPin;
}

export interface AccountPinClearResult extends DedupMarkers {
  cleared: boolean;
}

export interface SwapAccountResult extends DedupMarkers {
  beeId: string;
  from: string | null;
  to: string;
  action: "stop_then_revive" | "rebind_only" | "noop";
  commandId: number | null;
  rekeyed: boolean;
  transcript: "copied" | "present" | "none" | "fresh";
  allocation?: AccountAllocationReceipt;
  allocationClaimId?: string;
}

// ---------------------------------------------------------------------------
// v6 pre-flip verbs — shapes. All mutations take the optional idempotencyKey.
// ---------------------------------------------------------------------------

/**
 * `bee.rename {beeId, name}` — names follow createBee's rules (non-empty,
 * NOT unique: the id is the identity). `applied:false` = already that name.
 * Audit `bee.renamed`.
 */
export interface RenameResult extends DedupMarkers {
  bee: PublicBeeRow;
  applied: boolean;
}

/** `config.get` — resolved auto-titler settings (defaults applied). */
export interface NamingConfigView {
  auto: boolean;
  backend: "codex-app-server" | "openai-api" | "claude-cli";
  tool: "codex" | "claude";
  model: string;
  effort: string;
  /** The API key itself is write-only and never crosses this read boundary. */
  apiKeyConfigured: boolean;
  apiKeyRef?: string;
  command?: string;
  disabledReason?: string;
}

export interface ConfigGetResult {
  naming: NamingConfigView;
  configPath: string;
}

/** `config.patch {naming}` — last-write-wins merge of naming keys. */
export interface ConfigPatchResult extends DedupMarkers {
  naming: NamingConfigView;
  configPath: string;
}

export interface ContextPolicyView {
  window?: ContextWindow;
  autoCompactWindow?: number;
  autoCompactPercent?: number;
  coldWakeHandoff?: ColdWakeHandoffPolicy;
  asleepMailBatchMs?: number;
}

export interface ContextPolicyResult {
  workspace: string | null;
  stored: ContextPolicyView | null;
  default: ContextPolicyView | null;
  role: ContextRole | null;
  rolePolicy: ContextPolicyView | null;
  rolePolicyBuiltin: boolean;
  effective: ContextPolicyView;
  facts: ContextPolicyFacts;
  configPath: string;
  bee?: { beeId: string; harness: string; applies: boolean; model: string | null };
}

export interface ContextPolicySetResult extends ContextPolicyResult, DedupMarkers {
  applied: boolean;
}

/** `naming.usage` — all-time automatic-naming attempts, latency, tokens, and estimated API cost. */
export interface NamingUsageResult {
  usage: NamingUsageSummary;
}

/**
 * `bee.tag {beeId, add?: string[], remove?: string[]}` — remove first, then
 * add; order preserved; duplicates collapse. Apiary uses `apiary:workspace=…`
 * tags for workspace membership, so tag-after-spawn = moving a bee between
 * workspaces. Audit `bee.tagged` (payload carries the full new list).
 */
export interface TagResult extends DedupMarkers {
  bee: PublicBeeRow;
  applied: boolean;
  added: string[];
  removed: string[];
}

/**
 * `bee.interrupt {beeId}` — stop the CURRENT TURN without ending the runtime
 * (claude stream-json control_request interrupt; codex turn/interrupt; tmux
 * C-c). `interrupted:false` + `reason` is a RESULT, never an error: `idle`
 * (nothing to interrupt), `no_process` (no live runtime), `not_ready`
 * (booting / dying / re-adopted without a channel), `unsupported` (harness
 * has no in-band interrupt). The turn_ended that follows a successful
 * interrupt is an ordinary observation. Audit `bee.interrupted` (informational).
 */
export interface InterruptResult extends DedupMarkers {
  beeId: string;
  generation: number | null;
  interrupted: boolean;
  reason?: "idle" | "no_process" | "not_ready" | "unsupported";
}

/**
 * `bee.fork {beeId, name?, id?}` — a NEW bee with the source's
 * agent / substrate / cwd / args / env / title / tags, `parentId` = source,
 * `forkedFrom` = source, and provider-session continuity: the fork's FIRST
 * runtime forks the source's conversation (`forkSeed` = the source's provider
 * session id → claude `--resume <seed> --fork-session`, codex `thread/fork`)
 * into a NEW session of its own, which the daemon records on the fork when
 * its runtime reports it (the seed is consumed then). A `spawn` command is
 * enqueued (`commandId`); no instruction or compaction is accepted (`messageId` is null). Cell-substrate bees cannot be forked
 * (`invalid_request` — the cell checkout is single-tenant). Audit:
 * `bee.created` (+ `bee.forked`, informational).
 */
export interface ForkResult extends DedupMarkers {
  beeId: string;
  commandId: number;
  forkedFrom: string;
  /** The source's provider session id the fork will fork from; null only on old persisted receipts. */
  forkSeed: string | null;
  messageId: number | null;
  bee: PublicBeeRow;
  allocation?: AccountAllocationReceipt;
  allocationClaimId?: string;
}

/** `bee.children {beeId}` — local children of this bee (any lifecycle), as view results. */
export interface ChildrenResult {
  beeId: string;
  children: ViewResult[];
}

/**
 * `question.ask {beeId, text, options?}` — a bee asks the operator (called
 * from the bee's runtime: `hive v2 ask "…"` reads HIVE_BEE_ID). Row is open
 * until `question.answer`. Audit `question.asked`.
 */
export interface QuestionAskResult extends DedupMarkers {
  question: MirrorQuestionRow;
}

export interface QuestionAnswerResult extends DedupMarkers {
  question: MirrorQuestionRow;
  messageId: number;
  /** The send_wake enqueued for the delivery, when one was needed. */
  commandId: number | null;
  unarchived: boolean;
}

export interface QuestionDismissParams {
  questionId: string;
  idempotencyKey: string;
}

export interface QuestionDismissResult extends DedupMarkers {
  question: MirrorQuestionRow;
  commandId: number | null;
  unarchived: boolean;
}

/** Requires question.withdraw.v1 and an authenticated session principal; see docs/design/question-withdraw-contract.md. */
export interface QuestionWithdrawParams {
  questionId: string;
  reason: string;
  idempotencyKey: string;
}

export interface QuestionWithdrawResult extends DedupMarkers {
  alreadyTerminal?: "dismissed";
  question: MirrorQuestionRow;
}

/** `question.list {beeId?, open?}` */
export interface QuestionListResult {
  questions: MirrorQuestionRow[];
}

/**
 * `seal.create {beeId, title, body, refs?}` — metadata only, tied to the
 * bee's current generation. Audit `seal.created`.
 */
export interface SealCreateResult extends DedupMarkers {
  seal: MirrorSealRow;
}

/** `seal.list {beeId?}` */
export interface SealListResult {
  seals: MirrorSealRow[];
}

/** `seal.get {sealId}` — `seal_not_found` when absent. */
export interface SealGetResult {
  seal: MirrorSealRow;
}

// ---------------------------------------------------------------------------
// v11 — agent task lists. Mutations take the optional idempotencyKey.
// ---------------------------------------------------------------------------

/** `task.add {list|beeId, title, body?, context?, originKind?, originSender?, auto?, questId?}` */
export interface TaskAddResult extends DedupMarkers {
  task: MirrorTaskRow;
  warning?: string;
}

/** `task.list {list?, beeId?, statuses?}` */
export interface TaskListResult {
  list: string | null;
  tasks: MirrorTaskRow[];
}

/** `task.get {taskId}` — `task_not_found` when absent. */
export interface TaskGetResult {
  task: MirrorTaskRow;
}

/** `task.transition {taskId, action, reason?}` */
export interface TaskTransitionResult extends DedupMarkers {
  task: MirrorTaskRow;
}

/** `task.claim {list, claimant}` — `task` is null when the list has nothing pending. */
export interface TaskClaimResult extends DedupMarkers {
  task: MirrorTaskRow | null;
}

/** `task.move {taskId, before?, after?}` */
export interface TaskMoveResult extends DedupMarkers {
  task: MirrorTaskRow;
}

/** `task.edit {taskId, title?, body?, auto?}` */
export interface TaskEditResult extends DedupMarkers {
  task: MirrorTaskRow;
}

/** `task.lists` */
export interface TaskListsResult {
  lists: Array<{ id: string; total: number }>;
}

/** `task.supply.get {beeId}` */
export interface TaskSupplyGetResult {
  supply: MirrorTaskSupplyRow;
}

/** `task.supply.set {beeId, on?, limit?}` */
export interface TaskSupplySetResult extends DedupMarkers {
  supply: MirrorTaskSupplyRow;
}

export type { TaskTransitionAction };

/**
 * The substrates the daemon can spawn onto: hsr | cell.
 * `spawn` takes `substrate?` (default `hsr`) and, for `cell`, a `cell`
 * object (SpawnCellParams). Both run the headless adapter protocol under
 * the runtime host; a Cell additionally owns the checkout and sandbox.
 * v6: `spawn` also takes `parentId?` — the calling bee (the CLI fills it from
 * HIVE_BEE_ID; apiary passes it explicitly). The parent must exist
 * (`bee_not_found` otherwise). Capability `spawn.external_parent.v1` adds
 * `parentExternal?: boolean`: true requires a valid Bee ID in `parentId`,
 * bypasses local lookup, and persists the foreign-lineage claim. False or
 * absent keeps the local behavior. The child's runtime env is stamped
 * HIVE_BEE / HIVE_BEE_ID / HIVE_PARENT; HIVE_PARENT stays the bare Bee ID.
 */
export const SPAWN_SUBSTRATES = ["hsr", "cell"] as const;
export type SpawnSubstrate = (typeof SPAWN_SUBSTRATES)[number];

/**
 * `spawn { substrate: "cell", cell: {…} }` — the cell half of a cell spawn.
 * The daemon reserves the cell (seed `box/cell.json`) in the same call and
 * records the bee with `substrate = "cell"` and `cwd` = the space checkout
 * (`<cells-root>/<wrapper>/<repo>-space-<id>`); the first runtime start
 * provisions against that ledger. `cwd` in the spawn params is ignored for
 * cell spawns (the cell owns the cwd). All substrates also accept an optional
 * `env: Record<string,string>`; the daemon validates and persists it on the
 * bee, while account/home env remains daemon-owned and wins on reserved keys.
 */
export interface SpawnCellParams {
  /** The origin repository (working-tree root) the cell is provisioned from. */
  originRepo: string;
  /**
   * Commit-ish to materialize, resolved to a full sha at spawn. Default = the
   * origin's upstream tracking tip when HEAD is behind it, else HEAD.
   */
  sha?: string;
  /**
   * Warm artifact dirs (A5, CoW-only): `true` = the node's per-repo list for
   * this origin (`cells.warm[originRepo]`), `false`/absent = cold, or an
   * explicit list of working-tree-relative dirs.
   */
  warm?: boolean | string[];
  /** Per-cell sandbox override (A4); absent = node-kind default / node-wide override. */
  sandbox?: boolean;
}

/**
 * `bee.setArgs` (schema v5). Params: `{ beeId, args: string[] | null }` —
 * null clears. Bee-scoped; the CURRENT runtime is untouched (stop/revive to
 * apply). `applied:false` = the value was already exactly that.
 * `spawn` also accepts `args?: string[]` (the bee's initial per-bee args) and
 * `revive` accepts `args?: string[] | null` (replace them as the revive runs).
 *
 * `spawn` account admission: an explicit `account` must be ready on this node
 * (`account_paused` / `account_auth_needed` / `account_credential_missing` /
 * `account_credential_invalid` / `account_credential_expired` are typed
 * refusals, as for allocator claims); `auto` / `rr` never fall back to an
 * unusable account (`account_auth_needed` when every credentialed account
 * needs login, else `account_unavailable`). `onlyAccountIds?: string[]`
 * restricts `auto` / `rr` (and validates an explicit id or claim) to an
 * allowlist, so a workstation can bind a node-local pick; with an allowlist
 * a node with no matching account refuses instead of spawning unbound.
 * A claim refused this way carries `details.claimId`, `fenced: true` (the
 * claim can never be applied on this node again), `released` (this node
 * minted the reservation and released it) and `ownerReleaseRequired` (the
 * owner node still holds it; release it there via `account.admission.release`).
 */
export interface SetArgsResult extends DedupMarkers {
  bee: PublicBeeRow;
  applied: boolean;
}

export interface SetEnvResult extends DedupMarkers {
  bee: PublicBeeRow;
  applied: boolean;
}

/**
 * `bee.reconfigure { beeId, args: string[] | null, idempotencyKey?, claudeConnectorsAttestation? }`.
 * `claudeConnectorsAttestation` (object = re-attest, null = revoke; registered local authority only)
 * changes the grant; when the bee's connector decision moves, a live runtime restarts at idle.
 * Records the args at admission. A live runtime (working or idle) also gets
 * a restart that waits for idle, so an active turn is never interrupted;
 * `queued` acknowledges that durable intent, not restart completion. A newer
 * change replaces a queued one; returning to the args the live runtime
 * started with cancels the restart (`recorded`). Stopped bees only record
 * args; identical args are quiet (`unchanged`). An operator stop, crash, or
 * clean exit before the restart keeps the args and skips the restart.
 * `runtime_refused` only while a restart is already executing. Callers must
 * not issue their own stop/revive.
 */
export type ReconfigureResult = ReturnType<import("../../core/src/index.ts").CoreStore["reconfigureBee"]> & DedupMarkers;

/**
 * `send {beeId, body, sender?, urgency?, idempotencyKey?}` — v8 adds
 * `urgency?: 'now'|'next'|'idle'` (spec 01 Q2 amendment; omitted = 'next').
 * An omitted sender is the operator; `human:<name>` is explicit human mail;
 * `remote:<origin>/<agent>` is a peer agent on another authority, relayed
 * by a client such as apiaryd; every other sender must be an existing bee id. The CLI binds a peer id
 * from the daemon-stamped HIVE_BEE_ID and HIVE_V2_DATA_DIR authority pair.
 * Urgency governs when the message becomes eligible for delivery (`now`
 * interrupts the current turn; `idle` waits for the runtime to leave
 * `running`); it never reorders the per-bee FIFO and never affects the
 * revive-on-message wake. An unknown urgency is `invalid_request`.
 */
export interface SendRpcResult extends DedupMarkers {
  phoneAdmission?: import("../../core/src/phoneOrigin.ts").PhoneAdmissionReceipt;
  requestBinding?: import("../../core/src/phoneOrigin.ts").PhoneRequestBinding;
  runtimeStartHold?: { code: "account_auth_needed"; message: "Waiting for refreshed account material" };
  messageId: number;
  /** The send_wake enqueued in the same transaction, when one was needed. */
  commandId: number | null;
  unarchived: boolean;
}

export interface MutationResult extends DedupMarkers {
  pending?: {code: "process_identity_unresolved"; message: "stop pending process identity proof"};
  commandId: number;
}

export interface ViewResult {
  identityDiagnostic?: {message: "identity unresolved"; warning: boolean};
  view: BeeView;
  bee: PublicBeeRow | null;
  runtime: RuntimeRow | null;
  /** v21 — latest move receipt (in-flight, complete, or failed). */
  move: BeeMoveView | null;
  /** v21 — active or retained Cell. */
  cell: CellRow | null;
  /** v23 — latest handoff receipt (in-flight, complete, or failed). */
  handoff: BeeHandoffView | null;
  flagDetails?: import("../../core/src/types.ts").BeeFlagDetail[];
}

export const ROSTER_READ_CAPABILITY = "roster.read.v1" satisfies DaemonCapability;
export const ROSTER_REFS_LIMIT_CAPABILITY = "roster.read.refs_limit.v1" satisfies DaemonCapability;
export const LIST_PAGE_MAX_LIMIT = 1000;
export const LIST_REF_MAX_BYTES = 512;
export const LIST_REFS_MAX = 16;

export interface ListParams {
  lifecycle?: "active" | "archived" | null;
  limit?: number;
  after?: string;
  refs?: string[];
}

export interface ListResult {
  views: Array<ViewResult & { refMatch?: "exact" | "prefix" }>;
  next?: string | null;
  matched?: number;
  truncated?: boolean;
}

export interface SnapshotParams {
  lifecycle?: "active" | null;
}

export interface MailboxResult {
  messages: MessageRow[];
}

/** A mailbox mutation is routed by bee as well as node-local message id. */
export interface MailCancelParams {
  /** Required by current clients; optional only for rolling compatibility with pre-owner clients. */
  beeId?: string;
  messageId: number;
  idempotencyKey?: string;
}

export interface MailExpediteParams extends MailCancelParams {
  urgency: Urgency;
}

export interface MailCancelResult extends DedupMarkers {
  canceled: true;
}

export interface MailExpediteResult extends DedupMarkers {
  applied: true;
}

/** `mail.history` request params. See the core contract for cursor and bound semantics. */
export type MailHistoryParams = CoreMailHistoryParams;

export type MailHistoryLifecycle = CoreMailHistoryLifecycle;

/** New preview metadata is optional at the rolling-compatible v1 client boundary. */
export interface MailHistoryMessage
  extends Omit<CoreMailHistoryMessage, "senderTruncated" | "bodyTruncated" | "lifecycle"> {
  senderTruncated?: boolean;
  bodyTruncated?: boolean;
  lifecycle: MailHistoryLifecycle;
}

/** `total` is retained only as an optional legacy type; the bounded server omits it. */
export interface MailHistoryResult extends Omit<CoreMailHistoryResult, "messages"> {
  messages: MailHistoryMessage[];
  total?: number;
}

export type MailPendingParams = CoreMailPendingParams & { beeId: string };
export type MailPendingResult = CoreMailPendingResult;

export interface CommandsResult {
  commands: CommandRow[];
}

/**
 * `audit.tail {beeId?, afterSeq?, limit?}` — a bounded read of the audit log
 * (the same rows the watch stream pushes as deltas). `afterSeq` returns only
 * rows with seq > afterSeq (a follow cursor); `limit` keeps the LAST n rows
 * after filtering (default 100, capped at 1000). Kind filtering is client-side.
 */
export interface AuditTailResult {
  rows: AuditRow[];
}

export interface TranscriptSegmentsStatus {
  enabled: true;
  store: { kind: "directory"; root: string } | null;
  projectionVersion: number;
  maxLines: number;
  maxRawBytes: number;
  backlog: number;
  objects: { root: string; objects: number; bytes: number; orphansSwept: number; measuredAt: number } | null;
}

export interface TranscriptSegmentsParams {
  beeId: string;
  afterOrdinal?: number;
  limit?: number;
}

export interface BeeImportDescriptor {
  id: string;
  name: string;
  agent: string;
  args?: string[] | null;
  env?: Record<string, string>;
  tags?: string[];
  title?: string | null;
  cwd?: string;
  cell?: { originRepo: string; sha?: string; wipSha?: string; wipTree?: string };
  providerSessionId?: string | null;
  parentId?: string | null;
  parentExternal?: boolean;
  handle?: string;
  humanRef?: string;
  issuingNamespace?: string;
  createdAt?: number;
}

export interface BeeImportResume {
  bundleRef: string;
  epoch: number;
  providerSessionId: string;
  stateKey: string | null;
  scope: string | null;
  bundleBytes: Buffer | null;
}
export const BEE_IMPORT_BUNDLE_BYTES_MAX = 8 * 1024 * 1024;

export type BeeImportResumed = "native" | "reseeded" | "fresh";
export type BeeImportReason = "account_mismatch" | "bundle_missing" | "no_hook" | "restore_failed" | "no_bundle" | "no_transcript" | "boot_failed";

export interface BeeImportResult extends DedupMarkers {
  beeId: string;
  handle: string | null;
  humanRef: string | null;
  commandId: number | null;
  seedMessageId: number | null;
  resumed: BeeImportResumed;
  reason: BeeImportReason | null;
  epoch: number;
  account: string | null;
  lost: { questions: number } | null;
  unfenced: boolean;
  wipRestore: "adopted" | "unreachable" | "parent_mismatch" | null;
}

export interface BeeFenceResult extends DedupMarkers {
  beeId: string;
  epoch: number;
  fencedAt: number | null;
  commandId: number | null;
  stopped: boolean;
}

export interface BeeResumeBundlesResult {
  beeId: string;
  epoch: BeeEpochRow;
  bundles: BeeResumeBundleRow[];
}

export interface ResumeBundlesStatus {
  enabled: boolean;
  keyFile: string;
  keyPresent: boolean;
  store: string;
  bees: number;
  bundles: number;
  bytes: number;
  objects: { objects: number; bytes: number; orphansSwept: number; measuredAt: number } | null;
}

export interface ChampionListResult {
  champions: MirrorChampionRow[];
}

export interface ChampionGetResult {
  champion: MirrorChampionRow;
  bee: ViewResult | null;
  homeObjects: ChampionHomeObjectRow[];
}

export interface ChampionPutResult extends DedupMarkers {
  champion: MirrorChampionRow;
  outcome: "created" | "updated" | "unchanged";
}

export interface ChampionStartResult extends DedupMarkers {
  champion: MirrorChampionRow;
  beeId: string;
  commandId: number | null;
  messageId: number | null;
  started: "spawned" | "revived" | "running";
  homeRestored: boolean;
  restoreSkipped: "home_not_empty" | "no_bundle" | "stale_epoch" | "restore_failed" | null;
  epoch: number;
  replacedBeeId: string | null;
}

export interface ChampionArchiveResult extends DedupMarkers {
  champion: MirrorChampionRow;
  commandId: number | null;
}

export interface ChampionDeleteResult extends DedupMarkers {
  champion: MirrorChampionRow;
}

export interface ChampionFenceResult extends DedupMarkers {
  champion: MirrorChampionRow;
  commandId: number | null;
  stopped: boolean;
}

/** Largest home bundle `champion.export` answers and `champion.start` accepts in one frame. */
export const CHAMPION_HOME_BYTES_MAX = 32 * 1024 * 1024;

export interface ChampionExportResult {
  champion: MirrorChampionRow;
  template: MirrorTemplateRow | null;
  /** The pointer row of the bundle carried in `homeBytes`; null when the home was never bundled and is empty. */
  home: ChampionHomeObjectRow | null;
  /** base64 of the zstd tar object; its sha256 is `home.ref`. */
  homeBytes: string | null;
}

export const TRANSCRIPT_SEGMENTS_MAX_ROWS = 10_000;

export interface TranscriptSegmentsParams {
  beeId: string;
  afterOrdinal?: number;
  limit?: number;
  last?: number;
  beforeOrdinal?: number;
}

export interface TranscriptSegmentsResult {
  beeId: string;
  segments: TranscriptSegmentObjectRow[];
  store: { kind: "directory"; root: string } | null;
  cursor: TranscriptSegmentCursorRow | null;
  historyStartLine: number | null;
}

export interface DeployInfoResult {
  localSecurity?: {peerCredentials: import("./peerCredentials.ts").PeerCredentialStatus; localTrust: "off" | "ready" | "registration_key_unavailable"};
  identity?: BuildIdentity;
  transcriptSegments?: TranscriptSegmentsStatus;
  resumeBundles?: ResumeBundlesStatus;
  champions?: { enabled: boolean; homeSync: boolean; homes: { objects: number; bytes: number; orphansSwept: number; staleHomes: number; staleHomesSwept: number; measuredAt: number } | null };
  protocol: string;
  /** v16 (additive): the capability tags this daemon offers (also in the hello). */
  capabilities: readonly DaemonCapability[];
  /** Additive: this node's durable id (the `authorityNodeId` / `nodeId` the lease verbs accept for it). */
  nodeId?: string;
  /** Additive (H7): the gateways registered through `gateway.register` and the installed skill tree. */
  gateways?: GatewayRow[];
  skills?: SkillTreeRow | null;
  store?: { schemaVersion: number; minReaderSchema: number };
  daemonVersion: string;
  nodeVersion: string;
  pid: number;
  startedAt: number;
  instanceId: string;
  dataDir: string;
  socketPath: string;
  storePath: string;
  /** Additive (P7): free space of the Cells volume and the last retention pass; null when unmeasurable. */
  cellDisk?: CellDiskStatus | null;
  capacity?: NodeCapacity | null;
  processCpu?: import("./processCpu.ts").ProcessCpu | null;
}

/**
 * `node.harnesses {}` — the node's honest per-harness capability facts:
 * whether each configured agent's executable is actually runnable BY THIS
 * DAEMON, where it resolved from, and (when cheaply probeable) its version.
 * Resolution uses the exact core rule the spawn path uses (F8: probe truth
 * == spawn truth); a stale bun/mise leftover is therefore visible as
 * `source:"fallback"` + its real path instead of masquerading as a working
 * install. `version` is a bounded `--version` of the resolved binary,
 * cached by (path, mtime); null when absent or the probe fails.
 */
export interface NodeHarnessesResult {
  harnesses: HarnessFact[];
}

export interface HarnessFact {
  /** Agent/harness name from the node's `agents` config. */
  harness: string;
  /** The configured command, before resolution. */
  command: string;
  /** Whether the daemon can resolve a runnable executable right now. */
  present: boolean;
  /** Resolved absolute path (the exact path a spawn would exec); null when absent. */
  path: string | null;
  source: ExecutableResolutionSource | null;
  version: string | null;
  /**
   * Why this node cannot run the harness even when its CLI is installed
   * (Muse on macOS: one Keychain login per OS user, so accounts cannot be
   * isolated); null when nothing rules it out. An unavailable harness is
   * never executed, so its `version` is null.
   */
  unavailable: string | null;
  /**
   * Whether `account.import {harness}` would find this computer's own sign-in
   * to adopt right now: the same check it runs (the vendor home's primary
   * credential file, or the Keychain item for Claude on macOS). False when the
   * harness offers no native account on this node.
   */
  nativeLogin: boolean;
  subscriptionLogin?: boolean;
}

export interface HealthResult {
  childHealth?: import("./childHealth.ts").ChildHealth;
  confinement?: {strict: boolean; reasons: string[]; bwrap: {path: string | null; setuid: boolean}};
  paneInputUnknown?: number;
  deliveryHoldUnknown?: number;
  deliveryHeld?: import("../../core/src/deliveryConfirmationTypes.ts").DeliveryHoldCounts;
  deliveryPrepareAuditUnknown?: number;
  deliveryFileHelper?: {state: "ready" | "delivery_file_helper_unavailable"; target: string; artifactPath: string};
  identityDiagnostic?: {warning: "process_identity_unresolved" | null; count: number};
  localSecurity?: {peerCredentials: import("./peerCredentials.ts").PeerCredentialStatus; localTrust: "off" | "ready" | "registration_key_unavailable"};
  protocol: string;
  pid: number;
  startedAt: number;
  uptimeMs: number;
  ticks: number;
  lastTickAt: number | null;
  tickErrors: number;
  stopping: boolean;
  lastBoot: BootReport | null;
  i1Violations: number;
  bees: { total: number; active: number; archived: number };
  naming?: NamingHealth;
  /** Additive (P7): free space of the Cells volume and the last retention pass; null when unmeasurable. */
  cellDisk?: CellDiskStatus | null;
  capacity?: NodeCapacity | null;
  scheduling?: import("../../core/src/processScheduling.ts").SchedulingStatus;
  processCpu?: import("./processCpu.ts").ProcessCpu | null;
  boot: DaemonReadyBoot;
}

export type DaemonBootPhase = "store_backup" | "store_backup_verify" | "store_migrate" | "boot_reconcile";

export interface DaemonBootProgress {
  bytesDone: number;
  bytesTotal: number;
  fraction: number;
}

export interface DaemonStartingBoot {
  state: "starting";
  phase: DaemonBootPhase;
  phaseStartedAt: number;
  schemaFrom: number | null;
  schemaTo: number | null;
  progress: DaemonBootProgress | null;
  etaMs: number | null;
}

export interface DaemonReadyBoot {
  state: "ready";
  readyAt: number;
}

export interface StartingHealthResult {
  protocol: string;
  pid: number;
  startedAt: number;
  uptimeMs: number;
  boot: DaemonStartingBoot;
}

export type HealthResponse = HealthResult | StartingHealthResult;

export function isStartingHealth(health: HealthResponse): health is StartingHealthResult {
  return health.boot?.state === "starting";
}

function bootBytes(bytes: number): string {
  return bytes >= 1e9 ? `${(bytes / 1e9).toFixed(1)} GB` : `${Math.round(bytes / 1e6)} MB`;
}

function bootDuration(ms: number): string {
  const seconds = Math.max(1, Math.round(ms / 1000));
  return seconds < 90 ? `${seconds}s` : `${Math.round(seconds / 60)} min`;
}

const BOOT_PHASE_WORDS: Record<DaemonBootPhase, string> = {
  store_backup: "backing up the store",
  store_backup_verify: "verifying the store backup",
  store_migrate: "migrating the store",
  boot_reconcile: "re-adopting sessions",
};

export function describeStartingBoot(boot: DaemonStartingBoot, now: number = Date.now()): string {
  const upgrade = boot.schemaFrom !== null && boot.schemaTo !== null ? ` before the schema ${boot.schemaFrom}→${boot.schemaTo} upgrade` : "";
  const progress = boot.progress ? `, ${bootBytes(boot.progress.bytesDone)} of ${bootBytes(boot.progress.bytesTotal)} (${Math.floor(boot.progress.fraction * 100)}%)` : "";
  const eta = boot.etaMs !== null ? `, about ${bootDuration(boot.etaMs)} left` : "";
  return `Honeybee is starting: ${BOOT_PHASE_WORDS[boot.phase]}${boot.phase === "boot_reconcile" ? "" : upgrade}${progress}${eta} (${bootDuration(now - boot.phaseStartedAt)} in this step). Sessions keep running.`;
}

export type NamingHealth = { state: "ok" | "off" } | { state: "disabled"; reason: string };

export interface SnapshotResult {
  tells?: import("../../core/src/humanOutputTypes.ts").BeeTellRow[];
  reactions?: import("../../core/src/humanOutputTypes.ts").BeeReactionRow[];
  mailBatchingPolicies?: import("../../core/src/types.ts").MailBatchingPolicy[];
  mailBatches?: import("../../core/src/types.ts").MailBatch[];
  humanFirstPolicies?: import("../../core/src/types.ts").HumanFirstPolicy[];
  threadOperations: ThreadOperationView[];
  seq: number;
  views: ViewResult[];
  capacity?: NodeCapacity | null;
  /** Mirror-shaped registry rows (WP6a): store rows verbatim, snapshot-consistent with `seq`. */
  templates: MirrorTemplateRow[];
  champions?: MirrorChampionRow[];
  /** v6 (additive): questions + seals, store rows verbatim, snapshot-consistent with `seq`. */
  questions: MirrorQuestionRow[];
  seals: MirrorSealRow[];
  /** v7 (additive): accounts + latest limits, store rows verbatim. */
  accounts: MirrorAccountRow[];
  accountLimits: MirrorAccountLimitsRow[];
  /** v28 (additive): durable automatic-account admission holds and receipts. */
  accountAdmissions: MirrorAccountAdmissionRow[];
  quotaRecoveries?: import("../../core/src/types.ts").QuotaRecoveryRow[];
  /** v11 (additive): agent task lists + per-bee auto-supply, store rows verbatim. */
  tasks: MirrorTaskRow[];
  taskSupply: MirrorTaskSupplyRow[];
  /** v16 (additive): account login flows, store rows verbatim. */
  loginFlows: MirrorLoginFlowRow[];
  /** v21 (additive): Cell registry + move aggregate. */
  cells: CellRow[];
  beeMoves: BeeMoveView[];
  /** v23 (additive): handoff receipts + transcript segments (store rows verbatim). */
  beeHandoffs: BeeHandoffView[];
  transcriptSegments: TranscriptSegmentRow[];
  /** v24 (additive): every action view + per-bee queue summary. */
  actions: ActionView[];
  actionQueues: ActionQueueView[];
}

// ---------------------------------------------------------------------------
// Template / package verb shapes (WP6a)
// ---------------------------------------------------------------------------

export interface TemplateListResult {
  templates: MirrorTemplateRow[];
}

export interface TemplateGetResult {
  template: MirrorTemplateRow;
}

export interface TemplatePutResult extends DedupMarkers {
  template: MirrorTemplateRow;
  outcome: "created" | "updated" | "unchanged";
}

export interface TemplateDeleteResult extends DedupMarkers {
  template: MirrorTemplateRow;
}

export interface TemplateExportResult {
  /** The parsed package document. */
  package: TemplatePackage;
  /** Canonical serialized text (what belongs in a file, byte-stable). */
  text: string;
}

export interface TemplateImportResult extends DedupMarkers {
  template: MirrorTemplateRow;
  outcome: "created" | "updated" | "unchanged";
}

export type ImportLocalConfigResult = LocalConfigImportReport & DedupMarkers;

// ---------------------------------------------------------------------------
// Cell verb shapes (WP6 §5.1 / spec 05 points 4 + 6)
// ---------------------------------------------------------------------------

/**
 * `cell.capture` — params `{ beeId, targetBranch, mode: "merge"|"rebase",
 * idempotencyKey? }`. Result = the driver's CaptureReport verbatim (plus the
 * dedup markers): refusals (`target_checked_out` | `target_moved` |
 * `no_cell_head`) and conflicts are RESULTS, never `ok:false` errors, so a
 * replayed key returns the same report. A failed land leaves the origin's
 * ref set bit-identical (A1). Errors: `bee_not_found`; `invalid_request`
 * for a bee that is not on the cell substrate / a bad mode.
 */
export type CellCaptureMode = "merge" | "rebase";

/**
 * Cell results carry their OWN `status` (the report outcome), so they take
 * only the `deduped` replay marker — withIdempotency never overlays the
 * command status onto a result that already has a status of its own.
 */
export interface CellDedupMarker {
  deduped?: boolean;
}

/** `cell.capture` params. */
export interface CellCaptureParams {
  beeId: string;
  /** Branch in the origin to land onto (created if absent). */
  targetBranch: string;
  mode: CellCaptureMode;
  idempotencyKey?: string;
}

export interface CellCaptureResult extends CellDedupMarker {
  status: "landed" | "nothing_to_capture" | "conflict" | "refused";
  targetBranch: string;
  mode: CellCaptureMode;
  /** The cell HEAD that was captured. */
  cellHead: string | null;
  /** The target tip the operation started from (null = branch created). */
  baseTarget: string | null;
  /** The commit the target branch now points at (landed only). */
  resultSha: string | null;
  /** Conflicted paths (conflict only) — staged for the operator, never auto-resolved. */
  conflicts: string[];
  /** Refusal reason (refused only). */
  reason: "target_checked_out" | "target_moved" | "no_cell_head" | null;
}

/** The driver's DirtyReport verbatim (A2 — the three causes). */
export interface CellDirtyReport {
  dirty: boolean;
  /** Uncommitted working-tree changes in the space. */
  uncommitted: boolean;
  /** Cell HEAD, or any local branch tip, holds commits that are neither in the origin nor landed there under other SHAs. */
  unpushed: boolean;
  /** v31 — `git stash list` is not empty. */
  stashed: boolean;
  /** v31 — local branches whose tip the origin does not contain. */
  unlandedBranches: string[];
  /** The commits behind `unpushed`, newest first, at most 20. */
  unlandedCommits: Array<{ sha: string; subject: string }>;
  /** How many unlanded commits there are in total. */
  unlandedCommitCount: number;
  /** The origin could not be consulted (missing/moved) — treated as dirty. */
  originUnknown: boolean;
}

/**
 * `cell.remove` — params `{ beeId, force?, idempotencyKey? }`. `deleted` =
 * the cell directory is gone AND the bee's lifecycle `delete` was enqueued
 * in the same call (`commandId`); `refused` = dirty without force (report
 * carries the causes; nothing changed; `commandId` null); `absent` = no
 * cell on disk (bee delete still enqueued). A bee with a live runtime is
 * `runtime_refused` (stop it first); a non-cell bee is `invalid_request`.
 */
/** `cell.remove` params. `force` = the `--force` equivalent (A2). */
export interface CellRemoveParams {
  beeId: string;
  force?: boolean;
  idempotencyKey?: string;
}

export interface CellRemoveResult extends CellDedupMarker {
  status: "deleted" | "refused" | "absent";
  forced: boolean;
  report: CellDirtyReport | null;
  /** The lifecycle delete command (deleted | absent). */
  commandId: number | null;
}

export type { BeeMoveView, CellRow, LocalRepoIdentity };

export interface BeeMoveParams {
  beeId: string;
  idempotencyKey: string;
  expected: { placementVersion: number; cellId: string };
  destination: {
    kind: "local_checkout";
    cwd: string;
    repository: LocalRepoIdentity;
    observedHead: string;
  };
}

export type BeeMoveResult = BeeMoveView & { deduped?: boolean };

export interface CellExecParams {
  cellId: string;
  idempotencyKey: string;
  argv: string[];
  cwd?: string;
  timeoutMs?: number;
}

export interface CellExecResult {
  id: string;
  cellId: string;
  status: CellOpStatus;
  exitCode: number | null;
  stdout: string;
  stderr: string;
  truncated: boolean;
  timeoutMs: number;
  reason: "no_cell" | "cell_runtime_live" | "busy" | "argv_invalid" | "containment" | "secret_execution_containment_unavailable" | null;
  deduped?: boolean;
}

export interface CellRetainedRemoveParams {
  cellId: string;
  idempotencyKey: string;
  force?: boolean;
}

export interface CellRetainedRemoveResult {
  cell: CellRow;
  status: "deleted" | "refused" | "absent";
  forced: boolean;
  report: CellDirtyReport | null;
  deduped?: boolean;
}

/**
 * v31 — Cell retention. `cell.gc` plans a pass over every registry Cell on
 * this node; `dryRun` (default true) only reports. `apply` evicts the planned
 * Cells now (bounded by `maxPerPass`), re-checking each precondition at the
 * moment of eviction. Verdicts and hold reasons are closed vocabularies.
 */
export interface CellGcParams {
  dryRun?: boolean;
  /**
   * `true`: a census — every present Cell inspected and its bytes walked.
   * `false`: never walk bytes. Absent: inspect only Cells a verdict can act on;
   * bytes are walked only when the byte budget can bind by `statfs`.
   */
  measure?: boolean;
}

export const CELL_GC_VERDICTS = ["evict", "remove_retained", "hold", "keep"] as const;
export type CellGcVerdict = (typeof CELL_GC_VERDICTS)[number];

export const CELL_GC_REASONS = [
  "archived_age",
  "stopped_age",
  "retained_age",
  "byte_budget",
  "too_young",
  "policy_disabled",
  "runtime_live",
  "op_in_flight",
  "move_in_flight",
  "handoff_in_flight",
  "dirty_uncommitted",
  "dirty_unlanded",
  "dirty_stash",
  "dirty_origin_unknown",
  "not_provisioned",
  "absent",
  "already_evicted",
  "already_removed",
  "unregistered",
  "inspect_failed",
  "bee_deleted",
  "pass_limit",
  "disk_pressure",
  "wip_unconfirmed",
  "wip_incomplete",
  "work_over_cap",
  "work_unbundleable",
  "work_bundle_failed",
  "operator",
  "git_active",
] as const;
export type CellGcReason = (typeof CELL_GC_REASONS)[number];

/** What git calls work in a Cell, measured at inspection: the bundle an eviction would save. */
export interface CellGcWork {
  /** Local commits no origin ref reaches. */
  commits: number;
  /** Stash entries, bundled and stored back on restore. Absent on older daemons. */
  stashes?: number;
  /** Changed entries as `git status` lists them (a collapsed untracked directory counts once). */
  paths: number;
  modified: number;
  untracked: number;
  /** Apparent bytes of the changed paths the bundle would store. */
  capturedBytes: number;
  largest: Array<{ path: string; bytes: number }>;
  /** Why the work cannot be bundled, when it cannot. */
  refusal: string | null;
  refusalDetail: string | null;
  /** The eviction will save a bundle before removing the checkout. */
  bundled: boolean;
}

export interface CellGcItem {
  cellId: string | null;
  parkedAt?: number | null;
  beeId: string;
  beeName: string;
  beeLifecycle: Lifecycle;
  runtimeState: RuntimeState | null;
  cellState: CellState | null;
  wrapperDir: string;
  originRepo: string | null;
  head: string | null;
  /** Allocated bytes (du -sk semantics); null when not measured or absent. */
  bytes: number | null;
  /** Reference instant the age was computed from (archivedAt / last stop / retainedAt). */
  idleSince: number | null;
  verdict: CellGcVerdict;
  reason: CellGcReason;
  report: CellDirtyReport | null;
  /** The facts behind `report.uncommitted`; absent when the Cell was settled without an inspection or on older daemons. */
  workingTree?: { modifiedFiles: number; untrackedFiles: number; leftoverPaths: string[] } | null;
  /** HEAD itself holds unlanded commits (false when only side branches do); absent as above. */
  headUnlanded?: boolean;
  /** Git-ignored `.env` / `.env.*` files eviction preserves under `<data-dir>/cell-env/` and revive restores. */
  envFiles: string[];
  trim: { entries: CellGcPathBytes[]; bytes: number | null; planned: boolean };
  install?: { entries: CellGcPathBytes[]; bytes: number | null };
  keep: { entries: CellGcPathBytes[]; bytes: number | null };
  /** Ignored agent leftovers (`leftoverPatterns`): deleted on eviction, parked in purge mode. Absent on older daemons. */
  disposable?: { entries: CellGcPathBytes[]; bytes: number | null };
  /** The bee's scratch dir (HIVE_SCRATCH, its TMPDIR) outside the Cell: removed with the Cell on eviction, never captured or kept. Null when absent or the node has no bee tmp; bytes null unless measured. Absent on older daemons. */
  scratch?: { path: string; bytes: number | null } | null;
  /** The Cell's work and what the eviction does with it; null when settled without an inspection. Absent on older daemons. */
  work?: CellGcWork | null;
  /** The hold the row records (`cells.hold_detail`), kept for a Cell settled without a new inspection. Absent on older daemons. */
  holdDetail?: CellHoldDetail | null;
}

export interface CellGcPathBytes {
  path: string;
  bytes: number | null;
  sharedBytes?: number | null;
}

export interface CellGcOutcome {
  cellId: string | null;
  beeId: string;
  wrapperDir: string;
  status: "evicted" | "removed" | "refused" | "absent" | "failed";
  reason: string | null;
  bytes: number | null;
  envFiles: string[];
  keptPaths: string[];
  /** The work bundle saved before the checkout was removed; null when the Cell held no work. Absent on older daemons. */
  workBundle?: { sha: string | null; bytes: number; commits: number; paths: number } | null;
}

export type CellGcStaleStatus = "planned" | "removed" | "failed" | "kept";

/** Kept ignored files and work bundles past their windows: what the pass deletes, or would. */
export interface CellGcStale {
  keeps: Array<{ spaceName: string; cellId: string | null; beeId: string | null; ageMs: number; status: CellGcStaleStatus; reason: string | null }>;
  bundles: Array<{ cellId: string; beeId: string | null; beeName?: string | null; ageMs: number; bytes: number; status: CellGcStaleStatus; reason: string | null; restorable?: boolean | null; missingPrerequisites?: string[] }>;
  /** Bundles the inspection budget left unchecked this pass. Absent on older daemons. */
  unchecked?: number;
}

export interface CellGcTrimOutcome {
  cellId: string | null;
  beeId: string;
  wrapperDir: string;
  status: "trimmed" | "refused" | "failed";
  reason: string | null;
  paths: string[];
  skipped: Array<{ path: string; why: string }>;
  bytes: number | null;
}

export type CellSpawnSpanOutcome = "output" | "ready" | "failed";

/**
 * Integer milliseconds per phase; null when the phase did not happen. Top
 * level adds up: spawnCall + queueWait + provision + envHooks + agentBoot =
 * ready; ready + firstOutput = total. The provisioning subphases (poolClaim …
 * restore) plus provisionOther add up to provision; cellPlan is inside
 * spawnCall.
 */
export interface CellSpawnSpanMs {
  spawnCall: number | null;
  cellPlan: number | null;
  queueWait: number | null;
  provision: number | null;
  poolClaim: number | null;
  gitImage: number | null;
  packCopy: number | null;
  hygiene: number | null;
  checkout: number | null;
  warm: number | null;
  restore: number | null;
  provisionOther: number | null;
  envHooks: number | null;
  agentBoot: number | null;
  firstOutput: number | null;
  ready: number | null;
  total: number | null;
}

export interface CellSpawnSpan {
  id: number;
  at: number;
  beeId: string;
  generation: number;
  harness: string;
  repoKey: string | null;
  outcome: CellSpawnSpanOutcome;
  poolHit: boolean;
  copyKind: "cow" | "cold" | null;
  copyMode: "image-cow" | "cow" | "clone" | null;
  gitImage: "hit" | "miss" | "refresh" | "off";
  fileCount: number | null;
  fileBucket: "lt1k" | "1k_5k" | "5k_20k" | "20k_100k" | "ge100k" | null;
  ms: CellSpawnSpanMs;
}

export interface CellSpawnMachine {
  os: string;
  arch: string;
  fs: string | null;
  cpus: number;
  memoryGb: number;
  nodeKind: "workstation" | "satellite" | "cloud";
}

export interface CellSpawnTimesResult {
  machine: CellSpawnMachine;
  spans: CellSpawnSpan[];
  next: number;
}

export interface CellGcResult {
  diagnostics?: CellGcPassDiagnostics;
  dryRun: boolean;
  plannedAt: number;
  policy: {
    enabled: boolean;
    archivedAfterMs: number;
    stoppedAfterMs: number | null;
    retainedAfterMs: number | null;
    maxBytes: number | null;
    maxPerPass: number;
    trimAfterMs: number | null;
    trimPatterns: string[];
    leftoverPatterns?: string[];
    purgeIgnoredOnPark?: boolean;
    evictionRequiresWip?: boolean;
    idleMs?: number;
    workBundle?: boolean;
    workBundleMaxBytes?: number;
    workBundleKeepMs?: number | null;
    keepMs?: number | null;
    mode?: "apply" | "plan";
    inspectBudgetMs?: number | null;
  };
  items: CellGcItem[];
  /** Kept files and work bundles past their windows (dry run: `planned`; apply: the outcome). Absent on older daemons. */
  stale?: CellGcStale;
  purge?: CellGcPurgeReport;
  totals: {
    cells: number;
    presentBytes: number | null;
    plannedCells: number;
    plannedBytes: number | null;
    heldCells: number;
    heldBytes: number | null;
    dirtyCells: number;
    trimCells: number;
    trimBytes: number | null;
    /** Planned evictions that save a bundle, the changed bytes they capture and the commits they carry. Absent on older daemons. */
    workCells?: number;
    workCapturedBytes?: number;
    workCommits?: number;
    /** Candidates the automatic pass's inspection budget left for the next pass (held `pass_limit`). Absent on older daemons. */
    budgetCut?: number;
  };
  /** Present only after apply. */
  outcomes: CellGcOutcome[] | null;
  trimOutcomes: CellGcTrimOutcome[] | null;
  /** Wall-clock of the inspection worker, for operator expectations. */
  inspectMs: number;
  /** Additive (P7): what kind of pass produced this result and how it ended. Absent on older daemons. */
  pass?: CellGcPassSummary;
}

export const CELL_GC_PASS_KINDS = ["scheduled", "pressure", "manual"] as const;
export type CellGcPassKind = (typeof CELL_GC_PASS_KINDS)[number];

export const CELL_GC_PASS_OUTCOMES = ["ok", "nothing_to_do", "floor_met", "floor_unmet", "failed", "dry_run"] as const;
export type CellGcPassOutcome = (typeof CELL_GC_PASS_OUTCOMES)[number];

export interface CellGcPassDiagnostics {
  errorCount: number;
  inspectErrors: number;
  applyErrors: number;
  refused: number;
  cellCount: number;
  truncated: boolean;
  byReason: Partial<Record<CellGcReason, number>>;
  byCell: Array<{
    cellId: string | null;
    beeId: string;
    reason: CellGcReason;
    verdict: CellGcVerdict;
    outcome: CellGcOutcome["status"] | CellGcTrimOutcome["status"] | null;
  }>;
}

export interface CellGcPassSummary {
  diagnostics?: CellGcPassDiagnostics;
  kind: CellGcPassKind;
  startedAt: number;
  endedAt: number;
  outcome: CellGcPassOutcome;
  evicted: number;
  /** Measured free-space delta of the Cells volume (statfs), never below 0; null when unmeasurable. */
  freedBytes: number | null;
  freeBefore: number | null;
  freeAfter: number | null;
  floorBytes: number | null;
  targetBytes: number | null;
  error: string | null;
}

/** In-flight pass progress, for `hive cell gc` streaming. Counts are for the Cells inspected so far. */
export interface CellGcProgress {
  kind: CellGcPassKind;
  dryRun: boolean;
  startedAt: number;
  total: number;
  inspected: number;
  planned: number;
  plannedBytes: number;
  held: number;
  heldBytes: number;
  dirty: number;
  byReason: Partial<Record<CellGcReason, { cells: number; bytes: number }>>;
}

/** Additive (P7) node disk status of the volume holding the Cells root, on `deployInfo` and `health`. */
export interface CellDiskStatus {
  root: string;
  totalBytes: number;
  freeBytes: number;
  /** null when the pressure trigger is off (both floor terms null). */
  floorBytes: number | null;
  targetBytes: number | null;
  belowFloor: boolean;
  /** The last pressure pass could not reach the floor and free space has not recovered since. */
  floorUnmet: boolean;
  /** Additive (P7b): a configured floor term that was ignored, e.g. `minFreeBytes` not below the volume size. */
  floorWarning?: string | null;
  checkedAt: number;
  currentPass: CellGcProgress | null;
  lastPass: CellGcPassSummary | null;
}

/** `cell.evict` — evict ONE bee's Cell now (the dirty guard applies unless `force`). */
export interface CellEvictParams {
  beeId: string;
  force?: boolean;
  idempotencyKey: string;
}

export interface CellEvictResult {
  cell: CellRow | null;
  status: "evicted" | "refused" | "absent";
  forced: boolean;
  report: CellDirtyReport | null;
  bytes: number | null;
  envFiles: string[];
  keptPaths: string[];
  reason?: string | null;
  workBundle?: { sha: string | null; bytes: number; commits: number; paths: number } | null;
  deduped?: boolean;
}

/** `cell.keep.remove` — delete kept ignored files (`cell-keep/`) of one evicted bee, or of every Cell that is not active. */
/** `cell.work.verify` — check one bee's work bundle (or, with `all`, every bundle on disk) against its origin in a throwaway directory. Read-only: nothing in the origin, the bundle or any Cell is written. */
export interface CellWorkVerifyParams {
  beeId?: string;
  all?: boolean;
}

export interface CellWorkVerifyAllResult {
  items: Array<{ beeId: string | null; beeName: string | null; cellId: string; status: "ok" | "failed" | "no_bundle" | "orphaned"; bundleBytes: number; commits: number; paths: number; stashes: number; problem: string | null }>;
  totals: { bundles: number; ok: number; failed: number; orphaned: number; bytes: number };
}

/** `cell.work.rewrite` — cut existing bundles against the origin's landing targets without their Cells. Dry run unless `apply`. */
export interface CellWorkRewriteParams {
  beeId?: string;
  all?: boolean;
  apply?: boolean;
}

export const CELL_WORK_REWRITE_STATUSES = ["rewrite", "rewritten", "unchanged", "unrestorable", "no_bundle", "orphaned", "failed"] as const;
export type CellWorkRewriteStatus = (typeof CELL_WORK_REWRITE_STATUSES)[number];

export interface CellWorkRewriteResult {
  dryRun: boolean;
  items: Array<{ beeId: string | null; beeName: string | null; cellId: string; status: CellWorkRewriteStatus; oldBytes: number; newBytes: number | null; oldPrerequisites: number; newPrerequisites: number; missing: string[]; problems: string[] }>;
  totals: { bundles: number; rewrite: number; unchanged: number; unrestorable: number; failed: number; bytesBefore: number; bytesAfter: number };
}

export interface CellWorkVerifyResult {
  cell: CellRow;
  status: "ok" | "failed" | "no_bundle";
  bundlePath: string;
  bundleBytes: number;
  createdAt: number | null;
  commits: number;
  paths: number;
  stashes: number;
  prerequisites: { count: number; missing: string[] };
  refs: Array<{ ref: string; expected: string; got: string | null; source: "bundle" | "origin"; ok: boolean }>;
  workTree: { expected: string | null; got: string | null; ok: boolean };
  indexTree: { expected: string; got: string | null; ok: boolean };
  connectivity: boolean;
  problems: string[];
}

export interface CellKeepRemoveParams {
  beeId?: string;
  all?: boolean;
}

export interface CellKeepRemoveResult {
  removed: Array<{ spaceName: string; cellId: string | null; beeId: string | null; bytes: number | null }>;
  skipped: Array<{ spaceName: string; reason: string }>;
}

export const CELL_PARK_MODES = ["trim", "purge"] as const;
export type CellParkMode = (typeof CELL_PARK_MODES)[number];

export interface CellParkParams {
  beeId: string;
  idempotencyKey: string;
}

export interface CellParkResult {
  cell: CellRow | null;
  status: "parked" | "nothing_to_park" | "absent";
  mode: CellParkMode;
  paths: string[];
  skipped: Array<{ path: string; why: string }>;
  bytes: number | null;
  sharedBytes: number | null;
  envFiles: string[];
  deduped?: boolean;
}

export interface CellGcPurgeReport {
  mode: CellParkMode;
  cells: number;
  trimBytes: number | null;
  installBytes: number | null;
  installSharedBytes: number | null;
  otherIgnoredBytes: number | null;
  otherIgnored: Array<{ name: string; cells: number; paths: number; bytes: number | null }>;
}

export type { BeeHandoffView, BeeHandoffStopAt, BeeHandoffWake, BeeHandoffSeed, TranscriptSegmentRow };

/**
 * `bee.handoff` (capability `bee.handoff.v1`) — hand the SAME bee to a fresh
 * provider thread, optionally on another harness (Codex → Claude). Identity,
 * name/handle, tags, parent, mailbox, Cell/placement, dirty files and the
 * history all stay; only execution ownership changes. Idempotent by the
 * REQUIRED caller key: same key + same canonical request → the original
 * receipt (`deduped: true`), same key + different request →
 * `idempotency_conflict`. Replay works across daemon restarts and lost
 * responses (the receipt is durable at admission).
 *
 * Validation happens BEFORE anything changes (source untouched on refusal):
 * `invalid_request` (unknown agent / bad args / bad stopAt), `stale_generation`
 * (expected.generation or expected.agent mismatch — the CAS), `handoff_in_progress`,
 * `move_in_progress`, `lifecycle_refused` (archived bee), `account_not_found` /
 * `account_paused` / `harness_mismatch` / `account_unavailable` (target
 * account resolution for the TARGET harness: explicit id, `auto` (default),
 * `rr`, or null = unbound).
 *
 * Phases (BeeHandoffView.phase; deltas via the bee.handoff_* audit kinds):
 *   stopping    — the source generation is quiesced at the boundary: `stopAt`
 *                 `idle` (default) waits for its current turn to end, `now`
 *                 stops it immediately. Wakes, starts and deliveries are fenced;
 *                 `send` keeps inserting (FIFO preserved). Operator stop /
 *                 archive / delete / revive supersede (failed + superseded).
 *   summarizing — source stopped and its process gone; the context artifact
 *                 is built off the RPC path (durable facts + a bounded read of
 *                 the source transcript).
 *   starting    — the switch tx committed: source segment closed, target
 *                 segment opened with its own log file, bee flipped to the
 *                 target harness/args/account with NO provider thread, the seed
 *                 mailbox row inserted, the fenced revive enqueued. The target
 *                 runtime receives the seed first; queued user mail follows in
 *                 its original order.
 *   complete    — the seed was accepted by the target runtime.
 *   failed      — typed `failure {stage, code, detail}`. Before the switch the
 *                 bee is unchanged (still its old harness, stopped): fenced
 *                 mail re-arms its wake and a source that was live at admission
 *                 is revived automatically. After the switch the bee stays on
 *                 the target with the seed queued; `revive` or new mail retries.
 *
 * Provider thread ids are never reused across harnesses: the source thread id
 * is recorded on the closed transcript segment; the target boots fresh.
 */
export interface BeeHandoffParams {
  beeId: string;
  idempotencyKey: string;
  expected: { generation: number; agent?: string };
  target: {
    agent: string;
    /** Per-bee harness args for the target; omitted = keep the bee's args for a same-family handoff, none for cross-family. */
    args?: string[] | null;
    /** Target-harness account selector: explicit id, 'auto' (default), 'rr', or null = unbound. */
    account?: string | null;
    /** Optional env patch applied over the bee's env (string sets, null removes; harness home env stays Honeybee-managed). */
    env?: Record<string, string | null>;
  };
  /** Operator instruction carried into the context artifact and the seed. */
  instruction?: string;
  stopAt?: BeeHandoffStopAt;
  /** 'now' (default) revives immediately; 'on_mail' completes stopped and wakes on the next message (requires seed 'none'). */
  wake?: BeeHandoffWake;
  /** 'extractive' (default for wake 'now') inserts a handoff.seed row; 'none' (default for wake 'on_mail') starts without one. */
  seed?: BeeHandoffSeed;
  /** Fresh, complete all-other-nodes facts required when active automatic allocation applies. */
  allocationContext?: AccountAllocationContext;
  /** Active-mode automatic placement claim minted by the stable allocator owner. */
  allocationClaim?: AccountAdmissionClaim;
  /** `claude.connectors.v1`: replace (object) or revoke (null) the bee's grant with this handoff. */
  claudeConnectorsAttestation?: ClaudeConnectorsAttestationParam | null;
}

export type BeeHandoffResult = BeeHandoffView & { deduped?: boolean; allocation?: AccountAllocationReceipt; allocationClaimId?: string };

/** `bee.handoff.get {handoffId}` → BeeHandoffView; unknown id → `handoff_not_found`. */
export type BeeHandoffGetResult = BeeHandoffView;

// ---------------------------------------------------------------------------
// v24 — durable per-bee action queue (capability `bee.actions.v1`).
// Full contract: docs/design/action-queue-contract.md.
// ---------------------------------------------------------------------------

export type { ActionDefinition, ActionQueueView, ActionStatus, ActionView };

/** One item of `action.enqueue`. Inputs may hold `{$ref:{item:<earlier index>, output}}` or `{$ref:{action:<id>, output}}`. */
export interface ActionEnqueueItem {
  kind: string;
  /** Definition version; omitted = the newest built-in. */
  version?: number | null;
  inputs?: Record<string, unknown>;
  /** Client correlation handle echoed on the view (Waggle outbox id, palette entry id, …). */
  clientRef?: string | null;
  title?: string | null;
}

/**
 * `action.enqueue {beeId, idempotencyKey, items}` — accept one ordered
 * sequence (a single action is a one-item sequence). Appended after the bee's
 * current tail; concurrent requests order by commit. Same key + same
 * canonical request hash replays the original acceptance (`deduped: true`),
 * also after a daemon restart; same key + different hash →
 * `idempotency_conflict`. Errors: `bee_not_found`, `action_kind_unknown`,
 * `invalid_request` (bad inputs / forward or unknown `$ref`).
 */
export interface ActionEnqueueParams {
  beeId: string;
  idempotencyKey: string;
  items: ActionEnqueueItem[];
}

export interface ActionEnqueueResult {
  actions: ActionView[];
  queue: ActionQueueView;
  deduped: boolean;
}

/** `action.get {actionId}` → `action_not_found` when absent. */
export interface ActionGetResult {
  action: ActionView;
}

/** `action.list {beeId?, statuses?}` — lane order (bee, position). */
export interface ActionListResult {
  actions: ActionView[];
}

/** `action.definitions {}` — the built-in registry (kind@version, executor, inputs, outputs). */
export interface ActionDefinitionsResult {
  definitions: ActionDefinition[];
}

/** `action.cancel {actionId, force?, idempotencyKey?}` — see controls.cancel / controls.forceCancel. */
export interface ActionCancelResult extends DedupMarkers {
  action: ActionView;
  applied: boolean;
}

/** `action.reorder {beeId, order: string[], idempotencyKey?}` — exactly the queued ids, new order. */
export interface ActionReorderResult extends DedupMarkers {
  actions: ActionView[];
}

/** `action.retry {actionId, force?, idempotencyKey?}` — a NEW attempt (see controls.retry / controls.forceRetry). */
export interface ActionRetryResult extends DedupMarkers {
  action: ActionView;
}

/**
 * `action.complete {actionId, outputs?, detail?, idempotencyKey?}` — the
 * operator settles the CURRENT attempt of an open agent action as
 * `succeeded`, as if the agent had reported it (`result.receipt =
 * {completedBy: "operator"}`). Allowed when `controls.complete` (agent
 * executor; `running`, or `waiting` on input — the open question is
 * answered); otherwise `action_refused`; terminal → quiet `applied: false`.
 * Outputs are validated like a report (`invalid_request` when a required one
 * is missing). For `commit`, an omitted `commitSha` (and `branch`) is filled
 * from the bee's checkout HEAD (the Cell space for Cell bees); an unreadable
 * HEAD is `invalid_request`. A late agent report for the attempt dedupes
 * (same outcome) or is refused (different outcome).
 */
export interface ActionCompleteParams {
  actionId: string;
  outputs?: Record<string, string> | null;
  detail?: string | null;
  idempotencyKey?: string;
}

export interface ActionCompleteResult extends DedupMarkers {
  action: ActionView;
  applied: boolean;
}

/** `action.queue.get {beeId}` — the summary (a bee that never queued has a default, unpaused summary). */
export interface ActionQueueGetResult {
  queue: ActionQueueView;
}

/** `action.queue.pause|resume {beeId, idempotencyKey?}` — pausing stops RELEASES only; active work continues. */
export interface ActionQueueControlResult extends DedupMarkers {
  queue: ActionQueueView;
  applied: boolean;
}

export type ActionReportKind = "progress" | "question" | "result";
export type ActionReportOutcome = "succeeded" | "failed" | "uncertain";

/**
 * `action.report` — the authenticated result path. The agent calls it from
 * inside its runtime (`hive action report …`; the CLI binds `beeId` from
 * HIVE_BEE_ID) with the attempt token carried in the delivered instruction;
 * an external executor calls it after `action.claim` with `executor` and the
 * claim token. `attempt` must be the action's current attempt
 * (`action_stale_attempt` otherwise) and the token must match
 * (`action_unauthorized`). A repeated result with the same outcome is a
 * quiet `deduped`; a different outcome for a settled attempt is
 * `action_refused`. Missing/invalid required outputs are `invalid_request`
 * and leave the action running.
 */
export interface ActionReportParams {
  actionId: string;
  attempt: number;
  token: string;
  /** Agent reports: the reporting bee (must own the action). */
  beeId?: string | null;
  /** Executor reports: the claimant's name. */
  executor?: string | null;
  kind: ActionReportKind;
  /** progress: the note. */
  note?: string | null;
  /** question: opens a `questions` row; the action waits (`input`) until `question.answer`. */
  question?: { text: string; options?: string[] | null } | null;
  /** result: */
  outcome?: ActionReportOutcome | null;
  outputs?: Record<string, unknown> | null;
  receipt?: Record<string, unknown> | null;
  detail?: string | null;
  failure?: { code?: string | null; detail?: string | null; retryable?: boolean | null } | null;
  idempotencyKey?: string;
}

export interface ActionReportResult extends DedupMarkers {
  action: ActionView;
  accepted: true;
  /** False when the report changed nothing (duplicate). */
  applied: boolean;
  question: MirrorQuestionRow | null;
}

/**
 * `action.claim {executor, actionId?, kinds?, beeId?}` — an external
 * executor takes the oldest offered attempt (status `waiting`/`executor`)
 * matching the filter, or the named action. Returns null when nothing is
 * offered. Re-claiming by the same executor is idempotent (`deduped`);
 * another executor's attempt is `action_claimed`. The claimant must then
 * `action.report` with `executor` + `token`.
 */
export interface ActionClaimParams {
  executor: string;
  actionId?: string | null;
  kinds?: string[] | null;
  beeId?: string | null;
}

export interface ActionClaimResult {
  claim: { action: ActionView; attempt: number; token: string; resolvedInputs: Record<string, unknown>; deduped: boolean } | null;
}

export class RpcError extends Error {
  readonly code: RpcErrorCode;
  readonly details?: Record<string, unknown>;

  constructor(code: RpcErrorCode, message: string, details?: Record<string, unknown>) {
    super(message);
    this.name = "RpcError";
    this.code = code;
    this.details = details;
  }
}

export interface ThreadOperationResult { operation: ThreadOperationView; deduped: boolean; allocation?: AccountAllocationReceipt; allocationClaimId?: string; }

/** Dispatch to the source owner; sourceNode is relative to that daemon. */
export interface ThreadForkParams {
  beeId: string;
  sourceProviderSessionId: string;
  idempotencyKey: string;
  sourceNode?: "local";
  name?: string;
  allocationContext?: AccountAllocationContext;
  successorBeeId?: string;
  allocationClaim?: AccountAdmissionClaim;
}
export interface ThreadHandoffParams extends ThreadForkParams { instruction: string; }
export interface ThreadOperationGetResult { operation: ThreadOperationView; }
export interface ThreadOperationRetryParams { operationId: string; idempotencyKey: string; }
export interface ThreadTranscriptParams { operationId: string; offset?: number; limitBytes?: number; }
export interface ThreadTranscriptResult {
  format: "codex.rollout.jsonl";
  encoding: "base64";
  data: string;
  nextOffset: number;
  eof: boolean;
}
export type { ThreadOperationView } from "../../core/src/threadOperation.ts";

/** Permanent human reference enrollment and the explicitly selected registry. */
export type { HumanRefIssuer, HumanRefReceipt, HumanRefRegistry } from "../../core/src/humanRefs.ts";
export interface HumanRefStatusResult { installationId: string; issuer: import("../../core/src/humanRefs.ts").HumanRefIssuer | null }
export interface HumanRefEnrollResult { issuer: import("../../core/src/humanRefs.ts").HumanRefIssuer; applied: boolean }
export interface HumanRefRegistryStatusResult { registry: import("../../core/src/humanRefs.ts").HumanRefRegistry | null }
export interface HumanRefRegistryInitResult { registry: import("../../core/src/humanRefs.ts").HumanRefRegistry; applied: boolean }
