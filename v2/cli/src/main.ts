import { serviceDirectory } from "../../core/src/servicePaths.ts";
import { resolveNodePin, persistNodePin, nodePinEnv, checkDaemonNode, readNodeRepair, readNodeProbeFailure } from "../../core/src/nodeRuntime.ts";
import { BUILD_IDENTITY, ROSTER_READ_CAPABILITY, ROSTER_REFS_LIMIT_CAPABILITY, TRANSCRIPT_SEGMENTS_MAX_ROWS } from "../../daemon/src/protocol.ts";
import { pidAlive, readLiveEndpointRecord, samePath } from "../../daemon/src/endpointRecord.ts";
import { assertServiceOwned, isNodeDataDir, refuseNodeDaemon, resolveServiceScope, ServiceScopeError, type ServiceScope } from "./serviceScope.ts";
/**
 * The thin v2 CLI (spec 04 "CLI"). Ships inside the existing `hive` binary as
 * `hive <verb>` (src/cli.ts routes here) and as a standalone bin for tests.
 *
 * - Mutations and watch go through RPC ONLY.
 * - Reads fall back to the read-only store when the daemon is down; that
 *   output is clearly labeled stale (human: a STALE banner line on stderr and
 *   a `stale:` prefix column; json: `"stale": true`).
 * - `send --wait` (Q3 resolution): send returns the command/message ids
 *   immediately by default; --wait blocks until the delivery mark.
 * - `daemon install|start|stop|restart|status` wraps the platform service layer.
 */
import { randomUUID } from "node:crypto";
import { execFile, spawnSync } from "node:child_process";
import { homedir } from "node:os";
import { createInterface } from "node:readline";
import { closeSync, existsSync, openSync, readSync, statSync, fsyncSync, unlinkSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { describeStartFloor } from "../../core/src/startFloor.ts";
import { patchRetentionConfig, patchStartFloorConfig, readRetentionConfig, readStartFloorConfig, RETENTION_CONFIG_KEYS, START_FLOOR_CONFIG_KEYS, type ResolvedNodeConfig } from "../../daemon/src/config.ts";
import {
  createServiceManager,
  explicitServiceEntry,
  type ExecRunner,
  type ServiceManager,
} from "../../daemon/src/service.ts";
import { adoptExternalCurrent, runtimeRootOf, type AdoptedRuntime } from "../../daemon/src/runtimeUpdate.ts";
import { readFileSync, readlinkSync, realpathSync, writeFileSync } from "node:fs";
import {
  RpcError,
  LEASE_FENCE_FIELDS,
  type AccountAddResult,
  type AccountImportResult,
  type AccountConfigImportResult,
  type AccountConfigPreviewResult,
  type AccountBackfillResult,
  type AccountCaptureResult,
  type AccountLeaseInstallResult,
  type AccountLeaseRemoveResult,
  type AccountCredentialsRestoredResult,
  type AccountInterruptionsResult,
  type AccountGetResult,
  type AccountImportRegistryResult,
  type AccountLimitsResult,
  type AccountResetLimitsResult,
  type AccountListResult,
  type AccountLoginGetResult,
  type AccountLoginStartResult,
  type AccountLoginSubmitResult,
  type AccountLoginCancelResult,
  type LoginFlowRow,
  type AccountRemoveResult,
  type AccountUpdateResult,
  type AccountPinClearResult,
  type AccountPinListResult,
  type AccountPinSetResult,
  type AccountVerifyResult,
  type SwapAccountResult,
  type ChildrenResult,
  type ForkResult,
  type BeeHandoffResult,
  type BeeHandoffGetResult,
  type ActionCancelResult,
  type ActionClaimResult,
  type ActionDefinitionsResult,
  type ActionEnqueueResult,
  type ActionGetResult,
  type ActionListResult,
  type ActionQueueControlResult,
  type ActionReorderResult,
  type ActionReportResult,
  type ActionRetryResult,
  type ActionCompleteResult,
  type ActionView,
  type HealthResult,
  type HealthResponse,
  type StartingHealthResult,
  describeStartingBoot,
  isStartingHealth,
  type NodeHarnessesResult,
  type InterruptResult,
  type ListResult,
  type MailboxResult,
  type CommandsResult,
  type BeeMoveResult,
  type CellCaptureResult,
  type CellExecResult,
  type CellRemoveResult,
  type CellRetainedRemoveResult,
  type CellKeepRemoveResult,
  type CellWorkRewriteResult,
  type CellWorkVerifyAllResult,
  type CellWorkVerifyResult,
  type CellEvictResult,
  type CellParkResult,
  type TranscriptSegmentsResult,
  type CellDiskStatus,
  type CellGcItem,
  type CellGcProgress,
  type CellGcResult,
  type QuestionAnswerResult,
  type QuestionAskResult,
  type QuestionListResult,
  type RenameResult,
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
  type SendRpcResult,
  type SnapshotResult,
  type SetArgsResult,
  type ReconfigureResult,
  type SpawnResult,
  type TagResult,
  type ImportLocalConfigResult,
  type TemplateDeleteResult,
  type TemplateExportResult,
  type TemplateGetResult,
  type TemplateImportResult,
  type TemplateListResult,
  type ChampionListResult,
  type ChampionGetResult,
  type ChampionPutResult,
  type ChampionStartResult,
  type ChampionArchiveResult,
  type ChampionDeleteResult,
  type ChampionFenceResult,
  type ChampionExportResult,
  type TemplatePutResult,
  type ViewResult,
  type WatchFrame,
} from "../../daemon/src/protocol.ts";
import { DaemonBusyError, DaemonDownError, HandoverStalledError, RpcClient, type ConnectOptions, type DaemonInstance } from "./client.ts";
import { assertInstanceMatchesDataDir, assertSameInstance, assertSocketMatchesDataDir, callerHelloFor, daemonTargetJson, resolveDaemonTarget, socketConfigured, type ResolvedDaemonTarget } from "./target.ts";
import type { ReadOnlyStore } from "./readonly.ts";
import { beeTaskList, isTaskStatus, isTaskTransitionAction, parseTaskListRef } from "../../core/src/tasks.ts";
import { filterMailbox, INBOX_AGENT, isInboxAgent, TASK_STATUSES, type AuditRow, type CommandRow, type DeliveryConfirmationResolution, type NodeCapacity, type TemplateRow, type ChampionRow } from "../../core/src/types.ts";
import { matchAccount } from "../../core/src/accountMatch.ts";
import { authRecoveryHint } from "../../core/src/accountRecipes.ts";
import { publicAuditRow, publicEnvRecords } from "../../core/src/envRedaction.ts";
import { hostname } from "node:os";
import type { AuditTailResult, DeployInfoResult, GatewayRegisterResult, RuntimeActivateResult, RuntimeInstallResult, RuntimeProbeResult, RuntimePruneResult, RuntimeStatusResult, RuntimeVersion, SkillsInstallResult } from "../../daemon/src/protocol.ts";
import { LAUNCHER_FILE_NAME, installLauncher, launcherPath } from "../../daemon/src/launcher.ts";
import { readSkillTreeFromDirectory } from "../../daemon/src/skills.ts";
import type { TranscriptTurnStream } from "../../adapters/src/transcript.ts";
import {
  agyArgGrammar,
  claudeArgGrammar,
  museArgGrammar,
  codexArgGrammar,
  composeArgv,
  parseArgUnits,
  type ArgGrammar,
} from "../../adapters/src/args.ts";
import { helpText } from "./help.ts";
import {
  auditLine,
  confirm,
  questionLine,
  registryLine,
  renderLoginFlow,
  renderAccountGet,
  renderAccountVerify,
  renderCredentialAuthority,
  renderAccountLimits,
  renderAccountList,
  renderBeeList,
  renderBeeView,
  renderCommands,
  renderHealth,
  namingHealthText,
  renderHere,
  renderMailbox,
  renderSealGet,
  renderUsageTable,
  renderWatchEvent,
  renderWatchSnapshot,
  sealLine,
  sessionLogBanner,
  taskLine,
  turnLines,
} from "./render.ts";
import { bold, cyan, dim, errorLine, red, staleBanner, tildify, yellow } from "./style.ts";
import { parseSince, renderSpawnTimes, summarizeSpawnTimes } from "./spawnTimes.ts";
import type { CellSpawnSpan, CellSpawnTimesResult } from "../../daemon/src/protocol.ts";

export interface CliIo {
  out(line: string): void;
  err(line: string): void;
}

const defaultIo: CliIo = {
  out: (line) => process.stdout.write(`${line}\n`),
  err: (line) => process.stderr.write(`${line}\n`),
};

interface Parsed {
  positional: string[];
  flags: Map<string, string | true>;
  tags: string[];
  /** `--arg <x>` (repeatable): per-bee spawn args. */
  args: string[];
  /** Other repeatable value flags (v6): --add, --remove, --option, --ref. */
  lists: Map<string, string[]>;
  /** Everything after a bare `--`, verbatim (bee set-args). Null when no `--` was given. */
  rest: string[] | null;
}

/** Repeatable value flags collected into `lists` (v6 verbs). */
const LIST_FLAGS = new Set(["--add", "--remove", "--option", "--ref", "--env", "--input", "--output", "--only-account"]);

const VALUE_FLAGS = new Set([
  "--descriptor",
  "--signature",
  "--offset",
  "--field",
  "--from",
  "--source-build",
  "--command-id",
  "--agent",
  "--cwd",
  "--title",
  "--tag",
  "--sender",
  "--sender-kind",
  "--urgency",
  "--timeout",
  "--lifecycle",
  "--bee",
  "--data-dir",
  "--config",
  "--socket",
  "--scope",
  "--source",
  "--file",
  "--epoch",
  "--node",
  "--share",
  "--ttl-ms",
  "--authority",
  "--takeover-id",
  "--handoff-id",
  "--retained-generation",
  "--out",
  "--dir",
  "--token-issuer",
  "--id",
  "--idempotency-key",
  "--method",
  "--credit-id",
  "--root",
  "--arg",
  "--substrate",
  "--origin",
  "--sha",
  "--warm",
  "--onto",
  "--to",
  "--cell",
  "--cell-id",
  "--placement-version",
  "--expected-version",
  "--git-common-dir",
  "--object-format",
  "--head",
  "--observed-head",
  "--move",
  // v6
  "--parent",
  "--name",
  "--prompt",
  "--body",
  "--by",
  // v23 (handoff)
  "--model",
  "--instruction",
  // v24 (action queue)
  "--attempt",
  "--token",
  "--ask",
  "--progress",
  "--detail",
  "--code",
  "--executor",
  "--items-json",
  "--action",
  // v7 (accounts)
  "--account",
  "--home",
  "--penalty",
  "--harness",
  // CLI alignment (v1 reading/sugar verbs)
  "--kind",
  "--tail",
  "--idle-ms",
  // buz compatibility (contract B4a)
  "--tier",
  "--sender-human",
  // mailbox-only polling
  "--since",
  // v11 task lists
  "--context-json",
  "--quest",
  "--before",
  "--after",
  "--limit",
  "--status",
  "--reason",
  "--template",
  "--preamble",
  "--effort",
  ...LIST_FLAGS,
]);

/**
 * Flags taking an OPTIONAL value: `--warm dirs` or bare `--warm` (the cell
 * usage documents both). Bare form must not swallow the next token.
 */
const OPTIONAL_VALUE_FLAGS = new Set(["--warm"]);

/**
 * Every boolean flag the CLI understands. Kept explicit (with VALUE_FLAGS) so
 * an unknown flag is a LOUD error instead of a silently-ignored no-op: the
 * 2026-08-19 soak lost a spawn to `--substarte cell`, which parsed as an
 * unknown boolean plus a stray positional and quietly spawned an hsr claude.
 */
const BOOL_FLAGS = new Set([
  "--register",
  "--resend",
  "--drop",
  "--active",
  "--segments", "--from-objects",
  "--json",
  "--allow-foreign-daemon",
  "--unread",
  "--all",
  "--archived",
  "--verbose",
  "--dry-run",
  "--confirm",
  "--native-recovery",
  "--use-retained-chain",
  "--discard-retained-chain",
  "--discard-native",
  "--check-only",
  "--replace",
  "--enrol",
  "--force",
  // v31 (cell gc): a full census with the per-Cell du walk, or never walk.
  "--measure",
  "--no-measure",
  "--effective",
  "--tree",
  "--wait",
  // v23 (handoff): stop the source immediately instead of at its idle boundary.
  "--now",
  // v24 (action report outcomes)
  "--succeeded",
  "--failed",
  "--uncertain",
  "--follow",
  "--no-follow",
  "--raw",
  "--keep",
  "--seal",
  "--print",
  "--open",
  "--clear",
  "--apply",
  "--rebase",
  "--no-parent",
  "--sandbox",
  "--no-sandbox",
  "--auto",
  "--no-auto",
  "--on",
  "--off",
  "--yolo",
  "--no-yolo",
  "--no-preamble",
  // F2: account add — adopting pre-existing harness credentials is explicit.
  "--import-existing",
  // account add — the machine's own login (This Mac for Muse on macOS).
  "--native",
  "--remote",
  "--no-wait",
  "--replace-account",
]);

export const KNOWN_FLAGS = new Set([...VALUE_FLAGS, ...BOOL_FLAGS, ...OPTIONAL_VALUE_FLAGS]);

/** Cheap edit distance, for "did you mean --substrate?" on a typo. */
function editDistance(a: string, b: string): number {
  const prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  const cur = new Array<number>(b.length + 1).fill(0);
  for (let i = 1; i <= a.length; i++) {
    cur[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      cur[j] = Math.min((cur[j - 1] as number) + 1, (prev[j] as number) + 1, (prev[j - 1] as number) + cost);
    }
    for (let j = 0; j <= b.length; j++) prev[j] = cur[j] as number;
  }
  return prev[b.length] as number;
}

function unknownFlagError(flag: string): Error {
  let best: string | null = null;
  let bestScore = Number.POSITIVE_INFINITY;
  for (const known of KNOWN_FLAGS) {
    const d = editDistance(flag, known);
    if (d < bestScore) {
      bestScore = d;
      best = known;
    }
  }
  const hint = best && bestScore <= 3 ? ` — did you mean ${best}?` : "";
  return new Error(`unknown flag: ${flag}${hint}`);
}

/** Short-flag aliases (v1 ergonomics), expanded before classification. */
const SHORT_ALIASES: Record<string, string> = {
  "-p": "--prompt",
  "-n": "--tail",
  "-f": "--follow",
};

function parseArgs(argv: string[]): Parsed {
  const positional: string[] = [];
  const flags = new Map<string, string | true>();
  const tags: string[] = [];
  const args: string[] = [];
  const lists = new Map<string, string[]>();
  let rest: string[] | null = null;
  for (let i = 0; i < argv.length; i++) {
    const raw = argv[i] as string;
    if (raw === "--") {
      rest = argv.slice(i + 1);
      break;
    }
    const a = SHORT_ALIASES[raw] ?? raw;
    if (!a.startsWith("--")) {
      positional.push(a);
      continue;
    }
    if (!KNOWN_FLAGS.has(a)) throw unknownFlagError(raw);
    if (OPTIONAL_VALUE_FLAGS.has(a)) {
      // Value only when the next token is not another flag.
      const next = argv[i + 1];
      if (next === undefined || next.startsWith("--")) flags.set(a, true);
      else flags.set(a, argv[++i] as string);
      continue;
    }
    if (VALUE_FLAGS.has(a)) {
      const v = argv[++i];
      if (v === undefined) throw new Error(`${a} requires a value`);
      if (a === "--tag") tags.push(v);
      else if (a === "--arg") args.push(v);
      else if (LIST_FLAGS.has(a)) lists.set(a, [...(lists.get(a) ?? []), v]);
      else flags.set(a, v);
    } else {
      flags.set(a, true);
    }
  }
  return { positional, flags, tags, args, lists, rest };
}

/**
 * v6 — the bee the CURRENT process runs inside, when it is a bee: the
 * HIVE_BEE_ID stamp the daemon puts on every runtime env. `hive ask` /
 * `seal` default their bee to it; `spawn` fills `parentId` from it.
 */
function selfBeeId(env: Record<string, string | undefined> = process.env): string | null {
  const id = env.HIVE_BEE_ID;
  return typeof id === "string" && id.length > 0 ? id : null;
}

export function callerBeeIdFor(dataDir: string, env: Record<string, string | undefined> = process.env): string | null {
  const self = selfBeeId(env);
  const identityDataDir = env.HIVE_V2_DATA_DIR?.trim();
  if (!self || (identityDataDir && resolve(identityDataDir) !== resolve(dataDir))) return null;
  return self;
}

/**
 * Bind a send to the identity that Honeybee stamped on this runtime. The
 * stable id is authoritative; HIVE_BEE remains useful for the legacy buz
 * command whose preamble passes the bee name in --sender. The data-directory
 * stamp binds both values to one daemon authority. An operator shell, or a
 * shell pointed at another authority, sends without a peer claim.
 */
export function resolveSendSender(
  views: ViewResult[],
  explicitSender: string | undefined,
  dataDir: string,
  env: Record<string, string | undefined> = process.env,
): string | undefined {
  const beeId = env.HIVE_BEE_ID?.trim();
  const sessionId = env.HIVE_SESSION_ID?.trim();
  if (beeId && sessionId && beeId !== sessionId) throw new Error("send: conflicting calling session identity");
  const senderId = beeId || sessionId;
  const senderName = env.HIVE_BEE?.trim();
  const identityDataDir = env.HIVE_V2_DATA_DIR?.trim();
  if (identityDataDir && resolve(identityDataDir) !== resolve(dataDir)) {
    if (explicitSender !== undefined) {
      throw new Error("send: --sender belongs to a different Honeybee authority than the selected data directory");
    }
    return undefined;
  }
  if (!senderId) {
    if (explicitSender !== undefined) {
      throw new Error("send: --sender requires the calling bee identity from HIVE_BEE_ID; human senders must use buz --sender-human");
    }
    return undefined;
  }
  if (explicitSender !== undefined) {
    const claimedId = explicitSender === senderId || explicitSender === senderName
      ? senderId
      : resolveBeeIn(views, explicitSender);
    if (claimedId !== senderId) {
      throw new Error(`send: --sender ${explicitSender} does not match the calling bee ${senderName ?? senderId}`);
    }
  }
  return senderId;
}

interface CliContext {
  cfg: ResolvedNodeConfig;
  target: ResolvedDaemonTarget;
  io: CliIo;
  json: boolean;
  allowForeignDaemon: boolean;
  daemon: { instance: DaemonInstance | null; connected: boolean };
}

function makeContext(parsed: Parsed, io: CliIo): CliContext {
  const target = resolveDaemonTarget({
    dataDirFlag: parsed.flags.get("--data-dir") as string | undefined,
    socketFlag: parsed.flags.get("--socket") as string | undefined,
    configPath: parsed.flags.get("--config") as string | undefined,
  });
  return {
    cfg: target.cfg,
    target,
    io,
    json: parsed.flags.get("--json") === true,
    allowForeignDaemon: parsed.flags.get("--allow-foreign-daemon") === true,
    daemon: { instance: null, connected: false },
  };
}

function withDaemonTarget(ctx: CliContext, value: unknown): unknown {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return value;
  return { ...(value as object), daemonTarget: daemonTargetJson(ctx.target, ctx.daemon.instance, ctx.daemon.connected) };
}

const STARTING_HOLD_MS = 15_000;
const HEALTH_EXIT_STARTING = 75;
const STARTING_NOTICE_EVERY_MS = 5_000;

interface DaemonConnectOptions extends Pick<ConnectOptions, "legacyProtocolVerbs"> {
  acceptStarting?: boolean;
}

function startingHold(ctx: CliContext): NonNullable<ConnectOptions["waitWhileStarting"]> {
  let noticedAt = 0;
  return {
    holdMs: STARTING_HOLD_MS,
    onWaiting: (boot) => {
      if (Date.now() - noticedAt < STARTING_NOTICE_EVERY_MS) return;
      noticedAt = Date.now();
      ctx.io.err(`${describeStartingBoot(boot)} Waiting up to ${STARTING_HOLD_MS / 1000}s…`);
    },
  };
}

async function connectDaemon(ctx: CliContext, options: DaemonConnectOptions = {}): Promise<RpcClient> {
  assertSocketMatchesDataDir(ctx.target);
  const { acceptStarting, ...connect } = options;
  const client = await RpcClient.connect(ctx.cfg.socketPath, 3000, undefined, {
    ...connect,
    ...(acceptStarting ? {} : { waitWhileStarting: startingHold(ctx) }),
    dataDir: ctx.cfg.dataDir,
    capabilities: ["question.dismissed.v1", "mail.delivery.confirmation.v1"],
    caller: callerHelloFor(ctx.target, ctx.allowForeignDaemon),
    verifyInstance: (instance) => {
      assertInstanceMatchesDataDir(ctx.target, instance);
      assertSameInstance(ctx.target, ctx.daemon.instance, instance);
    },
  });
  ctx.daemon = { instance: client.instance ?? ctx.daemon.instance, connected: true };
  return client;
}

// ---------------------------------------------------------------------------
// bee resolution ladder (v10): exact id → exact handle (case-insensitive) →
// exact name → unique prefix of any of those. Ambiguity is a loud, listing
// error — never a guess.
// ---------------------------------------------------------------------------

function beeLabel(b: { id: string; handle: string | null; human_ref?: string | null; name: string }): string {
  return `${b.human_ref ?? b.handle ?? b.id} (${b.name}; ${b.id})`;
}

const RESOLVE_REFS_LIMIT = 64;

async function viewsMatching(c: RpcClient, ...refs: string[]): Promise<{ views: ViewResult[]; matched: number }> {
  const bounded = refs.length === 1 && c.capabilities.includes(ROSTER_REFS_LIMIT_CAPABILITY);
  const params = !c.capabilities.includes(ROSTER_READ_CAPABILITY) ? {} : bounded ? { refs, limit: RESOLVE_REFS_LIMIT } : { refs };
  const { views, matched } = await c.request<ListResult>("list", params);
  return { views, matched: matched ?? views.length };
}

async function resolveBee(c: RpcClient, ref: string): Promise<string> {
  const { views, matched } = await viewsMatching(c, ref);
  return resolveBeeIn(views, ref, matched);
}

export function resolveBeeIn(views: ViewResult[], needle: string, matched = views.length): string {
  const byId = views.find((v) => v.bee?.id === needle);
  // Old imports sometimes used their pretty handle as the canonical id.
  // Such a spelling remains an alias and cannot outrank a collision.
  const prettyId = /^[a-z]{2}\.[0-9a-f]{3,}$/i.test(needle);
  if (byId?.bee && !prettyId) return byId.bee.id;
  const lower = needle.toLowerCase();
  for (const field of ["human_ref", "handle"] as const) {
    const matches = views.filter((v) => v.bee?.[field]?.toLowerCase() === lower
      || (field === "handle" && prettyId && v.bee?.id.toLowerCase() === lower));
    if (matches.length === 1 && matches[0]?.bee) return matches[0].bee.id;
    if (matches.length > 1) throw new Error(`'${needle}' is ambiguous (${matches.map((v) => beeLabel(v.bee!)).join(", ")}) — use the qualified reference or UUID`);
  }
  if (byId?.bee) return byId.bee.id;
  const byName = views.filter((v) => v.bee?.name === needle);
  if (byName.length === 1 && byName[0]?.bee) return byName[0].bee.id;
  if (byName.length > 1) throw new Error(`bee name '${needle}' is ambiguous (${byName.map((v) => beeLabel(v.bee!)).join(", ")}) — use the qualified reference or UUID`);
  // Prefix tier: 3+ chars so a stray letter never resolves by accident.
  if (needle.length >= 3) {
    const prefixed = views.filter((v) => {
      const b = v.bee;
      if (!b) return false;
      return b.id.startsWith(needle) || (b.human_ref?.toLowerCase().startsWith(lower) ?? false) || (b.handle != null && b.handle.toLowerCase().startsWith(lower)) || b.name.startsWith(needle);
    });
    if (prefixed.length === 1 && prefixed[0]?.bee) return prefixed[0].bee.id;
    if (prefixed.length > 1) {
      const total = prefixed.length + Math.max(0, matched - views.length);
      const listed = prefixed
        .slice(0, 6)
        .map((v) => (v.bee ? beeLabel(v.bee) : "?"))
        .join(", ");
      throw new Error(
        `'${needle}' is ambiguous (${total} matches: ${listed}${total > 6 ? ", …" : ""}) — add characters or use the handle/id`,
      );
    }
  }
  throw new RpcError("bee_not_found", `bee not found: ${needle}`);
}

// ---------------------------------------------------------------------------
// output
// ---------------------------------------------------------------------------

/** Lease material never reaches stdout: credential files become their names and sizes, env its key names. */
function redactLeaseMaterial(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(redactLeaseMaterial);
  if (!value || typeof value !== "object") return value;
  const record = value as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const [key, child] of Object.entries(record)) {
    if (key === "files" && Array.isArray(child)) out.files = child.map(file => file && typeof file === "object" ? { homeRelPath: (file as { homeRelPath?: unknown }).homeRelPath, mode: (file as { mode?: unknown }).mode, bytes: typeof (file as { contentB64?: unknown }).contentB64 === "string" ? Buffer.from((file as { contentB64: string }).contentB64, "base64").length : null } : file);
    else if (key === "env" && child && typeof child === "object" && !Array.isArray(child)) out.env = { keys: Object.keys(child as object) };
    else out[key] = redactLeaseMaterial(child);
  }
  return out;
}

/** Register this CLI process as the daemon's trusted local caller (scratch and operator use; refused while a live Apiary service holds the registration). */
async function registerLocalTrust(ctx: CliContext, client: RpcClient): Promise<void> {
  const { localTrustMessage } = await import("../../daemon/src/localRpcTrust.ts");
  const { createHmac } = await import("node:crypto");
  const challenge = await client.request<import("../../daemon/src/localRpcTrust.ts").LocalTrustChallenge>("rpc.localTrust.challenge");
  const key = readFileSync(ctx.cfg.rpcLocalTrust.registrationKeyFile);
  const token = createHmac("sha256", key).update(localTrustMessage(challenge)).digest("hex");
  key.fill(0);
  await client.request("rpc.localTrust.register", { pid: challenge.pid, challengeId: challenge.challengeId, token });
}

function emit(ctx: CliContext, human: string[] | (() => string[]), jsonValue: unknown, stale: boolean): void {
  if (ctx.json) {
    ctx.io.out(JSON.stringify(withDaemonTarget(ctx, stale ? { stale: true, ...(jsonValue as object) } : jsonValue)));
    return;
  }
  if (stale) ctx.io.err(staleBanner(ctx.cfg.storePath));
  for (const line of typeof human === "function" ? human() : human) ctx.io.out(line);
}

// ---------------------------------------------------------------------------
// RPC/fallback plumbing
// ---------------------------------------------------------------------------

async function withClient<T>(ctx: CliContext, fn: (client: RpcClient) => Promise<T>, options: DaemonConnectOptions = {}): Promise<T> {
  const client = await connectDaemon(ctx, options);
  try {
    return await fn(client);
  } finally {
    client.close();
  }
}

/** Reads: RPC when the daemon is up, read-only store (labeled stale) when down. */
async function readPath<T>(
  ctx: CliContext,
  rpc: (client: RpcClient) => Promise<T>,
  fallback: (store: ReadOnlyStore) => T,
): Promise<{ result: T; stale: boolean }> {
  try {
    const result = await withClient(ctx, rpc);
    return { result, stale: false };
  } catch (err) {
    if (!(err instanceof DaemonDownError) || socketConfigured(ctx.target)) throw err;
    if (!existsSync(ctx.cfg.storePath)) {
      throw new Error(`daemon not running and no store at ${ctx.cfg.storePath}`);
    }
    let store: ReadOnlyStore;
    try {
      store = new (await import("./readonly.ts")).ReadOnlyStore(ctx.cfg.storePath);
    } catch (openErr) {
      // The store is exclusively locked → a live daemon holds it (B9), so
      // "daemon down" was a misdiagnosis — the rpc failed some other way
      // (slow verb past its timeout, mid-restart socket). Surfacing SQLite's
      // bare "database is locked" here sent the 2026-08-19 soak down the
      // wrong trail; report what actually happened instead.
      if (openErr instanceof Error && /locked|busy/i.test(openErr.message)) {
        throw new Error(`daemon appears to be running (store is locked) but the request failed: ${err.message}`);
      }
      throw openErr;
    }
    try {
      return { result: fallback(store), stale: true };
    } catch (readErr) {
      // Same misdiagnosis, later symptom: the open can succeed and the first
      // query hit the exclusive lock instead.
      if (readErr instanceof Error && /locked|busy/i.test(readErr.message)) {
        throw new Error(`daemon appears to be running (store is locked) but the request failed: ${err.message}`);
      }
      throw readErr;
    } finally {
      store.close();
    }
  }
}

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

// ---------------------------------------------------------------------------
// commands
// ---------------------------------------------------------------------------

const SPAWN_USAGE =
  "usage: hive spawn <name> [agent[-account|-auto|-rr]] [--agent <agent[-account|-auto|-rr]>] [--account selector|auto|rr|none] [--only-account id]... [--cwd dir] [--title t] [--tag t]... [--arg a]... [--parent bee|--no-parent] [--idempotency-key k]\n" +
  "       hive spawn <name> [agent] --substrate cell --origin <repo> [--sha s] [--warm dir,dir|--warm] [--sandbox|--no-sandbox]\n" +
  "       (agent may be positional — v1 ergonomics — or --agent; default claude)";

export type AgentAccountSelection = { agent: string; account?: "auto" | "rr" };

/**
 * V1-compatible account selectors embedded in an agent token. V2 keeps the
 * harness and account intent separate on the wire, so collapse the suffix at
 * the CLI edge and let the daemon choose/validate the concrete account.
 */
export function agentAccountSelection(token: string): AgentAccountSelection {
  for (const account of ["auto", "rr"] as const) {
    const suffix = `-${account}`;
    if (token.endsWith(suffix) && token.length > suffix.length) {
      return { agent: token.slice(0, -suffix.length), account };
    }
  }
  return { agent: token };
}

/** The spawn RPC path (name = positional[1]) — shared by spawn and the x/run sugar. */
async function spawnBee(
  ctx: CliContext,
  parsed: Parsed,
  initialPrompt?: string,
): Promise<SpawnResult & { agent: string; substrate: string }> {
  const name = parsed.positional[1];
  if (!name) throw new Error(SPAWN_USAGE);
  // Agent positionally (v1 took the harness as an argument: `hive spawn
  // <harness>`) or via --agent. Silently defaulting a typed-but-dropped agent
  // to claude is how the 2026-08-19 soak got a claude bee it asked to be
  // codex, so a conflict between the two forms is an error, not a precedence
  // puzzle.
  const positionalAgent = parsed.positional[2];
  const flagAgent = parsed.flags.get("--agent") as string | undefined;
  if (positionalAgent && flagAgent && positionalAgent !== flagAgent) {
    throw new Error(`${SPAWN_USAGE}\n(agent given twice and they disagree: '${positionalAgent}' vs --agent ${flagAgent})`);
  }
  const stray = parsed.positional[3];
  if (stray !== undefined) {
    throw new Error(`${SPAWN_USAGE}\n(unexpected argument '${stray}' — spawn takes <name> and an optional agent)`);
  }
  const selected = agentAccountSelection(flagAgent ?? positionalAgent ?? "claude");
  const agent = selected.agent;
  const cwd = resolve((parsed.flags.get("--cwd") as string | undefined) ?? process.cwd());
  const substrate = (parsed.flags.get("--substrate") as string | undefined) ?? (parsed.flags.has("--origin") ? "cell" : "hsr");
  let cell: Record<string, unknown> | undefined;
  if (substrate === "cell") {
    const origin = parsed.flags.get("--origin") as string | undefined;
    if (!origin) throw new Error(`${SPAWN_USAGE}\n(--substrate cell requires --origin <repo>)`);
    const warmFlag = parsed.flags.get("--warm");
    const warm = warmFlag === undefined ? undefined : warmFlag === true ? true : warmFlag.split(",").map((d) => d.trim()).filter((d) => d.length > 0);
    const sandbox = parsed.flags.get("--sandbox") === true ? true : parsed.flags.get("--no-sandbox") === true ? false : undefined;
    cell = {
      originRepo: resolve(origin),
      ...(parsed.flags.has("--sha") ? { sha: parsed.flags.get("--sha") as string } : {}),
      ...(warm !== undefined ? { warm } : {}),
      ...(sandbox !== undefined ? { sandbox } : {}),
    };
  } else if (parsed.flags.has("--origin") || parsed.flags.has("--sha")) {
    throw new Error(`${SPAWN_USAGE}\n(--origin/--sha only apply to --substrate cell)`);
  }
  const result = await withClient(ctx, async (c) => {
    // v6 parenting: an explicit --parent (id or unique name) is strict; the
    // ambient HIVE_BEE_ID (this process IS a bee) is used iff that bee exists
    // on this node — a stamp from another node/world is dropped, not an error.
    const explicitParent = parsed.flags.get("--parent") as string | undefined;
    let parentId: string | undefined;
    if (explicitParent) {
      parentId = await resolveBee(c, explicitParent);
    } else if (parsed.flags.get("--no-parent") !== true) {
      const self = selfBeeId();
      if (self) {
        if ((await viewsMatching(c, self)).views.some((v) => v.bee?.id === self)) parentId = self;
      }
    }
    // Explicit --account wins over an embedded <agent>-auto/-rr selector,
    // matching the old CLI's account-binding precedence.
    const accountFlag = parsed.flags.get("--account") as string | undefined;
    const account = accountFlag === undefined ? selected.account : accountFlag === "none" ? null : accountFlag;
    const onlyAccountIds = parsed.lists.get("--only-account") ?? [];
    const env = envFrom(parsed.lists.get("--env") ?? []);
    return c.request<SpawnResult>("spawn", {
      name,
      agent,
      cwd,
      substrate,
      ...(cell ? { cell } : {}),
      title: parsed.flags.get("--title") as string | undefined,
      tags: parsed.tags,
      ...((parsed.args.length > 0 || (parsed.rest?.length ?? 0) > 0)
        ? { args: [...parsed.args, ...(parsed.rest ?? [])] }
        : {}),
      ...(Object.keys(env).length > 0 ? { env } : {}),
      ...(parsed.flags.get("--no-parent") === true ? { parentId: null } : parentId ? { parentId } : {}),
      ...(callerBeeIdFor(ctx.cfg.dataDir) ? { callerBeeId: callerBeeIdFor(ctx.cfg.dataDir) } : {}),
      ...(account !== undefined ? { account } : {}),
      ...(onlyAccountIds.length > 0 ? { onlyAccountIds } : {}),
      ...(initialPrompt !== undefined ? { prompt: initialPrompt } : {}),
      idempotencyKey: parsed.flags.get("--idempotency-key") as string | undefined,
    });
  });
  return { ...result, agent: result.agent ?? agent, substrate };
}

function envFrom(entries: readonly string[]): Record<string, string> {
  const env: Record<string, string> = {};
  for (const entry of entries) {
    const equals = entry.indexOf("=");
    if (equals <= 0) throw new Error(`--env requires KEY=VALUE (got '${entry}')`);
    env[entry.slice(0, equals)] = entry.slice(equals + 1);
  }
  return env;
}

async function cmdSpawn(ctx: CliContext, parsed: Parsed): Promise<number> {
  if (parsed.flags.has("--template")) return runTemplateInvocation(ctx, parsed, "spawn");
  const result = await spawnBee(ctx, parsed);
  const accountNote = result.account ? `; account ${result.account}${result.accountReason ? ` — ${result.accountReason}` : ""}` : "";
  emit(
    ctx,
    // The confirmation names the agent + substrate actually used: a dropped
    // or defaulted agent must be visible at spawn time, not discovered in
    // `ls` an hour later (2026-08-19 soak).
    [
      confirm(
        "ok",
        result.deduped ? "already spawned" : "spawned",
        `${result.humanRef ?? result.handle ?? result.beeId} (${result.handle ? `${result.beeId}; ` : ""}${result.agent}/${result.substrate}; command ${result.commandId}${result.status ? ` ${result.status}` : ""}${accountNote})`,
        result.deduped,
      ),
    ],
    result,
    false,
  );
  return 0;
}

// ---------------------------------------------------------------------------
// v7 (spec 08): accounts + swap-account
// ---------------------------------------------------------------------------



const ACCOUNT_USAGE =
  "usage: hive account list [--harness h] | get <selector> | add <harness> <label> [--id id] [--home dir] [--penalty n] [--import-existing] | add <harness> --native [label]\n" +
  "       hive account config preview <selector> | config import <selector> [--idempotency-key key]\n" +
  "       hive account remove <selector> | rename <selector> <label> | penalty <selector> <0-100> | ceiling <selector> <1-100|off>\n" +
  "       hive account pin <project|champion> <id> <agy account> | unpin <project|champion> <id> | pins\n" +
  "       hive account pause|unpause <selector> [--by operator|quota|lease] [--owner <id>] [--force]\n" +
  "       hive account login <selector> [--method <id>] [--remote] [--no-wait] [--replace-account] | login-status <selector> | login-cancel <selector>\n" +
  "       hive account credentials <status|enable|refresh|disable|backup-status|restore-native> <selector>\n" +
  "       hive account credentials release-peer <account> --confirm --file authenticated-roster.json [--handoff-id id] [--native-recovery] [--use-retained-chain [--retained-generation N]] [--discard-retained-chain]\n" +
  "       hive account credentials take-over <account> --confirm [--epoch higher-epoch] [--takeover-id id]\n" +
  "       hive account credentials handoff-status [--file payload.json]\n" +
  "       hive account credentials <export|adopt-prepare|export-prepare|export-commit|adopt|adopt-abort|export-abort|export-confirm|export-settle|stand-down|handoff-status|handoff-key-rotate|handoff-identity-set|stand-down-receipt|take-over-apply|take-over-complete|take-over-cancel> --file protected-payload.json [--out protected-material.json] [--replace] [--retained-generation N] [--discard-retained-chain --confirm]\n" +
  "       hive account lease install [--enrol] --file payload.json | lease remove <id> [--check-only | --discard-native --confirm] | lease export <id> --json\n" +
  "       hive account lease grant <id> --node <nodeId> [--share <shareId>] [--epoch <n>] [--ttl-ms <ms>] [--authority <nodeId>] [--out material.json] [--register] --json | lease batch --file items.json [--idempotency-key key] [--out material.json] [--register] --json\n" +
  "       hive account capture <selector> [--replace-account] | verify <selector> | limits [<selector>] | reset <selector> [--credit-id id] --idempotency-key key\n" +
  "       hive account restored <selector> | interruptions [<selector>]\n" +
  "       hive account import <harness> [--label l] [--id id] [--penalty n]   (adopt this computer's own harness login; it stays signed in)\n" +
  "       hive account import [--root ~/.hive] [--dry-run] | backfill [--dry-run]";

const ACCOUNT_LIMITS_RPC_TIMEOUT_MS = 120_000;

/** Exit code for a settled login flow: success is 0; every other terminal phase is 1. */
export function loginFlowExitCode(phase: LoginFlowRow["phase"]): number {
  return phase === "succeeded" ? 0 : 1;
}

/** Whether the CLI should drive the flow interactively (prompt for input, wait for the outcome). */
export function shouldFollowLogin(options: { json: boolean; noWait: boolean; stdinIsTTY: boolean; stdoutIsTTY: boolean }): boolean {
  if (options.json || options.noWait) return false;
  return options.stdinIsTTY && options.stdoutIsTTY;
}

/** Read one line from the terminal; secrets are typed without echo (raw mode) so they never land in a scrollback. */
async function promptLine(label: string, secret: boolean): Promise<string> {
  const stdin = process.stdin;
  process.stdout.write(`${label}: `);
  if (!secret || !stdin.isTTY) {
    const rl = createInterface({ input: stdin, terminal: false });
    try {
      return await new Promise<string>((resolve) => rl.once("line", (line) => resolve(line)));
    } finally {
      rl.close();
    }
  }
  stdin.setRawMode(true);
  stdin.resume();
  stdin.setEncoding("utf8");
  let value = "";
  try {
    return await new Promise<string>((resolve) => {
      const onData = (chunk: string) => {
        for (const ch of chunk) {
          if (ch === "\r" || ch === "\n") {
            stdin.off("data", onData);
            process.stdout.write("\n");
            resolve(value);
            return;
          }
          if (ch === "\u0003") {
            stdin.off("data", onData);
            process.stdout.write("\n");
            resolve("");
            return;
          }
          if (ch === "\u007f" || ch === "\b") value = value.slice(0, -1);
          else value += ch;
        }
      };
      stdin.on("data", onData);
    });
  } finally {
    stdin.setRawMode(false);
    stdin.pause();
  }
}

/**
 * Drive a login flow from the terminal: print each phase change, ask for
 * the fields the daemon requests (secrets without echo), and stop at a
 * terminal phase. Nothing is attached to; the daemon owns the sign-in.
 */
async function followLoginFlow(ctx: CliContext, initial: LoginFlowRow): Promise<number> {
  let flow = initial;
  let shown = `${flow.phase}:${flow.revision}:${flow.authorizationUrl ?? ""}:${flow.userCode ?? ""}:${flow.inputFields.map((f) => f.id).join(",")}:${flow.error?.code ?? ""}`;
  for (;;) {
    if (flow.phase === "waiting_input" && flow.inputFields.length > 0) {
      const values: Record<string, string> = {};
      for (const field of flow.inputFields) {
        if (field.inputType === "select" && field.options) {
          ctx.io.out(dim(`  ${field.label}: ${field.options.map((o) => `${o.value} (${o.label})`).join(", ")}`));
        }
        const value = await promptLine(`  ${field.label}${field.required ? "" : " (optional, Enter to skip)"}`, field.secret);
        if (value.length > 0 || field.required) values[field.id] = value;
      }
      const submitted = await withClient(ctx, (c) => c.request<AccountLoginSubmitResult>("account.login.submit", { flowId: flow.id, values }));
      flow = submitted.flow;
    } else {
      await sleep(400);
      const got = await withClient(ctx, (c) => c.request<AccountLoginGetResult>("account.login.get", { flowId: flow.id }));
      flow = got.flow;
    }
    const key = `${flow.phase}:${flow.revision}:${flow.authorizationUrl ?? ""}:${flow.userCode ?? ""}:${flow.inputFields.map((f) => f.id).join(",")}:${flow.error?.code ?? ""}`;
    if (key !== shown) {
      shown = key;
      for (const line of renderLoginFlow(flow)) ctx.io.out(line);
    }
    if (flow.phase === "succeeded" || flow.phase === "failed" || flow.phase === "cancelled" || flow.phase === "expired" || flow.phase === "interrupted") {
      return loginFlowExitCode(flow.phase);
    }
  }
}

async function cmdAccount(ctx: CliContext, parsed: Parsed): Promise<number> {
  const sub = parsed.positional[1];
  const key = parsed.flags.get("--idempotency-key") as string | undefined;
  switch (sub) {
    case "observation": {
      const action = parsed.positional[2];
      if (!ctx.json || !["apply","read","discard","harnesses"].includes(action ?? "")) throw new Error("usage: hive account observation apply --file payload.json | read <id> | discard <id> --observed-at ms | harnesses --json");
      let params: Record<string,unknown> = {};
      if (action === "apply") {
        const file = parsed.flags.get("--file");
        if (typeof file !== "string") throw new Error("observation apply requires --file");
        params = JSON.parse(readFileSync(file,"utf8"));
      } else if (action !== "harnesses") {
        const id = parsed.positional[3];
        if (!id) throw new Error("observation requires an account id");
        params = {id};
        if (action === "discard") params.expectedObservedAtMs = Number(parsed.flags.get("--observed-at"));
      }
      const verb = action === "apply" ? "account.limits.observe" : action === "discard" ? "account.limits.observation.discard" : "account.limits.observation";
      const result = await withClient(ctx, client => {
        if (!client.capabilities.includes("account.limits.observation.v1")) throw new RpcError("capability_missing","Update Honeybee: account.limits.observation.v1 is required.");
        return client.request(verb,params);
      });
      emit(ctx,["limits observation"],result,false);
      return 0;
    }
    case "lease": {
      const action = parsed.positional[2];
      if (action === "export") {
        const id = parsed.positional[3];
        if (!id || !ctx.json) throw new Error("usage: hive account lease export <id> --json");
        const result = await withClient(ctx, client => {
          if (!client.capabilities.includes("account.lease.export.v1")) throw new RpcError("capability_missing", "Update Honeybee: account.lease.export.v1 is required.");
          return client.request("account.lease.export", { id });
        });
        emit(ctx, [`leased material exported for ${id}`], result, false);
        return 0;
      }
      if (action === "grant" || action === "batch") {
        if (!ctx.json) throw new Error(`usage: hive account lease ${action === "grant" ? "grant <id> --node <nodeId> [--share <shareId>] [--epoch <n>] [--ttl-ms <ms>] [--authority <nodeId>]" : "batch --file items.json [--idempotency-key key]"} --json`);
        let params: Record<string, unknown>;
        if (action === "grant") {
          const id = parsed.positional[3], nodeId = parsed.flags.get("--node"), shareId = parsed.flags.get("--share"), epoch = parsed.flags.get("--epoch");
          if (!id || typeof nodeId !== "string" || shareId !== undefined && typeof shareId !== "string" || epoch !== undefined && typeof epoch !== "string") throw new Error("usage: hive account lease grant <id> --node <nodeId> [--share <shareId>] [--epoch <n>] [--ttl-ms <ms>] [--authority <nodeId>] --json");
          params = { id, nodeId, ...(typeof shareId === "string" ? { shareId } : {}), ...(typeof epoch === "string" ? { epoch: Number(epoch) } : {}), ...(parsed.flags.has("--ttl-ms") ? { ttlMs: Number(parsed.flags.get("--ttl-ms")) } : {}), ...(typeof parsed.flags.get("--authority") === "string" ? { authorityNodeId: parsed.flags.get("--authority") } : {}) };
        } else {
          const file = parsed.flags.get("--file");
          if (typeof file !== "string") throw new Error("usage: hive account lease batch --file items.json [--idempotency-key key] --json");
          let items: unknown;
          try { items = JSON.parse(readFileSync(resolve(file), "utf8")); } catch { throw new Error("Could not read lease batch JSON."); }
          params = { items: Array.isArray(items) ? items : (items as { items?: unknown })?.items, ...(typeof parsed.flags.get("--idempotency-key") === "string" ? { idempotencyKey: parsed.flags.get("--idempotency-key") } : {}) };
        }
        const out = parsed.flags.get("--out");
        if (out !== undefined && typeof out !== "string") throw new Error("--out requires a file path.");
        const result = await withClient(ctx, async client => {
          if (!client.capabilities.includes("account.lease.grant.v1")) throw new RpcError("capability_missing", "Update Honeybee: account.lease.grant.v1 is required.");
          if (parsed.flags.get("--register") === true) await registerLocalTrust(ctx, client);
          return client.request(`account.lease.${action}`, params, 120_000);
        });
        if (typeof out === "string") {
          const fd = openSync(resolve(out), "w", 0o600);
          try { writeFileSync(fd, JSON.stringify(result)); fsyncSync(fd); } finally { closeSync(fd); }
        }
        emit(ctx, [action === "grant" ? `lease granted for ${params.id}` : "lease batch"], { ...(typeof out === "string" ? { materialWrittenTo: resolve(out) } : { materialOmitted: true }), ...(redactLeaseMaterial(result) as object) }, false);
        return 0;
      }
      if (action !== "install" && action !== "remove") throw new Error("usage: hive account lease install [--enrol] --file payload.json | remove <id> | grant <id> … | batch --file items.json");
      let params: Record<string, unknown>;
      if (action === "install") {
        const file = parsed.flags.get("--file");
        if (typeof file !== "string") throw new Error("usage: hive account lease install [--enrol] --file payload.json");
        try { params = JSON.parse(readFileSync(resolve(file), "utf8")) as Record<string, unknown>; }
        catch { throw new Error("Could not read lease payload JSON."); }
        if (params.enrol && parsed.flags.get("--enrol") !== true) throw new Error("Lease enrolment requires the explicit --enrol flag.");
        if (parsed.flags.get("--enrol") === true) params.enrol = true;
      } else {
        const id = parsed.positional[3];
        if (!id) throw new Error("usage: hive account lease remove <id>");
        if (parsed.flags.get("--discard-native") === true && parsed.flags.get("--confirm") !== true) throw new Error("Native discard requires --discard-native --confirm.");
        params = { id, ...(parsed.flags.get("--discard-native") === true ? { discardNative: true, confirm: true } : {}), ...(parsed.flags.get("--check-only") === true ? { checkOnly: true } : {}) };
      }
      const result = await withClient(ctx, client => {
        if (!client.capabilities.includes("account.lease.install.v1")) throw new RpcError("capability_missing", "Update Honeybee: account.lease.install.v1 is required.");
        if (action === "install" && LEASE_FENCE_FIELDS.some(key => params[key] !== undefined) && !client.capabilities.includes("account.lease.fence_forwarding.v1")) throw new RpcError("capability_missing", "Update Honeybee: account.lease.fence_forwarding.v1 is required for forwarded fences.");
        if (action === "install" && params.authorityInstanceId !== undefined && !client.capabilities.includes("account.credentials.authority_instance.v1")) throw new RpcError("capability_missing", "Update Honeybee: account.credentials.authority_instance.v1 is required for scoped material.");
        if (action === "install" && params.enrol && !client.capabilities.includes("account.lease.enrol.v1")) throw new RpcError("capability_missing", "Update Honeybee: account.lease.enrol.v1 is required.");
        if (action === "install" && params.adopt === "explicit" && !client.capabilities.includes("account.lease.adopt_explicit.v1")) throw new RpcError("capability_missing", "Update Honeybee: account.lease.adopt_explicit.v1 is required for explicit native replacement.");
        if (action === "remove" && (params.discardNative || params.checkOnly) && !client.capabilities.includes("account.lease.remove_native_guard.v1")) throw new RpcError("capability_missing", "Update Honeybee: account.lease.remove_native_guard.v1 is required.");
        if (action === "remove" && !client.capabilities.includes("account.lease.revoke.v1")) throw new RpcError("capability_missing", "Update Honeybee: account.lease.revoke.v1 is required for retained-row revocation.");
        return client.request<AccountLeaseInstallResult | AccountLeaseRemoveResult>(`account.lease.${action}`, params, 60_000);
      });
      emit(ctx, ["account" in result ? `leased ${result.account.id}${result.replacedWorkingLogin ? `; working native login replaced; backup=${result.backupPath} at ${new Date(result.backupAt!).toISOString()}` : ""}` : result.message], result, false);
      return 0;
    }
    case "list":
    case "ls": {
      const harness = parsed.flags.get("--harness") as string | undefined;
      const { result, stale } = await readPath(
        ctx,
        (c) => c.request<AccountListResult>("account.list", harness ? { harness } : {}),
        (store) => ({ accounts: store.accounts(harness).map(({ native: _native, ...account }) => account), limits: store.accountLimits() }),
      );
      emit(ctx, () => renderAccountList(result.accounts, result.limits, stale), result, stale);
      return 0;
    }
    case "get":
    case "show": {
      const id = parsed.positional[2];
      if (!id) throw new Error(ACCOUNT_USAGE);
      const r = await withClient(ctx, (c) => c.request<AccountGetResult>("account.get", { id }));
      emit(ctx, renderAccountGet(r), r, false);
      return 0;
    }
    case "add": {
      const [, , harness, label] = parsed.positional;
      const native = parsed.flags.get("--native") === true;
      if (!harness || (!label && !native)) throw new Error(ACCOUNT_USAGE);
      const penaltyFlag = parsed.flags.get("--penalty") as string | undefined;
      const r = await withClient(ctx, (c) =>
        c.request<AccountAddResult>("account.add", {
          harness,
          ...(label ? { label } : {}),
          ...(native ? { native: true } : {}),
          ...(parsed.flags.has("--id") ? { id: parsed.flags.get("--id") as string } : {}),
          ...(parsed.flags.has("--home") ? { homePath: resolve(parsed.flags.get("--home") as string) } : {}),
          ...(penaltyFlag !== undefined ? { penalty: Number(penaltyFlag) } : {}),
          ...(parsed.flags.get("--import-existing") === true ? { importExisting: true } : {}),
          idempotencyKey: key,
        }),
      );
      const health = r.account.nativeLogin
        ? ` — ${r.account.nativeLogin}${r.account.status === "auth_needed" ? " Not signed in yet." : ""}`
        : r.imported
        ? ` — imported ${r.imported.files.join(", ")} from ${r.imported.source === "external" ? r.imported.from : tildify(r.imported.from)}` +
          (r.verification === "limits"
            ? "; verifying with the provider (hive account verify " + r.account.id + " to check)"
            : r.verification === "credential_file"
              ? "; checking the required credential file (hive account verify " + r.account.id + " to check)"
              : "; unverified until a login/capture")
        : r.credentialHealth === "unverified"
          ? " — existing credentials adopted (unverified until a login/capture/limits probe)"
          : ` — status ${r.account.status}; ${authRecoveryHint(r.account.harness, r.account.id)}`;
      emit(
        ctx,
        [
          confirm(
            "ok",
            "added",
            `account ${r.account.id} (${r.account.harness}; home ${r.account.homePath})${health}`,
            r.deduped,
          ),
        ],
        r,
        false,
      );
      return 0;
    }
    case "config": {
      const action = parsed.positional[2];
      const id = parsed.positional[3];
      if (!id || (action !== "preview" && action !== "import")) throw new Error(ACCOUNT_USAGE);
      if (action === "preview") {
        const result = await withClient(ctx, (client) => client.request<AccountConfigPreviewResult>("account.config.preview", { id }));
        const lines = [
          `${result.accountId} (${result.harness}) configuration from ${tildify(result.sourceHome)}`,
          ...result.entries.map((entry) => `  ${entry.status === "ready" ? "+" : "="} ${entry.path}  ${entry.kind}${entry.reason ? `  (${entry.reason})` : ""}`),
        ];
        emit(ctx, lines, result, false);
        return 0;
      }
      const result = await withClient(ctx, (client) => client.request<AccountConfigImportResult>("account.config.import", {
        id,
        idempotencyKey: key ?? randomUUID(),
      }));
      const lines = [
        `imported ${result.imported.length} configuration path(s) into ${result.accountId}; skipped ${result.skipped.length}`,
        ...result.imported.map((path) => `  + ${path}`),
        ...result.skipped.map((path) => `  = ${path}`),
      ];
      emit(ctx, lines, result, false);
      return 0;
    }
    case "remove":
    case "rm": {
      const id = parsed.positional[2];
      if (!id) throw new Error(ACCOUNT_USAGE);
      const r = await withClient(ctx, (c) => c.request<AccountRemoveResult>("account.remove", { id, idempotencyKey: key }));
      emit(ctx, [confirm("ok", "removed", `account ${r.account.id}`, r.deduped)], r, false);
      return 0;
    }
    case "rename": {
      const [, , id, ...words] = parsed.positional;
      const label = words.join(" ");
      if (!id || label.trim().length === 0) throw new Error(ACCOUNT_USAGE);
      const r = await withClient(ctx, (c) => c.request<AccountUpdateResult>("account.rename", { id, label, idempotencyKey: key }));
      emit(ctx, [confirm(r.applied ? "ok" : "info", r.applied ? "renamed" : "unchanged", `account ${r.account.id} → ${r.account.label}`, r.deduped)], r, false);
      return 0;
    }
    case "pause":
    case "unpause": {
      const id = parsed.positional[2];
      if (!id) throw new Error(ACCOUNT_USAGE);
      const owner = parsed.flags.get("--by") as string | undefined;
      const ownerId = parsed.flags.get("--owner") as string | undefined;
      const force = parsed.flags.get("--force") === true;
      const r = await withClient(ctx, (c) => c.request<AccountUpdateResult>(`account.${sub}`, {
        id,
        ...(owner !== undefined ? { owner } : {}),
        ...(ownerId !== undefined ? { ownerId } : {}),
        ...(force ? { force } : {}),
        idempotencyKey: key,
      }));
      const holder = r.account.pausedBy ? ` by ${r.account.pausedOwner ? `${r.account.pausedBy}:${r.account.pausedOwner}` : r.account.pausedBy}` : "";
      emit(ctx, [confirm(r.applied ? "ok" : "info", r.applied ? `${sub}d` : "unchanged", `${r.account.id} (status ${r.account.status}${holder})`, r.deduped)], r, false);
      return 0;
    }
    case "penalty": {
      const [, , id, raw] = parsed.positional;
      if (!id || raw === undefined) throw new Error(ACCOUNT_USAGE);
      const penalty = Number(raw);
      const r = await withClient(ctx, (c) => c.request<AccountUpdateResult>("account.setPenalty", { id, penalty, idempotencyKey: key }));
      emit(ctx, [confirm(r.applied ? "ok" : "info", r.applied ? "set" : "unchanged", `penalty for ${r.account.id}: ${r.account.penalty}`, r.deduped)], r, false);
      return 0;
    }
    case "pin": {
      const [, , scope, id, account] = parsed.positional;
      if (!scope || !id || !account) throw new Error(ACCOUNT_USAGE);
      const r = await withClient(ctx, (c) => c.request<AccountPinSetResult>("account.pin.set", { scope, id, account, idempotencyKey: key }));
      emit(ctx, [confirm("ok", "pinned", `${r.pin.scope} ${r.pin.id} → ${r.pin.account}`, r.deduped)], r, false);
      return 0;
    }
    case "unpin": {
      const [, , scope, id] = parsed.positional;
      if (!scope || !id) throw new Error(ACCOUNT_USAGE);
      const r = await withClient(ctx, (c) => c.request<AccountPinClearResult>("account.pin.clear", { scope, id, idempotencyKey: key }));
      emit(ctx, [confirm(r.cleared ? "ok" : "info", r.cleared ? "unpinned" : "unchanged", `${scope} ${id}`, r.deduped)], r, false);
      return 0;
    }
    case "pins": {
      const r = await withClient(ctx, (c) => c.request<AccountPinListResult>("account.pin.list", {}));
      emit(ctx, r.pins.length === 0 ? ["no account pins"] : r.pins.map((pin) => `${pin.scope}\t${pin.id}\t${pin.account}`), r, false);
      return 0;
    }
    case "ceiling": {
      const [, , id, raw] = parsed.positional;
      if (!id || raw === undefined) throw new Error(ACCOUNT_USAGE);
      const ceiling = raw === "off" ? null : Number(raw.replace(/%$/, ""));
      const r = await withClient(ctx, (c) => c.request<AccountUpdateResult>("account.setWeeklyCeiling", { id, ceiling, idempotencyKey: key }));
      const shown = r.account.weeklyCeiling === null ? "off" : `${r.account.weeklyCeiling}%`;
      emit(ctx, [confirm(r.applied ? "ok" : "info", r.applied ? "set" : "unchanged", `weekly ceiling for ${r.account.id}: ${shown}`, r.deduped)], r, false);
      return 0;
    }
    case "login": {
      const id = parsed.positional[2];
      if (!id) throw new Error(ACCOUNT_USAGE);
      const methodId = parsed.flags.get("--method") as string | undefined;
      const remote = parsed.flags.get("--remote") === true;
      const replaceAccount = parsed.flags.get("--replace-account") === true;
      const r = await withClient(ctx, (c) =>
        c.request<AccountLoginStartResult>("account.login.start", {
          id,
          idempotencyKey: key,
          ...(methodId ? { methodId } : {}),
          ...(remote ? { remote: true } : {}),
          ...(replaceAccount ? { replaceAccount: true } : {}),
        }),
      );
      emit(
        ctx,
        [confirm("ok", r.rejoined ? "rejoined" : "started", `the login for ${r.accountId}`, r.deduped), ...renderLoginFlow(r.flow)],
        r,
        false,
      );
      if (shouldFollowLogin({
        json: ctx.json,
        noWait: parsed.flags.get("--no-wait") === true,
        stdinIsTTY: process.stdin.isTTY === true,
        stdoutIsTTY: process.stdout.isTTY === true,
      })) {
        return await followLoginFlow(ctx, r.flow);
      }
      return 0;
    }
    case "login-status": {
      const id = parsed.positional[2];
      if (!id) throw new Error(ACCOUNT_USAGE);
      const r = await withClient(ctx, (c) => c.request<AccountLoginGetResult>("account.login.get", { id }));
      emit(ctx, renderLoginFlow(r.flow), r, false);
      return 0;
    }
    case "login-cancel": {
      const id = parsed.positional[2];
      if (!id) throw new Error(ACCOUNT_USAGE);
      const got = await withClient(ctx, (c) => c.request<AccountLoginGetResult>("account.login.get", { id }));
      const r = await withClient(ctx, (c) => c.request<AccountLoginCancelResult>("account.login.cancel", { flowId: got.flow.id, idempotencyKey: key }));
      emit(ctx, [confirm(r.applied ? "ok" : "info", r.applied ? "cancelled" : "unchanged", `login for ${r.flow.account} (${r.flow.phase})`, r.deduped)], r, false);
      return 0;
    }
    case "credentials": {
      const action = parsed.positional[2];
      if (action === "release-peer") {
        const account = parsed.positional[3], file = parsed.flags.get("--file");
        if (!account || parsed.flags.get("--confirm") !== true || typeof file !== "string") throw new Error("Usage: hive account credentials release-peer <account> --confirm --file authenticated-roster.json [--handoff-id id] [--native-recovery] [--use-retained-chain [--retained-generation N]] [--discard-retained-chain]");
        let roster: unknown;
        try { roster = JSON.parse(readFileSync(file, "utf8")); } catch { throw new Error("Could not read authenticated roster JSON supplied by local apiaryd."); }
        const result = await withClient(ctx, client => {
          if (!client.capabilities.includes("account.credentials.release_peer.v1")) throw new RpcError("capability_missing", "Update Honeybee: account.credentials.release_peer.v1 is required.");
          return client.request("account.credentials.releasePeer", { account, confirm: true, roster, nativeRecovery: parsed.flags.get("--native-recovery") === true, useRetainedChain: parsed.flags.get("--use-retained-chain") === true, discardRetainedChain: parsed.flags.get("--discard-retained-chain") === true, ...(parsed.flags.has("--retained-generation") ? { retainedGeneration: Number(parsed.flags.get("--retained-generation")) } : {}), ...(parsed.flags.has("--handoff-id") ? { handoffId: parsed.flags.get("--handoff-id") } : {}) }, ACCOUNT_LIMITS_RPC_TIMEOUT_MS);
        });
        emit(ctx, [JSON.stringify(result)], result, false);
        return 0;
      }
      if (action === "take-over") {
        const account = parsed.positional[3];
        if (!account || parsed.flags.get("--confirm") !== true) throw new Error("Usage: hive account credentials take-over <account> --confirm [--epoch higher-epoch] [--takeover-id id]");
        const suppliedEpoch = parsed.flags.get("--epoch");
        const result = await withClient(ctx, client => {
          if (!client.capabilities.includes("account.credentials.handoff.v1")) throw new RpcError("capability_missing", "Update Honeybee: account.credentials.handoff.v1 is required.");
          return client.request("account.credentials.operatorTakeover", { account, confirm: true, takeoverId: parsed.flags.get("--takeover-id") ?? randomUUID(),
            ...(suppliedEpoch === undefined ? {} : { epoch: Number(suppliedEpoch) }) }, ACCOUNT_LIMITS_RPC_TIMEOUT_MS);
        });
        emit(ctx, ["Take-over fenced and scrubbed locally. Relay its signed receipt through Apiary, then complete peer cleanup before native login.", JSON.stringify(result)], result, false);
        return 0;
      }
      if (action === "handoff-status" && !parsed.flags.has("--file")) {
        const result = await withClient(ctx, client => {
          if (!client.capabilities.includes("account.credentials.handoff_status.v2")) throw new RpcError("capability_missing", "Update Honeybee: account.credentials.handoff_status.v2 is required.");
          return client.request("account.credentials.handoffStatus", {});
        });
        emit(ctx, [JSON.stringify(result)], result, false);
        return 0;
      }
      const handoffVerbs: Record<string, string> = { export: "export", "adopt-prepare": "adoptPrepare", "export-prepare": "exportPrepare", "export-commit": "exportCommit", adopt: "adopt", "adopt-abort": "adoptAbort", "export-abort": "exportAbort", "export-confirm": "exportConfirm", "export-settle": "exportSettle", "stand-down": "standDown", "handoff-status": "handoffStatus", "handoff-key-rotate": "handoffKeyRotate", "handoff-identity-set": "handoffIdentitySet", "stand-down-receipt": "standDownReceipt", "take-over-apply": "operatorTakeoverApply", "take-over-complete": "operatorTakeoverComplete", "take-over-cancel": "operatorTakeoverCancel" };
      if (action && handoffVerbs[action]) {
        const file = parsed.flags.get("--file");
        if (typeof file !== "string") throw new Error(`Usage: hive account credentials ${action} --file protected-payload.json`);
        if (action === "export" && typeof parsed.flags.get("--out") !== "string") throw new Error("Export requires --out protected-material.json; credential material is never printed.");
        let params: Record<string, unknown>;
        try { params = JSON.parse(readFileSync(file, "utf8")) as Record<string, unknown>; }
        catch { throw new Error("Could not read protected handoff payload JSON."); }
        if (action === "handoff-identity-set") {
          if (params.replace === true && parsed.flags.get("--replace") !== true) throw new Error("Usage: identity replacement requires explicit --replace on the command line.");
          params.replace = parsed.flags.get("--replace") === true;
        }
        if (action === "adopt") {
          if (parsed.flags.has("--retained-generation")) params.retainedGeneration = Number(parsed.flags.get("--retained-generation"));
          if (params.discardRetainedChain === true && parsed.flags.get("--discard-retained-chain") !== true) throw new Error("Adoption discard requires explicit --discard-retained-chain --confirm.");
          params.discardRetainedChain = parsed.flags.get("--discard-retained-chain") === true;
          if (params.discardRetainedChain) {
            if (parsed.flags.get("--confirm") !== true) throw new Error("Adoption discard requires --confirm.");
            params.confirm = true;
          }
        }
        if (action === "export-settle") {
          if (parsed.flags.get("--confirm") !== true) throw new Error("Source settlement requires --confirm.");
          params.confirm = true;
        }
        const output = action === "export" ? parsed.flags.get("--out") as string : null;
        const outputFd = output === null ? null : openSync(output, "wx", 0o600);
        let completed = false;
        try {
          const result = await withClient(ctx, client => {
            if (!client.capabilities.includes("account.credentials.handoff.v1")) throw new RpcError("capability_missing", "Update Honeybee: account.credentials.handoff.v1 is required.");
            if ((action === "export-settle" || action === "adopt" && (params.retainedGeneration !== undefined || params.discardRetainedChain === true)) && !client.capabilities.includes("account.credentials.retained_recovery.v1")) throw new RpcError("capability_missing", "Update Honeybee: account.credentials.retained_recovery.v1 is required.");
            return client.request(`account.credentials.${handoffVerbs[action]}` as import("../../daemon/src/protocol.ts").RpcVerb, params, ACCOUNT_LIMITS_RPC_TIMEOUT_MS);
          });
          if (outputFd !== null) {
            try { writeFileSync(outputFd, JSON.stringify(result)); fsyncSync(outputFd); }
            catch { throw new Error("Could not save exported material; keep the source fenced and use credentials export-abort for this handoff before retrying."); }
            emit(ctx, ["Handoff material saved to the protected output file."], { saved: true }, false);
          } else emit(ctx, [JSON.stringify(result)], result, false);
          completed = true;
        } finally {
          if (outputFd !== null) closeSync(outputFd);
          if (!completed && output !== null) unlinkSync(output);
        }
        return 0;
      }
      const id = parsed.positional[3];
      if (!id || !["status", "enable", "refresh", "disable", "restore-native", "backup-status"].includes(action ?? "")) {
        throw new Error("Usage: hive account credentials <status|enable|refresh|disable|backup-status|restore-native> <account>");
      }
      if (action === "restore-native" || action === "backup-status") {
        const result = await withClient(ctx, c => {
          if (!c.capabilities.includes("account.credentials.native_backup.v1")) throw new RpcError("capability_missing", "Update Honeybee: account.credentials.native_backup.v1 is required.");
          return c.request<Record<string, unknown>>(action === "restore-native" ? "account.credentials.restoreNative" : "account.credentials.nativeBackup", { id }, ACCOUNT_LIMITS_RPC_TIMEOUT_MS);
        });
        emit(ctx, [action === "restore-native" ? `${id}: native backup restored; validate or log in before placing work` : `${id}: native backup ${result.exists ? `exists from ${new Date(result.backedUpAt as number).toISOString()}` : "absent"}`], result, false);
        return 0;
      }
      const result = await withClient(ctx, async c => {
        if ((action === "enable" || action === "refresh") && !c.capabilities.includes("account.credentials.muse_authority.v1")) {
          const value = await c.request<AccountGetResult>("account.get", { id });
          if (value.account.harness === "muse") throw new RpcError("capability_missing", "Update Honeybee: account.credentials.muse_authority.v1 is required.");
        }
        if (action === "status" && !c.capabilities.includes("account.credentials.status.v2")) throw new RpcError("capability_missing", "Update Honeybee: account.credentials.status.v2 is required.");
        return c.request<import("../../core/src/index.ts").AccountCredentialAuthority | import("../../core/src/index.ts").AccountCredentialAuthorityStatus>(
        `account.credentials.${action}` as import("../../daemon/src/protocol.ts").RpcVerb,
        { id, ...(action === "status" ? {} : { idempotencyKey: key ?? randomUUID() }) }, ACCOUNT_LIMITS_RPC_TIMEOUT_MS);
      });
      if (action === "status") {
        const backup = await withClient(ctx, c => {
          if (!c.capabilities.includes("account.credentials.native_backup.v1")) throw new RpcError("capability_missing", "Update Honeybee: account.credentials.native_backup.v1 is required.");
          return c.request<{ exists: boolean; backedUpAt: number | null }>("account.credentials.nativeBackup", { id });
        });
        emit(ctx, [...renderCredentialAuthority(id, result), `  native backup: ${backup.exists ? `exists from ${new Date(backup.backedUpAt!).toISOString()}` : "absent"}`], { authority: result, nativeBackup: backup }, false);
      } else emit(ctx, renderCredentialAuthority(id, result), result, false);
      return 0;
    }
    case "capture": {
      const id = parsed.positional[2];
      if (!id) throw new Error(ACCOUNT_USAGE);
      const replaceAccount = parsed.flags.get("--replace-account") === true;
      const r = await withClient(ctx, (c) => c.request<AccountCaptureResult>("account.capture", { id, idempotencyKey: key, ...(replaceAccount ? { replaceAccount: true } : {}) }));
      emit(
        ctx,
        [
          confirm(
            "ok",
            "captured",
            `${r.account.id} from ${r.source === "external" ? "the provider credential store" : "its account home"} (${r.captured.join(", ")})`,
            r.deduped,
          ),
        ],
        r,
        false,
      );
      return 0;
    }
    case "restored": {
      const id = parsed.positional[2];
      if (!id) throw new Error(ACCOUNT_USAGE);
      const r = await withClient(ctx, (c) => c.request<AccountCredentialsRestoredResult>("account.credentialsRestored", { id, idempotencyKey: key }));
      emit(
        ctx,
        [
          confirm(
            "ok",
            "restored",
            `${r.account.id}: ${r.clearedBeeIds.length} flag(s) cleared, ${r.resumingBeeIds.length} interrupted turn(s) continuing`
              + (r.blockedBeeIds.length > 0 ? `, ${r.blockedBeeIds.length} still failing on this same credential` : ""),
            r.deduped,
          ),
        ],
        r,
        false,
      );
      return 0;
    }
    case "interruptions": {
      const id = parsed.positional[2];
      const r = await withClient(ctx, (c) => c.request<AccountInterruptionsResult>("account.interruptions", id ? { id } : {}));
      emit(
        ctx,
        r.interruptions.length === 0
          ? ["no auth-interrupted turns"]
          : r.interruptions.map((row) =>
            `${row.id}  ${row.state.padEnd(10)} bee=${row.beeId} account=${row.account} gen=${row.generation} progress=${row.turnProgress}`
              + (row.continuationKind ? ` ${row.continuationKind}=${row.continuationMessageIds.join(",")}` : "")
              + (row.restoredBy ? ` by=${row.restoredBy}` : "")
              + (row.settleReason ? ` (${row.settleReason})` : "")),
        r,
        false,
      );
      return 0;
    }
    case "verify": {
      const id = parsed.positional[2];
      if (!id) throw new Error(ACCOUNT_USAGE);
      const r = await withClient(ctx, (c) => c.request<AccountVerifyResult>("account.verify", { id, idempotencyKey: key }, ACCOUNT_LIMITS_RPC_TIMEOUT_MS));
      emit(ctx, renderAccountVerify(r), r, false);
      return r.outcome === "verified" ? 0 : 1;
    }
    case "limits": {
      const id = parsed.positional[2];
      const r = await withClient(ctx, (c) =>
        c.request<AccountLimitsResult>("account.limits", id ? { id } : {}, ACCOUNT_LIMITS_RPC_TIMEOUT_MS),
      );
      emit(ctx, renderAccountLimits(r.limits), r, false);
      return 0;
    }
    case "reset": {
      const id = parsed.positional[2];
      const creditId = parsed.flags.get("--credit-id") as string | undefined;
      if (!id || !key) throw new Error(ACCOUNT_USAGE);
      const r = await withClient(ctx, (c) => c.request<AccountResetLimitsResult>("account.resetLimits", {
        id,
        ...(creditId ? { creditId } : {}),
        idempotencyKey: key,
      }, ACCOUNT_LIMITS_RPC_TIMEOUT_MS));
      emit(ctx, [`${r.outcome}: ${r.limits.account} has ${r.limits.rateLimitResetCredits?.availableCount ?? "unknown"} reset credit(s) remaining`], r, false);
      return r.outcome === "reset" || r.outcome === "alreadyRedeemed" ? 0 : 1;
    }
    case "import": {
      const harness = parsed.positional[2];
      if (harness) {
        const penaltyFlag = parsed.flags.get("--penalty") as string | undefined;
        const r = await withClient(ctx, (c) => {
          if (!c.capabilities.includes("account.share.v1")) throw new RpcError("capability_missing", "Update Honeybee: account.share.v1 is required.");
          return c.request<AccountImportResult>("account.import", {
            harness,
            ...(typeof parsed.flags.get("--label") === "string" ? { label: parsed.flags.get("--label") as string } : {}),
            ...(typeof parsed.flags.get("--id") === "string" ? { id: parsed.flags.get("--id") as string } : {}),
            ...(penaltyFlag !== undefined ? { penalty: Number(penaltyFlag) } : {}),
            idempotencyKey: key,
          });
        });
        emit(ctx, [confirm("ok", r.created ? "adopted" : "already adopted", `account ${r.account.id} (${r.account.harness}; ${r.account.nativeLogin ?? `home ${r.account.homePath}`}) — ${r.source.files.join(", ")} in ${tildify(r.source.home)} stay as they are; status ${r.account.status}`, r.deduped)], r, false);
        return 0;
      }
      const root = parsed.flags.get("--root") as string | undefined;
      const dryRun = parsed.flags.get("--dry-run") === true;
      const r = await withClient(ctx, (c) => c.request<AccountImportRegistryResult>("account.importRegistry", { ...(root ? { root: resolve(root) } : {}), dryRun, idempotencyKey: key }));
      const lines: string[] = [];
      if (r.refusal) lines.push(`refused: ${r.refusal}`);
      lines.push(`${r.dryRun ? "dry-run: would import" : r.applied ? "imported" : "import"} ${r.counts.import} account(s), skip ${r.counts.skip} (from ${r.registryPath})`);
      for (const [harness, c] of Object.entries(r.byHarness)) lines.push(`  ${harness}: import ${c.import}, skip ${c.skip}`);
      for (const e of r.entries) {
        lines.push(`  ${e.action === "import" ? "+" : "="} ${e.id}  ${e.harness}${e.status === "paused" ? "  paused" : ""}${e.penalty ? `  penalty=${e.penalty}` : ""}  vaultCreds=${e.vaultHasCredentials ?? "?"} homeCreds=${e.homeHasCredentials ?? "?"}${e.reason ? `  (${e.reason})` : ""}${e.note ? `  note: ${e.note}` : ""}`);
      }
      if (r.backfill) lines.push(`backfill: bound ${r.backfill.bound.length} env-only bee(s); ${r.backfill.unmatched.length} unmatched`);
      emit(ctx, lines, r, false);
      return r.refusal ? 2 : 0;
    }
    case "backfill": {
      const dryRun = parsed.flags.get("--dry-run") === true;
      const r = await withClient(ctx, (c) => c.request<AccountBackfillResult>("account.backfill", { dryRun, idempotencyKey: key }));
      const lines = [
        `${r.dryRun ? "dry-run: would bind" : "bound"} ${r.bound.length} bee(s); ${r.unmatched.length} unmatched`,
        ...r.bound.map((b) => `  ${b.beeId} → ${b.account} (${b.home})`),
        ...r.unmatched.map((u) => `  ${u.beeId} unmatched home ${u.home}`),
      ];
      emit(ctx, lines, r, false);
      return 0;
    }
    default:
      throw new Error(ACCOUNT_USAGE);
  }
}

// ---------------------------------------------------------------------------
// v6 pre-flip verbs: rename, tag, interrupt, fork, children, ask/question, seal
// ---------------------------------------------------------------------------

async function cmdRename(ctx: CliContext, parsed: Parsed): Promise<number> {
  const [, needle, name] = parsed.positional;
  if (!needle || !name) throw new Error("usage: hive rename <bee> <new-name> [--idempotency-key k]");
  return withClient(ctx, async (c) => {
    const beeId = await resolveBee(c, needle);
    const r = await c.request<RenameResult>("bee.rename", { beeId, name, idempotencyKey: parsed.flags.get("--idempotency-key") as string | undefined });
    emit(ctx, [confirm(r.applied ? "ok" : "info", r.applied ? "renamed" : "unchanged", `${beeId} → ${JSON.stringify(r.bee.name)}`, r.deduped)], publicEnvRecords(r), false);
    return 0;
  });
}

async function cmdTag(ctx: CliContext, parsed: Parsed): Promise<number> {
  const needle = parsed.positional[1];
  const add = parsed.lists.get("--add") ?? [];
  const remove = parsed.lists.get("--remove") ?? [];
  if (!needle || (add.length === 0 && remove.length === 0)) {
    throw new Error("usage: hive tag <bee> [--add t]... [--remove t]... [--idempotency-key k]");
  }
  return withClient(ctx, async (c) => {
    const beeId = await resolveBee(c, needle);
    const r = await c.request<TagResult>("bee.tag", {
      beeId,
      ...(add.length > 0 ? { add } : {}),
      ...(remove.length > 0 ? { remove } : {}),
      ...(callerBeeIdFor(ctx.cfg.dataDir) ? { callerBeeId: callerBeeIdFor(ctx.cfg.dataDir) } : {}),
      idempotencyKey: parsed.flags.get("--idempotency-key") as string | undefined,
    });
    emit(
      ctx,
      [
        confirm(
          r.applied ? "ok" : "info",
          r.applied ? "tagged" : "unchanged",
          `${beeId}: ${JSON.stringify(r.bee.tags)}${r.added.length > 0 ? ` +${r.added.join(",")}` : ""}${r.removed.length > 0 ? ` -${r.removed.join(",")}` : ""}`,
          r.deduped,
        ),
      ],
      publicEnvRecords(r),
      false,
    );
    return 0;
  });
}

const GATEWAY_USAGE = "usage: hive gateway register <url> [--name apiary] [--token-issuer <issuer>] [--idempotency-key key] [--register] [--json] | hive gateway list";
const SKILLS_USAGE = "usage: hive skills install <dir> [--idempotency-key key] [--register] [--json] | hive skills status";

async function cmdGateway(ctx: CliContext, parsed: Parsed): Promise<number> {
  const action = parsed.positional[1];
  if (action === "list") {
    const info = await withClient(ctx, (c) => c.request<DeployInfoResult>("deployInfo"));
    const gateways = info.gateways ?? [];
    emit(ctx, gateways.length === 0 ? ["no registered gateways"] : gateways.map((g) => `${g.name}  ${g.url}${g.tokenIssuer ? `  issuer=${g.tokenIssuer}` : ""}  registered ${new Date(g.registeredAt).toISOString()}`), { gateways }, false);
    return 0;
  }
  const url = parsed.positional[2];
  if (action !== "register" || !url) throw new Error(GATEWAY_USAGE);
  const name = parsed.flags.get("--name");
  const tokenIssuer = parsed.flags.get("--token-issuer");
  const key = parsed.flags.get("--idempotency-key");
  const r = await withClient(ctx, async (c) => {
    if (!c.capabilities.includes("gateway.register.v1")) throw new RpcError("capability_missing", "Update Honeybee: gateway.register.v1 is required.");
    if (parsed.flags.get("--register") === true) await registerLocalTrust(ctx, c);
    return c.request<GatewayRegisterResult>("gateway.register", {
      url,
      ...(typeof name === "string" ? { name } : {}),
      ...(typeof tokenIssuer === "string" ? { tokenIssuer } : {}),
      ...(typeof key === "string" ? { idempotencyKey: key } : {}),
    });
  });
  emit(ctx, [confirm("ok", r.changed ? "registered" : "already registered", `gateway ${r.gateway.name} at ${r.gateway.url}; file ${tildify(r.file)}`, r.deduped)], r, false);
  return 0;
}

async function cmdSkills(ctx: CliContext, parsed: Parsed): Promise<number> {
  const action = parsed.positional[1];
  if (action === "status") {
    const info = await withClient(ctx, (c) => c.request<DeployInfoResult>("deployInfo"));
    const tree = info.skills ?? null;
    emit(ctx, [tree ? `skill tree ${tree.digest}  ${tree.files} files, ${tree.bytes} bytes, installed ${new Date(tree.installedAt).toISOString()}` : "no skill tree installed"], { skills: tree }, false);
    return 0;
  }
  const dir = parsed.positional[2];
  if (action !== "install" || !dir) throw new Error(SKILLS_USAGE);
  const tree = readSkillTreeFromDirectory(resolve(dir));
  const key = parsed.flags.get("--idempotency-key");
  const r = await withClient(ctx, async (c) => {
    if (!c.capabilities.includes("skills.install.v1")) throw new RpcError("capability_missing", "Update Honeybee: skills.install.v1 is required.");
    if (parsed.flags.get("--register") === true) await registerLocalTrust(ctx, c);
    return c.request<SkillsInstallResult>("skills.install", { tree, ...(typeof key === "string" ? { idempotencyKey: key } : {}) }, 300_000);
  });
  emit(ctx, [
    confirm("ok", r.changed ? "installed" : "already installed", `skill tree ${r.tree.digest} (${r.tree.files} files, ${r.tree.bytes} bytes)`, r.deduped),
    ...r.homes.map((home) => `  ${home.status === "installed" ? "+" : "="} ${home.account}  ${tildify(home.dir)}`),
  ], r, false);
  return 0;
}

const RUNTIME_USAGE = "usage: hive runtime status [--json] | hive runtime list [--json] | hive runtime install <archive.tar.gz> --descriptor <release.json> --signature <release.json.sig> [--idempotency-key key] [--json] | hive runtime activate <sha> [--idempotency-key key] [--json] | hive runtime probe [--json] | hive runtime prune [keep] [--idempotency-key key] [--json]";

function requireRuntimeUpdate(c: RpcClient): void {
  if (!c.capabilities.includes("runtime.update.v1")) throw new RpcError("capability_missing", "Update Honeybee: runtime.update.v1 is required.");
}

function runtimeJournalLine(entry: import("../../core/src/types.ts").RuntimeJournalEntry): string {
  const detail = Object.entries(entry.detail).filter(([, value]) => value !== undefined && value !== null && typeof value !== "object").map(([key, value]) => `${key}=${String(value)}`).join(" ");
  return `  ${new Date(entry.at).toISOString()}  ${entry.event.padEnd(9)}  ${entry.sha.slice(0, 12)}  by ${entry.by}${detail ? `  ${detail}` : ""}`;
}

async function cmdRuntime(ctx: CliContext, parsed: Parsed): Promise<number> {
  const action = parsed.positional[1];
  const key = parsed.flags.get("--idempotency-key");
  if (action === "status" || action === "list") {
    const status = await withClient(ctx, async (c) => { requireRuntimeUpdate(c); return c.request<RuntimeStatusResult>("runtime.status"); });
    const versionLine = (v: RuntimeVersion) => `  ${v.current ? "*" : v.previous ? "<" : " "} ${v.sha}  ${(v.version ?? "-").padEnd(28)}  ${(v.target ?? "-").padEnd(12)}  installed ${new Date(v.installedAt).toISOString()}${v.current ? "  current" : ""}${v.previous ? "  previous" : ""}`;
    if (action === "list") { emit(ctx, status.installed.length === 0 ? [`no versions installed under ${tildify(status.root)}`] : status.installed.map(versionLine), { root: status.root, current: status.current, previous: status.previous, installed: status.installed }, false); return 0; }
    emit(ctx, [
      `runtime root ${tildify(status.root)}`,
      `current  ${status.current ?? "none"}`,
      `previous ${status.previous ?? "none"}`,
      `running  ${status.running.sourceRevision ?? "unknown"} (${status.running.version})`,
      `store    schema ${status.store.schemaVersion}, min reader ${status.store.minReaderSchema}`,
      `node pin ${status.nodePin ? `${status.nodePin.version} (${status.nodePin.path})` : "none"}`,
      `keys     ${status.keys.trusted} trusted${status.keys.keyIds.length ? `: ${status.keys.keyIds.join(", ")}` : ""}`,
      `handover ${status.handover ? `${status.handover.fromSha ?? "none"} -> ${status.handover.toSha} at ${new Date(status.handover.at).toISOString()}, ${status.handover.runtimes.length} runtimes, ${status.handover.result ? `boot adopted ${status.handover.result.adopted}/${status.handover.result.expected} degraded ${status.handover.result.degraded}${status.handover.result.reverted ? " REVERTED" : ""}` : "successor not booted"}` : "none"}`,
      `marker   ${status.marker ? `handover.json to ${status.marker.toSha} from pid ${status.marker.fromPid} at ${new Date(status.marker.at).toISOString()}` : "none"}`,
      `installed (${status.installed.length}):`,
      ...status.installed.map(versionLine),
      `journal (last ${status.journal.length}):`,
      ...status.journal.map(runtimeJournalLine),
    ], status, false);
    return 0;
  }
  if (action === "install") {
    const archive = parsed.positional[2], descriptorPath = parsed.flags.get("--descriptor"), signaturePath = parsed.flags.get("--signature");
    if (!archive || typeof descriptorPath !== "string" || typeof signaturePath !== "string" || parsed.positional.length !== 3) throw new Error(RUNTIME_USAGE);
    const descriptor: unknown = JSON.parse(readFileSync(descriptorPath, "utf8"));
    const signature: unknown = JSON.parse(readFileSync(signaturePath, "utf8"));
    const r = await withClient(ctx, async (c) => {
      requireRuntimeUpdate(c);
      return c.request<RuntimeInstallResult>("runtime.install", { archive: realpathSync(archive), descriptor, signature, ...(typeof key === "string" ? { idempotencyKey: key } : {}) }, 600_000);
    });
    emit(ctx, [confirm("ok", r.changed ? "installed" : "already installed", `${r.sha} → ${tildify(r.installedDir)} (${r.bytes} bytes, key ${r.keyId})`, r.deduped)], r, false);
    return 0;
  }
  if (action === "activate") {
    const sha = parsed.positional[2];
    if (!sha || parsed.positional.length !== 3) throw new Error(RUNTIME_USAGE);
    const r = await withClient(ctx, async (c) => {
      requireRuntimeUpdate(c);
      return c.request<RuntimeActivateResult>("runtime.activate", { sha, ...(typeof key === "string" ? { idempotencyKey: key } : {}) }, 120_000);
    });
    emit(ctx, [confirm("ok", "activated", `${r.from ?? "none"} -> ${r.sha}; ${r.census.runtimes} live runtimes in the census (${r.census.degraded} degraded); ${r.service.platform} restarts ${r.service.label}`, r.deduped)], r, false);
    return 0;
  }
  if (action === "probe") {
    if (parsed.positional.length !== 2) throw new Error(RUNTIME_USAGE);
    const r = await withClient(ctx, async (c) => {
      requireRuntimeUpdate(c);
      return c.request<RuntimeProbeResult>("runtime.probe", { ...(typeof key === "string" ? { idempotencyKey: key } : {}) }, 180_000);
    });
    emit(ctx, [
      confirm("ok", "probe", `${r.handover ? `handover ${r.handover.adopted}/${r.handover.expected} adopted, ${r.handover.degraded} degraded, running ${r.handover.runningSha ?? "unknown"}` : "no handover recorded"}; canary ${r.canary.beeId} idle after ${r.canary.idleAfterMs} ms, deleted after ${r.canary.deletedAfterMs} ms; ${r.degraded} degraded now`, r.deduped),
    ], r, false);
    return 0;
  }
  if (action === "prune") {
    const keepArg = parsed.positional[2];
    if (parsed.positional.length > 3 || (keepArg !== undefined && !/^[0-9]+$/.test(keepArg))) throw new Error(RUNTIME_USAGE);
    const r = await withClient(ctx, async (c) => {
      requireRuntimeUpdate(c);
      return c.request<RuntimePruneResult>("runtime.prune", { ...(keepArg !== undefined ? { keep: Number(keepArg) } : {}), ...(typeof key === "string" ? { idempotencyKey: key } : {}) }, 600_000);
    });
    emit(ctx, [confirm("ok", "pruned", `${r.removed.length} removed, ${r.kept.length} kept`, r.deduped), ...r.removed.map((sha) => `  - ${sha}`), ...r.kept.map((sha) => `  = ${sha}`)], r, false);
    return 0;
  }
  throw new Error(RUNTIME_USAGE);
}

async function cmdReconnectTools(ctx: CliContext, parsed: Parsed): Promise<number> {
  const needle = parsed.positional[1];
  if (!needle) throw new Error("usage: hive reconnect-tools <bee> [--idempotency-key k] | hive reconnect-tools <bee> --command-id <id>");
  return withClient(ctx, async c => {
    const beeId = await resolveBee(c, needle);
    const commandId = parsed.flags.get("--command-id");
    const result = await c.request<import("../../daemon/src/protocol.ts").ReconnectToolsResult>(
      commandId === undefined ? "bee.reconnectTools" : "bee.reconnectTools.get",
      commandId === undefined ? { beeId, idempotencyKey: parsed.flags.get("--idempotency-key") } : { beeId, commandId: Number(commandId) },
    );
    emit(ctx, [`Reconnect tools: ${result.state} (command ${result.commandId}, generation ${result.generation})`, ...(result.error ? [result.error.message] : []), ...(result.receipt ? [result.receipt.modelTools === "refresh_pending_next_turn" ? "Reconnect requested; refresh pending the next normal turn." : "Generation changed; tools were not refreshed."] : [])], result, false);
    return result.state === "failed" ? 1 : 0;
  });
}

async function cmdInterrupt(ctx: CliContext, parsed: Parsed): Promise<number> {
  const needle = parsed.positional[1];
  if (!needle) throw new Error("usage: hive interrupt <bee> [--idempotency-key k]");
  return withClient(ctx, async (c) => {
    const beeId = await resolveBee(c, needle);
    const r = await c.request<InterruptResult>("bee.interrupt", { beeId, idempotencyKey: parsed.flags.get("--idempotency-key") as string | undefined });
    emit(
      ctx,
      [
        r.interrupted
          ? confirm("ok", "interrupt sent to", `${beeId} (generation ${r.generation})`, r.deduped)
          : confirm("info", "no interrupt for", `${beeId}: ${r.reason}`, r.deduped),
      ],
      r,
      false,
    );
    return 0;
  });
}

async function cmdThreadOperationControl(ctx: CliContext, parsed: Parsed): Promise<number> {
  const [, action, operationId] = parsed.positional;
  if (!operationId || (action !== "get" && action !== "retry")) throw new Error("usage: hive thread-operation get|retry <operation-id> [--idempotency-key key]");
  return withClient(ctx, async c => {
    const result = await c.request<import("../../daemon/src/protocol.ts").ThreadOperationGetResult>(action === "get" ? "thread.operation.get" : "thread.operation.retry", {
      operationId,
      ...(action === "retry" ? { idempotencyKey: parsed.flags.get("--idempotency-key") ?? randomUUID() } : {}),
    });
    emit(ctx, [`${result.operation.id}: ${result.operation.successorBeeId} (${result.operation.phase})${result.operation.failure ? `: ${result.operation.failure.code}` : ""}`], result, false);
    return 0;
  });
}

async function cmdThreadOperation(ctx: CliContext, parsed: Parsed): Promise<number> {
  const [command, needle] = parsed.positional;
  if (!needle) throw new Error("usage: hive thread-fork|thread-handoff <bee> [--instruction text] [--idempotency-key key]");
  const kind = command === "thread-fork" ? "fork" : "handoff";
  validateThreadArgs(parsed, kind === "handoff");
  return withClient(ctx, async c => {
    const beeId = await resolveBee(c, needle);
    const view = await c.request<ViewResult>("view", { beeId });
    const result = await c.request<import("../../daemon/src/protocol.ts").ThreadOperationResult>(kind === "fork" ? "thread.fork" : "thread.handoff", {
      beeId, sourceProviderSessionId: view.bee?.providerSessionId,
      idempotencyKey: parsed.flags.get("--idempotency-key") ?? randomUUID(),
      ...(parsed.flags.has("--name") ? { name: parsed.flags.get("--name") } : {}),
      ...(kind === "handoff" ? { instruction: parsed.flags.get("--instruction") } : {}),
    });
    emit(ctx, [`${result.operation.id}: ${result.operation.sourceBeeId} → ${result.operation.successorBeeId} (${result.operation.phase})`], result, false);
    return 0;
  });
}

function validateThreadArgs(parsed: Parsed, handoff: boolean): void {
  const allowed = new Set(["--name", "--idempotency-key", "--data-dir", "--config", "--socket", "--json", "--allow-foreign-daemon", ...(handoff ? ["--instruction"] : [])]);
  for (const flag of parsed.flags.keys()) if (!allowed.has(flag)) throw new Error(`${parsed.positional[0]} does not accept ${flag}`);
  if (parsed.positional.length !== 2 || parsed.tags.length || parsed.args.length || parsed.lists.size || parsed.rest !== null) throw new Error(`${parsed.positional[0]} accepts one source bee and documented options only`);
}

async function cmdFork(ctx: CliContext, parsed: Parsed): Promise<number> {
  const [, needle, ...promptParts] = parsed.positional;
  if (!needle) throw new Error("usage: hive fork <bee> [--name n] [--idempotency-key k]");
  if (promptParts.length || parsed.flags.has("--prompt") || parsed.flags.has("--instruction") || parsed.flags.has("--compact")) throw new Error("Fork is a plain conversation copy; use thread-handoff for instructed compaction");
  validateThreadArgs(parsed, false);
  return withClient(ctx, async (c) => {
    const beeId = await resolveBee(c, needle);
    const r = await c.request<ForkResult>("bee.fork", {
      beeId,
      ...(parsed.flags.has("--name") ? { name: parsed.flags.get("--name") as string } : {}),
      idempotencyKey: parsed.flags.get("--idempotency-key") as string | undefined,
    });
    emit(
      ctx,
      [
        confirm(
          "ok",
          r.deduped ? "already forked" : "forked",
          `${beeId} → ${r.beeId} (${r.bee.name}; command ${r.commandId}${r.status ? ` ${r.status}` : ""}${r.forkSeed ? `; forks session ${r.forkSeed}` : "; source had no session — boots fresh"}${r.messageId != null ? `; prompt message ${r.messageId}` : ""})`,
          r.deduped,
        ),
      ],
      publicEnvRecords(r),
      false,
    );
    return 0;
  });
}

/** `k=v` (string) or `k:=<json>` pairs from a repeatable flag. */
function kvPairs(values: string[] | undefined, flag: string): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const raw of values ?? []) {
    const json = raw.indexOf(":=");
    const eq = raw.indexOf("=");
    if (json > 0 && (eq < 0 || json < eq)) {
      const key = raw.slice(0, json);
      try {
        out[key] = JSON.parse(raw.slice(json + 2));
      } catch {
        throw new Error(`${flag} ${key}: value after := must be JSON`);
      }
      continue;
    }
    if (eq <= 0) throw new Error(`${flag} expects key=value (or key:=json), got '${raw}'`);
    out[raw.slice(0, eq)] = raw.slice(eq + 1);
  }
  return out;
}

function actionLine(a: ActionView): string {
  const status = a.status === "succeeded" ? "ok" : a.status === "failed" ? "err" : "info";
  const where = a.status === "waiting" ? ` (${a.waitingReason}${a.waitingDetail ? `: ${a.waitingDetail}` : ""})` : a.hold ? ` (held: ${a.hold.reason}${a.hold.actionId ? ` by ${a.hold.actionId}` : ""})` : "";
  const detail = a.failure ? ` — ${a.failure.code}: ${a.failure.detail}` : a.result ? ` — ${Object.entries(a.result.outputs).map(([k, v]) => `${k}=${typeof v === "string" ? v : JSON.stringify(v)}`).join(" ")}` : "";
  return confirm(status, `${a.status}${where}`, `#${a.position} ${a.kind}@${a.definitionVersion} ${a.id} attempt ${a.attempt}${detail}`);
}

/**
 * `hive action …` — the per-bee action queue (capability bee.actions.v1).
 * `report` is the bee-side verb (the token comes from the delivered
 * instruction; the bee is HIVE_BEE_ID unless --bee is given).
 */
async function cmdAction(ctx: CliContext, parsed: Parsed): Promise<number> {
  const usage = [
    "usage: hive action list [--bee b] [--status s]",
    "       hive action get <actionId> | action definitions",
    "       hive action enqueue <bee> <kind> [--input k=v|k:=json]... [--title t] [--idempotency-key k]",
    "       hive action enqueue <bee> --items-json '[{\"kind\":\"commit\"},{\"kind\":\"land\",\"inputs\":{\"targetBranch\":\"main\",\"commit\":{\"$ref\":{\"item\":0,\"output\":\"commitSha\"}}}}]'",
    "       hive action cancel <actionId> [--force]   (queued or failed actions; --force for delivered/in-flight attempts) | action retry <actionId> [--force]",
    "       hive action complete <actionId> [--output k=v]... [--detail d]   (operator: mark a running, waiting-on-input or failed agent action succeeded; commit fills commitSha from the checkout HEAD)",
    "       hive action pause <bee> | action resume <bee> | action reorder <bee> <actionId>...",
    "       hive action report <actionId> --attempt n --token t (--succeeded [--output k=v]... | --failed [--code c] [--detail d] | --uncertain [--detail d] | --ask \"question\" [--option o]... | --progress \"note\") [--bee b]",
    "       hive action claim --executor <name> [--kind k] [--bee b] [--action id]",
  ].join("\n");
  const sub = parsed.positional[1];
  const key = parsed.flags.get("--idempotency-key") as string | undefined;
  switch (sub) {
    case "list":
      return withClient(ctx, async (c) => {
        const beeFlag = parsed.flags.get("--bee") as string | undefined;
        const beeId = beeFlag ? await resolveBee(c, beeFlag) : undefined;
        const status = parsed.flags.get("--status") as string | undefined;
        const r = await c.request<ActionListResult>("action.list", { ...(beeId ? { beeId } : {}), ...(status ? { statuses: [status] } : {}) });
        emit(ctx, r.actions.length === 0 ? [dim("no actions")] : r.actions.map(actionLine), r, false);
        return 0;
      });
    case "get": {
      const actionId = parsed.positional[2];
      if (!actionId) throw new Error(usage);
      return withClient(ctx, async (c) => {
        const r = await c.request<ActionGetResult>("action.get", { actionId });
        emit(ctx, [actionLine(r.action)], r, false);
        return 0;
      });
    }
    case "definitions":
      return withClient(ctx, async (c) => {
        const r = await c.request<ActionDefinitionsResult>("action.definitions", {});
        emit(ctx, r.definitions.map((d) => `${d.kind}@${d.version} ${dim(`[${d.executor}]`)} ${d.title} — ${d.description}`), r, false);
        return 0;
      });
    case "enqueue": {
      const needle = parsed.positional[2];
      const kind = parsed.positional[3];
      const itemsJson = parsed.flags.get("--items-json") as string | undefined;
      if (!needle || (!kind && !itemsJson)) throw new Error(usage);
      let items: unknown;
      if (itemsJson) {
        items = JSON.parse(itemsJson);
      } else {
        const inputs = kvPairs(parsed.lists.get("--input"), "--input");
        const title = parsed.flags.get("--title") as string | undefined;
        items = [{ kind, inputs, ...(title ? { title } : {}) }];
      }
      return withClient(ctx, async (c) => {
        const beeId = await resolveBee(c, needle);
        const r = await c.request<ActionEnqueueResult>("action.enqueue", { beeId, idempotencyKey: key ?? randomUUID(), items });
        emit(ctx, [confirm("ok", r.deduped ? "accepted (replayed)" : "accepted", `${r.actions.length} action(s) on ${beeId}${r.queue.paused ? " (queue paused)" : ""}`, r.deduped), ...r.actions.map(actionLine)], r, false);
        return 0;
      });
    }
    case "cancel":
    case "retry": {
      const actionId = parsed.positional[2];
      if (!actionId) throw new Error(usage);
      return withClient(ctx, async (c) => {
        const force = parsed.flags.get("--force") === true;
        const r = await c.request<ActionCancelResult | ActionRetryResult>(sub === "cancel" ? "action.cancel" : "action.retry", { actionId, force, ...(key ? { idempotencyKey: key } : {}) });
        emit(ctx, [confirm("ok", sub === "cancel" ? "cancelled" : "retried", `${actionId} is ${r.action.status} (attempt ${r.action.attempt})`, r.deduped), actionLine(r.action)], r, false);
        return 0;
      });
    }
    case "complete": {
      const actionId = parsed.positional[2];
      if (!actionId) throw new Error(usage);
      const outputs = kvPairs(parsed.lists.get("--output"), "--output");
      for (const [name, value] of Object.entries(outputs)) {
        if (typeof value !== "string") throw new Error(`action complete: --output ${name} must be a plain k=v string\n${usage}`);
      }
      const detail = parsed.flags.get("--detail") as string | undefined;
      return withClient(ctx, async (c) => {
        const r = await c.request<ActionCompleteResult>("action.complete", { actionId, outputs, ...(detail !== undefined ? { detail } : {}), ...(key ? { idempotencyKey: key } : {}) });
        emit(ctx, [confirm("ok", r.applied ? "completed" : "already closed", `${actionId} is ${r.action.status} (attempt ${r.action.attempt})`, r.deduped), actionLine(r.action)], r, false);
        return 0;
      });
    }
    case "pause":
    case "resume": {
      const needle = parsed.positional[2];
      if (!needle) throw new Error(usage);
      return withClient(ctx, async (c) => {
        const beeId = await resolveBee(c, needle);
        const r = await c.request<ActionQueueControlResult>(sub === "pause" ? "action.queue.pause" : "action.queue.resume", { beeId, ...(key ? { idempotencyKey: key } : {}) });
        emit(ctx, [confirm("ok", `queue ${r.queue.paused ? "paused" : "running"}`, `${beeId}${r.applied ? "" : " (unchanged)"}`, r.deduped)], r, false);
        return 0;
      });
    }
    case "reorder": {
      const needle = parsed.positional[2];
      const order = parsed.positional.slice(3);
      if (!needle || order.length === 0) throw new Error(usage);
      return withClient(ctx, async (c) => {
        const beeId = await resolveBee(c, needle);
        const r = await c.request<ActionReorderResult>("action.reorder", { beeId, order, ...(key ? { idempotencyKey: key } : {}) });
        emit(ctx, [confirm("ok", "reordered", beeId, r.deduped), ...r.actions.filter((a) => a.status === "queued").map(actionLine)], r, false);
        return 0;
      });
    }
    case "report": {
      const actionId = parsed.positional[2];
      const attempt = numFlag(parsed, "--attempt", NaN);
      const token = parsed.flags.get("--token") as string | undefined;
      if (!actionId || !Number.isInteger(attempt) || !token) throw new Error(usage);
      const ask = parsed.flags.get("--ask") as string | undefined;
      const progress = parsed.flags.get("--progress") as string | undefined;
      const outcome = parsed.flags.get("--succeeded") === true ? "succeeded" : parsed.flags.get("--failed") === true ? "failed" : parsed.flags.get("--uncertain") === true ? "uncertain" : null;
      const kinds = [ask !== undefined, progress !== undefined, parsed.flags.get("--succeeded") === true, parsed.flags.get("--failed") === true, parsed.flags.get("--uncertain") === true].filter(Boolean).length;
      if (kinds !== 1) throw new Error(`action report: pass exactly one of --succeeded | --failed | --uncertain | --ask | --progress\n${usage}`);
      const detail = parsed.flags.get("--detail") as string | undefined;
      const code = parsed.flags.get("--code") as string | undefined;
      const executor = parsed.flags.get("--executor") as string | undefined;
      return withClient(ctx, async (c) => {
        const beeId = executor ? null : await targetBee(c, parsed, "action report");
        const body: Record<string, unknown> = { actionId, attempt, token, ...(beeId ? { beeId } : {}), ...(executor ? { executor } : {}), ...(key ? { idempotencyKey: key } : {}) };
        if (ask !== undefined) {
          const options = parsed.lists.get("--option");
          Object.assign(body, { kind: "question", question: { text: ask, ...(options && options.length > 0 ? { options } : {}) } });
        } else if (progress !== undefined) {
          Object.assign(body, { kind: "progress", note: progress });
        } else {
          Object.assign(body, {
            kind: "result",
            outcome,
            ...(outcome === "succeeded" ? { outputs: kvPairs(parsed.lists.get("--output"), "--output") } : {}),
            ...(detail !== undefined ? { detail } : {}),
            ...(outcome === "failed" ? { failure: { ...(code ? { code } : {}), ...(detail ? { detail } : {}) } } : {}),
          });
        }
        const r = await c.request<ActionReportResult>("action.report", body);
        const what = ask !== undefined ? `asked question ${r.question?.id ?? "?"} (the answer arrives in your mailbox)` : progress !== undefined ? "progress noted" : `${outcome} recorded`;
        emit(ctx, [confirm("ok", r.applied ? "reported" : "reported (already recorded)", `${actionId} attempt ${attempt}: ${what}; action is ${r.action.status}`, r.deduped)], r, false);
        return 0;
      });
    }
    case "claim": {
      const executor = parsed.flags.get("--executor") as string | undefined;
      if (!executor) throw new Error(usage);
      return withClient(ctx, async (c) => {
        const beeFlag = parsed.flags.get("--bee") as string | undefined;
        const beeId = beeFlag ? await resolveBee(c, beeFlag) : undefined;
        const kind = parsed.flags.get("--kind") as string | undefined;
        const actionId = parsed.flags.get("--action") as string | undefined;
        const r = await c.request<ActionClaimResult>("action.claim", { executor, ...(beeId ? { beeId } : {}), ...(kind ? { kinds: [kind] } : {}), ...(actionId ? { actionId } : {}) });
        if (!r.claim) {
          emit(ctx, [dim("nothing to claim")], r, false);
          return 0;
        }
        emit(ctx, [confirm("ok", r.claim.deduped ? "claimed (replayed)" : "claimed", `${r.claim.action.id} attempt ${r.claim.attempt} token ${r.claim.token}`, r.claim.deduped), actionLine(r.claim.action)], r, false);
        return 0;
      });
    }
    default:
      throw new Error(usage);
  }
}

/**
 * `hive handoff <bee> --to <agent> [--model m | --args -- …] [--account a]
 * [-p instruction] [--now] [--idempotency-key k] [--wait]` — the SAME bee on a
 * fresh provider thread, optionally on another harness (Codex → Claude).
 * `hive handoff get <id>` reads a receipt; `hive handoff status <bee>` the
 * bee's latest one. Fork stays the separate verb that creates ANOTHER bee.
 */
async function cmdHandoff(ctx: CliContext, parsed: Parsed): Promise<number> {
  const usage = "usage: hive handoff <bee> --to <agent> [--model m] [--args -- <args…>] [--account a|auto|rr|none] [-p instruction] [--now] [--idempotency-key k] [--wait [--timeout ms]] | handoff get <handoffId> | handoff status <bee>";
  const sub = parsed.positional[1];
  if (sub === "get") {
    const handoffId = parsed.positional[2];
    if (!handoffId) throw new Error(usage);
    return withClient(ctx, async (c) => {
      const r = await c.request<BeeHandoffGetResult>("bee.handoff.get", { handoffId });
      emit(ctx, renderHandoffLines(r), r, false);
      return 0;
    });
  }
  if (sub === "status") {
    const needle = parsed.positional[2];
    if (!needle) throw new Error(usage);
    return withClient(ctx, async (c) => {
      const beeId = await resolveBee(c, needle);
      const view = await c.request<ViewResult>("view", { beeId });
      if (!view.handoff) {
        emit(ctx, [confirm("info", "no handoff", `${beeId} has never been handed off`)], { beeId, handoff: null }, false);
        return 0;
      }
      emit(ctx, renderHandoffLines(view.handoff), view.handoff, false);
      return 0;
    });
  }
  const needle = sub;
  const to = parsed.flags.get("--to") as string | undefined;
  if (!needle || !to) throw new Error(usage);
  const model = parsed.flags.get("--model") as string | undefined;
  const explicitArgs = parsed.rest ?? (parsed.args.length > 0 ? parsed.args : undefined);
  if (model !== undefined && explicitArgs !== undefined) throw new Error(`handoff: pass either --model or -- <args…>, not both\n${usage}`);
  const accountFlag = parsed.flags.get("--account") as string | undefined;
  const instruction = (parsed.flags.get("-p") ?? parsed.flags.get("--prompt") ?? parsed.flags.get("--instruction")) as string | undefined;
  const stopAt = parsed.flags.get("--now") === true ? "now" : "idle";
  const wait = parsed.flags.get("--wait") === true;
  const timeoutMs = numFlag(parsed, "--timeout", 600_000);
  return withClient(ctx, async (c) => {
    const { views, matched } = await viewsMatching(c, needle);
    const beeId = resolveBeeIn(views, needle, matched);
    const current = views.find((v) => v.bee?.id === beeId);
    if (!current?.bee) throw new Error(`handoff: bee ${beeId} not found`);
    const generation = current.runtime?.generation ?? 0;
    const target: Record<string, unknown> = { agent: to };
    if (explicitArgs !== undefined) target.args = explicitArgs;
    else if (model !== undefined) target.args = withModelArg(to, to === current.bee.agent ? current.bee.args : null, model);
    if (accountFlag !== undefined) target.account = accountFlag === "none" ? null : accountFlag;
    const r = await c.request<BeeHandoffResult>("bee.handoff", {
      beeId,
      idempotencyKey: (parsed.flags.get("--idempotency-key") as string | undefined) ?? randomUUID(),
      expected: { generation, agent: current.bee.agent },
      target,
      ...(instruction !== undefined ? { instruction } : {}),
      stopAt,
    });
    if (!wait) {
      emit(ctx, [confirm("ok", r.deduped ? `handoff ${r.phase} (replayed)` : `handoff ${r.phase}`, `${beeId} ${r.from.agent} → ${r.to.agent} (${r.id}; stops at ${r.stopAt})`, r.deduped)], r, false);
      return 0;
    }
    const deadline = Date.now() + timeoutMs;
    let latest = r;
    while (latest.phase !== "complete" && latest.phase !== "failed") {
      if (Date.now() > deadline) {
        ctx.io.err(`${red(bold("timeout:"))} handoff ${latest.id} still ${latest.phase} after ${timeoutMs}ms`);
        emit(ctx, [], latest, false);
        return 1;
      }
      await new Promise((resolve) => setTimeout(resolve, 200));
      latest = await c.request<BeeHandoffGetResult>("bee.handoff.get", { handoffId: r.id });
    }
    emit(ctx, renderHandoffLines(latest), latest, false);
    return latest.phase === "complete" ? 0 : 1;
  });
}

function renderHandoffLines(h: BeeHandoffResult): string[] {
  const lines = [
    confirm(
      h.phase === "failed" ? "err" : h.phase === "complete" ? "ok" : "info",
      `handoff ${h.phase}`,
      `${h.beeId} ${h.from.agent} → ${h.to.agent} (${h.id}; source gen ${h.sourceGeneration}${h.targetGeneration != null ? ` → target gen ${h.targetGeneration}` : ""})`,
      h.deduped,
    ),
  ];
  if (h.failure) lines.push(`  ${red("failure:")} ${h.failure.stage}/${h.failure.code} — ${h.failure.detail}`);
  if (h.seedMessageId != null) lines.push(`  ${dim("seed message")} ${h.seedMessageId}`);
  if (h.context) {
    lines.push(`  ${dim("context")} ${h.context.summarizer}: ${h.context.recentTurns.length} recent turns, ${h.context.completedWork.length} completed, ${h.context.outstandingWork.length} outstanding, ${h.context.mailbox.queuedMessageIds.length} queued messages follow`);
  }
  return lines;
}

async function cmdChildren(ctx: CliContext, parsed: Parsed): Promise<number> {
  const needle = parsed.positional[1];
  if (!needle) throw new Error("usage: hive children <bee>");
  const { result, stale } = await readPath(
    ctx,
    async (c) => {
      return c.request<ChildrenResult>("bee.children", { beeId: await resolveBee(c, needle) });
    },
    (store) => {
      const beeId = resolveBeeIn(store.list(null), needle);
      return { beeId, children: store.children(beeId) };
    },
  );
  emit(ctx, () => renderBeeList(result.children, stale, "children"), result, stale);
  return 0;
}

/** The bee a bee-side verb (ask/seal) targets: --bee, else HIVE_BEE_ID. */
async function targetBee(c: RpcClient, parsed: Parsed, verb: string): Promise<string> {
  const flag = parsed.flags.get("--bee") as string | undefined;
  if (flag) {
    return resolveBee(c, flag);
  }
  const self = selfBeeId();
  if (!self) throw new Error(`hive ${verb}: not running inside a bee (HIVE_BEE_ID unset) — pass --bee <bee>`);
  return self;
}

async function cmdAsk(ctx: CliContext, parsed: Parsed): Promise<number> {
  const text = parsed.positional.slice(1).join(" ");
  if (text.length === 0) throw new Error("usage: hive ask <question…> [--option o]... [--bee b] [--idempotency-key k]");
  const options = parsed.lists.get("--option");
  return withClient(ctx, async (c) => {
    const beeId = await targetBee(c, parsed, "ask");
    const r = await c.request<QuestionAskResult>("question.ask", {
      beeId,
      text,
      ...(options && options.length > 0 ? { options } : {}),
      idempotencyKey: parsed.flags.get("--idempotency-key") as string | undefined,
    });
    emit(
      ctx,
      [
        confirm(
          "ok",
          "asked",
          `question ${r.question.id} (the answer arrives in your mailbox as "[answer to question ${r.question.id}] …")`,
          r.deduped,
        ),
      ],
      r,
      false,
    );
    return 0;
  });
}

async function cmdQuestion(ctx: CliContext, parsed: Parsed): Promise<number> {
  const sub = parsed.positional[1];
  const usage = "usage: hive question list [--bee b] [--open] | question answer <question-id> <answer…> [--by who]";
  switch (sub) {
    case "list": {
      const open = parsed.flags.get("--open") === true ? true : undefined;
      const beeFlag = parsed.flags.get("--bee") as string | undefined;
      const { result, stale } = await readPath(
        ctx,
        async (c) => {
          const beeId = beeFlag ? await resolveBee(c, beeFlag) : undefined;
          return c.request<QuestionListResult>("question.list", { ...(beeId ? { beeId } : {}), ...(open !== undefined ? { open } : {}) });
        },
        (store) => {
          const beeId = beeFlag ? resolveBeeIn(store.list(null), beeFlag) : undefined;
          return { questions: store.questions({ ...(beeId ? { beeId } : {}), ...(open !== undefined ? { open } : {}) }) };
        },
      );
      const lines =
        result.questions.length === 0
          ? [`${stale ? "stale: " : ""}${dim("no questions")}`]
          : result.questions.map((q) => questionLine(q, stale));
      emit(ctx, lines, result, stale);
      return 0;
    }
    case "answer":
      return cmdAnswer(ctx, { ...parsed, positional: parsed.positional.slice(1) });
    default:
      throw new Error(usage);
  }
}

async function cmdAnswer(ctx: CliContext, parsed: Parsed): Promise<number> {
  const [, questionId, ...answerParts] = parsed.positional;
  const answer = answerParts.join(" ");
  if (!questionId || answer.length === 0) throw new Error("usage: hive answer <question-id> <answer…> [--by who] [--idempotency-key k]");
  return withClient(ctx, async (c) => {
    const r = await c.request<QuestionAnswerResult>("question.answer", {
      questionId,
      answer,
      idempotencyKey: parsed.flags.get("--idempotency-key") as string | undefined,
    });
    emit(
      ctx,
      [
        confirm(
          "ok",
          "answered",
          `question ${questionId} → delivered to ${r.question.beeId} as message ${r.messageId}${r.commandId != null ? ` (wake command ${r.commandId})` : ""}${parsed.flags.has("--by") ? ` (display label: ${JSON.stringify(parsed.flags.get("--by"))})` : ""}`,
          r.deduped,
        ),
      ],
      r,
      false,
    );
    return 0;
  });
}

/**
 * `hive seal "<title>" --body <text> [--ref r]... [--bee b]` (create; the
 * bee defaults to HIVE_BEE_ID) · `seal list [--bee b]` · `seal get <id>`.
 */
async function cmdSeal(ctx: CliContext, parsed: Parsed): Promise<number> {
  const sub = parsed.positional[1];
  const usage = "usage: hive seal <title> [--body text] [--ref r]... [--bee b] | seal list [--bee b] | seal get <seal-id>";
  if (!sub) throw new Error(usage);
  if (sub === "list") {
    const beeFlag = parsed.flags.get("--bee") as string | undefined;
    const { result, stale } = await readPath(
      ctx,
      async (c) => {
        const beeId = beeFlag ? await resolveBee(c, beeFlag) : undefined;
        return c.request<SealListResult>("seal.list", beeId ? { beeId } : {});
      },
      (store) => {
        const beeId = beeFlag ? resolveBeeIn(store.list(null), beeFlag) : undefined;
        return { seals: store.seals(beeId ? { beeId } : {}) };
      },
    );
    const lines =
      result.seals.length === 0 ? [`${stale ? "stale: " : ""}${dim("no seals")}`] : result.seals.map((sl) => sealLine(sl, stale));
    emit(ctx, lines, result, stale);
    return 0;
  }
  if (sub === "get") {
    const id = parsed.positional[2];
    if (!id) throw new Error(usage);
    const { result, stale } = await readPath(
      ctx,
      (c) => c.request<SealGetResult>("seal.get", { sealId: id }),
      (store) => {
        const seal = store.seal(id);
        if (!seal) throw new RpcError("seal_not_found", `seal not found: ${id}`);
        return { seal };
      },
    );
    emit(ctx, renderSealGet(result.seal, stale), result, stale);
    return 0;
  }
  const title = sub;
  const body = (parsed.flags.get("--body") as string | undefined) ?? (parsed.rest ? parsed.rest.join(" ") : "");
  const refs = parsed.lists.get("--ref") ?? [];
  return withClient(ctx, async (c) => {
    const beeId = await targetBee(c, parsed, "seal");
    const r = await c.request<SealCreateResult>("seal.create", {
      beeId,
      title,
      body,
      ...(refs.length > 0 ? { refs } : {}),
      idempotencyKey: parsed.flags.get("--idempotency-key") as string | undefined,
    });
    emit(
      ctx,
      [confirm("ok", "sealed", `${r.seal.id} for ${beeId} (generation ${r.seal.generation ?? "-"}): ${r.seal.title}`, r.deduped)],
      r,
      false,
    );
    return 0;
  });
}

async function resolveTaskList(c: RpcClient, raw: string): Promise<string> {
  const parsed = parseTaskListRef(raw);
  if (parsed.kind === "shared") return `shared:${parsed.name}`;
  return beeTaskList(await resolveBee(c, parsed.name));
}

function resolveAutoFlag(parsed: Parsed): boolean | undefined {
  const auto = parsed.flags.get("--auto") === true;
  const noAuto = parsed.flags.get("--no-auto") === true;
  if (auto && noAuto) throw new Error("task: --auto and --no-auto are mutually exclusive");
  if (auto) return true;
  if (noAuto) return false;
  return undefined;
}

async function cmdTask(ctx: CliContext, parsed: Parsed): Promise<number> {
  const sub = parsed.positional[1];
  const usage =
    "usage: hive task <add|ls|show|start|done|block|cancel|claim|mv|edit|supply|lists>";
  if (!sub) throw new Error(usage);
  switch (sub) {
    case "add":
      return cmdTaskAdd(ctx, parsed);
    case "ls":
    case "list":
      return cmdTaskLs(ctx, parsed);
    case "show":
      return cmdTaskShow(ctx, parsed);
    case "start":
    case "done":
    case "block":
    case "cancel":
      return cmdTaskTransition(ctx, parsed, sub);
    case "claim":
      return cmdTaskClaim(ctx, parsed);
    case "mv":
      return cmdTaskMv(ctx, parsed);
    case "edit":
      return cmdTaskEdit(ctx, parsed);
    case "supply":
      return cmdTaskSupply(ctx, parsed);
    case "lists":
      return cmdTaskLists(ctx, parsed);
    default:
      throw new Error(usage);
  }
}

async function cmdTaskAdd(ctx: CliContext, parsed: Parsed): Promise<number> {
  const listRef = parsed.positional[2];
  const title = parsed.flags.get("--prompt") as string | undefined;
  if (!listRef || !title) {
    throw new Error(
      "usage: hive task add <list> -p <title> [--body md] [--auto|--no-auto] [--context-json json] [--quest id] [--sender bee|--sender-human name]",
    );
  }
  return withClient(ctx, async (c) => {
    const list = await resolveTaskList(c, listRef);
    const body = parsed.flags.get("--body") as string | undefined;
    const questId = parsed.flags.get("--quest") as string | undefined;
    const auto = resolveAutoFlag(parsed);
    const contextRaw = parsed.flags.get("--context-json") as string | undefined;
    let context: Record<string, unknown> | undefined;
    if (contextRaw) {
      try {
        context = JSON.parse(contextRaw) as Record<string, unknown>;
      } catch (err) {
        throw new Error(`task add: --context-json is not valid JSON: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
    const human = parsed.flags.get("--sender-human") as string | undefined;
    const senderBee = parsed.flags.get("--sender") as string | undefined;
    if (human && senderBee) throw new Error("task: --sender and --sender-human are mutually exclusive");
    let originKind: "user" | "self" | "bee" = "user";
    let originSender = "operator";
    if (human) {
      originSender = human;
    } else if (senderBee) {
      originSender = await resolveBee(c, senderBee);
      originKind = list === beeTaskList(originSender) ? "self" : "bee";
    } else {
      const self = selfBeeId();
      if (self) {
        originSender = self;
        originKind = list === beeTaskList(self) ? "self" : "bee";
      }
    }
    const r = await c.request<TaskAddResult>("task.add", {
      list,
      title,
      originKind,
      originSender,
      ...(body !== undefined ? { body } : {}),
      ...(auto !== undefined ? { auto } : {}),
      ...(questId !== undefined ? { questId } : {}),
      ...(context !== undefined ? { context } : {}),
      idempotencyKey: parsed.flags.get("--idempotency-key") as string | undefined,
    });
    emit(
      ctx,
      [confirm("ok", "task", `${r.task.list} ${r.task.id} auto:${r.task.auto}${r.warning ? ` (${r.warning})` : ""}`, r.deduped)],
      r,
      false,
    );
    return 0;
  });
}

async function cmdTaskLs(ctx: CliContext, parsed: Parsed): Promise<number> {
  const listRef = parsed.positional[2];
  if (!listRef) throw new Error("usage: hive task ls <list> [--status s[,s...]]");
  const statusRaw = parsed.flags.get("--status") as string | undefined;
  let statuses: string[] | undefined;
  if (statusRaw) {
    statuses = statusRaw.split(",").map((s) => s.trim()).filter(Boolean);
    for (const s of statuses) {
      if (!isTaskStatus(s)) throw new Error(`task ls: unknown status "${s}". Use one of: ${TASK_STATUSES.join(", ")}`);
    }
  }
  const { result, stale } = await readPath(
    ctx,
    async (c) => {
      const list = await resolveTaskList(c, listRef);
      return c.request<TaskListResult>("task.list", { list, ...(statuses ? { statuses } : {}) });
    },
    (store) => {
      const parsedList = parseTaskListRef(listRef);
      const list =
        parsedList.kind === "shared"
          ? `shared:${parsedList.name}`
          : beeTaskList(resolveBeeIn(store.list(null), parsedList.name));
      return {
        list,
        tasks: store.tasks({ list, ...(statuses ? { statuses: statuses.filter(isTaskStatus) } : {}) }),
      };
    },
  );
  const prefix = stale ? "stale: " : "";
  const lines =
    result.tasks.length === 0
      ? [`${prefix}${dim(`${result.list ?? listRef}: no tasks`)}`]
      : result.tasks.map((t) => taskLine(t, stale));
  emit(ctx, lines, result, stale);
  return 0;
}

async function cmdTaskShow(ctx: CliContext, parsed: Parsed): Promise<number> {
  const id = parsed.positional[2];
  if (!id) throw new Error("usage: hive task show <task-id>");
  const { result, stale } = await readPath(
    ctx,
    (c) => c.request<TaskGetResult>("task.get", { taskId: id }),
    (store) => {
      const task = store.task(id);
      if (!task) throw new Error(`No task found with id: ${id}`);
      return { task };
    },
  );
  emit(ctx, [`${stale ? "stale: " : ""}${JSON.stringify(result.task)}`], result, stale);
  return 0;
}

async function cmdTaskTransition(ctx: CliContext, parsed: Parsed, action: string): Promise<number> {
  const id = parsed.positional[2];
  if (!id) throw new Error(`usage: hive task ${action} <task-id>${action === "block" ? " [-p reason]" : ""}`);
  if (!isTaskTransitionAction(action)) throw new Error(`unknown task action ${action}`);
  const reason =
    action === "block"
      ? ((parsed.flags.get("--prompt") as string | undefined) ?? (parsed.flags.get("--reason") as string | undefined))
      : undefined;
  return withClient(ctx, async (c) => {
    const r = await c.request<TaskTransitionResult>("task.transition", {
      taskId: id,
      action,
      ...(reason !== undefined ? { reason } : {}),
      idempotencyKey: parsed.flags.get("--idempotency-key") as string | undefined,
    });
    emit(ctx, [confirm("ok", "task", `${r.task.id} ${r.task.status}`, r.deduped)], r, false);
    return 0;
  });
}

async function cmdTaskClaim(ctx: CliContext, parsed: Parsed): Promise<number> {
  const listRef = parsed.positional[2];
  if (!listRef) throw new Error("usage: hive task claim <list> [--sender <bee>]");
  return withClient(ctx, async (c) => {
    const list = await resolveTaskList(c, listRef);
    const senderFlag = parsed.flags.get("--sender") as string | undefined;
    const self = selfBeeId();
    const claimantNeedle = senderFlag ?? self;
    if (!claimantNeedle) throw new Error("task claim: the claimant must be a bee; pass --sender <bee>");
    const claimant = await resolveBee(c, claimantNeedle);
    const r = await c.request<TaskClaimResult>("task.claim", {
      list,
      claimant,
      idempotencyKey: parsed.flags.get("--idempotency-key") as string | undefined,
    });
    emit(
      ctx,
      [r.task ? confirm("ok", "task", `${r.task.id} claimed:${r.task.claimedBy}`, r.deduped) : dim(`${list}: no claimable task`)],
      r,
      false,
    );
    return 0;
  });
}

async function cmdTaskMv(ctx: CliContext, parsed: Parsed): Promise<number> {
  const id = parsed.positional[2];
  if (!id) throw new Error("usage: hive task mv <task-id> --before <id>|--after <id>");
  const before = parsed.flags.get("--before") as string | undefined;
  const after = parsed.flags.get("--after") as string | undefined;
  return withClient(ctx, async (c) => {
    const r = await c.request<TaskMoveResult>("task.move", {
      taskId: id,
      ...(before ? { before } : {}),
      ...(after ? { after } : {}),
      idempotencyKey: parsed.flags.get("--idempotency-key") as string | undefined,
    });
    emit(ctx, [confirm("ok", "task", `${r.task.id} order:${r.task.order}`, r.deduped)], r, false);
    return 0;
  });
}

async function cmdTaskEdit(ctx: CliContext, parsed: Parsed): Promise<number> {
  const id = parsed.positional[2];
  if (!id) throw new Error("usage: hive task edit <task-id> [-p title] [--body md] [--auto|--no-auto]");
  const title = parsed.flags.get("--prompt") as string | undefined;
  const body = parsed.flags.get("--body") as string | undefined;
  const auto = resolveAutoFlag(parsed);
  return withClient(ctx, async (c) => {
    const r = await c.request<TaskEditResult>("task.edit", {
      taskId: id,
      ...(title !== undefined ? { title } : {}),
      ...(body !== undefined ? { body } : {}),
      ...(auto !== undefined ? { auto } : {}),
      idempotencyKey: parsed.flags.get("--idempotency-key") as string | undefined,
    });
    emit(ctx, [confirm("ok", "task", `${r.task.id} auto:${r.task.auto}`, r.deduped)], r, false);
    return 0;
  });
}

async function cmdTaskSupply(ctx: CliContext, parsed: Parsed): Promise<number> {
  const ref = parsed.positional[2];
  if (!ref) throw new Error("usage: hive task supply <bee> [--on|--off] [--limit n]");
  const on = parsed.flags.get("--on") === true;
  const off = parsed.flags.get("--off") === true;
  if (on && off) throw new Error("task supply: --on and --off are mutually exclusive");
  const limitRaw = parsed.flags.get("--limit");
  const limit = typeof limitRaw === "string" ? Number(limitRaw) : undefined;
  if (limit !== undefined && !(Number.isSafeInteger(limit) && limit > 0)) {
    throw new Error("task supply: --limit must be a positive integer");
  }
  const mutate = on || off || limit !== undefined;
  if (!mutate) {
    const { result, stale } = await readPath(
      ctx,
      async (c) => {
        const beeId = await resolveBee(c, ref);
        return c.request<TaskSupplyGetResult>("task.supply.get", { beeId });
      },
      (store) => {
        const beeId = resolveBeeIn(store.list(null), ref);
        return { supply: store.taskSupply(beeId) };
      },
    );
    const s = result.supply;
    emit(
      ctx,
      [`${stale ? "stale: " : ""}supply bee=${s.beeId} on=${s.on} limit=${s.limit} feeds=${s.feeds} paused=${s.paused}`],
      result,
      stale,
    );
    return 0;
  }
  return withClient(ctx, async (c) => {
    const beeId = await resolveBee(c, ref);
    const r = await c.request<TaskSupplySetResult>("task.supply.set", {
      beeId,
      ...(on ? { on: true } : {}),
      ...(off ? { on: false } : {}),
      ...(limit !== undefined ? { limit } : {}),
      idempotencyKey: parsed.flags.get("--idempotency-key") as string | undefined,
    });
    emit(
      ctx,
      [confirm("ok", "task supply", `${r.supply.beeId} on=${r.supply.on} limit=${r.supply.limit} paused=${r.supply.paused}`, r.deduped)],
      r,
      false,
    );
    return 0;
  });
}

async function cmdTaskLists(ctx: CliContext, _parsed: Parsed): Promise<number> {
  const { result, stale } = await readPath(
    ctx,
    (c) => c.request<TaskListsResult>("task.lists"),
    (store) => ({ lists: store.taskLists() }),
  );
  const prefix = stale ? "stale: " : "";
  const lines =
    result.lists.length === 0
      ? [`${prefix}${dim("no task lists")}`]
      : result.lists.map((l) => `${prefix}${l.id}\t${l.total}`);
  emit(ctx, lines, result, stale);
  return 0;
}

async function cmdSend(ctx: CliContext, parsed: Parsed, options: { humanSender?: string } = {}): Promise<number> {
  const [, needle, ...bodyParts] = parsed.positional;
  const body = bodyParts.join(" ");
  if (!needle || body.length === 0) {
    throw new Error("usage: hive send <bee> <message…> [--urgency now|next|idle] [--sender s] [--sender-kind human|automation] [--wait] [--timeout ms] [--idempotency-key k]");
  }
  return withClient(ctx, async (c) => {
    // Exact IDs need no list. An explicit sender alias resolves in the same
    // list as the target, and a UUID-shaped name falls back when no exact bee exists.
    const exact = parsed.flags.get("--sender") === undefined &&
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(needle)
      ? await c.request<ViewResult>("view", { beeId: needle })
      : null;
    const explicitSender = parsed.flags.get("--sender") as string | undefined;
    const views = exact?.bee?.id === needle ? [exact] : (await viewsMatching(c, needle, ...(explicitSender === undefined ? [] : [explicitSender]))).views;
    const beeId = resolveBeeIn(views, needle);
    const humanSender = options.humanSender?.trim();
    if (options.humanSender !== undefined && !humanSender) {
      throw new Error("buz: --sender-human must be a non-empty name");
    }
    if (humanSender) throw new Error("buz: human input requires the authenticated Apiary UI");
    const sender = resolveSendSender(views, explicitSender, ctx.cfg.dataDir);
    const result = await c.request<SendRpcResult>("send", {
      beeId,
      body,
      sender,
      // v8: delivery urgency (validated by the daemon; omitted = next).
      urgency: parsed.flags.get("--urgency") as string | undefined,
      senderKind: parsed.flags.get("--sender-kind") as string | undefined,
      idempotencyKey: parsed.flags.get("--idempotency-key") as string | undefined,
    });
    if (parsed.flags.get("--wait") !== true) {
      emit(
        ctx,
        [
          confirm(
            "ok",
            result.deduped ? "already sent message" : "sent message",
            `${result.messageId} to ${beeId}${result.commandId != null ? ` (wake command ${result.commandId})` : ""}`,
            result.deduped,
          ),
        ],
        result,
        false,
      );
      return 0;
    }
    // Q3: --wait blocks on the delivery mark — the mailbox row is the truth.
    const timeoutMs = Number(parsed.flags.get("--timeout") ?? 60_000);
    const deadline = Date.now() + timeoutMs;
    for (;;) {
      const { messages } = await c.request<MailboxResult>("mailbox", { beeId });
      const msg = messages.find((m) => m.id === result.messageId);
      if (msg?.deliveredAt != null) {
        emit(
          ctx,
          [
            confirm(
              "ok",
              "delivered message",
              `${result.messageId} to ${beeId} (generation ${msg.deliveredGeneration})`,
            ),
          ],
          { ...result, deliveredAt: msg.deliveredAt, deliveredGeneration: msg.deliveredGeneration },
          false,
        );
        return 0;
      }
      if (Date.now() > deadline) {
        ctx.io.err(`${red(bold("timeout:"))} message ${result.messageId} not delivered within ${timeoutMs}ms (it remains queued durably)`);
        return 1;
      }
      await sleep(100);
    }
  });
}

async function cmdMutation(
  ctx: CliContext,
  parsed: Parsed,
  verb: "stop" | "revive" | "archive" | "unarchive" | "delete",
): Promise<number> {
  const needle = parsed.positional[1];
  if (!needle) throw new Error(`usage: hive ${verb} <bee>${verb === "revive" ? " [--arg a]... | [-- <args…>]" : ""}`);
  return withClient(ctx, async (c) => {
    const beeId = await resolveBee(c, needle);
    // revive may replace the per-bee args as it runs (`--arg` or `-- …`).
    const reviveArgs = verb === "revive" ? (parsed.rest ?? (parsed.args.length > 0 ? parsed.args : undefined)) : undefined;
    const result = await c.request<import("../../daemon/src/protocol.ts").MutationResult>(verb, { beeId, ...(reviveArgs !== undefined ? { args: reviveArgs } : {}) });
    emit(ctx, [confirm(result.pending ? "warn" : "ok", verb, result.pending ? `${beeId}: ${result.pending.message} (command ${result.commandId})` : `${beeId} enqueued (command ${result.commandId})`)], { beeId, ...result }, false);
    return 0;
  });
}

const ARCHIVE_USAGE = "usage: hive archive <bee>... | - [--tree] [--dry-run] [--force] [--idempotency-key k]";
const ARCHIVE_CONCURRENCY = 8;

type ArchiveOutcome =
  | { status: "archived"; commandId: number | null; deduped: boolean }
  | { status: "unchanged" }
  | { status: "skipped"; reason: "working" }
  | { status: "failed"; error: string };

type ArchiveReport = { ref: string; beeId: string | null; name: string | null; handle: string | null } & ArchiveOutcome;

async function readStdinRefs(): Promise<string[]> {
  const chunks: string[] = [];
  process.stdin.setEncoding("utf8");
  for await (const chunk of process.stdin) chunks.push(chunk as string);
  return chunks
    .join("")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
}

function uniqueInOrder(values: string[]): string[] {
  return [...new Set(values)];
}

function describeBeeNotFound(err: unknown): string {
  if (err instanceof RpcError && err.code === "bee_not_found") return "bee not found";
  return err instanceof Error ? err.message : String(err);
}

function descendantsOf(views: ViewResult[], rootId: string): string[] {
  const childrenByParent = new Map<string, string[]>();
  for (const v of views) {
    const b = v.bee;
    if (!b || b.parentId == null || b.parentExternal) continue;
    childrenByParent.set(b.parentId, [...(childrenByParent.get(b.parentId) ?? []), b.id]);
  }
  const seen = new Set<string>([rootId]);
  const order: string[] = [];
  const queue = [rootId];
  while (queue.length > 0) {
    const current = queue.shift() as string;
    for (const child of childrenByParent.get(current) ?? []) {
      if (seen.has(child)) continue;
      seen.add(child);
      order.push(child);
      queue.push(child);
    }
  }
  return order;
}

async function mapBounded<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const index = next++;
      results[index] = await fn(items[index] as T);
    }
  });
  await Promise.all(workers);
  return results;
}

function renderArchiveReport(r: ArchiveReport, dryRun: boolean): string {
  const who = r.beeId ? `${r.beeId} (${r.name ?? "?"})` : r.ref;
  switch (r.status) {
    case "archived":
      if (dryRun) return confirm("ok", "would archive", who);
      return confirm("ok", "archived", `${who}${r.commandId == null ? "" : ` (command ${r.commandId})`}`, r.deduped);
    case "unchanged":
      return confirm("info", "unchanged", `${who} already archived`);
    case "skipped":
      return confirm("warn", `skipped: ${r.reason}`, who);
    case "failed":
      return confirm("err", `failed: ${r.error}`, who);
  }
}

/**
 * `hive archive <bee>... | - [--tree] [--dry-run] [--force]` — the bulk shape.
 * One `list`, client-side resolution and descendant walk, then the existing
 * `archive` RPC per bee with bounded concurrency. The exact single-bee shape
 * (`hive archive <bee>`) keeps its original path and output.
 */
async function cmdArchive(ctx: CliContext, parsed: Parsed): Promise<number> {
  const given = parsed.positional.slice(1);
  const tree = parsed.flags.get("--tree") === true;
  const dryRun = parsed.flags.get("--dry-run") === true;
  const force = parsed.flags.get("--force") === true;
  const fromStdin = given.includes("-");
  if (given.length === 0) throw new Error(ARCHIVE_USAGE);
  if (given.length === 1 && !fromStdin && !tree && !dryRun) return cmdMutation(ctx, parsed, "archive");

  const stdinRefs = fromStdin ? await readStdinRefs() : [];
  const refs = uniqueInOrder(given.flatMap((ref) => (ref === "-" ? stdinRefs : [ref])));
  if (refs.length === 0) throw new Error(`${ARCHIVE_USAGE}\nno bee refs given`);
  const key = parsed.flags.get("--idempotency-key") as string | undefined;

  return withClient(ctx, async (c) => {
    const list = await c.request<ListResult>("list");
    const viewById = new Map(list.views.filter((v) => v.bee).map((v) => [v.bee!.id, v]));

    const targets = new Map<string, { ref: string; view: ViewResult }>();
    const unresolved: ArchiveReport[] = [];
    for (const ref of refs) {
      let beeId: string;
      try {
        beeId = resolveBeeIn(list.views, ref);
      } catch (err) {
        unresolved.push({ ref, beeId: null, name: null, handle: null, status: "failed", error: describeBeeNotFound(err) });
        continue;
      }
      const ids = tree ? [beeId, ...descendantsOf(list.views, beeId)] : [beeId];
      for (const id of ids) {
        if (targets.has(id)) continue;
        const view = viewById.get(id);
        if (view) targets.set(id, { ref: id === beeId ? ref : id, view });
      }
    }

    const reports = await mapBounded([...targets.values()], ARCHIVE_CONCURRENCY, async ({ ref, view }): Promise<ArchiveReport> => {
      const bee = view.bee!;
      const identity = { ref, beeId: bee.id, name: bee.name, handle: bee.handle };
      if (bee.lifecycle === "archived") return { ...identity, status: "unchanged" };
      if (view.view.working && !force) return { ...identity, status: "skipped", reason: "working" };
      if (dryRun) return { ...identity, status: "archived", commandId: null, deduped: false };
      try {
        const r = await c.request<{ commandId: number; deduped?: boolean }>("archive", {
          beeId: bee.id,
          ...(key ? { idempotencyKey: `${key}:${bee.id}` } : {}),
        });
        return { ...identity, status: "archived", commandId: r.commandId, deduped: r.deduped === true };
      } catch (err) {
        return { ...identity, status: "failed", error: err instanceof Error ? err.message : String(err) };
      }
    });

    const all = [...reports, ...unresolved];
    const summary = {
      total: all.length,
      archived: all.filter((r) => r.status === "archived").length,
      unchanged: all.filter((r) => r.status === "unchanged").length,
      skipped: all.filter((r) => r.status === "skipped").length,
      failed: all.filter((r) => r.status === "failed").length,
    };
    const summaryLine = [
      `${summary.archived} ${dryRun ? "would archive" : "archived"}`,
      `${summary.unchanged} unchanged`,
      `${summary.skipped} skipped`,
      `${summary.failed} failed`,
    ].join(", ");
    emit(
      ctx,
      [...all.map((r) => renderArchiveReport(r, dryRun)), `${dryRun ? `${yellow("dry-run:")} ` : ""}${summary.total} ${summary.total === 1 ? "bee" : "bees"}: ${summaryLine}`],
      { dryRun, tree, force, bees: all, summary },
      false,
    );
    return summary.failed > 0 ? 1 : 0;
  });
}

/**
 * `hive cell capture <bee> --onto <branch> [--rebase]` /
 * `hive cell remove <bee> [--force]` — the WP6 §5 exit path. Refusals and
 * conflicts are RESULTS: printed, exit 0 with `--json`; human mode exits 2
 * for a refused/conflicted capture and a refused remove so scripts can tell.
 */
async function cmdCell(ctx: CliContext, parsed: Parsed): Promise<number> {
  const sub = parsed.positional[1];
  const needle = parsed.positional[2];
  const usage = "usage: hive cell move <bee> --cwd <dir> | cell move-get <moveId> | cell capture <bee> --onto <branch> [--rebase] [--idempotency-key k] | cell remove <bee> [--force] [--idempotency-key k] | cell exec <cellId> -- <argv…> | cell retained-remove <cellId> [--force] | cell gc [--apply] [--measure|--no-measure] | cell evict <bee> [--force] | cell park <bee> | cell keep-remove <bee>|--all | cell work verify <bee>|--all | cell work rewrite <bee>|--all [--apply] | cell spawn-times [--since 7d]";
  switch (sub) {
    case "spawn-times": {
      const sinceRaw = parsed.flags.get("--since") as string | undefined;
      const sinceMs = sinceRaw === undefined ? null : parseSince(sinceRaw);
      return withClient(ctx, async (c) => {
        const spans: CellSpawnSpan[] = [];
        let after = 0;
        let machine: CellSpawnTimesResult["machine"] | null = null;
        for (;;) {
          const r = await c.request<CellSpawnTimesResult>("cell.spawnTimes", { after, limit: 5_000 });
          machine = r.machine;
          spans.push(...r.spans);
          if (r.spans.length < 5_000) break;
          after = r.next;
        }
        const cutoff = sinceMs == null ? null : Date.now() - sinceMs;
        const kept = cutoff == null ? spans : spans.filter((span) => span.at >= cutoff);
        const groups = summarizeSpawnTimes(kept);
        emit(ctx, renderSpawnTimes(machine!, groups, sinceRaw === undefined ? "all recorded" : `last ${sinceRaw}`), { machine, groups, spans: kept }, false);
        return 0;
      });
    }
    case "gc": {
      const apply = parsed.flags.get("--apply") === true;
      const measure = parsed.flags.get("--measure") === true ? true : parsed.flags.get("--no-measure") === true ? false : undefined;
      return withClient(ctx, (c) => runCellGc(ctx, c, { dryRun: !apply, ...(measure === undefined ? {} : { measure }) }));
    }
    case "evict": {
      if (!needle) throw new Error(usage);
      return withClient(ctx, async (c) => {
        const beeId = await resolveBee(c, needle);
        const r = await c.request<CellEvictResult>("cell.evict", {
          beeId,
          force: parsed.flags.get("--force") === true,
          idempotencyKey: (parsed.flags.get("--idempotency-key") as string | undefined) ?? randomUUID(),
        });
        const lines: string[] = [];
        if (r.status === "refused") {
          lines.push(confirm("err", "refused:", `the cell's work could not be saved (${r.reason ?? "dirty"}${r.report?.dirty ? `: ${dirtyCauses(r.report).join(", ")}` : ""}); the checkout is untouched`, r.deduped));
        } else {
          lines.push(confirm("ok", `cell ${r.status}${r.forced ? " (forced)" : ""}`, `${beeId} keeps its bee, transcript and cwd; the next runtime re-provisions${r.cell?.evictedHead ? ` at ${r.cell.evictedHead.slice(0, 12)}` : ""}${r.workBundle ? `; its work (${r.workBundle.commits} commit(s), ${r.workBundle.paths} path(s)) is saved and comes back with it` : ""}${r.envFiles.length > 0 ? `; ${r.envFiles.length} env file(s) preserved for restore` : ""}`, r.deduped));
        }
        emit(ctx, lines, { beeId, ...r }, false);
        return ctx.json || r.status !== "refused" ? 0 : 2;
      });
    }
    case "park": {
      if (!needle) throw new Error(usage);
      return withClient(ctx, async (c) => {
        const beeId = await resolveBee(c, needle);
        const r = await c.request<CellParkResult>("cell.park", {
          beeId,
          idempotencyKey: (parsed.flags.get("--idempotency-key") as string | undefined) ?? randomUUID(),
        });
        const what = r.mode === "purge" ? "every ignored path" : "build output (trim patterns)";
        const line = r.status === "parked"
          ? confirm("ok", "cell parked", `${r.paths.length} path(s), ${gib(r.bytes)} (${what}); the checkout, bee, mailbox and transcript stay${r.envFiles.length > 0 ? `; ${r.envFiles.length} env file(s) preserved for the next start` : ""}${r.skipped.length > 0 ? `; ${r.skipped.length} skipped` : ""}`, r.deduped)
          : r.status === "absent"
            ? confirm("ok", "cell absent", `${beeId}'s Cell is already evicted; nothing to park`, r.deduped)
            : confirm("ok", "nothing to park", `${beeId}'s Cell holds no ${what}${r.skipped.length > 0 ? ` (${r.skipped.length} skipped: ${r.skipped.slice(0, 3).map((s) => `${s.path} ${s.why}`).join(", ")})` : ""}`, r.deduped);
        emit(ctx, [line], { beeId, ...r }, false);
        return 0;
      });
    }
    case "move":
    case "move-get":
      return cmdBee(ctx, parsed);
    case "capture": {
      const onto = parsed.flags.get("--onto") as string | undefined;
      if (!needle || !onto) throw new Error(usage);
      const mode = parsed.flags.get("--rebase") === true ? "rebase" : "merge";
      return withClient(ctx, async (c) => {
        const beeId = await resolveBee(c, needle);
        const r = await c.request<CellCaptureResult>("cell.capture", {
          beeId,
          targetBranch: onto,
          mode,
          idempotencyKey: parsed.flags.get("--idempotency-key") as string | undefined,
        });
        const lines: string[] = [];
        switch (r.status) {
          case "landed":
            lines.push(
              confirm(
                "ok",
                "landed",
                `${r.cellHead?.slice(0, 12)} onto ${r.targetBranch} (${r.mode}) → ${r.resultSha}${r.baseTarget == null ? " (branch created)" : ""}`,
                r.deduped,
              ),
            );
            break;
          case "nothing_to_capture":
            lines.push(confirm("info", "nothing to capture:", `${r.targetBranch} already contains ${r.cellHead?.slice(0, 12)}`, r.deduped));
            break;
          case "conflict":
            lines.push(
              confirm(
                "err",
                "conflict:",
                `${r.mode} of ${r.cellHead?.slice(0, 12)} onto ${r.targetBranch} (${r.baseTarget?.slice(0, 12)}) — your repository was not modified`,
                r.deduped,
              ),
            );
            for (const path of r.conflicts) lines.push(`  ${path}`);
            break;
          case "refused":
            lines.push(confirm("err", `refused (${r.reason})`, "— your repository was not modified", r.deduped));
            break;
        }
        emit(ctx, lines, { beeId, ...r }, false);
        return ctx.json || r.status === "landed" || r.status === "nothing_to_capture" ? 0 : 2;
      });
    }
    case "remove":
    case "rm": {
      if (!needle) throw new Error(usage);
      return withClient(ctx, async (c) => {
        const beeId = await resolveBee(c, needle);
        const r = await c.request<CellRemoveResult>("cell.remove", {
          beeId,
          force: parsed.flags.get("--force") === true,
          idempotencyKey: parsed.flags.get("--idempotency-key") as string | undefined,
        });
        const lines: string[] = [];
        if (r.status === "refused") {
          lines.push(
            confirm("err", "refused:", `cell is dirty (${dirtyCauses(r.report).join(", ")}) — pass --force to delete anyway (work is lost)`, r.deduped),
          );
        } else {
          lines.push(
            confirm("ok", `cell ${r.status}${r.forced ? " (forced)" : ""}`, `delete ${beeId} enqueued (command ${r.commandId})`, r.deduped),
          );
        }
        emit(ctx, lines, { beeId, ...r }, false);
        return ctx.json || r.status !== "refused" ? 0 : 2;
      });
    }
    case "exec": {
      if (!needle) throw new Error(usage);
      const argv = parsed.rest ?? parsed.positional.slice(3);
      if (argv.length === 0) throw new Error("usage: hive cell exec <cellId> -- <argv…>");
      const timeoutRaw = parsed.flags.get("--timeout");
      const timeoutMs = typeof timeoutRaw === "string" ? Number(timeoutRaw) : undefined;
      if (timeoutRaw !== undefined && (timeoutMs === undefined || !Number.isFinite(timeoutMs))) {
        throw new Error("cell exec: --timeout must be a finite number");
      }
      const cwd = parsed.flags.get("--cwd");
      return withClient(ctx, async (c) => {
        const r = await c.request<CellExecResult>("cell.exec", {
          cellId: needle,
          argv,
          ...(typeof cwd === "string" ? { cwd } : {}),
          ...(timeoutMs != null && Number.isFinite(timeoutMs) ? { timeoutMs } : {}),
          idempotencyKey: (parsed.flags.get("--idempotency-key") as string | undefined) ?? randomUUID(),
        });
        const lines = [
          confirm(
            r.status === "done" ? "ok" : "err",
            `cell.exec ${r.status}`,
            `exit ${r.exitCode ?? "—"}`,
            r.deduped,
          ),
        ];
        if (r.stdout) lines.push(r.stdout);
        if (r.stderr) lines.push(r.stderr);
        emit(ctx, lines, r, false);
        return ctx.json || r.status === "done" ? 0 : 2;
      });
    }
    case "work": {
      const action = needle;
      const target = parsed.positional[3];
      const all = parsed.flags.get("--all") === true;
      if (action === "rewrite") {
        if (!all && !target) throw new Error(usage);
        return withClient(ctx, async (c) => {
          const apply = parsed.flags.get("--apply") === true;
          const r = await c.request<CellWorkRewriteResult>("cell.work.rewrite", all ? { all: true, apply } : { beeId: await resolveBee(c, target!), apply }, CELL_GC_TIMEOUT_MS);
          const lines = [`cell work rewrite (${r.dryRun ? "dry run — nothing was changed; pass --apply to rewrite" : "applied"}): ${r.totals.bundles} bundles · ${r.dryRun ? "would rewrite" : "rewrote"} ${r.totals.rewrite} · unchanged ${r.totals.unchanged} · unrestorable ${r.totals.unrestorable} · failed ${r.totals.failed} · bytes ${gib(r.totals.bytesBefore)} → ${gib(r.totals.bytesAfter)}`];
          for (const i of r.items) {
            if (i.status === "unchanged" && r.items.length > 1) continue;
            lines.push(`  ${i.status.padEnd(12)} ${gib(i.oldBytes).padStart(10)} → ${(i.newBytes == null ? "?" : gib(i.newBytes)).padStart(10)}  prerequisites ${i.oldPrerequisites} → ${i.newPrerequisites}  ${i.beeName ?? i.beeId ?? "(no bee)"}  ${i.cellId.slice(0, 8)}${i.missing.length > 0 ? `  missing in origin: ${i.missing.map((s) => s.slice(0, 12)).join(" ")}` : ""}${i.problems.length > 0 ? `  ${i.problems[0]}` : ""}`);
          }
          emit(ctx, lines, r, false);
          return r.totals.failed > 0 ? 2 : 0;
        });
      }
      if (action !== "verify" || (!target && !all)) throw new Error(usage);
      if (all) {
        return withClient(ctx, async (c) => {
          const r = await c.request<CellWorkVerifyAllResult>("cell.work.verify", { all: true }, CELL_GC_TIMEOUT_MS);
          const lines = [`cell work verify --all: ${r.totals.bundles} bundles (${gib(r.totals.bytes)}) · ok ${r.totals.ok} · FAILED ${r.totals.failed} · orphaned ${r.totals.orphaned}`];
          for (const i of r.items) lines.push(`  ${(i.status === "ok" ? "ok" : i.status.toUpperCase()).padEnd(8)} ${gib(i.bundleBytes).padStart(10)}  ${String(i.commits).padStart(4)} commits ${String(i.paths).padStart(4)} paths ${String(i.stashes).padStart(2)} stashes  ${i.beeName ?? i.beeId ?? "(no bee)"}  ${i.cellId.slice(0, 8)}${i.problem ? `  ${i.problem}` : ""}`);
          emit(ctx, lines, r, false);
          return r.totals.failed + r.totals.orphaned > 0 ? 2 : 0;
        });
      }
      return withClient(ctx, async (c) => {
        const beeId = await resolveBee(c, target!);
        const r = await c.request<CellWorkVerifyResult>("cell.work.verify", { beeId }, CELL_GC_TIMEOUT_MS);
        const lines: string[] = [];
        if (r.status === "no_bundle") lines.push(confirm("ok", "no bundle", `${beeId} (cell ${r.cell.id}, ${r.cell.state}) has no work bundle at ${r.bundlePath}`));
        else {
          lines.push(confirm(r.status === "ok" ? "ok" : "err", r.status === "ok" ? "bundle verified" : "bundle FAILED verification", `${r.bundlePath} (${gib(r.bundleBytes)}, written ${r.createdAt ? new Date(r.createdAt).toISOString() : "?"}): ${r.commits} commits, ${r.paths} paths, ${r.stashes} stashes; restored into a throwaway repository over the origin's objects, nothing written`));
          lines.push(`  prerequisites in origin: ${r.prerequisites.count - r.prerequisites.missing.length}/${r.prerequisites.count}${r.prerequisites.missing.length > 0 ? `  MISSING ${r.prerequisites.missing.map((s) => s.slice(0, 12)).join(" ")}` : ""}`);
          for (const ref of r.refs) lines.push(`  ${ref.ok ? "ok  " : "FAIL"} ${ref.ref.padEnd(44)} ${ref.expected.slice(0, 12)} ${ref.got ? (ref.got === ref.expected ? "=" : `got ${ref.got.slice(0, 12)}`) : "absent"}  (${ref.source})`);
          lines.push(`  ${r.workTree.ok ? "ok  " : "FAIL"} working tree ${r.workTree.expected ? `${r.workTree.expected.slice(0, 12)} ${r.workTree.got === r.workTree.expected ? "=" : `got ${r.workTree.got?.slice(0, 12) ?? "absent"}`}` : "(none captured: the tree equalled HEAD)"}`);
          lines.push(`  ${r.indexTree.ok ? "ok  " : "FAIL"} index tree ${r.indexTree.expected.slice(0, 12)} ${r.indexTree.got ? "=" : "absent"}`);
          lines.push(`  ${r.connectivity ? "ok  " : "FAIL"} every object reachable from the bundled refs is present (rev-list --missing=error)`);
          for (const p of r.problems) lines.push(`  problem: ${p}`);
        }
        emit(ctx, lines, r, false);
        return r.status === "failed" ? 2 : 0;
      });
    }
    case "keep-remove": {
      const all = parsed.flags.get("--all") === true;
      if (!all && !needle) throw new Error(usage);
      return withClient(ctx, async (c) => {
        const r = await c.request<CellKeepRemoveResult>("cell.keep.remove", all ? { all: true } : { beeId: await resolveBee(c, needle!) }, CELL_GC_TIMEOUT_MS);
        const lines = [confirm("ok", `kept files removed: ${r.removed.length}`, `${gib(r.removed.reduce((s, k) => s + (k.bytes ?? 0), 0))}${r.skipped.length > 0 ? `; ${r.skipped.length} skipped` : ""}`)];
        for (const k of r.removed) lines.push(`  removed ${gib(k.bytes).padStart(10)}  ${k.spaceName}`);
        for (const k of r.skipped) lines.push(`  skipped ${k.reason}  ${k.spaceName}`);
        emit(ctx, lines, r, false);
        return 0;
      });
    }
    case "retained-remove":
    case "rm-retained": {
      if (!needle) throw new Error(usage);
      return withClient(ctx, async (c) => {
        const r = await c.request<CellRetainedRemoveResult>("cell.retained.remove", {
          cellId: needle,
          force: parsed.flags.get("--force") === true,
          idempotencyKey: (parsed.flags.get("--idempotency-key") as string | undefined) ?? randomUUID(),
        });
        emit(
          ctx,
          [confirm(r.status === "refused" ? "err" : "ok", `cell ${r.status}`, needle, r.deduped)],
          r,
          false,
        );
        return ctx.json || r.status !== "refused" ? 0 : 2;
      });
    }
    default:
      throw new Error(usage);
  }
}

function dirtyCauses(report: CellGcItem["report"]): string[] {
  return [
    report?.uncommitted ? "uncommitted changes" : null,
    report?.unpushed ? unlandedCommitsCause(report) : null,
    report?.stashed ? "stashed changes" : null,
    report?.unlandedBranches?.length ? `unlanded branches (${report.unlandedBranches.join(", ")})` : null,
    report?.originUnknown ? "origin unreachable" : null,
  ].filter((x): x is string => x != null);
}

function unlandedCommitsCause(report: NonNullable<CellGcItem["report"]>): string {
  const count = report.unlandedCommitCount ?? 0;
  if (count === 0) return "uncaptured commits";
  const listed = (report.unlandedCommits ?? []).map((c) => `${c.sha.slice(0, 12)} ${c.subject}`.trim()).join("; ");
  const more = count - (report.unlandedCommits?.length ?? 0);
  return `${count} unlanded commit${count === 1 ? "" : "s"}: ${listed}${more > 0 ? `; +${more} more` : ""}`;
}

function cellGcWorkNote(i: CellGcItem): string {
  const w = i.work;
  if (w == null || (w.commits === 0 && w.paths === 0)) return "";
  const what = [w.commits > 0 ? `${w.commits} commits` : null, w.paths > 0 ? `${w.paths} paths ${gib(w.capturedBytes)}` : null].filter((x): x is string => x != null).join(", ");
  return w.bundled ? `  work: bundle ${what}` : `  work: ${what} (not bundled)`;
}

function gib(bytes: number | null): string {
  if (bytes == null) return "?";
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KiB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MiB`;
  return `${(bytes / 1024 / 1024 / 1024).toFixed(2)} GiB`;
}

function ageDays(sinceMs: number | null, nowMs: number): string {
  if (sinceMs == null) return "-";
  return `${Math.max(0, Math.floor((nowMs - sinceMs) / 86_400_000))}d`;
}

const CELL_GC_TIMEOUT_MS = 60 * 60_000;
const CELL_GC_PROGRESS_MS = 2_000;

/**
 * `hive cell gc`: a full pass can take many minutes. Progress from
 * `health.cellDisk.currentPass` streams to stderr, and a run cut off by
 * SIGINT, SIGTERM or the client timeout still prints the partial plan. The
 * daemon's pass carries on either way.
 */
async function runCellGc(ctx: CliContext, client: RpcClient, params: { dryRun: boolean; measure?: boolean }): Promise<number> {
  ctx.io.err(`cell gc: ${params.dryRun ? "planning (dry run)" : "planning and applying"} — ${params.measure === true ? "inspecting and measuring every Cell" : "inspecting the Cells a verdict can act on"}; progress follows`);
  let latest: CellGcProgress | null = null;
  let lastLine = "";
  let poller: RpcClient | null = null;
  const poll = async (): Promise<void> => {
    try {
      poller ??= await connectDaemon(ctx);
      const health = await readyHealth(poller, {}, 5_000);
      const progress = health.cellDisk?.currentPass ?? null;
      if (progress == null) return;
      latest = progress;
      const line = cellGcProgressLine(progress);
      if (line !== lastLine) ctx.io.err(line);
      lastLine = line;
    } catch {
      poller?.close();
      poller = null;
    }
  };
  const timer = setInterval(() => void poll(), CELL_GC_PROGRESS_MS);
  let onSigint: () => void = () => undefined;
  let onSigterm: () => void = () => undefined;
  const cutOff = new Promise<{ code: number; why: string }>((resolveCut) => {
    onSigint = () => resolveCut({ code: 130, why: "interrupted" });
    onSigterm = () => resolveCut({ code: 143, why: "terminated" });
  });
  process.once("SIGINT", onSigint);
  process.once("SIGTERM", onSigterm);
  try {
    const outcome = await Promise.race([
      client.request<CellGcResult>("cell.gc", params, CELL_GC_TIMEOUT_MS).then(
        (result) => ({ result }),
        (err: unknown) => {
          if (err instanceof DaemonDownError && /rpc timeout/.test(err.message)) return { cut: { code: 124, why: "timed out" } };
          throw err;
        },
      ),
      cutOff.then((cut) => ({ cut })),
    ]);
    if ("result" in outcome) {
      emit(ctx, renderCellGc(outcome.result), outcome.result, false);
      return 0;
    }
    await poll();
    emit(ctx, renderCellGcPartial(latest, outcome.cut.why), { cutOff: outcome.cut.why, progress: latest }, false);
    return outcome.cut.code;
  } finally {
    clearInterval(timer);
    process.removeListener("SIGINT", onSigint);
    process.removeListener("SIGTERM", onSigterm);
    (poller as RpcClient | null)?.close();
  }
}

function cellGcProgressLine(p: CellGcProgress): string {
  return `cell gc: ${p.kind}${p.dryRun ? " dry run" : ""} · inspected ${p.inspected}/${p.total} · planned ${p.planned} (${gib(p.plannedBytes)}) · held ${p.held} (dirty ${p.dirty})`;
}

function renderCellGcPartial(p: CellGcProgress | null, why: string): string[] {
  const lines = [`cell gc ${why} before the pass finished; the daemon's pass continues (its result is logged as cell.retention.plan)`];
  if (p == null) {
    lines.push("no progress was reported yet");
    return lines;
  }
  lines.push(`partial plan after ${p.inspected}/${p.total} Cells (${p.kind}${p.dryRun ? ", dry run" : ""}): planned ${p.planned} Cells, ${gib(p.plannedBytes)} · held ${p.held} Cells, ${gib(p.heldBytes)} (${p.dirty} dirty)`);
  const reasons = Object.entries(p.byReason).sort((a, b) => (b[1]?.cells ?? 0) - (a[1]?.cells ?? 0));
  for (const [reason, entry] of reasons) lines.push(`  ${reason}: ${entry?.cells ?? 0} Cells, ${gib(entry?.bytes ?? 0)}`);
  return lines;
}

/** One status line for the Cells volume: free space, the pressure floor and the last pass. */
export function cellDiskLine(d: CellDiskStatus): string {
  const floor = d.floorBytes == null ? "no floor" : `floor ${gib(d.floorBytes)}${d.belowFloor ? " (BELOW)" : ""}`;
  const last = d.lastPass
    ? `last sweep ${new Date(d.lastPass.endedAt).toISOString().slice(0, 16).replace("T", " ")}Z ${d.lastPass.kind} ${d.lastPass.outcome}, ${d.lastPass.evicted} evicted, ${gib(d.lastPass.freedBytes)} freed`
    : "no sweep recorded";
  return `cells disk: ${gib(d.freeBytes)} free of ${gib(d.totalBytes)} · ${floor}${d.floorUnmet ? " · FLOOR UNMET" : ""} · ${last}`;
}

export function capacityLine(c: NodeCapacity): string {
  const block = c.resourceBlocked.blocked
    ? `resource-blocked since ${new Date(c.resourceBlocked.since ?? c.checkedAt).toISOString().slice(0, 16).replace("T", " ")}Z (${c.resourceBlocked.reason})`
    : "not blocked";
  const objects = c.transcriptObjects ? ` · transcript objects ${c.transcriptObjects.objects} (${gib(c.transcriptObjects.bytes)}${c.transcriptObjects.orphansSwept > 0 ? `, ${c.transcriptObjects.orphansSwept} orphans swept` : ""})` : "";
  const sessions = c.admission.newSessions ? `new sessions ${c.admission.newSessions} · ` : "";
  const why = c.resourceBlocked.detail ? ` · ${describeStartFloor(c.resourceBlocked.detail)}` : "";
  return `capacity: ${sessions}new Cells ${c.admission.newCells} (enforce ${c.admission.enforce ? "on" : "off, warn only"}) · ${block}${why} · ${c.cells.cellCount} Cells, ${c.cells.liveCells} live${c.cells.cellBytes == null ? "" : `, ${gib(c.cells.cellBytes)} on disk`}${objects}`;
}

/** Why the dirty holds hold: tracked edits, untracked files, commits on no branch of the origin; and how many Cells the leftover rule released. */
export function cellGcHoldLines(r: Pick<CellGcResult, "items" | "policy">): string[] {
  const reports = r.items.filter((i) => i.report != null);
  if (reports.length === 0) return [];
  const uncommitted = reports.filter((i) => i.reason === "dirty_uncommitted");
  const modified = uncommitted.filter((i) => i.workingTree == null || i.workingTree.modifiedFiles > 0 || i.workingTree.untrackedFiles === 0).length;
  const unlanded = reports.filter((i) => i.reason === "dirty_unlanded");
  const headUnlanded = unlanded.filter((i) => i.headUnlanded ?? true).length;
  const commits = unlanded.reduce((sum, i) => sum + i.report!.unlandedCommitCount, 0);
  const leftoverOnly = reports.filter((i) => !i.report!.uncommitted && (i.workingTree?.leftoverPaths.length ?? 0) > 0).length;
  const leftoverNames = new Map<string, number>();
  for (const i of reports) for (const path of i.workingTree?.leftoverPaths ?? []) leftoverNames.set(path, (leftoverNames.get(path) ?? 0) + 1);
  const topLeftovers = [...leftoverNames.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6).map(([name, n]) => `${name}×${n}`).join(" ");
  const wip = r.policy.evictionRequiresWip === true;
  const bundling = r.policy.workBundle === true;
  const lines = [
    `why held: uncommitted ${uncommitted.length} Cells (tracked files modified in ${modified}, untracked files only in ${uncommitted.length - modified})` +
      ` · unlanded ${unlanded.length} Cells (HEAD unlanded in ${headUnlanded}, only side branches in ${unlanded.length - headUnlanded}; ${commits} commits on no branch of the origin)` +
      (bundling
        ? (uncommitted.length + unlanded.length > 0 ? " · work bundling is on: these hold only for a populated submodule with local state or an origin that cannot be read" : " · work bundling is on: work never holds a Cell")
        : wip ? " · evictionRequiresWip is on: both become evictable by age once their WIP and branches are pushed" : " · set cellRetention.evictionRequiresWip to evict these after their WIP and branches are pushed"),
  ];
  if (leftoverOnly > 0 || leftoverNames.size > 0) {
    lines.push(`leftovers ignored: ${leftoverOnly} Cells hold only agent leftovers and count as clean${topLeftovers ? ` (${topLeftovers})` : ""}`);
  }
  return lines;
}

function scratchSuffix(i: CellGcItem): string {
  return (i.scratch?.bytes ?? 0) > 0 ? `  scratch ${gib(i.scratch!.bytes)}` : "";
}

/** `hive cell gc` — the plan (and outcomes after --apply), planned Cells first, then holds grouped by reason. */
function renderCellGc(r: CellGcResult): string[] {
  const lines: string[] = [];
  const mode = r.dryRun ? "dry run — nothing was changed" : "applied";
  const t = r.totals;
  lines.push(`cell gc (${mode}): ${t.cells} Cells, ${gib(t.presentBytes)} on disk (du semantics; APFS clones share blocks with their origin, so freed space is lower)`);
  const days = (ms: number | null) => (ms == null ? "never" : `${ms / 86_400_000}d`);
  lines.push(
    `policy: ${r.policy.enabled ? "on" : "OFF"} · archived ≥ ${days(r.policy.archivedAfterMs)} · stopped ≥ ${days(r.policy.stoppedAfterMs)} · retained ≥ ${days(r.policy.retainedAfterMs)}` +
      ` · budget ${r.policy.maxBytes == null ? "none" : gib(r.policy.maxBytes)} · max ${r.policy.maxPerPass}/pass` +
      ` · park ≥ ${r.policy.trimAfterMs == null ? "never" : `${r.policy.trimAfterMs / 3_600_000}h`} (${r.policy.purgeIgnoredOnPark ? "purge every ignored path" : "trim patterns only"}) · inspect ${Math.round(r.inspectMs / 1000)}s`,
  );
  if (r.policy.workBundle !== undefined) {
    lines.push(
      `work: ${r.policy.workBundle ? `bundled at eviction (cap ${gib(r.policy.workBundleMaxBytes ?? null)}, unrestored bundles kept ${days(r.policy.workBundleKeepMs ?? null)})` : "OFF — dirty Cells hold"}` +
        ` · kept ignored files of evicted Cells deleted after ${days(r.policy.keepMs ?? null)}` +
        `${r.policy.mode !== undefined ? ` · automatic passes ${r.policy.mode === "plan" ? "PLAN ONLY (cells.retention.mode=plan; only hive cell gc --apply evicts)" : "apply"}` : ""}` +
        `${r.policy.inspectBudgetMs !== undefined ? ` · automatic inspection budget ${r.policy.inspectBudgetMs == null ? "none" : `${Math.round(r.policy.inspectBudgetMs / 1000)}s`}` : ""}`,
    );
  }
  if (r.purge) {
    lines.push(
      `ignored bytes across ${r.purge.cells} Cells: build output ${gib(r.purge.trimBytes)} · installs ${gib(r.purge.installBytes)}${(r.purge.installSharedBytes ?? 0) > 0 ? ` (${gib(r.purge.installSharedBytes)} hard-linked, not freed)` : ""} · outside known patterns ${gib(r.purge.otherIgnoredBytes)}` +
        ` (parking removes ${r.purge.mode === "purge" ? "all three" : "build output only"})`,
    );
    for (const g of r.purge.otherIgnored.slice(0, 15)) lines.push(`  ${gib(g.bytes).padStart(10)}  ${String(g.cells).padStart(4)} Cells  ${String(g.paths).padStart(5)} paths  ${g.name}`);
    if (r.purge.otherIgnored.length > 15) lines.push(`  … ${r.purge.otherIgnored.length - 15} more names (use --json)`);
  }
  const planned = r.items.filter((i) => i.verdict === "evict" || i.verdict === "remove_retained").sort((a, b) => (b.bytes ?? 0) - (a.bytes ?? 0));
  const envCells = planned.filter((i) => i.envFiles.length > 0).length;
  lines.push(`planned: ${planned.length} Cells, ${gib(t.plannedBytes)} · held: ${t.heldCells} Cells, ${gib(t.heldBytes)} (${t.dirtyCells} dirty)${envCells > 0 ? ` · ${envCells} planned Cells carry ignored env files (preserved under cell-env/, restored on revive)` : ""}`);
  if (t.workCells !== undefined) lines.push(`bundles to write: ${t.workCells} Cells, ${gib(t.workCapturedBytes ?? 0)} of changed paths (${t.workCommits ?? 0} commits; bundles are smaller: packed and delta-compressed) · freed: ${t.plannedBytes == null ? "not measured (use --measure)" : `${gib(t.plannedBytes)} by du; the volume's free space is the truthful measure`}${(t.budgetCut ?? 0) > 0 ? ` · ${t.budgetCut} candidates left for the next pass by the inspection budget` : ""}`);
  const scratched = r.items.filter((i) => (i.scratch?.bytes ?? 0) > 0);
  if (scratched.length > 0) lines.push(`scratch: ${scratched.length} bees hold ${gib(scratched.reduce((s, i) => s + (i.scratch?.bytes ?? 0), 0))} outside their Cells (HIVE_SCRATCH; removed with the Cell on eviction, never captured or kept)`);
  lines.push(...cellGcHoldLines(r));
  for (const i of planned) {
    lines.push(`  ${i.verdict === "evict" ? "evict " : "remove"} ${gib(i.bytes).padStart(10)}  ${i.reason.padEnd(13)} ${ageDays(i.idleSince, r.plannedAt).padStart(5)}  ${i.beeLifecycle.padEnd(8)} ${i.beeName || i.beeId}  ${basename(i.wrapperDir)}${cellGcWorkNote(i)}${i.envFiles.length > 0 ? `  env×${i.envFiles.length}` : ""}${i.keep.entries.length > 0 ? `  keep×${i.keep.entries.length} ${gib(i.keep.bytes)}` : ""}${scratchSuffix(i)}`);
  }
  const trims = r.items.filter((i) => i.trim.planned).sort((a, b) => (b.trim.bytes ?? 0) - (a.trim.bytes ?? 0));
  if (trims.length > 0) {
    lines.push(`park: ${trims.length} Cells, ${gib(t.trimBytes)} of build output${r.policy.purgeIgnoredOnPark ? " plus their installs and other ignored paths" : " (the Cells stay; ignored files outside the trim patterns are never touched)"}`);
    for (const i of trims.slice(0, 25)) {
      const paths = i.trim.entries.map((e) => e.path);
      lines.push(`  ${gib(i.trim.bytes).padStart(10)}  ${ageDays(i.idleSince, r.plannedAt).padStart(5)}  ${i.beeLifecycle.padEnd(8)} ${i.beeName || i.beeId}  ${paths.slice(0, 3).join(", ")}${paths.length > 3 ? ` (+${paths.length - 3})` : ""}`);
    }
    if (trims.length > 25) lines.push(`  … ${trims.length - 25} more (use --json)`);
  }
  const held = r.items.filter((i) => i.verdict === "hold");
  const byReason = new Map<string, CellGcItem[]>();
  for (const i of held) byReason.set(i.reason, [...(byReason.get(i.reason) ?? []), i]);
  for (const [reason, items] of [...byReason.entries()].sort((a, b) => b[1].length - a[1].length)) {
    const bytes = items.some((i) => i.bytes != null) ? items.reduce((s, i) => s + (i.bytes ?? 0), 0) : null;
    lines.push(`held ${reason}: ${items.length} Cells, ${gib(bytes)}`);
    if (reason.startsWith("work_")) {
      for (const i of items.sort((a, b) => (b.work?.capturedBytes ?? 0) - (a.work?.capturedBytes ?? 0)).slice(0, 25)) {
        const w = i.work;
        const detail = i.holdDetail ?? null;
        const captured = w?.capturedBytes ?? detail?.capturedBytes ?? null;
        const refusal = w?.refusal ? `${w.refusal}${w.refusalDetail ? ` (${w.refusalDetail})` : ""}` : detail?.message ?? null;
        const why = reason === "work_over_cap" ? `${gib(captured)} of changed paths exceeds the ${gib(r.policy.workBundleMaxBytes ?? null)} cap` : reason === "work_unbundleable" ? refusal ?? "the work cannot be bundled" : `the bundle could not be written${refusal ? `: ${refusal}` : " (reason in hived.log: cell.retention.held)"}`;
        lines.push(`  ${gib(i.bytes).padStart(10)}  ${i.beeLifecycle.padEnd(8)} ${i.beeName || i.beeId}  ${basename(i.wrapperDir)}  ${why}${w == null && detail != null ? " (settled from an earlier inspection)" : ""}`);
        for (const p of w?.largest ?? detail?.largest ?? []) lines.push(`             ${gib(p.bytes).padStart(10)}  ${p.path}`);
      }
      if (items.length > 25) lines.push(`  … ${items.length - 25} more (use --json)`);
    } else if (reason.startsWith("dirty_") || reason === "unregistered" || reason === "inspect_failed") {
      for (const i of items.sort((a, b) => (b.bytes ?? 0) - (a.bytes ?? 0)).slice(0, 25)) {
        lines.push(`  ${gib(i.bytes).padStart(10)}  ${i.beeLifecycle.padEnd(8)} ${i.beeName || i.beeId}  ${basename(i.wrapperDir)}${scratchSuffix(i)}`);
      }
      if (items.length > 25) lines.push(`  … ${items.length - 25} more (use --json)`);
    }
  }
  const kept = r.items.filter((i) => i.verdict === "keep");
  if (kept.length > 0) {
    const counts = new Map<string, number>();
    for (const i of kept) counts.set(i.reason, (counts.get(i.reason) ?? 0) + 1);
    lines.push(`kept: ${[...counts.entries()].map(([k, v]) => `${k}=${v}`).join(" ")}`);
  }
  if (r.outcomes) {
    const done = r.outcomes.filter((o) => o.status === "evicted" || o.status === "removed");
    lines.push(`outcome: ${done.length} reclaimed (${gib(done.reduce((s, o) => s + (o.bytes ?? 0), 0))}), ${r.outcomes.filter((o) => o.status === "refused").length} refused, ${r.outcomes.filter((o) => o.status === "failed").length} failed`);
    for (const o of r.outcomes.filter((x) => x.status === "refused" || x.status === "failed")) {
      lines.push(`  ${o.status} ${o.reason ?? ""} ${basename(o.wrapperDir)}`);
    }
    const kept = r.outcomes.filter((o) => o.keptPaths.length > 0).length;
    if (kept > 0) lines.push(`  ${kept} evicted Cells moved ignored files to cell-keep/ (restored on revive)`);
    const bundled = r.outcomes.filter((o) => o.workBundle != null);
    if (bundled.length > 0) lines.push(`  ${bundled.length} evicted Cells saved their work as bundles under cell-work/ (${gib(bundled.reduce((s, o) => s + (o.workBundle?.bytes ?? 0), 0))}; restored on revive)`);
    for (const o of bundled) lines.push(`    bundle ${gib(o.workBundle!.bytes).padStart(10)}  ${o.workBundle!.commits} commits, ${o.workBundle!.paths} paths  ${basename(o.wrapperDir)}`);
  }
  if (r.stale) {
    const due = (list: Array<{ status: string }>) => list.filter((e) => e.status === "planned" || e.status === "removed" || e.status === "failed");
    const keeps = due(r.stale.keeps);
    const bundles = due(r.stale.bundles);
    if (keeps.length + bundles.length > 0) {
      lines.push(`${r.dryRun ? "stale (would delete)" : "stale deleted"}: ${keeps.length} kept-file sets past their window, ${bundles.length} work bundles past their window or orphaned`);
      for (const k of r.stale.keeps.filter((e) => e.status === "failed")) lines.push(`  failed keep ${k.spaceName}: ${k.reason ?? ""}`);
      for (const b of r.stale.bundles.filter((e) => e.status === "failed")) lines.push(`  failed bundle ${b.cellId}: ${b.reason ?? ""}`);
    }
    const unrestorable = r.stale.bundles.filter((b) => b.restorable === false);
    if (unrestorable.length > 0) {
      lines.push(`work bundle cannot be restored: ${unrestorable.length} bundle${unrestorable.length === 1 ? "" : "s"} whose prerequisites are no longer in the origin (run hive cell work verify <bee>; the bundle file is kept)`);
      for (const b of unrestorable) lines.push(`  ${b.beeName ?? b.beeId ?? "(no bee)"}  ${b.cellId.slice(0, 8)}  missing ${(b.missingPrerequisites ?? []).map((s) => s.slice(0, 12)).join(" ")}`);
    }
    if ((r.stale.unchecked ?? 0) > 0) lines.push(`  ${r.stale.unchecked} bundles left unchecked by the inspection budget`);
  }
  if (r.trimOutcomes) {
    const trimmed = r.trimOutcomes.filter((o) => o.status === "trimmed");
    lines.push(`trim outcome: ${trimmed.length} trimmed (${gib(trimmed.reduce((s, o) => s + (o.bytes ?? 0), 0))}), ${r.trimOutcomes.filter((o) => o.status === "refused").length} refused, ${r.trimOutcomes.filter((o) => o.status === "failed").length} failed`);
    for (const o of r.trimOutcomes.filter((x) => x.status !== "trimmed")) {
      lines.push(`  ${o.status} ${o.reason ?? ""} ${basename(o.wrapperDir)}`);
    }
  }
  return lines;
}

/**
 * `hive bee set-args <bee> -- <args…>` / `bee set-args <bee> --clear` /
 * `bee args <bee>` — per-bee spawn args (schema v5). Takes effect on the
 * bee's NEXT runtime (stop or revive to apply).
 */
async function cmdBee(ctx: CliContext, parsed: Parsed): Promise<number> {
  const sub = parsed.positional[1];
  const needle = parsed.positional[2];
  const usage = "usage: hive bee set-args <bee> -- <args…> | bee set-args <bee> --clear | bee args <bee> | bee swap-account <bee> <account> | bee move <bee> --to <cwd> --cell <id> --placement-version n | bee move-get <moveId>";
  switch (sub) {
    case "move": {
      if (!needle) throw new Error(usage);
      const to = parsed.flags.get("--cwd") ?? parsed.flags.get("--to");
      const cellIdFlag = parsed.flags.get("--cell-id") ?? parsed.flags.get("--cell");
      const placementRaw = parsed.flags.get("--expected-version") ?? parsed.flags.get("--placement-version");
      if (typeof to !== "string" || to.length === 0) {
        throw new Error("usage: hive cell move <bee> --cwd <dir> [--expected-version N] [--cell-id ID]");
      }
      const expectedVersion = placementRaw === undefined ? undefined : Number(placementRaw);
      if (expectedVersion !== undefined && (!Number.isSafeInteger(expectedVersion) || expectedVersion < 0)) {
        throw new Error("cell move: --expected-version must be a non-negative integer");
      }
      if (cellIdFlag !== undefined && (typeof cellIdFlag !== "string" || cellIdFlag.length === 0)) {
        throw new Error("cell move: --cell-id must be a nonempty Cell UUID");
      }
      const cwd = resolve(to);
      const { localRepoIdentity, revParse } = await import("../../driver-cell/src/git.ts");
      const identity = localRepoIdentity(cwd);
      if (!identity) throw new Error(`bee move: ${cwd} is not a git checkout`);
      const observedHead = (parsed.flags.get("--observed-head") as string | undefined) ?? (parsed.flags.get("--head") as string | undefined) ?? revParse(cwd, "HEAD");
      if (!observedHead) throw new Error(`bee move: cannot read HEAD of ${cwd}`);
      const gitCommon = (parsed.flags.get("--git-common-dir") as string | undefined) ?? identity.gitCommonDirRealpath;
      const objectFormat = (parsed.flags.get("--object-format") as string | undefined) ?? identity.objectFormat;
      return withClient(ctx, async (c) => {
        const beeId = await resolveBee(c, needle);
        const current = await c.request<ViewResult>("view", { beeId });
        if (!current.bee) throw new Error(`cell move: bee ${beeId} not found`);
        // Keep inferred CAS inputs stable across a retry after placement. The
        // daemon still binds the caller's key to the complete request hash.
        const previous = current.move?.to.cwd === cwd ? current.move : null;
        const cellId = cellIdFlag ?? previous?.retainedCellId ?? current.bee.cellId;
        if (!cellId) throw new Error(`cell move: bee ${beeId} has no Cell`);
        const r = await c.request<BeeMoveResult>("bee.move", {
          beeId,
          idempotencyKey: (parsed.flags.get("--idempotency-key") as string | undefined) ?? randomUUID(),
          expected: { placementVersion: expectedVersion ?? previous?.from.version ?? current.bee.placementVersion, cellId },
          destination: {
            kind: "local_checkout",
            cwd,
            repository: { version: 1, gitCommonDirRealpath: gitCommon, objectFormat },
            observedHead,
          },
        });
        emit(ctx, [confirm("ok", `bee.move ${r.phase}`, `${beeId} → ${cwd}`, r.deduped)], r, false);
        return 0;
      });
    }
    case "move-get": {
      const moveId = needle;
      if (!moveId) throw new Error(usage);
      return withClient(ctx, async (c) => {
        const r = await c.request<BeeMoveResult>("bee.move.get", { moveId });
        emit(ctx, [confirm("ok", `bee.move ${r.phase}`, r.id, r.deduped)], r, false);
        return 0;
      });
    }
    case "swap-account": {
      const account = parsed.positional[3];
      if (!needle || !account) throw new Error(usage);
      return withClient(ctx, async (c) => {
        const beeId = await resolveBee(c, needle);
        const r = await c.request<SwapAccountResult>("bee.swapAccount", { beeId, account, idempotencyKey: parsed.flags.get("--idempotency-key") as string | undefined });
        const what = r.action === "noop" ? "already on" : r.action === "stop_then_revive" ? `swapping to` : "rebound to";
        emit(
          ctx,
          [
            confirm(
              "ok",
              `${beeId} ${what}`,
              `${r.to}${r.from ? ` (from ${r.from})` : ""}${r.rekeyed ? "; conversation resumes under a new session id" : ""}${r.commandId != null ? ` (stop ${r.commandId} → revive)` : ""}`,
              r.deduped,
            ),
          ],
          r,
          false,
        );
        return 0;
      });
    }
    case "set-args": {
      if (!needle) throw new Error(usage);
      const clear = parsed.flags.get("--clear") === true;
      const args = clear ? null : (parsed.rest ?? (parsed.args.length > 0 ? parsed.args : null));
      if (!clear && (args === null || args.length === 0)) throw new Error(`${usage}\n(pass the args after \`--\`, or --clear to remove them)`);
      return withClient(ctx, async (c) => {
        const beeId = await resolveBee(c, needle);
        const result = await c.request<SetArgsResult>("bee.setArgs", {
          beeId,
          args,
          idempotencyKey: parsed.flags.get("--idempotency-key") as string | undefined,
        });
        emit(
          ctx,
          [
            confirm(
              result.applied ? "ok" : "info",
              result.applied ? "set" : "unchanged",
              `args for ${beeId}: ${result.bee.args ? JSON.stringify(result.bee.args) : "(none)"} — applies to the next runtime (stop or revive)`,
            ),
          ],
          publicEnvRecords(result),
          false,
        );
        return 0;
      });
    }
    case "args": {
      if (!needle) throw new Error(usage);
      const { result, stale } = await readPath(
        ctx,
        async (c) => {
          return c.request<ViewResult>("view", { beeId: await resolveBee(c, needle) });
        },
        (store) => store.view(resolveBeeIn(store.list(null), needle)),
      );
      const args = result.bee?.args ?? null;
      emit(ctx, [`${result.bee?.id ?? needle} args: ${args ? JSON.stringify(args) : "(none)"}`], { beeId: result.bee?.id ?? null, args }, stale);
      return 0;
    }
    default:
      throw new Error(usage);
  }
}

async function cmdView(ctx: CliContext, parsed: Parsed): Promise<number> {
  const needle = parsed.positional[1];
  if (!needle) throw new Error("usage: hive view <bee>");
  const { result, stale } = await readPath(
    ctx,
    async (c) => {
      const beeId = await resolveBee(c, needle);
      return c.request<ViewResult>("view", { beeId });
    },
    (store) => {
      const beeId = resolveBeeIn(store.list(null), needle);
      return store.view(beeId);
    },
  );
  emit(ctx, () => renderBeeView(result, stale), publicEnvRecords(result), stale);
  return 0;
}

async function cmdList(ctx: CliContext, parsed: Parsed): Promise<number> {
  const lifecycle =
    parsed.flags.get("--archived") === true
      ? "archived"
      : parsed.flags.get("--all") === true
        ? null
        : ((parsed.flags.get("--lifecycle") as string | undefined) ?? "active");
  const limit = parsed.flags.get("--limit") as string | undefined;
  const after = parsed.flags.get("--after") as string | undefined;
  if (limit === undefined && after !== undefined) throw new Error("ls: --after requires --limit");
  const page = limit === undefined ? {} : { limit: Number(limit), ...(after === undefined ? {} : { after }) };
  const { result, stale } = await readPath<ListResult>(
    ctx,
    (c) => c.request<ListResult>("list", { ...(lifecycle == null ? {} : { lifecycle }), ...page }),
    (store) => ({ views: store.list(lifecycle) }),
  );
  emit(ctx, () => [...renderBeeList(result.views, stale), ...(typeof result.next === "string" ? [dim(`next page: --after ${result.next}`)] : [])], publicEnvRecords(result), stale);
  return 0;
}

async function cmdMailBatch(ctx: CliContext, parsed: Parsed): Promise<number> {
  const [,needle,batchId,rawId] = parsed.positional;
  const messageId = Number(rawId), offset = Number(parsed.flags.get("--offset") ?? 0), limit = Number(parsed.flags.get("--limit") ?? 16384);
  if (!needle || !batchId || !Number.isSafeInteger(messageId) || messageId < 1 || !Number.isSafeInteger(offset) || offset < 0 || !Number.isSafeInteger(limit) || limit < 4 || limit > 16384) throw new Error("usage: hive mail-batch <bee> <batch-id> <message-id> [--offset <bytes>] [--limit <bytes>] [--json]");
  const field = parsed.flags.get("--field") ?? "body";
  if (field !== "body" && field !== "sender") throw new Error("mail-batch --field must be body or sender");
  const {result,stale} = await readPath(ctx, async c => {
    const beeId = await resolveBee(c, needle);
    return c.request<{body:string}>("mail.batch.read",{beeId,batchId,messageId,offset,limit,field});
  }, () => { throw new Error("mail.batch.read requires the registered Apiary authority or its attested owning-bee proxy"); });
  emit(ctx,[result.body],result,stale);
  return 0;
}

const MAIL_RESOLVE_USAGE = "usage: hive mail resolve <bee> <message-id> --resend|--drop --register [--idempotency-key key] [--json]\n" +
  "  resolves a held delivery from a terminal when the Apiary app is not running.\n" +
  "  needs local service trust on: rpcLocalTrust.requireObservationCaller: true in the node's config.json.\n" +
  "  refused inside a bee, and while another live local service (the Apiary app) holds the registration.";

const LOCAL_TRUST_REFUSALS: Record<string, string> = {
  trust_disabled: "local service trust is off on this node; set rpcLocalTrust.requireObservationCaller: true in the node's config.json",
  registered_service_still_live: "another live local service (normally the Apiary app) holds the registration; resolve the delivery there",
  registration_key_unavailable: "the node's registration key is unavailable to this user",
  local_required: "registration needs the node's local socket",
};

async function cmdMail(ctx: CliContext, parsed: Parsed): Promise<number> {
  const [, action, needle, rawId] = parsed.positional;
  const messageId = Number(rawId);
  const resend = parsed.flags.get("--resend") === true, drop = parsed.flags.get("--drop") === true;
  if (action !== "resolve" || !needle || !Number.isSafeInteger(messageId) || messageId < 1 || resend === drop || parsed.flags.get("--register") !== true) throw new Error(MAIL_RESOLVE_USAGE);
  const verb = resend ? "mail.delivery.resend_anyway" : "mail.delivery.drop";
  const key = parsed.flags.get("--idempotency-key");
  const r = await withClient(ctx, async (c) => {
    if (!c.capabilities.includes("mail.delivery.confirmation.v1")) throw new RpcError("capability_missing", "Update Honeybee: mail.delivery.confirmation.v1 is required.");
    const beeId = await resolveBee(c, needle);
    const { view } = await c.request<ViewResult>("view", { beeId });
    const held = view.deliveryConfirmations?.find((row) => row.messageId === messageId && row.state === "held");
    if (!held) throw new RpcError("delivery_not_held", `message ${messageId} is not a held delivery for ${needle}`);
    const generation = held.reason === "generation_changed" ? view.generation : held.generation;
    if (generation === null) throw new RpcError("stale_generation", `${needle} has no runtime generation to resolve against`);
    try { await registerLocalTrust(ctx, c); }
    catch (err) {
      const reason = err instanceof RpcError ? err.details?.reason : undefined;
      if (err instanceof RpcError && typeof reason === "string" && LOCAL_TRUST_REFUSALS[reason]) throw new RpcError(err.code, LOCAL_TRUST_REFUSALS[reason], err.details);
      throw err;
    }
    return c.request<DeliveryConfirmationResolution>(verb, { beeId, messageId, generation, idempotencyKey: typeof key === "string" ? key : `cli-mail-resolve:${beeId}:${messageId}:${generation}:${resend ? "resend_anyway" : "drop"}` });
  });
  const detail = r.action === "drop" ? `message ${r.messageId} dropped` : `message ${r.messageId} resent as ${r.replacementMessageId}`;
  emit(ctx, [confirm("ok", r.action === "drop" ? "dropped" : "resent", detail, r.deduped === true)], r, false);
  return 0;
}

const MAILBOX_USAGE = "usage: hive mailbox <bee> [--since <message-id>] [--unread]";

async function cmdMailbox(ctx: CliContext, parsed: Parsed): Promise<number> {
  const needle = parsed.positional[1];
  if (!needle) throw new Error(MAILBOX_USAGE);
  const sinceRaw = parsed.flags.get("--since") as string | undefined;
  const sinceId = sinceRaw === undefined ? undefined : Number(sinceRaw);
  if (sinceId !== undefined && (!Number.isSafeInteger(sinceId) || sinceId < 0)) {
    throw new Error(`${MAILBOX_USAGE}\n(--since takes a message id, got '${sinceRaw}')`);
  }
  const unread = parsed.flags.get("--unread") === true;
  const filters = { ...(sinceId ? { sinceId } : {}), ...(unread ? { unread } : {}) };
  const { result, stale } = await readPath(
    ctx,
    async (c) => {
      const beeId = await resolveBee(c, needle);
      return c.request<MailboxResult>("mailbox", { beeId, ...filters });
    },
    (store) => {
      const beeId = resolveBeeIn(store.list(null), needle);
      return { messages: filterMailbox(store.mailbox(beeId), filters) };
    },
  );
  emit(ctx, () => renderMailbox(result.messages, stale), result, stale);
  return 0;
}

const ACK_USAGE = "usage: hive ack <bee> <message-id> | hive ack <bee> --all";

/**
 * `hive ack <bee> <id>|--all` — mark a mailbox-only bee's mail read through
 * the given id. Read state is the mailbox row's delivery mark, so
 * `mailbox --unread` and `events --kind 'mail.*'` reflect the ack.
 */
async function cmdAck(ctx: CliContext, parsed: Parsed): Promise<number> {
  const needle = parsed.positional[1];
  const idRaw = parsed.positional[2];
  const all = parsed.flags.get("--all") === true;
  if (!needle || (idRaw === undefined) === !all) throw new Error(ACK_USAGE);
  const throughId = idRaw === undefined ? undefined : Number(idRaw);
  if (throughId !== undefined && (!Number.isSafeInteger(throughId) || throughId <= 0)) {
    throw new Error(`${ACK_USAGE}\n(message id must be a positive integer, got '${idRaw}')`);
  }
  const result = await withClient(ctx, async (c) => {
    const beeId = await resolveBee(c, needle);
    return c.request<{ acked: number[] }>("mail.ack", { beeId, ...(all ? { all: true } : { throughId }) });
  });
  emit(
    ctx,
    [confirm("ok", "acked", result.acked.length === 0 ? "nothing unread" : `${result.acked.length} message(s) through ${result.acked[result.acked.length - 1]}`, result.acked.length === 0)],
    result,
    false,
  );
  return 0;
}

// ---------------------------------------------------------------------------
// buz compatibility (contract B4a: buz IS the mailbox)
// ---------------------------------------------------------------------------

/** v1 tier → v2 urgency (the Q2 amendment's mapping). */
const TIER_TO_URGENCY: Record<string, string> = {
  interrupt: "now",
  "next-tool": "next",
  queue: "idle",
  passive: "idle",
};

/**
 * `hive buz <send|inbox|…>` — the v1 buz surface mapped onto the mailbox.
 * Imported bees carry preambles and histories that speak
 * `hive buz send <bee> --sender <me> -p "<body>"`; this keeps that muscle
 * memory working. Tiers map onto urgency; everything lands in the ONE
 * mailbox — there is no buz store. Sender defaults to the ambient
 * HIVE_BEE_ID (a bee messaging a peer), exactly the old default.
 */
async function cmdBuz(ctx: CliContext, parsed: Parsed): Promise<number> {
  const sub = parsed.positional[1];
  switch (sub) {
    case "send": {
      const target = parsed.positional[2];
      const prompt =
        (parsed.flags.get("--prompt") as string | undefined) ?? parsed.positional.slice(3).join(" ");
      if (!target || prompt.length === 0) {
        throw new Error(
          "usage: hive buz send <bee> -p <body> [--sender <bee>|--sender-human <name>] " +
            "[--tier interrupt|next-tool|queue|passive | --urgency now|next|idle] [--sender-kind human|automation] [--wait]",
        );
      }
      const tier = parsed.flags.get("--tier") as string | undefined;
      if (tier !== undefined && TIER_TO_URGENCY[tier] === undefined) {
        throw new Error(
          `buz: unknown tier "${tier}" — tiers map onto urgency: interrupt→now, next-tool→next, queue/passive→idle`,
        );
      }
      const senderHuman = parsed.flags.get("--sender-human") as string | undefined;
      if (senderHuman !== undefined && parsed.flags.has("--sender")) {
        throw new Error("buz: --sender and --sender-human are mutually exclusive");
      }
      const fwd: Parsed = { ...parsed, positional: ["send", target, prompt], flags: new Map(parsed.flags) };
      fwd.flags.delete("--prompt");
      fwd.flags.delete("--tier");
      fwd.flags.delete("--sender-human");
      if (tier !== undefined && !parsed.flags.has("--urgency")) {
        fwd.flags.set("--urgency", TIER_TO_URGENCY[tier] as string);
      }
      return cmdSend(ctx, fwd, senderHuman === undefined ? {} : { humanSender: senderHuman });
    }
    case "inbox": {
      const target = parsed.positional[2] ?? process.env.HIVE_BEE_ID;
      if (!target) {
        throw new Error("usage: hive buz inbox [bee]   (defaults to HIVE_BEE_ID inside a bee)");
      }
      return cmdMailbox(ctx, { ...parsed, positional: ["mailbox", target] });
    }
    case "outbox":
    case "queue":
    case "quarantine":
    case "requeue":
    case "read":
    case "cancel":
    case "reconcile":
    case "purge":
    case "config": {
      ctx.io.err(
        `hive buz ${sub}: retired — buz is the mailbox now (one store, no tier machinery).\n` +
          "  queued/undelivered:  hive mailbox <bee>\n" +
          "  delivery history:    hive events --bee <bee> --kind 'mail.*'\n" +
          "  send with urgency:   hive send <bee> <msg> --urgency now|next|idle",
      );
      return 1;
    }
    default:
      throw new Error(
        "usage: hive buz <send|inbox> …   (buz is the mailbox: send maps to `send`, inbox to `mailbox`)",
      );
  }
}

async function cmdCommands(ctx: CliContext, parsed: Parsed): Promise<number> {
  const needle = parsed.positional[1];
  if (!needle) throw new Error("usage: hive commands <bee>");
  const { result, stale } = await readPath(
    ctx,
    async (c) => {
      const beeId = await resolveBee(c, needle);
      return c.request<CommandsResult>("commands", { beeId });
    },
    (store) => {
      const beeId = resolveBeeIn(store.list(null), needle);
      return { commands: store.commands(beeId) };
    },
  );
  emit(ctx, () => renderCommands(result.commands, stale), publicEnvRecords(result), stale);
  return 0;
}

const CONFIG_USAGE = "usage: hive config get cells.retention[.<key>] | node.startFloor[.<key>] [--effective] | hive config set cells.retention.<key> | node.startFloor.<key> <value>   (value is json: plan, true, 7, null; --data-dir names the node; the daemon reads config.json at boot)";

/** The retention section of this node's config.json, read or written through the daemon's own parser; the rest of the file is never printed. */
function cmdConfig(ctx: CliContext, parsed: Parsed): number {
  const action = parsed.positional[1];
  const key = parsed.positional[2];
  if ((action !== "get" && action !== "set") || !key || !/^(cells\.retention|node\.startFloor)(\.[A-Za-z]+)?$/.test(key)) throw new Error(CONFIG_USAGE);
  const sub = key.split(".")[2];
  const configPath = ctx.cfg.configPath;
  if (key.startsWith("node.startFloor")) return cmdStartFloorConfig(ctx, parsed, action, key, sub, configPath);
  const effectiveOf = (reading: ReturnType<typeof readRetentionConfig>): Record<string, unknown> => {
    const r = reading.resolved;
    const days = (ms: number | null) => (ms == null ? null : ms / 86_400_000);
    return {
      nodeKind: reading.nodeKind, enabled: r.enabled, mode: r.mode, idleDays: days(r.idleMs), archivedAfterDays: days(r.archivedAfterMs), stoppedAfterDays: days(r.stoppedAfterMs), retainedAfterDays: days(r.retainedAfterMs),
      keepDays: days(r.keepMs), workBundle: r.workBundle, workBundleMaxBytes: r.workBundleMaxBytes, workBundleKeepDays: days(r.workBundleKeepMs), inspectBudgetSeconds: r.inspectBudgetMs == null ? null : r.inspectBudgetMs / 1000,
      budgetEnforce: r.budgetEnforce, minFreePercent: r.minFreePercent, minFreeBytes: r.minFreeBytes, pressureIdleAfterDays: days(r.pressureIdleAfterMs), fetchUpstream: r.fetchUpstream, maxPerPass: r.maxPerPass, maxEvictionsPerDay: r.maxEvictionsPerDay,
      intervalHours: r.intervalMs / 3_600_000, trimAfterHours: r.trimAfterMs == null ? null : r.trimAfterMs / 3_600_000, purgeIgnoredOnPark: r.purgeIgnoredOnPark, evictionRequiresWip: r.evictionRequiresWip, wipPushOnTurnEnd: r.wipPushOnTurnEnd, warnings: r.warnings,
    };
  };
  if (action === "get") {
    const reading = readRetentionConfig(configPath);
    const effective = parsed.flags.get("--effective") === true;
    const value = sub == null ? (effective ? effectiveOf(reading) : reading.raw) : effective ? effectiveOf(reading)[sub] : reading.raw?.[sub];
    const lines = sub == null
      ? [`cells.retention (${effective ? "effective, defaults applied" : "as written"}) in ${tildify(configPath)}:`, JSON.stringify(value ?? null, null, 2)]
      : [`${key} = ${value === undefined ? "(unset)" : JSON.stringify(value)}${effective ? ` (effective, nodeKind ${reading.nodeKind})` : ""}`];
    emit(ctx, lines, { key, effective, nodeKind: reading.nodeKind, value: value ?? null, configPath }, false);
    return 0;
  }
  const rawValue = parsed.positional[3];
  if (sub == null || rawValue === undefined) throw new Error(CONFIG_USAGE);
  if (!(RETENTION_CONFIG_KEYS as readonly string[]).includes(sub)) throw new Error(`hive config: ${key} is not a retention key (known: ${RETENTION_CONFIG_KEYS.map((k) => `cells.retention.${k}`).join(", ")})`);
  let value: unknown;
  try {
    value = JSON.parse(rawValue);
  } catch {
    value = rawValue;
  }
  const reading = patchRetentionConfig(configPath, { [sub]: rawValue === "unset" ? undefined : value });
  const lines = [confirm("ok", `${key} = ${rawValue === "unset" ? "(unset)" : JSON.stringify(value)}`, `written to ${tildify(configPath)} (0600, other keys preserved); effective ${sub} is ${JSON.stringify(effectiveOf(reading)[sub])}; the daemon reads it at its next boot`)];
  emit(ctx, lines, { key, value: value ?? null, effective: effectiveOf(reading)[sub] ?? null, configPath }, false);
  return 0;
}

function cmdStartFloorConfig(ctx: CliContext, parsed: Parsed, action: "get" | "set", key: string, sub: string | undefined, configPath: string): number {
  const effectiveOf = (reading: ReturnType<typeof readStartFloorConfig>): Record<string, unknown> => {
    const { enabled, minFreeBytes, minFreeInodes, warnings } = reading.resolved;
    return { enabled, minFreeBytes, minFreeInodes, warnings };
  };
  if (action === "get") {
    const reading = readStartFloorConfig(configPath);
    const effective = parsed.flags.get("--effective") === true;
    const value = sub == null ? (effective ? effectiveOf(reading) : reading.raw) : effective ? effectiveOf(reading)[sub] : reading.raw?.[sub];
    const lines = sub == null
      ? [`node.startFloor (${effective ? "effective, defaults applied" : "as written"}) in ${tildify(configPath)}:`, JSON.stringify(value ?? null, null, 2)]
      : [`${key} = ${value === undefined ? "(unset)" : JSON.stringify(value)}${effective ? " (effective)" : ""}`];
    emit(ctx, lines, { key, effective, value: value ?? null, configPath }, false);
    return 0;
  }
  const rawValue = parsed.positional[3];
  if (sub == null || rawValue === undefined) throw new Error(CONFIG_USAGE);
  if (!(START_FLOOR_CONFIG_KEYS as readonly string[]).includes(sub)) throw new Error(`hive config: ${key} is not a start floor key (known: ${START_FLOOR_CONFIG_KEYS.map((k) => `node.startFloor.${k}`).join(", ")})`);
  let value: unknown;
  try {
    value = JSON.parse(rawValue);
  } catch {
    value = rawValue;
  }
  const reading = patchStartFloorConfig(configPath, { [sub]: rawValue === "unset" ? undefined : value });
  const lines = [confirm("ok", `${key} = ${rawValue === "unset" ? "(unset)" : JSON.stringify(value)}`, `written to ${tildify(configPath)} (0600, other keys preserved); effective ${sub} is ${JSON.stringify(effectiveOf(reading)[sub])}; the daemon reads it at its next boot`)];
  emit(ctx, lines, { key, value: value ?? null, effective: effectiveOf(reading)[sub] ?? null, configPath }, false);
  return 0;
}

async function cmdDeployInfo(ctx: CliContext): Promise<number> {
  const daemon = await withClient(ctx, (c) => c.request<Record<string, unknown>>("deployInfo"), { legacyProtocolVerbs: ["deployInfo"] });
  const result = { ...daemon, cliIdentity: BUILD_IDENTITY, daemonIdentity: daemon.identity ?? null };
  const disk = daemon.cellDisk as CellDiskStatus | null | undefined;
  const capacity = daemon.capacity as NodeCapacity | null | undefined;
  emit(ctx, () => [...(disk ? [cellDiskLine(disk)] : []), ...(capacity ? [capacityLine(capacity)] : []), JSON.stringify(result, null, 2)], result, false);
  return 0;
}

async function cmdHumanRef(ctx: CliContext, parsed: Parsed): Promise<number> {
  const [, action = "status", sub, installationId] = parsed.positional;
  if (action === "status") {
    const result = await withClient(ctx, (c) => c.request<import("../../daemon/src/protocol.ts").HumanRefStatusResult>("humanRef.status"));
    emit(ctx, [result.issuer ? `human reference issuer: ${result.issuer.namespace} (${result.installationId}; authority ${result.issuer.authorityId})` : `human reference issuer: not enrolled (${result.installationId})`], result, false);
    return 0;
  }
  if (action === "enroll" && sub) {
    const receipt = JSON.parse(readFileSync(resolve(sub), "utf8")) as unknown;
    const result = await withClient(ctx, (c) => c.request<import("../../daemon/src/protocol.ts").HumanRefEnrollResult>("humanRef.enroll", { receipt }));
    emit(ctx, [`${result.applied ? "enrolled" : "already enrolled"}: ${result.issuer.namespace} (${result.issuer.installationId})`], result, false);
    return 0;
  }
  if (action === "registry" && (sub === "init" || sub === "status")) {
    const result = await withClient(ctx, (c) => c.request<import("../../daemon/src/protocol.ts").HumanRefRegistryStatusResult>(sub === "init" ? "humanRef.registry.init" : "humanRef.registry.status"));
    emit(ctx, [result.registry ? `human reference registry: ${result.registry.authorityId} (${result.registry.allocations} permanent allocations)` : "human reference registry: not initialized"], result, false);
    return 0;
  }
  if (action === "registry" && sub === "reserve" && installationId) {
    const receipt = await withClient(ctx, (c) => c.request<import("../../daemon/src/protocol.ts").HumanRefReceipt>("humanRef.registry.reserve", { installationId }));
    // Plain mode also emits the exact portable receipt, ready for file redirection.
    emit(ctx, [JSON.stringify(receipt, null, 2)], receipt, false);
    return 0;
  }
  throw new Error("usage: hive human-ref status | enroll <receipt.json> | registry init|status|reserve <installation-id>");
}

async function readyHealth(client: RpcClient, params: Record<string, unknown> = {}, timeoutMs?: number): Promise<HealthResult> {
  const health = await client.request<HealthResponse>("health", params, timeoutMs);
  if (isStartingHealth(health)) throw new RpcError("daemon_starting", describeStartingBoot(health.boot), { boot: health.boot });
  return health;
}

function startingLine(health: StartingHealthResult): string {
  return confirm("warn", "daemon:", `starting (pid ${health.pid}) — ${describeStartingBoot(health.boot)}`);
}

async function cmdHealth(ctx: CliContext): Promise<number> {
  const response = await withClient(ctx, (c) => c.request<HealthResponse>("health"), { acceptStarting: true });
  if (isStartingHealth(response)) {
    emit(ctx, [startingLine(response)], response, false);
    return HEALTH_EXIT_STARTING;
  }
  const result = response;
  emit(ctx, () => [...renderHealth(result), ...(result.cellDisk ? [cellDiskLine(result.cellDisk)] : []), ...(result.capacity ? [capacityLine(result.capacity)] : [])], result, false);
  return 0;
}

/** F8: the node's per-harness executable facts (same resolver as spawn). */
async function cmdHarnesses(ctx: CliContext): Promise<number> {
  const result = await withClient(ctx, (c) => c.request<NodeHarnessesResult>("node.harnesses"));
  const lines = result.harnesses.map((h) =>
    h.unavailable
      ? `${h.harness}: unavailable — ${h.unavailable}`
      : (h.present
      ? `${h.harness}: ${h.path} (${h.source}${h.version ? `; ${h.version}` : ""})`
      : `${h.harness}: not found — command '${h.command}' resolves nowhere on this node (PATH + standard install dirs)`) + (h.nativeLogin ? " · this computer's sign-in can be imported (hive account import " + h.harness + ")" : ""),
  );
  emit(ctx, lines, result, false);
  return 0;
}

async function cmdWatch(ctx: CliContext, parsed: Parsed): Promise<number> {
  const filterBee = parsed.flags.get("--bee") as string | undefined;
  const client = await connectDaemon(ctx);
  const printSnapshot = (snap: SnapshotResult): void => {
    for (const line of renderWatchSnapshot(snap.seq, snap.views, filterBee)) ctx.io.out(line);
  };
  client.onEvent = (frame: WatchFrame) => {
    if (frame.type === "gap") {
      // Fail-closed cursor: on any gap, refetch the snapshot.
      ctx.io.out(`${yellow("gap")}  ${dim("→ refetching snapshot")}  ${dim(`seq=${frame.seq}`)}`);
      void client.request<SnapshotResult>("snapshot").then(printSnapshot);
      return;
    }
    for (const ev of frame.events) {
      if (filterBee && ev.beeId !== filterBee) continue; // whole-node stream, client-side filter (Q2)
      ctx.io.out(renderWatchEvent(ev.seq, ev.kind, ev.beeId));
    }
  };
  const snap = await client.request<SnapshotResult>("watch");
  printSnapshot(snap);
  await new Promise<void>((resolveDone) => {
    client.onClose = () => resolveDone();
    process.once("SIGINT", () => {
      client.close();
      resolveDone();
    });
  });
  return 0;
}

// ---------------------------------------------------------------------------
// templates + packages (WP6a)
// ---------------------------------------------------------------------------

interface RegistryRowLike {
  id: string;
  name: string;
  scope: string;
  source: string;
  updatedAt: number;
}

function resolveRegistryRow<T extends RegistryRowLike>(rows: T[], needle: string, what: string): T {
  const byId = rows.find((r) => r.id === needle);
  if (byId) return byId;
  const byName = rows.filter((r) => r.name === needle);
  if (byName.length === 1) return byName[0] as T;
  if (byName.length > 1) {
    throw new Error(`${what} name '${needle}' is ambiguous across scopes (${byName.map((r) => r.scope).join(", ")}) — use the id`);
  }
  throw new Error(`${what} not found: ${needle}`);
}

export function interpolateTemplatePrompt(prompt: string, input: string): string {
  if (prompt.includes("{{input}}")) return prompt.replaceAll("{{input}}", input);
  return input.length > 0 ? `${prompt}\n\n${input}` : prompt;
}

type TemplateRunMode = "template" | "spawn" | "x" | "run";

type TemplateInvocation = {
  template: TemplateRow;
  parsed: Parsed;
  prompt: string;
  wait: boolean;
};

function templateHarnessArgs(template: TemplateRow, agent: string, parsed: Parsed): string[] {
  const args = [...template.args];
  if (template.model) args.push("--model", template.model);
  if (template.effort) {
    if (agent === "codex") args.push("-c", `model_reasoning_effort=${JSON.stringify(template.effort)}`);
    else args.push("--effort", template.effort);
  }

  const yolo = parsed.flags.get("--yolo") === true
    ? true
    : parsed.flags.get("--no-yolo") === true
      ? false
      : template.yolo;
  if (yolo) {
    if (agent === "codex") args.push("--dangerously-bypass-approvals-and-sandbox");
    else if (agent === "claude" || agent === "agy") args.push("--dangerously-skip-permissions");
    else if (agent === "grok") args.push("--permission-mode", "bypassPermissions");
    else if (agent === "muse") args.push("--yolo");
  }

  const explicitPreamble = parsed.flags.get("--preamble") as string | undefined;
  const preamble = explicitPreamble ?? template.preamble;
  const preambleEnabled = parsed.flags.get("--no-preamble") === true
    ? false
    : explicitPreamble !== undefined
      ? true
      : template.preambleEnabled;
  if (preambleEnabled && preamble) {
    if (agent !== "claude") {
      throw new Error(`template ${template.name}: custom preamble execution is only supported for claude in v2`);
    }
    args.push("--append-system-prompt", preamble);
  }

  // Template fields are defaults; explicit per-invocation argv comes last and
  // therefore wins in the daemon's adapter-aware argv composer.
  args.push(...parsed.args, ...(parsed.rest ?? []));
  return args;
}

async function loadTemplateForRun(ctx: CliContext, needle: string): Promise<TemplateRow> {
  return withClient(ctx, async (c) => {
    const { templates } = await c.request<TemplateListResult>("template.list");
    const row = resolveRegistryRow(templates, needle, "template");
    return (await c.request<TemplateGetResult>("template.get", { id: row.id })).template;
  });
}

async function buildTemplateInvocation(
  ctx: CliContext,
  parsed: Parsed,
  mode: TemplateRunMode,
): Promise<TemplateInvocation> {
  const templateName = mode === "template"
    ? parsed.positional[2]
    : parsed.flags.get("--template") as string | undefined;
  if (!templateName) {
    throw new Error(
      mode === "template"
        ? "usage: hive template run <name> [extra input] [--wait] [--cwd d] [--name n] [-- <agent-args…>]"
        : "--template requires a template name",
    );
  }
  if (parsed.flags.has("--agent")) throw new Error("--template cannot be combined with --agent; the template owns the agent");
  if (mode === "spawn" && parsed.positional.length > 1) {
    throw new Error(`hive ${mode} --template cannot be combined with a positional agent/name`);
  }
  const wait = mode === "run" || parsed.flags.get("--wait") === true;

  const template = await loadTemplateForRun(ctx, templateName);
  const selected = agentAccountSelection(template.agent);
  const flags = new Map(parsed.flags);
  for (const control of ["--template", "--wait", "--prompt", "--name", "--yolo", "--no-yolo", "--preamble", "--no-preamble"]) {
    flags.delete(control);
  }
  flags.set("--agent", selected.agent);
  if (!flags.has("--cwd")) {
    flags.set("--cwd", template.cwdPolicy === "fixed" ? (template.cwd as string) : process.cwd());
  }
  if (!flags.has("--account")) {
    if (template.account) flags.set("--account", template.account);
    else if (selected.account) flags.set("--account", selected.account);
  }
  if (!flags.has("--substrate") && template.substrate) flags.set("--substrate", template.substrate);

  const input = (parsed.flags.get("--prompt") as string | undefined) ??
    parsed.positional.slice(mode === "template" ? 3 : 1).join(" ");
  const name = (parsed.flags.get("--name") as string | undefined) ?? template.name;
  const lists = new Map(parsed.lists);
  const explicitEnv = lists.get("--env") ?? [];
  lists.set("--env", [
    ...Object.entries(template.env).map(([key, value]) => `${key}=${value}`),
    ...explicitEnv,
  ]);
  return {
    template,
    prompt: interpolateTemplatePrompt(template.prompt, input),
    wait,
    parsed: {
      ...parsed,
      positional: [wait ? "run" : "x", name],
      flags,
      tags: [...template.tags, ...parsed.tags],
      args: templateHarnessArgs(template, selected.agent, parsed),
      lists,
      rest: null,
    },
  };
}

async function runTemplateInvocation(ctx: CliContext, parsed: Parsed, mode: TemplateRunMode): Promise<number> {
  const plan = await buildTemplateInvocation(ctx, parsed, mode);
  if (plan.wait) {
    const flags = new Map(plan.parsed.flags);
    // Legacy template --wait leaves the bee reachable for inspection.
    flags.set("--keep", true);
    return cmdRun(ctx, { ...plan.parsed, flags, positional: ["run", plan.parsed.positional[1] as string, plan.prompt] });
  }
  return cmdX(ctx, { ...plan.parsed, positional: ["x", plan.parsed.positional[1] as string, plan.prompt] });
}

function championLine(prefix: string, c: ChampionRow): string {
  const state = c.archivedAt != null ? "archived" : c.currentBeeId ? `bee ${c.currentBeeId.slice(0, 8)}` : "no incarnation";
  return `${prefix}${c.id}  ${c.name}  ${c.agent}${c.model ? ` ${c.model}` : ""}${c.effort ? `/${c.effort}` : ""}  ${state}  ${dim(c.home)}${c.templateId ? ` template=${c.templateId}` : ""}`;
}

async function cmdChampion(ctx: CliContext, parsed: Parsed): Promise<number> {
  const sub = parsed.positional[1] ?? "list";
  const flag = (name: string): string | undefined => parsed.flags.get(name) as string | undefined;
  switch (sub) {
    case "list":
    case "ls": {
      const { result, stale } = await readPath(
        ctx,
        (c) => c.request<ChampionListResult>("champion.list", {}),
        (store) => ({ champions: store.listChampions() }),
      );
      const lines = result.champions.map((c) => championLine(stale ? "stale: " : "", c));
      emit(ctx, lines.length > 0 ? lines : [`${stale ? "stale: " : ""}${dim("no champions")}`], result, stale);
      return 0;
    }
    case "get":
    case "show": {
      const id = parsed.positional[2];
      if (!id) throw new Error("usage: hive champion get <id>");
      const result = await withClient(ctx, (c) => c.request<ChampionGetResult>("champion.get", { id }));
      emit(ctx, [championLine("", result.champion), ...(result.bee ? [`  runtime ${result.bee.view.runtimeState} lifecycle ${result.bee.view.lifecycle}`] : []), ...result.homeObjects.slice(0, 3).map((o) => `  home bundle ${o.ref.slice(0, 12)} ${o.bytes} bytes ${o.files} files ${new Date(o.closedAt).toISOString()}`)], result, false);
      return 0;
    }
    case "put": {
      const name = flag("--name") ?? parsed.positional[2];
      if (!name) throw new Error("usage: hive champion put --name <name> --agent <agent> [--id slug] [--home dir] [--template id] [--model m] [--effort e] [--archived|--active]");
      const result = await withClient(ctx, (c) => c.request<ChampionPutResult>("champion.put", {
        name,
        ...(flag("--id") ? { id: flag("--id") } : {}),
        ...(flag("--agent") ? { agent: flag("--agent") } : {}),
        ...(flag("--home") ? { home: resolve(flag("--home") as string) } : {}),
        ...(flag("--template") ? { templateId: flag("--template") } : {}),
        ...(flag("--model") ? { model: flag("--model") } : {}),
        ...(flag("--effort") ? { effort: flag("--effort") } : {}),
        ...(parsed.flags.get("--archived") === true ? { archived: true } : parsed.flags.get("--active") === true ? { archived: false } : {}),
        idempotencyKey: flag("--idempotency-key") ?? `champion-put-${randomUUID()}`,
      }));
      emit(ctx, [confirm("ok", result.outcome, championLine("", result.champion))], result, false);
      return 0;
    }
    case "start": {
      const id = parsed.positional[2];
      if (!id) throw new Error("usage: hive champion start <id> [--prompt text] [--home-bundle file --epoch n] [--home-ref sha --epoch n]");
      const bundleFile = flag("--home-bundle");
      const handover: Record<string, unknown> = {};
      if (bundleFile) {
        const exported = JSON.parse(readFileSync(resolve(bundleFile), "utf8")) as ChampionExportResult;
        if (!exported.home || !exported.homeBytes) throw new Error(`${bundleFile} carries no home bundle`);
        handover.homeRef = exported.home.ref;
        handover.homeBytes = exported.homeBytes;
        handover.epoch = flag("--epoch") !== undefined ? Number(flag("--epoch")) : exported.home.epoch;
      } else if (flag("--home-ref")) {
        handover.homeRef = flag("--home-ref");
        if (flag("--epoch") === undefined) throw new Error("--home-ref needs --epoch");
        handover.epoch = Number(flag("--epoch"));
      } else if (flag("--epoch") !== undefined) handover.epoch = Number(flag("--epoch"));
      if (handover.epoch !== undefined && !Number.isInteger(handover.epoch)) throw new Error("--epoch must be an integer");
      const result = await withClient(ctx, (c) => c.request<ChampionStartResult>("champion.start", { id, ...(flag("--prompt") ? { prompt: flag("--prompt") } : {}), ...handover, idempotencyKey: flag("--idempotency-key") ?? `champion-start-${randomUUID()}` }));
      emit(ctx, [confirm("ok", result.started, `champion ${id} → bee ${result.beeId} epoch ${result.epoch}${result.homeRestored ? " (home restored from the bundle)" : result.restoreSkipped ? ` (home not restored: ${result.restoreSkipped})` : ""}${result.replacedBeeId ? `; replaced ${result.replacedBeeId}` : ""}`)], result, false);
      return 0;
    }
    case "export": {
      const id = parsed.positional[2];
      const out = flag("--out");
      if (!id || !out) throw new Error("usage: hive champion export <id> --out <file>");
      const result = await withClient(ctx, (c) => c.request<ChampionExportResult>("champion.export", { id }));
      writeFileSync(resolve(out), JSON.stringify(result), { mode: 0o600 });
      const { homeBytes, ...shown } = result;
      void homeBytes;
      emit(ctx, [confirm("ok", "exported", `champion ${id}${result.home ? ` home bundle ${result.home.ref.slice(0, 12)} ${result.home.bytes} bytes ${result.home.files} files epoch ${result.home.epoch}` : " (no home bundle)"}${result.template ? ` template ${result.template.id}` : ""} → ${out}`)], shown, false);
      return 0;
    }
    case "fence": {
      const id = parsed.positional[2];
      const epoch = flag("--epoch");
      if (!id || epoch === undefined || !Number.isInteger(Number(epoch))) throw new Error("usage: hive champion fence <id> --epoch <n>");
      const result = await withClient(ctx, (c) => c.request<ChampionFenceResult>("champion.fence", { id, epoch: Number(epoch), idempotencyKey: flag("--idempotency-key") ?? `champion-fence-${randomUUID()}` }));
      emit(ctx, [confirm("ok", "fenced", `champion ${id} at epoch ${result.champion.epoch}${result.stopped ? "; the live incarnation is being stopped" : ""}`)], result, false);
      return 0;
    }
    case "archive": {
      const id = parsed.positional[2];
      if (!id) throw new Error("usage: hive champion archive <id>");
      const result = await withClient(ctx, (c) => c.request<ChampionArchiveResult>("champion.archive", { id, idempotencyKey: flag("--idempotency-key") ?? `champion-archive-${randomUUID()}` }));
      emit(ctx, [confirm("ok", "archived", `champion ${id}${result.commandId != null ? ` (incarnation archive command ${result.commandId})` : ""}; the home directory stays`)], result, false);
      return 0;
    }
    case "delete":
    case "rm": {
      const id = parsed.positional[2];
      if (!id) throw new Error("usage: hive champion delete <id>");
      const result = await withClient(ctx, (c) => c.request<ChampionDeleteResult>("champion.delete", { id, idempotencyKey: flag("--idempotency-key") ?? `champion-delete-${randomUUID()}` }));
      emit(ctx, [confirm("ok", "deleted", `champion ${id}; home ${result.champion.home} untouched`)], result, false);
      return 0;
    }
    default:
      throw new Error("usage: hive champion <list|get|put|start|export|fence|archive|delete>");
  }
}

async function cmdTemplate(ctx: CliContext, parsed: Parsed): Promise<number> {
  const sub = parsed.positional[1] ?? "list";
  const scope = parsed.flags.get("--scope") as string | undefined;
  switch (sub) {
    case "list":
    case "ls": {
      const { result, stale } = await readPath(
        ctx,
        (c) => c.request<TemplateListResult>("template.list", scope ? { scope } : {}),
        (store) => ({ templates: store.listTemplates().filter((t) => scope == null || t.scope === scope) }),
      );
      const lines = result.templates.map((t) => registryLine(stale ? "stale: " : "", t, `agent=${t.agent}`));
      emit(ctx, lines.length > 0 ? lines : [`${stale ? "stale: " : ""}${dim("no templates")}`], result, stale);
      return 0;
    }
    case "get":
    case "show": {
      const needle = parsed.positional[2];
      if (!needle) throw new Error("usage: hive template get <id|name>");
      const { result, stale } = await readPath(
        ctx,
        async (c) => {
          const { templates } = await c.request<TemplateListResult>("template.list");
          return c.request<TemplateGetResult>("template.get", { id: resolveRegistryRow(templates, needle, "template").id });
        },
        (store) => ({ template: resolveRegistryRow(store.listTemplates(), needle, "template") }),
      );
      emit(ctx, [JSON.stringify(result.template, null, 2)], result, stale);
      return 0;
    }
    case "inspect": {
      const needle = parsed.positional[2];
      if (!needle) throw new Error("usage: hive template inspect <id|name>");
      const { result, stale } = await readPath(
        ctx,
        async (c) => {
          const { templates } = await c.request<TemplateListResult>("template.list");
          return c.request<TemplateGetResult>("template.get", { id: resolveRegistryRow(templates, needle, "template").id });
        },
        (store) => ({ template: resolveRegistryRow(store.listTemplates(), needle, "template") }),
      );
      if (stale) ctx.io.err(staleBanner(ctx.cfg.storePath));
      ctx.io.out(JSON.stringify(ctx.json ? withDaemonTarget(ctx, result.template) : result.template, null, 2));
      return 0;
    }
    case "run":
      return runTemplateInvocation(ctx, parsed, "template");
    case "put": {
      const file = parsed.flags.get("--file") as string | undefined;
      if (!file) throw new Error("usage: hive template put --file fields.json [--id id]");
      const result = await withClient(ctx, (c) =>
        c.request<TemplatePutResult>("template.put", {
          fields: JSON.parse(readFileSync(resolve(file), "utf8")),
          id: parsed.flags.get("--id") as string | undefined,
        }),
      );
      emit(ctx, [confirm("ok", result.outcome, `template ${result.template.id} (${result.template.name})`)], result, false);
      return 0;
    }
    case "delete":
    case "rm": {
      const needle = parsed.positional[2];
      if (!needle) throw new Error("usage: hive template delete <id|name>");
      const result = await withClient(ctx, async (c) => {
        const { templates } = await c.request<TemplateListResult>("template.list");
        return c.request<TemplateDeleteResult>("template.delete", { id: resolveRegistryRow(templates, needle, "template").id });
      });
      emit(ctx, [confirm("ok", "deleted", `template ${result.template.id} (${result.template.name})`)], result, false);
      return 0;
    }
    case "export": {
      const needle = parsed.positional[2];
      if (!needle) throw new Error("usage: hive template export <id|name> [--out file.json]");
      const result = await withClient(ctx, async (c) => {
        const { templates } = await c.request<TemplateListResult>("template.list");
        return c.request<TemplateExportResult>("template.export", { id: resolveRegistryRow(templates, needle, "template").id });
      });
      const out = parsed.flags.get("--out") as string | undefined;
      if (out) {
        writeFileSync(resolve(out), result.text);
        emit(ctx, [`exported template package to ${resolve(out)}`], result, false);
      } else {
        ctx.io.out(result.text.trimEnd());
      }
      return 0;
    }
    case "import": {
      const file = parsed.flags.get("--file") as string | undefined ?? parsed.positional[2];
      if (!file) throw new Error("usage: hive template import <package.json> [--scope s] [--source label]");
      const path = resolve(file);
      const result = await withClient(ctx, (c) =>
        c.request<TemplateImportResult>("template.import", {
          package: JSON.parse(readFileSync(path, "utf8")),
          source: (parsed.flags.get("--source") as string | undefined) ?? path,
          scope,
          label: path,
        }),
      );
      emit(ctx, [confirm("ok", result.outcome, `template ${result.template.id} (${result.template.name}) from ${path}`)], result, false);
      return 0;
    }
    default:
      throw new Error("usage: hive template <list|get|inspect|run|put|delete|export|import>");
  }
}

async function cmdPackages(ctx: CliContext, parsed: Parsed): Promise<number> {
  const sub = parsed.positional[1];
  switch (sub) {
    case "import-local": {
      // Manual invocation only (v1): the FUTURE auto-import hook lives in
      // core/packages.ts, deliberately uncalled.
      const dir = parsed.flags.get("--dir") as string | undefined;
      const result = await withClient(ctx, (c) =>
        c.request<ImportLocalConfigResult>("packages.importLocalConfig", {
          ...(dir ? { dir: resolve(dir) } : {}),
          scope: parsed.flags.get("--scope") as string | undefined,
        }),
      );
      const lines = [
        `imported local config from ${result.dir}`,
        ...result.templates.map((t) => `  template ${t.name}: ${t.outcome} (${t.id})`),
        ...result.skipped.map((s) => `  skipped ${s.path}: ${s.reason}`),
      ];
      emit(ctx, lines, result, false);
      return 0;
    }
    default:
      throw new Error("usage: hive packages import-local [--dir d] [--scope s]");
  }
}

// ---------------------------------------------------------------------------
// v1-alignment: sugar verbs (x, run, wait, here) + reading verbs
// (transcript, tail, last, events) + set-model / usage / attach sugar
// ---------------------------------------------------------------------------

/** One bee's view+row, by id or unique name — RPC first, read-only fallback. */
async function readBee(ctx: CliContext, needle: string): Promise<{ result: ViewResult; stale: boolean }> {
  return readPath(
    ctx,
    async (c) => {
      return c.request<ViewResult>("view", { beeId: await resolveBee(c, needle) });
    },
    (store) => store.view(resolveBeeIn(store.list(null), needle)),
  );
}

function numFlag(parsed: Parsed, flag: string, fallback: number): number {
  const raw = parsed.flags.get(flag);
  if (raw === undefined) return fallback;
  const n = Number(raw);
  if (!Number.isFinite(n)) throw new Error(`${flag} must be a number`);
  return n;
}

/** The prompt for x/run: --prompt/-p wins, else the trailing positionals. */
function promptOf(parsed: Parsed, fromIndex: number): string {
  const flagged = parsed.flags.get("--prompt") as string | undefined;
  if (flagged !== undefined) return flagged;
  return parsed.positional.slice(fromIndex).join(" ");
}

/**
 * `hive x <name> <prompt…>` — spawn + first send, fire-and-forget (the v1
 * `x` shape). The mailbox is durable, so the prompt needs no readiness wait:
 * delivery lands when the bee boots. Spawn flags pass through
 * (--agent/--account/--cwd/--tag/--arg/--parent…).
 */
function runtimeCommandOf(spawned: SpawnResult): number {
  if (spawned.commandId == null) {
    throw new Error(`${spawned.handle ?? spawned.beeId} is mailbox-only (agent '${INBOX_AGENT}'): it has no runtime to run`);
  }
  return spawned.commandId;
}

async function cmdX(ctx: CliContext, parsed: Parsed): Promise<number> {
  if (parsed.flags.has("--template")) return runTemplateInvocation(ctx, parsed, "x");
  const name = parsed.positional[1];
  const prompt = promptOf(parsed, 2);
  if (!name || prompt.length === 0) {
    throw new Error("usage: hive x <name> <prompt…> [--agent a[-account|-auto|-rr]] [--account selector|auto|rr|none] [--cwd d] [--tag t]... [--arg a]...");
  }
  const spawned = await spawnBee(ctx, { ...parsed, positional: ["spawn", name] }, prompt);
  if (spawned.messageId == null) throw new Error("spawn returned no first-message receipt");
  emit(
    ctx,
    [
      confirm(
        "ok",
        "spawned",
        `${spawned.humanRef ?? spawned.handle ?? spawned.beeId} (${spawned.handle ? `${spawned.beeId}; ` : ""}command ${spawned.commandId}); sent message ${spawned.messageId} (${prompt.length} chars) — inspect with: hive tail ${name} | wait ${name}`,
      ),
    ],
    spawned,
    false,
  );
  return 0;
}


/**
 * Idle-wait loop: done when the runtime is idle/stopped AND no mailbox message
 * is undelivered, sustained for `idleMs`. `requireOutputAfter` (run) also
 * demands output evidence newer than the delivery before the short settle —
 * a turn that produces none still completes after the long settle.
 */
async function waitForBeeIdle(
  c: RpcClient,
  beeId: string,
  opts: { timeoutMs: number; idleMs: number; requireOutputAfter?: number },
): Promise<{ outcome: "idle" | "timeout"; view: ViewResult }> {
  const pollMs = 100;
  const shortStreak = Math.max(1, Math.round(opts.idleMs / pollMs));
  const longStreak = Math.max(shortStreak, 15); // no-output fallback: ~1.5s of quiet
  const deadline = Date.now() + opts.timeoutMs;
  let streak = 0;
  for (;;) {
    const view = await c.request<ViewResult>("view", { beeId });
    if (view.bee && isInboxAgent(view.bee.agent)) return { outcome: "idle", view };
    const state = view.view.runtimeState;
    const quiet = state === "idle" || state === "stopped";
    let base = quiet;
    if (base) {
      const { messages } = await c.request<MailboxResult>("mailbox", { beeId });
      base = messages.every((m) => m.deliveredAt != null);
    }
    streak = base ? streak + 1 : 0;
    if (base) {
      const outputSeen =
        opts.requireOutputAfter === undefined ||
        (view.bee?.lastOutputAt != null && view.bee.lastOutputAt >= opts.requireOutputAfter);
      if ((outputSeen && streak >= shortStreak) || streak >= longStreak) return { outcome: "idle", view };
    }
    if (Date.now() > deadline) return { outcome: "timeout", view };
    await sleep(pollMs);
  }
}

/** `hive wait <bee> [--timeout ms] [--idle-ms ms]` — block until the bee settles. */
async function cmdWait(ctx: CliContext, parsed: Parsed): Promise<number> {
  const needle = parsed.positional[1];
  if (!needle) throw new Error("usage: hive wait <bee> [--timeout ms] [--idle-ms ms]");
  const timeoutMs = numFlag(parsed, "--timeout", 600_000);
  const idleMs = numFlag(parsed, "--idle-ms", 300);
  return withClient(ctx, async (c) => {
    const beeId = await resolveBee(c, needle);
    const { outcome, view } = await waitForBeeIdle(c, beeId, { timeoutMs, idleMs });
    if (outcome === "timeout") {
      ctx.io.err(`${red(bold("timeout:"))} ${beeId} still ${view.view.runtimeState ?? "booting"} after ${timeoutMs}ms`);
      return 1;
    }
    emit(ctx, renderBeeView(view, false), view, false);
    if (view.view.blocked) {
      // v1 parity: a blocked bee did not finish its turn — exit non-zero so
      // `wait && archive` chains do not file a bee stalled on a flag.
      ctx.io.err(`${yellow(bold("blocked:"))} ${view.view.flags.join(", ")}`);
      return 1;
    }
    return 0;
  });
}

/**
 * `hive run <name> -p <prompt>` — spawn, send, wait for the reply, print it,
 * archive (--keep to leave the bee for inspection). The v1 one-shot shape.
 */
async function cmdRun(ctx: CliContext, parsed: Parsed): Promise<number> {
  if (parsed.flags.has("--template")) return runTemplateInvocation(ctx, parsed, "run");
  const name = parsed.positional[1];
  const prompt = promptOf(parsed, 2);
  if (!name || prompt.length === 0) {
    throw new Error("usage: hive run <name> -p <prompt> [--agent a[-account|-auto|-rr]] [--account selector|auto|rr|none] [--cwd d] [--timeout ms] [--keep]");
  }
  const timeoutMs = numFlag(parsed, "--timeout", 600_000);
  const keep = parsed.flags.get("--keep") === true;
  const spawned = await spawnBee(ctx, { ...parsed, positional: ["spawn", name] }, prompt);
  runtimeCommandOf(spawned);
  if (spawned.messageId == null) throw new Error("spawn returned no first-message receipt");
  return withClient(ctx, async (c) => {
    // Delivery mark first (the mailbox row is the truth), then turn completion.
    const deadline = Date.now() + timeoutMs;
    let deliveredAt: number | null = null;
    while (deliveredAt == null) {
      const { messages } = await c.request<MailboxResult>("mailbox", { beeId: spawned.beeId });
      deliveredAt = messages.find((m) => m.id === spawned.messageId)?.deliveredAt ?? null;
      if (deliveredAt == null) {
        if (Date.now() > deadline) {
          ctx.io.err(`${red(bold("timeout:"))} message ${spawned.messageId} not delivered within ${timeoutMs}ms — kept ${spawned.beeId} (it remains queued durably)`);
          return 1;
        }
        await sleep(100);
      }
    }
    const { outcome, view } = await waitForBeeIdle(c, spawned.beeId, {
      timeoutMs: Math.max(0, deadline - Date.now()),
      idleMs: 300,
      requireOutputAfter: deliveredAt,
    });
    if (outcome === "timeout") {
      ctx.io.err(`${red(bold("timeout:"))} ${spawned.beeId} did not finish within ${timeoutMs}ms — kept; inspect with: hive tail ${name}`);
      return 1;
    }
    const logPath = view.bee?.sessionLogPath ?? null;
    const reply = logPath && existsSync(logPath)
      ? await lastAssistantReply(view.bee?.agent ?? "", logPath)
      : null;
    let archiveCommandId: number | null = null;
    if (!keep) {
      const r = await c.request<{ commandId: number }>("archive", { beeId: spawned.beeId });
      archiveCommandId = r.commandId;
    }
    if (ctx.json) {
      emit(ctx, [], { beeId: spawned.beeId, messageId: spawned.messageId, reply, archived: !keep, archiveCommandId, blocked: view.view.blocked }, false);
    } else {
      ctx.io.out(reply ?? dim("(no assistant text in the session log)"));
      ctx.io.err(
        keep
          ? `${cyan("›")}  kept ${spawned.beeId}; clean up with: hive archive ${name}`
          : confirm("ok", "archived", `${spawned.beeId} (command ${archiveCommandId})`),
      );
    }
    return view.view.blocked ? 1 : 0;
  });
}

/** `hive here [--json]` — this process's own bee (the HIVE_BEE_ID stamp). */
async function cmdHere(ctx: CliContext, _parsed: Parsed): Promise<number> {
  const id = selfBeeId();
  if (!id) throw new Error("hive here: not running inside a bee (HIVE_BEE_ID unset)");
  try {
    const { result, stale } = await readBee(ctx, id);
    const bee = result.bee;
    emit(
      ctx,
      renderHere(id, bee, stale, true),
      { id, name: bee?.name ?? null, agent: bee?.agent ?? null, cwd: bee?.cwd ?? null, parentId: bee?.parentId ?? null, account: bee?.account ?? null },
      stale,
    );
  } catch {
    // The stamp is real even when this node cannot resolve it (other node / no store).
    emit(ctx, renderHere(id, null, false, false), { id, name: null }, false);
  }
  return 0;
}

// --- session-log reading (transcript / tail / last) ------------------------

interface SessionLogSnapshot {
  lines: string[];
  byteOffset: number;
}

function readSessionLogSnapshot(path: string): SessionLogSnapshot {
  const contents = readFileSync(path);
  const lastNewline = contents.lastIndexOf(0x0a);
  const byteOffset = lastNewline < 0 ? 0 : lastNewline + 1;
  return {
    lines: contents.subarray(0, byteOffset).toString("utf8").split("\n").filter((line) => line.trim().length > 0),
    byteOffset,
  };
}

async function lastAssistantReply(agent: string, logPath: string): Promise<string | null> {
  const { renderTranscriptLines } = await import("../../adapters/src/transcripts.ts");
  const { lastAssistantText } = await import("../../adapters/src/transcript.ts");
  return lastAssistantText(renderTranscriptLines(agent, readSessionLogLines(logPath)));
}

function readSessionLogLines(path: string): string[] {
  return readSessionLogSnapshot(path).lines;
}

/** The bee's session log path, loudly absent when never written. */
function sessionLogOf(bee: ViewResult["bee"], needle: string): string {
  const path = bee?.sessionLogPath ?? null;
  if (!path) throw new Error(`no session log recorded for ${bee?.id ?? needle}`);
  if (!existsSync(path)) {
    throw new Error(`session log for ${bee?.id ?? needle} not found at ${path} (written on the first runtime boot)`);
  }
  return path;
}

/** `-f/--follow` streams; `--no-follow` wins when both are passed. */
function wantsFollow(parsed: Parsed): boolean {
  return parsed.flags.get("--follow") === true && parsed.flags.get("--no-follow") !== true;
}

/**
 * Follow a file's appended lines (tail -f): poll, read past the cursor, emit
 * whole lines. The interval stays referenced so a real CLI process does not
 * exit under `--follow`. Returns on SIGINT.
 */
async function followFileLines(path: string, fromBytes: number, onLine: (line: string) => void): Promise<void> {
  let pos = fromBytes;
  let rest = "";
  await new Promise<void>((resolveDone) => {
    let settled = false;
    let timer: ReturnType<typeof setInterval> | undefined;
    const finish = (): void => {
      if (settled) return;
      settled = true;
      if (timer !== undefined) clearInterval(timer);
      process.removeListener("SIGINT", onSigint);
      resolveDone();
    };
    const onSigint = (): void => {
      finish();
    };
    process.once("SIGINT", onSigint);
    timer = setInterval(() => {
      let size: number;
      try {
        size = statSync(path).size;
      } catch {
        return; // rotated/removed: keep waiting
      }
      if (size < pos) pos = 0; // truncated: restart from the top
      if (size === pos) return;
      const fd = openSync(path, "r");
      try {
        const buf = Buffer.alloc(size - pos);
        const read = readSync(fd, buf, 0, buf.length, pos);
        pos += read;
        rest += buf.toString("utf8", 0, read);
      } finally {
        closeSync(fd);
      }
      const lines = rest.split("\n");
      rest = lines.pop() ?? "";
      for (const line of lines) if (line.trim().length > 0) onLine(line);
    }, 250);
  });
}

async function followTranscriptStream(
  ctx: CliContext,
  path: string,
  fromBytes: number,
  stream: TranscriptTurnStream,
): Promise<void> {
  await followFileLines(path, fromBytes, (line) => {
    for (const rendered of turnLines(stream.pushLine(line))) ctx.io.out(rendered);
  });
  for (const rendered of turnLines(stream.flush())) ctx.io.out(rendered);
}

/**
 * `hive transcript <bee> [-n n] [--raw] [-f|--follow]` — the bee's session
 * log (verbatim native stream) rendered as readable turns; tool traffic is
 * elided to one-liners. `--raw` = the jsonl verbatim. `-f/--follow` keeps
 * polling new lines until SIGINT. File truth: works with the daemon down
 * (only the bee lookup is stale-labeled).
 */
async function cmdTranscript(ctx: CliContext, parsed: Parsed): Promise<number> {
  const needle = parsed.positional[1];
  if (!needle) throw new Error("usage: hive transcript <bee> [-n n] [--raw] [-f|--follow] [--segments] [--from-objects]");
  const { result, stale } = await readBee(ctx, needle);
  const bee = result.bee;
  if (parsed.flags.get("--segments") === true || parsed.flags.get("--from-objects") === true) return transcriptFromObjects(ctx, parsed, result, stale);
  const path = sessionLogOf(bee, needle);
  const harness = bee?.agent ?? "";
  const raw = parsed.flags.get("--raw") === true;
  const follow = wantsFollow(parsed);
  const tailN = parsed.flags.has("--tail") ? numFlag(parsed, "--tail", 0) : null;
  const snapshot = readSessionLogSnapshot(path);
  const lines = snapshot.lines;
  if (!ctx.json) ctx.io.err(sessionLogBanner(path, harness, stale));
  if (raw) {
    const shown = tailN != null ? lines.slice(-tailN) : lines;
    if (ctx.json) emit(ctx, [], { path, harness, lines: shown }, stale);
    else for (const line of shown) ctx.io.out(line);
    if (follow) await followFileLines(path, snapshot.byteOffset, (line) => ctx.io.out(line));
    return 0;
  }

  const stream = (await import("../../adapters/src/transcripts.ts")).createTranscriptTurnStream(harness);
  const turns = lines.flatMap((line) => stream.pushLine(line));
  if (!follow) turns.push(...stream.flush());
  const shown = tailN != null ? turns.slice(-tailN) : turns;
  if (ctx.json) emit(ctx, [], { path, harness, turns: shown }, stale);
  else for (const line of turnLines(shown)) ctx.io.out(line);
  if (follow) await followTranscriptStream(ctx, path, snapshot.byteOffset, stream);
  return 0;
}

async function transcriptFromObjects(ctx: CliContext, parsed: Parsed, view: ViewResult, staleBee: boolean): Promise<number> {
  const beeId = view.view.beeId;
  const { result, stale } = await readPath(
    ctx,
    async (c) => {
      let page = await c.request<TranscriptSegmentsResult>("transcript.segments", { beeId, limit: TRANSCRIPT_SEGMENTS_MAX_ROWS });
      const segments = [...page.segments];
      while (page.segments.length === TRANSCRIPT_SEGMENTS_MAX_ROWS) {
        page = await c.request<TranscriptSegmentsResult>("transcript.segments", { beeId, afterOrdinal: segments[segments.length - 1]!.ordinal, limit: TRANSCRIPT_SEGMENTS_MAX_ROWS });
        segments.push(...page.segments);
      }
      return { ...page, segments };
    },
    (store) => {
      const segments = store.listTranscriptSegmentObjects(beeId);
      return { beeId, segments, store: null, cursor: null, historyStartLine: segments[0]?.firstLine ?? null };
    },
  );
  const root = result.store?.root ?? ctx.cfg.transcriptSegments.storeDir;
  const anyStale = stale || staleBee;
  if (parsed.flags.get("--segments") === true) {
    const lines = result.segments.map((s) => `${String(s.ordinal).padStart(5)}  lines ${s.firstLine}-${s.lastLine}  bytes ${s.byteStart}-${s.byteEnd}  raw ${s.rawRef.slice(0, 12)} (${s.rawSize}>${s.rawBytes})  projected ${s.projectedRef.slice(0, 12)} (${s.projectedSize}>${s.projectedBytes})  v${s.projectionVersion}  ${new Date(s.closedAt).toISOString()}${s.epoch ? `  epoch ${s.epoch.slice(0, 8)}` : ""}`);
    emit(ctx, [`${anyStale ? "stale: " : ""}${result.segments.length} segment objects for ${beeId} in ${root}`, ...lines], { ...result, store: result.store ?? { kind: "directory", root } }, anyStale);
    return 0;
  }
  const objects = (await import("../../daemon/src/transcriptObjectStore.ts")).createDirectoryTranscriptObjectStore(root);
  const { decodeProjectedSegment, decompressSegment } = await import("../../core/src/transcriptSegment.ts");
  const raw = parsed.flags.get("--raw") === true;
  const out: string[] = [];
  let missing = 0;
  for (const segment of result.segments) {
    const blob = objects.read(raw ? segment.rawRef : segment.projectedRef);
    if (!blob) {
      missing += 1;
      continue;
    }
    const bytes = decompressSegment(blob);
    if (raw) {
      for (const line of bytes.toString("utf8").split("\n")) if (line.replace(/\r$/, "").trim().length > 0) out.push(line.replace(/\r$/, ""));
      continue;
    }
    for (const line of decodeProjectedSegment(bytes).lines) {
      for (const event of JSON.parse(line.events) as Array<{ kind: string; role?: string; text?: string; nativeType?: string }>) {
        if (event.kind === "message") out.push(`${line.line_no}\t${event.role}: ${event.text ?? ""}`);
        else out.push(`${line.line_no}\t[${event.kind}${event.nativeType ? ` ${event.nativeType}` : ""}]`);
      }
    }
  }
  const last = result.segments[result.segments.length - 1];
  if (!ctx.json) ctx.io.err(`${anyStale ? "STALE " : ""}objects: ${result.segments.length} segments${last ? `, lines 1-${last.lastLine}` : ""} from ${root}${missing > 0 ? ` (${missing} blobs missing)` : ""}`);
  if (ctx.json) emit(ctx, [], { beeId, root, segments: result.segments.length, missing, lines: out }, anyStale);
  else for (const line of out) ctx.io.out(line);
  return missing > 0 ? 2 : 0;
}

/**
 * `hive tail <bee> [-n n] [--raw] [-f|--follow]` — recent session-log
 * output (v1 captured the pane; v2's ground truth is the session log).
 * Dumps the last `-n` rendered lines by default; `-f/--follow` then streams
 * like `tail -f` until SIGINT. `--raw` is the verbatim jsonl. `transcript`
 * is the same rendering with full history/roles.
 */
async function cmdTail(ctx: CliContext, parsed: Parsed): Promise<number> {
  const needle = parsed.positional[1];
  if (!needle) throw new Error("usage: hive tail <bee> [-n n] [--raw] [-f|--follow]");
  const { result, stale } = await readBee(ctx, needle);
  const path = sessionLogOf(result.bee, needle);
  const harness = result.bee?.agent ?? "";
  // v1 `tail` showed the PANE — readable recent output. A pane-less bee
  // (hsr/cell) has only the structured session log, and dumping it verbatim
  // made `tail` mean something different per substrate (contract §6 says it
  // must not). Render by default; --raw is the verbatim stream.
  const raw = parsed.flags.get("--raw") === true;
  const follow = wantsFollow(parsed);
  const backlog = numFlag(parsed, "--tail", 40);
  if (stale) ctx.io.err(staleBanner(ctx.cfg.storePath));
  ctx.io.err(sessionLogBanner(path, harness, false));
  const snapshot = readSessionLogSnapshot(path);
  const lines = snapshot.lines;
  if (raw) {
    for (const line of lines.slice(-backlog)) ctx.io.out(line);
    if (follow) await followFileLines(path, snapshot.byteOffset, (line) => ctx.io.out(line));
    return 0;
  }

  const stream = (await import("../../adapters/src/transcripts.ts")).createTranscriptTurnStream(harness);
  const turns = lines.flatMap((line) => stream.pushLine(line));
  if (!follow) turns.push(...stream.flush());
  for (const line of turnLines(turns).slice(-backlog)) ctx.io.out(line);
  if (follow) await followTranscriptStream(ctx, path, snapshot.byteOffset, stream);
  return 0;
}

/**
 * `hive last <bee> [--seal]` — the most recent assistant message from the
 * session log; falls back to the latest seal (title/body) when the log has
 * no assistant text. `--seal` skips straight to the seal (v1 shape).
 */
async function cmdLast(ctx: CliContext, parsed: Parsed): Promise<number> {
  const needle = parsed.positional[1];
  if (!needle) throw new Error("usage: hive last <bee> [--seal]");
  const { result, stale } = await readBee(ctx, needle);
  const bee = result.bee;
  if (!bee) throw new RpcError("bee_not_found", `bee not found: ${needle}`);

  const latestSeal = async (): Promise<SealListResult["seals"][number] | null> => {
    const { result: seals } = await readPath(
      ctx,
      (c) => c.request<SealListResult>("seal.list", { beeId: bee.id }),
      (store) => ({ seals: store.seals({ beeId: bee.id }) }),
    );
    return seals.seals.length > 0 ? (seals.seals[seals.seals.length - 1] as SealListResult["seals"][number]) : null;
  };

  if (parsed.flags.get("--seal") === true) {
    const seal = await latestSeal();
    if (!seal) throw new Error(`no seal recorded for ${bee.id}`);
    emit(ctx, [JSON.stringify(seal, null, 2)], { seal }, stale);
    return 0;
  }

  const path = bee.sessionLogPath;
  const text = path && existsSync(path)
    ? await lastAssistantReply(bee.agent, path)
    : null;
  if (text != null) {
    if (!ctx.json && path) ctx.io.err(sessionLogBanner(path, bee.agent, stale));
    emit(ctx, [text], { beeId: bee.id, source: "session_log", text }, stale);
    return 0;
  }
  const seal = await latestSeal();
  if (seal) {
    if (!ctx.json) ctx.io.err(dim("# no assistant text in the session log — latest seal"));
    emit(ctx, [seal.title, ...seal.body.split("\n")], { beeId: bee.id, source: "seal", seal }, stale);
    return 0;
  }
  throw new Error(`no assistant output or seal recorded for ${bee.id}`);
}

// --- events (audit-row tail) ------------------------------------------------

function globToRegExp(glob: string): RegExp {
  const escaped = glob.replace(/[.*+?^${}()|[\]\\]/g, (ch) => (ch === "*" ? ".*" : ch === "?" ? "." : `\\${ch}`));
  return new RegExp(`^${escaped}$`);
}

/**
 * `hive events [--bee b] [--kind glob] [--tail n] [--follow]` — the audit
 * log is a complete ordered record of every write; this is its tail (the v1
 * `events` shape over the v2 ledger). Kind filtering is a client-side glob
 * (`--kind 'bee.*'`). Works with the daemon down (stale, read-only).
 */
async function cmdEvents(ctx: CliContext, parsed: Parsed): Promise<number> {
  const kindGlob = parsed.flags.get("--kind") as string | undefined;
  const matcher = kindGlob ? globToRegExp(kindGlob) : null;
  const beeFlag = parsed.flags.get("--bee") as string | undefined;
  const limit = numFlag(parsed, "--tail", 50);
  const follow = parsed.flags.get("--follow") === true;

  const readRows = (afterSeq: number, n: number): Promise<{ result: AuditTailResult; stale: boolean }> =>
    readPath(
      ctx,
      async (c) => {
        const beeId = beeFlag ? await resolveBee(c, beeFlag) : undefined;
        return c.request<AuditTailResult>("audit.tail", { afterSeq, limit: n, ...(beeId ? { beeId } : {}) });
      },
      (store) => {
        const beeId = beeFlag ? resolveBeeIn(store.list(null), beeFlag) : undefined;
        return { rows: store.auditRows(afterSeq, beeId).slice(-n) };
      },
    ).then(({ result, stale }) => ({ result: { ...result, rows: result.rows.map(row => publicAuditRow(row)) }, stale }));

  const { result, stale } = await readRows(0, limit);
  const rows = matcher ? result.rows.filter((r) => matcher.test(r.kind)) : result.rows;
  const prefix = stale ? "stale: " : "";
  emit(
    ctx,
    rows.length > 0 ? rows.map((r) => auditLine(r, prefix)) : [`${prefix}${dim("no events")}`],
    { rows },
    stale,
  );
  if (!follow) return 0;

  // Follow: poll the cursor. Works daemon-up (RPC) and daemon-down (stale poll).
  let lastSeq = result.rows.length > 0 ? (result.rows[result.rows.length - 1] as AuditRow).seq : 0;
  let stopped = false;
  const onSigint = (): void => {
    stopped = true;
  };
  process.once("SIGINT", onSigint);
  try {
    while (!stopped) {
      await sleep(300);
      if (stopped) break;
      const next = await readRows(lastSeq, 1000);
      for (const row of next.result.rows) {
        lastSeq = Math.max(lastSeq, row.seq);
        if (matcher && !matcher.test(row.kind)) continue;
        ctx.io.out(ctx.json ? JSON.stringify(withDaemonTarget(ctx, row)) : auditLine(row, next.stale ? "stale: " : ""));
      }
    }
  } finally {
    process.removeListener("SIGINT", onSigint);
  }
  return 0;
}

// --- set-model (sugar over bee.setArgs) ------------------------------------

function grammarForAgent(agent: string): ArgGrammar | null {
  if (agent === "agy") return agyArgGrammar;
  if (agent === "claude") return claudeArgGrammar;
  if (agent === "codex") return codexArgGrammar;
  if (agent === "muse") return museArgGrammar;
  return null;
}

/**
 * Replace/inject the model selector in a bee's per-bee args. Known harness
 * grammars go through the composition helpers (later valued flag wins, alias
 * folding, `--model=x` handled); unknown harnesses get a conservative
 * in-place replace of `--model/-m`. `model: null` strips the selector.
 * Exported for tests.
 */
export function withModelArg(agent: string, args: string[] | null, model: string | null): string[] | null {
  const grammar = grammarForAgent(agent);
  const current = args ?? [];
  if (model === null) {
    const next = grammar
      ? parseArgUnits(grammar, current)
          .filter((u) => u.identity !== "--model")
          .flatMap((u) => u.tokens)
      : stripGenericModel(current);
    return next.length === 0 ? null : next;
  }
  if (grammar) return composeArgv(grammar, [current, ["--model", model]]);
  const next = [...current];
  for (let i = 0; i < next.length; i += 1) {
    const tok = next[i] as string;
    if ((tok === "--model" || tok === "-m") && i + 1 < next.length) {
      next[i + 1] = model;
      return next;
    }
    if (tok.startsWith("--model=")) {
      next[i] = `--model=${model}`;
      return next;
    }
  }
  return [...next, "--model", model];
}

function stripGenericModel(args: readonly string[]): string[] {
  const out: string[] = [];
  for (let i = 0; i < args.length; i += 1) {
    const tok = args[i] as string;
    if (tok === "--model" || tok === "-m") {
      i += 1; // skip the value
      continue;
    }
    if (tok.startsWith("--model=")) continue;
    out.push(tok);
  }
  return out;
}

/**
 * `hive set-model <bee> <model> | --clear` — v1's set-model, v2-shaped:
 * per-bee args surgery over `bee.setArgs`. Unlike v1 it does NOT relaunch in
 * place — the daemon owns runtimes; the change applies on the NEXT runtime
 * (`--apply` requests an atomic idle restart).
 */
async function cmdSetModel(ctx: CliContext, parsed: Parsed): Promise<number> {
  const usage = "usage: hive set-model <bee> <model> [--apply] | set-model <bee> --clear [--apply]";
  const [, needle, model] = parsed.positional;
  const clear = parsed.flags.get("--clear") === true;
  if (!needle || (!model && !clear)) throw new Error(usage);
  if (model && clear) throw new Error(`set-model: pass either <model> or --clear, not both\n${usage}`);
  return withClient(ctx, async (c) => {
    const { views, matched } = await viewsMatching(c, needle);
    const beeId = resolveBeeIn(views, needle, matched);
    const bee = views.find((v) => v.bee?.id === beeId)?.bee;
    const args = withModelArg(bee?.agent ?? "", bee?.args ?? null, clear ? null : (model as string));
    if (parsed.flags.get("--apply") === true) {
      const r = await c.request<ReconfigureResult>("bee.reconfigure", {
        beeId, args, idempotencyKey: parsed.flags.get("--idempotency-key") as string | undefined,
      });
      emit(ctx, [confirm("ok", r.outcome, r.outcome === "queued"
        ? `model change for ${beeId} queued as command ${r.commandId}; waits for idle before restarting`
        : `model for ${beeId}: ${clear ? "harness default" : model}`)], r, false);
      return 0;
    }
    const r = await c.request<SetArgsResult>("bee.setArgs", {
      beeId,
      args,
      idempotencyKey: parsed.flags.get("--idempotency-key") as string | undefined,
    });
    emit(
      ctx,
      [
        confirm(
          r.applied ? "ok" : "info",
          r.applied ? "set" : "unchanged",
          `model for ${beeId}: ${clear ? "harness default" : model} — args ${r.bee.args ? JSON.stringify(r.bee.args) : "(none)"} — applies to the next runtime (stop or revive to apply)`,
        ),
      ],
      publicEnvRecords(r),
      false,
    );
    return 0;
  });
}

/**
 * `hive usage [account]` — where the accounts stand against the providers'
 * real 5h/weekly/fable windows (v1's `usage`/`limits` table). Daemon up: the
 * rows are refreshed via `account.limits`; down: the cached snapshots, stale.
 */
async function cmdUsage(ctx: CliContext, parsed: Parsed): Promise<number> {
  const id = parsed.positional[1];
  const { result, stale } = await readPath(
    ctx,
    // Sweep-sized timeout: the daemon probes every account live (serialized,
    // one bounded fetch each) — the default 10s rpc timeout fires mid-sweep.
    (c) => c.request<AccountLimitsResult>("account.limits", id ? { id } : {}, ACCOUNT_LIMITS_RPC_TIMEOUT_MS),
    (store) => {
      if (id === undefined) return { limits: store.accountLimits() };
      const matched = matchAccount(store.accounts(), id);
      if (!matched.ok) {
        if (matched.reason === "ambiguous") throw new Error(`ambiguous account '${id}': ${matched.matches.map((account) => account.id).join(", ")}`);
        throw new Error(`account not found: ${id}`);
      }
      return { limits: store.accountLimits().filter((limit) => limit.account === matched.account.id) };
    },
  );
  if (result.limits.length === 0) {
    emit(ctx, [`${stale ? "stale: " : ""}${dim("no accounts")}${id ? ` matching ${id}` : ""} — add one with: hive account add <harness> <label>`], result, stale);
    return 0;
  }
  emit(ctx, renderUsageTable(result.limits, stale), result, stale);
  return 0;
}

// ---------------------------------------------------------------------------
// daemon service subcommands
// ---------------------------------------------------------------------------

const realExec: ExecRunner = (cmd, args) =>
  new Promise((resolveExec) => {
    execFile(cmd, args, (error, stdout, stderr) => {
      const code = error == null ? 0 : typeof error.code === "number" ? error.code : 1;
      resolveExec({ code, stdout: String(stdout), stderr: String(stderr) });
    });
  });

export function serviceLabel(env: Record<string, string | undefined> = process.env): string {
  // NEVER the old daemon's label (dev.honeybee.hive) — the v2 service is a
  // separate unit until WP7 flips the default.
  return env.HIVE_V2_SERVICE_LABEL ?? "dev.honeybee.hive.v2";
}

export function serviceEnv(
  dataDir: string,
  env: Record<string, string | undefined> = process.env,
  interpreter?: string,
): Record<string, string> {
  // launchd/systemd start services with a bare PATH (/usr/bin:/bin:…) that
  // cannot resolve the harness binaries (claude/codex/…) living in
  // user-managed dirs — every spawn would die instantly with a mute ENOENT
  // (2026-08-19 soak finding). Bake the installing shell's PATH into the
  // unit, exactly like the v1 daemon install does.
  const inherited: Record<string, string> = {};
  for (const key of ["HOME", "PATH", "XDG_CONFIG_HOME", "XDG_CACHE_HOME", "XDG_DATA_HOME", "XDG_STATE_HOME"]) {
    const value = env[key];
    if (value !== undefined) inherited[key] = value;
  }
  return { HIVE_V2_DATA_DIR: dataDir, ...inherited,
    ...(env.HIVE_V2_SERVICE_LABEL ? { HIVE_V2_SERVICE_LABEL: env.HIVE_V2_SERVICE_LABEL } : {}),
    ...nodePinEnv(resolveNodePin(dataDir, env, interpreter, true)) };
}

export function serviceExecArgs(dataDir: string, env: Record<string, string | undefined> = process.env, interpreter?: string): string[] {
  const runtimeRoot = runtimeRootOf(dataDir);
  if (!existsSync(join(runtimeRoot, "current", "dist", "cli.js"))) throw new ServiceScopeError("service_runtime_missing", `hive daemon install: ${join(runtimeRoot, "current")} names no installed runtime; install a release with hive runtime install, or run daemon install from the installed build that should become current`, { dataDir, runtimeRoot });
  const pin = resolveNodePin(dataDir, env, interpreter, true).path;
  return [launcherPath(runtimeRoot), pin, "v2", "daemon", "run", "--data-dir", dataDir];
}

/** The Node interpreter a service argv runs: argv[0], or argv[1] behind the launcher. */
export function serviceInterpreter(args: string[]): string {
  return basename(args[0] ?? "") === LAUNCHER_FILE_NAME && args.length > 1 ? args[1]! : args[0]!;
}

function buildServiceManager(ctx: CliContext, args: string[] = []): ServiceManager {
  const pin = args.length > 0 ? resolveNodePin(ctx.cfg.dataDir, process.env, serviceInterpreter(args), true) : undefined;
  const platform = process.platform;
  const dir = serviceDirectory(platform);
  return createServiceManager(
    platform,
    {
      label: serviceLabel(),
      execArgs: args,
      logPath: ctx.cfg.logPath,
      env: pin ? serviceEnv(ctx.cfg.dataDir, process.env, pin.path) : {},
    },
    { exec: realExec, dir, uid: process.getuid?.() ?? 0 },
  );
}

function serviceFilePath(): string {
  const platform = process.platform;
  return join(serviceDirectory(platform), `${serviceLabel()}.${platform === "darwin" ? "plist" : "service"}`);
}

function serviceScopeOf(ctx: CliContext): ServiceScope {
  return resolveServiceScope(ctx.target, serviceFilePath());
}

function serviceOwned(scope: ServiceScope): boolean {
  return scope.dataDirOwned && scope.socketOwned;
}

function ownedServiceManager(ctx: CliContext, verb: string): ServiceManager {
  assertServiceOwned(serviceScopeOf(ctx), ctx.target, verb);
  return buildServiceManager(ctx);
}

const SHA_LINK = /^[0-9a-f]{40}$/;

async function adoptServiceRuntime(ctx: CliContext): Promise<{ adopted: AdoptedRuntime | null; interpreter: string | undefined }> {
  const root = runtimeRootOf(ctx.cfg.dataDir);
  let unit: string | null = null;
  try { unit = readFileSync(serviceFilePath(), "utf8"); } catch { unit = null; }
  const explicit = unit === null ? null : explicitServiceEntry(unit, LAUNCHER_FILE_NAME);
  let link: string | null = null;
  try { link = readlinkSync(join(root, "current")); } catch { link = null; }
  let source: string | null = null;
  if (explicit) source = explicit.runtimeDir;
  else if (link !== null && !SHA_LINK.test(link)) source = resolve(root, link);
  else if (link === null) {
    const own = /^(.*)[/\\]dist[/\\]cli\.js$/.exec(resolve(process.argv[1] ?? ""));
    if (own?.[1]) source = own[1];
  }
  if (source === null) return { adopted: null, interpreter: undefined };
  return { adopted: await adoptExternalCurrent(root, source), interpreter: explicit?.interpreter };
}

const SCRATCH_STOP_TIMEOUT_MS = 15_000;
const STORE_BACKUP_RPC_TIMEOUT_MS = 110_000;

async function stopScratchDaemon(ctx: CliContext, scope: ServiceScope): Promise<number> {
  if (scope.socketOwned && isNodeDataDir(scope, ctx.cfg.dataDir)) throw refuseNodeDaemon(scope, ctx.target, "stop", ctx.cfg.dataDir);
  let health: HealthResponse;
  try {
    health = await withClient(ctx, (c) => c.request<HealthResponse>("health"), { acceptStarting: true });
  } catch (err) {
    if (!(err instanceof DaemonDownError)) throw err;
    emit(ctx, [confirm("ok", "not running", `no daemon at ${ctx.cfg.socketPath} (data dir ${ctx.cfg.dataDir}); the background service was not touched`)], { running: false, stopped: false, service: null }, false);
    return 0;
  }
  const instance = ctx.daemon.instance;
  const details = { dataDir: ctx.cfg.dataDir, socketPath: ctx.cfg.socketPath, daemonDataDir: instance?.dataDir ?? null, instanceId: instance?.id ?? null, pid: health.pid, serviceDataDir: scope.unitDataDir };
  if (!instance) throw new ServiceScopeError("daemon_identity_mismatch", `hive daemon stop: the daemon at ${ctx.cfg.socketPath} did not identify itself; refusing to signal it`, details);
  if (isNodeDataDir(scope, instance.dataDir)) {
    throw new ServiceScopeError("service_data_dir_mismatch", `hive daemon stop: the daemon at ${ctx.cfg.socketPath} is the node's daemon for ${instance.dataDir}, not a scratch daemon; refusing to signal it`, details);
  }
  const record = readLiveEndpointRecord(instance.dataDir);
  if (!record || record.instanceId !== instance.id || record.pid !== health.pid || !samePath(record.socketPath, ctx.cfg.socketPath)) {
    throw new ServiceScopeError("daemon_identity_mismatch", `hive daemon stop: the daemon at ${ctx.cfg.socketPath} (pid ${health.pid}, instance ${instance.id}) does not match the endpoint record in ${instance.dataDir}; refusing to signal it`, { ...details, recordPid: record?.pid ?? null, recordInstanceId: record?.instanceId ?? null });
  }
  process.kill(record.pid, "SIGTERM");
  const deadline = Date.now() + SCRATCH_STOP_TIMEOUT_MS;
  while (pidAlive(record.pid)) {
    if (Date.now() >= deadline) {
      throw new ServiceScopeError("daemon_stop_timeout", `hive daemon stop: daemon pid ${record.pid} (data dir ${instance.dataDir}) is still running ${SCRATCH_STOP_TIMEOUT_MS}ms after SIGTERM`, details);
    }
    await new Promise<void>((resolveSleep) => setTimeout(resolveSleep, 50));
  }
  emit(ctx, [confirm("ok", "stopped", `daemon pid ${record.pid} (data dir ${instance.dataDir}); the background service was not touched`)], { running: false, stopped: true, pid: record.pid, instanceId: instance.id, dataDir: instance.dataDir, service: null }, false);
  return 0;
}

function recordField(value: unknown, key: string): unknown {
  return value !== null && typeof value === "object" && key in value ? (value as Record<string, unknown>)[key] : undefined;
}

/** The preserved cause in a persisted hold (older holds carry only `detail`). */
function heldDetail(repair: unknown): string {
  const detail = recordField(repair, "detail");
  return typeof detail === "string" && detail ? detail : "invalid Node pin";
}

function probeFailureText(record: unknown): string {
  const detail = recordField(record, "detail"), at = recordField(record, "at"), state = recordField(record, "state");
  const attempt = recordField(record, "attempt"), attempts = recordField(record, "attempts");
  const tries = typeof attempt === "number" && typeof attempts === "number" ? ` (attempt ${attempt}/${attempts})` : "";
  const outcome = state === "exited" ? "; daemon exited for a service-manager restart" : "; daemon retrying";
  return `last Node probe failed transiently${typeof at === "string" ? ` at ${at}` : ""}${tries}${outcome}: ${typeof detail === "string" ? detail : "unknown"}`;
}

async function cmdDaemon(ctx: CliContext, parsed: Parsed): Promise<number> {
  const sub = parsed.positional[1];
  switch (sub) {
    case "run":
      // Foreground daemon — what the service files execute.
      return (await import("../../daemon/src/main.ts")).runDaemon(["--data-dir", ctx.cfg.dataDir, ...(ctx.target.socketSource === "flag" ? ["--socket", ctx.cfg.socketPath] : [])]);
    case "install": {
      assertServiceOwned(serviceScopeOf(ctx), ctx.target, "install");
      const { adopted, interpreter } = await adoptServiceRuntime(ctx);
      const args = serviceExecArgs(ctx.cfg.dataDir, process.env, interpreter);
      const launcher = await installLauncher(runtimeRootOf(ctx.cfg.dataDir));
      const mgr = buildServiceManager(ctx, args);
      await mgr.install();
      persistNodePin(ctx.cfg.dataDir, resolveNodePin(ctx.cfg.dataDir, process.env, serviceInterpreter(args), true));
      emit(ctx, [
        ...(adopted ? [confirm("ok", adopted.copied ? "adopted" : "retained", `runtime ${adopted.sha} from ${adopted.source}${adopted.retargeted ? "; current now points at it" : ""}`)] : []),
        confirm("ok", "installed", `${mgr.platform} service at ${mgr.servicePath}, launcher ${launcher}`),
      ], { servicePath: mgr.servicePath, launcher, adopted }, false);
      return 0;
    }
    case "uninstall": {
      const mgr = ownedServiceManager(ctx, "uninstall");
      await mgr.uninstall();
      emit(ctx, [confirm("ok", "uninstalled", `${mgr.platform} service`)], { servicePath: mgr.servicePath }, false);
      return 0;
    }
    case "start": {
      // Only a permanent hold refuses; a transient probe failure is the daemon's to retry.
      const node = checkDaemonNode(ctx.cfg.dataDir);
      if (node.state === "held") { emit(ctx, [`daemon held, needs repair: ${node.detail}`], { running: false, repair: readNodeRepair(ctx.cfg.dataDir) }, false); return 0; }
      const mgr = ownedServiceManager(ctx, "start");
      await mgr.start();
      emit(ctx, [confirm("ok", "started", serviceLabel())], { label: serviceLabel() }, false);
      return 0;
    }
    case "stop": {
      const scope = serviceScopeOf(ctx);
      if (!serviceOwned(scope)) return await stopScratchDaemon(ctx, scope);
      assertServiceOwned(scope, ctx.target, "stop");
      const mgr = buildServiceManager(ctx);
      await mgr.stop();
      emit(ctx, [confirm("ok", "stopped", serviceLabel())], { label: serviceLabel() }, false);
      return 0;
    }
    case "restart": {
      // Compatibility alias at the CLI edge (v1 `hive daemon restart`).
      // Stop may fail when nothing is loaded; start still bootstraps.
      const node = checkDaemonNode(ctx.cfg.dataDir);
      if (node.state === "held") { emit(ctx, [`daemon held, needs repair: ${node.detail}`], { running: false, repair: readNodeRepair(ctx.cfg.dataDir) }, false); return 0; }
      const mgr = ownedServiceManager(ctx, "restart");
      try {
        await mgr.stop();
      } catch {
        // not loaded
      }
      await mgr.start();
      emit(ctx, [confirm("ok", "restarted", serviceLabel())], { label: serviceLabel() }, false);
      return 0;
    }
    case "status": {
      // The daemon's own word first; the service manager's second.
      try {
        const response = await withClient(ctx, (c) => c.request<HealthResponse>("health"), { acceptStarting: true });
        if (isStartingHealth(response)) {
          emit(ctx, [startingLine(response)], { running: true, starting: true, health: response }, false);
          return 0;
        }
        const health = response;
        emit(
          ctx,
          [
            confirm("ok", "daemon:", `running (pid ${health.pid}, ${health.ticks} ticks, ${health.i1Violations} i1 violations)`),
            ...(health.localSecurity?.peerCredentials.state === "peer_credentials_unavailable" ? [confirm("warn", "local RPC:", `peer_credentials_unavailable (${health.localSecurity.peerCredentials.artifactPath})`)] : []),
            ...(health.naming ? [confirm(health.naming.state === "disabled" ? "warn" : "ok", "naming:", namingHealthText(health.naming))] : []),
          ],
          { running: true, health },
          false,
        );
        return 0;
      } catch (err) {
        if (!(err instanceof DaemonDownError)) throw err;
      }
      const repair = readNodeRepair(ctx.cfg.dataDir);
      if (repair) { emit(ctx, [`daemon held, needs repair: ${heldDetail(repair)}`], { running: false, repair }, false); return 0; }
      const probeFailure = readNodeProbeFailure(ctx.cfg.dataDir);
      const probeLines = probeFailure ? [confirm("warn", "startup:", probeFailureText(probeFailure))] : [];
      const probeData = probeFailure ? { nodeProbeFailure: probeFailure } : {};
      const scope = serviceScopeOf(ctx);
      if (scope.installed && serviceOwned(scope) && !scope.inCell && !scope.homeRedirected && !scope.labelUnpaired) {
        const status = await buildServiceManager(ctx).status();
        emit(
          ctx,
          [confirm("warn", "daemon:", `not reachable at ${ctx.cfg.socketPath}; service ${status.detail}`), ...probeLines],
          { running: false, service: status, ...probeData },
          false,
        );
      } else {
        const why = scope.inCell ? "the background service is not consulted inside a Cell" : scope.homeRedirected ? "the background service is not consulted under a redirected HOME" : scope.labelUnpaired ? "HIVE_V2_SERVICE_DIR is set without HIVE_V2_SERVICE_LABEL, so the background service is not consulted" : !scope.installed ? "no service installed" : `the background service runs data dir ${scope.unitDataDir ?? "(unknown)"}, not this one`;
        emit(
          ctx,
          [confirm("warn", "daemon:", `not running (socket ${ctx.cfg.socketPath}; ${why})`), ...probeLines],
          { running: false, service: null, ...probeData },
          false,
        );
      }
      return 0;
    }
    default:
      throw new Error("usage: hive daemon <run|install|uninstall|start|stop|restart|status>");
  }
}

// ---------------------------------------------------------------------------
// entry
// ---------------------------------------------------------------------------

function versionDaemonTarget(): unknown {
  try {
    return daemonTargetJson(resolveDaemonTarget({}), null, false);
  } catch {
    return null;
  }
}

function jsonErrorLine(err: unknown, ctx: CliContext | undefined): Record<string, unknown> {
  const error = err instanceof DaemonDownError
    ? { code: err.code, message: err.message, details: { socketPath: err.socketPath, socketSource: ctx?.target.socketSource ?? null, cause: err.reason } }
    : err instanceof HandoverStalledError
      ? { code: err.code, message: err.message, details: { socketPath: err.socketPath, marker: err.marker, ageMs: err.ageMs } }
    : err instanceof RpcError || err instanceof ServiceScopeError
      ? { code: err.code, message: err.message, ...(err.details ? { details: err.details } : {}) }
      : err instanceof Error && (err.name === "StoreRestoreError" || err.name === "StoreBackupError")
        ? { code: (err as Error & { code: string }).code, message: err.message }
      : { code: "cli_error", message: err instanceof Error ? err.message : String(err) };
  return { error, daemonTarget: ctx ? daemonTargetJson(ctx.target, ctx.daemon.instance, ctx.daemon.connected) : null };
}

/** Version of this CLI installation, independent of the daemon it connects to. */
export function hiveVersion(): string {
  return BUILD_IDENTITY.version;
}

export async function runV2Cli(argv: string[], io: CliIo = defaultIo): Promise<number> {
  // Before flag parsing: --version must never be an "unknown flag" error.
  if (argv[0] === "--version" || argv[0] === "-v" || argv[0] === "version") {
    io.out(argv.includes("--json") ? JSON.stringify({ ...BUILD_IDENTITY, daemonTarget: versionDaemonTarget() }) : `honeybee ${hiveVersion()}`);
    return 0;
  }
  if (argv[0] === "--help" || argv[0] === "-h") {
    io.out(helpText(hiveVersion()));
    return 0;
  }
  // Shell plumbing parses its own argv and never opens the daemon.
  if (argv[0] === "__complete") {
    for (const candidate of (await import("./completion.ts")).getCompletions(argv.slice(1))) io.out(candidate);
    return 0;
  }
  if (argv[0] === "completion") {
    const { shellScript } = await import("./completion/shell.ts");
    try { io.out(shellScript(argv[1] ?? "")); return 0; }
    catch (err) { io.err(errorLine(err instanceof Error ? err.message : String(err))); return 1; }
  }
  let parsed: Parsed;
  try {
    parsed = parseArgs(argv);
  } catch (err) {
    if (argv.includes("--json")) io.out(JSON.stringify(jsonErrorLine(err, undefined)));
    io.err(errorLine(err instanceof Error ? err.message : String(err)));
    return 1;
  }
  const command = parsed.positional[0] ?? "help";
  if (command === "help") {
    io.out(helpText(hiveVersion()));
    return 0;
  }
  let ctx: CliContext | undefined;
  try {
    ctx = makeContext(parsed, io);
    switch (command) {
      case "human-ref":
        return await cmdHumanRef(ctx, parsed);
      case "spawn":
        return await cmdSpawn(ctx, parsed);
      case "send":
        return await cmdSend(ctx, parsed);
      case "buz":
        return await cmdBuz(ctx, parsed);
      case "archive":
        return await cmdArchive(ctx, parsed);
      case "stop":
      case "revive":
      case "unarchive":
      case "delete":
        return await cmdMutation(ctx, parsed, command);
      case "bee":
        return await cmdBee(ctx, parsed);
      case "rename":
        return await cmdRename(ctx, parsed);
      case "tag":
        return await cmdTag(ctx, parsed);
      case "reconnect-tools":
        return await cmdReconnectTools(ctx, parsed);
      case "interrupt":
        return await cmdInterrupt(ctx, parsed);
      case "thread-operation":
        return await cmdThreadOperationControl(ctx, parsed);
      case "thread-fork":
      case "thread-handoff":
        return await cmdThreadOperation(ctx, parsed);
      case "fork":
        return await cmdFork(ctx, parsed);
      case "handoff":
        return await cmdHandoff(ctx, parsed);
      case "action":
        return await cmdAction(ctx, parsed);
      case "children":
        return await cmdChildren(ctx, parsed);
      case "ask":
        return await cmdAsk(ctx, parsed);
      case "question":
        return await cmdQuestion(ctx, parsed);
      case "answer":
        return await cmdAnswer(ctx, parsed);
      case "seal":
        return await cmdSeal(ctx, parsed);
      case "task":
        return await cmdTask(ctx, parsed);
      case "cell":
        return await cmdCell(ctx, parsed);
      case "account":
        return await cmdAccount(ctx, parsed);
      case "gateway":
        return await cmdGateway(ctx, parsed);
      case "skills":
        return await cmdSkills(ctx, parsed);
      case "runtime":
        return await cmdRuntime(ctx, parsed);
      case "x":
        return await cmdX(ctx, parsed);
      case "run":
        return await cmdRun(ctx, parsed);
      case "wait":
        return await cmdWait(ctx, parsed);
      case "here":
        return await cmdHere(ctx, parsed);
      case "transcript":
      case "tx":
        return await cmdTranscript(ctx, parsed);
      case "tail":
        return await cmdTail(ctx, parsed);
      case "last":
        return await cmdLast(ctx, parsed);
      case "events":
        return await cmdEvents(ctx, parsed);
      case "set-model":
        return await cmdSetModel(ctx, parsed);
      case "usage":
      case "limits":
        return await cmdUsage(ctx, parsed);
      case "login": {
        const id = parsed.positional[1];
        if (!id) throw new Error("usage: hive login <account> [--method <id>] [--remote] [--no-wait] [--replace-account]");
        return await cmdAccount(ctx, { ...parsed, positional: ["account", "login", id] });
      }
      case "swap-account": {
        const [, bee, account] = parsed.positional;
        if (!bee || !account) throw new Error("usage: hive swap-account <bee> <account>");
        return await cmdBee(ctx, { ...parsed, positional: ["bee", "swap-account", bee, account] });
      }
      case "view":
        return await cmdView(ctx, parsed);
      case "list":
      case "ls":
      case "ps":
        return await cmdList(ctx, parsed);
      case "mail-batch":
        return await cmdMailBatch(ctx, parsed);
      case "mail":
        return await cmdMail(ctx, parsed);
      case "mailbox":
        return await cmdMailbox(ctx, parsed);
      case "ack":
        return await cmdAck(ctx, parsed);
      case "commands":
        return await cmdCommands(ctx, parsed);
      case "doctor": {
        if (parsed.positional[1] === "integrity") {
          if (parsed.positional.length !== 2) throw new Error("doctor integrity: unexpected argument");
          const result = await withClient(ctx, client => client.request<{ ok: boolean; results: string[] }>("doctor.integrity", {}));
          emit(ctx, result.results.map(line => `SQLite quick_check: ${line}`), result, false);
          return result.ok ? 0 : 1;
        }

        const health = await withClient(ctx, client => readyHealth(client, {includeDeliveryPrepareAuditUnknown: true}));
        const security = health.localSecurity;
        const childWarning = health.childHealth?.state === "warning";
        if (health.childHealth?.state === "warning") ctx.io.err(`warning: daemon zombie children count=${health.childHealth.zombies}`);
        const degraded = security?.peerCredentials.state === "peer_credentials_unavailable";
        if (health.identityDiagnostic?.warning) ctx.io.err(`warning: process_identity_unresolved count=${health.identityDiagnostic.count}`);
        const helper = health.deliveryFileHelper, helperUnavailable = helper?.state === "delivery_file_helper_unavailable";
        const paneInputUnknown = health.paneInputUnknown ?? 0, deliveryHoldUnknown = health.deliveryHoldUnknown ?? 0, deliveryPrepareAuditUnknown = health.deliveryPrepareAuditUnknown ?? 0;
        emit(ctx, [confirm(degraded ? "warn" : "ok", "local RPC peer credentials:", security ? `${security.peerCredentials.state} (${security.peerCredentials.target}; ${security.peerCredentials.artifactPath})` : "not reported by this daemon"), confirm(helperUnavailable ? "warn" : "ok", "delivery file native helper:", helper ? `${helper.state} (${helper.target}; ${helper.artifactPath})` : "not reported by this daemon"), confirm(paneInputUnknown ? "warn" : "ok", "pane_input_unknown:", String(paneInputUnknown)), confirm(deliveryHoldUnknown ? "warn" : "ok", "delivery_hold_state_unknown:", String(deliveryHoldUnknown)), ...(health.deliveryHeld ? [confirm(health.deliveryHeld.total ? "warn" : "ok", "delivery_held:", `${health.deliveryHeld.total}${health.deliveryHeld.total ? ` (${Object.entries(health.deliveryHeld.byReason).map(([reason, count]) => `${reason} ${count}`).join(", ")})` : ""}`)] : []), confirm(deliveryPrepareAuditUnknown ? "warn" : "ok", "delivery_prepare_audit_unknown:", String(deliveryPrepareAuditUnknown))], {childHealth: health.childHealth ?? null, localSecurity: security ?? null, deliveryFileHelper: helper ?? null, paneInputUnknown, deliveryHoldUnknown, ...(health.deliveryHeld ? {deliveryHeld: health.deliveryHeld} : {}), deliveryPrepareAuditUnknown, ...(health.identityDiagnostic ? {identityDiagnostic: health.identityDiagnostic} : {})}, false);
        return childWarning || degraded || helperUnavailable || paneInputUnknown || deliveryHoldUnknown || deliveryPrepareAuditUnknown || health.identityDiagnostic?.warning ? 1 : 0;
      }
      case "store": {
        const operation = parsed.positional[1];
        if (parsed.positional.length !== 2 || !["backup", "restore"].includes(operation ?? "")) throw new Error("Usage: hive v2 store backup [--timeout ms] | restore --from <receipt> --data-dir <dir>");
        const { backupStoreOffline, describeBackupRetention, restoreStoreOffline, StoreBackupError, StoreRestoreError } = await import("../../core/src/storeBackup.ts");
        if (operation === "restore") {
          const from = parsed.flags.get("--from");
          if (typeof from !== "string") throw new Error("store restore requires --from <receipt>");
          if (readLiveEndpointRecord(ctx.cfg.dataDir)) throw new StoreRestoreError("Daemon is running; stop it before restoring the store");
          const result = restoreStoreOffline(ctx.cfg.storePath, from);
          emit(ctx, [`Restored schema ${result.schemaVersion}; preserved current store at ${result.preservedPath}`, result.lossWindow], result, false);
          return 0;
        }
        const timeoutMs = numFlag(parsed, "--timeout", STORE_BACKUP_RPC_TIMEOUT_MS);
        let daemon: RpcClient | null = null;
        try { daemon = await connectDaemon(ctx, { legacyProtocolVerbs: ["store.backup"] }); }
        catch (error) { if (!(error instanceof DaemonDownError) || socketConfigured(ctx.target)) throw error; }
        let result: Partial<import("../../core/src/storeBackup.ts").StoreBackupResult>;
        if (daemon === null) result = backupStoreOffline(ctx.cfg.storePath, String(parsed.flags.get("--source-build") ?? "unknown: offline store; supply --source-build with the previous build identity"));
        else {
          try { result = await daemon.request<Partial<import("../../core/src/storeBackup.ts").StoreBackupResult>>("store.backup", {}, timeoutMs); }
          catch (error) {
            if (!(error instanceof DaemonDownError)) throw error;
            throw new StoreBackupError(`The running daemon did not return the store backup within ${timeoutMs} ms (${error.reason}). It owns the store, so no offline backup was attempted; it may still finish and write its receipt.`);
          }
          finally { daemon.close(); }
        }
        const { retention, ...receipt } = result;
        emit(ctx, [JSON.stringify(receipt), ...(retention ? [describeBackupRetention(retention)] : [])], result, false);
        return 0;
      }
      case "config":
        return cmdConfig(ctx, parsed);
      case "deploy-info":
        return await cmdDeployInfo(ctx);
      case "health":
        return await cmdHealth(ctx);
      case "harnesses":
        return await cmdHarnesses(ctx);
      case "watch":
        return await cmdWatch(ctx, parsed);
      case "template":
        return await cmdTemplate(ctx, parsed);
      case "champion":
        return await cmdChampion(ctx, parsed);
      case "packages":
        return await cmdPackages(ctx, parsed);
      case "daemon":
        return await cmdDaemon(ctx, parsed);
      case "runner-host": {
        // Hidden plumbing verb (WP5): the per-runtime host the daemon spawns
        // so agent runtimes survive daemon restarts. Never touches the daemon
        // socket; argv is exactly one config path written by the driver.
        const configPath = parsed.positional[1];
        if (typeof configPath !== "string" || configPath.length === 0) {
          io.err(errorLine("runner-host: missing config path"));
          return 2;
        }
        (await import("../../driver-hsr/src/runner-host.ts")).runRunnerHost(configPath);
        // The host stays alive until its agent exits; keep this promise open.
        return await new Promise<number>(() => undefined);
      }
      default:
        io.err(errorLine(`unknown command: ${command}`));
        io.out(helpText(hiveVersion()));
        return 1;
    }
  } catch (err) {
    if (parsed.flags.get("--json") === true) io.out(JSON.stringify(jsonErrorLine(err, ctx)));
    if (err instanceof DaemonDownError) {
      io.err(errorLine(`${err.message} — start it with: hive daemon run (or daemon start)`));
      return 1;
    }
    if (err instanceof RpcError || err instanceof ServiceScopeError || err instanceof HandoverStalledError) {
      io.err(errorLine(`error (${err.code}): ${err.message}`));
      return err instanceof DaemonBusyError && command === "health" ? HEALTH_EXIT_STARTING : 1;
    }
    io.err(errorLine(err instanceof Error ? err.message : String(err)));
    return 1;
  }
}
