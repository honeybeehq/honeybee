import { ChildHealthMonitor } from "./childHealth.ts";
import { PROCESS_CPU_SAMPLE_MS, ProcessCpuMeter } from "./processCpu.ts";
import type { SchedulingStatus } from "../../core/src/processScheduling.ts";
import type { LoginFlowError } from "../../core/src/loginFlow.ts";
import { assertConfinedSpawn, CellNamespaceWatch, ConfinedAdmission, assertConfinedVerb, bwrapMode, classifyPeer, peerConfinement, peerOwner, runnerHostUserNamespace, runtimeUserNamespace, strictConfinementReasons, trustedSandboxWrapper, type PeerOwner } from "./confinedPeer.ts";
import { admitSecretExecution } from "./secretExecution.ts";
import type { BeeTellParams, BeeReactParams, HumanOutputMode, BeeTellResult, BeeReactResult, SetHumanOutputModeResult } from "../../core/src/humanOutputTypes.ts";
import type { AutomationKind, HumanChatAdmission } from "../../core/src/types.ts";
import { isQuotaTextFallback } from "../../adapters/src/quota.ts";
import { ACCOUNT_PIN_SCOPES, AGY_HELD_TURN_REASON, AGY_UNBOUND_HOLD_PREFIX, HELD_TURN_SUPERSEDED, type AccountPinScope } from "../../core/src/index.ts";
import { isFableModel, autoswapDisabled, isThreadWriterLockedDetail, beeFlagDetail, renderFlagDetail, startFloorFlagDetail, startFloorOfFlagDetail, START_FLOOR_FLAG_PREFIX } from "../../core/src/index.ts";
import { StartFloor, hostTmpPath, type StartSubstrate, type StartVolumeRolePath, type StartVolumeStatfs } from "./startFloor.ts";
import { RUNNER_SOCKET_FILE_NAME, sweepRunnerSockets } from "./runnerSocketSweep.ts";
export { autoswapDisabled } from "../../core/src/index.ts";
import {IdentityRecovery} from "./identityRecovery.ts";
import {inspectProcess, sameProcess, type ProcessInspection} from "../../harness/src/processIdentity.ts";
import { bindSpawnParent, spawnCallerBee } from "./spawnLineage.ts";
import type { ExecutionStart } from "../../core/src/executionStart.ts";
import { ExecutionFenceError, type ExecutionRequest } from "../../core/src/executionFence.ts";
import { type PhoneOriginRequest, parsePhoneOrigin } from "../../core/src/phoneOrigin.ts";
const AUTOMATION_REFERENCE = Symbol("automationReference");
const PHONE_CONTEXT = Symbol("phoneOrigin");
const PHONE_LANE = Symbol("phoneLane");
const PHONE_DIGEST = Symbol("phoneDigest");
const PHONE_CARRIER_DIGEST = Symbol("phoneCarrierDigest");
import { knownAccountLease } from "../../core/src/accountLease.ts";
import { effectVerb } from "../../core/src/effectResolve.ts";
import { canonicalDigest } from "../../core/src/canonical.ts";
import { withoutRpcCaller } from "../../core/src/rpcAuditContext.ts";
import { applyObservation, observationReadRequest, discardObservation } from "./limitsObservation.ts";
import { reconnectToolsResult, type ReconnectToolsResult } from "../../core/src/reconnectTools.ts";
import { withFileLock } from "../../core/src/lock.ts";
import { RuntimeUpdateService, removeHandoverMarker, takeRollbackRecord, runtimeRefused, type RuntimeServiceUnit } from "./runtimeUpdate.ts";
import { restartServiceUnit, serviceFileDataDir } from "./service.ts";
import { serviceDirectory } from "../../core/src/servicePaths.ts";
import { hostGitEnv } from "../../core/src/hostGit.ts";
import { execFileSync } from "node:child_process";
import type { RuntimeHandoverMissing, RuntimeHandoverRuntime } from "../../core/src/types.ts";
import { SCHEMA_VERSION } from "../../core/src/schema.ts";
import { ThreadOperations } from "./threadOperations.ts";
import { carryCodexHistory, codexSwapHistoryPath, validateCodexSwapPath } from "./codexSwapHistory.ts";
import { codexHistoryPath, pinThreadHistory, readThreadHistory } from "./threadHistory.ts";
import { threadOperationView, type ThreadOperationRow } from "../../core/src/threadOperation.ts";
/**
 * HiveDaemon — the real v2 daemon (spec 04). Hosts the WP1 store (sole
 * writer), the WP3 RuntimeHost + adapters, and the DaemonCore loops over wall
 * time; serves every client through the RPC surface (rpc.ts / protocol.ts).
 *
 * Spec mapping:
 *  - behavior 1 (loops)            → DaemonCore.step() on a yielding tick loop
 *  - behavior 2 (boot sequence)    → start(): open store (boot replay) →
 *    adoptSurvivors() (pid + start-time re-adoption from the STORE's recorded
 *    identities) → DaemonCore.boot() (snapshotLive → reconcileAtBoot → orphan
 *    reap → wake sweep). Zero failed states minted (B7).
 *  - behavior 3 (scale-to-zero)    → policy.idleWindowSteps from config
 *  - behavior 4 (flag policy)      → DaemonCore.applyEvidence (spec 03 rules)
 *  - behavior 5 (I1 telemetry)     → onI1Violation → i1_violations table +
 *    ledger-shaped log line; deadline floor-clamped policy-aware (config.ts)
 *  - behavior 6 (service mgmt)     → service.ts (wired by the CLI)
 *  - behavior 7 (config)           → config.ts
 */
import { closeSync, copyFileSync, cpSync, existsSync, mkdirSync, openSync, readFileSync, readSync, readdirSync, readlinkSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { execFile } from "node:child_process";
import { StartRefusedError, type InterruptOutcome } from "../../harness/src/driver.ts";
import { appendFileSync } from "node:fs";
import { homedir, tmpdir, hostname } from "node:os";
import { basename, dirname, isAbsolute, join, resolve, sep } from "node:path";
import { createHash, randomUUID } from "node:crypto";
import { canonicalPath, removeEndpointRecord, samePath, writeEndpointRecord } from "./endpointRecord.ts";
import { placeDaemonSockets } from "./socketPath.ts";
import { monitorEventLoopDelay, type IntervalHistogram } from "node:perf_hooks";
import { getSystemErrorMap } from "node:util";
import { GatewayMcpSeedLockError } from "./gatewayMcpSeed.ts";
import {
  accountIdFor,
  isAccountId,
  isAccountLabel,
  resolveAccount,
  homeEnvFor,
  exportTemplate,
  importLocalConfig,
  importTemplate,
  beeTaskList,
  isTaskStatus,
  isTaskTransitionAction,
  MAIL_HISTORY_MAX_LIMIT,
  MESSAGE_URGENCIES,
  SENDER_KINDS,
  INBOX_AGENT,
  isInboxAgent,
  filterMailbox,
  ContinuationUnsupportedError,
  MOVE_CONTINUATION_AGENTS,
  BEE_HANDOFF_SEEDS,
  BEE_HANDOFF_STOP_AT,
  BEE_HANDOFF_WAKES,
  HANDOFF_TRANSCRIPT_TAIL_BYTES,
  composeDeveloperInstructions,
  hashBeeHandoffRequest,
  hashBeeMoveRequest,
  segmentSessionLogPath,
  hashCellOpRequest,
  openCoreStoreUpgrading,
  type StoreUpgradeProgress,
  type StoreBackupRetention,
  STORE_RETENTION,
  placementContextText,
  toBeeHandoffView,
  toBeeMoveView,
  ACTION_STATUSES,
  BUILTIN_ACTION_DEFINITIONS,
  emptyActionCounts,
  hashActionEnqueueRequest,
  toActionQueueView,
  deriveActionControls,
  toActionView,
  type ActionQueueView,
  type ActionStatus,
  recipeFor,
  requireBeeId,
  resolveExecutable,
  resolveSpawnCommand,
  TASK_TRANSITION_ACTIONS,
  serializePackage,
  type AccountPause,
  type AccountRow,
  type ClaudeAiConnectorsView,
  type ClaudeConnectorsAttestation,
  type ClaudeConnectorsGrant,
  CLAUDE_AI_CONNECTORS_SCOPES,
  type ClaudeAiConnectorsScope,
  type AccountLimitsRow,
  type AuthRestoreSource,
  AUTH_INTERRUPTION_RETENTION_MS,
  type AuditRow,
  type BeeHandoffRow,
  type BeeViewRow,
  type BeeHandoffSeed,
  type BeeHandoffStopAt,
  type BeeHandoffWake,
  type BeeMoveRow,
  type BeeRow,
  type RuntimeRow,
  type MessageRow,
  type HandoffContext,
  type HandoffContextTurn,
  type TranscriptSegmentRow,
  type CellOpRow,
  type CellRow,
  type ChampionRow,
  championSlug,
  type TemplateRow,
  type CommandRow,
  type CoreStore,
  type MirrorAccountRow,
  type StoreChange,
  pauseLabel,
  publicAuditRow,
  mirrorBeeRow,
  toPublicBee,
  operatorLocalBee,
  publicBeeResult,
  type RowSource,
  type Scope,
  type Urgency,
  type SenderKind,
  type NodeCapacity,
} from "../../core/src/index.ts";
import {
  AccountsService,
  ResetLimitsRefusal,
  LeaseRefusal,
  type AccountsServiceOptions,
  type AccountAdmissionClaim,
  type AccountReadiness,
  type AccountAllocationAuthority,
  type AccountAllocationContext,
  type AccountAllocationReceipt,
  type CaptureOutcome,
  type LimitsFetchers,
  describeWeeklyCeilingBreach,
  accountRebindRefusal,
  AccountHolds,
} from "./accountsService.ts";
import { AccountConfigImportRefusal, AccountConfigImportService } from "./accountConfigImport.ts";
import { applyClaudeAiConnectorsDecision, CLAUDE_CONNECTORS_ATTESTATION_PARAM, parseClaudeConnectorsAttestation, resolveClaudeAiConnectors, type ClaudeAiConnectorsDecision } from "./claudeConnectors.ts";
import { ENV_NAME, launchableEnvName } from "./envNames.ts";
import { dirHasCredentials } from "./activation.ts";
import { LoginFlowService, type LoginTransports } from "./loginFlows.ts";
import type { PtySpawner } from "./loginWorker.ts";
import type { KeychainReader, KeychainWriter } from "./keychain.ts";
import type { CellCaptureExecutor, FlagEvidenceLike, ThreadWriterLockResolution, UsageEvidenceLike } from "./loops.ts";
import { inspectThreadWriterLockAsync, resolveCodexThreadLockPath, ThreadWriterLockResolverQueue } from "./threadWriterLock.ts";
import { CellRetentionService, warmPoolHasRoom } from "./cellRetention.ts";
import { TranscriptSegmenter } from "./transcriptSegmenter.ts";
import { ChampionHomeSync } from "./championHomes.ts";
import { BeeResumeSync, accountHomeOf } from "./beeResumeSync.ts";
import { HANDOFF_SEED_SENDER, renderHandoffSeed } from "../../core/src/handoff.ts";
import { decodeProjectedSegment, decompressSegment } from "../../core/src/transcriptSegment.ts";
import { resumeStateKey, resumeStateScope, writeResumeKey } from "./resumeBundles.ts";
import { createDirectoryTranscriptObjectStore, type TranscriptObjectStore } from "./transcriptObjectStore.ts";
import { TRANSCRIPT_PROJECTION_VERSION } from "../../adapters/src/transcript.ts";
import { CredentialAuthorityError, credentialErrorDetails } from "./claudeCredentialAuthority.ts";
import { RuntimeHost, inspectRunnerStatusFile, pidAlive, verifyProcessIdentity, type SpawnSpec } from "../../driver-hsr/src/index.ts";
import { readRunnerStatus } from "../../driver-hsr/src/runner-host.ts";
import {
  darwinUserTempDir,
  CellDeleteRefused,
  CellService,
  CellHeadMovedError,
  CellRuntimeLiveError,
  cellPaths,
  deleteCell,
  dirtyCauses,
  evictCellWrapper,
  unparkCellWrapper,
  readUpstreamMirror,
  upstreamRootFor,
  hasCommit,
  restoreEnvFiles,
  dropWipRef,
  landingTargets,
  cellWorkRootForCells,
  type WorkRestoreOutcome,
  adoptWipRef,
  wipNodeScope,
  restoreKeptPaths,
  localRepoIdentity,
  parseSpaceName,
  readLedger,
  reserveCell,
  revParse,
  resolveCellBase,
  assertSourceHasCommitObjects,
  CellSourceRefusal,
  DEFAULT_UPSTREAM_REFRESH,
  type CellBase,
  isAncestor,
  currentBranch,
  sandboxWritableDirectory,
  sandboxEnabled,
  DEFAULT_SANDBOX_TMPFS_BYTES,
  SANDBOX_TMPFS_PATHS,
  runCellExec,
  sanitizeComponent,
  type CellSpec,
  type ReserveRequest,
  type SandboxWritableDirectory,
} from "../../driver-cell/src/index.ts";
import { deliveryContentRoot } from "./multilineFallback.ts";
import { DeliveryFiles } from "./deliveryFile.ts";
import {
  relocateClaudeSession,
  TranscriptConflictError,
  TranscriptUnavailableError,
} from "./relocateSession.ts";
import { REMOTE_SENDER_RE, isPeerSender } from "./envelope.ts";
import { claudeProjectKey } from "../../adapters/src/claude.ts";
import { agyMcpConfigServers, agyStdioMcpServer, type AgyMcpServerEntry } from "../../adapters/src/agyMcpConfig.ts";
import { agySessionGeminiDir, prepareAgySessionGeminiDir, removeAgySessionGeminiDirs } from "./agySession.ts";
import { renderTranscriptLines } from "../../adapters/src/transcripts.ts";
import {
  agyAcpAdapter,
  agyArgGrammar,
  agySpawnPlan,
  AGY_AUTH_METHOD_ENV,
  AGY_GEMINI_DIR_ENV,
  AGY_GEMINI_DIR_FLAG,
  claudeAdapter,
  claudeArgGrammar,
  codexAdapter,
  codexArgGrammar,
  grokAdapter,
  kimiAdapter,
  kimiSpawnPlan,
  museAdapter,
  museArgGrammar,
  museSpawnPlan,
  grokArgGrammar,
  grokSpawnPlan,
  codexSpawnPlan,
  composeArgv,
  parseClaudeLine,
  stubAdapter,
  type ArgGrammar,
  type HarnessAdapter,
  type GrokMcpServerStdio,
} from "../../adapters/src/index.ts";
import { GATEWAY_NAME, MAX_TOKEN_ISSUER_LENGTH, gatewayRecordNames, gatewayUrlRefusal, httpGateway, liveGateways, writeGatewayFile, type LiveGateway } from "./gateways.ts";
import { runVersionProbe } from "./versionProbe.ts";
import { installSkillTreeForHarness, parseSkillTree, readSkillsManifest, skillTreeDir, storeSkillTree } from "./skills.ts";
import { HostPowerMonitor, scheduleCollapseKeyOf, type HostPowerReading } from "./hostPower.ts";
import { DaemonCore, type BootReport, type I1ViolationEvent } from "./loops.ts";
import { QuotaRecovery } from "./quotaRecovery.ts";
import { AuthResume, type CredentialValidatedReceipt } from "./authResume.ts";
import {
  ConfigError,
  loadNodeConfig,
  patchNamingConfig,
  publicNamingConfig,
  validateNodeStatePaths,
  type AgentSpecConfig,
  type NamingConfig,
  type ResolvedNamingConfig,
  type ResolvedNodeConfig,
} from "./config.ts";
import {
  argValue,
  claudeContextLaunch,
  claudeHomeModel,
  claudeLaunchFacts,
  NO_LAUNCH_FACTS,
  contextPolicyFacts,
  contextPolicyOf,
  ContextPolicyError,
  asleepMailBatchConfigured,
  CONTEXT_ROLES,
  effectiveContextPolicy,
  isContextRole,
  roleContextPolicy,
  roleOfTags,
  roleUsesBuiltinPolicy,
  ROLE_TAG_PREFIX,
  sameContextPolicy,
  storedContextPolicy,
  validWorkspaceId,
  workspaceOfTags,
  writeContextPolicy,
  type ClaudeContextLaunch,
  type ContextPolicy,
  type ContextPolicyConfig,
  type ContextPolicyScope,
  type ContextRole,
} from "./contextPolicy.ts";
import {
  coldWakeHandoffKey,
  readChampionMemory,
  readFileRange,
  newestSegmentCompactSummary,
  readLastContextTokens,
} from "./coldWake.ts";
import { createStoreAutoTitleDispatcher, type AutoTitleDispatcher } from "./autoTitle.ts";
import { TitleGeneratorService } from "./namingService.ts";
import { CELL_SPAWN_READ_MAX, TelemetryStore, formatI1Violation } from "./telemetry.ts";
import { CellSpawnTimings, cellSpawnMachine, type FinishedCellSpawn } from "./cellSpawnTiming.ts";
import { spawnClock } from "../../core/src/spawnTiming.ts";
import {
  createPerformanceProfiler,
  type PerformanceProfiler,
  type PerformanceSpan,
} from "./performance.ts";
import { RpcServer, assertAutomationSend, assertLocalHandoffRpc, toRpcError, type RpcConn } from "./rpc.ts";
import { applyDaemonTmpPolicy, beeTmpDir, beeTmpPaths, cellScratchEnv, CLAUDE_SOCKET_PATH_LIMIT, claudeSocketFitsScratch, claudeSocketPathSample, harnessTmpEnv, describeBeeTmpPolicy, describeScratchSocketHeadroom, ensureBeeTmpEnv, removeBeeTmpDir, resolveBeeTmpPolicy, sweepBeeTmpDirs, type BeeTmpPolicy } from "./beeTmp.ts";
import { BEE_IMPORT_BUNDLE_BYTES_MAX,
  DAEMON_VERSION,
  BUILD_IDENTITY,
  PROTOCOL,
  RpcError,
  SPAWN_SUBSTRATES,
  type AccountAddResult,
  type AccountImportResult,
  type AccountConfigImportResult,
  type AccountConfigPreviewResult,
  type AccountBackfillResult,
  type AccountLeaseResult,
  type AccountLeaseInstallParams,
  type AccountLeaseLimits,
  type AccountLeaseInstallResult,
  type AccountLeaseRemoveResult,
  type AccountLeaseGrant,
  type AccountLeaseGrantParams,
  type AccountLeaseGrantResult,
  type GatewayRegisterResult,
  type SkillsInstallResult,
  type AccountLeaseBatchItemResult,
  type AccountLeaseBatchResult,
  DEFAULT_LEASE_GRANT_TTL_MS,
  MAX_LEASE_GRANT_TTL_MS,
  MIN_LEASE_GRANT_TTL_MS,
  type AccountAdmissionAcquireResult,
  type AccountAdmissionConfirmResult,
  type AccountAdmissionReleaseResult,
  type AccountActivityResult,
  type AccountCaptureResult,
  type AccountCredentialsRestoredResult,
  type AccountInterruptionsResult,
  type AccountLoginCancelResult,
  type AccountLoginGetResult,
  type AccountLoginRetryResult,
  type AccountLoginSelectMethodResult,
  type AccountLoginStartResult,
  type AccountLoginSubmitResult,
  DAEMON_CAPABILITIES,
  type AccountGetResult,
  type AccountPinClearResult,
  type AccountRateLimit,
  type AgyAuthMethod,
  type AccountPinListResult,
  type AccountPinSetResult,
  type AccountImportRegistryResult,
  type AccountLimitsResult,
  type AccountResetLimitsResult,
  type AccountListResult,
  ACCOUNT_LABEL_MAX,
  type AccountRemoveResult,
  type AccountUpdateResult,
  type AccountVerifyResult,
  type AuditTailResult,
  type SwapAccountResult,
  type BeeMoveResult,
  type BeeHandoffResult,
  type BeeHandoffGetResult,
  type ActionCancelResult,
  type ActionClaimResult,
  type ActionDefinitionsResult,
  type ActionEnqueueResult,
  type ActionGetResult,
  type ActionListResult,
  type ActionQueueControlResult,
  type ActionQueueGetResult,
  type ActionReorderResult,
  type ActionReportOutcome,
  type ActionReportResult,
  type ActionRetryResult,
  type ActionCompleteResult,
  type CellCaptureMode,
  type CellCaptureResult,
  type CellEvictResult,
  type CellParkResult,
  type CellKeepRemoveResult,
  type CellWorkRewriteResult,
  type CellWorkVerifyAllResult,
  type CellWorkVerifyResult,
  type TranscriptSegmentsResult,
  type ChampionListResult,
  type ChampionGetResult,
  type ChampionPutResult,
  type ChampionStartResult,
  type ChampionArchiveResult,
  type ChampionDeleteResult,
  type ChampionFenceResult,
  type ChampionExportResult,
  CHAMPION_HOME_BYTES_MAX,
  type BeeResumeBundlesResult,
  type BeeImportDescriptor,
  type BeeImportResume,
  type BeeImportResult,
  type BeeImportReason,
  type BeeFenceResult,
  type TranscriptSegmentsStatus,
  type CellExecResult,
  type CellGcResult,
  type CellSpawnMachine,
  type CellSpawnTimesResult,
  type CellRemoveResult,
  type CellRetainedRemoveResult,
  type ChildrenResult,
  type ConfigGetResult,
  type ConfigPatchResult,
  type ContextPolicyResult,
  type ContextPolicySetResult,
  type DeployInfoResult,
  type ForkResult,
  type HarnessFact,
  type HealthResult,
  type InterruptResult,
  type NodeHarnessesResult,
  type ListResult,
  type MailHistoryParams,
  type MailHistoryResult,
  type MailPendingResult,
  type MutationResult,
  type QuestionAnswerResult,
  type QuestionAskResult,
  type QuestionWithdrawResult,
  type QuestionDismissResult,
  type QuestionListResult,
  type RenameResult,
  type RpcVerb,
  type SealCreateResult,
  type SealGetResult,
  type SealListResult,
  type TaskAddResult,
  type TaskClaimResult,
  type TaskEditResult,
  type TaskGetResult,
  type TaskListResult,
  type TaskListsResult,
  type TaskMoveResult,
  type TaskSupplyGetResult,
  type TaskSupplySetResult,
  type TaskTransitionResult,
  type SetArgsResult,
  type SetEnvResult,
  type TagResult,
  type ImportLocalConfigResult,
  type SendRpcResult,
  type SnapshotResult,
  type SpawnCellParams,
  type SpawnResult,
  type SpawnSubstrate,
  type TemplateDeleteResult,
  type TemplateExportResult,
  type TemplateGetResult,
  type TemplateImportResult,
  type TemplateListResult,
  type TemplatePutResult,
  type ViewResult,
  type RuntimeProbeResult,
  LIST_PAGE_MAX_LIMIT,
  TRANSCRIPT_SEGMENTS_MAX_ROWS,
  LIST_REF_MAX_BYTES,
  LIST_REFS_MAX,
} from "./protocol.ts";
import { archivedCursor, archivedCursorText, snapshotLifecycle } from "./rosterRead.ts";
import { verifyStoreBackupOffLoop } from "./storeBackupWorker.ts";
import { BootStatus } from "./bootStatus.ts";
import { LoopPacer, type Steps } from "../../core/src/loopPacer.ts";

export const RUNTIME_PROBE_AGENT = "runtime-probe";
const RUNTIME_PROBE_IDLE_MS = 60_000;
const RUNTIME_PROBE_DELETE_MS = 30_000;
const RUNTIME_PROBE_STUB = 'process.stdin.setEncoding("utf8");let b="";const w=(o)=>process.stdout.write(JSON.stringify(o)+"\\n");w({event:"ready",sessionId:"probe-"+process.pid});process.stdin.on("data",(d)=>{b+=d;let i;while((i=b.indexOf("\\n"))>=0){const l=b.slice(0,i);b=b.slice(i+1);let m=null;try{m=JSON.parse(l)}catch{}if(m&&m.type==="message"){w({event:"turn_started",messageId:m.id});w({event:"text",text:"probe"});w({event:"turn_ended",messageId:m.id,ok:true})}}});process.stdin.on("end",()=>process.exit(0));';
const ADAPTER_NAMES = ["agy", "claude", "codex", "grok", "kimi", "muse", "stub"] as const;

const FOREIGN_GUARDED_VERBS = new Set<RpcVerb>([
  "spawn", "revive", "bee.fork", "bee.reconfigure", "bee.move", "bee.handoff", "bee.swapAccount",
  "thread.fork", "thread.handoff", "thread.operation.retry",
  "account.login", "account.login.start", "account.login.retry", "account.verify", "account.capture",
]);

/**
 * Adapter for a bee. `providerSessionId` (bee row, spec 07 §F) selects the
 * harness-native resume path: claude via argv (`resumeArgs`, applied by
 * resolveSpawnSpec), codex via its handshake (`thread/resume`). The stub has
 * no resume path — a revived stub restarts fresh, like any harness without one.
 * `model` (codex only) is the `-m/--model` lifted off the composed argv into
 * the thread request — the app-server ignores TUI flags. `forkSeed` (v6, a
 * fork's first runtime, no session of its own yet) selects the fork path
 * instead: codex `thread/fork {threadId: seed}`; claude via `forkArgs`.
 */
function adapterFor(
  name: string,
  cwd: string,
  providerSessionId: string | null,
  model?: string,
  forkSeed?: string | null,
  grokMcpServers: readonly GrokMcpServerStdio[] = [],
  placementInstruction?: string | null,
): HarnessAdapter | null {
  switch (name) {
    case "agy":
      return agyAcpAdapter({ cwd, allowPermissions: false, ...(providerSessionId ? { resumeSessionId: providerSessionId } : {}) });
    case "claude":
      return claudeAdapter;
    case "codex": {
      const developerInstructions = composeDeveloperInstructions(null, placementInstruction);
      return codexAdapter({
        cwd,
        ...(providerSessionId ? { resumeThreadId: providerSessionId } : forkSeed ? { forkThreadId: forkSeed } : {}),
        ...(model ? { model } : {}),
        ...(developerInstructions ? { developerInstructions } : {}),
      });
    }
    case "grok":
      return grokAdapter({
        cwd,
        mcpServers: grokMcpServers,
        ...(providerSessionId ? { resumeSessionId: providerSessionId } : {}),
      });
    case "stub":
      return stubAdapter;
    case "kimi":
      return kimiAdapter({ cwd, mcpServers: grokMcpServers, ...(providerSessionId ? { resumeSessionId: providerSessionId } : {}) });
    case "muse":
      return museAdapter({ cwd, mcpServers: grokMcpServers, ...(providerSessionId ? { resumeSessionId: providerSessionId } : {}) });
    default:
      return null;
  }
}

/** The argv grammar an adapter's CLI speaks (unknown adapters: no de-dup, verbatim concat). */
const NO_GRAMMAR: ArgGrammar = { valueFlags: new Set(), booleanFlags: new Set(), keyedFlags: new Set(), aliases: {} };
function grammarFor(adapterName: string): ArgGrammar {
  switch (adapterName) {
    case "agy":
      return agyArgGrammar;
    case "claude":
      return claudeArgGrammar;
    case "codex":
      return codexArgGrammar;
    case "grok":
      return grokArgGrammar;
    case "muse":
      return museArgGrammar;
    default:
      return NO_GRAMMAR;
  }
}

/**
 * The composed argv + adapter for a bee's next runtime — pure, exported for
 * tests. Precedence (adapters/args.ts): spec.args (harness plumbing) <
 * spec.defaultArgs (node per-agent defaults) < bee.args (per bee, schema v5)
 * < resume args (`--resume <id>`, claude). Repeated valued flags: later wins;
 * boolean flags idempotent; unknown tokens/positionals verbatim in place.
 * codex: `-m/--model` and the approval/sandbox flags are lifted off argv into
 * the thread request (the app-server ignores TUI flags); `-c k=v` stays.
 */
const APIARY_TAG_PREFIX = "apiary:";

function withoutRoleTags(tags: readonly string[]): string[] {
  return tags.filter((tag) => !tag.startsWith(ROLE_TAG_PREFIX));
}

function agySessionMcpServers(
  gateways: readonly GrokMcpServerStdio[],
  files: readonly string[],
  env: Readonly<Record<string, string>>,
  read?: (path: string) => string | null,
): { servers: Record<string, AgyMcpServerEntry>; refused: Array<{ file: string; name: string; reason: string }> } {
  const servers: Record<string, AgyMcpServerEntry> = Object.fromEntries(gateways.map((gateway) => [gateway.name, agyStdioMcpServer(gateway)]));
  const refused: Array<{ file: string; name: string; reason: string }> = [];
  if (!read) return { servers, refused };
  for (const file of files) {
    const text = read(file);
    if (text === null) { refused.push({ file, name: "*", reason: "unreadable file" }); continue; }
    const listed = agyMcpConfigServers(text, env);
    Object.assign(servers, listed.servers);
    refused.push(...listed.refused.map((row) => ({ file, ...row })));
  }
  return { servers, refused };
}

export function isAccountHomePath(value: string, accountHome: string, homesDir: string): boolean {
  const path = resolve(value);
  return path === resolve(accountHome) || path.startsWith(`${resolve(homesDir)}${sep}`);
}

export function composeSpawn(
  spec: AgentSpecConfig,
  adapterName: string,
  bee: { cwd: string; args: string[] | null; providerSessionId: string | null; forkSeed?: string | null },
  grokMcpServers: readonly GrokMcpServerStdio[] = [],
  placementInstruction?: string | null,
  spawnEnv: Readonly<Record<string, string>> = {},
  readMcpConfig?: (path: string) => string | null,
  agySessionGeminiDir?: (accountGeminiDir: string, servers: Readonly<Record<string, AgyMcpServerEntry>>) => string,
): { adapter: HarnessAdapter | null; args: string[]; model: string | undefined; mcpConfigRefused?: Array<{ file: string; name: string; reason: string }> } {
  const grammar = grammarFor(adapterName);
  // v6 fork: a fork with no session of its own yet forks the SOURCE's
  // conversation (`--resume <seed> --fork-session` / thread/fork) into a new
  // one; once its own id is recorded the seed is consumed and plain resume
  // takes over. A recorded session always wins over a stale seed.
  const forkSeed = bee.providerSessionId ? null : (bee.forkSeed ?? null);
  const base = adapterFor(adapterName, bee.cwd, bee.providerSessionId, undefined, forkSeed, grokMcpServers);
  const resume = bee.providerSessionId && base?.resumeArgs
    ? base.resumeArgs(bee.providerSessionId)
    : forkSeed && base?.forkArgs
      ? base.forkArgs(forkSeed)
      : [];
  const startup = adapterName === "claude" && placementInstruction
    ? ["--append-system-prompt", placementInstruction]
    : [];
  const composed = composeArgv(grammar, [spec.args, spec.defaultArgs, bee.args, resume, startup]);
  if (adapterName === "agy") {
    const plan = agySpawnPlan(composed);
    const authMethodId = spawnEnv[AGY_AUTH_METHOD_ENV];
    const mcp = agySessionMcpServers(grokMcpServers, plan.mcpConfigFiles ?? [], spawnEnv, readMcpConfig);
    const named = Object.keys(mcp.servers);
    const accountGeminiDir = spawnEnv[AGY_GEMINI_DIR_ENV];
    const placed = named.length > 0 && accountGeminiDir && agySessionGeminiDir ? agySessionGeminiDir(accountGeminiDir, mcp.servers) : null;
    const refused = placed === null ? [...mcp.refused, ...named.map((name) => ({ file: "*", name, reason: "no agy account folder to hold this session's MCP servers" }))] : mcp.refused;
    const geminiDir = placed ?? accountGeminiDir;
    const systemPromptAppend = [...(plan.appendSystemPrompts ?? []), ...(placementInstruction ? [placementInstruction] : [])].join("\n\n");
    return {
      ...(refused.length > 0 ? { mcpConfigRefused: refused } : {}),
      adapter: agyAcpAdapter({
        cwd: bee.cwd, allowPermissions: plan.allowPermissions,
        ...(systemPromptAppend ? { systemPromptAppend } : {}),
        ...(plan.model ? { model: plan.model } : {}),
        ...(plan.effort ? { effort: plan.effort } : {}),
        ...(plan.mode ? { mode: plan.mode } : {}),
        ...(authMethodId ? { authMethodId } : {}),
        ...(bee.providerSessionId ? { resumeSessionId: bee.providerSessionId } : {}),
      }),
      args: geminiDir ? [...plan.argv, AGY_GEMINI_DIR_FLAG, geminiDir] : plan.argv, model: plan.model,
    };
  }
  if (adapterName === "kimi") {
    const plan = kimiSpawnPlan(composed);
    return {
      adapter: kimiAdapter({ cwd: bee.cwd, model: plan.model, mode: plan.mode, mcpServers: grokMcpServers,
        ...(bee.providerSessionId ? { resumeSessionId: bee.providerSessionId } : {}) }),
      args: plan.argv, model: plan.model,
    };
  }
  if (adapterName === "muse") {
    const plan = museSpawnPlan(composed);
    return {
      adapter: museAdapter({ cwd: bee.cwd, model: plan.model, effort: plan.effort, approvalMode: plan.approvalMode, mcpServers: grokMcpServers,
        ...(bee.providerSessionId ? { resumeSessionId: bee.providerSessionId } : {}) }),
      args: plan.argv, model: plan.model,
    };
  }
  if (adapterName === "codex") {
    const plan = codexSpawnPlan(composed);
    return {
      adapter: adapterFor(adapterName, bee.cwd, bee.providerSessionId, plan.model, forkSeed, grokMcpServers, placementInstruction),
      args: plan.argv,
      model: plan.model,
    };
  }
  if (adapterName === "grok") {
    const plan = grokSpawnPlan(composed);
    return { adapter: adapterFor(adapterName, bee.cwd, bee.providerSessionId, undefined, forkSeed, grokMcpServers), args: plan.argv, model: plan.model };
  }
  return { adapter: base, args: composed, model: undefined };
}

/**
 * v6 — the honeybee-owned identity env every runtime is stamped with, AFTER
 * every other env source (agent spec, per-bee env) so nothing can override
 * it. HIVE_BEE / HIVE_BEE_ID are what agents' skills read (`hive v2 ask`,
 * `hive v2 seal`, `hive v2 spawn` fill their bee/parent from them), while
 * HIVE_V2_DATA_DIR binds those identity stamps to this daemon authority;
 * HIVE_PARENT is set iff the bee was spawned by another bee — the child's
 * "you were spawned by <parent>; report back to it" fact.
 */
export function beeIdentityEnv(
  bee: { id: string; name: string; parentId: string | null },
  dataDir?: string,
  socketPath?: string,
): Record<string, string> {
  return {
    HIVE_BEE: bee.name,
    HIVE_BEE_ID: bee.id,
    ...(dataDir ? { HIVE_V2_DATA_DIR: dataDir } : {}),
    ...(socketPath ? { HIVE_V2_SOCKET_PATH: socketPath } : {}),
    ...(bee.parentId ? { HIVE_PARENT: bee.parentId } : {}),
  };
}

const OP_LOG_TAIL = 40;
/** `account.lease` margin requests above a day are a caller bug: no Claude access token lives that long. */
const MAX_LEASE_MIN_TTL_MS = 24 * 60 * 60_000;
const MAX_AGY_MCP_CONFIG_BYTES = 1024 * 1024;
const AGY_START_HOLD_MAX_MS = 30_000;

function readAgyMcpConfig(path: string): string | null {
  try {
    if (!isAbsolute(path) || statSync(path).size > MAX_AGY_MCP_CONFIG_BYTES) return null;
    return readFileSync(path, "utf8");
  } catch {
    return null;
  }
}
const MIN_TICK_YIELD_MS = 1;
/**
 * Boot observations are polled from runner files at the tick, so a booted
 * runtime waits on average half a cadence to become a fact. While a runtime is
 * booting the loop ticks at this bound instead; boots last a second or two, so
 * the extra ticks are few and the fact lands within the driver's 50 ms pump.
 */
/** How often the tick runs the (synchronous, roster-wide) auto-title scan. */
const AUTO_TITLE_SCAN_MS = 1000;
const WEEKLY_CEILING_SWEEP_MS = 15_000;
const AUTO_TITLE_KEY = "daemon:autoTitle";
const STORE_RETENTION_KEY = "daemon:storeRetention";
const STORE_RETENTION_BOOT_DELAY_MS = 10 * 60_000;
const STORE_RETENTION_SLICE_GAP_MS = 250;
const WEEKLY_CEILING_KEY = "daemon:weeklyCeiling";
const ACCOUNTS_PERIODIC_KEY = "daemon:accounts.periodic";
const ACCOUNTS_NATIVE_AUTH_KEY = "daemon:accounts.nativeAuth";
const ACCOUNTS_CENTRAL_KEY = "daemon:accounts.central";
const KEYCHAIN_REPAIR_KEY = "daemon:accounts.keychain";
const CREDENTIAL_HANDOFF_KEY = "daemon:accounts.handoff";
const CREDENTIAL_HANDOFF_SWEEP_MS = 1000;
const RUNNER_SOCKET_DIR_NAME = "run";
const QUIET_DAEMON_CHANGE_PREFIXES = ["rpc.", "cell.retention.", "cell.pressure.", "cell.parked", "node.capacity", "login_flow.", "template.", "selection_cursor."];

interface DaemonChanges {
  any: boolean;
  accounts: boolean;
  titleBees: Set<string>;
  runtimeBees: Set<string>;
}

function emptyChanges(): DaemonChanges {
  return { any: false, accounts: false, titleBees: new Set(), runtimeBees: new Set() };
}
const WEEKLY_CEILING_RETRY_MS = 10 * 60_000;

export function weeklyCeilingMoveNote(from: string, to: string, why: string): string {
  return [
    `Hive moved you from account ${from} to ${to}: ${why}.`,
    "Your process restarted, so background shells, monitors and subagents from before the move have stopped.",
    "Restart any you still need and carry on. If nothing was pending, reply \"ok\" and stop.",
  ].join(" ");
}

/**
 * Delay from tick completion, not tick start. A repeating interval can remain
 * perpetually overdue when synchronous tick work exceeds tickMs, starving the
 * RPC accept loop behind back-to-back callbacks. A full completion-relative
 * delay gives pending socket work a real poll window under sustained overload.
 */
export function nextTickDelayMs(tickMs: number): number {
  return Math.max(MIN_TICK_YIELD_MS, tickMs);
}

export interface ShutdownOptions {
  /** Production default: detached runtimes survive for the successor daemon. */
  preserveRuntimes?: boolean;
}

/** v7: injectable transports for in-process tests (the daemon binary uses the defaults). */
export interface HiveDaemonDeps {
  keychainReader?: KeychainReader;
  keychainWriter?: KeychainWriter;
  fetchers?: LimitsFetchers;
  /** v16: login-flow provider transports (token exchange / key checks) and the PTY backend, injectable for tests. */
  loginTransports?: Partial<LoginTransports>;
  loginSpawner?: PtySpawner | null;
  loginTmuxExec?: (args: string[]) => { status: number | null; stdout: string };
  /** Hermetic test seam for account-home native MCP reconciliation. */
  gatewayMcpSeeder?: AccountsServiceOptions["gatewayMcpSeeder"];
  /**
   * v23: optional LLM-backed refinement of the extractive handoff context.
   * Absent = the deterministic extractive artifact is the seed.
   */
  summarizeHandoff?: (input: { handoff: BeeHandoffRow; bee: BeeRow; base: HandoffContext }) => Promise<HandoffContext>;
  /** v31 tests: substitute the retention inspection worker entrypoint. */
  retentionWorkerUrl?: URL;
  storeUpgradeGate?: (signal: AbortSignal) => Promise<void>;
  storeMigrateSteps?: () => Steps<void>;
  transcriptSweepDelayMs?: number;
  transcriptMaxWorkers?: number;
  championHomeMinIntervalMs?: number;
  championStaleHomeRetentionMs?: number;
  resumeBundleMinIntervalMs?: number;
  storeRetentionDelayMs?: number;
  /** v31 tests: delay before the first automatic retention pass (default 5 min). */
  retentionInitialDelayMs?: number;
  /** P7 tests: free-space check cadence (default 60 s). */
  retentionDiskCheckMs?: number;
  /** P7 tests: wait after a floor_unmet pass (default 30 min). */
  retentionPressureRetryMs?: number;
  /** P7 tests: substitute the Cells volume measurement. */
  retentionStatfs?: (path: string) => { totalBytes: number; freeBytes: number };
  startFloorStatfs?: StartVolumeStatfs;
  startFloorSampleMs?: number;
  startFloorBelowSampleMs?: number;
  readHostPower?: () => HostPowerReading | null;
  readHostAsleepMs?: () => number | null;
  hostPowerPlatform?: NodeJS.Platform;
  darkWakeRecheckMs?: number;
  darkWakeStuckReleaseMs?: number;
  clock?: () => number;
  /**
   * Outbox forwarder hook for mailbox-only bees: called after a `send` to an
   * `inbox` bee commits. A future webhook or email push plugs in here; it runs
   * off the RPC transaction and its failures never affect the accepted mail.
   * See docs/design/mailbox-only-bees.md.
   */
  forwardMailboxOnlyMail?: MailboxOnlyForwarder;
}

type AdoptionCandidate = {bee: BeeRow; rt: RuntimeRow & {pid: number; pidStartedAt: number}};

/**
 * Whether `pid` is the HSR runner host of this bee generation: its argv names
 * the runner-host entry and ends with the generation's runner config
 * (`runners/<bee>.<generation>.json`). Read from /proc where it exists, else ps.
 */
function isGenerationRunner(pid: number, beeId: string, generation: number): boolean {
  let args: string;
  try {
    args = existsSync("/proc/self/cmdline")
      ? readFileSync(`/proc/${pid}/cmdline`, "utf8").split("\0").join(" ").trim()
      : execFileSync("/bin/ps", ["-ww", "-o", "args=", "-p", String(pid)], { encoding: "utf8", timeout: 2_000 }).trim();
  } catch { return false; }
  return /(?:^|[\/ ])runner-host(?:-main\.ts|\.js) /.test(args) && args.endsWith(`/${beeId}.${generation}.json`);
}

export type MailboxOnlyForwarder = (input: { bee: BeeRow; message: MessageRow }) => void | Promise<void>;

type AccountActivationState = {
  key: string;
  status: "pending" | "ready" | "failed";
  task: Promise<void>;
  error?: string;
  refusal?: LoginFlowError;
};


function gatewayActivationRevision(gateways: readonly LiveGateway[]): string {
  const namesOnly = gateways.map((gateway) => gateway.kind === "http" ? { name: gateway.name, url: gateway.url } : {
    name: gateway.name,
    command: gateway.shim.command,
    args: gateway.shim.args,
    envNames: Object.keys(gateway.env).sort(),
    envVars: gateway.envVars ?? [],
  });
  return createHash("sha256").update(JSON.stringify(namesOnly)).digest("hex");
}

const SYSTEM_ERROR_CODES = new Set([...getSystemErrorMap().values()].map(([name]) => name));

export function activationFailureName(error: unknown): string {
  if (error instanceof GatewayMcpSeedLockError) return error.diagnostic;
  if (error instanceof RpcError && error.code === "login_method_unsupported") return error.message;
  if (error instanceof StartRefusedError) return error.error.cli ? `${error.error.code}(${error.error.cli.reason})` : error.error.code;
  if (!(error instanceof Error)) return "unknown_error";
  const code = (error as NodeJS.ErrnoException).code;
  // Both name and code are writable strings on arbitrary errors. Only emit
  // known errno values; never copy arbitrary exception text into daemon logs.
  return code && SYSTEM_ERROR_CODES.has(code) ? `Error(${code})` : "Error";
}

/** Rate-limit cause classifier for resource_blocked evidence (spec 08 rotation trigger). */
export function isRateLimitCause(detail: string): boolean {
  return isQuotaTextFallback(detail);
}


function leaseLimitsOf(row: AccountLimitsRow | null): { limits?: AccountLeaseLimits } {
  if (!row?.readable) return {};
  const window = (usedPercent: number | null, resetsAt: number | null, windowMinutes: number | null) => usedPercent === null ? null : { usedPercent, resetsAt, windowMinutes };
  return { limits: {
    fetchedAt: row.fetchedAt,
    plan: row.plan,
    fiveHour: window(row.fiveHourPct, row.fiveHourResetsAt, row.fiveHourMinutes),
    weekly: window(row.weeklyPct, row.weeklyResetsAt, row.weeklyMinutes),
    fableWeekly: window(row.fableWeeklyPct, row.fableResetsAt, row.fableMinutes),
  } };
}

function validLeaseLimits(value: unknown, now: number): boolean {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const limits = value as Record<string, unknown>;
  const windowKeys = ["fiveHour", "weekly", "fableWeekly"];
  if (Object.keys(limits).some(key => !["fetchedAt", "plan", ...windowKeys].includes(key))) return false;
  if (typeof limits.fetchedAt !== "number" || !Number.isSafeInteger(limits.fetchedAt) || limits.fetchedAt <= 0 || limits.fetchedAt > now + 60_000) return false;
  if (limits.plan !== undefined && limits.plan !== null && (typeof limits.plan !== "string" || limits.plan.length > 64)) return false;
  const finite = (x: unknown, min: number) => typeof x === "number" && Number.isFinite(x) && x >= min;
  return windowKeys.every(key => {
    const window = limits[key];
    if (window === undefined || window === null) return true;
    if (typeof window !== "object" || Array.isArray(window)) return false;
    const w = window as Record<string, unknown>;
    return Object.keys(w).every(k => ["usedPercent", "resetsAt", "windowMinutes"].includes(k))
      && finite(w.usedPercent, 0)
      && (w.resetsAt === undefined || w.resetsAt === null || Number.isSafeInteger(w.resetsAt) && (w.resetsAt as number) > 0)
      && (w.windowMinutes === undefined || w.windowMinutes === null || finite(w.windowMinutes, 1));
  });
}

function isAccountConfigImportResult(value: unknown): value is AccountConfigImportResult {
  if (value === null || typeof value !== "object") return false;
  const result = value as Record<string, unknown>;
  return typeof result.accountId === "string" &&
    Array.isArray(result.imported) && result.imported.every((path) => typeof path === "string") &&
    Array.isArray(result.skipped) && result.skipped.every((path) => typeof path === "string");
}

/** Verbs whose result `status` is the verb's own report, not a command status (see withIdempotency). */
const OWN_STATUS_VERBS: ReadonlySet<RpcVerb> = new Set<RpcVerb>([
  "cell.capture",
  "cell.remove",
  "cell.evict",
  "cell.park",
  "bee.move",
  "cell.exec",
  "cell.retained.remove",
  "bee.handoff",
]);

export class HiveDaemon {
  cfg: ResolvedNodeConfig;
  private readonly deliveryFiles = new DeliveryFiles();
  private store: CoreStore | null = null;
  private readonly secretExecutions = new Map<string, {beeId: string; cellId: string; nodeId: string; controller: AbortController}>();
  private integrityCheck: Promise<{ ok: boolean; results: string[]; durationMs: number }> | null = null;
  private integrityCheckAt = -Infinity;
  private threadOperations: ThreadOperations | null = null;
  private driver: RuntimeHost | null = null;
  private cells: CellService | null = null;
  private core: DaemonCore | null = null;
  private hostPower: HostPowerMonitor | null = null;
  private telemetry: TelemetryStore | null = null;
  private spawnTimingsState: CellSpawnTimings | undefined;
  private spawnMachine: CellSpawnMachine | null = null;
  private warmPoolPaused: boolean | undefined;
  private rpc: RpcServer | null = null;
  private tickTimer: NodeJS.Timeout | null = null;
  private tickRequested = false;
  /** Event-loop delay histogram: stalls anywhere (tick, RPC handler, fs) starve the accept loop. */
  private loopDelay: IntervalHistogram | null = null;
  private readonly identityRecovery = new IdentityRecovery();
  private readonly lockResolverQueue = new ThreadWriterLockResolverQueue();
  private statusUnresolvedAtBoot: Array<{ beeId: string; generation: number }> = [];
  private identityWarningAt = 0;
  private identityRecoveryTimer: NodeJS.Timeout | null = null;
  private readonly childHealth = new ChildHealthMonitor(line => this.log(line));
  private loopDelayTimer: NodeJS.Timeout | null = null;
  private readonly processCpu = new ProcessCpuMeter();
  private processCpuTimer: NodeJS.Timeout | null = null;
  private readonly startedAt = Date.now();
  readonly instanceId = randomUUID();
  private ticks = 0;
  private tickErrors = 0;
  private lastTickAt: number | null = null;
  private lastAutoTitleAt = 0;
  private readonly autoTitleCandidates = new Set<string>();
  private changes = emptyChanges();
  private threadOperationsLive = true;
  private quotaRecoveryLive = true;
  private lastBoot: BootReport | null = null;
  private readonly bootStatus = new BootStatus(this.startedAt);
  private readonly startAbort = new AbortController();
  private stopping = false;
  private readonly opLog: string[] = [];
  private accounts: AccountsService | null = null;
  private loginFlows: LoginFlowService | null = null;
  private quotaRecovery: QuotaRecovery | null = null;
  private authResume: AuthResume | null = null;
  /** v31 — Cell disk retention pass + `cell.gc` / `cell.evict`. */
  private retention: CellRetentionService | null = null;
  private startFloor: StartFloor | null = null;
  private readonly startFloorFlagged = new Set<string>();
  private readonly unboundAgyFlagged = new Set<string>();
  private readonly agyStarting = new Map<string, string>();
  private readonly agyStartingHeld = new Set<string>();
  private segmenter: TranscriptSegmenter | null = null;
  private transcriptObjects: TranscriptObjectStore | null = null;
  /** Tracked filesystem readiness; no lock wait runs inside the core/store writer. */
  private readonly accountActivations = new Map<string, AccountActivationState>();
  private accountActivationCandidates = new Map<string, { commandId: number; attempts: number; enqueuedAt: number }>();
  /** Due start commands held because their account cannot authenticate here; value = the refusal code last logged. */
  private readonly runtimeStartHolds = new Map<string, string>();
  private readonly runtimeStartProbeAt = new Map<string, { at: number; attempts: number; revision: string }>();
  /** Allocator claims refused for account readiness inside a transaction, awaiting their post-rollback fence + release. */
  private readonly refusedClaims = new Map<string, AccountAdmissionClaim>();
  private gatewayActivationRevision = "";
  private activationRevisionEpoch = -1;
  private tickEpoch = 0;
  private readonly accountConfigImport: AccountConfigImportService;
  private readonly deps: HiveDaemonDeps;
  scheduling: (() => SchedulingStatus) | null = null;
  /** v7 rotation bound: one attempt per (bee, generation) exhaustion event. */
  private readonly rotatedGenerations = new Map<string, number>();
  private lastWeeklyCeilingSweepAt = 0;
  private readonly weeklyCeilingMoves = new Map<string, { account: string; at: number }>();
  private readonly weeklyCeilingNotes = new Map<string, { afterGeneration: number; body: string }>();
  /** In-flight async idempotent verbs by key: a concurrent duplicate joins the first execution instead of re-running it. */
  private effectInFlight?: Map<string, { verb: "spawn"; fingerprint: string; promise: Promise<SpawnResult> }>;
  private readonly leaseBatchesInFlight = new Set<string>();
  private readonly asyncInFlight = new Map<string, Promise<object>>();
  private naming: ResolvedNamingConfig;
  private contextPolicy: ContextPolicyConfig;
  private autoTitle: AutoTitleDispatcher | null = null;
  private titleGenerator: TitleGeneratorService | null = null;
  private readonly performance: PerformanceProfiler;
  private activeStartupPhase: PerformanceSpan | null = null;
  private readonly beeTmp: BeeTmpPolicy | null;
  private runnerSocketDir: string;
  private readonly inheritedTmpDir: string;
  private readonly legacyRunnerSocketDirs: string[] = [];
  private readonly beeTmpNoticeLogged = new Set<string>();

  constructor(cfg: ResolvedNodeConfig, deps: HiveDaemonDeps = {}) {
    cfg.agents[RUNTIME_PROBE_AGENT] ??= { command: process.execPath, args: ["-e", RUNTIME_PROBE_STUB], adapter: "stub" };
    validateNodeStatePaths(cfg);
    this.cfg = cfg;
    this.deps = deps;
    this.beeTmp = resolveBeeTmpPolicy(cfg.nodeKind, cfg.beeTmpRoot, process.env, undefined, cfg.dataDir);
    this.inheritedTmpDir = tmpdir();
    this.runnerSocketDir = this.inheritedTmpDir;
    this.naming = cfg.naming;
    this.contextPolicy = cfg.contextPolicy;
    this.performance = createPerformanceProfiler({ log: (op) => this.log(op) });
    this.accountConfigImport = new AccountConfigImportService({
      gatewayNames: () => [...(this.store?.listGateways().map((gateway) => gateway.name) ?? []), ...gatewayRecordNames()],
    });
  }

  /** The account plane (tests reach the selector / capture / importer through it). */
  get accountsService(): AccountsService {
    if (!this.accounts) throw new Error("daemon not started");
    return this.accounts;
  }

  /** v16: the login-flow plane (tests reach worker status / boot reconciliation through it). */
  get loginFlowService(): LoginFlowService {
    if (!this.loginFlows) throw new Error("daemon not started");
    return this.loginFlows;
  }

  // -------------------------------------------------------------------------
  // lifecycle
  // -------------------------------------------------------------------------

  async start(): Promise<void> {
    const runtimeTarget = `${process.platform}-${process.arch}`;
    if (BUILD_IDENTITY.target !== runtimeTarget) throw new Error(`daemon: build target ${BUILD_IDENTITY.target} differs from runtime target ${runtimeTarget}; install an artifact built for this node`);
    mkdirSync(this.cfg.dataDir, { recursive: true, mode: 0o700 });
    const privateRunnerSockets = process.platform !== "darwin";
    const sockets = placeDaemonSockets(this.cfg.dataDir, this.cfg.socketPath, privateRunnerSockets
      ? { runnerSocketDir: join(this.cfg.dataDir, RUNNER_SOCKET_DIR_NAME), runnerFallbackSubdir: RUNNER_SOCKET_DIR_NAME, runnerLastResortDir: this.inheritedTmpDir }
      : { runnerSocketDir: this.inheritedTmpDir });
    this.cfg = { ...this.cfg, socketPath: sockets.socketPath };
    this.runnerSocketDir = sockets.runnerSocketDir;
    if (sockets.socketDir) this.legacyRunnerSocketDirs.push(sockets.socketDir);
    if (privateRunnerSockets) {
      mkdirSync(this.runnerSocketDir, { recursive: true, mode: 0o700 });
      this.log(`runner.sockets dir=${this.runnerSocketDir}`);
    }
    if (sockets.socketDir) this.log(`socket.relocated dir=${sockets.socketDir} socket=${sockets.socketPath}`);
    mkdirSync(this.cfg.sessionLogDir, { recursive: true });
    mkdirSync(dirname(this.cfg.logPath), { recursive: true });
    if (this.beeTmp) applyDaemonTmpPolicy(this.beeTmp, process.env, (path, was) => this.log(`tmp.replaced path=${path} was=${was}`));
    this.log(describeBeeTmpPolicy(this.beeTmp));
    if (this.beeTmp) this.log(describeScratchSocketHeadroom(this.beeTmp));
    if (this.cfg.beeTmpRootInvalid) this.log(`tmp.policy_invalid reason=${JSON.stringify(this.cfg.beeTmpRootInvalid)}`);
    if (process.platform === "darwin") {
      const userTemp = darwinUserTempDir();
      this.log(userTemp ? `sandbox.scratch darwinUserTemp=${userTemp}` : "sandbox.scratch darwinUserTemp=unresolved fallback=/private/var/folders");
    }
    if (this.cfg.beeSandboxTmpBytesInvalid) this.log(`tmp.sandbox_cap_invalid reason=${JSON.stringify(this.cfg.beeSandboxTmpBytesInvalid)} using=${DEFAULT_SANDBOX_TMPFS_BYTES}`);
    this.performance.start();
    const startup = this.performance.startSpan("daemon.start.total");
    try {
      await this.startProfiled();
      startup.end();
    } catch (error) {
      this.activeStartupPhase?.end("error");
      this.activeStartupPhase = null;
      startup.end("error");
      await this.rpc?.close();
      this.rpc = null;
      removeEndpointRecord(this.cfg.dataDir, this.instanceId);
      this.store?.close();
      this.store = null;
      this.telemetry?.close();
      this.performance.stop();
      if (this.startAbort.signal.aborted) this.log(`daemon.start_aborted pid=${process.pid}`);
      throw error;
    }
  }

  private async listenRpc(): Promise<void> {
    this.rpc = new RpcServer({
      admitConfined: (verb, params, conn) => this.admitConfined(verb, params, conn),
      classifyPeer: peer => classifyPeer(peer, {owner: () => this.peerOwner(peer)}),
      peerConfinement: (peerClass, registered) => peerConfinement(peerClass, {strict: this.confinementReasons.size > 0, registered}),
      assertServiceCaller: peerClass => {
        if (peerOwner({peerClass})) throw new RpcError("caller_not_trusted", "A bee runtime cannot register as the Apiary service");
      },
      socketPath: this.cfg.socketPath,
      dataDir: this.cfg.dataDir,
      instance: { id: this.instanceId, dataDir: canonicalPath(this.cfg.dataDir) },
      localTrust: this.cfg.rpcLocalTrust,
      securityAudit: (kind, payload) => this.store?.recordLocalRpcEvent(kind as "rpc.peer_credentials_unavailable" | "rpc.local_refused" | "rpc.local_registered", payload),
      log: (op) => this.log(op),
      dispatch: (verb, params, conn) => this.dispatch(verb, params, conn),
      starting: () => this.bootStatus.startingHealth(),
      performance: this.performance,
    });
    try {
      await this.rpc.listen(() => writeEndpointRecord(this.cfg.dataDir, { instanceId: this.instanceId, dataDir: canonicalPath(this.cfg.dataDir), socketPath: resolve(this.cfg.socketPath), pid: process.pid, startedAt: this.startedAt, ...this.daemonProcessIdentity() }));
    } catch (error) {
      removeEndpointRecord(this.cfg.dataDir, this.instanceId);
      throw error;
    }
  }

  private noteStoreUpgrade(progress: StoreUpgradeProgress): void {
    const previous = this.bootStatus.starting()?.phase;
    this.bootStatus.storeProgress(progress);
    if (previous !== progress.phase) this.log(`boot.phase phase=${progress.phase} schema=${progress.schemaFrom}->${progress.schemaTo}${progress.bytesTotal !== null ? ` bytes=${progress.bytesTotal}` : ""}`);
  }

  private logBackupRetention(retention: StoreBackupRetention): void {
    for (const backup of retention.removed) this.log(`store.backup.removed name=${backup.name} bytes=${backup.bytes} kind=${backup.kind}`);
    for (const entry of retention.skipped) this.log(`store.backup.retention_skipped name=${entry.name} reason=${JSON.stringify(entry.reason)}`);
    this.log(`store.backup.retention kept=${retention.kept.length} newest=${retention.kept[0]?.createdAt ?? "none"} removed=${retention.removed.length} removed_bytes=${retention.removed.reduce((total, backup) => total + backup.bytes, 0)} skipped=${retention.skipped.length}`);
  }

  abortStart(): void {
    this.startAbort.abort();
  }

  private daemonProcessIdentity() {
    const identity = inspectProcess(process.pid);
    // Preserve degraded RPC service when the optional native bridge is unavailable.
    // Deploy readers require exact evidence and will not follow this record.
    return identity.kind === "present" ? { processBirth: identity.birth, bootId: identity.bootId } : {};
  }

  private async startProfiled(): Promise<void> {
    const storage = this.performance.startSpan("daemon.start.storage");
    this.activeStartupPhase = storage;
    this.telemetry = new TelemetryStore(this.cfg.telemetryPath);
    // Opening the store IS the single-daemon lock (B9): a second daemon on
    // this node dies right here with SecondWriterError.
    const pacer = new LoopPacer();
    const store = await openCoreStoreUpgrading(this.cfg.storePath, {
      buildIdentity: JSON.stringify(BUILD_IDENTITY),
      maxAttempts: this.cfg.maxAttempts,
      backoffBaseMs: this.cfg.backoffBaseMs,
      threadWriterLockRetryWindowMs: this.cfg.threadLockWindowMs,
      asleepMailBatchMsForBee: (bee) => this.championTokenPolicy(bee)?.asleepMailBatchMs ?? null,
      asleepMailBatchConfigured: () => asleepMailBatchConfigured(this.contextPolicy),
      ...(this.deps.storeMigrateSteps ? { testMigrationSteps: this.deps.storeMigrateSteps } : {}),
    }, {
      pacer,
      signal: this.startAbort.signal,
      locked: async (upgrade) => {
        this.log(`boot.store_locked upgrade=${upgrade ? `${upgrade.schemaFrom}->${upgrade.schemaTo}` : "none"}`);
        await this.listenRpc();
      },
      abandonedPartials: (cleanup) => {
        for (const partial of cleanup.removed) this.log(`store.backup.partial_removed name=${partial.name} bytes=${partial.bytes}`);
        for (const partial of cleanup.skipped) this.log(`store.backup.partial_skipped name=${partial.name} reason=${JSON.stringify(partial.reason)}`);
      },
      backupRetention: (retention) => this.logBackupRetention(retention),
      progress: (progress) => this.noteStoreUpgrade(progress),
      verify: async (path) => {
        await this.deps.storeUpgradeGate?.(this.startAbort.signal);
        return verifyStoreBackupOffLoop(path, undefined, this.startAbort.signal);
      },
    });
    this.store = store;
    store.setAgyAgentNames(Object.keys(this.cfg.agents).filter((name) => this.isAgyAgent(name)));
    this.bootStatus.reconciling();
    this.log("boot.phase phase=boot_reconcile");
    store.onChange(change => this.noteChange(change));
    for (const candidate of store.listAutoTitleCandidates()) this.autoTitleCandidates.add(candidate.id);
    const redaction = store.rpcIdempotencyRedactionReceipt;
    if (redaction) {
      this.log(`store.migration.rpc_idempotency_env seen=${redaction.seen} redacted=${redaction.redacted} skipped_unparseable=${redaction.skippedUnparseable} skipped_unrecognised=${redaction.skippedUnrecognised} complete=${redaction.complete} ms=${redaction.wallMs}`);
    }
    this.threadOperations = new ThreadOperations(store, beeId => this.resolveSpawnSpec(beeId));
    for (const operation of store.listThreadOperations()) if (operation.failure?.code === "successor_deleted") this.removeThreadArtifacts(operation.id);
    storage.end();
    this.activeStartupPhase = null;
    const services = this.performance.startSpan("daemon.start.services");
    this.activeStartupPhase = services;
    const codexSpec = this.cfg.agents.codex;
    this.titleGenerator = new TitleGeneratorService({
      log: (op) => this.log(op),
      recordUsage: (usage) => store.recordNamingUsage(usage),
      ...(codexSpec?.command ? { codexCommand: codexSpec.command } : {}),
      ...(codexSpec?.args ? { codexArgs: codexSpec.args } : {}),
    });
    this.autoTitle = createStoreAutoTitleDispatcher(store, {
      naming: () => this.naming,
      statePath: join(this.cfg.dataDir, "auto-title.json"),
      log: (op) => this.log(op),
      generate: (context) => this.titleGenerator!.generate(context, this.naming),
      onSettled: () => this.core?.schedule(AUTO_TITLE_KEY, Date.now()),
    });
    this.titleGenerator.warm(this.naming);
    this.accounts = new AccountsService({
      store,
      cfg: this.cfg,
      log: (op) => this.log(op),
      keychainReader: this.deps.keychainReader,
      keychainWriter: this.deps.keychainWriter,
      fetchers: this.deps.fetchers,
      ...(this.deps.gatewayMcpSeeder ? { gatewayMcpSeeder: this.deps.gatewayMcpSeeder } : {}),
      gateways: () => this.gateways(),
      skillsSync: (homePath, harness) => this.syncSkillsIntoHome(homePath, harness),
      onCredentialValidated: (accountId, by) => this.credentialValidatedQuietly(accountId, by),
    });
    const accounts = this.accounts;
    if (accounts.platform === "darwin" && accounts.nativeAccount("codex")) await accounts.nativeLoginSource("codex");
    this.quotaRecovery = new QuotaRecovery(store, row => this.recoverQuota(row.id));
    this.authResume = new AuthResume({
      store,
      log: (op) => this.log(op),
      accountForGeneration: (bee, generation) => accounts.accountForGeneration(bee, generation),
      credentialRevision: (account) => accounts.credentialRevision(account),
      material: (account) => accounts.authDeathMaterial(account),
    });
    this.loginFlows = new LoginFlowService({
      store,
      cfg: this.cfg,
      accounts: this.accounts,
      log: (op) => this.log(op),
      ...(this.deps.loginTransports ? { transports: this.deps.loginTransports } : {}),
      ...(this.deps.loginSpawner !== undefined ? { spawner: this.deps.loginSpawner } : {}),
      ...(this.deps.loginTmuxExec ? { tmuxExec: this.deps.loginTmuxExec } : {}),
      onCompleted: (accountId) => this.credentialValidatedQuietly(accountId, "login"),
    });
    services.end();
    this.activeStartupPhase = null;
    this.confinementBwrap = bwrapMode();
    for (const reason of strictConfinementReasons(this.confinementBwrap.setuid)) this.confinementReason(reason);
    this.log(`security.confinement strict=${this.confinementReasons.size > 0} bwrap=${JSON.stringify(this.confinementBwrap)}`);
    const drivers = this.performance.startSpan("daemon.start.drivers");
    this.activeStartupPhase = drivers;
    // v23: the bee row owns its CURRENT session log file (a handoff opens a
    // new transcript segment with its own file); drivers ask the store. Only
    // Honeybee-owned files (under sessionLogDir) are honored: a frozen import
    // records the OLD world's transcript path on the row, and the native
    // stream must never be appended to that file.
    const sessionLogPathFor = (beeId: string): string | null => this.ownedSessionLogPath(store.getBee(beeId)?.sessionLogPath ?? null);
    const cells = new CellService({
      cellsRoot: this.cfg.cellsRoot,
      nodeKind: this.cfg.nodeKind,
      runtimeLive: (beeId: string) => this.cellRuntimeLive(beeId),
      sandboxKvm: this.cfg.cellKvm,
      sandboxMasks: () => this.sandboxMasks(),
      resolveCell: (beeId: string) => this.resolveCellSpec(beeId),
      resolveSandboxWritablePaths: (beeId: string) => this.resolveCellSandboxWritablePaths(beeId),
      ...(this.cfg.beeSandboxTmpBytes !== undefined ? { sandboxTmpfsBytes: this.cfg.beeSandboxTmpBytes } : {}),
      log: (op: string) => this.log(op),
      onCellMaterialized: (beeId: string, execution?: ExecutionStart) => this.onCellMaterialized(beeId,execution),
      onCellWorkRestored: (beeId: string, outcome: WorkRestoreOutcome) => this.onCellWorkRestored(beeId, outcome),
      onProvisionTiming: (beeId, generation, timing) => this.spawnTimings.provisioned(beeId, generation, timing, spawnClock()),
      onCellFiles: (beeId, generation, files) => this.spawnTimings.files(beeId, generation, files),
      ...(this.cfg.cellRetention.fetchUpstream ? { upstreamRefresh: { root: upstreamRootFor(this.cfg.dataDir) } } : {}),
      onUpstreamRefreshed: (originRepo, result) => {
        const sync = result.sync;
        if (sync == null) return;
        const error = sync.refresh.status === "failed" ? ` error=${JSON.stringify(sync.refresh.error)}` : "";
        const skipped = sync.skipped == null ? "" : ` skipped=${JSON.stringify(sync.skipped)}`;
        this.log(`cell.upstream origin=${originRepo} mirror=${sync.refresh.status} ref=${sync.trackingRef ?? "-"} before=${sync.before ?? "-"} after=${sync.after ?? "-"} ms=${sync.durationMs}${result.built > 0 ? ` pool_built=${result.built}` : ""}${skipped}${error}`);
      },
      backgroundProvisioning: true,
      ...(this.cfg.cellWarmPoolFree > 0
        ? { warmPool: { targetFree: this.cfg.cellWarmPoolFree, maxSize: this.cfg.cellWarmPoolMaxSize }, warmPoolRoom: () => this.warmPoolRoom() }
        : {}),
    });
    this.cells = cells;
    const driver = new RuntimeHost({
      sessionLogDir: this.cfg.sessionLogDir,
      sessionLogPathFor,
      stopKillGraceMs: this.cfg.stopKillGraceMs,
      adoptToleranceMs: this.cfg.adoptToleranceMs,
      wake: () => this.requestTick(),
      runtimeIdentity: {...store.runtimeIdentityHooks(), unavailable: (beeId: string, generation: number) => this.retainProcessIdentity(beeId, generation)},
      onRuntimeReady: (beeId: string, pid: number | null) => this.observeCellRuntimeNamespace(beeId, pid),
      onRuntimeLaunched: (beeId, generation, proc) => {
        if (this.stopping) return;
        try {
          store.recordRuntimeProc(beeId, generation, proc);
        } catch (error) {
          this.log(`runtime.proc_record_failed bee=${beeId} gen=${generation} err=${JSON.stringify(error instanceof Error ? error.message : String(error))}`);
        }
      },
      priorGenerationsFor: (beeId, currentGeneration) =>
        store.listRuntimes(beeId).map((row) => row.generation).filter((gen) => gen < currentGeneration).reverse(),
      canEndPriorRunner: (beeId) => this.canEndPriorRunner(beeId),
      onPriorRunnerEvent: (event) => {
        this.log(`runner.prior_${event.kind} bee=${event.beeId} gen=${event.generation} currentGen=${event.currentGeneration} pid=${event.pid ?? "-"}${event.reason ? ` reason=${event.reason}` : ""}`);
      },
      execution: store.executionRuntimeHooks(),
      executionStartFor: (beeId: string, generation: number) => store.existingExecutionStart(beeId,generation),
      executionHostFor: (start: ExecutionStart) => store.executionStartHost(start),
      resolveExecutionAdapter: (beeId: string) => {
        const bee = store.getBee(beeId), spec = bee ? this.cfg.agents[bee.agent] : null;
        if (!bee || !spec) throw new ExecutionFenceError("rpc_execution_history_unknown","Fenced adapter cannot be resolved read-only");
        const adapter = composeSpawn(spec,spec.adapter ?? bee.agent,bee,[],null).adapter;
        if (!adapter) throw new ExecutionFenceError("rpc_execution_history_unknown","Fenced adapter is unavailable");
        return adapter;
      },
      socketDir: this.runnerSocketDir,
      resolve: (beeId: string, generation?: number) => this.resolveSpawnSpec(beeId, generation),
      prepare: (beeId: string, generation: number, execution: ExecutionStart | null, done: (failure?: string) => void) => {
        if (store.getBee(beeId)?.substrate !== "cell") return null;
        this.spawnTimings.started(beeId, generation, spawnClock());
        return cells.prepare(beeId, generation, execution, done);
      },
      onObserved: (event) => {
        cells.observed(event);
        this.spawnTimings.observed(event);
      },
      onSpawnMark: (beeId, generation, mark, at) => this.spawnTimings.mark(beeId, generation, mark, at),
      extraEvidence: (live, cleared) => cells.evidence(live, cleared),
    });
    this.driver = driver;
    for (const warning of this.cfg.startFloor.warnings) this.log(`config.start_floor.invalid ${warning}`);
    this.startFloor = new StartFloor({
      policy: this.cfg.startFloor,
      roles: () => this.startVolumeRoles(),
      now: () => Date.now(),
      log: (op) => this.log(op),
      ...(this.deps.startFloorStatfs ? { statfs: this.deps.startFloorStatfs } : {}),
      ...(this.deps.startFloorSampleMs !== undefined ? { sampleMs: this.deps.startFloorSampleMs } : {}),
      ...(this.deps.startFloorBelowSampleMs !== undefined ? { belowSampleMs: this.deps.startFloorBelowSampleMs } : {}),
    });
    const retentionHistory = await pacer.run(store.cellRetentionHistorySteps());
    this.retention = new CellRetentionService({
      cellsRoot: this.cfg.cellsRoot,
      policy: this.cfg.cellRetention,
      store: () => this.mustStore(),
      now: () => Date.now(),
      log: (op) => this.log(op),
      cellInUse: (beeId, runtime, cellState) =>
        store.retainsMultilineRuntimeContent(beeId, canonicalPath(this.cfg.dataDir)) || (cellState === "retained"
          ? this.cellRuntimeLive(beeId, runtime?.generation ?? 0)
          : (runtime != null && runtime.state !== "stopped") || driver.hasProcess(beeId, runtime?.generation ?? 0)),
      cellUsers: () => [...store.beesWithLiveRuntime(), ...store.beesWithMultilineDelivery(), ...driver.snapshotLive().map((live) => live.beeId)],
      opInFlight: (cellId) => {
        this.releaseAbsentCellOps(cellId);
        return this.cellHasInFlightOp(cellId);
      },
      forgetCell: (beeId) => cells.forgetCell(beeId),
      ...(this.deps.retentionWorkerUrl ? { workerUrl: this.deps.retentionWorkerUrl } : {}),
      ...(this.deps.retentionInitialDelayMs !== undefined ? { initialDelayMs: this.deps.retentionInitialDelayMs } : {}),
      ...(this.deps.retentionDiskCheckMs !== undefined ? { diskCheckMs: this.deps.retentionDiskCheckMs } : {}),
      ...(this.deps.retentionPressureRetryMs !== undefined ? { pressureRetryMs: this.deps.retentionPressureRetryMs } : {}),
      ...(this.deps.retentionStatfs ? { statfs: this.deps.retentionStatfs } : {}),
      dataDir: this.cfg.dataDir,
      audit: (kind, payload) => this.mustStore().recordCellRetentionEvent(kind, payload),
      clearBeeTmp: (beeId) => this.removeBeeTmp(beeId),
      scratchDirOf: (beeId) => (this.beeTmp ? beeTmpDir(this.beeTmp, beeId) : null),
      transcriptObjects: () => this.segmenter?.objects() ?? null,
      startFloor: () => this.startFloor?.current() ?? null,
      wipNode: () => this.wipNode(),
      wipNodeScopes: () => this.mustStore().wipNodeScopes(this.wipNode()),
      lastRecordedPass: (kind) => retentionHistory.passes[kind ?? "any"],
      loadJudgments: () => this.mustStore().cellRetentionJudgments(),
      saveJudgments: (encoded) => this.mustStore().putCellRetentionJudgments(encoded),
      recentEvictionTimes: (sinceTs) => retentionHistory.evictions.filter(eviction => eviction.ts >= sinceTs).map(eviction => eviction.ts),
      lastDailyCapAt: () => retentionHistory.dailyCapAt,
    });
    for (const warning of this.cfg.cellRetention.warnings) this.log(`config.retention.invalid ${warning}`);
    for (const warning of this.cfg.transcriptSegments.warnings) this.log(`config.transcripts.invalid ${warning}`);
    for (const warning of this.cfg.champions.warnings) this.log(`config.champions.invalid ${warning}`);
    this.log(`champions homes=${this.cfg.champions.homesDir} store=${this.cfg.transcriptSegments.storeDir}`);
    for (const gateway of store.listGateways()) {
      try {
        this.log(`gateway.file name=${gateway.name} path=${await writeGatewayFile(gateway)}`);
      } catch (error) {
        this.log(`gateway.file_unavailable name=${gateway.name} error=${error instanceof Error ? error.message : String(error)}`);
      }
    }
    for (const warning of this.cfg.durability.warnings) this.log(`config.durability.invalid ${warning}`);
    for (const warning of this.cfg.contextPolicyWarnings ?? []) this.log(`config.context_policy.ignored ${warning}`);
    if (this.cfg.durability.resumeBundle.enabled) {
      const keyFile = this.cfg.durability.resumeBundle.keyFile;
      if (!existsSync(keyFile)) {
        if (this.store?.humanRefIssuer()) this.log(`durability.resume_bundle.key_unavailable key_file=${keyFile} reason=enrolled_node_expects_provisioned_key`);
        else {
          try {
            writeResumeKey(keyFile);
            this.log(`durability.resume_bundle.key_created key_file=${keyFile} reason=unenrolled_node`);
          } catch (err) {
            this.log(`durability.resume_bundle.key_unavailable key_file=${keyFile} err=${JSON.stringify(err instanceof Error ? err.message : String(err))}`);
          }
        }
      }
      this.resumeSync = new BeeResumeSync({
        store: () => this.mustStore(),
        root: this.cfg.transcriptSegments.storeDir,
        keyFile,
        keep: this.cfg.durability.resumeBundle.keep,
        now: () => Date.now(),
        log: (op) => this.log(op),
        accountHome: (bee) => accountHomeOf(this.mustStore(), bee),
        harness: (bee) => this.cfg.agents[bee.agent]?.adapter ?? bee.agent,
        ...(this.deps.resumeBundleMinIntervalMs !== undefined ? { minIntervalMs: this.deps.resumeBundleMinIntervalMs } : {}),
      });
      this.log(`durability.resume_bundle.enabled store=${this.cfg.transcriptSegments.storeDir} key_file=${keyFile} keep=${this.cfg.durability.resumeBundle.keep}`);
    }
    this.championHomes = new ChampionHomeSync({
      store: () => this.mustStore(),
      root: this.cfg.transcriptSegments.storeDir,
      now: () => Date.now(),
      log: (op) => this.log(op),
      maxFileBytes: this.cfg.cellRetention.wipMaxFileBytes,
      includeSecrets: this.cfg.champions.homeSyncIncludeSecrets,
      ...(this.deps.championHomeMinIntervalMs !== undefined ? { minIntervalMs: this.deps.championHomeMinIntervalMs } : {}),
      ...(this.deps.championStaleHomeRetentionMs !== undefined ? { staleHomeRetentionMs: this.deps.championStaleHomeRetentionMs } : {}),
    });
    this.transcriptObjects = createDirectoryTranscriptObjectStore(this.cfg.transcriptSegments.storeDir);
    this.segmenter = new TranscriptSegmenter({
      store: () => this.mustStore(),
      objectStore: this.transcriptObjects,
      now: () => Date.now(),
      log: (op) => this.log(op),
      maxLines: this.cfg.transcriptSegments.maxLines,
      maxRawBytes: this.cfg.transcriptSegments.maxRawBytes,
      ...(this.deps.transcriptMaxWorkers !== undefined ? { maxWorkers: this.deps.transcriptMaxWorkers } : {}),
    });
    this.log(`transcripts.segments store=${this.cfg.transcriptSegments.storeDir} max_lines=${this.cfg.transcriptSegments.maxLines} max_raw_bytes=${this.cfg.transcriptSegments.maxRawBytes} projection=${TRANSCRIPT_PROJECTION_VERSION}`);
    const nowFn = this.deps.clock ?? Date.now;
    this.hostPower = new HostPowerMonitor({
      ...(this.deps.hostPowerPlatform !== undefined ? { platform: this.deps.hostPowerPlatform } : {}),
      ...(this.deps.readHostPower !== undefined ? { read: this.deps.readHostPower } : {}),
      ...(this.deps.readHostAsleepMs !== undefined ? { readAsleepMs: this.deps.readHostAsleepMs } : {}),
      ...(this.deps.darkWakeRecheckMs !== undefined ? { recheckMs: this.deps.darkWakeRecheckMs } : {}),
      ...(this.deps.darkWakeStuckReleaseMs !== undefined ? { stuckReleaseMs: this.deps.darkWakeStuckReleaseMs } : {}),
      now: nowFn,
      log: (op) => this.log(op),
    });
    this.core = new DaemonCore({
      store,
      driver,
      hostPower: this.hostPower,
      isCodexAgent: (agent) => agent === "codex" || this.cfg.agents[agent]?.adapter === "codex",
      multilineFallback: {
        files: this.deliveryFiles,
        root: canonicalPath(this.cfg.dataDir),
        rootForBee: bee => {
          const wrapper = cells.cellOf(bee.id)?.paths.wrapperDir;
          return deliveryContentRoot(canonicalPath(this.cfg.dataDir), bee.substrate, bee.substrate === "cell" && sandboxEnabled(this.cfg.nodeKind, this.resolveCellSpec(bee.id).sandbox), wrapper ? canonicalPath(wrapper) : null);
        },
        worktrees: bee => {
          const space = cells.cellOf(bee.id)?.paths.spaceDir;
          return [canonicalPath(bee.cwd), ...(space ? [canonicalPath(space)] : [])];
        },
      },
      policy: {
        bootHangTimeoutSteps: this.cfg.bootHangTimeoutMs,
        commandsPerStep: this.cfg.commandsPerTick,
        idleWindowSteps: this.cfg.idleWindowMs > 0 ? this.cfg.idleWindowMs : null,
        i1DeadlineSteps: this.cfg.i1DeadlineMs,
      },
      now: Date.now,
      log: (op) => this.log(op),
      onI1Violation: (v) => this.recordI1(v),
      removeSessionLog: (path) => rmSync(path, { force: true }),
      ...(this.beeTmp ? { removeBeeTmp: (beeId: string) => this.removeBeeTmp(beeId) } : {}),
      removeAgySession: (beeId: string) => this.removeAgySession(beeId),
      removeCellWork: (_beeId: string, cellId: string) => this.retention?.dropWork(cellId, "bee_deleted"),
      removeThreadArtifacts: operationId => this.removeThreadArtifacts(operationId),
      onFlagEvidence: (ev) => this.applyAccountPolicy(ev),
      beforeTurn: (beeId, generation) => this.admitProviderTurn(beeId, generation),
      onUsageEvidence: (ev) => this.applyUsageObservation(ev),
      performance: this.performance,
      sourceProcessAbsent: (beeId, generation) => this.sourceProcessAbsent(beeId, generation),
      relocateSession: (move, bee) => this.relocateMoveSession(move, bee),
      validatePlacement: (move, bee) => this.validateMoveDestination(move, bee),
      onIdentityUnresolved: (beeId, generation) => this.retainProcessIdentity(beeId, generation),
      onTranscriptQuiet: (beeId, _generation, reason) => {
        void this.segmenter?.requestCut(beeId, reason);
        this.pushCellWip(beeId, reason);
        this.syncChampionHome(beeId);
        this.resumeSync?.requestSync(beeId, reason);
        this.pendingImports.delete(beeId);
      },
      onSpawnFailure: (beeId, generation, flagged) => { void this.importBootFailed(beeId, generation, flagged); },
      blockedRuntimeStartBeeIds: () => this.prepareRuntimeStartCommands(),
      assertRuntimeStartReady: (command) => this.assertRuntimeStartReady(command),
      readHandoffTranscript: (bee, segments) => this.readHandoffTranscript(bee, segments),
      tryColdWakeHandoff: (bee, rt, now) => this.tryColdWakeHandoff(bee, rt, now),
      ...(this.deps.summarizeHandoff ? { summarizeHandoff: this.deps.summarizeHandoff } : {}),
      cellCaptureExecutor: this.cellCaptureExecutor(store),
      reconnectTools: command => driver.reconnectTools(command.beeId, command.targetGeneration!, command.id, async (apply, home) => {
        await this.accounts!.reconnectGatewayTools(home, async targets => {
          if (this.stopping) throw new Error("Daemon is shutting down");
          store.setReconnectTargets(command.id, targets);
          await apply(targets);
        });
      }),
      resolveThreadWriterLockAsync: (beeId, generation) => this.resolveThreadWriterLockAsync(beeId, generation),
    });
    drivers.end();
    this.activeStartupPhase = null;
    const reconcile = this.performance.startSpan("daemon.start.reconcile");
    this.activeStartupPhase = reconcile;
    // Behavior 2: re-adopt surviving runtimes by the identities core recorded
    // at spawn, so DaemonCore.reconcileBoot()'s snapshotLive() sees them and
    // reconcileAtBoot keeps their rows live instead of stopping them.
    await this.backfillCellRegistry(store, pacer);
    const unresolved = this.adoptSurvivors(store, driver, await this.adoptionCandidates(store, pacer));
    this.settleUnknownLaunchHomes();
    for (const row of unresolved) this.identityRecovery.retain({...row, since: store.runtimeIdentityUnresolvedSince(row.beeId, row.generation)});
    const reconciled = this.core.reconcileBoot(unresolved);
    this.recordHandoverAtBoot(store, driver);
    const expeditedBatches = store.expediteAsleepMailBatches();
    if (expeditedBatches > 0) this.log(`boot.asleep_mail_batch.expedited count=${expeditedBatches}`);
    this.lastBoot = await pacer.run(this.core.wakeSweepAtBoot(reconciled));
    for (const bee of store.eachBee()) {
      await pacer.pace();
      const flags = store.activeFlags(bee.id).filter(row => row.detail.startsWith("account_credentials_unusable:") || row.detail.startsWith("runtime_start_held:") || row.detail.startsWith(START_FLOOR_FLAG_PREFIX));
      if (flags.length === 0) continue;
      const pending = store.listCommands({ beeId: bee.id }).some(command => command.status === "queued" && ["spawn", "revive", "send_wake"].includes(command.verb));
      if (!pending) {
        this.clearRuntimeStartAttention(bee.id);
        this.clearStartFloorFlag(bee.id, "No runtime start is pending");
      } else if (flags.some(row => row.detail.startsWith(START_FLOOR_FLAG_PREFIX))) {
        this.startFloorFlagged.add(bee.id);
      }
    }
    await this.sweepBeeTmpAtBoot(store, pacer);
    this.sweepRunnerSocketsAtBoot(driver);
    this.reconcileCellOpsAtBoot();
    // v31: wrappers parked by an earlier pass are already evicted; finish deleting them.
    void this.retention.sweep();
    this.retention.reconcileKept();
    if (this.segmenter) setImmediate(() => { const scheduled = this.segmenter?.catchUp() ?? 0; this.log(`transcripts.segment.catch_up scheduled=${scheduled}`); });
    // v16: login workers do not survive a daemon restart (a PTY cannot be
    // re-adopted): settle their flows as interrupted, then remove the
    // retired tmux login seats this node's own daemons created.
    this.loginFlows.reconcileAtBoot();
    // HIVE-2: a restart mid-incident re-attempts coordinated recovery for any
    // Claude account left auth_needed, rather than stranding it until the next
    // periodic limits sweep.
    this.accounts?.scheduleRecoveryForAuthNeededClaude();
    // Finish credential-backup forgets journaled by account.remove before a crash.
    this.forgetRemovedCredentialBackups();
    void this.resumeLeaseCleanups();
    store.pruneAuthInterruptions(Date.now() - AUTH_INTERRUPTION_RETENTION_MS);
    reconcile.end();
    this.activeStartupPhase = null;
    const rpc = this.performance.startSpan("daemon.start.rpc");
    this.activeStartupPhase = rpc;
    this.bootStatus.ready();
    this.log("boot.phase phase=ready");
    this.log(`boot.paced yields=${pacer.yields} longest_slice_ms=${pacer.longestSlice}`);
    this.identityRecoveryTimer = setInterval(() => { this.retryProcessIdentities(); this.settleUnknownLaunchHomes(); }, 1000);
    this.identityRecoveryTimer.unref();
    if (await removeHandoverMarker(this.runtimeUpdate().root)) this.log(`boot.handover_marker_removed root=${this.runtimeUpdate().root}`);
    cells.trackOrigins(this.recentCellOrigins(store));
    void this.accounts?.credentialHandoff.reconcileStartup().catch(() => this.log("account.credentials.handoff_reconcile_failed"));
    rpc.end();
    this.activeStartupPhase = null;
    this.scheduleTick(this.cfg.tickMs);
    // Loop-delay watch (2026-08-21): tick.slow attributes stalls inside the
    // tick; this catches the rest (sync RPC-handler work, keychain/tmux
    // shell-outs) — at most one log line per minute, when the loop stalled.
    this.loopDelay = monitorEventLoopDelay({ resolution: 20 });
    this.loopDelay.enable();
    void this.childHealth.check();
    this.loopDelayTimer = setInterval(() => {
      void this.childHealth.check();
      const h = this.loopDelay;
      if (!h) return;
      const maxMs = Math.round(h.max / 1e6);
      const p99Ms = Math.round(h.percentile(99) / 1e6);
      if (maxMs >= 500) this.log(`loop.stall max=${maxMs}ms p99=${p99Ms}ms window=60s`);
      h.reset();
    }, 60_000);
    this.loopDelayTimer.unref();
    this.processCpu.sample();
    this.processCpuTimer = setInterval(() => this.processCpu.sample(), PROCESS_CPU_SAMPLE_MS);
    this.processCpuTimer.unref();
    this.log(`daemon.started pid=${process.pid} store=${this.cfg.storePath}`);
    if (this.naming.disabledReason) this.log(`naming.disabled reason=${JSON.stringify(this.naming.disabledReason)}`);
  }

  async shutdown(options: ShutdownOptions = {}): Promise<void> {
    if (this.stopping) return;
    this.stopping = true;
    this.log(`daemon.stopping pid=${process.pid}`);
    try {
      if (this.tickTimer) clearTimeout(this.tickTimer);
      if (this.identityRecoveryTimer) clearInterval(this.identityRecoveryTimer);
      if (this.loopDelayTimer) clearInterval(this.loopDelayTimer);
      if (this.processCpuTimer) clearInterval(this.processCpuTimer);
      this.cellNamespaces.dispose();
      this.loopDelay?.disable();
      this.tickTimer = null;
      await this.quotaRecovery?.stop();
      await this.segmenter?.stop();
      this.championHomes?.stop();
      this.resumeSync?.stop();
      await this.retention?.stop();
      this.titleGenerator?.close();
      this.titleGenerator = null;
      // v16: no login worker outlives the daemon (boot marks their flows interrupted).
      await this.loginFlows?.shutdown();
      await this.threadOperations?.shutdown();
      await this.rpc?.close();
      removeEndpointRecord(this.cfg.dataDir, this.instanceId);
      this.core?.detachReconnectOwner();
      this.lockResolverQueue.cancelAll();
      if (options.preserveRuntimes === false) {
        // Test/ephemeral ownership only. Production never selects this path:
        // deploys must preserve runtimes for successor-daemon re-adoption.
        try { this.cells?.dispose(); await this.driver?.disposeAllAndWait(); } finally {
          this.store?.close();
          this.telemetry?.close();
        }
      } else {
        if (typeof this.driver?.recordedProcs === "function" && typeof this.store?.currentRuntime === "function") {
          for (const proc of this.driver.recordedProcs()) {
            const rt = this.store.currentRuntime(proc.beeId);
            if (rt && rt.generation === proc.generation && rt.state !== "stopped" && (rt.pid == null || rt.pidStartedAt == null)) {
              try { this.store.recordRuntimeProc(proc.beeId, proc.generation, proc); } catch {}
            }
          }
        }
        this.store?.close();
        this.telemetry?.close();
        // Children are NOT killed: detached runtimes survive daemon restarts by
        // design and the next boot re-adopts them (contract §3.2). Their pipe
        // handles must not pin our event loop, though — detach them so the
        // process can actually exit.
        this.cells?.dispose();
        this.driver?.detachAll();
      }
      this.log("daemon.stopped");
      this.log(`daemon.stop_complete pid=${process.pid}`);
    } finally {
      this.performance.stop();
    }
  }

  /**
   * Run the next tick as soon as the loop is free instead of at the cadence
   * boundary. A tick is synchronous, so a caller can never observe one in
   * progress: a null timer only means the daemon is not running.
   */
  private noteChange(change: StoreChange): void {
    const kind = change.kind;
    if (QUIET_DAEMON_CHANGE_PREFIXES.some(prefix => kind.startsWith(prefix))) return;
    this.changes.any = true;
    if (kind.startsWith("account")) this.changes.accounts = true;
    if (change.beeId === null) return;
    if (kind.startsWith("runtime.") || kind === "bee.deleted") this.changes.runtimeBees.add(change.beeId);
    if (kind.startsWith("bee.") || kind === "mail.enqueued" || kind === "mail.replaced" || kind.startsWith("question.")) this.changes.titleBees.add(change.beeId);
  }

  private requestTick(): void {
    if (this.stopping || !this.tickTimer || this.tickRequested) return;
    this.tickRequested = true;
    clearTimeout(this.tickTimer);
    this.scheduleTick(nextTickDelayMs(0));
  }

  private scheduleTick(delayMs: number): void {
    this.tickTimer = withoutRpcCaller(() => setTimeout(() => {
      this.tickTimer = null;
      this.tickRequested = false;
      if (this.stopping) return;
      this.tick();
      if (!this.stopping) {
        this.scheduleTick(nextTickDelayMs(this.runtimeStartHolds.size > 0 ? Math.min(1000, this.cfg.tickMs) : this.cfg.tickMs));
      }
    }, delayMs));
  }

  private tick(): void {
    const core = this.core;
    const store = this.store;
    if (!core || !store || this.stopping) return;
    this.tickEpoch += 1;
    this.performance.measureSync("daemon.tick.total", () =>
      this.tickProfiled(core),
    );
  }

  private accountActivationKey(
    bee: BeeRow,
    account: AccountRow,
    command: { commandId: number; attempts: number },
  ): string {
    return JSON.stringify([
      this.gatewayActivationRevision,
      command.commandId,
      command.attempts,
      account.id,
      account.harness,
      account.homePath,
      bee.cwd,
      account.harness === "claude" ? this.accounts?.claudeKeychainEpoch(account) ?? 0 : 0,
    ]);
  }

  /**
   * Start account filesystem readiness outside SQLite transactions. Promises
   * remain tracked; core skips only affected runtime-start commands while
   * other bees and non-start work continue.
   */
  private readonly executionStartHolds = new Set<string>();

  private refreshAccountActivations(): void {
    const store = this.store;
    const accounts = this.accounts;
    if (!store || !accounts) return;
    const candidates = new Map<string, { commandId: number; attempts: number; enqueuedAt: number }>();
    for (const command of store.listDueRuntimeStartCommands()) {
      if (!candidates.has(command.beeId)) {
        candidates.set(command.beeId, { commandId: command.id, attempts: command.attempts, enqueuedAt: command.enqueuedAt });
      }
    }
    this.accountActivationCandidates = candidates;
    for (const accountId of this.runtimeStartProbeAt.keys()) if (!store.getAccount(accountId)) this.runtimeStartProbeAt.delete(accountId);
    for (const beeId of this.runtimeStartHolds.keys()) {
      if (!candidates.has(beeId)) {
        this.runtimeStartHolds.delete(beeId);
        if (store.getBee(beeId)) {
          this.clearRuntimeStartAttention(beeId);
        }
      }
    }
    if (candidates.size === 0) {
      for (const [beeId, state] of this.accountActivations) {
        if (state.status !== "pending") this.accountActivations.delete(beeId);
      }
      return;
    }
    if (this.activationRevisionEpoch !== this.tickEpoch) {
      this.gatewayActivationRevision = gatewayActivationRevision(this.gateways());
      this.activationRevisionEpoch = this.tickEpoch;
    }

    for (const [beeId, command] of candidates) {
      let execution: ExecutionStart | null = null;
      try {
        const rt = store.currentRuntime(beeId);
        execution = store.prepareExecutionStart(beeId,rt && rt.state !== "stopped" ? rt.generation : (rt?.generation ?? 0)+1);
        if (execution) store.executionRuntimeHooks().check(execution,"account_selection");
        this.executionStartHolds.delete(beeId);
      } catch (error) {
        if (!(error instanceof ExecutionFenceError)) throw error;
        this.executionStartHolds.add(beeId); continue;
      }
      let bee = store.getBee(beeId);
      if (!bee?.account) {
        this.accountActivations.delete(beeId);
        continue;
      }
      let account = store.getAccount(bee.account);
      if (!account) continue;
      if (!execution && this.moveOffWeeklyCeiling(bee, account)) {
        bee = store.getBee(beeId);
        account = bee?.account ? store.getAccount(bee.account) : null;
        if (!bee || !account) continue;
      }
      if (this.holdRuntimeStart(bee, account, command.commandId)) {
        if (this.accountActivations.get(beeId)?.status === "failed") this.accountActivations.delete(beeId);
        continue;
      }
      const key = this.accountActivationKey(bee, account, command);
      const current = this.accountActivations.get(beeId);
      if (current?.key === key) continue;
      // A stale preparation may still own the per-home filesystem lock. Let it
      // settle before starting the replacement key; the mismatched state keeps
      // this candidate blocked in the meantime.
      if (current?.status === "pending") continue;

      const state: AccountActivationState = {
        key,
        status: "pending",
        task: Promise.resolve(),
      };
      // Defer even the synchronous home-activation prefix until after this
      // executor turn. Slow filesystem work never holds the SQLite writer or
      // prevents unrelated commands in the same core step from progressing.
      const hooks = store.executionRuntimeHooks();
      const lease = execution ? hooks.begin(execution,"account_activation") : null;
      const task = Promise.resolve().then(() => {
        if (execution) hooks.check(execution,"account_activation");
        const spec = this.cfg.agents[bee.agent];
        return accounts.activateForSpawn(account, {
          cwd: bee.cwd,
          ...(spec?.command ? { command: spec.command, env: { ...process.env, ...(spec.env ?? {}) } } : {}),
          ...(spec ? { launchEnv: this.runtimeEnvOf(bee, spec, "account_activation") } : {}),
        });
      }).then(() => this.verifyClaudeConnectorsLogin(beeId, account)).then(
        () => {
          if (execution && lease) { hooks.finish(execution,lease,true); hooks.check(execution,"account_activation_ready"); }
          if (this.accountActivations.get(beeId) !== state) return;
          state.status = "ready";
          // The blocked start command can claim immediately.
          this.core?.wakeBee(beeId);
          this.requestTick();
        },
        (error: unknown) => {
          if (execution && lease) { try { hooks.finish(execution,lease,false); } catch {} }
          if (this.accountActivations.get(beeId) !== state) return;
          state.status = "failed";
          state.error = activationFailureName(error);
          if (error instanceof StartRefusedError) state.refusal = error.error;
          this.log(`account.activate.gateways_failed bee=${beeId} account=${account.id} error=${state.error}`);
        },
      );
      state.task = task;
      this.accountActivations.set(beeId, state);
    }

    for (const [beeId, state] of this.accountActivations) {
      if (!candidates.has(beeId) && state.status !== "pending") this.accountActivations.delete(beeId);
    }
  }

  /** Refresh the bounded due-start set immediately before a command claim. */
  private prepareRuntimeStartCommands(): ReadonlySet<string> {
    this.authResume?.reconcile();
    this.refreshAccountActivations();
    const blocked = new Set([...this.blockedRuntimeStartBeeIds(),...this.executionStartHolds,...this.startFloorHolds(),...this.unboundAgyHolds()]);
    for (const row of this.mustStore().listLiveAuthInterruptions()) if (this.authResume?.holdsStoppedRuntime(row)) {
      blocked.add(row.beeId);
      if (this.runtimeStartHolds.get(row.beeId) !== "account_auth_needed") {
        this.runtimeStartHolds.set(row.beeId, "account_auth_needed");
        this.log(`runtime.start.held bee=${row.beeId} account=${row.account} code=account_auth_needed — Waiting for refreshed account material`);
      }
      const account = this.mustStore().getAccount(row.account);
      if (account && account.status !== "paused") this.scheduleRuntimeStartVerification(account, Date.now());
    }
    for (const beeId of this.agyStartingHolds(blocked)) blocked.add(beeId);
    return blocked;
  }

  /**
   * The shared runtime-start boundary: a due spawn / revive / send_wake whose
   * account cannot authenticate on this node is HELD (the command stays
   * queued, the mail stays accepted) rather than started into a "Not logged
   * in" crash loop. A pause is not an auth fact and does not hold a restart.
   * Logged once per (bee, code) transition.
   */
  private holdRuntimeStart(bee: BeeRow, account: AccountRow, commandId: number): boolean {
    const readiness = this.runtimeStartReadiness(account);
    const previous = this.runtimeStartHolds.get(bee.id);
    if (readiness.ready) {
      this.clearRuntimeStartAttention(bee.id);
      this.runtimeStartProbeAt.delete(account.id);
      if (previous !== undefined) {
        this.runtimeStartHolds.delete(bee.id);
        this.log(`runtime.start.released bee=${bee.id} account=${account.id} command=${commandId}`);
      }
      return false;
    }
    if (previous !== readiness.code) {
      this.runtimeStartHolds.set(bee.id, readiness.code);
      this.mustStore().touchAccount(account.id, `runtime start held: ${readiness.code}`);
      this.log(`runtime.start.held bee=${bee.id} account=${account.id} command=${commandId} code=${readiness.code} — ${readiness.message}`);
    }
    const now = Date.now();
    if (readiness.code === "credential_file_damaged" || readiness.code === "account_auth_needed" && account.status === "auth_needed") this.scheduleRuntimeStartVerification(account, now);
    const command = this.accountActivationCandidates.get(bee.id);
    if (command && now - command.enqueuedAt >= 60_000) {
      const credential = ["credential_file_damaged", "account_auth_needed", "account_credential_missing", "account_credential_invalid", "account_credential_expired"].includes(readiness.code);
      const kind = credential ? "auth_needed" : "resource_blocked";
      const detail = `${credential ? "account_credentials_unusable" : "runtime_start_held"}: ${readiness.code}: ${readiness.message}`;
      const flags = this.mustStore().activeFlags(bee.id);
      for (const owned of flags) if (owned.flag !== kind && (owned.detail.startsWith("account_credentials_unusable:") || owned.detail.startsWith("runtime_start_held:"))) this.mustStore().clearFlag(bee.id, owned.flag, "Runtime-start refusal changed");
      const flag = flags.find(row => row.flag === kind);
      if (!flag || (flag.detail.startsWith("account_credentials_unusable:") || flag.detail.startsWith("runtime_start_held:")) && flag.detail !== detail) this.mustStore().setFlag(bee.id, kind, detail);
    }
    return true;
  }

  private scheduleRuntimeStartVerification(account: AccountRow, now: number): void {
    const accounts = this.accounts;
    if (!accounts || this.stopping) return;
    if (accounts.isNative(account) && accounts.nativeSignedInKnown(account.id) === false) return;
    const revision = accounts.credentialRevision(account);
    const prior = this.runtimeStartProbeAt.get(account.id);
    if (prior && prior.revision === revision && now < prior.at) return;
    const attempts = prior?.revision === revision ? prior.attempts + 1 : 1;
    const delay = Math.min(30_000 * 2 ** Math.min(attempts - 1, 5), 15 * 60_000);
    this.runtimeStartProbeAt.set(account.id, { at: now + delay, attempts, revision });
    this.log(`runtime.start.verify account=${account.id} attempt=${attempts} nextAttemptAt=${this.runtimeStartProbeAt.get(account.id)!.at}`);
    accounts.scheduleVerification([account.id]);
  }

  private sweepRunnerSocketsAtBoot(driver: RuntimeHost): void {
    const uid = process.getuid?.();
    if (uid === undefined) return;
    void withoutRpcCaller(() => sweepRunnerSockets({ dirs: [this.runnerSocketDir, this.inheritedTmpDir, ...this.legacyRunnerSocketDirs, ...this.survivorSocketDirs(driver)], liveSocketPaths: new Set(driver.liveSocketPaths()), uid, now: Date.now() }))
      .then((results) => {
        for (const result of results) this.log(`runner.sockets.swept n=${result.removed} scanned=${result.scanned} dir=${result.dir}`);
      })
      .catch((err) => this.log(`runner.sockets.sweep_failed err=${JSON.stringify(err instanceof Error ? err.message : String(err))}`));
  }

  private sandboxMasks(): { paths: string[]; files: string[] } {
    const within = (path: string, dir: string): boolean => path === dir || path.startsWith(`${dir}/`);
    const paths = SANDBOX_TMPFS_PATHS.some((mount) => within(this.runnerSocketDir, mount)) ? [] : [this.runnerSocketDir];
    const files: string[] = [];
    for (const socket of this.driver?.liveSocketPaths() ?? []) {
      if (within(socket, this.runnerSocketDir) || SANDBOX_TMPFS_PATHS.some((mount) => within(socket, mount))) continue;
      if (basename(socket) === RUNNER_SOCKET_FILE_NAME) paths.push(dirname(socket));
      else files.push(socket);
    }
    return { paths: [...new Set(paths)], files };
  }

  private survivorSocketDirs(driver: RuntimeHost): string[] {
    return driver.liveSocketPaths().map((socket) => (basename(socket) === RUNNER_SOCKET_FILE_NAME ? dirname(dirname(socket)) : dirname(socket)));
  }

  private startVolumeRoles(): StartVolumeRolePath[] {
    return [
      { role: "data", path: this.cfg.dataDir },
      { role: "sockets", path: this.runnerSocketDir },
      ...(this.beeTmp ? [{ role: "scratch" as const, path: this.beeTmp.root }] : []),
      { role: "hostTmp", path: hostTmpPath() },
      { role: "cells", path: this.cfg.cellsRoot },
    ];
  }

  /**
   * Warm-pool top-up gate, from the start floor's cached volume sample (no statfs of its own):
   * the Cells volume must be readable, above the start floor and at retention's free-space
   * target, so a pool member never spends disk a machine near its floor needs.
   */
  private warmPoolRoom(): boolean {
    const reading = this.startFloor?.current() ?? null;
    const volume = reading?.volumes.find((v) => v.roles.includes("cells")) ?? null;
    const room = reading != null && volume != null && reading.blocksCells == null && volume.below == null && warmPoolHasRoom(volume, this.cfg.cellRetention);
    if (this.warmPoolPaused !== !room) this.log(room ? "cell.warmpool.room" : `cell.warmpool.paused reason=disk free=${volume?.freeBytes ?? "-"} total=${volume?.totalBytes ?? "-"}`);
    this.warmPoolPaused = !room;
    return room;
  }

  private startSubstrateOf(bee: BeeRow): StartSubstrate {
    return bee.substrate === "cell" ? "cell" : "hsr";
  }

  private startFloorHolds(): ReadonlySet<string> {
    const floor = this.startFloor;
    const store = this.store;
    if (!floor || !store) return new Set();
    const reading = floor.current();
    if (reading.blocksCells == null && this.startFloorFlagged.size === 0) return new Set();
    const held = new Set<string>();
    if (reading.blocksCells != null) {
      for (const command of store.listDueRuntimeStartCommands()) {
        if (held.has(command.beeId)) continue;
        const bee = store.getBee(command.beeId);
        if (!bee) continue;
        const blocking = floor.blocking(this.startSubstrateOf(bee), reading);
        if (!blocking) continue;
        held.add(bee.id);
        this.setStartFloorFlag(bee.id, startFloorFlagDetail(blocking), command.id);
      }
    }
    for (const beeId of [...this.startFloorFlagged]) {
      if (held.has(beeId)) continue;
      this.clearStartFloorFlag(beeId, "Start floor cleared");
      this.log(`runtime.start.released bee=${beeId} code=start_floor`);
    }
    return held;
  }

  private setStartFloorFlag(beeId: string, detail: string, commandId: number): void {
    const store = this.mustStore();
    const open = store.activeFlags(beeId).find(row => row.flag === "resource_blocked");
    const ours = open !== undefined && open.detail.startsWith(START_FLOOR_FLAG_PREFIX);
    if (!this.startFloorFlagged.has(beeId)) this.log(`runtime.start.held bee=${beeId} command=${commandId} code=start_floor — ${renderFlagDetail(detail)}`);
    this.startFloorFlagged.add(beeId);
    if (open !== undefined && !ours) return;
    if (ours && open.detail === detail) return;
    store.setFlag(beeId, "resource_blocked", detail);
  }

  private clearStartFloorFlag(beeId: string, reason: string): void {
    this.startFloorFlagged.delete(beeId);
    const store = this.mustStore();
    if (!store.getBee(beeId)) return;
    const open = store.activeFlags(beeId).find(row => row.flag === "resource_blocked");
    if (open?.detail.startsWith(START_FLOOR_FLAG_PREFIX)) store.clearFlag(beeId, "resource_blocked", reason);
  }

  private clearRuntimeStartAttention(beeId: string): void {
    for (const flag of this.mustStore().activeFlags(beeId)) if (flag.detail.startsWith("account_credentials_unusable:") || flag.detail.startsWith("runtime_start_held:")) this.mustStore().clearFlag(beeId, flag.flag, "Runtime-start hold released");
  }

  /** A pause is placement policy, not an auth fact: a restart on a paused account is judged on its credential alone. */
  private runtimeStartReadiness(account: AccountRow): AccountReadiness {
    return this.mustAccounts().credentialReadiness(account);
  }

  private blockedRuntimeStartBeeIds(): ReadonlySet<string> {
    const blocked = new Set<string>();
    const store = this.store;
    if (!store) return blocked;
    for (const [beeId, command] of this.accountActivationCandidates) {
      const bee = store.getBee(beeId);
      if (!bee?.account) continue;
      const account = store.getAccount(bee.account);
      if (!account) continue;
      if (this.runtimeStartHolds.has(beeId)) { blocked.add(beeId); continue; }
      const state = this.accountActivations.get(beeId);
      const current = state?.key === this.accountActivationKey(bee, account, command);
      if (!current || state.status === "pending") blocked.add(beeId);
    }
    return blocked;
  }

  private assertRuntimeStartReady(command: CommandRow): void {
    const store = this.mustStore();
    const beeId = command.beeId;
    const bee = store.getBee(beeId);
    if (!bee?.account) return;
    const account = store.getAccount(bee.account);
    if (!account) return;
    const readiness = this.runtimeStartReadiness(account);
    if (!readiness.ready) throw new Error(`account not ready: ${readiness.code}: ${readiness.message}`);
    const state = this.accountActivations.get(beeId);
    const key = this.accountActivationKey(bee, account, { commandId: command.id, attempts: command.attempts });
    if (state?.key === key && state.status === "ready") return;
    if (state?.key === key && state.status === "failed") {
      if (state.refusal) throw new StartRefusedError(state.refusal, `account gateway activation failed: ${state.refusal.message}`);
      throw new Error(`account gateway activation failed: ${state.error ?? "unknown_error"}`);
    }
    throw new Error("account gateway activation is not ready");
  }

  private tickProfiled(core: DaemonCore): void {
    const t0 = Date.now();
    let tStep = t0;
    let tAccounts = t0;
    const first = this.ticks === 0;
    const previous = this.changes;
    this.changes = emptyChanges();
    const changed = (pick: (changes: DaemonChanges) => boolean): boolean => pick(previous) || pick(this.changes);
    try {
      if (this.threadOperationsLive || changed(changes => changes.any)) this.threadOperationsLive = (this.threadOperations?.tick() ?? 0) > 0;
      this.authResume?.reconcile();
      this.performance.measureSync("daemon.tick.core", () => {
        core.step();
        if (this.cellNamespaces.size > 0) this.cellNamespaces.prune();
        if (this.quotaRecoveryLive || changed(changes => changes.any)) this.quotaRecoveryLive = (this.quotaRecovery?.reconcile() ?? 0) > 0;
      });
      tStep = Date.now();
      this.ticks += 1;
      this.lastTickAt = tStep;
      // v7: bounded in-daemon limits refresh; v16: login-flow expiry + credential landing.
      this.performance.measureSync("daemon.tick.accounts", () => {
        const accounts = this.accounts;
        if (!accounts) return;
        const accountsChanged = changed(changes => changes.accounts);
        if (first || core.takeDue(ACCOUNTS_PERIODIC_KEY)) {
          accounts.periodicRefreshTick();
          const at = accounts.nextPeriodicRefreshAt();
          if (at !== null) core.schedule(ACCOUNTS_PERIODIC_KEY, at);
        }
        if (first || accountsChanged || core.takeDue(ACCOUNTS_NATIVE_AUTH_KEY)) {
          accounts.nativeAuthPollTick();
          const at = accounts.nextNativeAuthPollAt();
          if (at !== null) core.schedule(ACCOUNTS_NATIVE_AUTH_KEY, at);
        }
        if (first || accountsChanged || core.takeDue(CREDENTIAL_HANDOFF_KEY)) {
          void accounts.credentialHandoff.reconcile().then(ran => {
            if (!ran || accounts.credentialHandoff.pendingCount > 0) this.core?.schedule(CREDENTIAL_HANDOFF_KEY, Date.now() + CREDENTIAL_HANDOFF_SWEEP_MS);
          }).catch(() => this.log("account.credentials.handoff_reconcile_failed"));
        }
        if (first || accountsChanged || core.takeDue(ACCOUNTS_CENTRAL_KEY)) {
          accounts.centralRefreshRetryTick();
          accounts.centralEarlyRefreshTick();
          const at = accounts.centralTicksNextDueAt(tStep);
          if (at !== null) core.schedule(ACCOUNTS_CENTRAL_KEY, at);
        }
        const runtimeBees = new Set([...previous.runtimeBees, ...this.changes.runtimeBees]);
        this.enforceWeeklyCeilings(core, runtimeBees, first || accountsChanged || core.takeDue(WEEKLY_CEILING_KEY));
        if (first || accountsChanged || core.takeDue(KEYCHAIN_REPAIR_KEY)) {
          const scheduleRepair = (): void => { const at = accounts.nextKeychainRepairAt(); if (at !== null) this.core?.schedule(KEYCHAIN_REPAIR_KEY, at); };
          const flight = accounts.claudeKeychainRepairTick();
          if (flight) void flight.finally(scheduleRepair);
          scheduleRepair();
        }
      });
      tAccounts = Date.now();
      this.performance.measureSync("daemon.tick.login", () =>
        this.loginFlows?.tick(),
      );
      // v31: at most one automatic retention pass per interval; the pass itself runs off-tick.
      this.retention?.tick();
      if (this.startFloor?.tick()) {
        this.retention?.announce();
        this.requestTick();
      }
      this.segmenterTick();
      // This span covers synchronous auto-title kickoff only; title generation
      // stays detached. Once a second keeps the roster scan off most ticks.
      const autoTitle = this.autoTitle;
      const store = this.store;
      if (store) this.storeRetentionTick(core, store, first);
      const titleDue = core.takeDue(AUTO_TITLE_KEY);
      for (const beeId of previous.titleBees) this.autoTitleCandidates.add(beeId);
      for (const beeId of this.changes.titleBees) this.autoTitleCandidates.add(beeId);
      if (autoTitle && store && (titleDue || this.autoTitleCandidates.size > 0)) {
        if (tAccounts - this.lastAutoTitleAt >= AUTO_TITLE_SCAN_MS) {
          this.lastAutoTitleAt = tAccounts;
          const bees = [...this.autoTitleCandidates].map(beeId => store.getBee(beeId)).filter((bee): bee is BeeRow => bee !== null);
          this.autoTitleCandidates.clear();
          this.performance.measureSync("daemon.tick.auto_title", () => {
            void autoTitle(bees)
              .then((outcomes) => {
                for (const outcome of outcomes) {
                  if (outcome.error) this.log(`autoTitle.error bee=${outcome.beeId} ${outcome.error}`);
                }
              })
              .catch((error) => {
                this.log(`autoTitle.error ${error instanceof Error ? error.message : String(error)}`);
              });
          });
          const at = autoTitle.nextDueAt();
          if (at !== null) core.schedule(AUTO_TITLE_KEY, Math.max(at, tAccounts + AUTO_TITLE_SCAN_MS));
        } else {
          core.schedule(AUTO_TITLE_KEY, this.lastAutoTitleAt + AUTO_TITLE_SCAN_MS);
        }
      }
    } catch (err) {
      // A tick error is a bug, never a reason to abandon the node: the loops
      // are idempotent over durable state, so the next tick retries.
      this.tickErrors += 1;
      this.log(`tick.error ${err instanceof Error ? err.stack ?? err.message : String(err)}`);
    }
    const tWatch = Date.now();
    this.performance.measureSync("daemon.tick.watch", () =>
      this.flushWatchers(),
    );
    const tEnd = Date.now();
    // Accept-loop starvation attribution (2026-08-21): the daemon is single-
    // threaded, so any slow tick IS an RPC stall. Log the phase breakdown for
    // every tick that would eat a visible slice of a client's timeout budget.
    if (tEnd - t0 >= 250) {
      this.log(
        `tick.slow total=${tEnd - t0}ms step=${tStep - t0}ms accounts=${tAccounts - tStep}ms maintenance=${tWatch - tAccounts}ms flush=${tEnd - tWatch}ms`,
      );
    }
  }

  private storeRetentionPass = { auditRows: 0, commands: 0, mailHistoryCopiesCleared: 0, mailHistoryOrphansRemoved: 0, slices: 0, slowestMs: 0 };

  private storeRetentionTick(core: DaemonCore, store: CoreStore, first: boolean): void {
    if (first) {
      const delayMs = this.deps.storeRetentionDelayMs ?? STORE_RETENTION_BOOT_DELAY_MS;
      core.schedule(STORE_RETENTION_KEY, Math.max(Date.now() + delayMs, (store.retentionLastPassAt() ?? 0) + STORE_RETENTION.passEveryMs));
    }
    if (!core.takeDue(STORE_RETENTION_KEY)) return;
    const started = performance.now();
    const slice = store.pruneRetained();
    const pass = this.storeRetentionPass;
    pass.auditRows += slice.auditRows;
    pass.commands += slice.commands;
    pass.mailHistoryCopiesCleared += slice.mailHistoryCopiesCleared;
    pass.mailHistoryOrphansRemoved += slice.mailHistoryOrphansRemoved;
    pass.slices += 1;
    pass.slowestMs = Math.max(pass.slowestMs, performance.now() - started);
    if (!slice.done) {
      core.schedule(STORE_RETENTION_KEY, Date.now() + STORE_RETENTION_SLICE_GAP_MS);
      return;
    }
    this.log(`store.retention.pass audit=${pass.auditRows} commands=${pass.commands} mail_history_copies_cleared=${pass.mailHistoryCopiesCleared} mail_history_orphans_removed=${pass.mailHistoryOrphansRemoved} floor=${slice.floorSeq} slices=${pass.slices} slowest_ms=${pass.slowestMs.toFixed(1)}`);
    this.storeRetentionPass = { auditRows: 0, commands: 0, mailHistoryCopiesCleared: 0, mailHistoryOrphansRemoved: 0, slices: 0, slowestMs: 0 };
    core.schedule(STORE_RETENTION_KEY, Date.now() + STORE_RETENTION.passEveryMs);
  }

  private flushWatchers(): void {
    const store = this.store;
    const rpc = this.rpc;
    if (!store || !rpc) return;
    const latest = store.lastAuditSeq();
    // maxBatch+1: one extra row is exactly enough to detect a gap without
    // materializing the backlog (the 2026-08-21 flush stall).
    rpc.flushWatch(latest, (fromSeq, includeHomes) => this.mirrorAuditRows(store.auditRows(fromSeq, this.cfg.watchMaxBatch + 1), includeHomes), this.cfg.watchMaxBatch);
  }

  private mirrorAuditRows(rows: AuditRow[], includeOperatorLocalHomes = false): AuditRow[] {
    const accounts = this.accounts;
    return rows.map((source) => {
      const row = this.publicConfirmationAudit(publicAuditRow(source, includeOperatorLocalHomes));
      if (row.kind === "thread_operation.put") return { ...row, payload: { operation: row.payload.operation } };
      if (row.kind === "flag.set") {
        const detail = (row.payload.flag as { detail?: unknown } | undefined)?.detail;
        const startFloor = typeof detail === "string" ? startFloorOfFlagDetail(detail) : null;
        if (startFloor) return { ...row, payload: { ...row.payload, startFloor } };
      }
      if (!accounts) return row;
      if (row.kind !== "account.put") return row;
      const account = row.payload.account;
      if (!account || typeof account !== "object" || Array.isArray(account)) return row;
      return { ...row, payload: { ...row.payload, account: accounts.mirrorRow(account as AccountRow) } };
    });
  }

  private publicConfirmationAudit(row: AuditRow): AuditRow {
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
  }

  private mirrorAccount(account: AccountRow): MirrorAccountRow {
    return this.mustAccounts().mirrorRow(account);
  }

  // -------------------------------------------------------------------------
  // agents
  // -------------------------------------------------------------------------

  /**
   * The spawn shape for a bee's NEXT runtime. Continuity (spec 07 §F): when
   * the bee row carries a provider session id, the harness is asked to resume
   * it — claude gets `--resume <id>` appended to the agent spec's args, codex
   * gets `thread/resume` in its handshake — so generation N+1 (revive after a
   * stop, scale-to-zero, crash, or an old-world import) continues the same
   * conversation. Per-bee env (the harness config home an imported session
   * lives under) layers over the agent spec env. Per-bee args (schema v5)
   * layer between the agent spec's args and the resume selector — see
   * composeSpawn for the precedence.
   */
  private stampRuntimeCredential(beeId: string, generation: number): void {
    const store = this.store, accounts = this.accounts;
    if (this.stopping || !store || !accounts) return;
    try {
      const runtime = store.currentRuntime(beeId);
      if (runtime?.generation !== generation || runtime.state !== "booting") return;
      const bee = store.getBee(beeId);
      const account = bee?.account ? store.getAccount(bee.account) : null;
      if (!bee || !account) return;
      const material = accounts.authDeathMaterial(account);
      if (material) store.stampRuntimeCredential(beeId, generation, { material, revision: accounts.credentialRevision(account), account: account.id, agent: bee.agent, cwd: bee.cwd, cellId: bee.cellId, controlFence: bee.authControlFence ?? 0 });
    } catch {
      this.log(`auth.material_stamp_unavailable bee=${beeId} gen=${generation}`);
    }
  }

  private recordClaudeAiConnectorsLaunch(bee: BeeRow, generation: number, decision: ClaudeAiConnectorsDecision, account: AccountRow | null): void {
    const store = this.mustStore();
    store.recordRuntimeClaudeAiConnectors(bee.id, generation, decision.reason);
    if (decision.allowed && account && this.accounts) {
      const fingerprint = this.accounts.claudeLoginFingerprint(account);
      if (fingerprint && store.pinClaudeConnectorsIdentity(bee.id, account.id, fingerprint)) this.log(`claude.connectors.pinned bee=${bee.id} account=${account.id}`);
    }
    if (decision.reason !== "not_claude") this.log(`claude.connectors.launch bee=${bee.id} gen=${generation} allowed=${decision.allowed} reason=${decision.reason}`);
  }

  private resolveSpawnSpec(beeId: string, generation?: number): SpawnSpec {
    if (generation !== undefined) this.stampRuntimeCredential(beeId, generation);
    const store = this.mustStore();
    const bee = store.getBee(beeId);
    if (!bee) throw new Error(`resolve: bee ${beeId} not found`);
    const spec = this.cfg.agents[bee.agent];
    if (!spec) throw new Error(`resolve: no agent spec for '${bee.agent}'`);
    const fence = store.beeEpoch(beeId);
    if (fence.fencedAt != null) throw new Error(`resolve: bee ${beeId} is fenced at epoch ${fence.epoch}; another executor owns it`);
    const adapterName = spec.adapter ?? bee.agent;
    const grokMcpServers: GrokMcpServerStdio[] = adapterName === "grok" || adapterName === "kimi" || adapterName === "muse" || adapterName === "agy"
      ? this.gateways().flatMap((gateway) => gateway.kind === "stdio" ? [{
        name: gateway.name,
        command: gateway.shim.command,
        args: [...gateway.shim.args],
        env: Object.entries(gateway.env).map(([name, value]) => ({ name, value })),
      }] : [])
      : [];
    const instructionMove = store.placementInstructionMove(beeId);
    const placementInstruction = instructionMove
      ? placementContextText({
        placementVersion: instructionMove.to.version,
        cwd: instructionMove.to.cwd,
        cellId: instructionMove.retainedCellId,
      })
      : null;
    // v7 (spec 08): a bound bee runs in its account's home. The env is derived
    // from the account row. The tracked pre-claim readiness gate has already
    // activated the home and reconciled its native MCP config.
    const runtimeLaunch = this.runtimeLaunchOf(bee, spec, "resolve");
    const env = { ...runtimeLaunch.env, ...this.beeTmpEnv(bee, spec) };
    const composed = composeSpawn(spec, adapterName, bee, grokMcpServers, placementInstruction, env, readAgyMcpConfig, (accountGeminiDir, servers) => generation === undefined ? agySessionGeminiDir(accountGeminiDir, beeId) : prepareAgySessionGeminiDir(accountGeminiDir, beeId, servers));
    for (const refused of composed.mcpConfigRefused ?? []) this.log(`agy.mcp_config.refused bee=${beeId} file=${refused.file} server=${refused.name} reason=${refused.reason}`);
    const operation = store.threadOperationForSuccessor(beeId);
    let adapter = operation && bee.providerSessionId === operation.successorProviderSessionId && adapterName === "codex"
      ? codexAdapter({ cwd: bee.cwd, model: composed.model, modelProvider: operation.source.modelProvider, resumeThreadId: bee.providerSessionId ?? undefined, resumePath: operation.sessionPath })
      : composed.adapter;
    let args = composed.args;
    if (!adapter) throw new Error(`resolve: no adapter for agent '${bee.agent}'`);
    if (adapterName === "codex" && bee.providerSessionId && env.CODEX_HOME) {
      const path = codexSwapHistoryPath(env.CODEX_HOME, bee.id, bee.providerSessionId);
      if (existsSync(path)) {
        validateCodexSwapPath(env.CODEX_HOME, path);
        const boundary = pinThreadHistory(path, bee.providerSessionId);
        adapter = codexAdapter({ cwd: bee.cwd, model: composed.model, modelProvider: boundary.modelProvider, resumeThreadId: bee.providerSessionId, resumePath: path });
      }
    }
    // Absence is authoritative too: a root must not inherit a configured parent.
    if (!bee.parentId) delete env.HIVE_PARENT;
    if (adapterName === "claude") {
      const context = this.claudeContextLaunchFor(bee, args, env);
      args = composeArgv(grammarFor("claude"), [args, context.modelArgs]);
      this.applyContextEnv(env, context);
    }
    applyClaudeAiConnectorsDecision(env, runtimeLaunch.claudeAiConnectors);
    // F8 — one resolution rule: the bare harness command is resolved to an
    // absolute path at spawn time with the SAME core rule every probe uses
    // (PATH of the exact spawn env, then the fallback dirs). Nothing found
    // keeps the bare name — the OS ENOENT stays the honest diagnostic and
    // the driver's exit detail names the executable.
    const cursorAgent = adapterName === "cursor" && env.AGENT_CLI_CREDENTIAL_STORE === "memory" ? this.accounts?.cursorAgentCommandFor(spec.command) ?? null : null;
    const { command, resolution } = resolveSpawnCommand(cursorAgent ?? spec.command, { env, dataDir: this.cfg.dataDir });
    if (resolution.source !== "configured_path") {
      this.log(`spawn.resolve bee=${beeId} executable=${resolution.executable} source=${resolution.source}${resolution.path ? ` path=${resolution.path}` : ""}`);
    }
    const harness: SpawnSpec = {
      adapter,
      command,
      args,
      cwd: bee.cwd,
      env,
      commandResolution: resolution,
    };
    const cells = this.cells;
    if (bee.substrate === "cell" && !cells) throw new Error(`resolve: bee ${beeId} is a Cell bee but the daemon has no Cell service`);
    const launched = bee.substrate === "cell" ? cells!.spawnSpec(beeId, harness, generation) : harness;
    if (launched.env) applyClaudeAiConnectorsDecision(this.launchableEnv(launched.env, beeId, "launch"), runtimeLaunch.claudeAiConnectors);
    if (generation !== undefined) this.recordClaudeAiConnectorsLaunch(bee, generation, runtimeLaunch.claudeAiConnectors, runtimeLaunch.account);
    // The credential home this generation actually runs with, read from the
    // spec the process receives (after agent aliasing, every env layer and
    // the Cell rewrite) and resolved against its launch cwd: removal and
    // ownership guards count it until the generation's exit is observed,
    // whatever bee.env says later.
    if (generation !== undefined) {
      const homeKey = homeEnvFor(adapterName);
      const home = homeKey ? launched.env?.[homeKey] ?? (runtimeLaunch.account?.native ? runtimeLaunch.account.homePath : process.env[homeKey]) : undefined;
      store.recordRuntimeCredentialHome(beeId, generation, home && home.length > 0 ? home : null, launched.cwd ?? bee.cwd);
    }
    return launched;
  }

  /**
   * Registry-backed Cell layout for a bee. Used after restart to re-hydrate
   * `cellOf` even when the bee has already moved to an HSR checkout and the
   * allocation is retained. Active-source is enforced at spawn and legacy
   * `cell.remove`, not here.
   */
  private resolveCellSpec(beeId: string): CellSpec {
    const store = this.mustStore();
    const bee = store.getBee(beeId);
    if (!bee) throw new Error(`resolveCell: bee ${beeId} not found`);
    if (!bee.cellId) throw new Error(`resolveCell: bee ${beeId} has no cells registry id`);
    const cell = store.getCell(bee.cellId);
    if (!cell || cell.state === "removed") throw new Error(`resolveCell: cell ${bee.cellId} is missing from the registry`);
    const parsed = parseSpaceName(cell.spaceName);
    if (!parsed) throw new Error(`resolveCell: cell ${cell.id} has a malformed space name '${cell.spaceName}'`);
    // v31: an evicted Cell re-provisions where the agent left off (its HEAD
    // was verified reachable from the origin at eviction), not at the spawn sha.
    const sha = this.provisionShaFor(cell, beeId);
    const restoreWip = (cell.state === "evicted" || !existsSync(cell.spaceDir)) && (this.cfg.cellRetention.wipPushOnTurnEnd || this.cfg.cellRetention.evictionRequiresWip) && cell.wipSha && cell.wipConfirmedAt != null
      ? { sha: cell.wipSha, node: this.wipNode(), cellId: cell.id }
      : null;
    const restoreWork = (cell.state === "evicted" || !existsSync(cell.spaceDir)) && cell.workBundleAt != null
      ? { workRoot: cellWorkRootForCells(this.cfg.cellsRoot), cellId: cell.id }
      : null;
    return {
      provision: {
        beeId,
        originRepo: cell.originRepo,
        sha,
        wrapper: cell.wrapper,
        repoName: parsed.repoName,
        cellId: parsed.cellId,
        ...(restoreWip ? { restoreWip } : {}),
        ...(restoreWork ? { restoreWork } : {}),
      },
      sandbox: cell.sandbox ?? this.cfg.cellSandbox,
    };
  }

  private resolveCellSandboxWritablePaths(beeId: string): readonly SandboxWritableDirectory[] {
    const store = this.mustStore();
    const bee = store.getBee(beeId);
    if (!bee) throw new Error(`resolveCellSandboxWritablePaths: bee ${beeId} not found`);
    const tmp = this.beeTmp ? this.verifiedBeeTmp(beeId) : null;
    const grants: SandboxWritableDirectory[] = tmp ? [{ path: tmp.TMPDIR }, { path: tmp.NODE_COMPILE_CACHE }] : [];
    if (!bee.account) return grants;
    const account = store.getAccount(bee.account);
    if (!account) {
      throw new Error(`resolveCellSandboxWritablePaths: bee ${beeId} is bound to unknown account ${bee.account}`);
    }
    if (this.mustAccounts().isNative(account)) return grants;
    return [...grants, sandboxWritableDirectory(account.homePath, {
      forbiddenDirectories: [this.cfg.accounts.homesDir],
    })];
  }

  private verifiedBeeTmp(beeId: string): { TMPDIR: string; NODE_COMPILE_CACHE: string } {
    try {
      return ensureBeeTmpEnv(this.beeTmp!, beeId, (path, was) => this.log(`tmp.replaced bee=${beeId} path=${path} was=${was}`));
    } catch (err) {
      this.log(`tmp.unsafe bee=${beeId} error=${JSON.stringify(err instanceof Error ? err.message : String(err))}`);
      throw err;
    }
  }

  private beeTmpEnv(bee: BeeRow, spec: AgentSpecConfig): Record<string, string> {
    if (!this.beeTmp) return {};
    const tmp = this.verifiedBeeTmp(bee.id);
    const env: Record<string, string> = { ...tmp, ...harnessTmpEnv(tmp) };
    const overridden = (["TMPDIR", "NODE_COMPILE_CACHE", "CLAUDE_CODE_TMPDIR"] as const)
      .filter((key) => (bee.env[key] ?? spec.env?.[key]) !== undefined && (bee.env[key] ?? spec.env?.[key]) !== env[key]);
    if (!this.beeTmpNoticeLogged.has(bee.id)) {
      this.beeTmpNoticeLogged.add(bee.id);
      if (overridden.length > 0) this.log(`tmp.env_overridden bee=${bee.id} keys=${overridden.join(",")} by=bees.tmpRoot`);
      if (!claudeSocketFitsScratch(tmp.TMPDIR)) {
        this.log(`tmp.claude_socket_shared bee=${bee.id} sample=${claudeSocketPathSample(tmp.TMPDIR)} limit=${CLAUDE_SOCKET_PATH_LIMIT} fallback=/tmp/cc-socks-<uid>`);
      }
    }
    return bee.substrate === "cell" ? { ...env, ...cellScratchEnv(tmp) } : env;
  }

  private removeAgySession(beeId: string): void {
    const homes = this.mustStore().listAccounts().filter((account) => this.isAgyAgent(account.harness)).map((account) => account.homePath);
    const removed = removeAgySessionGeminiDirs(homes, beeId);
    if (removed > 0) this.log(`agy.session_dir.removed bee=${beeId} count=${removed}`);
  }

  private removeBeeTmp(beeId: string): boolean {
    if (!this.beeTmp) return false;
    const removed = removeBeeTmpDir(this.beeTmp, beeId);
    this.log(`tmp.bee_removed bee=${beeId} ok=${removed}`);
    return removed;
  }

  private async sweepBeeTmpAtBoot(store: CoreStore, pacer: LoopPacer): Promise<void> {
    if (!this.beeTmp) return;
    const released: string[] = [];
    for (const bee of store.eachBee()) {
      await pacer.pace();
      const rt = store.currentRuntime(bee.id);
      if (bee.lifecycle === "archived" && (!rt || rt.state === "stopped")) released.push(bee.id);
    }
    const removed = sweepBeeTmpDirs(this.beeTmp, released);
    if (removed.length > 0) this.log(`tmp.boot_sweep removed=${removed.length}`);
  }

  private cellRuntimeLive(beeId: string, generation?: number): boolean {
    const driver = this.driver;
    if (!driver || this.store?.getBee(beeId)?.substrate !== "cell") return false;
    return generation === undefined ? driver.hasRetainedProcess(beeId) : driver.hasProcess(beeId, generation);
  }

  private retainProcessIdentity(beeId: string, generation: number): void {
    // Driver observers (host socket close, status pumps) keep firing while
    // shutdown awaits. Retention is live-daemon recovery state and retries are
    // frozen once stopping; mustStore() would throw an uncaught node_stopped
    // from that callback and kill the daemon before or during runtime disposal.
    if (this.stopping) return;
    if (!this.identityRecovery.has(beeId, generation)) this.identityRecovery.retain({beeId, generation, since: this.mustStore().runtimeIdentityUnresolvedSince(beeId, generation)});
    this.core?.retainProcessIdentity(beeId, generation);
  }

  /**
   * A live generation with no current launch-home record (adopted from an
   * older daemon) counts for every account home only while its process is
   * proven to be the launched one: the bound identity matches, or for a
   * legacy row the pid is live with the recorded start time. Anything else
   * (gone, reused, never launched) counts for none, so a dead legacy
   * generation never blocks removal. Re-proven at boot and every second.
   */
  private settleUnknownLaunchHomes(): void {
    const store = this.store;
    if (this.stopping || !store) return;
    for (const { beeId, generation } of store.unknownLaunchHomes()) {
      const rt = store.currentRuntime(beeId);
      if (!rt || rt.generation !== generation) continue;
      let alive = false;
      if (rt.pid != null && rt.pidStartedAt != null) {
        const observed = inspectProcess(rt.pid);
        const binding = store.runtimeProcessIdentity(beeId, generation);
        alive = observed.kind === "present" && observed.state === "live" && (binding.kind === "bound"
          ? sameProcess(binding.identity, observed)
          // A NULL-identity row: the start time must match AND the live
          // process must be this generation's HSR runner, so a reused pid
          // that happened to start nearby never holds the accounts.
          : Math.abs(observed.startedAtMs - rt.pidStartedAt) <= 5000 && isGenerationRunner(rt.pid, beeId, generation));
      }
      store.recordUnknownLaunchHome(beeId, generation, alive);
      if (!alive) this.log(`account.launch_home.settled bee=${beeId} gen=${generation} alive=false`);
    }
  }

  private retryProcessIdentities(): void {
    if (this.stopping || !this.driver || !this.core) return;
    const store = this.mustStore();
    this.identityRecovery.retry(Date.now(), row => {
      let rt = store.currentRuntime(row.beeId);
      if (!rt || rt.generation !== row.generation || rt.state === "stopped") { this.core!.resolveProcessIdentity(row.beeId, row.generation); return true; }
      const captured = this.driver!.procOf(row.beeId, row.generation);
      if (captured && (rt.pid == null || rt.pidStartedAt == null || captured.processIdentity && store.runtimeProcessIdentity(row.beeId, row.generation).kind === "unavailable")) {
        store.recordRuntimeProc(row.beeId, row.generation, captured);
        rt = store.currentRuntime(row.beeId)!;
        if (rt.pid == null || rt.pidStartedAt == null) return false;
        if (rt.state === "stopped") { this.core!.resolveProcessIdentity(row.beeId, row.generation); return true; }
      }
      if (rt.pid == null || rt.pidStartedAt == null) {
        const bee = store.getBee(row.beeId);
        if (!bee) { this.core!.resolveProcessIdentity(row.beeId, row.generation); return true; }
        const recovered = this.recoverMissingProcFromStatus(store, this.driver, bee, rt);
        if (recovered.kind === "unresolved") return false;
        if (recovered.kind === "none") {
          store.updateRuntimeState(row.beeId, row.generation, "stopped", { exitCause: "machine_restart" });
          this.core!.resolveProcessIdentity(row.beeId, row.generation);
          return true;
        }
        rt = store.currentRuntime(row.beeId)!;
        if (rt.state === "stopped") { this.core!.resolveProcessIdentity(row.beeId, row.generation); return true; }
        if (rt.pid == null || rt.pidStartedAt == null) return false;
      }
      const value = inspectProcess(rt.pid), binding = store.runtimeProcessIdentity(row.beeId, row.generation);
      if (binding.kind === "bound" && (value.kind === "gone" || sameProcess(binding.identity, value) && value.state === "zombie")) {
        store.updateRuntimeState(row.beeId, row.generation, "stopped", {exitCause: "machine_restart"});
        this.core!.resolveProcessIdentity(row.beeId, row.generation); return true;
      }
      this.driver!.retryProcessIdentity(row.beeId, row.generation);
      if (!this.driver!.hasProcess(row.beeId, row.generation)) this.driver!.adopt(row.beeId, row.generation, rt.pid, rt.pidStartedAt, rt.state, store.runtimeObservationCursor(row.beeId, row.generation));
      const fresh = store.runtimeProcessIdentity(row.beeId, row.generation);
      if (fresh.kind === "bound" && sameProcess(fresh.identity, inspectProcess(rt.pid)) && this.driver!.hasProcess(row.beeId, row.generation)) {
        this.log(`doctor.runtime_identity_resolved bee=${row.beeId} gen=${row.generation}`);
        this.core!.resolveProcessIdentity(row.beeId, row.generation); return true;
      }
      return false;
    });
    const counts = this.identityRecovery.counts(Date.now());
    if (counts.overdue && Date.now() - this.identityWarningAt >= 60000) { this.identityWarningAt = Date.now(); this.log(`doctor.process_identity_unresolved count=${counts.overdue}`); }
  }

  private canEndPriorRunner(beeId: string): { allowed: boolean; reason?: string } {
    const store = this.store;
    if (!store) return { allowed: false, reason: "store_unavailable" };
    const handover = store.handover();
    if (handover && handover.result === null) return { allowed: false, reason: "active_handover" };
    const bee = store.getBee(beeId);
    if (!bee) return { allowed: false, reason: "bee_not_found" };
    if (bee.activeMoveId != null) return { allowed: false, reason: "active_move" };
    if (bee.activeHandoffId != null) return { allowed: false, reason: "active_handoff" };
    const threadOp = store.threadOperationForSuccessor(beeId);
    if (threadOp && threadOp.phase !== "ready" && threadOp.phase !== "failed") return { allowed: false, reason: "active_thread_operation" };
    return { allowed: true };
  }

  private resolveThreadWriterLockAsync(beeId: string, generation: number): Promise<ThreadWriterLockResolution> {
    const store = this.store;
    const driver = this.driver;
    if (!store || !driver || this.stopping) return Promise.resolve({ kind: "unknown" });
    const bee = store.getBee(beeId);
    if (!bee) return Promise.resolve({ kind: "unknown" });
    const accountHome = bee.account ? store.getAccount(bee.account)?.homePath ?? null : null;
    const runnersDir = driver.runnersDirPath();
    const lockPath = resolveCodexThreadLockPath({
      bee,
      generation,
      runnersDir,
      agentEnv: this.cfg.agents[bee.agent]?.env,
      accountHome,
    });
    const currentHostPid = driver.procOf(beeId, generation)?.pid ?? store.currentRuntime(beeId)?.pid ?? null;
    const currentStatus = readRunnerStatus(join(runnersDir, `${beeId}.${generation}.status.json`));
    const currentAgentPid = currentStatus?.beeId === beeId && currentStatus.generation === generation && typeof currentStatus.agentPid === "number"
      ? currentStatus.agentPid
      : null;
    const priorGenerations = store.listRuntimes(beeId).map((row) => row.generation).filter((gen) => gen < generation);
    return this.lockResolverQueue.run<ThreadWriterLockResolution>(async (activeChildren) => {
      const inspection = await inspectThreadWriterLockAsync({
        beeId,
        generation,
        currentHostPid,
        currentAgentPid,
        runnersDir,
        priorGenerations,
        canEndPriorRunner: (id) => this.canEndPriorRunner(id),
        lockPath,
        activeChildren,
      });
      if (this.stopping) return { kind: "unknown" };
      if (inspection.kind === "own_runner") {
        driver.endVerifiedRunner(inspection.target);
        this.log(`thread_writer_locked.ended_own_runner bee=${beeId} gen=${generation} endedGen=${inspection.target.generation} pid=${inspection.pid}`);
        return { kind: "ended_own_runner", endedGeneration: inspection.target.generation, pid: inspection.pid };
      }
      if (inspection.kind === "unverified_own_runner") {
        this.log(`thread_writer_locked.unverified_own_runner bee=${beeId} gen=${generation} candidateGen=${inspection.generation} pid=${inspection.pid} reason=${inspection.reason}`);
        return { kind: "unverified_own_runner", app: inspection.app, pid: inspection.pid, generation: inspection.generation, reason: inspection.reason };
      }
      if (inspection.kind === "foreign_holder") {
        this.log(`thread_writer_locked.foreign_holder bee=${beeId} gen=${generation} pid=${inspection.pid} app=${JSON.stringify(inspection.app)}`);
        return { kind: "foreign_holder", app: inspection.app, pid: inspection.pid };
      }
      this.log(`thread_writer_locked.holder_unknown bee=${beeId} gen=${generation}`);
      return { kind: "unknown" };
    }, { kind: "unknown" }).then((resolution) => {
      setImmediate(() => this.requestTick());
      return resolution;
    });
  }

  private recoverMissingProcFromStatus(
    store: CoreStore,
    driver: RuntimeHost | null | undefined,
    bee: BeeRow,
    rt: RuntimeRow,
    inspect: (pid: number) => ProcessInspection = inspectProcess,
  ): { kind: "candidate"; candidate: AdoptionCandidate } | { kind: "unresolved"; beeId: string; generation: number } | { kind: "none" } {
    if (rt.state === "stopped" || !driver || typeof driver.runnersDirPath !== "function") return { kind: "none" };
    const check = inspectRunnerStatusFile(driver.runnersDirPath(), bee.id, rt.generation, { inspect });
    if (check.kind === "absent" || check.kind === "exited") return { kind: "none" };
    if (check.kind === "unverified") {
      this.log(`boot.adopt_unverified bee=${bee.id} gen=${rt.generation} pid=${check.pid ?? "-"} reason=${check.reason}`);
      if (check.reason === "inspection_unavailable") {
        return { kind: "unresolved", beeId: bee.id, generation: rt.generation };
      }
      return { kind: "none" };
    }
    if (!check.target.host || !check.hostObserved) {
      this.log(`boot.adopt_unhealthy bee=${bee.id} gen=${rt.generation} pid=${check.target.agent?.pid ?? "-"} reason=host_gone_agent_live`);
      return { kind: "none" };
    }
    store.recordRuntimeProc(bee.id, rt.generation, {
      pid: check.target.host.pid,
      pidStartedAt: check.hostObserved.startedAtMs,
      processIdentity: check.target.host,
    });
    const updated = store.currentRuntime(bee.id);
    if (!updated || updated.generation !== rt.generation || updated.pid == null || updated.pidStartedAt == null) return { kind: "none" };
    this.log(`boot.adopt_status_recovered bee=${bee.id} gen=${rt.generation} pid=${updated.pid}`);
    return { kind: "candidate", candidate: { bee, rt: { ...updated, pid: updated.pid, pidStartedAt: updated.pidStartedAt } } };
  }

  private async adoptionCandidates(
    store: CoreStore,
    pacer: LoopPacer,
    driver: RuntimeHost | null = this.driver,
    inspect: (pid: number) => ProcessInspection = inspectProcess,
  ): Promise<AdoptionCandidate[]> {
    this.statusUnresolvedAtBoot = [];
    for (const retired of store.retireTmuxSubstrate()) {
      this.log(`boot.tmux_retired bee=${retired.beeId}${retired.generation != null ? ` gen=${retired.generation} pid=${retired.pid ?? "-"} pane_left_running=true` : ""}`);
    }
    const candidates: AdoptionCandidate[] = [];
    for (const bee of store.eachBee()) {
      await pacer.pace();
      const rt = store.currentRuntime(bee.id);
      if (!rt) continue;
      if (rt.state === "stopped" && bee.activeMoveId == null) continue;
      if (rt.pid != null && rt.pidStartedAt != null) {
        candidates.push({bee, rt: {...rt, pid: rt.pid, pidStartedAt: rt.pidStartedAt}});
        continue;
      }
      const recovered = this.recoverMissingProcFromStatus(store, driver, bee, rt, inspect);
      if (recovered.kind === "candidate") candidates.push(recovered.candidate);
      else if (recovered.kind === "unresolved") this.statusUnresolvedAtBoot.push({ beeId: recovered.beeId, generation: recovered.generation });
    }
    return candidates;
  }

  private adoptSurvivors(store: CoreStore, driver: RuntimeHost, candidates: readonly AdoptionCandidate[]): Array<{beeId: string; generation: number}> {
    const unresolved: Array<{beeId: string; generation: number}> = this.statusUnresolvedAtBoot.splice(0);
    const unresolvedKeys = new Set(unresolved.map((row) => `${row.beeId}:${row.generation}`));
    for (const {bee, rt} of candidates) {
      const lastKnownState =
        rt.state === "booting" || rt.state === "running" || rt.state === "idle" ? rt.state : undefined;
      const observationCursor = store.runtimeObservationCursor(bee.id, rt.generation);
      const adopted = driver.adopt(
        bee.id,
        rt.generation,
        rt.pid,
        rt.pidStartedAt,
        lastKnownState,
        observationCursor,
        bee.providerSessionId,
      );
      const binding = store.runtimeProcessIdentity(bee.id, rt.generation);
      const observed = inspectProcess(rt.pid);
      const exactLive = binding.kind === "bound" && sameProcess(binding.identity, observed) && observed.state === "live";
      const exactExited = binding.kind === "bound" && (observed.kind === "gone" || sameProcess(binding.identity, observed) && observed.state === "zombie");
      if ((!exactLive && !exactExited || !adopted && !exactExited) && !unresolvedKeys.has(`${bee.id}:${rt.generation}`)) {
        unresolvedKeys.add(`${bee.id}:${rt.generation}`);
        unresolved.push({beeId: bee.id, generation: rt.generation});
      }
      const degraded = adopted && driver.isDegraded(bee.id, rt.generation);
      const identityReason = binding.kind === "legacy" ? "legacy_null_token"
        : binding.kind === "unavailable" ? binding.reason === "pending-new-start" ? "pending_new_start" : "identity_record_invalid"
        : observed.kind === "unavailable" ? "process_inspection_unavailable"
        : observed.kind === "present" && !sameProcess(binding.identity, observed) ? "process_birth_mismatch"
        : !adopted && !exactExited ? "host_adoption_refused" : "resolved";
      this.log(`boot.adopt bee=${bee.id} gen=${rt.generation} pid=${rt.pid} ok=${adopted} identityReason=${identityReason}${degraded ? " degraded=true" : ""}`);
    }
    if (unresolved.length) this.log(`doctor.runtime_identity unresolved=${unresolved.length}`);
    return unresolved;
  }

  // -------------------------------------------------------------------------
  // telemetry + log
  // -------------------------------------------------------------------------

  private log(op: string, recentOp = op): void {
    if (this.opLog.length >= 4000) this.opLog.shift();
    this.opLog.push(recentOp);
    try {
      appendFileSync(this.cfg.logPath, `${JSON.stringify({ ts: Date.now(), op })}\n`);
    } catch {
      // Logging must never take the daemon down.
    }
  }

  private get spawnTimings(): CellSpawnTimings {
    return this.spawnTimingsState ??= new CellSpawnTimings((span) => this.recordCellSpawn(span));
  }

  private calledSpawn(params: Record<string, unknown>): Record<string, unknown> {
    this.spawnTimings.called(params, spawnClock());
    return params;
  }

  /** A finished Cell spawn span: resolved and written after this event-loop turn, into telemetry.sqlite3. */
  private recordCellSpawn(span: FinishedCellSpawn): void {
    setImmediate(() => {
      const store = this.store;
      const telemetry = this.telemetry;
      if (!store || !telemetry || this.stopping) return;
      try {
        const bee = store.getBee(span.beeId);
        const cell = bee?.cellId ? store.getCell(bee.cellId) : null;
        const harness = bee ? this.cfg.agents[bee.agent]?.adapter ?? bee.agent : "unknown";
        const repoKey = cell ? createHash("sha256").update(cell.originRepo).digest("hex").slice(0, 16) : null;
        telemetry.recordCellSpawn({ ...span, harness, repoKey });
        const ms = span.ms;
        this.log(`cell.spawn.span bee=${span.beeId} gen=${span.generation} outcome=${span.outcome} pool=${span.poolHit ? "hit" : "miss"} copy=${span.copyMode ?? "-"} image=${span.gitImage} files=${span.fileCount ?? "-"} call=${ms.spawnCall ?? "-"} plan=${ms.cellPlan ?? "-"} queue=${ms.queueWait ?? "-"} provision=${ms.provision ?? "-"} checkout=${ms.checkout ?? "-"} env=${ms.envHooks ?? "-"} boot=${ms.agentBoot ?? "-"} output=${ms.firstOutput ?? "-"} ready=${ms.ready ?? "-"} total=${ms.total ?? "-"}`);
      } catch (err) {
        this.log(`cell.spawn.span_failed bee=${span.beeId} ${err instanceof Error ? err.message : String(err)}`);
      }
    });
  }

  private rpcCellSpawnTimes(params: Record<string, unknown>): CellSpawnTimesResult {
    const after = params.after === undefined ? 0 : params.after;
    const limit = params.limit === undefined ? 1_000 : params.limit;
    if (typeof after !== "number" || !Number.isSafeInteger(after) || after < 0) throw new RpcError("invalid_request", "after must be a non-negative integer");
    if (typeof limit !== "number" || !Number.isSafeInteger(limit) || limit < 1 || limit > CELL_SPAWN_READ_MAX) throw new RpcError("invalid_request", `limit must be an integer 1..${CELL_SPAWN_READ_MAX}`);
    const telemetry = this.telemetry;
    if (!telemetry) throw new RpcError("node_stopped", "daemon is shutting down");
    if (this.spawnMachine?.fs == null) this.spawnMachine = cellSpawnMachine(this.cfg.cellsRoot, this.cfg.nodeKind);
    const spans = telemetry.listCellSpawns(after, limit);
    return { machine: this.spawnMachine, spans, next: spans.length > 0 ? spans[spans.length - 1]!.id : after };
  }

  private recordI1(v: I1ViolationEvent): void {
    const ops = this.opLog.slice(-OP_LOG_TAIL);
    const fresh = this.telemetry?.recordI1(v, ops) ?? false;
    if (fresh) this.log(`i1_violation ${formatI1Violation(v, ops)}`, `i1_violation bee=${v.beeId} msg=${v.messageId} deadline=${v.deadline}`);
  }

  // -------------------------------------------------------------------------
  // RPC verbs
  // -------------------------------------------------------------------------

  private mustStore(): CoreStore {
    if (!this.store || this.stopping) throw new RpcError("node_stopped", "daemon is shutting down");
    return this.store;
  }

  private numberParam(params: Record<string, unknown>, key: string): number {
    const v = params[key];
    if (typeof v !== "number" || !Number.isInteger(v) || v <= 0) {
      throw new RpcError("invalid_request", `param '${key}' must be a positive integer`);
    }
    return v;
  }

  private param(params: Record<string, unknown>, key: string): string {
    const v = params[key];
    if (typeof v !== "string" || v.length === 0) {
      throw new RpcError("invalid_request", `param '${key}' must be a non-empty string`);
    }
    return v;
  }

  /** Pre-owner v2 clients sent only the node-local message id. */
  private mailMutationBeeId(
    params: Record<string, unknown>,
    messageId: number,
    verb: "mail.cancel" | "mail.expedite",
  ): string {
    if (params.beeId !== undefined) return this.param(params, "beeId");
    const message = this.mustStore().getMessage(messageId);
    if (!message) throw new RpcError("invalid_request", `${verb}: message not_found`);
    return message.beeId;
  }

  private async rpcFencedSpawn(params: Record<string, unknown>, conn: RpcConn) {
    if (conn.executionCoordinatorUid === undefined) throw new RpcError("caller_not_trusted", "Execution requires a protected coordinator");
    const begun = this.mustStore().beginFencedSpawn(params, conn.executionCoordinatorUid);
    if (begun.fresh) {
      try { await this.rpcSpawnWithAccount({ ...begun.request.args, idempotencyKey: begun.request.idempotencyKey }, begun.request); }
      catch { this.mustStore().markSpawnUnknown(begun.request.idempotencyKey); throw new ExecutionFenceError("rpc_execution_history_unknown","Spawn preparation may have committed; reconcile the original execution"); }
    }
    return this.mustStore().resolveExecution(params, conn.executionCoordinatorUid);
  }

  private rpcExecution(verb: RpcVerb, params: Record<string, unknown>, conn: RpcConn): unknown {
    switch (verb) {
      case "rpc.execution.coordinator.register":
        if (Object.keys(params).length !== 1 || !Object.hasOwn(params, "issuerId")) throw new RpcError("invalid_request", "Coordinator registration requires issuerId only");
        if (conn.executionCoordinatorUid === undefined) throw new RpcError("caller_not_trusted", "Execution requires an authenticated local coordinator");
        return this.mustStore().registerExecutionCoordinator(params.issuerId, conn.executionCoordinatorUid);
      case "rpc.execution.claim.compareAndSet":
        if (conn.executionCoordinatorUid === undefined) throw new RpcError("caller_not_trusted", "Execution requires an authenticated local coordinator");
        return this.mustStore().compareAndSetExecutionClaim(params, conn.executionCoordinatorUid);
      case "rpc.execution.resolve":
        if (conn.executionCoordinatorUid === undefined) throw new RpcError("caller_not_trusted", "Execution requires an authenticated local coordinator");
        return this.mustStore().resolveExecution(params, conn.executionCoordinatorUid);
      case "rpc.execution.execute": {
        if (params.verb === "spawn") return this.rpcFencedSpawn(params, conn);
        if (conn.executionCoordinatorUid === undefined) throw new RpcError("caller_not_trusted", "Execution requires an authenticated local coordinator");
        const receipt = this.mustStore().executeWithFence(params, conn.executionCoordinatorUid, request => {
          const result = request.verb === "send" ? this.rpcSend(request.args) : this.rpcEnqueue("archive", request.resource.beeId, {}, { idempotencyKey: request.idempotencyKey });
          return { commandId: result.commandId, result };
        });
        if (receipt.status === "refused_stale") throw new ExecutionFenceError("rpc_execution_stale", "Archive execution was refused as stale", { executionReceipt: receipt });
        this.requestTick();
        return { ...this.mustStore().effectCoverage(), admissionReceipt: this.mustStore().lookupRpcResult(receipt.idempotencyKey), executionReceipt: receipt };
      }
      default: throw new RpcError("rpc_execution_fence_unsupported", "Unsupported execution-fence verb");
    }
  }

  private dispatch(verb: RpcVerb, params: Record<string, unknown>, conn: RpcConn): unknown {
    assertConfinedVerb(verb, conn.confinement ?? "unknown");
    if (verb === "send") {
      const caller = conn.authenticatedBeeId ?? (conn.localPeer ? peerOwner(conn)?.beeId : undefined);
      if (caller) {
        if (conn.humanChat) throw new RpcError("human_chat_unauthorized", "An agent cannot send human input");
        params = { ...params, sender: caller, senderKind: undefined };
      }
    }
    if (params.automationKind !== undefined || params.automationRef !== undefined) {
      if (verb !== "send") throw new RpcError("automation_unauthorized", "Automation metadata is only valid for send");
      assertAutomationSend(params, conn);
      if (conn.automationReference) params = { ...params, [AUTOMATION_REFERENCE]: conn.automationReference };
    }
    if (verb.startsWith("rpc.execution.")) throw new RpcError("rpc_execution_fence_unsupported", "Execution fencing is dark: local coordinator installation is NOT_COVERED");
    if (verb === "send" || verb === "spawn") {
      if (conn.phoneOrigin) {
        if (typeof params.idempotencyKey !== "string" || !params.idempotencyKey.length) throw new RpcError("invalid_request", "Phone admission requires idempotencyKey");
        const origin = parsePhoneOrigin(conn.phoneOrigin);
        if (verb === "spawn" && params.prompt != null && typeof params.prompt !== "string") throw new RpcError("invalid_request", "Phone prompt must be a string or absent");
        if (verb === "spawn" && params.prompt === "") throw new RpcError("invalid_request", "An explicit empty phone prompt is invalid; omit prompt for a promptless operation");
        if (verb === "spawn" && origin.contentKind !== "initial-prompt" && origin.contentKind !== "crew-bio" || verb === "send" && origin.contentKind === "initial-prompt") throw new RpcError("invalid_request", "Phone content kind differs from operation");
        params = { ...params, [PHONE_CONTEXT]: origin, [PHONE_LANE]: "envelope-v1", [PHONE_CARRIER_DIGEST]: conn.phoneCarrierDigest };
      } else params = { ...params, [PHONE_LANE]: conn.phoneLane ?? "legacy" };
      (params as Record<PropertyKey, unknown>)[PHONE_DIGEST] = this.phoneRequestBinding(params).digest;
      this.checkPhoneRequestBinding(verb, params);
    }
    assertLocalHandoffRpc(verb, params, conn);
    this.assertNotForeignHarnessStart(verb, params, conn);
    if (typeof params.beeId === "string" && ["stop", "revive", "archive", "bee.swapAccount", "bee.setArgs", "bee.setEnv", "bee.reconfigure", "bee.move", "bee.handoff", "bee.fork", "bee.interrupt"].includes(verb)) {
      const operation = this.mustStore().threadOperationForSuccessor(params.beeId);
      if (operation && operation.phase !== "ready") throw new RpcError("thread_busy", "Successor execution is owned by its thread operation; recover it with thread.operation.retry");
    }
    if (verb === "bee.fork") for (const key of Object.keys(params)) if (!["beeId", "name", "id", "idempotencyKey", "allocationContext", "allocationClaim"].includes(key)) throw new RpcError("thread_unsupported", `Fork is a plain copy and does not accept '${key}'`);
    if (typeof params.idempotencyKey === "string" && verb !== "thread.fork" && verb !== "thread.handoff" && this.mustStore().threadOperationByKey(params.idempotencyKey)) throw new RpcError("idempotency_conflict", "Key belongs to a thread operation");
    if (!verb.startsWith("rpc.execution.") && verb !== "rpc.effect.resolve" && typeof params.idempotencyKey === "string") {
      const reconnect = this.mustStore().getCommandByIdempotencyKey(params.idempotencyKey);
      if (reconnect?.verb === "reconnect_tools" && (verb !== "bee.reconnectTools" || reconnect.beeId !== params.beeId)) throw new RpcError("idempotency_conflict", "Key belongs to a reconnect command");
      const prior = this.mustStore().lookupRpcResult(params.idempotencyKey);
      if (prior && (verb === "thread.operation.retry" || prior.verb === "thread.operation.retry")
        && (prior.verb !== verb || (prior.result as { operation?: { id?: string } }).operation?.id !== params.operationId)) {
        throw new RpcError("idempotency_conflict", "Retry key is already bound to a different operation");
      }
    }
    if (verb === "delete" && typeof params.beeId === "string") {
      const operation = this.mustStore().threadOperationForSuccessor(params.beeId);
      if (operation && ((operation.phase !== "ready" && operation.phase !== "failed") || (operation.worker && pidAlive(operation.worker.pid)))) throw new RpcError("thread_busy", "Thread operation still owns execution; wait for settlement before deletion");
    }
    switch (verb) {
      case "rpc.effect.status":
        if (Object.keys(params).length) throw new RpcError("invalid_request", "Effect status takes no parameters");
        return this.mustStore().effectCoverage();
      case "rpc.effect.resolve": {
        if (Object.keys(params).some(key => key !== "verb" && key !== "idempotencyKey")) throw new RpcError("invalid_request", "Unexpected effect resolve parameter");
        const target = effectVerb(params.verb), key = this.idempotencyKeyOf(params);
        if (!key) throw new RpcError("invalid_request", "Effect resolve requires idempotencyKey");
        const pending = this.effectInFlight?.get(key);
        if (pending && pending.verb !== target) throw new RpcError("idempotency_conflict", "Key belongs to an in-flight spawn");
        return this.mustStore().resolveEffect(key, target, pending !== undefined);
      }
      case "humanRef.status":
        return { installationId: this.mustStore().humanRefInstallationId(), issuer: this.mustStore().humanRefIssuer() };
      case "humanRef.enroll":
        // Enrollment itself is permanently idempotent, independent of the
        // bounded RPC receipt cache. Conflicting retries must always refuse.
        return this.mustStore().enrollHumanRefs(params.receipt);
      case "humanRef.registry.status":
        return { registry: this.mustStore().humanRefRegistry() };
      case "humanRef.registry.init":
        return this.mustStore().initHumanRefRegistry();
      case "humanRef.registry.reserve":
        return this.mustStore().reserveHumanRefNamespace(this.param(params, "installationId"));
      case "spawn":
        if (params.kind !== undefined) throw new RpcError("invalid_request", "spawn: kind is set by champion.start, never by the caller");
      {
        const attestation = this.claudeConnectorsAttestationParam(params, "spawn", conn);
        this.assertApiaryTagWriter(verb, params);
        const verified = attestation && typeof params.account === "string" ? this.verifyClaudeLoginOf(params.account) : Promise.resolve();
        // The start command is due now; do not wait out the tick cadence.
        return verified.then(() => this.releasingRefusedClaim(() => this.rpcSpawnEffect(this.calledSpawn(this.authenticatedSpawnParams(params, conn))))).then((result) => { this.requestTick(); return result; });
      }
      case "quota.recovery.wait": {
        const id = this.param(params, "quotaRecoveryId");
        const row = this.mustStore().getQuotaRecovery(id);
        if (!row || row.state !== "waiting" || !this.mustStore().quotaRecoveryValid(row)) throw new RpcError("invalid_request", "quota recovery is no longer waiting");
        const retryAt = params.retryAt;
        if (retryAt !== null && (typeof retryAt !== "number" || !Number.isFinite(retryAt) || retryAt <= Date.now())) throw new RpcError("invalid_request", "retryAt must be null or a future epoch timestamp");
        const reason = this.param(params, "reason");
        if (!["allocation_owner_required", "account_wait", "account_unavailable", "autoswap_disabled"].includes(reason)) throw new RpcError("invalid_request", "invalid quota wait reason");
        const detail = params.reasonDetail;
        if (detail !== undefined && detail !== null && !["operation_in_progress", "unavailable", "credential_login_required", "lease_needs_operator", "paused"].includes(String(detail))) throw new RpcError("invalid_request", "invalid quota wait reasonDetail");
        this.mustStore().waitQuotaRecovery(id, this.quotaRetryAt(row.beeId, retryAt as number | null), reason, reason === "account_unavailable" ? (detail ?? "unavailable") as import("../../core/src/types.ts").QuotaRecoveryReasonDetail : null);
        return { recovery: this.mustStore().getQuotaRecovery(id) };
      }
      case "bee.swapAccount":
        return this.releasingRefusedClaim(() => this.rpcSwapAccountWithAdmission(params));
      case "config.get":
        return this.rpcConfigGet();
      case "config.patch":
        return this.withIdempotency(verb, params, () => this.rpcConfigPatch(params));
      case "contextPolicy.get":
        return this.rpcContextPolicyGet(params);
      case "contextPolicy.set":
        return this.withIdempotency(verb, params, () => this.rpcContextPolicySet(params));
      case "naming.usage":
        return { usage: this.mustStore().namingUsageSummary() };
      case "account.list":
        return this.rpcAccountList(params);
      case "account.pin.list":
        return this.rpcAccountPinList(params);
      case "account.pin.set":
        return this.withIdempotency("account.pin.set", params, () => this.rpcAccountPinSet(params));
      case "account.pin.clear":
        return this.withIdempotency("account.pin.clear", params, () => this.rpcAccountPinClear(params));
      case "account.get":
        return this.rpcAccountGet(params);
      case "account.add":
        return this.rpcAccountAdd(params);
      case "account.import":
        return this.rpcAccountImport(params, conn);
      case "account.config.preview":
        return this.rpcAccountConfigPreview(params);
      case "account.config.import":
        return this.rpcAccountConfigImport(params);
      case "account.remove":
        return this.rpcAccountRemove(params, conn);
      case "account.rename":
        return this.withIdempotency(verb, params, () => this.rpcAccountRename(params));
      case "account.pause":
        return this.withIdempotency(verb, params, () => this.rpcAccountPause(params));
      case "account.unpause":
        return this.withIdempotency(verb, params, () => this.rpcAccountUnpause(params));
      case "account.setPenalty":
        return this.withIdempotency(verb, params, () => this.rpcAccountSetPenalty(params));
      case "account.setWeeklyCeiling":
        return this.withIdempotency(verb, params, () => this.rpcAccountSetWeeklyCeiling(params));
      case "account.setClaudeAiConnectors":
        if (conn.claudeConnectorsAuthority !== true) throw new RpcError("caller_not_trusted", `${verb} requires the registered direct local operator authority`);
        return this.withIdempotency(verb, params, () => this.rpcAccountSetClaudeAiConnectors(params));
      case "account.login":
      case "account.login.start":
        return this.rpcAccountLoginStart(params);
      case "account.login.get":
        return this.rpcAccountLoginGet(params);
      case "account.login.selectMethod":
        return this.rpcAccountLoginSelectMethod(params);
      case "account.login.submit":
        return this.rpcAccountLoginSubmit(params);
      case "account.login.retry":
        return this.rpcAccountLoginRetry(params);
      case "account.login.cancel":
        return this.withIdempotency(verb, params, () => this.rpcAccountLoginCancel(params));
      case "account.credentials.export":
        return this.mustAccounts().credentialHandoff.export(params);
      case "account.credentials.releasePeer":
        return this.mustAccounts().credentialHandoff.releasePeer(params);
      case "account.credentials.adoptPrepare":
        return this.mustAccounts().credentialHandoff.adoptPrepare(params);
      case "account.credentials.exportPrepare":
        return this.mustAccounts().credentialHandoff.exportPrepare(params);
      case "account.credentials.exportCommit":
        return this.mustAccounts().credentialHandoff.exportCommit(params);
      case "account.credentials.adoptAbort":
        return this.mustAccounts().credentialHandoff.adoptAbort(params);
      case "account.credentials.adopt":
        return this.mustAccounts().credentialHandoff.adopt(params);
      case "account.credentials.exportAbort":
        return this.mustAccounts().credentialHandoff.exportAbort(params);
      case "account.credentials.exportSettle":
        return this.mustAccounts().credentialHandoff.exportSettle(params);
      case "account.credentials.exportConfirm":
        return this.mustAccounts().credentialHandoff.exportConfirm(params);
      case "account.credentials.standDown":
        return this.mustAccounts().credentialHandoff.standDown(params);
      case "account.credentials.handoffIdentitySet":
        return this.mustAccounts().credentialHandoff.setIdentity(params);
      case "account.credentials.standDownReceipt":
        return this.mustAccounts().credentialHandoff.standDownReceipt(params);
      case "account.credentials.operatorTakeover":
        return this.mustAccounts().credentialHandoff.operatorTakeover(params);
      case "account.credentials.operatorTakeoverApply":
        return this.mustAccounts().credentialHandoff.operatorTakeoverApply(params);
      case "account.credentials.operatorTakeoverComplete":
        return this.mustAccounts().credentialHandoff.operatorTakeoverComplete(params);
      case "account.credentials.operatorTakeoverCancel":
        return this.mustAccounts().credentialHandoff.operatorTakeoverCancel(params);
      case "account.credentials.handoffKeyRotate":
        return this.mustAccounts().credentialHandoff.rotateKey(params);
      case "account.credentials.handoffStatus":
        return this.mustAccounts().credentialHandoff.status(params);
      case "account.credentials.nativeBackup":
        return this.mustAccounts().nativeBackupStatus(this.requireAccount(params));
      case "account.credentials.restoreNative": {
        return this.mustAccounts().restoreNativeBackup(this.requireAccount(params).id, conn.ingress === "local_unix").then(result => ({ ...result, account: this.mirrorAccount(result.account) }));
      }
      case "account.credentials.status": {
        const account = this.requireAccount(params);
        const authority = this.mustAccounts().authorityFor(account);
        if (!authority) {
          const agy = this.mustAccounts().agyGeneration(account);
          return agy ? { supported: true, phase: "ready", generation: agy.generation, expiresAt: this.mustAccounts().agyCredentialExpiresAt(account) } : { supported: false };
        }
        const state = authority.status(account);
        return state && state.phase !== "disabled" ? { ...state, supported: true }
          : { supported: true, phase: "native", generation: null, expiresAt: null };
      }
      case "account.credentials.enable":
      case "account.credentials.refresh":
      case "account.credentials.disable":
        return this.withAsyncIdempotency(verb, params, async () => {
          const ifAddedAt = verb === "account.credentials.refresh" ? undefined : this.ifAddedAtParam(params);
          const account = this.requireIncarnation(params, ifAddedAt);
          this.mustAccounts().assertLocalAccount(account);
          if (account.harness === "muse" && conn.ingress !== "local_unix") throw new RpcError("account_unavailable", "Muse credential minting requires the authority's local Unix socket.", { reason: "local_required" });
          const authority = this.mustAccounts().authorityFor(account);
          if (!authority) throw new RpcError("account_unavailable", `Central credential management is not supported for ${account.harness}.`);
          try {
            // ifAddedAt: re-checked synchronously as the authority lane starts.
            // While the lane runs, account.remove refuses (assertDisabled), so
            // the row cannot be replaced under the operation.
            this.assertAddedAt(account.id, this.mustStore().getAccount(account.id), ifAddedAt);
            if (verb === "account.credentials.enable") return await authority.enable(account);
            if (verb === "account.credentials.disable") return await authority.disable(account);
            const key = this.idempotencyKeyOf(params);
            if (!key) throw new RpcError("invalid_request", "Central refresh requires an idempotency key.");
            return await authority.ensure(account, 0, key);
          } catch (error) {
            if (error instanceof RpcError) throw error;
            if (account.harness === "muse" && error instanceof CredentialAuthorityError) throw new RpcError("account_unavailable", error.message, credentialErrorDetails(error));
            throw new RpcError("account_unavailable", error instanceof Error ? error.message : "Credential operation failed");
          }
        });
      case "account.capture":
        return this.rpcAccountCapture(params);
      case "account.credentialsRestored":
        return this.rpcAccountCredentialsRestored(params);
      case "account.interruptions":
        return this.rpcAccountInterruptions(params);
      case "account.verify":
        return this.rpcAccountVerify(params);
      case "account.limits.observe":
        return applyObservation(this.mustStore(), params, this.accountIdParam(params));
      case "account.limits.observation":
        return observationReadRequest(this.mustStore(),params);
      case "account.limits.observation.discard":
        return discardObservation(this.mustStore(),params,this.accountIdParam(params));
      case "account.limits":
        return this.rpcAccountLimits(params);
      case "account.resetLimits":
        return this.rpcAccountResetLimits(params);
      case "account.importRegistry":
        return this.withIdempotency(verb, params, () => this.rpcAccountImportRegistry(params));
      case "account.backfill":
        return this.withIdempotency(verb, params, () => this.rpcAccountBackfill(params));
      // SENSITIVE — deliberately NO idempotency wrapper: recording the result
      // would persist secret bytes in the store. The result is the only place
      // the lease material appears.
      case "account.lease":
        return this.rpcAccountLease(params);
      case "account.lease.export":
        return this.mustAccounts().exportLeasedMaterial(this.accountIdParam(params));
      case "account.lease.install":
        return this.rpcAccountLeaseInstall(params, conn);
      case "account.lease.remove":
        return this.rpcAccountLeaseRemove(params);
      case "account.lease.grant":
        return this.rpcAccountLeaseGrant(params);
      case "account.lease.batch":
        return this.rpcAccountLeaseBatch(params, conn);
      case "gateway.register":
        return this.rpcGatewayRegister(params, conn);
      case "skills.install":
        return this.rpcSkillsInstall(params, conn);
      case "account.activity":
        return this.rpcAccountActivity(params);
      case "account.admission.acquire":
        return this.rpcAccountAdmissionAcquireWithRefresh(params);
      case "account.admission.confirm":
        return this.withIdempotency(verb, params, () => this.rpcAccountAdmissionConfirm(params));
      case "account.admission.release":
        return this.withIdempotency(verb, params, () => this.rpcAccountAdmissionRelease(params));
      case "mail.batching.get":
      case "mail.batching.set": {
        if (!conn.automationAuthority || conn.ingress !== "local_unix" || conn.authenticatedBeeId !== undefined || conn.humanChat !== undefined || conn.phoneOrigin !== undefined || conn.phoneLane !== undefined) throw new RpcError("automation_unauthorized", "Batching policy requires the registered direct local Apiary authority");
        const beeId = this.requireBee(params);
        if (verb === "mail.batching.get") return this.mustStore().mailBatchingPolicy(beeId);
        if (typeof params.enabled !== "boolean") throw new RpcError("invalid_request", "enabled must be boolean");
        return this.withIdempotency(verb, params, () => this.mustStore().setMailBatchingPolicy(beeId, params.enabled as boolean));
      }
      case "mail.batch.resolve": {
        if (!conn.automationAuthority) throw new RpcError("automation_unauthorized","Batch resolution requires the registered authority");
        const beeId = this.requireBee(params), batchId = this.param(params,"batchId"), generation = this.numberParam(params,"generation"), key = this.param(params,"idempotencyKey");
        if (params.action !== "resend_anyway" && params.action !== "drop") throw new RpcError("invalid_request","Invalid group resolution action");
        return this.withIdempotency(verb,params,() => this.mustStore().resolveMailBatch(beeId,batchId,generation,params.action as "resend_anyway" | "drop",key));
      }
      case "mail.batch.read": {
        if (conn.ingress !== "local_unix" || conn.humanChat !== undefined || conn.phoneOrigin !== undefined || conn.phoneLane !== undefined
          || (conn.authenticatedBeeId !== undefined ? conn.authenticatedBeeId !== params.beeId : !conn.automationAuthority)) throw new RpcError("caller_not_trusted", "Batch reads require the registered direct local Apiary authority or the authenticated owning bee.");
        const beeId = this.requireBee(params);
        const batchId = this.param(params, "batchId");
        const messageId = this.numberParam(params, "messageId");
        const offset = params.offset === undefined ? 0 : params.offset;
        const limit = params.limit === undefined ? 16384 : params.limit;
        if (typeof offset !== "number" || !Number.isSafeInteger(offset) || offset < 0
          || typeof limit !== "number" || !Number.isSafeInteger(limit) || limit <= 0 || limit > 16384) throw new RpcError("invalid_request", "Invalid UTF-8 page offset or limit");
        const field = params.field ?? "body";
        if (field !== "body" && field !== "sender") throw new RpcError("invalid_request","Invalid batch field");
        return this.mustStore().readMailBatch(beeId, batchId, messageId, offset, limit, field);
      }
      case "mail.humanFirst.get":
        return this.mustStore().humanFirstPolicy(this.requireBee(params));
      case "mail.humanFirst.set":
        if (!conn.humanPolicyAuthority) throw new RpcError("human_chat_unauthorized", "Policy changes require the registered Apiary authority");
        if (typeof params.enabled !== "boolean") throw new RpcError("invalid_request", "enabled must be boolean");
        return this.mustStore().setHumanFirstPolicy(this.requireBee(params), params.enabled);
      case "send":
        this.mustStore().assertHumanChatBinding(conn.humanChat, this.param(params, "body"), this.param(params, "beeId"), this.idempotencyKeyOf(params) ?? undefined);
        return this.withIdempotency(verb, params, () => this.rpcSend(params, conn.humanChat));
      case "mail.cancel": {
        const messageId = this.numberParam(params, "messageId");
        return this.withIdempotency(verb, params, () => {
          // Direct mailbox mutation (like send): cancel an undelivered message.
          const res = this.mustStore().cancelMessage(
            this.mailMutationBeeId(params, messageId, verb),
            messageId,
          );
          if (!res.canceled) throw new RpcError(res.reason === "batch_frozen" ? "batch_frozen" : "invalid_request", `mail.cancel: message ${res.reason}`);
          return res;
        });
      }
      case "mail.delivery.resend_anyway":
      case "mail.delivery.drop": {
        const keys = Object.keys(params);
        if (keys.some(key => !["beeId", "messageId", "generation", "idempotencyKey"].includes(key))) throw new RpcError("invalid_request", "Unknown delivery resolution parameter");
        const beeId = this.param(params, "beeId");
        const messageId = this.numberParam(params, "messageId");
        const generation = this.numberParam(params, "generation");
        const idempotencyKey = this.param(params, "idempotencyKey");
        if (!Number.isSafeInteger(messageId) || messageId <= 0 || !Number.isSafeInteger(generation) || generation <= 0
          || !idempotencyKey.trim() || idempotencyKey.length > 256) throw new RpcError("invalid_request", "Invalid delivery resolution parameters");
        const result = this.mustStore().resolveDeliveryConfirmation({
          action: verb === "mail.delivery.drop" ? "drop" : "resend_anyway", beeId, messageId, generation, idempotencyKey,
        });
        this.requestTick();
        return result;
      }
      case "mail.expedite": {
        const messageId = this.numberParam(params, "messageId");
        const urgency = this.param(params, "urgency");
        if (!(MESSAGE_URGENCIES as readonly string[]).includes(urgency)) {
          throw new RpcError("invalid_request", `mail.expedite: urgency must be one of ${MESSAGE_URGENCIES.join("|")}`);
        }
        return this.withIdempotency(verb, params, () => {
          const res = this.mustStore().expediteMessage(
            this.mailMutationBeeId(params, messageId, verb),
            messageId,
            urgency as Urgency,
          );
          if (!res.applied) throw new RpcError(res.reason === "batch_frozen" ? "batch_frozen" : "invalid_request", `mail.expedite: message ${res.reason}`);
          return res;
        });
      }
      case "stop":
        return this.withIdempotency(verb, params, () =>
          this.rpcEnqueue("stop", this.param(params, "beeId"), { cause: "stopped_by_user" }, params),
        );
      case "revive": {
        this.assertBeeNotFenced("revive", this.param(params, "beeId"));
        const bee = this.mustStore().getBee(this.param(params, "beeId"));
        const account = bee?.account ? this.mustStore().getAccount(bee.account) : null;
        if (account?.source === "leased" && knownAccountLease(account)?.revokedAt != null) {
          const readiness = this.mustAccounts().credentialReadiness(account);
          if (!readiness.ready) throw new RpcError(readiness.code, readiness.message, { account: account.id });
        }
        return this.withIdempotency(verb, params, () =>
          this.rpcEnqueue(
            "revive",
            this.param(params, "beeId"),
            params.args === undefined ? {} : { args: this.argsParam(params, "revive", true) },
            params,
          ),
        );
      }
      case "bee.setArgs":
        return this.withIdempotency(verb, params, () => this.rpcSetArgs(params));
      case "bee.setEnv":
        return this.withIdempotency(verb, params, () => this.rpcSetEnv(params));
      case "bee.reconfigure":
        // Observation drain must commit outside the idempotency transaction:
        // a refusal must not roll back facts already consumed from the driver.
      {
        const attestation = this.claudeConnectorsAttestationParam(params, "bee.reconfigure", conn);
        if (attestation === undefined) return this.rpcBeeReconfigure(params, conn);
        const beeId = this.requireBee(params);
        return this.inClaudeConnectorsOrder(beeId, async () => {
          const key = this.idempotencyKeyOf(params);
          if (!attestation || (key != null && this.mustStore().lookupRpcResult(key))) return this.rpcBeeReconfigure(params, conn);
          const before = this.claudeConnectorsAttestable(beeId);
          await this.verifyClaudeLoginOf(before.account);
          const after = this.claudeConnectorsAttestable(beeId);
          if (after.account !== before.account || after.handoffs !== before.handoffs) {
            throw new RpcError("handoff_in_progress", `bee ${beeId} changed account or handoff while its login was verified; re-attest`);
          }
          return this.rpcBeeReconfigure(params, conn);
        });
      }
      case "cell.capture":
        return this.withIdempotency(verb, params, () => this.rpcCellCapture(params));
      case "cell.remove":
        return this.withIdempotency(verb, params, () => this.rpcCellRemove(params));
      case "bee.move":
        return this.rpcBeeMove(params);
      case "bee.move.get":
        return this.rpcBeeMoveGet(params);
      case "bee.handoff":
        // Observation drain must commit outside the admission transaction: a
        // refusal must not roll back facts already consumed from the driver.
        this.core?.observe();
      {
        this.claudeConnectorsAttestationParam(params, "bee.handoff", conn);
        const handoffBee = typeof params.beeId === "string" ? params.beeId : null;
        if (handoffBee === null || !this.claudeConnectorsChanges.has(handoffBee)) return this.releasingRefusedClaim(() => this.rpcBeeHandoffWithAdmission(params));
        return this.inClaudeConnectorsOrder(handoffBee, async () => this.releasingRefusedClaim(() => this.rpcBeeHandoffWithAdmission(params)));
      }
      case "bee.handoff.get":
        return this.rpcBeeHandoffGet(params);
      case "action.enqueue":
        return this.rpcActionEnqueue(params);
      case "action.get":
        return this.rpcActionGet(params);
      case "action.list":
        return this.rpcActionList(params);
      case "action.definitions":
        return { definitions: [...BUILTIN_ACTION_DEFINITIONS] } satisfies ActionDefinitionsResult;
      case "action.cancel":
        return this.withIdempotency(verb, params, () => this.rpcActionCancel(params));
      case "action.reorder":
        return this.withIdempotency(verb, params, () => this.rpcActionReorder(params));
      case "action.retry":
        return this.withIdempotency(verb, params, () => this.rpcActionRetry(params));
      case "action.complete":
        return this.withIdempotency(verb, params, () => this.rpcActionComplete(params));
      case "action.queue.get":
        return { queue: this.actionQueueView(this.mustStore(), this.requireBee(params)) } satisfies ActionQueueGetResult;
      case "action.queue.pause":
        return this.withIdempotency(verb, params, () => this.rpcActionQueueControl(params, "pause"));
      case "action.queue.resume":
        return this.withIdempotency(verb, params, () => this.rpcActionQueueControl(params, "resume"));
      case "action.report":
        // Not under withIdempotency: a refused report audits its rejection in
        // its own transaction (the wrapper's rollback would drop it), and the
        // report path is idempotent per attempt by construction. A caller key
        // still replays the recorded result (rpc_idempotency, outside any tx).
        return this.rpcActionReportIdempotent(params);
      case "action.claim":
        return this.rpcActionClaim(params);
      case "cell.execSecret":
        return this.rpcCellExecSecret(params, conn);
      case "cell.execSecret.cancel": {
        if (Object.keys(params).some(key => !["beeId", "cellId", "executionId", "nodeId"].includes(key)) || params.nodeId !== conn.secretExecutionNodeId
          || [params.beeId, params.cellId, params.executionId, params.nodeId].some(value => typeof value !== "string" || !/^[A-Za-z0-9_.:-]{1,256}$/.test(value))) throw new RpcError("invalid_request", "secret_execution_invalid");
        const cell = this.mustStore().getCell(params.cellId as string);
        if (!cell || cell.sourceBeeId !== params.beeId) throw new RpcError("invalid_request", "secret_execution_refused");
        const execution = this.secretExecutions.get(params.executionId as string);
        if (execution && (execution.beeId !== params.beeId || execution.cellId !== params.cellId || execution.nodeId !== params.nodeId)) throw new RpcError("invalid_request", "secret_execution_invalid");
        const prior = this.mustStore().getCellOpByKey(params.executionId as string);
        if (prior && prior.cellId !== params.cellId) throw new RpcError("idempotency_conflict", "secret_execution_invalid");
        if (!prior) {
          const op = this.mustStore().putCellOp({ cellId: cell.id, kind: "exec", idempotencyKey: params.executionId as string, requestHash: hashCellOpRequest({ secretCancellation: params }), argv: [] });
          this.mustStore().updateCellOp(op.id, { status: "failed", failure: "secret_execution_revoked" });
        }
        execution?.controller.abort();
        return { cancelled: execution !== undefined || !prior || prior.failure === "secret_execution_revoked" };
      }
      case "cell.exec":
        return this.rpcCellExec(params);
      case "cell.retained.remove":
        return this.rpcCellRetainedRemove(params);
      case "cell.gc":
        return this.rpcCellGc(params);
      case "cell.evict":
        return this.withAsyncIdempotency(verb, params, () => this.rpcCellEvict(params));
      case "cell.park":
        return this.rpcCellPark(verb, params);
      case "cell.keep.remove":
        return this.rpcCellKeepRemove(params);
      case "cell.work.verify":
        return params.all === true ? this.rpcCellWorkVerifyAll() : this.rpcCellWorkVerify(params);
      case "cell.work.rewrite":
        return this.rpcCellWorkRewrite(params);
      case "cell.spawnTimes":
        return this.rpcCellSpawnTimes(params);
      case "bee.rename":
        return this.withIdempotency(verb, params, () => this.rpcRename(params));
      case "bee.tag":
        this.assertApiaryTagWriter(verb, params);
        return this.withIdempotency(verb, params, () => this.rpcTag(params));
      case "bee.reconnectTools":
        return this.rpcReconnectTools(params);
      case "bee.reconnectTools.get": {
        const beeId = this.requireBee(params);
        const command = this.mustStore().getCommand(this.numberParam(params, "commandId"));
        if (!command || command.beeId !== beeId || command.verb !== "reconnect_tools") throw new RpcError("reconnect_not_found", "Reconnect command not found for this bee");
        return reconnectToolsResult(command);
      }
      case "bee.interrupt":
        return this.withIdempotency(verb, params, () => this.rpcInterrupt(params));
      case "thread.capabilities":
        return { operations: ["fork", "handoff"], executors: [{ harness: "codex", substrate: "hsr", ownership: "local", instructionCompaction: true }], transcript: "codex.rollout.jsonl" };
      case "thread.fork":
      case "thread.handoff":
        return this.rpcThreadOperationWithAdmission(verb === "thread.fork" ? "fork" : "handoff", params);
      case "thread.operation.get":
        return { operation: threadOperationView(this.requireThreadOperation(params)) };
      case "thread.operation.retry":
        for (const key of Object.keys(params)) if (!["operationId", "idempotencyKey"].includes(key)) throw new RpcError("thread_unsupported", `Retry does not accept '${key}'`);
        if (!this.idempotencyKeyOf(params)) throw new RpcError("invalid_request", "Retry requires its own idempotencyKey");
        return this.withIdempotency(verb, params, () => ({ operation: threadOperationView(this.mustStore().retryThreadOperation(this.requireThreadOperation(params).id)) }));
      case "thread.transcript": {
        const row = this.requireThreadOperation(params);
        if (!row.transcriptReady) throw new RpcError("thread_not_ready", "Inherited transcript is not ready; watch thread_operation.put");
        const offset = params.offset ?? 0;
        const limit = params.limitBytes ?? 262144;
        if (typeof offset !== "number" || !Number.isSafeInteger(offset) || offset < 0 || offset > row.source.bytes || typeof limit !== "number" || !Number.isSafeInteger(limit) || limit < 1 || limit > 1048576) throw new RpcError("invalid_request", "Invalid transcript byte window");
        return readThreadHistory(row, offset, limit).catch(error => { throw new RpcError("thread_history_unavailable", error instanceof Error ? error.message : String(error)); });
      }
      case "bee.fork":
        return this.releasingRefusedClaim(() => this.rpcForkWithAdmission(params));
      case "bee.children":
        return this.rpcChildren(params);
      case "bee.tell":
        return this.rpcHumanOutput("bee.tell", params, conn);
      case "bee.react":
        return this.rpcHumanOutput("bee.react", params, conn);
      case "bee.setHumanOutputMode":
        return this.rpcHumanOutput("bee.setHumanOutputMode", params, conn);
      case "question.ask":
        return this.withIdempotency(verb, params, () => this.rpcQuestionAsk(params));
      case "question.answer":
        return this.withIdempotency(verb, params, () => this.rpcQuestionAnswer(params));
      case "question.dismiss":
        return this.rpcQuestionDismiss(params);
      case "question.withdraw":
        return this.rpcQuestionWithdraw(params, conn);
      case "question.list":
        return this.rpcQuestionList(params);
      case "seal.create":
        return this.withIdempotency(verb, params, () => this.rpcSealCreate(params));
      case "seal.list":
        return this.rpcSealList(params);
      case "seal.get":
        return { seal: this.mustStore().mustGetSeal(this.param(params, "sealId")) } satisfies SealGetResult;
      case "task.add":
        return this.withIdempotency(verb, params, () => this.rpcTaskAdd(params));
      case "task.list":
        return this.rpcTaskList(params);
      case "task.get":
        return this.rpcTaskGet(params);
      case "task.transition":
        return this.withIdempotency(verb, params, () => this.rpcTaskTransition(params));
      case "task.claim":
        return this.withIdempotency(verb, params, () => this.rpcTaskClaim(params));
      case "task.move":
        return this.withIdempotency(verb, params, () => this.rpcTaskMove(params));
      case "task.edit":
        return this.withIdempotency(verb, params, () => this.rpcTaskEdit(params));
      case "task.lists":
        return { lists: this.mustStore().listTaskLists() } satisfies TaskListsResult;
      case "task.supply.get":
        return this.rpcTaskSupplyGet(params);
      case "task.supply.set":
        return this.withIdempotency(verb, params, () => this.rpcTaskSupplySet(params));
      case "archive":
        this.assertNotChampionIncarnation(verb, this.param(params, "beeId"));
        return this.withIdempotency(verb, params, () => {
          const result = this.rpcEnqueue("archive", this.param(params, "beeId"), {}, params);
          for (const execution of this.secretExecutions.values()) if (execution.beeId === params.beeId) execution.controller.abort();
          return result;
        });
      case "unarchive":
        return this.withIdempotency(verb, params, () =>
          this.rpcEnqueue("unarchive", this.param(params, "beeId"), {}, params),
        );
      case "delete":
        this.assertNotChampionIncarnation(verb, this.param(params, "beeId"));
        return this.withIdempotency(verb, params, () =>
          this.rpcEnqueue("delete", this.param(params, "beeId"), {}, params),
        );
      case "view":
        return this.viewWithFreshClaudeEvidence(this.param(params, "beeId"));
      case "list":
        if (conn.confinement === "confined") {
          const owner = peerOwner(conn);
          if (!owner) throw new RpcError("confined_peer_refused", "Confined caller has no owning bee");
          const own = this.viewOf(this.mustStore(), owner.beeId);
          return {views: [own]};
        }
        return this.rpcList(params);
      case "mailbox":
        return this.rpcMailbox(params);
      case "mail.ack":
        return this.rpcMailAck(params);
      case "mail.history":
        return this.rpcMailHistory(params);
      case "mail.pending":
        return this.rpcMailPending(params);
      case "commands":
        return { commands: this.mustStore().listCommands({ beeId: this.requireBee(params) }) };
      case "audit.tail":
        return this.rpcAuditTail(params);
      case "transcript.segments":
        return this.rpcTranscriptSegments(params);
      case "champion.list":
        return { champions: this.mustStore().listChampions() } satisfies ChampionListResult;
      case "champion.get":
        return this.rpcChampionGet(params);
      case "champion.put":
        return this.withIdempotency(verb, params, () => this.rpcChampionPut(params));
      case "champion.start":
        return this.rpcChampionStart(params);
      case "champion.archive":
        return this.withIdempotency(verb, params, () => this.rpcChampionArchive(params));
      case "champion.delete":
        return this.withIdempotency(verb, params, () => this.rpcChampionDelete(params));
      case "champion.fence":
        return this.withIdempotency(verb, params, () => this.rpcChampionFence(params));
      case "champion.export":
        return this.rpcChampionExport(params);
      case "bee.import":
        return this.rpcBeeImport(params);
      case "bee.fence":
        return this.withIdempotency(verb, params, () => this.rpcBeeFence(params));
      case "bee.resumeBundles": {
        const beeId = this.requireBee(params);
        const store = this.mustStore();
        return { beeId, epoch: store.beeEpoch(beeId), bundles: store.listBeeResumeBundles(beeId, { limit: 100 }) } satisfies BeeResumeBundlesResult;
      }
      case "deployInfo":
        return this.rpcDeployInfo();
      case "store.backup":
        return this.mustStore().backupOnline(JSON.stringify(BUILD_IDENTITY), {
          verify: (path) => verifyStoreBackupOffLoop(path),
          blocking: (reason) => this.log(`store.backup.blocking ${reason}`),
        }).then((published) => {
          this.logBackupRetention(published.retention);
          return published;
        });
      case "runtime.status":
        return this.runtimeUpdate().status();
      case "runtime.install":
        return this.withAsyncIdempotency(verb, params, () => this.runtimeUpdate().install(params, this.runtimePrincipal(conn)));
      case "runtime.prune":
        return this.withAsyncIdempotency(verb, params, () => this.runtimeUpdate().prune(params, this.runtimePrincipal(conn)));
      case "runtime.activate":
        return this.withAsyncIdempotency(verb, params, () => this.runtimeUpdate().activate(params, this.runtimePrincipal(conn)));
      case "runtime.probe":
        return this.withAsyncIdempotency(verb, params, () => this.rpcRuntimeProbe());
      case "doctor.integrity": {
        if (this.integrityCheck) return this.integrityCheck;
        if (Date.now() - this.integrityCheckAt < 60_000) throw new RpcError("doctor_cooldown", "Integrity check requires a sixty-second interval between runs");
        this.integrityCheckAt = Date.now();
        const pending: Promise<{ ok: boolean; results: string[]; durationMs: number }> = new Promise((resolve, reject) => setImmediate(() => {
          const started = performance.now();
          try { resolve({ ...this.mustStore().quickCheck(), durationMs: performance.now() - started }); }
          catch (error) { reject(error); }
        }));
        this.integrityCheck = pending.finally(() => { this.integrityCheckAt = Date.now(); this.integrityCheck = null; });
        return this.integrityCheck;
      }
      case "node.harnesses":
        return this.rpcNodeHarnesses();
      case "health":
        return this.rpcHealth(params);
      case "template.list":
        return this.rpcTemplateList(params);
      case "template.get":
        return { template: this.requireTemplate(params) } satisfies TemplateGetResult;
      case "template.put":
        return this.withIdempotency(verb, params, () => this.rpcTemplatePut(params));
      case "template.delete":
        this.assertTemplateUnbound(this.param(params, "id"));
        return this.withIdempotency(
          verb,
          params,
          () => ({ template: this.mustStore().deleteTemplate(this.param(params, "id")) }) satisfies TemplateDeleteResult,
        );
      case "template.export": {
        const doc = exportTemplate(this.requireTemplate(params));
        return { package: doc, text: serializePackage(doc) } satisfies TemplateExportResult;
      }
      case "template.import":
        return this.withIdempotency(verb, params, () => {
          const res = importTemplate(this.mustStore(), params.package, this.importOptions(params));
          return { template: res.row, outcome: res.outcome } satisfies TemplateImportResult;
        });
      case "packages.importLocalConfig":
        return this.withIdempotency(verb, params, () => this.rpcImportLocalConfig(params));
      case "mirror.local.snapshot":
      case "snapshot": {
        const includeHomes = verb === "mirror.local.snapshot" && conn.operatorLocalHomes === true;
        const snap = this.snapshot(includeHomes, snapshotLifecycle(verb, params));
        conn.alignWatch(snap.seq, includeHomes);
        return snap;
      }
      case "mirror.local.watch":
      case "watch": {
        const includeHomes = verb === "mirror.local.watch" && conn.operatorLocalHomes === true;
        const snap = this.snapshot(includeHomes, snapshotLifecycle(verb, params));
        conn.subscribeWatch(snap.seq, includeHomes);
        return snap;
      }
      default: {
        throw new RpcError("invalid_request", `unhandled verb: ${String(verb)}`);
      }
    }
  }

  /** `args` param: string[] (spawn), or string[] | null when `nullable` (setArgs/revive: null clears). */
  private argsParam(params: Record<string, unknown>, verb: string, nullable: boolean): string[] | null {
    const v = params.args;
    if (v === null && nullable) return null;
    if (!Array.isArray(v) || v.some((a) => typeof a !== "string")) {
      throw new RpcError("invalid_request", `${verb}: args must be an array of strings${nullable ? " (or null to clear)" : ""}`);
    }
    return v as string[];
  }

  private runtimeService: RuntimeUpdateService | null = null;

  private runtimeUpdate(): RuntimeUpdateService {
    return this.runtimeService ??= new RuntimeUpdateService({
      dataDir: this.cfg.dataDir,
      store: () => this.mustStore(),
      log: (line) => this.log(line),
      liveRuntimes: () => this.liveRuntimeCensus(),
      serviceUnit: () => this.ownServiceUnit(),
      restartService: (unit) => restartServiceUnit(process.platform, unit.label, { uid: process.getuid?.() ?? 0, exec: (cmd, args) => new Promise((resolveExec) => {
        execFile(cmd, args, { timeout: 15_000 }, (error, stdout, stderr) => resolveExec({ code: error == null ? 0 : typeof error.code === "number" ? error.code : 1, stdout: String(stdout), stderr: String(stderr) }));
      }) }),
    });
  }

  private liveRuntimeCensus(): Array<RuntimeHandoverRuntime & { degraded: boolean }> {
    const store = this.mustStore();
    const census: Array<RuntimeHandoverRuntime & { degraded: boolean }> = [];
    for (const bee of store.listBees()) {
      if (bee.lifecycle === "deleted") continue;
      const rt = store.currentRuntime(bee.id);
      if (!rt || rt.state === "stopped" || rt.pid == null || rt.pidStartedAt == null) continue;
      const binding = store.runtimeProcessIdentity(bee.id, rt.generation);
      census.push({ beeId: bee.id, generation: rt.generation, pid: rt.pid, pidStartedAt: rt.pidStartedAt, birth: binding.kind === "bound" ? binding.identity.birth : null, state: rt.state, substrate: bee.substrate, degraded: this.driver?.isDegraded(bee.id, rt.generation) ?? false });
    }
    return census;
  }

  private ownServiceUnit(): RuntimeServiceUnit | null {
    if (process.platform !== "linux" && process.platform !== "darwin") return null;
    const platform = process.platform === "darwin" ? "launchd" as const : "systemd" as const;
    const label = process.env.HIVE_V2_SERVICE_LABEL ?? "dev.honeybee.hive.v2";
    let path: string;
    try { path = join(serviceDirectory(process.platform, process.env), `${label}.${platform === "launchd" ? "plist" : "service"}`); } catch { return null; }
    let contents: string;
    try { contents = readFileSync(path, "utf8"); } catch { return null; }
    const unitDataDir = serviceFileDataDir(contents);
    if (unitDataDir === null || !samePath(unitDataDir, this.cfg.dataDir)) return null;
    return { platform, label, path };
  }

  private recordHandoverAtBoot(store: CoreStore, driver: RuntimeHost): void {
    const root = this.runtimeUpdate().root;
    void takeRollbackRecord(root).then((rollback) => {
      if (!rollback) return;
      const sha = rollback.previous ?? BUILD_IDENTITY.sourceRevision ?? "unknown";
      store.appendRuntimeJournal({ event: "rollback", sha, by: "launcher", detail: { reason: rollback.reason, candidate: rollback.candidate, previous: rollback.previous, attempts: rollback.attempts, at: rollback.at } });
      this.log(`boot.rollback reason=${rollback.reason} candidate=${rollback.candidate ?? "-"} previous=${rollback.previous ?? "-"} attempts=${rollback.attempts ?? "-"}`);
    }).catch((error) => this.log(`boot.rollback_record_failed error=${JSON.stringify(error instanceof Error ? error.message : String(error))}`));
    const handover = store.handover();
    if (!handover || handover.result !== null) return;
    const missing: RuntimeHandoverMissing[] = [];
    let adopted = 0, degraded = 0;
    for (const expected of handover.runtimes) {
      const bee = store.getBee(expected.beeId);
      if (!bee || bee.lifecycle === "deleted") { missing.push({ beeId: expected.beeId, generation: expected.generation, state: null, reason: "deleted" }); continue; }
      const rt = store.currentRuntime(expected.beeId);
      if (!rt || rt.generation !== expected.generation) { missing.push({ beeId: expected.beeId, generation: expected.generation, state: rt?.state ?? null, reason: "generation_moved" }); continue; }
      if (rt.state === "stopped") { missing.push({ beeId: expected.beeId, generation: expected.generation, state: rt.state, reason: "stopped" }); continue; }
      if (!driver.hasProcess(expected.beeId, expected.generation)) { missing.push({ beeId: expected.beeId, generation: expected.generation, state: rt.state, reason: "not_adopted" }); continue; }
      adopted += 1;
      if (driver.isDegraded(expected.beeId, expected.generation)) degraded += 1;
    }
    const runningSha = BUILD_IDENTITY.sourceRevision;
    const result = { at: Date.now(), bootPid: process.pid, runningSha, expected: handover.runtimes.length, adopted, degraded, missing, reverted: runningSha !== handover.toSha };
    store.setHandover({ ...handover, result });
    this.log(`boot.handover adopted=${adopted} expected=${handover.runtimes.length} degraded=${degraded} missing=${missing.length} from=${handover.fromSha ?? "-"} to=${handover.toSha} running=${runningSha ?? "-"} reverted=${result.reverted}${missing.length ? ` detail=${JSON.stringify(missing)}` : ""}`);
  }

  private async rpcRuntimeProbe(): Promise<RuntimeProbeResult> {
    const store = this.mustStore();
    const handover = store.handover();
    let summary: RuntimeProbeResult["handover"] = null;
    if (handover) {
      if (handover.result === null) throw runtimeRefused("handover_pending", `runtime/current was retargeted to ${handover.toSha} by pid ${handover.fromPid}; the successor has not booted`, { toSha: handover.toSha, fromPid: handover.fromPid, at: handover.at });
      const { result } = handover;
      summary = { toSha: handover.toSha, runningSha: result.runningSha, expected: result.expected, adopted: result.adopted, degraded: result.degraded, missing: result.missing };
      if (result.reverted) throw runtimeRefused("activation_reverted", `activation to ${handover.toSha} did not take; this daemon runs ${result.runningSha ?? "unknown"}`, { ...summary, journal: store.runtimeJournal(5) });
      if (result.adopted < result.expected || result.degraded > 0) throw runtimeRefused("handover_incomplete", `adopted ${result.adopted} of ${result.expected} runtimes from the census (${result.degraded} degraded)`, summary);
    }
    const canary = await this.runCanary();
    const degraded = this.liveRuntimeCensus().filter((runtime) => runtime.degraded).length;
    this.log(`runtime.probe handover=${summary ? `${summary.adopted}/${summary.expected}` : "none"} canary=${canary.beeId} idle_ms=${canary.idleAfterMs} deleted_ms=${canary.deletedAfterMs} degraded=${degraded}`);
    return { handover: summary, canary, degraded };
  }

  private probeOrigin(): string {
    const origin = join(this.cfg.dataDir, "probe", "origin");
    if (!existsSync(join(origin, ".git"))) {
      mkdirSync(origin, { recursive: true });
      const env = { ...hostGitEnv(), GIT_AUTHOR_NAME: "hived", GIT_AUTHOR_EMAIL: "hived@localhost", GIT_COMMITTER_NAME: "hived", GIT_COMMITTER_EMAIL: "hived@localhost" };
      execFileSync("git", ["init", "-q", "-b", "main", origin], { env, stdio: "ignore", timeout: 10_000 });
      writeFileSync(join(origin, "README"), "runtime.probe canary origin\n");
      execFileSync("git", ["-C", origin, "add", "README"], { env, stdio: "ignore", timeout: 10_000 });
      execFileSync("git", ["-C", origin, "-c", "commit.gpgsign=false", "commit", "-q", "-m", "runtime.probe canary"], { env, stdio: "ignore", timeout: 10_000 });
    }
    return origin;
  }

  private async runCanary(): Promise<RuntimeProbeResult["canary"]> {
    const store = this.mustStore();
    const started = Date.now();
    const settle = async (deadlineMs: number, ready: () => boolean): Promise<boolean> => {
      const deadline = Date.now() + deadlineMs;
      while (Date.now() < deadline) {
        if (ready()) return true;
        await new Promise<void>((resolveWait) => setTimeout(resolveWait, 50));
      }
      return ready();
    };
    const spawned = await this.rpcSpawnWithAccount({ name: `probe-${started.toString(36)}`, agent: RUNTIME_PROBE_AGENT, substrate: "cell", cell: { originRepo: this.probeOrigin() }, tags: ["runtime.probe"] });
    const beeId = spawned.beeId;
    const cell = store.getBee(beeId)?.cwd ?? "";
    this.requestTick();
    const idle = await settle(RUNTIME_PROBE_IDLE_MS, () => store.currentRuntime(beeId)?.state === "idle");
    const idleAfterMs = Date.now() - started;
    if (!idle) {
      const rt = store.currentRuntime(beeId);
      const flags = store.activeFlags(beeId).map((flag) => renderFlagDetail(flag.detail));
      this.rpcEnqueue("delete", beeId, {}, {});
      this.requestTick();
      throw runtimeRefused("canary_failed", `canary bee ${beeId} did not reach idle within ${RUNTIME_PROBE_IDLE_MS} ms (state ${rt?.state ?? "none"})`, { beeId, cell, state: rt?.state ?? null, exitCause: rt?.exitCause ?? null, flags });
    }
    const deleting = Date.now();
    this.rpcEnqueue("delete", beeId, {}, {});
    this.requestTick();
    const deleted = await settle(RUNTIME_PROBE_DELETE_MS, () => { const bee = store.getBee(beeId); return !bee || bee.lifecycle === "deleted"; });
    if (!deleted) throw runtimeRefused("canary_failed", `canary bee ${beeId} was not deleted within ${RUNTIME_PROBE_DELETE_MS} ms`, { beeId, cell, lifecycle: store.getBee(beeId)?.lifecycle ?? null });
    return { beeId, cell, idleAfterMs, deletedAfterMs: Date.now() - deleting };
  }

  private runtimePrincipal(conn: RpcConn): string {
    return conn.localPeer ? `${conn.localPeer.uid}:${conn.localPeer.pid}` : "-";
  }

  private rpcSetArgs(params: Record<string, unknown>): SetArgsResult {
    const beeId = this.requireBee(params);
    const args = this.argsParam(params, "bee.setArgs", true);
    const res = this.mustStore().updateBeeArgs(beeId, args);
    this.log(`bee.setArgs bee=${beeId} applied=${res.applied} args=${JSON.stringify(args)}`);
    return { bee: toPublicBee(res.bee), applied: res.applied };
  }

  private rpcSetEnv(params: Record<string, unknown>): SetEnvResult {
    for (const key of Object.keys(params)) if (!["beeId", "set", "idempotencyKey"].includes(key)) throw new RpcError("invalid_request", `bee.setEnv does not accept '${key}'`);
    const beeId = this.requireBee(params);
    if (params.set === undefined) throw new RpcError("invalid_request", "bee.setEnv: set must be a non-empty object of environment variables");
    const res = this.mustStore().setBeeEnv(beeId, this.envSetParam(params, "bee.setEnv", beeId)!);
    return { bee: toPublicBee(res.bee), applied: res.applied };
  }

  private envSetParam(params: Record<string, unknown>, verb: string, beeId: string): Record<string, string> | undefined {
    const set = params.set;
    if (set === undefined) return undefined;
    if (set === null || typeof set !== "object" || Array.isArray(set) || Object.keys(set).length === 0) throw new RpcError("invalid_request", `${verb}: set must be a non-empty object of environment variables`);
    for (const [name, value] of Object.entries(set)) {
      if (!ENV_NAME.test(name)) throw new RpcError("invalid_request", `${verb}: ${JSON.stringify(name)} is not an environment variable name`);
      if (value !== null && typeof value !== "string") throw new RpcError("invalid_request", `${verb}: ${name} must be a string, or null to remove it`);
    }
    const env: Record<string, string> = { ...this.mustStore().getBee(beeId)!.env };
    for (const [name, value] of Object.entries(set as Record<string, string | null>)) {
      if (value === null) delete env[name];
      else env[name] = value;
    }
    this.log(`${verb} bee=${beeId} env.keys=${JSON.stringify(Object.keys(set).sort())}`);
    return env;
  }

  private requireBee(params: Record<string, unknown>): string {
    const beeId = this.param(params, "beeId");
    if (!this.mustStore().getBee(beeId)) throw new RpcError("bee_not_found", `bee not found: ${beeId}`);
    return beeId;
  }

  /** The optional caller-supplied idempotency key (spec 06 §4.2 one-key rule). */
  private idempotencyKeyOf(params: Record<string, unknown>): string | null {
    const key = params.idempotencyKey;
    if (key === undefined || key === null) return null;
    if (typeof key !== "string" || key.length === 0) {
      throw new RpcError("invalid_request", "idempotencyKey must be a non-empty string when given");
    }
    return key;
  }

  /**
   * One-key idempotency around a mutation verb (spec 06 §4.2). With a key:
   * the whole mutation — dedup lookup, the mutation itself, and the result
   * record — runs in ONE store transaction, so a replayed key always answers
   * with the ORIGINAL recorded result (`deduped: true`; command-backed
   * results also carry the command's CURRENT status, so replay after settle
   * returns the settled outcome). A failed mutation records nothing: the
   * caller may retry with the same key. Keyless calls are untouched.
   */
  private phoneOriginOf(params: Record<string, unknown>): PhoneOriginRequest | undefined {
    return (params as Record<PropertyKey, unknown>)[PHONE_CONTEXT] as PhoneOriginRequest | undefined;
  }

  private phoneRequestBinding(params: Record<string, unknown>): { lane: string; digest: string } {
    const lane = String((params as Record<PropertyKey, unknown>)[PHONE_LANE] ?? "legacy");
    if (lane === "legacy") return { lane, digest: canonicalDigest(JSON.parse(JSON.stringify(typeof params.automationKind !== "string" ? { lane } : { lane, automationKind: params.automationKind, automationRef: typeof params.automationRef === "string" ? params.automationRef : null, automationReference: (params as Record<PropertyKey,unknown>)[AUTOMATION_REFERENCE] ?? null }))) };
    return { lane, digest: (params as Record<PropertyKey, unknown>)[PHONE_DIGEST] as string ?? canonicalDigest(JSON.parse(JSON.stringify({ params, lane, phoneOrigin: this.phoneOriginOf(params) ?? null, carrierDigest: (params as Record<PropertyKey, unknown>)[PHONE_CARRIER_DIGEST] ?? null }))) };
  }

  private checkPhoneRequestBinding(verb: string, params: Record<string, unknown>): void {
    const key = this.idempotencyKeyOf(params);
    if (key && (verb === "send" || verb === "spawn")) {
      const binding = this.phoneRequestBinding(params);
      this.mustStore().checkPhoneBinding(key, verb, binding.lane, binding.digest);
    }
  }

  private phoneSendOptions(params: Record<string, unknown>): { phone?: { origin: PhoneOriginRequest; key: string } } {
    const origin = this.phoneOriginOf(params);
    return origin ? { phone: { origin, key: this.idempotencyKeyOf(params)! } } : {};
  }

  private withIdempotency<T extends object>(
    verb: RpcVerb,
    params: Record<string, unknown>,
    fn: () => T,
  ): T | (T & { deduped: true; status?: CommandRow["status"] }) {
    const key = this.idempotencyKeyOf(params);
    if (key == null) return fn();
    const store = this.mustStore();
    if (this.effectInFlight?.has(key) && verb !== "spawn") throw new RpcError("idempotency_conflict", "Key belongs to an in-flight spawn");
    return store.transact(() => {
      this.checkPhoneRequestBinding(verb, params);
      const hit = store.lookupRpcResult(key);
      if (hit) {
        if (hit.verb !== verb) throw new RpcError("idempotency_conflict", `Key belongs to ${hit.verb}, not ${verb}`);
        this.log(`rpc.dedup verb=${verb} key=${key}`);
        const replay = { ...(hit.result as T), deduped: true as const };
        // Command-backed results carry the command's CURRENT status on
        // replay — except the cell verbs, whose `status` IS the report
        // (deleted|refused|absent, landed|conflict|…) and is never clobbered.
        if (hit.commandId != null && !OWN_STATUS_VERBS.has(verb)) {
          const cmd = store.getCommand(hit.commandId);
          if (cmd) return { ...replay, status: cmd.status };
        }
        return replay;
      }
      if (verb === "send" || verb === "spawn") {
        const binding = this.phoneRequestBinding(params);
        store.bindPhoneAdmission(key, verb, binding.lane, binding.digest);
      }
      const effect = fn();
      const messageId = (effect as { messageId?: number }).messageId;
      const input = typeof messageId === "number" ? store.phoneInput(messageId) : undefined;
      const operationOrigin = this.phoneOriginOf(params) && !input && typeof (effect as { beeId?: unknown }).beeId === "string" ? store.getBee((effect as { beeId: string }).beeId)?.phoneOperationOrigin : undefined;
      const boundEffect = (verb === "send" || verb === "spawn") ? { ...effect, requestBinding: { version: 1, verb, lane: this.phoneRequestBinding(params).lane, requestDigest: this.phoneRequestBinding(params).digest } } : effect;
      const result = input ? { ...boundEffect, phoneAdmission: { ownerStoreId: input.envelope.ownerStoreId, admissionId: input.envelope.admissionId, contentDigest: input.envelope.contentDigest, lane: input.envelope.lane } } : operationOrigin ? { ...boundEffect, phoneAdmission: { ownerStoreId: operationOrigin.ownerStoreId, admissionId: operationOrigin.admissionId, contentDigest: null, lane: operationOrigin.lane } } : boundEffect;
      const commandId = (result as { commandId?: unknown }).commandId;
      store.recordRpcResult(key, verb, typeof commandId === "number" ? commandId : null, publicBeeResult(result));
      return result;
    });
  }

  private lineageInspect(pid: number): ProcessInspection { return inspectProcess(pid); }
  private readonly confinedAdmission = new ConfinedAdmission();
  private admitConfined(verb: RpcVerb, params: Record<string, unknown>, conn: RpcConn): Record<string, unknown> {
    const store = this.mustStore();
    const owner = conn.ingress === "local_unix" ? peerOwner(conn) : null;
    const bee = owner ? store.getBee(owner.beeId) : null;
    const runtime = owner ? store.currentRuntime(owner.beeId) : null;
    if (!owner || !bee || bee.lifecycle !== "active" || !runtime || runtime.state === "stopped") throw new RpcError("confined_peer_refused", "Confined caller has no live owning bee");
    if (runtime.generation !== owner.generation || store.runtimeProcessIdentity(bee.id, runtime.generation).kind !== "bound") throw new RpcError("confined_peer_refused", "Confined caller generation is stale");
    return this.confinedAdmission.admit(verb, params, {
      beeId: bee.id, generation: runtime.generation, parentId: bee.parentExternal ? null : bee.parentId,
      canSend: target => { const parent = store.getBee(target); return !!parent && parent.agent !== INBOX_AGENT; },
    });
  }

  private observeCellRuntimeNamespace(beeId: string, pid: number | null): void {
    if (this.stopping || !this.store || process.platform !== "linux") return;
    let sandboxed = true;
    let generation: number | null = null;
    try {
      const bee = this.store.getBee(beeId);
      if (bee?.substrate !== "cell") { this.cellNamespaces.ended(beeId); return; }
      generation = this.store.currentRuntime(beeId)?.generation ?? null;
      const cell = bee.cellId ? this.store.getCell(bee.cellId) : null;
      if (!cell || cell.state === "removed") throw new Error("cell_unresolved");
      sandboxed = sandboxEnabled(this.cfg.nodeKind, cell.sandbox ?? this.cfg.cellSandbox);
    } catch { this.log("security.confinement cell_sandbox_unresolved assumed=sandboxed"); }
    try {
      if (sandboxed) this.cellNamespaces.observe(beeId, pid, generation);
      else this.cellNamespaces.forget(beeId);
    } catch { this.log("security.confinement cell_namespace_unrecorded"); }
  }

  private cellNamespacesChanged(): void {
    if (this.cellNamespaces.unisolated()) this.confinementReason("cell_userns_unisolated");
    else if (this.confinementReasons.delete("cell_userns_unisolated")) this.log(`security.confinement strict=${this.confinementReasons.size > 0} reasons=${[...this.confinementReasons].join(",")}`);
  }

  private cellRuntimeHostPid(beeId: string): number | null {
    const generation = this.store?.currentRuntime(beeId)?.generation;
    return generation === undefined ? null : this.driver?.procOf(beeId, generation)?.pid ?? null;
  }

  private readonly cellNamespaces = new CellNamespaceWatch({
    probe: (pid, runnerHost) => {
      const options = {isSandboxWrapper: trustedSandboxWrapper(this.confinementBwrap.path)};
      return runnerHost ? runnerHostUserNamespace(pid, undefined, options) : runtimeUserNamespace(pid, undefined, options);
    },
    resolvePid: beeId => this.stopping ? null : this.cellRuntimeHostPid(beeId),
    live: beeId => this.stopping || !this.driver || this.driver.hasRetainedProcess(beeId),
    changed: () => this.cellNamespacesChanged(),
    log: line => this.log(line),
  });
  private readonly confinementReasons = new Set<string>();
  private confinementBwrap = {path: null as string | null, setuid: false};
  private confinementReason(reason: string): void {
    if (process.platform !== "linux" || this.confinementReasons.has(reason)) return;
    this.confinementReasons.add(reason);
    this.log(`security.confinement strict=true reasons=${[...this.confinementReasons].join(",")}`);
  }

  private authenticatedSpawnParams(params: Record<string, unknown>, conn: RpcConn): Record<string, unknown> {
    assertConfinedSpawn(params, conn);
    const store = this.mustStore();
    let callerBeeId = conn.authenticatedBeeId ?? null;
    const trustOff = !this.cfg.rpcLocalTrust.requireObservationCaller;
    const localLane = conn.localPeer != null && (conn.ingress === "local_unix" || conn.ingress === "node_relay");
    if (!callerBeeId && !conn.spawnServiceAuthority && conn.localPeer && localLane) {
      callerBeeId = peerOwner(conn)?.beeId ?? null;
    }
    const localService = localLane && (conn.ingress === "local_unix" || trustOff);
    if (!callerBeeId && !conn.spawnServiceAuthority && !localService) throw new RpcError("caller_not_trusted", "Spawn requires a verified direct local caller or registered service authority");
    if (callerBeeId && !store.getBee(callerBeeId)) throw new RpcError("bee_not_found", "Authenticated spawning bee does not exist");
    const key = this.idempotencyKeyOf(params);
    const prior = key === null ? null : store.lookupRpcResult(key);
    if (callerBeeId && prior) {
      const result = prior.result as { beeId?: string };
      const bee = result.beeId ? store.creationLineage(result.beeId) : null;
      if (prior.verb !== "spawn" || !bee || bee.parentExternal || bee.parentId !== callerBeeId) throw new RpcError("idempotency_conflict", "Spawn key belongs to a different parent");
    }
    const parentClaimsAllowed = conn.spawnServiceAuthority === true || (trustOff && localService && conn.confinement !== "confined");
    return { ...bindSpawnParent(params, callerBeeId, parentClaimsAllowed), spawnProvenance: {
      callerBeeId,
      authority: callerBeeId ? "bee" : conn.spawnServiceAuthority ? "registered_service" : "unattributed",
      peerPid: conn.localPeer?.pid ?? null,
    } };
  }

  private peerOwner(peer: NonNullable<RpcConn["localPeer"]>): PeerOwner | null {
    const store = this.mustStore();
    const owner = spawnCallerBee(peer, pid => store.runtimesByPid(pid).map(runtime => {
      const binding = store.runtimeProcessIdentity(runtime.beeId, runtime.generation);
      return { beeId: runtime.beeId, generation: runtime.generation, substrate: runtime.substrate, identity: binding.kind === "bound" ? binding.identity : null, pid: runtime.stopped ? null : pid };
    }), pid => this.lineageInspect(pid));
    return owner && { beeId: owner.beeId, generation: owner.generation, substrate: owner.substrate };
  }

  private rpcSpawnEffect(params: Record<string, unknown>): Promise<SpawnResult> {
    const key = this.idempotencyKeyOf(params);
    if (key === null) return this.rpcSpawnWithAccount(params);
    this.mustStore().transact(() => this.mustStore().lookupRpcResult(key));
    const binding = this.phoneRequestBinding(params);
    const { spawnProvenance, ...requestParams } = params;
    const fingerprint = binding.lane === "legacy" ? canonicalDigest(JSON.parse(JSON.stringify({ ...requestParams, spawnCallerBeeId: (spawnProvenance as { callerBeeId?: string } | undefined)?.callerBeeId ?? null }))) : binding.digest;
    const registry = this.effectInFlight ??= new Map();
    const existing = registry.get(key);
    if (existing) {
      if (existing.fingerprint !== fingerprint) throw new RpcError("idempotency_conflict", "In-flight spawn key has different arguments");
      return existing.promise.then((result: SpawnResult) => ({ ...result, deduped: true }));
    }
    const entry = { verb: "spawn" as const, fingerprint, promise: Promise.resolve().then(() => this.rpcSpawnWithAccount(params)) };
    registry.set(key, entry);
    entry.promise = entry.promise.finally(() => { if (registry.get(key) === entry) registry.delete(key); });
    return entry.promise;
  }

  private async rpcSpawnWithAccount(params: Record<string, unknown>, execution?: ExecutionRequest): Promise<SpawnResult> {
    const store = this.mustStore();
    const key = this.idempotencyKeyOf(params);
    // A replayed key answers from the record without paying a limits fetch.
    if (key != null && store.lookupRpcResult(key)) return this.withIdempotency("spawn", params, () => this.rpcSpawn(params, null));
    const rawAgent = this.param(params, "agent");
    if (this.isMailboxOnlyAgentToken(rawAgent)) {
      if (execution) throw new RpcError("rpc_execution_fence_unsupported", "Mailbox-only spawn has no agent-start handshake");
      return this.withIdempotency("spawn", params, () => this.rpcSpawnMailboxOnly(params));
    }
    const embedded = this.embeddedSpawnAccount(rawAgent, params.account !== undefined);
    const normalizedParams = embedded.agent === rawAgent ? params : { ...params, agent: embedded.agent };
    this.spawnTimings.carry(params, normalizedParams, spawnClock());
    const agent = embedded.agent;
    const request = embedded.account ?? this.accountParam(params);
    const claim = this.allocationClaimParam(normalizedParams);
    if (claim && request !== "auto") throw new RpcError("invalid_request", "allocationClaim requires account:auto");
    if (request === "auto" && this.accounts && !claim && this.accounts.allocationMode() === "shadow") {
      await this.accounts.ensureFreshAdmissionLimits(agent, { model: this.modelParamOf(normalizedParams, agent) });
    }
    if (execution) return store.admitFencedSpawn(execution, () => this.rpcSpawn(normalizedParams, request, execution));
    return this.withIdempotency("spawn", normalizedParams, () => this.rpcSpawn(normalizedParams, request));
  }

  private allocationContextParam(params: Record<string, unknown>): AccountAllocationContext | null {
    const value = params.allocationContext;
    if (value === undefined || value === null) return null;
    if (typeof value !== "object" || Array.isArray(value)) {
      throw new RpcError("invalid_request", "allocationContext must be an object");
    }
    const context = value as Record<string, unknown>;
    if (context.version !== 1 || typeof context.scope !== "string" || typeof context.revision !== "string"
      || typeof context.observedAt !== "number" || typeof context.complete !== "boolean" || !Array.isArray(context.accounts)) {
      throw new RpcError("invalid_request", "allocationContext must be a v1 scope/revision/observation with an accounts array");
    }
    const authorityRaw = context.authority;
    if (!authorityRaw || typeof authorityRaw !== "object" || Array.isArray(authorityRaw)) {
      throw new RpcError("invalid_request", "allocationContext.authority must be {node,epoch}");
    }
    const authorityValue = authorityRaw as Record<string, unknown>;
    if (typeof authorityValue.node !== "string" || authorityValue.node.length === 0 || authorityValue.node.length > 128
      || typeof authorityValue.epoch !== "string" || authorityValue.epoch.length === 0 || authorityValue.epoch.length > 128) {
      throw new RpcError("invalid_request", "allocationContext.authority must contain bounded node and epoch strings");
    }
    if (context.accounts.length > 256) throw new RpcError("invalid_request", "allocationContext accounts are bounded to 256 entries");
    const accounts = context.accounts.map((raw) => {
      if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new RpcError("invalid_request", "allocationContext.accounts entries must be objects");
      const fact = raw as Record<string, unknown>;
      if (typeof fact.account !== "string" || ![fact.active, fact.recent, fact.pending, fact.ongoingUnits].every((v) => typeof v === "number")) {
        throw new RpcError("invalid_request", "allocationContext account facts require account, active, recent, pending, and ongoingUnits");
      }
      if (fact.observedClaimIds !== undefined
        && (!Array.isArray(fact.observedClaimIds) || fact.observedClaimIds.length > 256
          || fact.observedClaimIds.some((id) => typeof id !== "string" || id.length === 0 || id.length > 128))) {
        throw new RpcError("invalid_request", "allocationContext observedClaimIds must contain at most 256 bounded claim ids");
      }
      return { account: fact.account, active: fact.active as number, recent: fact.recent as number,
        pending: fact.pending as number, ongoingUnits: fact.ongoingUnits as number,
        ...(fact.observedClaimIds !== undefined ? { observedClaimIds: [...fact.observedClaimIds as string[]] } : {}) };
    });
    return { version: 1, authority: { node: authorityValue.node, epoch: authorityValue.epoch },
      scope: context.scope, revision: context.revision, observedAt: context.observedAt,
      complete: context.complete, accounts };
  }

  private admissionTargetParam(params: Record<string, unknown>, where: string): AccountAdmissionClaim["target"] {
    const raw = params.target;
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
      throw new RpcError("invalid_request", `${where}: target {node,workId,expectedGeneration} is required`);
    }
    const target = raw as Record<string, unknown>;
    const node = this.param(target, "node");
    const workId = this.param(target, "workId");
    if (node.length > 128 || workId.length > 256) throw new RpcError("invalid_request", `${where}: target identity is too long`);
    this.assertPortableWorkId(workId, `${where}: target.workId`);
    if (!Number.isSafeInteger(target.expectedGeneration) || (target.expectedGeneration as number) < 0) {
      throw new RpcError("invalid_request", `${where}: target.expectedGeneration must be a non-negative integer`);
    }
    return { node, workId, expectedGeneration: target.expectedGeneration as number };
  }

  /** Work ids become filenames on a target daemon and must be one component. */
  private assertPortableWorkId(workId: string, where: string): void {
    if (workId === "." || workId === ".." || workId.includes("/") || workId.includes("\\") || workId.includes("\0")) {
      throw new RpcError("invalid_request", `${where} must be a path-safe identity`);
    }
  }

  private admissionAccountIdsParam(params: Record<string, unknown>, key: string): ReadonlySet<string> | undefined {
    const raw = params[key];
    if (raw === undefined || raw === null) return undefined;
    if (!Array.isArray(raw) || raw.length > 64 || raw.some((id) => typeof id !== "string" || id.length === 0 || id.length > 256)) {
      throw new RpcError("invalid_request", `${key} must contain at most 64 bounded account ids`);
    }
    if (new Set(raw).size !== raw.length) throw new RpcError("invalid_request", `${key} must not contain duplicates`);
    return new Set(raw as string[]);
  }

  private configuredAllocationIdentity(): { node: string; owner: AccountAllocationAuthority } {
    const node = this.cfg.accounts.allocationNodeId;
    const owner = this.cfg.accounts.allocationOwner;
    if (!node || !owner) {
      throw new RpcError("account_wait", "Account allocation identity is not configured");
    }
    return { node, owner };
  }

  private assertAllocationOwner(harness: string, operation: AccountAdmissionClaim["operation"]): AccountAllocationAuthority {
    const { node, owner } = this.configuredAllocationIdentity();
    if (node !== owner.node) this.ownerClaimRequired(harness, operation);
    return owner;
  }

  private rpcAccountActivity(params: Record<string, unknown>): AccountActivityResult {
    const harness = this.param(params, "harness");
    this.configuredAllocationIdentity();
    return this.mustAccounts().nodeActivity(harness);
  }

  private async rpcAccountAdmissionAcquireWithRefresh(params: Record<string, unknown>): Promise<AccountAdmissionAcquireResult> {
    const key = this.idempotencyKeyOf(params);
    if (!key) throw new RpcError("invalid_request", "account.admission.acquire: idempotencyKey is required");
    const harness = this.param(params, "harness");
    const operationValue = this.param(params, "operation");
    if (!["spawn", "swap", "fork", "handoff"].includes(operationValue)) {
      throw new RpcError("invalid_request", "account.admission.acquire: unsupported operation");
    }
    const operation = operationValue as AccountAdmissionClaim["operation"];
    if (this.mustAccounts().allocationMode() === "active") this.assertAllocationOwner(harness, operation);
    const store = this.mustStore();
    if (store.lookupRpcResult(key)) {
      return this.withIdempotency("account.admission.acquire", params, () => {
        throw new Error("unreachable admission replay");
      });
    }
    const model = params.model === undefined || params.model === null ? undefined : this.param(params, "model");
    const requestedExclusions = this.admissionAccountIdsParam(params, "excludeAccountIds");
    const sourceAccount = params.sourceAccount === undefined || params.sourceAccount === null
      ? null
      : this.param(params, "sourceAccount");
    const excludeAccountIds = operation === "swap" && sourceAccount && params.allowSourceAccount !== true
      ? new Set([...(requestedExclusions ?? []), sourceAccount])
      : requestedExclusions;
    const sourceRecovery = this.sourceQuotaRecoveryParam(params);
    await this.mustAccounts().ensureFreshAdmissionLimits(harness, { model, excludeAccountIds, minimumObservedAt: sourceRecovery?.observedAt, quotaResetAt: sourceRecovery?.resetsAt ?? undefined }, !!sourceRecovery);
    return this.withIdempotency("account.admission.acquire", params, () => this.rpcAccountAdmissionAcquire(params));
  }

  private rpcAccountAdmissionAcquire(params: Record<string, unknown>): AccountAdmissionAcquireResult {
    const key = this.idempotencyKeyOf(params)!;
    const harness = this.param(params, "harness");
    const operation = this.param(params, "operation");
    if (!["spawn", "swap", "fork", "handoff"].includes(operation)) {
      throw new RpcError("invalid_request", "account.admission.acquire: unsupported operation");
    }
    const onlyAccountIds = this.admissionAccountIdsParam(params, "onlyAccountIds");
    if (this.isAgyAgent(harness) && onlyAccountIds?.size !== 1) {
      throw new RpcError("agy_account_required", "account.admission.acquire: agy accounts are never chosen automatically; pass exactly one agy account in onlyAccountIds (the Project's or Champion's pinned account, or the one the person chose)", { harness, onlyAccountIds: onlyAccountIds ? [...onlyAccountIds] : null });
    }
    const target = this.admissionTargetParam(params, "account.admission.acquire");
    const context = this.allocationContextParam(params);
    if (!context) throw new RpcError("invalid_request", "account.admission.acquire: allocationContext is required");
    const sourceAccount = params.sourceAccount === undefined || params.sourceAccount === null
      ? null
      : this.param(params, "sourceAccount");
    const model = params.model === undefined || params.model === null ? undefined : this.param(params, "model");
    const authority = this.mustAccounts().allocationMode() === "active"
      ? this.assertAllocationOwner(harness, operation as AccountAdmissionClaim["operation"])
      : this.cfg.accounts.allocationOwner;
    const reservationId = randomUUID();
    const admission = this.mustAccounts().admitNewWork(harness, {
      operation: operation as AccountAdmissionClaim["operation"],
      requestKey: key,
      context,
      model,
      sourceAccount,
      allowSourceAccount: params.allowSourceAccount === true,
      sourceQuotaRecovery: this.sourceQuotaRecoveryParam(params),
      excludeRecentlyExhausted: params.allowSourceAccount === true,
      reconcileAfterGeneration: target.expectedGeneration,
      excludeAccountIds: this.admissionAccountIdsParam(params, "excludeAccountIds"),
      onlyAccountIds,
      reservationId,
      reservationMetadata: {
        authority: { version: 1, owner: authority, target, model: model ?? null },
        ...(params.allowSourceAccount === true && params.sourceQuotaRecovery !== undefined ? { sourceQuotaRecovery: this.sourceQuotaRecoveryParam(params) } : {}),
      },
    });
    if (!admission.ok) {
      throw new RpcError(admission.code, admission.message, { allocation: admission.receipt as unknown as Record<string, unknown> });
    }
    if (!admission.reservation) {
      return { authoritative: false, claim: null, allocation: admission.receipt };
    }
    const row = admission.reservation;
    const claim: AccountAdmissionClaim = {
      version: 1,
      id: row.id,
      scope: row.scope,
      account: row.account,
      operation: row.operation,
      units: row.units,
      model: model ?? null,
      sourceAccount: row.sourceAccount,
      ...(row.receipt.sourceQuotaRecovery !== undefined ? { sourceQuotaRecovery: this.sourceQuotaRecoveryParam({ sourceQuotaRecovery: row.receipt.sourceQuotaRecovery }) } : {}),
      createdAt: row.createdAt,
      expiresAt: row.expiresAt,
      authority: authority!,
      target,
      allocation: admission.receipt,
    };
    return { authoritative: true, claim, allocation: admission.receipt };
  }

  private accountAdmissionRow(claimId: string) {
    const row = this.mustStore().getAccountAdmission(claimId);
    if (!row) throw new RpcError("account_claim_not_found", `account admission claim not found: ${claimId}`);
    return row;
  }

  private assertAdmissionOwnerRow(row: ReturnType<HiveDaemon["accountAdmissionRow"]>): void {
    const account = this.mustStore().getAccount(row.account);
    if (!account) throw new RpcError("account_claim_refused", `account admission claim ${row.id} has no account`);
    const owner = this.assertAllocationOwner(account.harness, row.operation);
    const authority = row.receipt.authority as { version?: unknown; owner?: Partial<AccountAllocationAuthority> } | undefined;
    if (authority?.version !== 1 || authority.owner?.node !== owner.node || authority.owner?.epoch !== owner.epoch) {
      throw new RpcError("account_claim_refused", `account admission claim ${row.id} belongs to another allocator owner`);
    }
  }

  private rpcAccountAdmissionConfirm(params: Record<string, unknown>): AccountAdmissionConfirmResult {
    const claimId = this.param(params, "claimId");
    const rawTarget = params.target;
    if (!rawTarget || typeof rawTarget !== "object" || Array.isArray(rawTarget)) {
      throw new RpcError("invalid_request", "account.admission.confirm: target {node,workId} is required");
    }
    const targetObject = rawTarget as Record<string, unknown>;
    const target = { node: this.param(targetObject, "node"), workId: this.param(targetObject, "workId") };
    const row = this.accountAdmissionRow(claimId);
    this.assertAdmissionOwnerRow(row);
    const authority = row.receipt.authority as { version?: unknown; target?: Partial<AccountAdmissionClaim["target"]> } | undefined;
    if (authority?.version !== 1 || authority.target?.node !== target.node || authority.target?.workId !== target.workId) {
      throw new RpcError("account_claim_refused", `account admission claim ${claimId} does not belong to this target`);
    }
    if (row.releasedAt !== null) throw new RpcError("account_claim_refused", `account admission claim ${claimId} was released`);
    const confirmed = this.mustStore().confirmAccountAdmission(claimId)!;
    return { claimId, status: "confirmed", confirmedAt: confirmed.confirmedAt! };
  }

  private rpcAccountAdmissionRelease(params: Record<string, unknown>): AccountAdmissionReleaseResult {
    const claimId = this.param(params, "claimId");
    const reason = this.param(params, "reason");
    if (Buffer.byteLength(reason) > 512) throw new RpcError("invalid_request", "account.admission.release: reason exceeds 512 bytes");
    const row = this.accountAdmissionRow(claimId);
    this.assertAdmissionOwnerRow(row);
    if (row.confirmedAt !== null) throw new RpcError("account_claim_refused", `confirmed claim ${claimId} must reconcile through fleet observation`);
    if (row.beeId !== null) throw new RpcError("account_claim_refused", `applied claim ${claimId} must reconcile through target activity`);
    const released = this.mustStore().releaseAccountAdmission(claimId)!;
    return { claimId, status: row.releasedAt === null ? "released" : "already_released", releasedAt: released.releasedAt! };
  }

  private allocationClaimParam(params: Record<string, unknown>): AccountAdmissionClaim | null {
    const raw = params.allocationClaim;
    if (raw === undefined || raw === null) return null;
    if (!this.idempotencyKeyOf(params)) {
      throw new RpcError("invalid_request", "allocationClaim requires idempotencyKey so claim consumption and work admission are atomic");
    }
    if (typeof raw !== "object" || Array.isArray(raw)) throw new RpcError("invalid_request", "allocationClaim must be an object");
    if (Buffer.byteLength(JSON.stringify(raw)) > 32_768) throw new RpcError("invalid_request", "allocationClaim exceeds 32 KiB");
    const claim = raw as Record<string, unknown>;
    const target = this.admissionTargetParam({ target: claim.target }, "allocationClaim");
    const authorityRaw = claim.authority;
    if (!authorityRaw || typeof authorityRaw !== "object" || Array.isArray(authorityRaw)) {
      throw new RpcError("invalid_request", "allocationClaim.authority must be {node,epoch}");
    }
    const authorityValue = authorityRaw as Record<string, unknown>;
    if (typeof authorityValue.node !== "string" || authorityValue.node.length === 0 || authorityValue.node.length > 128
      || typeof authorityValue.epoch !== "string" || authorityValue.epoch.length === 0 || authorityValue.epoch.length > 128) {
      throw new RpcError("invalid_request", "allocationClaim.authority must contain bounded node and epoch strings");
    }
    const authority = { node: authorityValue.node, epoch: authorityValue.epoch };
    if (claim.version !== 1 || typeof claim.id !== "string" || claim.id.length === 0 || claim.id.length > 128
      || typeof claim.scope !== "string" || claim.scope.length === 0 || claim.scope.length > 256
      || typeof claim.account !== "string" || claim.account.length === 0 || claim.account.length > 256
      || typeof claim.operation !== "string" || !["spawn", "swap", "fork", "handoff"].includes(claim.operation)
      || claim.units !== 1 || (claim.model !== null && (typeof claim.model !== "string" || claim.model.length === 0 || claim.model.length > 256))
      || (claim.sourceAccount !== null && typeof claim.sourceAccount !== "string")
      || !Number.isSafeInteger(claim.createdAt) || !Number.isSafeInteger(claim.expiresAt)
      || (claim.expiresAt as number) <= (claim.createdAt as number)
      || !claim.allocation || typeof claim.allocation !== "object" || Array.isArray(claim.allocation)) {
      throw new RpcError("invalid_request", "allocationClaim is not a valid v1 owner claim");
    }
    const allocation = claim.allocation as Record<string, unknown>;
    if (allocation.version !== 1 || allocation.mode !== "active" || allocation.outcome !== "selected"
      || allocation.account !== claim.account || allocation.scope !== claim.scope || allocation.operation !== claim.operation) {
      throw new RpcError("account_claim_refused", "allocationClaim decision receipt does not match the claim");
    }
    return { version: 1, id: claim.id, scope: claim.scope, account: claim.account,
      operation: claim.operation as AccountAdmissionClaim["operation"], units: 1,
      model: claim.model as string | null,
      sourceAccount: claim.sourceAccount as string | null,
      ...(claim.sourceQuotaRecovery !== undefined ? { sourceQuotaRecovery: this.sourceQuotaRecoveryParam({ sourceQuotaRecovery: claim.sourceQuotaRecovery }) } : {}),
      createdAt: claim.createdAt as number,
      expiresAt: claim.expiresAt as number, authority, target, allocation: claim.allocation as AccountAllocationReceipt };
  }

  private accountFromClaim(
    claim: AccountAdmissionClaim,
    operation: AccountAdmissionClaim["operation"],
    harness: string,
    workId: string,
    generation: number,
    sourceAccount: string | null,
    model?: string,
    allowSourceAccount = false,
  ): AccountRow {
    const configured = this.configuredAllocationIdentity();
    if (claim.operation !== operation || claim.scope !== this.mustAccounts().allocationScope(harness)
      || claim.target.workId !== workId || claim.target.expectedGeneration !== generation
      || claim.authority.node !== configured.owner.node || claim.authority.epoch !== configured.owner.epoch
      || claim.target.node !== configured.node
      || claim.sourceAccount !== sourceAccount || claim.model !== (model ?? null)
      || claim.expiresAt <= Date.now()) {
      throw new RpcError("account_claim_refused", `allocation claim ${claim.id} is expired or does not match this ${operation}`);
    }
    if (operation === "swap" && claim.account === sourceAccount && !allowSourceAccount) {
      this.refusedClaims.set(claim.id, claim);
      throw new RpcError("account_claim_refused", `allocation claim ${claim.id} cannot restore the source without a matching provider quota recovery`, { claimId: claim.id, account: claim.account });
    }
    const account = this.resolveAccountSelector(claim.account, harness);
    if (account.harness !== harness) throw new RpcError("harness_mismatch", `account ${account.id} is a ${account.harness} account; expected ${harness}`);
    const readiness = this.mustAccounts().readiness(account);
    if (!readiness.ready) {
      // The claim must not be replayed onto an account that cannot run it. The
      // refusal rolls the admission transaction back, so the entry point
      // fences and releases it afterwards (`releasingRefusedClaim`).
      this.refusedClaims.set(claim.id, claim);
      this.log(`account.claim.refused claim=${claim.id} account=${account.id} operation=${operation} code=${readiness.code}`);
      throw new RpcError(readiness.code, readiness.message, { claimId: claim.id, account: account.id });
    }
    return account;
  }

  /**
   * A claim refused for account readiness must never be applied later, and
   * the allocator's hold must not outlive a placement that cannot run. After
   * the refusing transaction has rolled back: the claim is fenced locally (a
   * released local row refuses any replay, even once the credential is back)
   * and the local reservation, when this node minted it, is released. A claim
   * minted by another owner node cannot be released from here: the refusal
   * says so (`ownerReleaseRequired`) so the coordinator releases it at the owner.
   */
  private async releasingRefusedClaim<T>(fn: () => Promise<T>): Promise<T> {
    try {
      return await fn();
    } catch (error) {
      const claimId = error instanceof RpcError && typeof error.details?.claimId === "string" ? error.details.claimId : undefined;
      const claim = claimId === undefined ? undefined : this.refusedClaims.get(claimId);
      if (claim) {
        this.refusedClaims.delete(claim.id);
        const fence = this.fenceRefusedClaim(claim);
        this.log(`account.claim.released claim=${claim.id} code=${(error as RpcError).code} local=${fence.releasedLocally} owner_release_required=${!fence.releasedLocally}`);
        throw new RpcError((error as RpcError).code, (error as RpcError).message, {
          ...(error as RpcError).details,
          fenced: true,
          released: fence.releasedLocally,
          ownerReleaseRequired: !fence.releasedLocally,
        });
      }
      throw error;
    }
  }

  private fenceRefusedClaim(claim: AccountAdmissionClaim): { releasedLocally: boolean } {
    const store = this.mustStore();
    return store.transact(() => {
      const local = store.getAccountAdmission(claim.id);
      const mintedHere = local !== null && local.releasedAt === null;
      if (!local) {
        store.reserveAccountAdmission({
          id: claim.id,
          requestKey: `shared-account-claim:${claim.id}`,
          scope: claim.scope,
          account: claim.account,
          sourceAccount: claim.sourceAccount,
          operation: claim.operation,
          units: claim.units,
          expiresAt: claim.expiresAt,
          reconcileAfterGeneration: claim.target.expectedGeneration,
          receipt: {
            allocation: claim.allocation as unknown as Record<string, unknown>,
            authority: { version: 1, owner: claim.authority, target: claim.target, model: claim.model },
            ...(claim.sourceQuotaRecovery ? { sourceQuotaRecovery: claim.sourceQuotaRecovery } : {}),
          },
        });
      }
      store.releaseAccountAdmission(claim.id);
      return { releasedLocally: mintedHere };
    });
  }

  private consumeAccountClaim(claim: AccountAdmissionClaim, beeId: string): void {
    try {
      this.mustStore().consumeAccountAdmissionClaim({
        id: claim.id,
        scope: claim.scope,
        account: claim.account,
        sourceAccount: claim.sourceAccount,
        operation: claim.operation,
        units: claim.units,
        expiresAt: claim.expiresAt,
        reconcileAfterGeneration: claim.target.expectedGeneration,
        receipt: {
          allocation: claim.allocation as unknown as Record<string, unknown>,
          authority: { version: 1, owner: claim.authority, target: claim.target, model: claim.model },
          ...(claim.sourceQuotaRecovery ? { sourceQuotaRecovery: claim.sourceQuotaRecovery } : {}),
        },
      }, beeId);
    } catch (error) {
      throw new RpcError("account_claim_refused", error instanceof Error ? error.message : `allocation claim ${claim.id} was refused`);
    }
  }

  private ownerClaimRequired(harness: string, operation: AccountAdmissionClaim["operation"]): never {
    const receipt: AccountAllocationReceipt = {
      version: 1,
      mode: "active",
      scope: this.mustAccounts().allocationScope(harness),
      revision: null,
      observedAt: Date.now(),
      operation,
      outcome: "wait",
      account: null,
      reason: "allocation_owner_required",
      retryAt: null,
      candidates: [],
    };
    throw new RpcError("account_wait", "Automatic account allocation is waiting: allocation_owner_required", {
      allocation: receipt as unknown as Record<string, unknown>,
    });
  }

  private assertNotForeignHarnessStart(verb: RpcVerb, params: Record<string, unknown>, conn: RpcConn): void {
    const caller = conn.caller;
    if (!caller || caller.allowForeignDaemon || !FOREIGN_GUARDED_VERBS.has(verb)) return;
    const instanceForeign = caller.expectedInstanceId !== undefined && caller.expectedInstanceId !== this.instanceId;
    const dataDirForeign = caller.dataDir !== null && !samePath(caller.dataDir, this.cfg.dataDir);
    if (!instanceForeign && !dataDirForeign) return;
    const facts = this.harnessCredentialFacts(verb, params);
    if (!facts.real) return;
    const reason = instanceForeign
      ? caller.expectedInstanceId === null
        ? `the caller found no live endpoint record (hived.endpoint.json) for the data dir it resolved, so it cannot confirm this daemon (instance ${this.instanceId}); while that record is deleted, or the data dir is not visible from the caller's sandbox, every provider-harness start is refused`
        : `this daemon (instance ${this.instanceId}) is not the one recorded for the data dir the caller resolved (${caller.expectedInstanceId})`
      : caller.liveTarget
        ? `the caller explicitly targeted the live daemon (${this.cfg.dataDir}) while its HIVE_V2_DATA_DIR names ${caller.dataDir}`
        : `this daemon's data dir (${this.cfg.dataDir}) is not the caller's HIVE_V2_DATA_DIR (${caller.dataDir})`;
    throw new RpcError("foreign_daemon_spawn",
      `${verb} would start a provider harness on a foreign daemon: ${reason}; pass --allow-foreign-daemon if this is intended`,
      { verb, reason: instanceForeign ? "instance_mismatch" : caller.liveTarget ? "explicit_live_target" : "data_dir_mismatch", callerDataDir: caller.dataDir, expectedInstanceId: caller.expectedInstanceId ?? null,
        daemonInstanceId: this.instanceId, daemonDataDir: this.cfg.dataDir, ...facts.details });
  }

  private harnessCredentialFacts(verb: RpcVerb, params: Record<string, unknown>): { real: boolean; details: Record<string, unknown> } {
    const adapterOf = (agent: string): string => this.isMailboxOnlyAgentToken(agent) ? "inbox" : this.cfg.agents[agent]?.adapter ?? agent;
    const provider = (adapter: string): boolean => adapter !== "stub" && adapter !== "inbox";
    const accountOf = (selector: unknown): { id: string; harness: string } | null => {
      if (typeof selector !== "string") return null;
      try {
        return this.resolveAccountSelector(selector);
      } catch {
        return null;
      }
    };
    if (verb === "account.login.retry") return { real: true, details: {} };
    if (verb.startsWith("account.")) {
      const account = accountOf(params.id);
      return { real: account !== null && provider(adapterOf(account.harness)), details: { account: account?.id ?? null, accountHarness: account?.harness ?? null } };
    }
    if (verb === "spawn") {
      const agent = typeof params.agent === "string" ? params.agent : "claude";
      const adapter = adapterOf(agent);
      const account = accountOf(params.account);
      return { real: provider(adapter) || (account !== null && provider(adapterOf(account.harness))), details: { agent, adapter, account: account?.id ?? params.account ?? null } };
    }
    const beeId = verb === "thread.operation.retry" && typeof params.operationId === "string"
      ? this.mustStore().getThreadOperation(params.operationId)?.sourceBeeId
      : params.beeId;
    const bee = typeof beeId === "string" ? this.mustStore().getBee(beeId) : null;
    if (!bee) return { real: false, details: {} };
    const adapter = adapterOf(bee.agent);
    const accounts = [accountOf(bee.account), verb === "bee.swapAccount" ? accountOf(params.account) : null];
    return { real: provider(adapter) || accounts.some((account) => account !== null && provider(adapterOf(account.harness))), details: { agent: bee.agent, adapter, account: bee.account ?? null } };
  }

  private agyAccountRequired(operation: string): RpcError {
    return new RpcError("agy_account_required", `${operation}: there is no agy account on this node yet; add one (in Apiary: Add account, then Antigravity; or hive account add agy <label>), then start again`, { harness: "agy", fix: "add_account" });
  }

  private agyOwnSignInRefused(operation: string): RpcError {
    return new RpcError("agy_account_required", `${operation}: agy never runs on this computer's own agy sign-in; leave the account out to have an agy account chosen, or pass --account <agy account>`, { harness: "agy", fix: "choose_account" });
  }

  private unboundAgyHolds(): ReadonlySet<string> {
    const store = this.store;
    if (!store) return new Set();
    const held = new Set<string>();
    for (const command of store.listDueRuntimeStartCommands()) {
      if (held.has(command.beeId)) continue;
      const bee = store.getBee(command.beeId);
      if (!bee || bee.account || !this.isAgyAgent(bee.agent)) continue;
      held.add(bee.id);
      this.flagUnboundAgy(bee, `command=${command.id}`);
    }
    for (const beeId of [...this.unboundAgyFlagged]) {
      if (held.has(beeId)) continue;
      const current = store.getBee(beeId);
      if (current && !current.account) continue;
      this.unboundAgyFlagged.delete(beeId);
      const open = store.getBee(beeId) ? store.activeFlags(beeId).find((row) => row.flag === "resource_blocked") : undefined;
      if (open?.detail.startsWith(AGY_UNBOUND_HOLD_PREFIX)) store.clearFlag(beeId, "resource_blocked", "agy account bound");
      this.log(`runtime.start.released bee=${beeId} code=agy_account_required`);
    }
    return held;
  }

  private agyStartingHolds(heldElsewhere: ReadonlySet<string>): ReadonlySet<string> {
    const store = this.store;
    const held = new Set<string>();
    if (!store) return held;
    const due = store.listDueRuntimeStartCommands();
    if (due.length === 0 && this.agyStarting.size === 0 && this.agyStartingHeld.size === 0) return held;
    const waiting = new Set(due.map((command) => command.beeId).filter((beeId) => !heldElsewhere.has(beeId)));
    const now = Date.now();
    for (const [account, beeId] of this.agyStarting) {
      const runtime = store.currentRuntime(beeId);
      const booting = runtime?.state === "booting";
      if (booting ? now - runtime.startedAt >= AGY_START_HOLD_MAX_MS : !waiting.has(beeId)) this.agyStarting.delete(account);
    }
    for (const command of due) {
      if (!waiting.has(command.beeId)) continue;
      const bee = store.getBee(command.beeId);
      if (!bee?.account || !this.isAgyAgent(bee.agent)) continue;
      const first = this.agyStarting.get(bee.account);
      if (first === undefined) { this.agyStarting.set(bee.account, bee.id); continue; }
      if (first === bee.id) continue;
      held.add(bee.id);
      if (this.agyStartingHeld.has(bee.id)) continue;
      this.agyStartingHeld.add(bee.id);
      this.log(`runtime.start.held bee=${bee.id} account=${bee.account} code=agy_account_starting behind=${first}`);
    }
    for (const beeId of [...this.agyStartingHeld]) {
      if (held.has(beeId)) continue;
      this.agyStartingHeld.delete(beeId);
      this.log(`runtime.start.released bee=${beeId} code=agy_account_starting`);
    }
    return held;
  }

  private flagUnboundAgy(bee: BeeRow, where: string): void {
    const store = this.mustStore();
    if (!this.unboundAgyFlagged.has(bee.id)) {
      this.unboundAgyFlagged.add(bee.id);
      this.log(`runtime.start.held bee=${bee.id} ${where} code=agy_account_required — the agy session has no agy account`);
    }
    const open = store.activeFlags(bee.id).find((row) => row.flag === "resource_blocked");
    if (!open) store.setFlag(bee.id, "resource_blocked", `${AGY_UNBOUND_HOLD_PREFIX} this agy session has no agy account; bind one with hive bee swap-account ${bee.name} <agy account>`);
  }

  private isAgyAgent(agent: string): boolean {
    return (this.cfg.agents[agent]?.adapter ?? agent) === "agy";
  }

  /** `inbox` is built in; `stub` aliases it unless a configured agent owns that name. */
  private isMailboxOnlyAgentToken(agent: string): boolean {
    return isInboxAgent(agent) || (agent === "stub" && !this.cfg.agents.stub);
  }

  /**
   * Mailbox-only spawn: identity + mailbox, no runtime process, no account,
   * no Cell, no spawn command. The core stores its single generation as
   * already stopped(clean), so nothing boots, wakes, reconciles, or retries it.
   */
  private rpcSpawnMailboxOnly(params: Record<string, unknown>): SpawnResult {
    const store = this.mustStore();
    const name = this.param(params, "name");
    if (params.substrate !== undefined && params.substrate !== null && params.substrate !== "hsr") {
      throw new RpcError("invalid_request", `spawn: agent '${INBOX_AGENT}' is mailbox-only and takes no substrate (got '${String(params.substrate)}')`);
    }
    if (params.account !== undefined && params.account !== null && params.account !== "auto") {
      throw new RpcError("invalid_request", `spawn: agent '${INBOX_AGENT}' is mailbox-only and binds no account`);
    }
    if (Array.isArray(params.args) && params.args.length > 0) {
      throw new RpcError("invalid_request", `spawn: agent '${INBOX_AGENT}' is mailbox-only and takes no args`);
    }
    const tags = Array.isArray(params.tags) && params.tags.every((t) => typeof t === "string") ? (params.tags as string[]) : [];
    const parent = this.parentParam(params);
    const id = typeof params.id === "string" && params.id.length > 0 ? params.id : randomUUID();
    const { bee } = store.createBee({
      ...(this.phoneOriginOf(params) && params.prompt == null ? { phoneOperation: this.phoneSendOptions(params).phone } : {}),
      id,
      name,
      agent: INBOX_AGENT,
      substrate: "hsr",
      cwd: typeof params.cwd === "string" ? params.cwd : "",
      title: typeof params.title === "string" ? params.title : undefined,
      tags,
      parentId: parent.parentId,
      parentExternal: parent.parentExternal,
      spawnProvenance: params.spawnProvenance as import("../../core/src/store.ts").CreateBeeInput["spawnProvenance"],
    });
    const prompt = typeof params.prompt === "string" && params.prompt.length > 0 ? params.prompt : null;
    const sent = prompt == null ? null : store.send(id, prompt, { sender: this.phoneOriginOf(params) ? `remote:${this.phoneOriginOf(params)!.issuerNodeId}/phone` : "operator", origin: "spawn.prompt", ...this.phoneSendOptions(params) });
    this.log(`spawn.mailbox_only bee=${id}`);
    return { beeId: id, agent: INBOX_AGENT, handle: bee.handle, commandId: null, messageId: sent?.message.id ?? null, account: null };
  }

  /**
   * V1-compatible agent-token selectors (`claude-gmail`, `codex-auto`,
   * `claude-rr`). Exact configured agent names win, including hyphenated
   * custom agents. Otherwise the longest configured `<agent>-` prefix is the
   * harness and the suffix is account intent. An explicit `account` param
   * still wins; only the agent token is normalized in that case.
   */
  private embeddedSpawnAccount(agentToken: string, explicitAccount: boolean): { agent: string; account?: string } {
    if (this.cfg.agents[agentToken]) return { agent: agentToken };
    const lowered = agentToken.toLowerCase();
    const agent = Object.keys(this.cfg.agents)
      .sort((a, b) => b.length - a.length)
      .find((candidate) => lowered.startsWith(`${candidate.toLowerCase()}-`));
    if (!agent) return { agent: agentToken };
    if (explicitAccount) return { agent };
    const suffix = agentToken.slice(agent.length + 1);
    return { agent, account: suffix === "auto" || suffix === "rr" ? suffix : agentToken };
  }

  /** `account?` on spawn: undefined → 'auto'; null → unbound; string → explicit id, 'auto', or 'rr'. */
  private accountParam(params: Record<string, unknown>): string | null {
    const v = params.account;
    if (v === undefined) return "auto";
    if (v === null) return null;
    if (typeof v !== "string" || v.length === 0) throw new RpcError("invalid_request", "spawn: account must be an account id, 'auto', 'rr', or null");
    return v;
  }

  /** The `--model` the bee will run with (for the Fable-scoped selection tier): bee args over agent defaults. */
  private modelParamOf(params: Record<string, unknown>, agent: string): string | undefined {
    const args = Array.isArray(params.args) ? (params.args as unknown[]).filter((a): a is string => typeof a === "string") : [];
    const spec = this.cfg.agents[agent];
    const all = [...(spec?.defaultArgs ?? []), ...args];
    let model: string | undefined;
    for (let i = 0; i < all.length; i += 1) {
      const a = all[i] as string;
      if (a === "--model" || a === "-m") model = all[i + 1];
      else if (a.startsWith("--model=")) model = a.slice("--model=".length);
    }
    return model;
  }

  /**
   * Resolve the account for a new bee: explicit id → validated
   * (account_not_found / account_paused / harness_mismatch); 'auto' → the
   * calibrated selector (unbound when the harness has no accounts at all);
   * 'rr' → the next credentialed account in registration order; null →
   * unbound. An explicit selector with no usable candidates is typed
   * `account_unavailable`. Where the harness's accounts are unisolated only
   * its native account (the machine's own login) runs: explicit and claimed
   * accounts must pass readiness, and auto/rr pick only the native account.
   */
  private resolveSpawnAccount(
    request: string | null,
    agent: string,
    params: Record<string, unknown>,
    admissionKey: string,
    operation: "spawn" | "handoff" = "spawn",
    reconcileAfterGeneration = 0,
    sourceAccount: string | null = null,
    targetWorkId?: string,
  ): { account: AccountRow | null; reason: string | null; allocation?: AccountAllocationReceipt; reservationId?: string; claim?: AccountAdmissionClaim } {
    const store = this.mustStore();
    if (request === null) {
      if (this.isAgyAgent(agent)) throw this.agyOwnSignInRefused(operation);
      return { account: null, reason: null };
    }
    let pinReason: string | null = null;
    if (this.isAgyAgent(agent) && (request === "auto" || request === "rr") && !this.allocationClaimParam(params)) {
      const tags = Array.isArray(params.tags) ? params.tags.filter((tag): tag is string => typeof tag === "string") : [];
      const pin = store.accountPinOf({ agent, tags, parentId: typeof params.parentId === "string" ? params.parentId : null });
      if (pin) {
        if (!store.getAccount(pin.account)) {
          throw new RpcError("agy_account_required", `${operation}: the agy account ${pin.account} pinned to ${pin.scope} ${pin.id} no longer exists; pin another agy account, clear the pin, or pass --account <agy account>`, { harness: agent, pin });
        }
        request = pin.account;
        pinReason = `pinned to ${pin.scope} ${pin.id}`;
      } else if (store.listAccounts({ harness: agent }).length === 0) {
        throw this.agyAccountRequired(operation);
      }
    }
    const unisolated = this.accounts?.isolationRefusal(agent) ?? null;
    if (unisolated && !this.accounts!.nativeRecipe(agent)) throw new RpcError("account_unavailable", unisolated);
    const onlyAccountIds = this.admissionAccountIdsParam(params, "onlyAccountIds");
    if (request === "rr") {
      if (!this.accounts) throw new RpcError("account_unavailable", `Account selection is unavailable for ${agent}`);
      const pick = this.accounts.pickRoundRobin(agent, { onlyAccountIds });
      if (!pick.ok) throw new RpcError(pick.code === "auth_needed" ? "account_auth_needed" : "account_unavailable", pick.message, { pick: pick.code });
      return { account: pick.account, reason: pick.reason };
    }
    if (request !== "auto") {
      const account = this.resolveAccountSelector(request, agent);
      if (account.harness !== agent) throw new RpcError("harness_mismatch", `account ${account.id} is a ${account.harness} account; the bee runs ${agent}`);
      if (onlyAccountIds && !onlyAccountIds.has(account.id)) {
        throw new RpcError("account_unavailable", `account ${account.id} is outside the allowed account ids for this ${operation}`, { account: account.id });
      }
      const readiness = this.accounts?.readiness(account) ?? { ready: true as const };
      if (!readiness.ready) throw new RpcError(readiness.code, readiness.message, { account: account.id });
      this.accounts?.assertOwnedHome(account, "writes into");
      const breach = this.accounts?.weeklyCeilingBreach(account, this.modelParamOf(params, agent)) ?? null;
      if (breach) {
        throw new RpcError("account_unavailable", `${describeWeeklyCeilingBreach(account.id, breach)}; raise it with: hive account ceiling ${account.id} <percent|off>`);
      }
      return { account, reason: pinReason ?? "explicit" };
    }
    const claim = this.allocationClaimParam(params);
    if (claim) {
      if (!this.accounts) throw new RpcError("account_unavailable", `Account selection is unavailable for ${agent}`);
      if (!targetWorkId) throw new RpcError("invalid_request", `${operation}: a stable target work id is required with allocationClaim`);
      if (onlyAccountIds && !onlyAccountIds.has(claim.account)) {
        throw new RpcError("invalid_request", `${operation}: allocationClaim ${claim.id} names ${claim.account}, outside onlyAccountIds`);
      }
      const account = this.accountFromClaim(
        claim, operation, agent, targetWorkId, reconcileAfterGeneration, sourceAccount, this.modelParamOf(params, agent),
      );
      return { account, reason: "allocator owner claim", allocation: claim.allocation, claim };
    }
    if (!this.accounts || (!unisolated && store.listAccounts({ harness: agent }).length === 0)) {
      if (this.isAgyAgent(agent)) throw this.agyAccountRequired(operation);
      // A caller that bound the pick to an allowlist never gets an unbound bee running on daemon-default credentials.
      if (onlyAccountIds) throw new RpcError("account_unavailable", `No ${agent} account matches the allowed ids on this node`, { onlyAccountIds: [...onlyAccountIds] });
      return { account: null, reason: null };
    }
    if (this.accounts.allocationMode() === "active") this.ownerClaimRequired(agent, operation);
    const admission = this.accounts.admitNewWork(agent, {
      operation,
      requestKey: admissionKey,
      model: this.modelParamOf(params, agent),
      context: this.allocationContextParam(params),
      sourceAccount,
      reconcileAfterGeneration,
      onlyAccountIds,
    });
    if (!admission.ok) throw new RpcError(admission.code, admission.message, { allocation: admission.receipt as unknown as Record<string, unknown> });
    return { account: admission.account, reason: admission.reason, allocation: admission.receipt, reservationId: admission.reservation?.id };
  }

  private rpcSpawn(params: Record<string, unknown>, accountRequest: string | null, execution?: ExecutionRequest): SpawnResult {
    const store = this.mustStore();
    const key = this.idempotencyKeyOf(params);
    // Belt-and-braces guard for a key already stamped on a command at the
    // CORE level (e.g. by a library caller): answer with the original spawn
    // instead of minting a second bee. Normally the rpc_idempotency record in
    // withIdempotency answers first.
    if (key != null) {
      const original = store.getCommandByIdempotencyKey(key);
      if (original) {
        this.checkPhoneRequestBinding("spawn", params);
        const messageId = store.listMessages(original.beeId).find(message => store.mailOrigin(message.id) === "spawn.prompt")?.id ?? null;
        return {
          beeId: original.beeId,
          handle: store.getBee(original.beeId)?.handle ?? null,
          humanRef: store.getBee(original.beeId)?.human_ref ?? null,
          issuingNamespace: store.getBee(original.beeId)?.issuing_namespace ?? null,
          commandId: original.id,
          messageId,
          status: original.status,
          deduped: true,
        };
      }
    }
    const name = this.param(params, "name");
    const agent = this.param(params, "agent");
    const substrate = this.substrateParam(params);
    // The cell owns the cwd (the space checkout): `cwd` is optional/ignored for cell spawns.
    const cwd = substrate === "cell" ? "" : this.param(params, "cwd");
    const agentSpec = this.cfg.agents[agent];
    const adapterName = agentSpec?.adapter ?? agent;
    if (!agentSpec || !(ADAPTER_NAMES as readonly string[]).includes(adapterName)) {
      throw new RpcError("invalid_request", `unknown agent '${agent}' (no spawn spec/adapter configured)`);
    }
    this.assertStartAdmission("spawn", substrate === "cell" ? "cell" : "hsr");
    const tags = Array.isArray(params.tags) && params.tags.every((t) => typeof t === "string")
      ? (params.tags as string[])
      : [];
    const parent = this.parentParam(params);
    const id = typeof params.id === "string" && params.id.length > 0 ? params.id : randomUUID();
    const driver = this.driver;
    // v7: the account is resolved BEFORE the row is written ('auto' is never
    // stored); the home env is derived from the account row.
    if (execution) store.checkSpawnPreparation(execution, "account_admission");
    const { account, reason: pickReason, allocation, reservationId, claim } = this.resolveSpawnAccount(
      accountRequest, agent, params, key ?? `spawn:${id}`, "spawn", 0, null, id,
    );
    const accountReason = (account && this.accounts?.nativeDescription(account)) || pickReason;
    const accountEnv = account && this.accounts ? this.accounts.homeEnvOf(account) : {};
    const requestedEnv = this.spawnEnvParam(params);
    // Cell substrate: the cell owns the cwd (the space checkout). The seed
    // ledger is written in the same call, AFTER the row exists (createBee
    // is the id/name gate) and before the spawn command is enqueued —
    // inside the idempotency transaction, so a failure here leaves no bee.
    const planAt = spawnClock();
    const cell = substrate === "cell" ? this.planCell(id, name, this.cellParam(params)) : null;
    if (execution) store.checkSpawnPreparation(execution, "create_bee");
    const { bee: created } = store.createBee({
      ...(this.phoneOriginOf(params) && params.prompt == null ? { phoneOperation: this.phoneSendOptions(params).phone } : {}),
      id,
      name,
      agent,
      substrate,
      cwd: cell ? cell.spaceDir : cwd,
      title: typeof params.title === "string" ? params.title : undefined,
      tags,
      sessionLogPath: driver ? driver.sessionLogPath(id) : undefined,
      args: params.args === undefined ? undefined : this.argsParam(params, "spawn", false),
      parentId: parent.parentId,
      parentExternal: parent.parentExternal,
      spawnProvenance: params.spawnProvenance as import("../../core/src/store.ts").CreateBeeInput["spawnProvenance"],
      env: { ...requestedEnv, ...accountEnv },
      ...(account ? { account: account.id } : {}),
      ...(params.kind === "champion" ? { kind: "champion" as const } : {}),
    });
    const connectorsAttestation = parseClaudeConnectorsAttestation(params[CLAUDE_CONNECTORS_ATTESTATION_PARAM], "spawn");
    if (connectorsAttestation) {
      if (execution) throw new RpcError("caller_not_trusted", "A claude.ai connector attestation is accepted only on a direct spawn");
      store.setClaudeConnectorsGrant(id, this.claudeConnectorsGrantFor(id, adapterName, account?.id ?? null, connectorsAttestation));
      this.log(`claude.connectors.attested bee=${id} via=spawn purpose=${connectorsAttestation.purpose} personalHome=${connectorsAttestation.personalHome}`);
    }
    if (execution) store.checkSpawnPreparation(execution, "consume_account_claim");
    if (claim) this.consumeAccountClaim(claim, created.id);
    else if (reservationId) store.bindAccountAdmission(reservationId, created.id);
    if (cell) {
      if (execution) store.checkSpawnPreparation(execution, "cell_reserve");
      reserveCell(this.cfg.cellsRoot, cell.reserve);
      const identity = localRepoIdentity(cell.reserve.originRepo);
      if (!identity) {
        throw new RpcError("invalid_request", `spawn: cannot read git identity of ${cell.reserve.originRepo}`);
      }
      if (execution) store.checkSpawnPreparation(execution, "cell_registry");
      store.putCell({
        sourceBeeId: id,
        originRepo: cell.reserve.originRepo,
        sha: cell.reserve.sha,
        wrapper: cell.reserve.wrapper,
        spaceName: `${cell.reserve.repoName}-space-${cell.reserve.cellId}`,
        spaceDir: cell.spaceDir,
        gitCommonDirRealpath: identity.gitCommonDirRealpath,
        objectFormat: identity.objectFormat,
        sandbox: cell.reserve.sandbox,
      });
      this.log(`cell.reserve bee=${id} origin=${cell.reserve.originRepo} sha=${cell.reserve.sha} base=${cell.base.source}${cell.base.upstreamSha ? ` upstream=${cell.base.upstreamSha}` : ""} space=${cell.spaceDir}`);
    }
    const planEnd = spawnClock();
    const cmd = store.enqueueCommand("spawn", id, {}, key == null ? {} : { idempotencyKey: key });
    if (cell) this.spawnTimings.enqueued(params, id, spawnClock(), planEnd - planAt, typeof params.prompt === "string" && params.prompt.length > 0);
    const prompt = params.prompt === undefined || params.prompt === null
      ? null
      : this.param(params, "prompt");
    const sent = prompt == null || prompt.length === 0
      ? null
      : store.send(id, prompt, { sender: this.phoneOriginOf(params) ? `remote:${this.phoneOriginOf(params)!.issuerNodeId}/phone` : "operator", origin: "spawn.prompt", ...this.phoneSendOptions(params) });
    if (account) this.log(`spawn.account bee=${id} account=${account.id}${accountReason ? ` reason=${JSON.stringify(accountReason)}` : ""}`);
    return {
      beeId: id,
      agent,
      handle: created.handle,
      humanRef: created.human_ref,
      issuingNamespace: created.issuing_namespace,
      commandId: cmd.id,
      messageId: sent?.message.id ?? null,
      account: account?.id ?? null,
      ...(accountReason && accountReason !== "explicit" ? { accountReason } : {}),
      ...(allocation ? { allocation } : {}),
      ...(claim ? { allocationClaimId: claim.id } : {}),
      ...(cell ? { cellBase: cell.base } : {}),
    };
  }

  private substrateParam(params: Record<string, unknown>): SpawnSubstrate {
    const v = params.substrate;
    if (v === undefined || v === null) return "hsr";
    if (typeof v !== "string" || !(SPAWN_SUBSTRATES as readonly string[]).includes(v)) {
      throw new RpcError("invalid_request", `substrate must be one of ${SPAWN_SUBSTRATES.join("|")}`);
    }
    return v as SpawnSubstrate;
  }

  /** Optional per-bee environment supplied by versioned spawn/template RPC callers. */
  private spawnEnvParam(params: Record<string, unknown>): Record<string, string> {
    const value = params.env;
    if (value === undefined) return {};
    if (value === null || typeof value !== "object" || Array.isArray(value)) {
      throw new RpcError("invalid_request", "spawn: env must be an object of string values");
    }
    const entries = Object.entries(value);
    if (entries.some(([, item]) => typeof item !== "string")) {
      throw new RpcError("invalid_request", "spawn: env must be an object of string values");
    }
    const malformed = entries.find(([name]) => !ENV_NAME.test(name));
    if (malformed) throw new RpcError("invalid_request", `spawn: env ${JSON.stringify(malformed[0])} is not an environment variable name`);
    return Object.fromEntries(entries) as Record<string, string>;
  }

  /** `spawn.cell` — validated shape (see SpawnCellParams). */
  private cellParam(params: Record<string, unknown>): SpawnCellParams {
    const v = params.cell;
    if (v === null || typeof v !== "object" || Array.isArray(v)) {
      throw new RpcError("invalid_request", "spawn: substrate 'cell' requires a cell object {originRepo, sha?, warm?, sandbox?}");
    }
    const c = v as Record<string, unknown>;
    if (typeof c.originRepo !== "string" || c.originRepo.length === 0 || !isAbsolute(c.originRepo)) {
      throw new RpcError("invalid_request", "spawn: cell.originRepo must be an absolute path");
    }
    if (c.sha !== undefined && (typeof c.sha !== "string" || c.sha.length === 0)) {
      throw new RpcError("invalid_request", "spawn: cell.sha must be a non-empty string when given");
    }
    if (
      c.warm !== undefined &&
      typeof c.warm !== "boolean" &&
      !(Array.isArray(c.warm) && c.warm.every((d) => typeof d === "string" && d.length > 0))
    ) {
      throw new RpcError("invalid_request", "spawn: cell.warm must be a boolean or an array of non-empty strings");
    }
    if (c.sandbox !== undefined && typeof c.sandbox !== "boolean") {
      throw new RpcError("invalid_request", "spawn: cell.sandbox must be a boolean when given");
    }
    return {
      originRepo: c.originRepo,
      ...(c.sha !== undefined ? { sha: c.sha as string } : {}),
      ...(c.warm !== undefined ? { warm: c.warm as boolean | string[] } : {}),
      ...(c.sandbox !== undefined ? { sandbox: c.sandbox as boolean } : {}),
    };
  }

  /**
   * Plan a cell for a new bee: validate the origin, resolve the sha (default
   * HEAD), and derive the layout — wrapper `<name>-<hash(id)>`, space
   * `<repo>-space-<hash(id)>` — deterministically from the bee, so a replayed
   * spawn maps to the same paths. Nothing is written here.
   */
  private recentCellOrigins(store: CoreStore): { originRepo: string; repoName: string; usedAt: number; spawnSha: string }[] {
    const since = Date.now() - DEFAULT_UPSTREAM_REFRESH.recentMs;
    const latest = new Map<string, { originRepo: string; repoName: string; usedAt: number; spawnSha: string }>();
    for (const row of store.listCells()) {
      if (row.state === "removed" || row.createdAt < since) continue;
      const parsed = parseSpaceName(row.spaceName);
      if (parsed == null) continue;
      const known = latest.get(row.originRepo);
      if (known == null || known.usedAt < row.createdAt) {
        latest.set(row.originRepo, { originRepo: row.originRepo, repoName: parsed.repoName, usedAt: row.createdAt, spawnSha: row.sha });
      }
    }
    return [...latest.values()];
  }

  private planCell(id: string, name: string, cell: SpawnCellParams): { spaceDir: string; reserve: ReserveRequest; base: CellBase } {
    const originRepo = resolve(cell.originRepo);
    if (!existsSync(join(originRepo, ".git"))) {
      throw new RpcError("invalid_request", `spawn: cell.originRepo ${originRepo} is not a git repository (no .git)`);
    }
    const pinned = cell.sha === undefined ? null : revParse(originRepo, cell.sha);
    const base: CellBase | null = cell.sha === undefined
      ? resolveCellBase(originRepo)
      : pinned == null ? null : { sha: pinned, source: "pinned" };
    const sha = base?.sha ?? null;
    if (base == null || sha == null) {
      throw new RpcError(
        "invalid_request",
        cell.sha === undefined
          ? `spawn: origin ${originRepo} has no HEAD commit`
          : `spawn: cell.sha '${cell.sha}' does not resolve to a commit in ${originRepo}`,
      );
    }
    try {
      assertSourceHasCommitObjects(originRepo, sha, "spawn");
    } catch (error) {
      if (error instanceof CellSourceRefusal) throw new RpcError("invalid_request", `spawn: ${error.message}`);
      throw error;
    }
    const cellId = createHash("sha1").update(id).digest("hex").slice(0, 12);
    const wrapper = `${sanitizeComponent(name)}-${cellId}`;
    const repoName = sanitizeComponent(basename(originRepo));
    const warmArtifacts =
      cell.warm === true ? (this.cfg.cellWarm[originRepo] ?? []) : Array.isArray(cell.warm) ? cell.warm : [];
    const paths = cellPaths(this.cfg.cellsRoot, wrapper, repoName, cellId);
    return {
      spaceDir: paths.spaceDir,
      base,
      reserve: {
        beeId: id,
        originRepo,
        sha,
        wrapper,
        repoName,
        cellId,
        warmArtifacts,
        sandbox: cell.sandbox ?? null,
      },
    };
  }

  // -------------------------------------------------------------------------
  // WP6 §5 — cell exit path (spec 05 points 4 + 6)
  // -------------------------------------------------------------------------

  /** Bee with a registry Cell (active or retained). Capture uses this; spawn/legacy remove do not. */
  private requireCellBee(params: Record<string, unknown>): { beeId: string; cell: CellService; cellId: string | null } {
    const beeId = this.requireBee(params);
    const bee = this.mustStore().getBee(beeId);
    const row = bee?.cellId ? this.mustStore().getCell(bee.cellId) : null;
    if (!row && bee?.substrate !== "cell") {
      throw new RpcError("invalid_request", `bee ${beeId} is on substrate '${bee?.substrate}', not cell`);
    }
    const cell = this.cells;
    if (!cell) throw new RpcError("node_stopped", "daemon is shutting down");
    return { beeId, cell, cellId: row && row.state !== "removed" ? row.id : null };
  }

  /** Legacy `cell.remove` only: an active (or evicted) Cell allocation. Retained cells use `cell.retained.remove`. */
  private requireActiveCellBee(params: Record<string, unknown>): { beeId: string; cell: CellService; cellId: string } {
    const beeId = this.requireBee(params);
    const bee = this.mustStore().getBee(beeId);
    const row = bee?.cellId ? this.mustStore().getCell(bee.cellId) : null;
    if (!bee || bee.substrate !== "cell" || !row || (row.state !== "active" && row.state !== "evicted")) {
      throw new RpcError(
        "invalid_request",
        `cell.remove is for an active Cell bee; retained allocations use cell.retained.remove`,
      );
    }
    const cell = this.cells;
    if (!cell) throw new RpcError("node_stopped", "daemon is shutting down");
    return { beeId, cell, cellId: row.id };
  }

  /**
   * `cell.capture`: CellService.capture verbatim. Refusals and conflicts are
   * RESULTS (the report is the answer — the UI renders a branch picker or a
   * conflict staging state), never RPC errors. The transient ref is named by
   * the idempotency key when given, so a replayed operation is one operation.
   */
  private rpcCellCapture(params: Record<string, unknown>): CellCaptureResult {
    const { beeId, cell, cellId } = this.requireCellBee(params);
    const targetBranch = this.param(params, "targetBranch");
    const mode = params.mode;
    if (mode !== "merge" && mode !== "rebase") {
      throw new RpcError("invalid_request", "cell.capture: mode must be merge|rebase");
    }
    if (cellId) {
      this.releaseAbsentCellOps(cellId);
      if (this.cellHasInFlightOp(cellId)) {
        throw new RpcError("runtime_refused", `cell ${cellId} has an in-flight Cell operation`);
      }
    }
    const key = this.idempotencyKeyOf(params);
    const opId = `capture-${key ?? randomUUID()}`;
    if (!cell.cellOf(beeId)) {
      // Reserved but never provisioned (or already removed): nothing to capture.
      return {
        status: "refused",
        targetBranch,
        mode: mode as CellCaptureMode,
        cellHead: null,
        baseTarget: null,
        resultSha: null,
        conflicts: [],
        reason: "no_cell_head",
      };
    }
    const report = cell.capture(beeId, { targetBranch, mode: mode as CellCaptureMode, opId });
    this.log(
      `cell.capture bee=${beeId} onto=${targetBranch} mode=${mode} status=${report.status}` +
        (report.reason ? ` reason=${report.reason}` : "") +
        (report.resultSha ? ` result=${report.resultSha}` : "") +
        (report.conflicts.length > 0 ? ` conflicts=${report.conflicts.length}` : ""),
    );
    return { ...report };
  }

  /**
   * `cell.remove`: the A2 dirty guard (CellService.removeCell) then the bee's
   * lifecycle `delete` in the same call. Refused ⇒ nothing changed, no
   * command. A live runtime is a typed `runtime_refused` — stop it first.
   */
  private rpcCellRemove(params: Record<string, unknown>): CellRemoveResult {
    const { beeId, cell, cellId } = this.requireActiveCellBee(params);
    const store = this.mustStore();
    if (params.force !== undefined && typeof params.force !== "boolean") {
      throw new RpcError("invalid_request", "cell.remove: force must be a boolean when given");
    }
    const force = params.force === true;
    this.releaseAbsentCellOps(cellId);
    if (this.cellHasInFlightOp(cellId)) {
      throw new RpcError("runtime_refused", `cell ${cellId} has an in-flight Cell operation`);
    }
    const rt = store.currentRuntime(beeId);
    if ((rt && rt.state !== "stopped") || (rt && this.driver?.hasProcess(beeId, rt.generation))) {
      throw new RpcError("runtime_refused", `bee ${beeId} has a live runtime (${rt.state}); stop it before removing its cell`);
    }
    let result: CellRemoveResult;
    try {
      const res = cell.removeCell(beeId, { force, receipts: store.listLandingReceipts(beeId), leftoverPatterns: this.cfg.cellRetention.leftoverPatterns });
      result = res.deleted
        ? { status: "deleted", forced: res.forced, report: res.report, commandId: null }
        : { status: "absent", forced: false, report: null, commandId: null };
    } catch (err) {
      if (err instanceof CellDeleteRefused) {
        this.log(`cell.remove bee=${beeId} refused dirty=${JSON.stringify(err.report)} causes=${JSON.stringify(dirtyCauses(err.report))}`);
        return { status: "refused", forced: false, report: err.report, commandId: null };
      }
      if (err instanceof CellRuntimeLiveError) throw new RpcError("runtime_refused", err.message);
      throw err;
    }
    if (result.status === "deleted") {
      const row = store.getCell(cellId);
      if (row) this.dropCellWip(row);
      this.retention?.dropWork(cellId, "cell_removed");
    }
    const key = this.idempotencyKeyOf(params);
    const cmd = store.enqueueCommand("delete", beeId, {}, key == null ? {} : { idempotencyKey: key });
    result.commandId = cmd.id;
    this.log(`cell.remove bee=${beeId} status=${result.status} forced=${result.forced} delete=${cmd.id}`);
    return result;
  }

  private pushCellWip(beeId: string, reason: "turn_ended" | "exited"): void {
    if (!this.cfg.cellRetention.wipPushOnTurnEnd || !this.retention) return;
    const cellId = this.store?.getBee(beeId)?.cellId;
    if (!cellId) return;
    this.retention.requestWipPush(cellId, reason);
  }

  private wipNode(): string {
    return wipNodeScope(this.mustStore().nodeId(), hostname());
  }

  private dropCellWip(cell: CellRow): void {
    try {
      if (dropWipRef(cell.originRepo, this.wipNode(), cell.id)) this.log(`cell.wip.dropped cell=${cell.id} bee=${cell.sourceBeeId}`);
    } catch (err) {
      this.log(`cell.wip.drop_failed cell=${cell.id} ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  /** The work bundle was applied to the fresh checkout: a verified restore drops the bundle, anything else keeps it for the operator. */
  private onCellWorkRestored(beeId: string, outcome: WorkRestoreOutcome): void {
    const store = this.store;
    const cellId = store?.getBee(beeId)?.cellId ?? null;
    if (!store || cellId == null) return;
    if (outcome.status === "restored" && outcome.verified) {
      this.retention?.dropWork(cellId, "restored");
      return;
    }
    this.log(`cell.work.kept bee=${beeId} cell=${cellId} status=${outcome.status} reason=${JSON.stringify(outcome.reason)} bundle=${join(cellWorkRootForCells(this.cfg.cellsRoot), `${cellId}.bundle`)}`);
  }

  /** v31 — the driver put a checkout back under an evicted allocation: `evicted → active`. */
  private onCellMaterialized(beeId: string, execution?: ExecutionStart): void {
    const store = this.store;
    if (!store) return;
    const bee = store.getBee(beeId);
    if (!bee?.cellId) return;
    if (execution) store.executionRuntimeHooks().check(execution,"reactivate_cell");
    try {
      const res = store.reactivateCell(bee.cellId);
      if (res.applied) {
        this.log(`cell.reprovisioned bee=${beeId} cell=${bee.cellId} sha=${res.cell.sha}`);
      } else if (res.cell.parkedAt != null) {
        store.markCellUnparked(bee.cellId);
      }
    } catch (err) {
      this.log(`cell.reprovision_record_failed bee=${beeId} ${err instanceof Error ? err.message : String(err)}`);
    }
    if (execution) store.executionRuntimeHooks().check(execution,"restore_cell_env");
    try {
      const row = store.getCell(bee.cellId);
      const restored = row ? restoreEnvFiles(this.cfg.cellsRoot, row.spaceDir) : [];
      if (restored.length > 0) this.log(`cell.env.restored bee=${beeId} cell=${bee.cellId} files=${restored.length} ${JSON.stringify(restored)}`);
    } catch (err) {
      this.log(`cell.env.restore_failed bee=${beeId} ${err instanceof Error ? err.message : String(err)}`);
    }
    if (execution) store.executionRuntimeHooks().check(execution,"restore_kept_paths");
    try {
      const row = store.getCell(bee.cellId);
      const { restored, conflicts } = row ? restoreKeptPaths(this.cfg.cellsRoot, row.spaceDir) : { restored: [], conflicts: [] };
      if (restored.length > 0 || conflicts.length > 0) {
        this.log(`cell.keep.restored bee=${beeId} cell=${bee.cellId} paths=${restored.length} conflicts=${conflicts.length}${conflicts.length > 0 ? ` ${JSON.stringify(conflicts)}` : ""}`);
      }
    } catch (err) {
      this.log(`cell.keep.restore_failed bee=${beeId} ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  /**
   * `cell.gc` — plan a retention pass (default dry run) or apply it now. The
   * inspection runs in a worker; apply re-checks every precondition per Cell.
   */
  private async rpcCellGc(params: Record<string, unknown>): Promise<CellGcResult> {
    if (params.dryRun !== undefined && typeof params.dryRun !== "boolean") {
      throw new RpcError("invalid_request", "cell.gc: dryRun must be a boolean when given");
    }
    if (params.measure !== undefined && typeof params.measure !== "boolean") {
      throw new RpcError("invalid_request", "cell.gc: measure must be a boolean when given");
    }
    const retention = this.retention;
    if (!retention) throw new RpcError("node_stopped", "daemon is shutting down");
    return retention.run({ dryRun: params.dryRun !== false, ...(params.measure === undefined ? {} : { measure: params.measure }) });
  }

  private assertStartAdmission(verb: string, substrate: StartSubstrate): void {
    const refusal = this.startFloor?.refusal(verb, substrate);
    if (refusal) {
      this.retention?.announce();
      throw new RpcError("resource_blocked", refusal.message, { ...refusal.details });
    }
    if (substrate !== "cell") return;
    const refusing = this.retention?.refusingNewCells();
    if (!refusing) return;
    const free = (refusing.cells.freeBytes / 1024 ** 3).toFixed(1);
    const floor = ((refusing.cells.floorBytes ?? 0) / 1024 ** 3).toFixed(1);
    throw new RpcError("resource_blocked", `${verb}: this node is below its disk floor (${free} GiB free, floor ${floor} GiB); new Cells are refused until space is reclaimed (hive cell gc)`, { reason: "disk_floor" });
  }

  private async rpcCellPark(verb: RpcVerb, params: Record<string, unknown>): Promise<CellParkResult> {
    const retention = this.retention;
    if (!retention) throw new RpcError("node_stopped", "daemon is shutting down");
    const row = this.parkableCell(params);
    if (row.state === "evicted") return { cell: row, status: "absent", mode: retention.parkMode(), paths: [], skipped: [], bytes: null, sharedBytes: null, envFiles: [] };
    const key = this.idempotencyKeyOf(params);
    const plan = key != null && this.mustStore().lookupRpcResult(key) ? null : await retention.planPark(row);
    return this.withIdempotency(verb, params, () => retention.applyPark(this.parkableCell(params), row.sourceBeeId, plan));
  }

  private parkableCell(params: Record<string, unknown>): CellRow {
    const beeId = this.requireBee(params);
    const store = this.mustStore();
    const bee = store.getBee(beeId);
    const row = bee?.cellId ? store.getCell(bee.cellId) : null;
    if (!bee || bee.substrate !== "cell" || !row || row.state === "removed" || row.state === "removing") {
      throw new RpcError("invalid_request", `cell.park: bee ${beeId} has no Cell allocation`);
    }
    if (row.state === "evicted") return row;
    if (row.state !== "active") throw new RpcError("invalid_request", `cell.park: cell ${row.id} is ${row.state}; only active Cells park`);
    this.releaseAbsentCellOps(row.id);
    if (this.cellHasInFlightOp(row.id)) throw new RpcError("runtime_refused", `cell ${row.id} has an in-flight Cell operation`);
    if (bee.activeMoveId) throw new RpcError("move_in_progress", `bee ${beeId} has a move in flight`);
    if (bee.activeHandoffId) throw new RpcError("handoff_in_progress", `bee ${beeId} has a handoff in flight`);
    const rt = store.currentRuntime(beeId);
    if ((rt && rt.state !== "stopped") || (rt && this.driver?.hasProcess(beeId, rt.generation))) {
      throw new RpcError("runtime_refused", `bee ${beeId} has a live runtime (${rt.state}); a Cell is never parked mid-turn`);
    }
    return row;
  }

  /**
   * Where a re-provisioned Cell checks out: the evicted HEAD when the origin
   * still holds it, else the spawn sha, else the origin's first landing
   * target (a squash, delete or force-push took both away; a work bundle, if
   * any, puts HEAD and the refs back afterwards).
   */
  private provisionShaFor(cell: CellRow, beeId: string): string {
    if (!existsSync(cell.originRepo) || (cell.state !== "evicted" && existsSync(cell.spaceDir))) return cell.sha;
    let target: string | undefined;
    try {
      if (cell.state === "evicted" && cell.evictedHead && hasCommit(cell.originRepo, cell.evictedHead)) return cell.evictedHead;
      if (hasCommit(cell.originRepo, cell.sha)) return cell.sha;
      target = landingTargets(cell.originRepo, this.mustStore().listLandingReceipts(beeId)).find((sha) => hasCommit(cell.originRepo, sha));
    } catch {
      return cell.sha;
    }
    if (target == null) return cell.sha;
    this.log(`cell.provision.sha_fallback bee=${beeId} cell=${cell.id} spawn=${cell.sha} evicted_head=${cell.evictedHead ?? "-"} target=${target}`);
    return target;
  }

  private async rpcCellWorkVerifyAll(): Promise<CellWorkVerifyAllResult> {
    const retention = this.retention;
    if (!retention) throw new RpcError("node_stopped", "daemon is shutting down");
    const store = this.mustStore();
    const items: CellWorkVerifyAllResult["items"] = [];
    for (const bundle of retention.bundlesOnDisk()) {
      const bee = bundle.cell ? store.getBee(bundle.cell.sourceBeeId) : null;
      if (!bundle.cell) {
        items.push({ beeId: null, beeName: null, cellId: bundle.cellId, status: "orphaned", bundleBytes: bundle.bytes, commits: 0, paths: 0, stashes: 0, problem: "no registry row" });
        continue;
      }
      const result = await retention.verifyWork(bundle.cell);
      const report = result.report;
      const status: CellWorkVerifyAllResult["items"][number]["status"] = result.error != null || report == null ? "failed" : report.record == null ? "no_bundle" : report.ok ? "ok" : "failed";
      items.push({ beeId: bundle.cell.sourceBeeId, beeName: bee?.name ?? null, cellId: bundle.cellId, status, bundleBytes: report?.bundleBytes ?? bundle.bytes, commits: report?.record?.commits ?? 0, paths: report?.record?.paths ?? 0, stashes: report?.record?.stashes.length ?? 0, problem: result.error ?? report?.problems[0] ?? null });
    }
    const totals = { bundles: items.length, ok: items.filter((i) => i.status === "ok").length, failed: items.filter((i) => i.status === "failed").length, orphaned: items.filter((i) => i.status === "orphaned").length, bytes: items.reduce((s, i) => s + i.bundleBytes, 0) };
    this.log(`cell.work.verify all=true bundles=${totals.bundles} ok=${totals.ok} failed=${totals.failed} orphaned=${totals.orphaned}`);
    return { items, totals };
  }

  /** `cell.work.rewrite` — existing bundles cut against the landing targets without their Cells; a dry run unless `apply`. */
  private async rpcCellWorkRewrite(params: Record<string, unknown>): Promise<CellWorkRewriteResult> {
    if (params.all !== undefined && typeof params.all !== "boolean") throw new RpcError("invalid_request", "cell.work.rewrite: all must be a boolean when given");
    if (params.apply !== undefined && typeof params.apply !== "boolean") throw new RpcError("invalid_request", "cell.work.rewrite: apply must be a boolean when given");
    const apply = params.apply === true;
    const retention = this.retention;
    if (!retention) throw new RpcError("node_stopped", "daemon is shutting down");
    const store = this.mustStore();
    let targets: Array<{ cellId: string; bytes: number; cell: CellRow | null }>;
    if (params.all === true) targets = retention.bundlesOnDisk();
    else {
      const beeId = this.requireBee(params);
      const bee = store.getBee(beeId);
      const cell = bee?.cellId ? store.getCell(bee.cellId) : null;
      if (!bee || bee.substrate !== "cell" || !cell) throw new RpcError("invalid_request", `cell.work.rewrite: bee ${beeId} has no Cell allocation`);
      targets = [{ cellId: cell.id, bytes: cell.workBundleBytes ?? 0, cell }];
    }
    const items: CellWorkRewriteResult["items"] = [];
    for (const target of targets) {
      const bee = target.cell ? store.getBee(target.cell.sourceBeeId) : null;
      if (!target.cell) {
        items.push({ beeId: null, beeName: null, cellId: target.cellId, status: "orphaned", oldBytes: target.bytes, newBytes: null, oldPrerequisites: 0, newPrerequisites: 0, missing: [], problems: ["no registry row"] });
        continue;
      }
      const result = await retention.rewriteWork(target.cell, apply);
      const o = result.outcome;
      if (o == null) {
        items.push({ beeId: target.cell.sourceBeeId, beeName: bee?.name ?? null, cellId: target.cellId, status: "failed", oldBytes: target.bytes, newBytes: null, oldPrerequisites: 0, newPrerequisites: 0, missing: [], problems: [result.error ?? "worker failed"] });
        continue;
      }
      if (o.status === "rewritten" && target.cell.workBundleAt != null) {
        try {
          store.recordCellWork(target.cell.id, { at: target.cell.workBundleAt, sha: target.cell.workBundleSha, bytes: o.newBytes ?? target.bytes });
        } catch (err) {
          o.problems.push(`registry: ${err instanceof Error ? err.message : String(err)}`);
        }
      }
      items.push({ beeId: target.cell.sourceBeeId, beeName: bee?.name ?? null, cellId: target.cellId, status: o.status, oldBytes: o.oldBytes, newBytes: o.newBytes, oldPrerequisites: o.oldPrerequisites.length, newPrerequisites: o.newPrerequisites.length, missing: o.missing, problems: o.problems });
    }
    const totals = {
      bundles: items.length,
      rewrite: items.filter((i) => i.status === "rewrite" || i.status === "rewritten").length,
      unchanged: items.filter((i) => i.status === "unchanged").length,
      unrestorable: items.filter((i) => i.status === "unrestorable").length,
      failed: items.filter((i) => i.status === "failed" || i.status === "orphaned").length,
      bytesBefore: items.reduce((s, i) => s + i.oldBytes, 0),
      bytesAfter: items.reduce((s, i) => s + (i.newBytes ?? i.oldBytes), 0),
    };
    this.log(`cell.work.rewrite dry_run=${!apply} bundles=${totals.bundles} rewrite=${totals.rewrite} unchanged=${totals.unchanged} unrestorable=${totals.unrestorable} failed=${totals.failed} bytes_before=${totals.bytesBefore} bytes_after=${totals.bytesAfter}`);
    return { dryRun: !apply, items, totals };
  }

  /** `cell.work.verify` — one bee's work bundle restored into a throwaway directory from its origin and compared; nothing is written. */
  private async rpcCellWorkVerify(params: Record<string, unknown>): Promise<CellWorkVerifyResult> {
    const beeId = this.requireBee(params);
    const store = this.mustStore();
    const bee = store.getBee(beeId);
    const cell = bee?.cellId ? store.getCell(bee.cellId) : null;
    if (!bee || bee.substrate !== "cell" || !cell) throw new RpcError("invalid_request", `cell.work.verify: bee ${beeId} has no Cell allocation`);
    const retention = this.retention;
    if (!retention) throw new RpcError("node_stopped", "daemon is shutting down");
    const bundlePath = join(cellWorkRootForCells(this.cfg.cellsRoot), `${cell.id}.bundle`);
    const result = await retention.verifyWork(cell);
    if (result.error != null) throw new RpcError("runtime_refused", `cell.work.verify: ${result.error}`);
    const report = result.report!;
    const record = report.record;
    const status: CellWorkVerifyResult["status"] = record == null ? "no_bundle" : report.ok ? "ok" : "failed";
    this.log(`cell.work.verify bee=${beeId} cell=${cell.id} status=${status} refs=${report.refs.length} problems=${report.problems.length}${report.problems.length > 0 ? ` first=${JSON.stringify(report.problems[0])}` : ""}`);
    return {
      cell, status, bundlePath, bundleBytes: report.bundleBytes, createdAt: record?.createdAt ?? null,
      commits: record?.commits ?? 0, paths: record?.paths ?? 0, stashes: record?.stashes.length ?? 0,
      prerequisites: report.prerequisites, refs: report.refs, workTree: report.workTree, indexTree: report.indexTree, connectivity: report.connectivity, problems: report.problems,
    };
  }

  /** `cell.keep.remove` — delete kept ignored files of one bee's evicted Cell, or of every Cell that is not active. */
  private async rpcCellKeepRemove(params: Record<string, unknown>): Promise<CellKeepRemoveResult> {
    if (params.all !== undefined && typeof params.all !== "boolean") throw new RpcError("invalid_request", "cell.keep.remove: all must be a boolean when given");
    const retention = this.retention;
    if (!retention) throw new RpcError("node_stopped", "daemon is shutting down");
    if (params.all === true) return retention.removeKept({ all: true });
    const beeId = this.requireBee(params);
    const bee = this.mustStore().getBee(beeId);
    if (!bee || bee.substrate !== "cell") throw new RpcError("invalid_request", `cell.keep.remove: bee ${beeId} has no Cell allocation`);
    return retention.removeKept({ beeId });
  }

  /**
   * `cell.evict` — reclaim ONE bee's Cell checkout now, keeping the bee. Its
   * work is saved as a verified bundle first; work that cannot be saved is a
   * refusal, `force` or not. A live runtime or in-flight Cell operation is a
   * typed refusal. Refused is a RESULT, never an error.
   */
  private async rpcCellEvict(params: Record<string, unknown>): Promise<CellEvictResult> {
    const beeId = this.requireBee(params);
    const store = this.mustStore();
    if (params.force !== undefined && typeof params.force !== "boolean") {
      throw new RpcError("invalid_request", "cell.evict: force must be a boolean when given");
    }
    const bee = store.getBee(beeId);
    const row = bee?.cellId ? store.getCell(bee.cellId) : null;
    if (!bee || bee.substrate !== "cell" || !row || row.state === "removed" || row.state === "removing") {
      throw new RpcError("invalid_request", `cell.evict: bee ${beeId} has no Cell allocation`);
    }
    if (row.state === "evicted") return { cell: row, status: "absent", forced: false, report: null, bytes: null, envFiles: [], keptPaths: [], reason: null, workBundle: null };
    if (row.state !== "active") {
      throw new RpcError("invalid_request", `cell.evict: cell ${row.id} is ${row.state}; retained allocations use cell.retained.remove`);
    }
    this.releaseAbsentCellOps(row.id);
    if (this.cellHasInFlightOp(row.id)) throw new RpcError("runtime_refused", `cell ${row.id} has an in-flight Cell operation`);
    if (bee.activeMoveId) throw new RpcError("move_in_progress", `bee ${beeId} has a move in flight`);
    if (bee.activeHandoffId) throw new RpcError("handoff_in_progress", `bee ${beeId} has a handoff in flight`);
    const rt = store.currentRuntime(beeId);
    if ((rt && rt.state !== "stopped") || (rt && this.driver?.hasProcess(beeId, rt.generation))) {
      throw new RpcError("runtime_refused", `bee ${beeId} has a live runtime (${rt.state}); stop it before evicting its cell`);
    }
    const retention = this.retention;
    if (!this.driver || !retention) throw new RpcError("node_stopped", "daemon is shutting down");
    const { outcome, item } = await retention.evictForOperator(row.id);
    const report = item.report;
    const workBundle = outcome.workBundle ?? null;
    if (outcome.status === "absent") {
      const current = store.getCell(row.id);
      const evicted = current?.state === "active" ? store.evictCell(row.id, { head: null, bytes: null, reason: "operator" }) : current;
      this.cells?.forgetCell(beeId);
      this.removeBeeTmp(beeId);
      return { cell: evicted ?? null, status: "absent", forced: false, report: null, bytes: null, envFiles: [], keptPaths: [], reason: null, workBundle: null };
    }
    if (outcome.status === "evicted") {
      const forced = report?.dirty === true;
      this.log(`cell.evict bee=${beeId} cell=${row.id} forced=${forced} head=${item.head ?? "-"} env_files=${outcome.envFiles.length} kept=${outcome.keptPaths.length}${workBundle ? ` work_bundle=${workBundle.bytes} work_commits=${workBundle.commits} work_paths=${workBundle.paths}` : ""}`);
      void retention.sweep();
      return { cell: store.getCell(row.id) ?? null, status: "evicted", forced, report, bytes: null, envFiles: outcome.envFiles, keptPaths: outcome.keptPaths, reason: outcome.reason, workBundle };
    }
    if (outcome.status === "failed") throw new RpcError("runtime_refused", `cell.evict: ${outcome.reason ?? "failed"}`);
    this.log(`cell.evict bee=${beeId} refused reason=${outcome.reason ?? "-"} dirty=${JSON.stringify(report)}`);
    return { cell: store.getCell(row.id) ?? row, status: "refused", forced: false, report, bytes: null, envFiles: [], keptPaths: [], reason: outcome.reason, workBundle: null };
  }

  private async backfillCellRegistry(store: CoreStore, pacer: LoopPacer): Promise<void> {
    for (const bee of store.eachBee()) {
      await pacer.pace();
      if (bee.substrate !== "cell" || bee.cellId) continue;
      try {
        const wrapperDir = dirname(bee.cwd);
        const ledger = readLedger(join(wrapperDir, "box", "cell.json"));
        if (!ledger || ledger.beeId !== bee.id) {
          this.log(`cell.backfill_skip bee=${bee.id} reason=no_ledger`);
          continue;
        }
        const parsed = parseSpaceName(ledger.spaceName);
        if (!parsed) {
          this.log(`cell.backfill_skip bee=${bee.id} reason=malformed_space`);
          continue;
        }
        const identity = localRepoIdentity(ledger.origin) ?? localRepoIdentity(bee.cwd);
        if (!identity) {
          this.log(`cell.backfill_skip bee=${bee.id} reason=no_git_identity`);
          continue;
        }
        store.putCell({
          sourceBeeId: bee.id,
          originRepo: ledger.origin,
          sha: ledger.sha,
          wrapper: ledger.wrapper || basename(wrapperDir),
          spaceName: ledger.spaceName,
          spaceDir: bee.cwd,
          gitCommonDirRealpath: identity.gitCommonDirRealpath,
          objectFormat: identity.objectFormat,
          sandbox: ledger.sandbox ?? null,
        });
        this.log(`cell.backfill bee=${bee.id} space=${bee.cwd}`);
      } catch (err) {
        this.log(`cell.backfill_failed bee=${bee.id} ${err instanceof Error ? err.message : String(err)}`);
      }
    }
  }

  private sourceProcessAbsent(beeId: string, generation: number): boolean {
    if (this.driver?.hasProcess(beeId, generation)) return false;
    const rt = this.mustStore().currentRuntime(beeId);
    if (!rt || rt.generation !== generation) return true;
    if (rt.pid != null) {
      const binding = this.mustStore().runtimeProcessIdentity(beeId, generation);
      if (binding.kind === "bound" && verifyProcessIdentity(rt.pid, binding.identity)) return false;
      if (pidAlive(rt.pid)) {
        this.log(`move.source_pid_unverified bee=${beeId} gen=${generation} pid=${rt.pid}`);
        return false;
      }
    }
    return rt.state === "stopped";
  }

  private claudeHomeFor(bee: BeeRow): string {
    const key = homeEnvFor("claude");
    if (bee.account) {
      if (!this.accounts) {
        throw new ContinuationUnsupportedError(`account-bound bee ${bee.id} has no account manager`);
      }
      const account = this.mustStore().getAccount(bee.account);
      if (!account) {
        throw new ContinuationUnsupportedError(`account-bound bee ${bee.id} references unknown account ${bee.account}`);
      }
      const env = this.accounts.homeEnvOf(account);
      const home = key ? env[key] : undefined;
      if (!home) {
        throw new ContinuationUnsupportedError(`account ${bee.account} has no Claude home`);
      }
      return home;
    }
    const fromBee = key ? bee.env[key] : undefined;
    if (fromBee) return fromBee;
    return join(homedir(), ".claude");
  }

  private relocateMoveSession(move: BeeMoveRow, bee: BeeRow): "copied" | "present" | "none" {
    if (bee.agent !== "claude") return "none";
    const seed = bee.providerSessionId ?? bee.forkSeed;
    if (!seed) {
      throw new ContinuationUnsupportedError(
        `claude move ${move.id} has no provider session id; refusing a fresh conversation as continuity`,
      );
    }
    return relocateClaudeSession({
      home: this.claudeHomeFor(bee),
      sessionId: seed,
      fromCwd: move.from.cwd,
      toCwd: move.to.cwd,
      moveId: move.id,
    });
  }

  private validateMoveDestination(move: BeeMoveRow, _bee: BeeRow): void {
    const cwd = move.to.cwd;
    if (!existsSync(cwd)) {
      throw new Error(`destination ${cwd} no longer exists`);
    }
    const identity = localRepoIdentity(cwd);
    const cell = this.mustStore().getCell(move.retainedCellId);
    if (!identity || !cell) {
      throw new Error(`destination ${cwd} is not a git checkout of the retained cell origin`);
    }
    if (
      identity.gitCommonDirRealpath !== cell.repository.gitCommonDirRealpath
      || identity.objectFormat !== cell.repository.objectFormat
    ) {
      throw new Error(`destination repository at ${cwd} no longer matches the retained cell origin`);
    }
    if (move.observedHead) {
      const head = revParse(cwd, "HEAD");
      if (head !== move.observedHead) {
        throw new Error(`destination HEAD at ${cwd} no longer matches observedHead`);
      }
    }
  }

  private localMoveNodeRefused(params: Record<string, unknown>, destination: Record<string, unknown>): void {
    for (const raw of [params.node, destination.node]) {
      if (raw == null) continue;
      if (typeof raw !== "string") {
        throw new RpcError("invalid_request", "bee.move: node must be a string when given");
      }
      const v = raw.trim().toLowerCase();
      if (v === "" || v === "local" || v === "this") continue;
      throw new RpcError("remote_move_unsupported", "bee.move: only the local node is supported");
    }
  }

  private rpcBeeMove(params: Record<string, unknown>): BeeMoveResult {
    const store = this.mustStore();
    const beeId = this.requireBee(params);
    const bee = store.getBee(beeId);
    if (!bee) throw new RpcError("bee_not_found", `bee not found: ${beeId}`);
    const dest = params.destination;
    if (!dest || typeof dest !== "object" || Array.isArray(dest)) {
      throw new RpcError("invalid_request", "bee.move: destination is required");
    }
    const destination = dest as Record<string, unknown>;
    if (destination.kind !== "local_checkout") {
      throw new RpcError("remote_move_unsupported", "bee.move: only local_checkout is supported");
    }
    this.localMoveNodeRefused(params, destination);
    const cwd = destination.cwd;
    if (typeof cwd !== "string" || !isAbsolute(cwd)) {
      throw new RpcError("invalid_request", "bee.move: destination.cwd must be an absolute directory");
    }
    const expectedRaw = params.expected;
    if (!expectedRaw || typeof expectedRaw !== "object" || Array.isArray(expectedRaw)) {
      throw new RpcError("invalid_request", "bee.move: expected {placementVersion, cellId} is required");
    }
    const expected = expectedRaw as { placementVersion?: unknown; cellId?: unknown };
    if (typeof expected.placementVersion !== "number" || typeof expected.cellId !== "string") {
      throw new RpcError("invalid_request", "bee.move: expected.placementVersion and expected.cellId are required");
    }
    const key = this.idempotencyKeyOf(params);
    if (key == null) throw new RpcError("invalid_request", "bee.move: idempotencyKey is required");
    const repo = destination.repository as Record<string, unknown> | undefined;
    const observedHead = destination.observedHead;
    if (typeof observedHead !== "string" || observedHead.length === 0) {
      throw new RpcError("invalid_request", "bee.move: destination.observedHead is required");
    }
    if (
      !repo || repo.version !== 1
      || typeof repo.gitCommonDirRealpath !== "string" || repo.gitCommonDirRealpath.length === 0
      || (repo.objectFormat !== "sha1" && repo.objectFormat !== "sha256")
    ) {
      throw new RpcError("invalid_request", "bee.move: destination.repository {version:1, gitCommonDirRealpath, objectFormat} is required");
    }
    const repository = {
      version: 1 as const,
      gitCommonDirRealpath: repo.gitCommonDirRealpath,
      objectFormat: repo.objectFormat as "sha1" | "sha256",
    };
    const requestHash = hashBeeMoveRequest({
      beeId,
      expected: { placementVersion: expected.placementVersion, cellId: expected.cellId },
      destination: { kind: "local_checkout", cwd, repository, observedHead },
    });
    const existing = store.getBeeMoveByKey(key);
    if (existing) {
      if (existing.requestHash !== requestHash) throw new RpcError("idempotency_conflict", "idempotency key already bound to a different request");
      return { ...toBeeMoveView(existing), deduped: true };
    }
    const continuationOk = (MOVE_CONTINUATION_AGENTS as readonly string[]).includes(bee.agent)
      || (bee.agent === "stub" && this.cfg.cellMoveAllowStub);
    if (!continuationOk) {
      throw new RpcError("continuation_unsupported", `bee.move: agent '${bee.agent}' cannot continue a conversation in a new cwd`);
    }
    if (!existsSync(cwd)) {
      throw new RpcError("invalid_request", "bee.move: destination.cwd must be an existing absolute directory");
    }
    const cell = store.getCell(expected.cellId);
    if (!cell || cell.state === "removed") throw new RpcError("cell_not_found", `cell not found: ${expected.cellId}`);
    const identity = localRepoIdentity(cwd);
    if (!identity) throw new RpcError("repo_mismatch", `bee.move: ${cwd} is not a git checkout`);
    if (
      identity.gitCommonDirRealpath !== repository.gitCommonDirRealpath
      || identity.objectFormat !== repository.objectFormat
      || identity.gitCommonDirRealpath !== cell.repository.gitCommonDirRealpath
      || identity.objectFormat !== cell.repository.objectFormat
    ) {
      throw new RpcError("repo_mismatch", "bee.move: destination is not the same origin checkout");
    }
    const head = revParse(cwd, "HEAD");
    if (head !== observedHead) {
      throw new RpcError("repo_mismatch", "bee.move: destination HEAD does not match observedHead");
    }
    const move = store.admitBeeMove({
      beeId,
      idempotencyKey: key,
      requestHash,
      expected: { placementVersion: expected.placementVersion, cellId: expected.cellId },
      destinationCwd: cwd,
      observedHead,
    });
    this.log(`bee.move bee=${beeId} move=${move.id} phase=${move.phase} dest=${cwd}`);
    return toBeeMoveView(move);
  }

  private rpcBeeMoveGet(params: Record<string, unknown>): BeeMoveResult {
    const moveId = this.param(params, "moveId");
    const move = this.mustStore().getBeeMove(moveId);
    if (!move) throw new RpcError("invalid_request", `bee.move.get: unknown move ${moveId}`);
    return toBeeMoveView(move);
  }

  // -------------------------------------------------------------------------
  // v23 — durable session handoff
  // -------------------------------------------------------------------------

  /**
   * `bee.handoff`: validate everything the daemon owns (target harness spec +
   * adapter, args shape, target account for the TARGET harness, stopAt) with
   * the source untouched, then admit through the core (dedupe by key, CAS on
   * expected.generation, fence, enqueue the stop). Summarization and the
   * switch run later in the daemon loop, never here.
   */
  private async rpcBeeHandoffWithAdmission(params: Record<string, unknown>): Promise<BeeHandoffResult> {
    const key = this.idempotencyKeyOf(params);
    if (key && this.mustStore().getBeeHandoffByKey(key)) return this.rpcBeeHandoff(params);
    const bee = typeof params.beeId === "string" ? this.mustStore().getBee(params.beeId) : null;
    const target = params.target && typeof params.target === "object" && !Array.isArray(params.target)
      ? params.target as Record<string, unknown>
      : null;
    const targetAgent = typeof target?.agent === "string" ? target.agent : null;
    const automatic = target?.account === undefined || target?.account === "auto";
    if (bee && targetAgent && automatic && this.accounts && !this.allocationClaimParam(params)
      && this.accounts.allocationMode() === "shadow") {
      await this.accounts.ensureFreshAdmissionLimits(targetAgent, {
        model: this.modelParamOf({ args: Array.isArray(target?.args) ? target.args : [] }, targetAgent),
      });
    }
    return this.rpcBeeHandoff(params);
  }

  private rpcBeeHandoff(params: Record<string, unknown>): BeeHandoffResult {
    const store = this.mustStore();
    const key = this.idempotencyKeyOf(params);
    if (key == null) throw new RpcError("invalid_request", "bee.handoff: idempotencyKey is required");
    const beeId = this.param(params, "beeId");
    const expectedRaw = params.expected;
    if (expectedRaw === null || typeof expectedRaw !== "object" || Array.isArray(expectedRaw)) {
      throw new RpcError("invalid_request", "bee.handoff: expected {generation, agent?} is required");
    }
    const expectedObj = expectedRaw as Record<string, unknown>;
    if (typeof expectedObj.generation !== "number" || !Number.isInteger(expectedObj.generation) || expectedObj.generation < 0) {
      throw new RpcError("invalid_request", "bee.handoff: expected.generation must be a non-negative integer");
    }
    if (expectedObj.agent !== undefined && (typeof expectedObj.agent !== "string" || expectedObj.agent.length === 0)) {
      throw new RpcError("invalid_request", "bee.handoff: expected.agent must be a non-empty string when given");
    }
    const expected: { generation: number; agent?: string } = {
      generation: expectedObj.generation,
      ...(typeof expectedObj.agent === "string" ? { agent: expectedObj.agent } : {}),
    };
    const targetRaw = params.target;
    if (targetRaw === null || typeof targetRaw !== "object" || Array.isArray(targetRaw)) {
      throw new RpcError("invalid_request", "bee.handoff: target {agent, args?, account?} is required");
    }
    const targetObj = targetRaw as Record<string, unknown>;
    const targetAgent = this.param(targetObj, "agent");
    const instruction = params.instruction === undefined || params.instruction === null
      ? null
      : this.param(params, "instruction");
    const stopAtRaw = params.stopAt ?? "idle";
    if (typeof stopAtRaw !== "string" || !(BEE_HANDOFF_STOP_AT as readonly string[]).includes(stopAtRaw)) {
      throw new RpcError("invalid_request", `bee.handoff: stopAt must be one of ${BEE_HANDOFF_STOP_AT.join("|")}`);
    }
    const stopAt = stopAtRaw as BeeHandoffStopAt;
    const wakeRaw = params.wake ?? "now";
    if (typeof wakeRaw !== "string" || !(BEE_HANDOFF_WAKES as readonly string[]).includes(wakeRaw)) {
      throw new RpcError("invalid_request", `bee.handoff: wake must be one of ${BEE_HANDOFF_WAKES.join("|")}`);
    }
    const wake = wakeRaw as BeeHandoffWake;
    const seedRaw = params.seed ?? (wake === "on_mail" ? "none" : "extractive");
    if (typeof seedRaw !== "string" || !(BEE_HANDOFF_SEEDS as readonly string[]).includes(seedRaw)) {
      throw new RpcError("invalid_request", `bee.handoff: seed must be one of ${BEE_HANDOFF_SEEDS.join("|")}`);
    }
    const seed = seedRaw as BeeHandoffSeed;
    if (wake === "on_mail" && seed !== "none") {
      throw new RpcError("invalid_request", "bee.handoff: wake 'on_mail' requires seed 'none'");
    }
    let envPatch: Record<string, string | null> | undefined;
    if (targetObj.env !== undefined) {
      if (targetObj.env === null || typeof targetObj.env !== "object" || Array.isArray(targetObj.env)) {
        throw new RpcError("invalid_request", "bee.handoff: target.env must be an object of environment variables");
      }
      envPatch = {};
      for (const [name, value] of Object.entries(targetObj.env as Record<string, unknown>)) {
        if (!ENV_NAME.test(name)) {
          throw new RpcError("invalid_request", `bee.handoff: ${JSON.stringify(name)} is not an environment variable name`);
        }
        if (value !== null && typeof value !== "string") {
          throw new RpcError("invalid_request", `bee.handoff: target.env.${name} must be a string, or null to remove it`);
        }
        envPatch[name] = value;
      }
    }
    const bee = store.getBee(beeId);
    if (!bee) throw new RpcError("bee_not_found", `bee not found: ${beeId}`);
    const existing = store.getBeeHandoffByKey(key);
    // Replays expand omitted defaults against the original source, even after
    // this or a later handoff has changed the bee's harness, args or account.
    const source = existing?.from ?? bee;
    // Args: explicit wins; omitted keeps the bee's args for a same-family
    // handoff and drops them across families (they name another CLI's flags).
    const args = targetObj.args === undefined
      ? (targetAgent === source.agent ? source.args : null)
      : this.argsParam(targetObj, "bee.handoff", true);
    const accountRequest = targetObj.account === undefined
      ? (targetAgent === source.agent && source.account ? source.account : "auto")
      : this.accountParam(targetObj);
    const allocationClaim = this.allocationClaimParam(params);
    const connectorsAttestation = parseClaudeConnectorsAttestation(params[CLAUDE_CONNECTORS_ATTESTATION_PARAM], "bee.handoff");
    const hasOptions = wake !== "now" || seed !== "extractive" || envPatch !== undefined || connectorsAttestation !== undefined;
    const requestShape = {
      beeId,
      expected,
      target: { agent: targetAgent, args, account: accountRequest, ...(envPatch === undefined ? {} : { env: envPatch }) },
      instruction,
      stopAt,
      ...(wake !== "now" ? { wake } : {}),
      ...(seed !== "extractive" ? { seed } : {}),
      allocationClaimId: allocationClaim?.id ?? null,
      ...(connectorsAttestation !== undefined ? { claudeConnectorsAttestation: connectorsAttestation } : {}),
    };
    const requestHash = hashBeeHandoffRequest(requestShape);
    if (existing) {
      // v28 added the claim identity to the hash. An old pre-v28 automatic
      // handoff had no such field; keep that exact keyed replay valid.
      const legacyHash = allocationClaim || hasOptions
        ? null
        : hashBeeHandoffRequest({ beeId, expected, target: { agent: targetAgent, args, account: accountRequest }, instruction, stopAt });
      if (existing.requestHash !== requestHash && existing.requestHash !== legacyHash) {
        throw new RpcError("idempotency_conflict", "idempotency key already bound to a different bee.handoff request");
      }
      const replayAdmission = store.getAccountAdmissionByRequestKey(`account-admission:handoff:${key}`);
      return { ...toBeeHandoffView(existing), deduped: true,
        ...(allocationClaim ? { allocation: allocationClaim.allocation, allocationClaimId: allocationClaim.id } : {}),
        ...(!allocationClaim && replayAdmission ? { allocation: replayAdmission.receipt as unknown as AccountAllocationReceipt } : {}) };
    }
    if (bee.lifecycle !== "active") {
      throw new RpcError("lifecycle_refused", `bee.handoff: bee ${beeId} is ${bee.lifecycle}; unarchive it first`);
    }
    if (bee.activeHandoffId) throw new RpcError("handoff_in_progress", `bee ${beeId} already has an in-flight handoff ${bee.activeHandoffId}`);
    if (bee.activeMoveId) throw new RpcError("move_in_progress", `bee ${beeId} has an in-flight move ${bee.activeMoveId}`);
    const targetSpec = this.cfg.agents[targetAgent];
    const targetAdapter = targetSpec?.adapter ?? targetAgent;
    if (!targetSpec || !(ADAPTER_NAMES as readonly string[]).includes(targetAdapter)) {
      throw new RpcError("invalid_request", `bee.handoff: unknown target agent '${targetAgent}' (no spawn spec/adapter configured)`);
    }
    return store.transact(() => {
      const claim = allocationClaim;
      const automatic = targetObj.account === undefined || targetObj.account === "auto";
      if (claim && !automatic) throw new RpcError("invalid_request", "bee.handoff: allocationClaim requires an automatic target account");
      const claimedAccount = claim
        ? this.accountFromClaim(
            claim, "handoff", targetAgent, beeId, expected.generation, source.account,
            this.modelParamOf({ args: args ?? [] }, targetAgent),
          )
        : null;
      if (automatic && this.accounts && !claim && this.accounts.allocationMode() === "active") {
        this.ownerClaimRequired(targetAgent, "handoff");
      }
      const inherited = !claim && targetObj.account === undefined && targetAgent === source.agent && source.account && this.accounts
        ? this.accounts.admitNewWork(targetAgent, {
            operation: "handoff",
            requestKey: key,
            model: this.modelParamOf({ args: args ?? [] }, targetAgent),
            context: this.allocationContextParam(params),
            onlyAccountIds: new Set([source.account]),
            beeId,
            sourceAccount: source.account,
            reconcileAfterGeneration: expected.generation,
          })
        : null;
      if (inherited && !inherited.ok) {
        throw new RpcError(inherited.code, inherited.message, { allocation: inherited.receipt as unknown as Record<string, unknown> });
      }
      const resolved = claimedAccount
        ? { account: claimedAccount, reason: "allocator owner claim", allocation: claim!.allocation, claim, reservationId: undefined }
        : inherited?.ok
        ? { account: inherited.account, reason: inherited.reason, allocation: inherited.receipt, reservationId: inherited.reservation?.id }
        : this.resolveSpawnAccount(accountRequest, targetAgent,
            { args: args ?? [], allocationContext: params.allocationContext, allocationClaim: params.allocationClaim, tags: bee.tags, parentId: bee.parentId },
            key, "handoff", expected.generation, source.account, beeId);
      const { account, reason, allocation, reservationId } = resolved;
      // The switch installs the target account's home env over the bee's own
      // env minus the SOURCE harness home key (a Codex home must not leak into
      // a Claude runtime and vice versa).
      const env = { ...bee.env };
      if (envPatch) {
        for (const [name, value] of Object.entries(envPatch)) {
          if (value === null) delete env[name];
          else env[name] = value;
        }
      }
      const sourceHomeKey = homeEnvFor(bee.agent);
      if (sourceHomeKey) delete env[sourceHomeKey];
      const targetHomeKey = homeEnvFor(targetAgent);
      if (targetHomeKey) delete env[targetHomeKey];
      const targetEnv = { ...env, ...(account && this.accounts ? this.accounts.homeEnvOf(account) : {}) };
      // The target segment's log lives beside the bee's canonical Honeybee log
      // (never beside a foreign/imported transcript path).
      const nextOrdinal = (store.currentTranscriptSegment(beeId)?.ordinal ?? 0) + 1;
      const targetSessionLogPath = segmentSessionLogPath(this.canonicalSessionLogPath(beeId), nextOrdinal);
      const handoff = store.admitBeeHandoff({
        beeId,
        idempotencyKey: key,
        requestHash,
        expected,
        target: { agent: targetAgent, args, account: account?.id ?? null, env: targetEnv },
        instruction,
        stopAt,
        wake,
        seed,
        targetSessionLogPath,
      });
      if (claim) this.consumeAccountClaim(claim, beeId);
      else if (reservationId) store.bindAccountAdmission(reservationId, beeId);
      if (connectorsAttestation !== undefined) {
        const grant = connectorsAttestation === null ? null : this.claudeConnectorsGrantFor(beeId, targetAdapter, account?.id ?? null, connectorsAttestation);
        store.stageClaudeConnectorsGrant(handoff.id, grant);
        this.log(`claude.connectors.staged bee=${beeId} via=bee.handoff handoff=${handoff.id} grant=${grant ? `purpose=${grant.purpose} personalHome=${grant.personalHome}` : "revoked"}`);
      }
      this.log(
        `bee.handoff bee=${beeId} handoff=${handoff.id} ${bee.agent}→${targetAgent} gen=${handoff.sourceGeneration} stopAt=${stopAt} account=${account?.id ?? "-"}${reason ? ` reason=${JSON.stringify(reason)}` : ""}`,
      );
      return { ...toBeeHandoffView(handoff), ...(allocation ? { allocation } : {}),
        ...(claim ? { allocationClaimId: claim.id } : {}) };
    });
  }

  /** A session log path this daemon owns (under its sessionLogDir); anything else is foreign evidence. */
  private ownedSessionLogPath(path: string | null): string | null {
    if (!path) return null;
    const dir = resolve(this.cfg.sessionLogDir);
    const target = resolve(path);
    return target.startsWith(`${dir}/`) ? target : null;
  }

  /** The canonical Honeybee session log for a bee (segment 0), whatever the row says. */
  private canonicalSessionLogPath(beeId: string): string {
    return join(this.cfg.sessionLogDir, `${beeId}.jsonl`);
  }

  // -------------------------------------------------------------------------
  // v24 — durable per-bee action queue
  // -------------------------------------------------------------------------

  private objectParam(params: Record<string, unknown>, key: string, verb: string): Record<string, unknown> | undefined {
    const v = params[key];
    if (v === undefined || v === null) return undefined;
    if (typeof v !== "object" || Array.isArray(v)) throw new RpcError("invalid_request", `${verb}: ${key} must be an object`);
    return v as Record<string, unknown>;
  }

  private optionalBool(params: Record<string, unknown>, key: string, verb: string): boolean {
    const v = params[key];
    if (v === undefined || v === null) return false;
    if (typeof v !== "boolean") throw new RpcError("invalid_request", `${verb}: ${key} must be a boolean when given`);
    return v;
  }

  private optionalString(params: Record<string, unknown>, key: string, verb: string): string | null {
    const v = params[key];
    if (v === undefined || v === null) return null;
    if (typeof v !== "string") throw new RpcError("invalid_request", `${verb}: ${key} must be a string when given`);
    return v;
  }

  private actionQueueView(store: CoreStore, beeId: string): ActionQueueView {
    const queue = store.getActionQueue(beeId);
    if (queue) return toActionQueueView(queue);
    const at = this.nowMs();
    return { beeId, paused: false, pausedAt: null, activeActionId: null, counts: emptyActionCounts(), createdAt: at, updatedAt: at };
  }

  private nowMs(): number {
    return Date.now();
  }

  private rpcActionEnqueue(params: Record<string, unknown>): ActionEnqueueResult {
    const store = this.mustStore();
    const beeId = this.requireBee(params);
    const key = this.idempotencyKeyOf(params);
    if (key == null) throw new RpcError("invalid_request", "action.enqueue: idempotencyKey is required");
    const rawItems = params.items;
    if (!Array.isArray(rawItems) || rawItems.length === 0) throw new RpcError("invalid_request", "action.enqueue: items must be a non-empty array");
    const items = rawItems.map((raw, index) => {
      if (raw === null || typeof raw !== "object" || Array.isArray(raw)) throw new RpcError("invalid_request", `action.enqueue: items[${index}] must be an object`);
      const item = raw as Record<string, unknown>;
      if (typeof item.kind !== "string" || item.kind.length === 0) throw new RpcError("invalid_request", `action.enqueue: items[${index}].kind is required`);
      const version = item.version === undefined || item.version === null ? null : item.version;
      if (version !== null && (typeof version !== "number" || !Number.isInteger(version) || version < 1)) {
        throw new RpcError("invalid_request", `action.enqueue: items[${index}].version must be a positive integer when given`);
      }
      const inputs = this.objectParam(item, "inputs", `action.enqueue items[${index}]`) ?? {};
      const clientRef = this.optionalString(item, "clientRef", `action.enqueue items[${index}]`);
      const title = this.optionalString(item, "title", `action.enqueue items[${index}]`);
      return { kind: item.kind, version, inputs, clientRef, title };
    });
    const requestHash = hashActionEnqueueRequest({ beeId, items });
    const res = store.enqueueActions({ beeId, idempotencyKey: key, requestHash, items });
    this.log(`action.enqueue bee=${beeId} key=${key} items=${items.map((i) => i.kind).join(",")} deduped=${res.deduped}`);
    const lane = store.listActionsOf(beeId);
    const queue = store.getActionQueue(beeId);
    return {
      actions: res.actions.map((row) => toActionView(row, lane, queue)),
      queue: this.actionQueueView(store, beeId),
      deduped: res.deduped,
    };
  }

  private rpcActionGet(params: Record<string, unknown>): ActionGetResult {
    const store = this.mustStore();
    const actionId = this.param(params, "actionId");
    if (!store.getAction(actionId)) throw new RpcError("action_not_found", `action not found: ${actionId}`);
    return { action: store.actionView(actionId) };
  }

  private rpcActionList(params: Record<string, unknown>): ActionListResult {
    const store = this.mustStore();
    const beeId = params.beeId === undefined || params.beeId === null ? undefined : this.requireBee(params);
    const statuses = this.stringListParam(params, "statuses", "action.list");
    if (statuses && statuses.some((s) => !(ACTION_STATUSES as readonly string[]).includes(s))) {
      throw new RpcError("invalid_request", `action.list: statuses must be among ${ACTION_STATUSES.join("|")}`);
    }
    return { actions: store.listActionViews({ ...(beeId ? { beeId } : {}), ...(statuses ? { statuses: statuses as ActionStatus[] } : {}) }) };
  }

  private rpcActionCancel(params: Record<string, unknown>): ActionCancelResult {
    const store = this.mustStore();
    const actionId = this.param(params, "actionId");
    if (!store.getAction(actionId)) throw new RpcError("action_not_found", `action not found: ${actionId}`);
    const force = this.optionalBool(params, "force", "action.cancel");
    const res = store.cancelAction(actionId, { force });
    this.log(`action.cancel action=${actionId} force=${force} applied=${res.applied} status=${res.action.status}`);
    return res;
  }

  private rpcActionRetry(params: Record<string, unknown>): ActionRetryResult {
    const store = this.mustStore();
    const actionId = this.param(params, "actionId");
    if (!store.getAction(actionId)) throw new RpcError("action_not_found", `action not found: ${actionId}`);
    const force = this.optionalBool(params, "force", "action.retry");
    const res = store.retryAction(actionId, { force });
    this.log(`action.retry action=${actionId} force=${force} attempt=${res.action.attempt} status=${res.action.status}`);
    return res;
  }

  /**
   * `action.complete` (bee.actions.complete.v1): the operator settles an open or failed agent action. For
   * `commit`, an omitted `commitSha` is read from the bee's checkout HEAD
   * (the Cell space for Cell bees, else the bee's cwd), with `branch` when
   * HEAD is on one; an unreadable HEAD is `invalid_request`.
   */
  private rpcActionComplete(params: Record<string, unknown>): ActionCompleteResult {
    const store = this.mustStore();
    const actionId = this.param(params, "actionId");
    const row = store.getAction(actionId);
    if (!row) throw new RpcError("action_not_found", `action not found: ${actionId}`);
    const raw = this.objectParam(params, "outputs", "action.complete") ?? {};
    const outputs: Record<string, string> = {};
    for (const [name, value] of Object.entries(raw)) {
      if (typeof value !== "string") throw new RpcError("invalid_request", `action.complete: outputs.${name} must be a string`);
      outputs[name] = value;
    }
    const detail = this.optionalString(params, "detail", "action.complete");
    // Refusals first: a closed or non-agent action never needs (or reads) a HEAD.
    if (row.kind === "commit" && deriveActionControls(row).complete && outputs.commitSha === undefined) {
      const dir = this.checkoutDirOf(store, row.beeId);
      const head = dir ? revParse(dir, "HEAD") : null;
      if (!head) {
        throw new RpcError("invalid_request", `action.complete: could not read the HEAD of bee ${row.beeId}'s checkout${dir ? ` (${dir})` : ""}; pass outputs.commitSha`);
      }
      outputs.commitSha = head;
      if (outputs.branch === undefined) {
        const branch = currentBranch(dir as string);
        if (branch) outputs.branch = branch;
      }
    }
    const res = store.completeAction(actionId, { outputs, detail });
    this.log(`action.complete action=${actionId} kind=${row.kind} attempt=${res.action.attempt} applied=${res.applied} status=${res.action.status}`);
    return res;
  }

  /** The directory holding the bee's working checkout: its Cell space when it is on a Cell, else its cwd. */
  private checkoutDirOf(store: CoreStore, beeId: string): string | null {
    const bee = store.getBee(beeId);
    if (!bee) return null;
    const dir = bee.substrate === "cell" ? (this.cells?.cellOf(beeId)?.paths.spaceDir ?? bee.cwd) : bee.cwd;
    return dir && existsSync(dir) ? dir : null;
  }

  private rpcActionReorder(params: Record<string, unknown>): ActionReorderResult {
    const store = this.mustStore();
    const beeId = this.requireBee(params);
    const order = this.stringListParam(params, "order", "action.reorder");
    if (!order) throw new RpcError("invalid_request", "action.reorder: order must be an array of action ids");
    const res = store.reorderActions(beeId, order);
    this.log(`action.reorder bee=${beeId} order=${order.join(",")}`);
    return res;
  }

  private rpcActionQueueControl(params: Record<string, unknown>, verb: "pause" | "resume"): ActionQueueControlResult {
    const store = this.mustStore();
    const beeId = this.requireBee(params);
    const res = verb === "pause" ? store.pauseActionQueue(beeId) : store.resumeActionQueue(beeId);
    this.log(`action.queue.${verb} bee=${beeId} applied=${res.applied}`);
    return res;
  }

  private rpcActionReportIdempotent(params: Record<string, unknown>): ActionReportResult | (ActionReportResult & { deduped: true }) {
    const key = this.idempotencyKeyOf(params);
    const store = this.mustStore();
    if (key != null) {
      const hit = store.lookupRpcResult(key);
      if (hit) {
        this.log(`rpc.dedup verb=action.report key=${key}`);
        return { ...(hit.result as ActionReportResult), deduped: true as const };
      }
    }
    const result = this.rpcActionReport(params);
    if (key != null) store.transact(() => store.recordRpcResult(key, "action.report", null, result));
    return result;
  }

  private rpcActionReport(params: Record<string, unknown>): ActionReportResult {
    const store = this.mustStore();
    const actionId = this.param(params, "actionId");
    if (!store.getAction(actionId)) throw new RpcError("action_not_found", `action not found: ${actionId}`);
    const attempt = this.numberParam(params, "attempt");
    const token = this.param(params, "token");
    const kind = params.kind;
    if (kind !== "progress" && kind !== "question" && kind !== "result") {
      throw new RpcError("invalid_request", "action.report: kind must be progress|question|result");
    }
    const beeId = this.optionalString(params, "beeId", "action.report");
    if (beeId !== null && !store.getBee(beeId)) throw new RpcError("bee_not_found", `bee not found: ${beeId}`);
    const executor = this.optionalString(params, "executor", "action.report");
    const outcome = params.outcome === undefined || params.outcome === null ? null : params.outcome;
    if (outcome !== null && outcome !== "succeeded" && outcome !== "failed" && outcome !== "uncertain") {
      throw new RpcError("invalid_request", "action.report: outcome must be succeeded|failed|uncertain");
    }
    if (kind === "result" && outcome === null) throw new RpcError("invalid_request", "action.report: result reports need an outcome");
    const question = this.objectParam(params, "question", "action.report");
    if (kind === "question" && (!question || typeof question.text !== "string" || question.text.length === 0)) {
      throw new RpcError("invalid_request", "action.report: question reports need question.text");
    }
    const failure = this.objectParam(params, "failure", "action.report");
    const res = store.reportAction({
      actionId,
      attempt,
      token,
      reporter: { beeId, executor },
      kind,
      note: this.optionalString(params, "note", "action.report"),
      question: question
        ? { text: String(question.text), options: this.stringListParam(question, "options", "action.report question") ?? null }
        : null,
      outcome: outcome as ActionReportOutcome | null,
      outputs: this.objectParam(params, "outputs", "action.report") ?? null,
      receipt: this.objectParam(params, "receipt", "action.report") ?? null,
      detail: this.optionalString(params, "detail", "action.report"),
      failure: failure
        ? {
            code: this.optionalString(failure, "code", "action.report failure"),
            detail: this.optionalString(failure, "detail", "action.report failure"),
            retryable: typeof failure.retryable === "boolean" ? failure.retryable : null,
          }
        : null,
    });
    this.log(`action.report action=${actionId} attempt=${attempt} kind=${kind}${outcome ? ` outcome=${outcome}` : ""} by=${beeId ?? executor ?? "?"} applied=${res.applied} status=${res.action.status}`);
    return res;
  }

  private rpcActionClaim(params: Record<string, unknown>): ActionClaimResult {
    const store = this.mustStore();
    const executor = this.param(params, "executor");
    const actionId = this.optionalString(params, "actionId", "action.claim");
    if (actionId !== null && !store.getAction(actionId)) throw new RpcError("action_not_found", `action not found: ${actionId}`);
    const beeId = params.beeId === undefined || params.beeId === null ? null : this.requireBee(params);
    const kinds = this.stringListParam(params, "kinds", "action.claim") ?? null;
    const res = store.claimAction({ executor, actionId, kinds, beeId });
    if (!res) return { claim: null };
    this.log(`action.claim executor=${executor} action=${res.action.id} attempt=${res.action.attempt} deduped=${res.deduped}`);
    return { claim: { action: res.action, attempt: res.action.attempt, token: res.token, resolvedInputs: res.resolvedInputs, deduped: res.deduped } };
  }

  /**
   * The Cell landing owner as the action scheduler sees it: registry + driver
   * facts, the real `captureWork`, and a read-only landed probe for recovery.
   */
  private cellCaptureExecutor(store: CoreStore): CellCaptureExecutor {
    const cellOf = (beeId: string) => {
      const bee = store.getBee(beeId);
      if (!bee || bee.substrate !== "cell" || !bee.cellId) return null;
      const row = store.getCell(bee.cellId);
      if (!row || row.state !== "active") return null;
      const cell = this.cells?.cellOf(beeId);
      if (!cell) return null;
      return { row, cell };
    };
    return {
      inspect: (beeId) => {
        const found = cellOf(beeId);
        if (!found) return null;
        this.releaseAbsentCellOps(found.row.id);
        return {
          cellId: found.row.id,
          originRepo: found.cell.originRepo,
          spaceDir: found.cell.paths.spaceDir,
          head: revParse(found.cell.paths.spaceDir, "HEAD"),
          busy: this.cellHasInFlightOp(found.row.id),
        };
      },
      capture: (beeId, opts) => {
        const cells = this.cells;
        if (!cells) throw new Error("daemon is shutting down");
        return cells.capture(beeId, opts);
      },
      landed: (beeId, opts) => {
        const found = cellOf(beeId);
        if (!found) return null;
        const tip = revParse(found.cell.originRepo, `refs/heads/${opts.targetBranch}`);
        if (tip === null) return { landed: false, targetTip: null };
        return { landed: isAncestor(found.cell.originRepo, opts.cellHead, tip), targetTip: tip };
      },
    };
  }

  private rpcBeeHandoffGet(params: Record<string, unknown>): BeeHandoffGetResult {
    const handoffId = this.param(params, "handoffId");
    const handoff = this.mustStore().getBeeHandoff(handoffId);
    if (!handoff) throw new RpcError("handoff_not_found", `handoff not found: ${handoffId}`);
    return toBeeHandoffView(handoff);
  }

  /**
   * Bounded read of the source transcript for the context artifact: the
   * tail of every pre-handoff segment's session log, rendered with the
   * harness that WROTE it (never the target's). Runs after the source is
   * quiesced (its host has closed the file), off the RPC path.
   */
  private championTokenPolicy(bee: BeeRow): ContextPolicy | null {
    const role = roleOfTags(bee.tags);
    if (role !== "champion") return null;
    return effectiveContextPolicy(this.contextPolicy, workspaceOfTags(bee.tags), role);
  }

  private tryColdWakeHandoff(bee: BeeRow, rt: RuntimeRow, now: number): boolean {
    const store = this.store;
    if (!store) return false;
    const cw = this.championTokenPolicy(bee)?.coldWakeHandoff;
    if (!cw) return false;
    if (bee.lifecycle !== "active" || bee.activeHandoffId || bee.activeMoveId) return false;
    if (rt.state !== "stopped") return false;
    const key = coldWakeHandoffKey(bee.id, rt.generation);
    if (store.getBeeHandoffByKey(key)) return false;
    const latest = store.latestHandoffOf(bee.id);
    if (latest && latest.phase !== "complete" && latest.phase !== "failed") return false;
    if (store.pendingHandoffSeedMessageId(bee.id) !== null) return false;
    const lastActiveAt = bee.lastOutputAt ?? rt.updatedAt;
    const idleFor = now - lastActiveAt;
    if (idleFor < cw.minIdleMs) return false;
    const segment = store.currentTranscriptSegment(bee.id);
    if (!segment) return false;
    const logPath = segment.path ?? bee.sessionLogPath;
    const contextTokens = readLastContextTokens(bee.agent, logPath);
    if (contextTokens === null || contextTokens < cw.minContextTokens) return false;
    const instruction = "Automatic cold-wake handoff after idle cache expiry. Continue seamlessly from the preserved context and handle all queued messages in order.";
    const requestHash = hashBeeHandoffRequest({
      beeId: bee.id,
      expected: { generation: rt.generation, agent: bee.agent },
      target: { agent: bee.agent, args: bee.args, account: bee.account },
      instruction,
      stopAt: "now",
    });
    const targetSessionLogPath = segmentSessionLogPath(this.canonicalSessionLogPath(bee.id), segment.ordinal + 1);
    try {
      const handoff = store.admitBeeHandoff({
        beeId: bee.id,
        idempotencyKey: key,
        requestHash,
        expected: { generation: rt.generation, agent: bee.agent },
        target: { agent: bee.agent, args: bee.args, account: bee.account, env: bee.env },
        instruction,
        stopAt: "now",
        targetSessionLogPath,
      });
      this.log(`cold_wake.handoff bee=${bee.id} handoff=${handoff.id} gen=${rt.generation} idleMs=${idleFor} contextTokens=${contextTokens}`);
      return true;
    } catch (err) {
      this.log(`cold_wake.skip bee=${bee.id} gen=${rt.generation} err=${err instanceof Error ? err.message : String(err)}`);
      return false;
    }
  }

  private readHandoffTranscript(bee: BeeRow, segments: TranscriptSegmentRow[]): { turns: HandoffContextTurn[]; truncated: boolean; memory: string | null; compactSummary: string | null } {
    const turns: HandoffContextTurn[] = [];
    let truncated = false;
    let budget = HANDOFF_TRANSCRIPT_TAIL_BYTES;
    // Newest segment first so the tail budget favors recent history.
    const ordered = [...segments].sort((a, b) => b.ordinal - a.ordinal);
    const rendered: Array<{ ordinal: number; turns: HandoffContextTurn[] }> = [];
    const compactSummary = newestSegmentCompactSummary(segments);
    for (const segment of ordered) {
      if (!segment.path || !existsSync(segment.path) || budget <= 0) {
        if (segment.path && budget <= 0) truncated = true;
        continue;
      }
      const size = statSync(segment.path).size;
      const start = Math.max(0, size - budget);
      if (start > 0) truncated = true;
      const buf = readFileRange(segment.path, start, size - start);
      budget -= buf.length;
      let text = buf.toString("utf8");
      if (start > 0) {
        const nl = text.indexOf("\n");
        text = nl < 0 ? "" : text.slice(nl + 1);
      }
      const lines = text.split("\n").filter((l) => l.length > 0);
      rendered.push({ ordinal: segment.ordinal, turns: renderTranscriptLines(segment.harness, lines) });
    }
    rendered.sort((a, b) => a.ordinal - b.ordinal);
    for (const r of rendered) turns.push(...r.turns);
    const memory = roleOfTags(bee.tags) === "champion" ? readChampionMemory(bee.cwd) : null;
    return { turns, truncated, memory, compactSummary };
  }

  private cellExecResultFromOp(
    op: { id: string; cellId: string; status: CellOpRow["status"]; exitCode: number | null; stdout: string; stderr: string; truncated: boolean; timeoutMs: number | null; failure: string | null },
    deduped: boolean,
  ): CellExecResult {
    const failure = op.failure ?? "";
    let reason: CellExecResult["reason"] = null;
    if (op.status === "failed") {
      if (failure === "busy") reason = "busy";
      else if (failure === "secret_execution_containment_unavailable") reason = "secret_execution_containment_unavailable";
      else if (failure === "cell_runtime_live") reason = "cell_runtime_live";
      else if (failure === "no_cell") reason = "no_cell";
      else if (failure === "containment" || /escapes|space-relative|does not exist/.test(failure)) reason = "containment";
      else if (failure && failure !== "timeout" && failure !== "interrupted") reason = "argv_invalid";
    }
    return {
      id: op.id,
      cellId: op.cellId,
      status: op.status,
      exitCode: op.exitCode,
      stdout: op.stdout,
      stderr: op.stderr,
      truncated: op.truncated,
      timeoutMs: op.timeoutMs ?? 0,
      reason,
      ...(deduped ? { deduped: true } : {}),
    };
  }

  private cellOpProcessPresent(op: CellOpRow): boolean {
    if (op.pid == null) return false;
    if (pidAlive(op.pid)) {
      this.log(`cell_op.pid_unverified op=${op.id} pid=${op.pid}`);
      return true;
    }
    return false;
  }

  /**
   * Gate: a known live PID holds. A missing exec PID is a possible orphan —
   * elapsed time is not absence, and `outcome_unknown` with
   * `process_identity_unavailable` stays closed regardless of status.
   * A known PID that is gone releases. Remove has no child process and never
   * holds this gate.
   */
  private cellOpHoldsGate(op: CellOpRow): boolean {
    if (op.kind === "remove") return false;
    if (op.pid != null) return this.cellOpProcessPresent(op);
    if (op.failure === "process_identity_unavailable") return true;
    return op.status === "queued" || op.status === "running";
  }

  private cellHasInFlightOp(cellId: string, exceptKey?: string): boolean {
    return this.mustStore().listCellOps().some(
      (op) => op.cellId === cellId && op.idempotencyKey !== exceptKey && this.cellOpHoldsGate(op),
    );
  }

  private settleAbsentCellOp(op: CellOpRow, failure: string): void {
    this.mustStore().updateCellOp(op.id, { status: "outcome_unknown", failure });
    this.log(`cell_op.unknown op=${op.id} cell=${op.cellId} failure=${failure}`);
  }

  /**
   * Exec only for process identity. Queued/pre-PID → unknown +
   * process_identity_unavailable (gate stays closed). Known dead PID →
   * unknown + process_absent (gate releases). Never replay argv.
   * Remove: wrapper still present → unknown/refused and no gate; wrapper
   * gone is left running for filesystem recovery on the remove RPC.
   */
  private reconcileCellOpsAtBoot(): void {
    const store = this.mustStore();
    for (const op of store.listCellOps()) {
      if (op.kind === "remove") {
        if (op.status !== "queued" && op.status !== "running") continue;
        const cell = store.getCell(op.cellId);
        if (!cell || cell.state === "removed") continue;
        const parsed = parseSpaceName(cell.spaceName);
        const gone = !parsed
          || !existsSync(cellPaths(this.cfg.cellsRoot, cell.wrapper, parsed.repoName, parsed.cellId).wrapperDir);
        if (!gone) {
          store.updateCellOp(op.id, {
            status: "outcome_unknown",
            failure: "daemon_restart",
            stdout: JSON.stringify({ status: "refused", forced: false, report: null }),
          });
        }
        continue;
      }
      if (op.kind !== "exec") continue;
      if (op.status === "queued" || (op.status === "running" && op.pid == null)) {
        this.settleAbsentCellOp(op, "process_identity_unavailable");
      } else if (op.status === "running" && op.pid != null && !this.cellOpProcessPresent(op)) {
        this.settleAbsentCellOp(op, "process_absent");
      }
    }
  }

  private releaseAbsentCellOps(cellId: string): void {
    for (const op of this.mustStore().listCellOps()) {
      if (op.cellId !== cellId || op.kind !== "exec" || op.status !== "running") continue;
      if (this.cellOpHoldsGate(op)) continue;
      this.settleAbsentCellOp(op, "process_absent");
    }
  }

  private async rpcCellExecSecret(params: Record<string, unknown>, conn: RpcConn): Promise<CellExecResult> {
    const admission = admitSecretExecution(params, conn.secretExecution, conn.secretExecutionNodeId);
    try {
      const bee = this.mustStore().getBee(admission.beeId);
      const cell = this.mustStore().getCell(admission.cellId);
      if (!bee || bee.lifecycle !== "active" || !cell || cell.sourceBeeId !== bee.id || cell.state === "removed" || cell.state === "evicted") throw new RpcError("invalid_request", "secret_execution_refused");
      return await this.rpcCellExec(params, admission, conn.captureSecretOutput);
    } catch (error) {
      if (error instanceof RpcError) throw error;
      throw new RpcError("invalid_request", "secret_execution_failed");
    } finally {
      for (const name of Object.keys(admission.env)) delete admission.env[name];
      if (conn.secretExecution) for (const name of Object.keys(conn.secretExecution.env ?? {})) delete conn.secretExecution.env![name];
    }
  }

  private async rpcCellExec(params: Record<string, unknown>, secret?: import("./protocol.ts").SecretExecutionContext, captureSecretOutput?: (leaseId: string, bytes: Buffer) => void): Promise<CellExecResult> {
    const store = this.mustStore();
    const cellId = this.param(params, "cellId");
    this.releaseAbsentCellOps(cellId);
    const key = this.idempotencyKeyOf(params);
    if (key == null) throw new RpcError("invalid_request", "cell.exec: idempotencyKey is required");
    const argv = params.argv;
    if (!Array.isArray(argv) || argv.length === 0 || argv.some((a) => typeof a !== "string")) {
      throw new RpcError("invalid_request", "cell.exec: argv must be a non-empty string array");
    }
    if (params.timeoutMs !== undefined && typeof params.timeoutMs !== "number") {
      throw new RpcError("invalid_request", "cell.exec: timeoutMs must be a number when given");
    }
    if (params.cwd !== undefined && typeof params.cwd !== "string") {
      throw new RpcError("invalid_request", "cell.exec: cwd must be a string when given");
    }
    const timeoutMs = params.timeoutMs;
    const cwd = params.cwd;
    const hash = hashCellOpRequest({ cellId, kind: "exec", argv, cwd: cwd ?? null, timeoutMs: timeoutMs ?? null, ...(secret ? { secretExecution: { beeId: secret.beeId, nodeId: secret.nodeId, executionId: secret.executionId, argvDigest: secret.argvDigest, ...(secret.outputCapture ? { outputCapture: secret.outputCapture } : {}) } } : {}) });
    const existing = store.getCellOpByKey(key);
    if (existing) {
      if (existing.requestHash !== hash || existing.kind !== "exec" || existing.cellId !== cellId) {
        throw new RpcError("idempotency_conflict", "idempotency key already bound to a different cell.exec request");
      }
      if (existing.status === "running") {
        if (existing.pid != null && this.cellOpProcessPresent(existing)) {
          return this.cellExecResultFromOp(existing, true);
        }
        const failure = existing.pid == null ? "process_identity_unavailable" : "process_absent";
        const unknown = store.updateCellOp(existing.id, { status: "outcome_unknown", failure });
        return this.cellExecResultFromOp(unknown, true);
      }
      if (existing.status !== "queued") return this.cellExecResultFromOp(existing, true);
    }
    const cell = store.getCell(cellId);
    if (!cell || cell.state === "removed") {
      return { id: existing?.id ?? "", cellId, status: "failed", exitCode: null, stdout: "", stderr: "", truncated: false, timeoutMs: 0, reason: "no_cell" };
    }
    const busy = this.cellHasInFlightOp(cellId, key);
    const persistRefusal = (failure: "busy" | "cell_runtime_live"): CellExecResult => {
      const op = store.putCellOp({
        cellId,
        kind: "exec",
        idempotencyKey: key,
        requestHash: hash,
        argv: argv as string[],
        cwd: cwd ?? null,
        timeoutMs: timeoutMs ?? null,
      });
      return this.cellExecResultFromOp(store.updateCellOp(op.id, { status: "failed", failure }), false);
    };
    if (busy) return persistRefusal("busy");
    if (!secret && this.cellRuntimeLive(cell.sourceBeeId, store.currentRuntime(cell.sourceBeeId)?.generation ?? 0)) {
      return persistRefusal("cell_runtime_live");
    }
    const op = existing ?? store.putCellOp({
      cellId,
      kind: "exec",
      idempotencyKey: key,
      requestHash: hash,
      argv: argv as string[],
      cwd: cwd ?? null,
      timeoutMs: timeoutMs ?? null,
    });
    // Persist attempted before OS spawn so a death before PID-save never replays argv.
    if (op.status === "queued") store.updateCellOp(op.id, { status: "running" });
    const parsed = parseSpaceName(cell.spaceName);
    if (!parsed) throw new RpcError("invalid_request", `cell.exec: malformed space name ${cell.spaceName}`);
    const paths = cellPaths(this.cfg.cellsRoot, cell.wrapper, parsed.repoName, parsed.cellId);
    const controller = secret ? new AbortController() : undefined;
    if (secret && controller) this.secretExecutions.set(secret.executionId, { beeId: secret.beeId, cellId, nodeId: secret.nodeId, controller });
    try {
      if (secret && (secret.expiresAt <= Date.now() || secret.outputCapture && secret.outputCapture.expiresAt <= Date.now())) throw new Error("secret_execution_expired");
      const outcome = await runCellExec(
        paths,
        {
          argv: argv as string[],
          cwd,
          timeoutMs,
          sandbox: cell.sandbox,
          nodeKind: this.cfg.nodeKind,
          kvm: this.cfg.cellKvm,
          sandboxMasks: () => this.sandboxMasks(),
          ...(secret ? { secretEnv: secret.outputCapture ? undefined : secret.env, ...(secret.outputCapture ? { outputCapture: { maxBytes: secret.outputCapture.maxBytes, expiresAt: secret.outputCapture.expiresAt, receive: (bytes: Buffer) => captureSecretOutput?.(secret.outputCapture!.leaseId, bytes) } } : {}), signal: controller!.signal } : {}),

        },
        (spawned) => {
          store.updateCellOp(op.id, { pid: spawned.pid, pidStartedAt: spawned.pidStartedAt });
        },
      );
      this.retention?.noteCellTouched(cellId);
      const saved = store.updateCellOp(op.id, {
        status: outcome.status === "timeout" || outcome.status === "interrupted" ? "failed" : "done",
        pid: outcome.pid,
        pidStartedAt: outcome.pidStartedAt,
        exitCode: outcome.exitCode,
        stdout: outcome.stdout,
        stderr: outcome.stderr,
        truncated: outcome.truncated,
        failure: outcome.status === "timeout" ? "timeout" : outcome.status === "interrupted" ? "interrupted" : null,
      });
      return this.cellExecResultFromOp({ ...saved, timeoutMs: saved.timeoutMs ?? outcome.timeoutMs }, false);
    } catch (err) {
      const detail = secret ? err instanceof Error && err.message === "secret_execution_containment_unavailable" ? err.message : "secret_execution_failed" : err instanceof Error ? err.message : String(err);
      const reason = detail === "secret_execution_containment_unavailable" ? "secret_execution_containment_unavailable" : /escapes|space-relative|does not exist/.test(detail) ? "containment" : "argv_invalid";
      const saved = store.updateCellOp(op.id, { status: "failed", failure: reason === "containment" ? "containment" : detail });
      return { ...this.cellExecResultFromOp(saved, false), reason, stderr: detail, timeoutMs: timeoutMs ?? 0 };
    } finally {
      if (secret) this.secretExecutions.delete(secret.executionId);
    }
  }

  private parseRetainedRemoveResult(op: { stdout: string; status: string }, cell: CellRow, deduped: boolean): CellRetainedRemoveResult {
    let parsed: { status?: CellRetainedRemoveResult["status"]; forced?: boolean; report?: CellRetainedRemoveResult["report"] } = {};
    try {
      parsed = op.stdout ? JSON.parse(op.stdout) as typeof parsed : {};
    } catch {
      parsed = {};
    }
    const status = parsed.status
      ?? (cell.state === "removed" ? "deleted"
        : op.status === "failed" || op.status === "outcome_unknown" ? "refused"
        : "absent");
    return {
      cell,
      status,
      forced: parsed.forced === true,
      report: parsed.report ?? null,
      ...(deduped ? { deduped: true } : {}),
    };
  }

  private rpcCellRetainedRemove(params: Record<string, unknown>): CellRetainedRemoveResult {
    const store = this.mustStore();
    const cellId = this.param(params, "cellId");
    this.releaseAbsentCellOps(cellId);
    const key = this.idempotencyKeyOf(params);
    if (key == null) throw new RpcError("invalid_request", "cell.retained.remove: idempotencyKey is required");
    if (params.force !== undefined && typeof params.force !== "boolean") {
      throw new RpcError("invalid_request", "cell.retained.remove: force must be a boolean when given");
    }
    const force = params.force === true;
    const hash = hashCellOpRequest({ cellId, kind: "remove", force });
    const existing = store.getCellOpByKey(key);
    if (existing) {
      if (existing.requestHash !== hash || existing.kind !== "remove" || existing.cellId !== cellId) {
        throw new RpcError("idempotency_conflict", "idempotency key already bound to a different cell.retained.remove request");
      }
      const cell = store.getCell(cellId);
      if (!cell) throw new RpcError("cell_not_found", `cell not found: ${cellId}`);
      if (existing.status === "done" || existing.status === "failed" || existing.status === "outcome_unknown") {
        return this.parseRetainedRemoveResult(existing, cell, true);
      }
      if (existing.status === "running") {
        const parsed = parseSpaceName(cell.spaceName);
        const gone = parsed
          ? !existsSync(cellPaths(this.cfg.cellsRoot, cell.wrapper, parsed.repoName, parsed.cellId).wrapperDir)
          : cell.state === "removed";
        if (gone) {
          const marked = cell.state === "removed" ? cell : store.markCellRemoved(cellId);
          const saved = store.updateCellOp(existing.id, {
            status: "done",
            stdout: JSON.stringify({ status: "deleted", forced: force, report: null }),
          });
          return this.parseRetainedRemoveResult(saved, marked, true);
        }
        const unknown = store.updateCellOp(existing.id, {
          status: "outcome_unknown",
          failure: "daemon_restart",
          stdout: JSON.stringify({ status: "refused", forced: false, report: null }),
        });
        return this.parseRetainedRemoveResult(unknown, cell, true);
      }
    }
    const cell = store.getCell(cellId);
    if (!cell) throw new RpcError("cell_not_found", `cell not found: ${cellId}`);
    if (cell.state === "removed") return { cell, status: "absent", forced: false, report: null };
    if (cell.state !== "retained") {
      throw new RpcError("invalid_request", `cell.retained.remove: cell ${cellId} is ${cell.state}, not retained`);
    }
    if (this.cellHasInFlightOp(cellId, key)) {
      throw new RpcError("runtime_refused", `cell ${cellId} has an in-flight Cell operation`);
    }
    const driver = this.driver;
    if (!driver) throw new RpcError("node_stopped", "daemon is shutting down");
    if (this.cellRuntimeLive(cell.sourceBeeId, store.currentRuntime(cell.sourceBeeId)?.generation ?? 0)) {
      throw new RpcError("runtime_refused", `cell ${cellId} still has a live Cell runtime`);
    }
    const op = existing ?? store.putCellOp({ cellId, kind: "remove", idempotencyKey: key, requestHash: hash });
    const parsed = parseSpaceName(cell.spaceName);
    if (!parsed) throw new RpcError("invalid_request", `cell.retained.remove: malformed space name ${cell.spaceName}`);
    const paths = cellPaths(this.cfg.cellsRoot, cell.wrapper, parsed.repoName, parsed.cellId);
    store.updateCellOp(op.id, { status: "running" });
    try {
      if (!existsSync(paths.wrapperDir)) {
        const marked = store.markCellRemoved(cellId);
        const saved = store.updateCellOp(op.id, {
          status: "done",
          stdout: JSON.stringify({ status: "absent", forced: false, report: null }),
        });
        return this.parseRetainedRemoveResult(saved, marked, false);
      }
      const res = deleteCell(paths.wrapperDir, { force, receipts: store.listLandingReceipts(cell.sourceBeeId) });
      const marked = store.markCellRemoved(cellId);
      if (res.deleted) this.dropCellWip(cell);
      this.retention?.dropWork(cellId, "cell_removed");
      const status = res.deleted ? "deleted" : "absent";
      const saved = store.updateCellOp(op.id, {
        status: "done",
        stdout: JSON.stringify({ status, forced: res.forced, report: res.report }),
      });
      return this.parseRetainedRemoveResult(saved, marked, false);
    } catch (err) {
      if (err instanceof CellDeleteRefused) {
        const saved = store.updateCellOp(op.id, {
          status: "done",
          stdout: JSON.stringify({ status: "refused", forced: false, report: err.report }),
        });
        return this.parseRetainedRemoveResult(saved, cell, false);
      }
      store.updateCellOp(op.id, { status: "failed", failure: err instanceof Error ? err.message : String(err) });
      throw err;
    }
  }

  // -------------------------------------------------------------------------
  // v6 — pre-flip verb set: rename, tag, interrupt, fork, parenting, questions, seals
  // -------------------------------------------------------------------------

  /** Parse the paired local/external parent claim at the spawn RPC boundary. */
  private parentParam(params: Record<string, unknown>): { parentId: string | null; parentExternal: boolean } {
    const external = params.parentExternal;
    if (external !== undefined && typeof external !== "boolean") {
      throw new RpcError("invalid_request", "parentExternal must be a boolean when given");
    }
    const v = params.parentId;
    if (external === true) {
      if (v === undefined || v === null) {
        throw new RpcError("invalid_request", "parentExternal true requires parentId");
      }
      return {
        parentId: requireBeeId(v, "spawn: parentId"),
        parentExternal: true,
      };
    }
    if (v === undefined || v === null) return { parentId: null, parentExternal: false };
    if (typeof v !== "string" || v.length === 0) throw new RpcError("invalid_request", "parentId must be a non-empty string when given");
    if (!this.mustStore().getBee(v)) throw new RpcError("bee_not_found", `parent bee not found: ${v}`);
    return { parentId: v, parentExternal: false };
  }

  private stringListParam(params: Record<string, unknown>, key: string, verb: string): string[] | undefined {
    const v = params[key];
    if (v === undefined || v === null) return undefined;
    if (!Array.isArray(v) || v.some((t) => typeof t !== "string")) {
      throw new RpcError("invalid_request", `${verb}: ${key} must be an array of strings`);
    }
    return v as string[];
  }

  private rpcRename(params: Record<string, unknown>): RenameResult {
    const beeId = this.requireBee(params);
    const name = this.param(params, "name");
    const res = this.mustStore().renameBee(beeId, name);
    this.log(`bee.rename bee=${beeId} applied=${res.applied} name=${JSON.stringify(name)}`);
    return { bee: toPublicBee(res.bee), applied: res.applied };
  }

  private rpcConfigGet(): ConfigGetResult {
    try {
      this.naming = loadNodeConfig(this.cfg.dataDir, this.cfg.configPath).naming;
    } catch (err) {
      if (!(err instanceof ConfigError)) throw err;
      throw new RpcError("invalid_request", err.message);
    }
    return { naming: publicNamingConfig(this.naming), configPath: this.cfg.configPath };
  }

  private rpcConfigPatch(params: Record<string, unknown>): ConfigPatchResult {
    const namingRaw = params.naming;
    if (namingRaw === null || typeof namingRaw !== "object" || Array.isArray(namingRaw)) {
      throw new RpcError("invalid_request", "config.patch: naming must be an object");
    }
    const raw = namingRaw as Record<string, unknown>;
    const patch: NamingConfig = {};
    if (raw.auto !== undefined) {
      if (typeof raw.auto !== "boolean") throw new RpcError("invalid_request", "config.patch: naming.auto must be a boolean");
      patch.auto = raw.auto;
    }
    if (raw.backend !== undefined) {
      if (raw.backend !== "codex-app-server" && raw.backend !== "openai-api" && raw.backend !== "claude-cli") {
        throw new RpcError(
          "invalid_request",
          'config.patch: naming.backend must be "codex-app-server", "openai-api", or "claude-cli"',
        );
      }
      patch.backend = raw.backend;
    }
    if (raw.tool !== undefined) {
      if (raw.tool !== "codex" && raw.tool !== "claude") {
        throw new RpcError("invalid_request", 'config.patch: naming.tool must be "codex" or "claude"');
      }
      patch.tool = raw.tool;
    }
    if (raw.model !== undefined) {
      if (typeof raw.model !== "string" || raw.model.length === 0) {
        throw new RpcError("invalid_request", "config.patch: naming.model must be a non-empty string");
      }
      patch.model = raw.model;
    }
    if (raw.effort !== undefined) {
      if (typeof raw.effort !== "string" || raw.effort.length === 0) {
        throw new RpcError("invalid_request", "config.patch: naming.effort must be a non-empty string");
      }
      patch.effort = raw.effort as NamingConfig["effort"];
    }
    if (raw.apiKey !== undefined) {
      if (typeof raw.apiKey !== "string") {
        throw new RpcError("invalid_request", "config.patch: naming.apiKey must be a string");
      }
      patch.apiKey = raw.apiKey;
    }
    if (raw.apiKeyRef !== undefined) {
      if (typeof raw.apiKeyRef !== "string") {
        throw new RpcError("invalid_request", "config.patch: naming.apiKeyRef must be a string");
      }
      patch.apiKeyRef = raw.apiKeyRef;
    }
    if (raw.command !== undefined) {
      if (typeof raw.command !== "string") {
        throw new RpcError("invalid_request", "config.patch: naming.command must be a string");
      }
      patch.command = raw.command;
    }
    if (Object.keys(patch).length === 0) {
      throw new RpcError("invalid_request", "config.patch: give at least one naming field");
    }
    try {
      this.naming = patchNamingConfig(this.cfg.configPath, this.cfg.dataDir, patch);
    } catch (err) {
      throw new RpcError("invalid_request", err instanceof Error ? err.message : String(err));
    }
    this.titleGenerator?.reconfigure(this.naming);
    this.log(`config.patch naming=${JSON.stringify(publicNamingConfig(this.naming))}`);
    return { naming: publicNamingConfig(this.naming), configPath: this.cfg.configPath };
  }

  private runtimeEnvOf(bee: BeeRow, spec: AgentSpecConfig, label: string): Record<string, string> {
    return this.runtimeLaunchOf(bee, spec, label).env;
  }

  private runtimeLaunchOf(bee: BeeRow, spec: AgentSpecConfig, label: string, grant?: ClaudeConnectorsGrant | null): { env: Record<string, string>; claudeAiConnectors: ClaudeAiConnectorsDecision; account: AccountRow | null } {
    let accountEnv: Record<string, string> = {};
    let beeEnv = bee.env;
    let account: AccountRow | null = null;
    if (bee.account && this.accounts) {
      account = this.mustStore().getAccount(bee.account);
      if (!account) throw new Error(`${label}: bee ${bee.id} is bound to unknown account ${bee.account}`);
      accountEnv = { ...this.accounts.homeEnvOf(account), ...this.accounts.credentialEnvOf(account) };
      beeEnv = this.accounts.nativeBeeEnv(account, bee.env);
      if (account.harness === "agy" && accountEnv.HOME === account.homePath) {
        delete accountEnv.HOME;
        accountEnv[AGY_GEMINI_DIR_ENV] = join(account.homePath, ".gemini");
        if (beeEnv.HOME !== undefined && isAccountHomePath(beeEnv.HOME, account.homePath, this.cfg.accounts.homesDir)) {
          const { HOME: _accountHome, ...rest } = beeEnv;
          beeEnv = rest;
        }
      }
    }
    const env: Record<string, string> = {
      ...(process.env as Record<string, string>),
      ...(spec.env ?? {}),
      ...beeEnv,
      ...accountEnv,
    };
    if (account) this.accounts?.useNativeHome(account, env);
    const harness = spec.adapter ?? bee.agent;
    if (harness === "agy") env.AGY_CLI_DISABLE_AUTO_UPDATE = "true";
    const claudeAiConnectors = this.claudeAiConnectorsDecision(bee, harness, account, [spec.env, beeEnv, accountEnv], grant);
    const launchEnv = this.launchableEnv({ ...env, ...beeIdentityEnv(bee, this.cfg.dataDir, resolve(this.cfg.socketPath)) }, bee.id, label);
    applyClaudeAiConnectorsDecision(launchEnv, claudeAiConnectors);
    return { env: launchEnv, claudeAiConnectors, account };
  }

  /** The one claude.ai connector resolver: every launch, activation and view goes through it. */
  private claudeAiConnectorsDecision(bee: BeeRow, harness: string, account: AccountRow | null, explicitLayers: ReadonlyArray<Readonly<Record<string, string | undefined>> | undefined>, grantOverride?: ClaudeConnectorsGrant | null): ClaudeAiConnectorsDecision {
    if (harness !== "claude") return { allowed: false, reason: "not_claude" };
    const grant = grantOverride !== undefined ? grantOverride : this.mustStore().claudeConnectorsGrant(bee.id);
    return resolveClaudeAiConnectors({
      harness,
      beeId: bee.id,
      account,
      grant,
      loginFingerprint: grant && account && this.accounts ? this.accounts.claudeLoginFingerprint(account) : null,
      explicitLayers,
    });
  }

  /** The next launch's decision against what the live generation launched with; a live Claude generation with no record is pending until it relaunches. */
  private claudeAiConnectorsView(bee: BeeRow): ClaudeAiConnectorsView {
    const decision = this.nextClaudeAiConnectors(bee);
    const runtime = this.mustStore().currentRuntime(bee.id);
    const launched = runtime?.claudeAiConnectors;
    const runsClaude = (this.cfg.agents[bee.agent]?.adapter ?? bee.agent) === "claude";
    const pending = runtime === null || runtime.state === "stopped" ? false
      : launched !== undefined ? (launched === "allowed") !== decision.allowed
      : runsClaude && runtime.state !== "booting";
    return { allowed: decision.allowed, reason: decision.reason, pending };
  }

  /** What the next launch decides, projected onto an admitted handoff's target until it switches. */
  private nextClaudeAiConnectors(bee: BeeRow): ClaudeAiConnectorsDecision {
    const store = this.mustStore();
    const preSwitch = this.preSwitchHandoff(bee);
    const next: BeeRow = preSwitch ? { ...bee, agent: preSwitch.to.agent, args: preSwitch.to.args, account: preSwitch.to.account, env: preSwitch.targetEnv } : bee;
    const grant = preSwitch ? store.claudeConnectorsGrantAfterHandoff(preSwitch.id) : undefined;
    const spec = this.cfg.agents[next.agent];
    if ((spec?.adapter ?? next.agent) !== "claude") return { allowed: false, reason: "not_claude" };
    if (!spec) return this.claudeAiConnectorsDecision(next, "claude", null, [next.env], grant);
    try {
      return this.runtimeLaunchOf(next, spec, "view", grant).claudeAiConnectors;
    } catch {
      return { allowed: false, reason: "off_account" };
    }
  }

  /** A grant for the attested account's current login; pins the bee holds for other accounts stay. */
  private claudeConnectorsGrantFor(beeId: string, executor: string, accountId: string | null, attestation: ClaudeConnectorsAttestation): ClaudeConnectorsGrant {
    const store = this.mustStore();
    const account = accountId ? store.getAccount(accountId) : null;
    const fingerprint = account && this.accounts ? this.accounts.claudeLoginFingerprint(account) : null;
    const identities = { ...(store.claudeConnectorsGrant(beeId)?.identities ?? {}), ...(account && fingerprint ? { [account.id]: fingerprint } : {}) };
    return { ...attestation, beeId, executor, identities, attestedAt: Date.now() };
  }

  /** Every env name a child receives is a well-formed name: one with `=` or NUL would shadow a later value. */
  private launchableEnv(env: Record<string, string>, beeId: string, label: string): Record<string, string> {
    const malformed = Object.keys(env).filter((name) => !launchableEnvName(name));
    for (const name of malformed) delete env[name];
    if (malformed.length > 0) this.log(`env.malformed_names_dropped bee=${beeId} at=${label} count=${malformed.length}`);
    return env;
  }

  private reconfigureClaudeConnectors(beeId: string, args: string[] | null, env: Record<string, string> | undefined, force: boolean, attestation: ClaudeConnectorsAttestation | null) {
    const store = this.mustStore();
    const bee = store.getBee(beeId)!;
    if (attestation !== null && store.hasStagedClaudeConnectorsGrant(beeId)) {
      throw new RpcError("handoff_in_progress", `bee ${beeId} has an in-flight handoff ${bee.activeHandoffId ?? ""} carrying its own attestation or revocation; revoke it or wait for the switch`);
    }
    const executor = this.cfg.agents[bee.agent]?.adapter ?? bee.agent;
    const grant = attestation === null ? null : this.claudeConnectorsGrantFor(beeId, executor, bee.account, attestation);
    const granted = store.setClaudeConnectorsGrant(beeId, grant).applied;
    if (granted) this.log(`claude.connectors.${grant ? "attested" : "revoked"} bee=${beeId} via=bee.reconfigure${grant ? ` purpose=${grant.purpose} personalHome=${grant.personalHome}` : ""}`);
    const restart = force || this.claudeAiConnectorsView(store.getBee(beeId)!).pending;
    const result = store.reconfigureBee(beeId, args, env, restart ? { force: true } : undefined);
    const outcome = result.outcome === "unchanged" && granted ? { outcome: "recorded" as const, bee: result.bee } : result;
    return { ...outcome, claudeAiConnectors: this.claudeAiConnectorsView(store.getBee(beeId)!) };
  }

  private rpcBeeReconfigure(params: Record<string, unknown>, conn: RpcConn) {
    // Observation drain must commit outside the idempotency transaction:
    // a refusal must not roll back facts already consumed from the driver.
    this.core?.observe();
    return this.withIdempotency("bee.reconfigure", params, () => {
      const beeId = this.requireBee(params);
      const force = this.optionalBool(params, "force", "bee.reconfigure");
      const attestation = this.claudeConnectorsAttestationParam(params, "bee.reconfigure", conn);
      const args = params.args === undefined && (force || attestation !== undefined)
        ? this.mustStore().getBee(beeId)!.args
        : this.argsParam(params, "bee.reconfigure", true);
      if (attestation === undefined) return this.mustStore().reconfigureBee(beeId, args, this.envSetParam(params, "bee.reconfigure", beeId), force ? { force: true } : undefined);
      return this.mustStore().transact(() => this.reconfigureClaudeConnectors(beeId, args, this.envSetParam(params, "bee.reconfigure", beeId), force, attestation));
    });
  }

  /** Before a granted Claude bee launches, verify a login whose credential changed since it was last verified. */
  private async verifyClaudeConnectorsLogin(beeId: string, account: AccountRow): Promise<void> {
    const bee = this.store?.getBee(beeId);
    if (!bee || !this.accounts || (this.cfg.agents[bee.agent]?.adapter ?? bee.agent) !== "claude" || !this.mustStore().claudeConnectorsGrant(beeId)) return;
    await this.accounts.verifyClaudeLoginIdentity(account).catch(() => null);
  }

  private readonly claudeConnectorsChanges = new Map<string, Promise<unknown>>();

  /** The facts a re-attestation is verified against; refuses while a handoff is in flight, since its switch moves the account. */
  private claudeConnectorsAttestable(beeId: string): { account: string | null; handoffs: string } {
    const store = this.mustStore();
    const bee = store.getBee(beeId);
    if (!bee) throw new RpcError("bee_not_found", `bee ${beeId} not found`);
    if (bee.activeHandoffId) throw new RpcError("handoff_in_progress", `bee ${beeId} has an in-flight handoff ${bee.activeHandoffId}; re-attest after its switch`);
    return { account: bee.account, handoffs: store.latestHandoffOf(beeId)?.id ?? "" };
  }

  /** The admitted handoff whose target the next launch takes, until it switches. */
  private preSwitchHandoff(bee: BeeRow): BeeHandoffRow | null {
    const handoff = bee.activeHandoffId ? this.mustStore().getBeeHandoff(bee.activeHandoffId) : null;
    return handoff && handoff.targetGeneration === null && (handoff.phase === "stopping" || handoff.phase === "summarizing") ? handoff : null;
  }

  /** The local Claude account whose effective credential the next launch's decision depends on, with what it was projected from. */
  private claudeConnectorsEvidence(beeId: string): { account: AccountRow; projection: string } | null {
    const store = this.mustStore();
    const bee = store.getBee(beeId);
    if (!bee || !this.accounts) return null;
    const handoff = this.preSwitchHandoff(bee);
    const agent = handoff ? handoff.to.agent : bee.agent;
    const accountId = handoff ? handoff.to.account : bee.account;
    const grant = handoff ? store.claudeConnectorsGrantAfterHandoff(handoff.id) : store.claudeConnectorsGrant(beeId);
    if (!accountId || !grant || (this.cfg.agents[agent]?.adapter ?? agent) !== "claude") return null;
    const account = store.getAccount(accountId);
    if (account?.harness !== "claude" || account.source !== "local") return null;
    return { account, projection: JSON.stringify([handoff?.id ?? null, handoff?.phase ?? null, accountId, agent]) };
  }

  /** `view` reads the credential evidence of the account the next launch uses, re-reading while the projection moves under it. */
  private viewWithFreshClaudeEvidence(beeId: string): ReturnType<HiveDaemon["viewOf"]> | Promise<ReturnType<HiveDaemon["viewOf"]>> {
    const first = this.claudeConnectorsEvidence(beeId);
    if (!first) return this.viewOf(this.mustStore(), beeId);
    return (async () => {
      let evidence: { account: AccountRow; projection: string } | null = first;
      for (let attempt = 0; evidence && attempt < 3; attempt += 1) {
        await this.accounts!.refreshClaudeEffectiveCredential(evidence.account);
        const after = this.claudeConnectorsEvidence(beeId);
        evidence = after && after.projection !== evidence.projection ? after : null;
      }
      return this.viewOf(this.mustStore(), beeId);
    })();
  }

  /** One bee's attestation changes commit in arrival order, so a slow verification never lands after a later revocation. */
  private inClaudeConnectorsOrder<T>(beeId: string, change: () => Promise<T>): Promise<T> {
    const next = (this.claudeConnectorsChanges.get(beeId) ?? Promise.resolve()).then(change, change);
    const settled = next.then(() => undefined, () => undefined);
    this.claudeConnectorsChanges.set(beeId, settled);
    void settled.then(() => { if (this.claudeConnectorsChanges.get(beeId) === settled) this.claudeConnectorsChanges.delete(beeId); });
    return next;
  }

  /** Check the login an attestation will pin against the provider before the grant is written. */
  private async verifyClaudeLoginOf(accountId: string | null): Promise<void> {
    const account = accountId && this.accounts ? this.mustStore().getAccount(accountId) : null;
    if (account) await this.accounts!.verifyClaudeLoginIdentity(account);
  }

  private claudeConnectorsAttestationParam(params: Record<string, unknown>, verb: string, conn?: RpcConn): ClaudeConnectorsAttestation | null | undefined {
    const attestation = parseClaudeConnectorsAttestation(params[CLAUDE_CONNECTORS_ATTESTATION_PARAM], verb);
    if (attestation !== undefined && conn?.claudeConnectorsAuthority !== true) {
      throw new RpcError("caller_not_trusted", "A claude.ai connector attestation requires the registered direct local authority");
    }
    return attestation;
  }

  private claudeContextLaunchFor(bee: BeeRow, args: readonly string[], env: Record<string, string>): ClaudeContextLaunch {
    return claudeContextLaunch(effectiveContextPolicy(this.contextPolicy, workspaceOfTags(bee.tags), roleOfTags(bee.tags), claudeLaunchFacts(env)), args, env, bee.env);
  }

  private applyContextEnv(env: Record<string, string>, context: ClaudeContextLaunch): void {
    for (const key of context.unset) delete env[key];
    Object.assign(env, context.env);
  }

  private contextPolicyWorkspaceParam(params: Record<string, unknown>, verb: string): string | null {
    const workspace = this.optionalString(params, "workspace", verb);
    if (workspace !== null && !validWorkspaceId(workspace)) throw new RpcError("invalid_request", `${verb}: workspace must be a non-empty workspace id when given`);
    return workspace;
  }

  private contextPolicyRoleParam(params: Record<string, unknown>, verb: string): ContextRole | null {
    if (params.role === undefined || params.role === null) return null;
    if (!isContextRole(params.role)) throw new RpcError("invalid_request", `${verb}: role must be one of ${CONTEXT_ROLES.join("|")} when given`);
    return params.role;
  }

  private contextPolicyResult(workspace: string | null, role: ContextRole | null, bee?: BeeRow): ContextPolicyResult {
    const harness = bee ? (this.cfg.agents[bee.agent]?.adapter ?? bee.agent) : null;
    const spec = bee ? this.cfg.agents[bee.agent] : undefined;
    let launchEnv: Record<string, string> | null = null;
    if (bee && harness === "claude" && spec) {
      try {
        launchEnv = { ...this.runtimeEnvOf(bee, spec, "contextPolicy.get"), ...(this.beeTmp ? beeTmpPaths(this.beeTmp, bee.id) : {}) };
      } catch {
        launchEnv = null;
      }
    }
    const launch = launchEnv ? claudeLaunchFacts(launchEnv) : NO_LAUNCH_FACTS;
    const effective = effectiveContextPolicy(this.contextPolicy, workspace, role, launch);
    const result: ContextPolicyResult = {
      workspace,
      stored: storedContextPolicy(this.contextPolicy, workspace !== null ? { workspace } : role !== null ? { role } : null),
      default: storedContextPolicy(this.contextPolicy, null),
      role,
      rolePolicy: role === null ? null : roleContextPolicy(this.contextPolicy, role, launch),
      rolePolicyBuiltin: role !== null && roleUsesBuiltinPolicy(this.contextPolicy, role),
      effective,
      facts: contextPolicyFacts(effective, launch),
      configPath: this.cfg.configPath,
    };
    if (bee && harness !== null) {
      let model: string | null = null;
      if (launchEnv && spec) {
        const args = composeSpawn(spec, harness, bee).args;
        const context = this.claudeContextLaunchFor(bee, args, launchEnv);
        model = argValue(composeArgv(grammarFor("claude"), [args, context.modelArgs]), "--model") ?? claudeHomeModel(launchEnv) ?? null;
      }
      result.bee = { beeId: bee.id, harness, applies: harness === "claude", model };
    }
    return result;
  }

  private rpcContextPolicyGet(params: Record<string, unknown>): ContextPolicyResult {
    if (params.beeId !== undefined) {
      if ((params.workspace !== undefined && params.workspace !== null) || (params.role !== undefined && params.role !== null)) throw new RpcError("invalid_request", "contextPolicy.get: give beeId alone, or workspace and/or role");
      const bee = this.mustStore().getBee(this.requireBee(params))!;
      return this.contextPolicyResult(workspaceOfTags(bee.tags), roleOfTags(bee.tags), bee);
    }
    return this.contextPolicyResult(this.contextPolicyWorkspaceParam(params, "contextPolicy.get"), this.contextPolicyRoleParam(params, "contextPolicy.get"));
  }

  private rpcContextPolicySet(params: Record<string, unknown>): ContextPolicySetResult {
    const workspace = this.contextPolicyWorkspaceParam(params, "contextPolicy.set");
    const role = this.contextPolicyRoleParam(params, "contextPolicy.set");
    if (workspace !== null && role !== null) throw new RpcError("invalid_request", "contextPolicy.set: give workspace or role, not both");
    if (!("policy" in params)) throw new RpcError("invalid_request", "contextPolicy.set: policy is required (an object, or null to clear)");
    let policy: ContextPolicy | null = null;
    if (params.policy !== null) {
      try {
        policy = contextPolicyOf(params.policy, "contextPolicy.set: policy");
      } catch (err) {
        if (err instanceof ContextPolicyError) throw new RpcError("invalid_request", err.message);
        throw err;
      }
    }
    const scope: ContextPolicyScope = workspace !== null ? { workspace } : role !== null ? { role } : null;
    const before = storedContextPolicy(this.contextPolicy, scope);
    const applied = !sameContextPolicy(before, policy);
    if (applied) {
      try {
        this.contextPolicy = writeContextPolicy(this.cfg.configPath, scope, policy);
      } catch (err) {
        throw new RpcError("invalid_request", err instanceof Error ? err.message : String(err));
      }
      this.store?.expediteAsleepMailBatches();
      this.log(`contextPolicy.set ${workspace !== null ? `workspace=${workspace}` : role !== null ? `role=${role}` : "default"} policy=${JSON.stringify(policy)}`);
    }
    return { ...this.contextPolicyResult(workspace, role), applied };
  }

  private assertApiaryTagWriter(verb: "spawn" | "bee.tag", params: Record<string, unknown>): void {
    const caller = params.callerBeeId;
    if (caller === undefined || caller === null) return;
    if (typeof caller !== "string" || caller.length === 0) throw new RpcError("invalid_request", `${verb}: callerBeeId must be a non-empty string when given`);
    const written = verb === "spawn" ? [params.tags] : [params.add, params.remove];
    const reserved = written.flatMap((list) => (Array.isArray(list) ? list : [])).filter((tag): tag is string => typeof tag === "string" && tag.startsWith(APIARY_TAG_PREFIX));
    if (reserved.length > 0) {
      throw new RpcError("tag_reserved", `${verb}: ${APIARY_TAG_PREFIX}* tags are written by Apiary only; bee ${caller} may not write ${reserved.join(", ")}`);
    }
  }

  private rpcTag(params: Record<string, unknown>): TagResult {
    const beeId = this.requireBee(params);
    const add = this.stringListParam(params, "add", "bee.tag");
    const remove = this.stringListParam(params, "remove", "bee.tag");
    if (add === undefined && remove === undefined) throw new RpcError("invalid_request", "bee.tag: give add and/or remove");
    const res = this.mustStore().tagBee(beeId, { add, remove });
    this.log(`bee.tag bee=${beeId} applied=${res.applied} added=${JSON.stringify(res.added)} removed=${JSON.stringify(res.removed)}`);
    return { bee: toPublicBee(res.bee), applied: res.applied, added: res.added, removed: res.removed };
  }

  private rpcReconnectTools(params: Record<string, unknown>): ReconnectToolsResult {
    for (const key of Object.keys(params)) if (!["beeId", "idempotencyKey"].includes(key)) throw new RpcError("invalid_request", `Reconnect does not accept '${key}'`);
    const store = this.mustStore();
    const beeId = this.requireBee(params);
    const key = this.idempotencyKeyOf(params);
    if (key) {
      const prior = store.getCommandByIdempotencyKey(key);
      if (prior) {
        if (prior.verb !== "reconnect_tools" || prior.beeId !== beeId) throw new RpcError("idempotency_conflict", "Key belongs to another command");
        return reconnectToolsResult(prior);
      }
      if (store.lookupRpcResult(key)) throw new RpcError("idempotency_conflict", "Key belongs to another mutation");
    }
    const bee = store.getBee(beeId)!;
    const rt = store.currentRuntime(beeId);
    if (bee.agent !== "codex" || !["hsr", "cell"].includes(bee.substrate)) throw new RpcError("reconnect_unsupported", "Reconnect tools requires a Codex HSR or Cell runtime");
    if (bee.activeMoveId || bee.activeHandoffId) throw new RpcError("reconnect_not_ready", "A move or handoff currently owns this bee");
    if (!rt || rt.state === "stopped") throw new RpcError("reconnect_not_ready", "Reconnect requires the existing live runtime");
    const support = this.driver?.reconnectToolsSupport(beeId, rt.generation);
    if (!support?.supported) throw new RpcError("reconnect_unsupported", support?.reason ?? "Runtime control unavailable");
    return reconnectToolsResult(store.enqueueCommand("reconnect_tools", beeId, {}, key ? { idempotencyKey: key } : {}));
  }

  /**
   * `bee.interrupt`: the driver's in-band turn interrupt against the bee's
   * CURRENT live generation. Idle / no runtime = a reasoned no-op result.
   * The runtime stays live; the turn_ended is observed by the loops.
   */
  private rpcInterrupt(params: Record<string, unknown>): InterruptResult {
    const store = this.mustStore();
    const beeId = this.requireBee(params);
    const rt = store.currentRuntime(beeId);
    const driver = this.driver;
    let outcome: InterruptOutcome;
    if (!rt || rt.state === "stopped" || !driver) outcome = { interrupted: false, reason: "no_process" };
    else if (rt.state === "idle") outcome = { interrupted: false, reason: "idle" };
    else if (rt.state === "booting") outcome = { interrupted: false, reason: "not_ready" };
    else outcome = driver.interrupt(beeId, rt.generation);
    if (outcome.closesAcceptPoint && rt) this.core?.interruptAccepted(beeId, rt.generation);
    store.recordInterrupt(beeId, rt?.generation ?? null, outcome);
    this.log(`bee.interrupt bee=${beeId} gen=${rt?.generation ?? "-"} interrupted=${outcome.interrupted}${outcome.reason ? ` reason=${outcome.reason}` : ""}`);
    return {
      beeId,
      generation: rt?.generation ?? null,
      interrupted: outcome.interrupted,
      ...(outcome.reason ? { reason: outcome.reason } : {}),
    };
  }

  /**
   * `bee.fork`: a new bee cloned from the source's spawn shape with
   * `parentId` = `forkedFrom` = source and the one-shot fork seed (the
   * source's provider session id) so its first runtime forks the
   * conversation into a new session of its own. Same transaction: create,
   * fork provenance and spawn command. No instruction is accepted.
   */
  private removeThreadArtifacts(operationId: string): void {
    // Only daemon-owned paths, reconstructed from the operation UUID. Never
    // remove the source rollout or a caller-supplied directory.
    if (!/^[0-9a-f-]{36}$/.test(operationId)) return;
    rmSync(join(this.cfg.dataDir, "thread-operations", operationId), { recursive: true, force: true });
  }

  private requireThreadOperation(params: Record<string, unknown>): ThreadOperationRow {
    const row = this.mustStore().getThreadOperation(this.param(params, "operationId"));
    if (!row) throw new RpcError("thread_operation_not_found", "Unknown thread operation");
    return row;
  }

  private async rpcThreadOperationWithAdmission(kind: "fork" | "handoff", params: Record<string, unknown>) {
    const key = this.idempotencyKeyOf(params);
    if (key && this.mustStore().threadOperationByKey(key)) return this.rpcThreadOperation(kind, params);
    const source = typeof params.beeId === "string" ? this.mustStore().getBee(params.beeId) : null;
    if (source?.account && this.accounts && !this.allocationClaimParam(params) && this.accounts.allocationMode() === "shadow") {
      await this.accounts.ensureFreshAdmissionLimits(source.agent, {
        model: this.modelParamOf({ args: source.args ?? [] }, source.agent),
      });
    }
    return this.rpcThreadOperation(kind, params);
  }

  private rpcThreadOperation(kind: "fork" | "handoff", params: Record<string, unknown>) {
    const allowed = new Set(["beeId", "sourceProviderSessionId", "sourceNode", "idempotencyKey", "name", "allocationContext", "allocationClaim", "successorBeeId", ...(kind === "handoff" ? ["instruction"] : [])]);
    for (const key of Object.keys(params)) if (!allowed.has(key)) throw new RpcError("thread_unsupported", `${kind} does not accept '${key}'`);
    if (params.sourceNode !== undefined && params.sourceNode !== "local") throw new RpcError("thread_remote_unsupported", "Dispatch to the source's owning daemon; cross-node execution is unsupported");
    const key = this.idempotencyKeyOf(params);
    if (!key) throw new RpcError("invalid_request", "Thread operations require idempotencyKey");
    const sourceBeeId = this.param(params, "beeId");
    const sourceProviderSessionId = this.param(params, "sourceProviderSessionId");
    const instruction = kind === "handoff" ? this.param(params, "instruction") : null;
    if (instruction !== null && (!instruction.trim() || Buffer.byteLength(instruction) > 65536)) throw new RpcError("invalid_request", "Handoff instruction must contain 1..65536 UTF-8 bytes");
    const name = params.name === undefined ? null : this.param(params, "name");
    const claim = this.allocationClaimParam(params);
    const requestedSuccessorBeeId = params.successorBeeId === undefined
      ? (claim?.target.workId ?? null)
      : this.param(params, "successorBeeId");
    if (requestedSuccessorBeeId !== null) this.assertPortableWorkId(requestedSuccessorBeeId, "successorBeeId");
    const successorBeeId = requestedSuccessorBeeId ?? randomUUID();
    const requestHash = createHash("sha256").update(JSON.stringify({
      kind, sourceBeeId, sourceProviderSessionId, instruction, name,
      successorBeeId: requestedSuccessorBeeId, allocationClaimId: claim?.id ?? null,
    })).digest("hex");
    const store = this.mustStore();
    const previous = store.threadOperationByKey(key);
    if (previous) {
      // Pre-v28 receipts did not include successor/claim fields. Accept that
      // exact old intent only when no new placement identity was supplied.
      const legacyHash = !claim && requestedSuccessorBeeId === null
        ? createHash("sha256").update(JSON.stringify({ kind, sourceBeeId, sourceProviderSessionId, instruction, name })).digest("hex")
        : null;
      if (previous.requestHash !== requestHash && previous.requestHash !== legacyHash) {
        throw new RpcError("idempotency_conflict", "Thread operation key is already bound to another request");
      }
      const replayAdmission = store.getAccountAdmissionByRequestKey(`account-admission:${kind}:${key}`);
      return { operation: threadOperationView(previous), deduped: true,
        ...(claim ? { allocation: claim.allocation, allocationClaimId: claim.id } : {}),
        ...(!claim && replayAdmission ? { allocation: replayAdmission.receipt as unknown as AccountAllocationReceipt } : {}) };
    }
    if (store.lookupRpcResult(key) || store.getCommandByIdempotencyKey(key)) throw new RpcError("idempotency_conflict", "Key is already bound to another operation");
    const source = store.getBee(sourceBeeId);
    if (!source) throw new RpcError("bee_not_found", "Source bee is not owned by this daemon");
    if (source.providerSessionId !== sourceProviderSessionId) throw new RpcError("thread_history_unavailable", "Source provider identity changed; refresh its snapshot");
    if (source.agent !== "codex" || source.substrate !== "hsr" || (this.cfg.agents[source.agent]?.adapter ?? source.agent) !== "codex") throw new RpcError("thread_unsupported", "Thread operations currently support only local Codex HSR bees");
    if (source.activeHandoffId || source.activeMoveId || (store.threadOperationForSuccessor(source.id)?.phase ?? "ready") !== "ready") throw new RpcError("thread_busy", "Source is undergoing an execution transition");
    const spec = this.resolveSpawnSpec(source.id);
    const home = spec.env?.CODEX_HOME ?? join(homedir(), ".codex");
    let boundary: ThreadOperationRow["source"];
    try { boundary = pinThreadHistory(codexHistoryPath(home, sourceProviderSessionId), sourceProviderSessionId); }
    catch (error) { throw new RpcError("thread_history_unavailable", error instanceof Error ? error.message : String(error)); }
    const id = randomUUID();
    const successorProviderSessionId = randomUUID();
    const directory = join(this.cfg.dataDir, "thread-operations", id);
    let allocation: AccountAllocationReceipt | undefined;
    const operation = store.transact(() => {
      const claimedAccount = claim
        ? this.accountFromClaim(
            claim, kind, source.agent, successorBeeId, 0, null,
            this.modelParamOf({ args: source.args ?? [] }, source.agent),
          )
        : null;
      if (claimedAccount && claimedAccount.id !== source.account) {
        throw new RpcError("account_claim_refused", `${kind} claim ${claim!.id} does not preserve the source account`);
      }
      if (source.account && this.accounts && !claim && this.accounts.allocationMode() === "active") {
        this.ownerClaimRequired(source.agent, kind);
      }
      const admission = source.account && this.accounts && !claim
        ? this.accounts.admitNewWork(source.agent, {
            operation: kind,
            requestKey: key,
            model: this.modelParamOf({ args: source.args ?? [] }, source.agent),
            context: this.allocationContextParam(params),
            onlyAccountIds: new Set([source.account]),
            reconcileAfterGeneration: 0,
          })
        : null;
      if (admission && !admission.ok) {
        throw new RpcError(admission.code, admission.message, { allocation: admission.receipt as unknown as Record<string, unknown> });
      }
      if (admission?.ok) allocation = admission.receipt;
      const admitted = store.admitThreadOperation({ id, kind, sourceBeeId, sourceProviderSessionId, successorBeeId, successorProviderSessionId,
        idempotencyKey: key, requestHash, instruction, source: boundary, historyPath: join(directory, "history.jsonl"), sessionPath: join(directory, "successor.jsonl") }, {
        id: successorBeeId, name: name ?? `${source.name}-${kind}-${id.slice(0, 8)}`, agent: source.agent, substrate: source.substrate,
        cwd: source.cwd, title: source.title ?? undefined, tags: withoutRoleTags(source.tags), env: { ...source.env }, args: source.args,
        account: claimedAccount?.id ?? source.account,
        parentId: source.id, forkedFrom: source.id, sessionLogPath: this.canonicalSessionLogPath(successorBeeId),
      });
      if (claim) this.consumeAccountClaim(claim, successorBeeId);
      else if (admission?.ok && admission.reservation) store.bindAccountAdmission(admission.reservation.id, successorBeeId);
      return admitted;
    });
    return { operation: threadOperationView(operation), deduped: false,
      ...(claim ? { allocation: claim.allocation, allocationClaimId: claim.id } : {}),
      ...(allocation ? { allocation } : {}) };
  }

  private async rpcForkWithAdmission(params: Record<string, unknown>): Promise<ForkResult> {
    const store = this.mustStore();
    const key = this.idempotencyKeyOf(params);
    if (key != null && store.lookupRpcResult(key)) {
      return this.withIdempotency("bee.fork", params, () => this.rpcFork(params));
    }
    const source = store.getBee(this.requireBee(params));
    if (source?.account && this.accounts && !this.allocationClaimParam(params)
      && this.accounts.allocationMode() === "shadow") {
      await this.accounts.ensureFreshAdmissionLimits(source.agent, { model: this.modelParamOf({ args: source.args ?? [] }, source.agent) });
    }
    return this.withIdempotency("bee.fork", params, () => this.rpcFork(params));
  }

  private rpcFork(params: Record<string, unknown>): ForkResult {
    const store = this.mustStore();
    const key = this.idempotencyKeyOf(params);
    if (key != null) {
      const original = store.getCommandByIdempotencyKey(key);
      if (original) {
        const bee = store.getBee(original.beeId);
        if (bee) {
          return { beeId: bee.id, commandId: original.id, forkedFrom: bee.forkedFrom ?? "", forkSeed: bee.forkSeed, messageId: null, bee: toPublicBee(bee), status: original.status, deduped: true };
        }
      }
    }
    const sourceId = this.requireBee(params);
    const source = store.getBee(sourceId);
    if (!source) throw new RpcError("bee_not_found", `bee not found: ${sourceId}`);
    if (source.substrate === "cell") {
      throw new RpcError("invalid_request", `bee ${sourceId} runs in a cell (single-tenant checkout); spawn a new cell bee instead of forking`);
    }
    if (!source.providerSessionId) throw new RpcError("thread_history_unavailable", "Fork requires an existing provider conversation");
    const adapter = this.cfg.agents[source.agent]?.adapter ?? source.agent;
    if (adapter !== "claude" && adapter !== "codex") throw new RpcError("thread_unsupported", `Fork is unsupported for ${adapter}`);
    const name = params.name === undefined ? `${source.name}-fork` : this.param(params, "name");
    const id = typeof params.id === "string" && params.id.length > 0 ? params.id : randomUUID();
    const forkSeed = source.providerSessionId;
    const driver = this.driver;
    const claim = this.allocationClaimParam(params);
    const claimedAccount = claim
      ? this.accountFromClaim(
          claim, "fork", source.agent, id, 0, null,
          this.modelParamOf({ args: source.args ?? [] }, source.agent),
        )
      : null;
    if (claimedAccount && claimedAccount.id !== source.account) {
      throw new RpcError("account_claim_refused", `fork claim ${claim!.id} does not preserve the source account`);
    }
    if (source.account && this.accounts && !claim && this.accounts.allocationMode() === "active") {
      this.ownerClaimRequired(source.agent, "fork");
    }
    const admission = source.account && this.accounts && !claim
      ? this.accounts.admitNewWork(source.agent, {
          operation: "fork",
          requestKey: key ?? `fork:${id}`,
          model: this.modelParamOf({ args: source.args ?? [] }, source.agent),
          context: this.allocationContextParam(params),
          onlyAccountIds: new Set([source.account]),
          reconcileAfterGeneration: 0,
        })
      : null;
    if (admission && !admission.ok) {
      throw new RpcError(admission.code, admission.message, { allocation: admission.receipt as unknown as Record<string, unknown> });
    }
    const { bee } = store.createBee({
      id,
      name,
      agent: source.agent,
      substrate: source.substrate,
      cwd: source.cwd,
      title: source.title ?? undefined,
      tags: withoutRoleTags(source.tags),
      sessionLogPath: driver ? driver.sessionLogPath(id) : undefined,
      env: { ...source.env },
      args: source.args,
      parentId: source.id,
      parentExternal: false,
      forkedFrom: source.id,
      forkSeed,
      // v7: a fork runs on the source's account (same identity, same home).
      account: claimedAccount?.id ?? source.account,
    });
    if (claim) this.consumeAccountClaim(claim, bee.id);
    else if (admission?.ok && admission.reservation) store.bindAccountAdmission(admission.reservation.id, bee.id);
    store.recordFork(id, source.id, forkSeed);
    const cmd = store.enqueueCommand("spawn", id, {}, key == null ? {} : { idempotencyKey: key });
    this.log(`bee.fork source=${source.id} fork=${id} seed=${forkSeed ?? "-"} cmd=${cmd.id}`);
    return { beeId: id, commandId: cmd.id, forkedFrom: source.id, forkSeed, messageId: null, bee: toPublicBee(bee),
      ...(claim ? { allocation: claim.allocation, allocationClaimId: claim.id } : {}),
      ...(admission?.ok ? { allocation: admission.receipt } : {}) };
  }

  private rpcChildren(params: Record<string, unknown>): ChildrenResult {
    const store = this.mustStore();
    const beeId = this.requireBee(params);
    return { beeId, children: store.listChildren(beeId).map((b) => this.viewOf(store, b.id)) };
  }

  private rpcHumanOutput(verb: "bee.tell", params: Record<string, unknown>, conn: RpcConn): BeeTellResult;
  private rpcHumanOutput(verb: "bee.react", params: Record<string, unknown>, conn: RpcConn): BeeReactResult;
  private rpcHumanOutput(verb: "bee.setHumanOutputMode", params: Record<string, unknown>, conn: RpcConn): SetHumanOutputModeResult;
  private rpcHumanOutput(verb: "bee.tell" | "bee.react" | "bee.setHumanOutputMode", params: Record<string, unknown>, conn: RpcConn) {
    const allowed = verb === "bee.tell" ? ["beeId", "text", "replyTo", "idempotencyKey"] : verb === "bee.react" ? ["beeId", "messageId", "emoji", "idempotencyKey"] : ["beeId", "mode", "idempotencyKey"];
    for (const key of Object.keys(params)) if (!allowed.includes(key)) throw new RpcError("invalid_request", `${verb} does not accept ${key}`);
    const beeId = this.requireBee(params);
    if (verb !== "bee.setHumanOutputMode" && conn.authenticatedBeeId !== beeId) throw new RpcError("caller_not_trusted", "Human output requires the matching authenticated bee principal.");
    if (verb === "bee.setHumanOutputMode" && !conn.humanOutputManagement) throw new RpcError("caller_not_trusted", "Mode changes require trusted local-service management.");
    const idempotencyKey = this.param(params, "idempotencyKey");
    const store = this.mustStore();
    if (verb === "bee.setHumanOutputMode") return store.setHumanOutputMode(beeId, params.mode as HumanOutputMode, idempotencyKey);
    if (verb === "bee.tell") return store.tellHuman({ beeId, text: params.text, ...(params.replyTo !== undefined ? { replyTo: params.replyTo } : {}), idempotencyKey } as BeeTellParams);
    return store.reactHuman({ beeId, messageId: params.messageId, emoji: params.emoji, idempotencyKey } as BeeReactParams);
  }

  private rpcQuestionAsk(params: Record<string, unknown>): QuestionAskResult {
    const beeId = this.requireBee(params);
    const text = this.param(params, "text");
    const options = this.stringListParam(params, "options", "question.ask");
    const question = this.mustStore().askQuestion(beeId, {
      ...(typeof params.id === "string" && params.id.length > 0 ? { id: params.id } : {}),
      text,
      options: options ?? null,
    });
    this.log(`question.ask bee=${beeId} question=${question.id}`);
    return { question };
  }

  private rpcQuestionAnswer(params: Record<string, unknown>): QuestionAnswerResult {
    const store = this.mustStore();
    const questionId = this.param(params, "questionId");
    const answer = this.param(params, "answer");
    if (!store.getQuestion(questionId)) throw new RpcError("question_not_found", `question not found: ${questionId}`);
    const res = store.answerQuestion(questionId, answer, { answeredBy: "rpc" });
    store.afterCommit(() => this.requestTick());
    this.log(`question.answer question=${questionId} bee=${res.question.beeId} msg=${res.send.message.id}${res.send.wakeCommand ? ` wake=${res.send.wakeCommand.id}` : ""}`);
    return {
      question: res.question,
      messageId: res.send.message.id,
      commandId: res.send.wakeCommand?.id ?? null,
      unarchived: res.send.unarchived,
    };
  }

  private rpcQuestionDismiss(params: Record<string, unknown>): QuestionDismissResult {
    for (const key of Object.keys(params)) if (!["questionId", "idempotencyKey"].includes(key)) throw new RpcError("invalid_request", `question.dismiss does not accept ${key}`);
    const questionId = this.param(params, "questionId");
    const key = this.idempotencyKeyOf(params);
    if (!key) throw new RpcError("invalid_request", "question.dismiss requires idempotencyKey");
    const store = this.mustStore();
    const before = store.lastAuditSeq();
    const result = store.dismissQuestionWithKey(questionId, key);
    if (store.lastAuditSeq() !== before) store.afterCommit(() => this.requestTick());
    return result;
  }

  private rpcQuestionWithdraw(params: Record<string, unknown>, conn: RpcConn): QuestionWithdrawResult {
    const caller = conn.authenticatedBeeId;
    if (!caller) throw new RpcError("caller_not_trusted", "Withdrawal requires an authenticated session principal.");
    for (const key of Object.keys(params)) if (!["questionId", "reason", "idempotencyKey"].includes(key)) throw new RpcError("invalid_request", `question.withdraw does not accept ${key}`);
    const questionId = this.param(params, "questionId");
    const reason = this.param(params, "reason");
    const callerKey = this.idempotencyKeyOf(params);
    if (!callerKey) throw new RpcError("invalid_request", "question.withdraw requires idempotencyKey");
    return this.mustStore().withdrawQuestionWithKey(questionId, caller, reason, callerKey);
  }

  private rpcQuestionList(params: Record<string, unknown>): QuestionListResult {
    const store = this.mustStore();
    const beeId = params.beeId === undefined || params.beeId === null ? undefined : this.requireBee(params);
    if (params.open !== undefined && params.open !== null && typeof params.open !== "boolean") {
      throw new RpcError("invalid_request", "question.list: open must be a boolean when given");
    }
    const open = typeof params.open === "boolean" ? params.open : undefined;
    return { questions: store.listQuestions({ ...(beeId ? { beeId } : {}), ...(open !== undefined ? { open } : {}) }) };
  }

  private rpcSealCreate(params: Record<string, unknown>): SealCreateResult {
    const beeId = this.requireBee(params);
    const title = this.param(params, "title");
    const body = params.body === undefined || params.body === null ? "" : params.body;
    if (typeof body !== "string") throw new RpcError("invalid_request", "seal.create: body must be a string");
    const refs = this.stringListParam(params, "refs", "seal.create");
    const seal = this.mustStore().createSeal(beeId, {
      ...(typeof params.id === "string" && params.id.length > 0 ? { id: params.id } : {}),
      title,
      body,
      refs,
    });
    this.log(`seal.create bee=${beeId} seal=${seal.id}`);
    return { seal };
  }

  private rpcSealList(params: Record<string, unknown>): SealListResult {
    const store = this.mustStore();
    const beeId = params.beeId === undefined || params.beeId === null ? undefined : this.requireBee(params);
    return { seals: store.listSeals(beeId ? { beeId } : {}) };
  }

  private rpcTaskAdd(params: Record<string, unknown>): TaskAddResult {
    const store = this.mustStore();
    const title = this.param(params, "title");
    let list: string;
    if (typeof params.list === "string" && params.list.length > 0) {
      list = params.list;
    } else {
      const beeId = this.requireBee(params);
      list = beeTaskList(beeId);
    }
    const originKind =
      params.originKind === "user" || params.originKind === "self" || params.originKind === "bee"
        ? params.originKind
        : "user";
    const originSender =
      typeof params.originSender === "string" && params.originSender.length > 0 ? params.originSender : "operator";
    const body = params.body === undefined || params.body === null ? undefined : params.body;
    if (body !== undefined && typeof body !== "string") throw new RpcError("invalid_request", "task.add: body must be a string");
    const autoRequested = typeof params.auto === "boolean" ? params.auto : undefined;
    const questId = typeof params.questId === "string" && params.questId.length > 0 ? params.questId : undefined;
    let context: Record<string, unknown> | undefined;
    if (params.context !== undefined && params.context !== null) {
      if (typeof params.context !== "object" || Array.isArray(params.context)) {
        throw new RpcError("invalid_request", "task.add: context must be a JSON object");
      }
      context = params.context as Record<string, unknown>;
    }
    try {
      const res = store.addTask({
        list,
        title,
        originKind,
        originSender,
        ...(body !== undefined ? { body } : {}),
        ...(autoRequested !== undefined ? { autoRequested } : {}),
        ...(questId !== undefined ? { questId } : {}),
        ...(context !== undefined ? { context } : {}),
      });
      this.log(`task.add list=${res.task.list} task=${res.task.id}`);
      return { task: res.task, ...(res.warning ? { warning: res.warning } : {}) };
    } catch (err) {
      if (err instanceof RpcError) throw err;
      throw new RpcError("invalid_request", err instanceof Error ? err.message : String(err));
    }
  }

  private rpcTaskList(params: Record<string, unknown>): TaskListResult {
    const store = this.mustStore();
    let list: string | undefined;
    let beeId: string | undefined;
    if (typeof params.list === "string" && params.list.length > 0) list = params.list;
    else if (params.beeId !== undefined && params.beeId !== null) {
      beeId = this.requireBee(params);
      list = beeTaskList(beeId);
    }
    let statuses: Array<"pending" | "queued" | "in-progress" | "done" | "blocked" | "cancelled"> | undefined;
    if (params.statuses !== undefined && params.statuses !== null) {
      if (!Array.isArray(params.statuses) || params.statuses.some((s) => !isTaskStatus(s))) {
        throw new RpcError("invalid_request", "task.list: statuses must be an array of known statuses");
      }
      statuses = params.statuses as NonNullable<typeof statuses>;
    }
    const tasks = store.listTasks({
      ...(list ? { list } : {}),
      ...(beeId && !list ? { beeId } : {}),
      ...(statuses ? { statuses } : {}),
    });
    return { list: list ?? null, tasks };
  }

  private rpcTaskGet(params: Record<string, unknown>): TaskGetResult {
    const taskId = this.param(params, "taskId");
    const task = this.mustStore().getTask(taskId);
    if (!task) throw new RpcError("task_not_found", `task not found: ${taskId}`);
    return { task };
  }

  private rpcTaskTransition(params: Record<string, unknown>): TaskTransitionResult {
    const taskId = this.param(params, "taskId");
    const action = this.param(params, "action");
    if (!isTaskTransitionAction(action)) {
      throw new RpcError("invalid_request", `task.transition: action must be one of ${TASK_TRANSITION_ACTIONS.join("|")}`);
    }
    if (!this.mustStore().getTask(taskId)) throw new RpcError("task_not_found", `task not found: ${taskId}`);
    const reason = typeof params.reason === "string" && params.reason.length > 0 ? params.reason : undefined;
    const task = this.mustStore().transitionTask(taskId, action, reason !== undefined ? { reason } : {});
    this.log(`task.${action} task=${taskId} status=${task.status}`);
    return { task };
  }

  private rpcTaskClaim(params: Record<string, unknown>): TaskClaimResult {
    const list = this.param(params, "list");
    const claimant = this.param(params, "claimant");
    const task = this.mustStore().claimTask(list, claimant);
    return { task };
  }

  private rpcTaskMove(params: Record<string, unknown>): TaskMoveResult {
    const taskId = this.param(params, "taskId");
    if (!this.mustStore().getTask(taskId)) throw new RpcError("task_not_found", `task not found: ${taskId}`);
    const before = typeof params.before === "string" && params.before.length > 0 ? params.before : undefined;
    const after = typeof params.after === "string" && params.after.length > 0 ? params.after : undefined;
    const task = this.mustStore().moveTask(taskId, { ...(before ? { before } : {}), ...(after ? { after } : {}) });
    return { task };
  }

  private rpcTaskEdit(params: Record<string, unknown>): TaskEditResult {
    const taskId = this.param(params, "taskId");
    if (!this.mustStore().getTask(taskId)) throw new RpcError("task_not_found", `task not found: ${taskId}`);
    const title = typeof params.title === "string" ? params.title : undefined;
    const body = params.body === undefined ? undefined : params.body === null ? null : params.body;
    if (body !== undefined && body !== null && typeof body !== "string") {
      throw new RpcError("invalid_request", "task.edit: body must be a string or null");
    }
    const auto = typeof params.auto === "boolean" ? params.auto : undefined;
    const task = this.mustStore().editTask(taskId, {
      ...(title !== undefined ? { title } : {}),
      ...(body !== undefined ? { body } : {}),
      ...(auto !== undefined ? { auto } : {}),
    });
    return { task };
  }

  private rpcTaskSupplyGet(params: Record<string, unknown>): TaskSupplyGetResult {
    const beeId = this.requireBee(params);
    return { supply: this.mustStore().getTaskSupply(beeId) };
  }

  private rpcTaskSupplySet(params: Record<string, unknown>): TaskSupplySetResult {
    const beeId = this.requireBee(params);
    if (params.on !== undefined && params.on !== null && typeof params.on !== "boolean") {
      throw new RpcError("invalid_request", "task.supply.set: on must be a boolean");
    }
    if (params.limit !== undefined && params.limit !== null && typeof params.limit !== "number") {
      throw new RpcError("invalid_request", "task.supply.set: limit must be a number");
    }
    const supply = this.mustStore().setTaskSupply(beeId, {
      ...(typeof params.on === "boolean" ? { on: params.on } : {}),
      ...(typeof params.limit === "number" ? { limit: params.limit } : {}),
    });
    this.log(`task.supply bee=${beeId} on=${supply.on} limit=${supply.limit} paused=${supply.paused}`);
    return { supply };
  }

  private rpcSend(params: Record<string, unknown>, humanChat?: HumanChatAdmission): SendRpcResult {
    const store = this.mustStore();
    const beeId = this.param(params, "beeId");
    const body = this.param(params, "body");
    if (/^\s*\/login(?:\s|$)/i.test(body)) {
      const accountId = store.getBee(beeId)?.account;
      const account = accountId ? store.getAccount(accountId) : null;
      if (account) this.mustAccounts().assertLocalAccount(account);
    }
    let sender = "operator";
    if (params.sender !== undefined && params.sender !== null) {
      if (typeof params.sender !== "string" || params.sender.length === 0) {
        throw new RpcError("invalid_request", "send: sender must be a non-empty string when given");
      }
      sender = params.sender;
      if (sender !== "operator" && !sender.startsWith("human:") && !REMOTE_SENDER_RE.test(sender)
        && store.getBee(sender) == null) {
        throw new RpcError("invalid_request", `send: sender bee not found: ${sender}`);
      }
      if (sender.startsWith("human:") && sender.slice("human:".length).trim().length === 0) {
        throw new RpcError("invalid_request", "send: human sender name must not be empty");
      }
    }
    if (humanChat && (params.senderKind === "automation" || sender !== "operator" && !sender.startsWith("human:"))) throw new RpcError("human_chat_invalid", "Authenticated human chat requires an operator or human sender");
    // v8: optional delivery urgency (spec 01 Q2 amendment); omitted = 'next'.
    let urgency: Urgency = "next";
    if (params.urgency !== undefined && params.urgency !== null) {
      if (typeof params.urgency !== "string" || !(MESSAGE_URGENCIES as readonly string[]).includes(params.urgency)) {
        throw new RpcError("invalid_request", `send: urgency must be one of ${MESSAGE_URGENCIES.join("|")}`);
      }
      urgency = params.urgency as Urgency;
    }
    let senderKind: SenderKind | undefined;
    if (params.senderKind !== undefined && params.senderKind !== null) {
      if (typeof params.senderKind !== "string" || !(SENDER_KINDS as readonly string[]).includes(params.senderKind)) {
        throw new RpcError("invalid_request", `send: senderKind must be one of ${SENDER_KINDS.join("|")}`);
      }
      senderKind = params.senderKind as SenderKind;
      if (isPeerSender(sender, (id) => store.getBee(id) != null)) {
        throw new RpcError("invalid_request", "send: senderKind is only for operator and human senders; an agent's mail is always mail");
      }
    }
    // Admission establishes human provenance; ordinary Apiary chat may omit
    // senderKind. Preserve its attribution, including explicit automation.
    if (humanChat) senderKind = "human";
    if (this.phoneOriginOf(params)) { sender = `remote:${this.phoneOriginOf(params)!.issuerNodeId}/phone`; senderKind = undefined; }
    const idempotencyKey = this.idempotencyKeyOf(params);
    const scheduleKey = this.hostPower?.isEnabled && senderKind === "automation" ? scheduleCollapseKeyOf(idempotencyKey ?? undefined) : null;
    const res = store.send(beeId, body, { sender, urgency, ...(params.automationKind !== undefined ? { automationKind: params.automationKind as AutomationKind, ...(typeof params.automationRef === "string" ? { automationRef: params.automationRef } : {}) } : {}), ...((params as Record<PropertyKey,unknown>)[AUTOMATION_REFERENCE] ? {automationReference:(params as Record<PropertyKey,unknown>)[AUTOMATION_REFERENCE] as import("../../core/src/types.ts").AutomationReference} : {}), ...(humanChat ? { humanChat } : {}), ...(senderKind ? { senderKind } : {}), ...(scheduleKey ? { scheduleKey } : {}), ...this.phoneSendOptions(params) });
    if (scheduleKey && this.core?.isDarkWakeHeldOrActive(beeId)) {
      store.collapseDarkWakeSchedule(beeId, scheduleKey, res.message.id, res.message.body);
    }
    const isHumanSend = Boolean(humanChat) || Boolean(this.phoneOriginOf(params)) || (senderKind !== "automation" && params.automationKind === undefined && !isPeerSender(sender, (id) => store.getBee(id) != null) && (sender === "operator" || sender.startsWith("human:")));
    if (isHumanSend && store.hasPendingSleepRetry(beeId)) {
      store.clearSleepRetryState(beeId);
    }
    this.forwardIfMailboxOnly(beeId, res.message);
    store.afterCommit(() => this.requestTick());
    const held = this.authResume?.waitingForMaterial(beeId);
    return { messageId: res.message.id, commandId: res.wakeCommand?.id ?? null, unarchived: res.unarchived,
      ...(held ? { runtimeStartHold: { code: "account_auth_needed" as const, message: "Waiting for refreshed account material" as const } } : {}) };

  }

  private forwardIfMailboxOnly(beeId: string, message: MessageRow): void {
    const forward = this.deps.forwardMailboxOnlyMail;
    if (!forward) return;
    const bee = this.mustStore().getBee(beeId);
    if (!bee || !isInboxAgent(bee.agent)) return;
    this.mustStore().afterCommit(() => {
      Promise.resolve()
        .then(() => forward({ bee, message }))
        .catch((err: unknown) => this.log(`mailbox_only.forward_failed bee=${beeId} message=${message.id} error=${activationFailureName(err)}`));
    });
  }

  private rpcMailbox(params: Record<string, unknown>): { messages: MessageRow[] } {
    const beeId = this.requireBee(params);
    const sinceId = params.sinceId === undefined || params.sinceId === null ? undefined : this.numberParam(params, "sinceId");
    if (params.unread !== undefined && typeof params.unread !== "boolean") {
      throw new RpcError("invalid_request", "mailbox: unread must be a boolean");
    }
    return { messages: filterMailbox(this.mustStore().listMessages(beeId), { sinceId, unread: params.unread === true }) };
  }

  private rpcMailAck(params: Record<string, unknown>): { acked: number[] } {
    const beeId = this.requireBee(params);
    const throughId = params.all === true ? Number.MAX_SAFE_INTEGER : this.numberParam(params, "throughId");
    return this.mustStore().ackMail(beeId, throughId);
  }

  private rpcEnqueue(
    verb: string,
    beeId: string,
    args: Record<string, unknown>,
    params: Record<string, unknown>,
  ): MutationResult {
    const store = this.mustStore();
    const rt = store.currentRuntime(beeId);
    if (rt && rt.state !== "stopped" && rt.pid !== null && (verb === "stop" || verb === "archive")) {
      const binding = store.runtimeProcessIdentity(beeId, rt.generation), value = inspectProcess(rt.pid);
      if (binding.kind !== "bound" || value.kind === "unavailable" || value.kind === "present" && !sameProcess(binding.identity, value)) this.retainProcessIdentity(beeId, rt.generation);
    }
    const unresolved = !!rt && this.identityRecovery.has(beeId, rt.generation) && (verb === "stop" || verb === "archive");
    const key = this.idempotencyKeyOf(params) ?? (unresolved ? `identity-pending:${verb}:${beeId}:${rt!.generation}` : null);
    const cmd = store.enqueueCommand(verb, beeId, args, key == null ? {} : { idempotencyKey: key });
    if (unresolved) return {commandId: cmd.id, status: cmd.status, ...(cmd.deduped ? {deduped: true} : {}), pending: {code: "process_identity_unresolved", message: "stop pending process identity proof"}};
    // Core-level dedup (the UNIQUE key column) can answer even before the
    // rpc_idempotency record exists — surface it the same way.
    if (cmd.deduped) return { commandId: cmd.id, status: cmd.status, deduped: true };
    return { commandId: cmd.id };
  }

  private identityDiagnostic(beeId: string, generation: number | null) {
    const diagnostic = this.identityRecovery.diagnostic(beeId, generation, Date.now());
    return diagnostic ? {identityDiagnostic: diagnostic} : {};
  }

  private viewOf(store: CoreStore, beeId: string): ViewResult {
    const bee = store.getBee(beeId);
    const view = store.view(beeId);
    return {
      ...this.identityDiagnostic(beeId, store.currentRuntime(beeId)?.generation ?? null),
      view: bee ? { ...view, claudeAiConnectors: this.claudeAiConnectorsView(bee) } : view,
      bee: mirrorBeeRow(bee),
      runtime: bee ? store.currentRuntime(beeId) : null,
      move: bee ? (() => { const m = store.latestMoveOf(bee.id); return m ? toBeeMoveView(m) : null; })() : null,
      cell: bee?.cellId ? store.getCell(bee.cellId) : null,
      handoff: bee ? (() => { const h = store.latestHandoffOf(bee.id); return h ? toBeeHandoffView(h) : null; })() : null,
      ...(() => { const flags = bee ? store.activeFlags(beeId) : []; return flags.length > 0 ? { flagDetails: flags.map(beeFlagDetail) } : {}; })(),
    };
  }

  private rpcList(params: Record<string, unknown>): ListResult {
    const store = this.mustStore();
    const { limit, after, refs } = params;
    const lifecycle = params.lifecycle ?? null;
    if (lifecycle !== null && lifecycle !== "active" && lifecycle !== "archived") throw new RpcError("invalid_request", "list: lifecycle must be active or archived");
    const shape = (rows: BeeViewRow[]): ViewResult[] => rows.map(row => ({...row, bee: mirrorBeeRow(row.bee), ...this.identityDiagnostic(row.view.beeId, row.view.generation)}));
    if (refs !== undefined) {
      if (!Array.isArray(refs) || refs.length === 0 || refs.length > LIST_REFS_MAX || !refs.every((ref): ref is string => typeof ref === "string" && ref.length > 0 && Buffer.byteLength(ref) <= LIST_REF_MAX_BYTES)) {
        throw new RpcError("invalid_request", `list: refs must be 1 to ${LIST_REFS_MAX} non-empty strings of at most ${LIST_REF_MAX_BYTES} bytes`);
      }
      if (lifecycle !== null || after !== undefined) throw new RpcError("invalid_request", "list: refs cannot be combined with lifecycle or after");
      if (limit === undefined) return {views: shape(store.listBeeViewRowsForRefs(refs))};
      if (typeof limit !== "number" || !Number.isSafeInteger(limit) || limit < 1 || limit > LIST_PAGE_MAX_LIMIT) throw new RpcError("invalid_request", `list: limit must be an integer from 1 to ${LIST_PAGE_MAX_LIMIT}`);
      const bounded = store.listBoundedBeeViewRowsForRefs(refs, limit);
      const views = shape(bounded.rows).map((view, index) => ({ ...view, refMatch: bounded.rows[index]!.refMatch }));
      return {views, matched: bounded.matched, truncated: bounded.matched > views.length};
    }
    if (limit === undefined) {
      if (after !== undefined) throw new RpcError("invalid_request", "list: after requires limit");
      return {views: shape(store.listBeeViewRows(lifecycle))};
    }
    if (lifecycle !== "archived") throw new RpcError("invalid_request", "list: limit pages archived bees; pass lifecycle archived");
    if (typeof limit !== "number" || !Number.isSafeInteger(limit) || limit < 1 || limit > LIST_PAGE_MAX_LIMIT) throw new RpcError("invalid_request", `list: limit must be an integer from 1 to ${LIST_PAGE_MAX_LIMIT}`);
    const rows = store.listBeeViewRows("archived", { limit: limit + 1, ...(after === undefined ? {} : { after: archivedCursor(after) }) });
    const page = rows.slice(0, limit);
    const last = page[page.length - 1];
    return {views: shape(page), next: rows.length > limit && last ? archivedCursorText({ archivedAt: last.bee.archivedAt ?? 0, id: last.bee.id }) : null};
  }

  /**
   * `audit.tail` — bounded audit-log read for `hive v2 events`. `afterSeq`
   * is a follow cursor (rows with seq > afterSeq only); `limit` keeps the
   * LAST n rows after the bee filter (default 100, capped at 1000).
   */
  private transcriptSegmentsStatus(): TranscriptSegmentsStatus {
    const cfg = this.cfg.transcriptSegments;
    return { enabled: true, store: this.transcriptObjects?.locator ?? null, projectionVersion: TRANSCRIPT_PROJECTION_VERSION, maxLines: cfg.maxLines, maxRawBytes: cfg.maxRawBytes, backlog: this.segmenter?.backlog() ?? 0, objects: this.segmenter?.objects() ?? null };
  }

  private lastObjectSweepAt: number | null = null;
  private championHomes: ChampionHomeSync | null = null;
  private resumeSync: BeeResumeSync | null = null;
  private readonly pendingImports = new Map<string, { params: Record<string, unknown>; reason: BeeImportReason | null }>();

  private segmenterTick(): void {
    const now = Date.now();
    const due = this.lastObjectSweepAt == null ? now - this.startedAt >= (this.deps.transcriptSweepDelayMs ?? 60_000) : now - this.lastObjectSweepAt >= 24 * 60 * 60_000;
    if (!due) return;
    const segmenter = this.segmenter;
    if (segmenter && segmenter.backlog() > 0) return;
    if (!segmenter && !this.championHomes && !this.resumeSync) return;
    this.lastObjectSweepAt = now;
    if (segmenter) void segmenter.sweepOrphans().catch((err) => this.log(`transcripts.objects.sweep_failed ${err instanceof Error ? err.message : String(err)}`));
    if (this.championHomes) void this.championHomes.sweepOrphans().catch((err) => this.log(`champion.home.sweep_failed ${err instanceof Error ? err.message : String(err)}`));
    if (this.resumeSync) void this.resumeSync.sweepOrphans().catch((err) => this.log(`bee.resume.sweep_failed ${err instanceof Error ? err.message : String(err)}`));
  }

  private assertBeeNotFenced(verb: string, beeId: string): void {
    const fence = this.mustStore().beeEpoch(beeId);
    if (fence.fencedAt != null) throw new RpcError("champion_fenced", `${verb}: bee ${beeId} is fenced at epoch ${fence.epoch}; another executor owns the incarnation`);
  }

  private rpcBeeFence(params: Record<string, unknown>): BeeFenceResult {
    const beeId = this.requireBee(params);
    const store = this.mustStore();
    const epoch = params.epoch;
    if (typeof epoch !== "number" || !Number.isInteger(epoch) || epoch < 0) throw new RpcError("invalid_request", "bee.fence: epoch must be a non-negative integer");
    const current = store.beeEpoch(beeId);
    if (epoch < current.epoch) throw new RpcError("champion_fenced", `bee.fence: epoch ${epoch} is older than this node's epoch ${current.epoch} for ${beeId}`);
    const runtime = store.currentRuntime(beeId);
    const live = runtime != null && runtime.state !== "stopped";
    const fenced = store.fenceBee(beeId, epoch);
    const commandId = live ? this.rpcEnqueue("stop", beeId, { cause: "stopped_by_user" }, params).commandId : null;
    this.log(`bee.fence bee=${beeId} epoch=${epoch} stopped=${live}`);
    return { beeId, epoch: fenced.epoch, fencedAt: fenced.fencedAt, commandId, stopped: live };
  }

  private importDescriptor(params: Record<string, unknown>): BeeImportDescriptor {
    const raw = params.descriptor;
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new RpcError("invalid_request", "bee.import: descriptor must be an object");
    const d = raw as Record<string, unknown>;
    const str = (key: string, required = false): string | undefined => {
      const value = d[key];
      if (value === undefined || value === null) {
        if (required) throw new RpcError("invalid_request", `bee.import: descriptor.${key} is required`);
        return undefined;
      }
      if (typeof value !== "string" || value.length === 0) throw new RpcError("invalid_request", `bee.import: descriptor.${key} must be a non-empty string`);
      return value;
    };
    const id = str("id", true)!;
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) throw new RpcError("invalid_request", "bee.import: descriptor.id must be a UUID");
    const tags = d.tags === undefined ? [] : d.tags;
    if (!Array.isArray(tags) || !tags.every((t) => typeof t === "string")) throw new RpcError("invalid_request", "bee.import: descriptor.tags must be strings");
    const args = d.args === undefined || d.args === null ? null : d.args;
    if (args !== null && (!Array.isArray(args) || !args.every((a) => typeof a === "string"))) throw new RpcError("invalid_request", "bee.import: descriptor.args must be strings");
    const env = d.env === undefined ? {} : d.env;
    if (!env || typeof env !== "object" || Array.isArray(env) || !Object.values(env as Record<string, unknown>).every((v) => typeof v === "string")) throw new RpcError("invalid_request", "bee.import: descriptor.env must map strings to strings");
    const malformedEnvName = Object.keys(env).find((name) => !ENV_NAME.test(name));
    if (malformedEnvName !== undefined) throw new RpcError("invalid_request", `bee.import: descriptor.env ${JSON.stringify(malformedEnvName)} is not an environment variable name`);
    let cell: BeeImportDescriptor["cell"];
    if (d.cell !== undefined && d.cell !== null) {
      if (typeof d.cell !== "object" || Array.isArray(d.cell)) throw new RpcError("invalid_request", "bee.import: descriptor.cell must be an object");
      const c = d.cell as Record<string, unknown>;
      if (typeof c.originRepo !== "string" || c.originRepo.length === 0) throw new RpcError("invalid_request", "bee.import: descriptor.cell.originRepo is required");
      for (const field of ["sha", "wipSha", "wipTree"] as const) {
        if (c[field] !== undefined && (typeof c[field] !== "string" || !/^[0-9a-f]{40,64}$/.test(c[field] as string))) throw new RpcError("invalid_request", `bee.import: descriptor.cell.${field} must be a git object id`);
      }
      if ((c.wipSha === undefined) !== (c.wipTree === undefined)) throw new RpcError("invalid_request", "bee.import: descriptor.cell.wipSha and wipTree go together");
      cell = { originRepo: c.originRepo, ...(typeof c.sha === "string" ? { sha: c.sha } : {}), ...(typeof c.wipSha === "string" ? { wipSha: c.wipSha, wipTree: c.wipTree as string } : {}) };
    }
    const cwd = str("cwd");
    if (!cell && !cwd) throw new RpcError("invalid_request", "bee.import: descriptor needs cwd or cell");
    if ((d.humanRef === undefined) !== (d.issuingNamespace === undefined)) throw new RpcError("invalid_request", "bee.import: humanRef and issuingNamespace go together");
    if (d.createdAt !== undefined && (typeof d.createdAt !== "number" || !Number.isFinite(d.createdAt))) throw new RpcError("invalid_request", "bee.import: descriptor.createdAt must be a number");
    if (d.parentExternal !== undefined && typeof d.parentExternal !== "boolean") throw new RpcError("invalid_request", "bee.import: descriptor.parentExternal must be a boolean");
    return {
      id, name: str("name", true)!, agent: str("agent", true)!, args, env: env as Record<string, string>, tags: tags as string[],
      title: str("title") ?? null, ...(cwd ? { cwd } : {}), ...(cell ? { cell } : {}),
      providerSessionId: str("providerSessionId") ?? null, parentId: str("parentId") ?? null, parentExternal: d.parentExternal as boolean | undefined,
      ...(str("handle") ? { handle: str("handle") } : {}), ...(str("humanRef") ? { humanRef: str("humanRef"), issuingNamespace: str("issuingNamespace") } : {}),
      ...(typeof d.createdAt === "number" ? { createdAt: d.createdAt } : {}),
    };
  }

  private importResume(params: Record<string, unknown>): BeeImportResume | null {
    const raw = params.resume;
    if (raw === undefined || raw === null) return null;
    if (typeof raw !== "object" || Array.isArray(raw)) throw new RpcError("invalid_request", "bee.import: resume must be an object or null");
    const r = raw as Record<string, unknown>;
    if (typeof r.bundleRef !== "string" || !/^[a-f0-9]{64}$/.test(r.bundleRef)) throw new RpcError("invalid_request", "bee.import: resume.bundleRef must be a sha256 reference");
    if (typeof r.epoch !== "number" || !Number.isInteger(r.epoch) || r.epoch < 0) throw new RpcError("invalid_request", "bee.import: resume.epoch must be a non-negative integer");
    if (typeof r.providerSessionId !== "string" || r.providerSessionId.length === 0) throw new RpcError("invalid_request", "bee.import: resume.providerSessionId is required");
    const optional = (key: "stateKey" | "scope"): string | null => {
      const value = r[key];
      if (value === undefined || value === null) return null;
      if (typeof value !== "string") throw new RpcError("invalid_request", `bee.import: resume.${key} must be a string when given`);
      return value;
    };
    let bundleBytes: Buffer | null = null;
    if (r.bundleBytes !== undefined && r.bundleBytes !== null) {
      if (typeof r.bundleBytes !== "string" || r.bundleBytes.length > Math.ceil(BEE_IMPORT_BUNDLE_BYTES_MAX / 3) * 4) throw new RpcError("invalid_request", `bee.import: resume.bundleBytes must be base64 of at most ${BEE_IMPORT_BUNDLE_BYTES_MAX} bytes`);
      bundleBytes = Buffer.from(r.bundleBytes, "base64");
      if (bundleBytes.length === 0 || bundleBytes.length > BEE_IMPORT_BUNDLE_BYTES_MAX) throw new RpcError("invalid_request", `bee.import: resume.bundleBytes must decode to 1..${BEE_IMPORT_BUNDLE_BYTES_MAX} bytes`);
      if (createHash("sha256").update(bundleBytes).digest("hex") !== r.bundleRef) throw new RpcError("invalid_request", "bee.import: resume.bundleBytes do not hash to resume.bundleRef");
    }
    return { bundleRef: r.bundleRef, epoch: r.epoch, providerSessionId: r.providerSessionId, stateKey: optional("stateKey"), scope: optional("scope"), bundleBytes };
  }

  /**
   * Accounts an import is restoring into, by account id → importing bee ids.
   * The restore writes into the account home before the bee row exists, so
   * account.remove and the guarded lease removal treat it as a reference.
   */
  private readonly importingAccounts = new AccountHolds();

  private async rpcBeeImport(params: Record<string, unknown>): Promise<BeeImportResult> {
    const release: Array<() => void> = [];
    try {
      return await this.rpcBeeImportHeld(params, (accountId, beeId) => { release.push(this.importingAccounts.hold(accountId, beeId)); });
    } finally {
      for (const done of release) done();
    }
  }

  /** account_referenced while an import is restoring into the account's home. */
  private assertNotImporting(accountId: string): void {
    this.importingAccounts.assertFree(accountId);
  }

  /** Row deletion and lease reinstall wait for a guarded lease removal's journaled cleanup. */
  private assertLeaseCleanupDone(accountId: string): void {
    if (this.mustStore().leaseCleanupPending(accountId)) throw new RpcError("lease_unavailable", `Credential cleanup of the retired lease ${accountId} is still pending; finish it with account.lease.remove first.`, { account: accountId, reason: "lease_cleanup_pending" });
  }

  /** Boot: resume guarded lease removals whose revocation committed but whose cleanup did not finish. */
  private async resumeLeaseCleanups(): Promise<void> {
    const store = this.store, accounts = this.accounts;
    if (!store || !accounts) return;
    for (const id of store.listLeaseCleanups()) {
      try {
        const result = await accounts.removeLease(id);
        this.log(`account.lease.cleanup_resumed account=${id} disposition=${result.disposition}`);
      } catch (error) {
        this.log(`account.lease.cleanup_pending account=${id} err=${JSON.stringify(error instanceof Error ? error.message : String(error))}`);
      }
    }
  }

  private async rpcBeeImportHeld(params: Record<string, unknown>, hold: (accountId: string, beeId: string) => void): Promise<BeeImportResult> {
    if (!this.cfg.durability.import.enabled) throw new RpcError("capability_missing", "bee.import: durability.import.enabled is off on this node");
    const store = this.mustStore();
    const key = this.idempotencyKeyOf(params);
    if (key == null) throw new RpcError("invalid_request", "bee.import: idempotencyKey is required");
    const recorded = store.lookupRpcResult(key);
    if (recorded) {
      if (recorded.verb !== "bee.import") throw new RpcError("idempotency_conflict", `Key belongs to ${recorded.verb}, not bee.import`);
      return { ...(recorded.result as BeeImportResult), deduped: true };
    }
    const descriptor = this.importDescriptor(params);
    const resume = this.importResume(params);
    const lostRaw = params.lost;
    const lost = lostRaw && typeof lostRaw === "object" && !Array.isArray(lostRaw) && typeof (lostRaw as { questions?: unknown }).questions === "number" ? { questions: (lostRaw as { questions: number }).questions } : null;
    if (store.getBee(descriptor.id)) throw new RpcError("bee_exists", `bee.import: bee ${descriptor.id} already exists on this node`);
    const agentSpec = this.cfg.agents[descriptor.agent];
    const adapterName = agentSpec?.adapter ?? descriptor.agent;
    if (!agentSpec || !(ADAPTER_NAMES as readonly string[]).includes(adapterName)) throw new RpcError("harness_mismatch", `bee.import: agent '${descriptor.agent}' is not configured on this node`);
    const known = store.beeEpoch(descriptor.id);
    if (resume && resume.epoch < known.epoch) throw new RpcError("champion_fenced", `bee.import: resume epoch ${resume.epoch} is older than this node's epoch ${known.epoch} for ${descriptor.id}`);
    if (!resume && known.fencedAt != null) throw new RpcError("champion_fenced", `bee.import: bee ${descriptor.id} is fenced here at epoch ${known.epoch}; pass the handover epoch`);
    const substrate = descriptor.cell ? "cell" : "hsr";
    this.assertStartAdmission("bee.import", substrate === "cell" ? "cell" : "hsr");
    const { account, allocation, reservationId, claim } = this.resolveSpawnAccount("auto", descriptor.agent, { ...params, tags: descriptor.tags, parentId: descriptor.parentId }, key, "spawn", 0, null, descriptor.id);
    void allocation;
    // Hold the account (and its home) through the awaited restore below.
    if (account) hold(account.id, descriptor.id);
    const fenceRaw = params.fence;
    if (fenceRaw !== undefined && fenceRaw !== null && (typeof fenceRaw !== "object" || Array.isArray(fenceRaw) || typeof (fenceRaw as { epoch?: unknown }).epoch !== "number")) throw new RpcError("invalid_request", "bee.import: fence must be the bee.fence receipt {epoch, fencedAt} when given");
    const unfenced = fenceRaw === undefined || fenceRaw === null;
    if (unfenced) this.log(`bee.import.unfenced bee=${descriptor.id} note=no fence receipt; the Home must have fenced the old executor`);
    const homeKey = homeEnvFor(adapterName);
    let accountEnv = account && this.accounts ? this.accounts.homeEnvOf(account) : {};
    const accountHome = account?.homePath ?? null;
    let resumed: BeeImportResult["resumed"] = "fresh";
    let reason: BeeImportReason | null = resume ? null : "no_bundle";
    let wipRestore: BeeImportResult["wipRestore"] = null;
    const cell = substrate === "cell" ? this.planCell(descriptor.id, descriptor.name, { originRepo: descriptor.cell!.originRepo, ...(descriptor.cell!.sha ? { sha: descriptor.cell!.sha } : {}) } as SpawnCellParams) : null;
    const cwd = cell ? cell.spaceDir : descriptor.cwd!;
    if (resume) {
      const targetScope = resumeStateScope(adapterName, accountHome);
      if (resume.scope && targetScope && resume.scope !== targetScope) {
        reason = "account_mismatch";
        this.log(`bee.import.scope_mismatch bee=${descriptor.id} bundle_scope=${resume.scope} account_scope=${targetScope}`);
      } else if (!this.resumeSync) {
        reason = "no_hook";
      } else if (!resumeStateKey(adapterName, cwd) && adapterName !== "codex") {
        reason = "no_hook";
      } else {
        if (resume.bundleBytes) {
          const adopted = this.resumeSync.adoptBundle(resume.bundleRef, resume.bundleBytes);
          this.log(`bee.import.bundle_adopted bee=${descriptor.id} ref=${resume.bundleRef} bytes=${resume.bundleBytes.length} created=${adopted.created}`);
        }
        const restore = await this.resumeSync.restore({ beeId: descriptor.id, ref: resume.bundleRef, epoch: resume.epoch, destinationRoot: accountHome ?? cwd, harness: adapterName, fromKey: resume.stateKey, toKey: resumeStateKey(adapterName, cwd) });
        if (restore.ok) resumed = "native";
        else {
          reason = /missing/.test(restore.error ?? "") ? "bundle_missing" : "restore_failed";
          this.log(`bee.import.restore_failed bee=${descriptor.id} ref=${resume.bundleRef} err=${JSON.stringify(restore.error)}`);
        }
      }
    }
    if (account) {
      // The restore above awaited: the account picked before it may have been
      // removed, replaced or had its lease revoked meanwhile. Bind only the
      // same incarnation with live lease material.
      const current = store.getAccount(account.id);
      const refusal = accountRebindRefusal(account, current);
      if (refusal || !current) {
        if (reservationId) store.releaseAccountAdmission(reservationId);
        throw new RpcError(refusal ?? "account_not_found", `bee.import: account ${account.id} ${refusal === "account_lease_revoked" ? "lost its lease" : "was removed"} while the import restored its session; retry the import`, { account: account.id });
      }
      accountEnv = this.accounts ? this.accounts.homeEnvOf(current) : {};
    }
    const env: Record<string, string> = { ...descriptor.env };
    for (const key of ["CLAUDE_CONFIG_DIR", "CODEX_HOME", "GROK_HOME", "KIMI_HOME", "MUSE_HOME", "HOME", ...(homeKey ? [homeKey] : [])]) delete env[key];
    Object.assign(env, accountEnv);
    // Creation and the claim/reservation binding commit together: a claim that
    // expired during the restore leaves no bee behind.
    const created = store.transact(() => {
      const bee = store.createBee({
        id: descriptor.id,
        name: descriptor.name,
        agent: descriptor.agent,
        substrate,
        cwd,
        title: descriptor.title ?? undefined,
        tags: descriptor.tags ?? [],
        sessionLogPath: this.driver ? this.driver.sessionLogPath(descriptor.id) : undefined,
        args: descriptor.args ?? null,
        parentId: descriptor.parentId ?? null,
        parentExternal: descriptor.parentExternal ?? false,
        env,
        ...(account ? { account: account.id } : {}),
        ...(descriptor.handle ? { handle: descriptor.handle } : {}),
        ...(descriptor.humanRef && descriptor.issuingNamespace ? { humanRef: descriptor.humanRef, issuingNamespace: descriptor.issuingNamespace } : {}),
        ...(descriptor.createdAt !== undefined ? { createdAt: descriptor.createdAt } : {}),
        ...(resumed === "native" && resume ? { forkSeed: resume.providerSessionId } : {}),
      }).bee;
      if (claim) this.consumeAccountClaim(claim, bee.id);
      else if (reservationId) store.bindAccountAdmission(reservationId, bee.id);
      return bee;
    });
    if (cell) {
      reserveCell(this.cfg.cellsRoot, cell.reserve);
      const identity = localRepoIdentity(cell.reserve.originRepo);
      if (!identity) throw new RpcError("invalid_request", `bee.import: cannot read git identity of ${cell.reserve.originRepo}`);
      const row = store.putCell({ sourceBeeId: created.id, originRepo: cell.reserve.originRepo, sha: cell.reserve.sha, wrapper: cell.reserve.wrapper, spaceName: `${cell.reserve.repoName}-space-${cell.reserve.cellId}`, spaceDir: cell.spaceDir, gitCommonDirRealpath: identity.gitCommonDirRealpath, objectFormat: identity.objectFormat, sandbox: cell.reserve.sandbox });
      if (descriptor.cell?.wipSha && descriptor.cell.wipTree) {
        const adopted = adoptWipRef(cell.reserve.originRepo, this.wipNode(), row.id, descriptor.cell.wipSha, cell.reserve.sha);
        if (adopted === "adopted") {
          const at = Date.now();
          store.recordCellWip(row.id, { sha: descriptor.cell.wipSha, tree: descriptor.cell.wipTree, pushedAt: at, confirmedAt: at });
          wipRestore = "adopted";
        } else wipRestore = adopted === "parent_mismatch" ? "parent_mismatch" : "unreachable";
        this.log(`bee.import.wip bee=${created.id} cell=${row.id} sha=${descriptor.cell.wipSha} base=${cell.reserve.sha} outcome=${adopted}`);
      }
    }
    const epoch = store.takeoverBee(created.id, resume?.epoch ?? known.epoch).epoch;
    const seedMessageId = resumed === "native" ? null : await this.reseedImportedBee(created, params, reason);
    if (seedMessageId != null) resumed = "reseeded";
    else if (resumed !== "native" && reason === null) reason = "no_transcript";
    else if (resumed === "fresh" && reason === "no_bundle" && (this.importTranscriptRefs(params).length > 0 || this.importTranscriptTurns(params).length > 0)) reason = "no_transcript";
    const cmd = store.enqueueCommand("spawn", created.id, {}, { idempotencyKey: key });
    if (resumed === "native" && resume) {
      this.pendingImports.set(created.id, { params, reason });
      const markerKey = `bee.import.pending:${created.id}:${resume.providerSessionId}`;
      if (!store.lookupRpcResult(markerKey)) store.recordRpcResult(markerKey, "bee.import", null, { beeId: created.id, forkSeed: resume.providerSessionId, transcript: params.transcript ?? null, lost: params.lost ?? null, reason });
    }
    const result: BeeImportResult = { beeId: created.id, handle: created.handle, humanRef: created.human_ref, commandId: cmd.id, seedMessageId, resumed, reason: resumed === "native" ? null : reason, epoch, account: account?.id ?? null, lost, unfenced, wipRestore };
    store.recordRpcResult(key, "bee.import", cmd.id, result);
    this.log(`bee.import bee=${created.id} agent=${descriptor.agent} resumed=${result.resumed} reason=${result.reason ?? "-"} epoch=${epoch} account=${account?.id ?? "-"} cwd=${cwd}${cell ? " cell" : ""}`);
    return result;
  }

  private pendingImportOf(beeId: string, forkSeed: string): { params: Record<string, unknown>; reason: BeeImportReason | null } | null {
    const cached = this.pendingImports.get(beeId);
    if (cached) return cached;
    const marker = this.mustStore().lookupRpcResult(`bee.import.pending:${beeId}:${forkSeed}`);
    if (!marker || marker.verb !== "bee.import") return null;
    const payload = marker.result as { forkSeed?: unknown; transcript?: unknown; lost?: unknown; reason?: BeeImportReason | null };
    if (payload.forkSeed !== forkSeed) return null;
    return { params: { transcript: payload.transcript ?? null, lost: payload.lost ?? null }, reason: payload.reason ?? null };
  }

  private async importBootFailed(beeId: string, generation: number, flagged: boolean): Promise<void> {
    const store = this.mustStore();
    const bee = store.getBee(beeId);
    if (!bee || !bee.forkSeed) {
      this.pendingImports.delete(beeId);
      return;
    }
    const pending = this.pendingImportOf(beeId, bee.forkSeed);
    if (!pending) return;
    this.pendingImports.delete(beeId);
    store.clearForkSeed(beeId);
    const seedMessageId = await this.reseedImportedBee(bee, pending.params, "boot_failed");
    store.recordRpcResult(`bee.import.boot_failed:${beeId}:${generation}`, "bee.import", null, { beeId, resumed: seedMessageId != null ? "reseeded" : "fresh", reason: "boot_failed", seedMessageId });
    this.log(`bee.import.boot_failed bee=${beeId} gen=${generation} resumed=${seedMessageId != null ? "reseeded" : "fresh"} seed=${seedMessageId ?? "-"} flagged=${flagged}`);
    if (flagged) this.rpcEnqueue("revive", beeId, {}, {});
  }

  private importTranscriptRefs(params: Record<string, unknown>): string[] {
    const raw = params.transcript;
    if (raw === undefined || raw === null) return [];
    if (typeof raw !== "object" || Array.isArray(raw)) throw new RpcError("invalid_request", "bee.import: transcript must be an object or null");
    const refs = (raw as { segmentRefs?: unknown }).segmentRefs;
    if (refs === undefined) return [];
    if (!Array.isArray(refs) || refs.length > 200 || !refs.every((r) => typeof r === "string" && /^[a-f0-9]{64}$/.test(r))) throw new RpcError("invalid_request", "bee.import: transcript.segmentRefs must be up to 200 sha256 references");
    return refs as string[];
  }

  private importTranscriptTurns(params: Record<string, unknown>): Array<{ role: "user" | "assistant" | "tool" | "system"; text: string }> {
    const raw = params.transcript;
    if (raw === undefined || raw === null || typeof raw !== "object") return [];
    const turns = (raw as { turns?: unknown }).turns;
    if (turns === undefined) return [];
    if (!Array.isArray(turns) || turns.length > 500) throw new RpcError("invalid_request", "bee.import: transcript.turns must be up to 500 {role, text} entries");
    return turns.map((t) => {
      const turn = t as { role?: unknown; text?: unknown };
      if ((turn.role !== "user" && turn.role !== "assistant" && turn.role !== "tool" && turn.role !== "system") || typeof turn.text !== "string" || turn.text.length > 20_000) throw new RpcError("invalid_request", "bee.import: transcript.turns entries need role user|assistant|tool|system and text up to 20000 chars");
      return { role: turn.role, text: turn.text };
    });
  }

  private reseedTurns(beeId: string, refs: string[]): { turns: Array<{ role: "user" | "assistant" | "tool" | "system"; text: string }>; missing: string[]; lines: number; foreign: number } {
    const objects = createDirectoryTranscriptObjectStore(this.cfg.transcriptSegments.storeDir);
    const turns: Array<{ role: "user" | "assistant" | "tool" | "system"; text: string }> = [];
    const missing: string[] = [];
    let lines = 0;
    let foreign = 0;
    for (const ref of refs) {
      const bytes = objects.read(ref);
      if (!bytes) {
        missing.push(ref);
        continue;
      }
      let decoded;
      try {
        decoded = decodeProjectedSegment(decompressSegment(bytes));
      } catch (err) {
        this.log(`bee.import.reseed_segment_unreadable ref=${ref} err=${JSON.stringify(err instanceof Error ? err.message : String(err))}`);
        continue;
      }
      if (decoded.beeId !== beeId) {
        foreign += 1;
        this.log(`bee.import.reseed_segment_foreign bee=${beeId} ref=${ref} segment_bee=${decoded.beeId}`);
        continue;
      }
      for (const line of decoded.lines) {
        lines += 1;
        let events: unknown;
        try {
          events = JSON.parse(line.events);
        } catch {
          continue;
        }
        if (!Array.isArray(events)) continue;
        for (const event of events as Array<Record<string, unknown>>) {
          const role = event.role;
          const text = event.text;
          if ((event.kind === "message" || event.kind === undefined) && (role === "user" || role === "assistant" || role === "tool" || role === "system") && typeof text === "string" && text.trim().length > 0) {
            turns.push({ role, text: text.trim() });
          }
        }
      }
    }
    return { turns, missing, lines, foreign };
  }

  private async reseedImportedBee(bee: BeeRow, params: Record<string, unknown>, reason: BeeImportReason | null): Promise<number | null> {
    const refs = this.importTranscriptRefs(params);
    const given = this.importTranscriptTurns(params);
    if (refs.length === 0 && given.length === 0) return null;
    const store = this.mustStore();
    const read = this.reseedTurns(bee.id, refs);
    const turns = [...read.turns, ...given.map((t) => ({ role: t.role, text: t.text.trim() })).filter((t) => t.text.length > 0)];
    const { missing, lines, foreign } = read;
    if (turns.length === 0) {
      this.log(`bee.import.reseed_empty bee=${bee.id} refs=${refs.length} missing=${missing.length} foreign=${foreign} lines=${lines}`);
      return null;
    }
    const lostRaw = params.lost as { questions?: unknown } | null | undefined;
    const lostQuestions = lostRaw && typeof lostRaw.questions === "number" ? lostRaw.questions : 0;
    const clip = (text: string, max: number) => (text.length <= max ? text : `${text.slice(0, max - 1)}…`);
    const recent = turns.slice(-40).map((t) => ({ role: t.role, text: clip(t.text, 2000) }));
    const firstUser = turns.find((t) => t.role === "user");
    const lastAssistant = [...turns].reverse().find((t) => t.role === "assistant");
    const why = reason === "account_mismatch" ? "the account on this executor belongs to another organisation, so the native session could not be resumed"
      : reason === "bundle_missing" || reason === "restore_failed" ? "the harness-native session state could not be restored"
      : reason === "no_hook" ? "this harness has no native resume path across executors"
      : reason === "boot_failed" ? "the harness refused to resume the restored session on this executor"
      : "no resume bundle existed";
    const context = {
      version: 1 as const,
      summarizer: "import-reseed",
      generatedAt: Date.now(),
      task: firstUser ? clip(firstUser.text, 2000) : bee.title,
      instruction: `The executor that ran you was lost and you were revived on another machine; ${why}. The transcript below was reconstructed by the Home from its mirror and from the stored projected transcript${given.length > 0 ? ` (${given.length} turn(s) were supplied by the Home)` : ""}: treat it as evidence of what was said, not as your own memory, and re-read the files you were working on before trusting any of it.${lostQuestions > 0 ? ` ${lostQuestions} question(s) you had asked were lost with the old executor; ask again if they still matter.` : ""}`,
      constraints: [`Working directory: ${bee.cwd}${bee.substrate === "cell" ? " (an isolated Cell checkout; keep changes inside it)" : ""}`],
      decisions: [],
      completedWork: lastAssistant ? [`Last assistant message before the loss: ${clip(lastAssistant.text, 2000)}`] : [],
      outstandingWork: lostQuestions > 0 ? [`${lostQuestions} question(s) to the operator were lost and may need asking again.`] : [],
      recentTurns: recent,
      transcript: { segments: [], truncated: turns.length > recent.length || missing.length > 0 },
      mailbox: { summarizedMessageIds: [], queuedMessageIds: [] },
    };
    const body = renderHandoffSeed(context, { beeName: bee.name, fromAgent: bee.agent, toAgent: bee.agent });
    const sent = store.send(bee.id, body, { sender: HANDOFF_SEED_SENDER, origin: "handoff.seed" });
    this.log(`bee.import.reseeded bee=${bee.id} refs=${refs.length} missing=${missing.length} turns=${turns.length} seed=${sent.message.id}`);
    return sent.message.id;
  }

  private syncChampionHome(beeId: string): void {
    const champion = this.store?.getChampionByBee(beeId);
    if (champion && champion.archivedAt == null) this.mustChampionHomes().requestSync(champion.id);
  }

  private mustChampionHomes(): ChampionHomeSync {
    if (!this.championHomes) throw new Error("champion home sync is not started");
    return this.championHomes;
  }

  private requireChampion(verb: string, params: Record<string, unknown>): ChampionRow {
    const id = this.param(params, "id");
    const champion = this.mustStore().getChampion(id);
    if (!champion) throw new RpcError("invalid_request", `${verb}: unknown champion ${id}`);
    return champion;
  }

  private assertChampionHomeOutsideHive(home: string): void {
    const normalized = resolve(home);
    const contains = (ancestor: string, path: string): boolean => path === ancestor || path.startsWith(ancestor.endsWith(sep) ? ancestor : ancestor + sep);
    for (const protectedPath of [resolve(this.cfg.dataDir), resolve(this.cfg.storePath), resolve(join(homedir(), ".hive"))]) {
      if (contains(normalized, protectedPath)) throw new RpcError("invalid_request", `champion.put: home ${home} contains ${protectedPath}; a Champion home must not hold the hive data dir or the store`);
    }
  }

  private assertTemplateUnbound(templateId: string): void {
    const bound = this.mustStore().listChampions().filter((c) => c.templateId === templateId).map((c) => c.id);
    if (bound.length > 0) throw new RpcError("invalid_request", `template.delete: template ${templateId} is bound by Champion(s) ${bound.join(", ")}; rebind them with champion.put first`);
  }

  private assertNotChampionIncarnation(verb: string, beeId: string): void {
    const champion = this.mustStore().getChampionByBee(beeId);
    if (champion && champion.archivedAt == null) {
      throw new RpcError("invalid_request", `${verb}: bee ${beeId} is the current incarnation of Champion ${champion.id}; use champion.archive`);
    }
  }

  private rpcChampionGet(params: Record<string, unknown>): ChampionGetResult {
    const store = this.mustStore();
    const champion = this.requireChampion("champion.get", params);
    const bee = champion.currentBeeId && store.getBee(champion.currentBeeId) ? this.viewOf(store, champion.currentBeeId) : null;
    return { champion, bee, homeObjects: store.listChampionHomeObjects(champion.id, { limit: 20 }) };
  }

  private rpcChampionPut(params: Record<string, unknown>): ChampionPutResult {
    const store = this.mustStore();
    const name = this.param(params, "name").trim();
    if (name.length === 0 || name.length > 80) throw new RpcError("invalid_request", "champion.put: name must be 1..80 characters");
    const id = typeof params.id === "string" && params.id.length > 0 ? params.id : championSlug(name);
    if (!/^[a-z0-9][a-z0-9-]{0,63}$/.test(id)) throw new RpcError("invalid_request", `champion.put: id must be a kebab slug, got ${JSON.stringify(id)}`);
    const existing = store.getChampion(id);
    const agent = typeof params.agent === "string" ? params.agent : existing?.agent;
    if (!agent || !this.cfg.agents[agent]) throw new RpcError("invalid_request", `champion.put: unknown agent ${JSON.stringify(agent ?? null)} (no spawn spec configured)`);
    if (existing && existing.agent !== agent) throw new RpcError("invalid_request", `champion.put: ${id} is a ${existing.agent} Champion; the harness family is immutable`);
    const home = typeof params.home === "string" && params.home.length > 0 ? params.home : existing?.home ?? join(this.cfg.champions.homesDir, id);
    if (!isAbsolute(home)) throw new RpcError("invalid_request", "champion.put: home must be an absolute path");
    this.assertChampionHomeOutsideHive(home);
    if (existing && existing.home !== home) throw new RpcError("invalid_request", `champion.put: ${id} lives in ${existing.home}; the home directory is immutable`);
    const optional = (key: "templateId" | "model" | "effort"): string | null | undefined => {
      const value = params[key];
      if (value === undefined) return existing ? existing[key] : null;
      if (value === null || value === "") return null;
      if (typeof value !== "string") throw new RpcError("invalid_request", `champion.put: ${key} must be a string when given`);
      return value;
    };
    const templateId = optional("templateId") ?? null;
    if (templateId != null && !store.getTemplate(templateId)) throw new RpcError("invalid_request", `champion.put: unknown template ${templateId}`);
    if (params.archived !== undefined && typeof params.archived !== "boolean") throw new RpcError("invalid_request", "champion.put: archived must be a boolean when given");
    try {
      mkdirSync(home, { recursive: true, mode: 0o700 });
      const memory = join(home, "MEMORY.md");
      if (!existsSync(memory)) writeFileSync(memory, "# Memory\n", { mode: 0o600 });
      mkdirSync(join(home, "memory"), { recursive: true, mode: 0o700 });
    } catch (err) {
      throw new RpcError("invalid_request", `champion.put: cannot prepare home ${home}: ${err instanceof Error ? err.message : String(err)}`);
    }
    const res = store.putChampion({ id, name, agent, home, templateId, model: optional("model") ?? null, effort: optional("effort") ?? null, ...(params.archived === undefined ? {} : { archived: params.archived as boolean }) });
    this.log(`champion.put id=${id} outcome=${res.outcome} agent=${agent} home=${home}${templateId ? ` template=${templateId}` : ""}`);
    return { champion: res.champion, outcome: res.outcome };
  }

  private championSpawnArgs(champion: ChampionRow, template: TemplateRow | null): string[] {
    const args = [...(template?.args ?? [])];
    const model = champion.model ?? template?.model ?? null;
    const effort = champion.effort ?? template?.effort ?? null;
    if (model) args.push("--model", model);
    if (effort) {
      if (champion.agent === "codex") args.push("-c", `model_reasoning_effort=${JSON.stringify(effort)}`);
      else args.push("--effort", effort);
    }
    if (template?.yolo) {
      if (champion.agent === "codex") args.push("--dangerously-bypass-approvals-and-sandbox");
      else if (champion.agent === "claude" || champion.agent === "agy") args.push("--dangerously-skip-permissions");
      else if (champion.agent === "grok") args.push("--permission-mode", "bypassPermissions");
      else if (champion.agent === "muse") args.push("--yolo");
    }
    return args;
  }

  private async rpcChampionStart(params: Record<string, unknown>): Promise<ChampionStartResult> {
    const store = this.mustStore();
    const champion = this.requireChampion("champion.start", params);
    if (champion.archivedAt != null) throw new RpcError("invalid_request", `champion.start: ${champion.id} is archived; champion.put {archived:false} first`);
    const prompt = params.prompt === undefined || params.prompt === null ? null : this.param(params, "prompt");
    const key = this.idempotencyKeyOf(params);
    const handoverEpoch = params.epoch === undefined || params.epoch === null ? null : params.epoch;
    if (handoverEpoch !== null && (typeof handoverEpoch !== "number" || !Number.isInteger(handoverEpoch) || handoverEpoch < 0)) throw new RpcError("invalid_request", "champion.start: epoch must be a non-negative integer when given");
    if (handoverEpoch !== null && handoverEpoch < champion.epoch) throw new RpcError("champion_fenced", `champion.start: handover epoch ${handoverEpoch} is older than this node's epoch ${champion.epoch} for ${champion.id}`);
    if (handoverEpoch === null && champion.fencedAt != null) throw new RpcError("champion_fenced", `champion.start: ${champion.id} is fenced at epoch ${champion.epoch}; another executor owns the incarnation (pass the handover epoch to take it back)`);
    const homeRef = params.homeRef === undefined || params.homeRef === null ? null : this.param(params, "homeRef");
    if (homeRef != null && !/^[a-f0-9]{64}$/.test(homeRef)) throw new RpcError("invalid_request", "champion.start: homeRef must be a sha256 object reference");
    const current = champion.currentBeeId ? store.getBee(champion.currentBeeId) : null;
    const handover = handoverEpoch !== null && homeRef != null;
    let homeBytes: Buffer | null = null;
    if (params.homeBytes !== undefined && params.homeBytes !== null) {
      if (!handover) throw new RpcError("invalid_request", "champion.start: homeBytes needs homeRef and epoch (the handover from the executor that owned the home)");
      if (typeof params.homeBytes !== "string" || params.homeBytes.length > Math.ceil(CHAMPION_HOME_BYTES_MAX / 3) * 4) throw new RpcError("invalid_request", `champion.start: homeBytes must be base64 of at most ${CHAMPION_HOME_BYTES_MAX} bytes`);
      homeBytes = Buffer.from(params.homeBytes, "base64");
      if (homeBytes.length === 0 || homeBytes.length > CHAMPION_HOME_BYTES_MAX) throw new RpcError("invalid_request", `champion.start: homeBytes must decode to 1..${CHAMPION_HOME_BYTES_MAX} bytes`);
      if (createHash("sha256").update(homeBytes).digest("hex") !== homeRef) throw new RpcError("invalid_request", "champion.start: homeBytes do not hash to homeRef");
    }
    const template = champion.templateId ? store.getTemplate(champion.templateId) : null;
    if (champion.templateId && !template) throw new RpcError("invalid_request", `champion.start: ${champion.id} binds template ${champion.templateId}, which no longer exists; rebind with champion.put`);
    const homes = this.mustChampionHomes();
    if (homeBytes && homeRef) {
      const adopted = homes.adopt(homeRef, homeBytes);
      this.log(`champion.home.adopted id=${champion.id} ref=${homeRef} bytes=${homeBytes.length} created=${adopted.created}`);
    }
    if (homeRef != null && !homes.describe(homeRef)) throw new RpcError("invalid_request", `champion.start: home object ${homeRef} is not in the object store ${homes.root}; hand it over as homeBytes`);
    let replacedBeeId: string | null = null;
    if (current && current.lifecycle !== "deleted" && !handover) {
      const runtime = store.currentRuntime(current.id);
      const live = runtime != null && runtime.state !== "stopped";
      let commandId: number | null = null;
      if (current.lifecycle === "archived") commandId = this.rpcEnqueue("unarchive", current.id, {}, params).commandId;
      else if (!live) commandId = this.rpcEnqueue("revive", current.id, {}, params).commandId;
      const sent = prompt && prompt.length > 0 ? store.send(current.id, prompt, { sender: "operator", origin: "mail.send" }) : null;
      this.log(`champion.start id=${champion.id} bee=${current.id} ${live ? "running" : "revived"}`);
      return { champion, beeId: current.id, commandId, messageId: sent?.message.id ?? null, started: live ? "running" : "revived", homeRestored: false, restoreSkipped: null, epoch: champion.epoch, replacedBeeId: null };
    }
    if (current && current.lifecycle !== "deleted" && handover) {
      const runtime = store.currentRuntime(current.id);
      if (runtime != null && runtime.state !== "stopped") this.rpcEnqueue("stop", current.id, { cause: "stopped_by_user" }, {});
      if (current.lifecycle === "active") this.rpcEnqueue("archive", current.id, {}, {});
      store.bindChampionBee(champion.id, null);
      replacedBeeId = current.id;
      this.log(`champion.start id=${champion.id} handover epoch=${handoverEpoch} replaces=${current.id}`);
    }
    const owned = handoverEpoch !== null ? store.takeoverChampion(champion.id, handoverEpoch) : champion;
    const restore = await this.restoreChampionHome(owned, homeRef, handoverEpoch, handover);
    const homeRestored = restore.restored;
    const briefing = template?.prompt?.trim() ?? "";
    const firstPrompt = [briefing, prompt?.trim() ?? ""].filter((p) => p.length > 0).join("\n\n");
    const spawnParams: Record<string, unknown> = {
      name: champion.name,
      agent: champion.agent,
      cwd: champion.home,
      kind: "champion",
      tags: [...new Set([...(template?.tags ?? []), `apiary:champion=${champion.id}`, "apiary:role=champion"])],
      env: { ...(template?.env ?? {}), HIVE_CHAMPION_ID: champion.id, HIVE_CHAMPION_HOME: champion.home },
      args: this.championSpawnArgs(champion, template),
      ...(template?.substrate ? { substrate: template.substrate } : {}),
      ...(template?.account ? { account: template.account } : {}),
      ...(firstPrompt.length > 0 ? { prompt: firstPrompt } : {}),
      ...(key == null ? {} : { idempotencyKey: `${key}:spawn` }),
    };
    const spawned = await this.rpcSpawnWithAccount(spawnParams);
    const bound = store.bindChampionBee(champion.id, spawned.beeId);
    this.log(`champion.start id=${champion.id} bee=${spawned.beeId} spawned home=${champion.home} home_restored=${homeRestored}${restore.skipped ? ` restore_skipped=${restore.skipped}` : ""} epoch=${bound.epoch}${replacedBeeId ? ` replaced=${replacedBeeId}` : ""}`);
    return { champion: bound, beeId: spawned.beeId, commandId: spawned.commandId, messageId: spawned.messageId ?? null, started: "spawned", homeRestored, restoreSkipped: restore.skipped, epoch: bound.epoch, replacedBeeId, ...(spawned.deduped ? { deduped: true } : {}) };
  }

  private rpcChampionFence(params: Record<string, unknown>): ChampionFenceResult {
    const store = this.mustStore();
    const champion = this.requireChampion("champion.fence", params);
    const epoch = params.epoch;
    if (typeof epoch !== "number" || !Number.isInteger(epoch) || epoch < 0) throw new RpcError("invalid_request", "champion.fence: epoch must be a non-negative integer");
    if (epoch < champion.epoch) throw new RpcError("champion_fenced", `champion.fence: epoch ${epoch} is older than this node's epoch ${champion.epoch} for ${champion.id}`);
    const fenced = store.fenceChampion(champion.id, epoch);
    const current = champion.currentBeeId ? store.getBee(champion.currentBeeId) : null;
    const runtime = current ? store.currentRuntime(current.id) : null;
    const live = runtime != null && runtime.state !== "stopped";
    const commandId = current && live ? this.rpcEnqueue("stop", current.id, { cause: "stopped_by_user" }, params).commandId : null;
    this.log(`champion.fence id=${champion.id} epoch=${epoch} bee=${current?.id ?? "-"} stopped=${live}`);
    return { champion: fenced, commandId, stopped: live };
  }

  private async restoreChampionHome(champion: ChampionRow, homeRef: string | null, handoverEpoch: number | null, handover: boolean): Promise<{ restored: boolean; skipped: ChampionStartResult["restoreSkipped"] }> {
    const homes = this.mustChampionHomes();
    try {
      const entries = readdirSync(champion.home).filter((entry) => entry !== "MEMORY.md" && entry !== "memory");
      const memory = join(champion.home, "MEMORY.md");
      const memoryIsStub = !existsSync(memory) || readFileSync(memory, "utf8") === "# Memory\n";
      const memoryDirEmpty = !existsSync(join(champion.home, "memory")) || readdirSync(join(champion.home, "memory")).length === 0;
      if (entries.length > 0 || !memoryIsStub || !memoryDirEmpty) {
        if (!handover) {
          this.log(`champion.home.restore_skipped id=${champion.id} reason=home_not_empty${homeRef ? ` ref=${homeRef}` : ""}`);
          return { restored: false, skipped: "home_not_empty" };
        }
        const aside = `${champion.home}.stale-${champion.epoch}-${Date.now()}`;
        renameSync(champion.home, aside);
        mkdirSync(champion.home, { recursive: true, mode: 0o700 });
        this.log(`champion.home.set_aside id=${champion.id} to=${aside}`);
      }
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err;
    }
    const store = this.mustStore();
    const pointed = homeRef != null ? homes.describe(homeRef) : null;
    if (homeRef != null && !pointed) throw new RpcError("invalid_request", `champion.start: home object ${homeRef} is not in the object store ${homes.root}; hand it over as homeBytes`);
    const latest = pointed ? { ...pointed, epoch: handoverEpoch ?? champion.epoch } : store.latestChampionHomeObject(champion.id);
    if (!latest) {
      this.log(`champion.home.restore_skipped id=${champion.id} reason=no_bundle`);
      return { restored: false, skipped: "no_bundle" };
    }
    if (latest.epoch < champion.epoch && !pointed) {
      this.log(`champion.home.restore_skipped id=${champion.id} reason=stale_epoch bundle_epoch=${latest.epoch} epoch=${champion.epoch} ref=${latest.ref}`);
      return { restored: false, skipped: "stale_epoch" };
    }
    const restored = await homes.restore(champion, latest);
    if (restored && pointed && !store.listChampionHomeObjects(champion.id, { limit: 1000 }).some((o) => o.ref === pointed.ref)) {
      store.putChampionHomeObject({ championId: champion.id, ref: pointed.ref, bytes: pointed.bytes, size: pointed.size, files: pointed.files, skipped: pointed.skipped, closedAt: Date.now(), epoch: latest.epoch });
    }
    this.log(`champion.home.${restored ? "restored" : "restore_skipped"} id=${champion.id} ref=${latest.ref} bytes=${latest.bytes} epoch=${latest.epoch}${pointed ? " pointer=given" : ""}${restored ? "" : " reason=restore_failed"}`);
    return { restored, skipped: restored ? null : "restore_failed" };
  }

  private async rpcChampionExport(params: Record<string, unknown>): Promise<ChampionExportResult> {
    const store = this.mustStore();
    const champion = this.requireChampion("champion.export", params);
    const current = champion.currentBeeId ? store.getBee(champion.currentBeeId) : null;
    const runtime = current ? store.currentRuntime(current.id) : null;
    if (current && runtime != null && runtime.state !== "stopped") throw new RpcError("runtime_refused", `champion.export: incarnation ${current.id} is ${runtime.state}; stop it (or champion.fence) first so the home is quiet`, { beeId: current.id, runtimeState: runtime.state });
    const template = champion.templateId ? store.getTemplate(champion.templateId) : null;
    const homes = this.mustChampionHomes();
    const taken = existsSync(champion.home) && champion.fencedAt == null ? await homes.bundleNow(champion) : null;
    if (taken?.refused) throw new RpcError("invalid_request", taken.refused.reason === "secrets" ? `champion.export: home ${champion.home} holds credential-like files; remove them or set champions.homeSyncIncludeSecrets` : `champion.export: home ${champion.home} changed while it was being bundled; retry`, { reason: taken.refused.reason, paths: taken.refused.paths.slice(0, 20) });
    if (taken?.error != null) throw new RpcError("invalid_request", `champion.export: cannot bundle ${champion.home}: ${taken.error}`);
    const home = taken?.row ?? store.latestChampionHomeObject(champion.id);
    if (!home) {
      this.log(`champion.export id=${champion.id} home=none`);
      return { champion, template, home: null, homeBytes: null };
    }
    const bytes = homes.objectBytes(home.ref);
    if (!bytes) throw new RpcError("invalid_request", `champion.export: home object ${home.ref} is missing from ${homes.root}`);
    if (bytes.length > CHAMPION_HOME_BYTES_MAX) throw new RpcError("invalid_request", `champion.export: the home bundle is ${bytes.length} bytes, over the ${CHAMPION_HOME_BYTES_MAX} byte frame limit`, { bytes: bytes.length, ref: home.ref });
    this.log(`champion.export id=${champion.id} ref=${home.ref} bytes=${bytes.length} epoch=${home.epoch} fresh=${taken?.row != null && taken.row.id === home.id}${champion.fencedAt != null ? " fenced=true" : ""}`);
    return { champion, template, home, homeBytes: bytes.toString("base64") };
  }

  private rpcChampionArchive(params: Record<string, unknown>): ChampionArchiveResult {
    const store = this.mustStore();
    const champion = this.requireChampion("champion.archive", params);
    let commandId: number | null = null;
    const current = champion.currentBeeId ? store.getBee(champion.currentBeeId) : null;
    if (current && current.lifecycle === "active") commandId = this.rpcEnqueue("archive", current.id, {}, params).commandId;
    const archived = store.putChampion({ id: champion.id, name: champion.name, agent: champion.agent, home: champion.home, templateId: champion.templateId, model: champion.model, effort: champion.effort, archived: true }).champion;
    this.log(`champion.archive id=${champion.id} bee=${current?.id ?? "-"}`);
    return { champion: archived, commandId };
  }

  private rpcChampionDelete(params: Record<string, unknown>): ChampionDeleteResult {
    const store = this.mustStore();
    const champion = this.requireChampion("champion.delete", params);
    const current = champion.currentBeeId ? store.getBee(champion.currentBeeId) : null;
    if (current && current.lifecycle === "active" && !champion.archivedAt) throw new RpcError("invalid_request", `champion.delete: ${champion.id} has an active incarnation ${current.id}; champion.archive first`);
    const deleted = store.deleteChampion(champion.id);
    this.log(`champion.delete id=${champion.id} home_kept=${champion.home}`);
    return { champion: deleted };
  }

  private rpcTranscriptSegments(params: Record<string, unknown>): TranscriptSegmentsResult {
    const beeId = this.requireBee(params);
    const store = this.mustStore();
    const { afterOrdinal, limit, last, beforeOrdinal } = params;
    const rowCount = (value: unknown): value is number => typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= TRANSCRIPT_SEGMENTS_MAX_ROWS;
    if (afterOrdinal !== undefined && (typeof afterOrdinal !== "number" || !Number.isInteger(afterOrdinal))) throw new RpcError("invalid_request", "transcript.segments: afterOrdinal must be an integer when given");
    if (limit !== undefined && !rowCount(limit)) throw new RpcError("invalid_request", `transcript.segments: limit must be an integer from 1 to ${TRANSCRIPT_SEGMENTS_MAX_ROWS} when given`);
    if (last !== undefined && !rowCount(last)) throw new RpcError("invalid_request", `transcript.segments: last must be an integer from 1 to ${TRANSCRIPT_SEGMENTS_MAX_ROWS} when given`);
    if (beforeOrdinal !== undefined && (typeof beforeOrdinal !== "number" || !Number.isInteger(beforeOrdinal) || beforeOrdinal < 0)) throw new RpcError("invalid_request", "transcript.segments: beforeOrdinal must be a non-negative integer when given");
    if (last !== undefined && (afterOrdinal !== undefined || limit !== undefined)) throw new RpcError("invalid_request", "transcript.segments: last cannot be combined with afterOrdinal or limit");
    if (beforeOrdinal !== undefined && last === undefined) throw new RpcError("invalid_request", "transcript.segments: beforeOrdinal requires last");
    return {
      beeId,
      segments: last !== undefined
        ? store.listTranscriptSegmentObjects(beeId, { last, ...(beforeOrdinal === undefined ? {} : { beforeOrdinal }) })
        : store.listTranscriptSegmentObjects(beeId, { ...(afterOrdinal === undefined ? {} : { afterOrdinal }), limit: limit ?? 1000 }),
      store: this.transcriptObjects?.locator ?? null,
      cursor: store.getTranscriptSegmentCursor(beeId),
      historyStartLine: store.transcriptSegmentHistoryStartLine(beeId),
    };
  }

  private rpcAuditTail(params: Record<string, unknown>): AuditTailResult {
    const store = this.mustStore();
    const afterSeq = typeof params.afterSeq === "number" && Number.isFinite(params.afterSeq) ? params.afterSeq : 0;
    const rawLimit = typeof params.limit === "number" && Number.isFinite(params.limit) ? Math.floor(params.limit) : 100;
    const limit = Math.max(1, Math.min(1000, rawLimit));
    const beeId = typeof params.beeId === "string" && params.beeId.length > 0 ? params.beeId : null;
    return { rows: store.auditTail(afterSeq, limit, beeId).map(row => this.publicConfirmationAudit(row)) };
  }

  private rpcMailHistory(params: Record<string, unknown>): MailHistoryResult {
    const limit = params.limit;
    if (limit !== undefined && (typeof limit !== "number" || !Number.isSafeInteger(limit) || limit <= 0)) {
      throw new RpcError("invalid_request", "mail.history: limit must be a positive integer");
    }
    const beforeSeq = params.beforeSeq;
    if (
      beforeSeq !== undefined &&
      (typeof beforeSeq !== "number" || !Number.isSafeInteger(beforeSeq) || beforeSeq < 0)
    ) {
      throw new RpcError("invalid_request", "mail.history: beforeSeq must be a non-negative integer");
    }
    const snapshotSeq = params.snapshotSeq;
    if (
      snapshotSeq !== undefined &&
      (typeof snapshotSeq !== "number" || !Number.isSafeInteger(snapshotSeq) || snapshotSeq < 0)
    ) {
      throw new RpcError("invalid_request", "mail.history: snapshotSeq must be a non-negative integer");
    }
    const query = {
      ...(typeof limit === "number" ? { limit: Math.min(limit, MAIL_HISTORY_MAX_LIMIT) } : {}),
      ...(typeof beforeSeq === "number" ? { beforeSeq } : {}),
      ...(typeof snapshotSeq === "number" ? { snapshotSeq } : {}),
    } satisfies MailHistoryParams;
    return this.mustStore().mailHistory(query);
  }

  private rpcMailPending(params: Record<string, unknown>): MailPendingResult {
    const limit = params.limit;
    if (limit !== undefined && (typeof limit !== "number" || !Number.isSafeInteger(limit) || limit <= 0)) {
      throw new RpcError("invalid_request", "mail.pending: limit must be a positive integer");
    }
    return this.mustStore().pendingMail(
      this.requireBee(params),
      typeof limit === "number" ? { limit: Math.min(limit, MAIL_HISTORY_MAX_LIMIT) } : {},
    );
  }

  private rpcDeployInfo(): DeployInfoResult {
    return {
      protocol: PROTOCOL,
      capabilities: this.rpc?.capabilities ?? DAEMON_CAPABILITIES.filter(c => !(["question.withdraw.v1", "bee.tell.v1", "bee.react.v1", "bee.human_output_mode.v1"] as string[]).includes(c)),
      daemonVersion: DAEMON_VERSION,
      identity: BUILD_IDENTITY,
      nodeVersion: process.version,
      pid: process.pid,
      startedAt: this.startedAt,
      instanceId: this.instanceId,
      ...(this.store ? { nodeId: this.store.nodeId(), gateways: this.store.listGateways(), skills: this.store.skillTree(), store: this.store.schemaInfo() } : {}),
      processCpu: this.processCpu.status(),
      dataDir: this.cfg.dataDir,
      socketPath: this.cfg.socketPath,
      storePath: this.cfg.storePath,
      localSecurity: this.rpc?.localSecurity,
      cellDisk: this.retention?.diskStatus() ?? null,
      capacity: this.freshCapacity(),
      transcriptSegments: this.transcriptSegmentsStatus(),
      ...(this.resumeSync ? { resumeBundles: this.resumeSync.status() } : {}),
      champions: { enabled: true, homeSync: true, homes: this.championHomes?.status() ?? null },
    };
  }

  /**
   * F8 — honest per-harness capability facts. Present/path/source come from
   * the SAME core resolver the spawn path uses, against the same env
   * baseline (process.env + the agent spec's env), so what this verb reports
   * as runnable is exactly what a spawn would exec. The version probe is a
   * bounded `--version` of the resolved binary under that same env (so a
   * spec's no-auto-update switch holds), cached by (path, mtime, the spec's
   * version stamps) — a failure or timeout is a null version, never an
   * error. `unavailable` is the recipe's reason this platform cannot run the
   * harness at all. A harness whose accounts are unisolated here is never
   * executed, not even for its version: that is read from its first version
   * stamp instead, and it stays available when it runs under the native
   * account (the machine's own login).
   */
  private async rpcNodeHarnesses(): Promise<NodeHarnessesResult> {
    const harnesses: HarnessFact[] = [];
    for (const [harness, spec] of Object.entries(this.cfg.agents)) {
      const env = { ...(process.env as Record<string, string>), ...(spec.env ?? {}) };
      const resolved = resolveExecutable(spec.command, { env, dataDir: this.cfg.dataDir });
      const kinds = [harness, spec.adapter ?? harness];
      const unisolated = kinds.map((kind) => this.accounts?.isolationRefusal(kind) ?? null).find((reason) => reason !== null) ?? null;
      const nativeKind = kinds.find((kind) => this.accounts?.nativeRecipe(kind));
      const native = nativeKind !== undefined;
      const login = nativeKind === undefined ? null : await this.accounts?.nativeLoginSource(nativeKind);
      harnesses.push({
        harness,
        command: spec.command,
        present: resolved !== null,
        path: resolved?.path ?? null,
        source: resolved?.source ?? null,
        version: !resolved ? null : unisolated ? readVersionStamp(resolved.path, spec.versionStamps ?? []) : await this.probeHarnessVersion(resolved.path, kinds, env, spec.versionStamps ?? []),
        unavailable: native ? null : unisolated,
        nativeLogin: login != null,
        ...(nativeKind === "claude" || nativeKind === "codex" ? { subscriptionLogin: login?.subscription === true } : {}),
      });
    }
    return { harnesses };
  }

  /** `--version` first lines, cached per (path, mtime, stamps) so repeat calls are free. */
  private readonly harnessVersionCache = new Map<string, string | null>();

  private probeHarnessVersion(path: string, kinds: readonly string[], env: Record<string, string>, stamps: string[]): Promise<string | null> {
    let key: string;
    try {
      key = `${path}\0${statSync(path).mtimeMs}`;
      if (stamps.length > 0) {
        const dir = dirname(realpathSync(path));
        for (const stamp of stamps) {
          const st = statSync(join(dir, stamp), { throwIfNoEntry: false });
          key += `\0${stamp}\0${st ? `${st.mtimeMs}:${st.size}` : "-"}`;
        }
      }
    } catch {
      return Promise.resolve(null);
    }
    const hit = this.harnessVersionCache.get(key);
    if (hit !== undefined) return Promise.resolve(hit);
    return runVersionProbe(path, kinds, env).then((version) => {
      this.harnessVersionCache.set(key, version);
      return version;
    });
  }

  private rpcHealth(params: Record<string, unknown> = {}): HealthResult {
    const store = this.mustStore();
    const deliveryHeld = store.deliveryHoldCounts();
    return {
      ...(this.identityRecovery.counts(Date.now()).overdue ? {identityDiagnostic: {warning: "process_identity_unresolved" as const, count: this.identityRecovery.counts(Date.now()).overdue}} : {}),
      childHealth: this.childHealth.status,
      protocol: PROTOCOL,
      pid: process.pid,
      startedAt: this.startedAt,
      uptimeMs: Date.now() - this.startedAt,
      ticks: this.ticks,
      lastTickAt: this.lastTickAt,
      tickErrors: this.tickErrors,
      stopping: this.stopping,
      localSecurity: this.rpc?.localSecurity,
      confinement: {strict: this.confinementReasons.size > 0, reasons: [...this.confinementReasons], bwrap: this.confinementBwrap},
      lastBoot: this.lastBoot,
      i1Violations: this.telemetry?.i1Count() ?? 0,
      deliveryHoldUnknown: store.countUnknownMultilineHolds() + deliveryHeld.unknownOutcome,
      deliveryHeld,
      ...(params.includeDeliveryPrepareAuditUnknown === true ? {deliveryFileHelper: this.deliveryFiles.status()} : {}),
      ...(params.includeDeliveryPrepareAuditUnknown === true ? {deliveryPrepareAuditUnknown: store.countUnknownMultilinePrepareAudits()} : {}),
      paneInputUnknown: store.multilinePaneQuarantines().length,
      bees: store.countBeesByLifecycle(),
      naming: this.naming.disabledReason
        ? { state: "disabled", reason: this.naming.disabledReason }
        : { state: this.naming.auto ? "ok" : "off" },
      cellDisk: this.retention?.diskStatus() ?? null,
      capacity: this.freshCapacity(),
      ...(this.scheduling ? { scheduling: this.scheduling() } : {}),
      processCpu: this.processCpu.status(),
      boot: this.bootStatus.readyBoot,
    };
  }

  private freshCapacity(): NodeCapacity | null {
    this.startFloor?.sample();
    return this.retention?.capacity(true) ?? null;
  }

  private readonly snapshots: { public?: { seq: number; stamp: string; snapshot: SnapshotResult }; operatorLocal?: { seq: number; stamp: string; snapshot: SnapshotResult } } = {};

  private snapshot(includeOperatorLocalHomes = false, lifecycle?: "active"): SnapshotResult {
    const store = this.mustStore();
    // Single-threaded: reading the seq and the rows is atomic w.r.t. writes.
    const seq = store.lastAuditSeq();
    const capacity = this.retention?.capacity() ?? null;
    const accounts = store.listAccounts().map((account) => this.mirrorAccount(account));
    const stamp = JSON.stringify({ identity: this.identityRecovery.stamp(Date.now()), capacity, accounts });
    const variant = includeOperatorLocalHomes ? "operatorLocal" : "public";
    const hit = lifecycle === undefined ? this.snapshots[variant] : undefined;
    if (hit && hit.seq === seq && hit.stamp === stamp) return hit.snapshot;
    const snapshot: SnapshotResult = {
      seq,
      humanFirstPolicies: store.listHumanFirstPolicies(lifecycle),
      mailBatchingPolicies: store.listMailBatchingPolicies(lifecycle),
      mailBatches: store.listMailBatches(undefined, lifecycle),
      views: store.listBeeViewRows(lifecycle ?? null).map((row) => ({ ...row, bee: includeOperatorLocalHomes ? operatorLocalBee(row.bee) : mirrorBeeRow(row.bee), ...this.identityDiagnostic(row.view.beeId, row.view.generation) })),
      capacity,
      templates: store.listTemplates(),
      ...(store.listChampions().length > 0 ? { champions: store.listChampions() } : {}),
      tells: store.listTells(lifecycle),
      reactions: store.listReactions(lifecycle),
      questions: store.listQuestions({ lifecycle }),
      seals: store.listSeals({ lifecycle }),
      accounts,
      accountLimits: store.listAccountLimits(),
      accountAdmissions: store.listAccountAdmissions(),
      quotaRecoveries: store.listQuotaRecoveries(undefined, lifecycle),
      tasks: store.listTasks({ lifecycle }),
      taskSupply: store.listTaskSupply({ lifecycle }),
      loginFlows: store.listLoginFlows(),
      cells: store.listCells(lifecycle),
      beeMoves: store.listBeeMoves(lifecycle).map(toBeeMoveView),
      beeHandoffs: store.listBeeHandoffs(lifecycle).map(toBeeHandoffView),
      transcriptSegments: store.listTranscriptSegments(undefined, lifecycle),
      threadOperations: store.listThreadOperations(false, lifecycle).map(threadOperationView),
      actions: store.listActionViews({ lifecycle }),
      actionQueues: store.listActionQueueViews(lifecycle),
    };
    if (lifecycle === undefined) this.snapshots[variant] = { seq, stamp, snapshot };
    return snapshot;
  }

  // -------------------------------------------------------------------------
  // v7 (spec 08) — accounts + auth
  // -------------------------------------------------------------------------

  private mustAccounts(): AccountsService {
    if (!this.accounts || this.stopping) throw new RpcError("node_stopped", "daemon is shutting down");
    return this.accounts;
  }

  private accountIdParam(params: Record<string, unknown>, key = "id"): string {
    if (!isAccountId(params[key])) throw new RpcError("invalid_request", "Account id must be a bounded safe account identity.");
    return params[key];
  }

  private requireAccount(params: Record<string, unknown>, key = "id"): AccountRow {
    const account = this.resolveAccountSelector(this.accountIdParam(params, key));
    knownAccountLease(account);
    return account;
  }

  /** `exactId: true` (account.exactId.v1): the selector must be an existing account id exactly; never a label or alias. */
  private exactIdParam(params: Record<string, unknown>): boolean {
    if (params.exactId !== undefined && typeof params.exactId !== "boolean") throw new RpcError("invalid_request", "exactId must be a boolean");
    return params.exactId === true;
  }

  /** Destructive account verbs: resolve by exact id when `exactId` is set, else by selector. */
  private requireDestructiveAccount(params: Record<string, unknown>): AccountRow {
    if (!this.exactIdParam(params)) return this.requireAccount(params);
    const id = this.accountIdParam(params);
    const account = this.mustStore().getAccount(id);
    if (!account) throw new RpcError("account_not_found", `account not found: ${id} (exact id)`);
    knownAccountLease(account);
    return account;
  }

  /** `ifAddedAt` (account.ifAddedAt.v1): the caller's pinned account incarnation. */
  private ifAddedAtParam(params: Record<string, unknown>): number | undefined {
    if (params.ifAddedAt === undefined) return undefined;
    if (typeof params.ifAddedAt !== "number" || !Number.isFinite(params.ifAddedAt)) throw new RpcError("invalid_request", "ifAddedAt must be a finite number (the account row's addedAt)");
    return params.ifAddedAt;
  }

  /** Refuse `account_not_found` (`details: {id, addedAt}`, the row's actual addedAt or null) unless the row is that incarnation. */
  private assertAddedAt(id: string, row: AccountRow | null, expected: number | undefined): void {
    if (expected === undefined || (row && row.addedAt === expected)) return;
    throw new RpcError("account_not_found", `account ${id}: ${row ? `added at ${row.addedAt}` : "absent"}, not the incarnation added at ${expected} (ifAddedAt); nothing changed`, { id, addedAt: row?.addedAt ?? null });
  }

  /** requireDestructiveAccount, with a missing row under `ifAddedAt` refused with the same details. */
  private requireIncarnation(params: Record<string, unknown>, ifAddedAt: number | undefined): AccountRow {
    try { return this.requireDestructiveAccount(params); }
    catch (error) {
      if (ifAddedAt !== undefined && error instanceof RpcError && error.code === "account_not_found" && typeof params.id === "string") this.assertAddedAt(params.id, null, ifAddedAt);
      throw error;
    }
  }

  /**
   * `account.remove {ifNeverSignedIn}` (account.remove.ifNeverSignedIn.v1):
   * refuse `account_signed_in` (`details: {id, reason}`) when the account was
   * ever signed in (`last_login`), holds any credential (`credential`: files in
   * its home or vault, a native or leased login, or a central authority), or
   * anything references it (`referenced`, with `beeIds` and `claimIds`).
   */
  private assertNeverSignedIn(row: AccountRow): void {
    const refuse = (reason: string, extra: Record<string, unknown> = {}): never => {
      throw new RpcError("account_signed_in", `account ${row.id} is not a never-signed-in slot (${reason}); nothing removed`, { id: row.id, reason, ...extra });
    };
    if (row.lastLoginAt != null) refuse("last_login");
    const accounts = this.mustAccounts();
    if (row.native || row.source === "leased" || accounts.authorityFor(row)?.status(row) || accounts.credentialed(row)) refuse("credential");
    const { beeIds, claimIds } = this.mustStore().accountReferences(row.id);
    if (beeIds.length > 0 || claimIds.length > 0) refuse("referenced", { beeIds, claimIds });
  }

  /** `exactId`: the account resolved earlier must still be that same row (id and incarnation). */
  private assertSameAccount(params: Record<string, unknown>, account: AccountRow): void {
    if (!this.exactIdParam(params)) return;
    const current = this.mustStore().getAccount(account.id);
    if (!current || current.addedAt !== account.addedAt) throw new RpcError("account_not_found", `account not found: ${account.id} (exact id; it was removed or replaced)`);
  }

  /** One daemon-owned resolver for every operator-facing account selector. */
  private resolveAccountSelector(selector: string, preferredHarness?: string): AccountRow {
    const store = this.mustStore();
    const matched = resolveAccount({ byId: (id) => store.getAccount(id), all: () => store.listAccounts() }, selector, preferredHarness);
    if (matched.ok) return matched.account;
    if (matched.reason === "ambiguous") {
      throw new RpcError("invalid_request", `ambiguous account '${selector}': ${matched.matches.map((account) => account.id).join(", ")}`);
    }
    throw new RpcError("account_not_found", `account not found: ${selector}`);
  }

  private rpcAccountList(params: Record<string, unknown>): AccountListResult {
    const store = this.mustStore();
    const accounts = this.mustAccounts();
    const harness = typeof params.harness === "string" && params.harness.length > 0 ? params.harness : undefined;
    const rows = store.listAccounts(harness ? { harness } : {});
    const ids = new Set(rows.map((a) => a.id));
    const agyRows = rows.filter((a) => this.isAgyAgent(a.harness));
    const rateLimits = agyRows.flatMap((a) => { const limit = this.agyRateLimitOf(a); return limit ? [[a.id, limit] as const] : []; });
    const pins = agyRows.length > 0 ? store.listAccountPins().filter((pin) => ids.has(pin.account)) : [];
    return {
      accounts: rows.map((a) => accounts.mirrorRow(a)),
      limits: store.listAccountLimits().filter((l) => ids.has(l.account)),
      credentialHealth: Object.fromEntries(rows.map((a) => [a.id, accounts.credentialHealthOf(a)])),
      ...(agyRows.length > 0 ? { rateLimits: Object.fromEntries(rateLimits), pins, agyAuthMethods: Object.fromEntries(agyRows.map((a) => [a.id, this.agyAuthMethodOf(a)])) } : {}),
    };
  }

  private accountPinScopeParam(params: Record<string, unknown>, verb: string): { scope: AccountPinScope; id: string } {
    const scope = params.scope;
    if (typeof scope !== "string" || !(ACCOUNT_PIN_SCOPES as readonly string[]).includes(scope)) throw new RpcError("invalid_request", `${verb}: scope must be one of ${ACCOUNT_PIN_SCOPES.join(", ")}`);
    const id = this.param(params, "id");
    if (id.length > 256) throw new RpcError("invalid_request", `${verb}: id is too long`);
    return { scope: scope as AccountPinScope, id };
  }

  private rpcAccountPinList(params: Record<string, unknown>): AccountPinListResult {
    const scope = typeof params.scope === "string" ? params.scope : undefined;
    const id = typeof params.id === "string" ? params.id : undefined;
    return { pins: this.mustStore().listAccountPins().filter((pin) => (scope === undefined || pin.scope === scope) && (id === undefined || pin.id === id)) };
  }

  private rpcAccountPinSet(params: Record<string, unknown>): AccountPinSetResult {
    const { scope, id } = this.accountPinScopeParam(params, "account.pin.set");
    const account = this.resolveAccountSelector(this.param(params, "account"));
    if (!this.isAgyAgent(account.harness)) throw new RpcError("harness_mismatch", `account.pin.set: only agy accounts are pinned; ${account.id} is a ${account.harness} account`);
    const pin = this.mustStore().putAccountPin({ scope, id, harness: account.harness, account: account.id });
    this.log(`account.pin.set scope=${scope} id=${id} account=${account.id}`);
    return { pin };
  }

  private rpcAccountPinClear(params: Record<string, unknown>): AccountPinClearResult {
    const { scope, id } = this.accountPinScopeParam(params, "account.pin.clear");
    const cleared = this.mustStore().clearAccountPin(scope, id);
    if (cleared) this.log(`account.pin.clear scope=${scope} id=${id}`);
    return { cleared };
  }

  private rpcAccountGet(params: Record<string, unknown>): AccountGetResult {
    const store = this.mustStore();
    const account = this.resolveAccountSelector(this.accountIdParam(params));
    return {
      account: this.mirrorAccount(account),
      limits: store.getAccountLimits(account.id),
      bees: store.beesOnAccount(account.id).map((b) => b.id),
      credentialed: this.mustAccounts().credentialed(account),
      credentialHealth: this.mustAccounts().credentialHealthOf(account),
      loginFlow: store.latestLoginFlow(account.id),
      ...(this.isAgyAgent(account.harness) ? { rateLimit: this.agyRateLimitOf(account), pins: store.listAccountPins().filter((pin) => pin.account === account.id), agyAuthMethod: this.agyAuthMethodOf(account) } : {}),
    };
  }

  private agyAuthMethodOf(account: AccountRow): AgyAuthMethod | null {
    const accounts = this.mustAccounts();
    return (accounts.agyAuthDocument(account.homePath) ?? accounts.agyAuthDocument(accounts.vaultDirOf(account)))?.method ?? null;
  }

  private agyRateLimitOf(account: AccountRow): AccountRateLimit | null {
    if (account.exhaustedAt == null) return null;
    const recovery = this.mustStore().listQuotaRecoveries().filter((row) => row.sourceAccount === account.id && row.quota?.harness === "agy" && row.createdAt >= account.exhaustedAt! - 60_000)
      .sort((a, b) => b.createdAt - a.createdAt)[0];
    return { at: account.exhaustedAt, resetsAt: recovery?.quota?.resetsAt ?? null, beeId: recovery?.beeId ?? null, generation: recovery?.sourceGeneration ?? null };
  }

  private rpcAccountConfigPreview(params: Record<string, unknown>): AccountConfigPreviewResult {
    const account = this.requireAccount(params);
    const foreign = this.mustAccounts().foreignHomeRefusal(account, "imports configuration into");
    if (foreign) throw new RpcError("config_import_refused", foreign);
    try {
      return this.accountConfigImport.preview(account);
    } catch (error) {
      return this.refuseAccountConfigImport(error);
    }
  }

  private rpcAccountConfigImport(params: Record<string, unknown>): AccountConfigImportResult {
    const key = this.idempotencyKeyOf(params);
    if (key === null) throw new RpcError("invalid_request", "account.config.import requires idempotencyKey");
    const store = this.mustStore();
    return store.transact(() => {
      const hit = store.lookupRpcResult(key);
      if (hit) {
        if (hit.verb !== "account.config.import" || !isAccountConfigImportResult(hit.result)) {
          throw new RpcError("invalid_request", "idempotencyKey was already used for a different or invalid result");
        }
        this.log(`rpc.dedup verb=account.config.import key=${key}`);
        return hit.result;
      }
      const account = this.requireAccount(params);
      const foreign = this.mustAccounts().foreignHomeRefusal(account, "imports configuration into");
      if (foreign) throw new RpcError("config_import_refused", foreign);
      let result: AccountConfigImportResult;
      try {
        result = this.accountConfigImport.import(account);
      } catch (error) {
        return this.refuseAccountConfigImport(error);
      }
      store.recordRpcResult(key, "account.config.import", null, result);
      this.log(`account.config.import id=${account.id} imported=${result.imported.length} skipped=${result.skipped.length}`);
      return result;
    });
  }

  private refuseAccountConfigImport(error: unknown): never {
    if (error instanceof AccountConfigImportRefusal) {
      const code = error.reason === "unsupported_harness" ? "config_import_unsupported" : "config_import_refused";
      throw new RpcError(code, error.message);
    }
    throw error;
  }

  private async rpcAccountRemove(params: Record<string, unknown>, conn: RpcConn): Promise<AccountRemoveResult> {
    const store = this.mustStore();
    // A lost response replays from its receipt even though the row is gone.
    const key = this.idempotencyKeyOf(params);
    if (key != null && store.lookupRpcResult(key)) {
      return this.withIdempotency("account.remove", params, () => { throw new RpcError("account_not_found", "account.remove: receipt vanished during replay"); });
    }
    if (params.ifNeverSignedIn !== undefined && typeof params.ifNeverSignedIn !== "boolean") throw new RpcError("invalid_request", "account.remove: ifNeverSignedIn must be a boolean");
    const ifNeverSignedIn = params.ifNeverSignedIn === true;
    const ifAddedAt = this.ifAddedAtParam(params);
    const account = this.requireIncarnation(params, ifAddedAt);
    const assertRemovalIngress = (row: AccountRow) => {
      if (knownAccountLease(row)?.fencesForwarded && conn.ingress !== "local_unix") throw new RpcError("account_lease_conflict", "Removing an account with lease fences requires a direct local Unix-socket call.", { account: row.id, reason: "local_required" });
    };
    // Everything that makes the row removable, judged on the given row.
    const assertRemovable = (row: AccountRow) => {
      this.assertAddedAt(row.id, row, ifAddedAt);
      if (ifNeverSignedIn) this.assertNeverSignedIn(row);
      assertRemovalIngress(row);
      this.mustAccounts().assertLeaseWriteIdle(row.id);
      this.assertLeaseCleanupDone(row.id);
      this.assertNotImporting(row.id);
      if (row.source === "leased" && knownAccountLease(row)?.revokedAt == null) this.mustAccounts().assertLocalAccount(row);
      try { this.mustAccounts().authorityFor(row)?.assertDisabled(row); }
      catch (error) { throw new RpcError("account_unavailable", error instanceof Error ? error.message : "Credential cleanup failed"); }
    };
    assertRemovable(account);
    // v16: a login worker never outlives its account (the store cascades the rows).
    await this.mustLoginFlows().abandonAccount(account.id);
    const result = this.withIdempotency("account.remove", params, () => store.transact(() => {
      // Nothing judged before the await is trusted: re-read the row (same
      // incarnation) and re-judge it in the transaction that deletes it.
      const current = store.getAccount(account.id);
      this.assertAddedAt(account.id, current, ifAddedAt);
      if (!current || current.addedAt !== account.addedAt) throw new RpcError("account_not_found", `account not found: ${account.id} (removed or replaced during the call)`);
      assertRemovable(current);
      // The row deletion and the intent to forget the disabled credential
      // backup commit together; nothing on disk is touched before that commit.
      const authority = this.mustAccounts().authorityFor(current);
      const removed = store.removeAccount(current.id, { forgetCredentialBackup: authority != null, expectedAddedAt: current.addedAt });
      return { account: this.mirrorAccount(removed) } satisfies AccountRemoveResult;
    }));
    // After the receipt transaction commits: finish the journaled forget. A
    // failed or interrupted forget stays journaled for the next boot.
    this.forgetRemovedCredentialBackups(account.id);
    return result;
  }

  /**
   * Finish journaled credential-backup forgets of removed accounts (all, or
   * one id). A row with the same id but another incarnation (`addedAt`) owns
   * the path once it has its own credential authority: the old intent is then
   * dropped without touching it. A failed forget stays journaled for the next
   * pass (boot).
   */
  private forgetRemovedCredentialBackups(onlyId?: string): void {
    const store = this.store, accounts = this.accounts;
    if (!store || !accounts) return;
    // Files are only touched once the deletion (and any receipt) committed.
    if (store.inTransaction) { this.log(`account.remove.backup_forget_deferred account=${onlyId ?? "*"} reason=open_transaction`); return; }
    for (const { account } of store.listAccountCredentialForgets()) {
      if (onlyId !== undefined && account.id !== onlyId) continue;
      const current = store.getAccount(account.id);
      if (current && current.addedAt === account.addedAt) continue;
      const authority = accounts.authorityFor(account);
      try {
        if (authority && !(current && store.getAccountCredentialAuthority(current.id))) authority.forgetDisabled(account);
        store.clearAccountCredentialForget(account.id, account.addedAt);
        this.log(`account.remove.backup_forgotten account=${account.id}${current ? " superseded_incarnation" : ""}`);
      } catch (error) {
        this.log(`account.remove.backup_forget_pending account=${account.id} err=${JSON.stringify(error instanceof Error ? error.message : String(error))}`);
      }
    }
  }

  private rpcAccountAdd(params: Record<string, unknown>): Promise<AccountAddResult> {
    const store = this.mustStore();
    const accounts = this.mustAccounts();
    const harness = this.param(params, "harness");
    if (params.native !== undefined && typeof params.native !== "boolean") throw new RpcError("invalid_request", "account.add: native must be a boolean");
    if (params.native === true && this.isAgyAgent(harness)) throw new RpcError("agy_native_unsupported", "account.add: running agy on this computer's own agy sign-in is not supported yet (HON-54); sign an agy account in with hive account login <account>, or use Add account in Apiary", { harness });
    if (params.native === true) return this.withAsyncIdempotency("account.add", params, async () => this.addNativeAccount(harness, params));
    const label = this.param(params, "label");
    const id = typeof params.id === "string" && params.id.length > 0 ? params.id : accountIdFor(harness, label);
    if (!isAccountId(id)) throw new RpcError("invalid_request", "Account id must be a bounded safe account identity.");
    const homePath = typeof params.homePath === "string" && params.homePath.length > 0 ? resolve(params.homePath) : accounts.defaultHomeOf(id);
    if (homePath === accounts.nativeHomeOf(harness)) {
      throw new RpcError("invalid_request", `account.add: ${homePath} is this computer's own ${harness} sign-in; add it with native: true`);
    }
    const penalty = params.penalty === undefined ? 0 : params.penalty;
    if (typeof penalty !== "number") throw new RpcError("invalid_request", "account.add: penalty must be a number");
    const importExisting = params.importExisting === undefined ? false : params.importExisting;
    if (typeof importExisting !== "boolean") throw new RpcError("invalid_request", "account.add: importExisting must be a boolean");
    return this.withAsyncIdempotency("account.add", params, async () => {
      knownAccountLease(store.getAccount(id));
      if (store.getAccount(id)) throw new RpcError("invalid_request", `account already exists: ${id}`);
      // F2: a fresh account starts LOGGED OUT. Pre-existing credentials at the
      // home (a machine's live harness home handed in as homePath) or in a
      // leftover vault entry for this id would be silently adopted by the
      // credentialed()/activation machinery — that adoption must be an explicit
      // choice, and even then it is `unverified` until something validates it.
      const recipe = recipeFor(harness);
      if (recipe && !importExisting) {
        const found: string[] = [];
        if (dirHasCredentials(homePath, recipe)) found.push(`home ${homePath}`);
        const vaultDir = accounts.vaultDirOf({ harness, id });
        if (dirHasCredentials(vaultDir, recipe)) found.push(`vault ${vaultDir}`);
        if (found.length > 0) {
          throw new RpcError(
            "account_home_populated",
            `account.add: existing ${harness} credentials found (${found.join("; ")}); a new account starts logged out — ` +
              `log in fresh with account.login, or pass importExisting:true to adopt them ` +
              `(may sign the machine's regular ${harness} CLI out: refresh tokens rotate on use)`,
          );
        }
      }
      // v18: "import the existing sign-in" — the machine's real vendor home
      // counts, and nothing importable is a typed refusal, never a logged-out
      // row wearing `importExisting`.
      let imported: AccountAddResult["imported"] = null;
      if (importExisting) {
        const outcome = await accounts.importExistingCredentials({ harness, id, homePath });
        knownAccountLease(store.getAccount(id));
      if (store.getAccount(id)) throw new RpcError("invalid_request", `account already exists: ${id}`);
        if (!outcome.ok) {
          const checked = outcome.checked.length > 0 ? outcome.checked.map((c) => `${c.path} (${c.state})`).join(", ") : `${harness} has no identity recipe`;
          throw new RpcError(
            "no_credentials_to_import",
            `account.add: no ${harness} credentials to import — checked ${checked}; log in fresh with account.login`,
          );
        }
        imported = { source: outcome.source, from: outcome.from, files: outcome.files };
      }
      // v18: never `ok` without a credential.
      const status = accounts.honestStatus({ harness, id, homePath }, "ok");
      const account = store.createAccount({ id, harness, label, homePath, penalty, status });
      const credentialHealth = accounts.credentialHealthOf(account);
      const verification: AccountAddResult["verification"] = credentialHealth === "absent"
        ? "none"
        : accounts.scheduleVerification([id]).length > 0
          ? accounts.credentialProbeOf(harness)
          : "unsupported";
      this.log(
        `account.add id=${id} harness=${harness} home=${homePath} importExisting=${importExisting} status=${account.status} credentialHealth=${credentialHealth}` +
          `${imported ? ` imported=${imported.source}:${imported.from} files=${imported.files.join(",")}` : ""} verification=${verification}`,
      );
      return { account: accounts.mirrorRow(account), credentialHealth, imported, verification } satisfies AccountAddResult;
    });
  }

  /**
   * `account.add {native:true}`: the node's one native account, the
   * machine's own login (recipe `nativeOn`). Its home is the machine's vendor
   * home. Nothing is signed in, imported, copied or written: the user signs
   * in outside Honeybee, and the account says so.
   */
  private addNativeAccount(harness: string, params: Record<string, unknown>): AccountAddResult {
    const store = this.mustStore();
    const accounts = this.mustAccounts();
    const native = accounts.nativeRecipe(harness);
    if (!native) throw new RpcError("account_unavailable", `account.add: ${harness} has no native account on this computer`);
    if (params.homePath !== undefined || params.importExisting !== undefined) {
      throw new RpcError("invalid_request", `account.add: a native account takes no homePath or importExisting; it is this computer's own ${harness} sign-in`);
    }
    const existing = accounts.nativeAccount(harness);
    if (existing) throw new RpcError("invalid_request", `account.add: this computer already has its native ${harness} account: ${existing.id}`);
    const penalty = params.penalty === undefined ? 0 : params.penalty;
    if (typeof penalty !== "number") throw new RpcError("invalid_request", "account.add: penalty must be a number");
    const label = typeof params.label === "string" && params.label.trim().length > 0 ? params.label : native.label;
    const id = typeof params.id === "string" && params.id.length > 0 ? params.id : accountIdFor(harness, label);
    knownAccountLease(store.getAccount(id));
      if (store.getAccount(id)) throw new RpcError("invalid_request", `account already exists: ${id}`);
    const homePath = accounts.nativeHomeOf(harness)!;
    const account = store.createAccount({ id, harness, label, homePath, penalty, native: true, status: accounts.honestStatus({ harness, id, homePath }, "ok") });
    const credentialHealth = accounts.credentialHealthOf(account);
    this.log(`account.add id=${id} harness=${harness} native=true home=${homePath} status=${account.status} credentialHealth=${credentialHealth}`);
    return { account: accounts.mirrorRow(account), credentialHealth, imported: null, verification: "none" };
  }

  /**
   * H6: `account.import {harness}` — adopt the machine's own harness login as
   * this node's native account. The row points at the vendor home; nothing
   * there is read into Honeybee, copied or rewritten, so the CLI keeps its
   * login and refresh chain. Local Unix-socket callers only.
   */
  private rpcAccountImport(params: Record<string, unknown>, conn: RpcConn): Promise<AccountImportResult> {
    if (conn.ingress !== "local_unix") throw new RpcError("caller_not_trusted", "account.import adopts this computer's own login; call it on this node's Unix socket.", { reason: "local_required" });
    const accounts = this.mustAccounts();
    const harness = this.param(params, "harness");
    for (const key of ["label", "id"]) if (params[key] !== undefined && params[key] !== null && (typeof params[key] !== "string" || (params[key] as string).length === 0)) throw new RpcError("invalid_request", `account.import: ${key} must be a non-empty string`);
    if (params.penalty !== undefined && params.penalty !== null && typeof params.penalty !== "number") throw new RpcError("invalid_request", "account.import: penalty must be a number");
    if (this.isAgyAgent(harness)) throw new RpcError("agy_native_import_refused", "account.import does not adopt this computer's own agy sign-in; sign an agy account in with hive account login <account>, or use Add account in Apiary", { harness });
    const recipe = recipeFor(harness);
    const native = accounts.nativeRecipe(harness);
    const home = accounts.nativeHomeOf(harness);
    if (!recipe || !native || home === null) throw new RpcError("account_unavailable", `account.import: ${harness} has no login on this computer that Honeybee can adopt`);
    return this.withAsyncIdempotency("account.import", params, async () => {
      const subscription = params.subscriptionOnly === true;
      const source = await accounts.nativeLoginSource(harness);
      const existing = accounts.nativeAccount(harness);
      if (subscription && (!source?.subscription || (existing && existing.homePath !== source.home))) throw new RpcError("no_credentials_to_import", "The subscription is no longer signed in.");
      if (existing) {
        const moved = accounts.nativeHomeRefusal(existing);
        if (moved) throw new RpcError("account_unavailable", moved);
        if (source && existing.status === "auth_needed") {
          accounts.markNativeSignedIn(existing.id, true);
          if (accounts.canClearNativeWithoutReadableProbe(existing)) {
            accounts.noteNativeClearedWithoutReadableProbe(existing.id);
            this.mustStore().setAccountStatus(existing.id, "ok", "native sign-in restored on import");
            this.log(`account.auth_ok account=${existing.id} by=account_import`);
            this.credentialValidatedQuietly(existing.id, "credentials_restored");
            this.requestTick();
          }
        }
        const current = this.mustStore().getAccount(existing.id) ?? existing;
        return { account: accounts.mirrorRow(current), created: false, credentialHealth: accounts.credentialHealthOf(current), source: { home: current.homePath, files: source?.files ?? [] } };
      }
      const files = source?.files ?? [];
      if (!source || files.length === 0) throw new RpcError("no_credentials_to_import", `account.import: no ${harness} login found at ${home}; sign in there first (${recipe.login.command} ${recipe.login.args.join(" ")})`, { checked: accounts.nativeLoginPaths(harness) });
      const label = typeof params.label === "string" ? params.label : native.label;
      const id = typeof params.id === "string" ? params.id : accountIdFor(harness, label);
      if (!isAccountId(id)) throw new RpcError("invalid_request", "Account id must be a bounded safe account identity.");
      if (this.mustStore().getAccount(id)) throw new RpcError("invalid_request", `account already exists: ${id}`);
      const account = this.mustStore().createAccount({ id, harness, label, homePath: source.home, penalty: typeof params.penalty === "number" ? params.penalty : 0, native: true, status: accounts.honestStatus({ harness, id, homePath: source.home, native: true }, "ok") });
      const credentialHealth = accounts.credentialHealthOf(account);
      this.log(`account.import id=${id} harness=${harness} home=${source.home} files=${files.join(",")} status=${account.status} credentialHealth=${credentialHealth}`);
      return { account: accounts.mirrorRow(account), created: true, credentialHealth, source: { home: source.home, files } };
    });
  }

  /** v18: `account.verify {id}` — the harness's real probe, awaited; the mirror row follows through the audit stream. */
  private rpcAccountVerify(params: Record<string, unknown>): Promise<AccountVerifyResult> {
    const account = this.requireAccount(params);
    return this.withAsyncIdempotency("account.verify", params, async () => {
      const accounts = this.mustAccounts();
      const res = await accounts.verifyCredentials(account);
      return { account: accounts.mirrorRow(res.account), outcome: res.outcome, probe: res.probe, limits: res.limits } satisfies AccountVerifyResult;
    });
  }

  /** `owner` ("operator" | "quota" | "lease") + `ownerId` (required unless operator) name the pause holder; `force` overrides a foreign holder. */
  private pauseParams(params: Record<string, unknown>, verb: string): { pause: AccountPause; force: boolean } {
    const by = params.owner === undefined || params.owner === null ? "operator" : this.param(params, "owner");
    if (by !== "operator" && by !== "quota" && by !== "lease") {
      throw new RpcError("invalid_request", `${verb}: owner must be operator, quota, or lease`);
    }
    const owner = params.ownerId === undefined || params.ownerId === null ? null : this.param(params, "ownerId");
    if (by === "operator" && owner !== null) throw new RpcError("invalid_request", `${verb}: an operator pause takes no ownerId`);
    if (by !== "operator" && owner === null) throw new RpcError("invalid_request", `${verb}: a ${by} pause requires ownerId`);
    if (params.force !== undefined && typeof params.force !== "boolean") throw new RpcError("invalid_request", `${verb}: force must be a boolean`);
    return { pause: { by, owner }, force: params.force === true };
  }

  /** `account.rename {id, label}` — the label only; id, home, vault and credentials stay. */
  private rpcAccountRename(params: Record<string, unknown>): AccountUpdateResult {
    const account = this.requireAccount(params);
    if (typeof params.label !== "string") throw new RpcError("invalid_request", "account.rename: label must be a string");
    const label = params.label.trim();
    if (label.length === 0) throw new RpcError("invalid_request", "account.rename: label must not be empty");
    if (label.length > ACCOUNT_LABEL_MAX) throw new RpcError("invalid_request", `account.rename: label must be at most ${ACCOUNT_LABEL_MAX} characters`);
    const res = this.mustStore().updateAccountFields(account.id, { label });
    this.log(`account.rename id=${account.id} applied=${res.applied}`);
    return { account: this.mirrorAccount(res.account), applied: res.applied };
  }

  private rpcAccountPause(params: Record<string, unknown>): AccountUpdateResult {
    const account = this.requireAccount(params);
    const accounts = this.mustAccounts();
    const { pause, force } = this.pauseParams(params, "account.pause");
    const res = this.mustStore().pauseAccount(account.id, pause, { force });
    if (!res.applied && res.heldBy) {
      throw new RpcError("account_pause_owned", `account ${account.id} is already paused by ${pauseLabel(res.heldBy)}; pass force to take the pause over`, { heldBy: res.heldBy as unknown as Record<string, unknown> });
    }
    this.log(`account.pause id=${account.id} by=${pauseLabel(pause)} force=${force} applied=${res.applied}`);
    return { account: accounts.mirrorRow(res.account), applied: res.applied };
  }

  private rpcAccountUnpause(params: Record<string, unknown>): AccountUpdateResult {
    const account = this.requireAccount(params);
    const accounts = this.mustAccounts();
    const { pause, force } = this.pauseParams(params, "account.unpause");
    // v18: unpausing a logged-out account lands on auth_needed, not ok.
    const honest = accounts.honestStatus(account, "ok") === "auth_needed" ? "auth_needed" : "ok";
    // An account the credential authority does not vouch for keeps that reason on the row.
    const inDoubt = honest === "auth_needed" ? accounts.authNeededReason(account) : null;
    const res = this.mustStore().unpauseAccount(account.id, pause, honest, { force, ...(inDoubt ? { reason: inDoubt } : {}) });
    if (!res.applied && res.heldBy) {
      throw new RpcError("account_pause_owned", `account ${account.id} is paused by ${pauseLabel(res.heldBy)}, not ${pauseLabel(pause)}; pass force to lift it anyway`, { heldBy: res.heldBy as unknown as Record<string, unknown> });
    }
    this.log(`account.unpause id=${account.id} by=${pauseLabel(pause)} force=${force} status=${res.account.status} applied=${res.applied}`);
    return { account: accounts.mirrorRow(res.account), applied: res.applied };
  }

  private rpcAccountSetPenalty(params: Record<string, unknown>): AccountUpdateResult {
    const account = this.requireAccount(params);
    const penalty = params.penalty;
    if (typeof penalty !== "number" || !Number.isFinite(penalty) || penalty < 0 || penalty > 100) {
      throw new RpcError("invalid_request", "account.setPenalty: penalty must be a number from 0 to 100");
    }
    const res = this.mustStore().setAccountPenalty(account.id, penalty);
    this.log(`account.setPenalty id=${account.id} penalty=${penalty} applied=${res.applied}`);
    return { account: this.mirrorAccount(res.account), applied: res.applied };
  }

  private rpcAccountSetClaudeAiConnectors(params: Record<string, unknown>): AccountUpdateResult {
    const scope = params.scope;
    if (typeof scope !== "string" || !(CLAUDE_AI_CONNECTORS_SCOPES as readonly string[]).includes(scope)) {
      throw new RpcError("invalid_request", `account.setClaudeAiConnectors: scope must be one of ${CLAUDE_AI_CONNECTORS_SCOPES.join(", ")}`);
    }
    const account = this.requireAccount(params);
    if (account.source === "leased") throw new RpcError("account_leased", `account ${account.id} is leased from ${knownAccountLease(account)?.authorityNodeId}; claude.ai connectors stay off on a leased copy.`);
    if (account.harness !== "claude") throw new RpcError("invalid_request", `account.setClaudeAiConnectors: account ${account.id} is a ${account.harness} account; only Claude accounts have claude.ai connectors`);
    const res = this.mustStore().setAccountClaudeAiConnectors(account.id, scope as ClaudeAiConnectorsScope);
    this.log(`account.setClaudeAiConnectors id=${account.id} scope=${scope} applied=${res.applied}`);
    return { account: this.mirrorAccount(res.account), applied: res.applied };
  }

  private rpcAccountSetWeeklyCeiling(params: Record<string, unknown>): AccountUpdateResult {
    const account = this.requireAccount(params);
    const ceiling = params.ceiling;
    if (ceiling !== null && (typeof ceiling !== "number" || !Number.isInteger(ceiling) || ceiling < 1 || ceiling > 100)) {
      throw new RpcError("invalid_request", "account.setWeeklyCeiling: ceiling must be an integer from 1 to 100, or null to clear");
    }
    const res = this.mustStore().setAccountWeeklyCeiling(account.id, ceiling);
    this.log(`account.setWeeklyCeiling id=${account.id} ceiling=${ceiling ?? "off"} applied=${res.applied}`);
    if (res.applied) { this.lastWeeklyCeilingSweepAt = 0; this.core?.schedule(WEEKLY_CEILING_KEY, Date.now()); }
    return { account: this.mirrorAccount(res.account), applied: res.applied };
  }

  private mustLoginFlows(): LoginFlowService {
    if (!this.loginFlows || this.stopping) throw new RpcError("node_stopped", "daemon is shutting down");
    return this.loginFlows;
  }

  /**
   * One-key idempotency for the ASYNC login verbs (they await provider
   * transports / worker start, so the sync transactional wrapper does not
   * apply): a seen key answers with the recorded SAFE result (the flow row)
   * and never re-executes; a failed execution records nothing.
   */
  private async withAsyncIdempotency<T extends object>(verb: RpcVerb, params: Record<string, unknown>, fn: () => Promise<T>): Promise<T | (T & { deduped: true })> {
    const key = this.idempotencyKeyOf(params);
    const store = this.mustStore();
    if (key != null) {
      const hit = store.lookupRpcResult(key);
      if (hit) {
        if (hit.verb !== verb) throw new RpcError("idempotency_conflict", `Key belongs to ${hit.verb}, not ${verb}`);
        this.log(`rpc.dedup verb=${verb} key=${key}`);
        return { ...(hit.result as T), deduped: true as const };
      }
      const inFlight = this.asyncInFlight.get(key);
      if (inFlight) {
        this.log(`rpc.dedup verb=${verb} key=${key} joined=in_flight`);
        return { ...((await inFlight) as T), deduped: true as const };
      }
    }
    const pending = fn();
    if (key != null) this.asyncInFlight.set(key, pending);
    try {
      const result = await pending;
      if (key != null) store.recordRpcResult(key, verb, null, publicBeeResult(result));
      return result;
    } finally {
      if (key != null && this.asyncInFlight.get(key) === pending) this.asyncInFlight.delete(key);
    }
  }

  private flowIdParam(params: Record<string, unknown>): string {
    return this.param(params, "flowId");
  }

  /** `account.login.start {id, methodId?, remote?}` (alias: `account.login {id}`). */
  private rpcAccountLoginStart(params: Record<string, unknown>): Promise<AccountLoginStartResult> {
    const account = this.requireAccount(params);
    const methodId = params.methodId === undefined || params.methodId === null ? null : this.param(params, "methodId");
    if (params.remote !== undefined && typeof params.remote !== "boolean") throw new RpcError("invalid_request", "account.login.start: remote must be a boolean");
    const remote = params.remote === true;
    const replaceAccount = this.replaceAccountParam(params, "account.login.start");
    return this.withAsyncIdempotency("account.login.start", params, async () => {
      const started = await this.mustLoginFlows().start(account, { methodId, remote, replaceAccount });
      return { accountId: account.id, flow: started.flow, rejoined: started.rejoined } satisfies AccountLoginStartResult;
    });
  }

  /** `account.login.get {flowId}` | `{id}` (account selector → latest flow). */
  private rpcAccountLoginGet(params: Record<string, unknown>): AccountLoginGetResult {
    const store = this.mustStore();
    if (typeof params.flowId === "string" && params.flowId.length > 0) {
      const flow = store.getLoginFlow(params.flowId);
      if (!flow) throw new RpcError("login_flow_not_found", `login flow not found: ${params.flowId}`);
      return { flow };
    }
    const account = this.requireAccount(params);
    const flow = store.latestLoginFlow(account.id);
    if (!flow) throw new RpcError("login_flow_not_found", `account ${account.id} has no login flow`);
    return { flow };
  }

  private rpcAccountLoginSelectMethod(params: Record<string, unknown>): Promise<AccountLoginSelectMethodResult> {
    const flowId = this.flowIdParam(params);
    const methodId = this.param(params, "methodId");
    return this.withAsyncIdempotency("account.login.selectMethod", params, async () => ({ flow: await this.mustLoginFlows().selectMethod(flowId, methodId) }));
  }

  /**
   * `account.login.submit {flowId, values}` — SENSITIVE. `values` is read
   * once, handed to the flow service, and never logged, audited, or recorded
   * (the idempotency record is the safe flow row only).
   */
  private rpcAccountLoginSubmit(params: Record<string, unknown>): Promise<AccountLoginSubmitResult> {
    const flowId = this.flowIdParam(params);
    const raw = params.values;
    if (raw === null || typeof raw !== "object" || Array.isArray(raw)) throw new RpcError("invalid_request", "account.login.submit: values must be an object of strings");
    const values: Record<string, string> = {};
    for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
      if (typeof v !== "string") throw new RpcError("invalid_request", `account.login.submit: field '${k}' must be a string`);
      if (v.length > 8192) throw new RpcError("invalid_request", `account.login.submit: field '${k}' is too long`);
      values[k] = v;
    }
    return this.withAsyncIdempotency("account.login.submit", params, async () => ({ flow: await this.mustLoginFlows().submit(flowId, values) }));
  }

  private rpcAccountLoginRetry(params: Record<string, unknown>): Promise<AccountLoginRetryResult> {
    const flowId = this.flowIdParam(params);
    const replaceAccount = this.replaceAccountParam(params, "account.login.retry");
    return this.withAsyncIdempotency("account.login.retry", params, async () => ({ flow: await this.mustLoginFlows().retry(flowId, { replaceAccount }) }));
  }

  /** `replaceAccount: true` lets a centrally managed account's in-place login switch to another Anthropic account. */
  private replaceAccountParam(params: Record<string, unknown>, verb: string): boolean {
    if (params.replaceAccount !== undefined && typeof params.replaceAccount !== "boolean") throw new RpcError("invalid_request", `${verb}: replaceAccount must be a boolean`);
    return params.replaceAccount === true;
  }

  private rpcAccountLoginCancel(params: Record<string, unknown>): AccountLoginCancelResult {
    const flowId = this.flowIdParam(params);
    const res = this.mustLoginFlows().cancel(flowId);
    return { flow: res.flow, applied: res.applied };
  }

  /**
   * The one entry for "this account's credential works again on this node":
   * clears the bees' `auth_needed` flags and resumes the turns it cut off.
   */
  private credentialValidated(accountId: string, by: AuthRestoreSource): CredentialValidatedReceipt | null {
    if (by !== "limits_probe") this.runtimeStartProbeAt.delete(accountId);
    const store = this.mustStore();
    const account = store.getAccount(accountId);
    if (!account || !this.authResume) return null;
    // A login or capture while central credentials are disabled leaves the
    // native refresh chain in the home, so a following enable must find the
    // account quiescent: its validating rotation restores the account then.
    if ((by === "login" || by === "capture") && store.getAccountCredentialAuthority(account.id)?.phase === "disabled") {
      this.log(`auth.resume.deferred account=${account.id} by=${by} until=central_enable`);
      return null;
    }
    return this.authResume.credentialValidated(account, by);
  }

  /** For callers whose own work (a login, a capture, a limits sweep) already succeeded and must stay so. */
  private credentialValidatedQuietly(accountId: string, by: AuthRestoreSource): void {
    try {
      this.credentialValidated(accountId, by);
    } catch (err) {
      this.log(`auth.resume.error account=${accountId} by=${by} err=${err instanceof Error ? err.message : String(err)}`);
    }
    this.requestTick();
  }

  /**
   * `account.credentialsRestored {id}` — the caller installed a working
   * credential in the account home outside the daemon (Apiary writing a
   * leased credential on a satellite). The daemon checks the copy runtimes
   * read, then treats it like any other validated credential.
   */
  private restoreCredentialsSync(account: AccountRow): AccountCredentialsRestoredResult {
    const accounts = this.mustAccounts();
    const store = this.mustStore();
    const unisolated = accounts.isolationRefusal(account.harness);
    if (unisolated && !accounts.isNative(account)) throw new RpcError("account_unavailable", unisolated);
    const moved = accounts.nativeHomeRefusal(account);
    if (moved) throw new RpcError("account_unavailable", moved);
    const credential = accounts.homeCredentialState(account);
    if (credential !== "usable") {
      throw new RpcError("account_unavailable", `account ${account.id} has ${credential === "absent" ? "no" : "an expired"} credential in its home`);
    }
    if (accounts.isNative(account)) accounts.noteNativeAuthConfirmed(account.id, true);
    if (account.status === "auth_needed" && store.setAccountStatus(account.id, "ok", "credentials restored").applied) {
      this.log(`account.auth_ok account=${account.id} by=credentials_restored`);
    }
    const receipt = this.credentialValidated(account.id, "credentials_restored")!;
    this.requestTick();
    return {
      account: this.mirrorAccount(store.getAccount(account.id)!),
      revision: receipt.revision,
      clearedBeeIds: receipt.clearedBeeIds,
      resumingBeeIds: receipt.resumingBeeIds,
      blockedBeeIds: receipt.blockedBeeIds,
    } satisfies AccountCredentialsRestoredResult;
  }

  private rpcAccountCredentialsRestored(params: Record<string, unknown>): Promise<AccountCredentialsRestoredResult> {
    const account = this.requireAccount(params);
    return this.withAsyncIdempotency("account.credentialsRestored", params, async () => {
      const accounts = this.mustAccounts();
      if (accounts.isNative(account)) await accounts.checkNativeLogin(account);
      return this.restoreCredentialsSync(this.mustStore().getAccount(account.id) ?? account);
    });
  }

  /** `account.interruptions {id?, beeId?}` — the auth-interrupted turns and what became of them. */
  private rpcAccountInterruptions(params: Record<string, unknown>): AccountInterruptionsResult {
    const account = params.id === undefined || params.id === null ? undefined : this.requireAccount(params).id;
    const beeId = typeof params.beeId === "string" ? params.beeId : undefined;
    return { interruptions: this.mustStore().listAuthInterruptions({ ...(account ? { account } : {}), ...(beeId ? { beeId } : {}) }) };
  }

  private async rpcAccountCapture(params: Record<string, unknown>): Promise<AccountCaptureResult> {
    const account = this.requireAccount(params);
    this.mustAccounts().assertLocalAccount(account);
    const key = this.idempotencyKeyOf(params);
    const store = this.mustStore();
    if (key != null) {
      const hit = store.lookupRpcResult(key);
      if (hit) return { ...(hit.result as AccountCaptureResult), deduped: true };
    }
    let captured: CaptureOutcome;
    try {
      captured = await this.mustAccounts().captureAccount(account, { replaceAccount: this.replaceAccountParam(params, "account.capture") });
    } catch (err) {
      throw new RpcError("invalid_request", err instanceof Error ? err.message : String(err));
    }
    this.credentialValidatedQuietly(account.id, "capture");
    const result: AccountCaptureResult = { ...captured, account: this.mirrorAccount(captured.account) };
    if (key != null) store.recordRpcResult(key, "account.capture", null, result);
    return result;
  }

  private async rpcAccountLimits(params: Record<string, unknown>): Promise<AccountLimitsResult> {
    const accounts = this.mustAccounts();
    const ids = params.id === undefined || params.id === null ? undefined : [this.requireAccount(params).id];
    const limits = await accounts.refreshLimits(ids);
    return { limits };
  }

  private async rpcAccountResetLimits(params: Record<string, unknown>): Promise<AccountResetLimitsResult> {
    const account = this.requireAccount(params);
    this.mustAccounts().assertLocalAccount(account);
    const key = this.idempotencyKeyOf(params);
    if (!key) throw new RpcError("invalid_request", "account.resetLimits requires a non-empty idempotencyKey");
    const creditId = params.creditId;
    if (creditId !== undefined && (typeof creditId !== "string" || creditId.length === 0)) {
      throw new RpcError("invalid_request", "creditId must be a non-empty string when given");
    }
    const store = this.mustStore();
    const hit = store.lookupRpcResult(key);
    if (hit) return { ...(hit.result as AccountResetLimitsResult), deduped: true };
    let result: AccountResetLimitsResult;
    try {
      result = await this.mustAccounts().resetLimits(account, key, creditId as string | undefined);
      store.recordRpcResult(key, "account.resetLimits", null, result);
    } catch (error) {
      if (error instanceof ResetLimitsRefusal) throw new RpcError(error.code, error.message);
      throw new RpcError("provider_outcome_uncertain", error instanceof Error ? error.message : String(error));
    }
    return result;
  }

  private rpcAccountImportRegistry(params: Record<string, unknown>): AccountImportRegistryResult {
    const root = typeof params.root === "string" && params.root.length > 0 ? params.root : join(homedir(), ".hive");
    const dryRun = params.dryRun === true;
    const report = this.mustAccounts().importRegistry(root, { dryRun });
    this.log(`account.importRegistry root=${root} dryRun=${dryRun} applied=${report.applied} import=${report.counts.import} skip=${report.counts.skip}${report.refusal ? ` refusal=${JSON.stringify(report.refusal)}` : ""}`);
    const backfill = report.applied ? this.mustAccounts().backfillBeeAccounts() : undefined;
    return { ...report, ...(backfill ? { backfill } : {}) };
  }

  private rpcAccountBackfill(params: Record<string, unknown>): AccountBackfillResult {
    return this.mustAccounts().backfillBeeAccounts({ dryRun: params.dryRun === true });
  }

  /**
   * v19: `account.lease {account, harness?}` — the credential-lease mint
   * (RN7a). SENSITIVE: the result carries secret bytes and is the ONLY place
   * they appear — no idempotency record, no audit row, no log line with
   * material; AccountsService.mintLease logs a secret-free summary only.
   */
  private async rpcAccountLeaseInstall(params: Record<string, unknown>, conn: RpcConn): Promise<AccountLeaseInstallResult> {
    const invalid = () => new RpcError("invalid_request", "Lease install requires safe ids, a supported harness, epoch, access expiry, and access-only credential files.");
    const safeId = (value: unknown): value is string => typeof value === "string" && /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,199}$/.test(value);
    if (!isAccountId(params.id) || !safeId(params.shareId) || params.shareId.length < 8 || !safeId(params.authorityNodeId) || !safeId(params.harness) || !isAccountLabel(params.label)) throw invalid();
    if (params.adopt !== undefined && typeof params.adopt !== "boolean" && params.adopt !== "explicit") throw invalid();
    if (params.enrol !== undefined && typeof params.enrol !== "boolean" || params.enrol && params.adopt !== undefined || params.enrol && !safeId(params.viaNodeId) || params.viaNodeId !== undefined && !safeId(params.viaNodeId)) throw invalid();
    if (params.authorityInstanceId !== undefined && !safeId(params.authorityInstanceId)) throw invalid();
    if (params.nodeId !== undefined) {
      if (!safeId(params.nodeId)) throw invalid();
      const own = this.ownNodeIds();
      if (!own.includes(params.nodeId)) throw new RpcError("account_lease_conflict", `This lease was granted for node ${params.nodeId}, not this node (${own.join(" or ")}).`, { reason: "node_mismatch", nodeId: params.nodeId });
    }
    if (params.generation !== undefined && (typeof params.generation !== "number" || !Number.isSafeInteger(params.generation) || params.generation < 0)) throw invalid();
    if (typeof params.epoch !== "number" || !Number.isSafeInteger(params.epoch) || params.epoch < 0) throw invalid();
    if (params.expiresAt !== null && (typeof params.expiresAt !== "number" || !Number.isSafeInteger(params.expiresAt) || params.expiresAt * 1000 <= Date.now())) throw invalid();
    const unisolated = this.mustAccounts().isolationRefusal(params.harness);
    if (unisolated) throw new RpcError("lease_unsupported", unisolated);
    const codec = this.mustAccounts().leaseMaterialCodecs.get(params.harness);
    if (!codec) throw new RpcError("lease_unsupported", "This harness does not support peer leases.");
    if (!Array.isArray(params.files) || params.files.length === 0 || params.files.length > codec.files.length) throw invalid();
    const seen = new Set<string>();
    const hasRefresh = (value: unknown): boolean => {
      if (value === null || typeof value !== "object") return false;
      return Object.entries(value).some(([key, child]) => ["refreshToken", "refresh_token", "refresh"].includes(key) && child !== "" && child !== null || hasRefresh(child));
    };
    for (const value of params.files) {
      if (!value || typeof value !== "object") throw invalid();
      const file = value as Record<string, unknown>;
      if (typeof file.homeRelPath !== "string" || !codec.files.includes(file.homeRelPath) || seen.has(file.homeRelPath) || file.mode !== 0o600 || typeof file.contentB64 !== "string" || file.contentB64.length > 1_000_000 || !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(file.contentB64)) throw invalid();
      seen.add(file.homeRelPath);
      let document: unknown;
      try { document = JSON.parse(Buffer.from(file.contentB64, "base64").toString("utf8")); } catch { throw invalid(); }
      if (!document || typeof document !== "object" || Array.isArray(document) || hasRefresh(document)) throw invalid();
      if (file.homeRelPath === codec.primaryFile && !this.mustAccounts().validPrimaryCredential(params.harness, file.homeRelPath, JSON.stringify(document))) throw invalid();
    }
    if (!seen.has(codec.primaryFile)) throw invalid();
    if (params.limits !== undefined && !validLeaseLimits(params.limits, Date.now())) throw new RpcError("invalid_request", "Lease limits require fetchedAt (epoch ms, not in the future), an optional plan, and fiveHour/weekly/fableWeekly windows of {usedPercent, resetsAt?, windowMinutes?}.");
    let restored: AccountCredentialsRestoredResult | undefined;
    let materialChanged = false;
    const installed = await this.mustAccounts().installLease(params as unknown as AccountLeaseInstallParams, (account, tokenCheck, changed) => {
      if (tokenCheck?.result === "revoked") {
        if (this.mustStore().setAccountStatus(account.id, "auth_needed", `lease token check: ${tokenCheck.detail ?? "provider refused the shipped token"}`).applied) this.log(`account.auth_needed account=${account.id} by=lease_token_check`);
        return;
      }
      if (changed) materialChanged = true;
      if (changed && account.harness === "agy" && account.source === "leased") {
        this.rotateAgyRuntimesForLease(account.id);
      }
      restored = this.restoreCredentialsSync(account);
    }, conn.ingress === "local_unix");
    if (materialChanged || restored) this.requestTick();
    return { ...installed, account: restored?.account ?? this.mirrorAccount(this.mustStore().getAccount(installed.account.id)!), ...(restored ? { restored } : {}) };
  }

  private rotateAgyRuntimesForLease(accountId: string): void {
    const store = this.mustStore();
    for (const bee of store.beesOnAccount(accountId)) {
      if (!this.isAgyAgent(bee.agent) || bee.activeMoveId || bee.activeHandoffId) continue;
      const rt = store.currentRuntime(bee.id);
      if (!rt || rt.state === "stopped" || store.hasPendingStopCommand(bee.id, rt.generation)) continue;
      store.enqueueCommand("stop", bee.id, { cause: "stopped_by_system", reason: "lease_rotated", waitForIdle: true });
      this.log(`runtime.stop bee=${bee.id} gen=${rt.generation} account=${accountId} reason=lease_rotated waitForIdle=1 state=${rt.state}`);
    }
  }

  private rpcAccountLeaseRemove(params: Record<string, unknown>): Promise<AccountLeaseRemoveResult> {
    const id = this.accountIdParam(params);
    for (const key of ["checkOnly", "discardNative", "confirm", "ifUnreferenced"]) if (params[key] !== undefined && typeof params[key] !== "boolean") throw new RpcError("invalid_request", `${key} must be a boolean.`);
    if (params.ifUnreferenced === true) this.assertNotImporting(id);
    // lease.remove already takes an exact id; exactId makes a missing row a refusal instead of `disposition: "absent"`.
    if (this.exactIdParam(params) && !this.mustStore().getAccount(id)) throw new RpcError("account_not_found", `account not found: ${id} (exact id)`);
    return this.mustAccounts().removeLease(id, { checkOnly: params.checkOnly === true, discardNative: params.discardNative === true, confirm: params.confirm === true, ifUnreferenced: params.ifUnreferenced === true });
  }

  /** The node ids this daemon answers to: its durable store id and, when the local Apiary service registered with one, that id. */
  private ownNodeIds(): string[] {
    const registered = this.rpc?.registeredNodeId ?? null;
    return registered ? [this.mustStore().nodeId(), registered] : [this.mustStore().nodeId()];
  }

  private leaseGrantParams(params: Record<string, unknown>): AccountLeaseGrantParams {
    const safeId = (value: unknown): value is string => typeof value === "string" && /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,199}$/.test(value);
    const id = this.accountIdParam(params);
    if (!safeId(params.nodeId)) throw new RpcError("invalid_request", "account.lease.grant: nodeId must be a safe node identity.", { reason: "node_id" });
    if (params.shareId !== undefined && params.shareId !== null && (!safeId(params.shareId) || params.shareId.length < 8)) throw new RpcError("invalid_request", "account.lease.grant: shareId, when given, must be a safe share identity of at least 8 characters.", { reason: "share_id" });
    if (params.epoch !== undefined && params.epoch !== null && (typeof params.epoch !== "number" || !Number.isSafeInteger(params.epoch) || params.epoch < 1)) throw new RpcError("invalid_request", "account.lease.grant: epoch, when given, must be a positive integer.", { reason: "epoch" });
    if (params.ttlMs !== undefined && params.ttlMs !== null && (typeof params.ttlMs !== "number" || !Number.isSafeInteger(params.ttlMs) || params.ttlMs < MIN_LEASE_GRANT_TTL_MS || params.ttlMs > MAX_LEASE_GRANT_TTL_MS)) throw new RpcError("invalid_request", `account.lease.grant: ttlMs must be an integer from ${MIN_LEASE_GRANT_TTL_MS} to ${MAX_LEASE_GRANT_TTL_MS}.`, { reason: "ttl" });
    const own = this.ownNodeIds();
    if (params.authorityNodeId !== undefined && params.authorityNodeId !== null && (!safeId(params.authorityNodeId) || !own.includes(params.authorityNodeId))) throw new RpcError("invalid_request", `account.lease.grant: authorityNodeId must be this node (${own.join(" or ")}).`, { reason: "authority_node_id" });
    const authorityNodeId = typeof params.authorityNodeId === "string" ? params.authorityNodeId : own[0]!;
    if (own.includes(params.nodeId)) throw new RpcError("invalid_request", `account.lease.grant: ${params.nodeId} is the authority node itself; a lease is for another node.`, { reason: "self_grant" });
    return { id, nodeId: params.nodeId, ...(typeof params.shareId === "string" ? { shareId: params.shareId } : {}), ...(typeof params.epoch === "number" ? { epoch: params.epoch } : {}), ttlMs: typeof params.ttlMs === "number" ? params.ttlMs : DEFAULT_LEASE_GRANT_TTL_MS, authorityNodeId };
  }

  /**
   * H6: the account row owns its share id and authority epoch. A row without
   * them gets them here, once: the caller's values when it still carries
   * them (the Apiary ledger before C5), else a fresh share id and the epoch
   * the credential handoff plane already reached for this account (genesis
   * 1). Afterwards a caller-supplied value must equal the row's; a different
   * one is a stale carrier record and is refused typed.
   */
  private deriveShareFacts(account: AccountRow, caller: { shareId?: string; epoch?: number }): { shareId: string; epoch: number } {
    const store = this.mustStore();
    let row = account;
    if (row.shareId === null || row.shareEpoch === null) {
      const shareId = row.shareId ?? caller.shareId ?? randomUUID();
      const epoch = Math.max(row.shareEpoch ?? 0, caller.epoch ?? 0, store.credentialAuthorityEpoch(account.id), 1);
      row = store.setAccountShare(account.id, { shareId, epoch });
      this.log(`account.share account=${account.id} shareId=${shareId} epoch=${epoch} origin=${row.shareId === caller.shareId ? "caller" : "minted"}`);
    }
    if (caller.shareId !== undefined && caller.shareId !== row.shareId) throw new RpcError("invalid_request", `account.lease.grant: account ${account.id} belongs to share ${row.shareId}, not ${caller.shareId}.`, { reason: "share_id", shareId: row.shareId, epoch: row.shareEpoch });
    if (caller.epoch !== undefined && caller.epoch !== row.shareEpoch) throw new RpcError("invalid_request", `account.lease.grant: account ${account.id} is at authority epoch ${row.shareEpoch}, not ${caller.epoch}.`, { reason: "epoch", shareId: row.shareId, epoch: row.shareEpoch });
    return { shareId: row.shareId!, epoch: row.shareEpoch! };
  }

  /**
   * One grant: the owning node mints for one named node and answers the
   * complete install payload. `window` pins a replayed batch item to its
   * recorded window instead of opening a new one; the re-mint audits as a replay.
   */
  private async mintLeaseGrant(input: AccountLeaseGrantParams, window?: { grantedAt: number; expiresAt: number }): Promise<AccountLeaseGrantResult> {
    const account = this.requireAccount({ id: input.id }, "id");
    if (account.source === "leased") throw new RpcError("account_leased", `account ${account.id} is leased from ${knownAccountLease(account)?.authorityNodeId}; only its authority node grants it.`);
    if (account.status === "paused") throw new RpcError("account_paused", `account ${account.id} is paused; unpause it before granting a lease`);
    if (this.mustAccounts().credentialHealthOf(account) === "absent") throw new RpcError("account_credential_missing", `account ${account.id} has no credential on its authority node; log in before granting a lease`);
    const grantedAt = window?.grantedAt ?? Date.now();
    const expiresAt = window?.expiresAt ?? Math.floor((grantedAt + input.ttlMs!) / 1000);
    if (expiresAt * 1000 <= Date.now()) throw new RpcError("invalid_request", "account.lease.grant: the lease window has already closed.", { reason: "ttl" });
    const share = this.deriveShareFacts(account, input);
    const lease = await this.mustAccounts().mintLease(account, {});
    const grant: AccountLeaseGrant = {
      account: account.id, harness: account.harness, nodeId: input.nodeId, authorityNodeId: input.authorityNodeId!, shareId: share.shareId, epoch: share.epoch, ttlMs: input.ttlMs!, grantedAt, expiresAt,
      materialExpiresAt: lease.expiresAt ?? null,
      ...(lease.authorityInstanceId !== undefined ? { authorityInstanceId: lease.authorityInstanceId } : {}),
      ...(lease.generation !== undefined ? { generation: lease.generation } : {}),
    };
    const install: AccountLeaseInstallParams = {
      id: account.id, harness: account.harness, label: account.label, shareId: share.shareId, authorityNodeId: input.authorityNodeId!, epoch: share.epoch, expiresAt, files: lease.files, nodeId: input.nodeId,
      ...(lease.authorityInstanceId !== undefined ? { authorityInstanceId: lease.authorityInstanceId } : {}),
      ...(lease.generation !== undefined ? { generation: lease.generation } : {}),
      ...leaseLimitsOf(this.mustStore().getAccountLimits(account.id)),
    };
    this.mustStore().recordAccountLeaseGrant({ ...grant, fileCount: lease.files.length, replay: window !== undefined });
    return { grant, install, ...(lease.env ? { env: lease.env } : {}), kindNote: lease.kindNote };
  }

  private rpcAccountLeaseGrant(params: Record<string, unknown>): Promise<AccountLeaseGrantResult> {
    return this.mintLeaseGrant(this.leaseGrantParams(params));
  }

  /** Registered HTTP gateways own their name; stdio shim files fill in the rest. */
  private gateways(): LiveGateway[] {
    const registered = this.store?.listGateways().map(httpGateway) ?? [];
    const names = new Set(registered.map((gateway) => gateway.name));
    return [...registered, ...liveGateways().filter((gateway) => !names.has(gateway.name))];
  }

  private rpcGatewayRegister(params: Record<string, unknown>, conn: RpcConn): Promise<GatewayRegisterResult> {
    const name = params.name === undefined || params.name === null ? "apiary" : params.name;
    if (typeof name !== "string" || !GATEWAY_NAME.test(name)) throw new RpcError("invalid_request", "gateway.register: name must be 1-64 lower-case letters, digits, - or _", { reason: "name" });
    const urlRefusal = gatewayUrlRefusal(params.url);
    if (urlRefusal) throw new RpcError("invalid_request", `gateway.register: ${urlRefusal}`, { reason: "url" });
    const tokenIssuer = params.tokenIssuer === undefined || params.tokenIssuer === null ? null : params.tokenIssuer;
    if (tokenIssuer !== null && (typeof tokenIssuer !== "string" || tokenIssuer.length === 0 || tokenIssuer.length > MAX_TOKEN_ISSUER_LENGTH || /[\u0000-\u001f\u007f]/u.test(tokenIssuer))) {
      throw new RpcError("invalid_request", `gateway.register: tokenIssuer, when given, must be a string of at most ${MAX_TOKEN_ISSUER_LENGTH} characters without control characters`, { reason: "token_issuer" });
    }
    return this.withAsyncIdempotency("gateway.register", params, async () => {
      const put = this.mustStore().putGateway({ name, url: params.url as string, tokenIssuer, principal: conn.authorityPrincipal ?? "-" });
      const file = await writeGatewayFile(put.gateway);
      this.log(`gateway.register name=${name} url=${put.gateway.url} changed=${put.changed} file=${file}`);
      return { gateway: put.gateway, file, changed: put.changed, replaced: put.replaced ? { url: put.replaced.url, tokenIssuer: put.replaced.tokenIssuer } : null };
    });
  }

  private skillsRoot(): string {
    return join(this.cfg.dataDir, "skills");
  }

  /** Activation hook: an owned home gets the node's current tree when its manifest names another digest or none. */
  private syncSkillsIntoHome(homePath: string, harness: string): { status: "installed" | "unchanged" | "none"; digest?: string; dir?: string } {
    const tree = this.store?.skillTree();
    if (!tree) return { status: "none" };
    const dir = skillTreeDir(this.skillsRoot(), tree.digest);
    if (readSkillsManifest(dir)?.digest !== tree.digest) {
      this.log(`skills.copy_missing digest=${tree.digest} dir=${dir}`);
      return { status: "none" };
    }
    const result = installSkillTreeForHarness(dir, homePath, harness);
    if (!result) return { status: "none" };
    if (result.removedLegacy > 0) this.log(`skills.legacy_removed home=${homePath} files=${result.removedLegacy}`);
    return { status: result.status, digest: result.digest, dir: result.dir };
  }

  private rpcSkillsInstall(params: Record<string, unknown>, conn: RpcConn): Promise<SkillsInstallResult> {
    const tree = parseSkillTree(params.tree);
    return this.withAsyncIdempotency("skills.install", params, async () => {
      const store = this.mustStore();
      const accounts = this.mustAccounts();
      const dir = storeSkillTree(this.skillsRoot(), tree);
      const homes: SkillsInstallResult["homes"] = [];
      for (const account of store.listAccounts()) {
        if (accounts.isNative(account) || !existsSync(account.homePath)) continue;
        const installed = installSkillTreeForHarness(dir, account.homePath, account.harness);
        if (!installed) continue;
        if (installed.removedLegacy > 0) this.log(`skills.legacy_removed account=${account.id} files=${installed.removedLegacy}`);
        homes.push({ account: account.id, home: account.homePath, dir: installed.dir, status: installed.status });
      }
      const put = store.putSkillTree({ digest: tree.digest, files: tree.files.length, bytes: tree.bytes, principal: conn.authorityPrincipal ?? "-", homes: homes.filter((home) => home.status === "installed").length });
      if (put.replaced && put.replaced.digest !== tree.digest) rmSync(skillTreeDir(this.skillsRoot(), put.replaced.digest), { recursive: true, force: true });
      this.log(`skills.install digest=${tree.digest} files=${tree.files.length} bytes=${tree.bytes} homes=${homes.map((home) => `${home.account}:${home.status}`).join(",") || "-"} changed=${put.changed}`);
      return { tree: put.tree, changed: put.changed, replaced: put.replaced?.digest ?? null, homes };
    });
  }

  private async rpcAccountLeaseBatch(params: Record<string, unknown>, conn: RpcConn): Promise<AccountLeaseBatchResult> {
    const key = this.idempotencyKeyOf(params);
    if (!Array.isArray(params.items) || params.items.length === 0 || params.items.length > 500) throw new RpcError("invalid_request", "account.lease.batch: items must hold 1 to 500 operations.");
    const items = params.items.map((item, index) => {
      if (!item || typeof item !== "object" || Array.isArray(item)) throw new RpcError("invalid_request", `account.lease.batch: item ${index} must be an object.`);
      const { op, ...rest } = item as Record<string, unknown>;
      if (op !== "grant" && op !== "install" && op !== "release") throw new RpcError("invalid_request", `account.lease.batch: item ${index} op must be grant, install or release.`);
      if (!isAccountId(rest.id)) throw new RpcError("invalid_request", `account.lease.batch: item ${index} needs an account id.`);
      return { op: op as "grant" | "install" | "release", index, params: rest, id: rest.id };
    });
    const store = this.mustStore();
    const principal = conn.leasePrincipal ?? "-";
    const canonical = (value: unknown): unknown => Array.isArray(value) ? value.map(canonical) : value && typeof value === "object" ? Object.fromEntries(Object.keys(value as object).sort().map(k => [k, canonical((value as Record<string, unknown>)[k])])) : value;
    const itemsDigest = createHash("sha256").update(JSON.stringify(canonical(params.items))).digest("hex");
    type Entry = AccountLeaseBatchItemResult | { index: number; op: "grant"; id: string; nodeId: string; ok: true; replay: AccountLeaseGrantParams; grant: AccountLeaseGrant };
    type Receipt = { principal: string; itemsDigest: string; pending?: true; entries?: Entry[] };
    const finish = (results: AccountLeaseBatchItemResult[], deduped: boolean): AccountLeaseBatchResult => ({ results, counts: { ok: results.filter(r => r.ok).length, failed: results.filter(r => !r.ok).length }, ...(deduped ? { deduped: true } : {}) });
    if (key !== null) {
      if (this.leaseBatchesInFlight.has(key)) throw new RpcError("idempotency_conflict", "Key belongs to an in-flight account.lease.batch");
      const hit = store.lookupRpcResult(key);
      if (hit) {
        if (hit.verb !== "account.lease.batch") throw new RpcError("idempotency_conflict", `Key belongs to ${hit.verb}, not account.lease.batch`);
        const receipt = hit.result as Receipt;
        if (receipt.principal !== principal) throw new RpcError("idempotency_conflict", "Key belongs to another caller", { reason: "principal" });
        if (receipt.itemsDigest !== itemsDigest) throw new RpcError("idempotency_conflict", "Key was recorded for different items", { reason: "items" });
        if (receipt.pending || !receipt.entries) throw new RpcError("idempotency_conflict", "The first run under this key never finished; use a new key", { reason: "interrupted" });
        this.log(`rpc.dedup verb=account.lease.batch key=${key}`);
        const results: AccountLeaseBatchItemResult[] = [];
        for (const entry of receipt.entries) {
          if (entry.ok && entry.op === "grant" && "replay" in entry) {
            try { results.push({ index: entry.index, op: "grant", id: entry.id, nodeId: entry.nodeId, ok: true, result: await this.mintLeaseGrant(entry.replay, { grantedAt: entry.grant.grantedAt, expiresAt: entry.grant.expiresAt }) }); }
            catch (error) { results.push({ index: entry.index, op: "grant", id: entry.id, nodeId: entry.nodeId, ok: false, error: toRpcError(error) }); }
          } else results.push(entry as AccountLeaseBatchItemResult);
        }
        return finish(results, true);
      }
      this.leaseBatchesInFlight.add(key);
      store.recordRpcResult(key, "account.lease.batch", null, { principal, itemsDigest, pending: true } satisfies Receipt);
    }
    try {
      const results: AccountLeaseBatchItemResult[] = [];
      const entries: Entry[] = [];
      for (const item of items) {
        const nodeId = typeof item.params.nodeId === "string" ? { nodeId: item.params.nodeId } : {};
        try {
          if (item.op === "grant") {
            const input = this.leaseGrantParams(item.params);
            const result = await this.mintLeaseGrant(input);
            results.push({ index: item.index, op: "grant", id: result.grant.account, nodeId: input.nodeId, ok: true, result });
            entries.push({ index: item.index, op: "grant", id: result.grant.account, nodeId: input.nodeId, ok: true, replay: { ...input, id: result.grant.account, shareId: result.grant.shareId, epoch: result.grant.epoch }, grant: result.grant });
          } else if (item.op === "install") {
            const result = await this.rpcAccountLeaseInstall(item.params, conn);
            const entry: AccountLeaseBatchItemResult = { index: item.index, op: "install", id: result.account.id, ok: true, result };
            results.push(entry); entries.push(entry);
          } else {
            const result = await this.rpcAccountLeaseRemove(item.params);
            const entry: AccountLeaseBatchItemResult = { index: item.index, op: "release", id: item.id, ok: true, result };
            results.push(entry); entries.push(entry);
          }
        } catch (error) {
          const entry: AccountLeaseBatchItemResult = { index: item.index, op: item.op, id: item.id, ...nodeId, ok: false, error: toRpcError(error) };
          results.push(entry); entries.push(entry);
        }
      }
      if (key !== null) store.updateRpcResult(key, { principal, itemsDigest, entries } satisfies Receipt);
      return finish(results, false);
    } finally {
      if (key !== null) this.leaseBatchesInFlight.delete(key);
    }
  }

  private async rpcAccountLease(params: Record<string, unknown>): Promise<AccountLeaseResult> {
    const account = this.requireAccount(params, "account");
    if (params.harness !== undefined && params.harness !== null) {
      const harness = this.param(params, "harness");
      if (harness !== account.harness) {
        throw new RpcError("harness_mismatch", `account ${account.id} is a ${account.harness} account, not ${harness}`);
      }
    }
    // A paused account is the operator saying "place no new work on this";
    // leasing it to a satellite is exactly that.
    if (account.status === "paused") {
      throw new RpcError("account_paused", `account ${account.id} is paused; unpause it before leasing`);
    }
    let minTtlMs: number | undefined;
    if (params.minTtlMs !== undefined && params.minTtlMs !== null) {
      if (typeof params.minTtlMs !== "number" || !Number.isSafeInteger(params.minTtlMs) || params.minTtlMs < 0 || params.minTtlMs > MAX_LEASE_MIN_TTL_MS) {
        throw new RpcError("invalid_request", `account.lease: minTtlMs must be an integer from 0 to ${MAX_LEASE_MIN_TTL_MS}`);
      }
      minTtlMs = params.minTtlMs;
    }
    const lease = await this.mustAccounts().mintLease(account, { minTtlMs });
    return { account: account.id, harness: account.harness, ...lease };
  }

  /**
   * `bee.swapAccount {beeId, account}` (spec 08): same-harness only. Rebind
   * (account + home env; claude cross-account: rekey the session so the
   * conversation resumes under a NEW id via --resume <seed> --fork-session),
   * then stop the live runtime with `thenRevive` so the next generation
   * boots in the new account's home and resumes. A stopped bee is only
   * rebound (its next wake runs on the new account).
   */
  private async rpcSwapAccountWithAdmission(params: Record<string, unknown>): Promise<SwapAccountResult> {
    const store = this.mustStore();
    const key = this.idempotencyKeyOf(params);
    if (key != null && store.lookupRpcResult(key)) {
      return this.withIdempotency("bee.swapAccount", params, () => this.rpcSwapAccount(params));
    }
    const beeId = this.requireBee(params);
    const bee = store.getBee(beeId) as BeeRow;
    const selector = this.param(params, "account");
    const claim = this.allocationClaimParam(params);
    if (claim && selector !== "auto") throw new RpcError("invalid_request", "allocationClaim requires account:auto");
    if (selector === "auto" && !claim && this.mustAccounts().allocationMode() === "shadow") {
      await this.mustAccounts().ensureFreshAdmissionLimits(bee.agent, {
        excludeAccountIds: !params.quotaRecoveryId && bee.account ? new Set([bee.account]) : undefined,
        onlyAccountIds: this.admissionAccountIdsParam(params, "onlyAccountIds"),
        model: this.modelParamOf({ args: bee.args ?? [] }, bee.agent),
      });
    }
    if (key != null && store.lookupRpcResult(key)) return this.withIdempotency("bee.swapAccount", params, () => this.rpcSwapAccount(params));
    return this.rpcSwapAccount(params, effect => this.withIdempotency("bee.swapAccount", params, effect));
  }

  private rpcSwapAccount(params: Record<string, unknown>, commit?: (effect: () => SwapAccountResult) => SwapAccountResult): SwapAccountResult {
    const store = this.mustStore();
    const beeId = this.requireBee(params);
    const bee = store.getBee(beeId) as BeeRow;
    if (params.whenIdle !== undefined && typeof params.whenIdle !== "boolean") throw new RpcError("invalid_request", "bee.swapAccount: whenIdle must be a boolean");
    const whenIdle = params.whenIdle === true;
    // whenIdle judges turn state: fold pending driver observations here, after
    // any awaited allocation refresh and outside the rebind transaction (a
    // refusal keeps them); then refuse before anything is carried or reserved,
    // and check again inside the rebind transaction (performSwap).
    if (whenIdle && !store.inTransaction) this.core?.observe();
    if (whenIdle) this.assertBeeQuiet(bee);
    // ifAccount (bee.swapAccount.ifAccount.v1): the caller's expected source;
    // checked here and again inside the rebind's transaction.
    if (params.ifAccount !== undefined && params.ifAccount !== null && !isAccountId(params.ifAccount)) throw new RpcError("invalid_request", "bee.swapAccount: ifAccount must be an account id or null");
    const ifAccount = params.ifAccount as string | null | undefined;
    if (ifAccount !== undefined) this.assertBeeAccount(bee.id, ifAccount);
    const selector = this.param(params, "account");
    const onlyAccountIds = this.admissionAccountIdsParam(params, "onlyAccountIds");
    if (this.isAgyAgent(bee.agent) && (selector === "auto" || selector === "rr")) {
      throw new RpcError("invalid_request", "bee.swapAccount: agy accounts are chosen explicitly; name the agy account to move this session to");
    }
    const recoveryId = typeof params.quotaRecoveryId === "string" ? params.quotaRecoveryId
      : this.isAgyAgent(bee.agent) ? store.heldRateLimitedTurn(bee.id)?.id : undefined;
    if (recoveryId) {
      const recovery = store.getQuotaRecovery(recoveryId);
      if (!recovery || recovery.beeId !== bee.id || recovery.state !== "waiting" || !store.quotaRecoveryValid(recovery)) throw new RpcError("invalid_request", "quota recovery is no longer claimable");
      const current = store.currentRuntime(bee.id);
      if (recovery.trigger === "proactive" && current?.state === "running" && current.bootEvidence === "real") throw new RpcError("account_wait", "The accepted provider turn still owns its completion reserve", { retryAt: null });
      if (autoswapDisabled(bee) && !this.isAgyAgent(bee.agent)) throw new RpcError("account_unavailable", "Automatic quota recovery is disabled");
    }
    if (selector !== "auto") {
      const target = this.resolveAccountSelector(selector, bee.agent);
      if (onlyAccountIds && !onlyAccountIds.has(target.id)) {
        throw new RpcError("account_unavailable", `account ${target.id} is outside the allowed account ids for this swap`, { account: target.id });
      }
      return this.performSwap(bee, target, "operator", undefined, undefined, undefined, this.isAgyAgent(bee.agent) ? recoveryId : undefined, commit, whenIdle, ifAccount);
    }
    const runtime = store.currentRuntime(bee.id);
    const claim = this.allocationClaimParam(params);
    if (claim) {
      if (onlyAccountIds && !onlyAccountIds.has(claim.account)) {
        throw new RpcError("invalid_request", `bee.swapAccount: allocationClaim ${claim.id} names ${claim.account}, outside onlyAccountIds`);
      }
      if (recoveryId && store.getQuotaRecovery(recoveryId)?.trigger === "proactive" && claim.account === bee.account) throw new RpcError("account_wait", "Proactive recovery must release the source in place", { retryAt: null });
      const target = this.accountFromClaim(
        claim, "swap", bee.agent, bee.id, runtime?.generation ?? 0, bee.account,
        this.modelParamOf({ args: bee.args ?? [] }, bee.agent),
        recoveryId !== undefined && (() => {
          const recovery = store.getQuotaRecovery(recoveryId);
          if (!recovery) return false;
          return recovery.quota !== null && (!("trigger" in recovery) || recovery.trigger === "provider_limit")
            && recovery.sourceAccount === bee.account && recovery.sourceGeneration === (runtime?.generation ?? 0)
            && claim.sourceQuotaRecovery?.observedAt === recovery.createdAt
            && claim.sourceQuotaRecovery.window === recovery.quota.window
            && claim.sourceQuotaRecovery.resetsAt === recovery.quota.resetsAt;
        })(),
      );
      if (recoveryId && store.getQuotaRecovery(recoveryId)?.trigger === "proactive" && bee.account) {
        const comparison = this.mustAccounts().proactiveTargets(bee.agent, bee.account, this.modelOfBee(bee), bee.id, claim.id);
        if (comparison.uncertain || !comparison.accountIds.has(target.id)) {
          this.refusedClaims.set(claim.id, claim);
          throw new RpcError("account_claim_refused", "Proactive claim no longer has materially better remaining allowance", { claimId: claim.id, account: target.id });
        }
      }
      return this.performSwap(bee, target, "operator", claim.allocation, undefined, claim, recoveryId, commit, whenIdle, ifAccount);
    }
    if (this.mustAccounts().allocationMode() === "active") this.ownerClaimRequired(bee.agent, "swap");
    const admission = store.transact(() => {
      let relativeTargets = onlyAccountIds;
      if (recoveryId && store.getQuotaRecovery(recoveryId)?.trigger === "proactive" && bee.account) {
        relativeTargets = this.mustAccounts().proactiveTargets(bee.agent, bee.account, this.modelOfBee(bee), bee.id).accountIds;
        if (onlyAccountIds) relativeTargets = new Set([...relativeTargets].filter(account => onlyAccountIds.has(account)));
        if (relativeTargets.size === 0) throw new RpcError("account_wait", "No account has materially better remaining allowance", { retryAt: null });
      }
      const admission = this.mustAccounts().admitNewWork(bee.agent, {
        operation: "swap",
        requestKey: this.idempotencyKeyOf(params) ?? `implicit:${bee.id}:${runtime?.generation ?? 0}:${bee.account ?? "unbound"}`,
        excludeAccountIds: (!recoveryId || store.getQuotaRecovery(recoveryId)?.trigger === "proactive") && bee.account ? new Set([bee.account]) : undefined,
        allowSourceAccount: !!recoveryId && store.getQuotaRecovery(recoveryId)?.trigger !== "proactive",
        sourceQuotaRecovery: recoveryId ? (() => {
          const recovery = store.getQuotaRecovery(recoveryId)!;
          return { observedAt: recovery.createdAt, window: recovery.quota?.window ?? "other", resetsAt: recovery.quota?.resetsAt ?? recovery.resetHints.other ?? null, usedPercentAtObservation: recovery.sourceWindowUsedPercent, usedPercentObservedAt: recovery.sourceWindowObservedAt };
        })() : undefined,
        excludeRecentlyExhausted: !!recoveryId,
        onlyAccountIds: relativeTargets,
        model: this.modelParamOf({ args: bee.args ?? [] }, bee.agent),
        context: this.allocationContextParam(params),
        beeId: bee.id,
        sourceAccount: bee.account,
        reconcileAfterGeneration: runtime?.generation ?? 0,
      });
      if (!admission.ok) throw new RpcError(admission.code, admission.message, { allocation: admission.receipt as unknown as Record<string, unknown> });
      return admission;
    });
    try {
      return this.performSwap(bee, admission.account, "operator", admission.receipt, admission.reservation?.id, undefined, recoveryId, commit, whenIdle, ifAccount);
    } catch (error) {
      if (admission.reservation) store.releaseAccountAdmission(admission.reservation.id);
      throw error;
    }
  }

  /** An unbound (legacy) bee's account: the same-harness account whose home its home env names. */
  private legacyAccountOf(bee: BeeRow): string | null {
    const key = homeEnvFor(bee.agent);
    const home = key ? bee.env[key] : undefined;
    if (!home) return null;
    return this.mustStore().listAccounts({ harness: bee.agent }).find(account => resolve(account.homePath) === resolve(home))?.id ?? null;
  }

  /** `bee.swapAccount {ifAccount}`: refuse `account_changed` unless the bee is bound to exactly that account (null = unbound). */
  private assertBeeAccount(beeId: string, expected: string | null): void {
    const account = this.mustStore().getBee(beeId)?.account ?? null;
    if (account !== expected) throw new RpcError("account_changed", `bee.swapAccount: bee ${beeId} is on ${account ?? "no account"}, not ${expected ?? "no account"}; nothing changed`, { beeId, account });
  }

  /** `bee.swapAccount {whenIdle}`: refuse `bee_busy` unless the bee is quiet (store.beeBusyReason). */
  private assertBeeQuiet(bee: BeeRow): void {
    const busy = this.mustStore().beeBusyReason(bee.id);
    if (busy) throw new RpcError("bee_busy", `bee.swapAccount: bee ${bee.name} is not idle (${busy.reason}); retry when its turn has ended`, { beeId: bee.id, runtimeState: busy.runtimeState, reason: busy.reason });
  }

  private performSwap(
    bee: BeeRow,
    target: AccountRow,
    by: "operator" | "rotation" | "ceiling",
    allocation?: AccountAllocationReceipt,
    reservationId?: string,
    claim?: AccountAdmissionClaim,
    quotaRecoveryId?: string,
    commit?: (effect: () => SwapAccountResult) => SwapAccountResult,
    whenIdle = false,
    ifAccount?: string | null,
  ): SwapAccountResult {
    const store = this.mustStore();
    const accounts = this.mustAccounts();
    if (target.harness !== bee.agent) {
      throw new RpcError("harness_mismatch", `account ${target.id} is a ${target.harness} account; bee ${bee.name} runs ${bee.agent}`);
    }
    const from = bee.account;
    if (from === target.id && !quotaRecoveryId) {
      const noop: SwapAccountResult = { beeId: bee.id, from, to: target.id, action: "noop", commandId: null, rekeyed: false, transcript: "none" };
      return commit ? commit(() => noop) : noop;
    }
    // The destination is validated in full before the running source is touched.
    const readiness = accounts.readiness(target);
    if (!readiness.ready) throw new RpcError(readiness.code, readiness.message, { account: target.id });
    const breach = accounts.weeklyCeilingBreach(target, this.modelOfBee(bee));
    if (breach) throw new RpcError("account_unavailable", describeWeeklyCeilingBreach(target.id, breach));
    // Before any state moves: the destination home must hold the conversation
    // the next generation resumes, or the swap is refused (typed) up front.
    const freshAgySession = this.isAgyAgent(bee.agent) && from !== target.id && bee.providerSessionId !== null;
    const transcript = bee.agent === "claude" ? this.carryClaudeTranscript(bee, from, target)
      : bee.agent === "codex" ? this.carryCodexTranscript(bee, target) : freshAgySession ? "fresh" : "none";
    const rt = store.currentRuntime(bee.id);
    const live = rt != null && rt.state !== "stopped";
    // The account the live generation runs on, captured before the rebind:
    // the binding, or for a legacy unbound bee the account whose home its
    // env names (the rebind replaces that env).
    const retiringAccount = from ?? this.legacyAccountOf(bee);
    let rekeyed = false;
    let commandId: number | null = null;
    const apply = () => {
      store.transact(() => {
        if (ifAccount !== undefined) this.assertBeeAccount(bee.id, ifAccount);
        if (whenIdle) this.assertBeeQuiet(bee);
        if (quotaRecoveryId) {
          if (!store.claimQuotaRecovery(quotaRecoveryId, { targetAccount: target.id, claimId: claim?.id, reservationId, ...(freshAgySession ? { freshSession: true } : {}) })) throw new RpcError("invalid_request", "quota recovery is no longer claimable");
        } else store.cancelQuotaRecoveries(bee.id, "manual_swap");
        store.setBeeAccount(bee.id, target.id);
        const key = homeEnvFor(bee.agent);
        const env = { ...bee.env };
        if (key) delete env[key];
        store.setBeeEnv(bee.id, { ...env, ...accounts.homeEnvOf(target) });
        if (target.status === "ok" && store.activeFlags(bee.id).some((f) => f.flag === "auth_needed")) {
          store.clearFlag(bee.id, "auth_needed", `account swapped to ${target.id}`);
        }
        this.authResume?.beeSwapped(bee.id, target);
        // Claude cross-account moves mint a fresh session id (the old
        // copyThread rule): the resume runs as `--resume <seed> --fork-session`.
        if ((bee.agent === "claude" && from !== target.id) || freshAgySession) rekeyed = store.rekeyBeeSession(bee.id).applied;
        if (live && rt) {
          // The live generation keeps running on the source credential until it
          // exits: `retiringAccount` keeps the source referenced until then.
          // whenIdle: the stop waits for the turn to end, so a turn that starts
          // after this commit is never interrupted.
          commandId = store.enqueueCommand("stop", bee.id, { cause: "stopped_by_system", reason: `swap_account:${by}`, thenRevive: true,
            ...(retiringAccount && retiringAccount !== target.id ? { retiringAccount } : {}),
            ...(whenIdle ? { waitForIdle: true, waitForTurnEnd: true, fenceNewTurns: true } : {}) }).id;
        }
        if (quotaRecoveryId) {
          if (!live) commandId = store.enqueueCommand("revive", bee.id, { reason: "quota_recovery" }).id;
          store.bindQuotaRecovery(quotaRecoveryId, commandId);
        }
        if (claim) {
          this.consumeAccountClaim(claim, bee.id);
        } else if (reservationId) store.bindAccountAdmission(reservationId, bee.id);
      });
      const action: SwapAccountResult["action"] = live ? "stop_then_revive" : "rebind_only";
      this.log(`bee.swapAccount bee=${bee.id} from=${from ?? "-"} to=${target.id} by=${by} action=${action} rekeyed=${rekeyed} transcript=${transcript}${commandId != null ? ` stop=${commandId}` : ""}`);
      return { beeId: bee.id, from, to: target.id, action, commandId, rekeyed, transcript,
        ...(allocation ? { allocation } : {}), ...(claim ? { allocationClaimId: claim.id } : {}) };
    };
    return commit ? commit(apply) : apply();
  }

  private carryCodexTranscript(bee: BeeRow, target: AccountRow): SwapAccountResult["transcript"] {
    const sessionId = bee.providerSessionId ?? bee.forkSeed;
    if (!sessionId) return "none";
    if (!bee.providerSessionId) throw new RpcError("transcript_unavailable", `bee ${bee.name}: Codex fork must start before its account can be swapped`);
    try {
      const spec = this.resolveSpawnSpec(bee.id);
      const home = spec.env?.CODEX_HOME ?? join(homedir(), ".codex");
      const carried = codexSwapHistoryPath(home, bee.id, sessionId);
      const operation = this.mustStore().threadOperationForSuccessor(bee.id);
      const path = existsSync(carried) ? carried
        : operation?.successorProviderSessionId === sessionId ? operation.sessionPath
        : codexHistoryPath(home, sessionId);
      const source = pinThreadHistory(path, sessionId);
      const destination = codexSwapHistoryPath(target.homePath, bee.id, sessionId);
      const result = carryCodexHistory(source, target.homePath, destination, sessionId);
      this.log(`bee.swapAccount.transcript bee=${bee.id} seed=${sessionId} from=${source.path} to=${destination} bytes=${source.bytes} method=hardlink`);
      return result;
    } catch (error) {
      throw new RpcError("transcript_unavailable", `bee ${bee.name}: Codex conversation ${sessionId} cannot be carried to ${target.id}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  /**
   * Claude resolves `--resume <id>` inside its config dir ONLY: a swap that
   * rekeys the session (`--resume <seed> --fork-session` in the destination
   * home) fails on its first turn — `result error_during_execution`,
   * "No conversation found with session ID" — when the transcript lives in
   * the source home, and every later wake repeats the same crash (field
   * finding 2026-09-02: three of three cross-account swaps). So the
   * transcript is carried over first: `projects/<cwd-key>/<seed>.jsonl` plus
   * its sibling `<seed>/` dir (sub-agent transcripts, tool results), copied
   * into the same project key under the destination home. Idempotent — an
   * already-present destination is left alone (never overwritten). The seed
   * is the bee's current session id, or its pending fork seed when a prior
   * rekey has not been consumed yet (a stopped bee swapped twice).
   */
  private carryClaudeTranscript(bee: BeeRow, from: string | null, target: AccountRow): SwapAccountResult["transcript"] {
    const recovered = bee.providerSessionId || bee.forkSeed ? null : this.recoverClaudeSessionId(bee);
    const seed = bee.providerSessionId ?? bee.forkSeed ?? recovered?.sessionId;
    if (!seed) {
      if (!this.beeHasRun(bee)) return "none";
      throw new RpcError(
        "transcript_unavailable",
        `bee ${bee.name}: no recorded Claude conversation can be carried to ${target.id} (no session id in the store and none in the bee's session log); swapping would resume nothing`,
      );
    }
    const key = homeEnvFor("claude");
    const boundHome = key ? bee.env[key] : undefined;
    const sourceHome = boundHome ?? (from ? this.mustStore().getAccount(from)?.homePath : undefined) ?? join(homedir(), ".claude");
    const projectKey = claudeProjectKey(bee.cwd);
    const destDir = join(target.homePath, "projects", projectKey);
    const destFile = join(destDir, `${seed}.jsonl`);
    const source = existsSync(destFile) ? null : findClaudeTranscript(sourceHome, projectKey, seed);
    if (!existsSync(destFile) && !source) {
      throw new RpcError(
        "transcript_unavailable",
        `bee ${bee.name}: conversation ${seed} was not found under ${sourceHome} (projects/${projectKey}); swapping to ${target.id} would resume nothing`,
      );
    }
    if (recovered) {
      this.mustStore().recordProviderSessionId(bee.id, recovered.sessionId);
      this.log(`bee.swapAccount.session_recovered bee=${bee.id} id=${recovered.sessionId} from=${recovered.path}`);
    }
    if (!source) return "present";
    mkdirSync(destDir, { recursive: true });
    copyFileSync(source.file, destFile);
    if (source.dir && !existsSync(join(destDir, seed))) cpSync(source.dir, join(destDir, seed), { recursive: true });
    this.log(`bee.swapAccount.transcript bee=${bee.id} seed=${seed} from=${source.file} to=${destFile}${source.dir ? " +dir" : ""}`);
    return "copied";
  }

  /**
   * The last `system/init` session id in the bee's own Honeybee session log:
   * every Claude generation echoes its id there, so a bee whose store row lost
   * it (HON-22: seven generations, `providerSessionId` null) still names its
   * conversation unambiguously. Only this bee's log is read; never a project
   * directory listing.
   */
  private recoverClaudeSessionId(bee: BeeRow): { sessionId: string; path: string } | null {
    const path = this.ownedSessionLogPath(bee.sessionLogPath) ?? this.canonicalSessionLogPath(bee.id);
    if (!existsSync(path)) return null;
    let sessionId: string | null = null;
    for (const line of readFileSync(path, "utf8").split("\n")) {
      if (!line.includes('"init"')) continue;
      for (const signal of parseClaudeLine(line)) if (signal.kind === "booted" && signal.sessionId) sessionId = signal.sessionId;
    }
    return sessionId ? { sessionId, path } : null;
  }

  /** Every bee row carries a generation-1 runtime from creation, so "has run" means the harness wrote to its session log. */
  private beeHasRun(bee: BeeRow): boolean {
    const path = this.ownedSessionLogPath(bee.sessionLogPath) ?? this.canonicalSessionLogPath(bee.id);
    try { return statSync(path).size > 0; } catch { return false; }
  }

  /** Observed subscription usage lands on the account the generation ran with. */
  private applyUsageObservation(ev: UsageEvidenceLike): void {
    const bee = this.mustStore().getBee(ev.beeId);
    if (!bee?.account || !this.accounts) return;
    const account = this.accounts.accountForGeneration(bee, ev.generation);
    if (account) this.accounts.observeLimits(account, ev);
  }

  /**
   * Account policy over adapter flag evidence (spec 08 "auth_needed ↔ Log in"
   * + "Automatic rotation on exhaustion"):
   *  - auth_needed set → accounts.status = auth_needed (bee flag already set
   *    by the loop); auth_needed clear (authenticated turn) → status ok.
   *  - resource_blocked set with a rate-limit cause → exhaustion evidence on
   *    the account, then ONE rotation attempt for this (bee, generation):
   *    selection for the harness excluding the current account (and recently
   *    exhausted ones); a candidate → swapAccount; none → the bee stays
   *    flagged and visible. Per-bee opt-out: tag/arg `autoswap=false`.
   *  - resource_blocked clear (turn served / allowed again) → exhaustion cleared.
   */
  private applyAccountPolicy(ev: FlagEvidenceLike): void {
    const store = this.mustStore();
    const accounts = this.accounts;
    if (!accounts) return;
    const bee = store.getBee(ev.beeId);
    if (!bee || !bee.account) return;
    const account = accounts.accountForGeneration(bee, ev.generation);
    if (!account) return;
    if (ev.flag === "auth_needed") {
      // One bee's turn cannot overrule the credential authority: a session can
      // still authenticate on an old access token after the login itself died.
      // The authority keeps the account's status; the cut-off turn is still
      // recorded so the authority's recovery resumes it.
      const authorityInDoubt = accounts.centralCredentialInDoubt(account);
      if (ev.action === "set") {
        // Delayed-error preservation (HIVE-2): a still-valid on-disk Claude
        // credential means a newer session (or the daemon) already recovered
        // this account, so THIS auth_needed is likely a delayed 401 from an
        // older session. Don't clobber the fresh credential to auth_needed;
        // let the coordinated recovery probe be the arbiter — if the token is
        // truly dead server-side, that probe's 401 sets auth_needed.
        const preserve = account.harness === "claude"
          && account.status !== "auth_needed"
          && accounts.claudeCredentialFresh(account);
        if (authorityInDoubt) {
          this.log(`account.auth_needed_owned account=${account.id} bee=${bee.id} gen=${ev.generation} by=central_authority`);
        } else if (preserve) {
          this.log(`account.auth_needed_deferred account=${account.id} bee=${bee.id} gen=${ev.generation} reason=fresh_credential`);
        } else if (account.status !== "paused" && store.setAccountStatus(account.id, "auth_needed", `bee ${bee.id}: ${ev.detail.slice(0, 200)}`).applied) {
          this.log(`account.auth_needed account=${account.id} bee=${bee.id} gen=${ev.generation}`);
        }
        if (accounts.isNative(account) && !authorityInDoubt && !preserve) {
          accounts.noteNativeAuthNeeded(account.id, { runtimeAuthFailed: true });
        }
        // Coordinated per-account recovery: re-check newer credentials,
        // refresh through the daemon's own refresher (no longer deferred to a
        // session that has itself failed auth), and request login only when
        // that refresh is rejected or absent.
        this.authResume?.interrupted(ev);
        if (account.harness === "claude" && !authorityInDoubt) accounts.scheduleClaudeRecovery(account.id);
      } else {
        store.quotaTurnSucceeded(bee.id, ev.generation);
        this.authResume?.turnSucceeded(bee.id);
        if (accounts.isNative(account) && !authorityInDoubt) {
          accounts.noteNativeAuthConfirmed(account.id, account.status === "auth_needed");
        }
        if (account.status === "auth_needed" && !authorityInDoubt) {
          store.setAccountStatus(account.id, "ok", `bee ${bee.id}: ${ev.detail.slice(0, 200)}`);
          this.log(`account.auth_ok account=${account.id} bee=${bee.id} gen=${ev.generation}`);
          this.credentialValidatedQuietly(account.id, "limits_probe");
        }
      }
      return;
    }
    if (ev.flag !== "resource_blocked") return;
    if (isThreadWriterLockedDetail(ev.detail)) return;
    if (ev.action === "clear") {
      if (account.exhaustedAt != null) store.recordAccountExhaustion(account.id, null);
      return;
    }
    if (ev.quota === undefined && !isRateLimitCause(ev.detail)) return;
    // Exhaustion evidence on the account (rotation cool-off). Debounced: a
    // provider re-reports the wall on every call; one stamp a minute is plenty.
    const now = Date.now();
    if (account.exhaustedAt == null || now - account.exhaustedAt > 60_000) store.recordAccountExhaustion(account.id, now);
    if (ev.quota) {
      this.quotaRecovery?.reconcile();
      return;
    }
    if (this.isAgyAgent(bee.agent)) {
      this.log(`account.rotate bee=${bee.id} account=${account.id} skipped=agy_explicit_only`);
      return;
    }
    if (autoswapDisabled(bee)) {
      this.log(`account.rotate bee=${bee.id} account=${account.id} skipped=autoswap_disabled`);
      return;
    }
    // Bounded: one attempt per exhaustion event (= per generation; a swap mints the next).
    const rt = store.currentRuntime(bee.id);
    const generation = rt?.generation ?? ev.generation;
    if (this.rotatedGenerations.get(bee.id) === generation) return;
    this.rotatedGenerations.set(bee.id, generation);
    if (accounts.allocationMode() === "active") {
      // The resource-blocked flag remains the durable waiting signal. A
      // fleet observation must arrive on an owner-routed explicit auto-swap;
      // a local tick cannot infer that unknown remote activity is empty.
      this.log(`account.rotate bee=${bee.id} account=${account.id} waiting=allocation_owner_required`);
      return;
    }
    const pick = accounts.admitNewWork(bee.agent, {
      operation: "swap", requestKey: `quota:${bee.id}:${generation}`, beeId: bee.id,
      sourceAccount: account.id, reconcileAfterGeneration: generation,
      excludeAccountIds: new Set([account.id]), excludeRecentlyExhausted: true, model: this.modelOfBee(bee),
    });
    if (!pick.ok) {
      this.log(`account.rotate bee=${bee.id} account=${account.id} skipped=no_candidate (${pick.message})`);
      return;
    }
    try {
      const recovery = store.listQuotaRecoveries(bee.id).find(row => row.sourceGeneration === generation && row.state === "waiting"
        && row.messageIds.length === (ev.turn?.messageIds.length ?? 0) && row.messageIds.every(id => ev.turn?.messageIds.includes(id)));
      const res = this.performSwap(bee, pick.account, "rotation", pick.receipt, pick.reservation?.id, undefined, recovery?.id);
      this.log(`account.rotate bee=${bee.id} from=${account.id} to=${pick.account.id} action=${res.action} reason=${JSON.stringify(pick.reason)}`);
    } catch (err) {
      if (pick.reservation) store.releaseAccountAdmission(pick.reservation.id);
      this.log(`account.rotate bee=${bee.id} from=${account.id} to=${pick.account.id} failed=${err instanceof Error ? err.message : String(err)}`);
    }
  }

  private sourceQuotaRecoveryParam(params: Record<string, unknown>): { observedAt: number; window: "five_hour" | "weekly" | "other"; resetsAt: number | null; usedPercentAtObservation: number | null; usedPercentObservedAt: number | null } | undefined {
    const value = params.sourceQuotaRecovery;
    if (value === undefined) return undefined;
    if (!value || typeof value !== "object") throw new RpcError("invalid_request", "invalid sourceQuotaRecovery");
    const source = value as Record<string, unknown>;
    if (typeof source.observedAt !== "number" || !Number.isFinite(source.observedAt) || source.observedAt <= 0 || source.observedAt > Date.now()
      || source.window !== "five_hour" && source.window !== "weekly" && source.window !== "other"
      || source.resetsAt !== null && (typeof source.resetsAt !== "number" || !Number.isFinite(source.resetsAt))) throw new RpcError("invalid_request", "invalid sourceQuotaRecovery");
    const used = source.usedPercentAtObservation;
    if (used !== undefined && used !== null && (typeof used !== "number" || !Number.isFinite(used) || used < 0)) throw new RpcError("invalid_request", "invalid source quota usage");
    const observed = source.usedPercentObservedAt;
    if (observed !== undefined && observed !== null && (typeof observed !== "number" || !Number.isFinite(observed) || observed <= 0 || observed > Date.now())) throw new RpcError("invalid_request", "invalid source quota observation time");
    return { observedAt: source.observedAt, window: source.window, resetsAt: source.resetsAt, usedPercentAtObservation: typeof used === "number" ? used : null, usedPercentObservedAt: typeof observed === "number" ? observed : null };
  }

  private quotaRetryAt(beeId: string, hint: number | null = null): number | null {
    const store = this.mustStore();
    const bee = store.getBee(beeId);
    if (!bee) return null;
    const now = Date.now();
    const times: number[] = hint !== null && hint > now ? [hint] : [];
    for (const account of store.listAccounts({ harness: bee.agent })) {
      if (account.status !== "ok" || !this.mustAccounts().readiness(account).ready) continue;
      if (this.mustAccounts().allocationMode() === "active" && account.id !== bee.account) continue;
      const limits = store.getAccountLimits(account.id);
      if (limits?.readable) {
        for (const [pct, reset] of [[limits.fiveHourPct, limits.fiveHourResetsAt], [limits.weeklyPct, limits.weeklyResetsAt], ...(isFableModel(this.modelOfBee(bee)) ? [[limits.fableWeeklyPct, limits.fableResetsAt]] : [])]) {
          if (pct !== null && pct !== undefined && pct >= 90 && reset !== null && reset !== undefined && reset > now) times.push(reset);
        }
      }
      if (account.exhaustedAt !== null) {
        for (const recovery of store.listQuotaRecoveries()) {
          if (recovery.sourceAccount !== account.id) continue;
          for (const reset of Object.values(recovery.resetHints)) if (reset !== undefined && reset > now) times.push(reset);
        }
      }
    }
    return times.length ? Math.min(...times) : null;
  }

  private admitProviderTurn(beeId: string, generation: number): boolean {
    const store = this.mustStore();
    const bee = store.getBee(beeId);
    if (bee && this.isAgyAgent(bee.agent) && !bee.account) {
      this.flagUnboundAgy(bee, `delivery gen=${generation}`);
      if (!store.hasPendingStopCommand(beeId, generation)) {
        store.enqueueCommand("stop", beeId, { cause: "stopped_by_system", reason: "agy_account_required" });
        this.log(`runtime.stop bee=${beeId} gen=${generation} reason=agy_account_required — a live agy runtime with no agy account gets no turns`);
      }
      return false;
    }
    if (bee && this.isAgyAgent(bee.agent)) {
      const held = store.heldRateLimitedTurn(beeId);
      if (held) {
        store.cancelQuotaRecovery(held.id, HELD_TURN_SUPERSEDED);
        this.log(`turn.held_superseded bee=${beeId} recovery=${held.id} messages=${held.messageIds.join(",") || "-"}`);
      }
      return true;
    }
    if (!bee?.account || bee.activeMoveId || bee.activeHandoffId || !this.accounts || autoswapDisabled(bee) || bee.agent !== "claude" && bee.agent !== "codex") return true;
    const recoveries = store.listQuotaRecoveries(beeId);
    const pending = recoveries.find(row => (row.state === "waiting" || row.state === "rotating") && store.quotaRecoveryValid(row));
    if (pending) {
      if (pending.trigger !== "proactive") return pending.state === "waiting" || pending.continuationKind !== null;
      if (pending.state !== "waiting") return false;
      if (this.accounts.proactiveOwnerWaitExpired(pending.createdAt)) {
        store.cancelQuotaRecovery(pending.id, "owner_unavailable");
        return true;
      }
      if (!this.accounts.proactiveAdmissionEnabled()) {
        store.cancelQuotaRecovery(pending.id, "proactive_admission_disabled");
        return true;
      }
      const limits = store.getAccountLimits(bee.account);
      if (!limits || limits.fetchedAt <= pending.admission!.fetchedAt) return false;
      const comparison = this.accounts.proactiveTargets(bee.agent, bee.account, this.modelOfBee(bee), beeId);
      if (comparison.uncertain) return false;
      const restored = this.accounts.turnHeadroom(bee.account, this.modelOfBee(bee), beeId, 2).status === "eligible";
      if (!restored && comparison.accountIds.size > 0) return false;
      store.cancelQuotaRecovery(pending.id, restored ? "completion_headroom_restored" : "relative_headroom_unavailable");
      return true;
    }
    if (!this.accounts.proactiveAdmissionEnabled()) return true;
    const accepted = recoveries.some(row => row.state === "resumed" && row.successorGeneration === generation);
    if (accepted && !store.hasDeliveredMail(beeId, generation)) return true;
    const headroom = this.accounts.turnHeadroom(bee.account, this.modelOfBee(bee), beeId);
    if (headroom.status !== "protected") return true;
    const comparison = this.accounts.proactiveTargets(bee.agent, bee.account, this.modelOfBee(bee), beeId);
    if (!comparison.uncertain && comparison.accountIds.size === 0) return true;
    const fetchedAt = store.getAccountLimits(bee.account)!.fetchedAt;
    const recovery = store.requireCompletionHeadroom(beeId, generation, { fetchedAt, maxProjectedPercent: headroom.maxProjectedPercent!, candidateAccountIds: comparison.uncertain ? null : [...comparison.accountIds].sort() }, headroom.retryAt);
    if (!recovery) return true;
    if (this.accounts.allocationMode() === "active") store.waitQuotaRecovery(recovery.id, headroom.retryAt, "allocation_owner_required");
    this.quotaRecovery?.reconcile();
    return false;
  }

  private parkAgyHeldTurn(row: import("../../core/src/index.ts").QuotaRecoveryRow): void {
    this.mustStore().waitQuotaRecovery(row.id, null, AGY_HELD_TURN_REASON);
  }

  private async recoverQuota(id: string): Promise<void> {
    const store = this.mustStore();
    const accounts = this.mustAccounts();
    let row = store.getQuotaRecovery(id);
    if (!row || row.state !== "waiting" || !store.quotaRecoveryValid(row)) return;
    let bee = store.getBee(row.beeId)!;
    if (this.isAgyAgent(bee.agent)) {
      this.parkAgyHeldTurn(row);
      return;
    }
    if (row.trigger === "proactive" && accounts.proactiveOwnerWaitExpired(row.createdAt)) {
      store.cancelQuotaRecovery(id, "owner_unavailable");
      this.requestTick();
      return;
    }
    if (row.trigger === "proactive" && !accounts.proactiveAdmissionEnabled()) {
      store.cancelQuotaRecovery(id, "proactive_admission_disabled");
      this.requestTick();
      return;
    }
    if (autoswapDisabled(bee)) {
      if (row.reason !== "autoswap_disabled") this.log(`account.rotate bee=${bee.id} account=${bee.account} skipped=autoswap_disabled`);
      store.waitQuotaRecovery(id, null, "autoswap_disabled");
      return;
    }
    if (accounts.allocationMode() === "active") {
      store.waitQuotaRecovery(id, row.retryAt !== null && row.retryAt > Date.now() ? row.retryAt : null, row.reason === "account_wait" && row.reasonDetail !== undefined || row.reason === "account_unavailable" ? row.reason : "allocation_owner_required", row.reasonDetail ?? null);
      try {
        const refreshed = await accounts.ensureFreshAdmissionLimits(bee.agent, { proactiveRefresh: row.trigger === "proactive", onlyAccountIds: row.trigger === "proactive" ? undefined : bee.account ? new Set([bee.account]) : undefined, model: this.modelOfBee(bee), minimumObservedAt: row.createdAt, quotaResetAt: row.quota?.resetsAt ?? row.resetHints.other ?? undefined }, true);
        if (!this.stopping) {
          store.observeQuotaRecoveryLimits(id, isFableModel(this.modelOfBee(bee)));
          if (row.trigger === "proactive" && bee.account) {
            const comparison = accounts.proactiveTargets(bee.agent, bee.account, this.modelOfBee(bee), bee.id);
            store.setProactiveCandidates(id, comparison.uncertain ? null : [...comparison.accountIds]);
            if (comparison.uncertain && !refreshed) return;
            if (comparison.uncertain || comparison.accountIds.size === 0) store.cancelQuotaRecovery(id, comparison.uncertain ? "relative_refresh_unavailable" : "relative_headroom_unavailable");
            this.requestTick();
          }
        }
      } catch (error) {
        this.log(`quota.probe recovery=${id} failed=${error instanceof Error ? error.message : String(error)}`);
        if (row.trigger === "proactive") { store.cancelQuotaRecovery(id, "relative_refresh_unavailable"); this.requestTick(); }
      }
      return;
    }
    try {
      const refreshed = await accounts.ensureFreshAdmissionLimits(bee.agent, { proactiveRefresh: row.trigger === "proactive", model: this.modelOfBee(bee), minimumObservedAt: row.createdAt, quotaResetAt: row.quota?.resetsAt ?? row.resetHints.other ?? undefined }, true);
      if (this.stopping) return;
      store.observeQuotaRecoveryLimits(id, isFableModel(this.modelOfBee(bee)));
      row = store.getQuotaRecovery(id);
      if (!row || row.state !== "waiting" || !store.quotaRecoveryValid(row)) return;
      bee = store.getBee(row.beeId)!;
      if (autoswapDisabled(bee) || accounts.allocationMode() === "active") return;
      if (row.trigger === "proactive" && bee.account && (store.getAccountLimits(bee.account)?.fetchedAt ?? 0) > row.admission!.fetchedAt
        && accounts.turnHeadroom(bee.account, this.modelOfBee(bee), bee.id, 2).status === "eligible") {
        store.cancelQuotaRecovery(id, "completion_headroom_restored");
        this.requestTick();
        return;
      }
      const comparison = row.admission ? accounts.proactiveTargets(bee.agent, row.sourceAccount!, this.modelOfBee(bee), bee.id) : undefined;
      if (comparison) store.setProactiveCandidates(id, comparison.uncertain ? null : [...comparison.accountIds]);
      if (comparison?.uncertain) {
        if (!refreshed) return;
        store.cancelQuotaRecovery(id, "relative_refresh_unavailable");
        this.requestTick();
        return;
      }
      const targets = comparison?.accountIds;
      if (targets?.size === 0 && row.trigger === "proactive") {
        store.cancelQuotaRecovery(id, "relative_headroom_unavailable");
        this.requestTick();
        return;
      }
      if (targets?.size === 0) {
        const detail = accounts.recoveryWaitDetail(bee.agent);
        store.waitQuotaRecovery(id, this.quotaRetryAt(bee.id, row.retryAt), detail === null ? "account_wait" : "account_unavailable", detail);
        return;
      }
      const result = this.rpcSwapAccount({ beeId: bee.id, account: "auto", quotaRecoveryId: id, ...(targets ? { onlyAccountIds: [...targets] } : {}), idempotencyKey: `quota:${id}:${row.attempt}` });
      this.log(`quota.rotate recovery=${id} to=${result.to}`);
      this.requestTick();
    } catch (error) {
      row = store.getQuotaRecovery(id);
      if (!row || row.state !== "waiting") return;
      if (row.trigger === "proactive") {
        store.cancelQuotaRecovery(id, error instanceof RpcError ? "relative_swap_refused" : "relative_refresh_unavailable");
        this.requestTick();
        return;
      }
      const data = error instanceof RpcError ? error.details : undefined;
      const allocation = data?.allocation as { retryAt?: number | null } | undefined;
      const retry = typeof data?.retryAt === "number" ? data.retryAt : allocation?.retryAt ?? null;
      const code = error instanceof RpcError || error instanceof LeaseRefusal ? error.code : null;
      const detail = code === "credential_login_required" || code === "account_auth_needed" || code === "account_credential_missing" || code === "account_credential_invalid" || code === "account_credential_expired" || code === "credential_file_damaged"
        ? "credential_login_required" : code === "account_paused" ? "paused" : code === "account_lease_revoked" || code === "lease_unavailable" || code === "lease_unsupported"
          ? "lease_needs_operator" : code === "account_wait" ? null : code === "account_unavailable" ? accounts.recoveryWaitDetail(bee.agent) : "unavailable";
      store.waitQuotaRecovery(id, this.quotaRetryAt(row.beeId, retry), detail === null ? "account_wait" : "account_unavailable", detail);
      this.log(`account.rotate bee=${row.beeId} account=${row.sourceAccount} skipped=${error instanceof RpcError && ["account_wait", "account_unavailable", "account_auth_needed"].includes(error.code) ? "no_candidate" : "swap_refused"} recovery=${id} (${error instanceof Error ? error.message : String(error)})`);
    }
  }

  private enforceWeeklyCeilings(core: DaemonCore, runtimeBees: ReadonlySet<string>, sweepDue: boolean): void {
    const store = this.store;
    if (!store || !this.accounts) return;
    this.sendWeeklyCeilingNotes(sweepDue ? null : runtimeBees);
    if (!sweepDue) return;
    const now = Date.now();
    if (now - this.lastWeeklyCeilingSweepAt < WEEKLY_CEILING_SWEEP_MS) { core.schedule(WEEKLY_CEILING_KEY, this.lastWeeklyCeilingSweepAt + WEEKLY_CEILING_SWEEP_MS); return; }
    this.lastWeeklyCeilingSweepAt = now;
    core.schedule(WEEKLY_CEILING_KEY, now + WEEKLY_CEILING_SWEEP_MS);
    for (const account of store.listAccounts()) {
      if (this.accounts.weeklyCeilingBreaches(account).length === 0) continue;
      for (const bee of store.beesOnAccount(account.id)) {
        if (bee.lifecycle !== "active" || bee.activeMoveId != null || bee.activeHandoffId != null) continue;
        if (store.currentRuntime(bee.id)?.state !== "idle") continue;
        this.moveOffWeeklyCeiling(bee, account);
      }
    }
  }

  private moveOffWeeklyCeiling(bee: BeeRow, account: AccountRow): boolean {
    const accounts = this.accounts;
    if (!accounts || account.weeklyCeiling == null) return false;
    const model = this.modelOfBee(bee);
    const breach = accounts.weeklyCeilingBreach(account, model);
    if (!breach) return false;
    const now = Date.now();
    const previous = this.weeklyCeilingMoves.get(bee.id);
    if (previous?.account === account.id && now - previous.at < WEEKLY_CEILING_RETRY_MS) return false;
    this.weeklyCeilingMoves.set(bee.id, { account: account.id, at: now });
    const why = describeWeeklyCeilingBreach(account.id, breach);
    if (this.isAgyAgent(bee.agent)) {
      this.log(`account.ceiling bee=${bee.id} account=${account.id} skipped=agy_explicit_only — ${why}`);
      return false;
    }
    if (autoswapDisabled(bee)) {
      this.log(`account.ceiling bee=${bee.id} account=${account.id} skipped=autoswap_disabled — ${why}`);
      return false;
    }
    const pick = accounts.pick(bee.agent, { excludeAccountIds: new Set([account.id]), model });
    if (!pick.ok) {
      this.log(`account.ceiling bee=${bee.id} account=${account.id} skipped=no_candidate (${pick.message}) — ${why}`);
      return false;
    }
    const generation = this.mustStore().currentRuntime(bee.id)?.generation ?? 0;
    try {
      const res = this.performSwap(bee, pick.account, "ceiling");
      this.log(`account.ceiling bee=${bee.id} from=${account.id} to=${pick.account.id} action=${res.action} — ${why}`);
      if (res.action === "stop_then_revive") {
        this.weeklyCeilingNotes.set(bee.id, { afterGeneration: generation, body: weeklyCeilingMoveNote(account.id, pick.account.id, why) });
      }
      return true;
    } catch (err) {
      this.log(`account.ceiling bee=${bee.id} from=${account.id} to=${pick.account.id} failed=${err instanceof Error ? err.message : String(err)}`);
      return false;
    }
  }

  private sendWeeklyCeilingNotes(only: ReadonlySet<string> | null): void {
    const store = this.mustStore();
    for (const [beeId, note] of this.weeklyCeilingNotes) {
      if (only !== null && !only.has(beeId)) continue;
      const runtime = store.currentRuntime(beeId);
      if (!store.getBee(beeId)) {
        this.weeklyCeilingNotes.delete(beeId);
        continue;
      }
      if (!runtime || runtime.generation <= note.afterGeneration || runtime.state === "stopped") continue;
      this.weeklyCeilingNotes.delete(beeId);
      store.send(beeId, note.body, { sender: "hive", senderKind: "automation" });
    }
  }

  /** The bee's effective model (its args over the agent defaults), for the Fable tier. */
  private modelOfBee(bee: BeeRow): string | undefined {
    const spec = this.cfg.agents[bee.agent];
    const all = [...(spec?.defaultArgs ?? []), ...(bee.args ?? [])];
    let model: string | undefined;
    for (let i = 0; i < all.length; i += 1) {
      const a = all[i] as string;
      if (a === "--model" || a === "-m") model = all[i + 1];
      else if (a.startsWith("--model=")) model = a.slice("--model=".length);
    }
    return model;
  }

  // -------------------------------------------------------------------------
  // WP6a — templates, packages (spec 06 §1.4.1)
  // -------------------------------------------------------------------------

  private scopeParam(params: Record<string, unknown>): Scope | undefined {
    const scope = params.scope;
    if (scope === undefined || scope === null) return undefined;
    if (scope !== "personal" && scope !== "team" && scope !== "repo") {
      throw new RpcError("invalid_request", "scope must be personal|team|repo");
    }
    return scope;
  }

  private importOptions(params: Record<string, unknown>): { source: RowSource; scope?: Scope; label?: string } {
    const source = params.source;
    if (source !== undefined && typeof source !== "string") {
      throw new RpcError("invalid_request", "source must be a string when given");
    }
    return {
      source: source !== undefined && source.length > 0 ? (`package:${source.replace(/^package:/, "")}` as RowSource) : "package:rpc",
      scope: this.scopeParam(params),
      label: typeof params.label === "string" ? params.label : undefined,
    };
  }

  private requireTemplate(params: Record<string, unknown>) {
    const store = this.mustStore();
    const id = this.param(params, "id");
    const template = store.getTemplate(id);
    if (!template) throw new RpcError("template_not_found", `template not found: ${id}`);
    return template;
  }

  private rpcTemplateList(params: Record<string, unknown>): TemplateListResult {
    const scope = this.scopeParam(params);
    return { templates: this.mustStore().listTemplates(scope ? { scope } : {}) };
  }

  private rpcTemplatePut(params: Record<string, unknown>): TemplatePutResult {
    const store = this.mustStore();
    const res = store.putTemplate({
      id: typeof params.id === "string" && params.id.length > 0 ? params.id : undefined,
      fields: params.fields,
      defaultSource: "api",
    });
    return { template: res.template, outcome: res.outcome };
  }

  private rpcImportLocalConfig(params: Record<string, unknown>): ImportLocalConfigResult {
    const store = this.mustStore();
    // The local package source dir: ~/.hive by default (spec 06 §1.4.1 — the
    // OLD store layout is the human-editable form). Tests always pass `dir`.
    const dir = typeof params.dir === "string" && params.dir.length > 0 ? params.dir : join(homedir(), ".hive");
    return importLocalConfig(store, dir, { scope: this.scopeParam(params) });
  }
}

export function readVersionStamp(path: string, stamps: string[]): string | null {
  if (stamps.length === 0) return null;
  try {
    const line = readFileSync(join(dirname(realpathSync(path)), stamps[0]!), "utf8").split("\n").map((l) => l.trim()).find((l) => l.length > 0);
    return line?.match(/^[0-9A-Za-z][0-9A-Za-z.+_-]{0,63}/u)?.[0] ?? null;
  } catch {
    return null;
  }
}

/**
 * Locate a claude transcript in a config dir: the exact project key first,
 * then any project dir (the key derivation drifted across CLI versions —
 * realpath vs raw path — and a conversation is only ever one file).
 */
function findClaudeTranscript(home: string, projectKey: string, seed: string): { file: string; dir: string | null } | null {
  const projects = join(home, "projects");
  const candidates = [join(projects, projectKey)];
  if (existsSync(projects)) {
    try {
      for (const name of readdirSync(projects)) {
        const dir = join(projects, name);
        if (dir !== candidates[0]) candidates.push(dir);
      }
    } catch {
      // unreadable projects dir — the exact candidate still gets its chance
    }
  }
  for (const dir of candidates) {
    const file = join(dir, `${seed}.jsonl`);
    if (!existsSync(file)) continue;
    const sibling = join(dir, seed);
    return { file, dir: existsSync(sibling) ? sibling : null };
  }
  return null;
}
