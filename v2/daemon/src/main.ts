import { checkDaemonNode, nodeProbeFailureFile, writeNodeRuntimeState, type DaemonNodeCheck, type NodeProbeOptions } from "../../core/src/nodeRuntime.ts";
import { ForegroundScheduling } from "../../core/src/processScheduling.ts";
/**
 * Foreground daemon entry: `hive v2 daemon run [--data-dir d] [--config p]
 * [--socket s]`. This is what the rendered launchd plist / systemd unit
 * executes; it runs until SIGTERM/SIGINT and then shuts down cleanly
 * (children survive — the next boot re-adopts them).
 */
import { isTestDaemonEnv, refuseNonLoopbackFetch } from "./testNetworkGuard.ts";
import { existsSync } from "node:fs";
import { dirname, parse, resolve } from "node:path";
import { measureDirectoryBytes } from "../../driver-cell/src/index.ts";
import { ConfigError, defaultDataDir, loadNodeConfig, type ResolvedNodeConfig } from "./config.ts";
import { HiveDaemon } from "./daemon.ts";
import { HELD_EXIT_STATUS, HELD_EXIT_STATUS_ENV } from "./service.ts";

const SCHEDULING_RECHECK_MS = 60_000;

export interface DaemonRunArgs {
  dataDir?: string;
  configPath?: string;
  socketPath?: string;
}

export function parseDaemonRunArgs(argv: string[]): DaemonRunArgs {
  const out: DaemonRunArgs = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--data-dir") {
      const value = argv[++i];
      if (value === undefined || value.startsWith("--")) throw new ConfigError("daemon run: --data-dir requires a non-empty path");
      out.dataDir = value;
    } else if (a === "--config") out.configPath = argv[++i];
    else if (a === "--socket") out.socketPath = argv[++i];
    else throw new Error(`daemon run: unknown argument '${a}'`);
  }
  return out;
}

function resolveDaemonDataDir(args: DaemonRunArgs): string {
  const dataDir = args.dataDir ?? defaultDataDir();
  if (typeof dataDir !== "string" || dataDir.length === 0) throw new ConfigError("daemon run: --data-dir requires a non-empty path");
  const resolved = resolve(dataDir);
  if (resolved === parse(resolved).root || dirname(resolved) === parse(resolved).root) {
    throw Object.assign(new ConfigError("daemon run: --data-dir / HIVE_V2_DATA_DIR must use a nested directory, not the filesystem root or its direct child"), { code: "invalid_runtime_root" as const });
  }
  return resolved;
}

function loadDaemonConfig(args: DaemonRunArgs, dataDir: string): ResolvedNodeConfig {
  const cfg = loadNodeConfig(dataDir, args.configPath);
  return args.socketPath ? { ...cfg, socketPath: resolve(args.socketPath) } : cfg;
}

export function resolveDaemonConfig(args: DaemonRunArgs): ResolvedNodeConfig {
  return loadDaemonConfig(args, resolveDaemonDataDir(args));
}

/** Test daemons: a volume of `totalBytes` whose only occupant is the Cells root. */
function simulatedCellVolume(cellsRoot: string, totalBytes: number): (path: string) => { totalBytes: number; freeBytes: number } {
  return () => ({ totalBytes, freeBytes: Math.max(0, totalBytes - (existsSync(cellsRoot) ? measureDirectoryBytes(cellsRoot) : 0)) });
}

/**
 * Startup Node-pin exit contract (see docs/design/daemon-node-hold-contract.md):
 * - transient probe failure (resource errno, timeout, kill/abort signal) is
 *   retried in-process with bounded backoff; if it persists the daemon exits
 *   EX_TEMPFAIL without persisting a hold, so `Restart=on-failure` /
 *   `KeepAlive.SuccessfulExit=false` restart it once pressure subsides. The
 *   in-process backoff keeps each failed start longer than systemd's default
 *   start-limit window, so that loop self-heals instead of tripping
 *   `start-limit-hit`.
 * - permanent hold persists `node-runtime-held.json` and exits with the code
 *   the supervising unit declares it will not restart (`HIVE_V2_HELD_EXIT_STATUS`
 *   paired with `RestartPreventExitStatus`), or 0 for launchd and legacy units,
 *   whose only non-restart exit is success.
 */
export const DAEMON_EXIT_TEMPFAIL = 75;
/** Delays between identity-probe attempts: 5 attempts over ≈20s plus probe time. */
export const NODE_PROBE_RETRY_DELAYS_MS: readonly number[] = [1_000, 3_000, 6_000, 10_000];

export interface RunDaemonDeps {
  checkNode?: (dataDir: string, options: NodeProbeOptions) => DaemonNodeCheck;
  nodeProbeTimeoutMs?: number;
  nodeRetryDelaysMs?: readonly number[];
  sleep?: (ms: number) => Promise<void>;
  now?: () => Date;
  env?: NodeJS.ProcessEnv;
}

/** Exit status for a permanent hold: only a unit that declared RestartPreventExitStatus gets a non-zero one. */
export function heldExitStatus(env: NodeJS.ProcessEnv = process.env): number {
  return env[HELD_EXIT_STATUS_ENV] === String(HELD_EXIT_STATUS) ? HELD_EXIT_STATUS : 0;
}

/** Never let diagnostics I/O (itself under pressure) change the exit contract. */
function recordProbeFailure(dataDir: string, value: unknown): void {
  try { writeNodeRuntimeState(nodeProbeFailureFile(dataDir), value); }
  catch (error) { process.stderr.write(`hived could not record Node probe failure: ${error instanceof Error ? error.message : String(error)}\n`); }
}

/**
 * Validate the native Node pin before any store/socket effect. Returns null
 * when the daemon may start, otherwise the process exit status.
 */
export async function gateDaemonNode(dataDir: string, deps: RunDaemonDeps = {}): Promise<number | null> {
  const check = deps.checkNode ?? ((dir: string, options: NodeProbeOptions) => checkDaemonNode(dir, true, options));
  const delays = deps.nodeRetryDelaysMs ?? NODE_PROBE_RETRY_DELAYS_MS;
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((resolveSleep) => setTimeout(resolveSleep, ms)));
  const now = deps.now ?? (() => new Date());
  const options: NodeProbeOptions = deps.nodeProbeTimeoutMs !== undefined ? { timeoutMs: deps.nodeProbeTimeoutMs } : {};
  const attempts = delays.length + 1;
  const firstAt = now().toISOString();
  for (let attempt = 1; ; attempt += 1) {
    const result = check(dataDir, options);
    if (result.state === "ready") {
      if (attempt > 1) process.stderr.write(`hived Node probe recovered on attempt ${attempt}/${attempts}\n`);
      return null;
    }
    if (result.state === "held") {
      const status = heldExitStatus(deps.env);
      process.stderr.write(`hived held, needs repair: ${result.detail}\nhived held failure: ${JSON.stringify(result.failure)}\nhived held: exiting ${status}; the service manager does not restart a held daemon\n`);
      return status;
    }
    const last = attempt >= attempts;
    process.stderr.write(`hived Node probe attempt ${attempt}/${attempts} failed transiently: ${result.detail}\nhived Node probe failure: ${JSON.stringify(result.failure)}\n`);
    recordProbeFailure(dataDir, {
      state: last ? "exited" : "retrying",
      reason: "node_probe_transient",
      detail: result.detail,
      failure: result.failure,
      attempt,
      attempts,
      firstAt,
      at: now().toISOString(),
      ...(last ? { exitStatus: DAEMON_EXIT_TEMPFAIL } : {}),
    });
    if (last) {
      process.stderr.write(`hived Node probe still failing transiently after ${attempts} attempts; exiting ${DAEMON_EXIT_TEMPFAIL} without a hold so the service manager restarts it\n`);
      return DAEMON_EXIT_TEMPFAIL;
    }
    const delay = delays[attempt - 1]!;
    process.stderr.write(`hived Node probe retrying in ${delay}ms\n`);
    await sleep(delay);
  }
}

/** Run the daemon in the foreground until a termination signal. */
export async function runDaemon(argv: string[], deps: RunDaemonDeps = {}): Promise<number> {
  if (isTestDaemonEnv()) refuseNonLoopbackFetch((op) => process.stderr.write(`${op}\n`));
  const args = parseDaemonRunArgs(argv);
  const dataDir = resolveDaemonDataDir(args);
  const gated = await gateDaemonNode(dataDir, deps);
  if (gated !== null) return gated;
  const cfg = loadDaemonConfig(args, dataDir);
  // Test daemons shorten the delay before the first automatic Cell retention pass.
  const retentionDelay = Number(process.env.HIVE_TEST_RETENTION_INITIAL_DELAY_MS);
  const diskCheckMs = Number(process.env.HIVE_TEST_CELL_DISK_CHECK_MS);
  const volumeBytes = Number(process.env.HIVE_TEST_CELL_VOLUME_BYTES);
  const pressureRetryMs = Number(process.env.HIVE_TEST_CELL_PRESSURE_RETRY_MS);
  const transcriptSweepDelayMs = Number(process.env.HIVE_TEST_TRANSCRIPT_SWEEP_DELAY_MS);
  const championHomeMinIntervalMs = Number(process.env.HIVE_TEST_CHAMPION_HOME_MIN_INTERVAL_MS);
  const resumeBundleMinIntervalMs = Number(process.env.HIVE_TEST_RESUME_BUNDLE_MIN_INTERVAL_MS);
  const championStaleHomeRetentionMs = Number(process.env.HIVE_TEST_CHAMPION_STALE_HOME_RETENTION_MS);
  const storeRetentionDelayMs = Number(process.env.HIVE_TEST_STORE_RETENTION_DELAY_MS);
  const daemon = new HiveDaemon(cfg, {
    ...(Number.isFinite(retentionDelay) && retentionDelay >= 0 ? { retentionInitialDelayMs: retentionDelay } : {}),
    ...(Number.isFinite(diskCheckMs) && diskCheckMs > 0 ? { retentionDiskCheckMs: diskCheckMs } : {}),
    ...(Number.isFinite(pressureRetryMs) && pressureRetryMs > 0 ? { retentionPressureRetryMs: pressureRetryMs } : {}),
    ...(Number.isFinite(transcriptSweepDelayMs) && transcriptSweepDelayMs >= 0 ? { transcriptSweepDelayMs } : {}),
    ...(Number.isFinite(championHomeMinIntervalMs) && championHomeMinIntervalMs >= 0 ? { championHomeMinIntervalMs } : {}),
    ...(Number.isFinite(resumeBundleMinIntervalMs) && resumeBundleMinIntervalMs >= 0 ? { resumeBundleMinIntervalMs } : {}),
    ...(Number.isFinite(championStaleHomeRetentionMs) && championStaleHomeRetentionMs >= 0 ? { championStaleHomeRetentionMs } : {}),
    ...(Number.isFinite(storeRetentionDelayMs) && storeRetentionDelayMs >= 0 ? { storeRetentionDelayMs } : {}),
    ...(Number.isFinite(volumeBytes) && volumeBytes > 0 ? { retentionStatfs: simulatedCellVolume(cfg.cellsRoot, volumeBytes) } : {}),
  });
  // Test daemons deliberately own disposable stub runtimes. Production omits
  // this test-only flag so deploy/restart continues to preserve live bees.
  const reapTestRuntimes = process.env.HIVE_TEST_REAP_RUNTIMES_ON_SHUTDOWN === "1";
  const scheduling = new ForegroundScheduling();
  process.stdout.write(`hived scheduling: ${scheduling.describe()}\n`);
  const recheck = setInterval(() => {
    const line = scheduling.check();
    if (line) process.stdout.write(`hived scheduling: ${line}\n`);
  }, SCHEDULING_RECHECK_MS);
  recheck.unref();
  daemon.scheduling = () => scheduling.current();
  let signalled = false;
  let started = false;
  let stopped: Promise<void> | null = null;
  const stop = (): Promise<void> => stopped ??= daemon.shutdown({ preserveRuntimes: !reapTestRuntimes }).then(() => {
    setTimeout(() => {
      const resources = process.getActiveResourcesInfo().reduce<Record<string, number>>((counts, name) => {
        counts[name] = (counts[name] ?? 0) + 1;
        return counts;
      }, {});
      process.stderr.write(`hived shutdown exit backstop pid=${process.pid} resources=${JSON.stringify(resources)}\n`);
      process.exit(0);
    }, 1000).unref();
  }, error => {
    // A rejected ephemeral disposal can retain a host socket. Preserve the
    // failure even when that socket would otherwise pin the daemon alive.
    setTimeout(() => process.exit(1), 1000).unref();
    throw error;
  });
  let settle: { resolve: () => void; reject: (error: unknown) => void } | null = null;
  const onSignal = (): void => {
    if (signalled) return;
    signalled = true;
    process.off("SIGTERM", onSignal);
    process.off("SIGINT", onSignal);
    if (!started) {
      daemon.abortStart();
      return;
    }
    stop().then(() => settle?.resolve(), error => settle?.reject(error));
  };
  process.on("SIGTERM", onSignal);
  process.on("SIGINT", onSignal);
  try {
    await daemon.start();
  } catch (error) {
    if (signalled) return 0;
    throw error;
  }
  started = true;
  process.stdout.write(`hived v2 listening on ${daemon.cfg.socketPath} (store ${cfg.storePath})\n`);
  await new Promise<void>((resolve, reject) => {
    settle = { resolve, reject };
    if (signalled) stop().then(resolve, reject);
  });
  return 0;
}
