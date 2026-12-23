/**
 * Per-node daemon config (spec 04 behavior 7; Q1 resolution: json).
 *
 * One file per node: `<dataDir>/config.json`. Every value has a default and
 * the file may be absent. Unknown keys are ignored (forward compatibility);
 * malformed json or wrongly-typed values fail loudly — a half-read config is
 * worse than no config.
 */
import { stateDirectory, stateFile } from "../../harness/src/statePath.ts";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, isAbsolute, join } from "node:path";
import { DEFAULT_TRIM_PATTERNS } from "../../driver-cell/src/trimPatterns.ts";
import { DEFAULT_LEFTOVER_PATTERNS, validLeftoverPattern } from "../../driver-cell/src/leftovers.ts";
import { contextPolicyConfigOf, ContextPolicyError, type ContextPolicyConfig, type UnknownContextPolicyKey } from "./contextPolicy.ts";
import { NAMING_HEM_SECRET_PREFIX, parseNamingHemSecretRef } from "./hemSecret.ts";

/** How to spawn one agent CLI (keyed by the bee's `agent` field). */
export interface AgentSpecConfig {
  command: string;
  /** Base args — the harness plumbing (`-p --input-format stream-json …`). */
  args?: string[];
  /**
   * Node-wide per-agent DEFAULT args (e.g. `["--model", "opus"]`), layered
   * over `args` and under each bee's own `bees.args` at spawn (daemon
   * resolveSpawnSpec: args < defaultArgs < bee.args < resume args; a later
   * valued flag overrides an earlier one, boolean flags are idempotent).
   */
  defaultArgs?: string[];
  /** Adapter name: agy | claude | codex | grok | kimi | muse | stub. Defaults to the agent key itself. */
  adapter?: string;
  env?: Record<string, string>;
  /**
   * Files, relative to the directory of the resolved executable (symlinks
   * followed), that change when the harness updates while the executable
   * itself stays put (e.g. Muse's launcher beside `.muse-version`).
   * `node.harnesses` keys its version cache on them too.
   */
  versionStamps?: string[];
  /**
   * v7 (spec 08): the harness's own login invocation for `account.login`'s
   * seat (default = the recipe's: bare `claude`, `codex login`, …). Tests
   * point it at a fake login that writes the recipe file.
   */
  login?: { command: string; args?: string[] };
}

export const NAMING_TOOLS = ["codex", "claude"] as const;
export type NamingTool = (typeof NAMING_TOOLS)[number];

export const NAMING_BACKENDS = ["codex-app-server", "openai-api", "claude-cli"] as const;
export type NamingBackend = (typeof NAMING_BACKENDS)[number];

export const NAMING_EFFORTS = ["none", "minimal", "low", "medium", "high", "xhigh", "max", "ultra"] as const;
export type NamingEffort = (typeof NAMING_EFFORTS)[number];

/** Daemon auto-titler (untitled bees → semantic `title` from the mailbox). */
export interface NamingConfig {
  /** Default true. */
  auto?: boolean;
  /** Generator transport. Default is one warm Codex app-server process. */
  backend?: NamingBackend;
  /** @deprecated Compatibility selector for configs written before `backend`. */
  tool?: NamingTool;
  /** Model passed to the generator. Default "gpt-6-luna". */
  model?: string;
  /** Reasoning effort for Codex/OpenAI. Default "none". Ignored by Claude. */
  effort?: NamingEffort;
  /** OpenAI Responses API credential. Write-only over RPC; never returned publicly. */
  apiKey?: string;
  /** Hem secret ref for the OpenAI key, `global/hive-naming-<name> [field]` as in `hem get`; field defaults to api_key. */
  apiKeyRef?: string;
  /** Custom generator command (prompt on stdin, title on stdout). Overrides tool/model. */
  command?: string;
}

export interface ResolvedNamingConfig {
  auto: boolean;
  backend: NamingBackend;
  tool: NamingTool;
  model: string;
  effort: NamingEffort;
  apiKey?: string;
  apiKeyRef?: string;
  command?: string;
  /** Dedicated cwd so title-gen sessions never pollute a bee's transcript folder. */
  generatorCwd: string;
  /** Set when config.json's naming block is invalid; auto-titling is then off. */
  disabledReason?: string;
}

export const NAMING_DEFAULTS = {
  auto: true,
  backend: "codex-app-server" as NamingBackend,
  tool: "codex" as NamingTool,
  model: "gpt-6-luna",
  effort: "none" as NamingEffort,
};

/** v7 (spec 08): accounts + vault settings. */
export interface AccountsConfig {
  /** Credential vault root (`<vault>/<harness>/<accountId>/`). Default ~/.hive/vault (the old layout, shared on purpose). */
  vaultDir?: string;
  /** Run-homes root (`<homes>/<accountId>`). Default ~/.hive/homes. */
  homesDir?: string;
  /** A limits row older than this is refreshed before an `auto` pick. Default 1h. */
  limitsStaleMs?: number;
  /** Periodic in-daemon limits refresh while running. Default 15 min; 0 disables. */
  limitsRefreshMs?: number;
  nativeAuthPollMs?: number;
  /** Per-fetch bound for a provider limits read. Default 15s. */
  limitsFetchTimeoutMs?: number;
  /** First retry delay after a central Claude refresh that did not succeed; doubles per attempt up to 15 min. Default 30s. */
  centralRefreshRetryBaseMs?: number;
  /** Refresh a central Claude credential once no more than this much access-token lifetime remains; 0 = only at the 15-minute floor. Default 3 h. */
  centralRefreshAheadMs?: number;
  /** An early central refresh (the timer above, or a lease's minTtlMs) never runs within this long of the token's issue. Default 5 min. */
  centralRefreshMinIntervalMs?: number;
  /**
   * tmux socket name (`tmux -L <name>`) the RETIRED login seats ran on; kept
   * only so boot can clean up legacy `hive-login-*` sessions the daemon
   * itself created. Absent = the default server.
   */
  tmuxSocket?: string;
  /** How long a login flow may stay open before it expires. Default 10 min. */
  loginTimeoutMs?: number;
  /**
   * Native login worker backend for CLI-driven methods: `auto` (node-pty when
   * installed, else pipes for CLIs that do not need a TTY), `pipe` (never load
   * node-pty; TTY-requiring methods refuse with `pty_unavailable`). Default auto.
   */
  loginWorkerBackend?: "auto" | "pipe";
  /** Rotation cool-off: an account with rate-limit exhaustion evidence younger than this is not rotated ONTO. Default 5h. */
  exhaustionCoolOffMs?: number;
  /** Automatic-account admission rollout. `shadow` records decisions but preserves legacy placement. Default shadow. */
  allocationMode?: "shadow" | "active";
  proactiveAdmission?: boolean;
  proactiveDwellMs?: number;
  proactiveOwnerWaitMs?: number;
  proactiveOwnerCooldownMs?: number;
  /** Stable Apiary node identity for this daemon's allocation RPCs. */
  allocationNodeId?: string;
  /** Fenced allocator identity every node trusts. Required in active mode. */
  allocationOwner?: { node: string; epoch: string };
  /** Maximum age of provider quota used for a new automatic admission. Default 2 min. */
  allocationQuotaFreshMs?: number;
  /** Maximum age of the caller's all-other-nodes activity snapshot. Default 2 min. */
  allocationActivityFreshMs?: number;
  /** Stopped/idle work counts as recently active for this long. Default 15 min. */
  allocationRecentGraceMs?: number;
  /** Abandoned start holds expire after this bound. Default 15 min. */
  allocationReservationTtlMs?: number;
  /** Comparable plan-capacity multipliers keyed by lower-case provider plan name. */
  allocationPlanCapacityUnits?: Record<string, number>;
}

/** Node kinds (core contract §1): decides the cell-sandbox default (A4). */
export type NodeKind = "workstation" | "satellite" | "cloud";

export const NODE_KINDS: readonly NodeKind[] = ["workstation", "satellite", "cloud"];

/** Cell substrate settings (WP5, spec 05) — deliberately minimal. */
export interface CellsConfig {
  /** Cells root directory. Default `<dataDir>/cells`. */
  root?: string;
  /** Node-wide sandbox override; absent = node-kind default (A4). */
  sandbox?: boolean;
  kvm?: boolean;
  /** Per-repo warm-cell artifact dirs (A5, opt-in), keyed by origin repo path. */
  warm?: Record<string, string[]>;
  /** Test-only: allow agent `stub` on bee.move. Default false. */
  allowStubMove?: boolean;
  /**
   * Warm Cell pool: target free pre-provisioned members per repo (0 = off).
   * Defaults to 1 on every node kind (2026-12-15: Cell ledgers showed pool
   * claims only on nodes labelled satellite; unlabeled nodes are workstations
   * and always provisioned cold). The daemon pauses top-up while the Cells
   * volume is below retention's free-space target.
   * Overridden by env HIVE_CELL_WARMPOOL_FREE. See warmPool.ts.
   */
  warmPoolFree?: number;
  /** Warm pool hard cap on members per repo (default 32). */
  warmPoolMaxSize?: number;
  /** v31 — automatic Cell disk retention. Absent = defaults (enabled). */
  retention?: CellRetentionConfig;
}

/**
 * Cell retention policy (v31). A Cell is reclaimed ("evicted": directory
 * removed, registry row + bee + transcript kept, revive re-provisions) only
 * when it is CLEAN — no uncommitted changes, no commits the origin has not
 * seen, origin reachable — and no runtime or Cell operation is using it.
 * Dirty Cells are never reclaimed automatically; `hive cell gc` lists them.
 * An invalid value never refuses boot: it is reported in `warnings` and the
 * key's default applies.
 */
export interface CellRetentionConfig {
  /** Master switch (default true). Off = no automatic pass; `hive cell gc` still works. */
  enabled?: boolean;
  /** Evict a clean Cell whose bee has been archived for at least this long (default 7, satellites 3). 0 = immediately. */
  archivedAfterDays?: number;
  /**
   * Evict a clean Cell whose active bee has been stopped (no runtime, no
   * output) for at least this long (default 30). null = never touch Cells of
   * active bees by age.
   */
  stoppedAfterDays?: number | null;
  /** Remove a clean `retained` Cell (its bee moved away) after this long (default 14). null = never. */
  retainedAfterDays?: number | null;
  /**
   * Total allocated bytes across Cells (du semantics) the pass tries to stay
   * under. When exceeded, additional clean Cells of archived, then stopped
   * bees are evicted oldest-idle first regardless of the age floors. null =
   * no budget (default on workstations; satellites default to half the
   * Cells volume).
   */
  maxBytes?: number | null;
  /** Hours between automatic passes (default 24). */
  intervalHours?: number;
  /** Upper bound on evictions per pass (default 100). */
  maxPerPass?: number;
  /** Remove rebuildable build output from Cells idle at least this long (default 24). null = never. */
  trimAfterHours?: number | null;
  /** Ignored directory names (or `*.ext` file suffixes) treated as rebuildable build output. */
  trimPatterns?: string[];
  /** Top-level entry names (`*` globs allowed) that are agent leftovers: untracked ones never make a Cell dirty, ignored ones are deleted on eviction, none enter a WIP snapshot. */
  leftoverPatterns?: string[];
  /** Disk-pressure floor: percent of the Cells volume kept free (satellites 10; other nodes null). null drops this term. */
  minFreePercent?: number | null;
  /** Disk-pressure floor: bytes kept free (satellites 50 GiB; other nodes null). null drops this term; both null = no pressure trigger. */
  minFreeBytes?: number | null;
  /** Under disk pressure, Cells of active bees stopped at least this long are eligible (default 3). null = never. */
  pressureIdleAfterDays?: number | null;
  /** Fetch each origin's upstream into a Honeybee-owned mirror and use its HEAD as a landing target (satellites true; other nodes false). */
  fetchUpstream?: boolean;
  /** At most this many Cells evicted or removed by retention passes in any rolling 24 h (default 200). null = no cap. */
  maxEvictionsPerDay?: number | null;
  purgeIgnoredOnPark?: boolean;
  budgetEnforce?: boolean;
  wipPushOnTurnEnd?: boolean;
  evictionRequiresWip?: boolean;
  wipMaxFileBytes?: number;
  wipMinIntervalSeconds?: number;
  /** Evict a Cell once its bee has been idle this long, archived or not (default 7). `archivedAfterDays` / `stoppedAfterDays` override per class when given. */
  idleDays?: number;
  /** Save a Cell's work (unlanded commits, tracked modifications, untracked files git does not ignore) as a local bundle at eviction and restore it on revive (default true). false = dirty Cells hold as before. */
  workBundle?: boolean;
  /** A Cell whose captured working state would exceed this many bytes is held, not evicted (default 1 GiB). */
  workBundleMaxBytes?: number;
  /** Keep an unrestored work bundle this long after its eviction before the pass deletes it (default 365). null = keep forever. */
  workBundleKeepDays?: number | null;
  /** Delete kept ignored files (`cell-keep/`) of evicted or removed Cells this long after the eviction (default 14). null = keep forever. */
  keepDays?: number | null;
  gitQuietMinutes?: number;
  /** `apply` (default): automatic passes evict. `plan`: automatic passes are dry runs that log and audit their plan; `hive cell gc --apply` still applies. */
  mode?: "apply" | "plan";
  /** Wall-clock budget for the inspection of one automatic pass (default 600). Candidates are inspected oldest-idle first; the rest are held `pass_limit` until the next pass. `hive cell gc` is never cut. null = no budget. */
  inspectBudgetSeconds?: number | null;
}

export interface ResolvedCellRetention {
  enabled: boolean;
  archivedAfterMs: number;
  stoppedAfterMs: number | null;
  retainedAfterMs: number | null;
  maxBytes: number | null;
  /** When set (and `maxBytes` is null), the byte budget is this share of the Cells volume size. */
  maxBytesVolumeShare: number | null;
  intervalMs: number;
  maxPerPass: number;
  trimAfterMs: number | null;
  trimPatterns: string[];
  leftoverPatterns: string[];
  minFreePercent: number | null;
  minFreeBytes: number | null;
  pressureIdleAfterMs: number | null;
  fetchUpstream: boolean;
  maxEvictionsPerDay: number | null;
  purgeIgnoredOnPark: boolean;
  budgetEnforce: boolean;
  wipPushOnTurnEnd: boolean;
  evictionRequiresWip: boolean;
  wipMaxFileBytes: number;
  wipMinIntervalMs: number;
  idleMs: number;
  workBundle: boolean;
  workBundleMaxBytes: number;
  workBundleKeepMs: number | null;
  keepMs: number | null;
  gitQuietMs: number;
  mode: "apply" | "plan";
  inspectBudgetMs: number | null;
  /** Invalid keys that fell back to their default, for the boot log. */
  warnings: string[];
}

/** The raw (all-optional) shape of config.json. */
export interface NodeConfigFile {
  /** Node kind (workstation | satellite | cloud). Default workstation. */
  nodeKind?: NodeKind;
  /** Cell substrate settings (WP5). */
  cells?: CellsConfig;
  /** Scale-to-zero idle window (behavior 3). Default 60 min; 0/negative disables. */
  idleWindowMs?: number;
  /** Hang policy: stop a runtime stuck in `booting` past this. */
  bootHangTimeoutMs?: number;
  /**
   * @deprecated Ignored. Running turns are unbounded; silence and elapsed
   * time are not failure evidence. Retained only so old config files remain
   * readable during the compatibility window.
   */
  turnHangTimeoutMs?: number;
  /** I1 deadline allowance for a replacement runtime to boot. */
  bootAllowanceMs?: number;
  /** I1 deadline allowance for a preceding turn to finish. */
  turnAllowanceMs?: number;
  /**
   * I1 delivery deadline per pending mailbox position (behavior 5). Clamped
   * UP to the policy-aware floor: boot timeout + boot + ordinary-turn
   * allowances. A breach records telemetry; it never stops a running turn.
   */
  i1DeadlineMs?: number;
  /** Daemon tick interval. */
  tickMs?: number;
  rpcLocalTrust?: {requireObservationCaller?: boolean; registrationKeyFile?: string};
  /** Executor budget per tick. */
  commandsPerTick?: number;
  /** B5 retry table. */
  retry?: { maxAttempts?: number; backoffBaseMs?: number; threadLockWindowMs?: number };
  /** TERM→KILL escalation grace for stops. */
  stopKillGraceMs?: number;
  /** Start-time tolerance for cross-restart re-adoption. */
  adoptToleranceMs?: number;
  /** Watch stream: max delta events per frame before the server declares a gap. */
  watchMaxBatch?: number;
  socketPath?: string;
  logPath?: string;
  storePath?: string;
  telemetryPath?: string;
  sessionLogDir?: string;
  agents?: Record<string, AgentSpecConfig>;
  /** v7 (spec 08). */
  accounts?: AccountsConfig;
  /** Auto-titler. Default on, warm Codex app-server with GPT-6 Luna at no reasoning. */
  naming?: NamingConfig;
  contextPolicy?: ContextPolicyConfig;
  /**
   * Per-bee temp space. tmpRoot null turns it off; absent defaults to
   * ${XDG_CACHE_HOME:-~/.cache}/honeybee/tmp on satellites. The per-bee split
   * is cleanup, not isolation: ~/.cache is writable by every sandboxed bee.
   * A tmpRoot (or any owned level under it) that is a symlink is replaced by
   * an empty real directory and logged as tmp.replaced; the link target is
   * never used, so configure the real path.
   *
   * sandboxTmpBytes caps each bwrap-sandboxed bee's private /tmp and /dev/shm
   * tmpfs (bytes, integer >= 1 MiB). Absent defaults to 1 GiB; null leaves them
   * uncapped. An invalid value logs tmp.sandbox_cap_invalid and uses the
   * default. The daemon samples each capped sandbox's tmpfs every few
   * seconds: a bee found at the cap gets resource_blocked "sandbox tmp full"
   * (never over a provider block, never account rotation), cleared once it
   * has room again or its runtime exits. A fill deleted before the next
   * sample is not reported.
   * Seatbelt (darwin) has no equivalent cap: there /tmp is the host's, so the
   * knob has no effect and spawns log cap=none reason=seatbelt.
   */
  bees?: { tmpRoot?: string | null; sandboxTmpBytes?: number | null };
  transcripts?: { segments?: TranscriptSegmentsConfig };
  champions?: ChampionsConfig;
  durability?: DurabilityConfig;
}

export interface TranscriptSegmentsConfig {
  storeDir?: string;
  maxLines?: number;
  maxRawBytes?: number;
}

export interface ResolvedTranscriptSegments {
  storeDir: string;
  maxLines: number;
  maxRawBytes: number;
  warnings: string[];
}

export function transcriptSegmentsOf(raw: unknown, dataDir: string): ResolvedTranscriptSegments {
  const out: ResolvedTranscriptSegments = { storeDir: join(dataDir, "transcript-objects"), maxLines: 1024, maxRawBytes: 1024 * 1024, warnings: [] };
  const section = raw !== null && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>).segments : undefined;
  if (section === undefined) return out;
  if (section === null || typeof section !== "object" || Array.isArray(section)) {
    out.warnings.push(`transcripts.segments must be an object, got ${JSON.stringify(section)}; using defaults`);
    return out;
  }
  const c = section as Record<string, unknown>;
  const warn = (key: string, expected: string) => out.warnings.push(`transcripts.segments.${key} must be ${expected}, got ${JSON.stringify(c[key])}; using the default`);
  if (c.storeDir !== undefined) {
    if (typeof c.storeDir === "string" && (isAbsolute(c.storeDir) || c.storeDir.startsWith("~/"))) out.storeDir = c.storeDir.startsWith("~/") ? join(homedir(), c.storeDir.slice(2)) : c.storeDir;
    else warn("storeDir", "an absolute path or a ~/ path");
  }
  if (c.maxLines !== undefined) {
    if (typeof c.maxLines === "number" && Number.isInteger(c.maxLines) && c.maxLines >= 1) out.maxLines = c.maxLines;
    else warn("maxLines", "a positive integer");
  }
  if (c.maxRawBytes !== undefined) {
    if (typeof c.maxRawBytes === "number" && Number.isInteger(c.maxRawBytes) && c.maxRawBytes >= 1024) out.maxRawBytes = c.maxRawBytes;
    else warn("maxRawBytes", "an integer of at least 1024");
  }
  return out;
}

export interface ChampionsConfig {
  homeSyncIncludeSecrets?: boolean;
  homesDir?: string;
}

export interface ResolvedChampions {
  homeSyncIncludeSecrets: boolean;
  homesDir: string;
  warnings: string[];
}

export function championsOf(raw: unknown, dataDir: string): ResolvedChampions {
  const out: ResolvedChampions = { homeSyncIncludeSecrets: false, homesDir: join(dataDir, "champions"), warnings: [] };
  if (raw === undefined) return out;
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) {
    out.warnings.push(`champions must be an object, got ${JSON.stringify(raw)}; using defaults`);
    return out;
  }
  const c = raw as Record<string, unknown>;
  const warn = (key: string, expected: string) => out.warnings.push(`champions.${key} must be ${expected}, got ${JSON.stringify(c[key])}; using the default`);
  if (c.homeSyncIncludeSecrets !== undefined) {
    if (typeof c.homeSyncIncludeSecrets === "boolean") out.homeSyncIncludeSecrets = c.homeSyncIncludeSecrets;
    else warn("homeSyncIncludeSecrets", "a boolean");
  }
  if (c.homesDir !== undefined) {
    if (typeof c.homesDir === "string" && (isAbsolute(c.homesDir) || c.homesDir.startsWith("~/"))) out.homesDir = c.homesDir.startsWith("~/") ? join(homedir(), c.homesDir.slice(2)) : c.homesDir;
    else warn("homesDir", "an absolute path or a ~/ path");
  }
  return out;
}

export interface DurabilityConfig {
  resumeBundle?: { enabled?: boolean; keyFile?: string; keep?: number };
  import?: { enabled?: boolean };
}

export interface ResolvedDurability {
  resumeBundle: { enabled: boolean; keyFile: string; keep: number };
  import: { enabled: boolean };
  warnings: string[];
}

export function durabilityOf(raw: unknown, dataDir: string): ResolvedDurability {
  const out: ResolvedDurability = { resumeBundle: { enabled: false, keyFile: join(dataDir, "keys", "resume-bundle.key"), keep: 5 }, import: { enabled: false }, warnings: [] };
  if (raw === undefined) return out;
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) {
    out.warnings.push(`durability must be an object, got ${JSON.stringify(raw)}; using defaults`);
    return out;
  }
  const d = raw as Record<string, unknown>;
  const section = (key: "resumeBundle" | "import"): Record<string, unknown> | null => {
    const value = d[key];
    if (value === undefined) return null;
    if (value === null || typeof value !== "object" || Array.isArray(value)) {
      out.warnings.push(`durability.${key} must be an object, got ${JSON.stringify(value)}; using defaults`);
      return null;
    }
    return value as Record<string, unknown>;
  };
  const rb = section("resumeBundle");
  if (rb) {
    const warn = (key: string, expected: string) => out.warnings.push(`durability.resumeBundle.${key} must be ${expected}, got ${JSON.stringify(rb[key])}; using the default`);
    if (rb.enabled !== undefined) {
      if (typeof rb.enabled === "boolean") out.resumeBundle.enabled = rb.enabled;
      else warn("enabled", "a boolean");
    }
    if (rb.keyFile !== undefined) {
      if (typeof rb.keyFile === "string" && (isAbsolute(rb.keyFile) || rb.keyFile.startsWith("~/"))) out.resumeBundle.keyFile = rb.keyFile.startsWith("~/") ? join(homedir(), rb.keyFile.slice(2)) : rb.keyFile;
      else warn("keyFile", "an absolute path or a ~/ path");
    }
    if (rb.keep !== undefined) {
      if (typeof rb.keep === "number" && Number.isInteger(rb.keep) && rb.keep >= 1 && rb.keep <= 100) out.resumeBundle.keep = rb.keep;
      else warn("keep", "an integer from 1 to 100");
    }
  }
  const im = section("import");
  if (im && im.enabled !== undefined) {
    if (typeof im.enabled === "boolean") out.import.enabled = im.enabled;
    else out.warnings.push(`durability.import.enabled must be a boolean, got ${JSON.stringify(im.enabled)}; using the default`);
  }
  return out;
}

export interface ResolvedNodeConfig {
  dataDir: string;
  rpcLocalTrust: {requireObservationCaller: boolean; registrationKeyFile: string};
  configPath: string;
  nodeKind: NodeKind;
  cellsRoot: string;
  /** Node-wide cell-sandbox override; null = node-kind default (A4). */
  cellSandbox: boolean | null;
  cellKvm: boolean;
  /** Per-repo warm-cell artifact dirs (A5). */
  cellWarm: Record<string, string[]>;
  /** Test-only stub continuation for bee.move. */
  cellMoveAllowStub: boolean;
  /** Warm Cell pool: target free members per repo (0 = off). */
  cellWarmPoolFree: number;
  /** Warm Cell pool: hard cap on members per repo. */
  cellWarmPoolMaxSize: number;
  /** v31 — Cell disk retention policy. */
  cellRetention: ResolvedCellRetention;
  startFloor: ResolvedStartFloor;
  idleWindowMs: number;
  bootHangTimeoutMs: number;
  bootAllowanceMs: number;
  turnAllowanceMs: number;
  /** The effective (floor-clamped) I1 deadline. */
  i1DeadlineMs: number;
  /** The policy-aware floor the deadline was clamped to. */
  i1FloorMs: number;
  tickMs: number;
  commandsPerTick: number;
  maxAttempts: number;
  backoffBaseMs: number;
  threadLockWindowMs: number;
  stopKillGraceMs: number;
  adoptToleranceMs: number;
  watchMaxBatch: number;
  socketPath: string;
  logPath: string;
  storePath: string;
  telemetryPath: string;
  sessionLogDir: string;
  agents: Record<string, AgentSpecConfig>;
  /** v7 (spec 08): resolved accounts settings (every field defaulted). */
  accounts: Required<Omit<AccountsConfig, "tmuxSocket" | "allocationNodeId" | "allocationOwner">> & {
    tmuxSocket: string | null;
    allocationNodeId: string | null;
    allocationOwner: { node: string; epoch: string } | null;
  };
  naming: ResolvedNamingConfig;
  contextPolicy: ContextPolicyConfig;
  contextPolicyWarnings?: string[];
  beeTmpRoot?: string | null;
  beeTmpRootInvalid?: string;
  transcriptSegments: ResolvedTranscriptSegments;
  champions: ResolvedChampions;
  durability: ResolvedDurability;
  beeSandboxTmpBytes?: number | null;
  beeSandboxTmpBytesInvalid?: string;
}

export class ConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ConfigError";
  }
}

/** Built-in agent table; a config `agents` entry with the same key overrides it wholesale. */
export const BUILTIN_AGENTS: Record<string, AgentSpecConfig> = {
  kimi: { command: "kimi", args: ["acp"], adapter: "kimi" },
  muse: {
    command: "muse",
    args: ["serve", "-c", "context.foreign_personal_rules=false", "-c", "context.foreign_personal_skills=false"],
    adapter: "muse",
    env: { MUSE_NO_AUTO_UPDATE: "1" },
    // The launcher stays put across updates; the installer rewrites this.
    versionStamps: [".muse-version"],
  },
  agy: {
    command: "agy",
    args: ["acp"],
    adapter: "agy",
    env: { AGY_CLI_DISABLE_AUTO_UPDATE: "true" },
  },
  claude: {
    command: "claude",
    args: ["-p", "--input-format", "stream-json", "--output-format", "stream-json", "--verbose"],
    adapter: "claude",
  },
  codex: {
    command: "codex",
    args: ["app-server"],
    adapter: "codex",
  },
  grok: {
    command: "grok",
    args: ["--no-auto-update", "agent", "--no-leader", "--always-approve", "stdio"],
    adapter: "grok",
  },
};

export const DEFAULTS = {
  idleWindowMs: 60 * 60 * 1000, // Q4 ruling: default 60 min
  bootHangTimeoutMs: 3 * 60 * 1000,
  bootAllowanceMs: 60 * 1000,
  turnAllowanceMs: 5 * 60 * 1000,
  tickMs: 200,
  commandsPerTick: 8,
  maxAttempts: 5,
  backoffBaseMs: 30_000,
  threadLockWindowMs: 30 * 60_000,
  stopKillGraceMs: 5000,
  adoptToleranceMs: 5000,
  watchMaxBatch: 256,
  limitsStaleMs: 60 * 60 * 1000,
  limitsRefreshMs: 15 * 60 * 1000,
  nativeAuthPollMs: 15_000,
  limitsFetchTimeoutMs: 15_000,
  centralRefreshRetryBaseMs: 30_000,
  centralRefreshAheadMs: 3 * 60 * 60 * 1000,
  centralRefreshMinIntervalMs: 5 * 60 * 1000,
  loginTimeoutMs: 10 * 60 * 1000,
  exhaustionCoolOffMs: 5 * 60 * 60 * 1000,
  allocationMode: "shadow" as const,
  allocationQuotaFreshMs: 2 * 60 * 1000,
  allocationActivityFreshMs: 2 * 60 * 1000,
  allocationRecentGraceMs: 15 * 60 * 1000,
  allocationReservationTtlMs: 15 * 60 * 1000,
} as const;

/** Default per-node data directory; overridable via HIVE_V2_DATA_DIR (tests always set it). */
export function defaultDataDir(env: Record<string, string | undefined> = process.env): string {
  return env.HIVE_V2_DATA_DIR ?? join(homedir(), ".hive", "v2");
}

function num(raw: Record<string, unknown>, key: string, fallback: number): number {
  const v = raw[key];
  if (v === undefined) return fallback;
  if (typeof v !== "number" || !Number.isFinite(v)) {
    throw new ConfigError(`config: ${key} must be a finite number, got ${JSON.stringify(v)}`);
  }
  return v;
}

function beeTmpRootOf(raw: Record<string, unknown>): { beeTmpRoot?: string | null; beeTmpRootInvalid?: string } {
  const bees = raw.bees;
  if (bees === undefined) return {};
  if (bees === null || typeof bees !== "object" || Array.isArray(bees)) {
    return { beeTmpRoot: null, beeTmpRootInvalid: "config: bees must be an object" };
  }
  const v = (bees as Record<string, unknown>).tmpRoot;
  if (v === undefined) return {};
  if (v === null) return { beeTmpRoot: null };
  if (typeof v !== "string" || !(isAbsolute(v) || v.startsWith("~/"))) {
    return { beeTmpRoot: null, beeTmpRootInvalid: "config: bees.tmpRoot must be null, an absolute path, or a ~/ path" };
  }
  return { beeTmpRoot: v };
}

export const MIN_SANDBOX_TMP_BYTES = 1024 * 1024;

function beeSandboxTmpBytesOf(raw: Record<string, unknown>): { beeSandboxTmpBytes?: number | null; beeSandboxTmpBytesInvalid?: string } {
  const bees = raw.bees;
  if (bees === null || typeof bees !== "object" || Array.isArray(bees)) return {};
  const v = (bees as Record<string, unknown>).sandboxTmpBytes;
  if (v === undefined) return {};
  if (v === null) return { beeSandboxTmpBytes: null };
  if (typeof v !== "number" || !Number.isSafeInteger(v) || v < MIN_SANDBOX_TMP_BYTES) {
    return { beeSandboxTmpBytesInvalid: `config: bees.sandboxTmpBytes must be null or an integer >= ${MIN_SANDBOX_TMP_BYTES}, got ${JSON.stringify(v)}` };
  }
  return { beeSandboxTmpBytes: v };
}

function str(raw: Record<string, unknown>, key: string, fallback: string): string {
  const v = raw[key];
  if (v === undefined) return fallback;
  if (typeof v !== "string" || v.length === 0) {
    throw new ConfigError(`config: ${key} must be a non-empty string`);
  }
  return v;
}

function nodeKindOf(raw: Record<string, unknown>): NodeKind {
  const v = raw.nodeKind;
  if (v === undefined) return "workstation";
  if (typeof v !== "string" || !(NODE_KINDS as readonly string[]).includes(v)) {
    throw new ConfigError(`config: nodeKind must be one of ${NODE_KINDS.join("|")}, got ${JSON.stringify(v)}`);
  }
  return v as NodeKind;
}

const DAY_MS = 24 * 60 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;

export const MIN_FREE_BYTES_DEFAULT = 50 * 1024 ** 3;
export const WORKSTATION_MIN_FREE_PERCENT = 5;
export const WORKSTATION_MIN_FREE_BYTES = 20 * 1024 ** 3;
const SATELLITE_ARCHIVED_AFTER_MS = 3 * DAY_MS;
const SATELLITE_MIN_FREE_PERCENT = 10;
const VOLUME_SHARE_DEFAULT = 0.5;

export const DEFAULT_CELL_RETENTION: ResolvedCellRetention = {
  enabled: true,
  archivedAfterMs: 7 * DAY_MS,
  stoppedAfterMs: 7 * DAY_MS,
  retainedAfterMs: 14 * DAY_MS,
  maxBytes: null,
  maxBytesVolumeShare: null,
  intervalMs: 24 * HOUR_MS,
  maxPerPass: 100,
  trimAfterMs: 24 * HOUR_MS,
  trimPatterns: [...DEFAULT_TRIM_PATTERNS],
  leftoverPatterns: [...DEFAULT_LEFTOVER_PATTERNS],
  minFreePercent: WORKSTATION_MIN_FREE_PERCENT,
  minFreeBytes: WORKSTATION_MIN_FREE_BYTES,
  pressureIdleAfterMs: 3 * DAY_MS,
  fetchUpstream: false,
  maxEvictionsPerDay: 200,
  purgeIgnoredOnPark: false,
  budgetEnforce: false,
  wipPushOnTurnEnd: false,
  evictionRequiresWip: false,
  wipMaxFileBytes: 64 * 1024 * 1024,
  wipMinIntervalMs: 60_000,
  idleMs: 7 * DAY_MS,
  workBundle: true,
  workBundleMaxBytes: 1024 ** 3,
  workBundleKeepMs: 365 * DAY_MS,
  keepMs: 14 * DAY_MS,
  gitQuietMs: 5 * 60_000,
  mode: "apply",
  inspectBudgetMs: 600_000,
  warnings: [],
};

export function defaultCellRetention(nodeKind: NodeKind = "workstation"): ResolvedCellRetention {
  const base: ResolvedCellRetention = { ...DEFAULT_CELL_RETENTION, trimPatterns: [...DEFAULT_CELL_RETENTION.trimPatterns], leftoverPatterns: [...DEFAULT_CELL_RETENTION.leftoverPatterns], warnings: [] };
  if (nodeKind !== "satellite") return base;
  return {
    ...base,
    archivedAfterMs: SATELLITE_ARCHIVED_AFTER_MS,
    maxBytesVolumeShare: VOLUME_SHARE_DEFAULT,
    minFreePercent: SATELLITE_MIN_FREE_PERCENT,
    minFreeBytes: MIN_FREE_BYTES_DEFAULT,
    fetchUpstream: true,
    budgetEnforce: true,
  };
}

const isNonNegative = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && v >= 0;
const validTrimPattern = (p: unknown) =>
  typeof p === "string" && p.length > 0 && !p.includes("/") && p !== "." && p !== ".." && (!p.includes("*") || /^\*\.[^*]+$/.test(p));

export function cellRetentionOf(raw: unknown, nodeKind: NodeKind = "workstation"): ResolvedCellRetention {
  const out = defaultCellRetention(nodeKind);
  if (raw === undefined) return out;
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) {
    out.warnings.push(`cells.retention must be an object, got ${JSON.stringify(raw)}; using defaults`);
    return out;
  }
  const c = raw as Record<string, unknown>;
  const fallback = (key: string, expected: string, used: unknown) =>
    out.warnings.push(`cells.retention.${key} must be ${expected}, got ${JSON.stringify(c[key])}; using ${JSON.stringify(used)}`);
  const read = <T>(key: string, expected: string, accept: (v: unknown) => boolean, convert: (v: unknown) => T, current: T): T => {
    const v = c[key];
    if (v === undefined) return current;
    if (accept(v)) return convert(v);
    fallback(key, expected, current);
    return current;
  };
  const scaled = (unit: number) => (v: unknown) => (v === null ? null : (v as number) * unit);
  const nullableNonNegative = (v: unknown) => v === null || isNonNegative(v);

  out.enabled = read("enabled", "a boolean", (v) => typeof v === "boolean", (v) => v as boolean, out.enabled);
  out.idleMs = read("idleDays", "a non-negative number", isNonNegative, (v) => (v as number) * DAY_MS, out.idleMs);
  if (c.idleDays !== undefined && isNonNegative(c.idleDays)) {
    out.archivedAfterMs = out.idleMs;
    out.stoppedAfterMs = out.idleMs;
  }
  out.archivedAfterMs = read("archivedAfterDays", "a non-negative number", isNonNegative, (v) => (v as number) * DAY_MS, out.archivedAfterMs);
  out.stoppedAfterMs = read("stoppedAfterDays", "a non-negative number or null", nullableNonNegative, scaled(DAY_MS), out.stoppedAfterMs);
  out.retainedAfterMs = read("retainedAfterDays", "a non-negative number or null", nullableNonNegative, scaled(DAY_MS), out.retainedAfterMs);
  if (c.maxBytes !== undefined) {
    if (nullableNonNegative(c.maxBytes)) {
      out.maxBytes = c.maxBytes as number | null;
      out.maxBytesVolumeShare = null;
    } else {
      out.maxBytes = null;
      out.maxBytesVolumeShare = VOLUME_SHARE_DEFAULT;
      fallback("maxBytes", "a non-negative number or null", `${VOLUME_SHARE_DEFAULT * 100}% of the Cells volume`);
    }
  }
  out.intervalMs = read("intervalHours", "a positive number", (v) => isNonNegative(v) && v > 0, (v) => (v as number) * HOUR_MS, out.intervalMs);
  out.maxPerPass = read("maxPerPass", "a positive integer", (v) => typeof v === "number" && Number.isInteger(v) && v >= 1, (v) => v as number, out.maxPerPass);
  out.trimAfterMs = read("trimAfterHours", "a non-negative number or null", nullableNonNegative, scaled(HOUR_MS), out.trimAfterMs);
  out.trimPatterns = read(
    "trimPatterns",
    "an array of directory names or `*.ext` file suffixes",
    (v) => Array.isArray(v) && v.every(validTrimPattern),
    (v) => [...(v as string[])],
    out.trimPatterns,
  );
  out.leftoverPatterns = read(
    "leftoverPatterns",
    "an array of top-level entry names (`*` globs allowed)",
    (v) => Array.isArray(v) && v.every(validLeftoverPattern),
    (v) => [...(v as string[])],
    out.leftoverPatterns,
  );
  out.minFreePercent = read("minFreePercent", "a number from 0 to 100 or null", (v) => v === null || (isNonNegative(v) && v <= 100), (v) => v as number | null, out.minFreePercent);
  out.minFreeBytes = read("minFreeBytes", "a non-negative number or null", nullableNonNegative, (v) => v as number | null, out.minFreeBytes);
  out.pressureIdleAfterMs = read("pressureIdleAfterDays", "a non-negative number or null", nullableNonNegative, scaled(DAY_MS), out.pressureIdleAfterMs);
  out.fetchUpstream = read("fetchUpstream", "a boolean", (v) => typeof v === "boolean", (v) => v as boolean, out.fetchUpstream);
  out.maxEvictionsPerDay = read(
    "maxEvictionsPerDay",
    "a positive integer or null",
    (v) => v === null || (typeof v === "number" && Number.isInteger(v) && v >= 1),
    (v) => v as number | null,
    out.maxEvictionsPerDay,
  );
  out.purgeIgnoredOnPark = read("purgeIgnoredOnPark", "a boolean", (v) => typeof v === "boolean", (v) => v as boolean, out.purgeIgnoredOnPark);
  out.budgetEnforce = read("budgetEnforce", "a boolean", (v) => typeof v === "boolean", (v) => v as boolean, out.budgetEnforce);
  out.wipPushOnTurnEnd = read("wipPushOnTurnEnd", "a boolean", (v) => typeof v === "boolean", (v) => v as boolean, out.wipPushOnTurnEnd);
  out.evictionRequiresWip = read("evictionRequiresWip", "a boolean", (v) => typeof v === "boolean", (v) => v as boolean, out.evictionRequiresWip);
  out.wipMaxFileBytes = read("wipMaxFileBytes", "an integer of at least 1024", (v) => typeof v === "number" && Number.isInteger(v) && v >= 1024, (v) => v as number, out.wipMaxFileBytes);
  out.wipMinIntervalMs = read("wipMinIntervalSeconds", "a non-negative number", isNonNegative, (v) => (v as number) * 1000, out.wipMinIntervalMs);
  out.workBundle = read("workBundle", "a boolean", (v) => typeof v === "boolean", (v) => v as boolean, out.workBundle);
  out.workBundleMaxBytes = read("workBundleMaxBytes", "a non-negative integer", (v) => typeof v === "number" && Number.isInteger(v) && v >= 0, (v) => v as number, out.workBundleMaxBytes);
  out.workBundleKeepMs = read("workBundleKeepDays", "a non-negative number or null", nullableNonNegative, scaled(DAY_MS), out.workBundleKeepMs);
  out.keepMs = read("keepDays", "a non-negative number or null", nullableNonNegative, scaled(DAY_MS), out.keepMs);
  out.gitQuietMs = read("gitQuietMinutes", "a non-negative number", isNonNegative, (v) => (v as number) * 60_000, out.gitQuietMs);
  out.mode = read("mode", "\"apply\" or \"plan\"", (v) => v === "apply" || v === "plan", (v) => v as "apply" | "plan", out.mode);
  out.inspectBudgetMs = read("inspectBudgetSeconds", "a positive number or null", (v) => v === null || (isNonNegative(v) && v > 0), scaled(1000), out.inspectBudgetMs);
  return out;
}

function cellsOf(raw: Record<string, unknown>, nodeKind: NodeKind): { root?: string; sandbox: boolean | null; kvm: boolean; warm: Record<string, string[]>; allowStubMove: boolean; warmPoolFree: number; warmPoolMaxSize: number; retention: ResolvedCellRetention } {
  const envFree = Number(process.env.HIVE_CELL_WARMPOOL_FREE);
  const envOverride = Number.isFinite(envFree) && envFree >= 0 ? Math.floor(envFree) : null;
  const defaultWarmPoolFree = 1;
  const v = raw.cells;
  if (v === undefined) return { sandbox: null, kvm: false, warm: {}, allowStubMove: false, warmPoolFree: envOverride ?? defaultWarmPoolFree, warmPoolMaxSize: 32, retention: cellRetentionOf(undefined, nodeKind) };
  if (v === null || typeof v !== "object" || Array.isArray(v)) {
    throw new ConfigError("config: cells must be an object of {root?, sandbox?, warm?, retention?}");
  }
  const c = v as Record<string, unknown>;
  const out: { root?: string; sandbox: boolean | null; kvm: boolean; warm: Record<string, string[]>; allowStubMove: boolean; warmPoolFree: number; warmPoolMaxSize: number; retention: ResolvedCellRetention } = {
    sandbox: null,
    kvm: false,
    warm: {},
    allowStubMove: false,
    warmPoolFree: defaultWarmPoolFree,
    warmPoolMaxSize: 32,
    retention: cellRetentionOf(c.retention, nodeKind),
  };
  if (c.warmPoolFree !== undefined) {
    if (typeof c.warmPoolFree !== "number" || !Number.isInteger(c.warmPoolFree) || c.warmPoolFree < 0) {
      throw new ConfigError("config: cells.warmPoolFree must be a non-negative integer");
    }
    out.warmPoolFree = c.warmPoolFree;
  }
  if (c.warmPoolMaxSize !== undefined) {
    if (typeof c.warmPoolMaxSize !== "number" || !Number.isInteger(c.warmPoolMaxSize) || c.warmPoolMaxSize < 1) {
      throw new ConfigError("config: cells.warmPoolMaxSize must be a positive integer");
    }
    out.warmPoolMaxSize = c.warmPoolMaxSize;
  }
  if (envOverride !== null) out.warmPoolFree = envOverride;
  if (c.root !== undefined) {
    if (typeof c.root !== "string" || c.root.length === 0) {
      throw new ConfigError("config: cells.root must be a non-empty string");
    }
    out.root = c.root;
  }
  if (c.sandbox !== undefined) {
    if (typeof c.sandbox !== "boolean") throw new ConfigError("config: cells.sandbox must be a boolean");
    out.sandbox = c.sandbox;
  }
  if (c.kvm !== undefined) {
    if (typeof c.kvm !== "boolean") throw new ConfigError("config: cells.kvm must be a boolean");
    out.kvm = c.kvm;
  }
  if (c.warm !== undefined) {
    if (c.warm === null || typeof c.warm !== "object" || Array.isArray(c.warm)) {
      throw new ConfigError("config: cells.warm must be an object of {repoPath: [artifactDirs]}");
    }
    for (const [repo, dirs] of Object.entries(c.warm as Record<string, unknown>)) {
      if (!Array.isArray(dirs) || dirs.some((d) => typeof d !== "string" || d.length === 0)) {
        throw new ConfigError(`config: cells.warm['${repo}'] must be an array of non-empty strings`);
      }
      out.warm[repo] = dirs as string[];
    }
  }
  if (c.allowStubMove !== undefined) {
    if (typeof c.allowStubMove !== "boolean") throw new ConfigError("config: cells.allowStubMove must be a boolean");
    out.allowStubMove = c.allowStubMove;
  }
  return out;
}

function agentsOf(raw: Record<string, unknown>): Record<string, AgentSpecConfig> {
  const v = raw.agents;
  if (v === undefined) return {};
  if (v === null || typeof v !== "object" || Array.isArray(v)) {
    throw new ConfigError("config: agents must be an object of {command, args?, adapter?, env?}");
  }
  const out: Record<string, AgentSpecConfig> = {};
  for (const [name, spec] of Object.entries(v as Record<string, unknown>)) {
    if (spec === null || typeof spec !== "object" || Array.isArray(spec)) {
      throw new ConfigError(`config: agents.${name} must be an object`);
    }
    const s = spec as Record<string, unknown>;
    if (typeof s.command !== "string" || s.command.length === 0) {
      throw new ConfigError(`config: agents.${name}.command must be a non-empty string`);
    }
    const entry: AgentSpecConfig = { command: s.command };
    if (s.args !== undefined) {
      if (!Array.isArray(s.args) || s.args.some((a) => typeof a !== "string")) {
        throw new ConfigError(`config: agents.${name}.args must be a string array`);
      }
      entry.args = s.args as string[];
    }
    if (s.defaultArgs !== undefined) {
      if (!Array.isArray(s.defaultArgs) || s.defaultArgs.some((a) => typeof a !== "string")) {
        throw new ConfigError(`config: agents.${name}.defaultArgs must be a string array`);
      }
      entry.defaultArgs = s.defaultArgs as string[];
    }
    if (s.adapter !== undefined) {
      if (typeof s.adapter !== "string") throw new ConfigError(`config: agents.${name}.adapter must be a string`);
      entry.adapter = s.adapter;
    }
    if (s.env !== undefined) {
      if (s.env === null || typeof s.env !== "object" || Array.isArray(s.env)) {
        throw new ConfigError(`config: agents.${name}.env must be an object of strings`);
      }
      for (const val of Object.values(s.env as Record<string, unknown>)) {
        if (typeof val !== "string") throw new ConfigError(`config: agents.${name}.env values must be strings`);
      }
      entry.env = s.env as Record<string, string>;
    }
    if (s.versionStamps !== undefined) {
      if (!Array.isArray(s.versionStamps) || s.versionStamps.some((a) => typeof a !== "string" || a.length === 0)) {
        throw new ConfigError(`config: agents.${name}.versionStamps must be an array of non-empty strings`);
      }
      entry.versionStamps = s.versionStamps as string[];
    }
    if (s.login !== undefined) {
      const l = s.login as Record<string, unknown> | null;
      if (l === null || typeof l !== "object" || Array.isArray(l) || typeof l.command !== "string" || l.command.length === 0) {
        throw new ConfigError(`config: agents.${name}.login must be an object {command, args?}`);
      }
      if (l.args !== undefined && (!Array.isArray(l.args) || l.args.some((a) => typeof a !== "string"))) {
        throw new ConfigError(`config: agents.${name}.login.args must be a string array`);
      }
      entry.login = { command: l.command, ...(l.args !== undefined ? { args: l.args as string[] } : {}) };
    }
    out[name] = entry;
  }
  return out;
}

export function namingOf(raw: Record<string, unknown>, dataDir: string): ResolvedNamingConfig {
  const v = raw.naming;
  if (v !== undefined && (v === null || typeof v !== "object" || Array.isArray(v))) {
    throw new ConfigError("config: naming must be an object");
  }
  const n = (v ?? {}) as Record<string, unknown>;
  if (n.auto !== undefined && typeof n.auto !== "boolean") {
    throw new ConfigError("config: naming.auto must be a boolean");
  }
  if (n.backend !== undefined && !(NAMING_BACKENDS as readonly unknown[]).includes(n.backend)) {
    throw new ConfigError(`config: naming.backend must be one of ${NAMING_BACKENDS.join("|")}`);
  }
  if (n.tool !== undefined && (n.tool !== "codex" && n.tool !== "claude")) {
    throw new ConfigError('config: naming.tool must be "codex" or "claude"');
  }
  if (n.model !== undefined && (typeof n.model !== "string" || n.model.length === 0)) {
    throw new ConfigError("config: naming.model must be a non-empty string");
  }
  if (n.effort !== undefined && (typeof n.effort !== "string" || !(NAMING_EFFORTS as readonly string[]).includes(n.effort))) {
    throw new ConfigError(`config: naming.effort must be one of ${NAMING_EFFORTS.join("|")}`);
  }
  if (n.apiKey !== undefined && (typeof n.apiKey !== "string" || n.apiKey.length === 0)) {
    throw new ConfigError("config: naming.apiKey must be a non-empty string when given");
  }
  if (n.apiKeyRef !== undefined && (typeof n.apiKeyRef !== "string" || !parseNamingHemSecretRef(n.apiKeyRef))) {
    throw new ConfigError(`config: naming.apiKeyRef must be a hem secret ref "${NAMING_HEM_SECRET_PREFIX}<name>" with an optional field`);
  }
  if (n.apiKey !== undefined && n.apiKeyRef !== undefined) {
    throw new ConfigError("config: naming.apiKey and naming.apiKeyRef are mutually exclusive");
  }
  if (n.command !== undefined && (typeof n.command !== "string" || n.command.length === 0)) {
    throw new ConfigError("config: naming.command must be a non-empty string when given");
  }
  const backend = (n.backend as NamingBackend | undefined) ??
    (n.tool === "claude" ? "claude-cli" : NAMING_DEFAULTS.backend);
  if (backend === "openai-api" && typeof n.apiKey !== "string" && typeof n.apiKeyRef !== "string") {
    throw new ConfigError("config: naming.apiKey or naming.apiKeyRef is required when naming.backend is openai-api");
  }
  const tool: NamingTool = backend === "claude-cli" ? "claude" : "codex";
  return {
    auto: n.auto !== false,
    backend,
    tool,
    model: (n.model as string | undefined) ?? NAMING_DEFAULTS.model,
    effort: (n.effort as NamingEffort | undefined) ?? NAMING_DEFAULTS.effort,
    ...(typeof n.apiKey === "string" ? { apiKey: n.apiKey } : {}),
    ...(typeof n.apiKeyRef === "string" ? { apiKeyRef: n.apiKeyRef.trim() } : {}),
    ...(typeof n.command === "string" ? { command: n.command } : {}),
    generatorCwd: join(dataDir, "naming"),
  };
}

export function namingOrDisabled(raw: Record<string, unknown>, dataDir: string): ResolvedNamingConfig {
  try {
    return namingOf(raw, dataDir);
  } catch (err) {
    if (!(err instanceof ConfigError)) throw err;
    return { ...namingOf({}, dataDir), auto: false, disabledReason: err.message };
  }
}

export function publicNamingConfig(naming: ResolvedNamingConfig): {
  auto: boolean;
  backend: NamingBackend;
  tool: NamingTool;
  model: string;
  effort: NamingEffort;
  apiKeyConfigured: boolean;
  apiKeyRef?: string;
  command?: string;
  disabledReason?: string;
} {
  return {
    auto: naming.auto,
    backend: naming.backend,
    tool: naming.tool,
    model: naming.model,
    effort: naming.effort,
    apiKeyConfigured: Boolean(naming.apiKey || naming.apiKeyRef),
    ...(naming.apiKeyRef ? { apiKeyRef: naming.apiKeyRef } : {}),
    ...(naming.command ? { command: naming.command } : {}),
    ...(naming.disabledReason ? { disabledReason: naming.disabledReason } : {}),
  };
}

function readRawConfig(configPath: string): Record<string, unknown> {
  if (!existsSync(configPath)) return {};
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(configPath, "utf8"));
  } catch (err) {
    throw new ConfigError(`config: ${configPath} is not valid json: ${err instanceof Error ? err.message : String(err)}`);
  }
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) throw new ConfigError(`config: ${configPath} must contain a json object`);
  return parsed as Record<string, unknown>;
}

function writeRawConfig(configPath: string, raw: Record<string, unknown>): void {
  const tmp = `${configPath}.${process.pid}.tmp`;
  mkdirSync(dirname(configPath), { recursive: true });
  writeFileSync(tmp, `${JSON.stringify(raw, null, 2)}\n`, { mode: 0o600 });
  renameSync(tmp, configPath);
}

export interface ResolvedStartFloor {
  enabled: boolean;
  minFreeBytes: number;
  minFreeInodes: number;
  warnings: string[];
}

export const START_FLOOR_CONFIG_KEYS = ["enabled", "minFreeBytes", "minFreeInodes"] as const;
export type StartFloorConfigKey = (typeof START_FLOOR_CONFIG_KEYS)[number];

export function defaultStartFloor(): ResolvedStartFloor {
  return { enabled: true, minFreeBytes: 512 * 1024 ** 2, minFreeInodes: 20_000, warnings: [] };
}

export function startFloorOf(raw: unknown): ResolvedStartFloor {
  const out = defaultStartFloor();
  if (raw === undefined) return out;
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) {
    out.warnings.push(`node.startFloor must be an object, got ${JSON.stringify(raw)}; using defaults`);
    return out;
  }
  const c = raw as Record<string, unknown>;
  for (const key of Object.keys(c)) {
    if (!(START_FLOOR_CONFIG_KEYS as readonly string[]).includes(key)) out.warnings.push(`node.startFloor.${key} is not a start floor key; ignored`);
  }
  const nonNegativeInteger = (v: unknown) => typeof v === "number" && Number.isInteger(v) && v >= 0;
  if (c.enabled !== undefined) {
    if (typeof c.enabled === "boolean") out.enabled = c.enabled;
    else out.warnings.push(`node.startFloor.enabled must be a boolean, got ${JSON.stringify(c.enabled)}; using ${out.enabled}`);
  }
  for (const key of ["minFreeBytes", "minFreeInodes"] as const) {
    if (c[key] === undefined) continue;
    if (nonNegativeInteger(c[key])) out[key] = c[key] as number;
    else out.warnings.push(`node.startFloor.${key} must be a non-negative integer, got ${JSON.stringify(c[key])}; using ${out[key]}`);
  }
  return out;
}

function nodeSectionOf(raw: Record<string, unknown>): Record<string, unknown> {
  const node = raw.node;
  return node && typeof node === "object" && !Array.isArray(node) ? (node as Record<string, unknown>) : {};
}

export interface StartFloorConfigReading {
  raw: Record<string, unknown> | null;
  resolved: ResolvedStartFloor;
}

export function readStartFloorConfig(configPath: string): StartFloorConfigReading {
  const section = nodeSectionOf(readRawConfig(configPath)).startFloor;
  const startFloor = section && typeof section === "object" && !Array.isArray(section) ? (section as Record<string, unknown>) : null;
  return { raw: startFloor, resolved: startFloorOf(startFloor ?? undefined) };
}

export function patchStartFloorConfig(configPath: string, patch: Record<string, unknown>): StartFloorConfigReading {
  const raw = readRawConfig(configPath);
  for (const key of Object.keys(patch)) {
    if (!(START_FLOOR_CONFIG_KEYS as readonly string[]).includes(key)) throw new ConfigError(`config: node.startFloor.${key} is not a start floor key (known: ${START_FLOOR_CONFIG_KEYS.join(", ")})`);
  }
  const node = { ...nodeSectionOf(raw) };
  const current = node.startFloor && typeof node.startFloor === "object" && !Array.isArray(node.startFloor) ? { ...(node.startFloor as Record<string, unknown>) } : {};
  for (const [key, value] of Object.entries(patch)) {
    if (value === undefined) delete current[key];
    else current[key] = value;
  }
  const resolved = startFloorOf(current);
  for (const key of Object.keys(patch)) {
    const warning = resolved.warnings.find((w) => w.startsWith(`node.startFloor.${key} `));
    if (warning) throw new ConfigError(`config: ${warning}`);
  }
  node.startFloor = current;
  raw.node = node;
  writeRawConfig(configPath, raw);
  return { raw: current, resolved };
}

/** The `cells.retention` keys config.json may carry, as `cellRetentionOf` reads them. */
export const RETENTION_CONFIG_KEYS = [
  "enabled", "archivedAfterDays", "stoppedAfterDays", "retainedAfterDays", "maxBytes", "intervalHours", "maxPerPass", "trimAfterHours", "trimPatterns", "leftoverPatterns",
  "minFreePercent", "minFreeBytes", "pressureIdleAfterDays", "fetchUpstream", "maxEvictionsPerDay", "purgeIgnoredOnPark", "budgetEnforce", "wipPushOnTurnEnd", "evictionRequiresWip",
  "wipMaxFileBytes", "wipMinIntervalSeconds", "idleDays", "workBundle", "workBundleMaxBytes", "workBundleKeepDays", "keepDays", "mode", "inspectBudgetSeconds", "gitQuietMinutes",
] as const;
export type RetentionConfigKey = (typeof RETENTION_CONFIG_KEYS)[number];

export interface RetentionConfigReading {
  nodeKind: NodeKind;
  /** The `cells.retention` object as written, or null when the file has none. Never any other section. */
  raw: Record<string, unknown> | null;
  resolved: ResolvedCellRetention;
}

/** The retention section of config.json and what it resolves to; nothing else in the file is returned. */
export function readRetentionConfig(configPath: string): RetentionConfigReading {
  const raw = readRawConfig(configPath);
  const nodeKind = nodeKindOf(raw);
  const cells = raw.cells;
  const section = cells && typeof cells === "object" && !Array.isArray(cells) ? (cells as Record<string, unknown>).retention : undefined;
  const retention = section && typeof section === "object" && !Array.isArray(section) ? (section as Record<string, unknown>) : null;
  return { nodeKind, raw: retention, resolved: cellRetentionOf(retention ?? undefined, nodeKind) };
}

/**
 * Set or unset (`undefined`) retention keys in config.json: every other key
 * in the file is preserved byte for byte in meaning, the file is written
 * atomically with mode 0600, and a value `cellRetentionOf` would fall back
 * from is refused before anything is written.
 */
export function patchRetentionConfig(configPath: string, patch: Record<string, unknown>): RetentionConfigReading {
  const raw = readRawConfig(configPath);
  const nodeKind = nodeKindOf(raw);
  for (const key of Object.keys(patch)) {
    if (!(RETENTION_CONFIG_KEYS as readonly string[]).includes(key)) throw new ConfigError(`config: cells.retention.${key} is not a retention key (known: ${RETENTION_CONFIG_KEYS.join(", ")})`);
  }
  const cells = raw.cells && typeof raw.cells === "object" && !Array.isArray(raw.cells) ? { ...(raw.cells as Record<string, unknown>) } : {};
  const current = cells.retention && typeof cells.retention === "object" && !Array.isArray(cells.retention) ? { ...(cells.retention as Record<string, unknown>) } : {};
  for (const [key, value] of Object.entries(patch)) {
    if (value === undefined) delete current[key];
    else current[key] = value;
  }
  const resolved = cellRetentionOf(current, nodeKind);
  for (const key of Object.keys(patch)) {
    const warning = resolved.warnings.find((w) => w.startsWith(`cells.retention.${key} `));
    if (warning) throw new ConfigError(`config: ${warning}`);
  }
  cells.retention = current;
  raw.cells = cells;
  writeRawConfig(configPath, raw);
  return { nodeKind, raw: current, resolved };
}

/**
 * Merge a naming patch into config.json and return the resolved naming.
 * Unknown top-level keys in the existing file are preserved.
 */
export function patchNamingConfig(configPath: string, dataDir: string, patch: NamingConfig): ResolvedNamingConfig {
  if (patch.apiKey && patch.apiKeyRef) {
    throw new ConfigError("config: naming.apiKey and naming.apiKeyRef are mutually exclusive");
  }
  let raw: Record<string, unknown> = {};
  if (existsSync(configPath)) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(readFileSync(configPath, "utf8"));
    } catch (err) {
      throw new ConfigError(`config: ${configPath} is not valid json: ${err instanceof Error ? err.message : String(err)}`);
    }
    if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new ConfigError(`config: ${configPath} must contain a json object`);
    }
    raw = parsed as Record<string, unknown>;
  }
  const current = (raw.naming && typeof raw.naming === "object" && !Array.isArray(raw.naming)
    ? (raw.naming as Record<string, unknown>)
    : {}) as NamingConfig;
  const next: NamingConfig = { ...current };
  if (patch.auto !== undefined) next.auto = patch.auto;
  if (patch.backend !== undefined) next.backend = patch.backend;
  if (patch.tool !== undefined) next.tool = patch.tool;
  if (patch.model !== undefined) next.model = patch.model;
  if (patch.effort !== undefined) next.effort = patch.effort;
  if (patch.apiKey !== undefined) {
    if (patch.apiKey.length === 0) delete next.apiKey;
    else {
      next.apiKey = patch.apiKey;
      delete next.apiKeyRef;
    }
  }
  if (patch.apiKeyRef !== undefined) {
    if (patch.apiKeyRef.length === 0) delete next.apiKeyRef;
    else {
      next.apiKeyRef = patch.apiKeyRef;
      delete next.apiKey;
    }
  }
  if (patch.command !== undefined) {
    if (patch.command.length === 0) delete next.command;
    else next.command = patch.command;
  }
  raw.naming = next;
  const resolved = namingOf(raw, dataDir);
  const tmp = `${configPath}.${process.pid}.tmp`;
  mkdirSync(dirname(configPath), { recursive: true });
  writeFileSync(tmp, `${JSON.stringify(raw, null, 2)}\n`, { mode: 0o600 });
  renameSync(tmp, configPath);
  return resolved;
}

function accountsOf(raw: Record<string, unknown>): ResolvedNodeConfig["accounts"] {
  const v = raw.accounts;
  if (v !== undefined && (v === null || typeof v !== "object" || Array.isArray(v))) {
    throw new ConfigError("config: accounts must be an object");
  }
  const a = (v ?? {}) as Record<string, unknown>;
  const socket = a.tmuxSocket;
  if (socket !== undefined && (typeof socket !== "string" || socket.length === 0)) {
    throw new ConfigError("config: accounts.tmuxSocket must be a non-empty string when given");
  }
  const backend = a.loginWorkerBackend === undefined ? "auto" : a.loginWorkerBackend;
  if (backend !== "auto" && backend !== "pipe") {
    throw new ConfigError("config: accounts.loginWorkerBackend must be 'auto' or 'pipe' when given");
  }
  if (a.proactiveAdmission !== undefined && typeof a.proactiveAdmission !== "boolean") {
    throw new ConfigError("config: accounts.proactiveAdmission must be a boolean");
  }
  const allocationMode = a.allocationMode === undefined ? DEFAULTS.allocationMode : a.allocationMode;
  if (allocationMode !== "shadow" && allocationMode !== "active") {
    throw new ConfigError("config: accounts.allocationMode must be 'shadow' or 'active'");
  }
  const allocationNodeId = a.allocationNodeId === undefined ? null : a.allocationNodeId;
  if (allocationNodeId !== null && (typeof allocationNodeId !== "string" || allocationNodeId.length === 0 || allocationNodeId.length > 128)) {
    throw new ConfigError("config: accounts.allocationNodeId must be a non-empty string of at most 128 characters");
  }
  const rawOwner = a.allocationOwner;
  if (rawOwner !== undefined && (rawOwner === null || typeof rawOwner !== "object" || Array.isArray(rawOwner))) {
    throw new ConfigError("config: accounts.allocationOwner must be {node,epoch}");
  }
  const ownerObject = rawOwner as Record<string, unknown> | undefined;
  const allocationOwner = ownerObject === undefined ? null : {
    node: ownerObject.node,
    epoch: ownerObject.epoch,
  };
  if (allocationOwner !== null
    && (typeof allocationOwner.node !== "string" || allocationOwner.node.length === 0 || allocationOwner.node.length > 128
      || typeof allocationOwner.epoch !== "string" || allocationOwner.epoch.length === 0 || allocationOwner.epoch.length > 128
      || Object.keys(ownerObject!).some((key) => key !== "node" && key !== "epoch"))) {
    throw new ConfigError("config: accounts.allocationOwner must be bounded non-empty {node,epoch}");
  }
  if (allocationMode === "active" && (allocationNodeId === null || allocationOwner === null)) {
    throw new ConfigError("config: active account allocation requires accounts.allocationNodeId and accounts.allocationOwner {node,epoch}");
  }
  const rawCapacity = a.allocationPlanCapacityUnits;
  if (rawCapacity !== undefined && (rawCapacity === null || typeof rawCapacity !== "object" || Array.isArray(rawCapacity))) {
    throw new ConfigError("config: accounts.allocationPlanCapacityUnits must be an object of positive finite numbers");
  }
  const allocationPlanCapacityUnits: Record<string, number> = {};
  for (const [plan, units] of Object.entries((rawCapacity ?? {}) as Record<string, unknown>)) {
    if (!plan.trim() || typeof units !== "number" || !Number.isFinite(units) || units <= 0) {
      throw new ConfigError("config: accounts.allocationPlanCapacityUnits must be an object of positive finite numbers");
    }
    allocationPlanCapacityUnits[plan.toLowerCase()] = units;
  }
  for (const key of ["proactiveOwnerWaitMs", "proactiveOwnerCooldownMs"]) {
    if (a[key] !== undefined && (typeof a[key] !== "number" || !Number.isFinite(a[key]) || a[key] < 1000)) throw new ConfigError(`config: accounts.${key} must be at least 1000`);
  }
  if (a.proactiveDwellMs !== undefined && (typeof a.proactiveDwellMs !== "number" || !Number.isFinite(a.proactiveDwellMs) || a.proactiveDwellMs < 30_000)) throw new ConfigError("config: accounts.proactiveDwellMs must be at least 30000");
  const allocationQuotaFreshMs = num(a, "allocationQuotaFreshMs", DEFAULTS.allocationQuotaFreshMs);
  const allocationActivityFreshMs = num(a, "allocationActivityFreshMs", DEFAULTS.allocationActivityFreshMs);
  const allocationRecentGraceMs = num(a, "allocationRecentGraceMs", DEFAULTS.allocationRecentGraceMs);
  const allocationReservationTtlMs = num(a, "allocationReservationTtlMs", DEFAULTS.allocationReservationTtlMs);
  if (allocationQuotaFreshMs <= 0 || allocationActivityFreshMs <= 0 || allocationRecentGraceMs < 0 || allocationReservationTtlMs <= 0) {
    throw new ConfigError("config: allocation freshness/TTL must be positive and recent grace must be non-negative");
  }
  return {
    vaultDir: str(a, "vaultDir", join(homedir(), ".hive", "vault")),
    homesDir: str(a, "homesDir", join(homedir(), ".hive", "homes")),
    limitsStaleMs: num(a, "limitsStaleMs", DEFAULTS.limitsStaleMs),
    limitsRefreshMs: num(a, "limitsRefreshMs", DEFAULTS.limitsRefreshMs),
    nativeAuthPollMs: num(a, "nativeAuthPollMs", DEFAULTS.nativeAuthPollMs),
    limitsFetchTimeoutMs: num(a, "limitsFetchTimeoutMs", DEFAULTS.limitsFetchTimeoutMs),
    centralRefreshRetryBaseMs: num(a, "centralRefreshRetryBaseMs", DEFAULTS.centralRefreshRetryBaseMs),
    centralRefreshAheadMs: num(a, "centralRefreshAheadMs", DEFAULTS.centralRefreshAheadMs),
    centralRefreshMinIntervalMs: num(a, "centralRefreshMinIntervalMs", DEFAULTS.centralRefreshMinIntervalMs),
    loginTimeoutMs: num(a, "loginTimeoutMs", DEFAULTS.loginTimeoutMs),
    exhaustionCoolOffMs: num(a, "exhaustionCoolOffMs", DEFAULTS.exhaustionCoolOffMs),
    allocationMode,
    proactiveAdmission: typeof a.proactiveAdmission === "boolean" ? a.proactiveAdmission : true,
    proactiveDwellMs: num(a, "proactiveDwellMs", 30 * 60_000),
    proactiveOwnerWaitMs: num(a, "proactiveOwnerWaitMs", 90_000),
    proactiveOwnerCooldownMs: num(a, "proactiveOwnerCooldownMs", 15 * 60_000),
    allocationNodeId: allocationNodeId as string | null,
    allocationOwner: allocationOwner as { node: string; epoch: string } | null,
    allocationQuotaFreshMs,
    allocationActivityFreshMs,
    allocationRecentGraceMs,
    allocationReservationTtlMs,
    allocationPlanCapacityUnits,
    tmuxSocket: (socket as string | undefined) ?? null,
    loginWorkerBackend: backend,
  };
}

/**
 * Load and resolve the node config. `configPath` defaults to
 * `<dataDir>/config.json`; an absent file resolves to pure defaults.
 */
export function loadNodeConfig(dataDir: string, configPath?: string): ResolvedNodeConfig {
  stateDirectory(dataDir, "dataDir");
  const path = configPath ?? join(dataDir, "config.json");
  let raw: Record<string, unknown> = {};
  if (existsSync(path)) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(readFileSync(path, "utf8"));
    } catch (err) {
      throw new ConfigError(`config: ${path} is not valid json: ${err instanceof Error ? err.message : String(err)}`);
    }
    if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new ConfigError(`config: ${path} must contain a json object`);
    }
    raw = parsed as Record<string, unknown>;
  }
  const retryRaw =
    raw.retry === undefined
      ? {}
      : (() => {
          if (raw.retry === null || typeof raw.retry !== "object" || Array.isArray(raw.retry)) {
            throw new ConfigError("config: retry must be an object");
          }
          return raw.retry as Record<string, unknown>;
        })();

  const bootHangTimeoutMs = num(raw, "bootHangTimeoutMs", DEFAULTS.bootHangTimeoutMs);
  const bootAllowanceMs = num(raw, "bootAllowanceMs", DEFAULTS.bootAllowanceMs);
  const turnAllowanceMs = num(raw, "turnAllowanceMs", DEFAULTS.turnAllowanceMs);
  // Behavior 5: the deadline covers bounded system recovery plus ordinary
  // boot/turn allowances. It is observability, never a destructive watchdog:
  // a legitimate long-running turn may exceed it without being stopped.
  const i1FloorMs = bootHangTimeoutMs + bootAllowanceMs + turnAllowanceMs;
  const i1DeadlineMs = Math.max(num(raw, "i1DeadlineMs", i1FloorMs), i1FloorMs);

  const nodeKind = nodeKindOf(raw);
  const cells = cellsOf(raw, nodeKind);
  const resolved: ResolvedNodeConfig = {
    dataDir,
    configPath: path,
    nodeKind,
    cellsRoot: cells.root ?? join(dataDir, "cells"),
    cellSandbox: cells.sandbox,
    cellKvm: cells.kvm,
    cellWarm: cells.warm,
    cellMoveAllowStub: cells.allowStubMove,
    cellWarmPoolFree: cells.warmPoolFree,
    cellWarmPoolMaxSize: cells.warmPoolMaxSize,
    cellRetention: cells.retention,
    startFloor: startFloorOf(nodeSectionOf(raw).startFloor),
    transcriptSegments: transcriptSegmentsOf(raw.transcripts, dataDir),
    champions: championsOf(raw.champions, dataDir),
    durability: durabilityOf(raw.durability, dataDir),
    idleWindowMs: num(raw, "idleWindowMs", DEFAULTS.idleWindowMs),
    bootHangTimeoutMs,
    bootAllowanceMs,
    turnAllowanceMs,
    i1DeadlineMs,
    i1FloorMs,
    tickMs: num(raw, "tickMs", DEFAULTS.tickMs),
    commandsPerTick: num(raw, "commandsPerTick", DEFAULTS.commandsPerTick),
    maxAttempts: num(retryRaw, "maxAttempts", DEFAULTS.maxAttempts),
    backoffBaseMs: num(retryRaw, "backoffBaseMs", DEFAULTS.backoffBaseMs),
    threadLockWindowMs: num(retryRaw, "threadLockWindowMs", DEFAULTS.threadLockWindowMs),
    stopKillGraceMs: num(raw, "stopKillGraceMs", DEFAULTS.stopKillGraceMs),
    adoptToleranceMs: num(raw, "adoptToleranceMs", DEFAULTS.adoptToleranceMs),
    watchMaxBatch: num(raw, "watchMaxBatch", DEFAULTS.watchMaxBatch),
    socketPath: str(raw, "socketPath", join(dataDir, "hived.sock")),
    logPath: str(raw, "logPath", join(dataDir, "hived.log")),
    storePath: str(raw, "storePath", join(dataDir, "core.sqlite3")),
    telemetryPath: str(raw, "telemetryPath", join(dataDir, "telemetry.sqlite3")),
    sessionLogDir: str(raw, "sessionLogDir", join(dataDir, "session-logs")),
    agents: { ...BUILTIN_AGENTS, ...agentsOf(raw) },
    accounts: accountsOf(raw),
    naming: namingOrDisabled(raw, dataDir),
    rpcLocalTrust: localTrustOf(raw, dataDir),
    ...resolvedContextPolicyWithWarningsOf(raw),
    ...beeTmpRootOf(raw),
    ...beeSandboxTmpBytesOf(raw),
  };
  validateNodeStatePaths(resolved);
  return resolved;
}

export function validateNodeStatePaths(cfg: ResolvedNodeConfig): void {
  for (const field of ["dataDir", "cellsRoot", "sessionLogDir"] as const) stateDirectory(cfg[field], field);
  stateDirectory(dirname(cfg.sessionLogDir), "default runners parent");
  for (const field of ["socketPath", "logPath", "storePath", "telemetryPath"] as const) stateFile(cfg[field], field);
}

function resolvedContextPolicyWithWarningsOf(raw: Record<string, unknown>): { contextPolicy: ContextPolicyConfig; contextPolicyWarnings: string[] } {
  const contextPolicyWarnings: string[] = [];
  const contextPolicy = resolvedContextPolicyOf(raw, (path) => contextPolicyWarnings.push(`${path} is not a context policy field this build knows; ignored`));
  return { contextPolicy, contextPolicyWarnings };
}

export function resolvedContextPolicyOf(raw: Record<string, unknown>, onUnknownKey?: UnknownContextPolicyKey): ContextPolicyConfig {
  try {
    return contextPolicyConfigOf(raw, onUnknownKey ?? (() => undefined));
  } catch (err) {
    if (err instanceof ContextPolicyError) throw new ConfigError(err.message);
    throw err;
  }
}

function localTrustOf(raw: Record<string, unknown>, dataDir: string): {requireObservationCaller: boolean; registrationKeyFile: string} {
  const value = raw.rpcLocalTrust;
  if (value === undefined) return {requireObservationCaller: false, registrationKeyFile: join(dataDir, "rpc-private", "registration.key")};
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("rpcLocalTrust must be an object");
  const config = value as Record<string, unknown>;
  if (Object.keys(config).some(key => !["requireObservationCaller", "registrationKeyFile"].includes(key)) || (config.requireObservationCaller !== undefined && typeof config.requireObservationCaller !== "boolean") || (config.registrationKeyFile !== undefined && (typeof config.registrationKeyFile !== "string" || !config.registrationKeyFile.startsWith("/")))) throw new Error("Invalid rpcLocalTrust configuration");
  return {requireObservationCaller: config.requireObservationCaller === true, registrationKeyFile: typeof config.registrationKeyFile === "string" ? config.registrationKeyFile : join(dataDir, "rpc-private", "registration.key")};
}
